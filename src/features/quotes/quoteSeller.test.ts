import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabaseClient", () => ({ supabase: {} }));

import { assertOfferReady, renderCommercialDocumentHtml, type CommercialDocument } from "@/features/quotes/commercial-document/document";
import { buildExecutorFromLegalEntity } from "@/features/orders/orderExecutor";
import type { OrderLegalEntityOption } from "@/features/orders/orderLegalEntityQueries";

import { resolveOfferSeller, SELLER_REQUIRED_MESSAGE, sellerFromExecutor } from "./quoteSeller";

/**
 * Юр. особа-продавець обов'язкова перед надсиланням КП (власник, 07.12.2026).
 * Стережемо три речі: порожнє не пускає, набір з різними продавцями не пускає,
 * а без міграції чи без довідника нічого не блокується.
 */

const option = (id: string, kind: "llc" | "sole_prop", name: string, vat: boolean): OrderLegalEntityOption => {
  const row = {
    id,
    name,
    kind,
    vat_payer: vat,
    tax_group: kind === "sole_prop" ? "3" : null,
    edrpou: kind === "llc" ? "11112222" : null,
    ipn: kind === "sole_prop" ? "3333344444" : null,
    iban: null,
    requisites: { signatory_name: "Іваненко Іван Іванович" },
  };
  return { row, executor: buildExecutorFromLegalEntity(row) };
};

const LLC = option("llc-1", "llc", "ТОВ «Тест»", true);
const FOP = option("fop-1", "sole_prop", "ФОП Іваненко І.І.", false);
const OPTIONS = [LLC, FOP];

describe("resolveOfferSeller", () => {
  it("один прорахунок без продавця — не пускає з людським поясненням", () => {
    const result = resolveOfferSeller({
      quotes: [{ id: "q1", number: "TS-1" }],
      sellerIds: new Map([["q1", null]]),
      options: OPTIONS,
    });
    expect(result).toEqual({ seller: null, issue: SELLER_REQUIRED_MESSAGE });
  });

  it("обраний продавець — назва й реквізит у документ", () => {
    const result = resolveOfferSeller({
      quotes: [{ id: "q1" }],
      sellerIds: new Map([["q1", "fop-1"]]),
      options: OPTIONS,
    });
    expect(result.issue).toBeNull();
    expect(result.seller).toEqual({ name: "ФОП Іваненко І.І.", details: "РНОКПП 3333344444 · без ПДВ" });
  });

  it("набір: називає прорахунки без продавця", () => {
    const result = resolveOfferSeller({
      quotes: [
        { id: "q1", number: "TS-1" },
        { id: "q2", number: "TS-2" },
      ],
      sellerIds: new Map([
        ["q1", "llc-1"],
        ["q2", null],
      ]),
      options: OPTIONS,
    });
    expect(result.seller).toBeNull();
    expect(result.issue).toContain("TS-2");
    expect(result.issue).not.toContain("TS-1");
  });

  it("набір від різних продавців — не пускає", () => {
    const result = resolveOfferSeller({
      quotes: [{ id: "q1" }, { id: "q2" }],
      sellerIds: new Map([
        ["q1", "llc-1"],
        ["q2", "fop-1"],
      ]),
      options: OPTIONS,
    });
    expect(result.seller).toBeNull();
    expect(result.issue).toContain("різних продавців");
  });

  it("продавця вимкнено в довіднику — просить обрати іншого", () => {
    const result = resolveOfferSeller({ quotes: [{ id: "q1" }], sellerIds: new Map([["q1", "gone"]]), options: OPTIONS });
    expect(result.issue).toContain("вимкнено");
  });

  it("без міграції (null) або без довідника — нічого не блокує", () => {
    expect(resolveOfferSeller({ quotes: [{ id: "q1" }], sellerIds: null, options: OPTIONS })).toEqual({
      seller: null,
      issue: null,
    });
    expect(resolveOfferSeller({ quotes: [{ id: "q1" }], sellerIds: new Map([["q1", null]]), options: [] })).toEqual({
      seller: null,
      issue: null,
    });
  });
});

describe("КП з продавцем", () => {
  const doc: CommercialDocument = {
    title: "Комерційна пропозиція",
    customerName: "Замовник",
    createdAt: "07.12.2026",
    generatedAt: "07.12.2026 12:00",
    currency: "грн",
    sections: [],
    totalRange: { min: 0, max: 0 },
  };

  it("assertOfferReady зупиняє вихід, поки є причина", () => {
    expect(() => assertOfferReady({ ...doc, sellerIssue: SELLER_REQUIRED_MESSAGE })).toThrow(SELLER_REQUIRED_MESSAGE);
    expect(() => assertOfferReady(doc)).not.toThrow();
  });

  it("HTML друкує продавця в шапці", () => {
    const html = renderCommercialDocumentHtml({ ...doc, seller: sellerFromExecutor(LLC.executor) });
    expect(html).toContain("Продавець");
    expect(html).toContain("ТОВ «Тест»");
    expect(html).toContain("Код ЄДРПОУ 11112222 · платник ПДВ");
  });

  it("старий КП без продавця — рядка немає", () => {
    expect(renderCommercialDocumentHtml(doc)).not.toContain("Продавець");
  });
});
