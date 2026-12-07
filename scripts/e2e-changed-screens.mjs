#!/usr/bin/env node
/**
 * ЯКІ ЕКРАНИ ПЕРЕВІРЯТИ НА ЦЬОМУ PR. Друкує фільтр для `playwright -g`:
 *
 *   @setup|@smoke|@screen-(?:quotes|quote)(?![\w-])
 *
 * Вхід і головні процеси (@setup, @smoke) — завжди. Екран з e2e/local/screens.ts
 * додається, якщо змінений файл лежить у дереві імпортів його сторінки
 * (`entry`): поправили спільну кнопку — підуть усі екрани з цією кнопкою,
 * поправили лише дизайн — підуть дизайн і дизайн-задача.
 *
 * Зміни в каркасі застосунку, тестовій базі чи самих перевірках (GLOBAL нижче)
 * вмикають усі екрани: від них залежить кожна сторінка, а граф імпортів цього
 * не побачить (App.tsx підвантажує сторінки, а не навпаки).
 *
 * ЗВІДКИ БЕРЕ ЗМІНИ:
 *   • у CI на PR (є GITHUB_BASE_REF): HEAD^1..HEAD — HEAD там злиття PR у базу,
 *     тож перший батько і є база (потрібен checkout з fetch-depth: 2);
 *   • локально: усе, чим робоча тека відрізняється від спільного предка з
 *     origin/main, разом з незакоміченим і новими файлами;
 *   • `--files a.ts b.tsx` — явний список (для налагодження).
 *
 * Пояснення — у stderr, фільтр — у stdout.
 */

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const { SCREENS } = await import(pathToFileURL(join(root, "e2e/local/screens.ts")).href);

const ALWAYS = ["@setup", "@smoke"];

/** Префікси шляхів, зміна в яких вмикає всі екрани. */
const GLOBAL = [
  "src/App.tsx",
  "src/main.tsx",
  "src/index.css",
  "src/layout/",
  "src/components/app/",
  "src/auth/",
  "src/routes/",
  "index.html",
  "vite.config.",
  "tailwind.config.",
  "postcss.config.",
  "tsconfig",
  "package.json",
  "package-lock.json",
  "supabase/",
  "e2e/local/fixtures.ts",
  "e2e/local/screens.ts",
  "e2e/local/screens.spec.ts",
  "playwright.local.config.ts",
  "scripts/e2e-local.sh",
  "scripts/e2e-changed-screens.mjs",
  ".github/workflows/e2e-local.yml",
];

function git(...args) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
}

function lines(text) {
  return text.split("\n").map((l) => l.trim()).filter(Boolean);
}

function changedFiles() {
  const i = process.argv.indexOf("--files");
  if (i !== -1) return process.argv.slice(i + 1);
  if (process.env.GITHUB_BASE_REF) return lines(git("diff", "--name-only", "HEAD^1", "HEAD"));
  const base = git("merge-base", "origin/main", "HEAD");
  return [
    ...new Set([
      ...lines(git("diff", "--name-only", base)),
      ...lines(git("ls-files", "--others", "--exclude-standard")),
    ]),
  ];
}

// ── Граф імпортів ──────────────────────────────────────────────────────────

const IMPORT_RE =
  /(?:import|export)\s+(?:type\s+)?(?:[^'"`;]*?\s+from\s+)?["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g;
const EXTS = ["", ".ts", ".tsx", ".js", ".jsx", ".mjs", "/index.ts", "/index.tsx", "/index.js"];

function resolve(spec, fromFile) {
  let base;
  if (spec.startsWith("@/")) base = join("src", spec.slice(2));
  else if (spec.startsWith(".")) base = normalize(join(dirname(fromFile), spec));
  else return null; // пакет із node_modules
  for (const ext of EXTS) {
    const candidate = base + ext;
    const full = join(root, candidate);
    if (existsSync(full) && statSync(full).isFile()) return candidate;
  }
  return null;
}

const importsCache = new Map();
function importsOf(file) {
  if (importsCache.has(file)) return importsCache.get(file);
  const out = [];
  if (/\.(tsx?|jsx?|mjs)$/.test(file)) {
    const src = readFileSync(join(root, file), "utf8");
    for (const m of src.matchAll(IMPORT_RE)) {
      const target = resolve(m[1] ?? m[2], file);
      if (target) out.push(target);
    }
  }
  importsCache.set(file, out);
  return out;
}

function closure(entry) {
  const seen = new Set();
  const stack = [entry];
  while (stack.length) {
    const file = stack.pop();
    if (seen.has(file) || !existsSync(join(root, file))) continue;
    seen.add(file);
    stack.push(...importsOf(file));
  }
  return seen;
}

// ── Вибір ──────────────────────────────────────────────────────────────────

const changed = changedFiles();
const globalHit = changed.find((f) => GLOBAL.some((p) => f === p || f.startsWith(p)));
let picked;

if (globalHit) {
  console.error(`[e2e:changed] ${globalHit} — спільний для всіх екранів, ганяю всі.`);
  picked = SCREENS.map((s) => s.id);
} else {
  picked = [];
  for (const screen of SCREENS) {
    const deps = closure(screen.entry);
    const hit = changed.find((f) => deps.has(f));
    if (hit) {
      picked.push(screen.id);
      console.error(`[e2e:changed] ${screen.title}: ${hit}`);
    }
  }
}

console.error(
  `[e2e:changed] змінено файлів: ${changed.length}; екранів до перевірки: ${picked.length} з ${SCREENS.length}` +
    (picked.length ? "" : " (лише вхід і головні процеси)")
);
// Хвіст (?![\w-]) — щоб @screen-design не зачепив @screen-design-task.
const screensPart = picked.length ? [`@screen-(?:${picked.join("|")})(?![\\w-])`] : [];
process.stdout.write([...ALWAYS, ...screensPart].join("|") + "\n");
