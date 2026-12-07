import { useEffect, useMemo, useState } from "react";

import { AppSectionLoader } from "@/components/app/AppSectionLoader";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { TabsContent } from "@/components/ui/tabs";
import { getHeaderConfig } from "@/layout/headerConfig";
import { PAGE_SURFACES } from "@/layout/pageSurfaces";
import { supabase } from "@/lib/supabaseClient";
import { cn } from "@/lib/utils";
import { aggregateWebVitals, type Metric, type SummaryRow, THRESHOLDS } from "@/features/observability/webVitalsSummary";

/**
 * Вкладка «Швидкість» на сторінці «Здоровʼя»: як CRM відкривається в реальних
 * працівників (tosho.web_vitals, пише src/lib/webVitals.ts).
 *
 * Показуємо 75-й перцентиль, як Google: «у трьох із чотирьох відкриттів не
 * гірше за це число». Середнє ховало б саме ті повільні випадки, на які
 * скаржаться.
 */

const RANGES = [
  { key: 1, label: "Доба" },
  { key: 7, label: "7 днів" },
  { key: 30, label: "30 днів" },
] as const;

const DEVICES = [
  { key: "all", label: "Усі" },
  { key: "desktop", label: "ПК" },
  { key: "mobile", label: "Телефон" },
] as const;

function surfaceTitle(surfaceId: string) {
  const surface = PAGE_SURFACES.find((item) => item.id === surfaceId);
  if (!surface) return surfaceId === "other" ? "Інше" : surfaceId;
  return getHeaderConfig(surface.path.replace(/:[^/]+/g, "x")).title || surfaceId;
}

function formatValue(metric: Metric, value: number | undefined) {
  if (value === undefined) return "—";
  if (metric === "CLS") return value.toFixed(2).replace(".", ",");
  if (metric === "LCP") return `${(value / 1000).toFixed(1).replace(".", ",")} с`;
  return `${Math.round(value)} мс`;
}

function toneOf(metric: Metric, value: number | undefined) {
  if (value === undefined) return "text-muted-foreground";
  const { good, poor } = THRESHOLDS[metric];
  if (value <= good) return "tone-text-success";
  if (value > poor) return "text-destructive";
  return "tone-text-warning";
}

export function WebVitalsTabPanel() {
  const [days, setDays] = useState<number>(7);
  const [device, setDevice] = useState<string>("all");
  const [rows, setRows] = useState<SummaryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void (async () => {
      setLoading(true);
      setLoadError(null);
      const { data, error } = await supabase.schema("tosho").rpc("web_vitals_summary", { p_days: days });
      if (!active) return;
      if (error) {
        // Між деплоєм і міграцією функції ще немає — кажемо це людською.
        setLoadError(/could not find|does not exist/i.test(error.message ?? "") ? "Вимірювання ще вмикається — зазирніть за кілька хвилин." : error.message);
        setRows([]);
      } else {
        setRows((data ?? []) as SummaryRow[]);
      }
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [days]);

  const aggregated = useMemo(() => aggregateWebVitals(rows, device), [rows, device]);
  const overall = useMemo(() => aggregateWebVitals(rows.map((row) => ({ ...row, surface: "all" })), device)[0], [rows, device]);

  return (
    <TabsContent value="speed" className="mt-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-sm font-semibold text-foreground">Швидкість у працівників</div>
          <div className="mt-0.5 text-xs text-muted-foreground">
            Заміри з браузерів команди: у трьох із чотирьох відкриттів не гірше за ці числа.
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {[
            { items: DEVICES, value: device, set: (key: string | number) => setDevice(String(key)) },
            { items: RANGES, value: days, set: (key: string | number) => setDays(Number(key)) },
          ].map((group, index) => (
            <div key={index} className="inline-flex items-center gap-1 rounded-xl border border-line bg-tint-subtle p-1">
              {group.items.map((item) => (
                <Button
                  key={item.key}
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => group.set(item.key)}
                  className={cn("px-3 text-xs font-medium", group.value === item.key && "bg-background text-foreground")}
                >
                  {item.label}
                </Button>
              ))}
            </div>
          ))}
        </div>
      </div>

      {loading ? (
        <AppSectionLoader label="Рахуємо швидкість..." className="border-none bg-transparent py-12" />
      ) : loadError ? (
        <div className="rounded-xl border border-line bg-card-glass p-4 text-sm text-muted-foreground">{loadError}</div>
      ) : aggregated.length === 0 ? (
        <div className="rounded-xl border border-line bg-card-glass p-6 text-center text-sm text-muted-foreground">
          Замірів за цей період ще немає. Вони з'являються, щойно хтось відкриває CRM.
        </div>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            {(
              [
                { metric: "LCP", label: "Відкриття", hint: "норма до 2,5 с" },
                { metric: "INP", label: "Відгук", hint: "норма до 200 мс" },
                { metric: "CLS", label: "Стрибки", hint: "норма до 0,10" },
              ] as const
            ).map((card) => (
              <div key={card.metric} className="min-w-0 rounded-xl border border-line bg-card-glass p-3 sm:p-4">
                <div className="text-3xs font-semibold uppercase tracking-caps text-muted-foreground">{card.label}</div>
                <div className={cn("mt-1 text-lg font-semibold tabular-nums sm:text-2xl", toneOf(card.metric, overall?.values[card.metric]))}>
                  {formatValue(card.metric, overall?.values[card.metric])}
                </div>
                <div className="mt-0.5 text-2xs text-muted-foreground max-sm:hidden">{card.hint}</div>
              </div>
            ))}
          </div>

          <div className="overflow-x-auto rounded-xl border border-line bg-card-glass">
            <Table variant="list" className="max-sm:[&_td]:px-2 max-sm:[&_th]:px-2">
              <TableHeader>
                <TableRow>
                  <TableHead>Сторінка</TableHead>
                  <TableHead className="text-right">Відкриття</TableHead>
                  <TableHead className="text-right">Відгук</TableHead>
                  <TableHead className="text-right">Стрибки</TableHead>
                  <TableHead className="text-right max-sm:hidden">Замірів</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {aggregated.map((row) => (
                  <TableRow key={row.surface}>
                    <TableCell className="min-w-0 max-w-[220px] truncate font-medium max-sm:max-w-[120px]">{surfaceTitle(row.surface)}</TableCell>
                    {(["LCP", "INP", "CLS"] as const).map((metric) => (
                      <TableCell key={metric} className={cn("whitespace-nowrap text-right tabular-nums", toneOf(metric, row.values[metric]))}>
                        {formatValue(metric, row.values[metric])}
                      </TableCell>
                    ))}
                    <TableCell className="text-right tabular-nums text-muted-foreground max-sm:hidden">{row.samples}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}
    </TabsContent>
  );
}
