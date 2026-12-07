# Tosho CRM Workflows

Purpose: safe implementation and verification rules for this repo.

## 0. Preflight

Before changing code:

1. Read `AGENTS.md`.
2. Read [docs/CODEX_PROJECT_GUIDE.md](/Users/artem/Projects/tosho-crm/docs/CODEX_PROJECT_GUIDE.md).
3. If data shape matters, read [docs/DB_MAP.md](/Users/artem/Projects/tosho-crm/docs/DB_MAP.md).
4. Prefer current code over older prose docs when they disagree.
5. If the task is in backup/ops territory, verify the actual tracked files and local machine state before assuming the docs are fully current.

Local runtime rule:

- if the change depends on Netlify Functions, redirects, or `/.netlify/functions/*`, verify locally with `npx netlify dev`, not plain `npm run dev`
- for local Netlify function parity, `.env.local` must include server-side Supabase vars too: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`; `VITE_SUPABASE_*` alone only covers the frontend client
- when using `netlify dev`, test the app via `http://localhost:8888` unless the local proxy is configured differently
- **Чому в package.json є два `overrides` заради netlify-cli.** Обидва — плата за сусідство 27-ї версії з нашим стеком, і прибирати їх наосліп не можна. `@opentelemetry/api` притиснутий до 1.9.1: vitest 5 просить `^1.9.0`, Netlify тягне `~1.8.0`, і без цього рядка `npm install` падає на ERESOLVE. `ts-api-utils` отримує власний TypeScript 5.9.3: у дереві 27-ї він виїжджає в корінь дерева й чіпляє наш TypeScript 7, а в сімки немає `ts.TypeFlags` — через це `netlify dev` помирав на «Cannot read properties of undefined (reading 'Intrinsic')» ще до завантаження функцій. У 24-й обох проблем не було: вона носила власний TypeScript 5.8 усередині себе.

MCP-сервери (підключені в local scope, `~/.claude.json` — не в `.mcp.json` репозиторію):

- **Context7** — доки бібліотек, актуальніші за навчальні дані. Для цього стека ID підставляй одразу, без пошуку: Tailwind v4 — `/websites/tailwindcss` (віддає `@theme`; v3-рецепти лежать окремо в `/websites/v3_tailwindcss` і для нас хибні), React 19 — `/react/react/v19.2.7`. Версію можна пінити прямо в ID. Увага: `/react/react` віддає вихідний код і CHANGELOG, а прозу документації — `/reactjs/react.dev`. Ліміт `resolve-library-id` — 3 виклики на питання.
- **Chrome DevTools** — траси продуктивності для скіла `web-perf`. Браузер у нього свій, із чистим профілем, тож сесії з дев-сервера там немає і будь-який URL редіректить на `/login`: без логіна міряється лише оболонка застосунку. Міряти на прод-збірці (`npm run build`), а не на `npm run dev` — dev завищує. Прев'ю піднімай конфігом `preview-alt` (порт 5200): `preview` на 5199 регулярно зайнятий дев-сервером іншої сесії, і чужий сервер `preview_stop` не гасить.
- **Supabase** — читання робочої бази без psql: схема, дані, логи, поради. Підключений як віддалений HTTP-сервер із параметрами прямо в URL (`https://mcp.supabase.com/mcp?project_ref=…&read_only=true&features=database,debugging,docs`), авторизація — OAuth через браузер, тож токена немає ні в конфігах, ні в репозиторії. Це навмисно замість локального `npx @supabase/mcp-server-supabase`: тому потрібен особистий токен `SUPABASE_ACCESS_TOKEN` у налаштуваннях, а це секрет на диску. `read_only=true` ріже набір до восьми інструментів (`search_docs`, `list_tables`, `list_extensions`, `list_migrations`, `execute_sql`, `get_logs`, `query_logs`, `get_advisors`) — `apply_migration` у ньому немає, і це перевірено: без прапорця він у наборі з'являється. Тобто МІНЯТИ схему через MCP не можна за побудовою; міграції й далі їдуть через `npm run db:apply`.
- **Хмарні сесії Claude — `npm run db:read -- "select …"`.** MCP вище живе лише на машині Артема, а з хмари прямий Postgres не ходить (тільки HTTPS-проксі). Тому там читання йде через REST: `tosho.claude_read(q)` під роллю `tosho_claude_ro` — тільки SELECT у read-only транзакції, зарплати, витрати фірми й секрети сховані ([scripts/claude-readonly-access.sql](../scripts/claude-readonly-access.sql)). Потрібні `SUPABASE_ANON_KEY` у змінних середовища і мережевий секрет `x-claude-ro-token` для хоста `nqqabedngnndtltzvqyi.supabase.co`; без них скрипт скаже, чого бракує. Писати так не можна за побудовою — міграції як і раніше їдуть через PR. Єдиний виняток — додати нову юрособу (`npm run db:add-legal-entity`, JSON зі stdin), бо реквізити ФОП не можна класти в публічний репозиторій. Цим же шляхом ходять чотири перевірки бази в `npm run check` (крони, RPC, захист БД, SQL-журнал), коли `.env.backup` немає ([scripts/lib/liveDb.mjs](../scripts/lib/liveDb.mjs)); запити в них — через `pg_catalog`, бо `information_schema` показує лише те, що бачить поточна роль.

Коли брати Supabase MCP — інакше він лежить без діла, бо звичка вгадувати з коду сильніша:

| Ситуація | Замість здогадки |
|---|---|
| «які там колонки, які значення реально бувають» | `list_tables`, `execute_sql` — `docs/DB_MAP.md` оновлюється руками й відстає |
| «скільки разів це вживали» перед тим, як прибрати чи перебудувати | `execute_sql` — саме такі заміри вирішили порядок у QUOTE_KINDS і долю категорії «Інше» |
| «на проді не працює, а локально працює» | `get_logs`, `query_logs` (Postgres, PostgREST, Auth, Edge) |
| зміна RLS, політик або доступів — перед «готово» | `get_advisors`, поруч із [docs/SECURITY.md](/Users/artem/Projects/tosho-crm/docs/SECURITY.md) |
| «чи поїхала міграція на прод» | `list_migrations` |
| потрібен живий приклад даних, щоб перевірити поведінку в браузері | `execute_sql`, далі очима в прев'ю |

Межа, про яку легко забути: репозиторій публічний, тож у коміти, доки й звіти йдуть числа й форма даних — не вміст. Імена, контакти й суми конкретних замовників лишаються у виводі запиту.

Ціна трьох серверів у контексті (заміряно 05.09.2026 через `tools/list`, символи готового JSON поділені на 4): Chrome DevTools — 29 інструментів ≈ 5 700 токенів, Supabase — 8 ≈ 1 300, Context7 — 2 ≈ 1 200. Разом 39 інструментів ≈ 8 200 токенів у кожному запиті сесії.

Двох кандидатів за результатом цього заміру ВІДХИЛЕНО, повертатись без нових аргументів не варто:

- **Netlify MCP** — 9 інструментів ≈ 2 900 токенів, з них половина `-updater`: вони деплоять і міняють змінні оточення, тобто дають моделі кнопку, яку політика деплою ([docs/DEPLOY_POLICY.md](/Users/artem/Projects/tosho-crm/docs/DEPLOY_POLICY.md)) лишає за людиною. Читацька половина дублює `npx netlify`, який і так дозволений.
- **Postgres MCP Pro** — вимагає рядок підключення до прод-бази з паролем прямо в конфізі MCP, тоді як Supabase MCP ходить по OAuth і лише на читання. Його інструменти перекриваються з `features=database,debugging`, а для міграцій у проєкті вже є `npm run db:apply` і psql у транзакції з `rollback`.

## 1. New Frontend Change

Use when the task is mainly UI or client behavior.

1. Start from the route/page entrypoint.
2. Open the page file.
3. Open the closest `src/lib/*` or `src/features/*` helper.
4. Reuse permission, workspace, and data helpers before adding new fetch/util layers.
5. If the change spans multiple files or types, verify with `npm run build`.
6. Check the change for avoidable render/query regressions before finishing.

UI implementation rules:

- if a new badge, status chip, avatar marker, or tone state is introduced, prefer a reusable component or a local/shared tone helper instead of repeating raw class strings
- prefer semantic design tokens such as `info/success/warning/danger` surfaces over hardcoded palette classes like `pink-50`, `sky-50`, `violet-200`, etc.
- new UI states must be valid in both light and dark theme on the first implementation, not patched later
- borders are written with one of three roles, never with an opacity picked by eye: `border-line-subtle` (divider inside a surface, `divide-*`), `border-line` (outline of a card, panel, badge), `border-line-strong` (button, field, hover state). `border-border/NN` is rejected by `npm run check:line-tokens`
- neutral fills on top of a card come in three strengths: `bg-tint-subtle` (barely visible plane: section, row, empty state), `bg-tint` (chip, segment, hover), `bg-muted` (solid, selected). `bg-muted/NN` is rejected by `npm run check:token-alpha`; a selected state must stay one step stronger than the hover of its neighbours
- surfaces are either solid (`bg-background`, `bg-card`, `bg-popover`) or use a named level: `-faint` (barely visible), `-soft` (inset plane on a card), `-glass` (nearly opaque, for sticky bars and sheets with backdrop blur). `bg-background/NN` and `bg-card/NN` are rejected by `npm run check:token-alpha`
- do not invent a new opacity on a neutral token (`bg-foreground/NN`, `bg-primary/NN`, `text-muted-foreground/NN`, …): reuse a value already listed for that pair in `scripts/check-token-alpha.mjs`; a genuinely new shade becomes a named token in `tailwind.config.js`, not another number after the slash. The list only shrinks
- when a pattern repeats more than once on a page or across modules, consolidate it before adding more one-off variants
- avatar surfaces must reuse the canonical member/avatar helpers rather than page-local URL assembly
- customer/lead/company logo surfaces must reuse normalized logo helpers and `EntityAvatar`, not raw table values without normalization
- watch for performance regressions: avoid N+1 fetches, reuse cached member/logo directories, and keep overview/list queries bounded
- after a major feature or multi-step UI iteration, update the Codex docs in the same task instead of leaving the final contract only in conversation history

## 2. New Route Or Module Change

When adding or changing a top-level route/module, inspect all relevant surfaces:

- [src/App.tsx](/Users/artem/Projects/tosho-crm/src/App.tsx)
- [src/routes/routePreload.ts](/Users/artem/Projects/tosho-crm/src/routes/routePreload.ts)
- [src/layout/AppLayout.tsx](/Users/artem/Projects/tosho-crm/src/layout/AppLayout.tsx)
- [src/components/app/CommandPalette.tsx](/Users/artem/Projects/tosho-crm/src/components/app/CommandPalette.tsx)
- [src/components/app/TabBar.tsx](/Users/artem/Projects/tosho-crm/src/components/app/TabBar.tsx) for mobile top-level modules
- `getRuntimeRouteContext()` in [src/App.tsx](/Users/artem/Projects/tosho-crm/src/App.tsx) for runtime error labeling
- [src/lib/workspaceMemberDirectory.ts](/Users/artem/Projects/tosho-crm/src/lib/workspaceMemberDirectory.ts) and [src/pages/TeamMembersPage.tsx](/Users/artem/Projects/tosho-crm/src/pages/TeamMembersPage.tsx) if module access changes

## 3. Quote Workflow Change

Read first:

- [src/lib/toshoApi.ts](/Users/artem/Projects/tosho-crm/src/lib/toshoApi.ts)
- [src/pages/OrdersEstimatesPage.tsx](/Users/artem/Projects/tosho-crm/src/pages/OrdersEstimatesPage.tsx)
- [src/pages/OrdersEstimateDetailsPage.tsx](/Users/artem/Projects/tosho-crm/src/pages/OrdersEstimateDetailsPage.tsx)
- [src/pages/QuotesPage.tsx](/Users/artem/Projects/tosho-crm/src/pages/QuotesPage.tsx)
- [src/pages/QuoteDetailsPage.tsx](/Users/artem/Projects/tosho-crm/src/pages/QuoteDetailsPage.tsx)
- [src/lib/workflowNotifications.ts](/Users/artem/Projects/tosho-crm/src/lib/workflowNotifications.ts)

Checklist:

- preserve `team_id` and workspace boundary assumptions
- check whether status changes should notify users
- check whether quote comments, attachments, design tasks, or derived orders depend on the changed field/state
- avoid duplicating existing quote fetch logic

## 4. Design Task Workflow Change

Design tasks are activity-log backed. Start there conceptually.

Read first:

- [src/pages/DesignPage.tsx](/Users/artem/Projects/tosho-crm/src/pages/DesignPage.tsx)
- [src/pages/DesignTaskPage.tsx](/Users/artem/Projects/tosho-crm/src/pages/DesignTaskPage.tsx)
- [src/lib/designTaskActivity.ts](/Users/artem/Projects/tosho-crm/src/lib/designTaskActivity.ts)
- [src/lib/designTaskTimer.ts](/Users/artem/Projects/tosho-crm/src/lib/designTaskTimer.ts)
- [src/lib/workflowNotifications.ts](/Users/artem/Projects/tosho-crm/src/lib/workflowNotifications.ts)
- [src/lib/customerLogo.ts](/Users/artem/Projects/tosho-crm/src/lib/customerLogo.ts) when customer/lead branding appears on design surfaces
- [src/features/orders/orderRecords.ts](/Users/artem/Projects/tosho-crm/src/features/orders/orderRecords.ts) if outputs or approvals matter downstream
- [scripts/admin-observability.sql](/Users/artem/Projects/tosho-crm/scripts/admin-observability.sql) if design metadata affects observability

Checklist:

- confirm assignee behavior
- treat design-task ownership as `1 primary assignee + optional collaborators`, not equal multi-assignee ownership
- confirm stakeholder notifications
- confirm quote linkage
- confirm metadata fields used by downstream readers
- **when a display rule gets its own module, fix EVERY reader in the same pass** — the design task's product lives in [designTaskQuoteItem.ts](/Users/artem/Projects/tosho-crm/src/lib/designTaskQuoteItem.ts) and has two readers (task page + board); on 27.08.2026 only the page was fixed, shipped, and the board kept showing the first item of the quote. `npm run check:rule-readers` now blocks a raw `quote_items` read in a design-task file, but the habit matters more: grep for who else renders the same data before calling it done
- confirm display metadata such as `design_task_number`, `quote_number`, `customer_name`, `customer_logo_url`, and assignee avatar/name fallbacks used by overview/notifications/design lists
- confirm role-based edit restrictions for designers vs managers/admins

## 4A. Overview / Activity / Notifications Visual Identity Change

Read first:

- [src/pages/OverviewPage.tsx](/Users/artem/Projects/tosho-crm/src/pages/OverviewPage.tsx)
- [src/pages/ActivityPage.tsx](/Users/artem/Projects/tosho-crm/src/pages/ActivityPage.tsx)
- [src/pages/NotificationsPage.tsx](/Users/artem/Projects/tosho-crm/src/pages/NotificationsPage.tsx)
- [src/lib/customerLogo.ts](/Users/artem/Projects/tosho-crm/src/lib/customerLogo.ts)
- [src/lib/workspaceMemberDirectory.ts](/Users/artem/Projects/tosho-crm/src/lib/workspaceMemberDirectory.ts)
- [src/lib/avatarUrl.ts](/Users/artem/Projects/tosho-crm/src/lib/avatarUrl.ts)
- [src/components/app/avatar-kit.tsx](/Users/artem/Projects/tosho-crm/src/components/app/avatar-kit.tsx)

Checklist:

- do not invent a new avatar/logo resolution path for overview cards or feed rows
- prefer cached member/logo directories over repeated per-row fetches
- if a card shows a quote or design task, confirm that number/title/logo are derived from the same normalized metadata/source used elsewhere in the app
- if activity cards show actors, confirm avatar fallback works by `user_id` and by normalized display name when `user_id` is absent
- inspect whether the change increased first-load queries or widened existing query result sets

## 5. Orders / Production Change

Read first:

- [src/features/orders/orderRecords.ts](/Users/artem/Projects/tosho-crm/src/features/orders/orderRecords.ts)
- [src/features/orders/config.ts](/Users/artem/Projects/tosho-crm/src/features/orders/config.ts)
- [src/pages/OrdersProductionPage.tsx](/Users/artem/Projects/tosho-crm/src/pages/OrdersProductionPage.tsx)
- [src/pages/OrdersProductionDetailsPage.tsx](/Users/artem/Projects/tosho-crm/src/pages/OrdersProductionDetailsPage.tsx)
- [src/pages/OrdersReadyToShipPage.tsx](/Users/artem/Projects/tosho-crm/src/pages/OrdersReadyToShipPage.tsx)

Checklist:

- determine whether the issue is in stored order rows or derived order assembly
- check design approvals and quote-derived readiness logic
- check customer/contact/legal-entity derivation when UI looks incomplete

## 6. Customers / Leads Change

Read first:

- [src/pages/OrdersCustomersPage.tsx](/Users/artem/Projects/tosho-crm/src/pages/OrdersCustomersPage.tsx)
- customer dialogs/components under [src/components/customers](/Users/artem/Projects/tosho-crm/src/components/customers)
- [src/lib/toshoApi.ts](/Users/artem/Projects/tosho-crm/src/lib/toshoApi.ts)

Checklist:

- check both customer and lead paths
- confirm related quotes, orders, and design-task quick views if identity fields change

## 7. Catalog Change

Read first:

- [src/features/catalog/ProductCatalogPage/index.tsx](/Users/artem/Projects/tosho-crm/src/features/catalog/ProductCatalogPage/index.tsx)
- nearby hooks/components under `src/features/catalog/ProductCatalogPage`

Checklist:

- keep catalog hooks modular
- verify downstream quote consumers if catalog schema or model fields change

## 7A. Sample Stock Change

Read first:

- [src/pages/SampleStockPage.tsx](/Users/artem/Projects/tosho-crm/src/pages/SampleStockPage.tsx)
- [scripts/sample-stock-schema.sql](/Users/artem/Projects/tosho-crm/scripts/sample-stock-schema.sql)
- [scripts/sample-stock-seed-from-numbers.sql](/Users/artem/Projects/tosho-crm/scripts/sample-stock-seed-from-numbers.sql)

Checklist:

- keep sample stock separate from catalog products used for quote configuration
- preserve `team_id` scoping and RLS on item and movement rows
- prefer movement RPC changes for quantity/reserve adjustments so the audit log stays complete
- keep route access aligned with the dedicated `stock` module key; its default access is enabled for Super Admin and CEO, disabled for other roles unless explicitly toggled

## 8. Permissions / Membership / Module Access Change

Read first:

- [src/auth/AuthProvider.tsx](/Users/artem/Projects/tosho-crm/src/auth/AuthProvider.tsx)
- [src/lib/workspace.ts](/Users/artem/Projects/tosho-crm/src/lib/workspace.ts)
- [src/lib/permissions.ts](/Users/artem/Projects/tosho-crm/src/lib/permissions.ts)
- [src/lib/workspaceMemberDirectory.ts](/Users/artem/Projects/tosho-crm/src/lib/workspaceMemberDirectory.ts)
- [src/pages/TeamMembersPage.tsx](/Users/artem/Projects/tosho-crm/src/pages/TeamMembersPage.tsx)

Rules:

- do not introduce ad hoc role normalization
- do not bypass workspace resolution helpers
- keep frontend and serverless permission checks aligned
- remember that module access can be independent from `access_role`

## 9. Netlify Function Change

Canonical pattern:

1. Validate env vars early.
2. Read auth token from `Authorization` header when the function is user initiated.
3. Build user-scoped client with anon key and bearer token for auth/RLS gating.
4. Build admin client with service-role key only for privileged operations.
5. Return explicit JSON status codes.

Reference files:

- [netlify/functions/quote-comments.ts](/Users/artem/Projects/tosho-crm/netlify/functions/quote-comments.ts)
- [netlify/functions/team-member-employment.ts](/Users/artem/Projects/tosho-crm/netlify/functions/team-member-employment.ts)
- [netlify/functions/team-member-probation.ts](/Users/artem/Projects/tosho-crm/netlify/functions/team-member-probation.ts)
- [netlify/functions/_notificationDelivery.ts](/Users/artem/Projects/tosho-crm/netlify/functions/_notificationDelivery.ts)

Do not:

- use service-role as the only gate for user-driven actions
- hide permission failures behind generic `500` responses when `401` or `403` is correct

## 10. Notifications Change

Read first:

- [src/lib/workflowNotifications.ts](/Users/artem/Projects/tosho-crm/src/lib/workflowNotifications.ts)
- [netlify/functions/_notificationDelivery.ts](/Users/artem/Projects/tosho-crm/netlify/functions/_notificationDelivery.ts)
- [docs/push-notifications.md](/Users/artem/Projects/tosho-crm/docs/push-notifications.md)

Checklist:

- identify the recipient set
- exclude the actor when appropriate
- dedupe push endpoints
- disable stale push subscriptions on `404` and `410`

## 10A. ToSho AI / Support Domain Change

Read first:

- [src/features/tosho-ai/ToShoAiConsole.tsx](/Users/artem/Projects/tosho-crm/src/features/tosho-ai/ToShoAiConsole.tsx)
- [src/components/app/ToShoAiLauncherButton.tsx](/Users/artem/Projects/tosho-crm/src/components/app/ToShoAiLauncherButton.tsx)
- [src/lib/toshoAi.ts](/Users/artem/Projects/tosho-crm/src/lib/toshoAi.ts)
- [netlify/functions/tosho-ai.ts](/Users/artem/Projects/tosho-crm/netlify/functions/tosho-ai.ts)
- [scripts/tosho-ai.sql](/Users/artem/Projects/tosho-crm/scripts/tosho-ai.sql)

Checklist:

- preserve the user-scoped auth check first, privileged write second pattern
- keep route context, entity ids, and runtime-error context attached to the request
- avoid notifying the actor about their own escalation
- keep knowledge items curated and attributed; do not silently turn raw chat logs into canonical answers
- use only active knowledge items for assistant answer retrieval; drafts/archived items are editorial surfaces, not live answer sources
- watch first-render cost in the launcher/sheet and avoid loading ToSho AI data when the surface is closed
- keep ToSho AI as a drawer-first shell surface unless the task explicitly reintroduces a top-level route
- keep the floating launcher hidden while the drawer is open
- avoid hover/focus animation patterns on the launcher that shift layout or visibly jitter
- keep the drawer header brand-only and do not duplicate the main `Шо треба?` heading in the same header row
- keep composer defaulting to a new thread; selecting an old thread must be explicit, not an accidental side effect of opening the drawer
- keep ToSho AI top-of-drawer UI action-first; avoid large explanatory or observability cards above the composer when a quieter inline context row or details expander will do
- keep ToSho AI auto-first: users should be able to type without first classifying the intent; if manual intent chips exist, treat them as optional overrides, not a required first step
- keep the ToSho AI composer inline and low-friction: single-row by default, auto-grow when needed, `Enter` sends, `Shift+Enter` adds a new line, and show an explicit “response appears here” placeholder before the first reply
- keep the sheet visually narrow and chat-like; avoid turning the drawer into a broad dashboard with multiple equal-weight cards competing with the conversation
- in an active thread, strip the chrome back to the conversation: hide route/runtime badges and support metadata unless they are actually needed for an escalated case
- do not show manager status/priority controls in the normal chat flow; only surface them in a separate explicit escalation/queue-management surface when the case is genuinely routed
- if fallback is answering without curated knowledge, prefer a short direct answer or product hint over a long operational paragraph about routing
- if support notifications need a fallback `href`, use a real app route like `/overview` or the captured page context, not the removed `/tosho-ai` page route
- for ToSho AI notification deep-links, open the current CRM route with drawer query params and selected request id; do not reintroduce a standalone support page
- if ToSho AI needs screenshots/files, reuse the existing attachment storage helpers and keep file metadata inside `support_messages.metadata` unless a wider attachment domain is explicitly requested
- prefer divider-separated sections over nested card-inside-card composition when refining the ToSho AI drawer UI
- verify `OPENAI_API_KEY`, `OPENAI_MODEL`, `TELEGRAM_SUPPORT_BOT_TOKEN`, `TELEGRAM_SUPPORT_CHAT_ID`, and `TOSHO_APP_BASE_URL` assumptions before debugging runtime behavior
- keep quote/estimate knowledge aligned with the current product flow: if multiple products should be represented as separate estimates and grouped through `quote_sets`, do not let ToSho AI answer as if one estimate is a free-form multi-product document

## 11. Attachment / Storage Change

Read first:

- [src/lib/attachmentPreview.ts](/Users/artem/Projects/tosho-crm/src/lib/attachmentPreview.ts)
- relevant migration/audit script in [/scripts](/Users/artem/Projects/tosho-crm/scripts)
- [src/pages/AdminObservabilityPage.tsx](/Users/artem/Projects/tosho-crm/src/pages/AdminObservabilityPage.tsx) if cleanup metrics are affected

Checklist:

- preserve variant naming conventions
- preserve signed URL behavior
- treat raster and PDF/TIFF preview paths separately
- confirm whether deletion must remove original plus variants

## 12. Observability Change

Read first:

- [src/pages/AdminObservabilityPage.tsx](/Users/artem/Projects/tosho-crm/src/pages/AdminObservabilityPage.tsx)
- [src/components/admin-observability/ObservabilityPanels.tsx](/Users/artem/Projects/tosho-crm/src/components/admin-observability/ObservabilityPanels.tsx)
- [scripts/admin-observability.sql](/Users/artem/Projects/tosho-crm/scripts/admin-observability.sql)

Checklist:

- determine whether the page uses snapshot data, live data, or audit-function output
- avoid adding expensive broad queries directly in the page when a snapshot or server-side function is more appropriate
- keep backup status and attachment audit behavior intact unless the task explicitly changes them

## 13. Backup / Ops Change

Treat backup work as an ops area, not a normal app area.

Read first:

- [ops/com.tosho.crm.backup.plist](/Users/artem/Projects/tosho-crm/ops/com.tosho.crm.backup.plist)
- [docs/BACKUP.md](/Users/artem/Projects/tosho-crm/docs/BACKUP.md)
- [docs/SERVICES_ACCESS_REGISTRY.md](/Users/artem/Projects/tosho-crm/docs/SERVICES_ACCESS_REGISTRY.md)

Rules:

- verify the actual tracked script path before changing docs or automation
- verify local launchd state if the task is machine-specific
- do not assume storage-backup flow is fully reproducible from git alone

## 14. Schema Change

When changing schema:

1. Find the closest existing SQL script in [/scripts](/Users/artem/Projects/tosho-crm/scripts).
2. Prefer additive changes over destructive changes.
3. Search `src`, `netlify/functions`, and `scripts` for every affected table/column/metadata field.
4. Check for compatibility fallbacks already present in code.
5. Update coding docs if the schema change alters future navigation or implementation patterns.

Minimum verification:

- `npm run build`
- targeted search for old names and affected metadata keys
- inspect the main page/function paths that rely on the change
- if the change affects a list/dashboard/feed, explicitly sanity-check that it did not introduce obvious performance regressions such as N+1 fetches, unbounded reads, or duplicate directory/logo loads

## 15. Docs Change

If updating docs:

- keep `AGENTS.md`, `CODEX_PROJECT_GUIDE.md`, `DB_MAP.md`, and `CODEX_WORKFLOWS.md` aligned with current code
- if an operational doc is partly legacy, say so explicitly instead of silently pretending it is canonical
- prefer short current-state caveats over large speculative cleanup

## 16. Verification Strategy

Use the lightest check that matches the scope.

- one-file UI tweak:
  - build only if imports/types/shared logic changed

- shared frontend logic or multi-file TS change:
  - `npm run build`

- serverless change:
  - inspect function for env/auth/status-code pattern
  - run `npm run build` if shared TS imports changed

- storage/migration script change:
  - verify env assumptions
  - verify target buckets/paths
  - do not run destructive cleanup unless explicitly intended

- route/module change:
  - verify all navigation surfaces listed in section 2

## 16A. Наскрізні перевірки в браузері (Playwright)

Модульні тести перевіряють код; ці перевірки — застосунок так, як ним
користується людина. Приводом стало те, що при зелених 1217 тестах, `tsc` і
лінті в прод поїхали блимання сторінки прорахунків при закритті вікна хрестиком
і кнопка «Скасувати», яка перестала закривати форму (REQ-140).

Запуск:

```
npm run e2e         # зібрати застосунок і прогнати сценарії
npm run e2e:report  # відкрити звіт останнього прогону
npm run e2e:login   # вхід у справжньому вікні — лише коли треба подивитись під живою людиною
```

`E2E_SKIP_BUILD=1` пропускає збірку, коли `dist` уже свіжий, — для налагодження
самих сценаріїв.

**Перевірка очима йде під службовим акаунтом, а не під твоєю сесією.** З
11.09.2026 у проді живе «Тиць Клікович» (`e2e@tosho.pro`, REQ-147): посада СЕО,
щоб жодна сторінка не впиралась у «немає доступу», і аватарка-робот, щоб у
«Команді» було видно, що це не людина. `E2E_EMAIL` / `E2E_PASSWORD` лежать у
`.env.local`; `e2e/globalSetup.ts` заходить ними сам, тож `npm run e2e`
працює без жодної підготовки. Заводить акаунт `node scripts/e2e-account-setup.mjs`
— повторний запуск безпечний, `--reset-password` видає новий пароль.

Що про нього треба пам'ятати:

- **Прав у нього як у СЕО, і від записів його тримає лише `writeGuard`.** Поза
  прогоном це звичайний повноправний акаунт у проді. Тому пароль живе тільки в
  `.env.local` та секретах GitHub, а сторожа не «вимикають на хвилинку»: для
  записів є окрема сесія під живою людиною.
- **У зарплатну відомість він не потрапляє** — його user_id у
  `PAYROLL_EXCLUDED_USER_IDS` (`src/lib/payroll.ts`). Решту списків людей
  («Команда», згадки, присутність) він поповнює як звичайний рядок; це
  свідомий вибір, щоб не правити всіх читачів заради тестового акаунта.

Що треба знати, перш ніж дописувати сценарій:

- **Записів не буває.** Supabase у проєкті один, продівський. Гальмо в
  `e2e/writeGuard.ts` глушить будь-який запит, що змінює дані, на рівні
  браузера. Спроба запису валить тест — це не «сторож спрацював», а помилка в
  сценарії.
- **Підміняти `window.fetch` зі сторінки марно** — клієнт supabase-js тримає
  власне посилання на нього. Перехоплювати можна лише через `page.route`.
- **Перевірки пишуться на структуру, а не на дані**: «п'ять колонок», «вікно
  закрилось», а не «є картка TS-0826-0034». База жива, і дані змінюються.
- **Сторож стоїть на кожному сценарії сам** (`e2e/fixtures.ts`, `auto: true`):
  помилки консолі, незловлені винятки, невдалі запити й спроби запису. Шум
  описується поіменно в переліку дозволеного, з поясненням, чому він нешкідливий.
- **Пуші не блокуються.** Прогін живе в окремому робочому процесі
  `.github/workflows/e2e.yml` (руками або щоночі), а не в `ci.yml`. У `ci.yml`
  перевіряються лише типи сценаріїв — `npm run typecheck:e2e`.

## 17. Prompt Shortcuts For Codex

Useful task openers:

- `Use AGENTS.md and docs/CODEX_PROJECT_GUIDE.md first.`
- `Use docs/DB_MAP.md and verify table impact before editing.`
- `Follow docs/CODEX_WORKFLOWS.md for this Netlify function change.`
- `Do not broad-search the repo; start from the canonical files in the guide.`
