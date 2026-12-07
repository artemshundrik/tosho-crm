import { describe, expect, it } from "vitest";

import {
  changeRequestText,
  createSchema,
  decisionSchema,
  formatMoney,
  isLinkPreviewBot,
  offerTotal,
  planDesignDecision,
  quoteReasonText,
  sanitizeRunChoice,
  type ApprovalOffer,
} from "./customerApproval";

const ITEM = "11111111-1111-4111-8111-111111111111";
const RUN_50 = "22222222-2222-4222-8222-222222222221";
const RUN_100 = "22222222-2222-4222-8222-222222222222";
const BAG = "33333333-3333-4333-8333-333333333333";
const BAG_RUN = "44444444-4444-4444-8444-444444444444";

const offer: ApprovalOffer = {
  currency: "грн",
  items: [
    {
      id: ITEM,
      position: 1,
      name: "Футболка",
      description: "",
      methodsSummary: "",
      placementSummary: "",
      unit: "шт",
      imageUrl: "",
      runs: [
        { id: RUN_50, qty: 50, unitPrice: 850, lineTotal: 42500 },
        { id: RUN_100, qty: 100, unitPrice: 760, lineTotal: 76000 },
      ],
    },
    {
      id: BAG,
      position: 2,
      name: "Шопер",
      description: "",
      methodsSummary: "",
      placementSummary: "",
      unit: "шт",
      imageUrl: "",
      runs: [{ id: BAG_RUN, qty: 100, unitPrice: 125, lineTotal: 12500 }],
    },
  ],
};

const base = {
  customerLabel: "Олена",
  comment: "",
  pins: [],
  code: "Ab3xK9P2qZ7m",
  versionLabel: "версія 2",
  nowIso: "2026-12-07T12:00:00.000Z",
  newId: () => "cr-1",
};

describe("сума за тиражами", () => {
  it("без вибору бере перший тираж, з вибором — обраний", () => {
    expect(offerTotal(offer, [])).toBe(55000);
    expect(offerTotal(offer, [{ itemId: ITEM, runId: RUN_100 }])).toBe(88500);
  });

  it("вибір чужого тиражу або позиції з одним тиражем відкидається", () => {
    expect(
      sanitizeRunChoice(offer, [
        { itemId: ITEM, runId: RUN_100 },
        { itemId: ITEM, runId: BAG_RUN },
        { itemId: BAG, runId: BAG_RUN },
      ])
    ).toEqual([{ itemId: ITEM, runId: RUN_100 }]);
    expect(sanitizeRunChoice(null, [{ itemId: ITEM, runId: RUN_100 }])).toEqual([]);
  });

  it("гроші з нерозривними пробілами, як у PDF", () => {
    expect(formatMoney(42500)).toBe("42 500 грн");
  });
});

describe("схеми", () => {
  it("правки без тексту й позначок не приймаємо", () => {
    expect(decisionSchema.safeParse({ decision: "changes", name: "Олена" }).success).toBe(false);
    expect(decisionSchema.safeParse({ decision: "changes", name: "Олена", comment: "Більший лого" }).success).toBe(true);
    expect(
      decisionSchema.safeParse({ decision: "changes", name: "Олена", pins: [{ file: 0, x: 0.5, y: 0.5, text: "тут" }] }).success
    ).toBe(true);
  });

  it("без імені не приймаємо, позначка за межами макета — теж", () => {
    expect(decisionSchema.safeParse({ decision: "approved", name: " " }).success).toBe(false);
    expect(
      decisionSchema.safeParse({ decision: "changes", name: "Олена", pins: [{ file: 0, x: 1.4, y: 0.5, text: "тут" }] }).success
    ).toBe(false);
  });

  it("посилання без прорахунку й задачі або порожнє — відмова", () => {
    expect(createSchema.safeParse({ title: "x", files: [] }).success).toBe(false);
    expect(createSchema.safeParse({ title: "x", designTaskId: ITEM, files: [] }).success).toBe(false);
    expect(createSchema.safeParse({ title: "x", designTaskId: ITEM, offer }).success).toBe(false);
    expect(createSchema.safeParse({ title: "x", quoteId: ITEM, offer }).success).toBe(true);
  });
});

describe("текст правки для дизайнера", () => {
  it("коментар і пронумеровані позначки; назва макета — лише коли їх кілька", () => {
    const pins = [
      { file: 0, x: 0.1, y: 0.1, text: "Логотип більший" },
      { file: 1, x: 0.1, y: 0.1, text: "Білі нитки" },
    ];
    expect(changeRequestText({ comment: "Загалом ок", pins, files: [{ name: "Перед" }, { name: "Спина" }] })).toBe(
      "Загалом ок\n\nПозначки на макеті:\n1. Логотип більший («Перед»)\n2. Білі нитки («Спина»)"
    );
    expect(changeRequestText({ comment: "", pins: pins.slice(0, 1), files: [{ name: "Перед" }] })).toBe(
      "Позначки на макеті:\n1. Логотип більший"
    );
  });
});

describe("рішення по дизайн-задачі", () => {
  const visual = { bucket: "attachments" as const, path: "teams/x/a.png", name: "a.png", outputId: "v1", outputKind: "visualization" as const };

  it("погодив: «На погодженні» → «Затверджено», позначає побачений візуал", () => {
    const plan = planDesignDecision({
      ...base,
      decision: "approved",
      metadata: { status: "client_review", design_task_type: "visualization", design_output_files: [{ id: "v1", output_kind: "visualization" }] },
      files: [visual],
    });
    expect(plan.toStatus).toBe("approved");
    expect(plan.patch).toMatchObject({ status: "approved", selected_visual_output_file_ids: ["v1"] });
    expect(plan.events[0]).toMatchObject({ action: "design_task_status", actor_name: "Замовник · Олена" });
  });

  it("погодив, але вже позначений інший візуал — вибір менеджера не перезаписуємо", () => {
    const plan = planDesignDecision({
      ...base,
      decision: "approved",
      metadata: { status: "client_review", design_task_type: "visualization", selected_visual_output_file_ids: ["v0"] },
      files: [visual],
    });
    expect(plan.patch.selected_visual_output_file_ids).toBeUndefined();
    expect(plan.toStatus).toBe("approved");
  });

  it("погодив візуал, а задача вимагає ще й макет — статус не чіпаємо, пояснюємо", () => {
    const plan = planDesignDecision({
      ...base,
      decision: "approved",
      metadata: {
        status: "client_review",
        design_task_type: "visualization",
        design_output_files: [
          { id: "v1", output_kind: "visualization" },
          { id: "l1", output_kind: "layout" },
        ],
      },
      files: [visual],
    });
    expect(plan.toStatus).toBeNull();
    expect(plan.patch).toEqual({});
    expect(plan.reason).toContain("макет");
  });

  it("погодив задачу, що вже в роботі, — нічого не рухаємо", () => {
    const plan = planDesignDecision({ ...base, decision: "approved", metadata: { status: "in_progress" }, files: [visual] });
    expect(plan.toStatus).toBeNull();
    expect(plan.reason).toContain("В роботі");
  });

  it("правки: нова правка першою, статус «Правки», старі правки на місці", () => {
    const plan = planDesignDecision({
      ...base,
      decision: "changes",
      comment: "Логотип більший",
      metadata: { status: "client_review", design_brief_change_requests: [{ id: "old" }] },
      files: [visual],
    });
    const requests = plan.patch.design_brief_change_requests as Array<Record<string, unknown>>;
    expect(requests.map((entry) => entry.id)).toEqual(["cr-1", "old"]);
    expect(requests[0]).toMatchObject({ status: "pending", request_text: "Логотип більший", requested_by: null, source: "customer_link" });
    expect(plan.patch.status).toBe("changes");
    expect(plan.events.map((entry) => entry.action)).toEqual(["design_task_brief_change_request", "design_task_status"]);
  });

  it("правки до задачі в роботі — правку додаємо, статус лишаємо", () => {
    const plan = planDesignDecision({ ...base, decision: "changes", comment: "Ще", metadata: { status: "in_progress" }, files: [] });
    expect(plan.patch.status).toBeUndefined();
    expect(plan.toStatus).toBeNull();
    expect(plan.events).toHaveLength(1);
  });
});

describe("дрібниці", () => {
  it("боти месенджерів не рахуються як «замовник відкрив»", () => {
    expect(isLinkPreviewBot("TelegramBot (like TwitterBot)")).toBe(true);
    expect(isLinkPreviewBot("WhatsApp/2.23")).toBe(true);
    expect(isLinkPreviewBot("")).toBe(true);
    expect(isLinkPreviewBot("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Safari/604.1")).toBe(false);
  });

  it("причина, чому статус КП не змінився, — людською мовою", () => {
    expect(quoteReasonText("zero_cost")).toContain("собівартість");
    expect(quoteReasonText("невідома")).toContain("вручну");
    expect(quoteReasonText(null)).toBeNull();
  });
});
