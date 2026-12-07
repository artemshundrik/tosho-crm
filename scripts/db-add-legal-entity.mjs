#!/usr/bin/env node
/**
 * Додати нову юрособу в бойову базу — єдиний запис, дозволений Claude.
 *
 * НАВІЩО. Реквізити ФОП (РНОКПП, адреса) не можна класти в репозиторій — він
 * публічний. Тому вони йдуть одразу в базу через tosho.claude_add_legal_entity
 * (права й обмеження — у шапці scripts/claude-write-legal-entity.sql).
 *
 * JSON — зі stdin, щоб реквізити не лишались в історії команд і в аргументах:
 *   echo '{"team_id":"…","name":"ФОП …","ipn":"…","requisites":{"address":"…"}}' \
 *     | npm run db:add-legal-entity
 *
 * Ключі ті самі, що в db-read.mjs: SUPABASE_ANON_KEY і x-claude-ro-token
 * (проксі середовища або змінна CLAUDE_RO_TOKEN).
 */

import { readFileSync } from "node:fs";

const SUPABASE_URL = (
  process.env.SUPABASE_URL ||
  process.env.VITE_SUPABASE_URL ||
  "https://nqqabedngnndtltzvqyi.supabase.co"
).replace(/\/+$/, "");
const ANON_KEY = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || "";
const TOKEN = process.env.CLAUDE_RO_TOKEN || "";

if (!ANON_KEY) {
  console.error("Немає SUPABASE_ANON_KEY (публічний ключ застосунку) у змінних середовища.");
  process.exit(2);
}

let input;
try {
  input = JSON.parse(readFileSync(0, "utf8"));
} catch (error) {
  console.error(`На вході потрібен JSON (stdin): ${error.message}`);
  process.exit(2);
}
const { team_id: teamId, ...fields } = input ?? {};
if (!teamId) {
  console.error("Потрібен team_id.");
  process.exit(2);
}

const headers = {
  apikey: ANON_KEY,
  "Content-Type": "application/json",
  "Content-Profile": "tosho",
  Accept: "application/json",
};
if (ANON_KEY.startsWith("eyJ")) headers.Authorization = `Bearer ${ANON_KEY}`;
if (TOKEN) headers["x-claude-ro-token"] = TOKEN;

const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/claude_add_legal_entity`, {
  method: "POST",
  headers,
  body: JSON.stringify({ p_team_id: teamId, p: fields }),
  signal: AbortSignal.timeout(30_000),
});
const text = await response.text();
if (!response.ok) {
  let message = text;
  try {
    const body = JSON.parse(text);
    message = [body.message, body.details, body.hint].filter(Boolean).join(" · ");
  } catch {
    // не JSON — як є
  }
  console.error(`Помилка ${response.status}: ${message}`);
  process.exit(1);
}
console.log(`Додано юрособу, id ${JSON.parse(text)}`);
