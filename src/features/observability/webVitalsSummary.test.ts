import { describe, expect, it } from "vitest";

import { aggregateWebVitals } from "./webVitalsSummary";

const row = (surface: string, device: string, metric: string, p75: number, samples: number) => ({
  surface,
  device,
  metric,
  p75,
  samples,
  poor_share: 0,
});

describe("aggregateWebVitals", () => {
  it("зважує пристрої за кількістю замірів і сортує від найповільнішої", () => {
    const result = aggregateWebVitals(
      [
        row("quotes", "desktop", "LCP", 1000, 30),
        row("quotes", "mobile", "LCP", 5000, 10),
        row("design", "desktop", "LCP", 4000, 5),
        row("quotes", "desktop", "TTFB", 300, 30),
      ],
      "all"
    );
    expect(result.map((item) => item.surface)).toEqual(["design", "quotes"]);
    expect(result[1].values.LCP).toBe(2000);
    expect(result[1].samples).toBe(40);
    expect(result[1].values).not.toHaveProperty("TTFB");
  });

  it("фільтрує за пристроєм", () => {
    const result = aggregateWebVitals([row("quotes", "desktop", "LCP", 1000, 3), row("quotes", "mobile", "INP", 400, 2)], "mobile");
    expect(result).toHaveLength(1);
    expect(result[0].values).toEqual({ INP: 400 });
  });
});
