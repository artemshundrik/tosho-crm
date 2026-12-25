import { trackNpDocuments } from "@/lib/novaPoshtaApi";
import { supabase } from "@/lib/supabaseClient";
import type { Database } from "@/lib/database.types";
import {
  normalizeTtn,
  shipmentsToTrack,
  shipmentToForm,
  trackingPatch,
  type Shipment,
  type ShipmentForm,
  type ShipmentStatus,
} from "./shipments";

/** Відправки (tosho.shipments, scripts/shipments.sql): права тримає RLS, тут — виклики й мапінг. */
type Row = Database["tosho"]["Tables"]["shipments"]["Row"];
type Update = Database["tosho"]["Tables"]["shipments"]["Update"];

const table = () => supabase.schema("tosho").from("shipments");
const PAGE = 1000;

const toShipment = (row: Row): Shipment => ({
  id: row.id,
  orderId: row.order_id,
  direction: row.direction as Shipment["direction"],
  title: row.title,
  destination: row.destination,
  carrier: row.carrier as Shipment["carrier"],
  ttnNumber: row.ttn_number,
  status: row.status as ShipmentStatus,
  dueOn: row.due_on,
  shippedOn: row.shipped_on,
  receivedOn: row.received_on,
  cost: row.cost === null ? null : Number(row.cost),
  payer: row.payer as Shipment["payer"],
  paidOn: row.paid_on,
  notes: row.notes,
  trackingStatus: row.tracking_status,
  trackingCode: row.tracking_code,
  trackingChangedAt: row.tracking_changed_at,
  trackingCheckedAt: row.tracking_checked_at,
  createdBy: row.created_by,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const toError = (error: { code?: string; message?: string }) => {
  if (error.code === "23505") return new Error("Відправка з такою ТТН уже є", { cause: error });
  if (error.code === "42501") return new Error("Немає доступу до цієї дії", { cause: error });
  return new Error("Не вдалося зберегти відправку. Спробуй ще раз.", { cause: error });
};

/**
 * Відправки команди або одного замовлення. null — таблиці ще немає: код
 * викотився на кілька хвилин раніше за міграцію.
 */
export async function listShipments(teamId: string, orderId?: string): Promise<Shipment[] | null> {
  const rows: Row[] = [];
  for (let from = 0; ; from += PAGE) {
    const query = table().select("*").eq("team_id", teamId);
    const { data, error } = await (orderId ? query.eq("order_id", orderId) : query)
      .order("created_at", { ascending: false })
      .order("id")
      .range(from, from + PAGE - 1);
    if (error) {
      if (error.code === "PGRST205" || error.code === "42P01") return null;
      throw new Error("Не вдалося завантажити відправки", { cause: error });
    }
    rows.push(...(data ?? []));
    if ((data ?? []).length < PAGE) return rows.map(toShipment);
  }
}

const formToRow = (form: ShipmentForm) => ({
  order_id: form.orderId,
  direction: form.direction,
  title: form.title.trim(),
  destination: form.destination.trim() || null,
  carrier: form.carrier,
  ttn_number: normalizeTtn(form.ttnNumber) || null,
  status: form.status,
  due_on: form.dueOn || null,
  shipped_on: form.shippedOn || null,
  received_on: form.receivedOn || null,
  cost: form.cost,
  payer: form.payer,
  paid_on: form.payer === "company" ? form.paidOn || null : null,
  notes: form.notes.trim() || null,
});

/** `existing` — що редагуємо; null — нова відправка. */
export async function saveShipment(teamId: string, form: ShipmentForm, existing: Shipment | null) {
  const row = formToRow(form);
  if (!existing) {
    const { error } = await table().insert({ ...row, team_id: teamId });
    if (error) throw toError(error);
    return;
  }
  // Інша накладна — старий статус Нової пошти до неї не стосується.
  const resetTracking: Update =
    row.ttn_number === existing.ttnNumber && row.carrier === existing.carrier
      ? {}
      : { tracking_status: null, tracking_code: null, tracking_changed_at: null, tracking_checked_at: null };
  // Лише змінене у формі: поки вона була відкрита, стан чи ціну міг оновити хтось інший.
  const before = formToRow(shipmentToForm(existing));
  const changed = Object.fromEntries(
    Object.entries(row).filter(([key, value]) => value !== before[key as keyof typeof before])
  ) as Update;
  if (Object.keys(changed).length === 0) return;
  await updateShipment(existing.id, { ...changed, ...resetTracking });
}

export async function updateShipment(id: string, patch: Update) {
  const { data, error } = await table().update(patch).eq("id", id).select("id");
  if (error) throw toError(error);
  if (!data?.length) throw new Error("Відправку вже видалили. Онови сторінку.");
}

export async function deleteShipment(id: string) {
  const { data, error } = await table().delete().eq("id", id).select("id");
  if (error) throw toError(error);
  if (!data?.length) throw new Error("Видалити може автор відправки або логіст");
}

/** Перепитати Нову пошту про незавершені накладні. Повертає, чи щось записали. */
export async function refreshTracking(shipments: Shipment[], today: string): Promise<boolean> {
  const due = shipmentsToTrack(shipments, Date.now()).slice(0, 100);
  if (due.length === 0) return false;
  const results = await trackNpDocuments(due.map((item) => item.ttnNumber ?? ""));
  const nowIso = new Date().toISOString();
  await Promise.all(
    due.map(async (item) => {
      const result = results.get(item.ttnNumber ?? "");
      const patch: Update = result
        ? {
            ...trackingPatch(item, result, today),
            tracking_status: result.status || null,
            tracking_code: result.statusCode || null,
            ...(result.statusCode === item.trackingCode ? {} : { tracking_changed_at: nowIso }),
          }
        : {};
      // Поки питали, рядок міг змінити або видалити хтось інший — тоді його правка важливіша за нашу.
      const { error } = await table()
        .update({ ...patch, tracking_checked_at: nowIso })
        .eq("id", item.id)
        .eq("updated_at", item.updatedAt);
      if (error) throw toError(error);
    })
  );
  return true;
}

/**
 * ТТН, створену з вікна замовлення, записати й сюди. Якщо для замовлення вже
 * стоїть заготовка «треба відправити клієнту» без номера — дописуємо в неї,
 * щоб одна поїздка не стала двома рядками.
 */
export async function recordOrderTtn(params: {
  teamId: string;
  orderId: string;
  number: string;
  cost: number;
  payer: Shipment["payer"];
  title: string;
  destination: string;
}) {
  const patch = {
    ttn_number: params.number,
    carrier: "nova_poshta",
    payer: params.payer,
    // НП не назвала ціни чи адреси — вписане в заготовку лишається.
    ...(params.cost > 0 ? { cost: params.cost } : {}),
    ...(params.destination ? { destination: params.destination.slice(0, 500) } : {}),
  };
  const { data, error } = await table()
    .select("id")
    .eq("team_id", params.teamId)
    .eq("order_id", params.orderId)
    .eq("direction", "client")
    .eq("carrier", "nova_poshta")
    .eq("status", "to_send")
    .is("ttn_number", null)
    .order("created_at")
    .limit(1);
  if (error) throw toError(error);
  if (data?.[0]) return updateShipment(data[0].id, patch);
  const inserted = await table().insert({
    ...patch,
    team_id: params.teamId,
    order_id: params.orderId,
    direction: "client",
    title: params.title.trim().slice(0, 300) || "Відправка замовлення",
  });
  // Ту саму ТТН уже внесли руками — рядок є, другого не треба.
  if (inserted.error && inserted.error.code !== "23505") throw toError(inserted.error);
}

export async function cancelOrderTtn(params: { teamId: string; orderId: string; number: string }) {
  const { error } = await table()
    .update({ status: "cancelled" })
    .eq("team_id", params.teamId)
    .eq("order_id", params.orderId)
    .eq("ttn_number", params.number);
  if (error) throw toError(error);
}
