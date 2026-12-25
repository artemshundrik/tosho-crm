-- ТЕСТОВІ ДАНІ для локальної копії ToSho CRM. Усе вигадане.
--
-- Supabase CLI ганяє цей файл після міграцій при `supabase start` і
-- `supabase db reset`. Бойової бази він не бачить і бачити не може: локальний
-- стек — це окремий Postgres у Docker на цій машині.
--
-- Ідентифікатори сталі, щоб на них могли спиратись сценарії Playwright.
-- Пароль у всіх трьох — `tosho-local-e2e`: база живе лише на машині, що її
-- підняла, тож секретом він не є.
--
--   e2e-owner@tosho.test     Тест Власник     власник воркспейсу (бачить усе)
--   e2e-manager@tosho.test   Марта Менеджерка менеджерка з продажу
--   e2e-designer@tosho.test  Дмитро Дизайнер  дизайнер
--
-- Команда і воркспейс мають ОДИН id. У проді вони різні сутності, але
-- застосунок, не знайшовши team_members, підставляє workspace_id замість
-- team_id (AuthProvider.tsx) — однаковий id прибирає цілий клас «а чому
-- порожньо» з тестових прогонів.

begin;

-- ── Люди ────────────────────────────────────────────────────────────────────

insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, email_change, email_change_token_new, recovery_token
)
select
  '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
  extensions.crypt('tosho-local-e2e', extensions.gen_salt('bf')), now(),
  '{"provider":"email","providers":["email"]}'::jsonb,
  jsonb_build_object('full_name', u.full_name), now(), now(),
  '', '', '', ''
from (values
  ('e2e00000-0000-4000-b000-000000000001'::uuid, 'e2e-owner@tosho.test', 'Тест Власник'),
  ('e2e00000-0000-4000-b000-000000000002'::uuid, 'e2e-manager@tosho.test', 'Марта Менеджерка'),
  ('e2e00000-0000-4000-b000-000000000003'::uuid, 'e2e-designer@tosho.test', 'Дмитро Дизайнер')
) as u(id, email, full_name);

insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
select u.id::text, u.id,
  jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true),
  'email', now(), now(), now()
from auth.users u
where u.email like 'e2e-%@tosho.test';

-- ── Команда і воркспейс ─────────────────────────────────────────────────────

insert into public.teams (id, club_id, name, season)
values ('e2e00000-0000-4000-a000-000000000001', 'e2e00000-0000-4000-a000-000000000001', 'ToSho Тест', '2026');

insert into tosho.workspaces (id, name, created_by)
values ('e2e00000-0000-4000-a000-000000000001', 'ToSho Тест', 'e2e00000-0000-4000-b000-000000000001');

insert into public.team_members (team_id, user_id, role, access_role, job_role)
values
  ('e2e00000-0000-4000-a000-000000000001', 'e2e00000-0000-4000-b000-000000000001', 'super_admin', 'owner', null),
  ('e2e00000-0000-4000-a000-000000000001', 'e2e00000-0000-4000-b000-000000000002', 'manager', null, 'sales_manager'),
  ('e2e00000-0000-4000-a000-000000000001', 'e2e00000-0000-4000-b000-000000000003', 'viewer', null, 'designer');

insert into tosho.memberships (workspace_id, user_id, role, job_role, created_by)
values
  ('e2e00000-0000-4000-a000-000000000001', 'e2e00000-0000-4000-b000-000000000001', 'owner', null, 'e2e00000-0000-4000-b000-000000000001'),
  ('e2e00000-0000-4000-a000-000000000001', 'e2e00000-0000-4000-b000-000000000002', 'member', 'sales_manager', 'e2e00000-0000-4000-b000-000000000001'),
  ('e2e00000-0000-4000-a000-000000000001', 'e2e00000-0000-4000-b000-000000000003', 'member', 'designer', 'e2e00000-0000-4000-b000-000000000001')
-- Власника тригер на workspaces уже вписав сам — лише вирівнюємо поля.
on conflict (workspace_id, user_id) do update set role = excluded.role, job_role = excluded.job_role;

insert into tosho.user_profiles (user_id, email, full_name)
select id, email, raw_user_meta_data->>'full_name' from auth.users where email like 'e2e-%@tosho.test'
-- Порожні профілі вже створив тригер на memberships — дописуємо імена.
on conflict (user_id) do update set email = excluded.email, full_name = excluded.full_name;

insert into tosho.team_member_profiles (workspace_id, user_id, first_name, last_name, full_name, employment_status, start_date)
values
  ('e2e00000-0000-4000-a000-000000000001', 'e2e00000-0000-4000-b000-000000000001', 'Тест', 'Власник', 'Тест Власник', 'active', '2025-01-01'),
  ('e2e00000-0000-4000-a000-000000000001', 'e2e00000-0000-4000-b000-000000000002', 'Марта', 'Менеджерка', 'Марта Менеджерка', 'active', '2025-03-01'),
  ('e2e00000-0000-4000-a000-000000000001', 'e2e00000-0000-4000-b000-000000000003', 'Дмитро', 'Дизайнер', 'Дмитро Дизайнер', 'active', '2025-05-01');

-- ── Замовники й ліди ────────────────────────────────────────────────────────

insert into tosho.customers (id, team_id, customer_type, name, legal_name, contact_name, phone, email, manager, manager_user_id, source)
values
  ('e2e00000-0000-4000-c000-000000000001', 'e2e00000-0000-4000-a000-000000000001', 'company', 'Кавʼярня «Зерно»', 'ТОВ «Зерно і Ко»', 'Олена Кава', '+380501112233', 'olena@zerno.test', 'Марта Менеджерка', 'e2e00000-0000-4000-b000-000000000002', 'Сайт'),
  ('e2e00000-0000-4000-c000-000000000002', 'e2e00000-0000-4000-a000-000000000001', 'company', 'IT-школа «Код»', 'ТОВ «Код Освіта»', 'Ігор Програміст', '+380672223344', 'igor@kod.test', 'Марта Менеджерка', 'e2e00000-0000-4000-b000-000000000002', 'Рекомендація'),
  ('e2e00000-0000-4000-c000-000000000003', 'e2e00000-0000-4000-a000-000000000001', 'individual', 'Фестиваль «Літо»', null, 'Ганна Подія', '+380633334455', 'hanna@lito.test', 'Тест Власник', 'e2e00000-0000-4000-b000-000000000001', 'Instagram');

insert into tosho.leads (id, team_id, company_name, first_name, last_name, email, phone_numbers, source, manager, manager_user_id)
values
  ('e2e00000-0000-4000-c000-000000000101', 'e2e00000-0000-4000-a000-000000000001', 'Спортклуб «Старт»', 'Віктор', 'Тренер', 'viktor@start.test', array['+380934445566'], 'Сайт', 'Марта Менеджерка', 'e2e00000-0000-4000-b000-000000000002');

-- ── Методи нанесення і каталог ──────────────────────────────────────────────

insert into tosho.method_directory (id, team_id, name)
values
  ('e2e00000-0000-4000-d000-000000000001', 'e2e00000-0000-4000-a000-000000000001', 'Шовкодрук'),
  ('e2e00000-0000-4000-d000-000000000002', 'e2e00000-0000-4000-a000-000000000001', 'DTF'),
  ('e2e00000-0000-4000-d000-000000000003', 'e2e00000-0000-4000-a000-000000000001', 'Вишивка'),
  ('e2e00000-0000-4000-d000-000000000004', 'e2e00000-0000-4000-a000-000000000001', 'Тамподрук'),
  ('e2e00000-0000-4000-d000-000000000005', 'e2e00000-0000-4000-a000-000000000001', 'УФ-друк');

insert into tosho.catalog_types (id, team_id, name, sort_order, quote_type)
values
  ('e2e00000-0000-4000-e000-000000000001', 'e2e00000-0000-4000-a000-000000000001', 'Одяг', 1, 'merch'),
  ('e2e00000-0000-4000-e000-000000000002', 'e2e00000-0000-4000-a000-000000000001', 'Посуд', 2, 'merch');

insert into tosho.catalog_kinds (id, team_id, type_id, name, sort_order)
values
  ('e2e00000-0000-4000-e100-000000000001', 'e2e00000-0000-4000-a000-000000000001', 'e2e00000-0000-4000-e000-000000000001', 'Футболки', 1),
  ('e2e00000-0000-4000-e100-000000000002', 'e2e00000-0000-4000-a000-000000000001', 'e2e00000-0000-4000-e000-000000000001', 'Худі', 2),
  ('e2e00000-0000-4000-e100-000000000003', 'e2e00000-0000-4000-a000-000000000001', 'e2e00000-0000-4000-e000-000000000002', 'Чашки', 1);

insert into tosho.catalog_models (id, team_id, kind_id, name, price)
values
  ('e2e00000-0000-4000-e200-000000000001', 'e2e00000-0000-4000-a000-000000000001', 'e2e00000-0000-4000-e100-000000000001', 'Футболка базова 160 г', 180),
  ('e2e00000-0000-4000-e200-000000000002', 'e2e00000-0000-4000-a000-000000000001', 'e2e00000-0000-4000-e100-000000000002', 'Худі з начосом', 650),
  ('e2e00000-0000-4000-e200-000000000003', 'e2e00000-0000-4000-a000-000000000001', 'e2e00000-0000-4000-e100-000000000003', 'Чашка керамічна 330 мл', 95);

insert into tosho.catalog_methods (id, team_id, kind_id, name, price, directory_id)
values
  ('e2e00000-0000-4000-e300-000000000001', 'e2e00000-0000-4000-a000-000000000001', 'e2e00000-0000-4000-e100-000000000001', 'Шовкодрук', 40, 'e2e00000-0000-4000-d000-000000000001'),
  ('e2e00000-0000-4000-e300-000000000002', 'e2e00000-0000-4000-a000-000000000001', 'e2e00000-0000-4000-e100-000000000001', 'DTF', 60, 'e2e00000-0000-4000-d000-000000000002'),
  ('e2e00000-0000-4000-e300-000000000003', 'e2e00000-0000-4000-a000-000000000001', 'e2e00000-0000-4000-e100-000000000002', 'Вишивка', 120, 'e2e00000-0000-4000-d000-000000000003'),
  ('e2e00000-0000-4000-e300-000000000004', 'e2e00000-0000-4000-a000-000000000001', 'e2e00000-0000-4000-e100-000000000003', 'УФ-друк', 35, 'e2e00000-0000-4000-d000-000000000005');

insert into tosho.catalog_model_methods (model_id, method_id)
values
  ('e2e00000-0000-4000-e200-000000000001', 'e2e00000-0000-4000-e300-000000000001'),
  ('e2e00000-0000-4000-e200-000000000001', 'e2e00000-0000-4000-e300-000000000002'),
  ('e2e00000-0000-4000-e200-000000000002', 'e2e00000-0000-4000-e300-000000000003'),
  ('e2e00000-0000-4000-e200-000000000003', 'e2e00000-0000-4000-e300-000000000004');

-- ── Прорахунки ──────────────────────────────────────────────────────────────
-- Відповідальний за всіма — тестовий власник: дошка за замовчуванням
-- показує прорахунки того, хто зайшов.

-- Тригери перерахунку сум питають is_team_member(auth.uid()), тож далі
-- пишемо «від імені» менеджерки — як це робив би застосунок.
select set_config('request.jwt.claims', '{"sub":"e2e00000-0000-4000-b000-000000000002","role":"authenticated"}', true);
select set_config('request.jwt.claim.sub', 'e2e00000-0000-4000-b000-000000000002', true);

insert into tosho.quotes (id, team_id, customer_id, customer_name, number, status, title, quote_type, created_by, assigned_to, deadline_at)
values
  ('e2e00000-0000-4000-f000-000000000001', 'e2e00000-0000-4000-a000-000000000001', 'e2e00000-0000-4000-c000-000000000001', 'Кавʼярня «Зерно»', 'TS-1226-0001', 'estimating', 'Футболки для баристи', 'merch', 'e2e00000-0000-4000-b000-000000000002', 'e2e00000-0000-4000-b000-000000000001', now() + interval '3 days'),
  ('e2e00000-0000-4000-f000-000000000002', 'e2e00000-0000-4000-a000-000000000001', 'e2e00000-0000-4000-c000-000000000002', 'IT-школа «Код»', 'TS-1226-0002', 'estimated', 'Худі для випускників', 'merch', 'e2e00000-0000-4000-b000-000000000002', 'e2e00000-0000-4000-b000-000000000001', now() + interval '5 days'),
  ('e2e00000-0000-4000-f000-000000000003', 'e2e00000-0000-4000-a000-000000000001', 'e2e00000-0000-4000-c000-000000000003', 'Фестиваль «Літо»', 'TS-1226-0003', 'awaiting_approval', 'Чашки для фестивалю', 'merch', 'e2e00000-0000-4000-b000-000000000001', 'e2e00000-0000-4000-b000-000000000001', now() + interval '7 days');

insert into tosho.quote_counters (team_id, counter)
values ('e2e00000-0000-4000-a000-000000000001', 3)
on conflict (team_id) do update set counter = excluded.counter;

insert into tosho.quote_items (team_id, quote_id, position, name, qty, unit, unit_price, catalog_type_id, catalog_kind_id, catalog_model_id)
values
  ('e2e00000-0000-4000-a000-000000000001', 'e2e00000-0000-4000-f000-000000000001', 1, 'Футболка базова 160 г', 50, 'шт', 220, 'e2e00000-0000-4000-e000-000000000001', 'e2e00000-0000-4000-e100-000000000001', 'e2e00000-0000-4000-e200-000000000001'),
  ('e2e00000-0000-4000-a000-000000000001', 'e2e00000-0000-4000-f000-000000000002', 1, 'Худі з начосом', 30, 'шт', 770, 'e2e00000-0000-4000-e000-000000000001', 'e2e00000-0000-4000-e100-000000000002', 'e2e00000-0000-4000-e200-000000000002'),
  ('e2e00000-0000-4000-a000-000000000001', 'e2e00000-0000-4000-f000-000000000003', 1, 'Чашка керамічна 330 мл', 200, 'шт', 130, 'e2e00000-0000-4000-e000-000000000002', 'e2e00000-0000-4000-e100-000000000003', 'e2e00000-0000-4000-e200-000000000003');

-- ── Дизайн-задачі (живуть у activity_log з action = 'design_task') ─────────

insert into public.activity_log (team_id, user_id, actor_name, action, entity_type, entity_id, title, metadata)
select 'e2e00000-0000-4000-a000-000000000001', t.user_id, t.actor, 'design_task', 'design_task', t.entity_id, t.title,
  jsonb_build_object(
    -- Той самий набір полів, що пише вікно «Нова дизайн-задача» (DesignPage.tsx):
    -- дошка фільтрує за менеджером і виконавцем, і задача без них там не видна.
    'source', 'design_task_created_manual', 'task_kind', t.kind, 'task_owner_role', 'manager',
    'created_by_user_id', t.user_id, 'status', t.status, 'design_task_number', t.number,
    'quote_id', t.quote_id,
    'assignee_user_id', 'e2e00000-0000-4000-b000-000000000003', 'assignee_label', 'Дмитро Дизайнер',
    'assigned_at', now(),
    'manager_user_id', 'e2e00000-0000-4000-b000-000000000001', 'manager_label', 'Тест Власник',
    'customer_id', t.customer_id, 'customer_name', t.customer_name, 'customer_type', 'customer',
    'design_task_type', t.task_type, 'design_brief', t.brief,
    'standalone_brief_files', '[]'::jsonb, 'methods_count', 0, 'has_files', false,
    'design_deadline', to_char(now() + interval '2 days', 'YYYY-MM-DD"T"12:00:00'),
    'deadline', to_char(now() + interval '2 days', 'YYYY-MM-DD"T"12:00:00'))
from (values
  ('e2e00000-0000-4000-b000-000000000002'::uuid, 'Марта Менеджерка', 'e2e00000-0000-4000-f000-000000000001', 'Макет логотипу на футболку',
   'quote', 'new', 'TS-1226-0001-D1', 'e2e00000-0000-4000-f000-000000000001',
   'e2e00000-0000-4000-c000-000000000001', 'Кавʼярня «Зерно»', 'layout', 'Логотип кавʼярні на груди, 1 колір'),
  ('e2e00000-0000-4000-b000-000000000001'::uuid, 'Тест Власник', 'standalone-e2e00000-0000-4000-f100-000000000002', 'Банер для фестивалю',
   'standalone', 'in_progress', 'DZ-1226-0002', null,
   'e2e00000-0000-4000-c000-000000000003', 'Фестиваль «Літо»', 'creative', 'Банер 3×1 м на сцену')
) as t(user_id, actor, entity_id, title, kind, status, number, quote_id, customer_id, customer_name, task_type, brief);

-- ── Замовлення й відправки (розділ «Логістика») ───────────────────────────
-- Перше замовлення — з прорахунку, де на логістику заклали 1 500 ₴; друге — без
-- прорахунку, тож і плану в нього немає. Дати рахуються від сьогодні.

insert into tosho.quotes (id, team_id, customer_id, customer_name, number, status, title, quote_type, created_by, assigned_to)
values ('e2e00000-0000-4000-f000-000000000004', 'e2e00000-0000-4000-a000-000000000001', 'e2e00000-0000-4000-c000-000000000003', 'Фестиваль «Літо»', 'TS-1226-0004', 'approved', 'Чашки для волонтерів', 'merch', 'e2e00000-0000-4000-b000-000000000002', 'e2e00000-0000-4000-b000-000000000001');
update tosho.quote_counters set counter = greatest(counter, 4) where team_id = 'e2e00000-0000-4000-a000-000000000001';

insert into tosho.quote_items (id, team_id, quote_id, position, name, qty, unit, unit_price)
values ('e2e00000-0000-4000-f200-000000000001', 'e2e00000-0000-4000-a000-000000000001', 'e2e00000-0000-4000-f000-000000000004', 1, 'Чашка керамічна 330 мл', 400, 'шт', 130);

-- Собівартість людині-менеджеру база не дає, тож тиражі пише «сервіс», без людини.
select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
insert into tosho.quote_item_runs (quote_id, quote_item_id, quantity, unit_price_model, logistics_cost, is_approved)
values
  ('e2e00000-0000-4000-f000-000000000004', 'e2e00000-0000-4000-f200-000000000001', 400, 80, 1500, true),
  ('e2e00000-0000-4000-f000-000000000004', 'e2e00000-0000-4000-f200-000000000001', 200, 90, 900, false);

insert into tosho.orders (id, team_id, quote_id, quote_number, customer_id, customer_name, manager_user_id, manager_label, total)
values
  ('e2e00000-0000-4000-f300-000000000001', 'e2e00000-0000-4000-a000-000000000001', 'e2e00000-0000-4000-f000-000000000004', 'TO-1226-0001', 'e2e00000-0000-4000-c000-000000000003', 'Фестиваль «Літо»', 'e2e00000-0000-4000-b000-000000000001', 'Тест Власник', 52000),
  ('e2e00000-0000-4000-f300-000000000002', 'e2e00000-0000-4000-a000-000000000001', null, 'TO-1226-0002', 'e2e00000-0000-4000-c000-000000000001', 'Кавʼярня «Зерно»', 'e2e00000-0000-4000-b000-000000000002', 'Марта Менеджерка', 18400);

insert into tosho.order_items (id, team_id, order_id, quote_item_id, position, name, qty, unit, unit_price, line_total)
values
  ('e2e00000-0000-4000-f400-000000000001', 'e2e00000-0000-4000-a000-000000000001', 'e2e00000-0000-4000-f300-000000000001', 'e2e00000-0000-4000-f200-000000000001', 1, 'Чашка керамічна 330 мл', 400, 'шт', 130, 52000),
  ('e2e00000-0000-4000-f400-000000000002', 'e2e00000-0000-4000-a000-000000000001', 'e2e00000-0000-4000-f300-000000000002', null, 1, 'Фартух бариста', 20, 'шт', 920, 18400);

insert into tosho.shipments (team_id, order_id, direction, title, destination, carrier, ttn_number, status, due_on, shipped_on, received_on, cost, payer, paid_on, tracking_status, tracking_code, tracking_changed_at, tracking_checked_at, created_by)
select 'e2e00000-0000-4000-a000-000000000001', o, d, t, dest, c, ttn, st, current_date + due, current_date + sent, current_date + got, cost, payer, current_date + paid, tr, code,
  now() + make_interval(days => changed), case when code is null then null else now() end, 'e2e00000-0000-4000-b000-000000000002'
from (values
  ('e2e00000-0000-4000-f300-000000000001'::uuid, 'supplier', 'Чашки білі, 400 шт', 'Наш склад', 'cargo', null, 'received', -9, -9, -8, 950::numeric, 'company', -8, null, null, null::int),
  ('e2e00000-0000-4000-f300-000000000001', 'contractor', 'Чашки на деколь, 400 шт', 'Друкарня, вул. Промислова 4', 'taxi', null, 'to_send', 0, null, null, 780, 'company', null, null, null, null),
  ('e2e00000-0000-4000-f300-000000000002', 'client', 'Фартухи, 20 шт', 'Львів, відділення №12', 'nova_poshta', '20451234567890', 'in_transit', -5, -5, null, 145, 'company', null, 'Прибув у відділення', '7', -4),
  ('e2e00000-0000-4000-f300-000000000002', 'sample', 'Зразок фартуха', 'Львів, відділення №12', 'nova_poshta', '20451234567891', 'in_transit', -1, -1, null, null, 'client', null, 'Відправлення у місті Львів', '6', -1),
  (null, 'other', 'Документи для бухгалтерії', 'Київ, вул. Хрещатик 1', 'taxi', null, 'to_send', -2, null, null, null, 'company', null, null, null, null)
) as s(o, d, t, dest, c, ttn, st, due, sent, got, cost, payer, paid, tr, code, changed);

commit;
