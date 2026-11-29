import { getRunCostTotal, pickApprovedRun } from "@/lib/quoteRuns";
import { isQuoteItemIncluded } from "@/lib/quoteItemApproval";

/**
 * «Пораховано» не можна з нульовою собівартістю (REQ-289).
 *
 * Менеджер бачить «Пораховано» й іде до клієнта — а в тиражі ні вартості
 * товару, ні нанесення, ні логістики, і ціна порахована від нуля.
 *
 * Дзеркало в базі — scripts/quote-status-zero-cost-gate.sql: там те саме
 * правило стоїть у tosho.set_quote_status і ловить канбан та масову зміну.
 * Міняєш правило тут — міняй і там.
 */

const ZERO_COST_GATED_STATUSES = new Set(["estimated", "awaiting_approval", "approved"]);

/** Рух назад і скасування не блокуються: замкнути людину в статусі гірше. */
export function isZeroCostGatedStatus(status: string): boolean {
  return ZERO_COST_GATED_STATUSES.has(status);
}

type ZeroCostRun = {
  id?: string | null;
  quote_item_id?: string | null;
  quantity?: number | null;
  unit_price_model?: number | null;
  unit_price_print?: number | null;
  logistics_cost?: number | null;
  is_approved?: boolean;
};

const isZeroCost = (run: ZeroCostRun) => getRunCostTotal(run) <= 0;

/**
 * Тиражі, через які перехід у `nextStatus` заборонено.
 *
 * Лише тиражі з кількістю > 0: тираж із нулем інтерфейс ховає, і блокувати
 * через невидимий рядок не можна. Для «Затверджено» — лише те, що взяв клієнт:
 * позиції без відмови, у кожній обраний тираж (`pickApprovedRun`). Позиція, де
 * тиражів кілька й жоден не позначений, пропускається — вибору ще нема, її
 * ловить блокер замовлення.
 */
export function findZeroCostRuns<R extends ZeroCostRun>(params: {
  nextStatus: string;
  runs: R[];
  items: { id: string; is_approved?: boolean | null }[];
}): R[] {
  if (!isZeroCostGatedStatus(params.nextStatus)) return [];
  const visible = params.runs.filter((run) => (Number(run.quantity) || 0) > 0);
  if (params.nextStatus !== "approved") return visible.filter(isZeroCost);

  const declined = new Set(params.items.filter((item) => !isQuoteItemIncluded(item)).map((item) => item.id));
  const groups = new Map<string, R[]>();
  visible.forEach((run, index) => {
    if (run.quote_item_id && declined.has(run.quote_item_id)) return;
    const key = run.quote_item_id ? `item:${run.quote_item_id}` : `run:${run.id ?? index}`;
    groups.set(key, [...(groups.get(key) ?? []), run]);
  });
  const found: R[] = [];
  for (const runs of groups.values()) {
    const picked = pickApprovedRun(runs);
    if (picked && isZeroCost(picked)) found.push(picked);
  }
  return found;
}

/** Текст причини — і в тост, і в меню статусу. Вносить вартість PM, не менеджер. */
export function zeroCostGateMessage(found: { label: string; quantity: number }[]): string {
  const count = found.length;
  const list = found.map((run) => `${run.label} — ${run.quantity} шт`).join(", ");
  return `Немає собівартості в ${count} ${count === 1 ? "тиражі" : "тиражах"}: ${list}. Попросіть проєктного менеджера внести вартість товару й нанесення.`;
}

/** Заголовок тосту — той самий, що й у гейті сторінки. */
export const ZERO_COST_GATE_TITLE = "Собівартість не внесена";

/** Текст, коли переліку тиражів під рукою нема (канбан, масова, швидкий перегляд). */
export const ZERO_COST_ERROR_MESSAGE =
  "Собівартість не внесена: у тиражі немає вартості товару й нанесення. Попросіть проєктного менеджера внести її.";

/** База відмовила (hint `zero_cost_runs`) — перекладено в одному місці, setQuoteStatus. */
export class QuoteZeroCostError extends Error {
  quoteId?: string;
  constructor(message = ZERO_COST_ERROR_MESSAGE, quoteId?: string) {
    super(message);
    this.name = "QuoteZeroCostError";
    this.quoteId = quoteId;
  }
}

/**
 * Причина для конкретного статусу — або null. Підпис тиражу — назва позиції.
 * Сторінка передає ЗБЕРЕЖЕНІ тиражі: база перевіряє саме їх, і гейт не має
 * розходитись із нею, поки автозбереження в дорозі.
 */
export function describeZeroCostGate(params: {
  nextStatus: string;
  runs: ZeroCostRun[];
  items: { id: string; title?: string | null; is_approved?: boolean | null }[];
}): string | null {
  const found = findZeroCostRuns(params);
  if (found.length === 0) return null;
  const titles = new Map(params.items.map((item) => [item.id, item.title]));
  return zeroCostGateMessage(
    found.map((run) => ({
      label: (run.quote_item_id && titles.get(run.quote_item_id)) || "Тираж",
      quantity: Number(run.quantity) || 0,
    }))
  );
}
