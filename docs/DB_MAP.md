# Tosho CRM DB Map

Purpose: practical schema and entity map for Codex. This is not a full DB dump. It focuses on what current tracked code actually uses.

## Trust Note

- Trust current code and tracked SQL over handoff prose when they disagree.
- This map reflects tracked code as of April 19, 2026.

## Schema Defaults

- Main application schema: `tosho`
- Public schema is used selectively for:
  - `push_subscriptions`
  - helper functions such as `assert_quote_lock_from_quote_id()`
- Frontend commonly uses `supabase.schema("tosho")`
- Some compatibility code still probes both `tosho` and `public` for membership-related objects

### Date and time columns — read this before writing one

Every timestamp column in `tosho` is `timestamptz` (there is not a single
`timestamp without time zone`), but they do NOT all mean the same thing:

- `quotes.deadline_at`, `customer_deadline_at`, `design_deadline_at` hold a
  **floating wall clock** — the number the user picked, labelled `+00`. The
  offset is a label, not a value.
- `*.reminder_at` (contractors, customers, leads) hold a **true UTC instant**.
- Absences, birthdays, invoice dates and the rest of `finance_*` use plain
  `date`.

Picking the wrong one has already shipped a bug: the quote wizard wrote a
deadline as a real UTC instant, so one deadline meant three different times.
The conventions, the helpers to use, and how to choose between them:
[docs/DATETIME.md](DATETIME.md).

## Tenancy And Access Model

- `workspace_id`
  - top-level tenant boundary
  - resolved through `memberships_view` and workspace helpers

- `team_id`
  - operational grouping used across quotes, design, orders, and activity
  - often resolved through `team_members`

- `user_id`
  - auth user identity carried through memberships, team profiles, notifications, and activity

- `memberships_view`
  - primary source for `workspace_id`, `access_role`, and `job_role`

- `team_members`
  - still used to resolve operational `team_id`

- `team_members_view`
  - enriched member lookup, especially for mentions and directory-style reads

- `workspace_member_directory`
  - directory-like member view/shape with module access information

### RLS: per-row check vs once-per-query — read this before writing a policy

The default way to express access is the canonical helper
`public.is_team_member(team_id)`. It carries **two** conditions, not one:
membership in the team, and the block gate (`and not
tosho.is_user_blocked(auth.uid())`). Swapping it for a bare `exists` over
`public.team_members` silently drops the second one — that is why the standing
rule has always been "go through the helper".

But the helper takes `team_id`, so it is row-correlated: the planner calls it
for **every row** of the table. On the 26 799-row supplier pool that cost 5.8 s
instead of 0.3 s on every word typed into quote search (measured 09.09.2026) —
26 799 identical membership checks, every one returning the same answer.

So on a large table the same two conditions may be written **uncorrelated**, so
that each is computed once per query instead of once per row:

```sql
using (
  team_id in (select public.get_my_team_ids())
  and not (select tosho.is_user_blocked((select auth.uid())))
)
```

`get_my_team_ids()` and `is_user_blocked()` are exactly the two halves that
`is_team_member` is built from, so this opens no new door — **provided both
halves are present**. The second conjunct is not optional: without it a blocked
employee reads the table again.

When to switch:

- the table is over ~10 000 rows **and** some query scans many of its rows
  (search, feed, export) — both conditions together, not either one;
- below that line keep `is_team_member(team_id)`: it is shorter and harder to
  get wrong.

How to verify (both steps, not one):

- before — compare query time under `authenticated` against the owner; that gap
  *is* the price of the access check, and it tells you whether this is even the
  problem;
- after — check that old and new expressions agree for **every** real member,
  blocked ones included, and run the `rls-verifier` agent.

As of 09.09.2026 exactly one table uses the uncorrelated form,
`tosho.supplier_products`. The other 39 tables (124 policies) stay on the
helper; the largest of them is `audit_log` at 3 694 rows, well under the line.
`check:db-guards` watches the dangerous half of this: a policy that resolves
membership without reaching any block gate gets reported.

One more thing the text of a policy does not tell you: a helper that is **not**
`SECURITY DEFINER` reads its tables through RLS, so its answer already depends on
what the caller is allowed to see. The two-argument
`tosho.is_workspace_admin/owner(workspace_id, user_id)` overloads are plain
`STABLE` functions, and on `tosho.memberships` that is precisely what supplies the
block gate their bodies are missing: `memberships_select_member` is block-aware, a
blocked caller sees zero rows (their own included), and an `UPDATE`/`DELETE` whose
`WHERE` touches table columns must satisfy the SELECT policies too — so no row is
ever found. Verified on prod 09.09.2026 inside `begin/rollback`: blocked admin
`DELETE 0`, blocked owner `UPDATE 0`, self-delete `DELETE 0`, active admin
`DELETE 1`; the same two-argument helper evaluated around RLS returns `true`.

Read that as a warning, not a pattern to copy. The gate is real but indirect, and
it holds only while the SELECT policy stays block-aware — change that policy and
two other policies silently open. In a new policy put the gate where it can be
read: the one-argument helper, or an explicit conjunct.

## Core Quote And CRM Tables

- `quotes`
  - central business record for estimates / quote lifecycle
  - key fields seen in code:
    - `team_id`
    - `customer_id`
    - `number`
    - `status`
    - `created_by`
    - `assigned_to`
    - delivery/deadline fields

- `quote_items`
  - line items under a quote

- `quote_item_runs`
  - pricing/calculation run rows for quote items

- `quote_attachments`
  - quote-bound attachments and file metadata
  - very important for storage cleanup and observability

- `quote_comments`
  - threaded comments for estimate details

- `quote_status_history`
  - explicit quote status change history

- `quote_sets`
- `quote_set_items`
  - reusable quote grouping/set layer

- `v_quotes_list`
  - view used in at least one list path

## Customers, Leads, And Related Entities

- `customers`
  - current CRM customer entities
  - `referred_by text` — хто порекомендував; приходить із ліда при переведенні ([scripts/party-referred-by.sql](/Users/artem/Projects/tosho-crm/scripts/party-referred-by.sql))

- `leads`
  - leads/prospects
  - tracked schema in [scripts/leads-schema.sql](/Users/artem/Projects/tosho-crm/scripts/leads-schema.sql)
  - `referred_by text` — хто порекомендував (коли `source = 'Рекомендація'`); переходить у `customers.referred_by` при переведенні ([scripts/party-referred-by.sql](/Users/artem/Projects/tosho-crm/scripts/party-referred-by.sql))

- `clients`
  - appears in search results, but not a primary current frontend domain

## Design Task Model

This is the most important non-obvious part of the repo.

- There is no evidence in tracked code of a primary `design_tasks` table driving the UI.
- Design tasks are mostly represented as `activity_log` rows with:
  - `action = 'design_task'`
  - `entity_type = 'design_task'` in some flows
  - important metadata fields such as:
    - `quote_id`
    - `status`
    - `design_task_number`
    - `design_task_type`
    - `assignee_user_id`
    - `collaborator_user_ids`
    - `collaborator_labels`
    - `collaborator_avatar_urls`
    - design output metadata

- Related design-task events also live in `activity_log`, including:
  - `design_task_status`
  - `design_task_assignment`
  - `design_task_collaborators`
  - `design_task_estimate`
  - `design_task_title`
  - `design_task_deadline`
  - `design_task_type`
  - `design_task_brief_version`
  - `design_task_brief_change_request`
  - `design_output_upload`
  - `design_output_selection`
  - `design_task_attachment`

- Separate table:
  - `design_task_timer_sessions`
    - timer/running-work state for design tasks
    - for browser clients the trigger `design_task_timer_stamp_server_time` (`scripts/design-task-timer-server-clock.sql`) stamps `started_at` / `created_at` / `paused_at` and freezes every other column on update: the only allowed change is stopping an open session. A new column the browser must edit has to be added to that trigger. Service role keeps its own values (the 8-hour cap in `design-timer-reminders` writes a past date on purpose)
    - "elapsed" on the client counts from `serverNow()` (`src/lib/serverClock.ts`), not `Date.now()`

Practical implication:
- any design-task schema or metadata change has unusually wide blast radius

## Orders / Production Model

- Stored tables:
  - `orders`
  - `order_items`

- But the production UI is not explained by those tables alone.
- [src/features/orders/orderRecords.ts](/Users/artem/Projects/tosho-crm/src/features/orders/orderRecords.ts) builds derived order records by combining:
  - stored `orders`
  - stored `order_items`
  - approved quotes
  - quote items and quote runs
  - customer/lead info
  - approved design assets derived from design-task activity

- Document numbers are assigned by the `orders_document_numbers` trigger ([scripts/orders-specification-numbering.sql](/Users/artem/Projects/tosho-crm/scripts/orders-specification-numbering.sql)), at the moment `contract_created_at` / `specification_created_at` first goes non-null:
  - `contract_number` — `DD/MM/YYYY-NNN`, counter per contract date within the team; a hand-typed number is kept
  - `specification_number` — 1, 2, 3… within the governing contract (same `customer_id` + `our_legal_entity_id`, СП created after that contract); a grouped СП stamps one number on all its orders
- `customer_contracts` ([scripts/customer-contracts.sql](/Users/artem/Projects/tosho-crm/scripts/customer-contracts.sql), REQ-322#p39) — contracts signed outside CRM, entered by accounting with the file (`attachments` bucket, `teams/<team>/customer-contracts/<customer>/…`). Same inheritance key as CRM contracts (customer + `our_legal_entity_id`); the newest active one (not expired, or auto-prolonged) wins in `buildContractByCustomerId` and counts as signed. Write: `tosho.is_order_document_clerk` (owner, seo, chief/junior accountant, accountant), mirror `canManageOrderDocuments`; the same function guards `order_items.document_name` via trigger `order_items_guard_document_name`.
- Invoice needs a signed contract (own or inherited, REQ-322#p40) — enforced in UI (`getInvoiceContractBlocker`), not in the DB.
- `order_items.metadata` ([scripts/order-items-metadata.sql](/Users/artem/Projects/tosho-crm/scripts/order-items-metadata.sql), REQ-353) — where a manual order's item came from when it has no catalog model: `sku`, `color`, `sourceUrl`, `supplierUrl`, `avantprintUrl`, `supplierProductId`, `variantId`, `kindId`, `kindName`, `typeName`. No purchase price on purpose. Written by `createManualOrder`; read by `OrderItemsTable` and the ТТН cargo description. `null` on older rows and on items derived from a quote.
- `order_items.spec_text` — manager's edit of the item's text in the СП; `null` = default text built in [specificationQueries.ts](/Users/artem/Projects/tosho-crm/src/features/orders/specificationQueries.ts)
- Customer bank name for the СП lives in `customers.legal_entities[].bank_name` (jsonb, no column)

### Order payments ([scripts/order-payments.sql](/Users/artem/Projects/tosho-crm/scripts/order-payments.sql) + [order-payments-basis.sql](/Users/artem/Projects/tosho-crm/scripts/order-payments-basis.sql), REQ-322#p26)

- One row in `finance_payments` per incoming payment; `order_id` links it to the order. The `finance_payments_link_order` trigger fills `order_id` from `quote_id` (matches `orders.quote_id` or `orders.id`), so a payment entered in Finances counts for the order too.
- **`orders.payment_status` is derived, not typed.** After-trigger `finance_payments_sync_order` recomputes it from the sum of non-cancelled rows: `0` → `awaiting_payment`, `≥ total` → `fully_paid`, `≥ prepayment` (or prepayment 0 and sum > 0) → `partially_paid` (keeps `awaiting_balance` if already set), else `awaiting_payment`. Total = `order_payment_total`: `orders.total`, else the quote's total, else `sum(order_items.line_total)` (2 of 11 prod orders have `total = 0`). Prepayment = `round(total × pct / 100, 2)`, pct = `orders.prepayment_pct` → the newest contract with the same customer + our legal entity (as `buildContractByCustomerId`) → terms preset, empty terms = `70/30`. Changing `total` / `prepayment_pct` / `payment_terms` / `quote_id` recomputes (`orders_payment_basis_sync`). Client mirror: [orderPayments.ts](/Users/artem/Projects/tosho-crm/src/features/orders/orderPayments.ts) — change both together.
- Once an order has payments, `orders_payment_status_guard` allows a manual change only `partially_paid` ↔ `awaiting_balance`; anything else raises. Writes without `auth.uid()` (service, crons) skip the guard.
- On rows with `order_id`, a direct update (Finances) may change only date, account, payment-order № and notes; amount, currency, `quote_id`, `order_id` and `cancelled_*` are blocked by `finance_payments_guard_update`. An explicit `order_id` from another team is refused (`finance_payments_link_order`).
- Cancel = soft: `cancelled_at`, `cancelled_by`, `cancel_reason`. Rows with `order_id` cannot be deleted (`finance_payments_guard_delete`) except by `undo_order_payment` (own payment, 30 s). Finances `listPayments` hides cancelled rows.
- Write only via security-definer RPCs `record_order_payment` / `cancel_order_payment` / `undo_order_payment` — gated by `is_order_invoice_issuer` + `is_team_member`. `list_order_payments` returns account name and payment-order № only to invoice issuers or `has_finance_access`; others get `null`.
- Internal GUC `tosho.payment_sync` marks writes coming from these functions so the guards let them through.

### Shipments ([scripts/shipments.sql](../scripts/shipments.sql), «Логістика»)

- `shipments` — one row = one trip/parcel; an order may have several, or none (`order_id` nullable, `on delete set null`, so monthly costs survive). `direction` client|contractor|supplier|sample|other, `carrier` nova_poshta|taxi|cargo|pickup|other, `status` to_send|in_transit|received|problem|cancelled. `cost` null = price unknown (≠ 0). Only `payer='company'` and non-cancelled rows count as our cost; month = `shipped_on` → `due_on` → `created_at`.
- `ttn_number` is unique per team among non-cancelled rows. The order's main waybill still lives in `orders.np_ttn_*`; `NovaPoshtaTtnDialog` mirrors it here (`recordOrderTtn` / `cancelOrderTtn`).
- `tracking_*` — last Nova Poshta answer, refreshed when `/logistics` is opened (at most every 30 min per row).
- RLS: read / insert / update = `is_team_member`; the order must belong to the same team, `created_by` must be the caller; `team_id`, `created_by`, `created_at` are not updatable (column grants). Delete = author or `tosho.can_manage_shipments` (finance access or logistics job roles). No anon.
- Not copied to `finance_expenses`: Finances (Витрати, Звіти, Маржа) sums these rows live, so do not enter the same trips there by hand.

### Order purchases ([scripts/order-purchases.sql](/Users/artem/Projects/tosho-crm/scripts/order-purchases.sql), REQ-56 c7, c9–c12; spec [order-economics-design](/Users/artem/Projects/tosho-crm/docs/superpowers/specs/2026-10-22-order-economics-design.md))

- `order_purchases` — one row = one supplier/contractor invoice under an order item (`order_item_id`, `on delete set null` → "на все замовлення") or the whole order (`order_id`, `on delete cascade`). `amount` is the invoice sum; `vat_mode` `with_vat` | `no_vat` (ФОП); `cost_with_vat` is **generated**: `with_vat` → `amount`, `no_vat` → `round(amount × 1.2, 2)`. Receipt fields (`received_on`, `received_qty`, `received_doc_kind` `waybill`|`act`, `received_doc_number`, `received_by`, `received_at`) are set by the warehouse.
- **Unpaid = lives only here.** `pay_order_purchase` inserts a `finance_expenses` row (category «Закупки під замовлення», `kind = 'variable'`, created per team on first use, re-activated if it was switched off; `legal_entity_id` = `orders.our_legal_entity_id`, falling back to the account's legal entity; `amount` = what was actually paid, ФОП without × 1.2; `vat_amount` = `round(paid / 6, 2)` for `with_vat`, `0` for ФОП; `notes` = `order number · description · supplier invoice №`, refreshed by `save_order_purchase` when a paid row's description or invoice № changes) and stores `expense_id` (unique, `on delete restrict`) + `paid_on` + `paid_amount` (the actual paid sum; may differ from `amount` — the tab shows «оплачено X з Y»; margins keep using `cost_with_vat`). `cancel_order_purchase_payment` (reason required, ≤ 200 chars) clears the link and `paid_amount` and deletes that expense.
- **Thread rows written by the DB:** `pay_order_purchase` and `cancel_order_purchase_payment` insert their own `public.activity_log` row in the same transaction (`action = 'order_purchase'`, `entity_type = 'orders'`, `entity_id` = order id, `href = /orders/production/<id>`, `metadata = {quote_id: orders.quote_id ?? order id, order_id}`, titles «Закупку оплачено» / «Скасовано оплату закупки: <reason>»; no sums, no supplier). The other purchase events (created, received, «закупок немає») are still logged by the client.
- Roles (all also require `public.is_team_member(team_id)`): **writer** = `is_order_invoice_issuer` (owner, seo, accountant, chief_accountant) — save / delete unpaid / pay / cancel payment; **amounts** = `has_finance_access` (writer + junior_accountant) — read with sums; **receiver** = `is_order_purchase_receiver` (writer + logistics, head_of_logistics, head_of_production, pm) — confirm receipt; **none-marker** = `is_order_purchase_none_marker` (accountant, chief_accountant only) — `orders.purchases_none_at/_by` («закупок немає»). Manager and others: nothing.
- Direct table access: RLS `select` = `is_team_member and has_finance_access`; no insert/update/delete policies, and `authenticated` holds only `SELECT` (TRUNCATE etc. revoked). All writes go through the RPCs `save_order_purchase`, `delete_order_purchase`, `pay_order_purchase`, `cancel_order_purchase_payment`, `confirm_order_purchase_receipt`, `set_order_purchases_none`.
- Reads: `list_order_purchases(order_id)` → jsonb array of table columns + `received_by_name`; for a receiver without amounts `amount`, `cost_with_vat`, `vat_mode`, `paid_on`, `paid_amount`, `expense_id` are `null`. `list_pending_purchase_receipts(team_id)` → `{ pending, none_orders }` over orders with `order_status not in ('completed','cancelled')`, no sums.
- A paid row: only `description`, `supplier_invoice_number`, `qty`, `unit` change; it cannot be deleted — neither by RPC nor by cascade from deleting the order (`order_purchases_guard_delete`). Saving rows on an order with «закупок немає» is refused; the marker is refused while rows exist.
- Guards (skip writes without `auth.uid()` and writes under GUC `tosho.purchase_sync`): `finance_expenses_purchase_guard` — an expense linked to a purchase cannot be deleted, and from Finances only `category_id`, `notes`, `account_id`, `file` may change (whitelist: the row minus these keys must stay equal, so the edit form re-sending unchanged values passes; `is_recurring`, `vat_amount`, `month_uah_overrides` etc. → 42501), and a new `account_id` must be an active UAH account of the team and of the expense's legal entity (same rule as paying; otherwise 22023); `orders_purchases_none_guard` — `purchases_none_*` are written only by `set_order_purchases_none`.
- **ВН gate** `orders_waybill_purchase_gate` (before update of `waybill_number`, `closing_document`): whenever a waybill number becomes effective — the first non-null `waybill_number` on an order with `coalesce(closing_document,'waybill') <> 'act'`, **or** `closing_document` switching from `act` to `waybill`/null while `waybill_number` is already set (closes the «act → type the number → back to waybill» bypass) — raises `P0001` «Внесіть закупки або позначку «закупок немає»» (no rows, no marker) or «Склад ще не підтвердив отримання: …» (rows with `received_on is null`; first 5 descriptions + «та ще N», mirrored by the client `waybillBlockers`). Orders whose waybill number is already effective are not touched (editing it passes).
- Role matrix + guard check (begin … rollback, real users per job role via `request.jwt.claims`): [scripts/checks/order-purchases-roles.sql](/Users/artem/Projects/tosho-crm/scripts/checks/order-purchases-roles.sql) — `-v apply=1` loads the schema file first for a pre-apply run.

Practical implication:
- production bugs often need cross-table and cross-entity analysis, not just `orders` inspection

## Team / HR Tables

- `team_member_profiles`
  - current team profile / HR state
  - tracked schema in [scripts/team-member-profiles.sql](/Users/artem/Projects/tosho-crm/scripts/team-member-profiles.sql)
  - stores:
    - names
    - avatar refs
    - availability
    - employment status
    - probation fields
    - manager linkage
    - module access metadata

- `team_member_manager_rates`
  - manager-rate and compensation-related logic

- `team_member_employment_events`
  - employment status event log

- `team_member_probation_events`
  - probation event log

- `team_absences`
  - журнал відсутностей: один рядок = одна людина × діапазон дат × тип
    (`vacation` / `day_off` / `sick_leave` / `other`)
  - tracked schema: [scripts/team-absences.sql](/Users/artem/Projects/tosho-crm/scripts/team-absences.sql)
    + [scripts/team-absences-quotas.sql](/Users/artem/Projects/tosho-crm/scripts/team-absences-quotas.sql)
  - `status` (`pending` / `approved` / `declined` / `cancelled`) — **джерело правди
    і для календаря, і для норм дизайнерів**. Норму й квоту ріжуть ЛИШЕ `approved`
    (`src/lib/designerPayroll.ts` фільтрує явно; знімеш фільтр — pending почне
    тихо зменшувати зарплатні нормо-дні)
  - RLS: читає будь-який учасник воркспейсу, пише owner/CEO
  - «хто зараз відсутній» на `/team` виводиться звідси, а не з
    `team_member_profiles.availability_status`

- `team_absence_quotas`
  - річні ліміти на людину в РОБОЧИХ днях; рядка може не бути — тоді діють
    дефолти 18 / 6 / 10 (`src/lib/teamAbsenceCalendar.ts`)
  - RLS: свій рядок бачить кожен, усі — лише owner/CEO; пише owner/CEO

- `team_absence_events`
  - слід рішень по відсутностях; пише лише service-role функція

- RPC `team_absence_balances(p_year int)`
  - `security definer`; повертає квоту/використано по трьох типах
  - **гейт приватності залишків**: не-owner/CEO отримує рівно один рядок — свій
  - «використано» = унікальні робочі дні approved-записів за рік, з урахуванням
    `ua_workday_exceptions`

- `payroll_entries`
  - відомість «Виплати команді»: один рядок = людина × місяць (`period` =
    1 число), ключ `(workspace_id, user_id, period)`
  - tracked schema: [scripts/payroll-entries.sql](/Users/artem/Projects/tosho-crm/scripts/payroll-entries.sql)
    → …-advance → …-advance-subtracts → …-penalty →
    [scripts/payroll-official-split.sql](/Users/artem/Projects/tosho-crm/scripts/payroll-official-split.sql) (поточна формула)
  - два контури грошей: **через банк** — `deduction_amount` (це «Офіційна ЗП»,
    назва історична), `official_advance_amount` + `official_advance_date` (АЗП),
    `official_tax_amount` (офіційні податки — ЛИШЕ облік); **на руки** —
    `base_amount`, `bonus_amount`, `penalty_amount`, `personal_order_amount`,
    `advance_amount` + `advance_date` (готівковий аванс)
  - обчислювані (generated always, у коді не писати): `total_amount` («До
    виплати» = ставка + бонус − штраф − особисте − офіц. ЗП − АЗП − аванс),
    `earned_amount` («Загальна ЗП» = ставка + бонус − штраф). Клієнтська копія
    формули — одна, `src/lib/payrollMath.ts`
  - перевірки: дата авансу (обох) лише з сумою > 0; штраф і нові утримання не
    від'ємні
  - RLS: owner / SEO (політики інлайн, `tosho.has_payroll_access`); статус
    виплати й каса живуть окремо в `finance_payout_meta` (той самий ключ
    `user_id + period`)

## Catalog / Product Configuration Tables

- `catalog_models`
  - core product model data for quotes and catalog UI
  - `metadata` is a jsonb bag: `sku`, `supplierUrl`, `avantprintUrl`,
    `configuratorPreset`, `specPreset`, `imageAsset {bucket, path}`, `source`,
    `brand`, `description`, `specs`, `sizes`. **Never select it whole from a list
    screen** — pull the scalars with `metadata->>key` arrows
    (`CATALOG_MODEL_SCALAR_COLUMNS` in `src/lib/catalogVariantRows.ts`). The quote
    window used to take the blob and paid 1041 kB per open (REQ-178#p9).
  - `metadata.variants` is **gone** — colours live in `catalog_variants` (below).
    The generated column `search_skus` and `tosho.catalog_model_search_skus()` are
    gone with it; article search now goes to two trigram indexes:
    `catalog_models_sku_trgm` on `(metadata->>'sku')` for the model's own article
    and `catalog_variants_sku_trgm` for colour codes. Both are needed — of 71
    models with an article, 15 have no variants at all.
    ([scripts/catalog-drop-search-skus.sql](/Users/artem/Projects/tosho-crm/scripts/catalog-drop-search-skus.sql))

- `catalog_variants`
  - one row per colour of a model: `sku`, `image_bucket` + `image_path`,
    `is_active`, `sort_order`. **Source of truth** since REQ-178#p9; the app writes
    rows through `persistCatalogVariants()` and never through `metadata`.
  - image URLs are **derived** from `bucket` + `path` (`src/lib/catalogAssetUrl.ts`),
    never stored — storing all four URLs cost 563 kB of the old blob.
  - `quote_items.catalog_variant_id` references it `on delete set null`, so
    deleting a row silently erases which colour a quote sold. That is why writes
    upsert first and only then remove what is genuinely absent.
  - `tosho.sync_catalog_variants()` still mirrors `metadata.variants` → rows, but
    **only when the `variants` key is present**, as a bridge for code deployed
    before the flip. Drop it once the new code has settled.
    ([scripts/catalog-variants-table.sql](/Users/artem/Projects/tosho-crm/scripts/catalog-variants-table.sql),
    [scripts/catalog-variants-source-of-truth.sql](/Users/artem/Projects/tosho-crm/scripts/catalog-variants-source-of-truth.sql))

- `catalog_types`
- `catalog_methods`
  - "this method is available for this kind"; the name mirrors `method_directory`
    (see Trigger-Filled Columns below). Written by the Catalog page and, since
    REQ-292, by the quote imprint strip («Інші методи…» in the new-quote wizard
    and the quote item card): it only **attaches an existing directory entry** to
    the kind (`directory_id` given, 23505 → reuse the existing row) and never
    creates a new method name — names are added in the Catalog only.
- `catalog_model_methods`
- `catalog_price_tiers`
- `catalog_print_positions`
- `catalog_kinds`

These tables together power the product catalog and quote item configuration.

- `supplier_products`
  - the supplier pool: one row per colour/size offer of a supplier, keyed by
    `(supplier_slug, external_key)`; loaded by `scripts/load-supplier-feed.mjs`
    (GitHub Actions `supplier-feeds`, twice daily at 10:00 and 17:00 Kyiv;
    Bergamo crawled weekly).
    `attrs` carries per-source extras (`color`, `sizes`, `sitePrice`, `methods`,
    `printPlaces`, Avanprint `description` — 9.5 MB in total, never select it whole).
  - the app reads it only through RPCs, all `security invoker` under the
    uncorrelated RLS policy described above:
    `tosho.search_supplier_pool(p_terms, p_per_supplier)` (quote wizard and the
    `/integrations/suppliers` search; the list of visible sources lives in the function body),
    `tosho.supplier_pool_summary()` (reads the stored `supplier_pool_stats`, see below),
    `tosho.list_supplier_products(p_slug, p_terms, p_category, p_limit, p_offset)`
    (pages by distinct `name`, so one product's colours never split across pages;
    its CTE keeps only `id`+`name` on purpose — materialising `attrs` cost 1–3 s),
    `tosho.supplier_pool_categories(p_slug)`.
    ([scripts/catalog-supplier-products.sql](/Users/artem/Projects/tosho-crm/scripts/catalog-supplier-products.sql),
    [scripts/supplier-pool-search.sql](/Users/artem/Projects/tosho-crm/scripts/supplier-pool-search.sql),
    [scripts/supplier-pool-page.sql](/Users/artem/Projects/tosho-crm/scripts/supplier-pool-page.sql))
- `site_listing_items`, `site_listing_batches`, `site_listing_announcements`, `site_listing_settings`
  - REQ-311, new supplier models → avanprint.ua (spec
    `docs/superpowers/specs/2026-10-01-site-autolisting-design.md`). The queue itself
    is NOT stored: `tosho.site_listing_candidates(p_supplier)` computes it from the pool
    (a model = supplier `name`; "new" = none of its normalised articles is on an active
    `avanprint.ua` row), so a model leaves the queue by itself once the shop enables it.
  - `site_listing_items` holds a decision only for models someone touched, bound by an
    articles snapshot (`articles && …`, GIN), plus the draft (`draft` jsonb,
    `draft_status` none/pending/running/ready/failed) written by
    `netlify/functions/site-listing-draft-background.ts` with the user's token; the
    function claims `pending → running` before paying for the model.
    `site_listing_batches` = built import files (`file_path` in the private bucket
    `site-listing-exports`, path `teams/<team_id>/site-listing/…`).
  - RLS on both, all four actions: `tosho.has_site_listing_access(team_id)` — team member,
    not blocked, owner or job_role `seo`/`it_specialist`; mirrored by
    `hasSiteListingAccess` in `src/lib/moduleAccess.ts`. Storage policies resolve the team
    from the path via `tosho.site_listing_path_team(name)`.
  - RPCs (`security invoker`): `site_listing_decide(...)` (take/skip/null, advisory lock per
    supplier), `site_listing_commit_batch(...)` (all-or-nothing), `site_listing_site_categories()`,
    `site_listing_draft_context(p_item_id)` (one call: model rows, brand colour pairs,
    category votes, 3–5 style examples, site categories).
  - `site_listing_candidates` also returns `awaited_qty` / `awaited_at` (sum / earliest of
    `attrs.awaited` / `attrs.awaitedAt` — Totobi `<wait>` / `<date_delivery>`): an awaited
    novelty comes without a price, and the queue says «очікується 15.11» instead of «немає ціни».
  - `site_listing_announcements` (`supplier_slug, model_name` PK, `articles`, `takeable`,
    `announced_at`) — memory of `netlify/functions/site-listing-reminders.ts`: which model was
    announced and in which state (new without a price / takeable). RLS on, no policies, grants
    only to `service_role`. Seeded with the whole queue on first apply (only when empty), so the
    backlog never becomes a notification; the function refuses to run on an empty table.
  - `site_listing_settings` (`team_id` PK, `notify_user_ids uuid[]`, `updated_by`/`updated_at`
    stamped by trigger) — who gets the new-models notification, picked in the «На сайт» block
    header (REQ-311#p18). No row = owner only (`src/lib/siteListing/recipients.ts`), empty array =
    nobody. Anyone in the team can be picked, not only the block's circle (owner's call,
    09.10.2026). RLS select/insert/update `has_site_listing_access(team_id)`, no delete; the
    function reads it with the service key and intersects it with team membership + `isDeliverable`.
  - Reads go through the covering index `supplier_products_listing_idx`
    (`(supplier_slug, article) include (name, is_active, team_id, vendor, category)`):
    pool rows are wide (~1.5 kB, the shop description lives in `attrs`), and the first,
    cold call of the queue took 8.3 s on 07.10.2026 — over the 8 s ceiling of the app
    role, i.e. a 500. Wide rows are read only for new models / matched pairs; the full
    list of site categories is computed only when no category votes exist.
  - ⚠️ Re-applying the file recreates the storage policies, which takes an exclusive lock on
    `storage.objects` for the whole transaction — never test it inside a long-lived
    transaction on prod (a hung probe held it ~1 min on 07.10.2026); use `lock_timeout`.
    ([scripts/site-listing.sql](/Users/artem/Projects/tosho-crm/scripts/site-listing.sql))

## Sample Stock / Warehouse Samples

- `sample_stock_items`
  - operational stock rows for sample/promotional goods
  - key fields include `team_id`, `name`, `visual_ref`, `sku`, `category`, `color`, `specifications`, `quantity_on_hand`, `reserved_quantity`, `unit_price`, `location`, `comments`, and `is_archived`

- `sample_stock_movements`
  - append-only movement log for stock changes
  - movement types are `incoming`, `outgoing`, `reserve`, `release`, and `adjustment`
  - stores previous/next on-hand and reserved quantities for auditability

Practical implication:
- sample stock is separate from catalog configuration; do not use catalog model tables for warehouse sample balances.

## Instagram Requests

Defined in [scripts/instagram-requests-schema.sql](/Users/artem/Projects/tosho-crm/scripts/instagram-requests-schema.sql). Code: `netlify/functions/instagram-requests.ts`, `src/features/instagramRequests/`.

- `instagram_settings` — one row per team: timer minutes, working hours, auto-reply text, who reviews the "other" tab, the round cursor and who is excluded from it
- `instagram_requests` — a conversation with its assignee, status and deadlines. `kind = 'other'` is a conversation not from an ad
- `instagram_messages` — messages of a request
- `instagram_request_events` — history of a request
- `instagram_requests.channel` — `instagram` (default) or `website`: where the request came from (form on tosho.agency)
- `instagram_requests.email` — customer email from the website form; null for Instagram
- `instagram_settings.website_alerted_at` — when the team was last alerted about website requests

Practical implication:
- the browser only reads: `authenticated` has `select`, every write goes through the `instagram-requests` function under service role, so handover, timer and first reply settle in one place
- read access is `tosho.can_read_instagram_requests(team_id, kind)`. `kind = 'other'` is hidden from managers at the database level, not only in the UI
- `reminder_due_at` and `handover_due_at` are computed by the app when a request is assigned, so the timer is a plain query with no working-hours logic in SQL

## Customer-Facing Links (online approval)

- `tosho.customer_approvals` — посилання онлайн-погодження `tosho.pro/a/<code>` (12 символів)
  - знімок того, що бачить замовник: `content.offer` (позиції й тиражі з КП), `files` (лише `attachments/teams/<team_id>/…`), `quote_id` і/або `design_task_id`
  - `status`: `pending` → `approved` | `changes`; нове посилання на ту саму пару прорахунок/задача ставить старим `revoked`; строк — 45 днів (`expires_at`)
  - RLS: читання членам команди (`public.is_team_member`); `anon` прав не має, запис лише service role з `netlify/functions/customer-approval.ts`
- `tosho.customer_approval_events` — аудит: `sent`, `opened`, `approved`, `changes` (хто, коли, коментар, позначки на макеті, обраний тираж, що саме бачив `seen`, результат `outcome`)
- `tosho.customer_approval_decide(...)` — security definer, лише service role: атомарно фіксує рішення, ставить `quote_item_runs.is_approved` за вибором замовника, переводить прорахунок у `approved` через `tosho.set_quote_status` (гейт нульової собівартості діє) і патчить метадані дизайн-задачі, якщо її статус не змінився
- [scripts/customer-approvals.sql](../scripts/customer-approvals.sql); дизайн — [docs/CUSTOMER_APPROVAL_DESIGN.md](CUSTOMER_APPROVAL_DESIGN.md)

## Notifications, Activity, And Runtime

- `saved_list_views`
  - per-user saved filter sets (quotes page)
  - RLS `user_id = auth.uid()`; select/insert/delete only, no update
  - [scripts/saved-list-views.sql](../scripts/saved-list-views.sql)

- `notifications`
  - in-app notification rows

- `activity_log`
  - very high-value table
  - used for:
    - general operational timeline
    - design task model
    - some workflow-derived reads
    - observability metrics

- `activity_read_state`
  - notification/activity read state

- `push_subscriptions`
  - `public` schema table
  - browser push endpoints
  - tracked schema in [scripts/push-subscriptions.sql](/Users/artem/Projects/tosho-crm/scripts/push-subscriptions.sql)

- `runtime_errors`
  - runtime error sink written by frontend logging

- `web_vitals`
  - швидкість CRM у реальних працівників: LCP / INP / CLS / FCP / TTFB, поверхня з реєстру `pageSurfaces`, пристрій, мережа, селектор повільного елемента
  - пише кожен учасник лише від себе (`src/lib/webVitals.ts`), читає лише адмін; зведення p75 — `tosho.web_vitals_summary(p_days)`; ретенція 90 днів (pg_cron `web-vitals-retention`)
  - tracked schema in [scripts/web-vitals.sql](../scripts/web-vitals.sql)

- `support_requests`
  - ToSho AI ticket/thread header rows
  - stores mode, status, priority, domain, route context, assignee, and AI confidence

- `support_messages`
  - threaded user / assistant / human messages under a ToSho AI request

- `support_feedback`
  - per-message feedback loop for `helpful` / `not_helpful`

- `support_knowledge_items`
  - curated workspace knowledge base used by ToSho AI
  - stores title, summary, body, tags, keywords, and source attribution

- `_healthcheck`
  - lightweight health probe table/view used by frontend helper

## Observability And Backup Tables

- `admin_observability_snapshots`
  - snapshot table for storage/database/admin metrics
  - tracked schema in [scripts/admin-observability.sql](/Users/artem/Projects/tosho-crm/scripts/admin-observability.sql)

- `backup_runs`
  - storage backup execution history used in admin observability

- `stack_versions`
  - what npm knows about each dependency: `latest_version`, `latest_seen_at`
    (when *we* first saw that version, not its publish date) and `advisories`
  - `advisories` are only valid for `advisories_version` — the installed version
    they were fetched for; a mismatch means the check is stale and the page must
    not show them (see [scripts/stack-advisories-version.sql](/Users/artem/Projects/tosho-crm/scripts/stack-advisories-version.sql))
  - written daily by `netlify/functions/stack-versions.ts` (pg_cron job
    `stack-versions`), read by Dev → Стек and by the nightly system digest
  - installed versions are NOT here — they live in the committed snapshot
    `src/data/stackSnapshot.generated.ts`
  - RLS: owner/CEO only, via `tosho.can_read_all_feature_adoption()`
  - tracked schema in [scripts/stack-schema.sql](/Users/artem/Projects/tosho-crm/scripts/stack-schema.sql)

## Trigger-Filled Columns (types gotcha)

Some `NOT NULL` columns are never passed by application code — a `BEFORE INSERT`
trigger fills them. The type generator cannot see triggers, so such a column
would be generated as **required** in `Insert` and break `tsc` on working code.

The fact lives on the column itself: its `COMMENT` carries the marker
`[fills-by-trigger]`, and [scripts/gen-db-types.mjs](/Users/artem/Projects/tosho-crm/scripts/gen-db-types.mjs)
makes those columns optional on insert while keeping them non-null on read. The
generator refuses the marker if the table has no `BEFORE INSERT` trigger at all.

**Свіжість словника стереже `npm run check` (крок «типи бази»,
[scripts/db-types-sync.mjs](/Users/artem/Projects/tosho-crm/scripts/db-types-sync.mjs)).**
Він читає каталог живої бази тим самим шляхом, що й інші перевірки (psql або
REST `claude_read`, тож працює й з хмарної сесії), і падає, якщо в базі є
таблиця чи колонка, якої немає у `database.types.ts`. `npm run db:types`
дописує відсутнє у форматі postgres-meta і прибирає таблиці, яких у базі вже
немає; повну регенерацію як і раніше робить `gen-db-types.mjs`. Маркер
`[fills-by-trigger]` він теж поважає.

- `catalog_methods.directory_id` — bound by `catalog_methods_bind_directory`,
  which finds or creates the `tosho.method_directory` row by normalized name
  ([scripts/catalog-methods-trigger-comment.sql](/Users/artem/Projects/tosho-crm/scripts/catalog-methods-trigger-comment.sql))

## Important Stored Functions And Helpers Seen In Code

- `tosho.my_workspace_id()`
- `tosho.current_workspace_id()`
  - workspace resolution candidates

- `tosho.capture_admin_observability_snapshot(p_team_id uuid)`
  - observability capture function

- `tosho.get_admin_attachment_audit(p_workspace_id uuid)`
  - attachment audit/reporting function

- `tosho.claude_read(q text)` → `jsonb`
  - read-only SQL for Claude cloud sessions (`npm run db:read`). STABLE + SECURITY
    DEFINER **owned by `tosho_claude_ro`** (NOLOGIN, SELECT-only, BYPASSRLS or a
    per-table `tosho_claude_ro_read` policy), so the query runs with that role's
    rights, not postgres'. Gate: sha256 of header `x-claude-ro-token`; refuses
    outside a read-only transaction; wraps `q` as a subquery, ≤ 2000 rows, 20 s.
    Executable by `anon` only (the token is the gate)
  - `tosho.claude_ro_sync_grants()` rebuilds the role's grants (nightly cron
    `claude-ro-sync-grants`): everything in `tosho`/`public` except payroll/pay
    tables, `finance_accounts/expenses*/taxes/payout_meta`, secret tables and
    secret-looking columns; views only when every base relation is fully open.
    A new payroll/secret table with an unusual name → add it to `v_deny`
    ([scripts/claude-readonly-access.sql](/Users/artem/Projects/tosho-crm/scripts/claude-readonly-access.sql))

- `tosho.claude_add_legal_entity(p_team_id uuid, p jsonb)` → `uuid`
  - the ONLY write Claude has: insert one `finance_legal_entities` row (whitelisted
    keys; no update/delete, no `vchasno_company_key`), so ФОП requisites never land
    in the public repo. Same token gate as `claude_read`; duplicate name in the
    team → 23505; logs to `audit_log` (`actor_name = 'Claude'`, name only).
    Caller: `npm run db:add-legal-entity` (JSON on stdin)
    ([scripts/claude-write-legal-entity.sql](/Users/artem/Projects/tosho-crm/scripts/claude-write-legal-entity.sql))

- `tosho.get_stack_platform()`
  - Postgres version, `tosho` table/function counts, active cron count, database
    and storage size for the Dev → Стек footnote; SECURITY DEFINER because the
    numbers live in system catalogs, gated by the owner/CEO predicate inside

- `tosho.supplier_pool_summary()`, `tosho.list_supplier_products(...)`, `tosho.supplier_pool_categories(p_slug)`
  - read-only RPCs behind `/integrations/suppliers`; SECURITY INVOKER on purpose — the pool's
    RLS already answers "which team", so there is nothing to elevate
  - `supplier_pool_summary()` no longer aggregates: it selects ten rows from
    `tosho.supplier_pool_stats`, keyed `(team_id, supplier_slug)` and carrying the same
    counters. Aggregating live read 49 474 wide rows (`width=207`, JSONB `attrs`/`images`)
    in 5.3–6.9 s against the 8 s `authenticated` timeout, so the call returned 500 at random
    (measured 16.09.2026). Rewriting the query could not help — the cost is reading the table,
    not the plan. The stats table mirrors the pool's RLS and is refreshed by
    `tosho.refresh_supplier_pool_stats(p_slug)`.

- `tosho.refresh_supplier_pool_stats(p_slug default null)`
  - recomputes `supplier_pool_stats` for one source (or all when null) and returns the row
    count. SECURITY DEFINER so it covers every team, and deliberately **not** granted to
    `authenticated`: it is a full pool scan, and a button that triggers it would be a DoS lever.
    `scripts/load-supplier-feed.mjs` calls it inside the same transaction as the load, so the
    numbers can never drift from the rows they describe

- `public.assert_quote_lock_from_quote_id()`
  - quote lock helper: refuses a write with `Quote is locked by another user` while another
    user holds `entity_locks` for the quote. Wired as `trg_quote_lock_*` BEFORE triggers on
    `quote_items`, `quote_item_runs`, `quote_status_history` (insert/update/delete), and on
    `quotes` (via `assert_quote_lock_from_id()`) and `quote_attachments` — **update/delete only**.
  - **Not** on `quote_comments` since 02.10.2026 (`scripts/quote-discussion-ignores-lock.sql`):
    the discussion stays writable while a colleague edits the quote — a message overwrites
    nothing, and blocking it cut people off exactly when they needed to talk. Adding a file is
    allowed for the same reason (chat attachments land in `quote_attachments`); changing or
    deleting one is still locked.
  - Handover timing lives in the client (`src/hooks/useEntityLock.ts`): the holder gives the
    lock up after 5 min idle, or after 1 min idle once someone pressed «Попросити звільнити».

- `next_design_task_number(...)`
  - RPC used by design task number generation

## Storage Layer

- Buckets currently visible in code/docs:
  - `attachments`
  - `avatars`
  - `public-assets`
    - `public/brand/fonts/` — brand font Mariupol (Regular, Bold) for the commercial offer PDF/HTML. Uploaded by hand and deliberately not in git: the font EULA forbids redistributing the files and the repo is public (see `src/lib/brandFonts.ts`).

- Internal storage tables referenced in docs/SQL tooling:
  - `storage.buckets`
  - `storage.objects`

## Relationship Heuristics

- `quotes.id` is a major join point for:
  - `quote_items`
  - `quote_item_runs`
  - `quote_attachments`
  - `quote_comments`
  - `quote_status_history`
  - `quote_sets`
  - design-task activity via `activity_log.entity_id` or `metadata.quote_id`

- `customers.id` feeds quotes, customers screens, customer quick views, and derived orders
- `leads.id` feeds lead views and can be matched back from quote/customer-like names in derived workflows
- `team_member_profiles.user_id + workspace_id` is the core team-profile identity
- `notifications.user_id` and `push_subscriptions.user_id` form the notification delivery chain

## Common Mistaken Assumptions To Avoid

- Do not assume design tasks live in a dedicated `design_tasks` table.
- Do not assume production UI is a thin wrapper around `tosho.orders`.
- Do not assume `public` is the primary app schema.
- Do not assume old docs describe every live table or metadata contract correctly.

## When Codex Should Start Here

- schema/table choice
- permissions, workspace boundaries, or RLS assumptions
- design-task or order cross-entity behavior
- notifications, observability, attachment storage, or runtime logging
