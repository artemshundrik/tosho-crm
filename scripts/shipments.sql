-- ---------------------------------------------------------------------------
-- Відправки: розділ «Логістика» (перша черга, 25.12.2026).
--
-- НАВІЩО. Відправки велись у чатах Telegram: хто, що й куди везе, видно лише
-- там, а скільки пішло на доставку за місяць, ніхто не рахував. Тепер кожна
-- поїздка — рядок тут: напрям, перевізник, ТТН, ціна, хто платить, стан.
--
-- ОДНЕ ЗАМОВЛЕННЯ — КІЛЬКА ВІДПРАВОК: від постачальника, підряднику на друк,
-- клієнту. Відправка буває й без замовлення (зразки, документи), тому
-- order_id необов'язковий; видалили замовлення — витрата за місяць лишається.
--
-- ОСНОВНА ТТН замовлення й далі живе в orders.np_ttn_* (вікно «ТТН Нової
-- пошти»). Застосунок дублює її сюди рядком, щоб список і суми були повні.
--
-- ХТО ЩО МОЖЕ. Читає, додає і змінює — будь-хто з команди (is_team_member):
-- логістику заводить менеджер, а веде логіст. Видаляє — автор рядка або
-- логістика, бухгалтерія, CEO, власник (can_manage_shipments); решта
-- переводить у «Скасовано». Команду, автора й дату створення не змінює ніхто:
-- UPDATE видано лише на решту колонок.
--
-- Застосування: само після злиття (db-migrations.yml).
-- ---------------------------------------------------------------------------

create table if not exists tosho.shipments (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null,
  order_id uuid references tosho.orders(id) on delete set null,
  direction text not null default 'client'
    constraint shipments_direction_check check (direction in ('client', 'contractor', 'supplier', 'sample', 'other')),
  title text not null
    constraint shipments_title_len check (char_length(btrim(title)) between 1 and 300),
  destination text
    constraint shipments_destination_len check (char_length(destination) <= 500),
  carrier text not null default 'nova_poshta'
    constraint shipments_carrier_check check (carrier in ('nova_poshta', 'taxi', 'cargo', 'pickup', 'other')),
  ttn_number text
    constraint shipments_ttn_len check (char_length(ttn_number) between 1 and 40),
  status text not null default 'to_send'
    constraint shipments_status_check check (status in ('to_send', 'in_transit', 'received', 'problem', 'cancelled')),
  due_on date,
  shipped_on date,
  received_on date,
  -- null — ціни ще не знаємо; 0 — безкоштовно. Різні речі.
  cost numeric(12,2)
    constraint shipments_cost_check check (cost >= 0),
  payer text not null default 'company'
    constraint shipments_payer_check check (payer in ('company', 'client')),
  paid_on date,
  notes text
    constraint shipments_notes_len check (char_length(notes) <= 2000),
  tracking_status text,
  tracking_code text,
  tracking_changed_at timestamptz,
  tracking_checked_at timestamptz,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists shipments_team_created_idx on tosho.shipments (team_id, created_at desc);
create index if not exists shipments_order_idx on tosho.shipments (order_id) where order_id is not null;
-- Одна накладна — один рядок, інакше витрата порахувалась би двічі.
create unique index if not exists shipments_ttn_uniq
  on tosho.shipments (team_id, ttn_number)
  where ttn_number is not null and status <> 'cancelled';

drop trigger if exists shipments_touch on tosho.shipments;
create trigger shipments_touch before update on tosho.shipments
  for each row execute function tosho.finance_touch_updated_at();

create or replace function tosho.can_manage_shipments(_team_id uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public', 'tosho', 'auth'
as $$
  select tosho.has_finance_access(_team_id)
    or (
      public.is_team_member(_team_id)
      and exists (
        select 1 from tosho.memberships m
        where m.user_id = auth.uid()
          and lower(coalesce(m.job_role::text, '')) in ('logistics', 'head_of_logistics')
      )
    );
$$;

revoke all on function tosho.can_manage_shipments(uuid) from public, anon;
grant execute on function tosho.can_manage_shipments(uuid) to authenticated, service_role;

alter table tosho.shipments enable row level security;

drop policy if exists shipments_select on tosho.shipments;
create policy shipments_select on tosho.shipments
  for select to authenticated
  using (public.is_team_member(team_id));

drop policy if exists shipments_insert on tosho.shipments;
create policy shipments_insert on tosho.shipments
  for insert to authenticated
  with check (
    public.is_team_member(team_id)
    and created_by = (select auth.uid())
    and (
      order_id is null
      or exists (select 1 from tosho.orders o where o.id = order_id and o.team_id = shipments.team_id)
    )
  );

drop policy if exists shipments_update on tosho.shipments;
create policy shipments_update on tosho.shipments
  for update to authenticated
  using (public.is_team_member(team_id))
  with check (
    public.is_team_member(team_id)
    and (
      order_id is null
      or exists (select 1 from tosho.orders o where o.id = order_id and o.team_id = shipments.team_id)
    )
  );

drop policy if exists shipments_delete on tosho.shipments;
create policy shipments_delete on tosho.shipments
  for delete to authenticated
  using (
    public.is_team_member(team_id)
    and (created_by = (select auth.uid()) or tosho.can_manage_shipments(team_id))
  );

-- Типові права схеми роздають усе, разом із TRUNCATE, — забираємо й даємо рівно потрібне.
revoke all on table tosho.shipments from public, anon, authenticated;
grant select, insert, delete on table tosho.shipments to authenticated;
grant update (
  order_id, direction, title, destination, carrier, ttn_number, status, due_on, shipped_on, received_on,
  cost, payer, paid_on, notes, tracking_status, tracking_code, tracking_changed_at, tracking_checked_at
) on table tosho.shipments to authenticated;
grant all on table tosho.shipments to service_role;

notify pgrst, 'reload schema';
