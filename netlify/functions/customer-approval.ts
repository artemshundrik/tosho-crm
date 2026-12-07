import { randomInt, randomUUID } from "node:crypto";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { deliverNotifications } from "./_notificationDelivery";
import { buildAppUrl } from "./_lib/appUrl";
import {
  APPROVAL_CODE_PATTERN,
  APPROVAL_LINK_TTL_DAYS,
  createSchema,
  decisionSchema,
  formatMoney,
  isLinkPreviewBot,
  offerSchema,
  offerTotal,
  pickedRuns,
  planDesignDecision,
  quoteReasonText,
  sanitizeRunChoice,
  type ApprovalFile,
  type ApprovalOffer,
} from "./_lib/customerApproval";
import { renderApprovalPage, renderApprovalUnavailablePage, type ApprovalPageStatus } from "./_lib/customerApprovalPage";
import { DESIGN_STATUS_TEXT } from "./_lib/designTaskTelegram";
import { parseBody } from "./_lib/parseBody";
import {
  ACCESS_TTL_SECONDS,
  renderCover,
  renderManagerPhoto,
  renderVisual,
  signManagerPhoto,
  signPreview,
} from "./_lib/shareImages";

/**
 * Онлайн-погодження КП і макетів (tosho.pro/a/<code>).
 *
 * POST без коду: менеджер створює посилання. Вхід обов'язковий; прорахунок і
 *       дизайн-задачу шукаємо ВІД ІМЕНІ менеджера (RLS сама скаже, чи вони
 *       його команди), а право на кожен файл перевіряє сховище — як у file-share.
 * GET /a/<code>: публічна сторінка. Перепустка — сам код (12 знаків, ~70 біт).
 * POST /a/<code>: рішення замовника. Без входу, але одне на посилання:
 *       customer_approval_decide блокує рядок і пише все однією транзакцією.
 */

type HttpEvent = {
  httpMethod?: string;
  path?: string;
  body?: string | null;
  headers?: Record<string, string | undefined>;
  queryStringParameters?: Record<string, string | undefined> | null;
};

type ApprovalRow = {
  code: string;
  team_id: string;
  quote_id: string | null;
  design_task_id: string | null;
  title: string;
  customer_name: string | null;
  content: { offer?: unknown; quoteNumber?: string | null; managerPhone?: string | null } | null;
  files: ApprovalFile[];
  version_label: string | null;
  created_by: string;
  created_by_name: string | null;
  created_at: string;
  expires_at: string;
  opened_at: string | null;
  status: ApprovalPageStatus;
  decided_at: string | null;
  decided_by_name: string | null;
};

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
const ROUTE_PATTERN = /^\/a\/([A-Za-z0-9]{12})(?:\/(?:(v|d|i)\/(\d{1,2})|(c|m)))?\/?$/;
// % ? # \ відсікаємо, бо сховище розкодує шлях уже після цієї перевірки.
const TEAM_PATH_PATTERN = /^teams\/([0-9a-f-]{36})\/(?!.*\.\.)[^%?#\\]+$/is;
const SELECT_COLUMNS =
  "code, team_id, quote_id, design_task_id, title, customer_name, content, files, version_label, created_by, created_by_name, created_at, expires_at, opened_at, status, decided_at, decided_by_name";

const json = (statusCode: number, body: Record<string, unknown>) => ({
  statusCode,
  headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  body: JSON.stringify(body),
});

const pageCsp =
  "default-src 'none'; img-src 'self' https: data:; style-src 'unsafe-inline'; font-src 'self'; script-src 'self'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'";

const html = (statusCode: number, body: string) => ({
  statusCode,
  headers: {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Robots-Tag": "noindex",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": pageCsp,
  },
  body,
});

const notFound = () => ({ statusCode: 404, headers: { "Cache-Control": "no-store" }, body: "" });
const redirect = (location: string) => ({
  statusCode: 302,
  headers: { Location: location, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
  body: "",
});

const generateCode = () => Array.from({ length: 12 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");

const str = (value: unknown) => (typeof value === "string" ? value.trim() : "");

const header = (event: HttpEvent, name: string) =>
  event.headers?.[name] ?? event.headers?.[name.toLowerCase()] ?? event.headers?.[name.toUpperCase()];

/**
 * Фото позиції: підписане посилання на наше сховище протухає за тиждень, тож
 * зберігаємо шлях і щоразу підписуємо заново; публічні й зовнішні https
 * (каталог постачальника) лишаємо як є, решту відкидаємо.
 *
 * ПІДПИСАНИЙ ШЛЯХ ПЕРЕВІРЯЄМО ВІД ІМЕНІ МЕНЕДЖЕРА. Сторінка потім підписує його
 * сервісним ключем, тож без цієї перевірки член однієї команди міг би вписати
 * шлях до чужого файлу й отримати його через /a/<code>/i/N.
 */
async function normalizeItemImage(url: string, supabaseUrl: string, userClient: SupabaseClient): Promise<string> {
  if (!url) return "";
  try {
    const parsed = new URL(url);
    const storage = new URL(supabaseUrl);
    if (parsed.origin === storage.origin) {
      if (/^\/storage\/v1\/(?:object|render\/image)\/public\//.test(parsed.pathname)) return parsed.toString();
      const match = /^\/storage\/v1\/(?:object|render\/image)\/sign\/([^/]+)\/(.+)$/.exec(parsed.pathname);
      if (!match) return "";
      const bucket = match[1];
      const path = decodeURIComponent(match[2]);
      if (path.split("/").some((part) => part === ".." || part === ".")) return "";
      const { data, error } = await userClient.storage.from(bucket).createSignedUrl(path, 60);
      return !error && data?.signedUrl ? `storage:${bucket}/${path}` : "";
    }
    return parsed.protocol === "https:" ? parsed.toString() : "";
  } catch {
    return "";
  }
}

function parseOffer(row: ApprovalRow): ApprovalOffer | null {
  const parsed = offerSchema.safeParse(row.content?.offer);
  return parsed.success ? parsed.data : null;
}

async function memberName(admin: SupabaseClient, userId: string): Promise<string | null> {
  const { data } = await admin
    .schema("tosho")
    .from("team_member_profiles")
    .select("full_name, first_name, last_name")
    .eq("user_id", userId)
    .limit(1)
    .maybeSingle();
  const row = data as { full_name?: string | null; first_name?: string | null; last_name?: string | null } | null;
  return (
    row?.full_name?.trim() || `${row?.first_name ?? ""} ${row?.last_name ?? ""}`.trim() || row?.first_name?.trim() || null
  );
}

// ── Створення ────────────────────────────────────────────────────────────────

async function handleCreate(event: HttpEvent, admin: SupabaseClient, supabaseUrl: string, anonKey: string) {
  const auth = header(event, "Authorization");
  const token = auth?.startsWith("Bearer ") ? auth.slice("Bearer ".length) : null;
  if (!token) return json(401, { error: "Missing Authorization token" });

  const parsed = parseBody(event.body, createSchema);
  if (!parsed.ok) return json(400, { error: parsed.error });
  const input = parsed.data;

  const userClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: userData, error: userError } = await userClient.auth.getUser();
  if (userError || !userData?.user) return json(401, { error: "Unauthorized" });
  const userId = userData.user.id;

  // Прорахунок і задачу читаємо ВІД ІМЕНІ менеджера: чужу команду RLS не покаже.
  let teamId: string | null = null;
  type QuoteRow = { id: string; team_id: string; number: string | null; status: string | null };
  type TaskRow = { id: string; team_id: string; metadata: Record<string, unknown> | null };
  let quote: QuoteRow | null = null;
  if (input.quoteId) {
    const { data } = await userClient
      .schema("tosho")
      .from("quotes")
      .select("id, team_id, number, status")
      .eq("id", input.quoteId)
      .maybeSingle();
    quote = (data as QuoteRow | null) ?? null;
    if (!quote) return json(403, { error: "Forbidden" });
    teamId = quote.team_id;
  }
  let task: TaskRow | null = null;
  if (input.designTaskId) {
    const { data } = await userClient
      .from("activity_log")
      .select("id, team_id, metadata")
      .eq("id", input.designTaskId)
      .eq("action", "design_task")
      .maybeSingle();
    task = (data as TaskRow | null) ?? null;
    if (!task) return json(403, { error: "Forbidden" });
    if (teamId && task.team_id !== teamId) return json(403, { error: "Forbidden" });
    teamId = task.team_id;
  }
  if (!teamId) return json(403, { error: "Forbidden" });
  const { data: isMember } = await userClient.rpc("is_team_member", { _team_id: teamId });
  if (isMember !== true) return json(403, { error: "Forbidden" });

  // Файли: лише з теки цієї команди і лише ті, які менеджер сам може відкрити.
  if (input.files.some((file) => TEAM_PATH_PATTERN.exec(file.path)?.[1] !== teamId)) {
    return json(403, { error: "Forbidden" });
  }
  const access = await Promise.all(input.files.map((file) => userClient.storage.from(file.bucket).createSignedUrl(file.path, 60)));
  if (access.some((result) => result.error || !result.data?.signedUrl)) return json(403, { error: "Forbidden" });

  // Тиражі в знімку мусять належати саме цьому прорахунку: їх потім позначатиме рішення.
  let offer: ApprovalOffer | null = null;
  if (input.offer && quote) {
    const runIds = input.offer.items.flatMap((item) => item.runs.map((run) => run.id));
    const { data: runs } = await admin
      .schema("tosho")
      .from("quote_item_runs")
      .select("id, quote_item_id")
      .eq("quote_id", quote.id)
      .in("id", runIds);
    const known = new Map(((runs ?? []) as Array<{ id: string; quote_item_id: string | null }>).map((run) => [run.id, run.quote_item_id]));
    const items = (
      await Promise.all(
        input.offer.items.map(async (item) => ({
          ...item,
          imageUrl: await normalizeItemImage(item.imageUrl, supabaseUrl, userClient),
          runs: item.runs.filter((run) => known.get(run.id) === item.id),
        }))
      )
    ).filter((item) => item.runs.length > 0);
    if (items.length === 0) return json(400, { error: "У пропозиції немає збережених тиражів" });
    offer = { ...input.offer, items };
  }

  const managerName = await memberName(admin, userId);
  const { data: profile } = await admin
    .schema("tosho")
    .from("team_member_profiles")
    .select("phone")
    .eq("user_id", userId)
    .limit(1)
    .maybeSingle();
  const managerPhone = input.offer?.managerPhone || (profile as { phone?: string | null } | null)?.phone?.trim() || null;

  const expiresAt = new Date(Date.now() + APPROVAL_LINK_TTL_DAYS * 24 * 60 * 60 * 1000).toISOString();
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const code = generateCode();
    const { error } = await admin.schema("tosho").from("customer_approvals").insert({
      code,
      team_id: teamId,
      quote_id: quote?.id ?? null,
      design_task_id: task?.id ?? null,
      title: input.title,
      customer_name: input.customerName || null,
      content: { offer, quoteNumber: quote?.number ?? null, managerPhone },
      files: input.files,
      version_label: input.versionLabel || null,
      created_by: userId,
      created_by_name: managerName,
      expires_at: expiresAt,
    });
    if (error) {
      if (error.code === "23505") continue;
      console.error("customer-approval: insert failed", error.message);
      return json(500, { error: "Не вдалося створити посилання" });
    }

    // Попередні неприйняті посилання на те саме — «є новіша версія».
    let older = admin
      .schema("tosho")
      .from("customer_approvals")
      .update({ status: "revoked" })
      .eq("team_id", teamId)
      .eq("status", "pending")
      .neq("code", code);
    older = quote ? older.eq("quote_id", quote.id) : older.is("quote_id", null);
    older = task ? older.eq("design_task_id", task.id) : older.is("design_task_id", null);
    const sideEffects: Array<PromiseLike<unknown>> = [
      older,
      admin.schema("tosho").from("customer_approval_events").insert({
        approval_code: code,
        team_id: teamId,
        quote_id: quote?.id ?? null,
        design_task_id: task?.id ?? null,
        kind: "sent",
        actor_user_id: userId,
        actor_name: managerName,
        seen: {
          total: offer ? offerTotal(offer, []) : null,
          files: input.files.map((file) => file.name),
          version: input.versionLabel ?? null,
        },
      }),
    ];
    if (quote) {
      sideEffects.push(
        admin.from("activity_log").insert({
          team_id: teamId,
          user_id: userId,
          actor_name: managerName,
          action: "надіслав на погодження",
          entity_type: "quotes",
          entity_id: quote.id,
          title: "Надіслано посилання на онлайн-погодження",
          href: `/orders/estimates/${quote.id}`,
          metadata: { source: "customer_approval", kind: "sent", approval_code: code, note: input.files.length ? `Макетів: ${input.files.length}` : undefined },
        })
      );
    }
    await Promise.allSettled(sideEffects);

    // «Пораховано» → «На погодженні» — від імені менеджера, тими самими гейтами,
    // що й кнопка статусу. Не пустило — посилання все одно працює.
    let quoteStatusChanged = false;
    if (quote && quote.status === "estimated") {
      const { data: changed, error: statusError } = await userClient
        .schema("tosho")
        .rpc("set_quote_status", { p_quote_id: quote.id, p_new_status: "awaiting_approval", p_note: "Надіслано на онлайн-погодження" });
      quoteStatusChanged = !statusError && changed !== false;
    }
    return json(200, { url: buildAppUrl(`/a/${code}`), code, expiresAt, quoteStatusChanged });
  }
  return json(500, { error: "Не вдалося створити посилання" });
}

// ── Публічна сторінка ────────────────────────────────────────────────────────

async function loadApproval(admin: SupabaseClient, code: string): Promise<ApprovalRow | null> {
  if (!APPROVAL_CODE_PATTERN.test(code)) return null;
  const { data } = await admin.schema("tosho").from("customer_approvals").select(SELECT_COLUMNS).eq("code", code).maybeSingle();
  return (data as ApprovalRow | null) ?? null;
}

/** Лише наше сховище: зовнішні фото сторінка вантажить напряму, без редиректу з tosho.pro. */
async function itemImage(admin: SupabaseClient, ref: string) {
  if (!ref.startsWith("storage:")) return notFound();
  const rest = ref.slice("storage:".length);
  const slash = rest.indexOf("/");
  if (slash <= 0) return notFound();
  const { data } = await admin.storage.from(rest.slice(0, slash)).createSignedUrl(rest.slice(slash + 1), ACCESS_TTL_SECONDS);
  return data?.signedUrl ? redirect(data.signedUrl) : notFound();
}

async function recordOpened(admin: SupabaseClient, row: ApprovalRow, event: HttpEvent) {
  if (row.opened_at || row.status !== "pending") return;
  const userAgent = header(event, "User-Agent") ?? "";
  if (isLinkPreviewBot(userAgent)) return;
  const { data } = await admin
    .schema("tosho")
    .from("customer_approvals")
    .update({ opened_at: new Date().toISOString() })
    .eq("code", row.code)
    .is("opened_at", null)
    .select("code");
  if (!data || data.length === 0) return;
  await admin.schema("tosho").from("customer_approval_events").insert({
    approval_code: row.code,
    team_id: row.team_id,
    quote_id: row.quote_id,
    design_task_id: row.design_task_id,
    kind: "opened",
    user_agent: userAgent.slice(0, 400),
  });
  // Тихо, лише в CRM: пуш на кожне відкриття був би шумом.
  await deliverNotifications(
    admin,
    [
      {
        user_id: row.created_by,
        title: "Замовник відкрив посилання на погодження",
        body: row.title,
        href: row.quote_id ? `/orders/estimates/${row.quote_id}` : `/design/${row.design_task_id}`,
        type: "info",
      },
    ],
    { silent: true, category: "customer_approval" }
  );
}

async function handlePage(event: HttpEvent, admin: SupabaseClient) {
  const route = ROUTE_PATTERN.exec(event.path ?? "");
  const query: Record<string, string | undefined> = route
    ? { code: route[1], ...(route[2] ? { [route[2]]: route[3] } : {}), ...(route[4] ? { [route[4]]: "1" } : {}) }
    : (event.queryStringParameters ?? {});
  const row = await loadApproval(admin, query.code ?? "");
  const expired = !row || new Date(row.expires_at).getTime() <= Date.now();
  // Рішення лишається видимим і після терміну: замовник може повернутись глянути.
  if (!row || (expired && row.status === "pending") || (expired && row.status === "revoked")) {
    return query.v || query.d || query.i || query.c || query.m ? notFound() : html(404, renderApprovalUnavailablePage());
  }

  const files = row.files ?? [];
  const pick = (raw: string | undefined) => (raw && /^\d{1,2}$/.test(raw) ? files[Number(raw)] : undefined);

  if (query.v !== undefined) {
    const file = pick(query.v);
    if (!file) return notFound();
    const visual = await renderVisual(admin, file);
    if (visual) return visual;
    const url = await signPreview(admin, file);
    return url ? redirect(url) : notFound();
  }
  if (query.d !== undefined) {
    const file = pick(query.d);
    if (!file) return notFound();
    const { data } = await admin.storage.from(file.bucket).createSignedUrl(file.path, ACCESS_TTL_SECONDS);
    return data?.signedUrl ? redirect(data.signedUrl) : notFound();
  }
  if (query.i !== undefined) {
    const offer = parseOffer(row);
    const item = offer?.items[Number(query.i)];
    return item ? itemImage(admin, item.imageUrl) : notFound();
  }
  if (query.c !== undefined) {
    return (await renderCover(admin, files)) ?? notFound();
  }
  if (query.m !== undefined) {
    const url = await signManagerPhoto(admin, row.created_by);
    return (url ? await renderManagerPhoto(url) : null) ?? notFound();
  }

  const offer = parseOffer(row);
  const [previews, managerPhoto, decisionEvent] = await Promise.all([
    Promise.all(files.map((file) => signPreview(admin, file))),
    signManagerPhoto(admin, row.created_by),
    row.status === "approved" || row.status === "changes"
      ? admin
          .schema("tosho")
          .from("customer_approval_events")
          .select("comment, pins, run_choice")
          .eq("approval_code", row.code)
          .in("kind", ["approved", "changes"])
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    recordOpened(admin, row, event).catch((error: unknown) =>
      console.warn("customer-approval: opened tracking failed", error instanceof Error ? error.message : error)
    ),
  ]);
  const decided = (decisionEvent.data ?? null) as {
    comment?: string | null;
    pins?: Array<{ file: number; x: number; y: number; text: string }>;
    run_choice?: Array<{ itemId?: string; runId?: string; item_id?: string; run_id?: string }>;
  } | null;

  return html(
    200,
    renderApprovalPage({
      code: row.code,
      baseUrl: buildAppUrl("/").replace(/\/$/, ""),
      title: row.title,
      customerName: row.customer_name,
      quoteNumber: row.content?.quoteNumber ?? null,
      versionLabel: row.version_label,
      status: row.status,
      decidedAt: row.decided_at,
      decidedByName: row.decided_by_name,
      decidedComment: decided?.comment ?? null,
      decidedPins: Array.isArray(decided?.pins) ? decided.pins : [],
      decidedRunChoice: (decided?.run_choice ?? []).map((entry) => ({
        itemId: entry.itemId ?? entry.item_id ?? "",
        runId: entry.runId ?? entry.run_id ?? "",
      })),
      expiresAt: row.expires_at,
      managerName: row.created_by_name,
      managerPhone: row.content?.managerPhone ?? null,
      hasManagerPhoto: Boolean(managerPhoto),
      files: files.map((file, index) => ({ name: file.name, hasPreview: Boolean(previews[index]) })),
      offer: offer
        ? {
            ...offer,
            items: offer.items.map((item, index) => ({ ...item, imageSrc: item.imageUrl.startsWith("storage:") ? `/a/${row.code}/i/${index}` : item.imageUrl })),
          }
        : null,
    })
  );
}

// ── Рішення замовника ────────────────────────────────────────────────────────

type DecideResult = {
  ok: boolean;
  reason?: string;
  status?: string;
  quote_changed?: boolean;
  quote_reason?: string | null;
  quote_status_from?: string | null;
  design_changed?: boolean;
};

async function handleDecision(event: HttpEvent, admin: SupabaseClient) {
  const route = ROUTE_PATTERN.exec(event.path ?? "");
  const code = route && !route[2] && !route[4] ? route[1] : str(event.queryStringParameters?.code);
  const row = await loadApproval(admin, code);
  if (!row) return json(404, { ok: false, reason: "not_found", error: "Посилання не знайдено" });
  if (row.status !== "pending") return json(409, { ok: false, reason: "already_decided" });
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    return json(410, { ok: false, reason: "expired", error: "Термін посилання минув. Напишіть менеджеру." });
  }

  const parsed = parseBody(event.body, decisionSchema);
  if (!parsed.ok) return json(400, { ok: false, error: "Перевірте ім'я та текст правки" });
  const input = parsed.data;
  const files = row.files ?? [];
  const pins = input.pins.filter((pin) => pin.file < files.length);
  const offer = parseOffer(row);
  const runChoice = sanitizeRunChoice(offer, input.runChoice);

  // Дизайн-задачу читаємо свіжою: патч рахуємо від того, що в ній зараз.
  type DecisionTask = { id: string; team_id: string; title: string | null; metadata: Record<string, unknown> | null };
  let task: DecisionTask | null = null;
  if (row.design_task_id) {
    const { data } = await admin
      .from("activity_log")
      .select("id, team_id, title, metadata")
      .eq("id", row.design_task_id)
      .eq("team_id", row.team_id)
      .eq("action", "design_task")
      .maybeSingle();
    task = (data as DecisionTask | null) ?? null;
  }
  const nowIso = new Date().toISOString();
  const plan = task
    ? planDesignDecision({
        metadata: task.metadata,
        decision: input.decision,
        customerLabel: input.name,
        comment: input.comment,
        pins,
        files,
        code: row.code,
        versionLabel: row.version_label,
        nowIso,
        newId: randomUUID,
      })
    : null;

  const total = offer ? offerTotal(offer, runChoice) : null;
  const seen = {
    total,
    currency: offer?.currency ?? null,
    runs: offer
      ? pickedRuns(offer, runChoice).map(({ item, run }) => ({ item: item.name, qty: run.qty, line_total: run.lineTotal }))
      : [],
    files: files.map((file) => file.name),
    version: row.version_label,
  };

  const { data, error } = await admin.schema("tosho").rpc("customer_approval_decide", {
    p_code: row.code,
    p_decision: input.decision,
    p_name: input.name,
    p_comment: input.comment,
    p_pins: pins,
    p_run_choice: runChoice.map((entry) => ({ item_id: entry.itemId, run_id: entry.runId })),
    p_seen: seen,
    p_user_agent: (header(event, "User-Agent") ?? "").slice(0, 400),
    p_design_patch: plan && Object.keys(plan.patch).length > 0 ? plan.patch : null,
    p_design_expected_status: plan?.expectedStatus ?? null,
    p_design_events: plan?.events ?? [],
  });
  if (error) {
    console.error("customer-approval: decide failed", error.message);
    return json(500, { ok: false, error: "Не вдалося зберегти рішення. Спробуйте ще раз." });
  }
  const result = (data ?? {}) as DecideResult;
  if (!result.ok) {
    const statusCode = result.reason === "already_decided" ? 409 : result.reason === "expired" ? 410 : 404;
    return json(statusCode, { ok: false, reason: result.reason });
  }

  try {
    await afterDecision(admin, { row, task, plan, input: { ...input, pins }, offer, runChoice, total, result });
  } catch (followError) {
    // Рішення вже записане; збій сповіщень не має лякати замовника.
    console.warn("customer-approval: follow-up failed", followError instanceof Error ? followError.message : followError);
  }
  return json(200, { ok: true });
}

async function afterDecision(
  admin: SupabaseClient,
  ctx: {
    row: ApprovalRow;
    task: { id: string; team_id: string; title: string | null; metadata: Record<string, unknown> | null } | null;
    plan: ReturnType<typeof planDesignDecision> | null;
    input: { decision: "approved" | "changes"; name: string; comment: string; pins: Array<{ text: string }> };
    offer: ApprovalOffer | null;
    runChoice: Array<{ itemId: string; runId: string }>;
    total: number | null;
    result: DecideResult;
  }
) {
  const { row, task, plan, input, offer, total, result } = ctx;
  const approved = input.decision === "approved";
  const meta = task?.metadata ?? {};
  const quoteNumber = row.content?.quoteNumber ?? null;

  // Хто дізнається: автор посилання, менеджер і автор прорахунку, виконавець
  // і співвиконавці дизайну. Дизайнеру правки — головне, тож він завжди тут.
  const recipients = new Set<string>([row.created_by]);
  if (row.quote_id) {
    const { data } = await admin.schema("tosho").from("quotes").select("created_by, assigned_to").eq("id", row.quote_id).maybeSingle();
    const quoteRow = (data as { created_by: string | null; assigned_to: string | null } | null) ?? null;
    if (quoteRow?.assigned_to) recipients.add(quoteRow.assigned_to);
    if (quoteRow?.created_by) recipients.add(quoteRow.created_by);
  }
  for (const key of ["assignee_user_id", "manager_user_id"]) {
    const id = str(meta[key]);
    if (id) recipients.add(id);
  }
  if (Array.isArray(meta.collaborator_user_ids)) {
    for (const id of meta.collaborator_user_ids) if (typeof id === "string" && id.trim()) recipients.add(id.trim());
  }

  const subject = [
    row.quote_id ? `КП${quoteNumber ? ` ${quoteNumber}` : ""}` : null,
    task ? `макет «${(task.title ?? row.title).slice(0, 80)}»` : null,
  ]
    .filter(Boolean)
    .join(" і ");
  const customer = row.customer_name ? `${row.customer_name} (${input.name})` : input.name;
  const notes: string[] = [];
  if (approved && total !== null && offer) notes.push(`Сума ${formatMoney(total, offer.currency)}`);
  const quoteNote = quoteReasonText(result.quote_reason);
  if (row.quote_id && approved) notes.push(result.quote_changed ? "Прорахунок затверджено автоматично" : quoteNote ?? "");
  if (task && plan) {
    if (result.design_changed && plan.toStatus) notes.push(`Задача: «${DESIGN_STATUS_TEXT[plan.toStatus] ?? plan.toStatus}»`);
    else if (plan.reason) notes.push(`Задача: ${plan.reason}`);
    else if (result.design_changed === false) notes.push("Задачу щойно змінили в CRM, статус не чіпали");
  }
  if (!approved) {
    if (input.comment) notes.push(`«${input.comment.slice(0, 160)}${input.comment.length > 160 ? "…" : ""}»`);
    if (input.pins.length) notes.push(`Позначок на макеті: ${input.pins.length}`);
  }
  const body = [`${customer} ${approved ? "погодив(ла)" : "просить правки:"} ${subject}`.trim(), ...notes.filter(Boolean)].join(" · ");
  const href = row.quote_id ? `/orders/estimates/${row.quote_id}` : `/design/${row.design_task_id}`;
  const rows = Array.from(recipients).map((user_id) => ({
    user_id,
    title: approved ? "Замовник погодив онлайн" : "Замовник просить правки",
    body: body.slice(0, 900),
    href: !approved && task ? `/design/${task.id}` : href,
    type: (approved ? "success" : "warning") as "success" | "warning",
  }));

  const writes: Array<PromiseLike<unknown>> = [deliverNotifications(admin, rows, { category: "customer_approval" })];
  if (row.quote_id) {
    writes.push(
      admin.from("activity_log").insert({
        team_id: row.team_id,
        user_id: null,
        actor_name: `Замовник · ${input.name}`,
        action: approved ? "погодив онлайн" : "просить правки",
        entity_type: "quotes",
        entity_id: row.quote_id,
        title: approved ? "Замовник погодив онлайн" : "Замовник просить правки онлайн",
        href: `/orders/estimates/${row.quote_id}`,
        metadata: {
          source: "customer_approval",
          kind: input.decision,
          approval_code: row.code,
          note: notes.filter(Boolean).join(" · ") || undefined,
        },
      })
    );
  }
  await Promise.allSettled(writes);
}

export const handler = async (event: HttpEvent) => {
  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const anonKey = process.env.SUPABASE_ANON_KEY;
  if (!supabaseUrl || !serviceRoleKey || !anonKey) return json(500, { error: "Missing Supabase env vars" });

  const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });
  const isPublicPath = ROUTE_PATTERN.test(event.path ?? "") || Boolean(event.queryStringParameters?.code);
  if (event.httpMethod === "POST") {
    return isPublicPath ? handleDecision(event, admin) : handleCreate(event, admin, supabaseUrl, anonKey);
  }
  if (event.httpMethod === "GET" || event.httpMethod === "HEAD") return handlePage(event, admin);
  return json(405, { error: "Method Not Allowed" });
};
