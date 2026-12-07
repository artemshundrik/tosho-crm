import type { CommercialSeller } from "@/features/quotes/commercial-document/document";
import type { OrderExecutor } from "@/features/orders/orderExecutor";
import type { OrderLegalEntityOption } from "@/features/orders/orderLegalEntityQueries";
import { supabase } from "@/lib/supabaseClient";

/**
 * Юр. особа-продавець на прорахунку (власник, 07.12.2026): «окреме поле
 * обов'язковим до відправлення при створенні КП».
 *
 * Довідник той самий, що й на замовленні — `list_order_legal_entities()`
 * (scripts/orders-our-legal-entity.sql). Колонка — `quotes.seller_legal_entity_id`
 * (scripts/quote-seller-legal-entity.sql).
 *
 * ДОКИ МІГРАЦІЇ НЕМАЄ, ПОЛЕ МОВЧИТЬ. Колонку читаємо окремим запитом, а не в
 * `getQuoteSummary`: інакше незастосований SQL поклав би картку прорахунку.
 * Без колонки або без жодної юрособи в довіднику надсилання не блокується —
 * вимагати те, чого неможливо обрати, означало б зупинити продажі.
 */

const SELLER_COLUMN = "seller_legal_entity_id";

const isMissingColumn = (message: string | undefined) =>
  new RegExp(`${SELLER_COLUMN}|column|schema cache`, "i").test(message ?? "");

export const SELLER_REQUIRED_MESSAGE = "Оберіть юр. особу-продавця — без неї КП не надсилається.";

export const sellerFromExecutor = (executor: OrderExecutor): CommercialSeller => ({
  name: executor.shortName || executor.companyName,
  details: [
    executor.taxId ? `${executor.taxIdLabel} ${executor.taxId}` : "",
    executor.vatPayer ? "платник ПДВ" : "без ПДВ",
  ]
    .filter(Boolean)
    .join(" · "),
});

/**
 * Продавці прорахунків. `null` — колонки ще немає (міграцію не застосовано):
 * тоді поле ховається, а надсилання йде як раніше.
 */
export async function fetchQuoteSellerIds(quoteIds: readonly string[]): Promise<Map<string, string | null> | null> {
  if (quoteIds.length === 0) return new Map();
  const { data, error } = await supabase
    .schema("tosho")
    .from("quotes")
    .select(`id,${SELLER_COLUMN}`)
    .in("id", [...quoteIds]);
  if (error) {
    if (isMissingColumn(error.message)) return null;
    throw new Error(error.message, { cause: error });
  }
  const rows = (data ?? []) as unknown as Array<{ id: string; seller_legal_entity_id: string | null }>;
  return new Map(rows.map((row) => [row.id, row.seller_legal_entity_id ?? null]));
}

/** Продавець одного прорахунку для нового замовлення; збій — null (тоді як раніше). */
export async function fetchQuoteSellerId(quoteId: string): Promise<string | null> {
  try {
    return (await fetchQuoteSellerIds([quoteId]))?.get(quoteId) ?? null;
  } catch {
    return null;
  }
}

export async function saveQuoteSeller(params: { teamId: string; quoteId: string; sellerId: string | null }) {
  const { error } = await supabase
    .schema("tosho")
    .from("quotes")
    .update({ [SELLER_COLUMN]: params.sellerId } as never)
    .eq("team_id", params.teamId)
    .eq("id", params.quoteId);
  if (error) throw new Error(error.message || "Не вдалося зберегти юр. особу-продавця.", { cause: error });
}

export type OfferSellerResolution = { seller: CommercialSeller | null; issue: string | null };

/**
 * Від кого КП і чи можна його віддавати. Чиста функція: її ділять вікно
 * надсилання (один прорахунок) і КП з набору (кілька).
 *
 * У наборі продавець мусить бути ОДИН: документ з однією шапкою не може бути
 * водночас від ТОВ і від ФОП — ПДВ у цінах різний.
 */
export function resolveOfferSeller(params: {
  quotes: ReadonlyArray<{ id: string; number?: string | null }>;
  /** null — колонки немає. */
  sellerIds: ReadonlyMap<string, string | null> | null;
  options: readonly OrderLegalEntityOption[];
}): OfferSellerResolution {
  const { quotes, sellerIds, options } = params;
  if (!sellerIds || options.length === 0 || quotes.length === 0) return { seller: null, issue: null };

  const label = (quote: { id: string; number?: string | null }) => quote.number?.trim() || quote.id.slice(0, 8);
  const missing = quotes.filter((quote) => !sellerIds.get(quote.id));
  if (missing.length > 0) {
    return {
      seller: null,
      issue:
        quotes.length === 1
          ? SELLER_REQUIRED_MESSAGE
          : `Не обрано юр. особу-продавця в ${missing.map(label).join(", ")}. Оберіть її в картці прорахунку.`,
    };
  }

  const ids = [...new Set(quotes.map((quote) => sellerIds.get(quote.id) as string))];
  if (ids.length > 1) {
    const names = ids.map((id) => options.find((option) => option.row.id === id)?.executor.shortName ?? "невідома");
    return {
      seller: null,
      issue: `У КП прорахунки від різних продавців (${names.join(", ")}). Оберіть одну юр. особу або надішліть окремими КП.`,
    };
  }

  const option = options.find((item) => item.row.id === ids[0]);
  if (!option) {
    return { seller: null, issue: "Обрану юр. особу-продавця вимкнено в довіднику — оберіть іншу." };
  }
  return { seller: sellerFromExecutor(option.executor), issue: null };
}
