/**
 * Посилання на товар у дизайн-задачі без прорахунку (`metadata.product_url`).
 *
 * Доти менеджери дописували «Посилання на товар: …» рядком у ТЗ — дизайнер
 * мусив вишукувати його в тексті, а відкрити кліком не міг. Тепер це окреме
 * поле, і на сторінці задачі воно стає кнопкою.
 *
 * Голий домен (`avanprint.ua/…`) доповнюємо `https://`, рекламний хвіст
 * зрізаємо, а все, що не http(s) — `javascript:`, текст із пробілами, — не
 * приймаємо: це значення стане `href`.
 */
import { normalizeSiteUrl } from "@/lib/inputFormat";
import { normalizeProductUrl } from "@/features/quotes/quote-import/productUrl";

export function toDesignTaskProductUrl(raw: string | null | undefined): string | null {
  const withProtocol = normalizeSiteUrl(raw ?? "");
  if (!withProtocol || /\s/.test(withProtocol)) return null;
  let parsed: URL;
  try {
    parsed = new URL(withProtocol);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
  if (!parsed.hostname.includes(".")) return null;
  return normalizeProductUrl(withProtocol);
}

export function readDesignTaskProductUrl(metadata: Record<string, unknown> | null | undefined): string | null {
  const value = metadata?.product_url;
  return typeof value === "string" ? toDesignTaskProductUrl(value) : null;
}
