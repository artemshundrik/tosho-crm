/**
 * Запит до живої бази для перевірок перед пушем — psql або REST лише на читання.
 *
 * НАВІЩО. Чотири перевірки (крони, RPC, захист БД, SQL-журнал) ходили тільки
 * через psql і BACKUP_DB_URL з .env.backup. У хмарних сесіях Claude немає ні
 * того, ні іншого (і прямий Postgres звідти не ходить), тож перевірки мовчки
 * пропускались. Тепер, якщо є CLAUDE_RO_TOKEN, той самий SQL іде через
 * `scripts/db-read.mjs --lines` (tosho.claude_read, роль tosho_claude_ro).
 *
 * ФОРМАТ ОДНАКОВИЙ: рядки, колонки через «|», NULL — порожньо, як `psql -A -t`.
 *
 * ЧОГО НЕ БАЧИТЬ REST-РОЛЬ: сховані таблиці (зарплати, секрети) і все, що
 * information_schema показує «лише в межах твоїх прав» (role_table_grants і
 * подібні). Запити перевірок пишіть через pg_catalog (pg_class.relacl,
 * pg_proc, pg_policies) — він однаковий для будь-якої ролі.
 */

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";

const PSQL = process.env.PSQL_BIN || "/opt/homebrew/opt/libpq/bin/psql";
const DB_READ = new URL("../db-read.mjs", import.meta.url).pathname;

/** "psql" | "rest" | null — чим можна дістатись до бази. psql — пріоритетний. */
export function liveDbSource(env = process.env) {
  if (env.BACKUP_DB_URL && existsSync(env.PSQL_BIN || PSQL)) return "psql";
  if (env.CLAUDE_RO_TOKEN && (env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY)) return "rest";
  return null;
}

/** Виконати SELECT і повернути вивід у форматі `psql -X -A -t -F '|'`. Кидає при помилці. */
export function queryLines(sql, { timeout = 20_000 } = {}) {
  const source = liveDbSource();
  if (source === "psql") {
    return execFileSync(PSQL, [process.env.BACKUP_DB_URL, "-X", "-A", "-t", "-F", "|", "-c", sql], {
      encoding: "utf8",
      timeout,
    });
  }
  if (source === "rest") {
    return execFileSync(process.execPath, [DB_READ, "--lines", sql], {
      encoding: "utf8",
      timeout: timeout + 15_000,
      env: { ...process.env, NODE_USE_ENV_PROXY: "1", NODE_NO_WARNINGS: "1" },
      stdio: ["ignore", "pipe", "pipe"],
    });
  }
  throw new Error("бази під рукою немає");
}
