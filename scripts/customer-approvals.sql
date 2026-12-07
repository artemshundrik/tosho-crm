-- Онлайн-погодження КП і макетів замовником (без входу в CRM).
--
-- ЩО ТУТ. Рядок `customer_approvals` = одне посилання tosho.pro/a/<code>:
-- знімок пропозиції (позиції, тиражі, суми) і/або макети дизайн-задачі, які
-- побачив замовник. `customer_approval_events` — журнал: надіслано, відкрито,
-- погоджено, просять правки. Хто, коли, яку версію, з якими позначками.
--
-- ЧОМУ ЗНІМОК, А НЕ ЖИВИЙ ПРОРАХУНОК. Замовник погоджує те, що бачив. Якщо
-- менеджер потім змінить ціну, у журналі лишиться саме та сума й ті тиражі, під
-- якими стоїть «Погоджую».
--
-- ХТО ПИШЕ. Лише функція customer-approval під service role: і створення
-- (після перевірки прав менеджера), і рішення замовника (через
-- customer_approval_decide нижче, одна транзакція). Браузеру CRM потрібне лише
-- читання для своєї команди — щоб показати історію погоджень. anon не бачить
-- нічого: код у таблиці і є перепусткою.
--
-- БЕЗПЕЧНО ЗАСТОСОВУВАТИ ПОВТОРНО.

create table if not exists tosho.customer_approvals (
  code text primary key check (code ~ '^[A-Za-z0-9]{12}$'),
  team_id uuid not null,
  quote_id uuid references tosho.quotes(id) on delete cascade,
  design_task_id uuid,
  title text not null check (char_length(title) between 1 and 200),
  customer_name text check (customer_name is null or char_length(customer_name) <= 200),
  content jsonb not null default '{}'::jsonb check (jsonb_typeof(content) = 'object'),
  files jsonb not null default '[]'::jsonb check (jsonb_typeof(files) = 'array' and jsonb_array_length(files) <= 30),
  version_label text check (version_label is null or char_length(version_label) <= 40),
  created_by uuid not null,
  created_by_name text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  opened_at timestamptz,
  status text not null default 'pending' check (status in ('pending', 'approved', 'changes', 'revoked')),
  decided_at timestamptz,
  decided_by_name text check (decided_by_name is null or char_length(decided_by_name) <= 120),
  check (quote_id is not null or design_task_id is not null)
);

create index if not exists customer_approvals_quote_idx
  on tosho.customer_approvals (quote_id, created_at desc) where quote_id is not null;
create index if not exists customer_approvals_design_task_idx
  on tosho.customer_approvals (design_task_id, created_at desc) where design_task_id is not null;

create table if not exists tosho.customer_approval_events (
  id uuid primary key default gen_random_uuid(),
  approval_code text not null references tosho.customer_approvals(code) on delete cascade,
  team_id uuid not null,
  quote_id uuid,
  design_task_id uuid,
  kind text not null check (kind in ('sent', 'opened', 'approved', 'changes', 'revoked')),
  actor_name text check (actor_name is null or char_length(actor_name) <= 120),
  actor_user_id uuid,
  comment text check (comment is null or char_length(comment) <= 4000),
  pins jsonb not null default '[]'::jsonb check (jsonb_typeof(pins) = 'array' and jsonb_array_length(pins) <= 30),
  run_choice jsonb not null default '[]'::jsonb check (jsonb_typeof(run_choice) = 'array'),
  -- Що саме побачив замовник у мить рішення: сума, версія макета, назви файлів.
  seen jsonb not null default '{}'::jsonb check (jsonb_typeof(seen) = 'object'),
  -- Результат у CRM: чи змінився статус, а якщо ні — чому (людською мовою).
  outcome jsonb not null default '{}'::jsonb check (jsonb_typeof(outcome) = 'object'),
  user_agent text check (user_agent is null or char_length(user_agent) <= 400),
  created_at timestamptz not null default now()
);

create index if not exists customer_approval_events_code_idx
  on tosho.customer_approval_events (approval_code, created_at);
create index if not exists customer_approval_events_quote_idx
  on tosho.customer_approval_events (quote_id, created_at desc) where quote_id is not null;
create index if not exists customer_approval_events_design_task_idx
  on tosho.customer_approval_events (design_task_id, created_at desc) where design_task_id is not null;

alter table tosho.customer_approvals enable row level security;
alter table tosho.customer_approval_events enable row level security;

revoke all on tosho.customer_approvals from anon, authenticated, public;
revoke all on tosho.customer_approval_events from anon, authenticated, public;
grant select on tosho.customer_approvals to authenticated;
grant select on tosho.customer_approval_events to authenticated;
grant select, insert, update on tosho.customer_approvals to service_role;
grant select, insert on tosho.customer_approval_events to service_role;

-- Читання — своїй команді, через канонічний помічник (членство + блокування).
-- Таблиці малі, тож перевірка на рядок тут нічого не коштує (DB_MAP, RLS).
drop policy if exists customer_approvals_select_team on tosho.customer_approvals;
create policy customer_approvals_select_team on tosho.customer_approvals
  for select to authenticated
  using (public.is_team_member(team_id));

drop policy if exists customer_approval_events_select_team on tosho.customer_approval_events;
create policy customer_approval_events_select_team on tosho.customer_approval_events
  for select to authenticated
  using (public.is_team_member(team_id));

-- Рішення замовника — одна транзакція: рядок посилання блокується, тож дві
-- вкладки або подвійний дотик не дадуть двох рішень. Тут же статус
-- прорахунку і зміна дизайн-задачі (готовий патч метаданих рахує функція —
-- там уся логіка дизайн-задач уже живе в TypeScript, див. designTaskTelegram).
--
-- ЧОМУ ЗБІЙ СТАТУСУ НЕ ВАЛИТЬ РІШЕННЯ. Прорахунок може бути заблокований
-- іншим редактором або не пройти гейт нульової собівартості. Рішення
-- замовника від цього не стає менш справжнім: його записуємо, а менеджер
-- отримує сповіщення з поясненням, що статус треба посунути руками.
create or replace function tosho.customer_approval_decide(
  p_code text,
  p_decision text,
  p_name text,
  p_comment text,
  p_pins jsonb,
  p_run_choice jsonb,
  p_seen jsonb,
  p_user_agent text,
  p_design_patch jsonb,
  p_design_expected_status text,
  p_design_events jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = tosho, public
as $$
declare
  v_row tosho.customer_approvals%rowtype;
  v_quote_status tosho.quote_status;
  v_quote_changed boolean := false;
  v_quote_reason text;
  v_design_changed boolean := false;
  v_zero_count integer := 0;
  v_choice jsonb;
  v_outcome jsonb := '{}'::jsonb;
  v_event jsonb;
begin
  if p_decision not in ('approved', 'changes') then
    raise exception 'bad decision' using errcode = '22023';
  end if;

  select * into v_row from tosho.customer_approvals where code = p_code for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if v_row.status <> 'pending' then
    return jsonb_build_object('ok', false, 'reason', 'already_decided', 'status', v_row.status);
  end if;
  if v_row.expires_at <= now() then
    return jsonb_build_object('ok', false, 'reason', 'expired');
  end if;

  update tosho.customer_approvals
     set status = p_decision, decided_at = now(), decided_by_name = left(p_name, 120)
   where code = p_code;

  -- ── Прорахунок ──────────────────────────────────────────────────────────
  if v_row.quote_id is not null and p_decision = 'approved' then
    begin
      -- Вибір тиражу: у позиції лишається позначеним лише обраний замовником.
      for v_choice in select * from jsonb_array_elements(coalesce(p_run_choice, '[]'::jsonb)) loop
        if exists (
          select 1 from tosho.quote_item_runs r
           where r.id = (v_choice->>'run_id')::uuid
             and r.quote_item_id = (v_choice->>'item_id')::uuid
             and r.quote_id = v_row.quote_id
        ) then
          update tosho.quote_item_runs
             set is_approved = (id = (v_choice->>'run_id')::uuid)
           where quote_id = v_row.quote_id
             and quote_item_id = (v_choice->>'item_id')::uuid
             and is_approved is distinct from (id = (v_choice->>'run_id')::uuid);
        end if;
      end loop;

      select status into v_quote_status from tosho.quotes where id = v_row.quote_id for update;
      if v_quote_status = 'approved' then
        v_quote_reason := 'already_approved';
      elsif v_quote_status is distinct from 'awaiting_approval' and v_quote_status is distinct from 'sent' then
        -- З «Рахуємо» чи «Пораховано» в «Затверджено» не стрибаємо: внутрішні
        -- кроки (накрутка, собівартість) ще могли не пройти.
        v_quote_reason := 'status_not_awaiting';
      else
        -- Той самий гейт нульової собівартості, що й у set_quote_status (REQ-289).
        with runs as (
          select r.*, coalesce(r.quote_item_id::text, 'run:' || r.id::text) as grp
            from tosho.quote_item_runs r
            left join tosho.quote_items i on i.id = r.quote_item_id
           where r.quote_id = v_row.quote_id
             and r.quantity > 0
             and (i.id is null or i.is_approved is distinct from false)
        ),
        grp_stats as (
          select grp, count(*) as n, bool_or(is_approved) as any_marked from runs group by grp
        ),
        picked as (
          select distinct on (r.grp) r.*
            from runs r join grp_stats g on g.grp = r.grp
           where (g.any_marked and r.is_approved) or (not g.any_marked and g.n = 1)
           order by r.grp, r.created_at nulls last, r.id
        )
        select count(*) into v_zero_count
          from picked p
         where (coalesce(p.unit_price_model, 0) + coalesce(p.unit_price_print, 0)) * p.quantity
               + coalesce(p.logistics_cost, 0) <= 0;

        if v_zero_count > 0 then
          v_quote_reason := 'zero_cost';
        else
          perform set_config('tosho.status_note', left('Погоджено замовником онлайн: ' || coalesce(p_name, ''), 300), true);
          update tosho.quotes set status = 'approved'
           where id = v_row.quote_id and status is distinct from 'approved';
          v_quote_changed := found;
          perform set_config('tosho.status_note', '', true);
        end if;
      end if;
    exception when others then
      v_quote_changed := false;
      v_quote_reason := case when sqlerrm ilike '%lock%' then 'locked' else 'error' end;
      raise warning 'customer approval quote update failed for %: %', v_row.quote_id, sqlerrm;
    end;
    v_outcome := v_outcome || jsonb_build_object(
      'quote_status_from', v_quote_status,
      'quote_changed', v_quote_changed,
      'quote_reason', v_quote_reason
    );
  end if;

  -- ── Дизайн-задача ───────────────────────────────────────────────────────
  if v_row.design_task_id is not null and p_design_patch is not null and p_design_patch <> '{}'::jsonb then
    begin
      update public.activity_log
         set metadata = metadata || p_design_patch
       where id = v_row.design_task_id
         and team_id = v_row.team_id
         and action = 'design_task'
         and coalesce(metadata->>'status', '') = coalesce(p_design_expected_status, '');
      v_design_changed := found;
      if v_design_changed then
        for v_event in select * from jsonb_array_elements(coalesce(p_design_events, '[]'::jsonb)) loop
          insert into public.activity_log (team_id, user_id, actor_name, action, entity_type, entity_id, title, href, metadata)
          values (
            v_row.team_id, null, left(v_event->>'actor_name', 200), v_event->>'action', 'design_task',
            v_row.design_task_id::text, left(v_event->>'title', 300), '/design/' || v_row.design_task_id::text,
            coalesce(v_event->'metadata', '{}'::jsonb)
          );
        end loop;
      end if;
    exception when others then
      v_design_changed := false;
      raise warning 'customer approval design update failed for %: %', v_row.design_task_id, sqlerrm;
    end;
    v_outcome := v_outcome || jsonb_build_object('design_changed', v_design_changed);
  end if;

  insert into tosho.customer_approval_events (
    approval_code, team_id, quote_id, design_task_id, kind, actor_name, comment, pins, run_choice, seen, outcome, user_agent
  ) values (
    p_code, v_row.team_id, v_row.quote_id, v_row.design_task_id, p_decision, left(p_name, 120),
    nullif(left(coalesce(p_comment, ''), 4000), ''), coalesce(p_pins, '[]'::jsonb),
    coalesce(p_run_choice, '[]'::jsonb), coalesce(p_seen, '{}'::jsonb), v_outcome, left(p_user_agent, 400)
  );

  return jsonb_build_object('ok', true) || v_outcome;
end;
$$;

comment on function tosho.customer_approval_decide(text, text, text, text, jsonb, jsonb, jsonb, text, jsonb, text, jsonb) is
  'Рішення замовника на сторінці tosho.pro/a/<code>: записує подію, погоджує прорахунок (лише з «На погодженні») і застосовує готовий патч дизайн-задачі. Лише service_role.';

revoke all on function tosho.customer_approval_decide(text, text, text, text, jsonb, jsonb, jsonb, text, jsonb, text, jsonb) from public, anon, authenticated;
grant execute on function tosho.customer_approval_decide(text, text, text, text, jsonb, jsonb, jsonb, text, jsonb, text, jsonb) to service_role;

notify pgrst, 'reload schema';
