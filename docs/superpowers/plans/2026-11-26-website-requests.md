# Заявки з сайту tosho.agency: план реалізації

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** заявки з форми на tosho.agency падають у розділ «Заявки» поруч з Instagram, по колу, з кнопками «Зв'язався» й «Відмовитись», значком каналу й фільтром.

**Architecture:** спільні таблиці `tosho.instagram_*` отримують поле `channel`. Плагін WordPress після антиспаму шле заявку в нову Netlify-функцію `website-requests` (спільний ключ), яка викликає наявний `ingestEvent`. Дії людей ідуть через наявну `instagram-requests`, туди додаються `contacted` і `decline`.

**Tech Stack:** React 19 + TanStack Query, Supabase (схема `tosho`), Netlify Functions (TS, zod), vitest, WordPress/PHP (плагін без залежностей).

**Spec:** [docs/superpowers/specs/2026-11-26-website-requests-design.md](../specs/2026-11-26-website-requests-design.md). Базовий опис розділу: [2026-11-06-instagram-direct-requests-design.md](../specs/2026-11-06-instagram-direct-requests-design.md).

## Global Constraints

- Схема `tosho`. Таблиці не перейменовуємо.
- Канали: рівно `'instagram'` і `'website'`, за замовчуванням `'instagram'`.
- `external_user_id` сайту: `site:` + нормалізований телефон; `external_id` повідомлення сайту: `site:` + `submissionId`.
- Нормалізація: лише цифри; `0XXXXXXXXX` (10 цифр з 0) → `380XXXXXXXXX`; менше 9 цифр — відмова.
- Ліміт: 30 заявок з сайту на годину на команду.
- Ключ: заголовок `x-tosho-key`, змінна Netlify `WEBSITE_REQUESTS_KEY`, порівняння `timingSafeEqual`, без змінної — відмова (fail closed, не як `_cronAuth`). Команда: змінна `WEBSITE_REQUESTS_TEAM_ID`, без неї відмова.
- Поля форм: `your-name`, `your-phone`, `your-email`, `your-message`; форма 128 = `uk`, 263 = `en` (плагін бере мову з Polylang, запасне — `uk`).
- Довжини полів: ім'я ≤120, телефон ≤40, e-mail ≤200, повідомлення ≤5000; необов'язкові порожні приходять `""`.
- Без автовідповіді для `website`. Вкладка «Інше» лише для Instagram.
- Назва модуля в меню: «Заявки».
- Тексти інтерфейсу українською, мовою [project_ui_house_style] (коротко, без «будь ласка»).
- Репозиторій публічний: жодних ключів, адрес клієнтів, реальних заявок у коді, тестах, доках.
- Не пушити без слова Артема. SQL застосувати на проді до пушу (`npm run db:apply`), команду віддати Артему.
- Коміти: тема людською для керівництва, технічне в тілі; трейлер `Закриває: REQ-N#pM` окремим рядком.

## Review Focus

1. **Той самий телефон у різних записах** (`+38 (067) 123-45-67`, `0671234567`, `380671234567`) → одна картка. Тест у Task 2.
2. **Повторна доставка від плагіна** (той самий `submissionId`) → жодного другого повідомлення чи сповіщення. Тест у Task 3 (`ingestEvent` вже дедуплікує за `external_id`; тест на `websiteMessageId`).
3. **Відмова, коли нікому передати** → 409 з текстом, заявка лишається на тому самому менеджері. Тест у Task 5.
4. **Англійська форма без повідомлення** → заявка створюється, повідомлення в розмові «Без тексту». Тест у Task 2.
5. **Ключ іншої довжини / відсутній / змінна не задана** → 401 без кидання винятку. Тест у Task 2.

---

### Task 0: Картка й SQL

**Files:**
- Create: `scripts/website-requests-schema.sql`
- Modify: `docs/DB_MAP.md` (розділ таблиць `instagram_*`)

- [ ] **Step 1:** Завести картку через скіл `tosho-request` («Заявки з сайту tosho.agency у розділі Заявки») з чеклістом із 7 пунктів (p1 SQL, p2 розбір, p3 функція, p4 дії, p5 інтерфейс, p6 плагін, p7 запуск); поставити `in_progress`. Номер картки = `REQ-N` для трейлерів нижче.
- [ ] **Step 2:** Написати SQL (повторно безпечний):
  - `alter table tosho.instagram_requests add column if not exists channel text not null default 'instagram'` + `check (channel in ('instagram','website'))` (через `do $$ ... if not exists constraint`).
  - `add column if not exists email text`.
  - `alter table tosho.instagram_settings add column if not exists website_alerted_at timestamptz`.
  - Коментар на початку: навіщо поле каналу, посилання на spec.
- [ ] **Step 3:** Оновити `docs/DB_MAP.md`: три нові поля одним рядком кожне.
- [ ] **Step 4:** `npm run check:fast` → зелено, крім можливого SQL-журналу (нове SQL не застосоване — очікувано до запуску).
- [ ] **Step 5:** Коміт «Розділ «Заявки» готується приймати заявки з сайту: у заявки з'являється канал» + `Закриває: REQ-N#p1`.

### Task 1: Тип каналу на обох боках

**Files:**
- Modify: `src/features/instagramRequests/rules.ts` (тип), `src/features/instagramRequests/queries.ts:19-50` (`RequestRow`), `netlify/functions/_lib/instagramPlans.ts:28-53` (`InstagramRequestRow`)

**Interfaces:**
- Produces: `export type RequestChannel = "instagram" | "website"` у `rules.ts`; `RequestAccessShape` отримує `channel: RequestChannel`; `RequestRow` і `InstagramRequestRow` отримують `channel: RequestChannel; email: string | null`.

- [ ] **Step 1:** Додати тип і поля. Тестові фабрики в `rules.test.ts`, `presentation.test.ts`, `instagramPlans.test.ts` отримують `channel: "instagram", email: null` за замовчуванням.
- [ ] **Step 2:** `npm run check:fast` → PASS (тип ще ніде не читається, лише тести оновлені).
- [ ] **Step 3:** Коміт разом із Task 2 (окремо не має сенсу для читача).

### Task 2: Розбір заявки з сайту (чиста логіка)

**Files:**
- Create: `netlify/functions/_lib/websiteRequests.ts`
- Test: `netlify/functions/_lib/websiteRequests.test.ts`

**Interfaces:**
- Produces:
  - `normalizePhone(raw: string): string | null` — цифри, `0…`(10) → `380…`, <9 цифр → `null`.
  - `websiteExternalUserId(phoneDigits: string): string` → `` `site:${phoneDigits}` ``.
  - `websiteMessageId(submissionId: string): string` → `` `site:${submissionId}` ``.
  - `websiteSubmissionSchema` (zod, `.strict()`): `{ submissionId: uuid, name: 1..120, phone: 1..40, email: 0..200 (email або ""), message: 0..5000, lang: "uk" | "en", test: boolean optional }`.
  - `keyMatches(provided: string | undefined, expected: string | undefined): boolean` — `false`, якщо будь-що порожнє або різної довжини; інакше `timingSafeEqual`.
  - `websiteMessageText(message: string): string` — `message.trim() || "Без тексту"`.
  - `WEBSITE_HOURLY_LIMIT = 30`.

- [ ] **Step 1: Тести**

```ts
describe("normalizePhone", () => {
  it.each([["+38 (067) 123-45-67"], ["0671234567"], ["380671234567"], ["38 067 123 45 67"]])("%s → 380671234567", (raw) => {
    expect(normalizePhone(raw)).toBe("380671234567");
  });
  it("лишає іноземний номер як є", () => expect(normalizePhone("+48 512 345 678")).toBe("48512345678"));
  it("коротке → null", () => expect(normalizePhone("12-34")).toBeNull());
});
describe("keyMatches", () => {
  it("рівні → true", () => expect(keyMatches("abc123", "abc123")).toBe(true));
  it.each([[undefined, "abc"], ["abc", undefined], ["", ""], ["ab", "abc"], ["abd", "abc"]])("%s/%s → false", (p, e) => {
    expect(keyMatches(p, e)).toBe(false);
  });
});
describe("websiteSubmissionSchema", () => {
  const base = { submissionId: "7d0f6f3e-2f7e-4c55-9a43-1a8f0c7f2b11", name: "Олена", phone: "0671234567", email: "", message: "", lang: "en" };
  it("англійська форма без повідомлення й e-mail проходить", () => expect(websiteSubmissionSchema.safeParse(base).success).toBe(true));
  it("зайве поле → помилка", () => expect(websiteSubmissionSchema.safeParse({ ...base, extra: 1 }).success).toBe(false));
  it("довге повідомлення → помилка", () => expect(websiteSubmissionSchema.safeParse({ ...base, message: "x".repeat(5001) }).success).toBe(false));
});
it("порожнє повідомлення → «Без тексту»", () => expect(websiteMessageText("  ")).toBe("Без тексту"));
it("ідентифікатори з префіксом", () => {
  expect(websiteExternalUserId("380671234567")).toBe("site:380671234567");
  expect(websiteMessageId("abc")).toBe("site:abc");
});
```

- [ ] **Step 2:** `npx vitest run netlify/functions/_lib/websiteRequests.test.ts` → FAIL (модуля немає).
- [ ] **Step 3:** Реалізувати експорти вище.
- [ ] **Step 4:** Той самий запуск → PASS.
- [ ] **Step 5:** Коміт (Task 1 + 2) «CRM розпізнає заявку з сайту й того самого клієнта за телефоном у будь-якому записі» + `Закриває: REQ-N#p2`.

### Task 3: Приймання заявки каналу «сайт» у спільну чергу

**Files:**
- Modify: `netlify/functions/_lib/instagramRequests.ts` (`NormalizedEvent`, `ingestEvent`, `assignNext`), `netlify/functions/_lib/instagramPlans.ts` (`shouldAutoReply`, нова `newRequestTitle`)
- Test: `netlify/functions/_lib/instagramPlans.test.ts`

**Interfaces:**
- Consumes: `RequestChannel` (Task 1).
- Produces:
  - `NormalizedEvent` + `channel?: RequestChannel` (за замовчуванням `"instagram"`), `contact?: string | null`, `email?: string | null`. Для наявної заявки `contact`/`email` не перезаписуються, якщо менеджер уже змінив їх (оновлювати лише порожні).
  - `shouldAutoReply(request: Pick<InstagramRequestRow, "kind" | "auto_replied_at" | "channel">, now, hours)` → `false` для `website`.
  - `newRequestTitle(channel: RequestChannel): string` → `"Нова заявка з Instagram"` / `"Нова заявка з сайту"`; `assignNext` бере заголовок звідси.

- [ ] **Step 1: Тести** у `instagramPlans.test.ts`:

```ts
it("для сайту автовідповіді немає навіть уночі", () => {
  expect(shouldAutoReply({ kind: "ad", auto_replied_at: null, channel: "website" }, NIGHT, HOURS)).toBe(false);
  expect(shouldAutoReply({ kind: "ad", auto_replied_at: null, channel: "instagram" }, NIGHT, HOURS)).toBe(true);
});
it("заголовок нової заявки за каналом", () => {
  expect(newRequestTitle("website")).toBe("Нова заявка з сайту");
  expect(newRequestTitle("instagram")).toBe("Нова заявка з Instagram");
});
```

(`NIGHT`, `HOURS` — ті самі сталі, що вже є у файлі для тестів автовідповіді; якщо їх немає, `new Date("2026-11-26T23:00:00+02:00")` і `{ startHour: 9, endHour: 18 }`.)

- [ ] **Step 2:** `npx vitest run netlify/functions/_lib/instagramPlans.test.ts` → FAIL.
- [ ] **Step 3:** Реалізувати: `upsert` у `ingestEvent` пише `channel`, `contact`, `email`; для наявної заявки окремий `update` лише порожніх `contact`/`email`. `ingestEvent` для `website` ніколи не ставить `kind: "other"` (функція передає `"ad"`).
- [ ] **Step 4:** Той самий запуск → PASS; `npm run check:fast` → PASS.
- [ ] **Step 5:** Коміт разом із Task 4.

### Task 4: Функція `website-requests`

**Files:**
- Create: `netlify/functions/website-requests.ts`
- Modify: `netlify/functions/tsconfig.json` (додати файл у список, як `system-alerts.ts`), `.env.example` або відповідний документ змінних (дві назви змінних без значень), `docs/SERVICES_ACCESS_REGISTRY.md` (рядок: ключ сайту ↔ CRM, де лежить з обох боків)

**Interfaces:**
- Consumes: усе з Task 2, `ingestEvent` (Task 3), `deliverNotifications`.
- Produces: `POST /.netlify/functions/website-requests` → `200 { ok: true, requestId, duplicate }` | `400 { error }` | `401` | `429` | `500 { error: "Not configured" }`.

- [ ] **Step 1:** Реалізувати обробник у такому порядку:
  1. Не `POST` → 405 (CORS не потрібен: виклик сервер-сервер).
  2. Немає `WEBSITE_REQUESTS_KEY` або `WEBSITE_REQUESTS_TEAM_ID` → 500 `Not configured`.
  3. `!keyMatches(headers["x-tosho-key"], env)` → `alertOnce("Сайт: заявку відхилено, невірний ключ")`, 401.
  4. `parseBody(event.body, websiteSubmissionSchema)` помилка → 400; `normalizePhone` → `null` → 400 `"Невірний телефон"`.
  5. Ліміт: `count` з `instagram_messages` де `team_id`, `external_id like 'site:%'`, `created_at >= now-1h`; `>= WEBSITE_HOURLY_LIMIT` → `alertOnce("Сайт: понад 30 заявок за годину, приймання зупинено")`, 429.
  6. `ingestEvent(admin, { teamId, channel: "website", kind: "ad", externalUserId: websiteExternalUserId(phone), externalMessageId: websiteMessageId(submissionId), displayName: name, contact: input.phone.trim(), email: input.email || null, text: websiteMessageText(message), direction: "in", at: now, isTest: input.test === true })`.
  7. Мова: якщо `lang === "en"`, на створенні записати подію `received` з `note: "EN"` (не міняти схему).
  - `alertOnce(text)`: якщо `instagram_settings.website_alerted_at` порожнє або старше за годину — `deliverNotifications` власнику й СЕО (тим, кого повертає `managersWhoLead` або власники з `memberships_view`), категорія системних, і оновити `website_alerted_at`.
- [ ] **Step 2:** Перевірка в `npx netlify dev`: без заголовка → 401; з правильним ключем і `test: true` → 200, у розділі тестова картка зі значком сайту (після Task 6); повтор того самого тіла → `duplicate: true`.
- [ ] **Step 3:** `npm run check:fast` → PASS.
- [ ] **Step 4:** Агент `function-reviewer` на дифф функції; виправити знахідки.
- [ ] **Step 5:** Коміт (Task 3 + 4) «Заявка з форми на сайті сама з'являється в розділі «Заявки» і йде менеджеру по колу» + `Закриває: REQ-N#p3`.

### Task 5: «Зв'язався» й «Відмовитись»

**Files:**
- Modify: `src/features/instagramRequests/rules.ts`, `netlify/functions/instagram-requests.ts` (схема дій + два `case`), `netlify/functions/_lib/instagramRequests.ts` (`assignNext` reason `"declined"`)
- Test: `src/features/instagramRequests/rules.test.ts`

**Interfaces:**
- Produces:
  - `canMarkContacted(actor: RequestActor, request: RequestAccessShape & { first_response_at: string | null }): boolean` — `channel === "website"`, `kind === "ad"`, відповідальний = actor, статус `new` або `in_progress`, `first_response_at === null`.
  - `canDecline(actor: RequestActor, request: RequestAccessShape & { first_response_at: string | null }): boolean` — `kind === "ad"`, відповідальний = actor, `!actor.isOwnerOrCeo`, статус `new`, `first_response_at === null`. Для обох каналів.
  - Дії функції: `{ action: "contacted", requestId }`, `{ action: "decline", requestId }`.
  - `assignNext(..., reason: "new" | "timeout" | "declined")`.

- [ ] **Step 1: Тести** у `rules.test.ts`:

```ts
it("Зв'язався: лише відповідальний, лише сайт, лише до першої реакції", () => {
  const r = request({ channel: "website", status: "new", assigned_user_id: "me", first_response_at: null });
  expect(canMarkContacted(me, r)).toBe(true);
  expect(canMarkContacted(me, { ...r, channel: "instagram" })).toBe(false);
  expect(canMarkContacted(other, r)).toBe(false);
  expect(canMarkContacted(me, { ...r, first_response_at: "2026-11-26T10:00:00Z" })).toBe(false);
});
it("Відмовитись: менеджер до першої реакції, не СЕО", () => {
  const r = request({ channel: "instagram", status: "new", assigned_user_id: "me", first_response_at: null });
  expect(canDecline(me, r)).toBe(true);
  expect(canDecline({ userId: "me", isOwnerOrCeo: true }, r)).toBe(false);
  expect(canDecline(me, { ...r, status: "in_progress" })).toBe(false);
});
```

(`me`, `other`, `request()` — наявні фабрики файлу.)

- [ ] **Step 2:** `npx vitest run src/features/instagramRequests/rules.test.ts` → FAIL.
- [ ] **Step 3:** Реалізувати правила; у функції:
  - `contacted`: `canMarkContacted` інакше 403; `updateRequest(firstResponsePatch(request, now, actor.userId, hours))` + `awaiting_reply: false`; подія `contacted` (actor).
  - `decline`: `canDecline` інакше 403; `others = (await loadAvailableManagers(...)).filter(id => id !== actor.userId)`; порожньо → `409 { error: "Більше нікому передати: інших доступних менеджерів зараз немає" }`; інакше `assignNext(admin, request, settings, members, now, "declined")`. У `assignNext` для `"declined"`: подія `declined` (from/to), новому — «Заявку передано вам» / `` `${client}: ${ім'я} відмовився. У вас є ${handover_minutes} хв.` ``, тому, хто відмовився, сповіщення немає.
- [ ] **Step 4:** Тести → PASS; `npm run check:fast` → PASS.
- [ ] **Step 5:** Коміт «Менеджер може відмовитися від заявки, і вона одразу йде наступному; для заявки з сайту є кнопка «Зв'язався»» + `Закриває: REQ-N#p4`.

### Task 6: Інтерфейс: значок, фільтр, картка сайту, запуск розділу

**Files:**
- Create: `src/features/instagramRequests/channels.ts`
- Modify: `presentation.ts` (`leadPrefill`, `eventText`, `teamStats`, `matchesChannel`), `RequestsList.tsx`, `Conversation.tsx`, `RequestSide.tsx`, `createLead.ts`, `TeamTable.tsx`, `SettingsDialog.tsx`, `src/pages/InstagramRequestsPage.tsx`, `src/lib/moduleAccess.ts:63-70,128-129,256-258`
- Test: `src/features/instagramRequests/presentation.test.ts`

**Interfaces:**
- Consumes: `RequestChannel`, дії `contacted`/`decline`, `canMarkContacted`/`canDecline`.
- Produces:
  - `channels.ts`: `INSTAGRAM_CHANNEL_LIVE = false`; `CHANNELS: Record<RequestChannel, { label: string; Icon }>` = `instagram → "Instagram", InstagramIcon`; `website → "Сайт", Globe` (значки з `CUSTOMER_LEAD_SOURCES`); `type ChannelFilter = "all" | RequestChannel`.
  - `matchesChannel(request: Pick<RequestRow, "channel">, filter: ChannelFilter): boolean`.
  - `leadPrefill(request: Pick<RequestRow, "company_name" | "contact" | "display_name" | "handle" | "channel" | "email">)` → `source: channel === "website" ? "Сайт" : "Instagram"`, `email: request.email ?? ""`. `LeadDraft` + `channel`, `email`.
  - `TeamStats.replyMinutes: Record<RequestChannel, number | null>`.

- [ ] **Step 1: Тести** у `presentation.test.ts`:

```ts
it("лід із сайту: джерело «Сайт», телефон і e-mail", () => {
  const p = leadPrefill({ company_name: "Ромашка", contact: "0671234567", display_name: "Олена", handle: null, channel: "website", email: "o@example.com" });
  expect(p.source).toBe("Сайт");
  expect(p.phones).toEqual(["0671234567"]);
  expect(p.email).toBe("o@example.com");
});
it("фільтр каналу", () => {
  expect(matchesChannel({ channel: "website" }, "all")).toBe(true);
  expect(matchesChannel({ channel: "website" }, "instagram")).toBe(false);
});
it("час реакції окремо за каналами", () => {
  const stats = teamStats([row({ channel: "website", first_response_minutes: 4 }), row({ channel: "instagram", first_response_minutes: 20 })], NOW);
  expect(stats.replyMinutes).toEqual({ website: 4, instagram: 20 });
});
it("тексти нових подій", () => {
  expect(eventText(event({ kind: "contacted", actor_user_id: "u1" }), () => "Ія")).toBe("Зв'язався: Ія");
  expect(eventText(event({ kind: "declined", from_user_id: "u1", to_user_id: "u2" }), (id) => (id === "u1" ? "Ія" : "Петро"))).toBe("Ія відмовився, передана: Петро");
});
```

- [ ] **Step 2:** `npx vitest run src/features/instagramRequests/presentation.test.ts` → FAIL.
- [ ] **Step 3:** Реалізувати `presentation.ts` і `channels.ts` → тести PASS.
- [ ] **Step 4:** Підключити в UI:
  - Рядок списку й шапка картки: значок каналу перед іменем; для сайту під іменем телефон.
  - Над списком фільтр «Усі / Сайт / Instagram» (сегментований контрол, як наявний перемикач «Мої/Усі»); опція «Instagram» видна лише при `INSTAGRAM_CHANNEL_LIVE`. Не в тулбар сторінки.
  - `Conversation.tsx`: для `website` замість поля відповіді й банера вікна Meta — рядок із телефоном і e-mail (посилання `tel:`/`mailto:`) і кнопки «Зв'язався» (основна) та «Відмовитись»; для Instagram «Відмовитись» поруч із наявними діями, якщо `canDecline`. Помилку 409 показати текстом із сервера (наявний механізм `useRequestAction`).
  - `RequestSide.tsx`: поле e-mail поруч із контактом; оголошення лише для Instagram.
  - Вкладка «Інше», тестові кнопки Instagram, поле автовідповіді в налаштуваннях — лише при `INSTAGRAM_CHANNEL_LIVE`.
  - `moduleAccess.ts`: `INSTAGRAM_REQUESTS_LIVE` → `REQUESTS_LIVE = true` з оновленим коментарем; підпис модуля «Заявки»; заголовок сторінки «Заявки».
- [ ] **Step 5:** Прев'ю (обов'язково, це поведінка інтерфейсу): `preview_start dev`, тестовий акаунт; створити тестову заявку сайту запитом у `netlify dev` (Task 4 Step 2); перевірити значок, фільтр, «Зв'язався» зупиняє таймер, «Відмовитись» передає далі, «Створити ліда» підставляє «Сайт», телефон і e-mail. Скріншот. Закрити прев'ю. Пам'ятати: дії в прев'ю пишуть у прод-базу — лише тестові заявки (`is_test`).
- [ ] **Step 6:** `npm run check:fast` → PASS; коміт «У розділі «Заявки» видно, звідки заявка: сайт чи Instagram, є фільтр, а для заявок з сайту кнопка «Зв'язався»» + `Закриває: REQ-N#p5`.

### Task 7: Плагін WordPress

**Files:**
- Create: `ops/wordpress/tosho-crm-requests/tosho-crm-requests.php`, `ops/wordpress/README.md`, `scripts/build-wp-plugin.sh`
- Modify: `.gitignore` (`ops/wordpress/*.zip`)

**Interfaces:**
- Consumes: контракт функції з Task 4.

- [ ] **Step 1:** Плагін (один файл, PHP ≥7.4, без залежностей):
  - Заголовок плагіна (Plugin Name «ToSho CRM: заявки з форм», Version 1.0.0).
  - Сторінка «Налаштування → ToSho CRM» (`add_options_page`, `manage_options`, `settings_fields`/nonce): опції `tosho_crm_url`, `tosho_crm_key` (поле `password`, значення не виводиться назад у HTML, порожнє поле = не змінювати).
  - `add_action('wpcf7_mail_sent', ...)`: `WPCF7_Submission::get_instance()->get_posted_data()`; тіло `{ submissionId: wp_generate_uuid4(), name, phone, email, message, lang }` з полів Global Constraints; `lang` = `function_exists('pll_current_language') ? pll_current_language('slug') : 'uk'`, усе, що не `en`, → `uk`; `wp_remote_post($url, ['timeout' => 5, 'headers' => ['Content-Type' => 'application/json', 'x-tosho-key' => $key], 'body' => wp_json_encode($body)])`; помилка або код ≠ 200 → `error_log('[tosho-crm] ...')` без особистих даних. Без налаштованих URL/ключа — нічого не робити.
- [ ] **Step 2:** `scripts/build-wp-plugin.sh` пакує теку в `ops/wordpress/tosho-crm-requests.zip`. `php` локально немає: синтаксис перевірити `docker run --rm -v "$PWD/ops/wordpress:/w" php:8.2-cli php -l /w/tosho-crm-requests/tosho-crm-requests.php`, а якщо Docker недоступний — записати в звіт, що синтаксис перевірить WordPress при активації.
- [ ] **Step 3:** `ops/wordpress/README.md`: що робить, як зібрати, як встановити, де лежить ключ з обох боків, як вимкнути.
- [ ] **Step 4:** Коміт «Для сайту tosho.agency готовий плагін, що передає заявки з форми в CRM» + `Закриває: REQ-N#p6`.

### Task 8: Перевірка й запуск

- [ ] **Step 1:** `npm run check` → PASS (окрім SQL-журналу до застосування SQL).
- [ ] **Step 2:** `/security-review` (нова публічна функція) + `/review`; виправити знахідки.
- [ ] **Step 3:** Віддати Артему команду застосувати SQL: `npm run db:apply scripts/website-requests-schema.sql` (з `.env.backup`), дочекатись підтвердження, `npm run check` → PASS.
- [ ] **Step 4:** Віддати Артему: згенерувати ключ (`openssl rand -hex 32`) і вписати в Netlify `WEBSITE_REQUESTS_KEY` та `WEBSITE_REQUESTS_TEAM_ID` (значення team_id взяти запитом, Claude ключ не бачить і не підставляє).
- [ ] **Step 5:** Звіт «накопичено N комітів, готові до викочування» + список. Чекати «пушимо».
- [ ] **Step 6:** Після деплою, з дозволу Артема: встановити плагін в адмінці, Артем вписує URL і ключ у «Налаштування → ToSho CRM»; тестова заявка запитом із `test: true` у прод-функцію; потім, з окремого дозволу, одна справжня заявка з форми → картка в CRM і лист на `we@`.
- [ ] **Step 7:** Закрити останній пункт картки трейлером `Закриває: REQ-N#p7`; оновити пам'ять (`project_instagram_leads`, `reference_tosho_agency_site_admin`).
