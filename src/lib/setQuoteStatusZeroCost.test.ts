import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * REQ-289: база відмовляє переходу з нульовою собівартістю через
 * hint "zero_cost_runs". Застосунок розпізнає це в одному місці й НЕ йде
 * запасним шляхом (прямим update), інакше перевірку можна було б обійти.
 */

const rpc = vi.fn();
const select = vi.fn();
const update = vi.fn();

vi.mock("@/lib/supabaseClient", () => {
  const builder: Record<string, unknown> = {};
  for (const method of ["eq", "neq"]) builder[method] = vi.fn(() => builder);
  builder.update = (...args: unknown[]) => {
    update(...args);
    return builder;
  };
  builder.select = select;
  const from = vi.fn(() => builder);
  return { supabase: { schema: () => ({ rpc, from }) } };
});

const { setQuoteStatus } = await import("./setQuoteStatus");
const { QuoteZeroCostError } = await import("./quoteZeroCost");

const params = { quoteId: "11111111-2222-4333-8444-555555555555", status: "estimated" };

describe("setQuoteStatus: нульова собівартість", () => {
  beforeEach(() => {
    rpc.mockReset();
    select.mockReset();
    update.mockReset();
  });

  it("hint zero_cost_runs → QuoteZeroCostError, запасний шлях не викликається", async () => {
    rpc.mockResolvedValue({
      data: null,
      error: { message: "Собівартість не внесена", code: "23514", hint: "zero_cost_runs", details: "2" },
    });
    select.mockResolvedValue({ data: [{ id: params.quoteId }], error: null });

    const promise = setQuoteStatus(params);
    await expect(promise).rejects.toBeInstanceOf(QuoteZeroCostError);
    await expect(promise).rejects.toMatchObject({ name: "QuoteZeroCostError" });
    expect(update).not.toHaveBeenCalled();
  });

  it("помилка без цього hint лишається чужою помилкою, не QuoteZeroCostError", async () => {
    rpc.mockResolvedValue({ data: null, error: new Error("permission denied for table quotes") });
    const err = await setQuoteStatus(params).catch((e) => e);
    expect(err).not.toBeInstanceOf(QuoteZeroCostError);
    expect(String(err.message)).toContain("permission denied");
  });

  it("успішний перехід і холостий виклик працюють як раніше", async () => {
    rpc.mockResolvedValue({ data: true, error: null });
    await expect(setQuoteStatus(params)).resolves.toBe(true);
    rpc.mockResolvedValue({ data: false, error: null });
    await expect(setQuoteStatus(params)).resolves.toBe(false);
  });
});
