/**
 * Перетягування у форму дизайн-задачі: витягти з `DataTransfer` справжні файли.
 *
 * Винесено з DesignPage — сторінка впирається в стелю розміру, а тут немає ні
 * React, ні стану: функції над браузерним API (плюс запасний похід через сервер). Firefox не кладе у
 * `dataTransfer.files` картинку, перетягнуту з іншої вкладки, — тому поруч із
 * файлами розбираються ще й текстові типи (`DownloadURL`, `text/html`,
 * `text/uri-list`), звідки дістаються адреси й довантажуються самі.
 */

import { supabase } from "@/lib/supabaseClient";

export const getDroppedString = (item: DataTransferItem) =>
  new Promise<string>((resolve) => {
    item.getAsString((value) => resolve(value ?? ""));
  });

export const getExtensionFromMime = (mimeType: string) => {
  if (mimeType.includes("png")) return "png";
  if (mimeType.includes("webp")) return "webp";
  if (mimeType.includes("gif")) return "gif";
  if (mimeType.includes("svg")) return "svg";
  if (mimeType.includes("jpeg") || mimeType.includes("jpg")) return "jpg";
  return "bin";
};

export const extractImageUrlsFromDropText = (value: string, mimeType: string) => {
  const urls = new Set<string>();
  if (!value.trim()) return [];

  if (mimeType === "text/html") {
    const doc = new DOMParser().parseFromString(value, "text/html");
    doc.querySelectorAll("img, a, source").forEach((node) => {
      ["src", "href", "data-src", "data-original", "data-url"].forEach((attribute) => {
        const raw = node.getAttribute(attribute);
        if (raw) urls.add(raw);
      });
      const srcset = node.getAttribute("srcset");
      if (srcset) {
        srcset.split(",").forEach((entry) => {
          const raw = entry.trim().split(/\s+/)[0];
          if (raw) urls.add(raw);
        });
      }
    });
    doc.querySelectorAll<HTMLElement>("[style]").forEach((node) => {
      const style = node.getAttribute("style") ?? "";
      Array.from(style.matchAll(/url\((["']?)(.*?)\1\)/gi)).forEach((match) => {
        if (match[2]) urls.add(match[2]);
      });
    });
  }

  if (mimeType === "DownloadURL") {
    const match = value.match(/(?:https?:\/\/|blob:|data:image\/).+$/i);
    if (match?.[0]) urls.add(match[0]);
  }

  value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"))
    .forEach((line) => {
      Array.from(line.matchAll(/(?:https?:\/\/|blob:|data:image\/)[^\s"'<>\\)]+/gi)).forEach((match) => {
        if (match[0]) urls.add(match[0]);
      });
    });

  return Array.from(urls).map((url) => url.replace(/&amp;/g, "&"));
};

/**
 * Байти картинки за адресою. Спершу — самим браузером (`data:`, `blob:` і
 * сайти, що дозволяють CORS), а коли чужий сайт не пускає, — через нашу
 * функцію `dropped-image-fetch`, для якої CORS не існує.
 *
 * ЧОМУ ЗАПАСНИЙ ШЛЯХ ВЗАГАЛІ ПОТРІБЕН. Картинку зі сторінки (Pinterest,
 * Google, сайт постачальника) браузер у кидку часто віддає лише адресою, а
 * майже жоден сайт не дозволяє іншому домену її скачати. Без сервера жест
 * закінчувався тостом «Не вдалося отримати файл» (скарга з чату, 15.12.2026).
 */
const fetchImageBlob = async (url: string): Promise<Blob | null> => {
  try {
    const response = await fetch(url);
    if (response.ok) {
      const blob = await response.blob();
      const type = blob.type || response.headers.get("content-type") || "";
      if (blob.size && type.startsWith("image/")) return blob.type ? blob : new Blob([blob], { type });
      // Не картинка (наприклад, сторінка за посиланням) — сервер скаже те саме.
      return null;
    }
  } catch {
    // CORS або мережа — пробуємо сервером нижче.
  }
  if (!/^https?:\/\//i.test(url)) return null;
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return null;
    const response = await fetch("/.netlify/functions/dropped-image-fetch", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ url }),
    });
    if (!response.ok) return null;
    const blob = await response.blob();
    return blob.size && blob.type.startsWith("image/") ? blob : null;
  } catch {
    return null;
  }
};

const createFileFromDroppedUrl = async (url: string, index: number) => {
  if (!/^(https?:\/\/|blob:|data:image\/)/i.test(url)) return null;
  const blob = await fetchImageBlob(url);
  if (!blob) return null;
  const mimeType = blob.type;
  let baseName = `dropped-image-${index + 1}`;
  try {
    const parsed = new URL(url);
    if (/^https?:$/.test(parsed.protocol)) {
      const lastPathPart = decodeURIComponent(parsed.pathname.split("/").filter(Boolean).pop() ?? "");
      if (lastPathPart) baseName = lastPathPart.replace(/[^\p{L}\p{N}._-]+/gu, "-").slice(0, 120);
    }
  } catch {
    // Data URLs do not have a useful path.
  }
  // Розширення — за справжнім типом: сервер міг перетиснути завелику картинку
  // у webp, і `photo.jpg` з байтами webp збив би з пантелику прев'ю.
  const extension = getExtensionFromMime(mimeType);
  const stem = baseName.replace(/\.[a-z0-9]{2,5}$/i, "");
  const fileName = extension === "bin" && /\.[a-z0-9]{2,5}$/i.test(baseName) ? baseName : `${stem}.${extension}`;
  return new File([blob], fileName, { type: mimeType });
};

/**
 * Котру з адрес кидка пробувати першою. В одному кидку браузер дає ту саму
 * картинку кількома шляхами: `src`, усі розміри зі `srcset`, а ще посилання
 * `<a href>` на сторінку, де вона лежить. Беремо ПЕРШУ, що виявилась
 * картинкою, — інакше одна перетягнута картинка лягала б у задачу трьома
 * файлами різного розміру.
 */
const urlPriority = (url: string) => {
  if (/^(data:image\/|blob:)/i.test(url)) return 0;
  if (/\.(png|jpe?g|webp|gif|bmp|tiff?|avif)(\?|#|$)/i.test(url)) return 1;
  return 2;
};

export const fetchFirstDroppedImage = async (urls: string[]) => {
  const ordered = urls
    .map((url, index) => ({ url, index }))
    .sort((a, b) => urlPriority(a.url) - urlPriority(b.url) || a.index - b.index);
  // Стеля спроб: кожна чужа адреса — до кількох секунд, а людина чекає.
  for (const { url } of ordered.slice(0, 4)) {
    const file = await createFileFromDroppedUrl(url, 0);
    if (file) return file;
  }
  return null;
};

export const getTransferData = (dataTransfer: DataTransfer, type: string) => {
  try {
    return dataTransfer.getData(type);
  } catch {
    return "";
  }
};

/**
 * Чи несе кидок саме картинку — для поля опису, яке інакше вставило б текст.
 * Посилання чи виділений текст пропускаємо: там людина хоче саме текст.
 */
export const isImageDrop = (dataTransfer: DataTransfer) => {
  if (Array.from(dataTransfer.types).includes("Files")) return true;
  return /<img[\s>]/i.test(getTransferData(dataTransfer, "text/html"));
};
