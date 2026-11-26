import { timingSafeEqual } from "node:crypto";
import { z } from "zod";

export const WEBSITE_HOURLY_LIMIT = 30;

/** Лише цифри; 0XXXXXXXXX (10) → 380XXXXXXXXX; менше 9 цифр → null. */
export function normalizePhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
  if (digits.length < 9) return null;
  if (digits.length === 10 && digits.startsWith("0")) return `38${digits}`;
  return digits;
}

export const websiteExternalUserId = (phoneDigits: string): string => `site:${phoneDigits}`;
export const websiteMessageId = (submissionId: string): string => `site:${submissionId}`;

export const websiteSubmissionSchema = z
  .object({
    submissionId: z.string().uuid(),
    name: z.string().min(1).max(120),
    phone: z.string().min(1).max(40),
    // Лише верхня межа: адресу перевіряє softEmail, а помилка в необов'язковому полі заявку не губить.
    email: z.string().max(1000),
    message: z.string().max(5000),
    lang: z.enum(["uk", "en"]),
    test: z.boolean().optional(),
  })
  .strict();

export function keyMatches(provided: string | undefined, expected: string | undefined): boolean {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export const websiteMessageText = (message: string): string => message.trim() || "Без тексту";

/** Некоректна чи завелика адреса стає null: заявка все одно доходить, а менеджер дзвонить на телефон. */
export function softEmail(raw: string): string | null {
  const value = raw.trim();
  if (!value || value.length > 200) return null;
  return z.string().email().safeParse(value).success ? value : null;
}
