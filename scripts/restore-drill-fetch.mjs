#!/usr/bin/env node
/**
 * Навчальне відновлення, крок 1: дістати найсвіжіший архів бази з Dropbox.
 *
 * Лише ЧИТАЄ Dropbox (list_folder + download) і нічого там не міняє. Далі
 * архів розгортає scripts/restore-drill-verify.sh у тимчасову базу.
 *
 * Потрібні змінні: DROPBOX_APP_KEY, DROPBOX_APP_SECRET, DROPBOX_REFRESH_TOKEN
 * (ті самі, що в .env.backup для вивантаження), необов'язково
 * DROPBOX_BACKUP_ROOT.
 *
 * Використання: node scripts/restore-drill-fetch.mjs <тека-для-архіву>
 * Друкує в stdout шлях до завантаженого файлу.
 */
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

const outDir = process.argv[2];
if (!outDir) {
  console.error("Вкажи теку для архіву.");
  process.exit(1);
}

const missing = ["DROPBOX_APP_KEY", "DROPBOX_APP_SECRET", "DROPBOX_REFRESH_TOKEN"].filter((name) => !process.env[name]);
if (missing.length > 0) {
  console.error(`Бракує секретів: ${missing.join(", ")}`);
  process.exit(2);
}

const root = process.env.DROPBOX_BACKUP_ROOT || "/Tosho Team Folder/CRM Backups";

const tokenResponse = await fetch("https://api.dropboxapi.com/oauth2/token", {
  method: "POST",
  headers: { "Content-Type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: process.env.DROPBOX_REFRESH_TOKEN,
    client_id: process.env.DROPBOX_APP_KEY,
    client_secret: process.env.DROPBOX_APP_SECRET,
  }),
});
const { access_token: accessToken, error_description: tokenError } = await tokenResponse.json();
if (!accessToken) {
  console.error(`Dropbox не видав токен: ${tokenError ?? tokenResponse.status}`);
  process.exit(1);
}

// Командна тека живе в просторі команди, не в особистому — без Path-Root її не видно.
const account = await (
  await fetch("https://api.dropboxapi.com/2/users/get_current_account", {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: "null",
  })
).json();
const pathRoot = JSON.stringify({ ".tag": "root", root: account.root_info.root_namespace_id });

async function listArchives(folder) {
  const entries = [];
  let cursor = null;
  do {
    const response = await fetch(`https://api.dropboxapi.com/2/files/list_folder${cursor ? "/continue" : ""}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json", "Dropbox-API-Path-Root": pathRoot },
      body: JSON.stringify(cursor ? { cursor } : { path: folder }),
    });
    const page = await response.json();
    if (!response.ok) {
      if (String(page.error_summary ?? "").startsWith("path/not_found")) return [];
      throw new Error(`${folder}: ${page.error_summary}`);
    }
    entries.push(...page.entries);
    cursor = page.has_more ? page.cursor : null;
  } while (cursor);
  return entries.filter((entry) => entry[".tag"] === "file" && entry.name.endsWith(".tar.gz"));
}

// Імена починаються з часу UTC (20261207-023000Z…), тож найсвіжіший — останній за абеткою.
let archives = [];
for (const section of ["daily", "weekly", "monthly"]) {
  archives = await listArchives(`${root}/database/${section}`);
  if (archives.length > 0) break;
}
if (archives.length === 0) {
  console.error("У Dropbox не знайшлося жодного архіву бази.");
  process.exit(1);
}
const latest = archives.sort((a, b) => a.name.localeCompare(b.name)).at(-1);
console.error(`[drill] Найсвіжіший архів: ${latest.name} (${(latest.size / 1024 ** 2).toFixed(1)} МБ)`);

const download = await fetch("https://content.dropboxapi.com/2/files/download", {
  method: "POST",
  headers: {
    Authorization: `Bearer ${accessToken}`,
    "Dropbox-API-Path-Root": pathRoot,
    "Dropbox-API-Arg": JSON.stringify({ path: latest.path_lower }).replace(/[\u007f-￿]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`),
  },
});
if (!download.ok || !download.body) {
  console.error(`Не вдалося завантажити архів: HTTP ${download.status}`);
  process.exit(1);
}
fs.mkdirSync(outDir, { recursive: true });
const target = path.join(outDir, latest.name);
await pipeline(Readable.fromWeb(download.body), fs.createWriteStream(target));
if (fs.statSync(target).size !== latest.size) {
  console.error("Розмір завантаженого архіву не збігається з Dropbox.");
  process.exit(1);
}
console.log(target);
