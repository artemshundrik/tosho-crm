import { describe, expect, it } from "vitest";
import {
  keyMatches,
  normalizePhone,
  websiteExternalUserId,
  websiteMessageId,
  websiteMessageText,
  websiteSubmissionSchema,
} from "./websiteRequests";

describe("normalizePhone", () => {
  it.each([["+38 (067) 123-45-67"], ["0671234567"], ["380671234567"], ["38 067 123 45 67"]])("%s → 380671234567", (raw) => {
    expect(normalizePhone(raw)).toBe("380671234567");
  });
  it("лишає іноземний номер як є", () => expect(normalizePhone("+48 512 345 678")).toBe("48512345678"));
  it("коротке → null", () => expect(normalizePhone("12-34")).toBeNull());
});
describe("keyMatches", () => {
  it("рівні → true", () => expect(keyMatches("abc123", "abc123")).toBe(true));
  it.each([[undefined, "abc"], ["abc", undefined], ["", ""], ["ab", "abc"], ["abd", "abc"]])("%s/%s → false", (p, e) => {
    expect(keyMatches(p, e)).toBe(false);
  });
});
describe("websiteSubmissionSchema", () => {
  const base = { submissionId: "7d0f6f3e-2f7e-4c55-9a43-1a8f0c7f2b11", name: "Олена", phone: "0671234567", email: "", message: "", lang: "en" };
  it("англійська форма без повідомлення й e-mail проходить", () => expect(websiteSubmissionSchema.safeParse(base).success).toBe(true));
  it("зайве поле → помилка", () => expect(websiteSubmissionSchema.safeParse({ ...base, extra: 1 }).success).toBe(false));
  it("довге повідомлення → помилка", () => expect(websiteSubmissionSchema.safeParse({ ...base, message: "x".repeat(5001) }).success).toBe(false));
});
it("порожнє повідомлення → «Без тексту»", () => expect(websiteMessageText("  ")).toBe("Без тексту"));
it("ідентифікатори з префіксом", () => {
  expect(websiteExternalUserId("380671234567")).toBe("site:380671234567");
  expect(websiteMessageId("abc")).toBe("site:abc");
});
