# Карта CRM: де що лежить

Шпаргалка, щоб задача не шукала форму чи список по всьому коду. Тут лише «куди
дивитись першим»; подробиці по модулю — у [docs/modules/](modules/) (індекс —
[MODULES.md](MODULES.md)), схема — у [DB_MAP.md](DB_MAP.md). Номерів рядків тут
навмисно немає: вони протухають. Для гігантів — [LARGE_FILES_MAP.md](LARGE_FILES_MAP.md).

Карту стереже `scripts/check-project-map.mjs` (у `npm run check:fast` і CI): новий
маршрут без рядка тут або шлях, якого вже немає, валять перевірку. Решту правок —
у тому ж PR, де змінився код.

## Екрани → файли

Маршрути й гарди — `src/App.tsx`. Новий маршрут чи модуль — чекліст в [AGENTS.md](../AGENTS.md).

| Що бачить користувач | Маршрут | Сторінка | Куди дивитись далі |
|---|---|---|---|
| Прорахунки (дошка) | `/orders/estimates` | `src/pages/QuotesPage.tsx` (гігант) | `features/quotes/quotes-page/` |
| Прорахунок / КП | `/orders/estimates/:id` (UUID!) | `src/pages/QuoteDetailsPage.tsx` (гігант) | `features/quotes/quote-details/` — шапка, тиражі, статус, надсилання КП |
| Новий прорахунок | (вікно на дошці) | `features/quotes/quote-wizard/QuoteWizardEntry.tsx` → `QuoteWizardDialog.tsx` | редагування позиції — `components/quotes/NewQuoteDialog.tsx` |
| PDF / документ КП | — | `features/quotes/commercial-document/` | `pdf/OfferDocument.tsx`, `build.ts` |
| Дизайн (дошка) + вікно нового ТЗ | `/design` | `src/pages/DesignPage.tsx` (гігант) | рядки вікна — `components/design/DesignTaskCreateProps.tsx`, `DesignTaskPrintMethod.tsx`, `DesignTaskProductLink.tsx` |
| Дизайн-задача | `/design/:id` | `src/pages/DesignTaskPage.tsx` (гігант) | `features/designTask/`, `lib/designTask*.ts` |
| Замовники й ліди | `/orders/customers`, `/orders/customers/:id` | `OrdersCustomersPage.tsx`, `CustomerPage.tsx` | `components/customers/` (`CustomerLeadPicker.tsx`) |
| Замовлення / виробництво | `/orders/production`, `/orders/production/:id` | `OrdersProductionPage.tsx`, `OrdersProductionDetailsRoutePage.tsx` | `features/orders/orderRecords.ts`, `features/orders/order-details/` |
| Черга, до відвантаження | `/orders/queue`, `/orders/ready-to-ship` | `OrdersQueuePage.tsx`, `OrdersReadyToShipPage.tsx` | `features/orders/order-list/` |
| Каталог товарів | `/catalog/products` | `features/catalog/ProductCatalogPage/index.tsx` | `hooks/useCatalogData.ts`, `hooks/useModelEditor.ts` |
| Фінанси | `/finances` | `FinancesPage.tsx` | `features/finances/` |
| Команда / профіль людини | `/team`, `/team/:userId` | `TeamPage.tsx`, `PersonProfilePage.tsx` | `components/team/` |
| Доступи учасників | `/settings/members` | `TeamMembersPage.tsx` | `lib/permissions.ts`, `lib/workspaceMemberDirectory.ts` |
| Заявки (сайт / Instagram) | `/requests`, `/requests/:id` | `InstagramRequestsPage.tsx` | `features/instagramRequests/` |
| Документи | `/documents` | `DocumentsPage.tsx` | `features/documents/` |
| Інтеграції, постачальники | `/integrations`, `/integrations/suppliers`, `/integrations/suppliers/:id`, `/integrations/nova-poshta` | `IntegrationsPage.tsx`, `SuppliersPage.tsx`, `SupplierPage.tsx`, `NovaPoshtaSettingsPage.tsx` | `features/suppliers/suppliersCatalog.ts`, `features/integrations/` |
| Підрядники, склад зразків | `/contractors`, `/stock/samples` | `ContractorsPage.tsx`, `SampleStockPage.tsx` | — |
| Дошка доробок (REQ-N) | `/dev/backlog` | `DevRequestsPage.tsx` | `features/devRequests/` |
| Огляд, стрічка, «Мій хід», сповіщення | `/overview`, `/activity`, `/my-turn`, `/notifications` | `OverviewPage.tsx`, `ActivityPage.tsx`, `MyTurnPage.tsx`, `NotificationsPage.tsx` | `features/overview/`, `features/myTurn/`, `features/inbox/` |
| Логістика (відправки, витрати за місяць) | `/logistics` | `LogisticsPage.tsx` | `features/logistics/` |
| Маркетинг, профіль | `/marketing`, `/profile` | `MarketingPage.tsx`, `ProfilePage.tsx` | — |
| Що нового, довідник | `/whats-new`, `/whats-new/features`, `/whats-new/handbook` | `WhatsNewPage.tsx`, `FeaturesPage.tsx`, `HandbookPage.tsx` | `features/features/` |
| Розробка: релізи, стек, здоров'я | `/dev/releases`, `/dev/stack`, `/dev/health` | `ReleasesPage.tsx`, `StackPage.tsx`, `AdminObservabilityPage.tsx` | `features/stack/`, `features/observability/` |
| Вхід і запрошення | `/login`, `/enter`, `/invite`, `/reset-password`, `/update-password` | `LoginPage` (у `App.tsx`), `EnterPage.tsx`, `InvitePage.tsx`, `ResetPasswordPage.tsx`, `UpdatePasswordPage.tsx` | `src/auth/AuthProvider.tsx` |

Спільні контролі (поле, селект, діалог, шторка) — `src/components/ui/`. Перш ніж
верстати своє, глянь там: ратчети `check:control-overrides` і `check:raw-tables`
ловлять саморобки.

## Головні таблиці (схема `tosho`)

| Сутність | Таблиці | Пастка |
|---|---|---|
| Прорахунок | `quotes`, `quote_items`, `quote_item_runs`, `quote_status_history`, `quote_attachments` | ціна — з `quote_item_runs` (`computeRunSalePricing`), `quotes.total` застаріває |
| КП з кількох товарів | `quote_sets` (`kind = 'kp'`), `quote_set_items` | один товар = один прорахунок |
| Дизайн-задача | `activity_log` (`action = 'design_task'`) + `metadata` | окремої таблиці `design_tasks` НЕМАЄ; таймер — `design_task_timer_sessions` |
| Замовлення | `orders`, `order_items` | екран збирає `orderRecords.ts` з замовлень + погоджених прорахунків |
| Замовник / лід | `customers`, `leads` | — |
| Каталог | `catalog_models` (+ `metadata`), `catalog_variants`, `catalog_model_methods` | `metadata` цілком у списках не тягни |
| Люди | `team_member_profiles`, `team_absences` | відсутність — лише з `team_absences` |

## Довідники, які питають найчастіше

- **Методи нанесення** — `tosho.method_directory` (спільний довідник; `catalog_methods`
  прив'язуються тригером). Читачі: `components/design/DesignTaskPrintMethod.tsx`,
  `features/quotes/quote-details/useKindImprintOptions.ts`, каталог. У дизайн-задачі
  зберігається назва в `metadata.print_method` — `lib/designTaskPrintMethod.ts`.
- **Наші юрособи (продавець / виконавець)** — `tosho.finance_legal_entities`; для
  замовлень і КП читати через RPC `list_order_legal_entities(team_id)`
  (`scripts/orders-our-legal-entity.sql`, `features/orders/orderLegalEntityQueries.ts`).
  Продавець КП — `quotes.seller_legal_entity_id`, логіка — `features/quotes/quoteSeller.ts`.
- **Статуси й підписи** прорахунків / замовлень — `features/quotes/quotes-page/config.ts`,
  `features/quotes/quote-details/config.tsx`, `features/orders/config.ts`.
- **Модулі доступу й ролі** — `lib/permissions.ts`.

## Тести й перевірка

- `npm run check:fast` — під час роботи; `npm run check` — перед PR.
- `npm run test` — vitest; тест кладуть поруч із модулем (`*.test.ts`).
- `npm run e2e` — Playwright проти **бойової** бази, але лише на читання: запис
  фізично глушить `e2e/writeGuard.ts`. Ганяється щоночі (`.github/workflows/e2e.yml`).
- Перевірка на тестовій базі з вигаданими даними — `npm run e2e:local`, опис у
  docs/E2E_LOCAL.md (приїжджає з PR 10; доки його не злито — тільки `npm run e2e`).
- CI на кожен PR — `.github/workflows/ci.yml` (типи, лінт, тести, борг компілятора).

## Пастки

- **SQL застосовується сам після злиття**: `scripts/*.sql`, що приїхав у `main`,
  накочує `.github/workflows/db-migrations.yml`. Файл з `-- manual` пропускається.
  Тому SQL має бути ідемпотентним (`if not exists`, `create or replace`).
- **Код має пережити незастосовану міграцію**: нову колонку читай так, щоб без неї
  екран не падав (зразок — `fetchQuoteSellerIds` у `quoteSeller.ts`).
- **Гіганти не ростуть**: `check:file-growth` валить пуш, якщо `QuotesPage`,
  `QuoteDetailsPage`, `DesignPage`, `DesignTaskPage` потовщали. Нове — окремим
  компонентом поруч (як `DesignTaskCreateProps.tsx`).
- **CLAUDE.md і AGENTS.md мають стелю в байтах** (`scripts/check-instruction-size.mjs`): нове —
  в окремий doc, у CLAUDE.md лише посилання.
- **Одне правило — один модуль**: `check:rule-readers` стежить, щоб ніхто не читав
  сире джерело в обхід модуля правила (напр. `designTaskQuoteItem`).
- **Дати**: дедлайни — «настінний» час без зони, нагадування — UTC; див. [DATETIME.md](DATETIME.md).
- **`src/lib/database.types.ts` згенерований** (`supabase gen types`): додав колонку —
  допиши в нього саме її, решту не чіпай.

## Чекліст UI перед PR

Живе скілом `ui-check` (`.claude/skills/ui-check/SKILL.md`) — вантажиться, коли
задача про інтерфейс. Коротко: порожні й невалідні поля, помилка запиту, 390 px,
довгі назви, порожній стан, знімки в PR.

## Що вантажиться само

Пастки окремих зон лежать у `.claude/rules/` з полем `paths` і заходять у контекст
лише тоді, коли відкрито файл із цієї зони: `quotes.md`, `design-tasks.md`, `sql.md`.
Нова пастка зони — туди, а не в CLAUDE.md.
