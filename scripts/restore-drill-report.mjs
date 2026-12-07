#!/usr/bin/env node
/**
 * Навчальне відновлення, крок 3: короткий звіт людською мовою в Telegram.
 *
 * Читає звіт scripts/restore-drill-verify.sh (або той, що лишив крок
 * завантаження), складає текст і шле його тим, хто отримує тривоги сторожа
 * (WATCHDOG_CHAT_IDS). Без секретів Telegram просто друкує текст у журнал.
 *
 * Використання: node scripts/restore-drill-report.mjs report.json
 */
import fs from "node:fs";

export function buildDrillMessage(report, runUrl) {
  const lines = [];
  if (!report) {
    lines.push("🔴 Перевірка бекапу не відбулась: звіту немає.");
  } else if (report.ok) {
    const c = report.counts ?? {};
    lines.push("🟢 Перевірка бекапу: база з нього відновлюється.");
    lines.push("");
    lines.push(`📦 Архів: ${report.archive}`);
    lines.push(`• прорахунків: ${c.quotes}`);
    lines.push(`• замовлень: ${c.orders}`);
    lines.push(`• замовників: ${c.customers}`);
    if (typeof report.dataLagHours === "number") lines.push(`• останній запис у журналі дій: за ${report.dataLagHours} год до бекапу`);
    lines.push(`• помилок відновлення: ${report.restoreErrors ?? 0}`);
  } else {
    lines.push("🔴 Перевірка бекапу НЕ пройшла.");
    lines.push("");
    if (report.archive) lines.push(`📦 Архів: ${report.archive}`);
    if (report.reason) lines.push(`• ${report.reason}`);
    for (const problem of report.problems ?? []) lines.push(`• ${problem}`);
    lines.push("");
    lines.push("Бойова база в порядку: перевірка працює на окремій тимчасовій копії. Але на цей бекап зараз покладатися не можна — передайте розробнику.");
  }
  if (runUrl) {
    lines.push("");
    lines.push(`🔗 ${runUrl}`);
  }
  return lines.join("\n");
}

const isMain = import.meta.url === `file://${process.argv[1]}`;
if (isMain) {
  let report = null;
  try {
    report = JSON.parse(fs.readFileSync(process.argv[2] ?? "report.json", "utf8"));
  } catch {
    report = null;
  }
  const text = buildDrillMessage(report, process.env.RUN_URL);
  console.log(text);
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const ids = (process.env.WATCHDOG_CHAT_IDS ?? "").split(",").map((id) => id.trim()).filter(Boolean);
  if (!token || ids.length === 0) {
    console.log("Секрети Telegram не налаштовані — повідомлення лише в журналі.");
  } else {
    for (const chatId of ids) {
      const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
      }).catch(() => null);
      if (!response?.ok) console.log(`Не вдалося надіслати в чат ${chatId}.`);
    }
  }
  process.exit(report?.ok ? 0 : 1);
}
