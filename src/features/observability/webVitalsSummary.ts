/** Чиста логіка вкладки «Швидкість»: пороги й зведення по сторінках. */

export type SummaryRow = {
  surface: string;
  device: string;
  metric: string;
  p75: number;
  samples: number;
  poor_share: number;
};

export type Metric = "LCP" | "INP" | "CLS";

/** Пороги Google: ≤ good — добре, > poor — погано. */
export const THRESHOLDS: Record<Metric, { good: number; poor: number }> = {
  LCP: { good: 2500, poor: 4000 },
  INP: { good: 200, poor: 500 },
  CLS: { good: 0.1, poor: 0.25 },
};

export type Aggregated = { surface: string; samples: number; values: Partial<Record<Metric, number>> };

/** Кілька пристроїв в одну цифру — зважено за кількістю замірів. */
export function aggregateWebVitals(rows: SummaryRow[], device: string): Aggregated[] {
  const bySurface = new Map<string, { samples: number; sums: Partial<Record<Metric, { total: number; weight: number }>> }>();
  for (const row of rows) {
    if (device !== "all" && row.device !== device) continue;
    if (!(row.metric in THRESHOLDS)) continue;
    const metric = row.metric as Metric;
    const entry = bySurface.get(row.surface) ?? { samples: 0, sums: {} };
    if (metric === "LCP") entry.samples += row.samples;
    const sum = entry.sums[metric] ?? { total: 0, weight: 0 };
    sum.total += row.p75 * row.samples;
    sum.weight += row.samples;
    entry.sums[metric] = sum;
    bySurface.set(row.surface, entry);
  }
  return [...bySurface.entries()]
    .map(([surface, entry]) => {
      const values: Partial<Record<Metric, number>> = {};
      for (const metric of Object.keys(entry.sums) as Metric[]) {
        const sum = entry.sums[metric];
        if (sum && sum.weight > 0) values[metric] = sum.total / sum.weight;
      }
      return { surface, samples: entry.samples, values };
    })
    .sort((a, b) => (b.values.LCP ?? 0) - (a.values.LCP ?? 0));
}
