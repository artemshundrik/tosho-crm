/**
 * Спільна мова сторінок для замовника: tosho.pro/a/… (погодження) і
 * tosho.pro/f/… (файли).
 *
 * ФІРМОВІ КОЛЬОРИ — З ЛОГОТИПА, А НЕ З CRM. Логотип ToSho чорно-білий із
 * рожевою «пігулкою» agency (#E6007E). Синій бренд CRM — колір інтерфейсу для
 * співробітників, замовник його ніде більше не бачить (рішення Артема,
 * 07.12.2026, варіант «Чорна шапка»). Рожевий на білому тексті дає лише 4.6:1,
 * тож для дрібного тексту на білому — темніший #B0136B, як у PDF-пропозиції.
 *
 * ШРИФТ — Inter, той самий, що в CRM; файли лежать у /share/vendor (копіює
 * scripts/copy-share-assets.mjs).
 */

export const BRAND_FONT_PRELOAD = `<link rel="preload" href="/share/vendor/inter-cyrillic.woff2" as="font" type="font/woff2" crossorigin>`;

export const BRAND_BASE_CSS = `
@font-face{font-family:Inter;src:url(/share/vendor/inter-cyrillic.woff2) format("woff2");font-weight:100 900;font-display:swap;unicode-range:U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116}
@font-face{font-family:Inter;src:url(/share/vendor/inter-latin.woff2) format("woff2");font-weight:100 900;font-display:swap;unicode-range:U+0000-00FF,U+2000-206F,U+20AC,U+2122,U+2212}
*{box-sizing:border-box}
[hidden]{display:none!important}
:root{color-scheme:light;--ink:#0E0E10;--muted:#6B6C72;--soft:#A1A1AA;--line:#E4E4E7;--plate:#F4F4F5;--pink:#E6007E;--pink-text:#B0136B;--ok:#026A46;--ok-soft:#E6F4EE}
body{margin:0;background:#fff;color:var(--ink);font:16px/1.5 Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;-webkit-font-smoothing:antialiased;font-feature-settings:"cv11"}
a{color:inherit}
.wrap{max-width:1200px;margin:0 auto;padding-left:40px;padding-right:40px}
.tnum{font-variant-numeric:tabular-nums}
.eb{font-size:11px;font-weight:600;letter-spacing:.14em;text-transform:uppercase;color:var(--muted)}
.band{background:var(--ink);color:#fff}
.band .eb{color:var(--soft)}
.band-top{display:flex;align-items:center;justify-content:space-between;gap:16px;min-height:88px}
.band-logo{display:block;height:34px;width:auto}
.chip{display:inline-flex;align-items:center;gap:6px;background:var(--pink);color:#fff;font-size:13px;font-weight:600;line-height:1;padding:8px 13px;border-radius:999px;transform:rotate(-4deg);transform-origin:left center}
.chip.done{background:#fff;color:var(--ink)}
.chip svg{width:14px;height:14px}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:52px;padding:0 22px;border:0;border-radius:12px;background:var(--ink);color:#fff;font:inherit;font-size:15.5px;font-weight:600;line-height:1.2;cursor:pointer;text-decoration:none;transition:background-color .15s ease,box-shadow .15s ease}
.btn:hover{background:#2A2A2E}
.btn:disabled{cursor:progress;opacity:.7}
.btn svg{width:18px;height:18px;flex:none}
.btn.out{background:#fff;color:var(--ink);box-shadow:inset 0 0 0 1.5px #D4D4D8}
.btn.out:hover{box-shadow:inset 0 0 0 1.5px var(--ink)}
.btn.block{display:flex;width:100%}
:is(a,button,input,textarea,label):focus-visible{outline:2px solid var(--pink);outline-offset:2px}
.foot{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:16px 24px;margin-top:64px;padding-top:24px;padding-bottom:40px;border-top:1px solid var(--line)}
.foot-logo{display:block;height:16px;width:auto}
.motto{margin-top:8px;font-size:12px;font-weight:700;letter-spacing:.06em}
.foot p{margin:3px 0 0;font-size:12.5px;color:var(--muted);max-width:52ch}
@media(max-width:720px){
.wrap{padding-left:18px;padding-right:18px}
.band-top{min-height:64px}
.band-logo{height:24px}
.band-top .eb{display:none}
.foot{margin-top:40px;padding-bottom:120px}
}
@media(prefers-reduced-motion:reduce){*{transition:none!important}}
`;

export const LOGO_ON_DARK = `<img class="band-logo" src="/brand/logo/logo-dark.svg" alt="ToSho" width="131" height="34">`;
export const LOGO_FOOT = `<img class="foot-logo" src="/brand/logo/logo-light.svg" alt="ToSho" width="62" height="16">`;

export const CHECK_ICON = `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>`;

/** Підвал, як у PDF-пропозиції: девіз і що ми робимо. */
export function brandFooter(right: string): string {
  return `<footer class="wrap"><div class="foot"><div>${LOGO_FOOT}<div class="motto">ІДЕЯ. ДИЗАЙН. ВИРОБНИЦТВО.</div><p>ToSho бере на себе весь процес: підбір, дизайн і макети, брендування, виробництво, пакування та логістику.</p></div>${right}</div></footer>`;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
