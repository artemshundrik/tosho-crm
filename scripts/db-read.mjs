#!/usr/bin/env node
/**
 * Прочитати бойову базу — ЛИШЕ SELECT, без зарплат і секретів.
 *
 * НАВІЩО. Щоб Claude (і будь-хто з ключем) відповідав на питання про реальні
 * дані без скріншотів: «які в нас юр. особи», «скільки КП без менеджера»,
 * «чи лягла міграція». Права й замки — у шапці scripts/claude-readonly-access.sql.
 *
 * ЯК ЦЕ ЙДЕ. HTTPS до REST Supabase, функція tosho.claude_read(q). Прямий
 * Postgres (5432) із хмарних сесій Claude не ходить: там лише HTTPS-проксі.
 *
 * ЗВІДКИ КЛЮЧІ.
 *   • SUPABASE_ANON_KEY (або VITE_SUPABASE_ANON_KEY) — публічний ключ
 *     застосунку, той самий, що в браузері.
 *   • x-claude-ro-token — секрет. У хмарному середовищі Claude його підставляє
 *     проксі (мережевий секрет для хоста <ref>.supabase.co), і в цей скрипт він
 *     не потрапляє. Локально — змінна CLAUDE_RO_TOKEN.
 *
 * Запуск:
 *   npm run db:read -- "select id, name from tosho.finance_legal_entities"
 *   npm run db:read -- --json "select count(*) from tosho.quotes"
 */

const SUPABASE_URL = (
  process.env.SUPABASE_URL ||
  process.env.VITE_SUPABASE_URL ||
  "https://nqqabedngnndtltzvqyi.supabase.co"
).replace(/\/+$/, "");
const ANON_KEY = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || "";
const TOKEN = process.env.CLAUDE_RO_TOKEN || "";

const args = process.argv.slice(2);
const asJson = args.includes("--json");
// --lines: вивід як у `psql -A -t` (колонки через «|», NULL — порожньо) — для
// перевірок перед пушем (scripts/lib/liveDb.mjs). Порядок колонок зберігає
// row_to_json (json, не jsonb).
const asLines = args.includes("--lines");
const userQuery = args.filter((arg) => arg !== "--json" && arg !== "--lines").join(" ").trim();
const query = asLines
  ? `select (select string_agg(coalesce(e.value, ''), '|' order by e.n)
               from json_each_text(row_to_json(src)) with ordinality as e(key, value, n)) as line
       from (${userQuery.replace(/;\s*$/u, "")}) as src`
  : userQuery;

if (!userQuery) {
  console.error('Вкажіть запит: npm run db:read -- "select …"');
  process.exit(2);
}
if (!ANON_KEY) {
  console.error("Немає SUPABASE_ANON_KEY (публічний ключ застосунку) у змінних середовища.");
  process.exit(2);
}

const headers = {
  apikey: ANON_KEY,
  Authorization: `Bearer ${ANON_KEY}`,
  "Content-Type": "application/json",
  "Content-Profile": "tosho",
  Accept: "application/json",
};
if (TOKEN) headers["x-claude-ro-token"] = TOKEN;

let response;
try {
  response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/claude_read`, {
    method: "POST",
    headers,
    body: JSON.stringify({ q: query }),
    signal: AbortSignal.timeout(30_000),
  });
} catch (error) {
  console.error(`Supabase не відповів: ${error.cause?.message || error.message}`);
  console.error("У хмарній сесії запускайте з NODE_USE_ENV_PROXY=1 (npm run db:read це робить).");
  process.exit(1);
}

const text = await response.text();
if (!response.ok) {
  let message = text;
  try {
    const body = JSON.parse(text);
    message = [body.message, body.details, body.hint].filter(Boolean).join(" · ");
  } catch {
    // не JSON — показуємо як є
  }
  console.error(`Помилка ${response.status}: ${message}`);
  if (/доступ заборонено/.test(message)) {
    console.error("Немає або неправильний ключ x-claude-ro-token (мережевий секрет середовища).");
  }
  process.exit(1);
}

const rows = JSON.parse(text);
if (asLines) {
  if (rows.length === 2000) {
    console.error("Більше 2000 рядків — відповідь обрізана, тож для перевірки вона не годиться.");
    process.exit(3);
  }
  process.stdout.write(rows.map((row) => row.line ?? "").join("\n") + (rows.length ? "\n" : ""));
  process.exit(0);
}
if (asJson || !Array.isArray(rows) || rows.length === 0 || rows.some((row) => typeof row !== "object" || row === null)) {
  console.log(JSON.stringify(rows, null, 2));
} else {
  const flat = rows.map((row) =>
    Object.fromEntries(
      Object.entries(row).map(([key, value]) => [
        key,
        value !== null && typeof value === "object" ? JSON.stringify(value) : value,
      ])
    )
  );
  console.table(flat);
}
if (Array.isArray(rows) && rows.length === 2000) {
  console.error("Показано перші 2000 рядків — звузьте запит або додайте агрегат.");
}
