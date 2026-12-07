import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

import { LOCAL_AUTH_STATE } from "./state";
import { OWNER, expect, shot, test } from "./fixtures";

/**
 * ВХІД — перший сценарій і водночас підготовка сесії для решти.
 *
 * Через справжню форму, а не API: зламана сторінка входу не пустить у CRM
 * нікого, тож вона мусить бути перевірена на кожному прогоні.
 */
test("вхід тестовим власником через форму", { tag: "@setup" }, async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByText("Вхід у ToSho CRM")).toBeVisible();
  await shot(page, "01-login");

  await page.getByLabel(/e-?mail/i).fill(OWNER.email);
  await page.getByLabel("Пароль", { exact: true }).fill(OWNER.password);
  await page.getByRole("button", { name: /увійти/i }).click();

  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
  // Застосунок упізнав людину: у бічному меню її скорочене ім'я з seed.sql
  // («Тест В.») і роль власника, а огляд показав дані команди.
  await expect(page.getByText(OWNER.shortName).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Super Admin").first()).toBeVisible();
  await expect(page.getByText("Огляд команди").first()).toBeVisible();
  await shot(page, "02-after-login");

  mkdirSync(dirname(LOCAL_AUTH_STATE), { recursive: true });
  await page.context().storageState({ path: LOCAL_AUTH_STATE });
});
