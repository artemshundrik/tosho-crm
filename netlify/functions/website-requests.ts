// Заявки з форми на сайті tosho.agency. Плагін сайту шле сюди кожну заявку
// сервер-сервер з ключем у заголовку; далі вона йде тим самим шляхом, що й заявка з Instagram.
import { createClient } from "@supabase/supabase-js";

import { loadMembers } from "./_lib/digestDelivery";
import { parseBody } from "./_lib/parseBody";
import { ingestEvent, type AdminClient } from "./_lib/instagramRequests";
import {
  WEBSITE_HOURLY_LIMIT,
  keyMatches,
  normalizePhone,
  softEmail,
  websiteExternalUserId,
  websiteMessageId,
  websiteMessageText,
  websiteSubmissionSchema,
} from "./_lib/websiteRequests";
import { deliverNotifications } from "./_notificationDelivery";

type HttpEvent = { httpMethod?: string; body?: string | null; headers?: Record<string, string | undefined> };

const HOUR_MS = 3600_000;

function safeJson(raw: string | null | undefined): unknown {
  try {
    return JSON.parse((raw ?? "").trim() || "{}");
  } catch {
    return null;
  }
}

function jsonResponse(statusCode: number, body: Record<string, unknown>) {
  return {
    statusCode,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
    body: JSON.stringify(body),
  };
}

// Мітка в мілісекундах: так claim від невірного ключа відрізняється від claim справжнього збою
// без нової колонки. Шум зі сторонніх запитів не глушить тривогу про втрачені заявки.
const BAD_KEY_MARK_MS = 777;

const markedAt = (now: Date, badKey: boolean): string => {
  const base = Math.floor(now.getTime() / 1000) * 1000;
  return new Date(base + (badKey ? BAD_KEY_MARK_MS : 123)).toISOString();
};

type AlertKind = "bad_key" | "failure";

/** Власнику й СЕО лише про збій приймання, без жодних даних заявки. Невірний ключ і збої мають окремі «години тиші». */
async function alertOnce(admin: AdminClient, teamId: string, text: string, now: Date, kind: AlertKind = "failure") {
  try {
    const threshold = new Date(now.getTime() - HOUR_MS).toISOString();
    const settings = admin.schema("tosho").from("instagram_settings");
    let claimed: unknown[] | null;
    if (kind === "bad_key") {
      // Анонімний запит: один умовний update, без upsert і без читання.
      const { data, error } = await settings
        .update({ website_alerted_at: markedAt(now, true) })
        .eq("team_id", teamId)
        .or(`website_alerted_at.is.null,website_alerted_at.lt.${threshold}`)
        .select("team_id");
      if (error) return;
      claimed = data;
    } else {
      const { data: row, error: readError } = await admin
        .schema("tosho")
        .from("instagram_settings")
        .select("website_alerted_at")
        .eq("team_id", teamId)
        .maybeSingle();
      if (readError || !row) return;
      const previous = (row as { website_alerted_at: string | null }).website_alerted_at;
      const previousAt = previous ? new Date(previous) : null;
      const blocks = previousAt !== null && previousAt.toISOString() >= threshold && previousAt.getUTCMilliseconds() !== BAD_KEY_MARK_MS;
      if (blocks) return;
      let update = admin
        .schema("tosho")
        .from("instagram_settings")
        .update({ website_alerted_at: markedAt(now, false) })
        .eq("team_id", teamId);
      update = previous ? update.eq("website_alerted_at", previous) : update.is("website_alerted_at", null);
      const { data, error } = await update.select("team_id");
      if (error) return;
      claimed = data;
    }
    if (!claimed || claimed.length === 0) return;
    const recipients = (await loadMembers(admin)).filter(
      (member) => member.teamId === teamId && (member.accessRole === "owner" || (member.jobRole ?? "").toLowerCase() === "seo")
    );
    await deliverNotifications(
      admin,
      recipients.map((member) => ({ user_id: member.userId, title: "Заявки з сайту", body: text, href: "/requests", type: "info" as const })),
      { category: "instagram_requests" }
    );
  } catch (error) {
    console.warn("website-requests alert failed", error instanceof Error ? error.message : "unknown");
  }
}

export const handler = async (event: HttpEvent) => {
  if (event.httpMethod !== "POST") return jsonResponse(405, { error: "Method Not Allowed" });

  const expectedKey = process.env.WEBSITE_REQUESTS_KEY;
  const teamId = process.env.WEBSITE_REQUESTS_TEAM_ID;
  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  // Без ключа чи команди приймати нічого: для світу це «не авторизовано», а що саме не задано, видно лише в журналі.
  if (!expectedKey || !teamId) {
    console.error(`website-requests: не задано ${!expectedKey ? "WEBSITE_REQUESTS_KEY" : "WEBSITE_REQUESTS_TEAM_ID"}`);
    return jsonResponse(401, { error: "Unauthorized" });
  }
  if (!supabaseUrl || !serviceRoleKey) return jsonResponse(500, { error: "Not configured" });

  const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });
  const now = new Date();

  try {
    if (!keyMatches(event.headers?.["x-tosho-key"], expectedKey)) {
      await alertOnce(admin, teamId, "Сайт: заявку відхилено, невірний ключ", now, "bad_key");
      return jsonResponse(401, { error: "Unauthorized" });
    }

    const parsed = parseBody(event.body, websiteSubmissionSchema);
    const rejected = async (error: string, fields: string[]) => {
      // Лише назви полів: значення містять особисті дані.
      console.warn("website-requests: заявку не прийнято, поля:", fields.join(",") || "тіло");
      await alertOnce(admin, teamId, "Сайт: заявку не прийнято (невірні дані). Перевірте форму й плагін.", now);
      return jsonResponse(400, { error });
    };
    if (!parsed.ok) {
      const issues = websiteSubmissionSchema.safeParse(safeJson(event.body));
      return rejected("Невірні дані", issues.success ? [] : Array.from(new Set(issues.error.issues.map((issue) => issue.path.join(".") || "тіло"))));
    }
    const input = parsed.data;
    const name = input.name.trim();
    if (!name) return rejected("Невірні дані", ["name"]);
    const phone = normalizePhone(input.phone);
    if (!phone) return rejected("Невірний телефон", ["phone"]);

    const { count, error: countError } = await admin
      .schema("tosho")
      .from("instagram_messages")
      .select("id", { count: "exact", head: true })
      .eq("team_id", teamId)
      .like("external_id", "site:%")
      .gte("created_at", new Date(now.getTime() - HOUR_MS).toISOString());
    if (countError) throw new Error(`instagram_messages: ${countError.message}`);
    if ((count ?? 0) >= WEBSITE_HOURLY_LIMIT) {
      await alertOnce(admin, teamId, "Сайт: понад 30 заявок за годину, приймання зупинено", now);
      return jsonResponse(429, { error: "Too Many Requests" });
    }

    const result = await ingestEvent(admin, {
      teamId,
      channel: "website",
      kind: "ad",
      externalUserId: websiteExternalUserId(phone),
      externalMessageId: websiteMessageId(input.submissionId),
      displayName: name,
      contact: input.phone.trim(),
      email: softEmail(input.email),
      receivedNote: input.lang === "en" ? "EN" : null,
      text: websiteMessageText(input.message),
      direction: "in",
      at: now,
      isTest: input.test === true,
    });

    return jsonResponse(200, { ok: true, requestId: result.requestId, duplicate: result.duplicate });
  } catch (error) {
    // Лише текст помилки: ні ключа, ні телефону, ні тексту заявки в журнал не потрапляє.
    console.error("website-requests failed", error instanceof Error ? error.message : "unknown");
    await alertOnce(admin, teamId, "Сайт: заявку не прийнято (помилка сервера). Заявка могла загубитись, перевірте журнал.", now);
    return jsonResponse(500, { error: "Помилка сервера" });
  }
};
