import { trackNpDocuments } from "@/lib/novaPoshtaApi";
import { supabase } from "@/lib/supabaseClient";
import type { Database } from "@/lib/database.types";
import {
  normalizeTtn,
  shipmentsToTrack,
  isPaidByOther,
  statusFromNpCode,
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
});

const toError = (error: { code?: string; message?: string }) => {
  if (error.code === "23505") return new Error("Відправка з такою ТТН уже є", { cause: error });
  if (error.code === "42501") return new Error("Немає доступу до цієї дії", { cause: error });
  return new Error("Не вдалося зберегти відправку. Спробуй ще раз.", { cause: error });
};

/** null — таблиці ще немає: код викотився на кілька хвилин раніше за міграцію. */
export async function listShipments(teamId: string): Promise<Shipment[] | null> {
  const rows: Row[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await table()
      .select("*")
      .eq("team_id", teamId)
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
  await updateShipment(existing.id, { ...row, ...resetTracking });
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
    due.map((item) => {
      const result = results.get(item.ttnNumber ?? "");
      if (!result) return updateShipment(item.id, { tracking_checked_at: nowIso });
      const status = statusFromNpCode(result.statusCode) ?? item.status;
      const changed = result.statusCode !== item.trackingCode;
      return updateShipment(item.id, {
        tracking_checked_at: nowIso,
        tracking_status: result.status || null,
        tracking_code: result.statusCode || null,
        ...(changed ? { tracking_changed_at: nowIso } : {}),
        // Платник не збігається — ціну не чіпаємо, інакше чужа доставка піде в наші витрати.
        ...(item.cost === null &&
        result.cost !== null &&
        !(item.payer === "company" && isPaidByOther(item.direction, result.payerType))
          ? { cost: result.cost }
          : {}),
        ...(!item.destination && result.destination ? { destination: result.destination.slice(0, 500) } : {}),
        // Той самий код удруге стан не перетирає: людина могла поправити його руками.
        ...(changed && status !== item.status
          ? {
              status,
              ...(status === "in_transit" || status === "received" ? { shipped_on: item.shippedOn ?? today } : {}),
              ...(status === "received" ? { received_on: today } : {}),
            }
          : {}),
      });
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
    cost: params.cost > 0 ? params.cost : null,
    payer: params.payer,
    destination: params.destination.slice(0, 500) || null,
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
