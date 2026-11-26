// Заявки з форми на сайті tosho.agency. Плагін сайту шле сюди кожну заявку
// сервер-сервер з ключем у заголовку; далі вона йде тим самим шляхом, що й заявка з Instagram.
import { createClient } from "@supabase/supabase-js";

import { loadMembers } from "./_lib/digestDelivery";
import { parseBody } from "./_lib/parseBody";
import {
  ingestEvent,
  loadSettings,
  writeEvent,
  type AdminClient,
} from "./_lib/instagramRequests";
import {
  WEBSITE_HOURLY_LIMIT,
  keyMatches,
  normalizePhone,
  websiteExternalUserId,
  websiteMessageId,
  websiteMessageText,
  websiteSubmissionSchema,
} from "./_lib/websiteRequests";
import { deliverNotifications } from "./_notificationDelivery";

type HttpEvent = { httpMethod?: string; body?: string | null; headers?: Record<string, string | undefined> };

const HOUR_MS = 3600_000;

function jsonResponse(statusCode: number, body: Record<string, unknown>) {
  return {
    statusCode,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
    body: JSON.stringify(body),
  };
}

/** Не частіше разу на годину: власнику й СЕО лише про збій приймання, без жодних даних заявки. */
async function alertOnce(admin: AdminClient, teamId: string, text: string, now: Date) {
  try {
    await loadSettings(admin, teamId);
    const threshold = new Date(now.getTime() - HOUR_MS).toISOString();
    const { data: claimed, error } = await admin
      .schema("tosho")
      .from("instagram_settings")
      .update({ website_alerted_at: now.toISOString() })
      .eq("team_id", teamId)
      .or(`website_alerted_at.is.null,website_alerted_at.lt.${threshold}`)
      .select("team_id");
    if (error || !claimed || claimed.length === 0) return;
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
  if (!expectedKey || !teamId || !supabaseUrl || !serviceRoleKey) return jsonResponse(500, { error: "Not configured" });

  const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });
  const now = new Date();

  try {
    if (!keyMatches(event.headers?.["x-tosho-key"], expectedKey)) {
      await alertOnce(admin, teamId, "Сайт: заявку відхилено, невірний ключ", now);
      return jsonResponse(401, { error: "Unauthorized" });
    }

    const parsed = parseBody(event.body, websiteSubmissionSchema);
    if (!parsed.ok) return jsonResponse(400, { error: "Невірні дані" });
    const input = parsed.data;
    const name = input.name.trim();
    if (!name) return jsonResponse(400, { error: "Невірні дані" });
    const phone = normalizePhone(input.phone);
    if (!phone) return jsonResponse(400, { error: "Невірний телефон" });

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
      email: input.email || null,
      text: websiteMessageText(input.message),
      direction: "in",
      at: now,
      isTest: input.test === true,
    });

    if (input.lang === "en" && result.created) {
      await writeEvent(admin, { id: result.requestId, team_id: teamId }, "received", { note: "EN" });
    }
    return jsonResponse(200, { ok: true, requestId: result.requestId, duplicate: result.duplicate });
  } catch (error) {
    // Лише текст помилки: ні ключа, ні телефону, ні тексту заявки в журнал не потрапляє.
    console.error("website-requests failed", error instanceof Error ? error.message : "unknown");
    return jsonResponse(500, { error: "Помилка сервера" });
  }
};
