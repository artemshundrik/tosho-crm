/**
 * Онлайн-погодження (tosho.pro/a/<code>): чиста логіка без мережі.
 *
 * Тут те, що можна перевірити тестом: схеми запитів, підсумок за обраними
 * тиражами, текст правки для дизайнера і патч метаданих дизайн-задачі. Мережа
 * й база — у customer-approval.ts.
 */

import { z } from "zod";

import { DESIGN_STATUS_TEXT, designApprovalBlockers } from "./designTaskTelegram";

export const APPROVAL_CODE_PATTERN = /^[A-Za-z0-9]{12}$/;
export const APPROVAL_LINK_TTL_DAYS = 45;

// guid, а не uuid: zod 4 перевіряє версію UUID, а id у базі бувають різні.
const uuid = z.guid();
const text = (max: number) => z.string().trim().max(max);

const fileSchema = z
  .object({
    bucket: z.literal("attachments"),
    path: z.string().min(1).max(1024),
    name: z.string().trim().min(1).max(255),
    outputId: z.string().trim().max(80).optional(),
    outputKind: z.enum(["visualization", "layout"]).optional(),
  })
  .strict();

const runSchema = z
  .object({
    id: uuid,
    qty: z.number().finite().min(0).max(10_000_000),
    unitPrice: z.number().finite().min(0).max(100_000_000),
    lineTotal: z.number().finite().min(0).max(10_000_000_000),
  })
  .strict();

const itemSchema = z
  .object({
    id: uuid,
    position: z.number().int().min(0).max(999),
    name: text(300),
    description: text(600).optional().default(""),
    methodsSummary: text(400).optional().default(""),
    placementSummary: text(400).optional().default(""),
    unit: text(20).optional().default("шт"),
    imageUrl: z.string().trim().max(2048).optional().default(""),
    runs: z.array(runSchema).min(1).max(12),
  })
  .strict();

export const offerSchema = z
  .object({
    currency: text(8).optional().default("грн"),
    validUntil: text(60).optional(),
    sellerName: text(200).optional(),
    managerPhone: text(40).optional(),
    managerEmail: text(120).optional(),
    vatNote: text(60).optional(),
    items: z.array(itemSchema).min(1).max(60),
  })
  .strict();

export type ApprovalOffer = z.infer<typeof offerSchema>;
export type ApprovalFile = z.infer<typeof fileSchema>;

export const createSchema = z
  .object({
    quoteId: uuid.optional(),
    designTaskId: uuid.optional(),
    title: z.string().trim().min(1).max(200),
    customerName: text(200).optional(),
    versionLabel: text(40).optional(),
    files: z.array(fileSchema).max(30).default([]),
    offer: offerSchema.optional(),
  })
  .strict()
  .refine((value) => Boolean(value.quoteId || value.designTaskId), { message: "Потрібен прорахунок або дизайн-задача" })
  .refine((value) => !value.offer || Boolean(value.quoteId), { message: "Пропозиція можлива лише з прорахунком" })
  .refine((value) => value.files.length > 0 || Boolean(value.offer), { message: "Нема чого показати замовнику" });

export type CreateApprovalInput = z.infer<typeof createSchema>;

const pinSchema = z
  .object({
    file: z.number().int().min(0).max(29),
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
    text: z.string().trim().min(1).max(500),
  })
  .strict();

export type ApprovalPin = z.infer<typeof pinSchema>;

export const decisionSchema = z
  .object({
    decision: z.enum(["approved", "changes"]),
    name: z.string().trim().min(2).max(120),
    comment: text(4000).optional().default(""),
    pins: z.array(pinSchema).max(30).default([]),
    runChoice: z.array(z.object({ itemId: uuid, runId: uuid }).strict()).max(60).default([]),
  })
  .strict()
  .refine((value) => value.decision === "approved" || value.comment.length > 0 || value.pins.length > 0, {
    message: "Опишіть, що змінити",
  });

export type ApprovalDecisionInput = z.infer<typeof decisionSchema>;

/** «42 500 грн»: пробіл тисяч нерозривний, як у PDF. */
export function formatMoney(value: number, currency = "грн"): string {
  const rounded = Math.round(value * 100) / 100;
  const formatted = new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 2 }).format(rounded);
  return `${formatted.replace(/\s/g, " ")} ${currency}`;
}

/**
 * Тираж позиції, який рахуємо в підсумок. Один тираж — він і є; кілька —
 * той, що обрав замовник, інакше перший (найменший): так само сторінка
 * показує вибір за замовчуванням.
 */
export function pickedRuns(offer: ApprovalOffer, choice: Array<{ itemId: string; runId: string }>) {
  const chosen = new Map(choice.map((entry) => [entry.itemId, entry.runId]));
  return offer.items.map((item) => {
    const run = item.runs.find((candidate) => candidate.id === chosen.get(item.id)) ?? item.runs[0];
    return { item, run };
  });
}

export function offerTotal(offer: ApprovalOffer, choice: Array<{ itemId: string; runId: string }>): number {
  return pickedRuns(offer, choice).reduce((sum, { run }) => sum + run.lineTotal, 0);
}

/** Лише ті вибори, що справді є в знімку і справді вибір (позиція з кількома тиражами). */
export function sanitizeRunChoice(offer: ApprovalOffer | null | undefined, choice: Array<{ itemId: string; runId: string }>) {
  if (!offer) return [];
  return choice.filter((entry) => {
    const item = offer.items.find((candidate) => candidate.id === entry.itemId);
    return Boolean(item && item.runs.length > 1 && item.runs.some((run) => run.id === entry.runId));
  });
}

/** Текст правки для дизайнера: загальний коментар і пронумеровані позначки. */
export function changeRequestText(params: {
  comment: string;
  pins: ApprovalPin[];
  files: Array<{ name: string }>;
}): string {
  const lines: string[] = [];
  if (params.comment.trim()) lines.push(params.comment.trim());
  if (params.pins.length > 0) {
    if (lines.length > 0) lines.push("");
    lines.push("Позначки на макеті:");
    params.pins.forEach((pin, index) => {
      const file = params.files[pin.file]?.name;
      const where = params.files.length > 1 && file ? ` («${file}»)` : "";
      lines.push(`${index + 1}. ${pin.text}${where}`);
    });
  }
  return lines.join("\n");
}

const str = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const strArray = (value: unknown) =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && item.trim().length > 0) : [];

export type DesignDecisionPlan = {
  /** Патч метаданих; порожній — нічого не міняти. */
  patch: Record<string, unknown>;
  expectedStatus: string;
  toStatus: string | null;
  /** Чому статус не рухаємо (людською мовою), коли не рухаємо. */
  reason: string | null;
  events: Array<{ action: string; actor_name: string; title: string; metadata: Record<string, unknown> }>;
};

const APPROVE_FROM = new Set(["pm_review", "client_review"]);
/** Той самий набір, що CHANGE_REQUEST_AUTO_CHANGES_STATUSES у CRM. */
const CHANGES_FROM = new Set(["pm_review", "client_review"]);

/**
 * Що зробити з дизайн-задачею після рішення замовника.
 *
 * Погодив: «На погодженні» (або «Дизайн готовий») → «Затверджено». Якщо
 * затверджені візуали/макети ще не позначені, позначаємо ті, що бачив
 * замовник: саме їх він і погодив. Лишились блокери (наприклад, погодив лише
 * візуал, а задача вимагає ще й макет) — статус не чіпаємо, менеджер вирішить.
 *
 * Правки: нова правка до ТЗ (так само, як її записав би менеджер) і статус
 * «Правки», якщо задача була на перевірці чи погодженні.
 */
export function planDesignDecision(params: {
  metadata: Record<string, unknown> | null | undefined;
  decision: "approved" | "changes";
  customerLabel: string;
  comment: string;
  pins: ApprovalPin[];
  files: ApprovalFile[];
  code: string;
  versionLabel: string | null;
  nowIso: string;
  newId: () => string;
}): DesignDecisionPlan {
  const meta = params.metadata ?? {};
  const current = str(meta.status);
  const actor = `Замовник · ${params.customerLabel}`;
  const statusTitle = (to: string) =>
    `Статус: ${DESIGN_STATUS_TEXT[current] ?? current} → ${DESIGN_STATUS_TEXT[to] ?? to}`;

  if (params.decision === "approved") {
    if (!APPROVE_FROM.has(current)) {
      return {
        patch: {},
        expectedStatus: current,
        toStatus: null,
        reason: `задача в статусі «${DESIGN_STATUS_TEXT[current] ?? current}»`,
        events: [],
      };
    }
    const selection: Record<string, unknown> = {};
    for (const kind of ["visualization", "layout"] as const) {
      const key = kind === "visualization" ? "selected_visual_output_file_ids" : "selected_layout_output_file_ids";
      const singleKey = kind === "visualization" ? "selected_visual_output_file_id" : "selected_layout_output_file_id";
      if (strArray(meta[key]).length > 0 || str(meta[singleKey])) continue;
      const seen = params.files
        .filter((file) => file.outputKind === kind && file.outputId)
        .map((file) => file.outputId as string);
      if (seen.length > 0) selection[key] = seen;
    }
    const next = { ...meta, ...selection };
    const blockers = designApprovalBlockers(next);
    if (blockers.length > 0) {
      return { patch: {}, expectedStatus: current, toStatus: null, reason: blockers.join(". "), events: [] };
    }
    return {
      patch: { ...selection, status: "approved", status_changed_at: params.nowIso, customer_approved_at: params.nowIso },
      expectedStatus: current,
      toStatus: "approved",
      reason: null,
      events: [
        {
          action: "design_task_status",
          actor_name: actor,
          title: statusTitle("approved"),
          metadata: {
            source: "design_task_status",
            from_status: current,
            to_status: "approved",
            via: "customer_link",
            approval_code: params.code,
            version_label: params.versionLabel,
            design_task_type: str(meta.design_task_type) || null,
            assignee_user_id: str(meta.assignee_user_id) || null,
          },
        },
      ],
    };
  }

  const requestText = changeRequestText({ comment: params.comment, pins: params.pins, files: params.files });
  const changeRequest = {
    id: params.newId(),
    status: "pending",
    request_text: requestText,
    reason: null,
    priority: null,
    impact: null,
    requested_by: null,
    requested_by_label: actor,
    requested_at: params.nowIso,
    decision_at: null,
    decided_by: null,
    decided_by_label: null,
    decision_note: null,
    applied_version_id: null,
    source: "customer_link",
    approval_code: params.code,
    pins: params.pins,
  };
  const existing = Array.isArray(meta.design_brief_change_requests) ? meta.design_brief_change_requests : [];
  const moveToChanges = CHANGES_FROM.has(current);
  const patch: Record<string, unknown> = {
    design_brief_change_requests: [changeRequest, ...existing],
    ...(moveToChanges ? { status: "changes", status_changed_at: params.nowIso } : {}),
  };
  const events: DesignDecisionPlan["events"] = [
    {
      action: "design_task_brief_change_request",
      actor_name: actor,
      title: "Замовник надіслав правки онлайн",
      metadata: {
        source: "design_task_brief_change_request",
        change_request_id: changeRequest.id,
        status: "pending",
        via: "customer_link",
        approval_code: params.code,
        pins_count: params.pins.length,
      },
    },
  ];
  if (moveToChanges) {
    events.push({
      action: "design_task_status",
      actor_name: actor,
      title: statusTitle("changes"),
      metadata: {
        source: "design_task_status",
        from_status: current,
        to_status: "changes",
        reason: "brief_change_request",
        change_request_id: changeRequest.id,
        via: "customer_link",
        approval_code: params.code,
        design_task_type: str(meta.design_task_type) || null,
        assignee_user_id: str(meta.assignee_user_id) || null,
      },
    });
  }
  return {
    patch,
    expectedStatus: current,
    toStatus: moveToChanges ? "changes" : null,
    reason: moveToChanges ? null : `задача в статусі «${DESIGN_STATUS_TEXT[current] ?? current}», правку додано без зміни статусу`,
    events,
  };
}

const QUOTE_REASON_TEXT: Record<string, string> = {
  already_approved: "прорахунок уже був затверджений",
  status_not_awaiting: "прорахунок не був у статусі «На погодженні», переведіть його вручну",
  zero_cost: "у тиражі нульова собівартість, статус не змінено",
  locked: "прорахунок саме редагували, статус не змінено, переведіть вручну",
  error: "статус не вдалося змінити автоматично, переведіть вручну",
};

export function quoteReasonText(reason: string | null | undefined): string | null {
  if (!reason) return null;
  return QUOTE_REASON_TEXT[reason] ?? QUOTE_REASON_TEXT.error;
}

/** Перегляд сторінки ботами месенджерів (картка-прев'ю) — не «замовник відкрив». */
export function isLinkPreviewBot(userAgent: string | undefined | null): boolean {
  if (!userAgent) return true;
  return /bot|crawler|spider|preview|facebookexternalhit|whatsapp|viber|telegram|slack|discord|skype|vkshare|embedly|curl|wget|python|node-fetch|go-http/i.test(
    userAgent
  );
}
