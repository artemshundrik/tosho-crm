import { TABLE_MONEY_TEXT, TableTitleCell } from "@/components/app/table-kit";
import { ResizableHead } from "@/components/app/table-columns/ResizableHead";
import { defineTableColumns } from "@/components/app/table-columns/tableColumns";
import { useTableColumns } from "@/components/app/table-columns/useTableColumns";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { HoverCopyText } from "@/components/ui/hover-copy-text";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { dayMonth } from "@/features/orders/kyivDate";
import { formatOrderMoney, type DerivedOrderRecord } from "@/features/orders/orderRecords";
import { useIsNarrowViewport } from "@/hooks/useIsNarrowViewport";
import { MOBILE_CARD_LIST, MOBILE_PAGE_BODY } from "@/layout/mobileRhythm";
import { cn } from "@/lib/utils";
import {
  CARRIER_LABELS,
  DIRECTION_LABELS,
  STATUS_LABELS,
  STATUS_TONES,
  attentionReason,
  type groupShipments,
  type Shipment,
} from "./shipments";

type ColumnId = "title" | "order" | "carrier" | "status" | "date" | "cost";

const COLUMNS = defineTableColumns<ColumnId>({
  ids: ["title", "order", "carrier", "status", "date", "cost"],
  columns: {
    title: { label: "Що · куди", def: 300, min: 150 },
    order: { label: "Замовлення", def: 200, min: 120 },
    carrier: { label: "Перевізник · ТТН", def: 180, min: 140 },
    status: { label: "Стан", def: 210, min: 140 },
    date: { label: "Дата", def: 100, min: 76 },
    cost: { label: "Ціна", def: 120, min: 92 },
  },
  grow: "title",
  fixedPx: 0,
  flexMinPx: 124,
  storageKey: "shipments-table-columns:v1",
  varPrefix: "shcol",
});

type RowProps = {
  item: Shipment;
  order: DerivedOrderRecord | undefined;
  reason: string | null;
  onOpen: (item: Shipment) => void;
  onAdvance: (item: Shipment) => void;
  onOpenOrder: (orderId: string) => void;
  busy: boolean;
};

const advanceLabel = (item: Shipment) =>
  item.status === "to_send" ? "Відправлено" : item.status === "in_transit" || item.status === "problem" ? "Отримано" : null;

const dateText = (item: Shipment) =>
  item.status === "to_send"
    ? item.dueOn ? `до ${dayMonth(item.dueOn)}` : "—"
    : item.receivedOn ?? item.shippedOn ? dayMonth((item.receivedOn ?? item.shippedOn)!) : "—";

const costMeta = (item: Shipment) =>
  item.status === "cancelled" ? null : item.payer === "client" ? "платить клієнт" : item.cost === null ? null : item.paidOn ? "оплачено" : "не оплачено";

const costText = (item: Shipment) => (item.cost === null ? "не вказано" : formatOrderMoney(item.cost, "UAH"));

function StatusCell({ item, reason }: { item: Shipment; reason: string | null }) {
  const detail = reason ?? (item.trackingStatus && item.status !== "to_send" ? item.trackingStatus : null);
  return (
    <div className="min-w-0">
      <Badge tone={reason && item.status !== "problem" ? "warning" : STATUS_TONES[item.status]} size="sm">
        {STATUS_LABELS[item.status]}
      </Badge>
      {detail ? (
        <div className={cn("mt-0.5 truncate text-xs", reason ? "text-destructive" : "text-muted-foreground")} title={detail}>
          {detail}
        </div>
      ) : null}
    </div>
  );
}

function ShipmentRow({ item, order, reason, onOpen, onAdvance, onOpenOrder, busy }: RowProps) {
  const next = advanceLabel(item);
  return (
    <TableRow className="group cursor-pointer" onClick={() => onOpen(item)}>
      <TableCell>
        <TableTitleCell title={item.title} meta={[DIRECTION_LABELS[item.direction], item.destination]} />
      </TableCell>
      <TableCell>
        {order ? (
          <button
            type="button"
            className="block max-w-full text-left"
            onClick={(event) => {
              event.stopPropagation();
              onOpenOrder(order.id);
            }}
          >
            <span className="block truncate font-mono text-sm text-foreground hover:underline">{order.quoteNumber}</span>
            <span className="block truncate text-xs text-muted-foreground">{order.customerName}</span>
          </button>
        ) : (
          <span className="text-xs text-muted-foreground">Без замовлення</span>
        )}
      </TableCell>
      <TableCell>
        <div className="truncate text-sm text-foreground">{CARRIER_LABELS[item.carrier]}</div>
        {item.ttnNumber ? (
          <HoverCopyText
            value={item.ttnNumber}
            textClassName="font-mono text-xs text-muted-foreground"
            successMessage="Номер ТТН скопійовано"
            copyLabel="Скопіювати номер ТТН"
          >
            {item.ttnNumber}
          </HoverCopyText>
        ) : null}
      </TableCell>
      <TableCell>
        <StatusCell item={item} reason={reason} />
      </TableCell>
      <TableCell className="whitespace-nowrap text-sm">{dateText(item)}</TableCell>
      <TableCell className="text-right">
        <div className={item.cost === null ? "text-xs text-muted-foreground" : TABLE_MONEY_TEXT}>{costText(item)}</div>
        {costMeta(item) ? <div className="truncate text-xs text-muted-foreground">{costMeta(item)}</div> : null}
      </TableCell>
      <TableCell className="text-right">
        {next ? (
          <Button
            size="xs"
            variant="outline"
            disabled={busy}
            onClick={(event) => {
              event.stopPropagation();
              onAdvance(item);
            }}
          >
            {next}
          </Button>
        ) : null}
      </TableCell>
    </TableRow>
  );
}

function ShipmentCard({ item, order, reason, onOpen, onAdvance, busy }: RowProps) {
  const next = advanceLabel(item);
  return (
    <div className="relative rounded-xl border border-line-strong bg-card p-3">
      <button type="button" className="block w-full text-left after:absolute after:inset-0" onClick={() => onOpen(item)}>
        <span className="flex items-start justify-between gap-3">
          <span className="line-clamp-2 min-w-0 text-sm font-semibold text-foreground">{item.title}</span>
          <span className={cn("shrink-0 text-sm", item.cost === null ? "text-muted-foreground" : "figure font-semibold")}>
            {item.cost === null ? "без ціни" : costText(item)}
          </span>
        </span>
        <span className="mt-1 block truncate text-xs text-muted-foreground">
          {[DIRECTION_LABELS[item.direction], item.destination].filter(Boolean).join(" · ")}
        </span>
        <span className="mt-0.5 block truncate text-xs text-muted-foreground">
          {[order ? `${order.quoteNumber}, ${order.customerName}` : "Без замовлення", CARRIER_LABELS[item.carrier], item.ttnNumber]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </button>
      <div className="mt-2 flex items-center justify-between gap-2 border-t border-line-subtle pt-2">
        <StatusCell item={item} reason={reason} />
        {next ? (
          <Button size="md" variant="outline" className="relative z-[1] shrink-0" disabled={busy} onClick={() => onAdvance(item)}>
            {next}
          </Button>
        ) : (
          <span className="shrink-0 text-xs text-muted-foreground">{dateText(item)}</span>
        )}
      </div>
    </div>
  );
}

/** Список відправок групами: терміновіше вгорі. На телефоні — картки. */
export function ShipmentsTable({
  groups,
  orderById,
  today,
  nowMs,
  busyId,
  ...handlers
}: {
  groups: ReturnType<typeof groupShipments>;
  orderById: Map<string, DerivedOrderRecord>;
  today: string;
  nowMs: number;
  busyId: string | null;
} & Pick<RowProps, "onOpen" | "onAdvance" | "onOpenOrder">) {
  const isNarrow = useIsNarrowViewport();
  const { containerRef, ...columns } = useTableColumns(COLUMNS);

  const rowProps = (item: Shipment): RowProps => ({
    item,
    order: item.orderId ? orderById.get(item.orderId) : undefined,
    reason: attentionReason(item, today, nowMs),
    busy: busyId === item.id,
    ...handlers,
  });

  if (isNarrow) {
    return (
      <div className={cn(MOBILE_PAGE_BODY, "space-y-5 pb-3")}>
        {groups.map((group) => (
          <section key={group.key} aria-label={group.label}>
            <h2 className="mb-2 text-sm font-semibold text-foreground">
              {group.label} <span className="font-normal text-muted-foreground">{group.items.length}</span>
            </h2>
            <div className={MOBILE_CARD_LIST}>
              {group.items.map((item) => (
                <ShipmentCard key={item.id} {...rowProps(item)} />
              ))}
            </div>
          </section>
        ))}
      </div>
    );
  }

  return (
    <div ref={containerRef}>
      <Table variant="list" size="sm" stickyHeader className="table-fixed">
        <TableHeader>
          <TableRow>
            {COLUMNS.ids.map((id) => (
              <ResizableHead key={id} spec={COLUMNS} columnId={id} controller={columns} className={id === "cost" ? "text-right" : undefined} />
            ))}
            <TableHead aria-label="Дія" />
          </TableRow>
        </TableHeader>
        {groups.map((group) => (
          <TableBody key={group.key}>
            <TableRow className="bg-tint-subtle hover:bg-tint-subtle">
              <TableCell colSpan={COLUMNS.ids.length + 1} className="text-xs font-semibold text-foreground">
                {group.label} <span className="font-normal text-muted-foreground">{group.items.length}</span>
              </TableCell>
            </TableRow>
            {group.items.map((item) => (
              <ShipmentRow key={item.id} {...rowProps(item)} />
            ))}
          </TableBody>
        ))}
      </Table>
    </div>
  );
}
