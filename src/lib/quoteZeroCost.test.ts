import { describe, expect, it } from "vitest";

import {
  findZeroCostRuns,
  isZeroCostGatedStatus,
  QuoteZeroCostError,
  zeroCostGateMessage,
} from "./quoteZeroCost";

const zero = { quantity: 10, unit_price_model: 0, unit_price_print: 0, logistics_cost: 0 };
const paid = { quantity: 10, unit_price_model: 5, unit_price_print: 1, logistics_cost: 0 };

describe("isZeroCostGatedStatus", () => {
  it("true для estimated, awaiting_approval, approved", () => {
    for (const s of ["estimated", "awaiting_approval", "approved"]) expect(isZeroCostGatedStatus(s)).toBe(true);
  });
  it("рух назад і скасування не під гейтом", () => {
    for (const s of ["new", "estimating", "cancelled"]) expect(isZeroCostGatedStatus(s)).toBe(false);
  });
});

describe("findZeroCostRuns", () => {
  it("не-gated статус — завжди порожньо, навіть з нулями", () => {
    const runs = [{ id: "r1", quote_item_id: "i1", ...zero }];
    expect(findZeroCostRuns({ nextStatus: "estimating", runs, items: [{ id: "i1" }] })).toEqual([]);
    expect(findZeroCostRuns({ nextStatus: "cancelled", runs, items: [{ id: "i1" }] })).toEqual([]);
  });

  it("estimated: усі нульові тиражі", () => {
    const runs = [
      { id: "r1", quote_item_id: "i1", ...zero },
      { id: "r2", quote_item_id: "i1", ...paid },
      { id: "r3", quote_item_id: "i2", ...zero },
    ];
    const found = findZeroCostRuns({ nextStatus: "estimated", runs, items: [{ id: "i1" }, { id: "i2" }] });
    expect(found.map((r) => r.id)).toEqual(["r1", "r3"]);
  });

  it("awaiting_approval поводиться як estimated", () => {
    const runs = [{ id: "r1", quote_item_id: "i1", ...zero }];
    expect(findZeroCostRuns({ nextStatus: "awaiting_approval", runs, items: [{ id: "i1" }] })).toHaveLength(1);
  });

  it("усі тиражі з собівартістю > 0 — нічого не знайдено", () => {
    const runs = [{ id: "r1", quote_item_id: "i1", ...paid }];
    expect(findZeroCostRuns({ nextStatus: "estimated", runs, items: [{ id: "i1" }] })).toEqual([]);
  });

  it("тиражі з quantity 0 не рахуються", () => {
    const runs = [{ id: "r1", quote_item_id: "i1", ...zero, quantity: 0 }];
    expect(findZeroCostRuns({ nextStatus: "estimated", runs, items: [{ id: "i1" }] })).toEqual([]);
  });

  it("логістика 500 при моделі й нанесенні 0 — НЕ нуль", () => {
    const runs = [{ id: "r1", quote_item_id: "i1", ...zero, logistics_cost: 500 }];
    expect(findZeroCostRuns({ nextStatus: "estimated", runs, items: [{ id: "i1" }] })).toEqual([]);
    expect(findZeroCostRuns({ nextStatus: "approved", runs, items: [{ id: "i1" }] })).toEqual([]);
  });

  it("null у цінах вважається нулем", () => {
    const runs = [
      { id: "r1", quote_item_id: "i1", quantity: 3, unit_price_model: null, unit_price_print: null, logistics_cost: null },
    ];
    expect(
      findZeroCostRuns({ nextStatus: "estimated", runs: runs as never, items: [{ id: "i1" }] })
    ).toHaveLength(1);
  });

  describe("approved — лише взяте клієнтом", () => {
    it("позиція з is_approved === false пропускається", () => {
      const runs = [{ id: "r1", quote_item_id: "i1", ...zero }];
      expect(findZeroCostRuns({ nextStatus: "approved", runs, items: [{ id: "i1", is_approved: false }] })).toEqual([]);
    });

    it("is_approved null/undefined — позиція вважається взятою", () => {
      const runs = [{ id: "r1", quote_item_id: "i1", ...zero }];
      expect(findZeroCostRuns({ nextStatus: "approved", runs, items: [{ id: "i1", is_approved: null }] })).toHaveLength(1);
      expect(findZeroCostRuns({ nextStatus: "approved", runs, items: [{ id: "i1" }] })).toHaveLength(1);
    });

    it("обраний тираж (is_approved) нульовий — блок, інший нульовий необраний — ні", () => {
      const runs = [
        { id: "r1", quote_item_id: "i1", ...paid },
        { id: "r2", quote_item_id: "i1", ...zero, is_approved: true },
      ];
      expect(findZeroCostRuns({ nextStatus: "approved", runs, items: [{ id: "i1" }] }).map((r) => r.id)).toEqual(["r2"]);

      const runs2 = [
        { id: "r1", quote_item_id: "i1", ...zero },
        { id: "r2", quote_item_id: "i1", ...paid, is_approved: true },
      ];
      expect(findZeroCostRuns({ nextStatus: "approved", runs: runs2, items: [{ id: "i1" }] })).toEqual([]);
    });

    it("єдиний тираж позиції вважається обраним", () => {
      const runs = [{ id: "r1", quote_item_id: "i1", ...zero }];
      expect(findZeroCostRuns({ nextStatus: "approved", runs, items: [{ id: "i1" }] }).map((r) => r.id)).toEqual(["r1"]);
    });

    it("кілька тиражів, жоден не позначений — позиція пропускається", () => {
      const runs = [
        { id: "r1", quote_item_id: "i1", ...zero },
        { id: "r2", quote_item_id: "i1", ...zero },
      ];
      expect(findZeroCostRuns({ nextStatus: "approved", runs, items: [{ id: "i1" }] })).toEqual([]);
    });

    it("тиражі з quantity 0 не впливають на вибір єдиного тиражу", () => {
      const runs = [
        { id: "r1", quote_item_id: "i1", ...zero },
        { id: "r2", quote_item_id: "i1", ...zero, quantity: 0 },
      ];
      expect(findZeroCostRuns({ nextStatus: "approved", runs, items: [{ id: "i1" }] }).map((r) => r.id)).toEqual(["r1"]);
    });

    it("тиражі без quote_item_id — кожен як окрема взята позиція", () => {
      const runs = [
        { id: "r1", quote_item_id: null, ...zero },
        { id: "r2", ...zero },
        { id: "r3", quote_item_id: null, ...paid },
      ];
      expect(findZeroCostRuns({ nextStatus: "approved", runs, items: [] }).map((r) => r.id)).toEqual(["r1", "r2"]);
    });
  });
});

describe("zeroCostGateMessage", () => {
  it("містить кількість, позицію з кількістю й прохання до проєктного менеджера", () => {
    const msg = zeroCostGateMessage([
      { label: "Футболка — Тираж 1", quantity: 50 },
      { label: "Кепка — Тираж 2", quantity: 120 },
    ]);
    expect(msg).toContain("Немає собівартості");
    expect(msg).toContain("2");
    expect(msg).toContain("Футболка — Тираж 1");
    expect(msg).toContain("50 шт");
    expect(msg).toContain("Кепка — Тираж 2");
    expect(msg).toContain("120 шт");
    expect(msg).toContain("проєктного менеджера");
  });

  it("для одного тиража — «1 тиражі»", () => {
    const msg = zeroCostGateMessage([{ label: "Кружка", quantity: 5 }]);
    expect(msg).toContain("1 тиражі");
  });

  it("для кількох — «тиражах»", () => {
    const msg = zeroCostGateMessage([
      { label: "A", quantity: 1 },
      { label: "B", quantity: 2 },
    ]);
    expect(msg).toContain("2 тиражах");
  });
});

describe("QuoteZeroCostError", () => {
  it("є Error з name і quoteId", () => {
    const err = new QuoteZeroCostError("Собівартість не внесена");
    expect(err).toBeInstanceOf(Error);
    expect(err.name).toBe("QuoteZeroCostError");
    expect(err.message).toContain("Собівартість не внесена");
    err.quoteId = "q1";
    expect(err.quoteId).toBe("q1");
  });
});

describe("describeZeroCostGate", () => {
  it("підписує тираж назвою позиції, без позиції — «Тираж»", async () => {
    const { describeZeroCostGate } = await import("./quoteZeroCost");
    const msg = describeZeroCostGate({
      nextStatus: "estimated",
      runs: [
        { id: "r1", quote_item_id: "i1", ...zero },
        { id: "r2", quote_item_id: null, ...zero, quantity: 7 },
      ],
      items: [{ id: "i1", title: "Футболка" }],
    });
    expect(msg).toContain("Футболка — 10 шт");
    expect(msg).toContain("Тираж — 7 шт");
  });

  it("усе порахано — null", async () => {
    const { describeZeroCostGate } = await import("./quoteZeroCost");
    expect(describeZeroCostGate({ nextStatus: "estimated", runs: [{ id: "r1", quote_item_id: "i1", ...paid }], items: [] })).toBeNull();
  });
});
