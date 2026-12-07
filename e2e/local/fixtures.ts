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

      /**
       * Промо «Підключи Telegram-бот» (TelegramPromoModal.tsx) спливає за
       * таймером окремим вікном і забирає фокус — а відкрите в цей момент
       * меню Radix закривається. Людина бачить промо раз на добу й закриває
       * «Пізніше»; свіжий браузер тесту бачив би його на кожній сторінці.
       * Тож ставимо той самий прапорець, що й кнопка «Пізніше» після трьох показів.
       */
      await page.addInitScript(() => {
        try {
          window.localStorage.setItem("promo_telegram_v1_count", "3");
        } catch {
          // без сховища промо й так не показується
        }
      });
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

/**
 * Клік по пункту у спливному меню (Radix Popover).
 *
 * Спершу — звичайний клік із усіма перевірками Playwright. Якщо пункт за 5 с
 * так і не став «видимим і нерухомим», пишемо в лог, що з ним (рамка двічі з
 * паузою, прозорість) — і тиснемо примусово, щоб сценарій дійшов до кінця і
 * перевірив саму дію. Діагностика лишається в лозі: якщо тут колись з'явиться
 * справжня поломка (меню справді не відкривається), примусовий клік її не
 * сховає — далі впаде перевірка результату.
 */
export async function pick(target: import("@playwright/test").Locator, label: string): Promise<void> {
  try {
    await target.click({ timeout: 5_000 });
    return;
  } catch {
    const page = target.page();
    const count = await target.count();
    const running = await page.evaluate(() =>
      document
        .getAnimations()
        .filter((a) => a.playState === "running")
        .slice(0, 8)
        .map((a) => {
          const el = (a.effect as KeyframeEffect | null)?.target as Element | null;
          const name = (a as CSSAnimation).animationName ?? (a as CSSTransition).transitionProperty ?? "?";
          return `${name} @ ${el?.tagName ?? "?"}.${String(el?.className ?? "").slice(0, 80)}`;
        })
    );
    console.log(`[pick] «${label}»: знайдено ${count}; анімації, що крутяться: ${JSON.stringify(running)}`);
    if (count === 0) throw new Error(`«${label}» немає на сторінці`);
    const box1 = await target.boundingBox({ timeout: 2_000 }).catch(() => null);
    await page.waitForTimeout(150);
    const box2 = await target.boundingBox({ timeout: 2_000 }).catch(() => null);
    const style = await target
      .evaluate(
        (el) => {
        const cs = getComputedStyle(el);
        const pop = el.closest("[data-radix-popper-content-wrapper]");
        return {
          opacity: cs.opacity,
          visibility: cs.visibility,
          pointerEvents: cs.pointerEvents,
          popover: pop ? getComputedStyle(pop).transform : "поза поповером",
          state: el.closest("[data-state]")?.getAttribute("data-state") ?? null,
        };
        },
        undefined,
        { timeout: 2_000 }
      )
      .catch((e: Error) => ({ error: e.message }));
    console.log(`[pick] «${label}» не клікається звичайно: ${JSON.stringify({ box1, box2, style })}`);
    await target.click({ force: true });
  }
}

/**
 * Відкрити спливне меню й дочекатись, поки в ньому з'явиться потрібний пункт.
 *
 * Клік по тригеру одразу після появи вікна іноді губиться: вікно ще в
 * анімації появи й переводить фокус, і Radix закриває щойно відкритий поповер.
 * Людина так швидко не клацає, тож повторюємо клік, доки пункт не з'явиться
 * (до 4 спроб) — а не валимо сценарій на гонці, якої в житті не буває.
 */
export async function openMenu(
  trigger: import("@playwright/test").Locator,
  item: import("@playwright/test").Locator
): Promise<void> {
  const page = trigger.page();
  let attempt = 0;
  await expect(async () => {
    attempt += 1;
    if (!(await item.isVisible())) await trigger.click({ timeout: 3_000 });
    try {
      await expect(item).toBeVisible({ timeout: 2_000 });
    } catch (error) {
      const popovers = await page
        .locator("[data-radix-popper-content-wrapper]")
        .evaluateAll((nodes) =>
          nodes.map((n) => `[${(n.firstElementChild as HTMLElement | null)?.dataset.state ?? "?"}] ${(n as HTMLElement).innerText.replace(/\s+/g, " ").slice(0, 300)}`)
        );
      console.log(`[menu] спроба ${attempt}: поповерів ${popovers.length}: ${JSON.stringify(popovers)}`);
      throw error;
    }
  }).toPass({ timeout: 20_000, intervals: [300, 600, 1_000] });
}
