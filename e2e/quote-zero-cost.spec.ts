import { test, expect } from "./fixtures";
import { waitForPageBody } from "./helpers";
import { loadLocalEnv } from "./env";

loadLocalEnv();

/**
 * REQ-289: прорахунок із тиражем без собівартості не пускає «вперед» статусом.
 *
 * Прорахунок шукаємо щоразу заново (читання REST під сесією тестового акаунта),
 * а не тримаємо id: дані на проді живуть, і захардкоджений прорахунок рано чи
 * пізно порахують. Немає жодного «Рахуємо» з нулем — сценарій пропускається.
 */
test("нульова собівартість: причина в меню, вперед вимкнено, назад і скасувати — ні", async ({ page, guard }) => {
  // Картка сама бере замок редагування — як у quotes.spec.ts.
  guard.allowWrite(/acquire_entity_lock/);
  await page.goto("/orders/estimates");

  const quoteId = await page.evaluate(async ({ base, anon }) => {
    const tokenKey = Object.keys(localStorage).find((key) => key.startsWith("sb-") && key.endsWith("-auth-token"));
    const session = tokenKey ? JSON.parse(localStorage.getItem(tokenKey) ?? "null") : null;
    if (!session?.access_token || !base) return null;
    type Run = { quantity: number; unit_price_model: number | null; unit_price_print: number | null; logistics_cost: number | null };
    const res = await fetch(
      `${base}/rest/v1/quotes?status=eq.estimating&select=id,quote_item_runs(quantity,unit_price_model,unit_price_print,logistics_cost)&limit=200`,
      { headers: { apikey: anon, Authorization: `Bearer ${session.access_token}`, "Accept-Profile": "tosho" } }
    );
    if (!res.ok) return null;
    const rows = (await res.json()) as { id: string; quote_item_runs: Run[] }[];
    const zero = (run: Run) =>
      run.quantity > 0 && ((run.unit_price_model ?? 0) + (run.unit_price_print ?? 0)) * run.quantity + (run.logistics_cost ?? 0) <= 0;
    return rows.find((row) => row.quote_item_runs.some(zero))?.id ?? null;
  }, { base: process.env.VITE_SUPABASE_URL ?? "", anon: process.env.VITE_SUPABASE_ANON_KEY ?? "" });
  test.skip(!quoteId, "немає прорахунку «Рахуємо» з нульовим тиражем");

  await page.goto(`/orders/estimates/${quoteId}`);
  const trigger = page.getByRole("button", { name: /^Статус:/ });
  await waitForPageBody(page, trigger);
  await trigger.click();
  const menu = page.getByRole("menu");
  await expect(menu.getByText(/Немає собівартості в \d+ тираж/)).toBeVisible();
  await expect(menu.getByText(/проєктного менеджера/)).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: "Пораховано" })).toHaveAttribute("data-disabled", "");
  await expect(menu.getByRole("menuitem", { name: /Скасувати прорахунок/ })).not.toHaveAttribute("data-disabled", "");
  await expect(menu.getByRole("menuitem", { name: /Змінити з приміткою/ })).not.toHaveAttribute("data-disabled", "");
});
