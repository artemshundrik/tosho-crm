import { test as base, expect, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

/**
 * Сторож для сценаріїв на ТЕСТОВІЙ базі.
 *
 * Записувати тут можна (база локальна), тож гальма writeGuard немає. Зате є
 * те, що ловить поломку, якої людина могла й не помітити: виняток у браузері
 * і зламаний запит до бази. Обидва валять сценарій автоматично — забути
 * перевірку неможливо.
 *
 * ЩО САМЕ ВАЛИТЬ:
 *   • необроблений виняток на сторінці (pageerror) — це впала частина інтерфейсу;
 *   • 5xx від локального Supabase — впала функція чи тригер у базі;
 *   • 400 від REST — запит із колонкою чи фільтром, яких у схемі немає.
 *     Саме так виглядає «код розійшовся зі схемою», і саме це найчастіше
 *     ламається тихо.
 *
 * ЩО НЕ ВАЛИТЬ, І ЧОМУ: 404 від REST (застосунок навмисно пробує запасні
 * таблиці й функції, яких може не бути), 401/406 (немає сесії / порожній
 * maybeSingle) і все, що йде не в Supabase (Netlify-функцій у прев'ю немає).
 */

type Problem = { kind: string; detail: string };

export const test = base.extend<{ problems: Problem[] }>({
  problems: [
    async ({ page }, use, testInfo) => {
      const problems: Problem[] = [];
      const supabaseUrl = process.env.E2E_LOCAL_SUPABASE_URL ?? "";
      /**
       * Слід для розбору падіння прямо в лозі CI. Артефакт зі звітом є, але
       * його треба качати й розпаковувати; три рядки «де стояв, що бачив, що
       * казала консоль» часто відповідають на питання одразу.
       */
      const trail: string[] = [];
      page.on("console", (message) => {
        if (message.type() === "error" || message.type() === "warning") {
          trail.push(`консоль ${message.type()}: ${message.text().slice(0, 300)}`);
        }
      });

      page.on("pageerror", (error) => {
        problems.push({ kind: "виняток на сторінці", detail: error.stack ?? error.message });
      });
      page.on("response", (response) => {
        const url = response.url();
        if (!supabaseUrl || !url.startsWith(supabaseUrl)) return;
        const status = response.status();
        const path = url.slice(supabaseUrl.length);
        if (status >= 500 || (status === 400 && path.startsWith("/rest/v1/"))) {
          problems.push({ kind: `відповідь ${status}`, detail: `${response.request().method()} ${path}` });
        }
        if (status >= 400) trail.push(`${status} ${response.request().method()} ${path.slice(0, 200)}`);
      });

      await use(problems);

      if (testInfo.status !== testInfo.expectedStatus) {
        const text = await page
          .evaluate(() => document.body?.innerText ?? "")
          .catch(() => "(сторінка недоступна)");
        console.log(
          [
            `── слід «${testInfo.title}» ──`,
            `адреса: ${page.url()}`,
            `на екрані: ${text.replace(/\s+/g, " ").slice(0, 1500)}`,
            ...trail.slice(-40),
          ].join("\n")
        );
      }

      expect(
        problems,
        problems.map((p) => `${p.kind}: ${p.detail}`).join("\n\n") || "проблем немає"
      ).toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

/**
 * Знімок екрана для людини. Лягає в e2e-screens/<назва>.png — звідти його
 * прикладають до PR (CLAUDE.md, розділ про перевірку). Знімки при падінні
 * Playwright робить сам, це — доказ, що екран виглядає як слід, коли все гаразд.
 */
export async function shot(page: Page, name: string): Promise<void> {
  const dir = join(process.cwd(), "e2e-screens");
  mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: join(dir, `${name}.png`) });
}

/** Сторінка перестала бути каркасом — той самий критерій, що й у e2e/helpers.ts. */
export async function waitForBody(page: Page): Promise<void> {
  await expect(page.locator("[data-deferred-body-skeleton]")).toHaveCount(0, { timeout: 30_000 });
}

/** Тестові люди з supabase/seed.sql. */
export const OWNER = { email: "e2e-owner@tosho.test", password: "tosho-local-e2e", name: "Тест Власник", shortName: "Тест В." };
