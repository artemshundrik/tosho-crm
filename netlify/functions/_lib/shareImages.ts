import type { SupabaseClient } from "@supabase/supabase-js";
import sharp from "sharp";

/**
 * Картинки для сторінок замовника (tosho.pro/f/… і tosho.pro/a/…): прев'ю,
 * великий показ макета, обкладинка картки в месенджері, фото менеджера.
 *
 * Винесено з file-share.ts, щоб сторінка погодження показувала макети рівно
 * так само, як сторінка файлів, а не другою копією того самого коду.
 */

export type ShareFile = { bucket: string; path: string; name: string };

export const ACCESS_TTL_SECONDS = 60 * 60;

const COVER_WIDTH_PX = 1200;
const COVER_HEIGHT_PX = 630;
const COVER_PADDING_PX = 24;
// Готові прев'ю лише 640 px: на всю ширину сторінки макет з них розмитий.
const VISUAL_WIDTH_PX = 2000;
const RASTER_IMAGE_PATTERN = /\.(png|jpe?g|webp|gif)$/i;
const COVER_BACKGROUND = "#ffffff";
const MANAGER_AVATAR_BUCKET = "avatars";
const MANAGER_PHOTO_PX = 192;
// У профілі лежить шлях у сховищі. Усе інше (зовнішня адреса тощо) не завантажуємо.
const MANAGER_AVATAR_PATH_PATTERN = /^avatars(?:\/[\w-]+)+\.(?:webp|png|jpe?g)$/i;

export const previewCandidates = (file: ShareFile) => {
  const basename = file.path.replace(/\.[^./]+$/, "");
  const candidates = [`${basename}__preview.webp`, `${basename}__preview.png`];
  if (RASTER_IMAGE_PATTERN.test(file.path)) candidates.push(file.path);
  return candidates;
};

export async function signPreview(admin: SupabaseClient, file: ShareFile): Promise<string | null> {
  for (const path of previewCandidates(file)) {
    const { data } = await admin.storage.from(file.bucket).createSignedUrl(path, ACCESS_TTL_SECONDS);
    if (data?.signedUrl) return data.signedUrl;
  }
  return null;
}

export async function fetchOriginalRaster(admin: SupabaseClient, file: ShareFile): Promise<Buffer | null> {
  if (!RASTER_IMAGE_PATTERN.test(file.path)) return null;
  const { data } = await admin.storage.from(file.bucket).createSignedUrl(file.path, ACCESS_TTL_SECONDS);
  if (!data?.signedUrl) return null;
  const response = await fetch(data.signedUrl);
  return response.ok ? Buffer.from(await response.arrayBuffer()) : null;
}

/** Картинка для великого показу: з оригіналу, бо готове прев'ю замале. */
export async function renderVisual(admin: SupabaseClient, file: ShareFile) {
  try {
    const original = await fetchOriginalRaster(admin, file);
    if (!original) return null;
    const image = await sharp(original)
      .rotate()
      .resize({ width: VISUAL_WIDTH_PX, withoutEnlargement: true })
      .webp({ quality: 84 })
      .toBuffer();
    return {
      statusCode: 200,
      headers: { "Content-Type": "image/webp", "Cache-Control": "private, max-age=3600" },
      body: image.toString("base64"),
      isBase64Encoded: true,
    };
  } catch (error) {
    console.error("file-share: visual failed", error instanceof Error ? error.message : error);
    return null;
  }
}

export async function signManagerPhoto(admin: SupabaseClient, userId: string | null): Promise<string | null> {
  if (!userId) return null;
  const { data: profile } = await admin
    .schema("tosho")
    .from("team_member_profiles")
    .select("avatar_url")
    .eq("user_id", userId)
    .limit(1)
    .maybeSingle();
  const path = profile?.avatar_url;
  if (!path || !MANAGER_AVATAR_PATH_PATTERN.test(path)) return null;
  const { data } = await admin.storage.from(MANAGER_AVATAR_BUCKET).createSignedUrl(path, ACCESS_TTL_SECONDS);
  return data?.signedUrl ?? null;
}

/** Фото йде через наш домен: адреса сховища містила б службовий ідентифікатор людини. */
export async function renderManagerPhoto(url: string) {
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    const image = await sharp(Buffer.from(await response.arrayBuffer()))
      .rotate()
      .resize(MANAGER_PHOTO_PX, MANAGER_PHOTO_PX, { fit: "cover", withoutEnlargement: true })
      .webp({ quality: 84 })
      .toBuffer();
    return {
      statusCode: 200,
      headers: { "Content-Type": "image/webp", "Cache-Control": "private, max-age=3600" },
      body: image.toString("base64"),
      isBase64Encoded: true,
    };
  } catch (error) {
    console.error("file-share: manager photo failed", error instanceof Error ? error.message : error);
    return null;
  }
}

async function fetchCoverSource(admin: SupabaseClient, file: ShareFile): Promise<Buffer | null> {
  const original = await fetchOriginalRaster(admin, file);
  if (original) return original;
  const url = await signPreview(admin, file);
  if (!url) return null;
  const response = await fetch(url);
  return response.ok ? Buffer.from(await response.arrayBuffer()) : null;
}

/** Широка обкладинка картки: макет цілком, у пропорціях великого прев'ю месенджерів. */
export async function renderCover(admin: SupabaseClient, files: ShareFile[]) {
  for (const file of files) {
    const source = await fetchCoverSource(admin, file);
    if (!source) continue;
    const image = await sharp(source)
      .rotate()
      .resize(COVER_WIDTH_PX - 2 * COVER_PADDING_PX, COVER_HEIGHT_PX - 2 * COVER_PADDING_PX, {
        fit: "contain",
        background: COVER_BACKGROUND,
      })
      .flatten({ background: COVER_BACKGROUND })
      .extend({
        top: COVER_PADDING_PX,
        bottom: COVER_PADDING_PX,
        left: COVER_PADDING_PX,
        right: COVER_PADDING_PX,
        background: COVER_BACKGROUND,
      })
      .jpeg({ quality: 85 })
      .toBuffer();
    return {
      statusCode: 200,
      headers: { "Content-Type": "image/jpeg", "Cache-Control": "no-store" },
      body: image.toString("base64"),
      isBase64Encoded: true,
    };
  }
  return null;
}
