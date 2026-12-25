import { BENTO_CARD, BENTO_LABEL, BentoFact, HeroShell, SplitBar } from "@/components/app/bento";
import { TABLE_MONEY_TEXT } from "@/components/app/table-kit";
import { EmptyStateCard } from "@/components/ui/empty-state-card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatOrderMoney, type DerivedOrderRecord } from "@/features/orders/orderRecords";
import { useIsNarrowViewport } from "@/hooks/useIsNarrowViewport";
import { pluralWordUk } from "@/lib/lastSeen";
import { cn } from "@/lib/utils";
import {
  CARRIER_LABELS,
  DIRECTION_LABELS,
  monthLabel,
  previousMonth,
  summarizeMonth,
  type OrderCostRow,
  type Shipment,
  type ShipmentCarrier,
} from "./shipments";

const money = (value: number) => formatOrderMoney(value, "UAH");

const spentText = (spent: number | null) => (spent === null ? "без ціни" : money(spent));

const CARRIER_COLORS: Record<ShipmentCarrier, string> = {
  nova_poshta: "bg-chart-1",
  taxi: "bg-chart-2",
  cargo: "bg-chart-3",
  pickup: "bg-chart-4",
  other: "bg-chart-5",
};

/** «Витрачено на замовлення з закладеного»: червоне, коли вийшли за план. */
export function LogisticsVsPlan({ spent, planned }: { spent: number; planned: number | null | undefined }) {
  const over = planned != null && spent > planned;
  return (
    <span className="whitespace-nowrap">
      <span className={cn("figure", over ? "font-medium text-destructive" : "text-foreground")}>{money(spent)}</span>
      <span className="text-muted-foreground">{planned == null ? " · без плану" : ` із ${money(planned)}`}</span>
    </span>
  );
}

export function LogisticsCosts({
  shipments,
  month,
  orderById,
  onOpenOrder,
}: {
  shipments: Shipment[];
  month: string;
  orderById: Map<string, DerivedOrderRecord>;
  onOpenOrder: (orderId: string) => void;
}) {
  const isNarrow = useIsNarrowViewport();
  const summary = summarizeMonth(shipments, month);
  const previous = previousMonth(month);
  const previousTotal = summarizeMonth(shipments, previous).total;
  const difference = summary.total - previousTotal;

  if (summary.count === 0) {
    return (
      <div className="px-5 max-md:px-4">
        <EmptyStateCard
          badgeLabel={monthLabel(month)}
          title="За цей місяць відправок немає"
          description="Витрати рахуються самі з відправок, де вказана ціна й платимо ми."
        />
      </div>
    );
  }

  const orderName = (row: OrderCostRow) => {
    const order = row.orderId ? orderById.get(row.orderId) : undefined;
    return {
      number: order?.quoteNumber ?? (row.orderId ? "Замовлення" : "Без замовлення"),
      customer: order?.customerName ?? (row.orderId ? "Немає у списку" : "Зразки, документи, матеріали"),
      planned: order?.plannedLogistics,
    };
  };
  const countText = (count: number) => `${count} ${pluralWordUk(count, "відправка", "відправки", "відправок")}`;

  return (
    <div className="space-y-4 px-5 max-md:px-4">
      <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <HeroShell
          label={`Витрати на логістику · ${monthLabel(month)}`}
          value={money(summary.total)}
          suffix={countText(summary.count)}
          footnote={
            <>
              <BentoFact value={money(summary.unpaid)} label="ще не оплачено" />
              {previousTotal > 0 && difference !== 0 ? (
                <BentoFact
                  value={money(Math.abs(difference))}
                  label={`${difference > 0 ? "більше" : "менше"}, ніж за ${monthLabel(previous).toLowerCase()}`}
                />
              ) : null}
              {summary.paidByClient > 0 ? <BentoFact value={summary.paidByClient} label="оплачує клієнт, тут не враховано" /> : null}
              {summary.withoutCost > 0 ? <BentoFact value={summary.withoutCost} label="без ціни, сума неповна" /> : null}
            </>
          }
        >
          <SplitBar
            className="mt-4"
            parts={summary.byCarrier.map(({ id, total }) => ({
              key: id,
              label: CARRIER_LABELS[id],
              weight: total,
              valueText: money(total),
              color: CARRIER_COLORS[id],
            }))}
          />
        </HeroShell>
        <section className={cn(BENTO_CARD, "p-4 sm:p-5")} aria-label="За напрямом">
          <div className={BENTO_LABEL}>За напрямом</div>
          <dl className="mt-3 space-y-2 text-sm">
            {summary.byDirection.map(({ id, total }) => (
              <div key={id} className="flex items-baseline justify-between gap-3">
                <dt className="text-muted-foreground">{DIRECTION_LABELS[id]}</dt>
                <dd className="figure font-medium text-foreground">{money(total)}</dd>
              </div>
            ))}
            {summary.byDirection.length === 0 ? <div className="text-muted-foreground">Цін ще не внесли</div> : null}
          </dl>
        </section>
      </div>

      {summary.orders.length === 0 ? null : (
        <section className={cn(BENTO_CARD, "overflow-hidden")} aria-label="По замовленнях">
          <div className="px-4 pb-2 pt-4">
            <div className="text-sm font-semibold text-foreground">По замовленнях</div>
            <div className="text-xs text-muted-foreground">
              «Із закладеного» рахує все замовлення за весь час, а не лише цей місяць.
            </div>
          </div>
          {isNarrow ? (
            <div className="divide-y divide-line-subtle">
              {summary.orders.map((row) => {
                const name = orderName(row);
                return (
                  <button
                    key={row.orderId ?? "none"}
                    type="button"
                    disabled={!row.orderId}
                    onClick={() => row.orderId && onOpenOrder(row.orderId)}
                    className="block w-full px-4 py-3 text-left"
                  >
                    <span className="flex items-baseline justify-between gap-3 text-sm">
                      <span className="min-w-0 truncate font-medium text-foreground">{name.customer}</span>
                      <span className="figure shrink-0 font-semibold">{spentText(row.spent)}</span>
                    </span>
                    <span className="mt-0.5 flex items-baseline justify-between gap-3 text-xs text-muted-foreground">
                      <span className="shrink-0">{name.number}</span>
                      {row.orderId ? <LogisticsVsPlan spent={row.spentTotal} planned={name.planned} /> : <span>{countText(row.count)}</span>}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <Table variant="analytics" size="sm" className="table-fixed">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-[160px]">Замовлення</TableHead>
                  <TableHead>Замовник</TableHead>
                  <TableHead className="w-[110px] text-right">Відправок</TableHead>
                  <TableHead className="w-[150px] text-right">За місяць</TableHead>
                  <TableHead className="w-[220px] text-right">Із закладеного</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {summary.orders.map((row) => {
                  const name = orderName(row);
                  return (
                    <TableRow
                      key={row.orderId ?? "none"}
                      className={row.orderId ? "cursor-pointer" : undefined}
                      onClick={() => row.orderId && onOpenOrder(row.orderId)}
                    >
                      <TableCell className={cn("truncate text-sm", row.orderId && "font-mono")}>{name.number}</TableCell>
                      <TableCell className="truncate">{name.customer}</TableCell>
                      <TableCell className="text-right">{row.count}</TableCell>
                      <TableCell className={TABLE_MONEY_TEXT}>{spentText(row.spent)}</TableCell>
                      <TableCell className="text-right">
                        {row.orderId ? <LogisticsVsPlan spent={row.spentTotal} planned={name.planned} /> : "—"}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </section>
      )}
    </div>
  );
}
