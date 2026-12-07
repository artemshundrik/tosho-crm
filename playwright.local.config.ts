import { defineConfig, devices } from "@playwright/test";

import { LOCAL_AUTH_STATE } from "./e2e/local/state";

/**
 * НАСКРІЗНІ ПЕРЕВІРКИ НА ТЕСТОВІЙ БАЗІ — `npm run e2e:local`.
 *
 * ЧИМ ВІДРІЗНЯЄТЬСЯ ВІД playwright.config.ts. Той набір ходить у ПРОДІВСЬКИЙ
 * Supabase під службовим акаунтом і тому лише читає: будь-який запис глушить
 * e2e/writeGuard.ts. Тут база локальна (Supabase CLI у Docker, вигадані дані з
 * supabase/seed.sql), тож сценарії роблять те, що робить людина: створюють
 * прорахунки й дизайн-задачі, тиснуть «Зберегти». Саме так ловиться «кнопка
 * нічого не робить» — чого набір-читач не побачить ніколи.
 *
 * ЗАПОБІЖНИК. Адресу бази приносить scripts/e2e-local.sh із `supabase status`.
 * Якщо це не localhost — конфіг падає одразу: сценарії, що пишуть, не мають
 * жодного шансу дістатись бойової бази, навіть якщо хтось підставить не ту
 * змінну. .env.local тут свідомо НЕ читається — там прод.
 */

const SUPABASE_URL = process.env.E2E_LOCAL_SUPABASE_URL ?? "";
const ANON_KEY = process.env.E2E_LOCAL_SUPABASE_ANON_KEY ?? "";

function assertLocal(url: string): void {
  let host = "";
  try {
    host = new URL(url).hostname;
  } catch {
    // нижче скажемо по-людськи
  }
  if (!["localhost", "127.0.0.1", "0.0.0.0", "::1"].includes(host)) {
    throw new Error(
      [
        "playwright.local.config.ts працює ЛИШЕ з локальним Supabase.",
        `Отримано адресу: «${url || "(порожньо)"}».`,
        "Запускай через `npm run e2e:local` — скрипт сам підніме стек і передасть адресу.",
      ].join("\n")
    );
  }
}

// `playwright show-report` і `--list` конфіг теж вантажать — їм база не потрібна.
const NEEDS_DB = !process.argv.includes("show-report") && !process.argv.includes("--list");
if (NEEDS_DB) {
  assertLocal(SUPABASE_URL);
  if (!ANON_KEY) throw new Error("Немає E2E_LOCAL_SUPABASE_ANON_KEY — запускай через `npm run e2e:local`.");
}

const PORT = 4174;
const OUT_DIR = "dist-e2e-local";

export default defineConfig({
  testDir: "./e2e/local",
  // Сценарії пишуть у спільну базу (прорахунки нумеруються лічильником), тож
  // ідуть по черзі. Набір короткий — паралельність тут не окупається.
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  outputDir: "test-results/local",
  reporter: process.env.CI
    ? [["github"], ["list"], ["html", { open: "never", outputFolder: "playwright-report-local" }]]
    : [["list"], ["html", { open: "never", outputFolder: "playwright-report-local" }]],

  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
    video: "retain-on-failure",
    screenshot: "only-on-failure",
    locale: "uk-UA",
    timezoneId: "Europe/Kiev",
    viewport: { width: 1440, height: 900 },
  },

  projects: [
    {
      name: "setup",
      testMatch: /auth\.setup\.ts$/,
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
    },
    {
      name: "local",
      testMatch: /.*\.spec\.ts$/,
      dependencies: ["setup"],
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
        storageState: LOCAL_AUTH_STATE,
      },
    },
  ],

  webServer: {
    // Окрема тека збірки: dist/ лишається тим, що збирається для проду, і
    // `E2E_SKIP_BUILD=1 npm run e2e` випадково не підхопить збірку з адресою
    // локальної бази.
    command:
      process.env.E2E_SKIP_BUILD === "1"
        ? `npx vite preview --outDir ${OUT_DIR} --port ${PORT} --strictPort`
        : `npx vite build --outDir ${OUT_DIR} && npx vite preview --outDir ${OUT_DIR} --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 300_000,
    stdout: "pipe",
    stderr: "pipe",
    env: {
      VITE_SUPABASE_URL: SUPABASE_URL,
      VITE_SUPABASE_ANON_KEY: ANON_KEY,
      VITE_SUPABASE_AVATAR_BUCKET: "avatars",
      VITE_SUPABASE_ITEM_VISUAL_BUCKET: "attachments",
    },
  },
});
