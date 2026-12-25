import { expect, openMenu, pick, shot, test, waitForBody } from "./fixtures";

/**
 * ГОЛОВНІ ПРОЦЕСИ НА ТЕСТОВІЙ БАЗІ: прорахунок і дизайн-задача.
 *
 * На відміну від e2e/quotes.spec.ts (прод, лише читання) тут сценарії
 * доводять дію до кінця: натиснули «Створити» — і перевіряємо, що запис
 * з'явився там, де людина його шукатиме. Дані — supabase/seed.sql; кожен
 * прогін `npm run e2e:local` починається з чистої копії.
 */

const QUOTE_NUMBER = /\bTS-\d{4}-\d{4}\b/;

test.describe("Прорахунки", { tag: "@smoke" }, () => {
  test("дошка показує тестові прорахунки", async ({ page }) => {
    await page.goto("/orders/estimates");
    await waitForBody(page);
    // Дошка показує замовника, номер і що рахуємо — назву прорахунку ні.
    await expect(page.getByText("Кавʼярня «Зерно»").first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("TS-1226-0003").first()).toBeVisible();
    await expect(page.getByText("Худі з начосом").first()).toBeVisible();
    await shot(page, "10-quotes-board");
  });

  test("новий прорахунок створюється і відкривається", async ({ page }) => {
    await page.goto("/orders/estimates");
    await waitForBody(page);

    await page.getByRole("button", { name: "Новий прорахунок" }).click();
    // CSS, а не getByRole: поповер теж role="dialog", а відкритий поповер
    // ховає вікно від дерева доступності (aria-hidden), і роль його губить.
    const dialog = page.locator('[role="dialog"]').filter({ hasText: "Для кого й що рахуємо." });
    await expect(dialog).toBeVisible();

    // Замовник і дедлайн: без дедлайну вікно не створює, а розкриває календар
    // («Оберіть дедлайн — прорахунок одразу йде в роботу»).
    const school = page.locator("[data-radix-popper-content-wrapper]").getByRole("button", { name: /IT-школа «Код»/ }).first();
    await openMenu(dialog.getByRole("button", { name: /Замовник \/ Лід/ }), school);
    await pick(school, "IT-школа");
    // Швидкий варіант спільної панелі дати: ставить і день, і годину, і
    // закриває панель. «+2 робочі дні» є завжди, хоч би коли йшов прогін.
    const plus2 = page.locator("[data-radix-popper-content-wrapper]").getByRole("button", { name: /^\+2 робочі дні/ });
    await openMenu(dialog.getByRole("button", { name: "Дедлайн", exact: true }), plus2);
    await pick(plus2, "+2 робочі дні");

    // Позиція «як нова»: каталог у списку підказок згорнутий за постачальниками,
    // а пулу постачальників у тестовій базі немає. Нова позиція — те, що
    // менеджер робить, коли товару в базі немає, і шлях до «Створити» той самий.
    await dialog.getByLabel("Товар: посилання або назва").fill("Футболка з логотипом");
    await pick(page.getByRole("option", { name: /як нову позицію/ }).first(), "нова позиція");
    const quantity = dialog.getByLabel("Кількість тиражу").first();
    if (!(await quantity.inputValue())) await quantity.fill("50");
    await shot(page, "11-quote-dialog-filled");

    await dialog.getByRole("button", { name: "Створити прорахунок" }).click();

    await page.waitForURL(/\/orders\/estimates\/[0-9a-f-]{36}$/, { timeout: 30_000 });
    await waitForBody(page);
    await expect(page.getByText("IT-школа «Код»").first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(QUOTE_NUMBER).first()).toBeVisible();
    await expect(page.getByText("Футболка з логотипом").first()).toBeVisible();
    await shot(page, "12-quote-created");
  });
});

test.describe("Дизайн", { tag: "@smoke" }, () => {
  test("дошка показує тестові дизайн-задачі", async ({ page }) => {
    await page.goto("/design");
    await waitForBody(page);
    await expect(page.getByText("Банер для фестивалю").first()).toBeVisible({ timeout: 30_000 });
    await shot(page, "20-design-board");
  });

  test("нова дизайн-задача (ТЗ) створюється і з'являється на дошці", async ({ page }) => {
    const title = `Макет для перевірки ${Date.now().toString().slice(-6)}`;

    await page.goto("/design");
    await waitForBody(page);

    await page.getByRole("button", { name: "Нова дизайн-задача" }).first().click();
    const dialog = page.locator('[role="dialog"]').filter({ hasText: "Нова дизайн-задача · без прорахунку" });
    await expect(dialog).toBeVisible();

    await dialog.getByLabel("Назва задачі").fill(title);
    const visualization = page.getByRole("button", { name: "Візуалізація/адаптація" });
    await openMenu(dialog.getByText("Оберіть тип", { exact: true }), visualization);
    await pick(visualization, "тип задачі");
    const cafe = page.locator("[data-radix-popper-content-wrapper]").getByRole("button", { name: /Кавʼярня «Зерно»/ }).first();
    await openMenu(dialog.getByText("Замовник або лід", { exact: true }), cafe);
    await pick(cafe, "Кавʼярня");
    await shot(page, "21-design-dialog-filled");

    await dialog.getByRole("button", { name: "Створити задачу" }).click();

    await expect(page.getByText("Дизайн-задачу створено").first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 15_000 });
    await expect(page.getByText(title).first()).toBeVisible({ timeout: 30_000 });
    await shot(page, "22-design-created");
  });
});

test.describe("Логістика", { tag: "@smoke" }, () => {
  test("відправка створюється, їде й потрапляє у витрати", async ({ page }) => {
    const title = `Банери ${Date.now().toString().slice(-6)}`;
    await page.goto("/logistics");
    await waitForBody(page);
    await expect(page.getByText("Фартухи, 20 шт")).toBeVisible({ timeout: 30_000 });

    await page.getByRole("button", { name: "Нова відправка" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Додати відправку" }).click();
    await expect(dialog.getByText("Напиши, що веземо")).toBeVisible();
    await dialog.getByLabel(/Що веземо/).fill(title);
    await dialog.getByLabel("Ціна, ₴").fill("321");
    await dialog.getByRole("button", { name: "Додати відправку" }).click();

    const row = page.locator("tr", { hasText: title });
    await row.getByRole("button", { name: "Відправлено" }).click();
    await expect(row.getByText("У дорозі")).toBeVisible();
    await shot(page, "30-logistics");

    await page.getByRole("tab", { name: "Витрати" }).click();
    await expect(page.getByText("По замовленнях")).toBeVisible();
    await expect(page.getByText("Нова пошта").first()).toBeVisible();
    await shot(page, "31-logistics-costs");
  });
});
