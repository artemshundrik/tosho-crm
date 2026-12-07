import { describe, expect, it } from "vitest";

import { buildDrillMessage } from "./restore-drill-report.mjs";

describe("buildDrillMessage", () => {
  it("успіх — зелений звіт із лічильниками", () => {
    const text = buildDrillMessage(
      { ok: true, archive: "20261207-023000Z-database.tar.gz", counts: { quotes: 900, orders: 300, customers: 450 }, dataLagHours: 0.5, restoreErrors: 0 },
      "https://example.test/run"
    );
    expect(text).toContain("🟢");
    expect(text).toContain("прорахунків: 900");
    expect(text).toContain("за 0.5 год до бекапу");
    expect(text).toContain("https://example.test/run");
  });

  it("провал — червоний звіт із причинами і без markdown", () => {
    const text = buildDrillMessage({ ok: false, reason: "у GitHub не додані секрети Dropbox", problems: ["таблиця orders порожня"] });
    expect(text).toContain("🔴");
    expect(text).toContain("• у GitHub не додані секрети Dropbox");
    expect(text).toContain("• таблиця orders порожня");
    expect(text).not.toMatch(/\*\*|^#|^>/m);
  });

  it("немає звіту — так і каже", () => {
    expect(buildDrillMessage(null)).toContain("звіту немає");
  });
});
