#!/usr/bin/env node
/**
 * Чи не відстали типи бази (src/lib/database.types.ts) від живої схеми.
 *
 * НАВІЩО. Типи — це «словник», за яким TypeScript перевіряє кожен
 * `supabase.from("…")`. Генерував їх scripts/gen-db-types.mjs, але йому треба
 * прямий Postgres (BACKUP_DB_URL + @supabase/postgres-meta), тож його ганяли
 * рідко й руками. На 07.12.2026 у словнику не було 10 таблиць (онлайн-
 * погодження, Instagram-заявки, пул постачальників, посилання на файли,
 * збережені фільтри): код, що з ними працює, ішов повз перевірку типів.
 *
 * ЩО РОБИТЬ. Читає каталог живої бази тим самим шляхом, що й решта перевірок
 * (scripts/lib/liveDb.mjs: psql або REST tosho.claude_read — лише SELECT із
 * pg_catalog, тож працює і з хмарної сесії) і порівнює з файлом типів:
 *   • таблиці, яких немає у словнику;
 *   • таблиці зі словника, яких уже немає в базі;
 *   • колонки, яких бракує або які зайві в наявних таблицях.
 *
 * З `--fix` дописує блоки відсутніх таблиць, прибирає блоки видалених і
 * дописує відсутні колонки в наявні таблиці — у форматі postgres-meta
 * (Row / Insert / Update / Relationships), тож наступна повна генерація
 * gen-db-types.mjs дасть той самий текст. Зайві колонки лише показує: там
 * бувають свідомі правки руками (див. [fills-by-trigger] у gen-db-types.mjs).
 *
 * ПАДАЄ (код 1) лише на ВІДСУТНІХ таблицях і колонках: це код, який іде повз
 * перевірку типів. Зайве у словнику — лише попередження: таблицю видаляє
 * міграція вже ПІСЛЯ злиття, і до того моменту словник чесно її описує.
 *
 * Без бази під рукою — мовчки пропускає, як і решта перевірок із БД.
 *
 * Запуск:
 *   node scripts/db-types-sync.mjs          перевірка (код 1, якщо є розбіжності)
 *   node scripts/db-types-sync.mjs --fix    дописати/прибрати таблиці
 */
import { readFileSync, writeFileSync } from "node:fs";
import { liveDbSource, queryLines } from "./lib/liveDb.mjs";

const TYPES_PATH = new URL("../src/lib/database.types.ts", import.meta.url).pathname;
const SCHEMAS = ["public", "tosho"];
const fix = process.argv.includes("--fix");

if (!liveDbSource()) {
  console.log("Типи бази: бази під рукою немає — перевірку пропускаю.");
  process.exit(0);
}

// ── жива схема ──────────────────────────────────────────────────────────────
const COLUMNS_SQL = `
select n.nspname, c.relname, a.attname, a.attnum,
       case when t.typcategory = 'A' then 'A' else '' end,
       coalesce(et.typname, t.typname),
       coalesce(etn.nspname, tn.nspname),
       coalesce(et.typtype, t.typtype),
       case when a.attnotnull then 'nn' else '' end,
       case when a.atthasdef or a.attidentity <> '' or a.attgenerated <> '' then 'def' else '' end,
       case when coalesce(col_description(c.oid, a.attnum), '') like '%[fills-by-trigger]%' then 'fbt' else '' end
  from pg_attribute a
  join pg_class c on c.oid = a.attrelid
  join pg_namespace n on n.oid = c.relnamespace
  join pg_type t on t.oid = a.atttypid
  join pg_namespace tn on tn.oid = t.typnamespace
  left join pg_type et on et.oid = t.typelem and t.typcategory = 'A'
  left join pg_namespace etn on etn.oid = et.typnamespace
 where n.nspname in ('public', 'tosho')
   and c.relkind in ('r', 'p')
   and a.attnum > 0 and not a.attisdropped
 order by 1, 2, 3`;

const FKS_SQL = `
select n.nspname, c.relname, con.conname,
       (select string_agg(a.attname, ',' order by k.ord)
          from unnest(con.conkey) with ordinality k(attnum, ord)
          join pg_attribute a on a.attrelid = con.conrelid and a.attnum = k.attnum),
       rn.nspname, rc.relname,
       (select string_agg(a.attname, ',' order by k.ord)
          from unnest(con.confkey) with ordinality k(attnum, ord)
          join pg_attribute a on a.attrelid = con.confrelid and a.attnum = k.attnum),
       case when exists (
         select 1 from pg_index i
          where i.indrelid = con.conrelid and i.indisunique
            and (select array_agg(x order by x) from unnest(i.indkey::int2[]) x)
              = (select array_agg(x order by x) from unnest(con.conkey) x)
       ) then '1' else '' end
  from pg_constraint con
  join pg_class c on c.oid = con.conrelid
  join pg_namespace n on n.oid = c.relnamespace
  join pg_class rc on rc.oid = con.confrelid
  join pg_namespace rn on rn.oid = rc.relnamespace
 where con.contype = 'f' and n.nspname in ('public', 'tosho')
 order by 1, 2, 3`;

const ENUMS_SQL = `
select n.nspname, t.typname
  from pg_type t join pg_namespace n on n.oid = t.typnamespace
 where t.typtype = 'e' and n.nspname in ('public', 'tosho')`;

const rows = (sql) =>
  queryLines(sql, { timeout: 60_000 })
    .split("\n")
    .map((line) => line.replace(/\r$/, ""))
    .filter(Boolean)
    .map((line) => line.split("|"));

/** @type {Map<string, Map<string, Array<Record<string, unknown>>>>} */
const live = new Map(SCHEMAS.map((s) => [s, new Map()]));
for (const [schema, table, column, , isArray, typname, typschema, typtype, notnull, hasDef, fbt] of rows(COLUMNS_SQL)) {
  const tables = live.get(schema);
  if (!tables.has(table)) tables.set(table, []);
  tables.get(table).push({ column, isArray: isArray === "A", typname, typschema, typtype, nullable: notnull !== "nn", hasDef: hasDef === "def" || fbt === "fbt" });
}
const fks = new Map();
for (const [schema, table, name, cols, refSchema, refTable, refCols, oneToOne] of rows(FKS_SQL)) {
  const key = `${schema}.${table}`;
  if (!fks.has(key)) fks.set(key, []);
  fks.get(key).push({ name, cols: cols.split(","), refSchema, refTable, refCols: refCols.split(","), oneToOne: oneToOne === "1" });
}
const enums = new Set(rows(ENUMS_SQL).map(([s, t]) => `${s}.${t}`));

// ── файл типів ──────────────────────────────────────────────────────────────
let lines = readFileSync(TYPES_PATH, "utf8").split("\n");

/** Межі блоку Tables схеми: [перший рядок усередині, рядок «    }»). */
function tablesRange(schema) {
  const start = lines.findIndex((l) => l === `  ${schema}: {`);
  if (start < 0) throw new Error(`У файлі типів немає схеми ${schema}`);
  const open = lines.findIndex((l, i) => i > start && l === "    Tables: {");
  const close = lines.findIndex((l, i) => i > open && l === "    }");
  return [open + 1, close];
}

function fileTables(schema) {
  const [from, to] = tablesRange(schema);
  const out = new Map();
  for (let i = from; i < to; i++) {
    const m = lines[i].match(/^ {6}([a-z0-9_]+): \{$/);
    if (!m) continue;
    let end = i + 1;
    while (end < to && !/^ {6}[a-z0-9_]+: \{$/.test(lines[end])) end++;
    const rowStart = lines.findIndex((l, j) => j > i && l === "        Row: {");
    const cols = new Set();
    for (let j = rowStart + 1; j < end && lines[j] !== "        }"; j++) {
      const c = lines[j].match(/^ {10}([a-z0-9_]+)\??:/);
      if (c) cols.add(c[1]);
    }
    out.set(m[1], { start: i, end, cols });
  }
  return out;
}

// ── генерація блоку у форматі postgres-meta ─────────────────────────────────
const SCALARS = {
  bool: "boolean",
  int2: "number", int4: "number", int8: "number", float4: "number", float8: "number", numeric: "number", oid: "number",
  json: "Json", jsonb: "Json",
};
function tsType(col) {
  let base;
  if (col.typtype === "e" && enums.has(`${col.typschema}.${col.typname}`)) {
    base = `Database["${col.typschema}"]["Enums"]["${col.typname}"]`;
  } else {
    base = SCALARS[col.typname] ?? (col.typname === "vector" ? "string" : "string");
  }
  if (col.isArray) base = `${base}[]`;
  return col.nullable ? `${base} | null` : base;
}

function renderTable(schema, table) {
  const cols = live.get(schema).get(table).slice().sort((a, b) => a.column.localeCompare(b.column, "en"));
  const out = [`      ${table}: {`, "        Row: {"];
  for (const c of cols) out.push(`          ${c.column}: ${tsType(c)}`);
  out.push("        }", "        Insert: {");
  for (const c of cols) out.push(`          ${c.column}${c.nullable || c.hasDef ? "?" : ""}: ${tsType(c)}`);
  out.push("        }", "        Update: {");
  for (const c of cols) out.push(`          ${c.column}?: ${tsType(c)}`);
  out.push("        }");
  const rels = (fks.get(`${schema}.${table}`) ?? []).filter((r) => r.refSchema === schema);
  if (rels.length === 0) {
    out.push("        Relationships: []");
  } else {
    out.push("        Relationships: [");
    for (const r of rels.sort((a, b) => a.name.localeCompare(b.name, "en"))) {
      out.push(
        "          {",
        `            foreignKeyName: "${r.name}"`,
        `            columns: [${r.cols.map((c) => `"${c}"`).join(", ")}]`,
        `            isOneToOne: ${r.oneToOne}`,
        `            referencedRelation: "${r.refTable}"`,
        `            referencedColumns: [${r.refCols.map((c) => `"${c}"`).join(", ")}]`,
        "          },",
      );
    }
    out.push("        ]");
  }
  out.push("      }");
  return out;
}

// ── порівняння ──────────────────────────────────────────────────────────────
const missing = [];
const extra = [];
const drift = [];
for (const schema of SCHEMAS) {
  const inFile = fileTables(schema);
  const inDb = live.get(schema);
  for (const table of inDb.keys()) if (!inFile.has(table)) missing.push([schema, table]);
  for (const table of inFile.keys()) if (!inDb.has(table)) extra.push([schema, table]);
  for (const [table, info] of inFile) {
    if (!inDb.has(table)) continue;
    const dbCols = new Set(inDb.get(table).map((c) => c.column));
    const lack = [...dbCols].filter((c) => !info.cols.has(c));
    const gone = [...info.cols].filter((c) => !dbCols.has(c));
    if (lack.length || gone.length) drift.push({ schema, table, lack, gone });
  }
}

function addColumns(schema, table, names) {
  const block = fileTables(schema).get(table);
  const cols = live.get(schema).get(table);
  for (const section of ["Row", "Insert", "Update"]) {
    for (const name of names) {
      const col = cols.find((c) => c.column === name);
      const optional = section === "Update" || (section === "Insert" && (col.nullable || col.hasDef));
      const text = `          ${name}${optional ? "?" : ""}: ${tsType(col)}`;
      const head = lines.findIndex((l, i) => i > block.start && l === `        ${section}: {`);
      let at = head + 1;
      while (lines[at] !== "        }") {
        const m = lines[at].match(/^ {10}([a-z0-9_]+)\??:/);
        if (m && m[1].localeCompare(name, "en") > 0) break;
        at++;
      }
      lines.splice(at, 0, text);
    }
  }
}

const lacking = drift.filter((d) => d.lack.length);
if (fix && (missing.length || extra.length || lacking.length)) {
  for (const d of lacking) addColumns(d.schema, d.table, d.lack);
  // Спершу прибираємо (знизу вгору, щоб індекси не з'їжджали), потім дописуємо
  // кожну таблицю на своє місце за абеткою — як це робить postgres-meta.
  for (const schema of SCHEMAS) {
    const gone = extra.filter(([s]) => s === schema).map(([, t]) => fileTables(schema).get(t));
    for (const block of gone.sort((a, b) => b.start - a.start)) lines.splice(block.start, block.end - block.start);
  }
  for (const [schema, table] of missing) {
    const inFile = fileTables(schema);
    const [, close] = tablesRange(schema);
    const next = [...inFile.entries()].filter(([t]) => t.localeCompare(table, "en") > 0).sort((a, b) => a[1].start - b[1].start)[0];
    lines.splice(next ? next[1].start : close, 0, ...renderTable(schema, table));
  }
  writeFileSync(TYPES_PATH, lines.join("\n"));
  console.log(`Типи бази: дописано таблиць — ${missing.length}, прибрано — ${extra.length}, дописано колонок у ${lacking.length}.`);
  for (const d of lacking) console.log(`  + ${d.schema}.${d.table}: ${d.lack.join(", ")}`);
  for (const [s, t] of missing) console.log(`  + ${s}.${t}`);
  for (const [s, t] of extra) console.log(`  − ${s}.${t}`);
} else {
  if (missing.length || lacking.length) {
    console.error("Типи бази відстали від живої схеми (src/lib/database.types.ts):");
    for (const [s, t] of missing) console.error(`  немає таблиці ${s}.${t}`);
    for (const d of lacking) console.error(`  ${d.schema}.${d.table}: бракує ${d.lack.join(", ")}`);
    console.error("Полагодити: node scripts/db-types-sync.mjs --fix");
  }
  for (const [s, t] of extra) console.log(`Типи бази: зайва таблиця ${s}.${t} — у базі її вже немає, приберіть: --fix`);
}

for (const d of drift.filter((x) => x.gone.length)) {
  console.log(`Типи бази: ${d.schema}.${d.table} — у словнику є колонки, яких у базі немає: ${d.gone.join(", ")} (поправити руками)`);
}

if (!fix && (missing.length || lacking.length)) process.exit(1);
if (!missing.length && !extra.length && !drift.length) console.log("Типи бази: збігаються з живою схемою.");
