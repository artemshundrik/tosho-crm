#!/usr/bin/env node
/**
 * Структура бойової бази для ТЕСТОВОЇ копії — без жодного рядка даних.
 *
 * НАВІЩО. У репозиторії немає послідовних міграцій: таблиці народжувались у
 * дашборді Supabase і окремими scripts/*.sql, тож відтворити базу «з нуля» з
 * коду неможливо. Зате щодня є бекап (`backups/database/*-database.tar.gz`,
 * docs/BACKUP.md). Цей скрипт бере з нього ЛИШЕ опис схеми — таблиці, функції,
 * політики RLS, тригери — і кладе його міграцією для локального Supabase
 * (supabase/migrations/), на якому ганяються наскрізні перевірки.
 *
 * ЧОМУ ДАНІ НЕ МОЖУТЬ ПРОСОЧИТИСЬ. Архів pg_dump (custom format) — це зміст
 * (TOC) з DDL кожного об'єкта і окремі стиснені блоки з даними таблиць. Скрипт
 * читає тільки зміст і до блоків даних не доходить узагалі; записи `TABLE DATA`
 * і `SEQUENCE SET` відкидаються ще на рівні змісту. pg_restore не потрібен.
 *
 * ЩО ЛИШАЄТЬСЯ. Схеми `tosho` і `public`, політики на storage.objects, таблиці
 * в публікації realtime і потрібні розширення. Внутрішнє Supabase (auth,
 * storage, realtime, vault…) локальний стек створює сам, і чужа копія там лише
 * зламала б його.
 *
 * Запуск (на машині, де лежать бекапи):
 *   node scripts/e2e-schema-from-backup.mjs backups/database/20261207-071748Z-database.tar.gz
 *   node scripts/e2e-schema-from-backup.mjs шлях/до/postgres.dump [куди/писати.sql]
 *
 * Результат — supabase/migrations/00000000000000_prod_schema.sql. Перед
 * комітом скрипт сам перевіряє, що в ньому немає схожого на ключі чи токени:
 * репозиторій публічний.
 */

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const REPO_ROOT = new URL("..", import.meta.url).pathname;
const OUT = join(REPO_ROOT, "supabase/migrations/00000000000000_prod_schema.sql");

// ── 1. Зміст архіву pg_dump ─────────────────────────────────────────────────

/** Читач змісту custom-архіву pg_dump (формат 1.12–1.16). Дані не читає. */
export function readToc(buf) {
  let pos = 0;
  const take = (n) => {
    const slice = buf.subarray(pos, pos + n);
    pos += n;
    return slice;
  };
  if (take(5).toString("latin1") !== "PGDMP") throw new Error("Це не архів pg_dump (custom format).");
  const [vmaj, vmin] = take(3);
  const ver = vmaj * 100 + vmin;
  const [intSize, offSize, format] = take(3);
  if (format !== 1) throw new Error(`Потрібен custom format (-Fc), а тут формат ${format}.`);
  if (ver < 112 || ver > 116) throw new Error(`Непідтримана версія архіву ${vmaj}.${vmin}.`);

  const readInt = () => {
    const sign = take(1)[0];
    let value = 0;
    const bytes = take(intSize);
    for (let i = intSize - 1; i >= 0; i -= 1) value = value * 256 + bytes[i];
    return sign ? -value : value;
  };
  const readStr = () => {
    const n = readInt();
    return n < 0 ? null : take(n).toString("utf8");
  };

  if (ver >= 115) take(1);
  else readInt(); // стиснення
  for (let i = 0; i < 7; i += 1) readInt(); // дата створення
  readStr(); // ім'я бази
  const serverVersion = readStr();
  const dumpVersion = readStr();

  const count = readInt();
  const entries = [];
  for (let i = 0; i < count; i += 1) {
    readInt(); // dumpId
    readInt(); // hadDumper
    readStr(); // tableoid
    readStr(); // oid
    const tag = readStr();
    const desc = readStr();
    readInt(); // section
    const defn = readStr();
    readStr(); // dropStmt
    readStr(); // copyStmt
    const namespace = readStr();
    readStr(); // tablespace
    if (ver >= 114) readStr(); // table access method
    if (ver >= 116) readInt(); // relkind
    readStr(); // owner
    readStr(); // withOids
    while (readStr() !== null); // залежності
    take(1 + offSize); // зміщення блоку даних — сам блок не чіпаємо
    entries.push({ tag, desc, namespace, defn });
  }
  return { serverVersion, dumpVersion, entries };
}

// ── 2. Що з цього брати ─────────────────────────────────────────────────────

const OWN_SCHEMAS = new Set(["tosho", "public"]);
const NEVER = new Set([
  "TABLE DATA",
  "SEQUENCE SET",
  "BLOB",
  "BLOBS",
  "LARGE OBJECT",
  "DATABASE",
  "DATABASE PROPERTIES",
  "EVENT TRIGGER",
  "PUBLICATION",
  "ENCODING",
  "STDSTRINGS",
  "SEARCHPATH",
]);
/** Розширення, які є в образі Supabase і на які спирається схема. */
const EXTENSIONS = new Set(["pgcrypto", "pg_trgm", "uuid-ossp", "vector"]);

export function keep({ tag, desc, namespace, defn }) {
  if (!defn || NEVER.has(desc)) return false;
  if (desc === "SCHEMA") return tag === "tosho";
  if (desc === "EXTENSION") return EXTENSIONS.has(tag);
  if (desc === "COMMENT" && /^EXTENSION /.test(tag)) return false;
  if (desc === "COMMENT" && /^SCHEMA /.test(tag)) return tag === "SCHEMA tosho";
  if (desc === "POLICY" && namespace === "storage") return true;
  if (desc === "PUBLICATION TABLE") return OWN_SCHEMAS.has(namespace ?? "");
  return OWN_SCHEMAS.has(namespace ?? "");
}

const HEADER = `-- Структура бойової бази ToSho CRM для ЛОКАЛЬНИХ перевірок. Без даних.
-- Згенеровано: scripts/e2e-schema-from-backup.mjs — руками не правити, а перегенерувати.
-- Джерело: pg_dump %DUMP%, сервер %SERVER%.

SET check_function_bodies = false;
SET client_min_messages = warning;
SELECT pg_catalog.set_config('search_path', '', false);
`;

/**
 * Права. У бекапі їх немає (pg_dump іде з --no-privileges), а без них
 * PostgREST не бачить жодної таблиці. Видаємо так, як це робить сам Supabase
 * для public: доступ вирішує RLS, а не гранти.
 */
const FOOTER = `
-- Права: як у Supabase за замовчуванням — межу тримає RLS.
GRANT USAGE ON SCHEMA tosho TO anon, authenticated, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA tosho TO anon, authenticated, service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA tosho TO anon, authenticated, service_role;
GRANT ALL ON ALL FUNCTIONS IN SCHEMA tosho TO anon, authenticated, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON ALL FUNCTIONS IN SCHEMA public TO anon, authenticated, service_role;
`;

export function buildSchemaSql({ serverVersion, dumpVersion, entries }) {
  const parts = [HEADER.replace("%DUMP%", dumpVersion ?? "?").replace("%SERVER%", serverVersion ?? "?")];
  for (const entry of entries) {
    if (!keep(entry)) continue;
    parts.push(`-- ${entry.desc} ${entry.namespace ?? "-"} ${entry.tag}\n${entry.defn.trim()}\n`);
  }
  parts.push(FOOTER);
  return parts.join("\n");
}

/** Репозиторій публічний: не випускаємо файл, у якому є схоже на секрет. */
const SECRET_PATTERNS = [
  /eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}/, // JWT
  /\bsk-[A-Za-z0-9_-]{16,}/, // ключі OpenAI і подібні
  /\b\d{8,10}:[A-Za-z0-9_-]{30,}/, // токени ботів Telegram
  /Bearer\s+[A-Za-z0-9._-]{20,}/,
  /postgres(?:ql)?:\/\/[^\s'"]*:[^\s'"@]+@/, // рядок підключення з паролем
];

export function findSecrets(sql) {
  return SECRET_PATTERNS.filter((re) => re.test(sql)).map(String);
}

// ── 3. Запуск ───────────────────────────────────────────────────────────────

function loadDump(path) {
  if (!/\.tar\.gz$|\.tgz$/.test(path)) return readFileSync(path);
  const dir = mkdtempSync(join(tmpdir(), "tosho-schema-"));
  try {
    execFileSync("tar", ["xzf", path, "-C", dir, "--wildcards", "*/db/postgres.dump"]);
    const found = execFileSync("find", [dir, "-name", "postgres.dump"], { encoding: "utf8" }).trim().split("\n")[0];
    return readFileSync(found);
  } finally {
    // Розпакований дамп містить дані — не лишаємо його на диску ні на мить довше.
    process.on("exit", () => rmSync(dir, { recursive: true, force: true }));
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const source = process.argv[2];
  if (!source) {
    console.error("Вкажи бекап: node scripts/e2e-schema-from-backup.mjs backups/database/<дата>-database.tar.gz");
    process.exit(2);
  }
  const toc = readToc(loadDump(source));
  const sql = buildSchemaSql(toc);
  const leaks = findSecrets(sql);
  if (leaks.length) {
    console.error("Зупинено: у схемі є схоже на секрет —", leaks.join(", "));
    process.exit(1);
  }
  const out = process.argv[3] ?? OUT;
  writeFileSync(out, sql);
  const kept = toc.entries.filter(keep).length;
  console.log(`Готово: ${kept} об'єктів із ${toc.entries.length} → ${out.replace(REPO_ROOT, "")}`);
}
