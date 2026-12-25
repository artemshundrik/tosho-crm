import { CARRIER_LABELS, type summarizeMonth } from "@/features/logistics/shipments";
import { formatOrderMoney } from "@/features/orders/orderRecords";

const uah = (value: number) => formatOrderMoney(value, "UAH");

/** Секція «Логістика» у витратах місяця: суми приходять із відправок, тут їх не правлять. */
export function FinanceLogistics({
  summary,
  manualTotal,
}: {
  summary: ReturnType<typeof summarizeMonth>;
  /** Скільки внесли вручну за статтею «Логістика» цього ж місяця. */
  manualTotal: number;
}) {
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-card">
      <dl className="divide-y divide-line-subtle">
        {summary.byCarrier.map(({ id, total }) => (
          <div key={id} className="flex items-baseline justify-between gap-3 px-4 py-2.5 text-sm">
            <dt className="text-foreground">{CARRIER_LABELS[id]}</dt>
            <dd className="figure font-semibold text-foreground">{uah(total)}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-line-subtle bg-tint-subtle px-4 py-2.5 text-xs text-muted-foreground">
        <span>Рахується само з розділу «Логістика»</span>
        {summary.unpaid > 0 ? <span>ще не оплачено {uah(summary.unpaid)}</span> : null}
        {summary.withoutCost > 0 ? <span>без ціни: {summary.withoutCost}, сума неповна</span> : null}
      </div>
      {manualTotal > 0 && summary.total > 0 ? (
        <p className="border-t border-line-subtle px-4 py-2.5 text-xs text-warning-foreground">
          За статтею «Логістика» цього місяця ще й внесено вручну {uah(manualTotal)}. Якщо це ті самі поїздки, прибери
          ручний запис, бо сума порахована двічі.
        </p>
      ) : null}
    </div>
  );
}
