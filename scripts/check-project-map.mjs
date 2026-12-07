#!/usr/bin/env node
/**
 * Карта CRM (docs/PROJECT_MAP.md) не відстає від коду.
 *
 * НАВІЩО. Карта існує, щоб задача не шукала екран по всьому репо. Карта, яка
 * мовчки протухла, гірша за її відсутність: агент іде за нею туди, де файлу
 * вже немає, або не знаходить новий екран і знову сканує все. Просив власник
 * (07.12.2026): «якщо щось додається — карта оновлюється автоматично».
 *
 * ЩО ПЕРЕВІРЯЄ — лише механічне:
 *   1. кожен маршрут із src/App.tsx (крім переадресацій <Navigate>) згаданий
 *      у карті як `/шлях`;
 *   2. кожен файл чи тека, названі в карті в `лапках`, існують у дереві.
 *
 * ЯК ЛІКУВАТИ. Додав маршрут — допиши рядок у таблицю «Екрани → файли» (або в
 * рядок «Решта маршрутів»). Перейменував чи переніс файл — виправ шлях у карті.
 * Тлумачення в карті перевірка не чіпає — там протухання ловить лише людина.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";

const MAP = "docs/PROJECT_MAP.md";
const map = readFileSync(MAP, "utf8");
const app = readFileSync("src/App.tsx", "utf8");

// 1. Маршрути. Однорядкові <Route path=… element={<Navigate …/>} /> — переадресації.
const routes = new Set();
for (const line of app.split("\n")) {
  const m = line.match(/path="([^"]+)"/);
  if (!m || line.includes("<Navigate")) continue;
  const p = m[1];
  if (p === "*" || p === "/") continue;
  routes.add(p.startsWith("/") ? p : `/${p}`);
}
const missingRoutes = [...routes].filter((r) => !map.includes(`\`${r}\``));

// 2. Шляхи. Кандидат — вміст `…`, схожий на файл або теку з коду.
const ROOTS = ["src", "scripts", "docs", "e2e", ".github", ".claude", "netlify"];
const IGNORE_DIRS = new Set(["node_modules", ".git", "dist"]);
const byBase = new Map();
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    if (IGNORE_DIRS.has(name)) continue;
    const full = join(dir, name);
    const isDir = statSync(full).isDirectory();
    const list = byBase.get(name) ?? [];
    list.push(full);
    byBase.set(name, list);
    if (isDir) walk(full);
  }
};
for (const root of ROOTS) if (existsSync(root)) walk(root);

const resolves = (token) => {
  const clean = token.replace(/\/$/, "");
  if (existsSync(clean) || existsSync(join("src", clean))) return true;
  if (!clean.includes("/")) return byBase.has(clean);
  // Відносний шлях усередині теки (напр. `quote-details/quoteStatusGates.ts`).
  const hits = byBase.get(basename(clean)) ?? [];
  return hits.some((full) => full.endsWith(clean));
};

const missingPaths = [];
for (const [, token] of map.matchAll(/`([^`\s]+)`/g)) {
  if (token.startsWith("/") || /[*{}:()=]/.test(token)) continue; // маршрути, глоби, код
  const looksLikePath = /\.(tsx?|mjs|sql|md|ya?ml|json)$/.test(token) || /^[\w.-]+\/[\w./-]*$/.test(token);
  if (!looksLikePath) continue;
  if (!resolves(token)) missingPaths.push(token);
}

if (missingRoutes.length === 0 && missingPaths.length === 0) {
  console.log(`[карта] ${routes.size} маршрутів і всі шляхи в ${MAP} на місці`);
  process.exit(0);
}
if (missingRoutes.length) {
  console.error(`[карта] маршрути без рядка в ${MAP}:`);
  for (const r of missingRoutes) console.error(`  ${r}`);
}
if (missingPaths.length) {
  console.error(`[карта] у ${MAP} названо те, чого в дереві немає:`);
  for (const p of [...new Set(missingPaths)]) console.error(`  ${p}`);
}
console.error("[карта] Допиши або виправ рядок у карті (див. шапку scripts/check-project-map.mjs).");
process.exit(1);
