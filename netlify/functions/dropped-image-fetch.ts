import { z } from "zod";

import { createClient } from "@supabase/supabase-js";
import sharp from "sharp";

import { parseBody } from "./_lib/parseBody";
import {
  assertSafeExternalUrl,
  fetchWithLimits,
  getBrowserLikeHeaders,
  isAllowedImageContentType,
} from "./_lib/externalFetch";

/**
 * Картинка, перетягнута просто зі сторінки сайту у вікно дизайн-задачі.
 *
 * НАВІЩО. Браузер, коли тягнуть картинку з Pinterest, Google чи сайту
 * постачальника, кладе в кидок не файл, а її АДРЕСУ. Довантажити її з
 * браузера CRM не може: чужий сайт не дає дозволу CORS, і `fetch` падає. Через
 * це на робочому жесті людина бачила «Не вдалося отримати файл із
 * перетягування» (скарга з робочого чату, 15.12.2026). Сервер CORS не
 * обмежує — тож браузер просить картинку тут і отримує її байтами назад.
 *
 * ЧОГО ТУТ НЕМАЄ НАВМИСНО. Нічого не кладемо в Storage: файл повертається у
 * форму, а зберігає його той самий шлях, що й файли з диска, — тільки коли
 * задачу справді створять.
 *
 * ЗАХИСТ. Лише для того, хто зайшов у CRM (інакше це відкритий проксі), лише
 * публічні адреси з перевіркою КОЖНОГО переходу (`fetchWithLimits`), лише
 * растрові картинки — SVG не пускаємо, бо це документ зі скриптами.
 */

type HttpEvent = {
  httpMethod?: string;
  headers?: Record<string, string | undefined>;
  body?: string | null;
};

const requestSchema = z.object({ url: z.string().url().max(4000) }).strict();

/** Скільки готові тягнути з чужого сайту. */
const MAX_SOURCE_BYTES = 15 * 1024 * 1024;
/**
 * Скільки віддаємо назад. Звичайна функція Netlify відповідає не більше ніж
 * 6 МБ, а base64 роздуває байти на третину — отже, сирих лишається ~4,4 МБ.
 * Більшу картинку перетискаємо, а не відмовляємо: людині потрібен референс.
 */
const MAX_RESPONSE_BYTES = 4 * 1024 * 1024;
const TIMEOUT_MS = 8_000;

function jsonResponse(statusCode: number, body: Record<string, unknown>) {
  return {
    statusCode,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Content-Type": "application/json; charset=utf-8",
    },
    body: JSON.stringify(body),
  };
}

async function fetchImage(url: string) {
  let last: { response: Response; body: Buffer } | null = null;
  // Друга спроба з Referer: частина CDN віддає картинку лише «своїй» сторінці.
  for (const includeReferer of [false, true]) {
    last = await fetchWithLimits(url, {
      timeoutMs: TIMEOUT_MS,
      maxBytes: MAX_SOURCE_BYTES,
      headers: getBrowserLikeHeaders(url, { includeReferer }),
    });
    if (last.response.ok) return last;
    if (![401, 403, 404, 429].includes(last.response.status)) break;
  }
  return last;
}

export const handler = async (event: HttpEvent) => {
  if (event.httpMethod === "OPTIONS") return jsonResponse(204, {});
  if (event.httpMethod !== "POST") return jsonResponse(405, { error: "Method Not Allowed" });

  const supabaseUrl = process.env.SUPABASE_URL;
  const anonKey = process.env.SUPABASE_ANON_KEY;
  if (!supabaseUrl || !anonKey) return jsonResponse(500, { error: "Missing Supabase env vars" });

  const authHeader = event.headers?.authorization || event.headers?.Authorization;
  const token =
    typeof authHeader === "string" && authHeader.startsWith("Bearer ")
      ? authHeader.slice("Bearer ".length)
      : null;
  if (!token) return jsonResponse(401, { error: "Missing Authorization token" });

  const parsed = parseBody(event.body, requestSchema);
  if (!parsed.ok) return jsonResponse(400, { error: parsed.error });

  // Доступу до конкретної задачі не питаємо: її ще не існує, а картинку
  // людина щойно сама перетягнула з відкритої в себе сторінки. Нічого
  // привілейованого функція не робить — ні service-role, ні запису.
  const userClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: userData, error: userError } = await userClient.auth.getUser();
  if (userError || !userData?.user) return jsonResponse(401, { error: "Unauthorized" });

  const url = parsed.data.url;
  try {
    await assertSafeExternalUrl(url);
  } catch {
    return jsonResponse(400, { error: "Заборонена адреса" });
  }

  let fetched: { response: Response; body: Buffer } | null;
  try {
    fetched = await fetchImage(url);
  } catch {
    return jsonResponse(502, { error: "Сайт не віддав картинку" });
  }
  if (!fetched || !fetched.response.ok) {
    return jsonResponse(502, { error: `Сайт відповів ${fetched?.response.status ?? "помилкою"}` });
  }

  let contentType = (fetched.response.headers.get("content-type") ?? "").toLowerCase();
  if (!isAllowedImageContentType(contentType) || fetched.body.length === 0) {
    return jsonResponse(415, { error: "За адресою не картинка" });
  }

  let body = fetched.body;
  if (body.length > MAX_RESPONSE_BYTES) {
    try {
      body = await sharp(body)
        .rotate()
        .resize({ width: 3000, height: 3000, fit: "inside", withoutEnlargement: true })
        .webp({ quality: 85 })
        .toBuffer();
      contentType = "image/webp";
    } catch {
      return jsonResponse(415, { error: "Картинку не вдалося прочитати" });
    }
    if (body.length > MAX_RESPONSE_BYTES) return jsonResponse(413, { error: "Картинка завелика" });
  }

  return {
    statusCode: 200,
    headers: {
      "Content-Type": contentType.split(";")[0].trim(),
      "Cache-Control": "no-store",
      // Байти чужого сайту не мають шансу стати сторінкою на нашому домені.
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
    body: body.toString("base64"),
    isBase64Encoded: true,
  };
};
