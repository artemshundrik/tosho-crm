import { describe, expect, it } from "vitest";

import { renderApprovalPage, type ApprovalPageInput } from "./customerApprovalPage";

const ITEM = "11111111-1111-4111-8111-111111111111";

const base: ApprovalPageInput = {
  code: "Ab3xK9P2qZ7m",
  baseUrl: "https://tosho.pro",
  title: "Футболки з логотипом «Зерно»",
  customerName: "кав'ярні «Зерно»",
  quoteNumber: "TS-1226-0412",
  versionLabel: "версія 2",
  status: "pending",
  decidedAt: null,
  decidedByName: null,
  decidedComment: null,
  decidedPins: [],
  decidedRunChoice: [],
  expiresAt: "2026-12-31T12:00:00.000Z",
  managerName: "Олена Коваль",
  managerPhone: "+380 67 123 45 67",
  hasManagerPhoto: false,
  files: [{ name: "zerno_v2.png", hasPreview: true }],
  offer: {
    currency: "грн",
    items: [
      {
        id: ITEM,
        position: 1,
        name: "Футболка",
        description: "Хакі",
        methodsSummary: "",
        placementSummary: "",
        unit: "шт",
        imageUrl: "",
        imageSrc: "",
        runs: [
          { id: "22222222-2222-4222-8222-222222222221", qty: 50, unitPrice: 850, lineTotal: 42500 },
          { id: "22222222-2222-4222-8222-222222222222", qty: 100, unitPrice: 760, lineTotal: 76000 },
        ],
      },
    ],
  },
};

describe("renderApprovalPage", () => {
  it("екранує все, що написали люди", () => {
    const html = renderApprovalPage({
      ...base,
      title: `"><script>alert(1)</script>`,
      customerName: `<img src=x onerror=alert(1)>`,
      files: [{ name: `<svg onload=alert(1)>.png`, hasPreview: true }],
    });
    expect(html).not.toContain("<script>alert");
    expect(html).not.toContain("<img src=x");
    expect(html).not.toContain("<svg onload");
  });

  it("чекає рішення: кнопки, скрипт і сума за першим тиражем", () => {
    const html = renderApprovalPage(base);
    expect(html).toContain("data-approve");
    expect(html).toContain("/share/approval-page.js");
    expect(html).toContain("42 500 грн");
    expect(html).toContain("Чекає вашого рішення");
  });

  it("після погодження: без кнопок, з тим тиражем, який обрали", () => {
    const html = renderApprovalPage({
      ...base,
      status: "approved",
      decidedAt: "2026-12-07T12:30:00.000Z",
      decidedByName: "Олена",
      decidedRunChoice: [{ itemId: ITEM, runId: "22222222-2222-4222-8222-222222222222" }],
    });
    expect(html).not.toContain("data-approve");
    expect(html).toContain("Дякуємо, погоджено");
    expect(html).toContain("76 000 грн");
  });

  it("правки: показує, що саме попросили", () => {
    const html = renderApprovalPage({
      ...base,
      status: "changes",
      decidedComment: "Білі нитки",
      decidedPins: [{ file: 0, x: 0.5, y: 0.5, text: "Логотип більший" }],
    });
    expect(html).toContain("Правки надіслано");
    expect(html).toContain("Білі нитки");
    expect(html).toContain("Логотип більший");
  });

  it("лише макет без КП: без суми, з версією", () => {
    const html = renderApprovalPage({ ...base, offer: null, quoteNumber: null });
    expect(html).not.toContain("Що входить");
    expect(html).toContain("Версія");
  });
});
