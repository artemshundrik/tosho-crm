import { test, expect } from "./fixtures";
import { closeDialog, dialog, expectDialogClosed, waitForPageBody } from "./helpers";

/**
 * Вікно нової дизайн-задачі в розкладці «документ» і поле «Тип нанесення»
 * (07.12.2026, прохання власника).
 *
 * Проклацує КОЖЕН рядок вікна і перевіряє, що «Тип нанесення» тягне справжній
 * довідник методів, а не порожній список. Задачу НЕ створює: база одна й
 * продівська (див. writeGuard.ts) — тому в кінці «Скасувати».
 *
 * Знімки вікна прикріплюються до звіту: з них береться картинка для
 * робочого чату.
 */
test.use({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 });

test("вікно нової дизайн-задачі: усі рядки клацаються, тип нанесення зі списку", async ({ page }, testInfo) => {
  await page.goto("/design");
  await waitForPageBody(page, page.locator(".kanban-column-surface"));

  await page.getByRole("button", { name: "Нова дизайн-задача" }).click();
  const box = dialog(page).first();
  await expect(box.getByText("Нова дизайн-задача · без прорахунку")).toBeVisible();

  for (const label of ["Тип задачі", "Клієнт", "Дедлайн", "Менеджер", "Виконавець", "Співвиконавці", "Тип нанесення", "Товар на сайті"]) {
    await expect(box.getByText(label, { exact: true }).first()).toBeVisible();
  }

  await box.getByLabel("Назва задачі").fill("Візуал футболок з логотипом");

  // Тип задачі: поповер відкривається, вибір лягає в рядок.
  await box.getByRole("button", { name: "Оберіть тип" }).click();
  await page.getByRole("button", { name: "Візуалізація/адаптація" }).click();
  // Поповер закривається з анімацією: чекаємо, поки лишиться сам рядок.
  await expect(box.getByRole("button", { name: "Візуалізація/адаптація" })).toHaveCount(1);

  // Для візуалізацій є «Товар з каталогу»: Додати показує пікер, Прибрати ховає.
  await box.getByRole("button", { name: "Додати", exact: true }).click();
  await expect(box.getByText("Категорія", { exact: true })).toBeVisible();
  await box.getByRole("button", { name: "Прибрати", exact: true }).first().click();
  await expect(box.getByText("Категорія", { exact: true })).toHaveCount(0);

  // Решта рядків-поповерів: кожен відкривається й закривається повторним клацанням.
  // Шукаємо за підписом рядка, бо значення різні (дедлайн, наприклад, стоїть за замовчуванням).
  for (const label of ["Клієнт", "Дедлайн", "Менеджер", "Виконавець", "Співвиконавці"]) {
    const trigger = box.locator("label", { hasText: label }).first().locator("xpath=..").getByRole("button").first();
    if (await trigger.isDisabled()) continue; // виконавець, закріплений правилом
    await trigger.click();
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    await trigger.click();
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
  }

  // Тип нанесення — справжній довідник: щонайменше два методи, крім «Не вказано».
  const methodSelect = box.getByRole("combobox", { name: "Тип нанесення" });
  await methodSelect.click();
  const options = page.getByRole("option");
  await expect(options.nth(2)).toBeVisible();
  await testInfo.attach("02-tyip-nanesennia-spysok", { body: await page.screenshot(), contentType: "image/png" });
  const pick = (await options.nth(1).innerText()).trim();
  await options.nth(1).click();
  await expect(methodSelect).toHaveText(pick);

  await box.getByLabel("ТЗ для дизайнера").fill(
    "Футболки білі, логотип на груди зліва, ~9 см. На спині — гасло великим шрифтом. Показати спереду і ззаду."
  );
  await testInfo.attach("01-vikno-zapovnene", { body: await page.screenshot(), contentType: "image/png" });

  await closeDialog(page, "cancel");
  await expectDialogClosed(page);
});

test("вікно нової дизайн-задачі: порожні обов'язкові поля підсвічуються червоним", async ({ page }) => {
  await page.goto("/design");
  await waitForPageBody(page, page.locator(".kanban-column-surface"));

  await page.getByRole("button", { name: "Нова дизайн-задача" }).click();
  const box = dialog(page).first();
  await expect(box.getByText("Нова дизайн-задача · без прорахунку")).toBeVisible();

  // Порожня форма не йде в базу: перевірка спрацьовує ще до запису.
  await box.getByRole("button", { name: "Створити задачу" }).click();
  await expect(box.getByText("Вкажіть назву задачі")).toBeVisible();
  await expect(box.getByText("Оберіть замовника або ліда")).toBeVisible();
  await expect(box.getByText("Оберіть тип задачі")).toBeVisible();
  await expect(page.getByText(/Заповніть назву, клієнта, тип задачі/)).toBeVisible();
  // TEMP-DUMP
  console.log(`SHOT pomylky ${(await box.screenshot()).toString("base64")}`);

  // Заповнене поле перестає бути червоним одразу, без нової спроби.
  await box.getByLabel("Назва задачі").fill("Візуал футболок");
  await expect(box.getByText("Вкажіть назву задачі")).toHaveCount(0);
  await expect(box.getByText("Оберіть тип задачі")).toBeVisible();

  await closeDialog(page, "cancel");
  await expectDialogClosed(page);
});
