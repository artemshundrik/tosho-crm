#!/usr/bin/env bash
#
# НАВЧАЛЬНЕ ВІДНОВЛЕННЯ БЕКАПУ: розгортає архів бази в ПОРОЖНЮ тимчасову базу
# і перевіряє, що з нього справді можна жити.
#
# НАВІЩО. Бекапи щодня їдуть у Dropbox, і `backup:verify` звіряє, що файли
# там є. Але файл на місці ще не означає, що з нього підніметься база:
# пошкоджений дамп, несумісна версія pg_dump чи порожня таблиця виявляються
# лише під час відновлення, тобто в найгірший момент. Правило «бекап, який не
# відновлювали, — не бекап» закриває цей скрипт (картка «перевірка бекапу»,
# 07.12.2026).
#
# БЕЗПЕКА. Скрипт пише ЛИШЕ в TARGET_DB_URL і відмовляється працювати, якщо
# це не localhost/127.0.0.1: у CI це сервіс-контейнер, що зникає разом із
# джобом. Бойової бази він не бачить і не може побачити.
#
# Використання:
#   TARGET_DB_URL=postgresql://supabase_admin:postgres@127.0.0.1:5432/postgres \
#     bash scripts/restore-drill-verify.sh <архів.tar.gz> [звіт.json]
#
# Вихід: 0 — відновлено і дані живі; 1 — щось не так (подробиці у звіті).

set -euo pipefail

ARCHIVE="${1:?Вкажи архів бекапу (.tar.gz)}"
REPORT="${2:-restore-drill-report.json}"
TARGET_DB_URL="${TARGET_DB_URL:?Вкажи TARGET_DB_URL тимчасової бази}"
# Наскільки свіжими мають бути дані відносно часу архіву.
MAX_DATA_LAG_HOURS="${MAX_DATA_LAG_HOURS:-48}"

case "${TARGET_DB_URL}" in
  *@127.0.0.1:*|*@localhost:*|*@127.0.0.1/*|*@localhost/*) ;;
  *)
    echo "Відмовляюсь: TARGET_DB_URL має бути локальною тимчасовою базою, а не …@${TARGET_DB_URL#*@}" >&2
    exit 1
    ;;
esac

for cmd in pg_restore psql tar; do
  command -v "$cmd" >/dev/null || { echo "Бракує команди: $cmd" >&2; exit 1; }
done

WORK="$(mktemp -d)"
trap 'rm -rf "${WORK}"' EXIT

fail() {
  local reason="$1"
  node -e 'const [file, reason, archive] = process.argv.slice(1); require("fs").writeFileSync(file, JSON.stringify({ ok: false, reason, archive }, null, 2));' \
    "${REPORT}" "${reason}" "$(basename "${ARCHIVE}")"
  echo "✖ ${reason}" >&2
  exit 1
}

echo "[drill] Розпаковую $(basename "${ARCHIVE}")…"
tar -xzf "${ARCHIVE}" -C "${WORK}" || fail "Архів не розпаковується"
DUMP="$(find "${WORK}" -type f -name 'postgres.dump' | head -n 1)"
[[ -n "${DUMP}" ]] || fail "У архіві немає postgres.dump"

SHA_FILE="${DUMP}.sha256"
if [[ -f "${SHA_FILE}" ]]; then
  expected="$(awk '{print $1}' "${SHA_FILE}")"
  actual="$(sha256sum "${DUMP}" | awk '{print $1}')"
  [[ "${expected}" == "${actual}" ]] || fail "Контрольна сума дампу не збігається: файл пошкоджений"
  echo "[drill] Контрольна сума збіглась."
fi

# Скільки таблиць tosho мають дані в дампі — з ними звіримо результат.
pg_restore --list "${DUMP}" > "${WORK}/toc.txt" || fail "pg_restore не читає зміст дампу"
DUMP_TABLES="$(grep -cE ' TABLE DATA (tosho|public) ' "${WORK}/toc.txt" || true)"
[[ "${DUMP_TABLES}" -gt 0 ]] || fail "У дампі немає жодної таблиці CRM з даними"

echo "[drill] Відновлюю в тимчасову базу (${DUMP_TABLES} таблиць CRM з даними)…"
# --clean --if-exists: образ Supabase уже має СВОЇ (старіші) схеми auth/storage,
# і без зачистки дамп упирається в них (≈500 помилок, auth.users не
# відновлюється). Із зачисткою й суперкористувачем (supabase_admin) — нуль
# помилок на копії тестової бази, перевірено 07.12.2026. Зачищається лише
# тимчасова база: адресу перевірено на localhost вище.
set +e
pg_restore --clean --if-exists --no-owner --no-privileges --dbname "${TARGET_DB_URL}" "${DUMP}" > "${WORK}/restore.log" 2>&1
set -e
RESTORE_ERRORS="$(grep -c '^pg_restore: error:' "${WORK}/restore.log" || true)"
DATA_ERRORS="$(grep -A1 '^pg_restore: error:' "${WORK}/restore.log" | grep -c 'COPY\|TABLE DATA' || true)"

q() { psql "${TARGET_DB_URL}" -XAtq -v ON_ERROR_STOP=1 -c "$1"; }

RESTORED_TABLES="$(q "select count(*) from pg_stat_user_tables where schemaname in ('tosho', 'public') and n_live_tup > 0" 2>/dev/null || echo 0)"
# n_live_tup оновлюється з затримкою — для точності рахуємо головні таблиці напряму.
count() { q "select count(*) from $1" 2>/dev/null || echo -1; }
QUOTES="$(count tosho.quotes)"
ORDERS="$(count tosho.orders)"
CUSTOMERS="$(count tosho.customers)"
ACTIVITY="$(count public.activity_log)"
LATEST="$(q "select coalesce(to_char(max(created_at) at time zone 'utc', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"'), '') from public.activity_log" 2>/dev/null || echo "")"

ARCHIVE_TS="$(basename "${ARCHIVE}" | grep -oE '^[0-9]{8}-[0-9]{6}Z' || true)"

ARCHIVE_NAME="$(basename "${ARCHIVE}")" DUMP_TABLES="${DUMP_TABLES}" RESTORED_TABLES="${RESTORED_TABLES}" \
RESTORE_ERRORS="${RESTORE_ERRORS}" DATA_ERRORS="${DATA_ERRORS}" QUOTES="${QUOTES}" ORDERS="${ORDERS}" \
CUSTOMERS="${CUSTOMERS}" ACTIVITY="${ACTIVITY}" LATEST="${LATEST}" ARCHIVE_TS="${ARCHIVE_TS}" \
MAX_DATA_LAG_HOURS="${MAX_DATA_LAG_HOURS}" node - "${REPORT}" <<'NODE'
const fs = require("fs");
const env = process.env;
const report = {
  archive: env.ARCHIVE_NAME,
  archiveTs: env.ARCHIVE_TS || null,
  dumpTables: Number(env.DUMP_TABLES),
  restoredTables: Number(env.RESTORED_TABLES),
  restoreErrors: Number(env.RESTORE_ERRORS),
  dataErrors: Number(env.DATA_ERRORS),
  counts: {
    quotes: Number(env.QUOTES),
    orders: Number(env.ORDERS),
    customers: Number(env.CUSTOMERS),
    activity_log: Number(env.ACTIVITY),
  },
  latestActivity: env.LATEST || null,
};
const problems = [];
for (const [table, value] of Object.entries(report.counts)) {
  if (value < 0) problems.push(`таблиця ${table} не відновилась`);
  else if (value === 0) problems.push(`таблиця ${table} порожня`);
}
if (report.dataErrors > 0) problems.push(`помилки під час заливки даних: ${report.dataErrors}`);
if (report.restoreErrors > 0) problems.push(`помилок відновлення всього: ${report.restoreErrors}`);
const m = (report.archiveTs ?? "").match(/^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})Z$/);
if (m && report.latestActivity) {
  const archiveAt = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
  const lagHours = (archiveAt - Date.parse(report.latestActivity)) / 3600000;
  report.dataLagHours = Math.round(lagHours * 10) / 10;
  if (lagHours > Number(env.MAX_DATA_LAG_HOURS)) problems.push(`останній запис у журналі дій старший за архів на ${Math.round(lagHours)} год`);
}
report.problems = problems;
report.ok = problems.length === 0;
fs.writeFileSync(process.argv[2], JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
process.exit(report.ok ? 0 : 1);
NODE
