import { describe, expect, it } from "vitest";

import { getRunCostTotal } from "./quoteRuns";

/** Собівартість тиражу = (модель + нанесення) × кількість + логістика. */
describe("getRunCostTotal", () => {
  it("(модель + нанесення) × кількість + логістика", () => {
    expect(
      getRunCostTotal({ quantity: 10, unit_price_model: 100, unit_price_print: 20, logistics_cost: 50 })
    ).toBe(1250);
  });

  it("null у цінах і логістиці вважається нулем", () => {
    expect(
      getRunCostTotal({ quantity: 10, unit_price_model: null, unit_price_print: null, logistics_cost: null })
    ).toBe(0);
    expect(
      getRunCostTotal({ quantity: 5, unit_price_model: 10, unit_price_print: null, logistics_cost: null })
    ).toBe(50);
  });

  it("лише логістика — це не нуль", () => {
    expect(
      getRunCostTotal({ quantity: 100, unit_price_model: 0, unit_price_print: 0, logistics_cost: 500 })
    ).toBe(500);
  });
});
