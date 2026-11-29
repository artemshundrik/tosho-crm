import { describe, expect, it } from "vitest";

import { resolveQuoteStatusGate } from "./quoteStatusGates";

/** Гейт нульової собівартості (REQ-289) у вузлі resolveQuoteStatusGate. */

const DEAL = "standard" as const;
const MSG = "Немає собівартості в 1 тиражі: Кружка — 5 шт. Попросіть проєктного менеджера внести вартість товару й нанесення.";

describe("resolveQuoteStatusGate: нульова собівартість", () => {
  it("для estimated/awaiting_approval/approved віддає «Собівартість не внесена» з повідомленням", () => {
    for (const s of ["estimated", "awaiting_approval", "approved"]) {
      const gate = resolveQuoteStatusGate(s, false, DEAL, 0, MSG);
      expect(gate?.title).toBe("Собівартість не внесена");
      expect(gate?.message).toBe(MSG);
    }
  });

  it("для estimating і cancelled — null навіть із повідомленням", () => {
    expect(resolveQuoteStatusGate("estimating", false, DEAL, 0, MSG)).toBeNull();
    expect(resolveQuoteStatusGate("cancelled", false, DEAL, 0, MSG)).toBeNull();
  });

  it("незбережений тираж важить більше за нуль", () => {
    expect(resolveQuoteStatusGate("estimated", false, DEAL, 1, MSG)?.title).toBe("Тираж не збережено");
  });

  it("нуль важить більше за накрутку", () => {
    expect(resolveQuoteStatusGate("approved", true, DEAL, 0, MSG)?.title).toBe("Собівартість не внесена");
  });

  it("порожнє повідомлення (null/undefined) нічого не змінює", () => {
    expect(resolveQuoteStatusGate("estimated", false, DEAL, 0, null)).toBeNull();
    expect(resolveQuoteStatusGate("estimated", false, DEAL, 0)).toBeNull();
    expect(resolveQuoteStatusGate("approved", true, DEAL, 0, null)?.title).toBe("Спершу погодження ціни");
  });
});
