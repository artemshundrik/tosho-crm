#!/bin/sh
#
# CRM НА ТЕСТОВІЙ БАЗІ + наскрізні перевірки. Одна команда:
#
#   npm run e2e:local                 підняти стек, скинути дані, прогнати все
#   npm run e2e:local -- --keep-db    не скидати базу (швидше при налагодженні)
#   npm run e2e:local -- --serve      лише підняти CRM на тестовій базі й чекати
#   npm run e2e:local -- -g "ТЗ"      будь-які аргументи Playwright ідуть далі
#   npm run e2e:local:changed         вхід, головні процеси й лише ті екрани,
#                                     яких торкнулись зміни (так ганяє CI на PR)
#
# ЩО ВІДБУВАЄТЬСЯ:
#   1. `supabase start` — локальний Supabase у Docker (Postgres, Auth, REST,
#      Realtime, Storage). Схема — структура бойової бази з бекапу, без даних.
#   2. `supabase db reset` — свіжі тестові дані з supabase/seed.sql. Кожен
#      прогін починається з тієї самої бази, тож сценарій, що створив
#      прорахунок, не ламає наступний.
#   3. Збірка застосунку з адресою ЛОКАЛЬНОГО Supabase і Playwright по ній
#      (playwright.local.config.ts). Знімки екранів — у e2e-screens/.
#
# БОЙОВОЇ БАЗИ ЦЕ НЕ ТОРКАЄТЬСЯ: адреса й ключ беруться з `supabase status`
# локального стеку, а не з .env.local, і конфіг Playwright відмовляється
# стартувати, якщо адреса не localhost.
#
# Потрібно: Docker і Supabase CLI (`brew install supabase/tap/supabase`; без
# нього скрипт візьме `npx supabase`).

set -eu

cd "$(dirname "$0")/.."

KEEP_DB=0
SERVE=0
CHANGED=0
PW_ARGS=""
for arg in "$@"; do
  case "$arg" in
    --keep-db) KEEP_DB=1 ;;
    --serve) SERVE=1 ;;
    --changed) CHANGED=1 ;;
    *) PW_ARGS="$PW_ARGS \"$(printf '%s' "$arg" | sed 's/"/\\"/g')\"" ;;
  esac
done

if command -v supabase >/dev/null 2>&1; then
  SUPABASE="supabase"
else
  SUPABASE="npx --yes supabase@3.5.0"
fi

if ! docker info >/dev/null 2>&1; then
  echo "[e2e:local] Docker не запущений — локальному Supabase нема де жити."
  exit 1
fi

# Без Studio, імейл-скриньки й аналітики: перевіркам вони не потрібні, а
# старт із ними вдвічі довший.
echo "[e2e:local] Піднімаю локальний Supabase…"
$SUPABASE start -x studio,imgproxy,edge-runtime,logflare,vector,supavisor,postgres-meta

if [ "$KEEP_DB" -eq 0 ]; then
  echo "[e2e:local] Скидаю базу до тестових даних…"
  $SUPABASE db reset --local
fi

STATUS_ENV="$($SUPABASE status -o env)"
API_URL="$(printf '%s\n' "$STATUS_ENV" | sed -n 's/^API_URL="\{0,1\}\([^"]*\)"\{0,1\}$/\1/p')"
ANON_KEY="$(printf '%s\n' "$STATUS_ENV" | sed -n 's/^ANON_KEY="\{0,1\}\([^"]*\)"\{0,1\}$/\1/p')"

if [ -z "$API_URL" ] || [ -z "$ANON_KEY" ]; then
  echo "[e2e:local] Не вдалося прочитати адресу й ключ із \`supabase status\`."
  exit 1
fi

export E2E_LOCAL_SUPABASE_URL="$API_URL"
export E2E_LOCAL_SUPABASE_ANON_KEY="$ANON_KEY"

if [ "$SERVE" -eq 1 ]; then
  echo "[e2e:local] Збираю CRM на тестовій базі…"
  VITE_SUPABASE_URL="$API_URL" VITE_SUPABASE_ANON_KEY="$ANON_KEY" \
    VITE_SUPABASE_AVATAR_BUCKET=avatars VITE_SUPABASE_ITEM_VISUAL_BUCKET=attachments \
    npx vite build --outDir dist-e2e-local
  echo "[e2e:local] CRM: http://localhost:4174  ·  вхід: e2e-owner@tosho.test / tosho-local-e2e"
  exec npx vite preview --outDir dist-e2e-local --port 4174 --strictPort
fi

eval "set -- $PW_ARGS"
if [ "$CHANGED" -eq 1 ]; then
  # Які екрани чіпає дифф — scripts/e2e-changed-screens.mjs; пояснення в stderr.
  set -- -g "$(node scripts/e2e-changed-screens.mjs)" "$@"
fi
exec npx playwright test -c playwright.local.config.ts "$@"
