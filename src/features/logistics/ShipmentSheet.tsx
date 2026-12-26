import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/app/ConfirmDialog";
import { Loader2, Trash2 } from "@/components/icons/appIcons";
import { Button } from "@/components/ui/button";
import { SEGMENTED_GROUP, SEGMENTED_TRIGGER } from "@/components/ui/controlStyles";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { NumberInput } from "@/components/ui/number-input";
import { DateInput } from "@/components/ui/picker-input";
import { SegmentedGroup } from "@/components/ui/segmented-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { OrderPickerInline } from "@/features/finances/OrderPickerInline";
import { summarizeOrderItems } from "@/features/orders/order-list/OrderListRows";
import { kyivDay } from "@/features/orders/kyivDate";
import type { DerivedOrderRecord } from "@/features/orders/orderRecords";
import { cn } from "@/lib/utils";
import { trackNpDocument } from "@/lib/novaPoshtaApi";
import { deleteShipment, saveShipment } from "./shipmentQueries";
import {
  CARRIER_LABELS,
  DIRECTION_LABELS,
  PAYER_LABELS,
  STATUS_LABELS,
  clearTtnFill,
  emptyShipmentForm,
  fillFromTtn,
  isKnownTtn,
  isTtnNumber,
  normalizeTtn,
  shipmentToForm,
  validateShipment,
  withDirection,
  withStatus,
  type Shipment,
  type ShipmentForm,
  type ShipmentPayer,
  type TtnFill,
} from "./shipments";

const options = <K extends string>(labels: Record<K, string>) =>
  (Object.keys(labels) as K[]).map((value) => ({ value, label: labels[value] }));

const orderTitle = (record: DerivedOrderRecord) => {
  const items = summarizeOrderItems(record);
  return record.items.length > 0 ? [items.name, items.qty].filter(Boolean).join(", ") : "";
};

type TtnLookup = { number: string; state: "idle" | "loading" | "filled" | "noCost" | "unknown" | "failed"; fill: TtnFill; payerType?: string };
const NO_LOOKUP: TtnLookup = { number: "", state: "idle", fill: {} };

const TTN_HINTS: Record<TtnLookup["state"], string> = {
  idle: "Встав номер, решта заповниться сама.",
  loading: "Питаємо Нову пошту…",
  filled: "Заповнили за даними Нової пошти, перевір.",
  noCost: "Ціну Нова пошта не показала, впиши її.",
  unknown: "Нова пошта не знає такого номера, перевір його.",
  failed: "Нова пошта не відповіла, впиши ціну й адресу сам.",
};

/** Вікно відправки: нова або наявна. Замкнене замовлення (`lockedOrder`) — коли відкрили з його картки. */
export function ShipmentSheet({
  open,
  onOpenChange,
  teamId,
  shipment,
  orders,
  ordersLoading = false,
  lockedOrder,
  canDelete,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  teamId: string;
  shipment: Shipment | null;
  orders: DerivedOrderRecord[];
  ordersLoading?: boolean;
  lockedOrder?: DerivedOrderRecord;
  canDelete: boolean;
  onSaved: () => void;
}) {
  const [form, setForm] = useState<ShipmentForm>(() => emptyShipmentForm(kyivDay()));
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [ttn, setTtn] = useState<TtnLookup>(NO_LOOKUP);

  // Лише на відкриття: фонове оновлення списку не має затирати набране.
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setSubmitted(false);
      setTtn({ ...NO_LOOKUP, number: shipment?.ttnNumber ?? "" });
      setForm(
        shipment
          ? shipmentToForm(shipment)
          : {
              ...emptyShipmentForm(kyivDay()),
              orderId: lockedOrder?.id ?? null,
              title: lockedOrder ? orderTitle(lockedOrder) : "",
            }
      );
    }
  }

  const latest = useRef({ form, open });
  useEffect(() => {
    latest.current = { form, open };
  }, [form, open]);

  const today = kyivDay();
  const errors = submitted ? validateShipment(form, today) : {};
  const set = <K extends keyof ShipmentForm>(key: K, value: ShipmentForm[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  /** Запитати НП про накладну й заповнити порожні поля. Той самий номер двічі не питаємо. */
  const lookupTtn = async (next: ShipmentForm) => {
    const number = normalizeTtn(next.ttnNumber);
    if (next.carrier !== "nova_poshta" || !isTtnNumber(number) || number === ttn.number) return;
    setTtn({ number, state: "loading", fill: {} });
    const info = await trackNpDocument(number).catch(() => undefined);
    // Поки чекали, номер могли змінити або відкрити іншу відправку.
    const current = latest.current;
    if (!current.open || current.form.carrier !== "nova_poshta" || normalizeTtn(current.form.ttnNumber) !== number) {
      setTtn((lookup) => (lookup.number === number ? { ...lookup, number: "", state: "idle" } : lookup));
      return;
    }
    if (!info || !isKnownTtn(info.statusCode)) {
      setTtn({ number: info === undefined ? "" : number, state: info === undefined ? "failed" : "unknown", fill: {} });
      return;
    }
    const result = fillFromTtn(current.form, info, kyivDay());
    setForm(result.form);
    setTtn({ number, state: result.form.cost === null ? "noCost" : "filled", fill: result.fill, payerType: info.payerType });
  };

  const orderRefs = useMemo(
    () =>
      orders.map((record) => ({
        quoteId: record.id,
        number: record.quoteNumber,
        customerId: record.customerId,
        customerName: record.customerName,
        total: record.total,
        currency: record.currency,
      })),
    [orders]
  );

  const pickOrder = (orderId: string) => {
    const record = orders.find((item) => item.id === orderId);
    setForm((current) => ({
      ...current,
      orderId,
      title: current.title.trim() || !record ? current.title : orderTitle(record),
    }));
  };

  const save = async () => {
    setSubmitted(true);
    if (Object.keys(validateShipment(form, today)).length > 0) return;
    setSaving(true);
    try {
      await saveShipment(teamId, form, shipment);
      toast.success(shipment ? "Відправку збережено" : "Відправку додано");
      onSaved();
      onOpenChange(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Не вдалося зберегти відправку");
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!shipment) return;
    setSaving(true);
    try {
      await deleteShipment(shipment.id);
      toast.success("Відправку видалено");
      setConfirmDelete(false);
      onSaved();
      onOpenChange(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Не вдалося видалити відправку");
    } finally {
      setSaving(false);
    }
  };

  const picker = <K extends "direction" | "carrier">(key: K, label: string, labels: Record<ShipmentForm[K], string>) => (
    <FormField label={label}>
      {({ fieldProps }) => (
        <Select
          value={form[key]}
          onValueChange={(value) => {
            if (key === "direction") {
              const next = withDirection(form, value as ShipmentForm["direction"], ttn.payerType ?? "", ttn.fill);
              setForm(next.form);
              setTtn((lookup) => ({ ...lookup, fill: next.fill }));
              return;
            }
            const next = { ...form, [key]: value as ShipmentForm[K] };
            setForm(next);
            void lookupTtn(next);
          }}
        >
          <SelectTrigger {...fieldProps}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {options(labels).map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </FormField>
  );

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent className="w-full gap-0 p-0 sm:max-w-[620px]">
          <div className="shrink-0 border-b bg-tint-subtle px-6 py-4 max-md:px-4">
            <SheetHeader>
              <SheetTitle className="text-base font-medium">{shipment ? "Відправка" : "Нова відправка"}</SheetTitle>
              <SheetDescription>
                {lockedOrder ? `Замовлення ${lockedOrder.quoteNumber}, ${lockedOrder.customerName}` : "Що, куди й чим веземо"}
              </SheetDescription>
            </SheetHeader>
          </div>

          <SheetBody className="space-y-5 px-6 py-5 max-md:px-4">
            {lockedOrder ? null : (
              <FormField label="Замовлення" hint="Можна лишити порожнім: зразки, документи, матеріали на склад.">
                {() => (
                  <div className="flex gap-2">
                    <OrderPickerInline
                      orders={orderRefs}
                      loading={ordersLoading}
                      value={form.orderId ?? ""}
                      onChange={pickOrder}
                      placeholder="Без замовлення"
                      className="min-w-0 flex-1"
                    />
                    {form.orderId ? (
                      <Button type="button" variant="ghost" onClick={() => set("orderId", null)}>
                        Прибрати
                      </Button>
                    ) : null}
                  </div>
                )}
              </FormField>
            )}

            <FormField label="Що веземо" required error={errors.title}>
              <Input
                value={form.title}
                onChange={(event) => set("title", event.target.value)}
                placeholder="Наприклад, чашки 400 шт"
              />
            </FormField>

            <div className="grid gap-4 sm:grid-cols-2">
              {picker("direction", "Напрям", DIRECTION_LABELS)}
              {picker("carrier", "Чим веземо", CARRIER_LABELS)}
              <FormField
                label={form.carrier === "nova_poshta" ? "Номер ТТН" : "Номер накладної"}
                error={errors.ttnNumber}
                hint={form.carrier === "nova_poshta" ? TTN_HINTS[ttn.state] : undefined}
              >
                <Input
                  value={form.ttnNumber}
                  onChange={(event) => {
                    const typed = { ...form, ttnNumber: event.target.value };
                    const changed = normalizeTtn(typed.ttnNumber) !== ttn.number;
                    const next = changed ? clearTtnFill(typed, ttn.fill) : typed;
                    setForm(next);
                    if (changed) setTtn(NO_LOOKUP);
                    // 11 цифр — ще й початок довгого номера, тож короткий питаємо, коли з поля вийшли.
                    if (normalizeTtn(next.ttnNumber).length === 14) void lookupTtn(next);
                  }}
                  onBlur={() => void lookupTtn(form)}
                  inputMode={form.carrier === "nova_poshta" ? "numeric" : "text"}
                  placeholder={form.carrier === "nova_poshta" ? "14 цифр" : "Якщо є"}
                />
              </FormField>
              <FormField label="Відправити до">
                <DateInput controlSize="md" value={form.dueOn} onChange={(event) => set("dueOn", event.target.value)} />
              </FormField>
              <FormField label="Куди" error={errors.destination} className="sm:col-span-2">
                <Input
                  value={form.destination}
                  onChange={(event) => set("destination", event.target.value)}
                  placeholder="Місто, адреса або відділення"
                />
              </FormField>
            </div>

            <div className="grid gap-4 border-t border-line-subtle pt-5 sm:grid-cols-2">
              <FormField
                label="Ціна, ₴"
                error={errors.cost}
                hint={form.cost === null ? "Ще не знаєш — лиши порожнім." : undefined}
              >
                <NumberInput
                  value={form.cost}
                  onValueChange={(value) => set("cost", value)}
                  emptyValue={null}
                  min={0}
                  placeholder="Не вказано"
                />
              </FormField>
              <FormField label="Хто платить" hint={form.payer === "client" ? "У наші витрати не піде." : undefined}>
                {() => (
                  <SegmentedGroup className={cn(SEGMENTED_GROUP, "w-full")} role="group" aria-label="Хто платить">
                    {options(PAYER_LABELS).map((option) => (
                      <Button
                        key={option.value}
                        type="button"
                        variant="segmented"
                        size="xs"
                        aria-pressed={form.payer === option.value}
                        className={cn(SEGMENTED_TRIGGER, "flex-1")}
                        onClick={() => set("payer", option.value as ShipmentPayer)}
                      >
                        {option.label}
                      </Button>
                    ))}
                  </SegmentedGroup>
                )}
              </FormField>
              {form.payer === "company" ? (
                <FormField label="Оплачено" error={errors.paidOn} hint="Порожньо, поки не заплатили.">
                  <DateInput controlSize="md" value={form.paidOn} onChange={(event) => set("paidOn", event.target.value)} />
                </FormField>
              ) : null}
            </div>

            <div className="grid gap-4 border-t border-line-subtle pt-5 sm:grid-cols-2">
              <FormField label="Стан">
                {({ fieldProps }) => (
                  <Select
                    value={form.status}
                    onValueChange={(value) => setForm((current) => withStatus(current, value as ShipmentForm["status"], today))}
                  >
                    <SelectTrigger {...fieldProps}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {options(STATUS_LABELS).map((option) => (
                        <SelectItem key={option.value} value={option.value}>
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </FormField>
              {form.status !== "to_send" ? (
                <FormField label="Відправили" error={errors.shippedOn}>
                  <DateInput controlSize="md" value={form.shippedOn} onChange={(event) => set("shippedOn", event.target.value)} />
                </FormField>
              ) : null}
              {form.status === "received" ? (
                <FormField label="Отримали" error={errors.receivedOn}>
                  <DateInput controlSize="md" value={form.receivedOn} onChange={(event) => set("receivedOn", event.target.value)} />
                </FormField>
              ) : null}
            </div>

            <FormField label="Нотатка" error={errors.notes}>
              <Textarea
                value={form.notes}
                onChange={(event) => set("notes", event.target.value)}
                rows={3}
                placeholder="Контакт, час, що взяти з собою"
              />
            </FormField>
          </SheetBody>

          <SheetFooter className="border-t border-line-subtle bg-background px-6 py-4 max-md:px-4">
            {shipment && canDelete ? (
              <Button
                type="button"
                variant="ghost"
                className="text-destructive sm:mr-auto"
                onClick={() => setConfirmDelete(true)}
                disabled={saving}
              >
                <Trash2 className="h-4 w-4" />
                Видалити
              </Button>
            ) : null}
            <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
              Скасувати
            </Button>
            <Button onClick={() => void save()} disabled={saving}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {shipment ? "Зберегти" : "Додати відправку"}
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="Видалити відправку?"
        description="Вона зникне зі списку, а її ціна — з витрат. Якщо посилка просто не поїхала, постав стан «Скасовано»."
        confirmLabel="Видалити"
        onConfirm={() => void remove()}
        loading={saving}
      />
    </>
  );
}
