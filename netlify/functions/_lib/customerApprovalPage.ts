/**
 * Сторінка погодження для замовника: tosho.pro/a/<code>.
 *
 * ЧОМУ ЗВИЧАЙНИЙ HTML, А НЕ МАРШРУТ CRM — та сама причина, що в сторінки
 * файлів (fileSharePage.ts): месенджер будує картку з мета-тегів, а замовникові
 * нема чого вантажити застосунок. Скрипт /share/approval-page.js лише додає
 * позначки на макеті, вибір тиражу й відправку рішення.
 *
 * Вигляд — варіант «Чорна шапка», обраний Артемом 07.12.2026.
 */

import type { ApprovalOffer } from "./customerApproval";
import { formatMoney, offerTotal } from "./customerApproval";
import {
  BRAND_BASE_CSS,
  BRAND_FONT_PRELOAD,
  CHECK_ICON,
  LOGO_ON_DARK,
  brandFooter,
  escapeHtml,
} from "./customerPageBrand";

export type ApprovalPageStatus = "pending" | "approved" | "changes" | "revoked";

export type ApprovalPageFile = {
  name: string;
  hasPreview: boolean;
};

export type ApprovalPageInput = {
  code: string;
  baseUrl: string;
  title: string;
  customerName: string | null;
  quoteNumber: string | null;
  versionLabel: string | null;
  status: ApprovalPageStatus;
  decidedAt: string | null;
  decidedByName: string | null;
  /** Що замовник написав, коли просив правки (для показу після рішення). */
  decidedComment: string | null;
  decidedPins: Array<{ file: number; x: number; y: number; text: string }>;
  decidedRunChoice: Array<{ itemId: string; runId: string }>;
  expiresAt: string;
  managerName: string | null;
  managerPhone: string | null;
  hasManagerPhoto: boolean;
  files: ApprovalPageFile[];
  /** Знімок КП; адреси фото позицій уже готові до показу (або порожні). */
  offer: (Omit<ApprovalOffer, "items"> & { items: Array<ApprovalOffer["items"][number] & { imageSrc: string }> }) | null;
};

const KYIV = "Europe/Kyiv";
const formatDay = (iso: string) =>
  new Intl.DateTimeFormat("uk-UA", { day: "numeric", month: "long", timeZone: KYIV }).format(new Date(iso));
const formatMoment = (iso: string) =>
  new Intl.DateTimeFormat("uk-UA", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: KYIV }).format(
    new Date(iso)
  );

/** Назва для людини: без розширення й підкреслень. */
const displayName = (name: string) => name.replace(/\.[a-z0-9]{1,5}$/i, "").replace(/[_\s]+/g, " ").trim() || name;

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => Array.from(part)[0]?.toUpperCase() ?? "")
    .join("") || "T";

const itemInitials = (name: string) =>
  name
    .replace(/[«»"'()]/g, "")
    .split(/\s+/)
    .filter((part) => part.length > 1)
    .slice(0, 2)
    .map((part) => Array.from(part)[0]?.toUpperCase() ?? "")
    .join("");

const STYLE = `${BRAND_BASE_CSS}
.band-head{display:flex;align-items:flex-end;justify-content:space-between;gap:32px;padding:18px 0 44px}
.band-head h1{margin:14px 0 0;font-size:clamp(28px,3.4vw,42px);line-height:1.08;letter-spacing:-.022em;font-weight:700;overflow-wrap:anywhere}
.band-sub{margin-top:8px;color:var(--soft);font-size:17px}
.band-sum{text-align:right;flex:none}
.band-sum b{display:block;margin-top:8px;font-size:clamp(32px,3.6vw,46px);line-height:1;letter-spacing:-.03em;font-weight:700}
.band-sum span{display:block;margin-top:8px;color:var(--soft);font-size:13px}
.grid{display:grid;grid-template-columns:minmax(0,1fr) 390px;gap:48px;padding-top:36px}
.grid.solo{grid-template-columns:minmax(0,720px);justify-content:center}
.side{display:flex;flex-direction:column;gap:28px;align-self:start;position:sticky;top:24px}
.solo .side{position:static}
.tabs{display:flex;flex-wrap:wrap;gap:4px 22px;margin:10px 0 14px}
.tab{padding:0 0 8px;border:0;border-bottom:2px solid transparent;background:none;color:var(--muted);font:inherit;font-size:14px;cursor:pointer;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tab[aria-selected=true]{color:var(--ink);font-weight:600;border-color:var(--pink)}
.stage{position:relative;display:flex;align-items:center;justify-content:center;min-height:320px;padding:28px;background:var(--plate);border-radius:20px}
.shot{position:relative;display:inline-block;max-width:100%;line-height:0}
.shot img{display:block;max-width:100%;max-height:68vh;width:auto;height:auto;border-radius:6px}
.shot.marking{cursor:crosshair}
.noprev{padding:56px 12px;line-height:1.5;color:var(--muted);text-align:center;font-size:15px}
.pin{position:absolute;width:30px;height:30px;margin:-30px 0 0 -2px;border:2px solid #fff;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:var(--pink);color:#fff;box-shadow:0 6px 14px rgba(230,0,126,.35);display:grid;place-items:center;font-size:13px;font-weight:700;line-height:1;cursor:pointer;padding:0}
.pin span{transform:rotate(45deg)}
.pin-note{position:absolute;z-index:2;width:min(260px,70vw);margin-top:8px;padding:10px 12px;background:#fff;border-radius:12px;box-shadow:0 10px 30px rgba(14,14,16,.16);font-size:13.5px;line-height:1.4}
.pin-note b{color:var(--pink-text)}
.pin-note textarea{display:block;width:100%;min-height:64px;margin-top:6px;padding:8px;border:1px solid var(--line);border-radius:8px;font:inherit;font-size:14px;resize:vertical}
.pin-note .row{display:flex;justify-content:flex-end;gap:8px;margin-top:8px}
.mini{min-height:36px;padding:0 12px;border-radius:9px;font-size:13.5px}
.hint{display:flex;align-items:center;gap:8px;margin-top:12px;color:var(--muted);font-size:13.5px}
.hint i{flex:none;width:8px;height:8px;border-radius:50%;background:var(--pink)}
.items{margin-top:4px}
.item{display:flex;gap:16px;padding:18px 0;border-top:1px solid var(--line)}
.item:first-child{border-top:0;padding-top:10px}
.ph{flex:none;width:76px;height:76px;border-radius:10px;background:var(--plate);display:grid;place-items:center;overflow:hidden;color:var(--muted);font-weight:700}
.ph img{width:100%;height:100%;object-fit:contain}
.num{font-size:11px;font-weight:700;letter-spacing:.12em;color:var(--pink-text)}
.nm{margin-top:3px;font-size:16px;font-weight:600;line-height:1.3;overflow-wrap:anywhere}
.sp{margin-top:2px;color:var(--muted);font-size:13px;overflow-wrap:anywhere}
.runs{display:flex;flex-direction:column;gap:6px;margin:10px 0 0;padding:0;border:0;min-width:0}
.run{display:grid;grid-template-columns:18px minmax(0,1fr) auto auto;align-items:center;gap:12px;padding:9px 12px;border:1px solid var(--line);border-radius:10px;font-size:14px;cursor:pointer}
.run input{width:16px;height:16px;margin:0;accent-color:var(--ink)}
.run:has(input:checked){border-color:var(--ink);box-shadow:inset 0 0 0 1px var(--ink)}
.run.single{grid-template-columns:minmax(0,1fr) auto auto;background:var(--plate);border-color:transparent;cursor:default}
.run span{white-space:nowrap}
.run .u{color:var(--muted)}
.run b{font-weight:650}
.decide{display:flex;flex-direction:column;gap:10px}
.mgr{display:flex;align-items:center;gap:12px}
.face{flex:none;width:44px;height:44px;border-radius:50%;background:var(--ink);color:#fff;display:grid;place-items:center;font-size:15px;font-weight:650;object-fit:cover}
.mgr b{display:block;font-size:15px}
.mgr small{display:block;color:var(--muted);font-size:13px}
.mgr a{color:inherit}
.result{padding:18px;border-radius:14px;background:var(--plate)}
.result.ok{background:var(--ok-soft)}
.result h2{margin:0;font-size:17px;line-height:1.3}
.result p{margin:6px 0 0;color:var(--muted);font-size:14px;white-space:pre-line;overflow-wrap:anywhere}
.result.ok h2{color:var(--ok)}
.sheet{position:fixed;inset:0;z-index:20;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(14,14,16,.5)}
.sheet-box{width:min(460px,100%);max-height:calc(100dvh - 40px);overflow:auto;padding:24px;background:#fff;border-radius:20px}
.sheet-box h2{margin:0;font-size:21px;letter-spacing:-.01em}
.sheet-box p{margin:6px 0 0;color:var(--muted);font-size:14.5px}
.field{display:block;margin-top:16px;font-size:13px;font-weight:600}
.field input,.field textarea{display:block;width:100%;margin-top:6px;padding:12px 14px;border:1.5px solid #D4D4D8;border-radius:10px;font:inherit;font-size:16px;font-weight:400}
.field textarea{min-height:110px;resize:vertical}
.field input:focus,.field textarea:focus{outline:none;border-color:var(--ink)}
.field[data-invalid] input,.field[data-invalid] textarea{border-color:#C8102E}
.err{margin:10px 0 0;color:#C8102E;font-size:13.5px}
.pins-sum{margin:14px 0 0;padding:0;list-style:none;font-size:14px}
.pins-sum li{display:flex;gap:8px;padding:6px 0;border-top:1px solid var(--line)}
.pins-sum b{color:var(--pink-text)}
.sheet-actions{display:flex;flex-direction:column;gap:8px;margin-top:20px}
.marking-bar{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:12px;padding:10px 14px;border-radius:12px;background:var(--ink);color:#fff;font-size:14px}
.marking-bar .btn{min-height:36px;padding:0 14px;font-size:13.5px;background:var(--pink)}
.mbar{display:none}
@media(max-width:860px){
.band-head{flex-direction:column;align-items:flex-start;gap:18px;padding:6px 0 28px}
.band-sum{text-align:left}
.grid{grid-template-columns:minmax(0,1fr);gap:32px;padding-top:24px}
.side{position:static}
.stage{min-height:240px;padding:16px;border-radius:16px}
.shot img{max-height:56vh}
.ph{width:52px;height:52px}
.item{gap:12px}
.run{gap:8px;padding:9px 10px}
.decide.desk{display:none}
.mbar{position:fixed;left:0;right:0;bottom:0;z-index:10;display:flex;gap:8px;padding:10px 18px calc(12px + env(safe-area-inset-bottom));background:rgba(255,255,255,.96);backdrop-filter:blur(10px);border-top:1px solid var(--line)}
.mbar .btn{flex:1;min-height:50px}
.mbar .out{flex:0 0 38%}
.sheet{align-items:flex-end;padding:0}
.sheet-box{border-radius:20px 20px 0 0;max-height:92dvh;padding-bottom:calc(24px + env(safe-area-inset-bottom))}
}
`;

const PIN_SVG_HINT = "Торкніться макета, щоб залишити позначку з правкою";

function statusChip(input: ApprovalPageInput): string {
  if (input.status === "approved") {
    return `<span class="chip done">${CHECK_ICON}Погоджено ${input.decidedAt ? escapeHtml(formatDay(input.decidedAt)) : ""}</span>`;
  }
  if (input.status === "changes") return `<span class="chip done">Правки надіслано</span>`;
  if (input.status === "revoked") return `<span class="chip done">Є новіша версія</span>`;
  return `<span class="chip">Чекає вашого рішення</span>`;
}

function renderStage(input: ApprovalPageInput): string {
  if (input.files.length === 0) return "";
  const prefix = `/a/${input.code}`;
  const tabs =
    input.files.length > 1
      ? `<div class="tabs" role="tablist" aria-label="Макети">${input.files
          .map(
            (file, index) =>
              `<button class="tab" type="button" role="tab" data-tab="${index}" aria-selected="${index === 0}">${escapeHtml(displayName(file.name))}</button>`
          )
          .join("")}</div>`
      : `<div class="tabs"><span class="tab" aria-selected="true" style="cursor:default">${escapeHtml(
          input.versionLabel ? `${displayName(input.files[0].name)} · ${input.versionLabel}` : displayName(input.files[0].name)
        )}</span></div>`;
  const shots = input.files
    .map((file, index) => {
      const body = file.hasPreview
        ? `<img src="${prefix}/v/${index}" alt="${escapeHtml(displayName(file.name))}"${index > 0 ? ` loading="lazy"` : ""}>`
        : `<div class="noprev">Прев'ю для «${escapeHtml(displayName(file.name))}» немає.<br><a href="${prefix}/d/${index}">Завантажити файл</a></div>`;
      // Після правок показуємо позначки замовника на місці: видно, що саме просили.
      const pins = file.hasPreview
        ? input.decidedPins
            .map((pin, number) => ({ pin, number }))
            .filter(({ pin }) => pin.file === index)
            .map(
              ({ pin, number }) =>
                `<span class="pin" style="left:${(pin.x * 100).toFixed(1)}%;top:${(pin.y * 100).toFixed(1)}%;cursor:default" title="${escapeHtml(pin.text)}"><span>${number + 1}</span></span>`
            )
            .join("")
        : "";
      return `<div class="shot" data-shot="${index}"${index > 0 ? " hidden" : ""}>${body}${pins}</div>`;
    })
    .join("");
  const markable = input.status === "pending";
  return `<div class="eb">${input.offer ? "Макет на погодження" : "На погодження"}</div>${tabs}<div class="marking-bar" data-marking-bar hidden><span>Торкніться місця, яке треба змінити</span><button class="btn" type="button" data-done-marking>Готово</button></div><div class="stage" data-stage>${shots}</div>${
    markable ? `<div class="hint"><i></i>${PIN_SVG_HINT}</div>` : ""
  }`;
}

function renderItems(input: ApprovalPageInput, picked: Map<string, string>): string {
  const offer = input.offer;
  if (!offer) return "";
  const editable = input.status === "pending";
  const rows = offer.items
    .map((item, index) => {
      const photo = item.imageSrc
        ? `<img src="${escapeHtml(item.imageSrc)}" alt="" loading="lazy" referrerpolicy="no-referrer">`
        : escapeHtml(itemInitials(item.name));
      const spec = [item.description, item.methodsSummary, item.placementSummary].filter(Boolean).join(" · ");
      const unit = item.unit || "шт";
      const runs =
        item.runs.length === 1
          ? `<div class="run single"><span class="tnum">${item.runs[0].qty} ${escapeHtml(unit)}</span><span class="u tnum">${escapeHtml(
              formatMoney(item.runs[0].unitPrice, offer.currency)
            )}/${escapeHtml(unit)}</span><b class="tnum">${escapeHtml(formatMoney(item.runs[0].lineTotal, offer.currency))}</b></div>`
          : `<fieldset class="runs"><legend class="eb" style="margin-bottom:6px">Оберіть тираж</legend>${item.runs
              .map((run) => {
                const checked = picked.get(item.id) === run.id;
                return `<label class="run"><input type="radio" name="run-${escapeHtml(item.id)}" value="${escapeHtml(run.id)}" data-item="${escapeHtml(
                  item.id
                )}" data-total="${run.lineTotal}"${checked ? " checked" : ""}${editable ? "" : " disabled"}><span class="tnum">${run.qty} ${escapeHtml(
                  unit
                )}</span><span class="u tnum">${escapeHtml(formatMoney(run.unitPrice, offer.currency))}/${escapeHtml(unit)}</span><b class="tnum">${escapeHtml(
                  formatMoney(run.lineTotal, offer.currency)
                )}</b></label>`;
              })
              .join("")}</fieldset>`;
      return `<div class="item"><div class="ph">${photo}</div><div style="flex:1;min-width:0"><div class="num">${String(index + 1).padStart(2, "0")}</div><div class="nm">${escapeHtml(
        item.name
      )}</div>${spec ? `<div class="sp">${escapeHtml(spec)}</div>` : ""}${runs}</div></div>`;
    })
    .join("");
  return `<div><div class="eb" style="margin-bottom:4px">Що входить</div><div class="items">${rows}</div></div>`;
}

function renderManager(input: ApprovalPageInput): string {
  const name = input.managerName?.trim();
  if (!name) return "";
  const face = input.hasManagerPhoto
    ? `<img class="face" src="/a/${input.code}/m" alt="" width="44" height="44">`
    : `<div class="face" aria-hidden="true">${escapeHtml(initials(name))}</div>`;
  const phone = input.managerPhone?.trim();
  const phoneLink = phone ? ` · <a href="tel:${escapeHtml(phone.replace(/[^\d+]/g, ""))}">${escapeHtml(phone)}</a>` : "";
  return `<div class="mgr">${face}<div><b>${escapeHtml(name)}</b><small>Ваш менеджер${phoneLink}</small></div></div>`;
}

function renderResult(input: ApprovalPageInput): string {
  const who = input.decidedByName ? ` · ${escapeHtml(input.decidedByName)}` : "";
  const when = input.decidedAt ? escapeHtml(formatMoment(input.decidedAt)) : "";
  if (input.status === "approved") {
    return `<div class="result ok" role="status"><h2>Дякуємо, погоджено</h2><p>${when}${who}\nМенеджер уже отримав сповіщення й напише вам щодо наступного кроку.</p></div>`;
  }
  if (input.status === "changes") {
    const pins = input.decidedPins.length
      ? `<ul class="pins-sum">${input.decidedPins.map((pin, index) => `<li><b>${index + 1}</b><span>${escapeHtml(pin.text)}</span></li>`).join("")}</ul>`
      : "";
    const comment = input.decidedComment ? `\n«${escapeHtml(input.decidedComment)}»` : "";
    return `<div class="result" role="status"><h2>Правки надіслано</h2><p>${when}${who}${comment}\nДизайнер уже бачить їх. Нову версію надішлемо окремим посиланням.</p>${pins}</div>`;
  }
  return `<div class="result" role="status"><h2>Це вже не остання версія</h2><p>Ми надіслали новішу. Попросіть менеджера про свіже посилання, якщо воно загубилось.</p></div>`;
}

export function renderApprovalPage(input: ApprovalPageInput): string {
  const prefix = `/a/${input.code}`;
  const absolute = `${input.baseUrl}${prefix}`;
  const offer = input.offer;
  const pending = input.status === "pending";

  const picked = new Map<string, string>();
  if (offer) {
    const chosen = new Map(input.decidedRunChoice.map((entry) => [entry.itemId, entry.runId]));
    for (const item of offer.items) {
      const run = item.runs.find((candidate) => candidate.id === chosen.get(item.id)) ?? item.runs[0];
      picked.set(item.id, run.id);
    }
  }
  const total = offer
    ? offerTotal(
        offer,
        [...picked.entries()].map(([itemId, runId]) => ({ itemId, runId }))
      )
    : 0;
  const multiRun = Boolean(offer?.items.some((item) => item.runs.length > 1));
  // Позиції з одним тиражем — стала частина суми; скрипт додає до неї обрані тиражі.
  const fixedTotal = offer
    ? offer.items.filter((item) => item.runs.length === 1).reduce((sum, item) => sum + item.runs[0].lineTotal, 0)
    : 0;
  const totalAttrs = offer ? ` data-total-out data-fixed="${fixedTotal}" data-currency="${escapeHtml(offer.currency)}"` : "";

  const metaParts = [
    input.quoteNumber ? `КП № ${input.quoteNumber}` : null,
    !input.quoteNumber && input.versionLabel ? input.versionLabel : null,
    offer?.validUntil ? `дійсна до ${offer.validUntil}` : null,
  ].filter(Boolean) as string[];

  const sum = offer
    ? `<div class="band-sum"><div class="eb">Разом${offer.vatNote ? ` ${escapeHtml(offer.vatNote)}` : ""}</div><b class="tnum"${totalAttrs}>${escapeHtml(formatMoney(total, offer.currency))}</b>${multiRun ? `<span>за обраними тиражами</span>` : ""}</div>`
    : input.versionLabel
      ? `<div class="band-sum"><div class="eb">Версія</div><b>${escapeHtml(input.versionLabel.replace(/^версія\s*/i, ""))}</b></div>`
      : "";

  const description = [
    offer ? formatMoney(total, offer.currency) : null,
    input.files.length ? (input.files.length === 1 ? "макет" : `${input.files.length} макети`) : null,
    input.managerName ? `менеджер ${input.managerName}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const fullTitle = escapeHtml(input.title);
  const head = [
    `<title>${fullTitle} · ToSho</title>`,
    `<meta property="og:type" content="article">`,
    `<meta property="og:site_name" content="ToSho">`,
    `<meta property="og:title" content="${fullTitle} · на погодження">`,
    `<meta property="og:description" content="${escapeHtml(description)}">`,
    `<meta property="og:url" content="${escapeHtml(absolute)}">`,
    input.files.some((file) => file.hasPreview)
      ? `<meta property="og:image" content="${escapeHtml(`${absolute}/c`)}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta name="twitter:card" content="summary_large_image">`
      : "",
    // Скрипт і після рішення: перемикати макети треба й тоді.
    `<script type="module" src="/share/approval-page.js"></script>`,
  ].join("");

  const stage = renderStage(input);
  const items = renderItems(input, picked);
  const decide = pending
    ? `<div class="decide desk"><button class="btn block" type="button" data-approve>${CHECK_ICON}Погоджую</button><button class="btn out block" type="button" data-changes>Потрібні правки</button></div>`
    : renderResult(input);

  const main = stage
    ? `<main class="wrap grid"><div>${stage}</div><aside class="side">${items}${decide}${renderManager(input)}</aside></main>`
    : `<main class="wrap grid solo"><div class="side">${items}${decide}${renderManager(input)}</div></main>`;

  const sheets = pending
    ? `<div class="sheet" data-sheet="approve" hidden role="dialog" aria-modal="true" aria-labelledby="approve-title"><form class="sheet-box" data-form="approve" novalidate><h2 id="approve-title">Погодити ${offer ? "пропозицію" : "макет"}?</h2><p>${
        offer ? `Сума: <b class="tnum"${totalAttrs}>${escapeHtml(formatMoney(total, offer.currency))}</b>. ` : ""
      }Менеджер отримає сповіщення одразу.</p><label class="field">Ваше ім'я<input name="name" autocomplete="name" maxlength="120" required></label><p class="err" data-error hidden></p><div class="sheet-actions"><button class="btn block" type="submit">${CHECK_ICON}Підтверджую</button><button class="btn out block" type="button" data-close>Скасувати</button></div></form></div>
<div class="sheet" data-sheet="changes" hidden role="dialog" aria-modal="true" aria-labelledby="changes-title"><form class="sheet-box" data-form="changes" novalidate><h2 id="changes-title">Що змінити?</h2><p>${
        input.files.some((file) => file.hasPreview) ? "Можна позначити місця прямо на макеті, а тут описати загальне." : "Опишіть, що треба змінити."
      }</p>${
        input.files.some((file) => file.hasPreview)
          ? `<button class="btn out block" type="button" data-start-marking style="margin-top:14px">Позначити на макеті</button><ul class="pins-sum" data-pins-sum hidden></ul>`
          : ""
      }<label class="field">Коментар<textarea name="comment" maxlength="4000" placeholder="Наприклад: логотип більший, нитки білі замість бежевих"></textarea></label><label class="field">Ваше ім'я<input name="name" autocomplete="name" maxlength="120" required></label><p class="err" data-error hidden></p><div class="sheet-actions"><button class="btn block" type="submit">Надіслати правки</button><button class="btn out block" type="button" data-close>Скасувати</button></div></form></div>
<div class="mbar"><button class="btn out" type="button" data-changes>Правки</button><button class="btn" type="button" data-approve>${CHECK_ICON}Погоджую</button></div>
<noscript><div class="wrap"><p class="eb">Щоб погодити, увімкніть JavaScript або напишіть менеджеру.</p></div></noscript>`
    : "";

  const footRight = `<div class="eb" style="letter-spacing:.08em">${
    pending ? `Посилання діє до ${escapeHtml(formatDay(input.expiresAt))}` : input.quoteNumber ? `КП № ${escapeHtml(input.quoteNumber)}` : ""
  }</div>`;

  const body = `<header class="band"><div class="wrap"><div class="band-top">${LOGO_ON_DARK}${
    metaParts.length ? `<span class="eb">${escapeHtml(metaParts.join(" · "))}</span>` : ""
  }</div><div class="band-head"><div>${statusChip(input)}<h1>${fullTitle}</h1>${
    input.customerName ? `<div class="band-sub">для ${escapeHtml(input.customerName)}</div>` : ""
  }</div>${sum}</div></div></header>${main}${brandFooter(footRight)}${sheets}`;

  return `<!doctype html><html lang="uk"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="robots" content="noindex"><meta name="theme-color" content="#0E0E10">${BRAND_FONT_PRELOAD}${head}<style>${STYLE}</style></head><body data-code="${escapeHtml(
    input.code
  )}">${body}</body></html>`;
}

export function renderApprovalUnavailablePage(): string {
  return `<!doctype html><html lang="uk"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Посилання не діє · ToSho</title><style>${BRAND_BASE_CSS}</style></head><body><header class="band"><div class="wrap"><div class="band-top">${LOGO_ON_DARK}</div></div></header><main class="wrap" style="text-align:center;padding-top:96px;padding-bottom:96px"><h1 style="margin:0;font-size:32px;letter-spacing:-.02em">Посилання більше не діє</h1><p style="margin:10px 0 0;color:var(--muted);font-size:17px">Напишіть своєму менеджеру, і ми надішлемо нове.</p></main>${brandFooter("")}</body></html>`;
}
