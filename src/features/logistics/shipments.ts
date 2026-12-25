/**
 * Відправки розділу «Логістика»: типи, підписи й правила підрахунку. Без бази —
 * запити лежать у shipmentQueries.ts, тож це покрито тестами.
 */

export type ShipmentDirection = "client" | "contractor" | "supplier" | "sample" | "other";
export type ShipmentCarrier = "nova_poshta" | "taxi" | "cargo" | "pickup" | "other";
export type ShipmentStatus = "to_send" | "in_transit" | "received" | "problem" | "cancelled";
export type ShipmentPayer = "company" | "client";

export type Shipment = {
  id: string;
  orderId: string | null;
  direction: ShipmentDirection;
  title: string;
  destination: string | null;
  carrier: ShipmentCarrier;
  ttnNumber: string | null;
  status: ShipmentStatus;
  dueOn: string | null;
  shippedOn: string | null;
  receivedOn: string | null;
  /** null — ціни ще не знаємо. */
  cost: number | null;
  payer: ShipmentPayer;
  paidOn: string | null;
  notes: string | null;
  trackingStatus: string | null;
  trackingCode: string | null;
  trackingChangedAt: string | null;
  trackingCheckedAt: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
};

export const DIRECTION_LABELS: Record<ShipmentDirection, string> = {
  client: "Клієнту",
  contractor: "Підряднику",
  supplier: "Від постачальника",
  sample: "Зразки",
  other: "Інше",
};

export const CARRIER_LABELS: Record<ShipmentCarrier, string> = {
  nova_poshta: "Нова пошта",
  taxi: "Таксі",
  cargo: "Вантажне авто",
  pickup: "Самовивіз",
  other: "Інше",
};

export const STATUS_LABELS: Record<ShipmentStatus, string> = {
  to_send: "Треба відправити",
  in_transit: "У дорозі",
  received: "Отримано",
  problem: "Проблема",
  cancelled: "Скасовано",
};

export const STATUS_TONES = {
  to_send: "neutral",
  in_transit: "info",
  received: "success",
  problem: "danger",
  cancelled: "neutral",
} as const satisfies Record<ShipmentStatus, string>;

export const PAYER_LABELS: Record<ShipmentPayer, string> = { company: "Ми", client: "Клієнт" };

/* ── Нова пошта ─────────────────────────────────────────────────────────── */

const NP_AT_BRANCH = ["7", "8"];
const NP_STATUS: Record<string, ShipmentStatus> = {
  "1": "to_send",
  "2": "cancelled",
  "4": "in_transit",
  "5": "in_transit",
  "6": "in_transit",
  "7": "in_transit",
  "8": "in_transit",
  "9": "received",
  "10": "received",
  "11": "received",
  "41": "in_transit",
  "101": "in_transit",
  "102": "problem",
  "103": "problem",
  "104": "in_transit",
  "105": "problem",
  "106": "received",
  "108": "problem",
  "111": "problem",
  "112": "in_transit",
};

/** Стан відправки за кодом Нової пошти; null — код нічого не каже (напр. «номер не знайдено»). */
export const statusFromNpCode = (code: string): ShipmentStatus | null => NP_STATUS[code] ?? null;

const TRACK_EVERY_MS = 30 * 60_000;

/** Які накладні час перепитати: ще не завершені й не питали пів години. */
export const shipmentsToTrack = (shipments: Shipment[], nowMs: number) =>
  shipments.filter(
    (item) =>
      item.carrier === "nova_poshta" &&
      Boolean(item.ttnNumber) &&
      item.status !== "received" &&
      item.status !== "cancelled" &&
      (!item.trackingCheckedAt || nowMs - Date.parse(item.trackingCheckedAt) >= TRACK_EVERY_MS)
  );

/* ── Увага ──────────────────────────────────────────────────────────────── */

const DAY_MS = 86_400_000;
const WAITING_DAYS = 3;

/** Чому відправка потребує уваги; null — усе гаразд. `today` — київський день yyyy-MM-dd. */
export function attentionReason(item: Shipment, today: string, nowMs: number): string | null {
  if (item.status === "problem") return item.trackingStatus || "Щось пішло не так";
  if (item.status === "to_send" && item.dueOn && item.dueOn < today) return "Прострочено відправку";
  if (item.status === "in_transit" && item.trackingCode && NP_AT_BRANCH.includes(item.trackingCode) && item.trackingChangedAt) {
    const days = Math.floor((nowMs - Date.parse(item.trackingChangedAt)) / DAY_MS);
    if (days >= WAITING_DAYS) return `Не забирають уже ${days} дн.`;
  }
  return null;
}

export type ShipmentGroupKey = "attention" | "to_send" | "in_transit" | "received" | "cancelled";

export const GROUP_LABELS: Record<ShipmentGroupKey, string> = {
  attention: "Потребує уваги",
  to_send: "Треба відправити",
  in_transit: "У дорозі",
  received: "Отримано",
  cancelled: "Скасовано",
};

const GROUP_ORDER: ShipmentGroupKey[] = ["attention", "to_send", "in_transit", "received", "cancelled"];

/** Групи списку в порядку терміновості; порожніх немає. */
export function groupShipments(shipments: Shipment[], today: string, nowMs: number) {
  const byKey = new Map<ShipmentGroupKey, Shipment[]>();
  for (const item of shipments) {
    const key: ShipmentGroupKey =
      item.status === "problem" || attentionReason(item, today, nowMs) ? "attention" : item.status;
    byKey.set(key, [...(byKey.get(key) ?? []), item]);
  }
  // Те, що треба відправити, — за строком: найближче вгорі, без дати внизу.
  byKey.get("to_send")?.sort((a, b) => (a.dueOn ?? "9999").localeCompare(b.dueOn ?? "9999"));
  return GROUP_ORDER.flatMap((key) => {
    const items = byKey.get(key);
    return items?.length ? [{ key, label: GROUP_LABELS[key], items }] : [];
  });
}

/* ── Гроші ──────────────────────────────────────────────────────────────── */

/** Наша витрата: платимо ми, ціна відома, відправку не скасовано. Решта — 0. */
export const ourCost = (item: Shipment) =>
  item.payer === "company" && item.status !== "cancelled" ? (item.cost ?? 0) : 0;

const kyivDayFormat = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Kiev" });

/** День витрати: коли відправили, інакше коли мали, інакше коли завели. */
export const costDay = (item: Shipment) =>
  item.shippedOn ?? item.dueOn ?? kyivDayFormat.format(new Date(item.createdAt));

export const costMonth = (item: Shipment) => costDay(item).slice(0, 7);

const MONTHS = [
  "Січень", "Лютий", "Березень", "Квітень", "Травень", "Червень",
  "Липень", "Серпень", "Вересень", "Жовтень", "Листопад", "Грудень",
];

/** «2026-12» → «Грудень 2026». */
export const monthLabel = (month: string) => {
  const [year, number] = month.split("-");
  return `${MONTHS[Number(number) - 1] ?? month} ${year}`;
};

export const previousMonth = (month: string) => {
  const [year, number] = month.split("-").map(Number);
  return number === 1 ? `${year - 1}-12` : `${year}-${String(number - 1).padStart(2, "0")}`;
};

/** Місяці для вибору: поточний і всі, де є відправки, новіші вгорі. */
export const availableMonths = (shipments: Shipment[], currentMonth: string) =>
  Array.from(new Set([currentMonth, ...shipments.map(costMonth)])).sort().reverse();

const sumBy = <K extends string>(items: Shipment[], key: (item: Shipment) => K) => {
  const totals = new Map<K, number>();
  for (const item of items) totals.set(key(item), (totals.get(key(item)) ?? 0) + ourCost(item));
  return Array.from(totals, ([id, total]) => ({ id, total }))
    .filter((entry) => entry.total > 0)
    .sort((a, b) => b.total - a.total);
};

export type OrderCostRow = {
  /** null — відправки без замовлення. */
  orderId: string | null;
  count: number;
  /** Витрачено в обраному місяці; null — жодної ціни ще не внесли. */
  spent: number | null;
  /** Витрачено на замовлення за весь час: саме це порівнюють із закладеним. */
  spentTotal: number;
};

export function summarizeMonth(shipments: Shipment[], month: string) {
  const inMonth = shipments.filter((item) => item.status !== "cancelled" && costMonth(item) === month);
  const ours = inMonth.filter((item) => item.payer === "company");
  const spentByOrder = orderSpend(shipments);
  const rows = new Map<string | null, OrderCostRow>();
  for (const item of ours) {
    const row = rows.get(item.orderId) ?? {
      orderId: item.orderId,
      count: 0,
      spent: null,
      spentTotal: item.orderId ? (spentByOrder.get(item.orderId) ?? 0) : 0,
    };
    row.count += 1;
    if (item.cost !== null) row.spent = (row.spent ?? 0) + item.cost;
    rows.set(item.orderId, row);
  }
  return {
    total: ours.reduce((sum, item) => sum + ourCost(item), 0),
    count: inMonth.length,
    unpaid: ours.filter((item) => !item.paidOn).reduce((sum, item) => sum + ourCost(item), 0),
    withoutCost: ours.filter((item) => item.cost === null).length,
    paidByClient: inMonth.length - ours.length,
    byCarrier: sumBy(ours, (item) => item.carrier),
    byDirection: sumBy(ours, (item) => item.direction),
    orders: Array.from(rows.values()).sort((a, b) => (b.spent ?? -1) - (a.spent ?? -1)),
  };
}

/** Наші витрати на логістику за місяці від `from` до `to` включно (yyyy-MM). */
export const logisticsSpent = (shipments: Shipment[], from: string, to: string) =>
  shipments.reduce((sum, item) => {
    const month = costMonth(item);
    return month >= from && month <= to ? sum + ourCost(item) : sum;
  }, 0);

/** Наші витрати на логістику по кожному замовленню. */
export function orderSpend(shipments: Shipment[]) {
  const totals = new Map<string, number>();
  for (const item of shipments) {
    if (!item.orderId || item.status === "cancelled" || item.payer !== "company" || item.cost === null) continue;
    totals.set(item.orderId, (totals.get(item.orderId) ?? 0) + item.cost);
  }
  return totals;
}

/* ── Форма ──────────────────────────────────────────────────────────────── */

export type ShipmentForm = {
  orderId: string | null;
  direction: ShipmentDirection;
  title: string;
  destination: string;
  carrier: ShipmentCarrier;
  ttnNumber: string;
  status: ShipmentStatus;
  dueOn: string;
  shippedOn: string;
  receivedOn: string;
  cost: number | null;
  payer: ShipmentPayer;
  paidOn: string;
  notes: string;
};

export const emptyShipmentForm = (today: string): ShipmentForm => ({
  orderId: null,
  direction: "client",
  title: "",
  destination: "",
  carrier: "nova_poshta",
  ttnNumber: "",
  status: "to_send",
  dueOn: today,
  shippedOn: "",
  receivedOn: "",
  cost: null,
  payer: "company",
  paidOn: "",
  notes: "",
});

export const shipmentToForm = (item: Shipment): ShipmentForm => ({
  orderId: item.orderId,
  direction: item.direction,
  title: item.title,
  destination: item.destination ?? "",
  carrier: item.carrier,
  ttnNumber: item.ttnNumber ?? "",
  status: item.status,
  dueOn: item.dueOn ?? "",
  shippedOn: item.shippedOn ?? "",
  receivedOn: item.receivedOn ?? "",
  cost: item.cost,
  payer: item.payer,
  paidOn: item.paidOn ?? "",
  notes: item.notes ?? "",
});

export const normalizeTtn = (value: string) => value.replace(/[\s-]/g, "");

/** 14 цифр; 11 — старий формат НП. */
export const isTtnNumber = (value: string) => /^\d{11}$|^\d{14}$/.test(value);

/** Новий стан ставить і дату: «Отримано» без дати відправлення не лишається. */
export function withStatus(form: ShipmentForm, status: ShipmentStatus, today: string): ShipmentForm {
  if (status === "to_send") return { ...form, status, shippedOn: "", receivedOn: "" };
  if (status === "in_transit") return { ...form, status, shippedOn: form.shippedOn || today, receivedOn: "" };
  if (status === "received") return { ...form, status, shippedOn: form.shippedOn || today, receivedOn: form.receivedOn || today };
  return { ...form, status };
}

/** Те, що форма бере з відповіді Нової пошти за номером ТТН. */
export type TtnInfo = {
  statusCode: string;
  cost: number | null;
  payerType: string;
  destination: string;
  description: string;
  shippedAt: string;
  actualDelivery: string;
};

/** Дата з відповіді НП («25-12-2026 10:00», «10:00 25.12.2026», «2026-12-25 …») → yyyy-MM-dd; порожньо, якщо її немає. */
export function npDay(value: string, today: string): string {
  const iso = /(\d{4})-(\d{2})-(\d{2})/.exec(value);
  const local = /(\d{2})[-.](\d{2})[-.](\d{4})/.exec(value);
  const day = iso ? iso[0] : local ? `${local[3]}-${local[2]}-${local[1]}` : "";
  return day >= "2014" && day <= today ? day : "";
}

type TtnFields = Pick<
  ShipmentForm,
  "title" | "destination" | "cost" | "payer" | "status" | "shippedOn" | "receivedOn"
>;
/** Що у форму підставили ми, а не людина: це можна замінити, коли номер виправили. */
export type TtnFill = Partial<TtnFields>;

/** НП знає таку накладну: 2 — видалена, 3 — номер не знайдено. */
export const isKnownTtn = (code: string) => Boolean(code) && code !== "2" && code !== "3";

/** Доставку платить інша сторона. Від постачальника отримувач — ми, в усіх інших напрямах ми відправник. */
export const isPaidByOther = (direction: ShipmentDirection, payerType: string) =>
  payerType === (direction === "supplier" ? "Sender" : "Recipient");

/**
 * Напрям змінили після того, як платника підставила НП: перерахувати. Якщо
 * людина сама обрала іншого платника або вже поставила оплату — не чіпаємо.
 */
export function withDirection(
  form: ShipmentForm,
  direction: ShipmentDirection,
  payerType: string,
  fill: TtnFill
): { form: ShipmentForm; fill: TtnFill } {
  const payerFor = (value: ShipmentDirection): ShipmentPayer => (isPaidByOther(value, payerType) ? "client" : "company");
  const next = { ...form, direction };
  if (!payerType || form.paidOn || form.payer !== payerFor(form.direction)) return { form: next, fill };
  const payer = payerFor(direction);
  return { form: { ...next, payer }, fill: { ...fill, payer } };
}

/** Прибрати підставлене за попереднім номером, не чіпаючи того, що людина вписала сама. */
export function clearTtnFill(form: ShipmentForm, fill: TtnFill): ShipmentForm {
  const blank: TtnFields = {
    title: "",
    destination: "",
    cost: null,
    payer: "company",
    status: "to_send",
    shippedOn: "",
    receivedOn: "",
  };
  const stale = (Object.keys(fill) as Array<keyof TtnFields>).filter((key) => form[key] === fill[key]);
  return { ...form, ...Object.fromEntries(stale.map((key) => [key, blank[key]])) };
}

/** Заповнити порожнє з відповіді НП. Вписане руками не перетираємо. */
export function fillFromTtn(form: ShipmentForm, info: TtnInfo, today: string): { form: ShipmentForm; fill: TtnFill } {
  const fill: TtnFill = {};
  if (!form.title.trim() && info.description.trim()) fill.title = info.description.trim().slice(0, 300);
  if (!form.destination.trim() && info.destination) fill.destination = info.destination.slice(0, 500);
  if (form.cost === null && info.cost !== null) fill.cost = info.cost;
  if (form.payer === "company" && !form.paidOn && isPaidByOther(form.direction, info.payerType)) fill.payer = "client";
  const status = statusFromNpCode(info.statusCode);
  if (form.status === "to_send" && status && status !== "to_send" && status !== "cancelled") {
    fill.status = status;
    const shippedOn = form.shippedOn || npDay(info.shippedAt, today) || today;
    fill.shippedOn = shippedOn;
    if (status === "received") {
      const receivedOn = npDay(info.actualDelivery, today) || today;
      fill.receivedOn = receivedOn < shippedOn ? shippedOn : receivedOn;
    }
  }
  return { form: { ...form, ...fill }, fill };
}

/** Що фонове оновлення дописує у відправку з відповіді НП. Дати — від НП, а не день, коли відкрили сторінку. */
export function trackingPatch(item: Shipment, info: TtnInfo, today: string) {
  const status = statusFromNpCode(info.statusCode);
  const patch: Partial<{
    status: ShipmentStatus;
    shipped_on: string;
    received_on: string;
    cost: number;
    destination: string;
  }> = {};
  // Платник не збігається — ціну не чіпаємо, інакше чужа доставка піде в наші витрати.
  const payerConflict = item.payer === "company" && isPaidByOther(item.direction, info.payerType);
  if (item.cost === null && info.cost !== null && !payerConflict) patch.cost = info.cost;
  if (!item.destination && info.destination) patch.destination = info.destination.slice(0, 500);
  // Той самий код удруге стан не перетирає: людина могла поправити його руками.
  // І назад у «Треба відправити» не вертаємо: НП дізнається про посилку пізніше за нас.
  if (info.statusCode === item.trackingCode || !status || status === item.status || status === "to_send") return patch;
  patch.status = status;
  if (status === "in_transit" || status === "received") {
    const shippedOn = item.shippedOn ?? (npDay(info.shippedAt, today) || today);
    patch.shipped_on = shippedOn;
    if (status === "received") {
      const receivedOn = npDay(info.actualDelivery, today) || today;
      patch.received_on = receivedOn < shippedOn ? shippedOn : receivedOn;
    }
  }
  return patch;
}

export type ShipmentFormErrors = Partial<Record<keyof ShipmentForm, string>>;

export function validateShipment(form: ShipmentForm, today: string): ShipmentFormErrors {
  const errors: ShipmentFormErrors = {};
  const title = form.title.trim();
  if (!title) errors.title = "Напиши, що веземо";
  else if (title.length > 300) errors.title = "Не довше 300 символів";
  if (form.destination.trim().length > 500) errors.destination = "Не довше 500 символів";
  if (form.carrier === "nova_poshta") {
    const ttn = normalizeTtn(form.ttnNumber);
    if (ttn && !isTtnNumber(ttn)) errors.ttnNumber = "Номер ТТН — 14 цифр";
  } else if (normalizeTtn(form.ttnNumber).length > 40) errors.ttnNumber = "Не довше 40 символів";
  if (form.cost !== null && form.cost > 9_999_999) errors.cost = "Завелика сума, перевір";
  if (form.shippedOn && form.shippedOn > today) errors.shippedOn = "Дата ще не настала";
  if (form.receivedOn && form.receivedOn > today) errors.receivedOn = "Дата ще не настала";
  else if (form.receivedOn && form.shippedOn && form.receivedOn < form.shippedOn) {
    errors.receivedOn = "Раніше, ніж відправили";
  }
  if (form.paidOn && form.paidOn > today) errors.paidOn = "Дата ще не настала";
  if (form.notes.length > 2000) errors.notes = "Не довше 2000 символів";
  return errors;
}

export const matchesSearch = (haystack: Array<string | null | undefined>, query: string) => {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  const compact = normalizeTtn(needle);
  return haystack.some((value) => {
    const text = (value ?? "").toLowerCase();
    return text.includes(needle) || (/^\d{4,}$/.test(compact) && text.includes(compact));
  });
};
