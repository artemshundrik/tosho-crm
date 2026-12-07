import type { Page } from "@playwright/test";
import { SCREENS } from "./screens";
import { expect, shot, test, waitForBody } from "./fixtures";

/**
 * КОЖЕН ЕКРАН ВІДКРИВАЄТЬСЯ. Не сценарій, а обхід: зайти, дочекатись, що
 * сторінка перестала бути каркасом, і переконатись, що нічого не впало.
 * Падіння ловить сторож із fixtures.ts (виняток у браузері, 5xx, 400 від
 * REST) плюс межа помилок застосунку («Сталася помилка інтерфейсу»).
 *
 * На PR ганяються лише екрани, яких торкнувся дифф
 * (scripts/e2e-changed-screens.mjs), щоночі — усі.
 */

/** Екрани, куди не потрапиш за адресою з seed: туди клацаємо з дошки. */
const OPEN: Record<string, (page: Page) => Promise<void>> = {
  "design-task": async (page) => {
    await page.getByText("Банер для фестивалю").first().click();
    await page.waitForURL(/\/design\/[^/]+$/, { timeout: 30_000 });
  },
};

test.describe("Екрани", () => {
  for (const screen of SCREENS) {
    test(`${screen.title} (${screen.path})`, { tag: `@screen-${screen.id}` }, async ({ page }) => {
      await page.goto(screen.path);
      await waitForBody(page);
      await OPEN[screen.id]?.(page);
      await waitForBody(page);
      // Дати догрузитись запитам, які екран шле вже після каркаса: саме вони
      // найчастіше й ламаються. Realtime-сокет у networkidle не рахується.
      await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});

      // Без доступу CRM тихо перекидає на /overview, без сесії — на /login.
      const landed = new URL(page.url()).pathname;
      const bounced = screen.path === "/overview" ? ["/login"] : ["/login", "/overview"];
      expect(bounced, `екран перекинув на ${landed}`).not.toContain(landed);
      await expect(page.getByText("Сталася помилка інтерфейсу")).toHaveCount(0);
      await shot(page, `screen-${screen.id}`);
    });
  }
});
