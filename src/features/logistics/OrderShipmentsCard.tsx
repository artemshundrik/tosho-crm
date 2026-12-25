import { useState } from "react";

import { useAuth } from "@/auth/AuthProvider";
import { Plus } from "@/components/icons/appIcons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatOrderMoney, type DerivedOrderRecord } from "@/features/orders/orderRecords";
import { canManageShipments } from "@/lib/permissions";
import { LogisticsVsPlan } from "./LogisticsCosts";
import { ShipmentSheet } from "./ShipmentSheet";
import { CARRIER_LABELS, DIRECTION_LABELS, STATUS_LABELS, STATUS_TONES, orderSpend, type Shipment } from "./shipments";
import { useShipments } from "./useShipments";

const ORDERS: DerivedOrderRecord[] = [];

/** Усі відправки замовлення й скільки на них пішло — під карткою «Доставка». */
export function OrderShipmentsCard({ record }: { record: DerivedOrderRecord }) {
  const { teamId, userId, accessRole, jobRole } = useAuth();
  const { shipments, loading, error, reload } = useShipments(teamId);
  const [sheet, setSheet] = useState<{ open: boolean; shipment: Shipment | null }>({ open: false, shipment: null });

  // null — таблиці ще немає (міграція доїжджає): картку просто не показуємо.
  if (!teamId || record.source !== "stored" || shipments === null) return null;
  const own = (shipments ?? []).filter((item) => item.orderId === record.id);
  const spent = orderSpend(own).get(record.id) ?? 0;

  return (
    <section className="mt-4 rounded-xl border border-line bg-card p-4" aria-label="Відправки">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="text-sm font-semibold text-foreground">Відправки</div>
          <div className="mt-0.5 text-xs text-muted-foreground">
            Витрачено на логістику: <LogisticsVsPlan spent={spent} planned={record.plannedLogistics} />
          </div>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="gap-1.5 text-xs"
          disabled={!shipments}
          onClick={() => setSheet({ open: true, shipment: null })}
        >
          <Plus className="h-3.5 w-3.5" />
          Нова відправка
        </Button>
      </div>
      {error ? (
        <p className="mt-3 text-sm text-destructive">{error.message}</p>
      ) : loading ? (
        <p className="mt-3 text-sm text-muted-foreground">Завантажуємо відправки…</p>
      ) : own.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">
          Ще нічого не возили. Додай сюди й поїздки до підрядника чи від постачальника.
        </p>
      ) : (
        <ul className="mt-3 divide-y divide-line-subtle border-t border-line-subtle">
          {own.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                className="flex w-full items-center justify-between gap-3 py-2.5 text-left"
                onClick={() => setSheet({ open: true, shipment: item })}
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium text-foreground">{item.title}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {[DIRECTION_LABELS[item.direction], CARRIER_LABELS[item.carrier], item.ttnNumber].filter(Boolean).join(" · ")}
                  </span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-1">
                  <Badge tone={STATUS_TONES[item.status]} size="sm">
                    {STATUS_LABELS[item.status]}
                  </Badge>
                  <span className="text-xs text-muted-foreground">
                    {item.cost === null ? "без ціни" : formatOrderMoney(item.cost, "UAH")}
                    {item.payer === "client" ? ", платить клієнт" : ""}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <ShipmentSheet
        open={sheet.open}
        onOpenChange={(open) => setSheet((current) => ({ ...current, open }))}
        teamId={teamId}
        shipment={sheet.shipment}
        orders={ORDERS}
        lockedOrder={record}
        canDelete={sheet.shipment?.createdBy === userId || canManageShipments(accessRole, jobRole)}
        onSaved={() => void reload()}
      />
    </section>
  );
}
