-- Структура бойової бази ToSho CRM для ЛОКАЛЬНИХ перевірок. Без даних.
-- Згенеровано: scripts/e2e-schema-from-backup.mjs — руками не правити, а перегенерувати.
-- Джерело: pg_dump 18.3, сервер 17.6.

SET check_function_bodies = false;
SET client_min_messages = warning;
SELECT pg_catalog.set_config('search_path', '', false);

-- SCHEMA - tosho
CREATE SCHEMA tosho;

-- EXTENSION - pg_trgm
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;

-- EXTENSION - pgcrypto
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- EXTENSION - uuid-ossp
CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA extensions;

-- EXTENSION - vector
CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA extensions;

-- TYPE public customer_type
CREATE TYPE public.customer_type AS ENUM (
    'company',
    'individual'
);

-- TYPE public quote_comment_type
CREATE TYPE public.quote_comment_type AS ENUM (
    'internal',
    'client'
);

-- TYPE public quote_status
CREATE TYPE public.quote_status AS ENUM (
    'draft',
    'in_progress',
    'sent',
    'approved',
    'rejected',
    'canceled'
);

-- TYPE tosho crm_job_role
CREATE TYPE tosho.crm_job_role AS ENUM (
    'admin',
    'manager',
    'designer',
    'logistics',
    'accountant',
    'seo',
    'printer',
    'head_of_logistics',
    'packer',
    'pm',
    'sales_manager',
    'top_manager',
    'junior_sales_manager',
    'office_manager',
    'chief_accountant',
    'marketer',
    'smm',
    'head_of_production',
    'it_specialist',
    'junior_accountant'
);

-- TYPE tosho customer_type
CREATE TYPE tosho.customer_type AS ENUM (
    'company',
    'individual'
);

-- TYPE tosho quote_comment_type
CREATE TYPE tosho.quote_comment_type AS ENUM (
    'internal',
    'client'
);

-- TYPE tosho quote_status
CREATE TYPE tosho.quote_status AS ENUM (
    'draft',
    'in_progress',
    'sent',
    'approved',
    'rejected',
    'canceled',
    'new',
    'estimating',
    'estimated',
    'awaiting_approval',
    'cancelled'
);

-- TYPE tosho workspace_role
CREATE TYPE tosho.workspace_role AS ENUM (
    'owner',
    'admin',
    'member',
    'viewer'
);

-- FUNCTION public accept_team_invite(text)
CREATE FUNCTION public.accept_team_invite(p_code text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    AS $$
declare
  v_team_id uuid;
  v_role text;
  v_used_at timestamptz;
  v_expires_at timestamptz;
begin
  select team_id, role, used_at, expires_at
    into v_team_id, v_role, v_used_at, v_expires_at
  from team_invites
  where token::text = p_code;

  if v_team_id is null then
    raise exception 'invalid invite code';
  end if;

  if v_used_at is not null then
    raise exception 'invite already used';
  end if;

  if v_expires_at is not null and v_expires_at < now() then
    raise exception 'invite expired';
  end if;

  insert into team_members (team_id, user_id, role)
  values (v_team_id, auth.uid(), v_role)
  on conflict (team_id, user_id) do update set role = excluded.role;

  update team_invites
    set used_at = now()
  where token::text = p_code;
end;
$$;

-- FUNCTION public acquire_entity_lock(uuid, text, text, uuid, text, integer)
CREATE FUNCTION public.acquire_entity_lock(p_team_id uuid, p_entity_type text, p_entity_id text, p_user_id uuid, p_user_label text DEFAULT NULL::text, p_ttl_seconds integer DEFAULT 45) RETURNS TABLE(acquired boolean, locked_by uuid, locked_by_name text, expires_at timestamp with time zone, release_requested_by uuid, release_requested_by_name text, release_requested_at timestamp with time zone)
    LANGUAGE plpgsql
    AS $$
declare
  v_now timestamptz := now();
  v_ttl_seconds integer := greatest(coalesce(p_ttl_seconds, 180), 30);
  v_expiry timestamptz := v_now + make_interval(secs => v_ttl_seconds);
  v_refresh_threshold timestamptz := v_now + make_interval(secs => greatest(least(v_ttl_seconds / 2, 60), 15));
  v_row tosho.entity_locks%rowtype;
begin
  delete from tosho.entity_locks as l
  where l.expires_at < v_now - interval '5 minutes';

  insert into tosho.entity_locks (
    team_id, entity_type, entity_id, locked_by, locked_by_name,
    locked_at, expires_at, created_at, updated_at
  )
  values (
    p_team_id, p_entity_type, p_entity_id, p_user_id,
    nullif(trim(coalesce(p_user_label, '')), ''),
    v_now, v_expiry, v_now, v_now
  )
  on conflict (team_id, entity_type, entity_id) do nothing;

  select l.* into v_row
  from tosho.entity_locks as l
  where l.team_id = p_team_id
    and l.entity_type = p_entity_type
    and l.entity_id = p_entity_id;

  if not found then
    return query select true, p_user_id, nullif(trim(coalesce(p_user_label, '')), ''), v_expiry,
                        null::uuid, null::text, null::timestamptz;
    return;
  end if;

  -- Свій і ще довго живий — просто підтверджуємо, разом із запитом (якщо є).
  if v_row.locked_by = p_user_id and v_row.expires_at > v_refresh_threshold then
    return query select true, v_row.locked_by, v_row.locked_by_name, v_row.expires_at,
                        v_row.release_requested_by, v_row.release_requested_by_name, v_row.release_requested_at;
    return;
  end if;

  if v_row.locked_by = p_user_id or v_row.expires_at <= v_now then
    -- Зміна тримача гасить запит: він стосувався попередника. Продовження
    -- власного лока запит зберігає — інакше тримач ніколи б його не побачив,
    -- бо heartbeat перезаписував би поле раніше за показ.
    update tosho.entity_locks as l
    set locked_by = p_user_id,
        locked_by_name = nullif(trim(coalesce(p_user_label, '')), ''),
        locked_at = v_now,
        expires_at = v_expiry,
        updated_at = v_now,
        release_requested_by =
          case when l.locked_by = p_user_id then l.release_requested_by else null end,
        release_requested_by_name =
          case when l.locked_by = p_user_id then l.release_requested_by_name else null end,
        release_requested_at =
          case when l.locked_by = p_user_id then l.release_requested_at else null end
    where l.id = v_row.id
    returning l.* into v_row;

    return query select true, v_row.locked_by, v_row.locked_by_name, v_row.expires_at,
                        v_row.release_requested_by, v_row.release_requested_by_name, v_row.release_requested_at;
    return;
  end if;

  return query select false, v_row.locked_by, v_row.locked_by_name, v_row.expires_at,
                      v_row.release_requested_by, v_row.release_requested_by_name, v_row.release_requested_at;
end;
$$;

-- FUNCTION public assert_design_task_lock_on_activity_log()
CREATE FUNCTION public.assert_design_task_lock_on_activity_log() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
declare
  v_team_id uuid;
  v_task_id text;
  v_action text;
  v_user_id uuid := auth.uid();
begin
  if tg_op = 'DELETE' then
    v_team_id := old.team_id;
    v_task_id := old.id::text;
    v_action := old.action;
  else
    v_team_id := new.team_id;
    v_task_id := new.id::text;
    v_action := new.action;
  end if;

  if v_action <> 'design_task' then
    return coalesce(new, old);
  end if;

  if not public.is_entity_lock_allowed(v_team_id, 'design_task', v_task_id, v_user_id) then
    raise exception 'Design task is locked by another user'
      using errcode = 'P0001';
  end if;

  return coalesce(new, old);
end;
$$;

-- FUNCTION public assert_quote_lock_from_id()
CREATE FUNCTION public.assert_quote_lock_from_id() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
declare
  v_team_id uuid;
  v_quote_id text;
  v_user_id uuid := auth.uid();
begin
  if tg_op = 'DELETE' then
    v_team_id := old.team_id;
    v_quote_id := old.id::text;
  else
    v_team_id := new.team_id;
    v_quote_id := new.id::text;
  end if;

  if not public.is_entity_lock_allowed(v_team_id, 'quote', v_quote_id, v_user_id) then
    raise exception 'Quote is locked by another user'
      using errcode = 'P0001';
  end if;

  return coalesce(new, old);
end;
$$;

-- FUNCTION public assert_quote_lock_from_quote_id()
CREATE FUNCTION public.assert_quote_lock_from_quote_id() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
declare
  v_team_id uuid;
  v_quote_id text;
  v_user_id uuid := auth.uid();
begin
  if tg_op = 'DELETE' then
    v_team_id := nullif(to_jsonb(old)->>'team_id', '')::uuid;
    v_quote_id := nullif(to_jsonb(old)->>'quote_id', '');
  else
    v_team_id := nullif(to_jsonb(new)->>'team_id', '')::uuid;
    v_quote_id := nullif(to_jsonb(new)->>'quote_id', '');
  end if;

  if v_quote_id is null then
    return coalesce(new, old);
  end if;

  -- Some quote child tables (e.g. quote_item_runs) do not have team_id column.
  if v_team_id is null then
    select q.team_id into v_team_id
    from tosho.quotes q
    where q.id::text = v_quote_id
    limit 1;
  end if;

  if not public.is_entity_lock_allowed(v_team_id, 'quote', v_quote_id, v_user_id) then
    raise exception 'Quote is locked by another user'
      using errcode = 'P0001';
  end if;

  return coalesce(new, old);
end;
$$;

-- FUNCTION public can_manage_team(uuid)
CREATE FUNCTION public.can_manage_team(p_team_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (
    select 1
    from public.team_members tm
    where tm.team_id = p_team_id
      and tm.user_id = auth.uid()
      and tm.role in ('super_admin','manager')
  )
$$;

-- FUNCTION public can_read_team(uuid)
CREATE FUNCTION public.can_read_team(p_team_id uuid) RETURNS boolean
    LANGUAGE sql STABLE
    AS $$
  select public.is_team_member(p_team_id);
$$;

-- FUNCTION public can_write_team(uuid)
CREATE FUNCTION public.can_write_team(p_team_id uuid) RETURNS boolean
    LANGUAGE sql STABLE
    AS $$
  select exists (
    select 1
    from public.team_members tm
    where tm.team_id = p_team_id
      and tm.user_id = auth.uid()
      and public.role_rank(tm.role) >= 20
  );
$$;

-- FUNCTION public cleanup_entity_locks(integer)
CREATE FUNCTION public.cleanup_entity_locks(p_older_than_seconds integer DEFAULT 300) RETURNS integer
    LANGUAGE plpgsql
    AS $$
declare
  v_deleted integer := 0;
begin
  delete from tosho.entity_locks
  where expires_at < now() - make_interval(secs => greatest(coalesce(p_older_than_seconds, 300), 0));

  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

-- FUNCTION public create_team_invite(text, text)
CREATE FUNCTION public.create_team_invite(p_role text, p_email text DEFAULT NULL::text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    AS $$
DECLARE
    v_team_id UUID;
    v_token UUID;
BEGIN
    -- 1. Знаходимо team_id поточного юзера
    SELECT team_id INTO v_team_id
    FROM public.team_members
    WHERE user_id = auth.uid()
    LIMIT 1;

    IF v_team_id IS NULL THEN
        RAISE EXCEPTION 'Ви не належите до жодної команди.';
    END IF;

    -- 2. Генеруємо токен
    v_token := gen_random_uuid();

    -- 3. Записуємо в таблицю
    INSERT INTO public.team_invites (team_id, role, email, token, created_by)
    VALUES (v_team_id, p_role, p_email, v_token, auth.uid());

    -- 4. Повертаємо токен
    RETURN v_token;
END;
$$;

-- FUNCTION public current_club_id()
CREATE FUNCTION public.current_club_id() RETURNS uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select t.club_id
  from public.teams t
  where t.id = public.current_team_id()
$$;

-- FUNCTION public current_team_id()
CREATE FUNCTION public.current_team_id() RETURNS uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    AS $$
  -- Використовуємо auth.uid() для отримання ID авторизованого користувача
  SELECT team_id 
  FROM public.team_members 
  WHERE user_id = auth.uid() 
  LIMIT 1;
$$;

-- FUNCTION public current_team_role()
CREATE FUNCTION public.current_team_role() RETURNS text
    LANGUAGE sql STABLE
    AS $$
  select tm.role
  from public.team_members tm
  where tm.user_id = auth.uid()
  order by tm.created_at desc
  limit 1;
$$;

-- FUNCTION public design_task_timer_stamp_server_time()
CREATE FUNCTION public.design_task_timer_stamp_server_time() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  stopping boolean;
begin
  if current_user <> 'authenticated' then
    return new;
  end if;

  if tg_op = 'INSERT' then
    -- Сесія завжди народжується запущеною: готових «я працював дві години» з
    -- браузера не буває, у застосунку такого запису немає.
    new.started_at := now();
    new.created_at := now();
    new.paused_at := null;
    return new;
  end if;

  -- Єдине, що браузер має право зробити з наявною сесією, — зупинити відкриту.
  -- Решта заморожена цілком, а не лише час: політика RLS пускає будь-якого члена
  -- команди, і без цього `user_id` закритої сесії можна було б переписати на
  -- себе й забрати чужі години із зарплати. Застосунок інших правок не робить.
  -- Нова колонка, яку браузер мусить міняти, дописується сюди явно.
  stopping := old.paused_at is null and new.paused_at is not null;
  new := old;
  if stopping then
    -- Клієнт шле значення, бо йому треба сказати «зупинити», а не «о котрій».
    new.paused_at := now();
  end if;

  return new;
end;
$$;

-- FUNCTION public force_release_entity_lock(uuid, text, text)
CREATE FUNCTION public.force_release_entity_lock(p_team_id uuid, p_entity_type text, p_entity_id text) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'tosho'
    AS $$
declare
  v_deleted integer := 0;
begin
  if not public.is_team_member(p_team_id) then
    raise exception 'Немає доступу до цієї команди' using errcode = '42501';
  end if;

  if not exists (
    select 1
    from tosho.memberships m
    where m.user_id = auth.uid()
      and m.workspace_id = tosho.my_workspace_id()
      and (m.role = 'owner' or m.job_role = 'seo')
  ) then
    raise exception 'Забрати редагування можуть лише власник і SEO' using errcode = '42501';
  end if;

  delete from tosho.entity_locks
  where team_id = p_team_id
    and entity_type = p_entity_type
    and entity_id = p_entity_id;
  get diagnostics v_deleted = row_count;
  return v_deleted > 0;
end;
$$;

-- FUNCTION public get_my_team_ids()
CREATE FUNCTION public.get_my_team_ids() RETURNS SETOF uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  SELECT team_id FROM team_members WHERE user_id = auth.uid();
$$;

-- FUNCTION public guard_design_task_party_revert()
CREATE FUNCTION public.guard_design_task_party_revert() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'tosho'
    AS $$
declare
  v_old_id text := old.metadata->>'customer_id';
  v_new_id text := new.metadata->>'customer_id';
begin
  if new.action <> 'design_task'
     or v_new_id is null or v_old_id is null
     or v_new_id = v_old_id then
    return new;
  end if;

  -- Відкат лише тоді, коли задача вже стоїть на живому замовнику, а запис несе
  -- id, якого немає ні серед замовників, ні серед лідів: обрати такого людина не
  -- могла, його принесла застаріла вкладка.
  if exists (select 1 from tosho.customers c where c.id::text = v_old_id)
     and not exists (select 1 from tosho.customers c where c.id::text = v_new_id)
     and not exists (select 1 from tosho.leads l where l.id::text = v_new_id) then
    new.metadata := new.metadata || jsonb_build_object(
      'customer_id', v_old_id,
      'customer_type', coalesce(old.metadata->>'customer_type', 'customer')
    );
  end if;
  return new;
end;
$$;

-- COMMENT public FUNCTION guard_design_task_party_revert()
COMMENT ON FUNCTION public.guard_design_task_party_revert() IS 'Не дає застарілій вкладці дизайн-задачі повернути id видаленого ліда поверх замовника (REQ-364).';

-- FUNCTION public has_role(uuid, text)
CREATE FUNCTION public.has_role(p_team_id uuid, p_role text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (
    select 1
    from public.team_members tm
    where tm.team_id = p_team_id
      and tm.user_id = auth.uid()
      and tm.role = p_role
  )
$$;

-- FUNCTION public has_team_role(uuid, text[])
CREATE FUNCTION public.has_team_role(_team_id uuid, _roles text[]) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'auth', 'tosho'
    AS $$
  select exists (
    select 1
    from public.team_members tm
    where tm.team_id = _team_id
      and tm.user_id = auth.uid()
      and tm.role = any(_roles)
  )
  and not tosho.is_user_blocked(auth.uid());
$$;

-- FUNCTION public is_entity_lock_allowed(uuid, text, text, uuid)
CREATE FUNCTION public.is_entity_lock_allowed(p_team_id uuid, p_entity_type text, p_entity_id text, p_user_id uuid) RETURNS boolean
    LANGUAGE sql STABLE
    AS $$
  select
    case
      when p_user_id is null then true
      when not exists (
        select 1
        from tosho.entity_locks l
        where l.team_id = p_team_id
          and l.entity_type = p_entity_type
          and l.entity_id = p_entity_id
          and l.expires_at > now()
      ) then true
      when exists (
        select 1
        from tosho.entity_locks l
        where l.team_id = p_team_id
          and l.entity_type = p_entity_type
          and l.entity_id = p_entity_id
          and l.expires_at > now()
          and l.locked_by = p_user_id
      ) then true
      else false
    end;
$$;

-- FUNCTION public is_manager()
CREATE FUNCTION public.is_manager() RETURNS boolean
    LANGUAGE sql STABLE
    AS $$
  select public.current_team_role() in ('manager', 'super_admin')
$$;

-- FUNCTION public is_manager_or_super_admin()
CREATE FUNCTION public.is_manager_or_super_admin() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select coalesce(public.current_team_role() in ('super_admin','manager'), false)
$$;

-- FUNCTION public is_super_admin()
CREATE FUNCTION public.is_super_admin() RETURNS boolean
    LANGUAGE sql STABLE
    AS $$
  select public.current_team_role() = 'super_admin'
$$;

-- FUNCTION public is_super_admin(uuid)
CREATE FUNCTION public.is_super_admin(p_team_id uuid) RETURNS boolean
    LANGUAGE sql STABLE
    AS $$
  select exists (
    select 1
    from public.team_members tm
    where tm.team_id = p_team_id
      and tm.user_id = auth.uid()
      and tm.role = 'super_admin'
  );
$$;

-- FUNCTION public is_team_member(uuid)
CREATE FUNCTION public.is_team_member(_team_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'auth', 'tosho'
    AS $$
  select exists (
    select 1
    from public.team_members tm
    where tm.team_id = _team_id
      and tm.user_id = auth.uid()
  )
  and not tosho.is_user_blocked(auth.uid());
$$;

-- FUNCTION public is_viewer()
CREATE FUNCTION public.is_viewer() RETURNS boolean
    LANGUAGE sql STABLE
    AS $$
  select public.current_team_role() = 'viewer'
$$;

-- FUNCTION public matches_autostatus()
CREATE FUNCTION public.matches_autostatus() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  -- canceled має пріоритет
  if new.status = 'canceled' then
    return new;
  end if;

  -- якщо обидва рахунки заповнені -> played
  if new.score_team is not null and new.score_opponent is not null then
    new.status := 'played';
    return new;
  end if;

  -- якщо рахунок неповний/стерли -> scheduled
  if new.score_team is null or new.score_opponent is null then
    new.status := 'scheduled';
    return new;
  end if;

  return new;
end;
$$;

-- FUNCTION public next_design_task_number(uuid, timestamp with time zone)
CREATE FUNCTION public.next_design_task_number(p_team_id uuid, p_created_at timestamp with time zone DEFAULT now()) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
declare
  v_created_at timestamptz := coalesce(p_created_at, now());
  v_month_code text := to_char(v_created_at, 'MMYY');
  v_month_start timestamptz := date_trunc('month', v_created_at);
  v_next_month_start timestamptz := v_month_start + interval '1 month';
  v_next_value integer;
begin
  if p_team_id is null then
    raise exception 'p_team_id is required';
  end if;

  insert into public.design_task_number_counters (team_id, month_code, last_value, updated_at)
  values (
    p_team_id,
    v_month_code,
    greatest(
      coalesce((
        select max(((regexp_match(coalesce(al.metadata->>'design_task_number', ''), '^TS-' || v_month_code || '-([0-9]{4})$'))[1])::integer)
        from public.activity_log al
        where al.team_id = p_team_id
          and al.action = 'design_task'
          and al.created_at >= v_month_start
          and al.created_at < v_next_month_start
      ), 0),
      coalesce((
        select count(*)
        from public.activity_log al
        where al.team_id = p_team_id
          and al.action = 'design_task'
          and al.created_at >= v_month_start
          and al.created_at < v_next_month_start
      ), 0)
    ) + 1,
    timezone('utc', now())
  )
  on conflict (team_id, month_code)
  do update
    set last_value = public.design_task_number_counters.last_value + 1,
        updated_at = timezone('utc', now())
  returning last_value into v_next_value;

  return 'TS-' || v_month_code || '-' || lpad(v_next_value::text, 4, '0');
end;
$_$;

-- FUNCTION public next_quote_number(uuid)
CREATE FUNCTION public.next_quote_number(_team_id uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    AS $$
declare
  new_counter int;
  yr text;
begin
  yr := to_char(now(), 'YYYY');

  insert into public.quote_counters(team_id, counter)
  values (_team_id, 0)
  on conflict (team_id) do nothing;

  update public.quote_counters
  set counter = counter + 1
  where team_id = _team_id
  returning counter into new_counter;

  return 'PR-' || yr || '-' || lpad(new_counter::text, 5, '0');
end;
$$;

-- FUNCTION public quote_items_after_change_recalc()
CREATE FUNCTION public.quote_items_after_change_recalc() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  perform public.recalc_quote_totals(coalesce(new.quote_id, old.quote_id));
  return null;
end;
$$;

-- FUNCTION public quote_items_calc_line_total()
CREATE FUNCTION public.quote_items_calc_line_total() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  new.line_total := round((new.qty * new.unit_price)::numeric, 2);
  return new;
end;
$$;

-- FUNCTION public recalc_quote_totals(uuid)
CREATE FUNCTION public.recalc_quote_totals(p_quote_id uuid) RETURNS void
    LANGUAGE plpgsql
    AS $$
declare
  v_subtotal numeric(12,2);
  v_team_id uuid;
begin
  select team_id into v_team_id
  from public.quotes
  where id = p_quote_id;

  if v_team_id is null then
    raise exception 'Quote not found';
  end if;

  if not public.is_team_member(v_team_id) then
    raise exception 'Not allowed';
  end if;

  select coalesce(round(sum(line_total)::numeric, 2), 0)
  into v_subtotal
  from public.quote_items
  where quote_id = p_quote_id;

  update public.quotes
  set subtotal = v_subtotal,
      total = round((v_subtotal - discount + tax)::numeric, 2)
  where id = p_quote_id;
end;
$$;

-- FUNCTION public release_entity_lock(uuid, text, text, uuid)
CREATE FUNCTION public.release_entity_lock(p_team_id uuid, p_entity_type text, p_entity_id text, p_user_id uuid) RETURNS boolean
    LANGUAGE plpgsql
    AS $$
declare
  v_deleted integer := 0;
begin
  delete from tosho.entity_locks
  where team_id = p_team_id
    and entity_type = p_entity_type
    and entity_id = p_entity_id
    and locked_by = p_user_id;
  get diagnostics v_deleted = row_count;
  return v_deleted > 0;
end;
$$;

-- FUNCTION public request_entity_lock_release(uuid, text, text, uuid, text)
CREATE FUNCTION public.request_entity_lock_release(p_team_id uuid, p_entity_type text, p_entity_id text, p_user_id uuid, p_user_label text DEFAULT NULL::text) RETURNS TABLE(requested boolean, locked_by uuid, locked_by_name text)
    LANGUAGE plpgsql
    AS $$
declare
  v_row tosho.entity_locks%rowtype;
begin
  select l.* into v_row
  from tosho.entity_locks as l
  where l.team_id = p_team_id
    and l.entity_type = p_entity_type
    and l.entity_id = p_entity_id;

  -- Немає лока або він уже протух — просити нема кого, забирай вільно.
  if not found or v_row.expires_at <= now() then
    return query select false, null::uuid, null::text;
    return;
  end if;

  -- Свій лок просити в себе безглуздо.
  if v_row.locked_by = p_user_id then
    return query select false, v_row.locked_by, v_row.locked_by_name;
    return;
  end if;

  -- Останній прохач перезаписує попереднього: тримачу важливо бачити, кому
  -- саме зараз потрібно, а не хто спитав першим півгодини тому.
  update tosho.entity_locks as l
  set release_requested_by = p_user_id,
      release_requested_by_name = nullif(trim(coalesce(p_user_label, '')), ''),
      release_requested_at = now(),
      updated_at = now()
  where l.id = v_row.id;

  return query select true, v_row.locked_by, v_row.locked_by_name;
end;
$$;

-- FUNCTION public role_rank(text)
CREATE FUNCTION public.role_rank(r text) RETURNS integer
    LANGUAGE sql STABLE
    AS $$
  select case r
    when 'super_admin' then 30
    when 'manager'     then 20
    when 'viewer'      then 10
    else 0
  end;
$$;

-- FUNCTION public set_push_subscriptions_updated_at()
CREATE FUNCTION public.set_push_subscriptions_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

-- FUNCTION public set_quote_number()
CREATE FUNCTION public.set_quote_number() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  if new.number is null or length(trim(new.number)) = 0 then
    new.number := public.next_quote_number(new.team_id);
  end if;
  return new;
end;
$$;

-- FUNCTION public set_quote_status(uuid, public.quote_status, text)
CREATE FUNCTION public.set_quote_status(p_quote_id uuid, p_new_status public.quote_status, p_note text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql
    AS $$
declare
  v_team_id uuid;
  v_old public.quote_status;
begin
  select team_id, status into v_team_id, v_old
  from public.quotes
  where id = p_quote_id;

  if v_team_id is null then
    raise exception 'Quote not found';
  end if;

  if not public.is_team_member(v_team_id) then
    raise exception 'Not allowed';
  end if;

  update public.quotes
  set status = p_new_status,
      sent_at = case when p_new_status = 'sent' then coalesce(sent_at, now()) else sent_at end,
      decided_at = case when p_new_status in ('approved','rejected','canceled') then coalesce(decided_at, now()) else decided_at end
  where id = p_quote_id;

  insert into public.quote_status_history(team_id, quote_id, from_status, to_status, changed_by, note)
  values (v_team_id, p_quote_id, v_old, p_new_status, auth.uid(), p_note);
end;
$$;

-- FUNCTION public set_updated_at()
CREATE FUNCTION public.set_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- FUNCTION public user_presence_stamp_server_time()
CREATE FUNCTION public.user_presence_stamp_server_time() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  -- Час пише сервер. Значення з клієнта ігнорується повністю: жодного
  -- «беремо менше з двох» — годинник, що ВІДСТАЄ, так само не має права
  -- зістарювати чужу присутність.
  new.last_seen_at := now();
  return new;
end;
$$;

-- FUNCTION tosho absence_today()
CREATE FUNCTION tosho.absence_today() RETURNS date
    LANGUAGE sql STABLE
    AS $$ select (now() at time zone 'Europe/Kyiv')::date $$;

-- FUNCTION tosho accept_workspace_invite(uuid)
CREATE FUNCTION tosho.accept_workspace_invite(p_token uuid) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public', 'auth'
    AS $$
declare
  v_inv tosho.workspace_invites%rowtype;
  v_membership_id uuid;
  v_team_id uuid;
  v_caller_email text;
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;

  select *
  into v_inv
  from tosho.workspace_invites
  where token = p_token
  limit 1;

  if v_inv.id is null then
    raise exception 'invite not found';
  end if;

  if v_inv.accepted_at is not null then
    raise exception 'invite already accepted';
  end if;

  if v_inv.expires_at < now() then
    raise exception 'invite expired';
  end if;

  -- Запрошення іменне: приймає лише власник тієї поштової скриньки.
  -- Email читаємо з auth.users, а не з claims JWT: таблиця авторитетна.
  select lower(u.email)
  into v_caller_email
  from auth.users u
  where u.id = auth.uid();

  if v_caller_email is null or v_caller_email is distinct from lower(v_inv.email) then
    raise exception 'invite email mismatch';
  end if;

  -- створюємо/оновлюємо CRM membership
  insert into tosho.memberships (workspace_id, user_id, role, job_role, created_by)
  values (v_inv.workspace_id, auth.uid(), v_inv.access_role, v_inv.job_role, auth.uid())
  on conflict (workspace_id, user_id)
  do update set
    role = excluded.role,
    job_role = excluded.job_role,
    updated_at = now()
  returning id into v_membership_id;

  -- зв'язуємо з public.team_members через team_id автора інвайту
  select tm.team_id
  into v_team_id
  from public.team_members tm
  where tm.user_id = v_inv.created_by
  limit 1;

  if v_team_id is not null then
    insert into public.team_members (team_id, user_id, role)
    values (
      v_team_id,
      auth.uid(),
      case
        when v_inv.access_role = 'owner' then 'super_admin'
        when v_inv.access_role = 'admin' then 'manager'
        else 'viewer'
      end
    )
    on conflict (team_id, user_id) do nothing;
  end if;

  update tosho.workspace_invites
  set accepted_at = now(),
      accepted_by = auth.uid()
  where id = v_inv.id;

  return v_membership_id;
end;
$$;

-- COMMENT tosho FUNCTION accept_workspace_invite(p_token uuid)
COMMENT ON FUNCTION tosho.accept_workspace_invite(p_token uuid) IS 'Приймає запрошення за токеном. Вимагає, щоб email того, хто приймає, збігався з email запрошення — інакше будь-хто з токеном міг би забрати чужу роль.';

-- TABLE tosho sample_stock_items
CREATE TABLE tosho.sample_stock_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    team_id uuid NOT NULL,
    name text NOT NULL,
    visual_ref text,
    sku text,
    category text,
    color text,
    specifications text,
    quantity_on_hand integer DEFAULT 0 NOT NULL,
    reserved_quantity integer DEFAULT 0 NOT NULL,
    unit_price numeric(12,2) DEFAULT 0 NOT NULL,
    currency text DEFAULT 'UAH'::text NOT NULL,
    location text,
    comments text,
    is_archived boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    stock_kind text DEFAULT 'sample'::text NOT NULL,
    CONSTRAINT sample_stock_items_currency_check CHECK ((currency = ANY (ARRAY['UAH'::text, 'USD'::text, 'EUR'::text]))),
    CONSTRAINT sample_stock_items_quantity_on_hand_check CHECK ((quantity_on_hand >= 0)),
    CONSTRAINT sample_stock_items_reserved_quantity_check CHECK ((reserved_quantity >= 0)),
    CONSTRAINT sample_stock_items_stock_kind_check CHECK ((stock_kind = ANY (ARRAY['sample'::text, 'supply'::text]))),
    CONSTRAINT sample_stock_items_unit_price_check CHECK ((unit_price >= (0)::numeric))
);

-- FUNCTION tosho adjust_sample_stock_item(uuid, uuid, text, integer, text)
CREATE FUNCTION tosho.adjust_sample_stock_item(p_item_id uuid, p_team_id uuid, p_movement_type text, p_quantity integer, p_comment text DEFAULT NULL::text) RETURNS tosho.sample_stock_items
    LANGUAGE plpgsql
    SET search_path TO 'tosho', 'public'
    AS $$
declare
  target_item tosho.sample_stock_items;
  previous_quantity integer;
  previous_reserved integer;
  next_quantity integer;
  next_reserved integer;
begin
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Quantity must be greater than zero';
  end if;

  if p_movement_type not in ('incoming', 'outgoing', 'reserve', 'release', 'adjustment') then
    raise exception 'Unsupported sample stock movement type: %', p_movement_type;
  end if;

  select *
  into target_item
  from tosho.sample_stock_items
  where id = p_item_id
    and team_id = p_team_id
  for update;

  if target_item.id is null then
    raise exception 'Sample stock item not found';
  end if;

  previous_quantity := target_item.quantity_on_hand;
  previous_reserved := target_item.reserved_quantity;
  next_quantity := target_item.quantity_on_hand;
  next_reserved := target_item.reserved_quantity;

  if p_movement_type = 'incoming' then
    next_quantity := target_item.quantity_on_hand + p_quantity;
  elsif p_movement_type = 'outgoing' then
    if p_quantity > target_item.quantity_on_hand - target_item.reserved_quantity then
      raise exception 'Cannot write off more than available sample quantity';
    end if;
    next_quantity := target_item.quantity_on_hand - p_quantity;
  elsif p_movement_type = 'reserve' then
    if p_quantity > target_item.quantity_on_hand - target_item.reserved_quantity then
      raise exception 'Cannot reserve more than available sample quantity';
    end if;
    next_reserved := target_item.reserved_quantity + p_quantity;
  elsif p_movement_type = 'release' then
    if p_quantity > target_item.reserved_quantity then
      raise exception 'Cannot release more than reserved sample quantity';
    end if;
    next_reserved := target_item.reserved_quantity - p_quantity;
  elsif p_movement_type = 'adjustment' then
    next_quantity := p_quantity;
    if next_reserved > next_quantity then
      next_reserved := next_quantity;
    end if;
  end if;

  update tosho.sample_stock_items
  set quantity_on_hand = next_quantity,
      reserved_quantity = next_reserved
  where id = p_item_id
    and team_id = p_team_id
  returning * into target_item;

  insert into tosho.sample_stock_movements (
    team_id,
    item_id,
    movement_type,
    quantity,
    previous_quantity_on_hand,
    next_quantity_on_hand,
    previous_reserved_quantity,
    next_reserved_quantity,
    comment,
    created_by
  )
  values (
    p_team_id,
    p_item_id,
    p_movement_type,
    p_quantity,
    previous_quantity,
    next_quantity,
    previous_reserved,
    next_reserved,
    nullif(trim(coalesce(p_comment, '')), ''),
    auth.uid()
  );

  return target_item;
end;
$$;

-- FUNCTION tosho after_workspace_insert_make_owner()
CREATE FUNCTION tosho.after_workspace_insert_make_owner() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public'
    AS $$
begin
  insert into tosho.memberships (workspace_id, user_id, role, created_by)
  values (new.id, new.created_by, 'owner', new.created_by)
  on conflict (workspace_id, user_id) do nothing;

  return new;
end;
$$;

-- FUNCTION tosho append_quote_items_to_order(uuid, uuid, jsonb)
CREATE FUNCTION tosho.append_quote_items_to_order(p_order_id uuid, p_quote_id uuid, p_items jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public', 'auth'
    AS $$
declare
  _order tosho.orders;
  _quote record;
  _item jsonb;
  _quote_item_id uuid;
  _qty numeric;
  _price numeric;
  _position integer;
  _added integer := 0;
  _total numeric;
begin
  select * into _order from tosho.orders o where o.id = p_order_id for update;
  if not found or not public.is_team_member(_order.team_id) then
    raise exception 'Замовлення не знайдено' using errcode = '42501';
  end if;

  select q.id, q.team_id, q.customer_id, q.status, upper(coalesce(nullif(btrim(q.currency), ''), 'UAH')) as currency
    into _quote
    from tosho.quotes q
   where q.id = p_quote_id;
  if not found or _quote.team_id is distinct from _order.team_id then
    raise exception 'Прорахунок не знайдено' using errcode = '42501';
  end if;

  if _quote.status is distinct from 'approved' then
    raise exception 'Додати можна лише погоджений прорахунок' using errcode = '23514';
  end if;
  if _quote.customer_id is null or _quote.customer_id is distinct from _order.customer_id then
    raise exception 'Прорахунок іншого замовника — в одне замовлення не об''єднати' using errcode = '23514';
  end if;
  if _quote.currency is distinct from upper(coalesce(nullif(btrim(_order.currency), ''), 'UAH')) then
    raise exception 'Валюта прорахунку (%) не збігається з валютою замовлення (%)', _quote.currency, _order.currency
      using errcode = '23514';
  end if;
  if _order.order_status = 'cancelled' then
    raise exception 'Замовлення скасоване' using errcode = '23514';
  end if;
  -- Запущене у виробництво замовлення вже має свою базу оплати й техкарту:
  -- нові позиції — окремим замовленням (LAUNCHED_ORDER_STATUSES у orderLaunchPath.ts).
  if _order.order_status in ('production_started', 'in_production', 'ready', 'shipped', 'completed') then
    raise exception 'Замовлення вже запущене — нові позиції оформіть окремим замовленням' using errcode = '23514';
  end if;
  if _order.invoice_number is not null then
    raise exception 'Рахунок уже виписано — додати позиції не можна' using errcode = '23514';
  end if;
  if _order.invoice_requested_at is not null then
    raise exception 'Рахунок уже запитано в бухгалтерії — додати позиції не можна' using errcode = '23514';
  end if;
  if _order.specification_signed_at is not null then
    raise exception 'СП уже підписана — додати позиції не можна' using errcode = '23514';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Виберіть хоча б одну позицію' using errcode = '22023';
  end if;

  select coalesce(max(i.position), 0) into _position from tosho.order_items i where i.order_id = _order.id;

  for _item in select * from jsonb_array_elements(p_items) loop
    _quote_item_id := (_item ->> 'quote_item_id')::uuid;
    if not exists (select 1 from tosho.quote_items qi where qi.id = _quote_item_id and qi.quote_id = _quote.id) then
      raise exception 'Позиція не належить цьому прорахунку' using errcode = '22023';
    end if;
    if exists (select 1 from tosho.order_items i where i.quote_item_id = _quote_item_id) then
      raise exception 'Позиція «%» уже в іншому замовленні', coalesce(_item ->> 'name', '')
        using errcode = '23505';
    end if;
    _qty := coalesce((_item ->> 'qty')::numeric, 0);
    _price := round(coalesce((_item ->> 'unit_price')::numeric, 0), 2);
    if _qty <= 0 then
      raise exception 'Кількість має бути більша за нуль' using errcode = '23514';
    end if;
    if _price < 0 then
      raise exception 'Ціна не може бути від''ємна' using errcode = '23514';
    end if;
    _position := _position + 1;
    insert into tosho.order_items (
      id, team_id, order_id, quote_item_id, position, name, description, qty, unit,
      unit_price, line_total, methods, catalog_model_id, image_url, thumb_url
    ) values (
      gen_random_uuid(),
      _order.team_id,
      _order.id,
      _quote_item_id,
      _position,
      coalesce(nullif(btrim(_item ->> 'name'), ''), 'Позиція без назви'),
      nullif(btrim(_item ->> 'description'), ''),
      _qty,
      nullif(btrim(_item ->> 'unit'), ''),
      _price,
      -- Сума рядка — лише з ціни й кількості, як у correct_order_invoice: line_total
      -- від клієнта не беремо, бо з нього складається orders.total.
      round(_qty * _price, 2),
      case when jsonb_typeof(_item -> 'methods') = 'array' then _item -> 'methods' else null end,
      nullif(_item ->> 'catalog_model_id', '')::uuid,
      nullif(btrim(_item ->> 'image_url'), ''),
      nullif(btrim(_item ->> 'thumb_url'), '')
    );
    _added := _added + 1;
  end loop;

  -- round: старі рядки бувають із хвостом float (19235.440000000002), а оплата
  -- порівнюється з сумою як «сплачено >= сума» — без округлення повна оплата не повна.
  select round(coalesce(sum(i.line_total), 0), 2) into _total from tosho.order_items i where i.order_id = _order.id;

  -- orders_guard_total пускає зміну суми лише під цим прапорцем (той самий,
  -- що й у виправленні рахунку): сума рахується тут із позицій, а не з клієнта.
  perform set_config('tosho.invoice_correction', 'on', true);
  update tosho.orders o
     set total = _total,
         updated_at = timezone('utc', now())
   where o.id = _order.id;
  perform set_config('tosho.invoice_correction', 'off', true);

  return jsonb_build_object('added', _added, 'total_before', _order.total, 'total_after', _total);
end;
$$;

-- FUNCTION tosho archive_activity_log(integer)
CREATE FUNCTION tosho.archive_activity_log(p_batch_limit integer DEFAULT 5000) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public', 'extensions'
    AS $$
declare
  v_batch_limit integer := greatest(coalesce(p_batch_limit, 5000), 1);
  v_archived_count integer := 0;
begin
  with retention_rules as (
    select *
    from (
      values
        ('design_task_timer'::text, interval '30 days', 'timer_noise'),
        ('app_runtime_error'::text, interval '30 days', 'runtime_errors_short_retention'),
        ('design_output_upload'::text, interval '90 days', 'file_event_archive'),
        ('design_task_attachment'::text, interval '90 days', 'file_event_archive'),
        ('design_task_status'::text, interval '180 days', 'workflow_history_archive'),
        ('design_task_assignment'::text, interval '180 days', 'workflow_history_archive'),
        ('design_task_deadline'::text, interval '180 days', 'workflow_history_archive'),
        ('design_task_estimate'::text, interval '180 days', 'workflow_history_archive'),
        ('design_task_manager'::text, interval '180 days', 'workflow_history_archive'),
        ('design_task_title'::text, interval '180 days', 'workflow_history_archive'),
        ('design_task_type'::text, interval '180 days', 'workflow_history_archive'),
        ('create_training'::text, interval '30 days', 'legacy_non_crm'),
        ('update_training'::text, interval '30 days', 'legacy_non_crm'),
        ('delete_training'::text, interval '30 days', 'legacy_non_crm'),
        ('create_match'::text, interval '30 days', 'legacy_non_crm'),
        ('update_match'::text, interval '30 days', 'legacy_non_crm')
    ) as t(action, keep_for, archive_reason)
  ),
  candidates as (
    select
      a.id,
      a.team_id,
      a.user_id,
      a.actor_name,
      a.action,
      a.entity_type,
      a.entity_id,
      a.title,
      a.href,
      a.metadata,
      a.created_at,
      timezone('utc', now()) as archived_at,
      r.archive_reason
    from public.activity_log a
    join retention_rules r on r.action = a.action
    where a.created_at < timezone('utc', now()) - r.keep_for
    order by a.created_at asc
    limit v_batch_limit
  ),
  archived as (
    insert into tosho.activity_log_archive (
      id,
      team_id,
      user_id,
      actor_name,
      action,
      entity_type,
      entity_id,
      title,
      href,
      metadata,
      created_at,
      archived_at,
      archive_reason
    )
    select
      id,
      team_id,
      user_id,
      actor_name,
      action,
      entity_type,
      entity_id,
      title,
      href,
      metadata,
      created_at,
      archived_at,
      archive_reason
    from candidates
    on conflict (id) do update
    set
      archived_at = excluded.archived_at,
      archive_reason = excluded.archive_reason
    returning id
  ),
  deleted as (
    delete from public.activity_log a
    where a.id in (select id from archived)
    returning 1
  )
  select count(*)::int into v_archived_count
  from deleted;

  return jsonb_build_object(
    'archived_count', v_archived_count,
    'batch_limit', v_batch_limit,
    'ran_at', timezone('utc', now())
  );
end;
$$;

-- FUNCTION tosho archive_activity_log_all(integer, integer)
CREATE FUNCTION tosho.archive_activity_log_all(p_batch_limit integer DEFAULT 5000, p_max_rounds integer DEFAULT 50) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public', 'extensions'
    AS $$
declare
  v_batch_limit integer := greatest(coalesce(p_batch_limit, 5000), 1);
  v_max_rounds integer := greatest(coalesce(p_max_rounds, 50), 1);
  v_round integer := 0;
  v_total integer := 0;
  v_step jsonb;
  v_step_count integer;
begin
  loop
    exit when v_round >= v_max_rounds;
    v_round := v_round + 1;
    v_step := tosho.archive_activity_log(v_batch_limit);
    v_step_count := coalesce((v_step ->> 'archived_count')::integer, 0);
    v_total := v_total + v_step_count;
    exit when v_step_count = 0;
  end loop;

  return jsonb_build_object(
    'archived_total', v_total,
    'rounds', v_round,
    'batch_limit', v_batch_limit,
    'ran_at', timezone('utc', now())
  );
end;
$$;

-- FUNCTION tosho assert_order_payment_writer(uuid)
CREATE FUNCTION tosho.assert_order_payment_writer(_team_id uuid) RETURNS void
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'tosho', 'public', 'auth'
    AS $$
begin
  if auth.uid() is null
     or not public.is_team_member(_team_id)
     or not tosho.is_order_invoice_issuer(auth.uid()) then
    raise exception 'Вносити й скасовувати оплати може бухгалтерія або СЕО' using errcode = '42501';
  end if;
end;
$$;

-- FUNCTION tosho assert_order_purchase_access(uuid, text)
CREATE FUNCTION tosho.assert_order_purchase_access(_team_id uuid, _need text) RETURNS void
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'tosho', 'public', 'auth'
    AS $$
declare
  _uid uuid := auth.uid();
begin
  if _uid is null or _team_id is null or not public.is_team_member(_team_id) then
    raise exception 'Немає доступу до закупок замовлення' using errcode = '42501';
  end if;
  if _need = 'writer' then
    if not tosho.is_order_invoice_issuer(_uid) then
      raise exception 'Закупки вносить і оплачує бухгалтерія або СЕО' using errcode = '42501';
    end if;
  elsif _need = 'receiver' then
    if not tosho.is_order_purchase_receiver(_uid) then
      raise exception 'Отримання підтверджує склад, проджект або бухгалтерія' using errcode = '42501';
    end if;
  elsif _need = 'none_marker' then
    if not tosho.is_order_purchase_none_marker(_uid) then
      raise exception 'Позначку «закупок немає» ставить бухгалтер або головбух' using errcode = '42501';
    end if;
  else
    raise exception 'Невідомий рівень доступу: %', _need using errcode = '22023';
  end if;
end;
$$;

-- FUNCTION tosho assign_order_document_numbers()
CREATE FUNCTION tosho.assign_order_document_numbers() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public'
    AS $_$
declare
  v_date date;
  v_prefix text;
  v_next integer;
  v_contract_id uuid;
  v_contract_created_at timestamptz;
begin
  -- Договір: номер за датою договору, коли його вперше створено без номера.
  if new.contract_created_at is not null
     and old.contract_created_at is null
     and nullif(btrim(coalesce(new.contract_number, '')), '') is null then
    v_date := coalesce(new.contract_date, (now() at time zone 'Europe/Kyiv')::date);
    v_prefix := to_char(v_date, 'DD/MM/YYYY') || '-';
    perform pg_advisory_xact_lock(hashtextextended('order-contract-number:' || new.team_id::text || ':' || v_prefix, 0));
    select coalesce(max(substring(o.contract_number from char_length(v_prefix) + 1)::integer), 0) + 1
      into v_next
      from tosho.orders o
     where o.team_id = new.team_id
       and o.id <> new.id
       and o.contract_number like v_prefix || '%'
       and substring(o.contract_number from char_length(v_prefix) + 1) ~ '^[0-9]{1,6}$';
    new.contract_number := v_prefix || lpad(v_next::text, 3, '0');
    new.contract_date := v_date;
  end if;

  -- СП: наступний номер у межах договору, коли СП уперше створено без номера.
  if new.specification_created_at is not null
     and old.specification_created_at is null
     and new.specification_number is null then
    -- Договір, під який іде СП: власний, інакше найсвіжіший договір того ж
    -- замовника з тією ж нашою юрособою (так само рахує orderRecords.ts).
    select o.id, o.contract_created_at
      into v_contract_id, v_contract_created_at
      from tosho.orders o
     where o.team_id = new.team_id
       and o.contract_created_at is not null
       and (
         o.id = new.id
         or (
           new.customer_id is not null
           and o.customer_id = new.customer_id
           and o.our_legal_entity_id is not distinct from new.our_legal_entity_id
         )
       )
     order by (o.id = new.id) desc, coalesce(o.contract_date, o.contract_created_at::date) desc, o.contract_created_at desc
     limit 1;

    perform pg_advisory_xact_lock(
      hashtextextended('order-specification-number:' || coalesce(v_contract_id, new.id)::text, 0)
    );
    select coalesce(max(o.specification_number), 0) + 1
      into v_next
      from tosho.orders o
     where o.team_id = new.team_id
       and o.id <> new.id
       and o.specification_number is not null
       and new.customer_id is not null
       and o.customer_id = new.customer_id
       and o.our_legal_entity_id is not distinct from new.our_legal_entity_id
       and (v_contract_created_at is null or o.specification_created_at >= v_contract_created_at);
    new.specification_number := v_next;
  end if;

  return new;
end;
$_$;

-- FUNCTION tosho audit_row_change()
CREATE FUNCTION tosho.audit_row_change() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public'
    AS $_$
declare
  v_old jsonb;
  v_new jsonb;
  v_rec jsonb;
  v_changed jsonb := '{}'::jsonb;
  v_key text;
  v_entity_id uuid;
  v_workspace uuid;
  v_team uuid;
  v_uuid_re constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  v_ignore text[] := array[
    'updated_at', 'created_at', 'last_seen_at', 'search_vector',
    'fts', 'tsv', 'last_bucket'
  ];
begin
  if tg_op = 'UPDATE' then
    v_old := to_jsonb(old);
    v_new := to_jsonb(new);
    v_rec := v_new;
    for v_key in select jsonb_object_keys(v_new) loop
      if v_key = any(v_ignore) then continue; end if;
      if v_new -> v_key is distinct from v_old -> v_key then
        v_changed := v_changed || jsonb_build_object(
          v_key, jsonb_build_object('from', v_old -> v_key, 'to', v_new -> v_key)
        );
      end if;
    end loop;
    if v_changed = '{}'::jsonb then
      return null;  -- only ignored columns moved; not worth a row
    end if;
  elsif tg_op = 'DELETE' then
    v_old := to_jsonb(old);
    v_rec := v_old;
    for v_key in select jsonb_object_keys(v_old) loop
      if v_key = any(v_ignore) then continue; end if;
      v_changed := v_changed || jsonb_build_object(
        v_key, jsonb_build_object('from', v_old -> v_key, 'to', null)
      );
    end loop;
  else  -- INSERT: record creation event without dumping every column
    v_rec := to_jsonb(new);
  end if;

  -- Guard every cast: a non-uuid PK (e.g. bigint) must never break the underlying
  -- write. Fall back to null id rather than raising inside the trigger.
  -- Tables without a uuid `id` (e.g. team_member_profiles keyed by user_id) fall
  -- back to user_id so per-person history stays queryable by entity_id.
  v_entity_id := case
    when (v_rec ->> 'id') ~* v_uuid_re then (v_rec ->> 'id')::uuid
    when (v_rec ->> 'user_id') ~* v_uuid_re then (v_rec ->> 'user_id')::uuid
    else null
  end;
  v_workspace := case when (v_rec ->> 'workspace_id') ~* v_uuid_re then (v_rec ->> 'workspace_id')::uuid else null end;
  v_team      := case when (v_rec ->> 'team_id') ~* v_uuid_re then (v_rec ->> 'team_id')::uuid else null end;

  -- Auditing must never block the underlying business write: swallow any error.
  begin
    insert into tosho.audit_log
      (workspace_id, team_id, actor_user_id, entity_type, entity_id, action, changed, created_at)
    values
      (v_workspace, v_team, auth.uid(), tg_argv[0], v_entity_id, lower(tg_op), v_changed, now());
  exception when others then
    null;
  end;

  return null;  -- AFTER trigger: return value is ignored
end;
$_$;

-- FUNCTION tosho auto_close_design_review_notifications()
CREATE FUNCTION tosho.auto_close_design_review_notifications() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform tosho.auto_close_notifications(
    '/design/' || new.id,
    array[case old.metadata->>'status'
      when 'pm_review' then 'Макет передано на перевірку PM'
      else 'Макет передано на погодження'
    end],
    'макет пішов далі'
  );
  return null;
end;
$$;

-- FUNCTION tosho auto_close_invoice_request_notifications()
CREATE FUNCTION tosho.auto_close_invoice_request_notifications() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform tosho.auto_close_notifications(
    '/orders/production/' || new.id,
    array['Рахунок на % — внести номер з BAS'],
    case when new.invoice_number is not null and old.invoice_number is null
      then 'рахунок виписано' else 'запит повернено' end
  );
  return null;
end;
$$;

-- FUNCTION tosho auto_close_markup_request_notifications()
CREATE FUNCTION tosho.auto_close_markup_request_notifications() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if exists (
    select 1 from tosho.quote_run_markup_approvals
     where quote_id = new.quote_id and status = 'pending'
  ) then
    return null;
  end if;
  perform tosho.auto_close_notifications(
    '/orders/estimates/' || new.quote_id,
    array['Ціна нижче дна — потрібне рішення'],
    case new.status
      when 'approved' then 'ціну підтверджено'
      when 'rejected' then 'ціну відхилено'
      else 'запит відкликано'
    end
  );
  return null;
end;
$$;

-- FUNCTION tosho auto_close_notifications(text, text[], text)
CREATE FUNCTION tosho.auto_close_notifications(p_href text, p_titles text[], p_reason text) RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  update public.notifications
     set read_at = timezone('utc', now()),
         metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object('auto_closed', p_reason)
   where read_at is null
     and href = p_href
     and title like any (p_titles);
$$;

-- COMMENT tosho FUNCTION auto_close_notifications(p_href text, p_titles text[], p_reason text)
COMMENT ON FUNCTION tosho.auto_close_notifications(p_href text, p_titles text[], p_reason text) IS 'Гасить непрочитані сповіщення-прохання справи (href + шаблони заголовка), ставить metadata.auto_closed. Лише для тригерів автозакриття.';

-- FUNCTION tosho auto_close_order_approval_notifications()
CREATE FUNCTION tosho.auto_close_order_approval_notifications() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform tosho.auto_close_notifications(
    '/orders/production/' || new.order_id,
    array[case new.kind
      when 'contract' then '%: погодити договір'
      when 'specification' then '%: погодити СП'
      else '%: просять запустити без умов'
    end],
    case new.status
      when 'approved' then 'погоджено'
      when 'returned' then 'повернуто'
      else 'запит відкликано'
    end
  );
  return null;
end;
$$;

-- FUNCTION tosho auto_close_payment_check_notifications()
CREATE FUNCTION tosho.auto_close_payment_check_notifications() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform tosho.auto_close_notifications(
    '/orders/production/' || new.order_id,
    array['Замовник каже, що оплатив · %'],
    'оплату внесено'
  );
  return null;
end;
$$;

-- FUNCTION tosho bot_decide_order_approval(uuid, uuid)
CREATE FUNCTION tosho.bot_decide_order_approval(p_user_id uuid, p_approval_id uuid) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO 'tosho', 'public'
    AS $$
declare
  v_caller text := current_user;
  v_row tosho.order_approvals%rowtype;
begin
  if p_user_id is null or p_approval_id is null then
    raise exception 'Немає користувача або запиту';
  end if;

  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', p_user_id, 'role', 'authenticated')::text,
    true
  );
  execute 'set local role authenticated';

  -- where status = 'pending': друге натискання або погодження з CRM тим
  -- часом дають 0 рядків, а не виняток тригера «рішення вже ухвалене».
  update tosho.order_approvals
     set status = 'approved'
   where id = p_approval_id
     and status = 'pending'
     and kind in ('contract', 'specification')
  returning * into v_row;

  execute format('set local role %I', v_caller);

  if v_row.id is null then
    return null;
  end if;

  return jsonb_build_object(
    'id', v_row.id,
    'team_id', v_row.team_id,
    'order_id', v_row.order_id,
    'kind', v_row.kind,
    'status', v_row.status,
    'requested_by', v_row.requested_by,
    'decided_by', v_row.decided_by,
    'decided_at', v_row.decided_at
  );
end;
$$;

-- FUNCTION tosho bot_submit_absence(uuid, text, date, date, text)
CREATE FUNCTION tosho.bot_submit_absence(p_user_id uuid, p_kind text, p_start date, p_end date, p_comment text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO 'tosho', 'public'
    AS $$
declare
  v_workspace uuid;
  v_is_owner boolean;
  v_status text;
  v_id uuid;
  v_start date;
  v_end date;
  v_caller text := current_user;
begin
  if p_kind not in ('vacation', 'day_off', 'sick_leave', 'wfh') then
    raise exception 'Невідомий тип відсутності';
  end if;
  if p_start is null or p_end is null or p_end < p_start then
    raise exception 'Невірний діапазон дат';
  end if;

  -- Воркспейс — із членства самої людини, не з параметрів виклику.
  select mv.workspace_id, lower(coalesce(mv.access_role::text, '')) = 'owner'
    into v_workspace, v_is_owner
  from tosho.memberships_view mv
  where mv.user_id = p_user_id
  order by mv.created_at asc, mv.workspace_id asc
  limit 1;

  if v_workspace is null then
    raise exception 'Немає доступу до воркспейсу';
  end if;

  -- Статус виводиться з типу, як і в HTTP-поданні: лікарняний — факт,
  -- решта (включно з wfh) чекає рішення. ВЛАСНИК — виняток для всіх типів:
  -- над ним керівника немає, і його pending не міг би вирішити ніхто
  -- (сам собі — заборонено, SEO заявку власника — теж).
  v_status := case
    when p_kind = 'sick_leave' or coalesce(v_is_owner, false) then 'approved'
    else 'pending'
  end;

  -- Перевтілення. set_config(…, true) — на транзакцію; SET LOCAL ROLE
  -- дозволений, бо session_user (authenticator/postgres) має членство в
  -- authenticated. Із цього моменту auth.uid() = p_user_id і діють RLS.
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', p_user_id, 'role', 'authenticated')::text,
    true
  );
  execute 'set local role authenticated';

  -- RETURNING перелічує колонки поіменно: на decision_comment грант SELECT
  -- у authenticated відкликано, і «returning *» упав би на ній.
  insert into tosho.team_absences
    (workspace_id, user_id, start_date, end_date, kind, status, comment, created_by, requested_by)
  values
    (v_workspace, p_user_id, p_start, p_end, p_kind, v_status,
     nullif(btrim(coalesce(p_comment, '')), ''), p_user_id, p_user_id)
  returning id, start_date, end_date
    into v_id, v_start, v_end;

  -- Повертаємо роль викликача (service_role на проді, postgres у psql-тестах):
  -- після нас у цій транзакції ще працює PostgREST.
  execute format('set local role %I', v_caller);

  return jsonb_build_object(
    'id', v_id,
    'workspace_id', v_workspace,
    'user_id', p_user_id,
    'start_date', v_start,
    'end_date', v_end,
    'kind', p_kind,
    'status', v_status
  );
end;
$$;

-- FUNCTION tosho broadcast_entity_lock_changed()
CREATE FUNCTION tosho.broadcast_entity_lock_changed() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
declare
  row_data tosho.entity_locks;
begin
  row_data := case when tg_op = 'DELETE' then old else new end;
  if row_data.team_id is not null then
    begin
      perform realtime.send(
        '{}'::jsonb,
        'changed',
        'tosho:' || row_data.team_id::text || ':lock:' || row_data.entity_type || ':' || row_data.entity_id,
        true
      );
    exception when others then
      raise warning 'broadcast_entity_lock_changed: %', sqlerrm;
    end;
  end if;
  return null;
end;
$$;

-- FUNCTION tosho broadcast_instagram_requests_changed()
CREATE FUNCTION tosho.broadcast_instagram_requests_changed() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
declare
  v_team uuid := coalesce(new.team_id, old.team_id);
begin
  begin
    perform realtime.send('{}'::jsonb, 'changed', 'tosho:' || v_team::text || ':instagram-requests', true);
  exception when others then
    raise warning 'broadcast_instagram_requests_changed: %', sqlerrm;
  end;
  return null;
end;
$$;

-- FUNCTION tosho broadcast_thread_changed()
CREATE FUNCTION tosho.broadcast_thread_changed() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
begin
  if new.team_id is not null and new.thread_key is not null then
    begin
      perform realtime.send(
        '{}'::jsonb,
        'changed',
        'tosho:' || new.team_id::text || ':thread:' || new.thread_key,
        true
      );
    exception when others then
      raise warning 'broadcast_thread_changed: %', sqlerrm;
    end;
  end if;
  return null;
end;
$$;

-- FUNCTION tosho can_read_all_feature_adoption()
CREATE FUNCTION tosho.can_read_all_feature_adoption() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'tosho', 'public'
    SET row_security TO 'off'
    AS $$
  select exists (
    select 1
    from tosho.memberships m
    where m.user_id = auth.uid()
      and (m.role::text = 'owner' or m.job_role::text = 'seo')
  )
  and not tosho.is_user_blocked(auth.uid());
$$;

-- FUNCTION tosho can_read_instagram_requests(uuid, text)
CREATE FUNCTION tosho.can_read_instagram_requests(p_team_id uuid, p_kind text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'tosho', 'public'
    SET row_security TO 'off'
    AS $$
  select public.is_team_member(p_team_id)
    and not tosho.is_user_blocked(auth.uid())
    and exists (
      select 1
      from tosho.memberships m
      where m.user_id = auth.uid()
        and (
          m.role::text = 'owner'
          or m.job_role::text = 'seo'
          or (
            p_kind = 'ad'
            and m.job_role::text in ('manager', 'sales_manager', 'junior_sales_manager', 'top_manager')
          )
        )
    );
$$;

-- FUNCTION tosho cancel_order_payment(uuid, text)
CREATE FUNCTION tosho.cancel_order_payment(p_payment_id uuid, p_reason text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public', 'auth'
    AS $$
declare
  _payment tosho.finance_payments;
  _reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  select * into _payment from tosho.finance_payments where id = p_payment_id for update;
  if not found or _payment.order_id is null then
    raise exception 'Платіж не знайдено' using errcode = '22023';
  end if;
  perform tosho.assert_order_payment_writer(_payment.team_id);
  if _payment.cancelled_at is not null then
    raise exception 'Платіж уже скасовано' using errcode = '22023';
  end if;
  if _reason is null then
    raise exception 'Вкажіть причину скасування' using errcode = '22023';
  end if;

  perform set_config('tosho.payment_sync', 'on', true);
  update tosho.finance_payments
     set cancelled_at = timezone('utc', now()),
         cancelled_by = auth.uid(),
         cancel_reason = left(_reason, 500)
   where id = p_payment_id;
  perform set_config('tosho.payment_sync', 'off', true);

  return tosho.order_payment_summary(_payment.order_id);
end;
$$;

-- FUNCTION tosho cancel_order_purchase_payment(uuid, text)
CREATE FUNCTION tosho.cancel_order_purchase_payment(p_id uuid, p_reason text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public', 'auth'
    AS $$
declare
  _row tosho.order_purchases;
  _reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  select * into _row from tosho.order_purchases where id = p_id for update;
  if not found then
    raise exception 'Закупку не знайдено' using errcode = '22023';
  end if;
  perform tosho.assert_order_purchase_access(_row.team_id, 'writer');
  if _row.expense_id is null then
    raise exception 'Закупку не оплачено' using errcode = '22023';
  end if;
  if _reason is null then
    raise exception 'Вкажіть причину скасування' using errcode = '22023';
  end if;
  if char_length(_reason) > 200 then
    raise exception 'Причина скасування — до 200 символів' using errcode = '22023';
  end if;

  perform set_config('tosho.purchase_sync', 'on', true);
  update tosho.order_purchases
     set expense_id = null, paid_on = null, paid_amount = null
   where id = p_id;
  delete from tosho.finance_expenses where id = _row.expense_id;
  perform set_config('tosho.purchase_sync', 'off', true);

  perform tosho.log_order_purchase_event(_row.order_id, 'Скасовано оплату закупки: ' || _reason);
end;
$$;

-- FUNCTION tosho capture_admin_observability_snapshot(uuid)
CREATE FUNCTION tosho.capture_admin_observability_snapshot(p_team_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public', 'extensions'
    SET statement_timeout TO '60s'
    AS $_$
declare
  actor_id uuid := auth.uid();
  actor_role text;
  effective_team_id uuid;
  local_today date := (timezone('Europe/Kiev', now()))::date;
  local_day_start timestamptz := ((timezone('Europe/Kiev', now()))::date::timestamp at time zone 'Europe/Kiev');
  local_day_end timestamptz := (((timezone('Europe/Kiev', now()))::date + 1)::timestamp at time zone 'Europe/Kiev');
  stats_record record;
  db_size_bytes bigint := 0;
  attachments_bytes bigint := 0;
  avatars_bytes bigint := 0;
  storage_today_bytes_value bigint := 0;
  storage_today_objects_value integer := 0;
  quote_attachments_today_value integer := 0;
  design_tasks_today_value integer := 0;
  design_task_attachments_today_value integer := 0;
  design_output_uploads_today_value integer := 0;
  design_output_selection_today_value integer := 0;
  attachment_possible_orphan_original_count_value integer := 0;
  attachment_possible_orphan_original_bytes_value bigint := 0;
  attachment_missing_variants_count_value integer := 0;
  attachment_safe_reclaimable_count_value integer := 0;
  attachment_safe_reclaimable_bytes_value bigint := 0;
  top_tables_json jsonb := '[]'::jsonb;
  dead_tuple_tables_json jsonb := '[]'::jsonb;
  bucket_sizes_json jsonb := '[]'::jsonb;
  storage_today_breakdown_json jsonb := '[]'::jsonb;
  attachment_orphan_top_folders_json jsonb := '[]'::jsonb;
  attachment_orphan_by_extension_json jsonb := '[]'::jsonb;
  top_activity_log_queries_json jsonb := '[]'::jsonb;
  top_quote_attachment_queries_json jsonb := '[]'::jsonb;
  snapshot_row tosho.admin_observability_snapshots;
begin
  if actor_id is null then
    raise exception 'Authentication required';
  end if;

  select mv.access_role
  into actor_role
  from tosho.memberships_view mv
  where mv.workspace_id = p_team_id
    and mv.user_id = actor_id
  limit 1;

  if coalesce(actor_role, '') not in ('owner', 'admin') then
    raise exception 'Only workspace owners or admins can capture observability snapshots';
  end if;

  select tm.team_id
  into effective_team_id
  from public.team_members tm
  join tosho.memberships_view mv on mv.user_id = tm.user_id
  where mv.workspace_id = p_team_id
  limit 1;

  if effective_team_id is null then
    effective_team_id := p_team_id;
  end if;

  select pg_database_size(current_database()) into db_size_bytes;

  select
    numbackends,
    xact_commit,
    xact_rollback,
    blks_read,
    blks_hit,
    tup_returned,
    tup_fetched,
    tup_inserted,
    tup_updated,
    tup_deleted,
    conflicts,
    temp_files,
    temp_bytes,
    deadlocks
  into stats_record
  from pg_stat_database
  where datname = current_database();

  select coalesce(sum(coalesce((o.metadata->>'size')::bigint, 0)), 0)
  into attachments_bytes
  from storage.objects o
  where o.bucket_id = 'attachments';

  select coalesce(sum(coalesce((o.metadata->>'size')::bigint, 0)), 0)
  into avatars_bytes
  from storage.objects o
  where o.bucket_id = 'avatars';

  select
    coalesce(sum(coalesce((o.metadata->>'size')::bigint, 0)), 0),
    count(*)
  into storage_today_bytes_value, storage_today_objects_value
  from storage.objects o
  where o.created_at >= local_day_start
    and o.created_at < local_day_end;

  select coalesce(jsonb_agg(row_to_json(bucket_row) order by bucket_row.bytes desc), '[]'::jsonb)
  into bucket_sizes_json
  from (
    select
      o.bucket_id,
      coalesce(sum(coalesce((o.metadata->>'size')::bigint, 0)), 0) as bytes,
      count(*)::integer as object_count
    from storage.objects o
    group by o.bucket_id
  ) as bucket_row;

  select coalesce(jsonb_agg(row_to_json(day_row) order by day_row.bytes desc), '[]'::jsonb)
  into storage_today_breakdown_json
  from (
    select
      o.bucket_id,
      coalesce(sum(coalesce((o.metadata->>'size')::bigint, 0)), 0) as bytes,
      count(*)::integer as object_count
    from storage.objects o
    where o.created_at >= local_day_start
      and o.created_at < local_day_end
    group by o.bucket_id
  ) as day_row;

  select count(*)::integer
  into quote_attachments_today_value
  from storage.objects o
  where o.bucket_id = 'attachments'
    and o.name like 'teams/' || effective_team_id::text || '/quote-attachments/%'
    and lower(o.name) not like '%__thumb.%'
    and lower(o.name) not like '%__preview.%'
    and o.created_at >= local_day_start
    and o.created_at < local_day_end;

  select count(*)::integer
  into design_tasks_today_value
  from public.activity_log al
  where al.team_id = effective_team_id
    and (
      al.action = 'design_task_created'
      or (
        al.action = 'design_task'
        and coalesce(al.metadata->>'source', '') in ('design_task_created_manual', 'design_task_created')
      )
    )
    and al.created_at >= local_day_start
    and al.created_at < local_day_end;

  select coalesce(sum(
    1
  ), 0)::integer
  into design_task_attachments_today_value
  from storage.objects o
  where o.bucket_id = 'attachments'
    and o.name like 'teams/' || effective_team_id::text || '/design-brief-files/%'
    and lower(o.name) not like '%__thumb.%'
    and lower(o.name) not like '%__preview.%'
    and o.created_at >= local_day_start
    and o.created_at < local_day_end;

  select count(*)::integer
  into design_output_uploads_today_value
  from storage.objects o
  where o.bucket_id = 'attachments'
    and o.name like 'teams/' || effective_team_id::text || '/design-outputs/%'
    and lower(o.name) not like '%__thumb.%'
    and lower(o.name) not like '%__preview.%'
    and o.created_at >= local_day_start
    and o.created_at < local_day_end;

  select count(*)::integer
  into design_output_selection_today_value
  from public.activity_log al
  where al.team_id = effective_team_id
    and al.action = 'design_output_selection'
    and al.created_at >= local_day_start
    and al.created_at < local_day_end;

  with referenced_from_quotes as (
    select
      case
        when qa.storage_path like 'teams/%' then qa.storage_path
        when qa.storage_path ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/' then 'teams/' || qa.storage_path
        else qa.storage_path
      end as storage_path,
      qa.file_name,
      qa.mime_type
    from tosho.quote_attachments qa
    where qa.storage_bucket = 'attachments'
      and qa.team_id = effective_team_id
      and qa.storage_path is not null
      and lower(qa.storage_path) not like '%__thumb.%'
      and lower(qa.storage_path) not like '%__preview.%'
  ),
  referenced_from_activity_array as (
    select
      case
        when elem->>'storage_path' like 'teams/%' then elem->>'storage_path'
        when elem->>'storage_path' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/' then 'teams/' || (elem->>'storage_path')
        else elem->>'storage_path'
      end as storage_path,
      elem->>'file_name' as file_name,
      elem->>'mime_type' as mime_type
    from public.activity_log al
    cross join lateral jsonb_array_elements(
      coalesce(al.metadata->'standalone_brief_files', '[]'::jsonb) ||
      coalesce(al.metadata->'design_output_files', '[]'::jsonb)
    ) as elem
    where al.team_id = effective_team_id
      and al.action = 'design_task'
      and coalesce(elem->>'storage_bucket', '') = 'attachments'
  ),
  referenced_from_activity_selected as (
    select
      case
        when storage_path like 'teams/%' then storage_path
        when storage_path ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/' then 'teams/' || storage_path
        else storage_path
      end as storage_path,
      file_name,
      mime_type
    from (
      select
        al.metadata->>'selected_design_output_storage_path' as storage_path,
        al.metadata->>'selected_design_output_file_name' as file_name,
        al.metadata->>'selected_design_output_mime_type' as mime_type,
        al.metadata->>'selected_design_output_storage_bucket' as storage_bucket
      from public.activity_log al
      where al.team_id = effective_team_id
        and al.action = 'design_task'
      union all
      select
        al.metadata->>'selected_visual_output_storage_path',
        al.metadata->>'selected_visual_output_file_name',
        al.metadata->>'selected_visual_output_mime_type',
        al.metadata->>'selected_visual_output_storage_bucket'
      from public.activity_log al
      where al.team_id = effective_team_id
        and al.action = 'design_task'
      union all
      select
        al.metadata->>'selected_layout_output_storage_path',
        al.metadata->>'selected_layout_output_file_name',
        al.metadata->>'selected_layout_output_mime_type',
        al.metadata->>'selected_layout_output_storage_bucket'
      from public.activity_log al
      where al.team_id = effective_team_id
        and al.action = 'design_task'
    ) selected_refs
    where coalesce(storage_bucket, '') = 'attachments'
      and coalesce(storage_path, '') <> ''
  ),
  referenced_originals as (
    select distinct storage_path, file_name, mime_type
    from (
      select * from referenced_from_quotes
      union all
      select * from referenced_from_activity_array
      union all
      select * from referenced_from_activity_selected
    ) refs
    where coalesce(storage_path, '') <> ''
  ),
  previewable_originals as (
    select distinct storage_path
    from referenced_originals
    where
      lower(storage_path) ~ '\.(pdf|tif|tiff|png|jpg|jpeg|webp|gif|bmp)$'
      or lower(coalesce(file_name, '')) ~ '\.(pdf|tif|tiff|png|jpg|jpeg|webp|gif|bmp)$'
      or lower(coalesce(mime_type, '')) in (
        'application/pdf',
        'image/tiff',
        'image/png',
        'image/jpeg',
        'image/webp',
        'image/gif',
        'image/bmp'
      )
  ),
  attachment_objects as (
    select
      o.name,
      coalesce((o.metadata->>'size')::bigint, 0) as size_bytes
    from storage.objects o
    where o.bucket_id = 'attachments'
      and o.name like 'teams/' || effective_team_id::text || '/%'
  ),
  orphan_originals as (
    select
      ao.name,
      ao.size_bytes,
      case
        when regexp_replace(ao.name, '^teams/[^/]+/', '') = '' then '(root)'
        else split_part(regexp_replace(ao.name, '^teams/[^/]+/', ''), '/', 1) ||
          case
            when split_part(regexp_replace(ao.name, '^teams/[^/]+/', ''), '/', 2) <> '' then '/' || split_part(regexp_replace(ao.name, '^teams/[^/]+/', ''), '/', 2)
            else ''
          end
      end as top_folder,
      coalesce(nullif(lower(substring(ao.name from '\.([^.]+)$')), ''), '(no-ext)') as extension
    from attachment_objects ao
    where lower(ao.name) not like '%__thumb.%'
      and lower(ao.name) not like '%__preview.%'
      and not exists (
        select 1
        from referenced_originals ro
        where ro.storage_path = ao.name
      )
  ),
  expected_derivatives as (
    select regexp_replace(po.storage_path, '(\.[^.]+)?$', '') || '__thumb.webp' as path from previewable_originals po
    union all
    select regexp_replace(po.storage_path, '(\.[^.]+)?$', '') || '__thumb.png' as path from previewable_originals po
    union all
    select regexp_replace(po.storage_path, '(\.[^.]+)?$', '') || '__preview.webp' as path from previewable_originals po
    union all
    select regexp_replace(po.storage_path, '(\.[^.]+)?$', '') || '__preview.png' as path from previewable_originals po
  ),
  orphan_derivatives as (
    select ao.name, ao.size_bytes
    from attachment_objects ao
    where (lower(ao.name) like '%__thumb.%' or lower(ao.name) like '%__preview.%')
      and not exists (
        select 1
        from expected_derivatives ed
        where ed.path = ao.name
      )
  ),
  -- ВАЖЛИВО: рівність по одному виразу в кожному NOT EXISTS, щоб планер міг
  -- узяти hash anti join. Форма `ao.name in (expr1, expr2)` змушувала nested
  -- loop з ~15 млн обчислень regexp_replace і зростала квадратично з даними
  -- (67s на ~2k оригіналів — RPC вбивався ролевим statement_timeout).
  missing_variant_candidates as (
    select
      po.storage_path,
      variant_name.variant,
      regexp_replace(po.storage_path, '(\.[^.]+)?$', '') || '__' || variant_name.variant as expected_base
    from previewable_originals po
    cross join (values ('thumb'), ('preview')) as variant_name(variant)
  ),
  missing_variants as (
    select mvc.storage_path, mvc.variant
    from missing_variant_candidates mvc
    where not exists (
      select 1
      from attachment_objects ao
      where ao.name = mvc.expected_base || '.webp'
    )
    and not exists (
      select 1
      from attachment_objects ao
      where ao.name = mvc.expected_base || '.png'
    )
  )
  select
    (select count(*)::integer from orphan_originals),
    (select coalesce(sum(size_bytes), 0) from orphan_originals),
    (select count(*)::integer from orphan_derivatives),
    (select coalesce(sum(size_bytes), 0) from orphan_derivatives),
    (select count(*)::integer from missing_variants),
    (
      select coalesce(jsonb_agg(row_to_json(folder_row) order by folder_row.bytes desc), '[]'::jsonb)
      from (
        select
          top_folder as key,
          count(*)::integer as count,
          coalesce(sum(size_bytes), 0) as bytes
        from orphan_originals
        group by top_folder
        order by sum(size_bytes) desc
        limit 10
      ) as folder_row
    ),
    (
      select coalesce(jsonb_agg(row_to_json(extension_row) order by extension_row.bytes desc), '[]'::jsonb)
      from (
        select
          extension as key,
          count(*)::integer as count,
          coalesce(sum(size_bytes), 0) as bytes
        from orphan_originals
        group by extension
        order by sum(size_bytes) desc
        limit 10
      ) as extension_row
    )
  into
    attachment_possible_orphan_original_count_value,
    attachment_possible_orphan_original_bytes_value,
    attachment_safe_reclaimable_count_value,
    attachment_safe_reclaimable_bytes_value,
    attachment_missing_variants_count_value,
    attachment_orphan_top_folders_json,
    attachment_orphan_by_extension_json;

  select coalesce(jsonb_agg(row_to_json(size_row) order by size_row.total_bytes desc), '[]'::jsonb)
  into top_tables_json
  from (
    select
      ns.nspname as schema_name,
      cls.relname as table_name,
      pg_total_relation_size(cls.oid) as total_bytes,
      pg_size_pretty(pg_total_relation_size(cls.oid)) as pretty_size,
      stat.n_live_tup::bigint as live_rows
    from pg_class cls
    join pg_namespace ns on ns.oid = cls.relnamespace
    left join pg_stat_user_tables stat on stat.relid = cls.oid
    where cls.relkind = 'r'
      and ns.nspname not in ('pg_catalog', 'information_schema')
    order by pg_total_relation_size(cls.oid) desc
    limit 8
  ) as size_row;

  select coalesce(jsonb_agg(row_to_json(dead_row) order by dead_row.dead_rows desc), '[]'::jsonb)
  into dead_tuple_tables_json
  from (
    select
      stat.schemaname as schema_name,
      stat.relname as table_name,
      stat.n_live_tup::bigint as live_rows,
      stat.n_dead_tup::bigint as dead_rows,
      case
        when coalesce(stat.n_live_tup, 0) + coalesce(stat.n_dead_tup, 0) = 0 then 0
        else round((stat.n_dead_tup::numeric / (stat.n_live_tup + stat.n_dead_tup)::numeric) * 100, 2)
      end as dead_ratio
    from pg_stat_user_tables stat
    order by stat.n_dead_tup desc
    limit 8
  ) as dead_row;

  if exists (select 1 from pg_extension where extname = 'pg_stat_statements') then
    select coalesce(jsonb_agg(row_to_json(query_row) order by query_row.total_exec_time_ms desc), '[]'::jsonb)
    into top_activity_log_queries_json
    from (
      select
        left(regexp_replace(query, '\s+', ' ', 'g'), 180) as query_text,
        calls::bigint as calls,
        round(total_exec_time::numeric, 2) as total_exec_time_ms,
        round(mean_exec_time::numeric, 2) as mean_exec_time_ms
      from pg_stat_statements
      where lower(query) like '%activity_log%'
      order by total_exec_time desc
      limit 6
    ) as query_row;

    select coalesce(jsonb_agg(row_to_json(query_row) order by query_row.total_exec_time_ms desc), '[]'::jsonb)
    into top_quote_attachment_queries_json
    from (
      select
        left(regexp_replace(query, '\s+', ' ', 'g'), 180) as query_text,
        calls::bigint as calls,
        round(total_exec_time::numeric, 2) as total_exec_time_ms,
        round(mean_exec_time::numeric, 2) as mean_exec_time_ms
      from pg_stat_statements
      where lower(query) like '%quote_attachments%'
      order by total_exec_time desc
      limit 6
    ) as query_row;
  end if;

  insert into tosho.admin_observability_snapshots (
    team_id,
    captured_at,
    captured_for_date,
    captured_by,
    database_size_bytes,
    attachments_bucket_bytes,
    avatars_bucket_bytes,
    storage_today_bytes,
    storage_today_objects,
    quote_attachments_today,
    design_tasks_today,
    design_task_attachments_today,
    design_output_uploads_today,
    design_output_selection_today,
    attachment_possible_orphan_original_count,
    attachment_possible_orphan_original_bytes,
    attachment_missing_variants_count,
    attachment_safe_reclaimable_count,
    attachment_safe_reclaimable_bytes,
    database_stats,
    top_tables,
    dead_tuple_tables,
    bucket_sizes,
    storage_today_breakdown,
    attachment_orphan_top_folders,
    attachment_orphan_by_extension,
    top_activity_log_queries,
    top_quote_attachment_queries,
    updated_at
  ) values (
    p_team_id,
    timezone('utc', now()),
    local_today,
    actor_id,
    coalesce(db_size_bytes, 0),
    coalesce(attachments_bytes, 0),
    coalesce(avatars_bytes, 0),
    coalesce(storage_today_bytes_value, 0),
    coalesce(storage_today_objects_value, 0),
    coalesce(quote_attachments_today_value, 0),
    coalesce(design_tasks_today_value, 0),
    coalesce(design_task_attachments_today_value, 0),
    coalesce(design_output_uploads_today_value, 0),
    coalesce(design_output_selection_today_value, 0),
    coalesce(attachment_possible_orphan_original_count_value, 0),
    coalesce(attachment_possible_orphan_original_bytes_value, 0),
    coalesce(attachment_missing_variants_count_value, 0),
    coalesce(attachment_safe_reclaimable_count_value, 0),
    coalesce(attachment_safe_reclaimable_bytes_value, 0),
    jsonb_build_object(
      'numbackends', coalesce(stats_record.numbackends, 0),
      'xact_commit', coalesce(stats_record.xact_commit, 0),
      'xact_rollback', coalesce(stats_record.xact_rollback, 0),
      'blks_read', coalesce(stats_record.blks_read, 0),
      'blks_hit', coalesce(stats_record.blks_hit, 0),
      'tup_returned', coalesce(stats_record.tup_returned, 0),
      'tup_fetched', coalesce(stats_record.tup_fetched, 0),
      'tup_inserted', coalesce(stats_record.tup_inserted, 0),
      'tup_updated', coalesce(stats_record.tup_updated, 0),
      'tup_deleted', coalesce(stats_record.tup_deleted, 0),
      'conflicts', coalesce(stats_record.conflicts, 0),
      'temp_files', coalesce(stats_record.temp_files, 0),
      'temp_bytes', coalesce(stats_record.temp_bytes, 0),
      'deadlocks', coalesce(stats_record.deadlocks, 0)
    ),
    top_tables_json,
    dead_tuple_tables_json,
    bucket_sizes_json,
    storage_today_breakdown_json,
    attachment_orphan_top_folders_json,
    attachment_orphan_by_extension_json,
    top_activity_log_queries_json,
    top_quote_attachment_queries_json,
    timezone('utc', now())
  )
  on conflict (team_id, captured_for_date)
  do update set
    captured_at = excluded.captured_at,
    captured_by = excluded.captured_by,
    database_size_bytes = excluded.database_size_bytes,
    attachments_bucket_bytes = excluded.attachments_bucket_bytes,
    avatars_bucket_bytes = excluded.avatars_bucket_bytes,
    storage_today_bytes = excluded.storage_today_bytes,
    storage_today_objects = excluded.storage_today_objects,
    quote_attachments_today = excluded.quote_attachments_today,
    design_tasks_today = excluded.design_tasks_today,
    design_task_attachments_today = excluded.design_task_attachments_today,
    design_output_uploads_today = excluded.design_output_uploads_today,
    design_output_selection_today = excluded.design_output_selection_today,
    attachment_possible_orphan_original_count = excluded.attachment_possible_orphan_original_count,
    attachment_possible_orphan_original_bytes = excluded.attachment_possible_orphan_original_bytes,
    attachment_missing_variants_count = excluded.attachment_missing_variants_count,
    attachment_safe_reclaimable_count = excluded.attachment_safe_reclaimable_count,
    attachment_safe_reclaimable_bytes = excluded.attachment_safe_reclaimable_bytes,
    database_stats = excluded.database_stats,
    top_tables = excluded.top_tables,
    dead_tuple_tables = excluded.dead_tuple_tables,
    bucket_sizes = excluded.bucket_sizes,
    storage_today_breakdown = excluded.storage_today_breakdown,
    attachment_orphan_top_folders = excluded.attachment_orphan_top_folders,
    attachment_orphan_by_extension = excluded.attachment_orphan_by_extension,
    top_activity_log_queries = excluded.top_activity_log_queries,
    top_quote_attachment_queries = excluded.top_quote_attachment_queries,
    updated_at = timezone('utc', now())
  returning * into snapshot_row;

  return jsonb_build_object(
    'id', snapshot_row.id,
    'team_id', snapshot_row.team_id,
    'captured_for_date', snapshot_row.captured_for_date,
    'captured_at', snapshot_row.captured_at
  );
end;
$_$;

-- FUNCTION tosho capture_observability_snapshot_scheduled()
CREATE FUNCTION tosho.capture_observability_snapshot_scheduled() RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public', 'extensions'
    SET statement_timeout TO '120s'
    AS $$
declare
  v_owner uuid;
  v_workspace uuid;
  v_result jsonb;
begin
  -- Власник workspace — від його імені й робимо знімок. Якщо власників кілька,
  -- беремо стабільно першого, щоб captured_by не стрибав день у день.
  select mv.user_id, mv.workspace_id
    into v_owner, v_workspace
  from tosho.memberships_view mv
  where mv.access_role = 'owner'
  order by mv.user_id
  limit 1;

  if v_owner is null or v_workspace is null then
    raise warning 'capture_observability_snapshot_scheduled: власника не знайдено, знімок пропущено';
    return null;
  end if;

  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', v_owner, 'role', 'authenticated')::text,
    true  -- лише на цю транзакцію
  );

  select tosho.capture_admin_observability_snapshot(v_workspace) into v_result;
  return v_result;
end;
$$;

-- COMMENT tosho FUNCTION capture_observability_snapshot_scheduled()
COMMENT ON FUNCTION tosho.capture_observability_snapshot_scheduled() IS 'Щоденний знімок Observability для pg_cron. Заявляє claims власника, бо capture_* вимагає auth.uid().';

-- FUNCTION tosho catalog_methods_bind_directory()
CREATE FUNCTION tosho.catalog_methods_bind_directory() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'tosho', 'pg_catalog'
    AS $$
declare
  v_norm text;
  v_id uuid;
  v_canonical text;
begin
  if new.directory_id is null then
    v_norm := tosho.normalize_method_name(new.name);
    if v_norm is null then
      raise exception 'Назва методу не може бути порожньою';
    end if;

    select id into v_id from tosho.method_directory
    where team_id = new.team_id and normalized_name = v_norm;

    if v_id is null then
      insert into tosho.method_directory (team_id, name)
      values (new.team_id, btrim(regexp_replace(new.name, '\s+', ' ', 'g')))
      on conflict (team_id, normalized_name) do update set updated_at = now()
      returning id into v_id;
    end if;

    new.directory_id := v_id;
  end if;

  select name into v_canonical from tosho.method_directory where id = new.directory_id;

  -- Спроба перейменувати метод «на місці» більше не має сенсу: назва спільна.
  -- Мовчки ігнорувати таке — найгірший варіант (форма показала б успіх, а в базі
  -- нічого), тож падаємо з поясненням. Нова форма каталогу перейменовує довідник.
  --
  -- Звірка саме з назвою довідника, а не просто «name змінився»: інакше під цей
  -- виняток потрапляє і власне розсилання нової назви тригером
  -- method_directory_sync_name, і перейменування в довіднику стає неможливим.
  -- Саме на цьому воно й зламалось при першій перевірці.
  if tg_op = 'UPDATE'
     and new.directory_id = old.directory_id
     and new.name is distinct from old.name
     and new.name is distinct from v_canonical then
    raise exception 'Назва методу нанесення тепер спільна для всієї CRM: перейменування робиться в довіднику методів (tosho.method_directory), а не в окремому виді товару.'
      using errcode = 'check_violation';
  end if;

  new.name := v_canonical;
  return new;
end;
$$;

-- FUNCTION tosho confirm_order_purchase_receipt(uuid, date, numeric, text, text)
CREATE FUNCTION tosho.confirm_order_purchase_receipt(p_id uuid, p_received_on date, p_received_qty numeric, p_doc_kind text, p_doc_number text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public', 'auth'
    AS $$
declare
  _row tosho.order_purchases;
  _today date := (now() at time zone 'Europe/Kyiv')::date;
  _doc_number text := nullif(btrim(coalesce(p_doc_number, '')), '');
begin
  select * into _row from tosho.order_purchases where id = p_id for update;
  if not found then
    raise exception 'Закупку не знайдено' using errcode = '22023';
  end if;
  perform tosho.assert_order_purchase_access(_row.team_id, 'receiver');
  if p_received_on is null or p_received_on > _today then
    raise exception 'Дата отримання не може бути порожньою чи в майбутньому' using errcode = '22023';
  end if;
  if p_received_qty is null or p_received_qty <= 0 then
    raise exception 'Отримана кількість має бути більшою за нуль' using errcode = '22023';
  end if;
  if p_doc_kind is null or p_doc_kind not in ('waybill', 'act') then
    raise exception 'Оберіть документ постачальника: ВН або акт' using errcode = '22023';
  end if;
  if _doc_number is null then
    raise exception 'Вкажіть номер документа постачальника' using errcode = '22023';
  end if;

  update tosho.order_purchases
     set received_on = p_received_on,
         received_qty = p_received_qty,
         received_doc_kind = p_doc_kind,
         received_doc_number = left(_doc_number, 100),
         received_by = auth.uid(),
         received_at = timezone('utc', now())
   where id = p_id;
end;
$$;

-- FUNCTION tosho correct_order_invoice(uuid, jsonb, text, date, uuid[])
CREATE FUNCTION tosho.correct_order_invoice(p_order_id uuid, p_items jsonb, p_invoice_number text, p_invoice_date date, p_removed_item_ids uuid[] DEFAULT '{}'::uuid[]) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public', 'auth'
    AS $$
declare
  _order tosho.orders;
  _item jsonb;
  _qty numeric;
  _price numeric;
  _number text := nullif(btrim(coalesce(p_invoice_number, '')), '');
  _removed_ids uuid[] := coalesce(p_removed_item_ids, '{}');
  _removed jsonb := '[]'::jsonb;
  _total numeric;
begin
  select * into _order from tosho.orders o where o.id = p_order_id for update;
  if not found or not public.is_team_member(_order.team_id) then
    raise exception 'Замовлення не знайдено' using errcode = '42501';
  end if;
  if not tosho.is_order_invoice_issuer(auth.uid()) then
    raise exception 'Рахунок виправляє бухгалтерія або СЕО' using errcode = '42501';
  end if;
  -- Запит, що чекає бухгалтера: invoice_requested_at стоїть, номера ще немає
  -- («Повернути менеджеру» знімає invoice_requested_at).
  if _order.invoice_number is null and _order.invoice_requested_at is null then
    raise exception 'Рахунок ще не просили — ціну й кількість бухгалтер міняє на запиті рахунку' using errcode = '23514';
  end if;
  if _order.specification_signed_at is not null then
    raise exception 'СП уже підписана — зміна ціни потребує нової СП' using errcode = '23514';
  end if;
  if exists (select 1 from tosho.finance_payments p where p.order_id = _order.id and p.cancelled_at is null) then
    raise exception 'За рахунком уже є оплата — виправлення поки не підтримується' using errcode = '23514';
  end if;
  if _number is null or p_invoice_date is null then
    raise exception 'Вкажіть номер і дату рахунку з BAS' using errcode = '23514';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'Немає позицій для виправлення' using errcode = '22023';
  end if;

  if cardinality(_removed_ids) > 0 then
    if _order.order_status in ('production_started', 'in_production', 'ready', 'shipped', 'completed') then
      raise exception 'Замовлення вже запущене — позиції з нього не прибираються' using errcode = '23514';
    end if;
    if exists (
      select 1 from unnest(_removed_ids) r(id)
       where not exists (select 1 from tosho.order_items i where i.id = r.id and i.order_id = _order.id)
    ) then
      raise exception 'Позиція не належить цьому замовленню' using errcode = '22023';
    end if;
    if not exists (
      select 1 from tosho.order_items i where i.order_id = _order.id and i.id <> all (_removed_ids)
    ) then
      raise exception 'Останню позицію не прибрати — рахунок без позицій це скасування' using errcode = '23514';
    end if;
    if exists (select 1 from tosho.order_purchases p where p.order_item_id = any (_removed_ids)) then
      raise exception 'По позиції вже є закупівля — спершу приберіть закупівлю' using errcode = '23514';
    end if;
    if exists (
      select 1 from jsonb_array_elements(p_items) e
       where (e ->> 'id')::uuid = any (_removed_ids)
    ) then
      raise exception 'Позицію не можна водночас прибрати й виправити' using errcode = '22023';
    end if;
  end if;

  perform set_config('tosho.invoice_correction', 'on', true);

  if cardinality(_removed_ids) > 0 then
    select coalesce(jsonb_agg(jsonb_build_object(
             'name', coalesce(nullif(btrim(i.document_name), ''), i.name),
             'line_total', i.line_total
           ) order by i.position), '[]'::jsonb)
      into _removed
      from tosho.order_items i
     where i.order_id = _order.id and i.id = any (_removed_ids);

    delete from tosho.order_items i where i.order_id = _order.id and i.id = any (_removed_ids);

    -- Номери рядків підряд: «№» у рахунку й СП береться з position.
    update tosho.order_items i
       set position = r.rn
      from (
        select x.id, row_number() over (order by x.position, x.created_at) as rn
          from tosho.order_items x
         where x.order_id = _order.id
      ) r
     where i.id = r.id and i.position is distinct from r.rn;
  end if;

  for _item in select * from jsonb_array_elements(p_items) loop
    _qty := (_item ->> 'qty')::numeric;
    _price := (_item ->> 'unit_price')::numeric;
    if _qty is null or _qty <= 0 then
      raise exception 'Кількість має бути більша за нуль' using errcode = '23514';
    end if;
    if _price is null or _price <= 0 then
      raise exception 'Ціна має бути більша за нуль' using errcode = '23514';
    end if;
    update tosho.order_items i
       set qty = _qty,
           unit_price = round(_price, 2),
           line_total = round(_qty * round(_price, 2), 2)
     where i.id = (_item ->> 'id')::uuid
       and i.order_id = _order.id;
    if not found then
      raise exception 'Позиція не належить цьому замовленню' using errcode = '22023';
    end if;
  end loop;

  select round(coalesce(sum(i.line_total), 0), 2) into _total from tosho.order_items i where i.order_id = _order.id;

  -- Номер і дату перевіряє й нормалізує тригер orders_invoice_flow; дубль у
  -- межах року ловить orders_invoice_number_year_uniq (23505).
  update tosho.orders o
     set total = _total,
         invoice_number = _number,
         invoice_date = p_invoice_date,
         updated_at = timezone('utc', now())
   where o.id = _order.id;

  perform set_config('tosho.invoice_correction', 'off', true);

  return jsonb_build_object(
    'total_before', _order.total,
    'total_after', _total,
    'number_before', _order.invoice_number,
    'number_after', _number,
    'date_before', _order.invoice_date,
    'date_after', p_invoice_date,
    'removed', _removed
  );
end;
$$;

-- FUNCTION tosho count_absence_business_days(uuid, date, date)
CREATE FUNCTION tosho.count_absence_business_days(_workspace uuid, _from date, _to date) RETURNS integer
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'tosho', 'public'
    AS $$
  select coalesce(count(*), 0)::int
  from generate_series(_from, _to, interval '1 day') as d
  left join tosho.ua_workday_exceptions ex
    on ex.workspace_id = _workspace
   and ex.day = d::date
  where _to >= _from
    and coalesce(ex.is_workday, extract(isodow from d) between 1 and 5);
$$;

-- FUNCTION tosho count_absence_calendar_days(uuid, date, date)
CREATE FUNCTION tosho.count_absence_calendar_days(_workspace uuid, _from date, _to date) RETURNS integer
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'tosho', 'public'
    AS $$
  select coalesce(count(*), 0)::int
  from generate_series(_from, _to, interval '1 day') as d
  left join tosho.ua_workday_exceptions ex
    on ex.workspace_id = _workspace
   and ex.day = d::date
  where _to >= _from
    -- Свято у відпустку не входить (ст. 78 КЗпП). Звичайний вихідний —
    -- входить, бо його ніхто винятком не позначав.
    and coalesce(ex.is_workday, true);
$$;

-- FUNCTION tosho count_absence_quota_days(uuid, text, date, date)
CREATE FUNCTION tosho.count_absence_quota_days(_workspace uuid, _kind text, _from date, _to date) RETURNS integer
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'tosho', 'public'
    AS $$
  select case
    when _kind = 'vacation' then tosho.count_absence_calendar_days(_workspace, _from, _to)
    else tosho.count_absence_business_days(_workspace, _from, _to)
  end;
$$;

-- TABLE tosho crm_contacts
CREATE TABLE tosho.crm_contacts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_id uuid NOT NULL,
    name text NOT NULL,
    email text,
    phone text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    created_by uuid DEFAULT auth.uid() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    notes text
);

-- FUNCTION tosho create_contact(text, text, text)
CREATE FUNCTION tosho.create_contact(p_name text, p_email text DEFAULT NULL::text, p_phone text DEFAULT NULL::text) RETURNS tosho.crm_contacts
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public'
    AS $$
declare
  v_ws_id uuid;
  v_row tosho.crm_contacts;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;

  -- беремо workspace поточного юзера (1 org = 1 CRM)
  select m.workspace_id into v_ws_id
  from tosho.memberships m
  where m.user_id = auth.uid()
  order by m.created_at desc
  limit 1;

  if v_ws_id is null then
    raise exception 'No workspace for current user';
  end if;

  insert into tosho.crm_contacts (workspace_id, name, email, phone, created_by)
  values (v_ws_id, p_name, p_email, p_phone, auth.uid())
  returning * into v_row;

  return v_row;
end;
$$;

-- FUNCTION tosho create_workspace(text)
CREATE FUNCTION tosho.create_workspace(p_name text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public'
    AS $$
declare
  v_ws_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;

  insert into tosho.workspaces (name, created_by)
  values (p_name, auth.uid())
  returning id into v_ws_id;

  insert into tosho.memberships (workspace_id, user_id, role, job_role, created_by)
  values (v_ws_id, auth.uid(), 'owner', 'admin', auth.uid())
  on conflict (workspace_id, user_id)
  do update set role = excluded.role, job_role = excluded.job_role;

  return v_ws_id;
end;
$$;

-- FUNCTION tosho create_workspace_invite(text, tosho.workspace_role, tosho.crm_job_role, integer)
CREATE FUNCTION tosho.create_workspace_invite(p_email text, p_access_role tosho.workspace_role DEFAULT 'member'::tosho.workspace_role, p_job_role tosho.crm_job_role DEFAULT NULL::tosho.crm_job_role, p_expires_in_days integer DEFAULT 7) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public'
    AS $$
declare
  v_workspace_id uuid;
  v_is_allowed boolean;
  v_token uuid;
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;

  v_workspace_id := tosho.my_workspace_id();
  if v_workspace_id is null then
    raise exception 'workspace not found for current user';
  end if;

  -- перевірка прав: тільки owner/admin
  select exists (
    select 1
    from tosho.memberships m
    where m.workspace_id = v_workspace_id
      and m.user_id = auth.uid()
      and m.role in ('owner','admin')
  ) into v_is_allowed;

  if not v_is_allowed then
    raise exception 'not allowed';
  end if;

  -- якщо вже є активний інвайт — оновимо й повернемо токен
  select wi.token
  into v_token
  from tosho.workspace_invites wi
  where wi.workspace_id = v_workspace_id
    and lower(wi.email) = lower(p_email)
    and wi.accepted_at is null
  limit 1;

  if v_token is not null then
    update tosho.workspace_invites
    set access_role = p_access_role,
        job_role = p_job_role,
        expires_at = now() + make_interval(days => greatest(p_expires_in_days, 1)),
        created_at = now(),
        created_by = auth.uid()
    where workspace_id = v_workspace_id
      and lower(email) = lower(p_email)
      and accepted_at is null;

    return v_token;
  end if;

  insert into tosho.workspace_invites (
    workspace_id, email, access_role, job_role, created_by, expires_at
  )
  values (
    v_workspace_id,
    p_email,
    p_access_role,
    p_job_role,
    auth.uid(),
    now() + make_interval(days => greatest(p_expires_in_days, 1))
  )
  returning token into v_token;

  return v_token;
end;
$$;

-- FUNCTION tosho current_user_blocked()
CREATE FUNCTION tosho.current_user_blocked() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'tosho', 'public'
    SET row_security TO 'off'
    AS $$
  select tosho.is_user_blocked(auth.uid());
$$;

-- COMMENT tosho FUNCTION current_user_blocked()
COMMENT ON FUNCTION tosho.current_user_blocked() IS 'Returns true when the calling user is blocked. The SPA calls this to force logout.';

-- FUNCTION tosho delete_order_purchase(uuid)
CREATE FUNCTION tosho.delete_order_purchase(p_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public', 'auth'
    AS $$
declare
  _row tosho.order_purchases;
begin
  select * into _row from tosho.order_purchases where id = p_id for update;
  if not found then
    raise exception 'Закупку не знайдено' using errcode = '22023';
  end if;
  perform tosho.assert_order_purchase_access(_row.team_id, 'writer');
  if _row.expense_id is not null then
    raise exception 'Закупку оплачено — спершу скасуйте оплату' using errcode = '22023';
  end if;
  delete from tosho.order_purchases where id = p_id;
end;
$$;

-- FUNCTION tosho enforce_order_approval_flow()
CREATE FUNCTION tosho.enforce_order_approval_flow() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public', 'auth'
    AS $$
begin
  if auth.uid() is null then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.status <> 'pending' then
      raise exception 'Запит погодження заводиться у стані «на погодженні»' using errcode = '42501';
    end if;
    if new.kind = 'launch' and nullif(btrim(coalesce(new.request_note, '')), '') is null then
      raise exception 'Напишіть, чому запускаємо без оплати чи підпису' using errcode = '23514';
    end if;
    new.requested_by := auth.uid();
    new.requested_at := timezone('utc', now());
    new.decided_by := null;
    new.decided_at := null;
    new.decision_note := null;
    return new;
  end if;

  if new.kind is distinct from old.kind
     or new.order_id is distinct from old.order_id
     or new.team_id is distinct from old.team_id
     or new.document_stamp is distinct from old.document_stamp
     or new.request_note is distinct from old.request_note
     or new.requested_by is distinct from old.requested_by
     or new.requested_at is distinct from old.requested_at then
    raise exception 'Заведений запит не переписується — заведіть новий' using errcode = '42501';
  end if;

  if old.status <> 'pending' then
    raise exception 'Рішення вже ухвалене — його не переглядають правкою рядка' using errcode = '42501';
  end if;

  if new.status in ('approved', 'returned') then
    if not tosho.is_order_approver(auth.uid(), new.kind) then
      raise exception '%', case when new.kind = 'launch'
        then 'Дозволити запуск без умов може СЕО або головний бухгалтер'
        else 'Погодити договір чи СП може бухгалтер або СЕО' end
        using errcode = '42501';
    end if;
    new.decision_note := nullif(btrim(coalesce(new.decision_note, '')), '');
    if new.status = 'returned' and new.decision_note is null then
      raise exception 'Напишіть, що виправити' using errcode = '23514';
    end if;
    new.decided_by := auth.uid();
    new.decided_at := timezone('utc', now());
    return new;
  end if;

  if new.status = 'withdrawn' then
    if auth.uid() is distinct from old.requested_by
       and not tosho.is_order_approver(auth.uid(), old.kind) then
      raise exception 'Відкликати запит може його автор' using errcode = '42501';
    end if;
    new.decided_by := auth.uid();
    new.decided_at := timezone('utc', now());
    return new;
  end if;

  raise exception 'Невідомий стан запиту: %', new.status using errcode = '22023';
end;
$$;

-- FUNCTION tosho enforce_order_closing_document_number()
CREATE FUNCTION tosho.enforce_order_closing_document_number() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public', 'auth'
    AS $$
begin
  if new.act_number is distinct from old.act_number or new.act_date is distinct from old.act_date then
    if auth.uid() is not null and not tosho.is_order_invoice_issuer(auth.uid()) then
      raise exception 'Номер акта вносить бухгалтерія' using errcode = '42501';
    end if;
    new.act_number := nullif(btrim(coalesce(new.act_number, '')), '');
    if new.act_number is null then
      new.act_date := null;
    elsif new.act_date is null then
      new.act_date := current_date;
    end if;
  end if;
  if new.waybill_number is distinct from old.waybill_number or new.waybill_date is distinct from old.waybill_date then
    if auth.uid() is not null and not tosho.is_order_invoice_issuer(auth.uid()) then
      raise exception 'Номер накладної вносить бухгалтерія' using errcode = '42501';
    end if;
    new.waybill_number := nullif(btrim(coalesce(new.waybill_number, '')), '');
    if new.waybill_number is null then
      new.waybill_date := null;
    elsif new.waybill_date is null then
      new.waybill_date := current_date;
    end if;
  end if;
  return new;
end;
$$;

-- FUNCTION tosho enforce_order_invoice_flow()
CREATE FUNCTION tosho.enforce_order_invoice_flow() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public', 'auth'
    AS $$
declare
  _issuing boolean := new.invoice_number is distinct from old.invoice_number
    or new.invoice_date is distinct from old.invoice_date;
  _returning boolean := new.invoice_returned_at is distinct from old.invoice_returned_at
    or new.invoice_return_note is distinct from old.invoice_return_note;
  _requesting boolean := new.invoice_requested_at is distinct from old.invoice_requested_at;
begin
  -- Сервісні записи (psql, функції без сесії) не перевіряємо: так само, як у
  -- погодженні накрутки. Застосунок завжди ходить із сесією.
  if auth.uid() is null then
    return new;
  end if;

  if not (_issuing or _returning or _requesting
          or new.invoice_requested_by is distinct from old.invoice_requested_by
          or new.invoice_issued_by is distinct from old.invoice_issued_by
          or new.invoice_created_at is distinct from old.invoice_created_at) then
    return new;
  end if;

  if _issuing then
    if not tosho.is_order_invoice_issuer(auth.uid()) then
      raise exception 'Номер і дату рахунку вносить бухгалтер з BAS'
        using errcode = '42501';
    end if;
    new.invoice_number := nullif(btrim(coalesce(new.invoice_number, '')), '');
    if new.invoice_number is not null and new.invoice_date is null then
      raise exception 'Вкажіть дату рахунку з BAS' using errcode = '23514';
    end if;
    if new.invoice_number is null then
      new.invoice_date := null;
      new.invoice_issued_by := null;
      new.invoice_created_at := null;
    else
      new.invoice_issued_by := auth.uid();
      new.invoice_created_at := coalesce(
        case when old.invoice_number is null then null else old.invoice_created_at end,
        timezone('utc', now())
      );
      new.invoice_return_note := null;
      new.invoice_returned_at := null;
    end if;
    return new;
  end if;

  if _returning then
    if not tosho.is_order_invoice_issuer(auth.uid()) then
      raise exception 'Повернути запит рахунку може бухгалтер'
        using errcode = '42501';
    end if;
    if old.invoice_number is not null then
      raise exception 'Рахунок уже виписано — повертати нема що' using errcode = '23514';
    end if;
    if old.invoice_requested_at is null then
      raise exception 'Рахунок ніхто не просив — повертати нема що' using errcode = '23514';
    end if;
    new.invoice_return_note := nullif(btrim(coalesce(new.invoice_return_note, '')), '');
    if new.invoice_return_note is null then
      raise exception 'Напишіть менеджеру, що виправити' using errcode = '23514';
    end if;
    new.invoice_returned_at := timezone('utc', now());
    new.invoice_requested_at := null;
    new.invoice_requested_by := old.invoice_requested_by;
    new.invoice_issued_by := old.invoice_issued_by;
    new.invoice_created_at := old.invoice_created_at;
    return new;
  end if;

  if _requesting then
    if old.invoice_number is not null then
      raise exception 'Рахунок уже виписано' using errcode = '23514';
    end if;
    if new.invoice_requested_at is null then
      -- Зняти запит без повернення може лише бухгалтерія (через «Повернути»).
      raise exception 'Запит рахунку знімає бухгалтер кнопкою «Повернути менеджеру»'
        using errcode = '42501';
    end if;
    new.invoice_requested_at := timezone('utc', now());
    new.invoice_requested_by := auth.uid();
    new.invoice_return_note := null;
    new.invoice_returned_at := null;
    new.invoice_issued_by := old.invoice_issued_by;
    new.invoice_created_at := old.invoice_created_at;
    return new;
  end if;

  -- Решта службових колонок напряму не пишеться.
  raise exception 'Ці поля рахунку ставить CRM сама' using errcode = '42501';
end;
$$;

-- FUNCTION tosho enforce_quote_markup_approval_flow()
CREATE FUNCTION tosho.enforce_quote_markup_approval_flow() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public', 'auth'
    AS $$
begin
  if auth.uid() is null then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.status <> 'pending' then
      raise exception 'Запит на погодження заводиться у стані «на погодженні»'
        using errcode = '42501';
    end if;
    new.requested_by := coalesce(new.requested_by, auth.uid());
    new.decided_by := null;
    new.decided_at := null;
    new.decision_note := null;
    return new;
  end if;

  -- Число, на яке просили, після заведення не міняється НІКОЛИ. Треба інше —
  -- це інший запит, і погоджувач має побачити його як новий.
  if new.markup_rate is distinct from old.markup_rate
     or new.cost_total is distinct from old.cost_total
     or new.run_id is distinct from old.run_id
     or new.quote_id is distinct from old.quote_id
     or new.requested_by is distinct from old.requested_by then
    raise exception 'Заведений запит не переписується — заведіть новий'
      using errcode = '42501';
  end if;

  if old.status <> 'pending' then
    raise exception 'Рішення вже ухвалене — його не переглядають правкою рядка'
      using errcode = '42501';
  end if;

  if new.status in ('approved', 'rejected') then
    if not tosho.is_quote_markup_approver(auth.uid(), new.quote_id) then
      raise exception 'Погодити цю накрутку може лише призначений погоджувач'
        using errcode = '42501';
    end if;
    new.decided_by := auth.uid();
    new.decided_at := timezone('utc', now());
    return new;
  end if;

  -- «Відкликано» ставить сам застосунок, коли менеджер підняв накрутку на дно
  -- або вище: запит став безпредметним, і висіти в черзі погоджувача не має.
  if new.status = 'withdrawn' then
    if auth.uid() is distinct from old.requested_by
       and not tosho.is_quote_markup_approver(auth.uid(), old.quote_id) then
      raise exception 'Відкликати запит може його автор'
        using errcode = '42501';
    end if;
    new.decided_at := timezone('utc', now());
    return new;
  end if;

  raise exception 'Невідомий стан запиту: %', new.status using errcode = '22023';
end;
$$;

-- FUNCTION tosho enforce_quote_run_price_field_access()
CREATE FUNCTION tosho.enforce_quote_run_price_field_access() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public'
    AS $$
declare
  v_job text;
  v_can_cost boolean;
  v_can_income boolean;
  v_can_print boolean;
  v_can_logistics boolean;
  v_can_markup boolean;
  v_from_pool boolean;
  v_default_markup numeric;
begin
  v_from_pool := coalesce(current_setting('tosho.cost_from_pool', true), '') = '1';

  select m.job_role into v_job
    from tosho.memberships m
   where m.user_id = auth.uid()
   limit 1;

  if v_job is null or v_job in ('owner', 'seo', 'chief_accountant') then
    return new;
  end if;

  -- Проєктний менеджер, бухгалтер і IT; СЕО, головбух і owner — наскрізь вище.
  v_can_cost := v_job in ('pm', 'accountant', 'it_specialist');
  v_can_income := v_job in ('pm', 'manager', 'sales_manager', 'junior_sales_manager');
  v_can_print := v_job = 'pm';
  v_can_logistics := v_job in ('pm', 'logistics', 'head_of_logistics');
  v_can_markup := v_job in ('manager', 'sales_manager', 'junior_sales_manager');

  if tg_op = 'INSERT' then
    if exists (select 1 from tosho.quote_item_runs r where r.id = new.id) then
      return new;
    end if;

    if coalesce(new.unit_price_model, 0) <> 0 and not v_can_cost and not v_from_pool then
      raise exception 'Вартість товару заповнює проєктний менеджер'
        using errcode = '42501';
    end if;
    if coalesce(new.unit_price_print, 0) <> 0 and not v_can_print then
      raise exception 'Вартість нанесення заповнює проєктний менеджер'
        using errcode = '42501';
    end if;
    if coalesce(new.logistics_cost, 0) <> 0 and not v_can_logistics then
      raise exception 'Логістику заповнює проєктний менеджер або логіст'
        using errcode = '42501';
    end if;
    if coalesce(new.desired_manager_income, 0) <> 0 and not v_can_income then
      raise exception 'Бажаний особистий заробіток заповнює менеджер або проєктний менеджер'
        using errcode = '42501';
    end if;

    select tosho.quote_deal_type_default_markup(q.deal_type)
      into v_default_markup
      from tosho.quotes q
     where q.id = new.quote_id;

    -- ДВА ЗНАЧЕННЯ ВВАЖАЮТЬСЯ «НЕ ЗАДАНИМИ», і обидва обов'язкові: дефолт
    -- КОЛОНКИ (40, його вже підставлено на BEFORE INSERT) і дефолт ТИПУ УГОДИ,
    -- який шле картка прорахунку.
    if abs(new.markup_rate - coalesce(v_default_markup, 40)) > 0.000001
       and abs(new.markup_rate - 40) > 0.000001
       and not v_can_markup then
      raise exception 'Накрутку задає менеджер прорахунку'
        using errcode = '42501';
    end if;

    return new;
  end if;

  if new.unit_price_model is distinct from old.unit_price_model
     and not v_can_cost and not v_from_pool then
    raise exception 'Вартість товару заповнює проєктний менеджер'
      using errcode = '42501';
  end if;
  if new.unit_price_print is distinct from old.unit_price_print and not v_can_print then
    raise exception 'Вартість нанесення заповнює проєктний менеджер'
      using errcode = '42501';
  end if;
  if new.logistics_cost is distinct from old.logistics_cost and not v_can_logistics then
    raise exception 'Логістику заповнює проєктний менеджер або логіст'
      using errcode = '42501';
  end if;
  if new.desired_manager_income is distinct from old.desired_manager_income and not v_can_income then
    raise exception 'Бажаний особистий заробіток заповнює менеджер або проєктний менеджер'
      using errcode = '42501';
  end if;
  if new.markup_rate is distinct from old.markup_rate and not v_can_markup then
    raise exception 'Накрутку задає менеджер прорахунку'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

-- FUNCTION tosho ensure_user_profile()
CREATE FUNCTION tosho.ensure_user_profile() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public', 'auth'
    AS $$
declare
  v_email text;
begin
  select u.email
  into v_email
  from auth.users u
  where u.id = new.user_id;

  insert into tosho.user_profiles (user_id, email)
  values (new.user_id, v_email)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

-- FUNCTION tosho fill_quote_comment_thread_key()
CREATE FUNCTION tosho.fill_quote_comment_thread_key() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  if new.thread_key is null then
    if new.quote_id is not null then
      new.thread_key := 'quote:' || new.quote_id::text;
    else
      raise exception 'quote_comments: потрібен thread_key або quote_id';
    end if;
  end if;
  return new;
end;
$$;

-- FUNCTION tosho finance_expenses_purchase_guard()
CREATE FUNCTION tosho.finance_expenses_purchase_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public', 'auth'
    AS $$
begin
  if auth.uid() is null
     or coalesce(current_setting('tosho.purchase_sync', true), '') = 'on'
     or not exists (select 1 from tosho.order_purchases p where p.expense_id = old.id) then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if tg_op = 'DELETE' then
    raise exception 'Витрату із закупки прибирають у замовленні: скасуйте оплату закупки'
      using errcode = '42501';
  end if;
  if (to_jsonb(new) - array['category_id', 'notes', 'account_id', 'file', 'updated_at'])
     is distinct from (to_jsonb(old) - array['category_id', 'notes', 'account_id', 'file', 'updated_at']) then
    raise exception 'Витрату із закупки виправляють у замовленні' using errcode = '42501';
  end if;
  -- Видалення рахунку (FK on delete set null) — окреме повідомлення, бо інакше
  -- бухгалтер побачить незрозуміле «лише з гривневого рахунку».
  if new.account_id is null and old.account_id is not null then
    raise exception 'З цього рахунку оплачено закупки під замовлення — його не можна видалити, лише зробити неактивним'
      using errcode = '42501';
  end if;
  -- Рахунок списання — за тими ж правилами, що й під час оплати (pay_order_purchase):
  -- активний гривневий рахунок цієї команди й юрособи витрати.
  if new.account_id is distinct from old.account_id and not exists (
    select 1
      from tosho.finance_accounts a
     where a.id = new.account_id
       and a.team_id = new.team_id
       and a.is_active
       and a.currency = 'UAH'
       and (a.legal_entity_id is null or new.legal_entity_id is null or a.legal_entity_id = new.legal_entity_id)
  ) then
    raise exception 'Витрату із закупки списують лише з активного гривневого рахунку її юрособи'
      using errcode = '22023';
  end if;
  return new;
end;
$$;

-- FUNCTION tosho finance_payments_guard_delete()
CREATE FUNCTION tosho.finance_payments_guard_delete() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  if old.order_id is not null and coalesce(current_setting('tosho.payment_sync', true), '') <> 'on' then
    raise exception 'Платіж із замовлення скасовують у замовленні' using errcode = '42501';
  end if;
  return old;
end;
$$;

-- FUNCTION tosho finance_payments_guard_update()
CREATE FUNCTION tosho.finance_payments_guard_update() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'tosho', 'public', 'auth'
    AS $$
begin
  if old.order_id is null
     or auth.uid() is null
     or coalesce(current_setting('tosho.payment_sync', true), '') = 'on' then
    return new;
  end if;
  if new.amount is distinct from old.amount
     or new.currency is distinct from old.currency
     or new.quote_id is distinct from old.quote_id
     or new.order_id is distinct from old.order_id
     or new.cancelled_at is distinct from old.cancelled_at
     or new.cancelled_by is distinct from old.cancelled_by
     or new.cancel_reason is distinct from old.cancel_reason then
    raise exception 'Платіж із замовлення виправляють у замовленні: скасуйте його з причиною й внесіть знову'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

-- FUNCTION tosho finance_payments_link_order()
CREATE FUNCTION tosho.finance_payments_link_order() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public'
    AS $$
begin
  if new.order_id is null and new.quote_id is not null then
    if (select count(*) from tosho.orders o
         where o.team_id = new.team_id and o.quote_id = new.quote_id) > 1 then
      raise exception 'З цього прорахунку кілька замовлень — внесіть оплату з картки потрібного замовлення'
        using errcode = '23514';
    end if;
    select o.id into new.order_id
      from tosho.orders o
     where o.team_id = new.team_id
       and (o.quote_id = new.quote_id or o.id = new.quote_id)
     order by o.created_at
     limit 1;
  elsif new.order_id is not null
        and not exists (select 1 from tosho.orders o where o.id = new.order_id and o.team_id = new.team_id) then
    raise exception 'Замовлення з іншої команди' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- FUNCTION tosho finance_payments_sync_order()
CREATE FUNCTION tosho.finance_payments_sync_order() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public', 'auth'
    AS $$
begin
  if tg_op in ('UPDATE', 'DELETE') and old.order_id is not null then
    perform tosho.recompute_order_payment_status(old.order_id);
  end if;
  if tg_op in ('INSERT', 'UPDATE') and new.order_id is not null
     and (tg_op = 'INSERT' or new.order_id is distinct from old.order_id) then
    perform tosho.recompute_order_payment_status(new.order_id);
  end if;
  return null;
end;
$$;

-- FUNCTION tosho finance_touch_updated_at()
CREATE FUNCTION tosho.finance_touch_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  new.updated_at := timezone('utc', now());
  return new;
end;
$$;

-- FUNCTION tosho freeze_quote_run_markup_while_pending()
CREATE FUNCTION tosho.freeze_quote_run_markup_while_pending() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public', 'auth'
    AS $$
begin
  if auth.uid() is null then
    return new;
  end if;
  if new.markup_rate is not distinct from old.markup_rate then
    return new;
  end if;
  if exists (
    select 1
    from tosho.quote_run_markup_approvals a
    where a.run_id = new.id
      and a.status = 'pending'
  ) then
    raise exception 'Накрутка заморожена до відповіді на запит погодження'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

-- FUNCTION tosho get_admin_attachment_audit(uuid)
CREATE FUNCTION tosho.get_admin_attachment_audit(p_workspace_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public', 'extensions'
    SET statement_timeout TO '60s'
    AS $_$
declare
  actor_id uuid := auth.uid();
  actor_role text;
  effective_team_id uuid;
  rows_json jsonb := '[]'::jsonb;
  total_bytes_value bigint := 0;
  total_count_value integer := 0;
begin
  if actor_id is null then
    raise exception 'Authentication required';
  end if;

  select mv.access_role
  into actor_role
  from tosho.memberships_view mv
  where mv.workspace_id = p_workspace_id
    and mv.user_id = actor_id
  limit 1;

  if coalesce(actor_role, '') not in ('owner', 'admin') then
    raise exception 'Only workspace owners or admins can view attachment audit';
  end if;

  select tm.team_id
  into effective_team_id
  from public.team_members tm
  join tosho.memberships_view mv on mv.user_id = tm.user_id
  where mv.workspace_id = p_workspace_id
  limit 1;

  if effective_team_id is null then
    effective_team_id := p_workspace_id;
  end if;

  with referenced_from_quotes as (
    select distinct
      case
        when qa.storage_path like 'teams/%' then qa.storage_path
        when qa.storage_path ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/' then 'teams/' || qa.storage_path
        else qa.storage_path
      end as storage_path
    from tosho.quote_attachments qa
    where qa.storage_bucket = 'attachments'
      and qa.team_id = effective_team_id
      and qa.storage_path is not null
      and lower(qa.storage_path) not like '%__thumb.%'
      and lower(qa.storage_path) not like '%__preview.%'
  ),
  referenced_from_activity_array as (
    select distinct
      case
        when elem->>'storage_path' like 'teams/%' then elem->>'storage_path'
        when elem->>'storage_path' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/' then 'teams/' || (elem->>'storage_path')
        else elem->>'storage_path'
      end as storage_path
    from public.activity_log al
    cross join lateral jsonb_array_elements(
      coalesce(al.metadata->'standalone_brief_files', '[]'::jsonb) ||
      coalesce(al.metadata->'design_output_files', '[]'::jsonb)
    ) as elem
    where al.team_id = effective_team_id
      and al.action = 'design_task'
      and coalesce(elem->>'storage_bucket', '') = 'attachments'
      and coalesce(elem->>'storage_path', '') <> ''
  ),
  referenced_from_activity_selected as (
    select distinct
      case
        when storage_path like 'teams/%' then storage_path
        when storage_path ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/' then 'teams/' || storage_path
        else storage_path
      end as storage_path
    from (
      select
        al.metadata->>'selected_design_output_storage_path' as storage_path,
        al.metadata->>'selected_design_output_file_name' as file_name,
        al.metadata->>'selected_design_output_mime_type' as mime_type,
        al.metadata->>'selected_design_output_storage_bucket' as storage_bucket
      from public.activity_log al
      where al.team_id = effective_team_id
        and al.action = 'design_task'
      union all
      select
        al.metadata->>'selected_visual_output_storage_path',
        al.metadata->>'selected_visual_output_file_name',
        al.metadata->>'selected_visual_output_mime_type',
        al.metadata->>'selected_visual_output_storage_bucket'
      from public.activity_log al
      where al.team_id = effective_team_id
        and al.action = 'design_task'
      union all
      select
        al.metadata->>'selected_layout_output_storage_path',
        al.metadata->>'selected_layout_output_file_name',
        al.metadata->>'selected_layout_output_mime_type',
        al.metadata->>'selected_layout_output_storage_bucket'
      from public.activity_log al
      where al.team_id = effective_team_id
        and al.action = 'design_task'
    ) s
    where coalesce(storage_bucket, '') = 'attachments'
      and coalesce(storage_path, '') <> ''
  ),
  referenced_originals as (
    select distinct storage_path
    from (
      select storage_path from referenced_from_quotes
      union all
      select storage_path from referenced_from_activity_array
      union all
      select storage_path from referenced_from_activity_selected
    ) refs
    where coalesce(storage_path, '') <> ''
  ),
  attachment_objects as (
    select
      o.name,
      coalesce((o.metadata->>'size')::bigint, 0) as size_bytes,
      o.created_at
    from storage.objects o
    where o.bucket_id = 'attachments'
      and o.name like 'teams/' || effective_team_id::text || '/%'
      and lower(o.name) not like '%__thumb.%'
      and lower(o.name) not like '%__preview.%'
  ),
  orphan_originals as (
    select
      ao.name as path,
      ao.size_bytes,
      ao.created_at,
      regexp_replace(ao.name, '^.*/', '') as file_name,
      nullif(lower(substring(ao.name from '\.([^.]+)$')), '') as extension,
      (lower(ao.name) ~ '\.(pdf|tif|tiff|png|jpg|jpeg|webp|gif|bmp)$') as previewable,
      case
        when split_part(regexp_replace(ao.name, '^teams/[^/]+/', ''), '/', 1) = 'quote-attachments' then 'quote'
        when split_part(regexp_replace(ao.name, '^teams/[^/]+/', ''), '/', 1) in ('design-briefs', 'design-brief-files', 'design-outputs') then 'design_task'
        else 'unknown'
      end as entity_kind,
      case
        when split_part(regexp_replace(ao.name, '^teams/[^/]+/', ''), '/', 1) = 'quote-attachments'
          then nullif(split_part(regexp_replace(ao.name, '^teams/[^/]+/', ''), '/', 2), '')
        when split_part(regexp_replace(ao.name, '^teams/[^/]+/', ''), '/', 1) in ('design-briefs', 'design-brief-files', 'design-outputs')
          then nullif(regexp_replace(split_part(regexp_replace(ao.name, '^teams/[^/]+/', ''), '/', 2), '^standalone-', ''), '')
        else null
      end as entity_id
    from attachment_objects ao
    where not exists (
      select 1
      from referenced_originals ro
      where ro.storage_path = ao.name
    )
  ),
  orphan_with_status as (
    select
      oo.*,
      case
        when oo.entity_kind = 'quote' then exists (
          select 1 from tosho.quotes q where q.id::text = oo.entity_id and q.team_id = effective_team_id
        )
        when oo.entity_kind = 'design_task' then exists (
          select 1 from public.activity_log al where al.id::text = oo.entity_id and al.team_id = effective_team_id and al.action = 'design_task'
        )
        else false
      end as entity_exists,
      case
        when oo.entity_kind = 'quote' and oo.entity_id is not null then '/orders/estimates/' || oo.entity_id
        when oo.entity_kind = 'design_task' and oo.entity_id is not null then '/design/' || oo.entity_id
        else null
      end as route,
      case
        when oo.entity_kind = 'design_task' then coalesce(dt.metadata->>'design_task_number', dt.id::text)
        when oo.entity_kind = 'quote' then coalesce(q.number, q.id::text)
        else null
      end as entity_label,
      case
        when oo.entity_kind = 'design_task' then dt.title
        when oo.entity_kind = 'quote' then q.title
        else null
      end as entity_title,
      case
        when oo.entity_kind = 'design_task' then coalesce(dt.metadata->>'customer_name', null)
        when oo.entity_kind = 'quote' then q.customer_name
        else null
      end as customer_name,
      case
        when oo.entity_kind = 'design_task' then coalesce(dt.metadata->>'manager_label', null)
        else null
      end as manager_label,
      case
        when oo.entity_kind = 'design_task' then coalesce(dt.metadata->>'assignee_label', null)
        else null
      end as assignee_label,
      case
        when oo.entity_kind = 'unknown' then 'Тип джерела не розпізнано.'
        when (
          case
            when oo.entity_kind = 'quote' then exists (
              select 1 from tosho.quotes q where q.id::text = oo.entity_id and q.team_id = effective_team_id
            )
            when oo.entity_kind = 'design_task' then exists (
              select 1 from public.activity_log al where al.id::text = oo.entity_id and al.team_id = effective_team_id and al.action = 'design_task'
            )
            else false
          end
        ) then 'Сутність ще існує. Потрібна ручна перевірка.'
        else 'Сутність не знайдена. Кандидат на видалення після перевірки.'
      end as hint
    from orphan_originals oo
    left join public.activity_log dt
      on oo.entity_kind = 'design_task'
     and dt.id::text = oo.entity_id
     and dt.team_id = effective_team_id
     and dt.action = 'design_task'
    left join tosho.quotes q
      on oo.entity_kind = 'quote'
     and q.id::text = oo.entity_id
     and q.team_id = effective_team_id
  )
  select
    coalesce(jsonb_agg(
      jsonb_build_object(
        'path', ows.path,
        'sizeBytes', ows.size_bytes,
        'createdAt', ows.created_at,
        'fileName', ows.file_name,
        'extension', ows.extension,
        'previewable', ows.previewable,
        'entityKind', ows.entity_kind,
        'entityId', ows.entity_id,
        'entityExists', ows.entity_exists,
        'route', ows.route,
        'entityLabel', ows.entity_label,
        'entityTitle', ows.entity_title,
        'customerName', ows.customer_name,
        'managerLabel', ows.manager_label,
        'assigneeLabel', ows.assignee_label,
        'hint', ows.hint
      )
      order by ows.size_bytes desc
    ), '[]'::jsonb),
    coalesce(sum(ows.size_bytes), 0),
    count(*)::integer
  into rows_json, total_bytes_value, total_count_value
  from orphan_with_status ows;

  return jsonb_build_object(
    'workspaceId', p_workspace_id,
    'effectiveTeamId', effective_team_id,
    'count', total_count_value,
    'totalBytes', total_bytes_value,
    'rows', rows_json
  );
end;
$_$;

-- FUNCTION tosho get_admin_digest_metrics()
CREATE FUNCTION tosho.get_admin_digest_metrics() RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public', 'extensions'
    SET statement_timeout TO '60s'
    AS $$
declare
  db_size_bytes      bigint := 0;
  deadlocks_value    bigint := 0;
  temp_files_value   bigint := 0;
  backends_value     integer := 0;
  storage_bytes      bigint := 0;
  storage_objects    bigint := 0;
  buckets_json       jsonb := '[]'::jsonb;
  dead_ratio_max     numeric := 0;
  dead_rows_max      bigint := 0;
  dead_worst_table   text := null;
  cron_jobs_json     jsonb := '[]'::jsonb;
  http_failures      integer := null;
  http_timeouts      integer := null;
  audit_trigger_ok   boolean := false;
begin
  select pg_database_size(current_database()) into db_size_bytes;

  select
    coalesce(numbackends, 0),
    coalesce(deadlocks, 0),
    coalesce(temp_files, 0)
  into backends_value, deadlocks_value, temp_files_value
  from pg_stat_database
  where datname = current_database();

  -- Storage: сумарний обсяг + розбивка по бакетах (та сама метрика, що на
  -- сторінці Observability).
  select
    coalesce(sum(coalesce((o.metadata->>'size')::bigint, 0)), 0),
    count(*)
  into storage_bytes, storage_objects
  from storage.objects o;

  select coalesce(jsonb_agg(row_to_json(bucket_row) order by bucket_row.bytes desc), '[]'::jsonb)
  into buckets_json
  from (
    select
      o.bucket_id,
      coalesce(sum(coalesce((o.metadata->>'size')::bigint, 0)), 0) as bytes,
      count(*)::integer as object_count
    from storage.objects o
    group by o.bucket_id
  ) as bucket_row;

  -- Найгірша таблиця за dead tuples. Пороги застосовує споживач
  -- (src/lib/systemHealthThresholds.ts) — тут лише сирі числа.
  --
  -- Виключаємо гарячі таблиці, які завжди «брудні»: їхня частка стрибає до
  -- 100% і назад між двома запитами. Той самий список, що на сторінці
  -- Observability, інакше сторінка й дайджест знову розійдуться.
  select
    coalesce(worst.dead_ratio, 0),
    worst.table_name,
    coalesce(worst.dead_rows, 0)
  into dead_ratio_max, dead_worst_table, dead_rows_max
  from (
    select
      stat.relname as table_name,
      stat.n_dead_tup::bigint as dead_rows,
      case
        when coalesce(stat.n_live_tup, 0) + coalesce(stat.n_dead_tup, 0) = 0 then 0
        else round((stat.n_dead_tup::numeric / (stat.n_live_tup + stat.n_dead_tup)::numeric) * 100, 2)
      end as dead_ratio
    from pg_stat_user_tables stat
    where not (stat.schemaname = 'public' and stat.relname = 'user_presence')
      and not (stat.schemaname = 'tosho' and stat.relname = 'admin_observability_snapshots')
    order by stat.n_dead_tup desc
    limit 1
  ) as worst;

  -- Здоров'я pg_cron. Схема cron може бути недоступна (інша інсталяція,
  -- урізані права) — тоді просто віддаємо порожній масив, а не валимо звіт.
  begin
    with runs_24h as (
      select
        jobid,
        count(*)::integer as runs,
        count(*) filter (where status is distinct from 'succeeded')::integer as failures,
        -- Коли впало ОСТАННІЙ раз. Без цього нічна аварія світить червоним до
        -- наступного вечора: збої рахуються за добу, і алерт не вміє сказати
        -- «це вже минуло, джоб відтоді працює».
        max(start_time) filter (where status is distinct from 'succeeded') as last_failure
      from cron.job_run_details
      where start_time >= now() - interval '24 hours'
      group by jobid
    ),
    -- Вікно обмежене 7 днями, щоб не сканувати всю історію: джоб, який не
    -- бігав тиждень, і так вважається застряглим.
    last_runs as (
      select jobid, max(start_time) as last_start
      from cron.job_run_details
      where start_time >= now() - interval '7 days'
      group by jobid
    )
    select coalesce(jsonb_agg(row_to_json(job_row) order by job_row.failures desc, job_row.jobname), '[]'::jsonb)
    into cron_jobs_json
    from (
      select
        j.jobname,
        j.schedule,
        j.active,
        coalesce(r.runs, 0) as runs,
        coalesce(r.failures, 0) as failures,
        l.last_start,
        case
          when l.last_start is null then null
          else round(extract(epoch from (now() - l.last_start)) / 3600.0, 1)
        end as hours_since_last_run,
        case
          when r.last_failure is null then null
          else round(extract(epoch from (now() - r.last_failure)) / 3600.0, 1)
        end as hours_since_last_failure
      from cron.job j
      left join runs_24h r on r.jobid = j.jobid
      left join last_runs l on l.jobid = j.jobid
      where j.active
    ) as job_row;
  exception
    when insufficient_privilege or undefined_table or invalid_schema_name then
      cron_jobs_json := '[]'::jsonb;
  end;

  -- net.http_post асинхронний: успішний запис у job_run_details ще не означає,
  -- що HTTP-виклик удався. Рахуємо невдалі відповіді окремо. У pg_net коротка
  -- ретенція відповідей, тож це «за той час, що вцілів», а не строго за добу.
  --
  -- ДВА РІЗНІ ЧИСЛА, і плутати їх не можна. Відповідь 4xx/5xx — це відмова:
  -- виклик дійшов, і його не прийняли. Таймаут — це «ми не дочекались за 30 с»:
  -- виклики fire-and-forget, функція після цього спокійно доробляє своє. Доти
  -- вони рахувались разом, і два-три таймаути на кілька тисяч викликів щоранку
  -- давали в звіті жовтий рядок «HTTP-помилок: 1», за яким не стояло нічого.
  begin
    select
      count(*) filter (where status_code >= 400)::integer,
      count(*) filter (
        where coalesce(timed_out, false) or (status_code is null and error_msg is not null)
      )::integer
    into http_failures, http_timeouts
    from net._http_response
    where created >= now() - interval '24 hours';
  exception
    when insufficient_privilege or undefined_table or invalid_schema_name then
      http_failures := null;
      http_timeouts := null;
  end;

  -- Аудит статусів прорахунку тримає тригер. Перевіряємо його НАЯВНІСТЬ, а не
  -- намагаємось вивести поломку з даних: updated_at рухається від будь-якого
  -- редагування, тож «прорахунок змінився, а історії немає» дає хибну тривогу.
  select exists (
    select 1 from pg_trigger t
    where t.tgrelid = 'tosho.quotes'::regclass
      and t.tgname = 'quotes_status_history_trg'
      and t.tgenabled <> 'D'
  ) into audit_trigger_ok;

  return jsonb_build_object(
    'quote_audit_trigger_ok', audit_trigger_ok,
    'captured_at', timezone('utc', now()),
    'database_size_bytes', db_size_bytes,
    'deadlocks', deadlocks_value,
    'temp_files', temp_files_value,
    'backends', backends_value,
    'storage_bytes', storage_bytes,
    'storage_objects', storage_objects,
    'buckets', buckets_json,
    'dead_tuple_max_ratio', dead_ratio_max,
    'dead_tuple_worst_rows', dead_rows_max,
    'dead_tuple_worst_table', dead_worst_table,
    'cron_jobs', cron_jobs_json,
    'cron_http_failures_24h', http_failures,
    'cron_http_timeouts_24h', http_timeouts
  );
end;
$$;

-- COMMENT tosho FUNCTION get_admin_digest_metrics()
COMMENT ON FUNCTION tosho.get_admin_digest_metrics() IS 'Свіжі системні метрики для щоденного тех-дайджесту. Лише service_role.';

-- FUNCTION tosho get_ai_usage_summary(uuid, timestamp with time zone, timestamp with time zone)
CREATE FUNCTION tosho.get_ai_usage_summary(p_workspace_id uuid, p_from timestamp with time zone, p_to timestamp with time zone) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public', 'extensions'
    SET statement_timeout TO '30s'
    AS $$
declare
  actor_id uuid := auth.uid();
  actor_role text;
  result jsonb;
begin
  if actor_id is null then
    raise exception 'Authentication required';
  end if;

  select mv.access_role
  into actor_role
  from tosho.memberships_view mv
  where mv.workspace_id = p_workspace_id
    and mv.user_id = actor_id
  limit 1;

  if coalesce(actor_role, '') not in ('owner', 'admin') then
    raise exception 'Only workspace owners or admins can view AI usage';
  end if;

  with scoped as (
    select *
    from tosho.ai_usage u
    where u.workspace_id = p_workspace_id
      and u.created_at >= p_from
      and u.created_at < p_to
  ),
  totals as (
    select
      coalesce(sum(cost_usd), 0)::numeric as total_usd,
      count(*)::integer as call_count,
      coalesce(sum(total_tokens), 0)::bigint as total_tokens
    from scoped
  ),
  by_kind as (
    select coalesce(jsonb_agg(row order by (row->>'usd')::numeric desc), '[]'::jsonb) as data
    from (
      select jsonb_build_object(
        'kind', kind,
        'usd', round(sum(cost_usd), 6),
        'calls', count(*)
      ) as row
      from scoped
      group by kind
    ) k
  ),
  by_person as (
    select coalesce(jsonb_agg(row order by (row->>'usd')::numeric desc), '[]'::jsonb) as data
    from (
      select jsonb_build_object(
        'user_id', user_id,
        'actor_name', coalesce(max(actor_name), 'Система'),
        'usd', round(sum(cost_usd), 6),
        'calls', count(*)
      ) as row
      from scoped
      group by user_id
    ) p
  ),
  daily as (
    select coalesce(jsonb_agg(row order by row->>'date'), '[]'::jsonb) as data
    from (
      select jsonb_build_object(
        'date', to_char(date_trunc('day', created_at), 'YYYY-MM-DD'),
        'usd', round(sum(cost_usd), 6),
        'calls', count(*)
      ) as row
      from scoped
      group by date_trunc('day', created_at)
    ) d
  )
  select jsonb_build_object(
    'totalUsd', (select total_usd from totals),
    'callCount', (select call_count from totals),
    'totalTokens', (select total_tokens from totals),
    'byKind', (select data from by_kind),
    'byPerson', (select data from by_person),
    'daily', (select data from daily)
  )
  into result;

  return result;
end;
$$;

-- FUNCTION tosho get_audit_log(uuid, text, uuid, uuid, integer, uuid)
CREATE FUNCTION tosho.get_audit_log(p_workspace_id uuid, p_entity_type text DEFAULT NULL::text, p_entity_id uuid DEFAULT NULL::uuid, p_actor_user_id uuid DEFAULT NULL::uuid, p_limit integer DEFAULT 100, p_team_id uuid DEFAULT NULL::uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public'
    SET statement_timeout TO '15s'
    AS $$
declare
  actor_id uuid := auth.uid();
  actor_ok boolean;
  result jsonb;
begin
  if actor_id is null then
    raise exception 'Authentication required';
  end if;

  select exists (
    select 1
    from tosho.memberships_view mv
    where mv.workspace_id = p_workspace_id
      and mv.user_id = actor_id
      and lower(coalesce(mv.access_role::text, '')) in ('owner', 'admin')
  ) into actor_ok;

  if not actor_ok then
    raise exception 'Only workspace owners or admins can view audit history';
  end if;

  -- A team id may only be used to widen the read if the caller is in that team.
  if p_team_id is not null and not public.is_team_member(p_team_id) then
    raise exception 'Not a member of the requested team';
  end if;

  select coalesce(jsonb_agg(row order by (row->>'createdAt') desc), '[]'::jsonb)
  into result
  from (
    select jsonb_build_object(
      'id', a.id,
      'actorUserId', a.actor_user_id,
      'actorName', a.actor_name,
      'entityType', a.entity_type,
      'entityId', a.entity_id,
      'action', a.action,
      'changed', a.changed,
      'createdAt', a.created_at
    ) as row
    from tosho.audit_log a
    where (
        a.workspace_id = p_workspace_id
        or (p_team_id is not null and a.team_id = p_team_id)
      )
      and (p_entity_type is null or a.entity_type = p_entity_type)
      -- Журнал не має бути ширшим за саму сутність: приватну картку запиту
      -- бачить owner/SEO, тож і її історію теж. Решти сутностей не стосується.
      and (a.entity_type is distinct from 'dev_request' or tosho.is_owner_or_seo())
      and (p_entity_id is null or a.entity_id = p_entity_id)
      and (p_actor_user_id is null or a.actor_user_id = p_actor_user_id)
    order by a.created_at desc
    limit greatest(1, least(coalesce(p_limit, 100), 500))
  ) sub;

  return result;
end;
$$;

-- FUNCTION tosho get_stack_platform()
CREATE FUNCTION tosho.get_stack_platform() RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'tosho', 'public', 'pg_catalog'
    AS $$
declare
  result jsonb;
begin
  if not tosho.can_read_all_feature_adoption() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'postgres_version', split_part(current_setting('server_version'), ' ', 1),
    'schema_tables', (
      select count(*) from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'tosho' and c.relkind = 'r'
    ),
    'schema_functions', (
      select count(*) from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'tosho'
    ),
    'cron_jobs', (select count(*) from cron.job where active),
    'database_bytes', pg_database_size(current_database()),
    'storage_bytes', (
      select coalesce(sum((b->>'bytes')::bigint), 0)
      from tosho.admin_observability_snapshots s,
           lateral jsonb_array_elements(coalesce(s.bucket_sizes, '[]'::jsonb)) b
      where s.captured_at = (select max(captured_at) from tosho.admin_observability_snapshots)
    ),
    'storage_captured_at', (select max(captured_at) from tosho.admin_observability_snapshots)
  )
  into result;

  return result;
end;
$$;

-- FUNCTION tosho get_team_pulse_summary(uuid, uuid, date, date)
CREATE FUNCTION tosho.get_team_pulse_summary(p_workspace_id uuid, p_team_id uuid, p_from date, p_to date) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public'
    SET statement_timeout TO '20s'
    AS $$
declare
  actor_id uuid := auth.uid();
  actor_ok boolean;
  result jsonb;
begin
  if actor_id is null then
    raise exception 'Authentication required';
  end if;

  select exists (
    select 1
    from tosho.memberships_view mv
    where mv.workspace_id = p_workspace_id
      and mv.user_id = actor_id
      and (
        lower(coalesce(mv.access_role::text, '')) = 'owner'
        or lower(coalesce(mv.job_role::text, '')) = 'seo'
      )
  ) into actor_ok;

  if not actor_ok then
    raise exception 'Only workspace owners or SEO can view team pulse';
  end if;

  with scoped as (
    select *
    from tosho.user_activity_daily d
    where d.workspace_id = p_workspace_id
      and d.day >= p_from
      and d.day < p_to
  ),
  actions as (
    select al.user_id, al.action, al.created_at
    from public.activity_log al
    where al.created_at >= p_from::timestamptz
      and al.created_at < p_to::timestamptz
      and al.user_id in (
        select mv.user_id from tosho.memberships_view mv
        where mv.workspace_id = p_workspace_id
      )
  ),
  totals as (
    select
      coalesce(sum(active_minutes), 0)::bigint as active_minutes,
      count(distinct user_id)::integer as active_users
    from scoped
  ),
  per_person as (
    select coalesce(jsonb_agg(row order by (row->>'activeMinutes')::bigint desc), '[]'::jsonb) as data
    from (
      select jsonb_build_object(
        'userId', s.user_id,
        'actorName', coalesce(max(s.actor_name), ''),
        'activeMinutes', sum(s.active_minutes),
        'activeDays', count(distinct s.day),
        'lastDay', to_char(max(s.day), 'YYYY-MM-DD'),
        'hours', (
          select array(
            select coalesce(sum(s2.hours[h + 1]), 0)::integer
            from scoped s2, generate_series(0, 23) as h
            where s2.user_id = s.user_id
            group by h
            order by h
          )
        ),
        'actionCount', (select count(*) from actions a where a.user_id = s.user_id)
      ) as row
      from scoped s
      group by s.user_id
    ) p
  ),
  daily as (
    select coalesce(jsonb_agg(row order by row->>'date'), '[]'::jsonb) as data
    from (
      select jsonb_build_object(
        'date', to_char(day, 'YYYY-MM-DD'),
        'activeMinutes', sum(active_minutes),
        'activeUsers', count(distinct user_id)
      ) as row
      from scoped
      group by day
    ) d
  ),
  by_action as (
    select coalesce(jsonb_agg(row order by (row->>'count')::bigint desc), '[]'::jsonb) as data
    from (
      select jsonb_build_object(
        'action', coalesce(action, 'other'),
        'count', count(*)
      ) as row
      from actions
      group by action
    ) a
  )
  select jsonb_build_object(
    'activeMinutes', (select active_minutes from totals),
    'activeUsers', (select active_users from totals),
    'actionCount', (select count(*) from actions),
    'perPerson', (select data from per_person),
    'daily', (select data from daily),
    'byAction', (select data from by_action)
  )
  into result;

  return result;
end;
$$;

-- FUNCTION tosho guard_employment_status_resurrection()
CREATE FUNCTION tosho.guard_employment_status_resurrection() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  if tg_op = 'UPDATE'
     and old.employment_status in ('inactive', 'rejected')
     and coalesce(new.employment_status, '') not in ('inactive', 'rejected')
     and current_user = 'authenticated'
  then
    -- A client tried to un-block an offboarded member via a generic profile
    -- write. Keep them blocked; only the service-role reactivation path may lift.
    new.employment_status := old.employment_status;
  end if;
  return new;
end;
$$;

-- COMMENT tosho FUNCTION guard_employment_status_resurrection()
COMMENT ON FUNCTION tosho.guard_employment_status_resurrection() IS 'Prevents the SPA (authenticated role) from resurrecting an inactive/rejected member via a generic profile upsert. Service-role reactivation is unaffected.';

-- FUNCTION tosho guard_order_insert_marks()
CREATE FUNCTION tosho.guard_order_insert_marks() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public', 'auth'
    AS $$
begin
  if auth.uid() is null then
    return new;
  end if;
  if not tosho.is_order_invoice_issuer(auth.uid()) then
    new.invoice_number := null;
    new.invoice_date := null;
    new.invoice_issued_by := null;
    new.invoice_created_at := null;
  end if;
  new.invoice_returned_at := null;
  new.invoice_return_note := null;
  new.invoice_requested_by := case when new.invoice_requested_at is null then null else auth.uid() end;
  new.contract_signed_by := case when new.contract_signed_at is null then null else auth.uid() end;
  new.specification_signed_by := case when new.specification_signed_at is null then null else auth.uid() end;
  return new;
end;
$$;

-- FUNCTION tosho guard_order_item_delete()
CREATE FUNCTION tosho.guard_order_item_delete() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public', 'auth'
    AS $$
begin
  if auth.uid() is null or coalesce(current_setting('tosho.invoice_correction', true), '') = 'on' then
    return old;
  end if;
  -- Каскад від видалення самого замовлення: рядка замовлення вже немає.
  if not exists (select 1 from tosho.orders o where o.id = old.order_id) then
    return old;
  end if;
  raise exception 'Позицію з замовлення прибирає бухгалтерія кнопкою «Виправити рахунок»'
    using errcode = '42501';
end;
$$;

-- FUNCTION tosho guard_order_money()
CREATE FUNCTION tosho.guard_order_money() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public', 'auth'
    AS $$
begin
  if auth.uid() is null or coalesce(current_setting('tosho.invoice_correction', true), '') = 'on' then
    return new;
  end if;
  raise exception 'Ціну й кількість у замовленні змінює бухгалтерія кнопкою «Виправити рахунок»'
    using errcode = '42501';
end;
$$;

-- FUNCTION tosho guard_order_payment_status()
CREATE FUNCTION tosho.guard_order_payment_status() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public', 'auth'
    AS $$
declare
  _count integer;
  _derived text;
begin
  if auth.uid() is null or coalesce(current_setting('tosho.payment_sync', true), '') = 'on' then
    return new;
  end if;
  select count(*) into _count
    from tosho.finance_payments
   where order_id = new.id and cancelled_at is null;
  if _count = 0 then
    return new;
  end if;
  _derived := tosho.order_payment_status_from_sum(
    tosho.order_paid_total(new.id), tosho.order_payment_total(new), tosho.order_prepayment_amount(new), old.payment_status
  );
  if new.payment_status = _derived then
    return new;
  end if;
  if old.payment_status in ('partially_paid', 'awaiting_balance')
     and new.payment_status in ('partially_paid', 'awaiting_balance')
     and _derived in ('partially_paid', 'awaiting_balance') then
    return new;
  end if;
  raise exception 'Статус оплати рахується з внесених оплат — внесіть або скасуйте платіж'
    using errcode = '42501';
end;
$$;

-- FUNCTION tosho guard_team_absence_duplicate()
CREATE FUNCTION tosho.guard_team_absence_duplicate() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public'
    AS $$
begin
  -- Скасовану чи відхилену заявку можна подати знову — це нормальний шлях
  -- «передумав / попросив ще раз».
  if new.status not in ('pending', 'approved') then
    return new;
  end if;

  -- Серіалізуємо пару (воркспейс, людина): без цього дві вкладки, що
  -- надіслали заявку одночасно, обидві прочитають «дубля немає» і обидві
  -- пройдуть. Той самий прийом, що стереже річну квоту лікарняних.
  perform pg_advisory_xact_lock(
    hashtextextended(new.workspace_id::text || ':dup:' || new.user_id::text, 0)
  );

  if exists (
    select 1
    from tosho.team_absences a
    where a.workspace_id = new.workspace_id
      and a.user_id = new.user_id
      and a.kind = new.kind
      and a.start_date = new.start_date
      and a.end_date = new.end_date
      and a.status in ('pending', 'approved')
      and a.id is distinct from new.id
  ) then
    raise exception 'Така відсутність уже є в журналі — перевірте список своїх заявок'
      using errcode = '23505';
  end if;

  return new;
end;
$$;

-- FUNCTION tosho guard_team_absence_self_insert()
CREATE FUNCTION tosho.guard_team_absence_self_insert() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public'
    AS $$
declare
  v_is_admin boolean := false;
  v_quota    int;
  v_used     int;
  v_adding   int;
  v_year     int := extract(year from new.start_date)::int;
begin
  if auth.uid() is null then
    return new;
  end if;

  select (
      lower(coalesce(mv.access_role::text, '')) = 'owner'
      or lower(coalesce(mv.job_role::text, '')) = 'seo'
    )
    into v_is_admin
  from tosho.memberships_view mv
  where mv.user_id = auth.uid()
    and mv.workspace_id = new.workspace_id
  limit 1;

  if coalesce(v_is_admin, false) then
    return new;
  end if;

  -- Квоту стережемо лише там, де запис одразу стає чинним без людини в циклі.
  -- Відпустка й day-off ідуть через погодження, там ліміт бачить approver.
  if new.kind <> 'sick_leave' or new.status <> 'approved' then
    return new;
  end if;

  -- Без блокування квота ловить лише послідовні вставки: два паралельні
  -- запити читають однакове «використано» і обидва проходять. Лок на пару
  -- (воркспейс, людина) серіалізує саме тих, хто конкурує за одну квоту.
  perform pg_advisory_xact_lock(
    hashtextextended(new.workspace_id::text || ':' || new.user_id::text, 0)
  );

  select coalesce(q.sick_days, 10)
    into v_quota
  from (select 1) dummy
  left join tosho.team_absence_quotas q
    on q.workspace_id = new.workspace_id
   and q.user_id = new.user_id
   and q.year = v_year;

  -- Рахуємо УНІКАЛЬНІ робочі дні «наявні + новий» — так само, як
  -- team_absence_balances. Інакше два записи, що перетинаються, рахувались
  -- би двічі, і картка показувала б одне, а тригер відмовляв за іншим.
  with spent as (
    select distinct d::date as day
    from tosho.team_absences a
    cross join lateral generate_series(
      greatest(a.start_date, make_date(v_year, 1, 1)),
      least(a.end_date, make_date(v_year, 12, 31)),
      interval '1 day'
    ) as d
    where a.workspace_id = new.workspace_id
      and a.user_id = new.user_id
      and a.kind = 'sick_leave'
      and a.status = 'approved'
      and a.id is distinct from new.id
      and a.start_date <= make_date(v_year, 12, 31)
      and a.end_date >= make_date(v_year, 1, 1)
    union
    select distinct d::date
    from generate_series(
      greatest(new.start_date, make_date(v_year, 1, 1)),
      least(new.end_date, make_date(v_year, 12, 31)),
      interval '1 day'
    ) as d
  )
  select count(*)
    into v_used
  from spent s
  left join tosho.ua_workday_exceptions ex
    on ex.workspace_id = new.workspace_id
   and ex.day = s.day
  where coalesce(ex.is_workday, extract(isodow from s.day) between 1 and 5);

  v_adding := 0; -- v_used уже враховує новий запис

  if v_used > coalesce(v_quota, 10) then
    raise exception 'Лікарняних на рік лишилось % — довший вносить керівництво',
      greatest(0, coalesce(v_quota, 10) - (v_used - tosho.count_absence_business_days(
        new.workspace_id,
        greatest(new.start_date, make_date(v_year, 1, 1)),
        least(new.end_date, make_date(v_year, 12, 31))
      )))
      using errcode = '42501';
  end if;

  return new;
end;
$$;

-- FUNCTION tosho guard_team_absence_self_update()
CREATE FUNCTION tosho.guard_team_absence_self_update() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public'
    AS $$
declare
  v_is_admin boolean := false;
begin
  -- Серверний шлях (service role у netlify-функції) і внутрішні задачі
  -- гардом не обмежуємо: там авторизація вже відпрацювала у коді функції.
  if auth.uid() is null then
    return new;
  end if;

  select (
      lower(coalesce(mv.access_role::text, '')) = 'owner'
      or lower(coalesce(mv.job_role::text, '')) = 'seo'
    )
    into v_is_admin
  from tosho.memberships_view mv
  where mv.user_id = auth.uid()
    and mv.workspace_id = old.workspace_id
  limit 1;

  if coalesce(v_is_admin, false) then
    return new;
  end if;

  if old.status <> 'pending' or new.status <> 'cancelled' then
    raise exception 'Свою заявку можна лише скасувати, поки вона на погодженні'
      using errcode = '42501';
  end if;

  if new.id is distinct from old.id
     or new.user_id is distinct from old.user_id
     or new.workspace_id is distinct from old.workspace_id
     or new.comment is distinct from old.comment
     or new.created_by is distinct from old.created_by
     or new.created_at is distinct from old.created_at
     or new.start_date is distinct from old.start_date
     or new.end_date is distinct from old.end_date
     or new.kind is distinct from old.kind
     or new.decided_by is distinct from old.decided_by
     or new.decided_at is distinct from old.decided_at
     or new.decision_comment is distinct from old.decision_comment
     or new.requested_by is distinct from old.requested_by then
    raise exception 'Під час скасування можна змінити лише статус'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

-- FUNCTION tosho has_finance_access(uuid)
CREATE FUNCTION tosho.has_finance_access(_team_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'tosho', 'auth'
    AS $$
  select
    exists (
      select 1 from public.team_members tm
      where tm.team_id = _team_id and tm.user_id = auth.uid()
    )
    and exists (
      select 1 from tosho.memberships m
      where m.user_id = auth.uid()
        and (
          lower(coalesce(m.role::text, '')) = 'owner'
          or lower(coalesce(m.job_role::text, '')) in ('seo', 'accountant', 'chief_accountant', 'junior_accountant')
        )
    )
    -- Звільненого не пускаємо, навіть якщо посада фінансова. Цей рядок додав
    -- access-lockout.sql; тримаємо обидві копії функції однаковими, інакше
    -- повторний запуск ЦЬОГО файлу мовчки зняв би блокування.
    and not tosho.is_user_blocked(auth.uid());
$$;

-- FUNCTION tosho has_payroll_access(uuid)
CREATE FUNCTION tosho.has_payroll_access(_team_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'tosho', 'auth'
    AS $$
  select
    exists (
      select 1 from public.team_members tm
      where tm.team_id = _team_id and tm.user_id = auth.uid()
    )
    and exists (
      select 1 from tosho.memberships m
      where m.user_id = auth.uid()
        and (
          lower(coalesce(m.role::text, '')) = 'owner'
          or lower(coalesce(m.job_role::text, '')) = 'seo'
        )
    )
    and not tosho.is_user_blocked(auth.uid());
$$;

-- FUNCTION tosho has_site_listing_access(uuid)
CREATE FUNCTION tosho.has_site_listing_access(_team_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'tosho', 'auth'
    AS $$
  select
    exists (
      select 1 from public.team_members tm
      where tm.team_id = _team_id and tm.user_id = auth.uid()
    )
    and exists (
      select 1 from tosho.memberships m
      where m.user_id = auth.uid()
        and (
          lower(coalesce(m.role::text, '')) = 'owner'
          or lower(coalesce(m.job_role::text, '')) in ('seo', 'it_specialist')
        )
    )
    and not tosho.is_user_blocked(auth.uid());
$$;

-- FUNCTION tosho invite_account_state(text)
CREATE FUNCTION tosho.invite_account_state(_email text) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'tosho', 'public'
    AS $$
  select coalesce(
    (
      select jsonb_build_object(
        'userId', u.id,
        'accountExists', true,
        -- "Activated" = the account is independently usable, so a login link
        -- would hand over something its owner already relies on.
        --
        -- Deliberately NOT keyed on last_sign_in_at: consuming a magic link
        -- sets it, yet leaves an account with no password and no membership —
        -- an empty shell that still cannot log in on its own. Treating that as
        -- activated locks the invitee out of the only path back in (observed
        -- 2026-07-27: signed in via link, never set a password, and the gate
        -- then refused to reissue one).
        'activated',
          (u.encrypted_password is not null and u.encrypted_password <> '')
          or exists (
            select 1 from auth.identities i
            where i.user_id = u.id and i.provider <> 'email'
          )
      )
      from auth.users u
      where lower(u.email) = lower(_email)
      order by u.created_at asc
      limit 1
    ),
    jsonb_build_object('userId', null, 'accountExists', false, 'activated', false)
  );
$$;

-- COMMENT tosho FUNCTION invite_account_state(_email text)
COMMENT ON FUNCTION tosho.invite_account_state(_email text) IS 'Activation state of the auth account for an email: {userId, accountExists, activated}. Gate for issuing invite login links — only never-activated accounts may get one. service_role only.';

-- FUNCTION tosho is_last_owner(uuid, uuid)
CREATE FUNCTION tosho.is_last_owner(p_workspace_id uuid, p_user_id uuid) RETURNS boolean
    LANGUAGE sql STABLE
    AS $$
  select
    tosho.is_workspace_owner(p_workspace_id, p_user_id)
    and (
      select count(*)
      from tosho.memberships m
      where m.workspace_id = p_workspace_id
        and m.role = 'owner'
    ) = 1;
$$;

-- FUNCTION tosho is_order_approver(uuid, text)
CREATE FUNCTION tosho.is_order_approver(_user_id uuid, _kind text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'tosho', 'public', 'auth'
    AS $$
  select case
    when _kind = 'launch' then exists (
      select 1
        from tosho.memberships m
       where m.user_id = _user_id
         and lower(coalesce(m.job_role::text, '')) in ('seo', 'chief_accountant')
    )
    else tosho.is_order_invoice_issuer(_user_id)
  end;
$$;

-- FUNCTION tosho is_order_document_clerk(uuid)
CREATE FUNCTION tosho.is_order_document_clerk(_user_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'tosho', 'public', 'auth'
    AS $$
  select exists (
    select 1
      from tosho.memberships m
     where m.user_id = _user_id
       and (
         lower(coalesce(m.role::text, '')) = 'owner'
         or lower(coalesce(m.job_role::text, '')) in ('seo', 'chief_accountant', 'accountant', 'junior_accountant')
       )
  );
$$;

-- FUNCTION tosho is_order_invoice_issuer(uuid)
CREATE FUNCTION tosho.is_order_invoice_issuer(_user_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'tosho', 'public', 'auth'
    AS $$
  select exists (
    select 1
      from tosho.memberships m
     where m.user_id = _user_id
       and (
         lower(coalesce(m.role::text, '')) = 'owner'
         or lower(coalesce(m.job_role::text, '')) in ('seo', 'accountant', 'chief_accountant')
       )
  );
$$;

-- FUNCTION tosho is_order_purchase_none_marker(uuid)
CREATE FUNCTION tosho.is_order_purchase_none_marker(_user_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'tosho', 'public', 'auth'
    AS $$
  select exists (
    select 1
      from tosho.memberships m
     where m.user_id = _user_id
       and lower(coalesce(m.job_role::text, '')) in ('accountant', 'chief_accountant')
  );
$$;

-- FUNCTION tosho is_order_purchase_receiver(uuid)
CREATE FUNCTION tosho.is_order_purchase_receiver(_user_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'tosho', 'public', 'auth'
    AS $$
  select tosho.is_order_invoice_issuer(_user_id)
    or exists (
      select 1
        from tosho.memberships m
       where m.user_id = _user_id
         and lower(coalesce(m.job_role::text, '')) in ('logistics', 'head_of_logistics', 'head_of_production', 'pm')
    );
$$;

-- FUNCTION tosho is_owner_or_seo()
CREATE FUNCTION tosho.is_owner_or_seo() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'tosho', 'public'
    SET row_security TO 'off'
    AS $$
  select exists (
    select 1
    from tosho.memberships m
    where m.user_id = auth.uid()
      and (m.role::text = 'owner' or m.job_role::text = 'seo')
  )
  and not tosho.is_user_blocked(auth.uid());
$$;

-- FUNCTION tosho is_quote_markup_approver(uuid, uuid)
CREATE FUNCTION tosho.is_quote_markup_approver(_user_id uuid, _quote_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'tosho', 'public', 'auth'
    AS $$
  with target as (
    select
      lower(coalesce(q.quote_type::text, '')) = 'print' as is_print,
      (
        select r.print_markup_approver_user_id
          from tosho.company_pricing_rates r
          join tosho.memberships m on m.workspace_id = r.workspace_id
         where m.user_id = _user_id
         limit 1
      ) as print_approver
      from tosho.quotes q
     where q.id = _quote_id
  )
  select case
    -- ПОЛІГРАФІЯ: призначений погоджувач або будь-який СЕО. Головбух і власник
    -- сюди не входять — ні коли налаштування заповнене, ні коли порожнє.
    when (select is_print from target)
      then _user_id = (select print_approver from target)
        or exists (
          select 1
            from tosho.memberships m
           where m.user_id = _user_id
             and lower(coalesce(m.job_role::text, '')) = 'seo'
        )
    -- МЕРЧ І «ІНШЕ»: правило від 30.08.2026 без змін.
    else exists (
      select 1
        from tosho.memberships m
       where m.user_id = _user_id
         and (
           lower(coalesce(m.role::text, '')) = 'owner'
           or lower(coalesce(m.job_role::text, '')) in ('seo', 'chief_accountant')
         )
    )
  end;
$$;

-- FUNCTION tosho is_user_blocked(uuid)
CREATE FUNCTION tosho.is_user_blocked(_user_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'tosho', 'public'
    SET row_security TO 'off'
    AS $$
  select exists (
    select 1
    from tosho.team_member_profiles tmp
    where tmp.user_id = _user_id
      and tmp.employment_status in ('inactive', 'rejected')
  );
$$;

-- COMMENT tosho FUNCTION is_user_blocked(_user_id uuid)
COMMENT ON FUNCTION tosho.is_user_blocked(_user_id uuid) IS 'True when the user has been offboarded (employment_status inactive/rejected). Used by RLS gates to deny all access while keeping their data intact.';

-- FUNCTION tosho is_valid_work_schedule_days(jsonb)
CREATE FUNCTION tosho.is_valid_work_schedule_days(days jsonb) RETURNS boolean
    LANGUAGE sql IMMUTABLE
    AS $$
  select days is null
    or (
      -- жодного ключа поза днями тижня…
      days - array['1', '2', '3', '4', '5', '6', '7'] = '{}'::jsonb
      -- …і жодного значення поза двома режимами
      and not exists (
        select 1 from jsonb_each_text(days) as entry(key, value)
        where entry.value not in ('office', 'remote')
      )
    );
$$;

-- FUNCTION tosho is_workspace_admin(uuid)
CREATE FUNCTION tosho.is_workspace_admin(p_workspace_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'tosho', 'public'
    SET row_security TO 'off'
    AS $$
  select exists (
    select 1
    from tosho.memberships m
    where m.workspace_id = p_workspace_id
      and m.user_id = auth.uid()
      and m.role in ('owner', 'admin')
  )
  and not tosho.is_user_blocked(auth.uid());
$$;

-- FUNCTION tosho is_workspace_admin(uuid, uuid)
CREATE FUNCTION tosho.is_workspace_admin(p_workspace_id uuid, p_user_id uuid) RETURNS boolean
    LANGUAGE sql STABLE
    AS $$
  select exists (
    select 1
    from tosho.memberships m
    where m.workspace_id = p_workspace_id
      and m.user_id = p_user_id
      and m.role in ('owner', 'admin')
  );
$$;

-- FUNCTION tosho is_workspace_member(uuid)
CREATE FUNCTION tosho.is_workspace_member(p_workspace_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'tosho', 'public'
    SET row_security TO 'off'
    AS $$
  select exists (
    select 1
    from tosho.memberships m
    where m.workspace_id = p_workspace_id
      and m.user_id = auth.uid()
  )
  and not tosho.is_user_blocked(auth.uid());
$$;

-- FUNCTION tosho is_workspace_owner(uuid)
CREATE FUNCTION tosho.is_workspace_owner(p_workspace_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'tosho', 'public'
    SET row_security TO 'off'
    AS $$
  select exists (
    select 1
    from tosho.memberships m
    where m.workspace_id = p_workspace_id
      and m.user_id = auth.uid()
      and m.role = 'owner'
  )
  and not tosho.is_user_blocked(auth.uid());
$$;

-- FUNCTION tosho is_workspace_owner(uuid, uuid)
CREATE FUNCTION tosho.is_workspace_owner(p_workspace_id uuid, p_user_id uuid) RETURNS boolean
    LANGUAGE sql STABLE
    AS $$
  select exists (
    select 1
    from tosho.memberships m
    where m.workspace_id = p_workspace_id
      and m.user_id = p_user_id
      and m.role = 'owner'
  );
$$;

-- FUNCTION tosho list_order_legal_entities(uuid)
CREATE FUNCTION tosho.list_order_legal_entities(_team_id uuid) RETURNS TABLE(id uuid, name text, kind text, vat_payer boolean, tax_group text, edrpou text, ipn text, iban text, requisites jsonb)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'tosho', 'public', 'auth'
    AS $$
  select e.id, e.name, e.kind, e.vat_payer, e.tax_group, e.edrpou, e.ipn, e.iban,
    -- лише те, що друкують документи; решта requisites — для фінансового кола
    jsonb_strip_nulls(jsonb_build_object(
      'full_name', e.requisites->'full_name',
      'address', e.requisites->'address',
      'bank', e.requisites->'bank',
      'phone', e.requisites->'phone',
      'signatory_name', e.requisites->'signatory_name',
      'signatory_genitive', e.requisites->'signatory_genitive',
      'signatory_position', e.requisites->'signatory_position',
      'signatory_position_genitive', e.requisites->'signatory_position_genitive',
      'authority', e.requisites->'authority',
      'signature_label', e.requisites->'signature_label'
    )) as requisites
  from tosho.finance_legal_entities e
  where e.team_id = _team_id
    and e.is_active
    and e.kind in ('llc', 'sole_prop')
    and public.is_team_member(_team_id)
  order by e.sort_order, e.name;
$$;

-- FUNCTION tosho list_order_payments(uuid)
CREATE FUNCTION tosho.list_order_payments(p_order_id uuid) RETURNS TABLE(id uuid, amount numeric, paid_at date, kind text, created_at timestamp with time zone, entered_by uuid, entered_by_name text, account_name text, bank_txn_ref text, notes text, cancelled_at timestamp with time zone, cancel_reason text)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'tosho', 'public', 'auth'
    AS $$
declare
  _order tosho.orders;
  _sees_finance boolean;
  _pre numeric;
begin
  select * into _order from tosho.orders o where o.id = p_order_id;
  if not found or not public.is_team_member(_order.team_id) then
    raise exception 'Замовлення не знайдено' using errcode = '42501';
  end if;
  _sees_finance := tosho.is_order_invoice_issuer(auth.uid()) or tosho.has_finance_access(_order.team_id);
  _pre := tosho.order_prepayment_amount(_order);

  return query
    select
      p.id,
      p.amount,
      p.paid_at,
      case
        when coalesce(sum(p.amount) filter (where p.cancelled_at is null) over (
          order by p.paid_at, p.created_at rows between unbounded preceding and 1 preceding
        ), 0) < _pre then 'prepayment'
        else 'balance'
      end,
      p.created_at,
      p.entered_by,
      coalesce(
        (select nullif(btrim(tmp.full_name), '') from tosho.team_member_profiles tmp where tmp.user_id = p.entered_by limit 1),
        (select nullif(btrim(mv.full_name), '') from tosho.memberships_view mv where mv.user_id = p.entered_by limit 1)
      ),
      case when _sees_finance then a.name end,
      case when _sees_finance then p.bank_txn_ref end,
      case when _sees_finance then p.notes end,
      p.cancelled_at,
      p.cancel_reason
    from tosho.finance_payments p
    left join tosho.finance_accounts a on a.id = p.account_id
    where p.order_id = p_order_id
    order by p.paid_at, p.created_at;
end;
$$;

-- FUNCTION tosho list_order_purchases(uuid)
CREATE FUNCTION tosho.list_order_purchases(p_order_id uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'tosho', 'public', 'auth'
    AS $$
declare
  _order tosho.orders;
  _uid uuid := auth.uid();
  _sees_amounts boolean;
begin
  select * into _order from tosho.orders where id = p_order_id;
  if not found or _uid is null or not public.is_team_member(_order.team_id) then
    raise exception 'Замовлення не знайдено' using errcode = '42501';
  end if;
  _sees_amounts := tosho.has_finance_access(_order.team_id) or tosho.is_order_invoice_issuer(_uid);
  if not _sees_amounts and not tosho.is_order_purchase_receiver(_uid) then
    raise exception 'Немає доступу до закупок замовлення' using errcode = '42501';
  end if;

  return coalesce((
    select jsonb_agg(
             to_jsonb(p)
               || jsonb_build_object(
                    'received_by_name',
                    coalesce(
                      (select nullif(btrim(tmp.full_name), '') from tosho.team_member_profiles tmp where tmp.user_id = p.received_by limit 1),
                      (select nullif(btrim(mv.full_name), '') from tosho.memberships_view mv where mv.user_id = p.received_by limit 1)
                    )
                  )
               || case when _sees_amounts then '{}'::jsonb else jsonb_build_object(
                    'amount', null, 'cost_with_vat', null, 'vat_mode', null, 'paid_on', null, 'expense_id', null,
                    'paid_amount', null
                  ) end
             order by p.created_at, p.id
           )
      from tosho.order_purchases p
     where p.order_id = _order.id
  ), '[]'::jsonb);
end;
$$;

-- FUNCTION tosho list_pending_purchase_receipts(uuid)
CREATE FUNCTION tosho.list_pending_purchase_receipts(p_team_id uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'tosho', 'public', 'auth'
    AS $$
begin
  perform tosho.assert_order_purchase_access(p_team_id, 'receiver');

  return jsonb_build_object(
    'pending', coalesce((
      select jsonb_agg(jsonb_build_object(
               'purchase_id', p.id,
               'order_id', o.id,
               'order_number', o.quote_number,
               'description', p.description,
               'supplier_name', p.supplier_name,
               'supplier_invoice_number', p.supplier_invoice_number,
               'supplier_invoice_date', p.supplier_invoice_date
             ) order by p.supplier_invoice_date, p.created_at)
        from tosho.order_purchases p
        join tosho.orders o on o.id = p.order_id
       where p.team_id = p_team_id
         and o.team_id = p_team_id
         and p.received_on is null
         and coalesce(o.order_status, '') not in ('completed', 'cancelled')
    ), '[]'::jsonb),
    'none_orders', coalesce((
      select jsonb_agg(jsonb_build_object(
               'order_id', o.id,
               'order_number', o.quote_number,
               'marked_at', o.purchases_none_at,
               'marked_by_name', coalesce(
                 (select nullif(btrim(tmp.full_name), '') from tosho.team_member_profiles tmp where tmp.user_id = o.purchases_none_by limit 1),
                 (select nullif(btrim(mv.full_name), '') from tosho.memberships_view mv where mv.user_id = o.purchases_none_by limit 1)
               )
             ) order by o.purchases_none_at desc)
        from tosho.orders o
       where o.team_id = p_team_id
         and o.purchases_none_at is not null
         and coalesce(o.order_status, '') not in ('completed', 'cancelled')
    ), '[]'::jsonb)
  );
end;
$$;

-- FUNCTION tosho list_supplier_products(text, text[], text, integer, integer)
CREATE FUNCTION tosho.list_supplier_products(p_slug text, p_terms text[] DEFAULT NULL::text[], p_category text DEFAULT NULL::text, p_limit integer DEFAULT 40, p_offset integer DEFAULT 0) RETURNS TABLE(id uuid, supplier_slug text, article text, name text, vendor text, category text, price numeric, currency text, price_kind text, url text, image_url text, color text, size text, total bigint)
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  -- `MATERIALIZED` і поріг у три символи — з тієї самої причини, що в
  -- search_supplier_pool, і рівно тими самими словами пояснено там. Коротко:
  -- без `materialized` шаблони перераховуються на кожен рядок (замір дав
  -- різницю в 38 разів), а двосимвольний шаблон тригрaмний покажчик обслужити
  -- не може за побудовою й вироджується в повний скан.
  with pat as materialized (
    -- Порожній масив дає arr = null, і тоді умови за словами немає — це
    -- «показати все», режим перегляду сторінки постачальника.
    select array_agg('%' || t || '%') as arr
    from unnest(coalesce(p_terms, '{}'::text[])) as t
    where length(btrim(t)) >= 3
  ),
  hit as (
    -- ЛИШЕ id І name, НАВМИСНО. Це CTE читається двічі, тож Postgres його
    -- матеріалізує; з усіма колонками й attrs->>'color' матеріалізувались
    -- усі 10 234 рядки Аванпринта разом із розтоастованими описами (9,5 МБ),
    -- вилітали в темп-файли й перегляд тривав 1–3 с. Із двома вузькими
    -- колонками — 16 мс (заміряно 09.09.2026); решту колонок і колір
    -- дочитуємо за первинним ключем лише для рядків самої сторінки.
    select sp.id, sp.name
    from tosho.supplier_products sp
    cross join pat
    where sp.supplier_slug = p_slug
      and sp.is_active
      and (p_category is null or sp.category = p_category)
      and (pat.arr is null or sp.name ilike any (pat.arr) or sp.article ilike any (pat.arr))
  ),
  page as (
    -- Сторінка — це N різних назв; рядки (кольори, розміри) цих назв їдуть усі.
    select hit.name, count(*) over () as total
    from hit
    group by hit.name
    order by hit.name
    limit greatest(p_limit, 1)
    offset greatest(p_offset, 0)
  )
  select
    sp.id, sp.supplier_slug, sp.article, sp.name, sp.vendor, sp.category,
    sp.price, sp.currency, sp.price_kind, sp.url, sp.image_url,
    -- Розмір поруч із кольором: у Trele рядок — це пара «колір + розмір», і
    -- без нього варіанти одного кольору стають однаковими підписами. Тим самим
    -- рухом, що в search_supplier_pool.
    sp.attrs->>'color' as color, sp.attrs->>'size' as size, page.total
  from page
  join hit on hit.name = page.name
  join tosho.supplier_products sp on sp.id = hit.id
  order by sp.name, sp.id
$$;

-- FUNCTION tosho log_company_pricing_rate_change()
CREATE FUNCTION tosho.log_company_pricing_rate_change() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public'
    AS $$
begin
  if tg_op = 'INSERT' then
    insert into tosho.company_pricing_rate_changes (workspace_id, field, old_value, new_value, changed_by)
    values (new.workspace_id, 'fixed_cost_rate', null, new.fixed_cost_rate, new.updated_by),
           (new.workspace_id, 'vat_rate', null, new.vat_rate, new.updated_by);
    return new;
  end if;

  if new.fixed_cost_rate is distinct from old.fixed_cost_rate then
    insert into tosho.company_pricing_rate_changes (workspace_id, field, old_value, new_value, changed_by)
    values (new.workspace_id, 'fixed_cost_rate', old.fixed_cost_rate, new.fixed_cost_rate, new.updated_by);
  end if;

  if new.vat_rate is distinct from old.vat_rate then
    insert into tosho.company_pricing_rate_changes (workspace_id, field, old_value, new_value, changed_by)
    values (new.workspace_id, 'vat_rate', old.vat_rate, new.vat_rate, new.updated_by);
  end if;

  return new;
end;
$$;

-- FUNCTION tosho log_manager_rate_change()
CREATE FUNCTION tosho.log_manager_rate_change() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public'
    AS $$
begin
  if tg_op = 'INSERT' then
    insert into tosho.team_member_manager_rate_changes (workspace_id, user_id, old_rate, new_rate, changed_by)
    values (new.workspace_id, new.user_id, null, new.manager_rate, new.updated_by);
    return new;
  end if;

  if new.manager_rate is distinct from old.manager_rate then
    insert into tosho.team_member_manager_rate_changes (workspace_id, user_id, old_rate, new_rate, changed_by)
    values (new.workspace_id, new.user_id, old.manager_rate, new.manager_rate, new.updated_by);
  end if;

  return new;
end;
$$;

-- FUNCTION tosho log_order_purchase_event(uuid, text)
CREATE FUNCTION tosho.log_order_purchase_event(_order_id uuid, _title text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public', 'auth'
    AS $$
declare
  _order tosho.orders;
  _uid uuid := auth.uid();
begin
  select * into _order from tosho.orders where id = _order_id;
  if not found or _uid is null then
    return;
  end if;
  insert into public.activity_log (
    team_id, user_id, actor_name, action, entity_type, entity_id, title, href, metadata
  ) values (
    _order.team_id,
    _uid,
    coalesce(
      (select nullif(btrim(tmp.full_name), '') from tosho.team_member_profiles tmp where tmp.user_id = _uid limit 1),
      (select nullif(btrim(mv.full_name), '') from tosho.memberships_view mv where mv.user_id = _uid limit 1),
      (select u.email::text from auth.users u where u.id = _uid)
    ),
    'order_purchase',
    'orders',
    _order.id::text,
    _title,
    '/orders/production/' || _order.id::text,
    jsonb_build_object('quote_id', coalesce(_order.quote_id::text, _order.id::text), 'order_id', _order.id::text)
  );
end;
$$;

-- FUNCTION tosho log_role_module_defaults_change()
CREATE FUNCTION tosho.log_role_module_defaults_change() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public'
    AS $$
declare
  v_action text;
  v_role text;
  v_module text;
  v_enabled boolean;
begin
  if tg_op = 'DELETE' then
    v_action := 'role_default_cleared';
    v_role := old.job_role;
    v_module := old.module_key;
    v_enabled := old.enabled;
  else
    v_action := case when tg_op = 'INSERT' then 'role_default_set' else 'role_default_changed' end;
    v_role := new.job_role;
    v_module := new.module_key;
    v_enabled := new.enabled;
  end if;

  insert into tosho.audit_log (workspace_id, actor_user_id, action, entity_type, entity_id, changed)
  values (
    coalesce(new.workspace_id, old.workspace_id),
    auth.uid(),
    v_action,
    'role_module_default',
    null,
    jsonb_build_object('job_role', v_role, 'module_key', v_module, 'enabled', v_enabled)
  );

  return coalesce(new, old);
end;
$$;

-- FUNCTION tosho log_run_income_change()
CREATE FUNCTION tosho.log_run_income_change() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public'
    AS $$
declare
  v_team_id uuid;
  v_actor uuid := auth.uid();
  v_last_id bigint;
begin
  -- Нові тиражі створюються з нулем — це не «зміна заробітку», а заготовка.
  if tg_op = 'INSERT' and coalesce(new.desired_manager_income, 0) = 0 then
    return new;
  end if;
  if tg_op = 'UPDATE'
     and new.desired_manager_income is not distinct from old.desired_manager_income then
    return new;
  end if;

  select q.team_id into v_team_id from tosho.quotes q where q.id = new.quote_id;
  if v_team_id is null then
    return new;
  end if;

  -- ВАЖЛИВО: тиражі автозберігаються через 900 мс після кожної правки, тож
  -- наївний INSERT перетворив би історію на стрічку з двадцяти рядків за одне
  -- редагування. Правки тієї самої людини в тому самому тиражі протягом
  -- 5 хвилин схлопуємо в один запис: old_income лишається тим, з чого людина
  -- почала, new_income доїжджає до того, чим закінчила.
  select h.id into v_last_id
    from tosho.quote_run_income_changes h
   where h.run_id = new.id
     and h.changed_by is not distinct from v_actor
     and h.changed_at > now() - interval '5 minutes'
   order by h.changed_at desc
   limit 1;

  if v_last_id is not null then
    update tosho.quote_run_income_changes
       set new_income = new.desired_manager_income,
           changed_at = now()
     where id = v_last_id;
    return new;
  end if;

  insert into tosho.quote_run_income_changes
    (team_id, quote_id, run_id, old_income, new_income, changed_by)
  values
    (v_team_id, new.quote_id, new.id,
     case when tg_op = 'UPDATE' then old.desired_manager_income else null end,
     new.desired_manager_income, v_actor);

  return new;
end;
$$;

-- FUNCTION tosho merge_catalog_method(uuid, uuid)
CREATE FUNCTION tosho.merge_catalog_method(p_loser uuid, p_winner uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'pg_catalog'
    AS $$
declare
  v_team uuid;
  v_kind uuid;
  v_loser_name text;
  v_winner_name text;
  v_winner_kind uuid;
  v_models integer := 0;
  v_quotes integer := 0;
  v_orders integer := 0;
begin
  if p_loser = p_winner then
    return;
  end if;

  -- Той, хто зникає, записується ВЛАСНОЮ назвою («Шовкотрафарет», «УФ дрк»), а
  -- той, хто лишається, — канонічною з довідника. Інакше в журналі стояло б
  -- «Шовкодрук → Шовкодрук», і сліду того, що саме злили, не лишилось би.
  select m.team_id, m.kind_id, m.name
    into v_team, v_kind, v_loser_name
  from tosho.catalog_methods m
  where m.id = p_loser;
  if v_loser_name is null then
    return; -- уже злитий попереднім запуском
  end if;

  select m.kind_id, coalesce(d.name, m.name)
    into v_winner_kind, v_winner_name
  from tosho.catalog_methods m
  left join tosho.method_directory d on d.id = m.directory_id
  where m.id = p_winner;
  if v_winner_name is null then
    raise exception 'merge_catalog_method: метод-переможець % не існує', p_winner;
  end if;
  if v_winner_kind is distinct from v_kind then
    raise exception 'merge_catalog_method: % і % належать різним видам товару', p_loser, p_winner;
  end if;

  select count(*) into v_models
  from tosho.catalog_model_methods where method_id = p_loser;

  insert into tosho.catalog_model_methods (model_id, method_id)
  select model_id, p_winner from tosho.catalog_model_methods where method_id = p_loser
  on conflict do nothing;

  delete from tosho.catalog_model_methods where method_id = p_loser;

  update tosho.quote_items
  set methods = tosho.swap_method_id(methods, p_loser, p_winner)
  where jsonb_typeof(methods) = 'array'
    and methods @> jsonb_build_array(jsonb_build_object('method_id', p_loser::text));
  get diagnostics v_quotes = row_count;

  update tosho.order_items
  set methods = tosho.swap_method_id(methods, p_loser, p_winner)
  where jsonb_typeof(methods) = 'array'
    and methods @> jsonb_build_array(jsonb_build_object('method_id', p_loser::text));
  get diagnostics v_orders = row_count;

  insert into tosho.catalog_method_merges
    (team_id, kind_id, loser_id, loser_name, winner_id, winner_name,
     moved_model_links, moved_quote_items, moved_order_items)
  values (v_team, v_kind, p_loser, v_loser_name, p_winner, v_winner_name,
          v_models, v_quotes, v_orders);

  delete from tosho.catalog_methods where id = p_loser;
end;
$$;

-- COMMENT tosho FUNCTION merge_catalog_method(p_loser uuid, p_winner uuid)
COMMENT ON FUNCTION tosho.merge_catalog_method(p_loser uuid, p_winner uuid) IS 'Зводить метод-дубль до канонічного всередині одного виду: переносить товари, позиції прорахунків і замовлень, пише в catalog_method_merges, видаляє дубль.';

-- FUNCTION tosho method_directory_sync_name()
CREATE FUNCTION tosho.method_directory_sync_name() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'tosho', 'pg_catalog'
    AS $$
begin
  if new.name is distinct from old.name then
    update tosho.catalog_methods
    set name = new.name, updated_at = now()
    where directory_id = new.id and name is distinct from new.name;
  end if;
  return null;
end;
$$;

-- FUNCTION tosho method_directory_touch()
CREATE FUNCTION tosho.method_directory_touch() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'tosho', 'pg_catalog'
    AS $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- FUNCTION tosho my_workspace_id()
CREATE FUNCTION tosho.my_workspace_id() RETURNS uuid
    LANGUAGE sql STABLE
    AS $$
  select m.workspace_id
  from tosho.memberships m
  where m.user_id = auth.uid()
  order by m.created_at asc
  limit 1
$$;

-- FUNCTION tosho next_dev_request_number(uuid)
CREATE FUNCTION tosho.next_dev_request_number(p_team_id uuid) RETURNS bigint
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public'
    AS $$
declare
  v_number bigint;
begin
  if p_team_id is null then
    raise exception 'team_id is required';
  end if;

  insert into tosho.document_counters as c (team_id, kind, entity_key, period, last_number)
  values (p_team_id, 'dev_request', '', '', 1)
  on conflict (team_id, kind, entity_key, period)
    do update set last_number = c.last_number + 1, updated_at = now()
  returning c.last_number into v_number;

  return v_number;
end;
$$;

-- COMMENT tosho FUNCTION next_dev_request_number(p_team_id uuid)
COMMENT ON FUNCTION tosho.next_dev_request_number(p_team_id uuid) IS 'Наступний номер картки tosho.dev_requests. Тільки для service_role (Telegram-бот): auth.uid() у бота порожній, тож next_document_number йому недоступна. Браузер користується next_document_number з перевіркою членства.';

-- FUNCTION tosho next_document_number(uuid, text, text, text)
CREATE FUNCTION tosho.next_document_number(p_team_id uuid, p_kind text, p_entity_key text, p_period text) RETURNS bigint
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public'
    AS $$
declare
  v_number bigint;
begin
  if p_team_id is null or p_kind is null or p_entity_key is null or p_period is null then
    raise exception 'team_id, kind, entity_key and period are required';
  end if;
  if not public.is_team_member(p_team_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  insert into tosho.document_counters as c (team_id, kind, entity_key, period, last_number)
  values (p_team_id, p_kind, p_entity_key, p_period, 1)
  on conflict (team_id, kind, entity_key, period)
    do update set last_number = c.last_number + 1, updated_at = now()
  returning c.last_number into v_number;

  return v_number;
end;
$$;

-- FUNCTION tosho next_quote_number(uuid)
CREATE FUNCTION tosho.next_quote_number(_team_id uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    AS $$
declare
  new_counter int;
  yr text;
begin
  yr := to_char(now(), 'YYYY');

  insert into tosho.quote_counters(team_id, counter)
  values (_team_id, 0)
  on conflict (team_id) do nothing;

  update tosho.quote_counters
  set counter = counter + 1
  where team_id = _team_id
  returning counter into new_counter;

  return 'PR-' || yr || '-' || lpad(new_counter::text, 5, '0');
end;
$$;

-- FUNCTION tosho normalize_method_name(text)
CREATE FUNCTION tosho.normalize_method_name(p_name text) RETURNS text
    LANGUAGE sql IMMUTABLE STRICT
    SET search_path TO 'pg_catalog'
    AS $$
  select nullif(lower(regexp_replace(translate(p_name, 'ёЁ', 'еЕ'), '[^[:alnum:]]+', '', 'g')), '')
$$;

-- COMMENT tosho FUNCTION normalize_method_name(p_name text)
COMMENT ON FUNCTION tosho.normalize_method_name(p_name text) IS 'Ключ порівняння назв методів нанесення: без регістру, пробілів і розділових знаків. Дзеркало normalizeMethodName() у src/lib/catalogMethodName.ts.';

-- FUNCTION tosho order_items_guard_document_name()
CREATE FUNCTION tosho.order_items_guard_document_name() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public', 'auth'
    AS $$
begin
  if new.document_name is distinct from old.document_name
     and auth.uid() is not null
     and not tosho.is_order_document_clerk(auth.uid()) then
    raise exception 'Назву в документах правлять СЕО і бухгалтерія.' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- FUNCTION tosho order_items_guard_insert()
CREATE FUNCTION tosho.order_items_guard_insert() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public', 'auth'
    AS $$
declare
  _order tosho.orders;
begin
  if auth.uid() is null then
    return new;
  end if;
  select * into _order from tosho.orders o where o.id = new.order_id;
  if not found then
    return new;
  end if;
  if _order.invoice_number is not null
     or _order.invoice_requested_at is not null
     or _order.specification_signed_at is not null
     or _order.order_status in ('cancelled', 'production_started', 'in_production', 'ready', 'shipped', 'completed') then
    raise exception 'Замовлення вже оформлене (рахунок, СП або запуск) — позиції сюди не додаються'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

-- FUNCTION tosho order_paid_total(uuid)
CREATE FUNCTION tosho.order_paid_total(_order_id uuid) RETURNS numeric
    LANGUAGE sql STABLE
    SET search_path TO 'tosho', 'public'
    AS $$
  select coalesce(sum(amount), 0)
    from tosho.finance_payments
   where order_id = _order_id and cancelled_at is null;
$$;

-- FUNCTION tosho order_payment_status_from_sum(numeric, numeric, numeric, text)
CREATE FUNCTION tosho.order_payment_status_from_sum(_paid numeric, _total numeric, _pre numeric, _current text) RETURNS text
    LANGUAGE sql IMMUTABLE
    AS $$
  select case
    when coalesce(_paid, 0) <= 0 then 'awaiting_payment'
    when coalesce(_total, 0) > 0 and _paid >= _total then 'fully_paid'
    when (_pre > 0 and _paid >= _pre) or (coalesce(_pre, 0) = 0 and _paid > 0) then
      case when _current = 'awaiting_balance' then 'awaiting_balance' else 'partially_paid' end
    else 'awaiting_payment'
  end;
$$;

-- FUNCTION tosho order_payment_summary(uuid)
CREATE FUNCTION tosho.order_payment_summary(_order_id uuid) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO 'tosho', 'public'
    AS $$
  select jsonb_build_object(
    'payment_status', o.payment_status,
    'paid_total', tosho.order_paid_total(o.id)
  )
    from tosho.orders o
   where o.id = _order_id;
$$;

-- TABLE tosho orders
CREATE TABLE tosho.orders (
    id uuid NOT NULL,
    team_id uuid NOT NULL,
    quote_id uuid,
    customer_id uuid,
    quote_number text,
    customer_name text,
    customer_logo_url text,
    party_type text DEFAULT 'customer'::text NOT NULL,
    manager_user_id uuid,
    manager_label text,
    currency text DEFAULT 'UAH'::text NOT NULL,
    total numeric DEFAULT 0 NOT NULL,
    payment_method_label text,
    order_status text DEFAULT 'new'::text NOT NULL,
    payment_status text DEFAULT 'awaiting_payment'::text NOT NULL,
    delivery_status text DEFAULT 'not_shipped'::text NOT NULL,
    contact_email text,
    contact_phone text,
    legal_entity_label text,
    signatory_label text,
    design_statuses jsonb DEFAULT '[]'::jsonb NOT NULL,
    documents jsonb DEFAULT '{}'::jsonb NOT NULL,
    readiness_steps jsonb DEFAULT '[]'::jsonb NOT NULL,
    blockers jsonb DEFAULT '[]'::jsonb NOT NULL,
    readiness_column text DEFAULT 'ready'::text NOT NULL,
    has_approved_visualization boolean DEFAULT false NOT NULL,
    has_approved_layout boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    payment_method_id text,
    payment_terms text DEFAULT '70/30'::text NOT NULL,
    incoterms_code text DEFAULT 'FCA'::text NOT NULL,
    incoterms_place text,
    customer_tax_id text,
    customer_iban text,
    customer_bank_details text,
    customer_legal_address text,
    customer_signatory_authority text,
    contract_created_at timestamp with time zone,
    specification_created_at timestamp with time zone,
    prepayment_pct numeric(5,2),
    balance_pct numeric(5,2),
    balance_timing text,
    balance_days_after_shipment integer,
    contract_number text,
    contract_date date,
    contract_production_days integer,
    contract_auto_prolongation boolean DEFAULT false NOT NULL,
    np_ttn_number text,
    np_ttn_ref text,
    np_ttn_cost numeric,
    np_ttn_estimated_delivery text,
    np_ttn_created_at timestamp with time zone,
    delivery_type text,
    delivery_details jsonb,
    packaging text,
    design_task_id text,
    design_task_number text,
    invoice_number text,
    invoice_created_at timestamp with time zone,
    balance_days_kind text,
    invoice_requested_at timestamp with time zone,
    invoice_requested_by uuid,
    invoice_date date,
    invoice_issued_by uuid,
    invoice_returned_at timestamp with time zone,
    invoice_return_note text,
    contract_signed_at timestamp with time zone,
    contract_signed_by uuid,
    contract_signed_via text,
    specification_signed_at timestamp with time zone,
    specification_signed_by uuid,
    specification_signed_via text,
    our_legal_entity_id uuid,
    our_legal_entity jsonb,
    closing_document text,
    act_number text,
    act_date date,
    waybill_number text,
    waybill_date date,
    specification_number integer,
    purchases_none_at timestamp with time zone,
    purchases_none_by uuid,
    spec_include_visualization boolean,
    spec_template text,
    CONSTRAINT orders_balance_days_after_shipment_chk CHECK (((balance_days_after_shipment IS NULL) OR (balance_days_after_shipment > 0))),
    CONSTRAINT orders_balance_days_kind_chk CHECK (((balance_days_kind IS NULL) OR (balance_days_kind = ANY (ARRAY['working'::text, 'calendar'::text])))),
    CONSTRAINT orders_balance_timing_chk CHECK (((balance_timing IS NULL) OR (balance_timing = ANY (ARRAY['before_shipment'::text, 'after_shipment'::text])))),
    CONSTRAINT orders_closing_document_check CHECK (((closing_document IS NULL) OR (closing_document = ANY (ARRAY['waybill'::text, 'act'::text])))),
    CONSTRAINT orders_contract_signed_via_chk CHECK (((contract_signed_via IS NULL) OR (contract_signed_via = ANY (ARRAY['paper'::text, 'vchasno'::text, 'medoc'::text])))),
    CONSTRAINT orders_spec_template_check CHECK (((spec_template IS NULL) OR (spec_template = ANY (ARRAY['merch'::text, 'print'::text, 'design'::text])))),
    CONSTRAINT orders_specification_signed_via_chk CHECK (((specification_signed_via IS NULL) OR (specification_signed_via = ANY (ARRAY['paper'::text, 'vchasno'::text, 'medoc'::text]))))
);

-- COMMENT tosho COLUMN orders.delivery_type
COMMENT ON COLUMN tosho.orders.delivery_type IS 'Логістика: тип доставки (nova_poshta/pickup/taxi/cargo), як у quotes.delivery_type.';

-- COMMENT tosho COLUMN orders.delivery_details
COMMENT ON COLUMN tosho.orders.delivery_details IS 'Логістика: структурований знімок доставки (jsonb), як у quotes.delivery_details.';

-- COMMENT tosho COLUMN orders.packaging
COMMENT ON COLUMN tosho.orders.packaging IS 'Пакування: вільний опис вимог до пакування.';

-- COMMENT tosho COLUMN orders.design_task_id
COMMENT ON COLUMN tosho.orders.design_task_id IS 'Soft-link на дизайн-задачу (activity_log.id), обрану/створену із замовлення.';

-- COMMENT tosho COLUMN orders.design_task_number
COMMENT ON COLUMN tosho.orders.design_task_number IS 'Номер привʼязаної дизайн-задачі (TS-MMYY-NNNN) для відображення.';

-- COMMENT tosho COLUMN orders.invoice_number
COMMENT ON COLUMN tosho.orders.invoice_number IS 'Номер рахунку. Видається лічильником при першій генерації; редагується бухгалтерією.';

-- COMMENT tosho COLUMN orders.invoice_requested_at
COMMENT ON COLUMN tosho.orders.invoice_requested_at IS 'Коли менеджер попросив рахунок. Лишається й після виписки — видно, хто й коли просив.';

-- COMMENT tosho COLUMN orders.invoice_date
COMMENT ON COLUMN tosho.orders.invoice_date IS 'Дата рахунку з BAS. Задає бухгалтер, це не дата друку і не дата внесення.';

-- COMMENT tosho COLUMN orders.invoice_return_note
COMMENT ON COLUMN tosho.orders.invoice_return_note IS 'Чому бухгалтер повернув запит. Новий запит менеджера її стирає.';

-- COMMENT tosho COLUMN orders.contract_signed_at
COMMENT ON COLUMN tosho.orders.contract_signed_at IS 'Договір підписаний обома сторонами (позначає менеджер). На наступних замовленнях замовника успадковується.';

-- COMMENT tosho COLUMN orders.specification_signed_at
COMMENT ON COLUMN tosho.orders.specification_signed_at IS 'СП підписана замовником — папір, Вчасно чи Медок. Без неї запуск лише з дозволу (REQ-322 p8).';

-- COMMENT tosho COLUMN orders.specification_number
COMMENT ON COLUMN tosho.orders.specification_number IS 'Номер СП у межах договору (1, 2, 3…). Видає тригер orders_document_numbers; групова СП ставить один номер усім своїм замовленням.';

-- COMMENT tosho COLUMN orders.purchases_none_at
COMMENT ON COLUMN tosho.orders.purchases_none_at IS 'Бухгалтерія позначила «закупок немає» — гейт ВН пропускає замовлення без рядків закупок.';

-- COMMENT tosho COLUMN orders.spec_include_visualization
COMMENT ON COLUMN tosho.orders.spec_include_visualization IS 'Чи друкувати в СП погоджений візуал. NULL — так, якщо він погоджений.';

-- COMMENT tosho COLUMN orders.spec_template
COMMENT ON COLUMN tosho.orders.spec_template IS 'Шаблон СП: merch (товари), print (поліграфія), design (дизайн-послуги). NULL — товари.';

-- FUNCTION tosho order_payment_total(tosho.orders)
CREATE FUNCTION tosho.order_payment_total(_order tosho.orders) RETURNS numeric
    LANGUAGE sql STABLE
    SET search_path TO 'tosho', 'public'
    AS $$
  select coalesce(
    nullif(_order.total, 0),
    nullif((select q.total from tosho.quotes q where q.id = _order.quote_id and q.team_id = _order.team_id), 0),
    nullif((select sum(i.line_total) from tosho.order_items i where i.order_id = _order.id), 0),
    0
  );
$$;

-- FUNCTION tosho order_prepayment_amount(tosho.orders)
CREATE FUNCTION tosho.order_prepayment_amount(_order tosho.orders) RETURNS numeric
    LANGUAGE sql STABLE
    SET search_path TO 'tosho', 'public'
    AS $$
  select round(
    tosho.order_payment_total(_order) * coalesce(
      _order.prepayment_pct,
      (
        select c.prepayment_pct
          from tosho.orders c
         where _order.customer_id is not null
           and c.team_id = _order.team_id
           and c.customer_id = _order.customer_id
           and c.our_legal_entity_id is not distinct from _order.our_legal_entity_id
           and c.contract_created_at is not null
         order by coalesce(c.contract_date::text, c.contract_created_at::text) desc
         limit 1
      ),
      case coalesce(nullif(btrim(_order.payment_terms), ''), '70/30')
        when '50/50' then 50
        when '70/30' then 70
        when '100_prepaid' then 100
        when '100_after' then 0
      end,
      0
    ) / 100,
    2
  );
$$;

-- FUNCTION tosho order_purchase_expense_notes(uuid, text, text)
CREATE FUNCTION tosho.order_purchase_expense_notes(_order_id uuid, _description text, _invoice text) RETURNS text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'tosho', 'public', 'auth'
    AS $$
  select concat_ws(
    ' · ',
    coalesce((select nullif(btrim(o.quote_number), '') from tosho.orders o where o.id = _order_id), _order_id::text),
    _description,
    _invoice
  );
$$;

-- FUNCTION tosho order_purchases_guard_delete()
CREATE FUNCTION tosho.order_purchases_guard_delete() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'tosho', 'public', 'auth'
    AS $$
begin
  if old.expense_id is not null
     and auth.uid() is not null
     and coalesce(current_setting('tosho.purchase_sync', true), '') <> 'on' then
    raise exception 'Закупку «%» оплачено — спершу скасуйте оплату', old.description
      using errcode = '42501';
  end if;
  return old;
end;
$$;

-- FUNCTION tosho orders_payment_basis_sync()
CREATE FUNCTION tosho.orders_payment_basis_sync() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public', 'auth'
    AS $$
begin
  if exists (select 1 from tosho.finance_payments p where p.order_id = new.id and p.cancelled_at is null) then
    perform tosho.recompute_order_payment_status(new.id);
  end if;
  return null;
end;
$$;

-- FUNCTION tosho orders_purchases_none_guard()
CREATE FUNCTION tosho.orders_purchases_none_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'tosho', 'public', 'auth'
    AS $$
begin
  if auth.uid() is null or coalesce(current_setting('tosho.purchase_sync', true), '') = 'on' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.purchases_none_at := null;
    new.purchases_none_by := null;
    return new;
  end if;
  if new.purchases_none_at is distinct from old.purchases_none_at
     or new.purchases_none_by is distinct from old.purchases_none_by then
    raise exception 'Позначку «закупок немає» ставить бухгалтерія у вкладці «Економіка»'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

-- FUNCTION tosho orders_waybill_purchase_gate()
CREATE FUNCTION tosho.orders_waybill_purchase_gate() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public', 'auth'
    AS $$
declare
  _total integer;
  _pending text[];
  _pending_count integer;
begin
  if new.waybill_number is null
     or coalesce(new.closing_document, 'waybill') = 'act'
     or auth.uid() is null
     -- Номер ВН уже був чинним (був і замовлення закривалось не актом): не чіпаємо.
     or (old.waybill_number is not null and coalesce(old.closing_document, 'waybill') <> 'act') then
    return new;
  end if;

  select count(*),
         count(*) filter (where received_on is null),
         (array_agg(description order by created_at) filter (where received_on is null))[1:5]
    into _total, _pending_count, _pending
    from tosho.order_purchases
   where order_id = new.id;

  if _total = 0 and new.purchases_none_at is null then
    raise exception 'Внесіть закупки або позначку «закупок немає»' using errcode = 'P0001';
  end if;
  if _pending_count > 0 then
    raise exception 'Склад ще не підтвердив отримання: %',
      array_to_string(_pending, ', ')
        || case when _pending_count > 5 then format(' та ще %s', _pending_count - 5) else '' end
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;

-- FUNCTION tosho pay_order_purchase(uuid, date, uuid, numeric)
CREATE FUNCTION tosho.pay_order_purchase(p_id uuid, p_paid_on date, p_account_id uuid, p_amount numeric) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public', 'auth'
    AS $$
declare
  _row tosho.order_purchases;
  _order tosho.orders;
  _account tosho.finance_accounts;
  _today date := (now() at time zone 'Europe/Kyiv')::date;
  _amount numeric := round(p_amount, 2);
  _category_id uuid;
  _category_active boolean;
  _expense_id uuid;
begin
  select * into _row from tosho.order_purchases where id = p_id for update;
  if not found then
    raise exception 'Закупку не знайдено' using errcode = '22023';
  end if;
  perform tosho.assert_order_purchase_access(_row.team_id, 'writer');
  if _row.expense_id is not null then
    raise exception 'Закупку вже оплачено' using errcode = '22023';
  end if;
  if _amount is null or _amount <= 0 then
    raise exception 'Сума платежу має бути більшою за нуль' using errcode = '22023';
  end if;
  if p_paid_on is null or p_paid_on > _today then
    raise exception 'Дата оплати не може бути в майбутньому' using errcode = '22023';
  end if;

  select * into _order from tosho.orders where id = _row.order_id;

  select * into _account
    from tosho.finance_accounts
   where id = p_account_id and team_id = _row.team_id and is_active;
  if not found then
    raise exception 'Оберіть рахунок, з якого платили' using errcode = '22023';
  end if;
  if _account.currency <> 'UAH' then
    raise exception 'Рахунок «%» не гривневий', _account.name using errcode = '22023';
  end if;
  if _account.legal_entity_id is not null
     and _order.our_legal_entity_id is not null
     and _account.legal_entity_id <> _order.our_legal_entity_id then
    raise exception 'Рахунок «%» належить іншій юрособі', _account.name using errcode = '22023';
  end if;

  -- Категорія «Закупки під замовлення» — одна на команду; два паралельні
  -- платежі не заводять дві. Активна — першою; якщо лишилась лише вимкнена,
  -- вмикаємо її: інакше витрата лягла б у сховану категорію.
  perform pg_advisory_xact_lock(hashtext('tosho.order_purchase_category:' || _row.team_id::text));
  select c.id, c.is_active into _category_id, _category_active
    from tosho.finance_expense_categories c
   where c.team_id = _row.team_id and lower(btrim(c.name)) = lower('Закупки під замовлення')
   order by c.is_active desc, c.created_at
   limit 1;
  if _category_id is not null and not _category_active then
    update tosho.finance_expense_categories set is_active = true where id = _category_id;
  end if;
  if _category_id is null then
    insert into tosho.finance_expense_categories (team_id, name, kind, is_active, sort_order)
    values (
      _row.team_id, 'Закупки під замовлення', 'variable', true,
      coalesce((select max(c.sort_order) + 1 from tosho.finance_expense_categories c where c.team_id = _row.team_id), 0)
    )
    returning id into _category_id;
  end if;

  insert into tosho.finance_expenses (
    team_id, legal_entity_id, account_id, category_id, supplier_name,
    amount, vat_amount, expense_date, currency, notes, entered_by
  ) values (
    -- Замовлення без юрособи: беремо юрособу рахунку, щоб витрата не випала з підсумків по юрособах.
    _row.team_id, coalesce(_order.our_legal_entity_id, _account.legal_entity_id), _account.id, _category_id, _row.supplier_name,
    _amount,
    case when _row.vat_mode = 'with_vat' then round(_amount / 6, 2) else 0 end,
    p_paid_on, 'UAH',
    tosho.order_purchase_expense_notes(_order.id, _row.description, _row.supplier_invoice_number),
    auth.uid()
  )
  returning id into _expense_id;

  update tosho.order_purchases
     set expense_id = _expense_id, paid_on = p_paid_on, paid_amount = _amount
   where id = p_id;

  perform tosho.log_order_purchase_event(_order.id, 'Закупку оплачено');

  return _expense_id;
end;
$$;

-- FUNCTION tosho quote_deal_type_default_markup(text)
CREATE FUNCTION tosho.quote_deal_type_default_markup(p_deal_type text) RETURNS numeric
    LANGUAGE sql IMMUTABLE
    AS $$
  select (margin / (100 - margin)) * 100
  from (
    select case coalesce(nullif(p_deal_type, ''), 'standard')
      when 'tender' then 30::numeric
      when 'design' then 40::numeric
      when 'custom' then 45::numeric
      else 35::numeric
    end as margin
  ) s;
$$;

-- COMMENT tosho FUNCTION quote_deal_type_default_markup(p_deal_type text)
COMMENT ON FUNCTION tosho.quote_deal_type_default_markup(p_deal_type text) IS 'Накрутка, яку CRM підставляє для цього типу угоди (REQ-182). Дзеркало QUOTE_DEAL_TYPES із src/lib/quoteDealType.ts — міняти разом.';

-- FUNCTION tosho quote_item_runs_set_updated_at()
CREATE FUNCTION tosho.quote_item_runs_set_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- FUNCTION tosho quote_items_after_change_recalc()
CREATE FUNCTION tosho.quote_items_after_change_recalc() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  perform tosho.recalc_quote_totals(coalesce(new.quote_id, old.quote_id));
  return null;
end;
$$;

-- FUNCTION tosho quote_items_calc_line_total()
CREATE FUNCTION tosho.quote_items_calc_line_total() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  new.line_total := round((new.qty * new.unit_price)::numeric, 2);
  return new;
end;
$$;

-- FUNCTION tosho quotes_status_history_log()
CREATE FUNCTION tosho.quotes_status_history_log() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public'
    AS $$
begin
  insert into tosho.quote_status_history (team_id, quote_id, from_status, to_status, changed_by, note)
  values (
    new.team_id, new.id, old.status, new.status, auth.uid(),
    -- Нотатку передає set_quote_status через транзакційну змінну: сама вона
    -- історію більше не пише (інакше на кожну зміну через RPC був би дубль).
    nullif(current_setting('tosho.status_note', true), '')
  );
  return null;
exception
  -- Аудит не має права зламати бізнес-операцію: якщо запис не вдався,
  -- зміна статусу все одно мусить пройти.
  when others then
    raise warning 'quote status history insert failed for quote %: %', new.id, sqlerrm;
    return null;
end;
$$;

-- COMMENT tosho FUNCTION quotes_status_history_log()
COMMENT ON FUNCTION tosho.quotes_status_history_log() IS 'AFTER UPDATE: пише перехід статусу в quote_status_history незалежно від шляху зміни.';

-- FUNCTION tosho quotes_status_stamp()
CREATE FUNCTION tosho.quotes_status_stamp() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  if new.status is distinct from old.status then
    new.status_changed_at := now();
    if new.status = 'sent' and new.sent_at is null then
      new.sent_at := now();
    end if;
    -- В енумі співіснують 'canceled' і 'cancelled'; наявна RPC знала лише
    -- перший варіант, а застосунок пише другий. Приймаємо обидва.
    if new.status in ('approved', 'rejected', 'canceled', 'cancelled') and new.decided_at is null then
      new.decided_at := now();
    end if;
  end if;
  return new;
end;
$$;

-- COMMENT tosho FUNCTION quotes_status_stamp()
COMMENT ON FUNCTION tosho.quotes_status_stamp() IS 'BEFORE UPDATE: проставляє decided_at/sent_at при зміні статусу прорахунку.';

-- FUNCTION tosho recalc_quote_totals(uuid)
CREATE FUNCTION tosho.recalc_quote_totals(p_quote_id uuid) RETURNS void
    LANGUAGE plpgsql
    AS $$
declare
  v_subtotal numeric(12,2);
  v_team_id uuid;
begin
  select team_id into v_team_id
  from tosho.quotes
  where id = p_quote_id;

  if v_team_id is null then
    raise exception 'Quote not found';
  end if;

  if not public.is_team_member(v_team_id) then
    raise exception 'Not allowed';
  end if;

  select coalesce(round(sum(line_total)::numeric, 2), 0)
  into v_subtotal
  from tosho.quote_items
  where quote_id = p_quote_id;

  update tosho.quotes
  set subtotal = v_subtotal,
      total = round((v_subtotal - discount + tax)::numeric, 2)
  where id = p_quote_id;
end;
$$;

-- FUNCTION tosho recompute_order_payment_status(uuid)
CREATE FUNCTION tosho.recompute_order_payment_status(_order_id uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public', 'auth'
    AS $$
declare
  _order tosho.orders;
  _next text;
begin
  select * into _order from tosho.orders where id = _order_id for update;
  if not found then
    return null;
  end if;
  _next := tosho.order_payment_status_from_sum(
    tosho.order_paid_total(_order_id),
    tosho.order_payment_total(_order),
    tosho.order_prepayment_amount(_order),
    _order.payment_status
  );
  if _next is distinct from _order.payment_status then
    perform set_config('tosho.payment_sync', 'on', true);
    update tosho.orders
       set payment_status = _next, updated_at = timezone('utc', now())
     where id = _order_id;
    perform set_config('tosho.payment_sync', 'off', true);
  end if;
  return _next;
end;
$$;

-- FUNCTION tosho record_activity_minute(uuid, uuid, text)
CREATE FUNCTION tosho.record_activity_minute(p_team_id uuid, p_workspace_id uuid, p_actor_name text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public'
    AS $$
declare
  -- Проміжок без руху, який ще вважається роботою. Більший — перерва.
  c_idle_gap constant integer := 10;
  v_user   uuid := auth.uid();
  v_now    timestamptz := now();
  v_minute timestamptz := date_trunc('minute', v_now);
  v_local  timestamp := v_now at time zone 'Europe/Kiev';
  v_day    date := v_local::date;
  v_mod    integer := extract(hour from v_local)::integer * 60 + extract(minute from v_local)::integer;  -- 0..1439
  v_row    tosho.user_activity_daily%rowtype;
  v_gap    integer;
  v_fill   integer;
  v_from   integer;
  v_hours  integer[];
  m        integer;
begin
  if v_user is null or p_workspace_id is null then
    return;
  end if;

  -- Писати можна лише у свій простір: інакше будь-хто автентифікований
  -- підкидав би рядки (з вигаданим actor_name) у чужу аналітику.
  if not exists (
    select 1
    from tosho.memberships_view mv
    where mv.workspace_id = p_workspace_id
      and mv.user_id = v_user
  ) then
    return;
  end if;

  -- FOR UPDATE: дві вкладки однієї людини не повинні добрати той самий
  -- проміжок двічі.
  select * into v_row
  from tosho.user_activity_daily
  where workspace_id = p_workspace_id
    and user_id = v_user
    and day = v_day
  for update;

  if not found then
    v_hours := array_fill(0, array[24]);
    v_hours[v_mod / 60 + 1] := 1;
    insert into tosho.user_activity_daily
      (workspace_id, team_id, user_id, day, active_minutes, hours, last_bucket, sessions, actor_name, updated_at)
    values
      (p_workspace_id, p_team_id, v_user, v_day, 1, v_hours, v_minute,
       int4multirange(int4range(v_mod, v_mod + 1)), p_actor_name, v_now)
    on conflict (workspace_id, user_id, day) do nothing;  -- гонка першої хвилини: друга вкладка мовчить
    return;
  end if;

  -- Ця хвилина вже врахована (або годинник бази пішов назад).
  if v_row.last_bucket is not null and v_row.last_bucket >= v_minute then
    return;
  end if;

  v_gap := case
    when v_row.last_bucket is null then null
    else floor(extract(epoch from (v_minute - v_row.last_bucket)) / 60)::integer
  end;
  v_fill := case when v_gap between 1 and c_idle_gap then v_gap else 1 end;
  -- Перехід на зимовий час може дати проміжок, довший за київську добу до
  -- цієї хвилини, — не виходимо за північ.
  v_from := greatest(0, v_mod - v_fill + 1);
  v_fill := v_mod - v_from + 1;

  v_hours := v_row.hours;
  for m in v_from..v_mod loop
    v_hours[m / 60 + 1] := v_hours[m / 60 + 1] + 1;
  end loop;

  update tosho.user_activity_daily
    set active_minutes = active_minutes + v_fill,
        hours          = v_hours,
        sessions       = sessions + int4multirange(int4range(v_from, v_mod + 1)),
        last_bucket    = v_minute,
        team_id        = coalesce(team_id, p_team_id),
        actor_name     = coalesce(p_actor_name, actor_name),
        updated_at     = v_now
    where workspace_id = p_workspace_id
      and user_id = v_user
      and day = v_day;
end;
$$;

-- FUNCTION tosho record_order_payment(uuid, numeric, date, uuid, text, text)
CREATE FUNCTION tosho.record_order_payment(p_order_id uuid, p_amount numeric, p_paid_at date, p_account_id uuid, p_bank_txn_ref text DEFAULT NULL::text, p_notes text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public', 'auth'
    AS $$
declare
  _order tosho.orders;
  _account tosho.finance_accounts;
  _today date := (now() at time zone 'Europe/Kyiv')::date;
  _amount numeric := round(p_amount, 2);
  _payment_id uuid;
begin
  select * into _order from tosho.orders where id = p_order_id for update;
  if not found then
    raise exception 'Замовлення не знайдено' using errcode = '22023';
  end if;
  perform tosho.assert_order_payment_writer(_order.team_id);

  if coalesce(_order.currency, 'UAH') <> 'UAH' then
    raise exception 'Валютні оплати — поки у Фінансах' using errcode = '22023';
  end if;
  if _amount is null or _amount <= 0 then
    raise exception 'Сума оплати має бути більшою за нуль' using errcode = '22023';
  end if;
  if p_paid_at is null or p_paid_at > _today then
    raise exception 'Дата оплати не може бути в майбутньому' using errcode = '22023';
  end if;
  if p_paid_at < (_order.created_at at time zone 'Europe/Kyiv')::date - 30 then
    raise exception 'Дата оплати раніша за замовлення більш ніж на місяць — перевірте дату' using errcode = '22023';
  end if;

  select * into _account
    from tosho.finance_accounts
   where id = p_account_id and team_id = _order.team_id and is_active;
  if not found then
    raise exception 'Оберіть рахунок, куди прийшли гроші' using errcode = '22023';
  end if;
  if _account.currency <> 'UAH' then
    raise exception 'Рахунок «%» не гривневий', _account.name using errcode = '22023';
  end if;
  if _account.legal_entity_id is not null
     and _order.our_legal_entity_id is not null
     and _account.legal_entity_id <> _order.our_legal_entity_id then
    raise exception 'Рахунок «%» належить іншій юрособі', _account.name using errcode = '22023';
  end if;

  insert into tosho.finance_payments (
    team_id, account_id, quote_id, order_id, amount, currency, paid_at,
    source, bank_txn_ref, notes, entered_by
  ) values (
    _order.team_id, _account.id, coalesce(_order.quote_id, _order.id), _order.id, _amount, 'UAH', p_paid_at,
    'manual', nullif(btrim(coalesce(p_bank_txn_ref, '')), ''), nullif(btrim(coalesce(p_notes, '')), ''), auth.uid()
  )
  returning id into _payment_id;

  return jsonb_build_object('payment_id', _payment_id) || tosho.order_payment_summary(_order.id);
end;
$$;

-- FUNCTION tosho refresh_feature_adoption()
CREATE FUNCTION tosho.refresh_feature_adoption() RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public'
    AS $$
declare
  started_at timestamptz := now();
begin
  with probes as (
    select 'telegram_bot'::text as feature_key,
           user_id,
           1 as uses,
           telegram_linked_at as first_used_at,
           telegram_linked_at as last_used_at
    from tosho.user_notification_settings
    where telegram_chat_id is not null
      and user_id is not null

    union all
    select 'voice_dictation', user_id, count(*)::int, min(created_at), max(created_at)
    from tosho.ai_usage
    where kind = 'transcription'
      and user_id is not null
    group by user_id

    union all
    select 'task_chat', created_by, count(*)::int, min(created_at), max(created_at)
    from tosho.quote_comments
    where created_by is not null
      and deleted_at is null
    group by created_by

    union all
    select 'absence_request', requested_by, count(*)::int, min(created_at), max(created_at)
    from tosho.team_absences
    where requested_by is not null
    group by requested_by
  )
  insert into tosho.feature_adoption as fa (
    feature_key, user_id, uses, first_used_at, last_used_at, refreshed_at
  )
  select feature_key, user_id, uses, first_used_at, last_used_at, started_at
  from probes
  on conflict (feature_key, user_id) do update
    set uses          = excluded.uses,
        first_used_at = least(fa.first_used_at, excluded.first_used_at),
        last_used_at  = greatest(fa.last_used_at, excluded.last_used_at),
        refreshed_at  = excluded.refreshed_at;

  -- Прибираємо рядки, яких проби більше не повертають: фічу зняли, ключ
  -- переназвали або людину відключили. Інакше в каталозі назавжди лишиться
  -- привид, який ніколи не оновиться.
  delete from tosho.feature_adoption where refreshed_at < started_at;
end;
$$;

-- FUNCTION tosho refresh_supplier_pool_stats(text)
CREATE FUNCTION tosho.refresh_supplier_pool_stats(p_slug text DEFAULT NULL::text) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  touched integer;
begin
  -- Спершу прибираємо зведення джерел, від яких у пулі не лишилось ні рядка.
  delete from tosho.supplier_pool_stats st
  where (p_slug is null or st.supplier_slug = p_slug)
    and not exists (
      select 1 from tosho.supplier_products sp
      where sp.supplier_slug = st.supplier_slug and sp.team_id = st.team_id
    );

  insert into tosho.supplier_pool_stats as st (
    team_id, supplier_slug, contractor_id, rows_active, products,
    with_price, with_photo, categories, last_observed, first_loaded, computed_at
  )
  select
    sp.team_id,
    sp.supplier_slug,
    (array_agg(sp.contractor_id) filter (where sp.contractor_id is not null))[1],
    count(*) filter (where sp.is_active),
    count(distinct sp.name) filter (where sp.is_active),
    -- «З нашою ціною» — лише оптова: роздріб із сайту нашою ціною не є.
    count(*) filter (where sp.is_active and sp.price is not null and sp.price_kind = 'wholesale'),
    count(*) filter (where sp.is_active and sp.image_url is not null),
    count(distinct sp.category) filter (where sp.is_active and sp.category <> ''),
    max(sp.observed_at),
    min(sp.created_at),
    now()
  from tosho.supplier_products sp
  where p_slug is null or sp.supplier_slug = p_slug
  group by sp.team_id, sp.supplier_slug
  on conflict (team_id, supplier_slug) do update set
    contractor_id = excluded.contractor_id,
    rows_active   = excluded.rows_active,
    products      = excluded.products,
    with_price    = excluded.with_price,
    with_photo    = excluded.with_photo,
    categories    = excluded.categories,
    last_observed = excluded.last_observed,
    first_loaded  = excluded.first_loaded,
    computed_at   = excluded.computed_at;

  get diagnostics touched = row_count;
  return touched;
end
$$;

-- FUNCTION tosho relink_lead_design_tasks(uuid, uuid)
CREATE FUNCTION tosho.relink_lead_design_tasks(p_lead_id uuid, p_customer_id uuid) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO 'public', 'tosho'
    AS $$
declare
  v_team_id uuid;
  v_moved integer := 0;
  v_locked integer := 0;
begin
  -- Команду беремо з самого замовника, а не з аргументу: під RLS викликач бачить
  -- лише замовників своєї команди, тож чужий id просто нічого не знайде.
  select c.team_id into v_team_id from tosho.customers c where c.id = p_customer_id;
  if v_team_id is null then
    raise exception 'Customer not found' using errcode = 'P0002';
  end if;

  -- Задачу, яку зараз редагує інша людина, тригер блокування не дасть змінити й
  -- завалить усе оновлення. Такі пропускаємо й повертаємо лічильником — клієнт
  -- попередить, а решта переїде.
  select count(*) into v_locked
  from public.activity_log a
  where a.team_id = v_team_id
    and a.action = 'design_task'
    and a.metadata->>'customer_id' = p_lead_id::text
    and not public.is_entity_lock_allowed(v_team_id, 'design_task', a.id::text, auth.uid());

  update public.activity_log a
  set metadata = a.metadata || jsonb_build_object(
    'customer_id', p_customer_id::text,
    'customer_type', 'customer'
  )
  where a.team_id = v_team_id
    and a.action = 'design_task'
    and a.metadata->>'customer_id' = p_lead_id::text
    and public.is_entity_lock_allowed(v_team_id, 'design_task', a.id::text, auth.uid());
  get diagnostics v_moved = row_count;

  return jsonb_build_object('moved', v_moved, 'locked', v_locked);
end;
$$;

-- COMMENT tosho FUNCTION relink_lead_design_tasks(p_lead_id uuid, p_customer_id uuid)
COMMENT ON FUNCTION tosho.relink_lead_design_tasks(p_lead_id uuid, p_customer_id uuid) IS 'Переводить дизайн-задачі ліда на замовника, у якого лід перетворився (REQ-364). Кличе saveLeadCard при переведенні.';

-- FUNCTION tosho save_order_purchase(uuid, uuid, uuid, text, text, text, date, numeric, text, numeric, text)
CREATE FUNCTION tosho.save_order_purchase(p_id uuid, p_order_id uuid, p_order_item_id uuid, p_description text, p_supplier_name text, p_invoice_number text, p_invoice_date date, p_qty numeric, p_unit text, p_amount numeric, p_vat_mode text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public', 'auth'
    AS $$
declare
  _order tosho.orders;
  _row tosho.order_purchases;
  _description text := nullif(btrim(coalesce(p_description, '')), '');
  _supplier text := nullif(btrim(coalesce(p_supplier_name, '')), '');
  _invoice text := nullif(btrim(coalesce(p_invoice_number, '')), '');
  _unit text := nullif(btrim(coalesce(p_unit, '')), '');
  _amount numeric := round(p_amount, 2);
  _vat text := coalesce(nullif(btrim(coalesce(p_vat_mode, '')), ''), 'with_vat');
  _id uuid;
begin
  -- Замок на замовленні: «закупок немає» й новий рядок не проходять разом.
  select * into _order from tosho.orders where id = p_order_id for update;
  if not found then
    raise exception 'Замовлення не знайдено' using errcode = '22023';
  end if;
  perform tosho.assert_order_purchase_access(_order.team_id, 'writer');

  if _order.purchases_none_at is not null then
    raise exception 'На замовленні стоїть «закупок немає» — спершу зніміть позначку' using errcode = '22023';
  end if;
  if _description is null or char_length(_description) > 300 then
    raise exception 'Опишіть, що закуповуємо (до 300 символів)' using errcode = '22023';
  end if;
  if _supplier is null or char_length(_supplier) > 200 then
    raise exception 'Вкажіть постачальника' using errcode = '22023';
  end if;
  if p_invoice_date is null then
    raise exception 'Вкажіть дату рахунку постачальника' using errcode = '22023';
  end if;
  if _amount is null or _amount < 0 then
    raise exception 'Сума рахунку не може бути від''ємною' using errcode = '22023';
  end if;
  if _vat not in ('with_vat', 'no_vat') then
    raise exception 'Невідомий режим ПДВ' using errcode = '22023';
  end if;
  if p_qty is not null and p_qty <= 0 then
    raise exception 'Кількість має бути більшою за нуль' using errcode = '22023';
  end if;
  if p_order_item_id is not null and not exists (
    select 1 from tosho.order_items i where i.id = p_order_item_id and i.order_id = _order.id
  ) then
    raise exception 'Позиція не з цього замовлення' using errcode = '22023';
  end if;

  if p_id is null then
    insert into tosho.order_purchases (
      team_id, order_id, order_item_id, description, supplier_name,
      supplier_invoice_number, supplier_invoice_date, qty, unit, amount, vat_mode, created_by
    ) values (
      _order.team_id, _order.id, p_order_item_id, _description, _supplier,
      _invoice, p_invoice_date, p_qty, _unit, _amount, _vat, auth.uid()
    )
    returning id into _id;
    return _id;
  end if;

  select * into _row from tosho.order_purchases where id = p_id for update;
  if not found or _row.order_id <> _order.id then
    raise exception 'Закупку не знайдено' using errcode = '22023';
  end if;

  if _row.expense_id is not null then
    if _row.amount is distinct from _amount
       or _row.vat_mode is distinct from _vat
       or _row.order_item_id is distinct from p_order_item_id
       or _row.supplier_name is distinct from _supplier
       or _row.supplier_invoice_date is distinct from p_invoice_date then
      raise exception 'Закупку оплачено: суму, ПДВ, позицію, постачальника й дату рахунку міняють, скасувавши оплату'
        using errcode = '22023';
    end if;
    update tosho.order_purchases
       set description = _description,
           supplier_invoice_number = _invoice,
           qty = p_qty,
           unit = _unit
     where id = p_id;
    -- Опис і № рахунку живуть і в нотатці витрати: Фінанси не мають показувати старі.
    if _row.description is distinct from _description
       or _row.supplier_invoice_number is distinct from _invoice then
      perform set_config('tosho.purchase_sync', 'on', true);
      update tosho.finance_expenses
         set notes = tosho.order_purchase_expense_notes(_order.id, _description, _invoice)
       where id = _row.expense_id;
      perform set_config('tosho.purchase_sync', 'off', true);
    end if;
    return p_id;
  end if;

  update tosho.order_purchases
     set order_item_id = p_order_item_id,
         description = _description,
         supplier_name = _supplier,
         supplier_invoice_number = _invoice,
         supplier_invoice_date = p_invoice_date,
         qty = p_qty,
         unit = _unit,
         amount = _amount,
         vat_mode = _vat
   where id = p_id;
  return p_id;
end;
$$;

-- FUNCTION tosho search_supplier_pool(text[], integer)
CREATE FUNCTION tosho.search_supplier_pool(p_terms text[], p_per_supplier integer DEFAULT 200) RETURNS TABLE(id uuid, supplier_slug text, article text, name text, vendor text, category text, price numeric, currency text, price_kind text, url text, image_url text, color text, size text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  /**
   * `MATERIALIZED` ТУТ — НЕ ПРИКРАСА, А РІЗНИЦЯ В ТРИДЦЯТЬ ВІСІМ РАЗІВ.
   *
   * Без нього Postgres вбудовує цей CTE у місце використання, і `array_agg`
   * опиняється просто в умові — тобто перераховується НА КОЖЕН РЯДОК, який
   * перевіряє `Bitmap Heap Scan`. У плані це видно прямо:
   * `Recheck Cond: name ~~* ANY ((array_agg(('%' || t.t) || '%')))` замість
   * `ANY (pat.arr)`.
   *
   * Заміряно на проді 16.09.2026, запит «футболка» по 49 474 рядках пулу:
   * **2 793 мс без слова й 73 мс із ним**. Покажчики при цьому в обох випадках
   * ті самі — справа була тільки в перерахунку шаблонів.
   */
  with pat as materialized (
    /**
     * ТРИ СИМВОЛИ, А НЕ ДВА — І ЦЕ НЕ СМАК, А ПОБУДОВА ТРИГРАМ. Покажчики тут
     * `gin_trgm_ops`, тобто вміють шукати за трійками літер. У шаблона з двох
     * символів повної трійки немає ЖОДНОЇ, тож GIN не може відсіяти нічого й
     * чесно віддає всю таблицю — далі кожен рядок перевіряється `ILIKE` вручну.
     *
     * Заміряно 16.09.2026: запит «фу» → покажчик віддав **50 968 рядків із
     * 49 474** (`Rows Removed by Index Recheck: 41 700`), **5,2 с**. Той самий
     * запит на три символи («фут») — 8 261 рядок і 70 мс–1,3 с залежно від
     * кешу. Тобто двосимвольний запит — це гарантований повний скан, скільки б
     * покажчиків ми не збудували.
     *
     * Практично це й були ті «десять-п'ятнадцять секунд» у вікні прорахунку:
     * менеджер набирає слово, на другій літері летить запит, який приречений
     * сканувати весь пул, і чекає на нього рівно доти, доки не набере третю.
     *
     * Клієнт тримає той самий поріг (`searchSupplierPool` у
     * src/lib/supplierPool.ts) — щоб приречений запит навіть не вилітав.
     */
    select array_agg('%' || t || '%') as arr
    from unnest(p_terms) as t
    where length(btrim(t)) >= 3
  ),
  /**
   * ХТО ПИТАЄ — ОДИН РАЗ НА ЗАПИТ, а не на рядок.
   *
   * Це дослівно умова політики `supplier_products_select`: свої команди й не
   * заблокований. Різниця лише в тому, ЯК її бачить планувальник: з політики
   * вона приходить бар'єром безпеки (рахується першою, а тому забороняє
   * покажчик під `ILIKE`), а звідси — звичайною умовою на 128 знайдених
   * рядків. Захист той самий, план інший.
   *
   * `materialized` тут з тієї ж причини, що й у `pat`: без нього обидва
   * виклики можуть опинитись усередині умови й піти по рядку.
   */
  viewer as materialized (
    select
      array(select public.get_my_team_ids()) as team_ids,
      (select tosho.is_user_blocked((select auth.uid()))) as blocked
  ),
  /**
   * ЗБІГ — І ЛИШЕ ЗБІГ. Тут стоїть рівно те, що вміє тригрaмний покажчик:
   * назва й артикул. Усе інше (джерело, активність, ціна) перевіряється
   * НИЖЧЕ, по знайдених рядках.
   *
   * ЧОМУ НЕ ВСЕ РАЗОМ, ЯК БУЛО. Перелік дозволених джерел покриває всі
   * одинадцять слугів, які лежать у таблиці, тобто не відсіює нічого — але
   * планувальник цього не знає й будує по `supplier_products_supplier_idx`
   * бітову мапу на 54 193 рядки, щоб перетнути її зі 128 знайденими.
   * Заміряно 16.09.2026 на «beagle»: **283 мс із 360** ішли рівно в цей
   * перетин. Винесли фільтри назовні — 80 мс на той самий запит.
   */
  matched as materialized (
    select
      sp.id, sp.supplier_slug, sp.article, sp.name, sp.vendor, sp.category,
      sp.price, sp.currency, sp.price_kind, sp.url, sp.image_url, sp.is_active,
      sp.attrs->>'color' as color,
      -- РОЗМІР ПОТРІБЕН САМЕ ТУТ, а не «колись у attrs». У Trele рядок — це
      -- пара «колір + розмір», і без розміру шість рядків одного кольору
      -- виглядають шістьма однаковими чипами: менеджер тицяє навмання й тягне
      -- в замовлення артикул чужого розміру. Решта джерел розміру не кладе —
      -- у них тут порожньо, і підпис лишається таким, як був.
      sp.attrs->>'size' as size
    from tosho.supplier_products sp
    cross join pat
    cross join viewer
    where pat.arr is not null
      and not viewer.blocked
      and sp.team_id = any (viewer.team_ids)
      and (sp.name ilike any (pat.arr) or sp.article ilike any (pat.arr))
  ),
  hit as (
    select
      m.*,
      row_number() over (partition by m.supplier_slug order by m.name, m.id) as rn
    from matched m
    where m.is_active
      -- ШУКАЄМО В ЧОТИРЬОХ ДЖЕРЕЛАХ: Аванпринт, Тотобі, Бергамо (Артем,
      -- 08.09.2026) і Е-Сувенір (Артем, 08.09.2026, після заміру перетину).
      -- Беррітекс не показуємо — у нього ціни чужі, роздрібні, а чуже число
      -- гірше за порожнє поле: порожнє менеджер помітить і піде питати,
      -- неправильне просто візьме.
      --
      -- Е-СУВЕНІР ДОДАНО НЕ «БО ЗАЛИЛИ», А ПІСЛЯ ЗАМІРУ. Артем притримав його
      -- показ, поки не з'ясується, чи не дублює він Тотобі. Заміряно на
      -- залитих даних: збігів артикулів із Тотобі, Бергамо й Беррітексом —
      -- НУЛЬ, бренди не перетинаються (Sun Line, Mem'O!, Ritter Pen, Fruit of
      -- the Loom проти Discover/Floyd/Gildan). Усі 106 спільних артикулів — з
      -- Аванпринтом, тобто з нашим власним магазином, і саме там злиття
      -- корисне: в Аванпринта ціни немає, тут вона є. Склеюються 10 карток із
      -- 424, усі пари перевірені очима.
      --
      -- СПИСОК, А НЕ ЛИШЕ ПРАВИЛО ПРО ЦІНУ, і це свідома зміна від 08.09.2026.
      -- Спершу тут стояло саме правило («ховаємо тих, у кого ціна роздрібна»),
      -- і воно давало рівно той самий результат — але мовчки: нове джерело
      -- потрапляло б у пошук менеджера тим, що хтось залив фід, а не тим, що
      -- хтось так вирішив. Тепер щоб з'явитись у пошуку, постачальника треба
      -- дописати сюди — тим самим рухом, яким його додають у реєстр
      -- завантажувача (scripts/load-supplier-feed.mjs).
      --
      -- БЕРРІТЕКС ДОДАНО 09.09.2026, І ПРИЧИНА ЙОГО ВІДСУТНОСТІ ЗНИКЛА, А НЕ
      -- БУЛА ПЕРЕГЛЯНУТА. Досі його фід давав РОЗДРІБ, тож друга сторожа нижче
      -- відсіювала його рядки одне за одним — показувати його не було чого.
      -- Тепер завантажувач заходить у кабінет і 2071 рядок лежить із нашою
      -- ціною (price_kind = 'wholesale'), тобто джерело нарешті відповідає
      -- тій самій умові, що й решта.
      --
      -- ПАПІРУС ДОДАНО 09.09.2026 РІШЕННЯМ АРТЕМА, і саме рішенням: три чверті
      -- його прайсу — канцтовари, школа й творчість, тобто не промо-продукція,
      -- і питання «чи не буде це шумом у пошуку менеджера» вирішувалось окремо
      -- від того, що фід залився. Ціна в нього наша просто з кабінету, з ПДВ.
      --
      -- TRELE ДОДАНО 10.09.2026: однотонний одяг під друк (B&C, Fruit of the
      -- Loom, Gildan, Roly, Russell, Atlantis, Kariban, Just Hoods, Anvil) —
      -- рівно те, з чого починається половина прорахунків. Ціна наша, з-під
      -- логіна, і вона нижча за вітрину в 98,6% рядків.
      --
      -- ENEY ДОДАНО 10.09.2026: промо-продукція й мерч цілим асортиментом —
      -- ручки, павербанки, посуд, сумки, щоденники, текстиль під нанесення,
      -- тобто те саме, що менеджер шукає щодня. Ціна наша, з-під логіна, і
      -- знижка тут рівна на весь каталог (−30%, заміряно на 50 товарах).
      -- TOPTIME ДОДАНО 10.09.2026: однотонний одяг і головні убори під друк
      -- (Stedman, Gildan, Just Hoods, Kariban, SOL'S, Headwear) — той самий
      -- ряд, що й Trele, і той самий початок половини прорахунків. Ціна наша,
      -- з-під логіна: найглибша сходинка драбини, 0,73–0,74 від рекомендованої.
      --
      -- НАЗВИ В НИХ АНГЛІЙСЬКІ, і саме тому джерело тут не самоочевидне.
      -- Пошук дивиться лише в `name` й `article`, а на сайті товар зветься
      -- «Classic Men» — на запит «футболка» не збіглося б нічого, і виглядало б
      -- це як «у Toptime футболок немає». Тому завантажувач ставить у назву
      -- українське слово їхнього ж розділу («Футболка Classic Men»); без цього
      -- дописувати сюди слуг не було б сенсу.
      --
      -- MIDOCEAN — ЄДИНЕ ДЖЕРЕЛО З ЦІНОЮ НЕ В ГРИВНІ. У прайсі є й гривня, але
      -- порахована курсом дня вивантаження, а прайс міняється раз на квартал —
      -- тому в пул іде євро, і `currency` в рядку каже 'EUR'. Показ це вміє
      -- (SupplierPoolRow підписує будь-яку валюту, крім UAH, її ж кодом), а
      -- сортування за ціною в пошуку не робиться взагалі — тож змішані валюти
      -- у видачі нічого не ламають.
      and m.supplier_slug in (
        'avanprint.ua', 'totobi.com.ua', 'bergamo.ua', 'e-suvenir.com.ua',
        'berrytex.com.ua', 'papirus-opt.com', 'trele.com.ua', 'eney.com.ua',
        'toptime.com.ua', 'midocean.com', 'ray-market.com.ua'
      )
      -- Друга сторожа лишається: навіть із дозволених джерел не показуємо
      -- рядок, у якому ціна є, але вона НЕ наша. Домовленість про знижку може
      -- відпасти, і тоді джерело замовкне саме, не чекаючи, поки хтось згадає.
      and not (m.price is not null and m.price_kind = 'retail')
  )
  select
    hit.id, hit.supplier_slug, hit.article, hit.name, hit.vendor, hit.category,
    hit.price, hit.currency, hit.price_kind, hit.url, hit.image_url, hit.color, hit.size
  from hit
  where hit.rn <= greatest(p_per_supplier, 1)
  -- Порядок на виході теж за назвою: групування в браузері не залежить від
  -- нього, але стабільна відповідь робить і кеш, і очі передбачуваними.
  order by hit.name, hit.supplier_slug, hit.id
$$;

-- FUNCTION tosho set_nova_poshta_settings_updated_at()
CREATE FUNCTION tosho.set_nova_poshta_settings_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

-- FUNCTION tosho set_order_purchases_none(uuid, boolean)
CREATE FUNCTION tosho.set_order_purchases_none(p_order_id uuid, p_none boolean) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public', 'auth'
    AS $$
declare
  _order tosho.orders;
begin
  select * into _order from tosho.orders where id = p_order_id for update;
  if not found then
    raise exception 'Замовлення не знайдено' using errcode = '22023';
  end if;
  perform tosho.assert_order_purchase_access(_order.team_id, 'none_marker');

  if coalesce(p_none, false) then
    if exists (select 1 from tosho.order_purchases p where p.order_id = _order.id) then
      raise exception 'У замовленні вже є закупки — позначка «закупок немає» не потрібна' using errcode = '22023';
    end if;
    if _order.purchases_none_at is not null then
      return;
    end if;
    perform set_config('tosho.purchase_sync', 'on', true);
    update tosho.orders
       set purchases_none_at = timezone('utc', now()), purchases_none_by = auth.uid()
     where id = _order.id;
    perform set_config('tosho.purchase_sync', 'off', true);
  elsif _order.purchases_none_at is not null then
    perform set_config('tosho.purchase_sync', 'on', true);
    update tosho.orders
       set purchases_none_at = null, purchases_none_by = null
     where id = _order.id;
    perform set_config('tosho.purchase_sync', 'off', true);
  end if;
end;
$$;

-- FUNCTION tosho set_quote_number()
CREATE FUNCTION tosho.set_quote_number() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  if new.number is null or length(trim(new.number)) = 0 then
    new.number := tosho.next_quote_number(new.team_id);
  end if;
  return new;
end;
$$;

-- FUNCTION tosho set_quote_run_cost_from_pool(uuid, uuid)
CREATE FUNCTION tosho.set_quote_run_cost_from_pool(p_run_id uuid, p_supplier_product_id uuid) RETURNS numeric
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_team uuid;
  v_price numeric;
begin
  select q.team_id
    into v_team
    from tosho.quote_item_runs r
    join tosho.quotes q on q.id = r.quote_id
   where r.id = p_run_id;

  if v_team is null then
    raise exception 'Тираж не знайдено' using errcode = '42704';
  end if;
  if not public.is_team_member(v_team) then
    raise exception 'Немає доступу до цього прорахунку' using errcode = '42501';
  end if;

  -- Тільки НАША ціна: `retail` — це вітрина постачальника, з якої нічого не
  -- порахуєш, і в собівартість вона не має права. Рядок мусить належати тій
  -- самій команді, що й прорахунок.
  select sp.price
    into v_price
    from tosho.supplier_products sp
   where sp.id = p_supplier_product_id
     and sp.is_active
     and sp.team_id = v_team
     and sp.price is not null
     and sp.price_kind = 'wholesale';

  if v_price is null then
    return null;
  end if;

  perform set_config('tosho.cost_from_pool', '1', true);

  update tosho.quote_item_runs
     set unit_price_model = v_price,
         -- Ціни постачальників вважаємо з ПДВ (рішення Артема 08.09.2026).
         unit_price_model_vat = 'incl'
   where id = p_run_id
     and coalesce(unit_price_model, 0) = 0;

  perform set_config('tosho.cost_from_pool', '', true);

  return v_price;
end;
$$;

-- FUNCTION tosho set_quote_status(uuid, tosho.quote_status, text)
CREATE FUNCTION tosho.set_quote_status(p_quote_id uuid, p_new_status tosho.quote_status, p_note text DEFAULT NULL::text) RETURNS boolean
    LANGUAGE plpgsql
    AS $$
declare
  v_team_id uuid;
  v_status tosho.quote_status;
  v_zero_count integer := 0;
begin
  select team_id, status into v_team_id, v_status from tosho.quotes where id = p_quote_id;

  if v_team_id is null then
    raise exception 'Quote not found';
  end if;

  if not public.is_team_member(v_team_id) then
    raise exception 'Not allowed';
  end if;

  if v_status is distinct from p_new_status then
    if p_new_status in ('estimated', 'awaiting_approval') then
      select count(*) into v_zero_count
        from tosho.quote_item_runs r
       where r.quote_id = p_quote_id
         and r.quantity > 0
         and (coalesce(r.unit_price_model, 0) + coalesce(r.unit_price_print, 0)) * r.quantity
             + coalesce(r.logistics_cost, 0) <= 0;
    elsif p_new_status = 'approved' then
      with runs as (
        select r.*,
               coalesce(r.quote_item_id::text, 'run:' || r.id::text) as grp
          from tosho.quote_item_runs r
          left join tosho.quote_items i on i.id = r.quote_item_id
         where r.quote_id = p_quote_id
           and r.quantity > 0
           and (i.id is null or i.is_approved is distinct from false)
      ),
      grp_stats as (
        select grp,
               count(*) as n,
               bool_or(is_approved) as any_marked
          from runs
         group by grp
      ),
      picked as (
        select distinct on (r.grp) r.*
          from runs r
          join grp_stats g on g.grp = r.grp
         where (g.any_marked and r.is_approved) or (not g.any_marked and g.n = 1)
         order by r.grp, r.created_at nulls last, r.id
      )
      select count(*) into v_zero_count
        from picked p
       where (coalesce(p.unit_price_model, 0) + coalesce(p.unit_price_print, 0)) * p.quantity
             + coalesce(p.logistics_cost, 0) <= 0;
    end if;

    if v_zero_count > 0 then
      raise exception 'Собівартість не внесена'
        using errcode = 'check_violation',
              hint = 'zero_cost_runs',
              detail = v_zero_count::text;
    end if;
  end if;

  perform set_config('tosho.status_note', coalesce(p_note, ''), true);

  update tosho.quotes
     set status = p_new_status
   where id = p_quote_id
     and status is distinct from p_new_status;

  return found;
end;
$$;

-- COMMENT tosho FUNCTION set_quote_status(p_quote_id uuid, p_new_status tosho.quote_status, p_note text)
COMMENT ON FUNCTION tosho.set_quote_status(p_quote_id uuid, p_new_status tosho.quote_status, p_note text) IS 'Міняє статус прорахунку. Повертає true, якщо статус справді змінився, false — якщо вже був таким (REQ-231). Не пускає в estimated/awaiting_approval/approved з нульовою собівартістю тиражу: check_violation, hint zero_cost_runs (REQ-289).';

-- FUNCTION tosho set_updated_at()
CREATE FUNCTION tosho.set_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- FUNCTION tosho set_user_notification_settings_updated_at()
CREATE FUNCTION tosho.set_user_notification_settings_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

-- FUNCTION tosho site_listing_candidates(text)
CREATE FUNCTION tosho.site_listing_candidates(p_supplier text) RETURNS TABLE(model_name text, articles text[], colors integer, priced_colors integer, supplier_price_min numeric, supplier_price_max numeric, image_url text, supplier_url text, is_new boolean, section text, category text, vendor text, first_seen_at timestamp with time zone, item_id uuid, decision text, draft_status text, draft_error text, draft jsonb, category_override text, batch_id uuid, batch_created_at timestamp with time zone, item_updated_at timestamp with time zone, awaited_qty integer, awaited_at date)
    LANGUAGE sql STABLE
    SET search_path TO 'tosho', 'public'
    AS $_$
  -- `article is not null` дослівно — інакше планувальник не візьме частковий
  -- покажчик supplier_products_listing_idx.
  with site as (
    select distinct upper(btrim(s.article)) as a
    from tosho.supplier_products s
    where s.supplier_slug = 'avanprint.ua'
      and s.article is not null
      and s.is_active
      and btrim(s.article) <> ''
  ),
  supplier_keys as (
    select p.name, upper(btrim(p.article)) as a
    from tosho.supplier_products p
    where p.supplier_slug = p_supplier
      and p.article is not null
      and p.is_active
      and btrim(p.article) <> ''
  ),
  -- Через з'єднання, а не `a in (select … from site)` усередині bool_or: так
  -- планувальник робив підзапит на КОЖЕН рядок (3150 × 10 тис.), і черга
  -- відкривалась 4,5 с. Хеш-з'єднання дає те саме за долі секунди (07.10.2026).
  on_site as (
    select distinct k.name
    from supplier_keys k
    join site on site.a = k.a
  ),
  -- Широкі рядки (attrs, фото) — лише нових моделей: ~500 рядків із 3150.
  supplier_rows as (
    select p.name,
           upper(btrim(p.article)) as a,
           p.image_url,
           p.url,
           p.created_at,
           p.vendor,
           p.category,
           p.attrs->>'section' as section,
           coalesce((p.attrs->>'isNew')::boolean, false) as is_new,
           (p.attrs->>'sitePrice')::numeric as site_price,
           -- Перевірка форми перед приведенням: криве значення в attrs дало б
           -- помилку на всю чергу, а не порожню клітинку в одному рядку.
           case when jsonb_typeof(p.attrs->'awaited') = 'number'
                then (p.attrs->>'awaited')::numeric::integer end as awaited,
           case when p.attrs->>'awaitedAt' ~ '^\d{4}-\d{2}-\d{2}$'
                then (p.attrs->>'awaitedAt')::date end as awaited_at
    from tosho.supplier_products p
    where p.supplier_slug = p_supplier
      and p.article is not null
      and p.is_active
      and btrim(p.article) <> ''
      and p.name not in (select on_site.name from on_site)
  ),
  models as (
    select r.name,
           array_agg(distinct r.a order by r.a) as articles,
           count(distinct r.a)::int as colors,
           count(distinct r.a) filter (where r.site_price is not null)::int as priced_colors,
           min(r.site_price) as price_min,
           max(r.site_price) as price_max,
           (array_agg(r.image_url order by r.a) filter (where r.image_url is not null))[1] as image_url,
           (array_agg(r.url order by r.a) filter (where r.url is not null))[1] as url,
           bool_or(r.is_new) as is_new,
           min(r.section) as section,
           min(r.category) as category,
           min(r.vendor) as vendor,
           min(r.created_at) as first_seen_at,
           sum(r.awaited)::int as awaited_qty,
           min(r.awaited_at) as awaited_at
    from supplier_rows r
    group by r.name
  )
  select m.name, m.articles, m.colors, m.priced_colors, m.price_min, m.price_max,
         m.image_url, m.url, m.is_new, m.section, m.category, m.vendor, m.first_seen_at,
         i.id, i.decision, i.draft_status, i.draft_error, i.draft, i.category_override,
         i.batch_id, b.created_at, i.updated_at, m.awaited_qty, m.awaited_at
  from models m
  left join lateral (
    select si.id, si.decision, si.draft_status, si.draft_error, si.draft,
           si.category_override, si.batch_id, si.updated_at
    from tosho.site_listing_items si
    where si.supplier_slug = p_supplier
      and si.articles && m.articles
    order by si.updated_at desc
    limit 1
  ) i on true
  left join tosho.site_listing_batches b on b.id = i.batch_id
  order by m.is_new desc, m.first_seen_at desc, m.name;
$_$;

-- FUNCTION tosho site_listing_commit_batch(uuid, text, uuid[])
CREATE FUNCTION tosho.site_listing_commit_batch(p_team_id uuid, p_file_path text, p_item_ids uuid[]) RETURNS uuid
    LANGUAGE plpgsql
    SET search_path TO 'tosho', 'public'
    AS $_$
declare
  v_batch uuid;
  v_count integer;
  v_wanted integer := coalesce(cardinality(p_item_ids), 0);
begin
  if v_wanted = 0 then
    raise exception 'site_listing_commit_batch: порожня партія';
  end if;
  if p_file_path !~ ('^teams/' || p_team_id::text || '/site-listing/[A-Za-z0-9._-]+\.xlsx$') then
    raise exception 'site_listing_commit_batch: чужий шлях файлу %', p_file_path;
  end if;

  insert into tosho.site_listing_batches (team_id, file_path, item_count)
  values (p_team_id, p_file_path, v_wanted)
  returning id into v_batch;

  update tosho.site_listing_items
     set batch_id = v_batch
   where team_id = p_team_id
     and id = any(p_item_ids)
     and decision = 'take'
     and batch_id is null
     and draft_status = 'ready';
  get diagnostics v_count = row_count;

  if v_count <> v_wanted then
    raise exception 'site_listing_commit_batch: у партію лягло % моделей із %', v_count, v_wanted;
  end if;
  return v_batch;
end;
$_$;

-- TABLE tosho site_listing_items
CREATE TABLE tosho.site_listing_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    team_id uuid NOT NULL,
    supplier_slug text NOT NULL,
    model_name text NOT NULL,
    articles text[] NOT NULL,
    decision text,
    draft jsonb,
    draft_status text DEFAULT 'none'::text NOT NULL,
    draft_error text,
    category_override text,
    batch_id uuid,
    decided_by uuid,
    decided_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT site_listing_items_articles_check CHECK ((cardinality(articles) > 0)),
    CONSTRAINT site_listing_items_decision_check CHECK (((decision IS NULL) OR (decision = ANY (ARRAY['take'::text, 'skip'::text])))),
    CONSTRAINT site_listing_items_draft_status_check CHECK ((draft_status = ANY (ARRAY['none'::text, 'pending'::text, 'running'::text, 'ready'::text, 'failed'::text])))
);

-- FUNCTION tosho site_listing_decide(uuid, text, text, text[], text)
CREATE FUNCTION tosho.site_listing_decide(p_team_id uuid, p_supplier text, p_model_name text, p_articles text[], p_decision text) RETURNS tosho.site_listing_items
    LANGUAGE plpgsql
    SET search_path TO 'tosho', 'public'
    AS $$
declare
  v_articles text[];
  v_row      tosho.site_listing_items;
begin
  if p_decision is not null and p_decision not in ('take', 'skip') then
    raise exception 'site_listing_decide: невідоме рішення %', p_decision;
  end if;

  select array_agg(distinct upper(btrim(a)) order by upper(btrim(a)))
    into v_articles
    from unnest(p_articles) as a
   where nullif(btrim(a), '') is not null;
  if coalesce(cardinality(v_articles), 0) = 0 then
    raise exception 'site_listing_decide: у моделі немає артикулів';
  end if;

  -- Два швидкі кліки по одній моделі не мають завести два рядки.
  perform pg_advisory_xact_lock(hashtext('site_listing:' || p_supplier));

  select * into v_row
    from tosho.site_listing_items
   where team_id = p_team_id
     and supplier_slug = p_supplier
     and articles && v_articles
   order by updated_at desc
   limit 1
   for update;

  if found then
    update tosho.site_listing_items
       set decision     = p_decision,
           model_name   = p_model_name,
           articles     = (select array_agg(distinct x order by x) from unnest(v_row.articles || v_articles) as x),
           draft_status = case
                            when p_decision = 'take' and v_row.draft_status in ('none', 'failed') then 'pending'
                            else v_row.draft_status
                          end,
           draft_error  = case
                            when p_decision = 'take' and v_row.draft_status in ('none', 'failed') then null
                            else v_row.draft_error
                          end,
           -- Рішення змінилось — модель більше не «у файлі».
           batch_id     = case when p_decision = 'take' then v_row.batch_id else null end,
           decided_by   = auth.uid(),
           decided_at   = now()
     where id = v_row.id
     returning * into v_row;
  else
    insert into tosho.site_listing_items
      (team_id, supplier_slug, model_name, articles, decision, draft_status, decided_by, decided_at)
    values
      (p_team_id, p_supplier, p_model_name, v_articles, p_decision,
       case when p_decision = 'take' then 'pending' else 'none' end,
       auth.uid(), now())
    returning * into v_row;
  end if;

  return v_row;
end;
$$;

-- FUNCTION tosho site_listing_draft_context(uuid)
CREATE FUNCTION tosho.site_listing_draft_context(p_item_id uuid) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO 'tosho', 'public'
    AS $$
  with item as (
    select i.supplier_slug, i.articles
    from tosho.site_listing_items i
    where i.id = p_item_id
  ),
  site_keys as (
    select s.id, upper(btrim(s.article)) as a
    from tosho.supplier_products s
    where s.supplier_slug = 'avanprint.ua'
      and s.article is not null
      and s.is_active
      and btrim(s.article) <> ''
  ),
  sup as (
    select p.id,
           p.name,
           upper(btrim(p.article)) as a,
           btrim(p.article) as article,
           p.vendor,
           p.category,
           p.url,
           p.image_url,
           p.images,
           p.attrs->>'section' as section,
           nullif(btrim(p.attrs->>'color'), '') as color,
           coalesce(p.attrs->'params', '{}'::jsonb) as params,
           nullif(btrim(p.attrs->>'description'), '') as description,
           (p.attrs->>'sitePrice')::numeric as site_price,
           p.attrs->>'methods' as methods,
           coalesce((p.attrs->>'textile')::boolean, false) as textile,
           p.attrs->'sizes' as sizes
    from tosho.supplier_products p
    where p.supplier_slug = (select supplier_slug from item)
      and p.is_active
      and nullif(btrim(p.article), '') is not null
  ),
  model_rows as (
    select sup.*
    from sup
    where sup.name in (select s2.name from sup s2 where s2.a in (select unnest(item.articles) from item))
  ),
  head as (
    select * from model_rows order by a limit 1
  ),
  related as (
    select sup.*, sk.id as site_id
    from sup
    join site_keys sk on sk.a = sup.a
    where sup.name not in (select name from model_rows)
      and (sup.vendor is not distinct from (select vendor from head)
           or sup.category = (select category from head)
           or sup.section = (select section from head))
  ),
  site_rows as (
    select s.id,
           nullif(btrim(s.attrs->>'color'), '') as color,
           coalesce(nullif(s.attrs->>'categoryPath', ''), s.category) as path,
           s.name,
           nullif(btrim(s.attrs->>'description'), '') as description
    from tosho.supplier_products s
    where s.id in (select site_id from related)
  ),
  pairs as (
    select distinct r.name as model, r.vendor, r.category, r.color,
           st.color as site_color, st.path
    from related r
    join site_rows st on st.id = r.site_id
  ),
  model_votes as (
    select distinct on (x.model) x.model, x.path
    from (
      select model, path, count(*) as n
      from pairs
      where category = (select category from head) and path is not null
      group by model, path
    ) x
    order by x.model, x.n desc, x.path
  ),
  votes as (
    select path, count(*)::int as votes from model_votes group by path
  ),
  brand as (
    select distinct model, color, site_color
    from pairs
    where vendor is not distinct from (select vendor from head)
      and color is not null
      and site_color is not null
  ),
  example_pairs as (
    select distinct on (r.name)
           r.name as supplier_name,
           r.description as supplier_description,
           r.params,
           st.name as site_name,
           st.description as site_description,
           r.category = (select category from head) as same_category,
           st.description ilike '%Тип нанесення%' as styled
    from related r
    join site_rows st on st.id = r.site_id
    where length(st.description) > 80
      and (r.category = (select category from head) or r.section = (select section from head))
    order by r.name, st.name
  ),
  examples as (
    select * from example_pairs
    order by same_category desc, styled desc, supplier_name
    limit 5
  )
  select jsonb_build_object(
    'model', (
      select jsonb_build_object(
        'name', h.name, 'vendor', h.vendor, 'category', h.category, 'section', h.section,
        'url', h.url, 'description', h.description, 'params', h.params, 'methods', h.methods,
        'textile', h.textile,
        'sizes', coalesce((
          select jsonb_agg(sz->>'size')
          from jsonb_array_elements(case when jsonb_typeof(h.sizes) = 'array' then h.sizes else '[]'::jsonb end) as sz
        ), '[]'::jsonb))
      from head h
    ),
    'variants', coalesce((
      select jsonb_agg(jsonb_build_object(
               'article', r.article,
               'color', r.color,
               'exactColor', r.params->>'Колір',
               'group', r.params->>'Група Кольорів',
               'sitePrice', r.site_price,
               'images', case
                           when jsonb_typeof(r.images) = 'array' and jsonb_array_length(r.images) > 0 then r.images
                           when r.image_url is not null then jsonb_build_array(r.image_url)
                           else '[]'::jsonb
                         end)
             order by r.a)
      from model_rows r
    ), '[]'::jsonb),
    'brandColors', coalesce((
      select jsonb_agg(jsonb_build_object('model', b.model, 'color', b.color, 'siteColor', b.site_color)
             order by b.model, b.color)
      from brand b
    ), '[]'::jsonb),
    'categoryVotes', coalesce((
      select jsonb_agg(jsonb_build_object('path', v.path, 'votes', v.votes) order by v.votes desc, v.path)
      from votes v
    ), '[]'::jsonb),
    'examples', coalesce((
      select jsonb_agg(jsonb_build_object(
               'supplierName', e.supplier_name,
               'supplierDescription', e.supplier_description,
               'params', e.params,
               'siteName', e.site_name,
               'siteDescription', e.site_description)
             order by e.same_category desc, e.styled desc, e.supplier_name)
      from examples e
    ), '[]'::jsonb),
    -- Повний перелік розділів потрібен моделі, лише коли голосів немає зовсім
    -- (prepareDraft бере його тільки тоді), а коштує він читання всіх рядків
    -- сайту. CASE не виконує підзапит, коли гілка не потрібна.
    'siteCategories', case
      when exists (select 1 from votes) then '[]'::jsonb
      else coalesce((
        select jsonb_agg(distinct coalesce(nullif(s.attrs->>'categoryPath', ''), s.category))
        from tosho.supplier_products s
        where s.supplier_slug = 'avanprint.ua'
          and s.is_active
          and coalesce(nullif(s.attrs->>'categoryPath', ''), s.category) is not null
      ), '[]'::jsonb)
    end
  )
  where exists (select 1 from item);
$$;

-- FUNCTION tosho site_listing_path_team(text)
CREATE FUNCTION tosho.site_listing_path_team(p_name text) RETURNS uuid
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'pg_catalog'
    AS $_$
  -- CASE, а не AND: порядок обчислення умов у політиці не гарантований, і
  -- приведення сміття до uuid упало б помилкою замість «доступу немає».
  select case
           when p_name ~ '^teams/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/site-listing/[^/]+$'
           then split_part(p_name, '/', 2)::uuid
         end;
$_$;

-- FUNCTION tosho site_listing_site_categories()
CREATE FUNCTION tosho.site_listing_site_categories() RETURNS TABLE(path text, products integer)
    LANGUAGE sql STABLE
    SET search_path TO 'tosho', 'public'
    AS $$
  select coalesce(nullif(s.attrs->>'categoryPath', ''), s.category) as path,
         count(distinct s.name)::int as products
  from tosho.supplier_products s
  where s.supplier_slug = 'avanprint.ua'
    and s.is_active
    and coalesce(nullif(s.attrs->>'categoryPath', ''), s.category) is not null
  group by 1
  order by 1;
$$;

-- FUNCTION tosho stamp_order_document_dispatch()
CREATE FUNCTION tosho.stamp_order_document_dispatch() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public', 'auth'
    AS $$
begin
  if not exists (
    select 1 from tosho.orders o where o.id = new.order_id and o.team_id = new.team_id
  ) then
    raise exception 'Замовлення не належить цій команді' using errcode = '42501';
  end if;
  new.note := nullif(btrim(coalesce(new.note, '')), '');
  if auth.uid() is null then
    -- Сервісні записи (Вчасно, картка 333): автор і час — як передали.
    return new;
  end if;
  if new.channel = 'vchasno' then
    raise exception 'Позначку «у Вчасно» ставить сама інтеграція' using errcode = '42501';
  end if;
  if new.event = 'customer_returned' and new.note is null then
    raise exception 'Напишіть, що замовник просить змінити' using errcode = '23514';
  end if;
  new.created_by := auth.uid();
  new.created_at := timezone('utc', now());
  return new;
end;
$$;

-- FUNCTION tosho stamp_order_signature_marks()
CREATE FUNCTION tosho.stamp_order_signature_marks() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public', 'auth'
    AS $$
begin
  if auth.uid() is null then
    return new;
  end if;
  if new.contract_signed_at is distinct from old.contract_signed_at then
    new.contract_signed_by := case when new.contract_signed_at is null then null else auth.uid() end;
    if new.contract_signed_at is null then new.contract_signed_via := null; end if;
  elsif new.contract_signed_by is distinct from old.contract_signed_by then
    new.contract_signed_by := old.contract_signed_by;
  end if;
  if new.specification_signed_at is distinct from old.specification_signed_at then
    new.specification_signed_by := case when new.specification_signed_at is null then null else auth.uid() end;
    if new.specification_signed_at is null then new.specification_signed_via := null; end if;
  elsif new.specification_signed_by is distinct from old.specification_signed_by then
    new.specification_signed_by := old.specification_signed_by;
  end if;
  return new;
end;
$$;

-- FUNCTION tosho stamp_site_listing_settings()
CREATE FUNCTION tosho.stamp_site_listing_settings() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog'
    AS $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end;
$$;

-- FUNCTION tosho supplier_pool_categories(text)
CREATE FUNCTION tosho.supplier_pool_categories(p_slug text) RETURNS TABLE(category text, products bigint)
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select sp.category, count(distinct sp.name)
  from tosho.supplier_products sp
  where sp.supplier_slug = p_slug
    and sp.is_active
    and sp.category is not null
    and sp.category <> ''
  group by sp.category
  order by 2 desc, 1
$$;

-- FUNCTION tosho supplier_pool_summary()
CREATE FUNCTION tosho.supplier_pool_summary() RETURNS TABLE(supplier_slug text, contractor_id uuid, rows_active bigint, products bigint, with_price bigint, with_photo bigint, categories bigint, last_observed timestamp with time zone, first_loaded timestamp with time zone)
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select
    st.supplier_slug, st.contractor_id, st.rows_active, st.products,
    st.with_price, st.with_photo, st.categories, st.last_observed, st.first_loaded
  from tosho.supplier_pool_stats st
$$;

-- FUNCTION tosho swap_method_id(jsonb, uuid, uuid)
CREATE FUNCTION tosho.swap_method_id(p_methods jsonb, p_from uuid, p_to uuid) RETURNS jsonb
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'pg_catalog'
    AS $$
  select case
    when p_methods is null or jsonb_typeof(p_methods) <> 'array' then p_methods
    else coalesce((
      select jsonb_agg(
               case when elem->>'method_id' = p_from::text
                    then jsonb_set(elem, '{method_id}', to_jsonb(p_to::text))
                    else elem end
               order by ord)
      from jsonb_array_elements(p_methods) with ordinality as t(elem, ord)
    ), p_methods)
  end
$$;

-- FUNCTION tosho sync_catalog_variants()
CREATE FUNCTION tosho.sync_catalog_variants() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'pg_catalog'
    AS $_$
declare
  incoming jsonb;
begin
  -- Ключа немає — писав НОВИЙ код, який уже поклав рядки сам. Мовчимо.
  -- Порожній масив — це інша річ: так старий код каже «кольорів більше немає».
  if new.metadata is null or not (new.metadata ? 'variants') then
    return new;
  end if;

  incoming := case
    when jsonb_typeof(new.metadata->'variants') = 'array' then new.metadata->'variants'
    else '[]'::jsonb
  end;

  delete from tosho.catalog_variants v
   where v.model_id = new.id
     and not exists (
       select 1 from jsonb_array_elements(incoming) e
        where (e.value->>'id')::uuid = v.id
     );

  insert into tosho.catalog_variants
    (id, team_id, model_id, name, sku, image_bucket, image_path, is_active, sort_order, updated_at)
  select (e.value->>'id')::uuid,
         new.team_id,
         new.id,
         coalesce(nullif(trim(e.value->>'name'), ''), 'Без назви'),
         nullif(trim(e.value->>'sku'), ''),
         nullif(trim(e.value->'imageAsset'->>'bucket'), ''),
         nullif(trim(e.value->'imageAsset'->>'path'), ''),
         coalesce((e.value->>'active')::boolean, true),
         (e.ordinality - 1)::int,
         now()
    from jsonb_array_elements(incoming) with ordinality e(value, ordinality)
   where (e.value->>'id') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  on conflict (id) do update set
    team_id      = excluded.team_id,
    model_id     = excluded.model_id,
    name         = excluded.name,
    sku          = excluded.sku,
    image_bucket = excluded.image_bucket,
    image_path   = excluded.image_path,
    is_active    = excluded.is_active,
    sort_order   = excluded.sort_order,
    updated_at   = now();

  return new;
end;
$_$;

-- COMMENT tosho FUNCTION sync_catalog_variants()
COMMENT ON FUNCTION tosho.sync_catalog_variants() IS 'Сумісність зі старим кодом (REQ-178#p9): дзеркалить metadata.variants у catalog_variants, але ТІЛЬКИ коли ключ variants у metadata є. Джерело правди — таблиця; прибрати, коли новий код відстоїть на проді.';

-- FUNCTION tosho sync_quote_customer_name()
CREATE FUNCTION tosho.sync_quote_customer_name() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public'
    AS $$
begin
  if tg_table_name = 'leads' then
    -- Лід тримається в прорахунку самим текстом: шукаємо за старою назвою.
    if new.company_name is distinct from old.company_name
       and coalesce(old.company_name, '') <> '' then
      update tosho.quotes q
      set customer_name = new.company_name
      where q.team_id = new.team_id
        and q.customer_id is null
        and q.customer_name = old.company_name;
    end if;
  else
    -- Замовник має справжній зв'язок — оновлюємо за id, без вгадування.
    if new.name is distinct from old.name then
      update tosho.quotes q
      set customer_name = new.name
      where q.customer_id = new.id;
    end if;
  end if;
  return new;
end;
$$;

-- COMMENT tosho FUNCTION sync_quote_customer_name()
COMMENT ON FUNCTION tosho.sync_quote_customer_name() IS 'Тримає quotes.customer_name у згоді з назвою ліда/замовника: підпис на всіх дошках і в документах читається саме звідти (REQ-193).';

-- FUNCTION tosho team_absence_balances(integer)
CREATE FUNCTION tosho.team_absence_balances(p_year integer) RETURNS TABLE(user_id uuid, vacation_quota integer, vacation_used integer, day_off_quota integer, day_off_used integer, sick_quota integer, sick_used integer)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'tosho', 'public'
    AS $$
declare
  v_workspace uuid;
  v_is_admin  boolean;
  v_from date := make_date(p_year, 1, 1);
  v_to   date := make_date(p_year, 12, 31);
begin
  select mv.workspace_id, (lower(coalesce(mv.access_role::text,'')) = 'owner'
         or lower(coalesce(mv.job_role::text,'')) = 'seo')
    into v_workspace, v_is_admin
  from tosho.memberships_view mv
  where mv.user_id = auth.uid()
  order by mv.created_at asc, mv.workspace_id asc
  limit 1;

  if v_workspace is null then
    return;
  end if;

  return query
  with visible as (
    select mv.user_id as uid
    from tosho.memberships_view mv
    where mv.workspace_id = v_workspace
      and (v_is_admin or mv.user_id = auth.uid())
  ),
  spent as (
    select distinct
      a.user_id as uid,
      a.kind    as kind,
      d::date   as day
    from tosho.team_absences a
    join visible v on v.uid = a.user_id
    cross join lateral generate_series(
      greatest(a.start_date, v_from),
      least(a.end_date, v_to),
      interval '1 day'
    ) as d
    where a.workspace_id = v_workspace
      and a.status = 'approved'
      and a.start_date <= v_to
      and a.end_date >= v_from
  ),
  counted as (
    select s.uid, s.kind
    from spent s
    left join tosho.ua_workday_exceptions ex
      on ex.workspace_id = v_workspace
     and ex.day = s.day
    where case
      -- Відпустка: календарні дні. Вихідні всередині ЇДЯТЬ квоту, свята —
      -- ні (ст. 78 КЗпП: святкові дні до відпустки не включаються).
      when s.kind = 'vacation' then coalesce(ex.is_workday, true)
      -- Day-off і лікарняний: як і раніше, лише робочі дні.
      else coalesce(ex.is_workday, extract(isodow from s.day) between 1 and 5)
    end
  ),
  used as (
    select
      c.uid,
      count(*) filter (where c.kind = 'vacation')::int   as vacation_used,
      count(*) filter (where c.kind = 'day_off')::int    as day_off_used,
      count(*) filter (where c.kind = 'sick_leave')::int as sick_used
    from counted c
    group by c.uid
  )
  select
    v.uid,
    coalesce(q.vacation_days, 24)::int,
    coalesce(u.vacation_used, 0)::int,
    coalesce(q.day_off_days, 5)::int,
    coalesce(u.day_off_used, 0)::int,
    coalesce(q.sick_days, 10)::int,
    coalesce(u.sick_used, 0)::int
  from visible v
  left join tosho.team_absence_quotas q
    on q.workspace_id = v_workspace
   and q.user_id = v.uid
   and q.year = p_year
  left join used u on u.uid = v.uid;
end;
$$;

-- COMMENT tosho FUNCTION team_absence_balances(p_year integer)
COMMENT ON FUNCTION tosho.team_absence_balances(p_year integer) IS 'Квоти/використано за рік. Відпустка — КАЛЕНДАРНІ дні (мінус свята, ст.78 КЗпП), day-off і лікарняний — робочі. Не-owner/SEO бачить рівно свій рядок — це гейт приватності залишків.';

-- FUNCTION tosho team_absence_decisions(integer)
CREATE FUNCTION tosho.team_absence_decisions(p_year integer) RETURNS TABLE(absence_id uuid, decision_comment text)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'tosho', 'public'
    AS $$
declare
  v_workspace uuid;
  v_is_admin  boolean := false;
begin
  select mv.workspace_id,
         (
           lower(coalesce(mv.access_role::text, '')) = 'owner'
           or lower(coalesce(mv.job_role::text, '')) = 'seo'
         )
    into v_workspace, v_is_admin
  from tosho.memberships_view mv
  where mv.user_id = auth.uid()
  order by mv.created_at asc, mv.workspace_id asc
  limit 1;

  if v_workspace is null then
    return;
  end if;

  return query
  select a.id, a.decision_comment
  from tosho.team_absences a
  where a.workspace_id = v_workspace
    and a.decision_comment is not null
    and a.start_date < make_date(p_year + 1, 1, 1)
    and a.end_date >= make_date(p_year, 1, 1)
    and (v_is_admin or a.user_id = auth.uid());
end;
$$;

-- COMMENT tosho FUNCTION team_absence_decisions(p_year integer)
COMMENT ON FUNCTION tosho.team_absence_decisions(p_year integer) IS 'Причини рішень по відсутностях. Заявник бачить лише свої, owner/SEO — усі. Колонку decision_comment у табличному select відкликано.';

-- FUNCTION tosho touch_contract_revisions_updated_at()
CREATE FUNCTION tosho.touch_contract_revisions_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- FUNCTION tosho touch_dev_requests_updated_at()
CREATE FUNCTION tosho.touch_dev_requests_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- FUNCTION tosho touch_name_declensions_updated_at()
CREATE FUNCTION tosho.touch_name_declensions_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- FUNCTION tosho touch_payroll_entries_updated_at()
CREATE FUNCTION tosho.touch_payroll_entries_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  new.updated_at := timezone('utc', now());
  return new;
end;
$$;

-- FUNCTION tosho touch_role_module_defaults_updated_at()
CREATE FUNCTION tosho.touch_role_module_defaults_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  new.updated_at := timezone('utc', now());
  return new;
end;
$$;

-- FUNCTION tosho touch_sample_stock_items_updated_at()
CREATE FUNCTION tosho.touch_sample_stock_items_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  new.updated_at := timezone('utc', now());
  return new;
end;
$$;

-- FUNCTION tosho touch_site_listing_items_updated_at()
CREATE FUNCTION tosho.touch_site_listing_items_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog'
    AS $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- FUNCTION tosho touch_support_request_from_message()
CREATE FUNCTION tosho.touch_support_request_from_message() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  update tosho.support_requests
  set
    last_message_at = coalesce(new.created_at, timezone('utc', now())),
    updated_at = timezone('utc', now())
  where id = new.request_id;

  return new;
end;
$$;

-- FUNCTION tosho touch_support_updated_at()
CREATE FUNCTION tosho.touch_support_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  new.updated_at := timezone('utc', now());
  return new;
end;
$$;

-- FUNCTION tosho touch_team_absence_quotas_updated_at()
CREATE FUNCTION tosho.touch_team_absence_quotas_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  new.updated_at := timezone('utc', now());
  return new;
end;
$$;

-- FUNCTION tosho touch_team_absences_updated_at()
CREATE FUNCTION tosho.touch_team_absences_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  new.updated_at := timezone('utc', now());
  return new;
end;
$$;

-- FUNCTION tosho touch_team_member_manager_rates_updated_at()
CREATE FUNCTION tosho.touch_team_member_manager_rates_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  new.updated_at := timezone('utc', now());
  return new;
end;
$$;

-- FUNCTION tosho touch_team_member_profiles_updated_at()
CREATE FUNCTION tosho.touch_team_member_profiles_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  new.updated_at := timezone('utc', now());
  return new;
end;
$$;

-- FUNCTION tosho touch_team_work_schedules_updated_at()
CREATE FUNCTION tosho.touch_team_work_schedules_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  new.updated_at := timezone('utc', now());
  return new;
end;
$$;

-- FUNCTION tosho undo_order_payment(uuid)
CREATE FUNCTION tosho.undo_order_payment(p_payment_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'tosho', 'public', 'auth'
    AS $$
declare
  _payment tosho.finance_payments;
begin
  select * into _payment from tosho.finance_payments where id = p_payment_id for update;
  if not found or _payment.order_id is null then
    raise exception 'Платіж не знайдено' using errcode = '22023';
  end if;
  perform tosho.assert_order_payment_writer(_payment.team_id);
  if _payment.entered_by is distinct from auth.uid()
     or _payment.cancelled_at is not null
     or _payment.created_at < timezone('utc', now()) - interval '30 seconds' then
    raise exception 'Відкликати внесення можна лише своє й упродовж 30 секунд — скасуйте платіж з причиною'
      using errcode = '42501';
  end if;

  perform set_config('tosho.payment_sync', 'on', true);
  delete from tosho.finance_payments where id = p_payment_id;
  perform set_config('tosho.payment_sync', 'off', true);

  return tosho.order_payment_summary(_payment.order_id);
end;
$$;

-- FUNCTION tosho vchasno_touch_updated_at()
CREATE FUNCTION tosho.vchasno_touch_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  new.updated_at := timezone('utc', now());
  return new;
end;
$$;

-- TABLE public activity_log
CREATE TABLE public.activity_log (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    team_id uuid,
    user_id uuid,
    actor_name text,
    action text NOT NULL,
    entity_type text,
    entity_id text,
    title text,
    href text,
    metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

-- TABLE public activity_read_state
CREATE TABLE public.activity_read_state (
    user_id uuid NOT NULL,
    team_id uuid NOT NULL,
    last_seen_at timestamp with time zone DEFAULT now() NOT NULL
);

-- TABLE public design_task_number_counters
CREATE TABLE public.design_task_number_counters (
    team_id uuid NOT NULL,
    month_code text NOT NULL,
    last_value integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    CONSTRAINT design_task_number_counters_last_value_check CHECK ((last_value >= 0)),
    CONSTRAINT design_task_number_counters_month_code_check CHECK ((month_code ~ '^[0-9]{4}$'::text))
);

-- TABLE public design_task_timer_sessions
CREATE TABLE public.design_task_timer_sessions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    team_id uuid NOT NULL,
    design_task_id uuid NOT NULL,
    user_id uuid NOT NULL,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    paused_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    change_request_id uuid
);

-- TABLE public notifications
CREATE TABLE public.notifications (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    team_id uuid,
    type text,
    title text NOT NULL,
    body text,
    href text,
    metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    read_at timestamp with time zone
);

-- TABLE public push_subscriptions
CREATE TABLE public.push_subscriptions (
    endpoint text NOT NULL,
    user_id uuid NOT NULL,
    p256dh text NOT NULL,
    auth text NOT NULL,
    user_agent text,
    last_seen_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    disabled_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    origin text,
    scope text
);

-- TABLE public team_members
CREATE TABLE public.team_members (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    team_id uuid NOT NULL,
    user_id uuid NOT NULL,
    role text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    access_role text,
    job_role tosho.crm_job_role,
    CONSTRAINT team_members_access_role_check CHECK (((access_role = ANY (ARRAY['owner'::text, 'admin'::text])) OR (access_role IS NULL))),
    CONSTRAINT team_members_role_check CHECK ((role = ANY (ARRAY['super_admin'::text, 'manager'::text, 'viewer'::text])))
);

-- VIEW public team_members_view
CREATE VIEW public.team_members_view AS
 SELECT tm.team_id,
    tm.user_id,
    tm.role,
    tm.created_at,
    au.email,
    (au.raw_user_meta_data ->> 'full_name'::text) AS full_name,
    (au.raw_user_meta_data ->> 'avatar_url'::text) AS avatar_url
   FROM (public.team_members tm
     JOIN auth.users au ON ((tm.user_id = au.id)));

-- TABLE public teams
CREATE TABLE public.teams (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    club_id uuid NOT NULL,
    name text NOT NULL,
    season text NOT NULL,
    age_group text,
    main_color text,
    alt_color text,
    created_at timestamp with time zone DEFAULT now()
);

-- TABLE public user_presence
CREATE TABLE public.user_presence (
    team_id uuid NOT NULL,
    user_id uuid NOT NULL,
    display_name text,
    avatar_url text,
    current_path text,
    current_label text,
    entity_type text,
    entity_id text,
    last_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
)
WITH (fillfactor='70');

-- TABLE tosho _contractors_phone_backup
CREATE TABLE tosho._contractors_phone_backup (
    id uuid,
    name text,
    phone text,
    snapshot_at timestamp with time zone
);

-- TABLE tosho _healthcheck
CREATE TABLE tosho._healthcheck (
    id bigint NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

-- SEQUENCE tosho _healthcheck_id_seq
CREATE SEQUENCE tosho._healthcheck_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

-- SEQUENCE OWNED BY tosho _healthcheck_id_seq
ALTER SEQUENCE tosho._healthcheck_id_seq OWNED BY tosho._healthcheck.id;

-- TABLE tosho activity_log_archive
CREATE TABLE tosho.activity_log_archive (
    id uuid NOT NULL,
    team_id uuid,
    user_id uuid,
    actor_name text,
    action text NOT NULL,
    entity_type text,
    entity_id text,
    title text,
    href text,
    metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone NOT NULL,
    archived_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    archive_reason text
);

-- TABLE tosho admin_observability_snapshots
CREATE TABLE tosho.admin_observability_snapshots (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    team_id uuid NOT NULL,
    captured_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    captured_for_date date NOT NULL,
    captured_by uuid,
    database_size_bytes bigint DEFAULT 0 NOT NULL,
    attachments_bucket_bytes bigint DEFAULT 0 NOT NULL,
    avatars_bucket_bytes bigint DEFAULT 0 NOT NULL,
    storage_today_bytes bigint DEFAULT 0 NOT NULL,
    storage_today_objects integer DEFAULT 0 NOT NULL,
    quote_attachments_today integer DEFAULT 0 NOT NULL,
    design_tasks_today integer DEFAULT 0 NOT NULL,
    design_task_attachments_today integer DEFAULT 0 NOT NULL,
    design_output_selection_today integer DEFAULT 0 NOT NULL,
    database_stats jsonb DEFAULT '{}'::jsonb NOT NULL,
    top_tables jsonb DEFAULT '[]'::jsonb NOT NULL,
    dead_tuple_tables jsonb DEFAULT '[]'::jsonb NOT NULL,
    bucket_sizes jsonb DEFAULT '[]'::jsonb NOT NULL,
    storage_today_breakdown jsonb DEFAULT '[]'::jsonb NOT NULL,
    top_activity_log_queries jsonb DEFAULT '[]'::jsonb NOT NULL,
    top_quote_attachment_queries jsonb DEFAULT '[]'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    attachment_possible_orphan_original_count integer DEFAULT 0 NOT NULL,
    attachment_possible_orphan_original_bytes bigint DEFAULT 0 NOT NULL,
    attachment_missing_variants_count integer DEFAULT 0 NOT NULL,
    attachment_safe_reclaimable_count integer DEFAULT 0 NOT NULL,
    attachment_safe_reclaimable_bytes bigint DEFAULT 0 NOT NULL,
    attachment_orphan_top_folders jsonb DEFAULT '[]'::jsonb NOT NULL,
    attachment_orphan_by_extension jsonb DEFAULT '[]'::jsonb NOT NULL,
    design_output_uploads_today integer DEFAULT 0 NOT NULL
);

-- TABLE tosho ai_usage
CREATE TABLE tosho.ai_usage (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_id uuid NOT NULL,
    user_id uuid,
    actor_name text,
    kind text NOT NULL,
    model text,
    input_tokens integer,
    output_tokens integer,
    total_tokens integer,
    audio_seconds numeric,
    cost_usd numeric(12,6) DEFAULT 0 NOT NULL,
    metadata jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ai_usage_kind_check CHECK ((kind = ANY (ARRAY['chat'::text, 'transcription'::text, 'embedding'::text])))
);

-- COMMENT tosho TABLE ai_usage
COMMENT ON TABLE tosho.ai_usage IS 'Append-only log of OpenAI API calls (chat/transcription/embedding) with token counts and computed USD cost. Written only by service-role functions.';

-- TABLE tosho alert_state
CREATE TABLE tosho.alert_state (
    key text NOT NULL,
    fingerprint text NOT NULL,
    notified_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

-- TABLE tosho assistant_context
CREATE TABLE tosho.assistant_context (
    chat_id bigint NOT NULL,
    last_query jsonb NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

-- COMMENT tosho TABLE assistant_context
COMMENT ON TABLE tosho.assistant_context IS 'Останній розібраний запит на кожен Telegram-чат, щоб «а вчора?» доповнювало попереднє питання. TTL застосовує код.';

-- TABLE tosho audit_log
CREATE TABLE tosho.audit_log (
    id bigint NOT NULL,
    workspace_id uuid,
    team_id uuid,
    actor_user_id uuid,
    actor_name text,
    entity_type text NOT NULL,
    entity_id uuid,
    action text NOT NULL,
    changed jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

-- COMMENT tosho TABLE audit_log
COMMENT ON TABLE tosho.audit_log IS 'Append-only change history. UPDATE rows carry a {field:{from,to}} diff; DELETE rows carry the full prior snapshot; INSERT rows just record creation. Written only by the audit_row_change() trigger.';

-- SEQUENCE tosho audit_log_id_seq
ALTER TABLE tosho.audit_log ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME tosho.audit_log_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

-- TABLE tosho backup_runs
CREATE TABLE tosho.backup_runs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_id uuid NOT NULL,
    section text NOT NULL,
    status text NOT NULL,
    schedule text DEFAULT 'manual'::text NOT NULL,
    started_at timestamp with time zone NOT NULL,
    finished_at timestamp with time zone NOT NULL,
    archive_name text,
    archive_size_bytes bigint DEFAULT 0,
    dropbox_path text,
    error_message text,
    machine_name text,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    CONSTRAINT backup_runs_section_check CHECK ((section = ANY (ARRAY['storage'::text, 'database'::text]))),
    CONSTRAINT backup_runs_status_check CHECK ((status = ANY (ARRAY['success'::text, 'failed'::text])))
);

-- TABLE tosho catalog_kinds
CREATE TABLE tosho.catalog_kinds (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    team_id uuid NOT NULL,
    type_id uuid NOT NULL,
    name text NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

-- TABLE tosho catalog_method_merges
CREATE TABLE tosho.catalog_method_merges (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    team_id uuid,
    kind_id uuid,
    loser_id uuid NOT NULL,
    loser_name text NOT NULL,
    winner_id uuid NOT NULL,
    winner_name text NOT NULL,
    moved_model_links integer DEFAULT 0 NOT NULL,
    moved_quote_items integer DEFAULT 0 NOT NULL,
    moved_order_items integer DEFAULT 0 NOT NULL,
    merged_at timestamp with time zone DEFAULT now() NOT NULL
);

-- TABLE tosho catalog_methods
CREATE TABLE tosho.catalog_methods (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    team_id uuid NOT NULL,
    kind_id uuid NOT NULL,
    name text NOT NULL,
    price numeric,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    directory_id uuid NOT NULL
);

-- COMMENT tosho COLUMN catalog_methods.directory_id
COMMENT ON COLUMN tosho.catalog_methods.directory_id IS 'Метод у спільному довіднику. Заповнює тригер catalog_methods_bind_directory перед записом: якщо не передано, знаходить або заводить запис у tosho.method_directory за нормалізованою назвою. Код цю колонку не передає. [fills-by-trigger]';

-- TABLE tosho catalog_model_methods
CREATE TABLE tosho.catalog_model_methods (
    model_id uuid NOT NULL,
    method_id uuid NOT NULL
);

-- TABLE tosho catalog_models
CREATE TABLE tosho.catalog_models (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    team_id uuid NOT NULL,
    kind_id uuid NOT NULL,
    name text NOT NULL,
    price numeric,
    image_url text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    metadata jsonb
);

-- TABLE tosho catalog_price_tiers
CREATE TABLE tosho.catalog_price_tiers (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    model_id uuid NOT NULL,
    min_qty integer NOT NULL,
    max_qty integer,
    price numeric NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

-- TABLE tosho catalog_print_positions
CREATE TABLE tosho.catalog_print_positions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    kind_id uuid NOT NULL,
    label text NOT NULL,
    sort_order integer DEFAULT 0
);

-- TABLE tosho catalog_types
CREATE TABLE tosho.catalog_types (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    team_id uuid NOT NULL,
    name text NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    quote_type text
);

-- TABLE tosho catalog_variants
CREATE TABLE tosho.catalog_variants (
    id uuid NOT NULL,
    team_id uuid NOT NULL,
    model_id uuid NOT NULL,
    name text NOT NULL,
    sku text,
    image_bucket text,
    image_path text,
    is_active boolean DEFAULT true NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

-- COMMENT tosho TABLE catalog_variants
COMMENT ON TABLE tosho.catalog_variants IS 'Варіанти (кольори) моделі каталогу — REQ-250#p1. Наповнюється тригером із catalog_models.metadata.variants; напрямок перевернеться окремим кроком.';

-- TABLE tosho commits
CREATE TABLE tosho.commits (
    sha text NOT NULL,
    committed_at timestamp with time zone NOT NULL,
    type text DEFAULT 'other'::text NOT NULL,
    scope text,
    subject text NOT NULL,
    ins integer DEFAULT 0 NOT NULL,
    del integer DEFAULT 0 NOT NULL,
    plain text,
    recorded_at timestamp with time zone DEFAULT now() NOT NULL,
    committed_local text NOT NULL
);

-- TABLE tosho company_pricing_rate_changes
CREATE TABLE tosho.company_pricing_rate_changes (
    id bigint NOT NULL,
    workspace_id uuid NOT NULL,
    field text NOT NULL,
    old_value numeric(6,2),
    new_value numeric(6,2) NOT NULL,
    changed_by uuid,
    changed_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT company_pricing_rate_changes_field_check CHECK ((field = ANY (ARRAY['fixed_cost_rate'::text, 'vat_rate'::text])))
);

-- SEQUENCE tosho company_pricing_rate_changes_id_seq
ALTER TABLE tosho.company_pricing_rate_changes ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME tosho.company_pricing_rate_changes_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

-- TABLE tosho company_pricing_rates
CREATE TABLE tosho.company_pricing_rates (
    workspace_id uuid NOT NULL,
    fixed_cost_rate numeric(6,2) DEFAULT 30 NOT NULL,
    vat_rate numeric(6,2) DEFAULT 20 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by uuid,
    print_markup_approver_user_id uuid
);

-- COMMENT tosho TABLE company_pricing_rates
COMMENT ON TABLE tosho.company_pricing_rates IS 'Постійні витрати і податковий резерв у відсотках. Ставка менеджера персональна — у team_member_manager_rates.';

-- COMMENT tosho COLUMN company_pricing_rates.print_markup_approver_user_id
COMMENT ON COLUMN tosho.company_pricing_rates.print_markup_approver_user_id IS 'Хто затверджує накрутку нижче дна на ПОЛІГРАФІЧНИХ прорахунках (REQ-182). Порожньо — діє загальне правило owner/СЕО/головбух.';

-- TABLE tosho contract_revisions
CREATE TABLE tosho.contract_revisions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    team_id uuid NOT NULL,
    order_id uuid NOT NULL,
    revision_number integer NOT NULL,
    status text DEFAULT 'draft'::text NOT NULL,
    sections jsonb DEFAULT '[]'::jsonb NOT NULL,
    notes_for_ceo text,
    created_by_user_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    submitted_for_ceo_at timestamp with time zone,
    ceo_reviewed_by_user_id uuid,
    ceo_reviewed_at timestamp with time zone,
    ceo_decision text,
    ceo_comment text,
    sent_to_customer_at timestamp with time zone,
    sent_by_user_id uuid,
    snapshot_storage_bucket text,
    snapshot_storage_path text,
    CONSTRAINT contract_revisions_ceo_decision_check CHECK ((ceo_decision = ANY (ARRAY['approved'::text, 'rejected'::text]))),
    CONSTRAINT contract_revisions_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'pending_ceo'::text, 'approved'::text, 'rejected'::text, 'sent'::text])))
);

-- TABLE tosho contractors
CREATE TABLE tosho.contractors (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    team_id uuid NOT NULL,
    name text NOT NULL,
    services text,
    contact_name text,
    address text,
    delivery_info text,
    notes text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    reminder_at timestamp with time zone,
    reminder_comment text,
    kind text DEFAULT 'contractor'::text NOT NULL,
    reminder_repeat text,
    phones text[] DEFAULT '{}'::text[] NOT NULL,
    emails text[] DEFAULT '{}'::text[] NOT NULL,
    website text,
    edrpou text,
    legal_name text,
    ownership_type text,
    delivery_points jsonb DEFAULT '[]'::jsonb NOT NULL,
    CONSTRAINT contractors_kind_check CHECK ((kind = ANY (ARRAY['contractor'::text, 'supplier'::text]))),
    CONSTRAINT contractors_reminder_repeat_check CHECK (((reminder_repeat IS NULL) OR (reminder_repeat = ANY (ARRAY['weekly'::text, 'monthly'::text]))))
);

-- TABLE tosho cron_config
CREATE TABLE tosho.cron_config (
    key text NOT NULL,
    value text NOT NULL
);

-- TABLE tosho customer_contracts
CREATE TABLE tosho.customer_contracts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    team_id uuid NOT NULL,
    customer_id uuid NOT NULL,
    our_legal_entity_id uuid,
    number text NOT NULL,
    contract_date date NOT NULL,
    valid_until date,
    auto_prolongation boolean DEFAULT false NOT NULL,
    signed_via text DEFAULT 'paper'::text NOT NULL,
    file_path text,
    file_name text,
    created_by uuid DEFAULT auth.uid(),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT customer_contracts_number_check CHECK ((length(btrim(number)) > 0)),
    CONSTRAINT customer_contracts_signed_via_check CHECK ((signed_via = ANY (ARRAY['paper'::text, 'vchasno'::text, 'medoc'::text])))
);

-- COMMENT tosho TABLE customer_contracts
COMMENT ON TABLE tosho.customer_contracts IS 'Договори з замовником, підписані поза CRM (REQ-322#p39). Замовлення без власного договору успадковують найсвіжіший.';

-- TABLE tosho customers
CREATE TABLE tosho.customers (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    team_id uuid NOT NULL,
    customer_type tosho.customer_type DEFAULT 'company'::tosho.customer_type NOT NULL,
    name text NOT NULL,
    legal_name text,
    tax_id text,
    contact_name text,
    phone text,
    email text,
    notes text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    ownership_type text,
    vat_rate numeric,
    website text,
    iban text,
    logo_url text,
    contact_position text,
    contact_phone text,
    contact_email text,
    contact_birthday date,
    manager text,
    signatory_name text,
    signatory_position text,
    reminder_at timestamp with time zone,
    reminder_comment text,
    event_name text,
    event_at date,
    event_comment text,
    manager_user_id uuid,
    contacts jsonb,
    legal_entities jsonb,
    dropbox_client_path text,
    dropbox_brand_path text,
    dropbox_shared_url text,
    accountant_name text,
    accountant_email text,
    accountant_edrpou text,
    payment_type text,
    source text,
    delivery_points jsonb DEFAULT '[]'::jsonb NOT NULL,
    dropbox_brand_shared_url text,
    referred_by text,
    CONSTRAINT customers_payment_type_check CHECK (((payment_type IS NULL) OR (payment_type = ANY (ARRAY['invoice'::text, 'cash'::text]))))
);

-- COMMENT tosho COLUMN customers.dropbox_brand_shared_url
COMMENT ON COLUMN tosho.customers.dropbox_brand_shared_url IS 'Shared-посилання на теку «Бренд» замовника. Заповнюється при створенні теки або за першим запитом із CRM.';

-- TABLE tosho dev_news_last
CREATE TABLE tosho.dev_news_last (
    id smallint DEFAULT 1 NOT NULL,
    body text NOT NULL,
    items integer DEFAULT 0 NOT NULL,
    dry boolean DEFAULT false NOT NULL,
    built_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT dev_news_last_id_check CHECK ((id = 1))
);

-- COMMENT tosho TABLE dev_news_last
COMMENT ON TABLE tosho.dev_news_last IS 'Останній зібраний текст ранкової підбірки. Один рядок; ?dry=1 теж пише сюди.';

-- TABLE tosho dev_news_seen
CREATE TABLE tosho.dev_news_seen (
    key text NOT NULL,
    first_seen_at timestamp with time zone DEFAULT now() NOT NULL
);

-- COMMENT tosho TABLE dev_news_seen
COMMENT ON TABLE tosho.dev_news_seen IS 'Що вже показувала ранкова підбірка для розробки. Чистку старших за 60 днів робить сама функція dev-news.';

-- TABLE tosho dev_requests
CREATE TABLE tosho.dev_requests (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    number bigint NOT NULL,
    team_id uuid NOT NULL,
    workspace_id uuid,
    title text NOT NULL,
    body text,
    kind text DEFAULT 'friction'::text NOT NULL,
    status text DEFAULT 'triage'::text NOT NULL,
    is_private boolean DEFAULT false NOT NULL,
    author_user_id uuid,
    tg_user_id bigint,
    tg_username text,
    tg_chat_id bigint,
    tg_message_id bigint,
    asked_by_count integer DEFAULT 1 NOT NULL,
    assumptions jsonb DEFAULT '[]'::jsonb NOT NULL,
    commit_shas text[] DEFAULT '{}'::text[] NOT NULL,
    released_at timestamp with time zone,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    display_name text,
    priority text,
    module_key text,
    auto_classified boolean DEFAULT false NOT NULL,
    zone text,
    theme text,
    checklist jsonb DEFAULT '[]'::jsonb NOT NULL,
    today_by uuid,
    today_at timestamp with time zone,
    CONSTRAINT dev_requests_checklist_is_array CHECK ((jsonb_typeof(checklist) = 'array'::text)),
    CONSTRAINT dev_requests_kind_check CHECK ((kind = ANY (ARRAY['bug'::text, 'friction'::text, 'feature'::text]))),
    CONSTRAINT dev_requests_priority_check CHECK (((priority IS NULL) OR (priority = ANY (ARRAY['low'::text, 'normal'::text, 'high'::text])))),
    CONSTRAINT dev_requests_status_check CHECK ((status = ANY (ARRAY['triage'::text, 'queued'::text, 'in_progress'::text, 'done_local'::text, 'released'::text, 'wont_do'::text, 'someday'::text])))
);

-- COMMENT tosho TABLE dev_requests
COMMENT ON TABLE tosho.dev_requests IS 'Запити на доробку CRM: з робочого чату, з дошки або заднім числом із релізу. Дизайн — docs/DEV_REQUESTS_DESIGN.md';

-- COMMENT tosho COLUMN dev_requests.priority
COMMENT ON COLUMN tosho.dev_requests.priority IS 'low | normal | high. Ставить агент при захопленні, людина переставляє.';

-- COMMENT tosho COLUMN dev_requests.module_key
COMMENT ON COLUMN tosho.dev_requests.module_key IS 'Напрямок = ключ модуля з src/lib/moduleAccess.ts (quotes, design, finance...). Порожньо = агент не був упевнений; порожнє поле краще за неправильне.';

-- COMMENT tosho COLUMN dev_requests.auto_classified
COMMENT ON COLUMN tosho.dev_requests.auto_classified IS 'true = тип/напрямок/пріоритет поставив агент і людина цього ще не підтверджувала. Потрібно, щоб здогад було видно як здогад.';

-- COMMENT tosho COLUMN dev_requests.zone
COMMENT ON COLUMN tosho.dev_requests.zone IS 'Зона роботи: polish | speed | data | access | logic. Перелік у src/features/devRequests/types.ts (REQUEST_ZONES). Порожньо = ще не розібрали; порожнє поле краще за неправильне.';

-- COMMENT tosho COLUMN dev_requests.theme
COMMENT ON COLUMN tosho.dev_requests.theme IS 'Вільна мітка-тема для групування карток однієї роботи («навігація»). Замінює підзадачі: групує, не заводячи дерева зі статусами.';

-- COMMENT tosho COLUMN dev_requests.checklist
COMMENT ON COLUMN tosho.dev_requests.checklist IS 'Пункти великої задачі. Масив обʼєктів {id, kind, text, state, group, who, since, note, answer}. Перелік станів — у src/features/devRequests/checklist.ts.';

-- COMMENT tosho COLUMN dev_requests.today_by
COMMENT ON COLUMN tosho.dev_requests.today_by IS 'Хто взяв картку на сьогодні. NULL — не взята. Замітка особиста: у «Черзі» показуються лише свої.';

-- COMMENT tosho COLUMN dev_requests.today_at
COMMENT ON COLUMN tosho.dev_requests.today_at IS 'Коли взяли. Задає порядок у полиці — той, у якому картки туди клали.';

-- TABLE tosho digest_log
CREATE TABLE tosho.digest_log (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    kind text NOT NULL,
    digest_date date NOT NULL,
    team_id uuid,
    recipients integer DEFAULT 0 NOT NULL,
    delivered integer DEFAULT 0 NOT NULL,
    failed integer DEFAULT 0 NOT NULL,
    tone text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT digest_log_kind_check CHECK ((kind = ANY (ARRAY['tech'::text, 'business_morning'::text, 'business_evening'::text, 'dev_news'::text, 'team_activity'::text])))
);

-- COMMENT tosho TABLE digest_log
COMMENT ON TABLE tosho.digest_log IS 'Журнал щоденних Telegram-дайджестів. Unique (kind, digest_date) = захист від повторної розсилки.';

-- TABLE tosho document_counters
CREATE TABLE tosho.document_counters (
    team_id uuid NOT NULL,
    kind text NOT NULL,
    entity_key text NOT NULL,
    period text NOT NULL,
    last_number bigint DEFAULT 0 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT document_counters_kind_check CHECK ((kind = ANY (ARRAY['invoice'::text, 'dev_request'::text]))),
    CONSTRAINT document_counters_last_number_check CHECK ((last_number >= 0))
);

-- COMMENT tosho TABLE document_counters
COMMENT ON TABLE tosho.document_counters IS 'Лічильники номерів документів: окремо на юрособу і на рік. last_number — останній виданий номер.';

-- TABLE tosho employee_pay_defaults
CREATE TABLE tosho.employee_pay_defaults (
    workspace_id uuid NOT NULL,
    visual_over_rate numeric(12,2) DEFAULT 100 NOT NULL,
    creative_percent numeric(5,2) DEFAULT 30 NOT NULL,
    min_creative_cost numeric(12,2) DEFAULT 4500 NOT NULL,
    updated_by uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    visual_norm_per_day integer DEFAULT 8 NOT NULL,
    layout_norm_per_day integer DEFAULT 5 NOT NULL,
    layout_over_rate numeric(12,2) DEFAULT 200 NOT NULL,
    CONSTRAINT employee_pay_defaults_sane CHECK (((visual_norm_per_day >= 0) AND (layout_norm_per_day >= 0) AND (visual_over_rate >= (0)::numeric) AND (layout_over_rate >= (0)::numeric) AND ((creative_percent >= (0)::numeric) AND (creative_percent <= (100)::numeric))))
);

-- TABLE tosho employee_pay_month_close
CREATE TABLE tosho.employee_pay_month_close (
    workspace_id uuid NOT NULL,
    user_id uuid NOT NULL,
    month date NOT NULL,
    base_uah numeric(12,2) DEFAULT 0 NOT NULL,
    over_norm_uah numeric(12,2) DEFAULT 0 NOT NULL,
    creatives_uah numeric(12,2) DEFAULT 0 NOT NULL,
    total_uah numeric(12,2) DEFAULT 0 NOT NULL,
    details jsonb DEFAULT '{}'::jsonb NOT NULL,
    closed_by uuid,
    closed_at timestamp with time zone DEFAULT now() NOT NULL,
    visual_over_uah numeric(12,2) DEFAULT 0 NOT NULL,
    layout_over_uah numeric(12,2) DEFAULT 0 NOT NULL,
    CONSTRAINT designer_pay_month_close_first_of_month CHECK (((date_trunc('month'::text, (month)::timestamp with time zone))::date = month))
);

-- TABLE tosho employee_pay_rates
CREATE TABLE tosho.employee_pay_rates (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_id uuid NOT NULL,
    user_id uuid NOT NULL,
    base_month_rate numeric(12,2) NOT NULL,
    visual_over_rate numeric(12,2),
    creative_percent numeric(5,2),
    effective_from date NOT NULL,
    note text,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    visual_norm_per_day integer,
    layout_norm_per_day integer,
    layout_over_rate numeric(12,2),
    CONSTRAINT designer_pay_rates_first_of_month CHECK (((date_trunc('month'::text, (effective_from)::timestamp with time zone))::date = effective_from)),
    CONSTRAINT employee_pay_rates_sane CHECK (((base_month_rate >= (0)::numeric) AND ((visual_norm_per_day IS NULL) OR (visual_norm_per_day >= 0)) AND ((layout_norm_per_day IS NULL) OR (layout_norm_per_day >= 0)) AND ((visual_over_rate IS NULL) OR (visual_over_rate >= (0)::numeric)) AND ((layout_over_rate IS NULL) OR (layout_over_rate >= (0)::numeric)) AND ((creative_percent IS NULL) OR ((creative_percent >= (0)::numeric) AND (creative_percent <= (100)::numeric)))))
);

-- TABLE tosho entity_locks
CREATE TABLE tosho.entity_locks (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    team_id uuid NOT NULL,
    entity_type text NOT NULL,
    entity_id text NOT NULL,
    locked_by uuid NOT NULL,
    locked_by_name text,
    locked_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    release_requested_by uuid,
    release_requested_by_name text,
    release_requested_at timestamp with time zone
)
WITH (autovacuum_vacuum_scale_factor='0.02', autovacuum_vacuum_threshold='20', autovacuum_analyze_scale_factor='0.02', autovacuum_analyze_threshold='20');

-- TABLE tosho feature_adoption
CREATE TABLE tosho.feature_adoption (
    feature_key text NOT NULL,
    user_id uuid NOT NULL,
    uses integer DEFAULT 0 NOT NULL,
    first_used_at timestamp with time zone,
    last_used_at timestamp with time zone,
    refreshed_at timestamp with time zone DEFAULT now() NOT NULL
);

-- TABLE tosho feature_hints
CREATE TABLE tosho.feature_hints (
    user_id uuid NOT NULL,
    feature_key text NOT NULL,
    shown_count integer DEFAULT 0 NOT NULL,
    last_shown_at timestamp with time zone,
    dismissed_at timestamp with time zone,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

-- TABLE tosho file_share_links
CREATE TABLE tosho.file_share_links (
    code text NOT NULL,
    team_id uuid NOT NULL,
    title text NOT NULL,
    files jsonb NOT NULL,
    created_by uuid NOT NULL,
    created_by_name text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    CONSTRAINT file_share_links_code_check CHECK ((code ~ '^[A-Za-z0-9]{10}$'::text)),
    CONSTRAINT file_share_links_files_check CHECK (((jsonb_typeof(files) = 'array'::text) AND ((jsonb_array_length(files) >= 1) AND (jsonb_array_length(files) <= 30)))),
    CONSTRAINT file_share_links_title_check CHECK (((char_length(title) >= 1) AND (char_length(title) <= 200)))
);

-- TABLE tosho finance_accounts
CREATE TABLE tosho.finance_accounts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    team_id uuid NOT NULL,
    legal_entity_id uuid,
    name text NOT NULL,
    kind text DEFAULT 'bank'::text NOT NULL,
    currency text DEFAULT 'UAH'::text NOT NULL,
    bank_provider text,
    is_sensitive boolean DEFAULT false NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    CONSTRAINT finance_accounts_kind_check CHECK ((kind = ANY (ARRAY['bank'::text, 'cash'::text, 'crypto'::text, 'personal_card'::text])))
);

-- TABLE tosho finance_expense_allocations
CREATE TABLE tosho.finance_expense_allocations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    team_id uuid NOT NULL,
    expense_id uuid NOT NULL,
    quote_id uuid NOT NULL,
    amount numeric(14,2) DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- TABLE tosho finance_expense_categories
CREATE TABLE tosho.finance_expense_categories (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    team_id uuid NOT NULL,
    name text NOT NULL,
    kind text DEFAULT 'variable'::text NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    CONSTRAINT finance_expense_categories_kind_check CHECK ((kind = ANY (ARRAY['variable'::text, 'fixed'::text, 'tax'::text, 'payroll'::text])))
);

-- TABLE tosho finance_expense_monthly_amounts
CREATE TABLE tosho.finance_expense_monthly_amounts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    team_id uuid NOT NULL,
    expense_id uuid NOT NULL,
    period date NOT NULL,
    amount numeric(14,2) DEFAULT 0 NOT NULL,
    entered_by uuid,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    entry_date date NOT NULL,
    note text,
    vendor text,
    event_label text
);

-- COMMENT tosho COLUMN finance_expense_monthly_amounts.entry_date
COMMENT ON COLUMN tosho.finance_expense_monthly_amounts.entry_date IS 'Конкретна дата запису (коли фактично сталося: напр. дата прибирання). period лишається як місячний бакет.';

-- COMMENT tosho COLUMN finance_expense_monthly_amounts.note
COMMENT ON COLUMN tosho.finance_expense_monthly_amounts.note IS 'Вільний коментар до запису журналу (напр. що саме прибирали).';

-- COMMENT tosho COLUMN finance_expense_monthly_amounts.vendor
COMMENT ON COLUMN tosho.finance_expense_monthly_amounts.vendor IS 'Звідки цей запис: магазин/постачальник (Метро, Сільпо, Новус, МауДау…). Вільний текст із підказками; null = не вказано.';

-- COMMENT tosho COLUMN finance_expense_monthly_amounts.event_label
COMMENT ON COLUMN tosho.finance_expense_monthly_amounts.event_label IS 'Назва події (напр. «Корпоратив Q3»). Записи з однаковими entry_date + event_label — позиції однієї події. null = окремий запис.';

-- TABLE tosho finance_expenses
CREATE TABLE tosho.finance_expenses (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    team_id uuid NOT NULL,
    legal_entity_id uuid,
    account_id uuid,
    category_id uuid,
    supplier_name text,
    amount numeric(14,2) DEFAULT 0 NOT NULL,
    vat_amount numeric(14,2) DEFAULT 0 NOT NULL,
    expense_date date DEFAULT CURRENT_DATE NOT NULL,
    is_recurring boolean DEFAULT false NOT NULL,
    recurrence text,
    notes text,
    file text,
    entered_by uuid,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    currency text DEFAULT 'UAH'::text NOT NULL,
    fx_rate numeric(14,4),
    next_charge_date date,
    vendor_key text,
    logo_url text,
    amount_varies boolean DEFAULT false NOT NULL,
    object_group text,
    reminder_lead_days integer,
    vendor_options text[] DEFAULT '{}'::text[] NOT NULL,
    event_type text,
    archived_at timestamp with time zone,
    billed_next_month boolean DEFAULT false NOT NULL,
    month_uah_overrides jsonb DEFAULT '{}'::jsonb NOT NULL,
    CONSTRAINT finance_expenses_currency_check CHECK ((currency = ANY (ARRAY['UAH'::text, 'USD'::text, 'EUR'::text]))),
    CONSTRAINT finance_expenses_month_uah_overrides_object CHECK ((jsonb_typeof(month_uah_overrides) = 'object'::text)),
    CONSTRAINT finance_expenses_recurrence_check CHECK (((recurrence IS NULL) OR (recurrence = ANY (ARRAY['monthly'::text, 'quarterly'::text, 'semiannual'::text, 'yearly'::text, 'as_needed'::text])))),
    CONSTRAINT finance_expenses_reminder_lead_days_range CHECK (((reminder_lead_days IS NULL) OR ((reminder_lead_days >= 0) AND (reminder_lead_days <= 90))))
);

-- COMMENT tosho COLUMN finance_expenses.recurrence
COMMENT ON COLUMN tosho.finance_expenses.recurrence IS 'Як часто платимо: monthly|quarterly|semiannual|yearly, або as_needed («по потребі») для журнальних витрат, які трапляються нерегулярно — від них не чекають запису щомісяця.';

-- COMMENT tosho COLUMN finance_expenses.currency
COMMENT ON COLUMN tosho.finance_expenses.currency IS 'Валюта суми: UAH | USD | EUR. Гривневий еквівалент рахується за курсом.';

-- COMMENT tosho COLUMN finance_expenses.fx_rate
COMMENT ON COLUMN tosho.finance_expenses.fx_rate IS 'Курс до гривні на момент оплати (факт). Якщо null — беремо поточний курс Мінфіну.';

-- COMMENT tosho COLUMN finance_expenses.next_charge_date
COMMENT ON COLUMN tosho.finance_expenses.next_charge_date IS 'Наступне списання для сталої витрати/підписки — джерело для платіжного календаря.';

-- COMMENT tosho COLUMN finance_expenses.vendor_key
COMMENT ON COLUMN tosho.finance_expenses.vendor_key IS 'Слаг сервісу з subscriptionBrands.ts (dropbox, adobe, supabase…) — для лого.';

-- COMMENT tosho COLUMN finance_expenses.logo_url
COMMENT ON COLUMN tosho.finance_expenses.logo_url IS 'Ручне перевизначення лого, якщо автопідбір по бренду не влучив.';

-- COMMENT tosho COLUMN finance_expenses.amount_varies
COMMENT ON COLUMN tosho.finance_expenses.amount_varies IS 'true = регулярний платіж зі змінною сумою (щомісяця різна). Фактичні суми — у finance_expense_monthly_amounts.';

-- COMMENT tosho COLUMN finance_expenses.object_group
COMMENT ON COLUMN tosho.finance_expenses.object_group IS 'Обʼєкт/адреса (напр. «Богданівська 7») — для візуального групування оренди+комуналки+інтернету одного офісу. Вільний текст.';

-- COMMENT tosho COLUMN finance_expenses.reminder_lead_days
COMMENT ON COLUMN tosho.finance_expenses.reminder_lead_days IS 'Нагадати про платіж за N днів до next_charge_date (null = вимкнено). Нотифікацію шле cron finance-payment-reminders у дзвіночок + Telegram.';

-- COMMENT tosho COLUMN finance_expenses.vendor_options
COMMENT ON COLUMN tosho.finance_expenses.vendor_options IS 'Список постачальників/магазинів для поля «звідки» в записах журналу цієї витрати. Порожній = підказок немає.';

-- COMMENT tosho COLUMN finance_expenses.event_type
COMMENT ON COLUMN tosho.finance_expenses.event_type IS 'Тип події («Корпоратив», «День народження»…). Не null = ця витрата є подією: позиції ведуться журналом, бейдж періодичності не показуємо.';

-- COMMENT tosho COLUMN finance_expenses.archived_at
COMMENT ON COLUMN tosho.finance_expenses.archived_at IS 'Коли витрату здали в архів. Не null = у місяцях ПІСЛЯ цього її немає ні в списку, ні в підсумках; місяці до архівації лишаються як були.';

-- COMMENT tosho COLUMN finance_expenses.billed_next_month
COMMENT ON COLUMN tosho.finance_expenses.billed_next_month IS 'Журнальна витрата, рахунок за яку приходить наступного місяця (комуналка). Її місяць закривається 10-го числа наступного: нагадування й бейдж «не внесено» — з 10-го, а не 25-го й 5-го.';

-- COMMENT tosho COLUMN finance_expenses.month_uah_overrides
COMMENT ON COLUMN tosho.finance_expenses.month_uah_overrides IS 'Фактична сума в гривнях за конкретні місяці: {"2026-10": 41500}. Перекриває суму × курс НБУ лише для цих місяців; решта рахується як завжди.';

-- TABLE tosho finance_invoices
CREATE TABLE tosho.finance_invoices (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    team_id uuid NOT NULL,
    number text,
    legal_entity_id uuid,
    customer_id uuid,
    quote_id uuid,
    issue_date date,
    due_date date,
    amount numeric(14,2) DEFAULT 0 NOT NULL,
    vat_rate numeric(5,2),
    vat_amount numeric(14,2) DEFAULT 0 NOT NULL,
    prepayment_amount numeric(14,2),
    balance_amount numeric(14,2),
    status text DEFAULT 'draft'::text NOT NULL,
    file_pdf text,
    file_xlsx text,
    notes text,
    created_by uuid,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    CONSTRAINT finance_invoices_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'sent'::text, 'partial'::text, 'paid'::text, 'overdue'::text, 'cancelled'::text])))
);

-- TABLE tosho finance_legal_entities
CREATE TABLE tosho.finance_legal_entities (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    team_id uuid NOT NULL,
    name text NOT NULL,
    kind text DEFAULT 'sole_prop'::text NOT NULL,
    vat_payer boolean DEFAULT false NOT NULL,
    tax_group text,
    edrpou text,
    ipn text,
    iban text,
    requisites jsonb DEFAULT '{}'::jsonb NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    vchasno_company_key text,
    CONSTRAINT finance_legal_entities_kind_check CHECK ((kind = ANY (ARRAY['llc'::text, 'sole_prop'::text, 'individual'::text])))
);

-- TABLE tosho finance_order_meta
CREATE TABLE tosho.finance_order_meta (
    quote_id uuid NOT NULL,
    team_id uuid NOT NULL,
    order_type text,
    legal_entity_id uuid,
    intended_account_id uuid,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    CONSTRAINT finance_order_meta_order_type_check CHECK (((order_type IS NULL) OR (order_type = ANY (ARRAY['goods'::text, 'services'::text]))))
);

-- TABLE tosho finance_payments
CREATE TABLE tosho.finance_payments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    team_id uuid NOT NULL,
    account_id uuid,
    quote_id uuid NOT NULL,
    invoice_id uuid,
    amount numeric(14,2) DEFAULT 0 NOT NULL,
    currency text DEFAULT 'UAH'::text NOT NULL,
    fx_rate numeric(18,8),
    uah_equivalent numeric(14,2),
    paid_at date DEFAULT CURRENT_DATE NOT NULL,
    source text DEFAULT 'manual'::text NOT NULL,
    bank_txn_ref text,
    notes text,
    entered_by uuid,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    order_id uuid,
    cancelled_at timestamp with time zone,
    cancelled_by uuid,
    cancel_reason text,
    CONSTRAINT finance_payments_order_amount_positive CHECK (((order_id IS NULL) OR (amount > (0)::numeric))),
    CONSTRAINT finance_payments_source_check CHECK ((source = ANY (ARRAY['manual'::text, 'raiffeisen'::text, 'mono'::text, 'csv'::text])))
);

-- COMMENT tosho COLUMN finance_payments.order_id
COMMENT ON COLUMN tosho.finance_payments.order_id IS 'Замовлення, до якого внесено оплату. Заповнюється й само з quote_id (тригер finance_payments_link_order).';

-- COMMENT tosho COLUMN finance_payments.cancelled_at
COMMENT ON COLUMN tosho.finance_payments.cancelled_at IS 'Платіж скасовано в замовленні: у суму й у доходи Фінансів не йде, але лишається в історії.';

-- TABLE tosho finance_payout_meta
CREATE TABLE tosho.finance_payout_meta (
    team_id uuid NOT NULL,
    user_id uuid NOT NULL,
    period date NOT NULL,
    legal_entity_id uuid,
    account_id uuid,
    status text DEFAULT 'pending'::text NOT NULL,
    paid_at date,
    note text,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    CONSTRAINT finance_payout_meta_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'paid'::text])))
);

-- TABLE tosho finance_taxes
CREATE TABLE tosho.finance_taxes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    team_id uuid NOT NULL,
    legal_entity_id uuid,
    tax_type text NOT NULL,
    period date NOT NULL,
    base_amount numeric(14,2),
    rate numeric(6,3),
    amount numeric(14,2) DEFAULT 0 NOT NULL,
    due_date date,
    status text DEFAULT 'pending'::text NOT NULL,
    paid_at date,
    note text,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    CONSTRAINT finance_taxes_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'paid'::text]))),
    CONSTRAINT finance_taxes_type_check CHECK ((tax_type = ANY (ARRAY['vat'::text, 'single_tax'::text, 'esv'::text, 'military'::text])))
);

-- TABLE tosho instagram_messages
CREATE TABLE tosho.instagram_messages (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    team_id uuid NOT NULL,
    request_id uuid NOT NULL,
    direction text NOT NULL,
    source text NOT NULL,
    body text DEFAULT ''::text NOT NULL,
    attachments jsonb DEFAULT '[]'::jsonb NOT NULL,
    external_id text,
    client_message_id uuid,
    sender_user_id uuid,
    send_status text DEFAULT 'sent'::text NOT NULL,
    send_error text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT instagram_messages_direction_check CHECK ((direction = ANY (ARRAY['in'::text, 'out'::text]))),
    CONSTRAINT instagram_messages_send_status_check CHECK ((send_status = ANY (ARRAY['pending'::text, 'sent'::text, 'failed'::text]))),
    CONSTRAINT instagram_messages_source_check CHECK ((source = ANY (ARRAY['client'::text, 'crm'::text, 'ig_app'::text, 'auto_reply'::text])))
);

-- TABLE tosho instagram_request_events
CREATE TABLE tosho.instagram_request_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    team_id uuid NOT NULL,
    request_id uuid NOT NULL,
    kind text NOT NULL,
    from_user_id uuid,
    to_user_id uuid,
    actor_user_id uuid,
    note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

-- TABLE tosho instagram_requests
CREATE TABLE tosho.instagram_requests (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    team_id uuid NOT NULL,
    external_user_id text NOT NULL,
    handle text,
    display_name text,
    avatar_url text,
    kind text DEFAULT 'ad'::text NOT NULL,
    status text DEFAULT 'new'::text NOT NULL,
    assigned_user_id uuid,
    assigned_at timestamp with time zone,
    reminder_due_at timestamp with time zone,
    handover_due_at timestamp with time zone,
    reminded_at timestamp with time zone,
    assignee_notified_at timestamp with time zone,
    unassigned_alerted_at timestamp with time zone,
    round integer DEFAULT 1 NOT NULL,
    round_user_ids uuid[] DEFAULT '{}'::uuid[] NOT NULL,
    is_overdue boolean DEFAULT false NOT NULL,
    first_response_at timestamp with time zone,
    first_response_minutes integer,
    first_response_by uuid,
    close_reason text,
    closed_at timestamp with time zone,
    closed_by uuid,
    lead_id uuid,
    customer_id uuid,
    party_name text,
    company_name text,
    contact text,
    ad_id text,
    ad_title text,
    last_client_message_at timestamp with time zone,
    last_message_at timestamp with time zone DEFAULT now() NOT NULL,
    last_message_preview text,
    last_message_direction text,
    last_message_sender_id uuid,
    awaiting_reply boolean DEFAULT false NOT NULL,
    auto_replied_at timestamp with time zone,
    is_test boolean DEFAULT false NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    channel text DEFAULT 'instagram'::text NOT NULL,
    email text,
    CONSTRAINT instagram_requests_channel_check CHECK ((channel = ANY (ARRAY['instagram'::text, 'website'::text]))),
    CONSTRAINT instagram_requests_close_reason_check CHECK ((close_reason = ANY (ARRAY['not_client'::text, 'cannot_do'::text, 'changed_mind'::text]))),
    CONSTRAINT instagram_requests_kind_check CHECK ((kind = ANY (ARRAY['ad'::text, 'other'::text]))),
    CONSTRAINT instagram_requests_last_message_direction_check CHECK ((last_message_direction = ANY (ARRAY['in'::text, 'out'::text]))),
    CONSTRAINT instagram_requests_status_check CHECK ((status = ANY (ARRAY['new'::text, 'in_progress'::text, 'lead'::text, 'closed'::text])))
);

-- TABLE tosho instagram_settings
CREATE TABLE tosho.instagram_settings (
    team_id uuid NOT NULL,
    reminder_minutes integer DEFAULT 15 NOT NULL,
    handover_minutes integer DEFAULT 30 NOT NULL,
    work_start_hour integer DEFAULT 9 NOT NULL,
    work_end_hour integer DEFAULT 18 NOT NULL,
    auto_reply_text text DEFAULT 'Дякуємо, що написали! Менеджер відповість у робочий час, з 9:00 до 18:00.'::text NOT NULL,
    other_reviewer_user_id uuid,
    round_excluded_user_ids uuid[] DEFAULT '{}'::uuid[] NOT NULL,
    round_cursor_user_id uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by uuid,
    website_alerted_at timestamp with time zone,
    CONSTRAINT instagram_settings_check CHECK ((reminder_minutes < handover_minutes)),
    CONSTRAINT instagram_settings_check1 CHECK ((work_start_hour < work_end_hour)),
    CONSTRAINT instagram_settings_handover_minutes_check CHECK (((handover_minutes >= 2) AND (handover_minutes <= 480))),
    CONSTRAINT instagram_settings_reminder_minutes_check CHECK (((reminder_minutes >= 1) AND (reminder_minutes <= 480))),
    CONSTRAINT instagram_settings_work_end_hour_check CHECK (((work_end_hour >= 1) AND (work_end_hour <= 24))),
    CONSTRAINT instagram_settings_work_start_hour_check CHECK (((work_start_hour >= 0) AND (work_start_hour <= 23)))
);

-- TABLE tosho leads
CREATE TABLE tosho.leads (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    team_id uuid NOT NULL,
    company_name text NOT NULL,
    legal_name text,
    first_name text NOT NULL,
    last_name text,
    email text,
    phone_numbers text[] DEFAULT '{}'::text[] NOT NULL,
    source text NOT NULL,
    website text,
    manager text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    logo_url text,
    iban text,
    signatory_name text,
    signatory_position text,
    reminder_at timestamp with time zone,
    reminder_comment text,
    event_name text,
    event_at date,
    event_comment text,
    notes text,
    manager_user_id uuid,
    ownership_type text,
    tax_id text,
    legal_address text,
    payment_type text,
    delivery_points jsonb DEFAULT '[]'::jsonb NOT NULL,
    dropbox_client_path text,
    dropbox_brand_path text,
    dropbox_shared_url text,
    dropbox_brand_shared_url text,
    telegram text,
    referred_by text,
    CONSTRAINT leads_payment_type_check CHECK (((payment_type IS NULL) OR (payment_type = ANY (ARRAY['invoice'::text, 'cash'::text]))))
);

-- COMMENT tosho COLUMN leads.dropbox_client_path
COMMENT ON COLUMN tosho.leads.dropbox_client_path IS 'Шлях до теки ліда в Dropbox. ДЖЕРЕЛО ПРАВДИ: теку шукаємо за ним, а не будуємо з назви — інакше перейменування ліда створює другу теку.';

-- COMMENT tosho COLUMN leads.dropbox_brand_shared_url
COMMENT ON COLUMN tosho.leads.dropbox_brand_shared_url IS 'Shared-посилання на теку «Бренд» ліда — матеріали від нього.';

-- COMMENT tosho COLUMN leads.telegram
COMMENT ON COLUMN tosho.leads.telegram IS 'Telegram-нік ліда без «@». Разом із phone_numbers дає правило «телефон або Telegram» (REQ-298).';

-- TABLE tosho marketing_visuals
CREATE TABLE tosho.marketing_visuals (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    team_id uuid NOT NULL,
    design_task_id uuid NOT NULL,
    output_file_id uuid NOT NULL,
    status text DEFAULT 'new'::text NOT NULL,
    tags jsonb DEFAULT '[]'::jsonb NOT NULL,
    checklist jsonb DEFAULT '[]'::jsonb NOT NULL,
    notes text,
    is_favorite boolean DEFAULT false NOT NULL,
    is_hidden boolean DEFAULT false NOT NULL,
    updated_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT marketing_visuals_status_check CHECK ((status = ANY (ARRAY['new'::text, 'in_progress'::text, 'review'::text, 'ready'::text, 'shot'::text])))
);

-- TABLE tosho member_seen_modules
CREATE TABLE tosho.member_seen_modules (
    workspace_id uuid NOT NULL,
    user_id uuid NOT NULL,
    module_key text NOT NULL,
    seen_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- TABLE tosho memberships
CREATE TABLE tosho.memberships (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_id uuid NOT NULL,
    user_id uuid NOT NULL,
    role tosho.workspace_role DEFAULT 'member'::tosho.workspace_role NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    created_by uuid DEFAULT auth.uid() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    job_role tosho.crm_job_role
);

-- TABLE tosho user_profiles
CREATE TABLE tosho.user_profiles (
    user_id uuid NOT NULL,
    email text,
    full_name text,
    created_at timestamp with time zone DEFAULT now()
);

-- VIEW tosho memberships_view
CREATE VIEW tosho.memberships_view AS
 SELECT m.id,
    m.workspace_id,
    m.user_id,
    m.role AS access_role,
    m.job_role,
    m.created_at,
    p.email,
    p.full_name
   FROM (tosho.memberships m
     LEFT JOIN tosho.user_profiles p ON ((p.user_id = m.user_id)))
  WHERE (NOT ((auth.uid() IS NOT NULL) AND (m.user_id = auth.uid()) AND tosho.is_user_blocked(m.user_id)));

-- TABLE tosho method_directory
CREATE TABLE tosho.method_directory (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    team_id uuid NOT NULL,
    name text NOT NULL,
    normalized_name text GENERATED ALWAYS AS (tosho.normalize_method_name(name)) STORED,
    active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT method_directory_name_not_blank CHECK ((btrim(name) <> ''::text))
);

-- COMMENT tosho TABLE method_directory
COMMENT ON TABLE tosho.method_directory IS 'Довідник методів нанесення на всю компанію. catalog_methods посилається сюди; назва живе тут, у catalog_methods.name лежить її дзеркало.';

-- TABLE tosho name_declensions
CREATE TABLE tosho.name_declensions (
    source text NOT NULL,
    target_case text DEFAULT 'genitive'::text NOT NULL,
    result text NOT NULL,
    model text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

-- TABLE tosho notification_deliveries
CREATE TABLE tosho.notification_deliveries (
    id bigint NOT NULL,
    notification_id uuid NOT NULL,
    user_id uuid NOT NULL,
    channel text NOT NULL,
    status text NOT NULL,
    reason text,
    category text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT notification_deliveries_channel_check CHECK ((channel = ANY (ARRAY['push'::text, 'telegram'::text]))),
    CONSTRAINT notification_deliveries_status_check CHECK ((status = ANY (ARRAY['sent'::text, 'failed'::text, 'skipped'::text])))
);

-- COMMENT tosho TABLE notification_deliveries
COMMENT ON TABLE tosho.notification_deliveries IS 'Хто, яким каналом і з яким результатом отримав сповіщення. Службовий журнал, лише service_role. Чистити разом з activity_log.';

-- SEQUENCE tosho notification_deliveries_id_seq
ALTER TABLE tosho.notification_deliveries ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME tosho.notification_deliveries_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

-- TABLE tosho nova_poshta_settings
CREATE TABLE tosho.nova_poshta_settings (
    team_id uuid NOT NULL,
    sender_ref text,
    sender_name text,
    sender_contact_ref text,
    sender_contact_name text,
    sender_phone text,
    sender_city_ref text,
    sender_city_name text,
    sender_warehouse_ref text,
    sender_warehouse_name text,
    default_payer text DEFAULT 'Recipient'::text NOT NULL,
    default_payment_method text DEFAULT 'Cash'::text NOT NULL,
    default_cargo_type text DEFAULT 'Parcel'::text NOT NULL,
    default_service_type text DEFAULT 'WarehouseWarehouse'::text NOT NULL,
    default_weight numeric,
    default_seats integer DEFAULT 1 NOT NULL,
    default_description text,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    box_sizes jsonb DEFAULT '[]'::jsonb NOT NULL
);

-- TABLE tosho order_approvals
CREATE TABLE tosho.order_approvals (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    team_id uuid NOT NULL,
    order_id uuid NOT NULL,
    kind text NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    document_stamp text,
    request_note text,
    requested_by uuid,
    requested_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    decided_by uuid,
    decided_at timestamp with time zone,
    decision_note text,
    CONSTRAINT order_approvals_kind_check CHECK ((kind = ANY (ARRAY['contract'::text, 'specification'::text, 'launch'::text]))),
    CONSTRAINT order_approvals_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'returned'::text, 'withdrawn'::text])))
);

-- COMMENT tosho TABLE order_approvals
COMMENT ON TABLE tosho.order_approvals IS 'Запити погодження на замовленні: договір і СП (бухгалтер або СЕО), виняток для запуску (СЕО або головний бухгалтер). REQ-322 p6/p8.';

-- TABLE tosho order_document_dispatches
CREATE TABLE tosho.order_document_dispatches (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    team_id uuid NOT NULL,
    order_id uuid NOT NULL,
    document text NOT NULL,
    event text NOT NULL,
    channel text,
    document_stamp text,
    note text,
    created_by uuid,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    CONSTRAINT order_document_dispatches_channel_check CHECK (((channel IS NULL) OR (channel = ANY (ARRAY['email'::text, 'telegram'::text, 'viber'::text, 'whatsapp'::text, 'other'::text, 'vchasno'::text])))),
    CONSTRAINT order_document_dispatches_document_check CHECK ((document = ANY (ARRAY['contract'::text, 'specification'::text, 'invoice'::text]))),
    CONSTRAINT order_document_dispatches_event_check CHECK ((event = ANY (ARRAY['sent'::text, 'reminded'::text, 'customer_returned'::text]))),
    CONSTRAINT order_document_dispatches_note_check CHECK (((note IS NULL) OR (char_length(note) <= 2000)))
);

-- COMMENT tosho TABLE order_document_dispatches
COMMENT ON TABLE tosho.order_document_dispatches IS 'Надсилання договору, СП і рахунку замовнику: надіслано / нагадали / повернув з правками, з каналом і відбитком документа. REQ-343.';

-- TABLE tosho order_items
CREATE TABLE tosho.order_items (
    id uuid NOT NULL,
    team_id uuid NOT NULL,
    order_id uuid NOT NULL,
    quote_item_id uuid,
    "position" integer,
    name text NOT NULL,
    qty numeric DEFAULT 0 NOT NULL,
    unit text,
    unit_price numeric DEFAULT 0 NOT NULL,
    line_total numeric DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    description text,
    methods jsonb,
    catalog_model_id uuid,
    image_url text,
    thumb_url text,
    item_kind text DEFAULT 'goods'::text NOT NULL,
    spec_text text,
    document_name text,
    metadata jsonb,
    CONSTRAINT order_items_item_kind_check CHECK ((item_kind = ANY (ARRAY['goods'::text, 'service'::text])))
);

-- COMMENT tosho COLUMN order_items.spec_text
COMMENT ON COLUMN tosho.order_items.spec_text IS 'Текст позиції в СП, поправлений менеджером. null — типовий текст, який збирає CRM.';

-- COMMENT tosho COLUMN order_items.document_name
COMMENT ON COLUMN tosho.order_items.document_name IS 'Назва позиції в рахунку, СП, ВН і акті (номенклатура BAS). NULL — назва позиції.';

-- COMMENT tosho COLUMN order_items.metadata
COMMENT ON COLUMN tosho.order_items.metadata IS 'Походження товару позиції без моделі каталогу: sku, color, sourceUrl, supplierUrl, avantprintUrl, supplierProductId, variantId, kindId, kindName, typeName. Закупівельної ціни тут немає навмисно.';

-- TABLE tosho order_purchases
CREATE TABLE tosho.order_purchases (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    team_id uuid NOT NULL,
    order_id uuid NOT NULL,
    order_item_id uuid,
    description text NOT NULL,
    supplier_name text NOT NULL,
    supplier_invoice_number text,
    supplier_invoice_date date NOT NULL,
    qty numeric,
    unit text,
    amount numeric(14,2) NOT NULL,
    vat_mode text DEFAULT 'with_vat'::text NOT NULL,
    cost_with_vat numeric(14,2) GENERATED ALWAYS AS (
CASE
    WHEN (vat_mode = 'no_vat'::text) THEN round((amount * 1.2), 2)
    ELSE amount
END) STORED,
    received_on date,
    received_qty numeric,
    received_doc_kind text,
    received_doc_number text,
    received_by uuid,
    received_at timestamp with time zone,
    expense_id uuid,
    paid_on date,
    paid_amount numeric(14,2),
    created_by uuid,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    CONSTRAINT order_purchases_amount_check CHECK ((amount >= (0)::numeric)),
    CONSTRAINT order_purchases_description_len CHECK (((char_length(btrim(description)) >= 1) AND (char_length(btrim(description)) <= 300))),
    CONSTRAINT order_purchases_received_doc_kind_check CHECK ((received_doc_kind = ANY (ARRAY['waybill'::text, 'act'::text]))),
    CONSTRAINT order_purchases_supplier_len CHECK (((char_length(btrim(supplier_name)) >= 1) AND (char_length(btrim(supplier_name)) <= 200))),
    CONSTRAINT order_purchases_vat_mode_check CHECK ((vat_mode = ANY (ARRAY['with_vat'::text, 'no_vat'::text])))
);

-- COMMENT tosho TABLE order_purchases
COMMENT ON TABLE tosho.order_purchases IS 'Рахунки постачальників і підрядників під замовлення. Запис лише через RPC (order-purchases.sql).';

-- COMMENT tosho COLUMN order_purchases.cost_with_vat
COMMENT ON COLUMN tosho.order_purchases.cost_with_vat IS 'Собівартість з ПДВ: with_vat = amount, no_vat (ФОП) = round(amount × 1,2, 2).';

-- COMMENT tosho COLUMN order_purchases.expense_id
COMMENT ON COLUMN tosho.order_purchases.expense_id IS 'Витрата у Фінансах, створена оплатою рядка. Порожньо = «рахунок є», не оплачено.';

-- COMMENT tosho COLUMN order_purchases.paid_amount
COMMENT ON COLUMN tosho.order_purchases.paid_amount IS 'Фактично сплачено (сума витрати, для ФОП без × 1,2). Може відрізнятися від amount — вкладка показує різницю; маржа рахується з cost_with_vat.';

-- TABLE tosho payroll_entries
CREATE TABLE tosho.payroll_entries (
    workspace_id uuid NOT NULL,
    user_id uuid NOT NULL,
    period date NOT NULL,
    base_amount numeric(12,2) DEFAULT 0 NOT NULL,
    bonus_amount numeric(12,2) DEFAULT 0 NOT NULL,
    deduction_amount numeric(12,2) DEFAULT 0 NOT NULL,
    note text,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_by uuid,
    advance_amount numeric(12,2) DEFAULT 0 NOT NULL,
    advance_date date,
    penalty_amount numeric(12,2) DEFAULT 0 NOT NULL,
    personal_order_amount numeric(12,2) DEFAULT 0 NOT NULL,
    official_advance_amount numeric(12,2) DEFAULT 0 NOT NULL,
    official_advance_date date,
    official_tax_amount numeric(12,2) DEFAULT 0 NOT NULL,
    total_amount numeric(12,2) GENERATED ALWAYS AS (((((((base_amount + bonus_amount) - deduction_amount) - official_advance_amount) - penalty_amount) - personal_order_amount) - advance_amount)) STORED,
    earned_amount numeric(12,2) GENERATED ALWAYS AS (((base_amount + bonus_amount) - penalty_amount)) STORED,
    CONSTRAINT payroll_entries_advance_date_needs_amount CHECK (((advance_date IS NULL) OR (advance_amount > (0)::numeric))),
    CONSTRAINT payroll_entries_official_advance_date_needs_amount CHECK (((official_advance_date IS NULL) OR (official_advance_amount > (0)::numeric))),
    CONSTRAINT payroll_entries_official_split_not_negative CHECK (((personal_order_amount >= (0)::numeric) AND (official_advance_amount >= (0)::numeric) AND (official_tax_amount >= (0)::numeric))),
    CONSTRAINT payroll_entries_penalty_not_negative CHECK ((penalty_amount >= (0)::numeric)),
    CONSTRAINT payroll_entries_period_month_check CHECK ((period = (date_trunc('month'::text, (period)::timestamp with time zone))::date))
);

-- COMMENT tosho COLUMN payroll_entries.advance_amount
COMMENT ON COLUMN tosho.payroll_entries.advance_amount IS 'Аванс, виданий за цей місяць. Зменшує total_amount — у ньому лишається залишок.';

-- COMMENT tosho COLUMN payroll_entries.advance_date
COMMENT ON COLUMN tosho.payroll_entries.advance_date IS 'Дата видачі авансу. Має сенс лише разом із advance_amount > 0.';

-- COMMENT tosho COLUMN payroll_entries.penalty_amount
COMMENT ON COLUMN tosho.payroll_entries.penalty_amount IS 'Штраф за місяць. Зменшує total_amount. Окремий від deduction_amount («Офіційна ЗП»).';

-- COMMENT tosho COLUMN payroll_entries.personal_order_amount
COMMENT ON COLUMN tosho.payroll_entries.personal_order_amount IS 'Особисте замовлення співробітника з нашого сайту за місяць. Зменшує total_amount.';

-- COMMENT tosho COLUMN payroll_entries.official_advance_amount
COMMENT ON COLUMN tosho.payroll_entries.official_advance_amount IS 'Офіційний аванс (АЗП) — частина офіційної ЗП, що приходить через банк у першій половині місяця. Зменшує total_amount так само, як deduction_amount («Офіційна ЗП»).';

-- COMMENT tosho COLUMN payroll_entries.official_advance_date
COMMENT ON COLUMN tosho.payroll_entries.official_advance_date IS 'Дата офіційного авансу. Має сенс лише разом із official_advance_amount > 0.';

-- COMMENT tosho COLUMN payroll_entries.official_tax_amount
COMMENT ON COLUMN tosho.payroll_entries.official_tax_amount IS 'Офіційні податки з офіційної частини ЗП. Лише облік для повної вартості зарплатного проєкту — у total_amount НЕ входять.';

-- COMMENT tosho COLUMN payroll_entries.total_amount
COMMENT ON COLUMN tosho.payroll_entries.total_amount IS 'До виплати на руки: ставка + бонус − офіційна ЗП − офіційний аванс (АЗП) − штраф − особисте замовлення − аванс готівкою. Офіційні податки сюди не входять.';

-- COMMENT tosho COLUMN payroll_entries.earned_amount
COMMENT ON COLUMN tosho.payroll_entries.earned_amount IS 'Загальна ЗП за місяць — скільки людина заробила: ставка + бонус − штраф. Спосіб виплати (офіційно/готівкою) і особисті замовлення на неї не впливають.';

-- TABLE tosho product_update_reads
CREATE TABLE tosho.product_update_reads (
    update_id uuid NOT NULL,
    user_id uuid NOT NULL,
    seen_at timestamp with time zone DEFAULT now() NOT NULL,
    source text DEFAULT 'feed'::text NOT NULL
);

-- TABLE tosho product_updates
CREATE TABLE tosho.product_updates (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    published_at timestamp with time zone DEFAULT now() NOT NULL,
    title text NOT NULL,
    body text NOT NULL,
    importance text DEFAULT 'minor'::text NOT NULL,
    module_key text,
    feature_key text,
    cta_label text,
    cta_href text,
    created_by uuid,
    telegram_broadcast_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT product_updates_importance_check CHECK ((importance = ANY (ARRAY['major'::text, 'minor'::text])))
);

-- TABLE tosho quote_attachments
CREATE TABLE tosho.quote_attachments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    team_id uuid NOT NULL,
    quote_id uuid NOT NULL,
    file_name text NOT NULL,
    mime_type text,
    file_size bigint,
    storage_bucket text DEFAULT 'attachments'::text NOT NULL,
    storage_path text NOT NULL,
    uploaded_by uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    audience text DEFAULT 'design'::text NOT NULL,
    quote_item_id uuid,
    CONSTRAINT quote_attachments_audience_check CHECK ((audience = ANY (ARRAY['project'::text, 'design'::text])))
);

-- COMMENT tosho COLUMN quote_attachments.audience
COMMENT ON COLUMN tosho.quote_attachments.audience IS 'Кому адресований файл: project — матеріали замовника для проєктного менеджера, design — матеріали для дизайнера (вмикають has_files і видимі в дизайн-задачі). Дефолт design зумисне: він зберігає дотеперішню поведінку для шляхів коду, які ще не передають значення явно.';

-- COMMENT tosho COLUMN quote_attachments.quote_item_id
COMMENT ON COLUMN tosho.quote_attachments.quote_item_id IS 'Позиція прорахунку, до якої належить файл. NULL — файл усього прорахунку (REQ-246).';

-- TABLE tosho quote_comments
CREATE TABLE tosho.quote_comments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    team_id uuid NOT NULL,
    quote_id uuid,
    comment_type tosho.quote_comment_type DEFAULT 'internal'::tosho.quote_comment_type NOT NULL,
    body text NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    thread_key text NOT NULL,
    kind text DEFAULT 'message'::text NOT NULL,
    visibility text DEFAULT 'team'::text NOT NULL,
    source text DEFAULT 'crm'::text NOT NULL,
    is_pinned boolean DEFAULT false NOT NULL,
    thread_meta jsonb DEFAULT '{}'::jsonb NOT NULL,
    reply_to uuid,
    deleted_at timestamp with time zone,
    CONSTRAINT quote_comments_kind_check CHECK ((kind = ANY (ARRAY['message'::text, 'event'::text]))),
    CONSTRAINT quote_comments_source_check CHECK ((source = ANY (ARRAY['crm'::text, 'telegram'::text]))),
    CONSTRAINT quote_comments_visibility_check CHECK ((visibility = ANY (ARRAY['team'::text, 'finance'::text])))
);

-- TABLE tosho quote_counters
CREATE TABLE tosho.quote_counters (
    team_id uuid NOT NULL,
    counter integer DEFAULT 0 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

-- TABLE tosho quote_item_runs
CREATE TABLE tosho.quote_item_runs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    quote_id uuid NOT NULL,
    quote_item_id uuid,
    quantity numeric NOT NULL,
    unit_price_model numeric DEFAULT 0,
    unit_price_print numeric DEFAULT 0,
    logistics_cost numeric DEFAULT 0,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    desired_manager_income numeric DEFAULT 0,
    manager_rate numeric DEFAULT 10,
    fixed_cost_rate numeric DEFAULT 30,
    vat_rate numeric DEFAULT 20,
    is_approved boolean DEFAULT false NOT NULL,
    markup_rate numeric DEFAULT 40 NOT NULL,
    unit_price_model_vat text,
    CONSTRAINT quote_item_runs_unit_price_model_vat_check CHECK ((unit_price_model_vat = ANY (ARRAY['incl'::text, 'excl'::text])))
);

-- COMMENT tosho COLUMN quote_item_runs.is_approved
COMMENT ON COLUMN tosho.quote_item_runs.is_approved IS 'Тираж, який погодив клієнт. Саме з нього беруться ціна й кількість у замовлення. false у всіх = вибір не зроблено.';

-- COMMENT tosho COLUMN quote_item_runs.markup_rate
COMMENT ON COLUMN tosho.quote_item_runs.markup_rate IS 'Накрутка на собівартість у відсотках (REQ-149). Ціна = собівартість × (1 + markup_rate/100). Постійні витрати й ПДВ — усередині накрутки. Дно 20 %: нижче потрібне погодження СЕО або головного бухгалтера.';

-- COMMENT tosho COLUMN quote_item_runs.unit_price_model_vat
COMMENT ON COLUMN tosho.quote_item_runs.unit_price_model_vat IS 'Чи включає unit_price_model ПДВ: incl — з ПДВ, excl — без ПДВ, null — не обрано. Лише позначка сенсу суми: у розрахунок ціни НЕ входить (REQ-232).';

-- TABLE tosho quote_items
CREATE TABLE tosho.quote_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    team_id uuid NOT NULL,
    quote_id uuid NOT NULL,
    "position" integer DEFAULT 1 NOT NULL,
    name text NOT NULL,
    description text,
    qty numeric(12,3) DEFAULT 1 NOT NULL,
    unit text,
    unit_price numeric(12,2) DEFAULT 0 NOT NULL,
    line_total numeric(12,2) DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    methods jsonb,
    attachment jsonb,
    print_position_id uuid,
    print_width_mm numeric,
    print_height_mm numeric,
    catalog_type_id uuid,
    catalog_kind_id uuid,
    catalog_model_id uuid,
    metadata jsonb,
    catalog_variant_id uuid,
    is_approved boolean,
    approved_at timestamp with time zone,
    approved_by uuid
);

-- COMMENT tosho COLUMN quote_items.catalog_variant_id
COMMENT ON COLUMN tosho.quote_items.catalog_variant_id IS 'Який саме колір продали (REQ-250#p1). null — товар без каталогу або колір не вибрали.';

-- COMMENT tosho COLUMN quote_items.is_approved
COMMENT ON COLUMN tosho.quote_items.is_approved IS 'Чи взяв клієнт цю позицію. null = не питали (входить у підсумок), true = взяв, false = не взяв (у підсумок і в замовлення НЕ входить).';

-- COMMENT tosho COLUMN quote_items.approved_at
COMMENT ON COLUMN tosho.quote_items.approved_at IS 'Коли менеджер зафіксував вибір клієнта по цій позиції.';

-- COMMENT tosho COLUMN quote_items.approved_by
COMMENT ON COLUMN tosho.quote_items.approved_by IS 'Хто зафіксував вибір клієнта по цій позиції (auth.users.id).';

-- TABLE tosho quote_run_income_changes
CREATE TABLE tosho.quote_run_income_changes (
    id bigint NOT NULL,
    team_id uuid NOT NULL,
    quote_id uuid NOT NULL,
    run_id uuid NOT NULL,
    old_income numeric(14,2),
    new_income numeric(14,2) NOT NULL,
    changed_by uuid,
    changed_at timestamp with time zone DEFAULT now() NOT NULL
);

-- COMMENT tosho TABLE quote_run_income_changes
COMMENT ON TABLE tosho.quote_run_income_changes IS 'Хто і коли міняв бажаний заробіток у тиражі. Пише лише тригер; правки однієї сесії схлопуються в один запис.';

-- SEQUENCE tosho quote_run_income_changes_id_seq
ALTER TABLE tosho.quote_run_income_changes ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME tosho.quote_run_income_changes_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

-- TABLE tosho quote_run_markup_approvals
CREATE TABLE tosho.quote_run_markup_approvals (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    team_id uuid NOT NULL,
    quote_id uuid NOT NULL,
    run_id uuid NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    markup_rate numeric NOT NULL,
    cost_total numeric NOT NULL,
    request_note text,
    requested_by uuid,
    requested_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    decided_by uuid,
    decided_at timestamp with time zone,
    decision_note text,
    CONSTRAINT quote_run_markup_approvals_status_chk CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text, 'withdrawn'::text])))
);

-- COMMENT tosho TABLE quote_run_markup_approvals
COMMENT ON TABLE tosho.quote_run_markup_approvals IS 'Запити на погодження накрутки нижче дна 20 % (REQ-149). Один рядок = один запит на конкретний тираж і конкретне число. Дійсність рішення похідна: див. src/lib/quoteMarkupApproval.ts.';

-- TABLE tosho quote_set_items
CREATE TABLE tosho.quote_set_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    team_id uuid NOT NULL,
    quote_set_id uuid NOT NULL,
    quote_id uuid NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

-- TABLE tosho quote_sets
CREATE TABLE tosho.quote_sets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    team_id uuid NOT NULL,
    customer_id uuid,
    name text NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    kind text DEFAULT 'set'::text NOT NULL,
    customer_name text,
    CONSTRAINT quote_sets_kind_check CHECK ((kind = ANY (ARRAY['set'::text, 'kp'::text])))
);

-- TABLE tosho quote_status_history
CREATE TABLE tosho.quote_status_history (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    team_id uuid NOT NULL,
    quote_id uuid NOT NULL,
    from_status tosho.quote_status,
    to_status tosho.quote_status NOT NULL,
    changed_by uuid,
    note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

-- TABLE tosho quotes
CREATE TABLE tosho.quotes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    team_id uuid NOT NULL,
    customer_id uuid,
    number text NOT NULL,
    status tosho.quote_status DEFAULT 'estimating'::tosho.quote_status NOT NULL,
    title text,
    comment text,
    currency text DEFAULT 'UAH'::text NOT NULL,
    subtotal numeric(12,2) DEFAULT 0 NOT NULL,
    discount numeric(12,2) DEFAULT 0 NOT NULL,
    tax numeric(12,2) DEFAULT 0 NOT NULL,
    total numeric(12,2) DEFAULT 0 NOT NULL,
    created_by uuid NOT NULL,
    assigned_to uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    sent_at timestamp with time zone,
    decided_at timestamp with time zone,
    decided_reason text,
    quote_type text,
    print_type text,
    deadline_at timestamp with time zone,
    deadline_note text,
    delivery_type text,
    design_brief text,
    delivery_details jsonb,
    customer_name text,
    customer_logo_url text,
    deadline_reminder_offset_minutes integer,
    deadline_reminder_comment text,
    customer_deadline_at timestamp with time zone,
    design_deadline_at timestamp with time zone,
    notes text,
    deal_type text DEFAULT 'standard'::text NOT NULL,
    status_changed_at timestamp with time zone,
    CONSTRAINT quotes_deal_type_check CHECK ((deal_type = ANY (ARRAY['tender'::text, 'standard'::text, 'design'::text, 'custom'::text])))
);

-- COMMENT tosho COLUMN quotes.customer_deadline_at
COMMENT ON COLUMN tosho.quotes.customer_deadline_at IS 'Дедлайн замовника: готовність до відвантаження.';

-- COMMENT tosho COLUMN quotes.design_deadline_at
COMMENT ON COLUMN tosho.quotes.design_deadline_at IS 'Внутрішній дедлайн дизайну: погодити макет / візуал.';

-- COMMENT tosho COLUMN quotes.notes
COMMENT ON COLUMN tosho.quotes.notes IS 'Free-text addendum / notes ("Доповнення") shown on the quote details page.';

-- COMMENT tosho COLUMN quotes.deal_type
COMMENT ON COLUMN tosho.quotes.deal_type IS 'Тип угоди: tender / standard / design / custom. Визначає підставлену накрутку й дно, нижче якого потрібне погодження СЕО або головного бухгалтера (REQ-182). Не плутати з quote_type — той про категорію товару.';

-- TABLE tosho releases
CREATE TABLE tosho.releases (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    released_at timestamp with time zone DEFAULT now() NOT NULL,
    commit_ref text NOT NULL,
    title text,
    changes jsonb DEFAULT '[]'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

-- TABLE tosho role_module_defaults
CREATE TABLE tosho.role_module_defaults (
    workspace_id uuid NOT NULL,
    job_role text NOT NULL,
    module_key text NOT NULL,
    enabled boolean NOT NULL,
    updated_by uuid,
    updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- TABLE tosho runtime_errors
CREATE TABLE tosho.runtime_errors (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    team_id uuid NOT NULL,
    user_id uuid,
    actor_name text,
    source text NOT NULL,
    title text,
    href text,
    metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- TABLE tosho sample_stock_movements
CREATE TABLE tosho.sample_stock_movements (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    team_id uuid NOT NULL,
    item_id uuid NOT NULL,
    movement_type text NOT NULL,
    quantity integer NOT NULL,
    previous_quantity_on_hand integer NOT NULL,
    next_quantity_on_hand integer NOT NULL,
    previous_reserved_quantity integer NOT NULL,
    next_reserved_quantity integer NOT NULL,
    comment text,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT sample_stock_movements_quantity_check CHECK ((quantity > 0)),
    CONSTRAINT sample_stock_movements_type_check CHECK ((movement_type = ANY (ARRAY['incoming'::text, 'outgoing'::text, 'reserve'::text, 'release'::text, 'adjustment'::text])))
);

-- TABLE tosho saved_list_views
CREATE TABLE tosho.saved_list_views (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid DEFAULT auth.uid() NOT NULL,
    page text NOT NULL,
    name text NOT NULL,
    state jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    CONSTRAINT saved_list_views_name_check CHECK (((char_length(name) >= 1) AND (char_length(name) <= 40))),
    CONSTRAINT saved_list_views_page_check CHECK ((page = 'quotes'::text)),
    CONSTRAINT saved_list_views_state_check CHECK ((pg_column_size(state) <= 16384))
);

-- TABLE tosho schema_migrations
CREATE TABLE tosho.schema_migrations (
    id bigint NOT NULL,
    name text NOT NULL,
    sha256 text NOT NULL,
    applied_at timestamp with time zone DEFAULT now() NOT NULL,
    applied_by text,
    note text
);

-- SEQUENCE tosho schema_migrations_id_seq
ALTER TABLE tosho.schema_migrations ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME tosho.schema_migrations_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

-- TABLE tosho site_listing_announcements
CREATE TABLE tosho.site_listing_announcements (
    supplier_slug text NOT NULL,
    model_name text NOT NULL,
    articles text[] NOT NULL,
    takeable boolean NOT NULL,
    announced_at timestamp with time zone DEFAULT now() NOT NULL
);

-- TABLE tosho site_listing_batches
CREATE TABLE tosho.site_listing_batches (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    team_id uuid NOT NULL,
    file_path text NOT NULL,
    item_count integer DEFAULT 0 NOT NULL,
    created_by uuid DEFAULT auth.uid(),
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

-- TABLE tosho site_listing_settings
CREATE TABLE tosho.site_listing_settings (
    team_id uuid NOT NULL,
    notify_user_ids uuid[] DEFAULT '{}'::uuid[] NOT NULL,
    updated_by uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT site_listing_settings_notify_size CHECK ((cardinality(notify_user_ids) <= 50))
);

-- TABLE tosho stack_versions
CREATE TABLE tosho.stack_versions (
    name text NOT NULL,
    latest_version text,
    latest_seen_at timestamp with time zone,
    advisories jsonb DEFAULT '[]'::jsonb NOT NULL,
    checked_at timestamp with time zone DEFAULT now() NOT NULL,
    advisories_version text,
    latest_published_at timestamp with time zone
);

-- COMMENT tosho TABLE stack_versions
COMMENT ON TABLE tosho.stack_versions IS 'Відповідь npm про кожну залежність: остання версія і дірки безпеки. Пише крон stack-versions, читає сторінка Dev → Стек.';

-- COMMENT tosho COLUMN stack_versions.advisories_version
COMMENT ON COLUMN tosho.stack_versions.advisories_version IS 'Встановлена версія пакета, про яку питали npm, коли складали advisories. Не збігається з поточною — значить перевірка застаріла, і показувати дірки не можна.';

-- COMMENT tosho COLUMN stack_versions.latest_published_at
COMMENT ON COLUMN tosho.stack_versions.latest_published_at IS 'Коли в npm востаннє публікували будь-яку версію пакета. Давня дата — сигнал, що пакет покинутий, а не що ми відстали.';

-- TABLE tosho stack_watch
CREATE TABLE tosho.stack_watch (
    key text NOT NULL,
    value text,
    ready boolean DEFAULT false NOT NULL,
    checked_at timestamp with time zone DEFAULT now() NOT NULL
);

-- COMMENT tosho TABLE stack_watch
COMMENT ON TABLE tosho.stack_watch IS 'Зовнішні умови, які блокують оновлення. Пише крон stack-versions, читає сигнал здоровʼя системи.';

-- TABLE tosho supplier_pool_stats
CREATE TABLE tosho.supplier_pool_stats (
    team_id uuid NOT NULL,
    supplier_slug text NOT NULL,
    contractor_id uuid,
    rows_active bigint DEFAULT 0 NOT NULL,
    products bigint DEFAULT 0 NOT NULL,
    with_price bigint DEFAULT 0 NOT NULL,
    with_photo bigint DEFAULT 0 NOT NULL,
    categories bigint DEFAULT 0 NOT NULL,
    last_observed timestamp with time zone,
    first_loaded timestamp with time zone,
    computed_at timestamp with time zone DEFAULT now() NOT NULL
);

-- TABLE tosho supplier_products
CREATE TABLE tosho.supplier_products (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    team_id uuid NOT NULL,
    supplier_slug text NOT NULL,
    contractor_id uuid,
    source text NOT NULL,
    external_key text NOT NULL,
    article text,
    name text NOT NULL,
    vendor text,
    category text,
    price numeric,
    currency text DEFAULT 'UAH'::text NOT NULL,
    price_kind text DEFAULT 'retail'::text NOT NULL,
    url text,
    image_url text,
    images jsonb DEFAULT '[]'::jsonb NOT NULL,
    attrs jsonb DEFAULT '{}'::jsonb NOT NULL,
    observed_at timestamp with time zone DEFAULT now() NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT supplier_products_price_kind_check CHECK ((price_kind = ANY (ARRAY['retail'::text, 'wholesale'::text])))
);

-- COMMENT tosho TABLE supplier_products
COMMENT ON TABLE tosho.supplier_products IS 'Пул товарів постачальників (REQ-250). Наповнює scripts/load-supplier-feed.mjs двічі на день. Зниклі з фіда гасяться is_active=false, НЕ видаляються — на них посилаються старі прорахунки. Колонку raw і покажчик за contractor_id прибрано 10.09.2026 як невживані (REQ-264#p1, #p2): сирі поля лягають в attrs, а товари питаються за supplier_slug.';

-- TABLE tosho support_feedback
CREATE TABLE tosho.support_feedback (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    request_id uuid NOT NULL,
    message_id uuid,
    workspace_id uuid NOT NULL,
    user_id uuid NOT NULL,
    value text NOT NULL,
    note text,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    CONSTRAINT support_feedback_value_check CHECK ((value = ANY (ARRAY['helpful'::text, 'not_helpful'::text])))
);

-- TABLE tosho support_knowledge_items
CREATE TABLE tosho.support_knowledge_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_id uuid NOT NULL,
    created_by uuid,
    updated_by uuid,
    title text NOT NULL,
    slug text NOT NULL,
    summary text,
    body text NOT NULL,
    tags text[] DEFAULT '{}'::text[] NOT NULL,
    keywords text[] DEFAULT '{}'::text[] NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    source_label text,
    source_href text,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    embedding extensions.vector(512),
    embedding_model text,
    embedding_updated_at timestamp with time zone,
    CONSTRAINT support_knowledge_items_status_check CHECK ((status = ANY (ARRAY['active'::text, 'draft'::text, 'archived'::text])))
);

-- TABLE tosho support_messages
CREATE TABLE tosho.support_messages (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    request_id uuid NOT NULL,
    workspace_id uuid NOT NULL,
    role text NOT NULL,
    user_id uuid,
    actor_label text,
    body text NOT NULL,
    metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    CONSTRAINT support_messages_role_check CHECK ((role = ANY (ARRAY['user'::text, 'assistant'::text, 'human'::text, 'system'::text])))
);

-- TABLE tosho support_requests
CREATE TABLE tosho.support_requests (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_id uuid NOT NULL,
    team_id uuid NOT NULL,
    created_by uuid NOT NULL,
    created_by_label text,
    assignee_user_id uuid,
    assignee_label text,
    mode text DEFAULT 'ask'::text NOT NULL,
    status text DEFAULT 'open'::text NOT NULL,
    priority text DEFAULT 'medium'::text NOT NULL,
    domain text DEFAULT 'general'::text NOT NULL,
    title text NOT NULL,
    summary text,
    route_label text,
    route_href text,
    entity_type text,
    entity_id text,
    context jsonb DEFAULT '{}'::jsonb NOT NULL,
    ai_confidence numeric(4,3),
    escalated_at timestamp with time zone,
    resolved_at timestamp with time zone,
    last_message_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    CONSTRAINT support_requests_domain_check CHECK ((domain = ANY (ARRAY['general'::text, 'overview'::text, 'orders'::text, 'design'::text, 'logistics'::text, 'catalog'::text, 'contractors'::text, 'team'::text, 'admin'::text]))),
    CONSTRAINT support_requests_mode_check CHECK ((mode = ANY (ARRAY['ask'::text, 'fix'::text, 'route'::text, 'resolve'::text]))),
    CONSTRAINT support_requests_priority_check CHECK ((priority = ANY (ARRAY['low'::text, 'medium'::text, 'high'::text, 'urgent'::text]))),
    CONSTRAINT support_requests_status_check CHECK ((status = ANY (ARRAY['open'::text, 'in_progress'::text, 'waiting_user'::text, 'resolved'::text])))
);

-- TABLE tosho team_absence_events
CREATE TABLE tosho.team_absence_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_id uuid NOT NULL,
    absence_id uuid NOT NULL,
    action text NOT NULL,
    actor_user_id uuid,
    payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- COMMENT tosho TABLE team_absence_events
COMMENT ON TABLE tosho.team_absence_events IS 'Слід рішень по відсутностях: requested / approved / declined / cancelled. Пише лише service-role функція.';

-- TABLE tosho team_absence_quotas
CREATE TABLE tosho.team_absence_quotas (
    workspace_id uuid NOT NULL,
    user_id uuid NOT NULL,
    year integer NOT NULL,
    vacation_days integer DEFAULT 18 NOT NULL,
    day_off_days integer DEFAULT 6 NOT NULL,
    sick_days integer DEFAULT 10 NOT NULL,
    updated_by uuid,
    updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    CONSTRAINT team_absence_quotas_positive_chk CHECK (((vacation_days >= 0) AND (day_off_days >= 0) AND (sick_days >= 0)))
);

-- COMMENT tosho TABLE team_absence_quotas
COMMENT ON TABLE tosho.team_absence_quotas IS 'Річні ліміти відсутностей у РОБОЧИХ днях. Рядка може не бути — тоді діють дефолти 18/6/10.';

-- TABLE tosho team_absences
CREATE TABLE tosho.team_absences (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_id uuid NOT NULL,
    user_id uuid NOT NULL,
    kind text DEFAULT 'other'::text NOT NULL,
    comment text,
    created_by uuid,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    start_date date NOT NULL,
    end_date date NOT NULL,
    status text DEFAULT 'approved'::text NOT NULL,
    requested_by uuid,
    decided_by uuid,
    decided_at timestamp with time zone,
    decision_comment text,
    CONSTRAINT team_absences_kind_check CHECK ((kind = ANY (ARRAY['sick_leave'::text, 'day_off'::text, 'vacation'::text, 'wfh'::text, 'other'::text]))),
    CONSTRAINT team_absences_range_chk CHECK ((end_date >= start_date)),
    CONSTRAINT team_absences_status_chk CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'declined'::text, 'cancelled'::text])))
);

-- COMMENT tosho COLUMN team_absences.status
COMMENT ON COLUMN tosho.team_absences.status IS 'pending → approved | declined; cancelled = заявник відкликав. Норми дизайнерів рахують ЛИШЕ approved.';

-- TABLE tosho team_member_employment_events
CREATE TABLE tosho.team_member_employment_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_id uuid NOT NULL,
    user_id uuid NOT NULL,
    decision text NOT NULL,
    previous_employment_status text,
    next_employment_status text NOT NULL,
    decided_by uuid,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    CONSTRAINT team_member_employment_events_decision_check CHECK ((decision = ANY (ARRAY['inactive'::text, 'reactivate'::text])))
);

-- TABLE tosho team_member_manager_rate_changes
CREATE TABLE tosho.team_member_manager_rate_changes (
    id bigint NOT NULL,
    workspace_id uuid NOT NULL,
    user_id uuid NOT NULL,
    old_rate numeric(6,2),
    new_rate numeric(6,2) NOT NULL,
    changed_by uuid,
    changed_at timestamp with time zone DEFAULT now() NOT NULL
);

-- COMMENT tosho TABLE team_member_manager_rate_changes
COMMENT ON TABLE tosho.team_member_manager_rate_changes IS 'Хто коли яку ставку менеджера мав. Пише лише тригер на team_member_manager_rates.';

-- SEQUENCE tosho team_member_manager_rate_changes_id_seq
ALTER TABLE tosho.team_member_manager_rate_changes ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME tosho.team_member_manager_rate_changes_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

-- TABLE tosho team_member_manager_rates
CREATE TABLE tosho.team_member_manager_rates (
    workspace_id uuid NOT NULL,
    user_id uuid NOT NULL,
    manager_rate numeric DEFAULT 10 NOT NULL,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_by uuid
);

-- TABLE tosho team_member_probation_events
CREATE TABLE tosho.team_member_probation_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_id uuid NOT NULL,
    user_id uuid NOT NULL,
    decision text NOT NULL,
    previous_probation_end_date date,
    next_probation_end_date date,
    decided_by uuid,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    CONSTRAINT team_member_probation_events_decision_check CHECK ((decision = ANY (ARRAY['active'::text, 'extend'::text, 'rejected'::text])))
);

-- TABLE tosho team_member_profiles
CREATE TABLE tosho.team_member_profiles (
    workspace_id uuid NOT NULL,
    user_id uuid NOT NULL,
    first_name text,
    last_name text,
    full_name text,
    birth_date date,
    phone text,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_by uuid,
    availability_status text DEFAULT 'available'::text NOT NULL,
    start_date date,
    probation_end_date date,
    manager_user_id uuid,
    module_access jsonb DEFAULT '{"stock": false, "design": true, "orders": true, "catalog": false, "finance": false, "overview": true, "logistics": false, "contractors": false}'::jsonb NOT NULL,
    avatar_url text,
    avatar_path text,
    employment_status text DEFAULT 'active'::text NOT NULL,
    probation_review_notified_at timestamp with time zone,
    probation_reviewed_at timestamp with time zone,
    probation_reviewed_by uuid,
    probation_extension_count integer DEFAULT 0 NOT NULL,
    availability_start_date date,
    availability_end_date date,
    CONSTRAINT team_member_profiles_availability_status_check CHECK ((availability_status = ANY (ARRAY['available'::text, 'vacation'::text, 'sick_leave'::text, 'offline'::text]))),
    CONSTRAINT team_member_profiles_employment_status_check CHECK ((employment_status = ANY (ARRAY['probation'::text, 'active'::text, 'inactive'::text, 'rejected'::text])))
);

-- TABLE tosho team_work_schedules
CREATE TABLE tosho.team_work_schedules (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_id uuid NOT NULL,
    user_id uuid NOT NULL,
    days jsonb DEFAULT '{}'::jsonb NOT NULL,
    effective_from date DEFAULT CURRENT_DATE NOT NULL,
    effective_to date,
    created_by uuid,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    CONSTRAINT team_work_schedules_days_chk CHECK (tosho.is_valid_work_schedule_days(days)),
    CONSTRAINT team_work_schedules_range_chk CHECK (((effective_to IS NULL) OR (effective_to >= effective_from)))
);

-- TABLE tosho telegram_link_tokens
CREATE TABLE tosho.telegram_link_tokens (
    nonce text NOT NULL,
    user_id uuid NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    used_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- TABLE tosho thread_reactions
CREATE TABLE tosho.thread_reactions (
    message_id uuid NOT NULL,
    user_id uuid NOT NULL,
    emoji text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

-- TABLE tosho thread_reads
CREATE TABLE tosho.thread_reads (
    user_id uuid NOT NULL,
    thread_key text NOT NULL,
    last_read_at timestamp with time zone DEFAULT now() NOT NULL
);

-- TABLE tosho ua_workday_exceptions
CREATE TABLE tosho.ua_workday_exceptions (
    workspace_id uuid NOT NULL,
    day date NOT NULL,
    is_workday boolean NOT NULL,
    note text,
    updated_by uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

-- TABLE tosho user_activity_daily
CREATE TABLE tosho.user_activity_daily (
    workspace_id uuid NOT NULL,
    team_id uuid,
    user_id uuid NOT NULL,
    day date NOT NULL,
    active_minutes integer DEFAULT 0 NOT NULL,
    hours integer[] DEFAULT array_fill(0, ARRAY[24]) NOT NULL,
    last_bucket timestamp with time zone,
    actor_name text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    sessions int4multirange DEFAULT '{}'::int4multirange NOT NULL
);

-- COMMENT tosho TABLE user_activity_daily
COMMENT ON TABLE tosho.user_activity_daily IS 'Pre-aggregated active-tab minutes per person per local day. Written only via record_activity_minute() (SECURITY DEFINER). hours[] is a 24-slot histogram in Europe/Kiev wall-clock.';

-- COMMENT tosho COLUMN user_activity_daily.sessions
COMMENT ON COLUMN tosho.user_activity_daily.sessions IS 'Відрізки роботи за день: хвилини київської доби [від, до). Проміжок між рухами ≤ 10 хв зараховано, > 10 хв — перерва. Порожньо для днів до REQ-331.';

-- TABLE tosho user_notification_settings
CREATE TABLE tosho.user_notification_settings (
    user_id uuid NOT NULL,
    telegram_chat_id bigint,
    telegram_username text,
    telegram_linked_at timestamp with time zone,
    telegram_enabled boolean DEFAULT true NOT NULL,
    channel_prefs jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- VIEW tosho v_quotes_list
CREATE VIEW tosho.v_quotes_list AS
 SELECT q.id,
    q.team_id,
    q.number,
    q.status,
    q.comment,
    q.title,
    q.quote_type,
    q.print_type,
    q.currency,
    q.subtotal,
    q.discount,
    q.tax,
    q.total,
    q.created_by,
    q.assigned_to,
    q.created_at,
    q.updated_at,
    q.sent_at,
    q.decided_at,
    c.name AS customer_name,
    c.customer_type,
    NULL::numeric AS processing_minutes,
    (EXTRACT(epoch FROM (now() - q.updated_at)) / (60)::numeric) AS updated_minutes_ago,
    q.deadline_at,
    q.deadline_note,
    c.logo_url AS customer_logo_url,
    q.delivery_type
   FROM (tosho.quotes q
     LEFT JOIN tosho.customers c ON ((c.id = q.customer_id)));

-- TABLE tosho vchasno_documents
CREATE TABLE tosho.vchasno_documents (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    team_id uuid NOT NULL,
    legal_entity_id uuid,
    customer_id uuid,
    recipient_edrpou text,
    crm_doc_type text NOT NULL,
    crm_doc_id uuid,
    order_id uuid,
    quote_id uuid,
    direction text DEFAULT 'outgoing'::text NOT NULL,
    vchasno_document_id text,
    vchasno_category integer,
    status_code integer,
    status_label text,
    last_error text,
    sent_at timestamp with time zone,
    signed_at timestamp with time zone,
    finished_at timestamp with time zone,
    last_synced_at timestamp with time zone,
    raw jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- TABLE tosho work_sessions
CREATE TABLE tosho.work_sessions (
    day date NOT NULL,
    hours numeric(5,2) NOT NULL,
    blocks jsonb DEFAULT '[]'::jsonb NOT NULL,
    source text DEFAULT 'claude_code'::text NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

-- TABLE tosho workspace_invites
CREATE TABLE tosho.workspace_invites (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_id uuid NOT NULL,
    email text NOT NULL,
    access_role tosho.workspace_role DEFAULT 'member'::tosho.workspace_role NOT NULL,
    job_role tosho.crm_job_role,
    token uuid DEFAULT gen_random_uuid() NOT NULL,
    created_by uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone DEFAULT (now() + '7 days'::interval) NOT NULL,
    accepted_by uuid,
    accepted_at timestamp with time zone
);

-- VIEW tosho workspace_member_directory
CREATE VIEW tosho.workspace_member_directory AS
 SELECT mv.workspace_id,
    mv.user_id,
    NULLIF(TRIM(BOTH FROM mv.email), ''::text) AS email,
    NULLIF(TRIM(BOTH FROM p.first_name), ''::text) AS first_name,
    NULLIF(TRIM(BOTH FROM p.last_name), ''::text) AS last_name,
    COALESCE(NULLIF(TRIM(BOTH FROM p.full_name), ''::text), NULLIF(TRIM(BOTH FROM concat_ws(' '::text, p.first_name, p.last_name)), ''::text), NULLIF(TRIM(BOTH FROM mv.full_name), ''::text)) AS full_name,
    NULLIF(TRIM(BOTH FROM p.avatar_url), ''::text) AS avatar_url,
    NULLIF(TRIM(BOTH FROM p.avatar_path), ''::text) AS avatar_path,
    mv.access_role,
    mv.job_role,
    p.birth_date,
    p.phone,
    COALESCE(NULLIF(TRIM(BOTH FROM p.availability_status), ''::text), 'available'::text) AS availability_status,
    p.start_date,
    p.probation_end_date,
    p.employment_status,
    p.probation_review_notified_at,
    p.probation_reviewed_at,
    p.probation_reviewed_by,
    p.probation_extension_count,
    p.manager_user_id,
    p.module_access,
    p.availability_start_date,
    p.availability_end_date
   FROM (tosho.memberships_view mv
     LEFT JOIN tosho.team_member_profiles p ON (((p.workspace_id = mv.workspace_id) AND (p.user_id = mv.user_id))));

-- TABLE tosho workspaces
CREATE TABLE tosho.workspaces (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    created_by uuid DEFAULT auth.uid() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT workspaces_name_check CHECK ((char_length(btrim(name)) >= 2))
);

-- DEFAULT tosho _healthcheck id
ALTER TABLE ONLY tosho._healthcheck ALTER COLUMN id SET DEFAULT nextval('tosho._healthcheck_id_seq'::regclass);

-- CONSTRAINT public activity_log activity_log_pkey
ALTER TABLE ONLY public.activity_log
    ADD CONSTRAINT activity_log_pkey PRIMARY KEY (id);

-- CONSTRAINT public activity_read_state activity_read_state_pkey
ALTER TABLE ONLY public.activity_read_state
    ADD CONSTRAINT activity_read_state_pkey PRIMARY KEY (user_id, team_id);

-- CONSTRAINT public design_task_number_counters design_task_number_counters_pkey
ALTER TABLE ONLY public.design_task_number_counters
    ADD CONSTRAINT design_task_number_counters_pkey PRIMARY KEY (team_id, month_code);

-- CONSTRAINT public design_task_timer_sessions design_task_timer_sessions_pkey
ALTER TABLE ONLY public.design_task_timer_sessions
    ADD CONSTRAINT design_task_timer_sessions_pkey PRIMARY KEY (id);

-- CONSTRAINT public notifications notifications_pkey
ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_pkey PRIMARY KEY (id);

-- CONSTRAINT public push_subscriptions push_subscriptions_pkey
ALTER TABLE ONLY public.push_subscriptions
    ADD CONSTRAINT push_subscriptions_pkey PRIMARY KEY (endpoint);

-- CONSTRAINT public team_members team_members_pkey
ALTER TABLE ONLY public.team_members
    ADD CONSTRAINT team_members_pkey PRIMARY KEY (id);

-- CONSTRAINT public team_members team_members_team_id_user_id_key
ALTER TABLE ONLY public.team_members
    ADD CONSTRAINT team_members_team_id_user_id_key UNIQUE (team_id, user_id);

-- CONSTRAINT public teams teams_pkey
ALTER TABLE ONLY public.teams
    ADD CONSTRAINT teams_pkey PRIMARY KEY (id);

-- CONSTRAINT public user_presence user_presence_pkey
ALTER TABLE ONLY public.user_presence
    ADD CONSTRAINT user_presence_pkey PRIMARY KEY (team_id, user_id);

-- CONSTRAINT tosho _healthcheck _healthcheck_pkey
ALTER TABLE ONLY tosho._healthcheck
    ADD CONSTRAINT _healthcheck_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho activity_log_archive activity_log_archive_pkey
ALTER TABLE ONLY tosho.activity_log_archive
    ADD CONSTRAINT activity_log_archive_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho admin_observability_snapshots admin_observability_snapshots_pkey
ALTER TABLE ONLY tosho.admin_observability_snapshots
    ADD CONSTRAINT admin_observability_snapshots_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho admin_observability_snapshots admin_observability_snapshots_team_id_captured_for_date_key
ALTER TABLE ONLY tosho.admin_observability_snapshots
    ADD CONSTRAINT admin_observability_snapshots_team_id_captured_for_date_key UNIQUE (team_id, captured_for_date);

-- CONSTRAINT tosho ai_usage ai_usage_pkey
ALTER TABLE ONLY tosho.ai_usage
    ADD CONSTRAINT ai_usage_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho alert_state alert_state_pkey
ALTER TABLE ONLY tosho.alert_state
    ADD CONSTRAINT alert_state_pkey PRIMARY KEY (key);

-- CONSTRAINT tosho assistant_context assistant_context_pkey
ALTER TABLE ONLY tosho.assistant_context
    ADD CONSTRAINT assistant_context_pkey PRIMARY KEY (chat_id);

-- CONSTRAINT tosho audit_log audit_log_pkey
ALTER TABLE ONLY tosho.audit_log
    ADD CONSTRAINT audit_log_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho backup_runs backup_runs_pkey
ALTER TABLE ONLY tosho.backup_runs
    ADD CONSTRAINT backup_runs_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho catalog_kinds catalog_kinds_pkey
ALTER TABLE ONLY tosho.catalog_kinds
    ADD CONSTRAINT catalog_kinds_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho catalog_kinds catalog_kinds_type_id_name_key
ALTER TABLE ONLY tosho.catalog_kinds
    ADD CONSTRAINT catalog_kinds_type_id_name_key UNIQUE (type_id, name);

-- CONSTRAINT tosho catalog_method_merges catalog_method_merges_pkey
ALTER TABLE ONLY tosho.catalog_method_merges
    ADD CONSTRAINT catalog_method_merges_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho catalog_methods catalog_methods_kind_id_name_key
ALTER TABLE ONLY tosho.catalog_methods
    ADD CONSTRAINT catalog_methods_kind_id_name_key UNIQUE (kind_id, name);

-- CONSTRAINT tosho catalog_methods catalog_methods_pkey
ALTER TABLE ONLY tosho.catalog_methods
    ADD CONSTRAINT catalog_methods_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho catalog_model_methods catalog_model_methods_pkey
ALTER TABLE ONLY tosho.catalog_model_methods
    ADD CONSTRAINT catalog_model_methods_pkey PRIMARY KEY (model_id, method_id);

-- CONSTRAINT tosho catalog_models catalog_models_kind_id_name_key
ALTER TABLE ONLY tosho.catalog_models
    ADD CONSTRAINT catalog_models_kind_id_name_key UNIQUE (kind_id, name);

-- CONSTRAINT tosho catalog_models catalog_models_pkey
ALTER TABLE ONLY tosho.catalog_models
    ADD CONSTRAINT catalog_models_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho catalog_price_tiers catalog_price_tiers_model_id_min_qty_key
ALTER TABLE ONLY tosho.catalog_price_tiers
    ADD CONSTRAINT catalog_price_tiers_model_id_min_qty_key UNIQUE (model_id, min_qty);

-- CONSTRAINT tosho catalog_price_tiers catalog_price_tiers_pkey
ALTER TABLE ONLY tosho.catalog_price_tiers
    ADD CONSTRAINT catalog_price_tiers_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho catalog_print_positions catalog_print_positions_pkey
ALTER TABLE ONLY tosho.catalog_print_positions
    ADD CONSTRAINT catalog_print_positions_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho catalog_types catalog_types_pkey
ALTER TABLE ONLY tosho.catalog_types
    ADD CONSTRAINT catalog_types_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho catalog_types catalog_types_workspace_id_name_key
ALTER TABLE ONLY tosho.catalog_types
    ADD CONSTRAINT catalog_types_workspace_id_name_key UNIQUE (team_id, name);

-- CONSTRAINT tosho catalog_variants catalog_variants_pkey
ALTER TABLE ONLY tosho.catalog_variants
    ADD CONSTRAINT catalog_variants_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho commits commits_pkey
ALTER TABLE ONLY tosho.commits
    ADD CONSTRAINT commits_pkey PRIMARY KEY (sha);

-- CONSTRAINT tosho company_pricing_rate_changes company_pricing_rate_changes_pkey
ALTER TABLE ONLY tosho.company_pricing_rate_changes
    ADD CONSTRAINT company_pricing_rate_changes_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho company_pricing_rates company_pricing_rates_pkey
ALTER TABLE ONLY tosho.company_pricing_rates
    ADD CONSTRAINT company_pricing_rates_pkey PRIMARY KEY (workspace_id);

-- CONSTRAINT tosho contract_revisions contract_revisions_pkey
ALTER TABLE ONLY tosho.contract_revisions
    ADD CONSTRAINT contract_revisions_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho contract_revisions contract_revisions_unique_number
ALTER TABLE ONLY tosho.contract_revisions
    ADD CONSTRAINT contract_revisions_unique_number UNIQUE (order_id, revision_number);

-- CONSTRAINT tosho contractors contractors_pkey
ALTER TABLE ONLY tosho.contractors
    ADD CONSTRAINT contractors_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho crm_contacts crm_contacts_pkey
ALTER TABLE ONLY tosho.crm_contacts
    ADD CONSTRAINT crm_contacts_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho cron_config cron_config_pkey
ALTER TABLE ONLY tosho.cron_config
    ADD CONSTRAINT cron_config_pkey PRIMARY KEY (key);

-- CONSTRAINT tosho customer_contracts customer_contracts_pkey
ALTER TABLE ONLY tosho.customer_contracts
    ADD CONSTRAINT customer_contracts_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho customers customers_pkey
ALTER TABLE ONLY tosho.customers
    ADD CONSTRAINT customers_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho employee_pay_defaults designer_pay_defaults_pkey
ALTER TABLE ONLY tosho.employee_pay_defaults
    ADD CONSTRAINT designer_pay_defaults_pkey PRIMARY KEY (workspace_id);

-- CONSTRAINT tosho employee_pay_month_close designer_pay_month_close_pkey
ALTER TABLE ONLY tosho.employee_pay_month_close
    ADD CONSTRAINT designer_pay_month_close_pkey PRIMARY KEY (workspace_id, user_id, month);

-- CONSTRAINT tosho employee_pay_rates designer_pay_rates_pkey
ALTER TABLE ONLY tosho.employee_pay_rates
    ADD CONSTRAINT designer_pay_rates_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho employee_pay_rates designer_pay_rates_workspace_id_user_id_effective_from_key
ALTER TABLE ONLY tosho.employee_pay_rates
    ADD CONSTRAINT designer_pay_rates_workspace_id_user_id_effective_from_key UNIQUE (workspace_id, user_id, effective_from);

-- CONSTRAINT tosho dev_news_last dev_news_last_pkey
ALTER TABLE ONLY tosho.dev_news_last
    ADD CONSTRAINT dev_news_last_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho dev_news_seen dev_news_seen_pkey
ALTER TABLE ONLY tosho.dev_news_seen
    ADD CONSTRAINT dev_news_seen_pkey PRIMARY KEY (key);

-- CONSTRAINT tosho dev_requests dev_requests_number_unique
ALTER TABLE ONLY tosho.dev_requests
    ADD CONSTRAINT dev_requests_number_unique UNIQUE (team_id, number);

-- CONSTRAINT tosho dev_requests dev_requests_pkey
ALTER TABLE ONLY tosho.dev_requests
    ADD CONSTRAINT dev_requests_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho digest_log digest_log_pkey
ALTER TABLE ONLY tosho.digest_log
    ADD CONSTRAINT digest_log_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho document_counters document_counters_pkey
ALTER TABLE ONLY tosho.document_counters
    ADD CONSTRAINT document_counters_pkey PRIMARY KEY (team_id, kind, entity_key, period);

-- CONSTRAINT tosho entity_locks entity_locks_pkey
ALTER TABLE ONLY tosho.entity_locks
    ADD CONSTRAINT entity_locks_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho entity_locks entity_locks_team_id_entity_type_entity_id_key
ALTER TABLE ONLY tosho.entity_locks
    ADD CONSTRAINT entity_locks_team_id_entity_type_entity_id_key UNIQUE (team_id, entity_type, entity_id);

-- CONSTRAINT tosho feature_adoption feature_adoption_pkey
ALTER TABLE ONLY tosho.feature_adoption
    ADD CONSTRAINT feature_adoption_pkey PRIMARY KEY (feature_key, user_id);

-- CONSTRAINT tosho feature_hints feature_hints_pkey
ALTER TABLE ONLY tosho.feature_hints
    ADD CONSTRAINT feature_hints_pkey PRIMARY KEY (user_id, feature_key);

-- CONSTRAINT tosho file_share_links file_share_links_pkey
ALTER TABLE ONLY tosho.file_share_links
    ADD CONSTRAINT file_share_links_pkey PRIMARY KEY (code);

-- CONSTRAINT tosho finance_accounts finance_accounts_pkey
ALTER TABLE ONLY tosho.finance_accounts
    ADD CONSTRAINT finance_accounts_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho finance_expense_allocations finance_expense_allocations_pkey
ALTER TABLE ONLY tosho.finance_expense_allocations
    ADD CONSTRAINT finance_expense_allocations_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho finance_expense_categories finance_expense_categories_pkey
ALTER TABLE ONLY tosho.finance_expense_categories
    ADD CONSTRAINT finance_expense_categories_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho finance_expense_monthly_amounts finance_expense_monthly_amounts_pkey
ALTER TABLE ONLY tosho.finance_expense_monthly_amounts
    ADD CONSTRAINT finance_expense_monthly_amounts_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho finance_expenses finance_expenses_pkey
ALTER TABLE ONLY tosho.finance_expenses
    ADD CONSTRAINT finance_expenses_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho finance_invoices finance_invoices_pkey
ALTER TABLE ONLY tosho.finance_invoices
    ADD CONSTRAINT finance_invoices_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho finance_legal_entities finance_legal_entities_pkey
ALTER TABLE ONLY tosho.finance_legal_entities
    ADD CONSTRAINT finance_legal_entities_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho finance_order_meta finance_order_meta_pkey
ALTER TABLE ONLY tosho.finance_order_meta
    ADD CONSTRAINT finance_order_meta_pkey PRIMARY KEY (quote_id);

-- CONSTRAINT tosho finance_payments finance_payments_pkey
ALTER TABLE ONLY tosho.finance_payments
    ADD CONSTRAINT finance_payments_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho finance_payout_meta finance_payout_meta_pkey
ALTER TABLE ONLY tosho.finance_payout_meta
    ADD CONSTRAINT finance_payout_meta_pkey PRIMARY KEY (team_id, user_id, period);

-- CONSTRAINT tosho finance_taxes finance_taxes_pkey
ALTER TABLE ONLY tosho.finance_taxes
    ADD CONSTRAINT finance_taxes_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho instagram_messages instagram_messages_pkey
ALTER TABLE ONLY tosho.instagram_messages
    ADD CONSTRAINT instagram_messages_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho instagram_request_events instagram_request_events_pkey
ALTER TABLE ONLY tosho.instagram_request_events
    ADD CONSTRAINT instagram_request_events_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho instagram_requests instagram_requests_pkey
ALTER TABLE ONLY tosho.instagram_requests
    ADD CONSTRAINT instagram_requests_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho instagram_requests instagram_requests_team_id_external_user_id_key
ALTER TABLE ONLY tosho.instagram_requests
    ADD CONSTRAINT instagram_requests_team_id_external_user_id_key UNIQUE (team_id, external_user_id);

-- CONSTRAINT tosho instagram_settings instagram_settings_pkey
ALTER TABLE ONLY tosho.instagram_settings
    ADD CONSTRAINT instagram_settings_pkey PRIMARY KEY (team_id);

-- CONSTRAINT tosho leads leads_pkey
ALTER TABLE ONLY tosho.leads
    ADD CONSTRAINT leads_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho marketing_visuals marketing_visuals_identity
ALTER TABLE ONLY tosho.marketing_visuals
    ADD CONSTRAINT marketing_visuals_identity UNIQUE (team_id, design_task_id, output_file_id);

-- CONSTRAINT tosho marketing_visuals marketing_visuals_pkey
ALTER TABLE ONLY tosho.marketing_visuals
    ADD CONSTRAINT marketing_visuals_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho member_seen_modules member_seen_modules_pkey
ALTER TABLE ONLY tosho.member_seen_modules
    ADD CONSTRAINT member_seen_modules_pkey PRIMARY KEY (workspace_id, user_id, module_key);

-- CONSTRAINT tosho memberships memberships_pkey
ALTER TABLE ONLY tosho.memberships
    ADD CONSTRAINT memberships_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho method_directory method_directory_pkey
ALTER TABLE ONLY tosho.method_directory
    ADD CONSTRAINT method_directory_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho name_declensions name_declensions_pkey
ALTER TABLE ONLY tosho.name_declensions
    ADD CONSTRAINT name_declensions_pkey PRIMARY KEY (source, target_case);

-- CONSTRAINT tosho notification_deliveries notification_deliveries_pkey
ALTER TABLE ONLY tosho.notification_deliveries
    ADD CONSTRAINT notification_deliveries_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho nova_poshta_settings nova_poshta_settings_pkey
ALTER TABLE ONLY tosho.nova_poshta_settings
    ADD CONSTRAINT nova_poshta_settings_pkey PRIMARY KEY (team_id);

-- CONSTRAINT tosho order_approvals order_approvals_pkey
ALTER TABLE ONLY tosho.order_approvals
    ADD CONSTRAINT order_approvals_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho order_document_dispatches order_document_dispatches_pkey
ALTER TABLE ONLY tosho.order_document_dispatches
    ADD CONSTRAINT order_document_dispatches_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho order_items order_items_pkey
ALTER TABLE ONLY tosho.order_items
    ADD CONSTRAINT order_items_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho order_purchases order_purchases_expense_id_key
ALTER TABLE ONLY tosho.order_purchases
    ADD CONSTRAINT order_purchases_expense_id_key UNIQUE (expense_id);

-- CONSTRAINT tosho order_purchases order_purchases_pkey
ALTER TABLE ONLY tosho.order_purchases
    ADD CONSTRAINT order_purchases_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho orders orders_pkey
ALTER TABLE ONLY tosho.orders
    ADD CONSTRAINT orders_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho payroll_entries payroll_entries_pkey
ALTER TABLE ONLY tosho.payroll_entries
    ADD CONSTRAINT payroll_entries_pkey PRIMARY KEY (workspace_id, user_id, period);

-- CONSTRAINT tosho product_update_reads product_update_reads_pkey
ALTER TABLE ONLY tosho.product_update_reads
    ADD CONSTRAINT product_update_reads_pkey PRIMARY KEY (update_id, user_id);

-- CONSTRAINT tosho product_updates product_updates_pkey
ALTER TABLE ONLY tosho.product_updates
    ADD CONSTRAINT product_updates_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho quote_attachments quote_attachments_pkey
ALTER TABLE ONLY tosho.quote_attachments
    ADD CONSTRAINT quote_attachments_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho quote_comments quote_comments_pkey
ALTER TABLE ONLY tosho.quote_comments
    ADD CONSTRAINT quote_comments_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho quote_counters quote_counters_pkey
ALTER TABLE ONLY tosho.quote_counters
    ADD CONSTRAINT quote_counters_pkey PRIMARY KEY (team_id);

-- CONSTRAINT tosho quote_item_runs quote_item_runs_pkey
ALTER TABLE ONLY tosho.quote_item_runs
    ADD CONSTRAINT quote_item_runs_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho quote_items quote_items_pkey
ALTER TABLE ONLY tosho.quote_items
    ADD CONSTRAINT quote_items_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho quote_run_income_changes quote_run_income_changes_pkey
ALTER TABLE ONLY tosho.quote_run_income_changes
    ADD CONSTRAINT quote_run_income_changes_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho quote_run_markup_approvals quote_run_markup_approvals_pkey
ALTER TABLE ONLY tosho.quote_run_markup_approvals
    ADD CONSTRAINT quote_run_markup_approvals_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho quote_set_items quote_set_items_pkey
ALTER TABLE ONLY tosho.quote_set_items
    ADD CONSTRAINT quote_set_items_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho quote_set_items quote_set_items_quote_set_id_quote_id_key
ALTER TABLE ONLY tosho.quote_set_items
    ADD CONSTRAINT quote_set_items_quote_set_id_quote_id_key UNIQUE (quote_set_id, quote_id);

-- CONSTRAINT tosho quote_sets quote_sets_pkey
ALTER TABLE ONLY tosho.quote_sets
    ADD CONSTRAINT quote_sets_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho quote_status_history quote_status_history_pkey
ALTER TABLE ONLY tosho.quote_status_history
    ADD CONSTRAINT quote_status_history_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho quotes quotes_pkey
ALTER TABLE ONLY tosho.quotes
    ADD CONSTRAINT quotes_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho releases releases_commit_ref_key
ALTER TABLE ONLY tosho.releases
    ADD CONSTRAINT releases_commit_ref_key UNIQUE (commit_ref);

-- CONSTRAINT tosho releases releases_pkey
ALTER TABLE ONLY tosho.releases
    ADD CONSTRAINT releases_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho role_module_defaults role_module_defaults_pkey
ALTER TABLE ONLY tosho.role_module_defaults
    ADD CONSTRAINT role_module_defaults_pkey PRIMARY KEY (workspace_id, job_role, module_key);

-- CONSTRAINT tosho runtime_errors runtime_errors_pkey
ALTER TABLE ONLY tosho.runtime_errors
    ADD CONSTRAINT runtime_errors_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho sample_stock_items sample_stock_items_pkey
ALTER TABLE ONLY tosho.sample_stock_items
    ADD CONSTRAINT sample_stock_items_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho sample_stock_movements sample_stock_movements_pkey
ALTER TABLE ONLY tosho.sample_stock_movements
    ADD CONSTRAINT sample_stock_movements_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho saved_list_views saved_list_views_pkey
ALTER TABLE ONLY tosho.saved_list_views
    ADD CONSTRAINT saved_list_views_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho schema_migrations schema_migrations_pkey
ALTER TABLE ONLY tosho.schema_migrations
    ADD CONSTRAINT schema_migrations_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho site_listing_announcements site_listing_announcements_pkey
ALTER TABLE ONLY tosho.site_listing_announcements
    ADD CONSTRAINT site_listing_announcements_pkey PRIMARY KEY (supplier_slug, model_name);

-- CONSTRAINT tosho site_listing_batches site_listing_batches_pkey
ALTER TABLE ONLY tosho.site_listing_batches
    ADD CONSTRAINT site_listing_batches_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho site_listing_items site_listing_items_pkey
ALTER TABLE ONLY tosho.site_listing_items
    ADD CONSTRAINT site_listing_items_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho site_listing_settings site_listing_settings_pkey
ALTER TABLE ONLY tosho.site_listing_settings
    ADD CONSTRAINT site_listing_settings_pkey PRIMARY KEY (team_id);

-- CONSTRAINT tosho stack_versions stack_versions_pkey
ALTER TABLE ONLY tosho.stack_versions
    ADD CONSTRAINT stack_versions_pkey PRIMARY KEY (name);

-- CONSTRAINT tosho stack_watch stack_watch_pkey
ALTER TABLE ONLY tosho.stack_watch
    ADD CONSTRAINT stack_watch_pkey PRIMARY KEY (key);

-- CONSTRAINT tosho supplier_pool_stats supplier_pool_stats_pkey
ALTER TABLE ONLY tosho.supplier_pool_stats
    ADD CONSTRAINT supplier_pool_stats_pkey PRIMARY KEY (team_id, supplier_slug);

-- CONSTRAINT tosho supplier_products supplier_products_pkey
ALTER TABLE ONLY tosho.supplier_products
    ADD CONSTRAINT supplier_products_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho supplier_products supplier_products_uniq
ALTER TABLE ONLY tosho.supplier_products
    ADD CONSTRAINT supplier_products_uniq UNIQUE (supplier_slug, external_key);

-- CONSTRAINT tosho support_feedback support_feedback_pkey
ALTER TABLE ONLY tosho.support_feedback
    ADD CONSTRAINT support_feedback_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho support_knowledge_items support_knowledge_items_pkey
ALTER TABLE ONLY tosho.support_knowledge_items
    ADD CONSTRAINT support_knowledge_items_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho support_messages support_messages_pkey
ALTER TABLE ONLY tosho.support_messages
    ADD CONSTRAINT support_messages_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho support_requests support_requests_pkey
ALTER TABLE ONLY tosho.support_requests
    ADD CONSTRAINT support_requests_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho team_absence_events team_absence_events_pkey
ALTER TABLE ONLY tosho.team_absence_events
    ADD CONSTRAINT team_absence_events_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho team_absence_quotas team_absence_quotas_pkey
ALTER TABLE ONLY tosho.team_absence_quotas
    ADD CONSTRAINT team_absence_quotas_pkey PRIMARY KEY (workspace_id, user_id, year);

-- CONSTRAINT tosho team_absences team_absences_pkey
ALTER TABLE ONLY tosho.team_absences
    ADD CONSTRAINT team_absences_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho team_member_employment_events team_member_employment_events_pkey
ALTER TABLE ONLY tosho.team_member_employment_events
    ADD CONSTRAINT team_member_employment_events_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho team_member_manager_rate_changes team_member_manager_rate_changes_pkey
ALTER TABLE ONLY tosho.team_member_manager_rate_changes
    ADD CONSTRAINT team_member_manager_rate_changes_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho team_member_manager_rates team_member_manager_rates_pkey
ALTER TABLE ONLY tosho.team_member_manager_rates
    ADD CONSTRAINT team_member_manager_rates_pkey PRIMARY KEY (workspace_id, user_id);

-- CONSTRAINT tosho team_member_probation_events team_member_probation_events_pkey
ALTER TABLE ONLY tosho.team_member_probation_events
    ADD CONSTRAINT team_member_probation_events_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho team_member_profiles team_member_profiles_pkey
ALTER TABLE ONLY tosho.team_member_profiles
    ADD CONSTRAINT team_member_profiles_pkey PRIMARY KEY (workspace_id, user_id);

-- CONSTRAINT tosho team_work_schedules team_work_schedules_pkey
ALTER TABLE ONLY tosho.team_work_schedules
    ADD CONSTRAINT team_work_schedules_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho telegram_link_tokens telegram_link_tokens_pkey
ALTER TABLE ONLY tosho.telegram_link_tokens
    ADD CONSTRAINT telegram_link_tokens_pkey PRIMARY KEY (nonce);

-- CONSTRAINT tosho thread_reactions thread_reactions_pkey
ALTER TABLE ONLY tosho.thread_reactions
    ADD CONSTRAINT thread_reactions_pkey PRIMARY KEY (message_id, user_id, emoji);

-- CONSTRAINT tosho thread_reads thread_reads_pkey
ALTER TABLE ONLY tosho.thread_reads
    ADD CONSTRAINT thread_reads_pkey PRIMARY KEY (user_id, thread_key);

-- CONSTRAINT tosho ua_workday_exceptions ua_workday_exceptions_pkey
ALTER TABLE ONLY tosho.ua_workday_exceptions
    ADD CONSTRAINT ua_workday_exceptions_pkey PRIMARY KEY (workspace_id, day);

-- CONSTRAINT tosho user_activity_daily user_activity_daily_pkey
ALTER TABLE ONLY tosho.user_activity_daily
    ADD CONSTRAINT user_activity_daily_pkey PRIMARY KEY (workspace_id, user_id, day);

-- CONSTRAINT tosho user_notification_settings user_notification_settings_pkey
ALTER TABLE ONLY tosho.user_notification_settings
    ADD CONSTRAINT user_notification_settings_pkey PRIMARY KEY (user_id);

-- CONSTRAINT tosho user_profiles user_profiles_pkey
ALTER TABLE ONLY tosho.user_profiles
    ADD CONSTRAINT user_profiles_pkey PRIMARY KEY (user_id);

-- CONSTRAINT tosho vchasno_documents vchasno_documents_pkey
ALTER TABLE ONLY tosho.vchasno_documents
    ADD CONSTRAINT vchasno_documents_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho work_sessions work_sessions_pkey
ALTER TABLE ONLY tosho.work_sessions
    ADD CONSTRAINT work_sessions_pkey PRIMARY KEY (day);

-- CONSTRAINT tosho workspace_invites workspace_invites_pkey
ALTER TABLE ONLY tosho.workspace_invites
    ADD CONSTRAINT workspace_invites_pkey PRIMARY KEY (id);

-- CONSTRAINT tosho workspace_invites workspace_invites_token_key
ALTER TABLE ONLY tosho.workspace_invites
    ADD CONSTRAINT workspace_invites_token_key UNIQUE (token);

-- CONSTRAINT tosho workspaces workspaces_pkey
ALTER TABLE ONLY tosho.workspaces
    ADD CONSTRAINT workspaces_pkey PRIMARY KEY (id);

-- INDEX public activity_log_design_task_status_team_entity_created_idx
CREATE INDEX activity_log_design_task_status_team_entity_created_idx ON public.activity_log USING btree (team_id, entity_id, created_at DESC) WHERE (action = 'design_task_status'::text);

-- INDEX public activity_log_design_task_team_assignee_idx
CREATE INDEX activity_log_design_task_team_assignee_idx ON public.activity_log USING btree (team_id, ((metadata ->> 'assignee_user_id'::text))) WHERE (action = 'design_task'::text);

-- INDEX public activity_log_design_task_team_created_idx
CREATE INDEX activity_log_design_task_team_created_idx ON public.activity_log USING btree (team_id, created_at DESC) WHERE (action = 'design_task'::text);

-- INDEX public activity_log_design_task_team_entity_created_idx
CREATE INDEX activity_log_design_task_team_entity_created_idx ON public.activity_log USING btree (team_id, entity_id, created_at DESC) WHERE (action = 'design_task'::text);

-- INDEX public activity_log_design_task_team_number_idx
CREATE INDEX activity_log_design_task_team_number_idx ON public.activity_log USING btree (team_id, ((metadata ->> 'design_task_number'::text))) WHERE (action = 'design_task'::text);

-- INDEX public activity_log_design_task_team_status_idx
CREATE INDEX activity_log_design_task_team_status_idx ON public.activity_log USING btree (team_id, ((metadata ->> 'status'::text))) WHERE (action = 'design_task'::text);

-- INDEX public activity_log_team_action_created_idx
CREATE INDEX activity_log_team_action_created_idx ON public.activity_log USING btree (team_id, action, created_at DESC);

-- INDEX public activity_log_team_action_entity_created_idx
CREATE INDEX activity_log_team_action_entity_created_idx ON public.activity_log USING btree (team_id, action, entity_id, created_at DESC);

-- INDEX public activity_log_team_created_at_idx
CREATE INDEX activity_log_team_created_at_idx ON public.activity_log USING btree (team_id, created_at DESC);

-- INDEX public activity_log_team_entity_created_idx
CREATE INDEX activity_log_team_entity_created_idx ON public.activity_log USING btree (team_id, entity_type, entity_id, created_at DESC);

-- INDEX public design_task_timer_sessions_one_active_per_task_idx
CREATE UNIQUE INDEX design_task_timer_sessions_one_active_per_task_idx ON public.design_task_timer_sessions USING btree (design_task_id) WHERE (paused_at IS NULL);

-- INDEX public design_task_timer_sessions_task_change_request_idx
CREATE INDEX design_task_timer_sessions_task_change_request_idx ON public.design_task_timer_sessions USING btree (design_task_id, change_request_id);

-- INDEX public design_task_timer_sessions_team_task_idx
CREATE INDEX design_task_timer_sessions_team_task_idx ON public.design_task_timer_sessions USING btree (team_id, design_task_id, started_at DESC);

-- INDEX public design_task_timer_sessions_user_idx
CREATE INDEX design_task_timer_sessions_user_idx ON public.design_task_timer_sessions USING btree (team_id, user_id, started_at DESC);

-- INDEX public idx_team_members_role
CREATE INDEX idx_team_members_role ON public.team_members USING btree (role);

-- INDEX public idx_team_members_team_id
CREATE INDEX idx_team_members_team_id ON public.team_members USING btree (team_id);

-- INDEX public idx_team_members_user_id
CREATE INDEX idx_team_members_user_id ON public.team_members USING btree (user_id);

-- INDEX public notifications_open_href_idx
CREATE INDEX notifications_open_href_idx ON public.notifications USING btree (href) WHERE (read_at IS NULL);

-- INDEX public notifications_user_created_at_idx
CREATE INDEX notifications_user_created_at_idx ON public.notifications USING btree (user_id, created_at DESC);

-- INDEX public notifications_user_created_idx
CREATE INDEX notifications_user_created_idx ON public.notifications USING btree (user_id, created_at DESC);

-- INDEX public notifications_user_read_at_idx
CREATE INDEX notifications_user_read_at_idx ON public.notifications USING btree (user_id, read_at);

-- INDEX public notifications_user_reminder_href_unique
CREATE UNIQUE INDEX notifications_user_reminder_href_unique ON public.notifications USING btree (user_id, href) WHERE ((href IS NOT NULL) AND (strpos(href, 'reminder='::text) > 0));

-- INDEX public notifications_user_unread_created_idx
CREATE INDEX notifications_user_unread_created_idx ON public.notifications USING btree (user_id, created_at DESC) WHERE (read_at IS NULL);

-- INDEX public push_subscriptions_active_idx
CREATE INDEX push_subscriptions_active_idx ON public.push_subscriptions USING btree (user_id) WHERE (disabled_at IS NULL);

-- INDEX public push_subscriptions_origin_idx
CREATE INDEX push_subscriptions_origin_idx ON public.push_subscriptions USING btree (origin) WHERE (disabled_at IS NULL);

-- INDEX public push_subscriptions_user_id_idx
CREATE INDEX push_subscriptions_user_id_idx ON public.push_subscriptions USING btree (user_id);

-- INDEX public team_members_team_access_role_idx
CREATE INDEX team_members_team_access_role_idx ON public.team_members USING btree (team_id, access_role);

-- INDEX public team_members_team_job_role_idx
CREATE INDEX team_members_team_job_role_idx ON public.team_members USING btree (team_id, job_role);

-- INDEX public team_members_team_user_idx
CREATE INDEX team_members_team_user_idx ON public.team_members USING btree (team_id, user_id);

-- INDEX public user_presence_team_seen_idx
CREATE INDEX user_presence_team_seen_idx ON public.user_presence USING btree (team_id, last_seen_at DESC);

-- INDEX tosho activity_log_archive_archived_at_idx
CREATE INDEX activity_log_archive_archived_at_idx ON tosho.activity_log_archive USING btree (archived_at DESC);

-- INDEX tosho activity_log_archive_team_action_created_idx
CREATE INDEX activity_log_archive_team_action_created_idx ON tosho.activity_log_archive USING btree (team_id, action, created_at DESC);

-- INDEX tosho activity_log_archive_team_entity_created_idx
CREATE INDEX activity_log_archive_team_entity_created_idx ON tosho.activity_log_archive USING btree (team_id, entity_type, entity_id, created_at DESC);

-- INDEX tosho admin_observability_snapshots_team_captured_idx
CREATE INDEX admin_observability_snapshots_team_captured_idx ON tosho.admin_observability_snapshots USING btree (team_id, captured_for_date DESC);

-- INDEX tosho ai_usage_workspace_created_idx
CREATE INDEX ai_usage_workspace_created_idx ON tosho.ai_usage USING btree (workspace_id, created_at DESC);

-- INDEX tosho ai_usage_workspace_user_idx
CREATE INDEX ai_usage_workspace_user_idx ON tosho.ai_usage USING btree (workspace_id, user_id);

-- INDEX tosho audit_log_actor_idx
CREATE INDEX audit_log_actor_idx ON tosho.audit_log USING btree (actor_user_id, created_at DESC);

-- INDEX tosho audit_log_entity_idx
CREATE INDEX audit_log_entity_idx ON tosho.audit_log USING btree (entity_type, entity_id, created_at DESC);

-- INDEX tosho audit_log_team_idx
CREATE INDEX audit_log_team_idx ON tosho.audit_log USING btree (team_id, created_at DESC);

-- INDEX tosho audit_log_workspace_idx
CREATE INDEX audit_log_workspace_idx ON tosho.audit_log USING btree (workspace_id, created_at DESC);

-- INDEX tosho backup_runs_workspace_section_finished_idx
CREATE INDEX backup_runs_workspace_section_finished_idx ON tosho.backup_runs USING btree (workspace_id, section, finished_at DESC);

-- INDEX tosho catalog_kinds_team_idx
CREATE INDEX catalog_kinds_team_idx ON tosho.catalog_kinds USING btree (team_id);

-- INDEX tosho catalog_kinds_type_idx
CREATE INDEX catalog_kinds_type_idx ON tosho.catalog_kinds USING btree (type_id);

-- INDEX tosho catalog_methods_directory_idx
CREATE INDEX catalog_methods_directory_idx ON tosho.catalog_methods USING btree (directory_id);

-- INDEX tosho catalog_methods_kind_directory_key
CREATE UNIQUE INDEX catalog_methods_kind_directory_key ON tosho.catalog_methods USING btree (kind_id, directory_id);

-- INDEX tosho catalog_methods_kind_idx
CREATE INDEX catalog_methods_kind_idx ON tosho.catalog_methods USING btree (kind_id);

-- INDEX tosho catalog_methods_team_idx
CREATE INDEX catalog_methods_team_idx ON tosho.catalog_methods USING btree (team_id);

-- INDEX tosho catalog_models_kind_idx
CREATE INDEX catalog_models_kind_idx ON tosho.catalog_models USING btree (kind_id);

-- INDEX tosho catalog_models_sku_trgm
CREATE INDEX catalog_models_sku_trgm ON tosho.catalog_models USING gin (((metadata ->> 'sku'::text)) public.gin_trgm_ops);

-- COMMENT tosho INDEX catalog_models_sku_trgm
COMMENT ON INDEX tosho.catalog_models_sku_trgm IS 'Пошук за ВЛАСНИМ артикулом моделі (REQ-178#p9). Пара до catalog_variants_sku_trgm: у 15 моделей із 71 артикул є, а варіантів немає — самих варіантів для пошуку замало.';

-- INDEX tosho catalog_models_team_idx
CREATE INDEX catalog_models_team_idx ON tosho.catalog_models USING btree (team_id);

-- INDEX tosho catalog_price_tiers_model_idx
CREATE INDEX catalog_price_tiers_model_idx ON tosho.catalog_price_tiers USING btree (model_id);

-- INDEX tosho catalog_types_team_idx
CREATE INDEX catalog_types_team_idx ON tosho.catalog_types USING btree (team_id);

-- INDEX tosho catalog_variants_model_idx
CREATE INDEX catalog_variants_model_idx ON tosho.catalog_variants USING btree (model_id);

-- INDEX tosho catalog_variants_model_name_key
CREATE UNIQUE INDEX catalog_variants_model_name_key ON tosho.catalog_variants USING btree (model_id, lower(name));

-- INDEX tosho catalog_variants_sku_trgm
CREATE INDEX catalog_variants_sku_trgm ON tosho.catalog_variants USING gin (sku public.gin_trgm_ops);

-- INDEX tosho catalog_variants_team_idx
CREATE INDEX catalog_variants_team_idx ON tosho.catalog_variants USING btree (team_id);

-- INDEX tosho commits_committed_at_idx
CREATE INDEX commits_committed_at_idx ON tosho.commits USING btree (committed_at DESC);

-- INDEX tosho company_pricing_rate_changes_ws_idx
CREATE INDEX company_pricing_rate_changes_ws_idx ON tosho.company_pricing_rate_changes USING btree (workspace_id, changed_at DESC);

-- INDEX tosho contract_revisions_status_idx
CREATE INDEX contract_revisions_status_idx ON tosho.contract_revisions USING btree (team_id, status, updated_at DESC);

-- INDEX tosho contract_revisions_team_order_idx
CREATE INDEX contract_revisions_team_order_idx ON tosho.contract_revisions USING btree (team_id, order_id, revision_number DESC);

-- INDEX tosho contractors_team_kind_name_idx
CREATE INDEX contractors_team_kind_name_idx ON tosho.contractors USING btree (team_id, kind, name);

-- INDEX tosho contractors_team_name_idx
CREATE INDEX contractors_team_name_idx ON tosho.contractors USING btree (team_id, name);

-- INDEX tosho contractors_team_services_idx
CREATE INDEX contractors_team_services_idx ON tosho.contractors USING btree (team_id, services);

-- INDEX tosho crm_contacts_created_by_idx
CREATE INDEX crm_contacts_created_by_idx ON tosho.crm_contacts USING btree (created_by);

-- INDEX tosho crm_contacts_workspace_email_uniq
CREATE UNIQUE INDEX crm_contacts_workspace_email_uniq ON tosho.crm_contacts USING btree (workspace_id, lower(email)) WHERE ((email IS NOT NULL) AND (btrim(email) <> ''::text));

-- INDEX tosho crm_contacts_workspace_idx
CREATE INDEX crm_contacts_workspace_idx ON tosho.crm_contacts USING btree (workspace_id);

-- INDEX tosho customer_contracts_customer_idx
CREATE INDEX customer_contracts_customer_idx ON tosho.customer_contracts USING btree (team_id, customer_id);

-- INDEX tosho customers_team_dropbox_client_path_idx
CREATE INDEX customers_team_dropbox_client_path_idx ON tosho.customers USING btree (team_id, dropbox_client_path);

-- INDEX tosho customers_team_legal_name_idx
CREATE INDEX customers_team_legal_name_idx ON tosho.customers USING btree (team_id, legal_name);

-- INDEX tosho customers_team_manager_user_idx
CREATE INDEX customers_team_manager_user_idx ON tosho.customers USING btree (team_id, manager_user_id);

-- INDEX tosho customers_team_name_idx
CREATE INDEX customers_team_name_idx ON tosho.customers USING btree (team_id, name);

-- INDEX tosho designer_pay_rates_lookup_idx
CREATE INDEX designer_pay_rates_lookup_idx ON tosho.employee_pay_rates USING btree (workspace_id, user_id, effective_from DESC);

-- INDEX tosho dev_news_seen_first_seen_idx
CREATE INDEX dev_news_seen_first_seen_idx ON tosho.dev_news_seen USING btree (first_seen_at);

-- INDEX tosho dev_requests_board_idx
CREATE INDEX dev_requests_board_idx ON tosho.dev_requests USING btree (team_id, status, created_at DESC);

-- INDEX tosho dev_requests_module_idx
CREATE INDEX dev_requests_module_idx ON tosho.dev_requests USING btree (team_id, module_key) WHERE (module_key IS NOT NULL);

-- INDEX tosho dev_requests_tg_message_key
CREATE UNIQUE INDEX dev_requests_tg_message_key ON tosho.dev_requests USING btree (tg_chat_id, tg_message_id) WHERE (tg_message_id IS NOT NULL);

-- INDEX tosho dev_requests_theme_idx
CREATE INDEX dev_requests_theme_idx ON tosho.dev_requests USING btree (team_id, theme) WHERE (theme IS NOT NULL);

-- INDEX tosho dev_requests_today_idx
CREATE INDEX dev_requests_today_idx ON tosho.dev_requests USING btree (team_id, today_by, today_at) WHERE (today_by IS NOT NULL);

-- INDEX tosho digest_log_created_idx
CREATE INDEX digest_log_created_idx ON tosho.digest_log USING btree (created_at DESC);

-- INDEX tosho digest_log_kind_date_uidx
CREATE UNIQUE INDEX digest_log_kind_date_uidx ON tosho.digest_log USING btree (kind, digest_date);

-- INDEX tosho entity_locks_expires_idx
CREATE INDEX entity_locks_expires_idx ON tosho.entity_locks USING btree (expires_at);

-- INDEX tosho entity_locks_team_entity_idx
CREATE INDEX entity_locks_team_entity_idx ON tosho.entity_locks USING btree (team_id, entity_type, entity_id);

-- INDEX tosho feature_adoption_user_idx
CREATE INDEX feature_adoption_user_idx ON tosho.feature_adoption USING btree (user_id);

-- INDEX tosho file_share_links_team_created_idx
CREATE INDEX file_share_links_team_created_idx ON tosho.file_share_links USING btree (team_id, created_at DESC);

-- INDEX tosho finance_accounts_team_idx
CREATE INDEX finance_accounts_team_idx ON tosho.finance_accounts USING btree (team_id, sort_order);

-- INDEX tosho finance_expense_allocations_expense_idx
CREATE INDEX finance_expense_allocations_expense_idx ON tosho.finance_expense_allocations USING btree (expense_id);

-- INDEX tosho finance_expense_allocations_quote_idx
CREATE INDEX finance_expense_allocations_quote_idx ON tosho.finance_expense_allocations USING btree (quote_id);

-- INDEX tosho finance_expense_allocations_team_idx
CREATE INDEX finance_expense_allocations_team_idx ON tosho.finance_expense_allocations USING btree (team_id);

-- INDEX tosho finance_expense_categories_team_idx
CREATE INDEX finance_expense_categories_team_idx ON tosho.finance_expense_categories USING btree (team_id, sort_order);

-- INDEX tosho finance_expense_monthly_amounts_event_idx
CREATE INDEX finance_expense_monthly_amounts_event_idx ON tosho.finance_expense_monthly_amounts USING btree (expense_id, entry_date, event_label) WHERE (event_label IS NOT NULL);

-- INDEX tosho finance_expense_monthly_amounts_expense_date_idx
CREATE INDEX finance_expense_monthly_amounts_expense_date_idx ON tosho.finance_expense_monthly_amounts USING btree (expense_id, entry_date);

-- INDEX tosho finance_expense_monthly_amounts_expense_idx
CREATE INDEX finance_expense_monthly_amounts_expense_idx ON tosho.finance_expense_monthly_amounts USING btree (expense_id, period);

-- INDEX tosho finance_expense_monthly_amounts_team_idx
CREATE INDEX finance_expense_monthly_amounts_team_idx ON tosho.finance_expense_monthly_amounts USING btree (team_id);

-- INDEX tosho finance_expense_monthly_amounts_vendor_idx
CREATE INDEX finance_expense_monthly_amounts_vendor_idx ON tosho.finance_expense_monthly_amounts USING btree (team_id, vendor) WHERE (vendor IS NOT NULL);

-- INDEX tosho finance_expenses_category_idx
CREATE INDEX finance_expenses_category_idx ON tosho.finance_expenses USING btree (category_id);

-- INDEX tosho finance_expenses_event_type_idx
CREATE INDEX finance_expenses_event_type_idx ON tosho.finance_expenses USING btree (team_id, event_type) WHERE (event_type IS NOT NULL);

-- INDEX tosho finance_expenses_next_charge_idx
CREATE INDEX finance_expenses_next_charge_idx ON tosho.finance_expenses USING btree (team_id, next_charge_date) WHERE (next_charge_date IS NOT NULL);

-- INDEX tosho finance_expenses_team_archived_idx
CREATE INDEX finance_expenses_team_archived_idx ON tosho.finance_expenses USING btree (team_id, archived_at);

-- INDEX tosho finance_expenses_team_idx
CREATE INDEX finance_expenses_team_idx ON tosho.finance_expenses USING btree (team_id, expense_date DESC);

-- INDEX tosho finance_invoices_customer_idx
CREATE INDEX finance_invoices_customer_idx ON tosho.finance_invoices USING btree (customer_id);

-- INDEX tosho finance_invoices_quote_idx
CREATE INDEX finance_invoices_quote_idx ON tosho.finance_invoices USING btree (quote_id);

-- INDEX tosho finance_invoices_team_idx
CREATE INDEX finance_invoices_team_idx ON tosho.finance_invoices USING btree (team_id, issue_date DESC);

-- INDEX tosho finance_legal_entities_team_idx
CREATE INDEX finance_legal_entities_team_idx ON tosho.finance_legal_entities USING btree (team_id, sort_order);

-- INDEX tosho finance_order_meta_team_idx
CREATE INDEX finance_order_meta_team_idx ON tosho.finance_order_meta USING btree (team_id);

-- INDEX tosho finance_payments_account_idx
CREATE INDEX finance_payments_account_idx ON tosho.finance_payments USING btree (account_id);

-- INDEX tosho finance_payments_order_active_idx
CREATE INDEX finance_payments_order_active_idx ON tosho.finance_payments USING btree (order_id) WHERE (cancelled_at IS NULL);

-- INDEX tosho finance_payments_quote_idx
CREATE INDEX finance_payments_quote_idx ON tosho.finance_payments USING btree (quote_id);

-- INDEX tosho finance_payments_team_idx
CREATE INDEX finance_payments_team_idx ON tosho.finance_payments USING btree (team_id, paid_at DESC);

-- INDEX tosho finance_payout_meta_team_period_idx
CREATE INDEX finance_payout_meta_team_period_idx ON tosho.finance_payout_meta USING btree (team_id, period);

-- INDEX tosho finance_taxes_due_idx
CREATE INDEX finance_taxes_due_idx ON tosho.finance_taxes USING btree (team_id, due_date);

-- INDEX tosho finance_taxes_team_idx
CREATE INDEX finance_taxes_team_idx ON tosho.finance_taxes USING btree (team_id, period DESC);

-- INDEX tosho idx_customers_name_trgm
CREATE INDEX idx_customers_name_trgm ON tosho.customers USING gin (name public.gin_trgm_ops);

-- INDEX tosho idx_customers_team_id
CREATE INDEX idx_customers_team_id ON tosho.customers USING btree (team_id);

-- INDEX tosho idx_qsh_created_at
CREATE INDEX idx_qsh_created_at ON tosho.quote_status_history USING btree (created_at DESC);

-- INDEX tosho idx_qsh_quote_id
CREATE INDEX idx_qsh_quote_id ON tosho.quote_status_history USING btree (quote_id);

-- INDEX tosho idx_qsh_team_id
CREATE INDEX idx_qsh_team_id ON tosho.quote_status_history USING btree (team_id);

-- INDEX tosho idx_quote_attachments_quote_id
CREATE INDEX idx_quote_attachments_quote_id ON tosho.quote_attachments USING btree (quote_id);

-- INDEX tosho idx_quote_attachments_team_id
CREATE INDEX idx_quote_attachments_team_id ON tosho.quote_attachments USING btree (team_id);

-- INDEX tosho idx_quote_comments_created_at
CREATE INDEX idx_quote_comments_created_at ON tosho.quote_comments USING btree (created_at DESC);

-- INDEX tosho idx_quote_comments_quote_id
CREATE INDEX idx_quote_comments_quote_id ON tosho.quote_comments USING btree (quote_id);

-- INDEX tosho idx_quote_comments_team_id
CREATE INDEX idx_quote_comments_team_id ON tosho.quote_comments USING btree (team_id);

-- INDEX tosho idx_quote_items_quote_id
CREATE INDEX idx_quote_items_quote_id ON tosho.quote_items USING btree (quote_id);

-- INDEX tosho idx_quote_items_team_id
CREATE INDEX idx_quote_items_team_id ON tosho.quote_items USING btree (team_id);

-- INDEX tosho idx_quotes_assigned_to
CREATE INDEX idx_quotes_assigned_to ON tosho.quotes USING btree (assigned_to);

-- INDEX tosho idx_quotes_comment_trgm
CREATE INDEX idx_quotes_comment_trgm ON tosho.quotes USING gin (comment public.gin_trgm_ops);

-- INDEX tosho idx_quotes_created_at
CREATE INDEX idx_quotes_created_at ON tosho.quotes USING btree (created_at DESC);

-- INDEX tosho idx_quotes_customer_id
CREATE INDEX idx_quotes_customer_id ON tosho.quotes USING btree (customer_id);

-- INDEX tosho idx_quotes_number_trgm
CREATE INDEX idx_quotes_number_trgm ON tosho.quotes USING gin (number public.gin_trgm_ops);

-- INDEX tosho idx_quotes_status
CREATE INDEX idx_quotes_status ON tosho.quotes USING btree (status);

-- INDEX tosho idx_quotes_team_id
CREATE INDEX idx_quotes_team_id ON tosho.quotes USING btree (team_id);

-- INDEX tosho idx_quotes_updated_at
CREATE INDEX idx_quotes_updated_at ON tosho.quotes USING btree (updated_at DESC);

-- INDEX tosho instagram_messages_client_uq
CREATE UNIQUE INDEX instagram_messages_client_uq ON tosho.instagram_messages USING btree (request_id, client_message_id) WHERE (client_message_id IS NOT NULL);

-- INDEX tosho instagram_messages_external_uq
CREATE UNIQUE INDEX instagram_messages_external_uq ON tosho.instagram_messages USING btree (team_id, external_id) WHERE (external_id IS NOT NULL);

-- INDEX tosho instagram_messages_request_idx
CREATE INDEX instagram_messages_request_idx ON tosho.instagram_messages USING btree (request_id, created_at);

-- INDEX tosho instagram_request_events_request_idx
CREATE INDEX instagram_request_events_request_idx ON tosho.instagram_request_events USING btree (request_id, created_at);

-- INDEX tosho instagram_requests_due_idx
CREATE INDEX instagram_requests_due_idx ON tosho.instagram_requests USING btree (handover_due_at) WHERE (handover_due_at IS NOT NULL);

-- INDEX tosho instagram_requests_team_recent_idx
CREATE INDEX instagram_requests_team_recent_idx ON tosho.instagram_requests USING btree (team_id, last_message_at DESC);

-- INDEX tosho instagram_requests_unassigned_idx
CREATE INDEX instagram_requests_unassigned_idx ON tosho.instagram_requests USING btree (team_id) WHERE ((kind = 'ad'::text) AND (assigned_user_id IS NULL));

-- INDEX tosho leads_team_company_name_idx
CREATE INDEX leads_team_company_name_idx ON tosho.leads USING btree (team_id, company_name);

-- INDEX tosho leads_team_email_idx
CREATE INDEX leads_team_email_idx ON tosho.leads USING btree (team_id, email);

-- INDEX tosho leads_team_manager_user_idx
CREATE INDEX leads_team_manager_user_idx ON tosho.leads USING btree (team_id, manager_user_id);

-- INDEX tosho marketing_visuals_team_status_idx
CREATE INDEX marketing_visuals_team_status_idx ON tosho.marketing_visuals USING btree (team_id, status);

-- INDEX tosho marketing_visuals_team_task_idx
CREATE INDEX marketing_visuals_team_task_idx ON tosho.marketing_visuals USING btree (team_id, design_task_id);

-- INDEX tosho member_seen_modules_user_idx
CREATE INDEX member_seen_modules_user_idx ON tosho.member_seen_modules USING btree (workspace_id, user_id);

-- INDEX tosho memberships_job_role_idx
CREATE INDEX memberships_job_role_idx ON tosho.memberships USING btree (job_role);

-- INDEX tosho memberships_user_idx
CREATE INDEX memberships_user_idx ON tosho.memberships USING btree (user_id);

-- INDEX tosho memberships_workspace_idx
CREATE INDEX memberships_workspace_idx ON tosho.memberships USING btree (workspace_id);

-- INDEX tosho memberships_workspace_user_uniq
CREATE UNIQUE INDEX memberships_workspace_user_uniq ON tosho.memberships USING btree (workspace_id, user_id);

-- INDEX tosho method_directory_team_norm_key
CREATE UNIQUE INDEX method_directory_team_norm_key ON tosho.method_directory USING btree (team_id, normalized_name);

-- INDEX tosho name_declensions_target_case_idx
CREATE INDEX name_declensions_target_case_idx ON tosho.name_declensions USING btree (target_case);

-- INDEX tosho notification_deliveries_created_idx
CREATE INDEX notification_deliveries_created_idx ON tosho.notification_deliveries USING btree (created_at DESC);

-- INDEX tosho notification_deliveries_notification_idx
CREATE INDEX notification_deliveries_notification_idx ON tosho.notification_deliveries USING btree (notification_id);

-- INDEX tosho notification_deliveries_user_idx
CREATE INDEX notification_deliveries_user_idx ON tosho.notification_deliveries USING btree (user_id, created_at DESC);

-- INDEX tosho order_approvals_one_pending
CREATE UNIQUE INDEX order_approvals_one_pending ON tosho.order_approvals USING btree (order_id, kind) WHERE (status = 'pending'::text);

-- INDEX tosho order_approvals_team_idx
CREATE INDEX order_approvals_team_idx ON tosho.order_approvals USING btree (team_id, order_id, requested_at DESC);

-- INDEX tosho order_document_dispatches_team_idx
CREATE INDEX order_document_dispatches_team_idx ON tosho.order_document_dispatches USING btree (team_id, order_id, created_at DESC);

-- INDEX tosho order_items_quote_item_uniq
CREATE UNIQUE INDEX order_items_quote_item_uniq ON tosho.order_items USING btree (quote_item_id) WHERE (quote_item_id IS NOT NULL);

-- INDEX tosho order_items_team_order_idx
CREATE INDEX order_items_team_order_idx ON tosho.order_items USING btree (team_id, order_id, "position");

-- INDEX tosho order_purchases_order_idx
CREATE INDEX order_purchases_order_idx ON tosho.order_purchases USING btree (order_id);

-- INDEX tosho order_purchases_pending_idx
CREATE INDEX order_purchases_pending_idx ON tosho.order_purchases USING btree (team_id) WHERE (received_on IS NULL);

-- INDEX tosho orders_invoice_number_entity_year_uniq
CREATE UNIQUE INDEX orders_invoice_number_entity_year_uniq ON tosho.orders USING btree (team_id, COALESCE(our_legal_entity_id, '00000000-0000-0000-0000-000000000000'::uuid), invoice_number, EXTRACT(year FROM invoice_date)) WHERE ((invoice_number IS NOT NULL) AND (invoice_date IS NOT NULL));

-- INDEX tosho orders_team_created_idx
CREATE INDEX orders_team_created_idx ON tosho.orders USING btree (team_id, created_at DESC);

-- INDEX tosho orders_team_quote_idx
CREATE INDEX orders_team_quote_idx ON tosho.orders USING btree (team_id, quote_id);

-- INDEX tosho payroll_entries_workspace_period_idx
CREATE INDEX payroll_entries_workspace_period_idx ON tosho.payroll_entries USING btree (workspace_id, period);

-- INDEX tosho product_update_reads_user_idx
CREATE INDEX product_update_reads_user_idx ON tosho.product_update_reads USING btree (user_id);

-- INDEX tosho product_updates_published_idx
CREATE INDEX product_updates_published_idx ON tosho.product_updates USING btree (published_at DESC);

-- INDEX tosho quote_attachments_quote_audience_idx
CREATE INDEX quote_attachments_quote_audience_idx ON tosho.quote_attachments USING btree (quote_id, audience, created_at DESC);

-- INDEX tosho quote_attachments_quote_created_idx
CREATE INDEX quote_attachments_quote_created_idx ON tosho.quote_attachments USING btree (quote_id, created_at DESC);

-- INDEX tosho quote_attachments_quote_item_idx
CREATE INDEX quote_attachments_quote_item_idx ON tosho.quote_attachments USING btree (quote_id, quote_item_id);

-- INDEX tosho quote_attachments_team_quote_created_idx
CREATE INDEX quote_attachments_team_quote_created_idx ON tosho.quote_attachments USING btree (team_id, quote_id, created_at DESC);

-- INDEX tosho quote_comments_reply_to_idx
CREATE INDEX quote_comments_reply_to_idx ON tosho.quote_comments USING btree (reply_to) WHERE (reply_to IS NOT NULL);

-- INDEX tosho quote_comments_thread_idx
CREATE INDEX quote_comments_thread_idx ON tosho.quote_comments USING btree (thread_key, created_at DESC);

-- INDEX tosho quote_item_runs_item_id_idx
CREATE INDEX quote_item_runs_item_id_idx ON tosho.quote_item_runs USING btree (quote_item_id);

-- INDEX tosho quote_item_runs_quote_id_idx
CREATE INDEX quote_item_runs_quote_id_idx ON tosho.quote_item_runs USING btree (quote_id);

-- INDEX tosho quote_item_runs_single_approved_per_item
CREATE UNIQUE INDEX quote_item_runs_single_approved_per_item ON tosho.quote_item_runs USING btree (quote_id, COALESCE(quote_item_id, '00000000-0000-0000-0000-000000000000'::uuid)) WHERE is_approved;

-- INDEX tosho quote_items_catalog_variant_idx
CREATE INDEX quote_items_catalog_variant_idx ON tosho.quote_items USING btree (catalog_variant_id) WHERE (catalog_variant_id IS NOT NULL);

-- INDEX tosho quote_items_quote_position_idx
CREATE INDEX quote_items_quote_position_idx ON tosho.quote_items USING btree (quote_id, "position");

-- INDEX tosho quote_items_team_quote_position_idx
CREATE INDEX quote_items_team_quote_position_idx ON tosho.quote_items USING btree (team_id, quote_id, "position");

-- INDEX tosho quote_run_income_changes_quote_idx
CREATE INDEX quote_run_income_changes_quote_idx ON tosho.quote_run_income_changes USING btree (quote_id, changed_at DESC);

-- INDEX tosho quote_run_income_changes_recent_idx
CREATE INDEX quote_run_income_changes_recent_idx ON tosho.quote_run_income_changes USING btree (team_id, changed_at DESC);

-- INDEX tosho quote_run_income_changes_run_author_idx
CREATE INDEX quote_run_income_changes_run_author_idx ON tosho.quote_run_income_changes USING btree (run_id, changed_by, changed_at DESC);

-- INDEX tosho quote_run_markup_approvals_one_pending_idx
CREATE UNIQUE INDEX quote_run_markup_approvals_one_pending_idx ON tosho.quote_run_markup_approvals USING btree (run_id) WHERE (status = 'pending'::text);

-- INDEX tosho quote_run_markup_approvals_quote_idx
CREATE INDEX quote_run_markup_approvals_quote_idx ON tosho.quote_run_markup_approvals USING btree (quote_id, requested_at DESC);

-- INDEX tosho quote_run_markup_approvals_run_idx
CREATE INDEX quote_run_markup_approvals_run_idx ON tosho.quote_run_markup_approvals USING btree (run_id, requested_at DESC);

-- INDEX tosho quote_set_items_quote_idx
CREATE INDEX quote_set_items_quote_idx ON tosho.quote_set_items USING btree (quote_id);

-- INDEX tosho quote_set_items_set_idx
CREATE INDEX quote_set_items_set_idx ON tosho.quote_set_items USING btree (quote_set_id, sort_order, created_at);

-- INDEX tosho quote_sets_team_customer_idx
CREATE INDEX quote_sets_team_customer_idx ON tosho.quote_sets USING btree (team_id, customer_id, created_at DESC);

-- INDEX tosho quotes_team_assigned_created_idx
CREATE INDEX quotes_team_assigned_created_idx ON tosho.quotes USING btree (team_id, assigned_to, created_at DESC);

-- INDEX tosho quotes_team_created_idx
CREATE INDEX quotes_team_created_idx ON tosho.quotes USING btree (team_id, created_at DESC);

-- INDEX tosho quotes_team_customer_created_idx
CREATE INDEX quotes_team_customer_created_idx ON tosho.quotes USING btree (team_id, customer_id, created_at DESC);

-- INDEX tosho quotes_team_status_created_idx
CREATE INDEX quotes_team_status_created_idx ON tosho.quotes USING btree (team_id, status, created_at DESC);

-- INDEX tosho releases_released_at_idx
CREATE INDEX releases_released_at_idx ON tosho.releases USING btree (released_at DESC);

-- INDEX tosho runtime_errors_team_created_idx
CREATE INDEX runtime_errors_team_created_idx ON tosho.runtime_errors USING btree (team_id, created_at DESC);

-- INDEX tosho runtime_errors_team_source_created_idx
CREATE INDEX runtime_errors_team_source_created_idx ON tosho.runtime_errors USING btree (team_id, source, created_at DESC);

-- INDEX tosho sample_stock_items_team_category_idx
CREATE INDEX sample_stock_items_team_category_idx ON tosho.sample_stock_items USING btree (team_id, category);

-- INDEX tosho sample_stock_items_team_identity_idx
CREATE UNIQUE INDEX sample_stock_items_team_identity_idx ON tosho.sample_stock_items USING btree (team_id, lower(name), COALESCE(sku, ''::text), COALESCE(color, ''::text));

-- INDEX tosho sample_stock_items_team_kind_idx
CREATE INDEX sample_stock_items_team_kind_idx ON tosho.sample_stock_items USING btree (team_id, stock_kind);

-- INDEX tosho sample_stock_items_team_name_idx
CREATE INDEX sample_stock_items_team_name_idx ON tosho.sample_stock_items USING btree (team_id, name);

-- INDEX tosho sample_stock_items_team_sku_idx
CREATE INDEX sample_stock_items_team_sku_idx ON tosho.sample_stock_items USING btree (team_id, sku);

-- INDEX tosho sample_stock_movements_team_item_created_idx
CREATE INDEX sample_stock_movements_team_item_created_idx ON tosho.sample_stock_movements USING btree (team_id, item_id, created_at DESC);

-- INDEX tosho saved_list_views_user_page_idx
CREATE INDEX saved_list_views_user_page_idx ON tosho.saved_list_views USING btree (user_id, page, created_at);

-- INDEX tosho schema_migrations_name_idx
CREATE INDEX schema_migrations_name_idx ON tosho.schema_migrations USING btree (name);

-- INDEX tosho site_listing_items_articles_idx
CREATE INDEX site_listing_items_articles_idx ON tosho.site_listing_items USING gin (articles);

-- INDEX tosho site_listing_items_team_supplier_idx
CREATE INDEX site_listing_items_team_supplier_idx ON tosho.site_listing_items USING btree (team_id, supplier_slug);

-- INDEX tosho supplier_products_article_trgm
CREATE INDEX supplier_products_article_trgm ON tosho.supplier_products USING gin (article public.gin_trgm_ops) WHERE (article IS NOT NULL);

-- INDEX tosho supplier_products_listing_idx
CREATE INDEX supplier_products_listing_idx ON tosho.supplier_products USING btree (supplier_slug, article) INCLUDE (name, is_active, team_id, vendor, category) WHERE (article IS NOT NULL);

-- INDEX tosho supplier_products_name_trgm
CREATE INDEX supplier_products_name_trgm ON tosho.supplier_products USING gin (name public.gin_trgm_ops);

-- INDEX tosho supplier_products_supplier_article_idx
CREATE INDEX supplier_products_supplier_article_idx ON tosho.supplier_products USING btree (supplier_slug, article) WHERE (article IS NOT NULL);

-- INDEX tosho supplier_products_supplier_idx
CREATE INDEX supplier_products_supplier_idx ON tosho.supplier_products USING btree (supplier_slug, is_active);

-- INDEX tosho supplier_products_url_idx
CREATE INDEX supplier_products_url_idx ON tosho.supplier_products USING btree (url) WHERE (url IS NOT NULL);

-- INDEX tosho support_feedback_request_message_user_idx
CREATE UNIQUE INDEX support_feedback_request_message_user_idx ON tosho.support_feedback USING btree (request_id, COALESCE(message_id, '00000000-0000-0000-0000-000000000000'::uuid), user_id);

-- INDEX tosho support_feedback_workspace_idx
CREATE INDEX support_feedback_workspace_idx ON tosho.support_feedback USING btree (workspace_id, created_at DESC);

-- INDEX tosho support_knowledge_items_embedding_idx
CREATE INDEX support_knowledge_items_embedding_idx ON tosho.support_knowledge_items USING ivfflat (embedding extensions.vector_cosine_ops) WITH (lists='32') WHERE (embedding IS NOT NULL);

-- INDEX tosho support_knowledge_items_workspace_slug_idx
CREATE UNIQUE INDEX support_knowledge_items_workspace_slug_idx ON tosho.support_knowledge_items USING btree (workspace_id, slug);

-- INDEX tosho support_knowledge_items_workspace_status_idx
CREATE INDEX support_knowledge_items_workspace_status_idx ON tosho.support_knowledge_items USING btree (workspace_id, status, updated_at DESC);

-- INDEX tosho support_messages_request_idx
CREATE INDEX support_messages_request_idx ON tosho.support_messages USING btree (request_id, created_at);

-- INDEX tosho support_messages_workspace_idx
CREATE INDEX support_messages_workspace_idx ON tosho.support_messages USING btree (workspace_id, created_at DESC);

-- INDEX tosho support_requests_assignee_idx
CREATE INDEX support_requests_assignee_idx ON tosho.support_requests USING btree (assignee_user_id, updated_at DESC);

-- INDEX tosho support_requests_created_by_idx
CREATE INDEX support_requests_created_by_idx ON tosho.support_requests USING btree (created_by, updated_at DESC);

-- INDEX tosho support_requests_team_status_idx
CREATE INDEX support_requests_team_status_idx ON tosho.support_requests USING btree (team_id, status, updated_at DESC);

-- INDEX tosho support_requests_workspace_idx
CREATE INDEX support_requests_workspace_idx ON tosho.support_requests USING btree (workspace_id, updated_at DESC);

-- INDEX tosho team_absence_events_absence_idx
CREATE INDEX team_absence_events_absence_idx ON tosho.team_absence_events USING btree (absence_id, created_at DESC);

-- INDEX tosho team_absences_workspace_range_idx
CREATE INDEX team_absences_workspace_range_idx ON tosho.team_absences USING btree (workspace_id, start_date, end_date);

-- INDEX tosho team_absences_workspace_status_idx
CREATE INDEX team_absences_workspace_status_idx ON tosho.team_absences USING btree (workspace_id, status, start_date, end_date);

-- INDEX tosho team_member_employment_events_user_idx
CREATE INDEX team_member_employment_events_user_idx ON tosho.team_member_employment_events USING btree (user_id, created_at DESC);

-- INDEX tosho team_member_employment_events_workspace_idx
CREATE INDEX team_member_employment_events_workspace_idx ON tosho.team_member_employment_events USING btree (workspace_id, created_at DESC);

-- INDEX tosho team_member_manager_rate_changes_recent_idx
CREATE INDEX team_member_manager_rate_changes_recent_idx ON tosho.team_member_manager_rate_changes USING btree (workspace_id, changed_at DESC);

-- INDEX tosho team_member_manager_rate_changes_user_idx
CREATE INDEX team_member_manager_rate_changes_user_idx ON tosho.team_member_manager_rate_changes USING btree (workspace_id, user_id, changed_at DESC);

-- INDEX tosho team_member_manager_rates_user_idx
CREATE INDEX team_member_manager_rates_user_idx ON tosho.team_member_manager_rates USING btree (user_id);

-- INDEX tosho team_member_manager_rates_workspace_idx
CREATE INDEX team_member_manager_rates_workspace_idx ON tosho.team_member_manager_rates USING btree (workspace_id);

-- INDEX tosho team_member_probation_events_user_idx
CREATE INDEX team_member_probation_events_user_idx ON tosho.team_member_probation_events USING btree (user_id, created_at DESC);

-- INDEX tosho team_member_probation_events_workspace_idx
CREATE INDEX team_member_probation_events_workspace_idx ON tosho.team_member_probation_events USING btree (workspace_id, created_at DESC);

-- INDEX tosho team_member_profiles_blocked_user_idx
CREATE INDEX team_member_profiles_blocked_user_idx ON tosho.team_member_profiles USING btree (user_id) WHERE (employment_status = ANY (ARRAY['inactive'::text, 'rejected'::text]));

-- INDEX tosho team_member_profiles_user_idx
CREATE INDEX team_member_profiles_user_idx ON tosho.team_member_profiles USING btree (user_id);

-- INDEX tosho team_member_profiles_workspace_idx
CREATE INDEX team_member_profiles_workspace_idx ON tosho.team_member_profiles USING btree (workspace_id);

-- INDEX tosho team_work_schedules_workspace_user_idx
CREATE INDEX team_work_schedules_workspace_user_idx ON tosho.team_work_schedules USING btree (workspace_id, user_id, effective_from DESC);

-- INDEX tosho telegram_link_tokens_expires_idx
CREATE INDEX telegram_link_tokens_expires_idx ON tosho.telegram_link_tokens USING btree (expires_at) WHERE (used_at IS NULL);

-- INDEX tosho telegram_link_tokens_user_id_idx
CREATE INDEX telegram_link_tokens_user_id_idx ON tosho.telegram_link_tokens USING btree (user_id);

-- INDEX tosho thread_reactions_message_idx
CREATE INDEX thread_reactions_message_idx ON tosho.thread_reactions USING btree (message_id);

-- INDEX tosho uq_quotes_team_number
CREATE UNIQUE INDEX uq_quotes_team_number ON tosho.quotes USING btree (team_id, number);

-- INDEX tosho user_activity_daily_team_day_idx
CREATE INDEX user_activity_daily_team_day_idx ON tosho.user_activity_daily USING btree (team_id, day DESC);

-- INDEX tosho user_activity_daily_ws_day_idx
CREATE INDEX user_activity_daily_ws_day_idx ON tosho.user_activity_daily USING btree (workspace_id, day DESC);

-- INDEX tosho user_notification_settings_chat_id_idx
CREATE INDEX user_notification_settings_chat_id_idx ON tosho.user_notification_settings USING btree (telegram_chat_id) WHERE (telegram_chat_id IS NOT NULL);

-- INDEX tosho vchasno_documents_crmdoc_idx
CREATE INDEX vchasno_documents_crmdoc_idx ON tosho.vchasno_documents USING btree (crm_doc_id);

-- INDEX tosho vchasno_documents_customer_idx
CREATE INDEX vchasno_documents_customer_idx ON tosho.vchasno_documents USING btree (customer_id);

-- INDEX tosho vchasno_documents_team_idx
CREATE INDEX vchasno_documents_team_idx ON tosho.vchasno_documents USING btree (team_id, created_at DESC);

-- INDEX tosho vchasno_documents_vdoc_idx
CREATE INDEX vchasno_documents_vdoc_idx ON tosho.vchasno_documents USING btree (vchasno_document_id);

-- INDEX tosho workspace_invites_email_idx
CREATE INDEX workspace_invites_email_idx ON tosho.workspace_invites USING btree (email);

-- INDEX tosho workspace_invites_token_idx
CREATE INDEX workspace_invites_token_idx ON tosho.workspace_invites USING btree (token);

-- INDEX tosho workspace_invites_unique_active_per_email
CREATE UNIQUE INDEX workspace_invites_unique_active_per_email ON tosho.workspace_invites USING btree (workspace_id, lower(email)) WHERE (accepted_at IS NULL);

-- INDEX tosho workspace_invites_workspace_id_idx
CREATE INDEX workspace_invites_workspace_id_idx ON tosho.workspace_invites USING btree (workspace_id);

-- INDEX tosho workspaces_created_by_idx
CREATE INDEX workspaces_created_by_idx ON tosho.workspaces USING btree (created_by);

-- TRIGGER public activity_log activity_log_auto_close_design_notifications
CREATE TRIGGER activity_log_auto_close_design_notifications AFTER UPDATE OF metadata ON public.activity_log FOR EACH ROW WHEN (((old.action = 'design_task'::text) AND ((old.metadata ->> 'status'::text) = ANY (ARRAY['pm_review'::text, 'client_review'::text])) AND ((new.metadata ->> 'status'::text) IS DISTINCT FROM (old.metadata ->> 'status'::text)))) EXECUTE FUNCTION tosho.auto_close_design_review_notifications();

-- TRIGGER public activity_log activity_log_guard_design_task_party
CREATE TRIGGER activity_log_guard_design_task_party BEFORE UPDATE OF metadata ON public.activity_log FOR EACH ROW WHEN ((new.action = 'design_task'::text)) EXECUTE FUNCTION public.guard_design_task_party_revert();

-- TRIGGER public design_task_timer_sessions design_task_timer_stamp_server_time
CREATE TRIGGER design_task_timer_stamp_server_time BEFORE INSERT OR UPDATE ON public.design_task_timer_sessions FOR EACH ROW EXECUTE FUNCTION public.design_task_timer_stamp_server_time();

-- TRIGGER public push_subscriptions push_subscriptions_set_updated_at
CREATE TRIGGER push_subscriptions_set_updated_at BEFORE UPDATE ON public.push_subscriptions FOR EACH ROW EXECUTE FUNCTION public.set_push_subscriptions_updated_at();

-- TRIGGER public activity_log trg_design_task_lock_activity_log
CREATE TRIGGER trg_design_task_lock_activity_log BEFORE DELETE OR UPDATE ON public.activity_log FOR EACH ROW EXECUTE FUNCTION public.assert_design_task_lock_on_activity_log();

-- TRIGGER public user_presence user_presence_stamp_server_time
CREATE TRIGGER user_presence_stamp_server_time BEFORE INSERT OR UPDATE ON public.user_presence FOR EACH ROW EXECUTE FUNCTION public.user_presence_stamp_server_time();

-- TRIGGER tosho catalog_models audit_catalog_models
CREATE TRIGGER audit_catalog_models AFTER INSERT OR DELETE OR UPDATE ON tosho.catalog_models FOR EACH ROW EXECUTE FUNCTION tosho.audit_row_change('catalog_model');

-- TRIGGER tosho customers audit_customers
CREATE TRIGGER audit_customers AFTER INSERT OR DELETE OR UPDATE ON tosho.customers FOR EACH ROW EXECUTE FUNCTION tosho.audit_row_change('customer');

-- TRIGGER tosho leads audit_leads
CREATE TRIGGER audit_leads AFTER INSERT OR DELETE OR UPDATE ON tosho.leads FOR EACH ROW EXECUTE FUNCTION tosho.audit_row_change('lead');

-- TRIGGER tosho order_items audit_order_items
CREATE TRIGGER audit_order_items AFTER INSERT OR DELETE OR UPDATE ON tosho.order_items FOR EACH ROW EXECUTE FUNCTION tosho.audit_row_change('order_item');

-- TRIGGER tosho orders audit_orders
CREATE TRIGGER audit_orders AFTER INSERT OR DELETE OR UPDATE ON tosho.orders FOR EACH ROW EXECUTE FUNCTION tosho.audit_row_change('order');

-- TRIGGER tosho quote_items audit_quote_items
CREATE TRIGGER audit_quote_items AFTER INSERT OR DELETE OR UPDATE ON tosho.quote_items FOR EACH ROW EXECUTE FUNCTION tosho.audit_row_change('quote_item');

-- TRIGGER tosho quotes audit_quotes
CREATE TRIGGER audit_quotes AFTER INSERT OR DELETE OR UPDATE ON tosho.quotes FOR EACH ROW EXECUTE FUNCTION tosho.audit_row_change('quote');

-- TRIGGER tosho team_member_profiles audit_team_member_profiles
CREATE TRIGGER audit_team_member_profiles AFTER INSERT OR DELETE OR UPDATE ON tosho.team_member_profiles FOR EACH ROW EXECUTE FUNCTION tosho.audit_row_change('team_member_profile');

-- TRIGGER tosho catalog_methods catalog_methods_bind_directory
CREATE TRIGGER catalog_methods_bind_directory BEFORE INSERT OR UPDATE ON tosho.catalog_methods FOR EACH ROW EXECUTE FUNCTION tosho.catalog_methods_bind_directory();

-- TRIGGER tosho catalog_models catalog_models_sync_variants
CREATE TRIGGER catalog_models_sync_variants AFTER INSERT OR UPDATE OF metadata, team_id ON tosho.catalog_models FOR EACH ROW EXECUTE FUNCTION tosho.sync_catalog_variants();

-- TRIGGER tosho company_pricing_rates company_pricing_rates_audit
CREATE TRIGGER company_pricing_rates_audit AFTER INSERT OR UPDATE ON tosho.company_pricing_rates FOR EACH ROW EXECUTE FUNCTION tosho.log_company_pricing_rate_change();

-- TRIGGER tosho contract_revisions contract_revisions_touch_updated_at
CREATE TRIGGER contract_revisions_touch_updated_at BEFORE UPDATE ON tosho.contract_revisions FOR EACH ROW EXECUTE FUNCTION tosho.touch_contract_revisions_updated_at();

-- TRIGGER tosho customers customers_sync_quote_customer_name
CREATE TRIGGER customers_sync_quote_customer_name AFTER UPDATE OF name ON tosho.customers FOR EACH ROW EXECUTE FUNCTION tosho.sync_quote_customer_name();

-- TRIGGER tosho memberships ensure_user_profile_on_membership
CREATE TRIGGER ensure_user_profile_on_membership AFTER INSERT ON tosho.memberships FOR EACH ROW EXECUTE FUNCTION tosho.ensure_user_profile();

-- TRIGGER tosho entity_locks entity_locks_broadcast_changed
CREATE TRIGGER entity_locks_broadcast_changed AFTER INSERT OR DELETE OR UPDATE ON tosho.entity_locks FOR EACH ROW EXECUTE FUNCTION tosho.broadcast_entity_lock_changed();

-- TRIGGER tosho finance_accounts finance_accounts_touch
CREATE TRIGGER finance_accounts_touch BEFORE UPDATE ON tosho.finance_accounts FOR EACH ROW EXECUTE FUNCTION tosho.finance_touch_updated_at();

-- TRIGGER tosho finance_expense_categories finance_expense_categories_touch
CREATE TRIGGER finance_expense_categories_touch BEFORE UPDATE ON tosho.finance_expense_categories FOR EACH ROW EXECUTE FUNCTION tosho.finance_touch_updated_at();

-- TRIGGER tosho finance_expense_monthly_amounts finance_expense_monthly_amounts_touch
CREATE TRIGGER finance_expense_monthly_amounts_touch BEFORE UPDATE ON tosho.finance_expense_monthly_amounts FOR EACH ROW EXECUTE FUNCTION tosho.finance_touch_updated_at();

-- TRIGGER tosho finance_expenses finance_expenses_purchase_guard
CREATE TRIGGER finance_expenses_purchase_guard BEFORE DELETE OR UPDATE ON tosho.finance_expenses FOR EACH ROW EXECUTE FUNCTION tosho.finance_expenses_purchase_guard();

-- TRIGGER tosho finance_expenses finance_expenses_touch
CREATE TRIGGER finance_expenses_touch BEFORE UPDATE ON tosho.finance_expenses FOR EACH ROW EXECUTE FUNCTION tosho.finance_touch_updated_at();

-- TRIGGER tosho finance_invoices finance_invoices_touch
CREATE TRIGGER finance_invoices_touch BEFORE UPDATE ON tosho.finance_invoices FOR EACH ROW EXECUTE FUNCTION tosho.finance_touch_updated_at();

-- TRIGGER tosho finance_legal_entities finance_legal_entities_touch
CREATE TRIGGER finance_legal_entities_touch BEFORE UPDATE ON tosho.finance_legal_entities FOR EACH ROW EXECUTE FUNCTION tosho.finance_touch_updated_at();

-- TRIGGER tosho finance_order_meta finance_order_meta_touch
CREATE TRIGGER finance_order_meta_touch BEFORE UPDATE ON tosho.finance_order_meta FOR EACH ROW EXECUTE FUNCTION tosho.finance_touch_updated_at();

-- TRIGGER tosho finance_payments finance_payments_auto_close_notifications
CREATE TRIGGER finance_payments_auto_close_notifications AFTER INSERT ON tosho.finance_payments FOR EACH ROW WHEN (((new.order_id IS NOT NULL) AND (new.cancelled_at IS NULL))) EXECUTE FUNCTION tosho.auto_close_payment_check_notifications();

-- TRIGGER tosho finance_payments finance_payments_guard_delete
CREATE TRIGGER finance_payments_guard_delete BEFORE DELETE ON tosho.finance_payments FOR EACH ROW EXECUTE FUNCTION tosho.finance_payments_guard_delete();

-- TRIGGER tosho finance_payments finance_payments_guard_update
CREATE TRIGGER finance_payments_guard_update BEFORE UPDATE ON tosho.finance_payments FOR EACH ROW EXECUTE FUNCTION tosho.finance_payments_guard_update();

-- TRIGGER tosho finance_payments finance_payments_link_order
CREATE TRIGGER finance_payments_link_order BEFORE INSERT OR UPDATE OF quote_id, order_id ON tosho.finance_payments FOR EACH ROW EXECUTE FUNCTION tosho.finance_payments_link_order();

-- TRIGGER tosho finance_payments finance_payments_sync_order
CREATE TRIGGER finance_payments_sync_order AFTER INSERT OR DELETE OR UPDATE OF amount, order_id, cancelled_at ON tosho.finance_payments FOR EACH ROW EXECUTE FUNCTION tosho.finance_payments_sync_order();

-- TRIGGER tosho finance_payments finance_payments_touch
CREATE TRIGGER finance_payments_touch BEFORE UPDATE ON tosho.finance_payments FOR EACH ROW EXECUTE FUNCTION tosho.finance_touch_updated_at();

-- TRIGGER tosho finance_payout_meta finance_payout_meta_touch
CREATE TRIGGER finance_payout_meta_touch BEFORE UPDATE ON tosho.finance_payout_meta FOR EACH ROW EXECUTE FUNCTION tosho.finance_touch_updated_at();

-- TRIGGER tosho finance_taxes finance_taxes_touch
CREATE TRIGGER finance_taxes_touch BEFORE UPDATE ON tosho.finance_taxes FOR EACH ROW EXECUTE FUNCTION tosho.finance_touch_updated_at();

-- TRIGGER tosho team_member_profiles guard_employment_status_resurrection
CREATE TRIGGER guard_employment_status_resurrection BEFORE UPDATE ON tosho.team_member_profiles FOR EACH ROW EXECUTE FUNCTION tosho.guard_employment_status_resurrection();

-- TRIGGER tosho instagram_messages instagram_messages_broadcast_changed
CREATE TRIGGER instagram_messages_broadcast_changed AFTER INSERT OR UPDATE ON tosho.instagram_messages FOR EACH ROW EXECUTE FUNCTION tosho.broadcast_instagram_requests_changed();

-- TRIGGER tosho instagram_requests instagram_requests_broadcast_changed
CREATE TRIGGER instagram_requests_broadcast_changed AFTER INSERT OR DELETE OR UPDATE ON tosho.instagram_requests FOR EACH ROW EXECUTE FUNCTION tosho.broadcast_instagram_requests_changed();

-- TRIGGER tosho leads leads_sync_quote_customer_name
CREATE TRIGGER leads_sync_quote_customer_name AFTER UPDATE OF company_name ON tosho.leads FOR EACH ROW EXECUTE FUNCTION tosho.sync_quote_customer_name();

-- TRIGGER tosho method_directory method_directory_sync_name
CREATE TRIGGER method_directory_sync_name AFTER UPDATE ON tosho.method_directory FOR EACH ROW EXECUTE FUNCTION tosho.method_directory_sync_name();

-- TRIGGER tosho method_directory method_directory_touch
CREATE TRIGGER method_directory_touch BEFORE UPDATE ON tosho.method_directory FOR EACH ROW EXECUTE FUNCTION tosho.method_directory_touch();

-- TRIGGER tosho name_declensions name_declensions_touch_updated_at
CREATE TRIGGER name_declensions_touch_updated_at BEFORE UPDATE ON tosho.name_declensions FOR EACH ROW EXECUTE FUNCTION tosho.touch_name_declensions_updated_at();

-- TRIGGER tosho nova_poshta_settings nova_poshta_settings_set_updated_at
CREATE TRIGGER nova_poshta_settings_set_updated_at BEFORE UPDATE ON tosho.nova_poshta_settings FOR EACH ROW EXECUTE FUNCTION tosho.set_nova_poshta_settings_updated_at();

-- TRIGGER tosho order_approvals order_approvals_auto_close_notifications
CREATE TRIGGER order_approvals_auto_close_notifications AFTER UPDATE OF status ON tosho.order_approvals FOR EACH ROW WHEN (((old.status = 'pending'::text) AND (new.status <> 'pending'::text))) EXECUTE FUNCTION tosho.auto_close_order_approval_notifications();

-- TRIGGER tosho order_approvals order_approvals_flow
CREATE TRIGGER order_approvals_flow BEFORE INSERT OR UPDATE ON tosho.order_approvals FOR EACH ROW EXECUTE FUNCTION tosho.enforce_order_approval_flow();

-- TRIGGER tosho order_document_dispatches order_document_dispatches_stamp
CREATE TRIGGER order_document_dispatches_stamp BEFORE INSERT ON tosho.order_document_dispatches FOR EACH ROW EXECUTE FUNCTION tosho.stamp_order_document_dispatch();

-- TRIGGER tosho order_items order_items_guard_delete
CREATE TRIGGER order_items_guard_delete BEFORE DELETE ON tosho.order_items FOR EACH ROW EXECUTE FUNCTION tosho.guard_order_item_delete();

-- TRIGGER tosho order_items order_items_guard_document_name
CREATE TRIGGER order_items_guard_document_name BEFORE UPDATE OF document_name ON tosho.order_items FOR EACH ROW EXECUTE FUNCTION tosho.order_items_guard_document_name();

-- TRIGGER tosho order_items order_items_guard_insert
CREATE TRIGGER order_items_guard_insert BEFORE INSERT ON tosho.order_items FOR EACH ROW EXECUTE FUNCTION tosho.order_items_guard_insert();

-- TRIGGER tosho order_items order_items_guard_money
CREATE TRIGGER order_items_guard_money BEFORE UPDATE OF qty, unit_price, line_total ON tosho.order_items FOR EACH ROW WHEN (((old.qty IS DISTINCT FROM new.qty) OR (old.unit_price IS DISTINCT FROM new.unit_price) OR (old.line_total IS DISTINCT FROM new.line_total))) EXECUTE FUNCTION tosho.guard_order_money();

-- TRIGGER tosho order_purchases order_purchases_guard_delete
CREATE TRIGGER order_purchases_guard_delete BEFORE DELETE ON tosho.order_purchases FOR EACH ROW EXECUTE FUNCTION tosho.order_purchases_guard_delete();

-- TRIGGER tosho order_purchases order_purchases_touch
CREATE TRIGGER order_purchases_touch BEFORE UPDATE ON tosho.order_purchases FOR EACH ROW EXECUTE FUNCTION tosho.finance_touch_updated_at();

-- TRIGGER tosho orders orders_auto_close_invoice_notifications
CREATE TRIGGER orders_auto_close_invoice_notifications AFTER UPDATE OF invoice_number, invoice_return_note ON tosho.orders FOR EACH ROW WHEN ((((new.invoice_number IS NOT NULL) AND (old.invoice_number IS NULL)) OR ((new.invoice_return_note IS NOT NULL) AND (old.invoice_return_note IS NULL)))) EXECUTE FUNCTION tosho.auto_close_invoice_request_notifications();

-- TRIGGER tosho orders orders_closing_document_number
CREATE TRIGGER orders_closing_document_number BEFORE UPDATE OF act_number, act_date, waybill_number, waybill_date ON tosho.orders FOR EACH ROW EXECUTE FUNCTION tosho.enforce_order_closing_document_number();

-- TRIGGER tosho orders orders_document_numbers
CREATE TRIGGER orders_document_numbers BEFORE UPDATE OF contract_created_at, specification_created_at ON tosho.orders FOR EACH ROW EXECUTE FUNCTION tosho.assign_order_document_numbers();

-- TRIGGER tosho orders orders_guard_total
CREATE TRIGGER orders_guard_total BEFORE UPDATE OF total ON tosho.orders FOR EACH ROW WHEN ((old.total IS DISTINCT FROM new.total)) EXECUTE FUNCTION tosho.guard_order_money();

-- TRIGGER tosho orders orders_insert_marks
CREATE TRIGGER orders_insert_marks BEFORE INSERT ON tosho.orders FOR EACH ROW EXECUTE FUNCTION tosho.guard_order_insert_marks();

-- TRIGGER tosho orders orders_invoice_flow
CREATE TRIGGER orders_invoice_flow BEFORE UPDATE ON tosho.orders FOR EACH ROW EXECUTE FUNCTION tosho.enforce_order_invoice_flow();

-- TRIGGER tosho orders orders_payment_basis_sync
CREATE TRIGGER orders_payment_basis_sync AFTER UPDATE OF total, prepayment_pct, payment_terms, quote_id ON tosho.orders FOR EACH ROW WHEN (((old.total IS DISTINCT FROM new.total) OR (old.prepayment_pct IS DISTINCT FROM new.prepayment_pct) OR (old.payment_terms IS DISTINCT FROM new.payment_terms) OR (old.quote_id IS DISTINCT FROM new.quote_id))) EXECUTE FUNCTION tosho.orders_payment_basis_sync();

-- TRIGGER tosho orders orders_payment_status_guard
CREATE TRIGGER orders_payment_status_guard BEFORE UPDATE OF payment_status ON tosho.orders FOR EACH ROW WHEN ((old.payment_status IS DISTINCT FROM new.payment_status)) EXECUTE FUNCTION tosho.guard_order_payment_status();

-- TRIGGER tosho orders orders_purchases_none_guard
CREATE TRIGGER orders_purchases_none_guard BEFORE INSERT OR UPDATE OF purchases_none_at, purchases_none_by ON tosho.orders FOR EACH ROW EXECUTE FUNCTION tosho.orders_purchases_none_guard();

-- TRIGGER tosho orders orders_signature_marks
CREATE TRIGGER orders_signature_marks BEFORE UPDATE ON tosho.orders FOR EACH ROW EXECUTE FUNCTION tosho.stamp_order_signature_marks();

-- TRIGGER tosho orders orders_waybill_purchase_gate
CREATE TRIGGER orders_waybill_purchase_gate BEFORE UPDATE OF waybill_number, closing_document ON tosho.orders FOR EACH ROW EXECUTE FUNCTION tosho.orders_waybill_purchase_gate();

-- TRIGGER tosho payroll_entries payroll_entries_touch_updated_at
CREATE TRIGGER payroll_entries_touch_updated_at BEFORE UPDATE ON tosho.payroll_entries FOR EACH ROW EXECUTE FUNCTION tosho.touch_payroll_entries_updated_at();

-- TRIGGER tosho quote_comments quote_comments_broadcast_changed
CREATE TRIGGER quote_comments_broadcast_changed AFTER INSERT ON tosho.quote_comments FOR EACH ROW EXECUTE FUNCTION tosho.broadcast_thread_changed();

-- TRIGGER tosho quote_comments quote_comments_fill_thread_key
CREATE TRIGGER quote_comments_fill_thread_key BEFORE INSERT ON tosho.quote_comments FOR EACH ROW EXECUTE FUNCTION tosho.fill_quote_comment_thread_key();

-- TRIGGER tosho quote_item_runs quote_item_runs_freeze_markup_while_pending
CREATE TRIGGER quote_item_runs_freeze_markup_while_pending BEFORE UPDATE ON tosho.quote_item_runs FOR EACH ROW EXECUTE FUNCTION tosho.freeze_quote_run_markup_while_pending();

-- TRIGGER tosho quote_item_runs quote_item_runs_income_audit
CREATE TRIGGER quote_item_runs_income_audit AFTER INSERT OR UPDATE ON tosho.quote_item_runs FOR EACH ROW EXECUTE FUNCTION tosho.log_run_income_change();

-- TRIGGER tosho quote_item_runs quote_item_runs_price_field_access
CREATE TRIGGER quote_item_runs_price_field_access BEFORE INSERT OR UPDATE ON tosho.quote_item_runs FOR EACH ROW EXECUTE FUNCTION tosho.enforce_quote_run_price_field_access();

-- TRIGGER tosho quote_run_markup_approvals quote_run_markup_approvals_auto_close_notifications
CREATE TRIGGER quote_run_markup_approvals_auto_close_notifications AFTER UPDATE OF status ON tosho.quote_run_markup_approvals FOR EACH ROW WHEN (((old.status = 'pending'::text) AND (new.status <> 'pending'::text))) EXECUTE FUNCTION tosho.auto_close_markup_request_notifications();

-- TRIGGER tosho quote_run_markup_approvals quote_run_markup_approvals_flow
CREATE TRIGGER quote_run_markup_approvals_flow BEFORE INSERT OR UPDATE ON tosho.quote_run_markup_approvals FOR EACH ROW EXECUTE FUNCTION tosho.enforce_quote_markup_approval_flow();

-- TRIGGER tosho quotes quotes_status_history_trg
CREATE TRIGGER quotes_status_history_trg AFTER UPDATE ON tosho.quotes FOR EACH ROW WHEN ((old.status IS DISTINCT FROM new.status)) EXECUTE FUNCTION tosho.quotes_status_history_log();

-- TRIGGER tosho quotes quotes_status_stamp_trg
CREATE TRIGGER quotes_status_stamp_trg BEFORE UPDATE ON tosho.quotes FOR EACH ROW WHEN ((old.status IS DISTINCT FROM new.status)) EXECUTE FUNCTION tosho.quotes_status_stamp();

-- TRIGGER tosho role_module_defaults role_module_defaults_audit
CREATE TRIGGER role_module_defaults_audit AFTER INSERT OR DELETE OR UPDATE ON tosho.role_module_defaults FOR EACH ROW EXECUTE FUNCTION tosho.log_role_module_defaults_change();

-- TRIGGER tosho role_module_defaults role_module_defaults_touch_updated_at
CREATE TRIGGER role_module_defaults_touch_updated_at BEFORE UPDATE ON tosho.role_module_defaults FOR EACH ROW EXECUTE FUNCTION tosho.touch_role_module_defaults_updated_at();

-- TRIGGER tosho sample_stock_items sample_stock_items_touch_updated_at
CREATE TRIGGER sample_stock_items_touch_updated_at BEFORE UPDATE ON tosho.sample_stock_items FOR EACH ROW EXECUTE FUNCTION tosho.touch_sample_stock_items_updated_at();

-- TRIGGER tosho site_listing_items site_listing_items_touch
CREATE TRIGGER site_listing_items_touch BEFORE UPDATE ON tosho.site_listing_items FOR EACH ROW EXECUTE FUNCTION tosho.touch_site_listing_items_updated_at();

-- TRIGGER tosho site_listing_settings site_listing_settings_stamp
CREATE TRIGGER site_listing_settings_stamp BEFORE INSERT OR UPDATE ON tosho.site_listing_settings FOR EACH ROW EXECUTE FUNCTION tosho.stamp_site_listing_settings();

-- TRIGGER tosho support_knowledge_items support_knowledge_items_touch_updated_at
CREATE TRIGGER support_knowledge_items_touch_updated_at BEFORE UPDATE ON tosho.support_knowledge_items FOR EACH ROW EXECUTE FUNCTION tosho.touch_support_updated_at();

-- TRIGGER tosho support_messages support_messages_touch_request
CREATE TRIGGER support_messages_touch_request AFTER INSERT ON tosho.support_messages FOR EACH ROW EXECUTE FUNCTION tosho.touch_support_request_from_message();

-- TRIGGER tosho support_requests support_requests_touch_updated_at
CREATE TRIGGER support_requests_touch_updated_at BEFORE UPDATE ON tosho.support_requests FOR EACH ROW EXECUTE FUNCTION tosho.touch_support_updated_at();

-- TRIGGER tosho team_absence_quotas team_absence_quotas_touch_updated_at
CREATE TRIGGER team_absence_quotas_touch_updated_at BEFORE UPDATE ON tosho.team_absence_quotas FOR EACH ROW EXECUTE FUNCTION tosho.touch_team_absence_quotas_updated_at();

-- TRIGGER tosho team_absences team_absences_guard_duplicate
CREATE TRIGGER team_absences_guard_duplicate BEFORE INSERT OR UPDATE OF start_date, end_date, kind, status ON tosho.team_absences FOR EACH ROW EXECUTE FUNCTION tosho.guard_team_absence_duplicate();

-- TRIGGER tosho team_absences team_absences_guard_self_insert
CREATE TRIGGER team_absences_guard_self_insert BEFORE INSERT ON tosho.team_absences FOR EACH ROW EXECUTE FUNCTION tosho.guard_team_absence_self_insert();

-- TRIGGER tosho team_absences team_absences_guard_self_update
CREATE TRIGGER team_absences_guard_self_update BEFORE UPDATE ON tosho.team_absences FOR EACH ROW EXECUTE FUNCTION tosho.guard_team_absence_self_update();

-- TRIGGER tosho team_absences team_absences_touch_updated_at
CREATE TRIGGER team_absences_touch_updated_at BEFORE UPDATE ON tosho.team_absences FOR EACH ROW EXECUTE FUNCTION tosho.touch_team_absences_updated_at();

-- TRIGGER tosho team_member_manager_rates team_member_manager_rates_audit
CREATE TRIGGER team_member_manager_rates_audit AFTER INSERT OR UPDATE ON tosho.team_member_manager_rates FOR EACH ROW EXECUTE FUNCTION tosho.log_manager_rate_change();

-- TRIGGER tosho team_member_manager_rates team_member_manager_rates_touch_updated_at
CREATE TRIGGER team_member_manager_rates_touch_updated_at BEFORE UPDATE ON tosho.team_member_manager_rates FOR EACH ROW EXECUTE FUNCTION tosho.touch_team_member_manager_rates_updated_at();

-- TRIGGER tosho team_member_profiles team_member_profiles_touch_updated_at
CREATE TRIGGER team_member_profiles_touch_updated_at BEFORE UPDATE ON tosho.team_member_profiles FOR EACH ROW EXECUTE FUNCTION tosho.touch_team_member_profiles_updated_at();

-- TRIGGER tosho team_work_schedules team_work_schedules_touch_updated_at
CREATE TRIGGER team_work_schedules_touch_updated_at BEFORE UPDATE ON tosho.team_work_schedules FOR EACH ROW EXECUTE FUNCTION tosho.touch_team_work_schedules_updated_at();

-- TRIGGER tosho crm_contacts trg_crm_contacts_updated_at
CREATE TRIGGER trg_crm_contacts_updated_at BEFORE UPDATE ON tosho.crm_contacts FOR EACH ROW EXECUTE FUNCTION tosho.set_updated_at();

-- TRIGGER tosho customers trg_customers_updated_at
CREATE TRIGGER trg_customers_updated_at BEFORE UPDATE ON tosho.customers FOR EACH ROW EXECUTE FUNCTION tosho.set_updated_at();

-- TRIGGER tosho dev_requests trg_dev_requests_audit
CREATE TRIGGER trg_dev_requests_audit AFTER INSERT OR DELETE OR UPDATE ON tosho.dev_requests FOR EACH ROW EXECUTE FUNCTION tosho.audit_row_change('dev_request');

-- TRIGGER tosho dev_requests trg_dev_requests_touch
CREATE TRIGGER trg_dev_requests_touch BEFORE UPDATE ON tosho.dev_requests FOR EACH ROW EXECUTE FUNCTION tosho.touch_dev_requests_updated_at();

-- TRIGGER tosho memberships trg_memberships_updated_at
CREATE TRIGGER trg_memberships_updated_at BEFORE UPDATE ON tosho.memberships FOR EACH ROW EXECUTE FUNCTION tosho.set_updated_at();

-- TRIGGER tosho quote_counters trg_quote_counters_updated_at
CREATE TRIGGER trg_quote_counters_updated_at BEFORE UPDATE ON tosho.quote_counters FOR EACH ROW EXECUTE FUNCTION tosho.set_updated_at();

-- TRIGGER tosho quote_item_runs trg_quote_item_runs_set_updated_at
CREATE TRIGGER trg_quote_item_runs_set_updated_at BEFORE UPDATE ON tosho.quote_item_runs FOR EACH ROW EXECUTE FUNCTION tosho.quote_item_runs_set_updated_at();

-- TRIGGER tosho quote_items trg_quote_items_calc
CREATE TRIGGER trg_quote_items_calc BEFORE INSERT OR UPDATE OF qty, unit_price ON tosho.quote_items FOR EACH ROW EXECUTE FUNCTION tosho.quote_items_calc_line_total();

-- TRIGGER tosho quote_items trg_quote_items_recalc_del
CREATE TRIGGER trg_quote_items_recalc_del AFTER DELETE ON tosho.quote_items FOR EACH ROW EXECUTE FUNCTION tosho.quote_items_after_change_recalc();

-- TRIGGER tosho quote_items trg_quote_items_recalc_ins
CREATE TRIGGER trg_quote_items_recalc_ins AFTER INSERT ON tosho.quote_items FOR EACH ROW EXECUTE FUNCTION tosho.quote_items_after_change_recalc();

-- TRIGGER tosho quote_items trg_quote_items_recalc_upd
CREATE TRIGGER trg_quote_items_recalc_upd AFTER UPDATE ON tosho.quote_items FOR EACH ROW EXECUTE FUNCTION tosho.quote_items_after_change_recalc();

-- TRIGGER tosho quote_items trg_quote_items_updated_at
CREATE TRIGGER trg_quote_items_updated_at BEFORE UPDATE ON tosho.quote_items FOR EACH ROW EXECUTE FUNCTION tosho.set_updated_at();

-- TRIGGER tosho quote_attachments trg_quote_lock_quote_attachments
CREATE TRIGGER trg_quote_lock_quote_attachments BEFORE DELETE OR UPDATE ON tosho.quote_attachments FOR EACH ROW EXECUTE FUNCTION public.assert_quote_lock_from_quote_id();

-- TRIGGER tosho quote_item_runs trg_quote_lock_quote_item_runs
CREATE TRIGGER trg_quote_lock_quote_item_runs BEFORE INSERT OR DELETE OR UPDATE ON tosho.quote_item_runs FOR EACH ROW EXECUTE FUNCTION public.assert_quote_lock_from_quote_id();

-- TRIGGER tosho quote_items trg_quote_lock_quote_items
CREATE TRIGGER trg_quote_lock_quote_items BEFORE INSERT OR DELETE OR UPDATE ON tosho.quote_items FOR EACH ROW EXECUTE FUNCTION public.assert_quote_lock_from_quote_id();

-- TRIGGER tosho quote_status_history trg_quote_lock_quote_status_history
CREATE TRIGGER trg_quote_lock_quote_status_history BEFORE INSERT OR DELETE OR UPDATE ON tosho.quote_status_history FOR EACH ROW EXECUTE FUNCTION public.assert_quote_lock_from_quote_id();

-- TRIGGER tosho quotes trg_quote_lock_quotes
CREATE TRIGGER trg_quote_lock_quotes BEFORE DELETE OR UPDATE ON tosho.quotes FOR EACH ROW EXECUTE FUNCTION public.assert_quote_lock_from_id();

-- TRIGGER tosho quotes trg_quotes_set_number
CREATE TRIGGER trg_quotes_set_number BEFORE INSERT ON tosho.quotes FOR EACH ROW EXECUTE FUNCTION tosho.set_quote_number();

-- TRIGGER tosho quotes trg_quotes_updated_at
CREATE TRIGGER trg_quotes_updated_at BEFORE UPDATE ON tosho.quotes FOR EACH ROW EXECUTE FUNCTION tosho.set_updated_at();

-- TRIGGER tosho workspaces trg_workspaces_make_owner
CREATE TRIGGER trg_workspaces_make_owner AFTER INSERT ON tosho.workspaces FOR EACH ROW EXECUTE FUNCTION tosho.after_workspace_insert_make_owner();

-- TRIGGER tosho workspaces trg_workspaces_updated_at
CREATE TRIGGER trg_workspaces_updated_at BEFORE UPDATE ON tosho.workspaces FOR EACH ROW EXECUTE FUNCTION tosho.set_updated_at();

-- TRIGGER tosho user_notification_settings user_notification_settings_set_updated_at
CREATE TRIGGER user_notification_settings_set_updated_at BEFORE UPDATE ON tosho.user_notification_settings FOR EACH ROW EXECUTE FUNCTION tosho.set_user_notification_settings_updated_at();

-- TRIGGER tosho vchasno_documents vchasno_documents_touch
CREATE TRIGGER vchasno_documents_touch BEFORE UPDATE ON tosho.vchasno_documents FOR EACH ROW EXECUTE FUNCTION tosho.vchasno_touch_updated_at();

-- FK CONSTRAINT public activity_log activity_log_team_id_fkey
ALTER TABLE ONLY public.activity_log
    ADD CONSTRAINT activity_log_team_id_fkey FOREIGN KEY (team_id) REFERENCES public.teams(id) ON DELETE CASCADE;

-- FK CONSTRAINT public activity_log activity_log_user_id_fkey
ALTER TABLE ONLY public.activity_log
    ADD CONSTRAINT activity_log_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE SET NULL;

-- FK CONSTRAINT public activity_read_state activity_read_state_team_id_fkey
ALTER TABLE ONLY public.activity_read_state
    ADD CONSTRAINT activity_read_state_team_id_fkey FOREIGN KEY (team_id) REFERENCES public.teams(id) ON DELETE CASCADE;

-- FK CONSTRAINT public activity_read_state activity_read_state_user_id_fkey
ALTER TABLE ONLY public.activity_read_state
    ADD CONSTRAINT activity_read_state_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

-- FK CONSTRAINT public notifications notifications_team_id_fkey
ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_team_id_fkey FOREIGN KEY (team_id) REFERENCES public.teams(id) ON DELETE CASCADE;

-- FK CONSTRAINT public notifications notifications_user_id_fkey
ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

-- FK CONSTRAINT public push_subscriptions push_subscriptions_user_id_fkey
ALTER TABLE ONLY public.push_subscriptions
    ADD CONSTRAINT push_subscriptions_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

-- FK CONSTRAINT public team_members team_members_team_id_fkey
ALTER TABLE ONLY public.team_members
    ADD CONSTRAINT team_members_team_id_fkey FOREIGN KEY (team_id) REFERENCES public.teams(id) ON DELETE CASCADE;

-- FK CONSTRAINT public team_members team_members_user_id_fkey
ALTER TABLE ONLY public.team_members
    ADD CONSTRAINT team_members_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho catalog_kinds catalog_kinds_type_id_fkey
ALTER TABLE ONLY tosho.catalog_kinds
    ADD CONSTRAINT catalog_kinds_type_id_fkey FOREIGN KEY (type_id) REFERENCES tosho.catalog_types(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho catalog_methods catalog_methods_directory_id_fkey
ALTER TABLE ONLY tosho.catalog_methods
    ADD CONSTRAINT catalog_methods_directory_id_fkey FOREIGN KEY (directory_id) REFERENCES tosho.method_directory(id) ON DELETE RESTRICT;

-- FK CONSTRAINT tosho catalog_methods catalog_methods_kind_id_fkey
ALTER TABLE ONLY tosho.catalog_methods
    ADD CONSTRAINT catalog_methods_kind_id_fkey FOREIGN KEY (kind_id) REFERENCES tosho.catalog_kinds(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho catalog_model_methods catalog_model_methods_method_id_fkey
ALTER TABLE ONLY tosho.catalog_model_methods
    ADD CONSTRAINT catalog_model_methods_method_id_fkey FOREIGN KEY (method_id) REFERENCES tosho.catalog_methods(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho catalog_model_methods catalog_model_methods_model_id_fkey
ALTER TABLE ONLY tosho.catalog_model_methods
    ADD CONSTRAINT catalog_model_methods_model_id_fkey FOREIGN KEY (model_id) REFERENCES tosho.catalog_models(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho catalog_models catalog_models_kind_id_fkey
ALTER TABLE ONLY tosho.catalog_models
    ADD CONSTRAINT catalog_models_kind_id_fkey FOREIGN KEY (kind_id) REFERENCES tosho.catalog_kinds(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho catalog_price_tiers catalog_price_tiers_model_id_fkey
ALTER TABLE ONLY tosho.catalog_price_tiers
    ADD CONSTRAINT catalog_price_tiers_model_id_fkey FOREIGN KEY (model_id) REFERENCES tosho.catalog_models(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho catalog_print_positions catalog_print_positions_kind_id_fkey
ALTER TABLE ONLY tosho.catalog_print_positions
    ADD CONSTRAINT catalog_print_positions_kind_id_fkey FOREIGN KEY (kind_id) REFERENCES tosho.catalog_kinds(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho catalog_variants catalog_variants_model_id_fkey
ALTER TABLE ONLY tosho.catalog_variants
    ADD CONSTRAINT catalog_variants_model_id_fkey FOREIGN KEY (model_id) REFERENCES tosho.catalog_models(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho contract_revisions contract_revisions_order_id_fkey
ALTER TABLE ONLY tosho.contract_revisions
    ADD CONSTRAINT contract_revisions_order_id_fkey FOREIGN KEY (order_id) REFERENCES tosho.orders(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho crm_contacts crm_contacts_workspace_id_fkey
ALTER TABLE ONLY tosho.crm_contacts
    ADD CONSTRAINT crm_contacts_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES tosho.workspaces(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho customer_contracts customer_contracts_customer_id_fkey
ALTER TABLE ONLY tosho.customer_contracts
    ADD CONSTRAINT customer_contracts_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES tosho.customers(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho customers customers_team_id_fkey
ALTER TABLE ONLY tosho.customers
    ADD CONSTRAINT customers_team_id_fkey FOREIGN KEY (team_id) REFERENCES public.teams(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho employee_pay_defaults designer_pay_defaults_updated_by_fkey
ALTER TABLE ONLY tosho.employee_pay_defaults
    ADD CONSTRAINT designer_pay_defaults_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES auth.users(id);

-- FK CONSTRAINT tosho employee_pay_defaults designer_pay_defaults_workspace_id_fkey
ALTER TABLE ONLY tosho.employee_pay_defaults
    ADD CONSTRAINT designer_pay_defaults_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES tosho.workspaces(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho employee_pay_month_close designer_pay_month_close_closed_by_fkey
ALTER TABLE ONLY tosho.employee_pay_month_close
    ADD CONSTRAINT designer_pay_month_close_closed_by_fkey FOREIGN KEY (closed_by) REFERENCES auth.users(id);

-- FK CONSTRAINT tosho employee_pay_month_close designer_pay_month_close_user_id_fkey
ALTER TABLE ONLY tosho.employee_pay_month_close
    ADD CONSTRAINT designer_pay_month_close_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho employee_pay_month_close designer_pay_month_close_workspace_id_fkey
ALTER TABLE ONLY tosho.employee_pay_month_close
    ADD CONSTRAINT designer_pay_month_close_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES tosho.workspaces(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho employee_pay_rates designer_pay_rates_created_by_fkey
ALTER TABLE ONLY tosho.employee_pay_rates
    ADD CONSTRAINT designer_pay_rates_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id);

-- FK CONSTRAINT tosho employee_pay_rates designer_pay_rates_user_id_fkey
ALTER TABLE ONLY tosho.employee_pay_rates
    ADD CONSTRAINT designer_pay_rates_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho employee_pay_rates designer_pay_rates_workspace_id_fkey
ALTER TABLE ONLY tosho.employee_pay_rates
    ADD CONSTRAINT designer_pay_rates_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES tosho.workspaces(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho finance_accounts finance_accounts_legal_entity_id_fkey
ALTER TABLE ONLY tosho.finance_accounts
    ADD CONSTRAINT finance_accounts_legal_entity_id_fkey FOREIGN KEY (legal_entity_id) REFERENCES tosho.finance_legal_entities(id) ON DELETE SET NULL;

-- FK CONSTRAINT tosho finance_expense_allocations finance_expense_allocations_expense_id_fkey
ALTER TABLE ONLY tosho.finance_expense_allocations
    ADD CONSTRAINT finance_expense_allocations_expense_id_fkey FOREIGN KEY (expense_id) REFERENCES tosho.finance_expenses(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho finance_expense_monthly_amounts finance_expense_monthly_amounts_expense_id_fkey
ALTER TABLE ONLY tosho.finance_expense_monthly_amounts
    ADD CONSTRAINT finance_expense_monthly_amounts_expense_id_fkey FOREIGN KEY (expense_id) REFERENCES tosho.finance_expenses(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho finance_expenses finance_expenses_account_id_fkey
ALTER TABLE ONLY tosho.finance_expenses
    ADD CONSTRAINT finance_expenses_account_id_fkey FOREIGN KEY (account_id) REFERENCES tosho.finance_accounts(id) ON DELETE SET NULL;

-- FK CONSTRAINT tosho finance_expenses finance_expenses_category_id_fkey
ALTER TABLE ONLY tosho.finance_expenses
    ADD CONSTRAINT finance_expenses_category_id_fkey FOREIGN KEY (category_id) REFERENCES tosho.finance_expense_categories(id) ON DELETE SET NULL;

-- FK CONSTRAINT tosho finance_expenses finance_expenses_legal_entity_id_fkey
ALTER TABLE ONLY tosho.finance_expenses
    ADD CONSTRAINT finance_expenses_legal_entity_id_fkey FOREIGN KEY (legal_entity_id) REFERENCES tosho.finance_legal_entities(id) ON DELETE SET NULL;

-- FK CONSTRAINT tosho finance_invoices finance_invoices_legal_entity_id_fkey
ALTER TABLE ONLY tosho.finance_invoices
    ADD CONSTRAINT finance_invoices_legal_entity_id_fkey FOREIGN KEY (legal_entity_id) REFERENCES tosho.finance_legal_entities(id) ON DELETE SET NULL;

-- FK CONSTRAINT tosho finance_order_meta finance_order_meta_intended_account_id_fkey
ALTER TABLE ONLY tosho.finance_order_meta
    ADD CONSTRAINT finance_order_meta_intended_account_id_fkey FOREIGN KEY (intended_account_id) REFERENCES tosho.finance_accounts(id) ON DELETE SET NULL;

-- FK CONSTRAINT tosho finance_order_meta finance_order_meta_legal_entity_id_fkey
ALTER TABLE ONLY tosho.finance_order_meta
    ADD CONSTRAINT finance_order_meta_legal_entity_id_fkey FOREIGN KEY (legal_entity_id) REFERENCES tosho.finance_legal_entities(id) ON DELETE SET NULL;

-- FK CONSTRAINT tosho finance_payments finance_payments_account_id_fkey
ALTER TABLE ONLY tosho.finance_payments
    ADD CONSTRAINT finance_payments_account_id_fkey FOREIGN KEY (account_id) REFERENCES tosho.finance_accounts(id) ON DELETE SET NULL;

-- FK CONSTRAINT tosho finance_payments finance_payments_invoice_id_fkey
ALTER TABLE ONLY tosho.finance_payments
    ADD CONSTRAINT finance_payments_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES tosho.finance_invoices(id) ON DELETE SET NULL;

-- FK CONSTRAINT tosho finance_payments finance_payments_order_id_fkey
ALTER TABLE ONLY tosho.finance_payments
    ADD CONSTRAINT finance_payments_order_id_fkey FOREIGN KEY (order_id) REFERENCES tosho.orders(id) ON DELETE RESTRICT;

-- FK CONSTRAINT tosho finance_payout_meta finance_payout_meta_account_id_fkey
ALTER TABLE ONLY tosho.finance_payout_meta
    ADD CONSTRAINT finance_payout_meta_account_id_fkey FOREIGN KEY (account_id) REFERENCES tosho.finance_accounts(id) ON DELETE SET NULL;

-- FK CONSTRAINT tosho finance_payout_meta finance_payout_meta_legal_entity_id_fkey
ALTER TABLE ONLY tosho.finance_payout_meta
    ADD CONSTRAINT finance_payout_meta_legal_entity_id_fkey FOREIGN KEY (legal_entity_id) REFERENCES tosho.finance_legal_entities(id) ON DELETE SET NULL;

-- FK CONSTRAINT tosho finance_taxes finance_taxes_legal_entity_id_fkey
ALTER TABLE ONLY tosho.finance_taxes
    ADD CONSTRAINT finance_taxes_legal_entity_id_fkey FOREIGN KEY (legal_entity_id) REFERENCES tosho.finance_legal_entities(id) ON DELETE SET NULL;

-- FK CONSTRAINT tosho instagram_messages instagram_messages_request_id_fkey
ALTER TABLE ONLY tosho.instagram_messages
    ADD CONSTRAINT instagram_messages_request_id_fkey FOREIGN KEY (request_id) REFERENCES tosho.instagram_requests(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho instagram_request_events instagram_request_events_request_id_fkey
ALTER TABLE ONLY tosho.instagram_request_events
    ADD CONSTRAINT instagram_request_events_request_id_fkey FOREIGN KEY (request_id) REFERENCES tosho.instagram_requests(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho instagram_requests instagram_requests_customer_id_fkey
ALTER TABLE ONLY tosho.instagram_requests
    ADD CONSTRAINT instagram_requests_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES tosho.customers(id) ON DELETE SET NULL;

-- FK CONSTRAINT tosho instagram_requests instagram_requests_lead_id_fkey
ALTER TABLE ONLY tosho.instagram_requests
    ADD CONSTRAINT instagram_requests_lead_id_fkey FOREIGN KEY (lead_id) REFERENCES tosho.leads(id) ON DELETE SET NULL;

-- FK CONSTRAINT tosho memberships memberships_user_id_fkey
ALTER TABLE ONLY tosho.memberships
    ADD CONSTRAINT memberships_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho memberships memberships_workspace_id_fkey
ALTER TABLE ONLY tosho.memberships
    ADD CONSTRAINT memberships_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES tosho.workspaces(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho notification_deliveries notification_deliveries_notification_id_fkey
ALTER TABLE ONLY tosho.notification_deliveries
    ADD CONSTRAINT notification_deliveries_notification_id_fkey FOREIGN KEY (notification_id) REFERENCES public.notifications(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho nova_poshta_settings nova_poshta_settings_team_id_fkey
ALTER TABLE ONLY tosho.nova_poshta_settings
    ADD CONSTRAINT nova_poshta_settings_team_id_fkey FOREIGN KEY (team_id) REFERENCES public.teams(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho order_approvals order_approvals_order_id_fkey
ALTER TABLE ONLY tosho.order_approvals
    ADD CONSTRAINT order_approvals_order_id_fkey FOREIGN KEY (order_id) REFERENCES tosho.orders(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho order_document_dispatches order_document_dispatches_order_id_fkey
ALTER TABLE ONLY tosho.order_document_dispatches
    ADD CONSTRAINT order_document_dispatches_order_id_fkey FOREIGN KEY (order_id) REFERENCES tosho.orders(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho order_items order_items_order_id_fkey
ALTER TABLE ONLY tosho.order_items
    ADD CONSTRAINT order_items_order_id_fkey FOREIGN KEY (order_id) REFERENCES tosho.orders(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho order_purchases order_purchases_expense_id_fkey
ALTER TABLE ONLY tosho.order_purchases
    ADD CONSTRAINT order_purchases_expense_id_fkey FOREIGN KEY (expense_id) REFERENCES tosho.finance_expenses(id) ON DELETE RESTRICT;

-- FK CONSTRAINT tosho order_purchases order_purchases_order_id_fkey
ALTER TABLE ONLY tosho.order_purchases
    ADD CONSTRAINT order_purchases_order_id_fkey FOREIGN KEY (order_id) REFERENCES tosho.orders(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho order_purchases order_purchases_order_item_id_fkey
ALTER TABLE ONLY tosho.order_purchases
    ADD CONSTRAINT order_purchases_order_item_id_fkey FOREIGN KEY (order_item_id) REFERENCES tosho.order_items(id) ON DELETE SET NULL;

-- FK CONSTRAINT tosho orders orders_our_legal_entity_id_fkey
ALTER TABLE ONLY tosho.orders
    ADD CONSTRAINT orders_our_legal_entity_id_fkey FOREIGN KEY (our_legal_entity_id) REFERENCES tosho.finance_legal_entities(id) ON DELETE RESTRICT;

-- FK CONSTRAINT tosho product_update_reads product_update_reads_update_id_fkey
ALTER TABLE ONLY tosho.product_update_reads
    ADD CONSTRAINT product_update_reads_update_id_fkey FOREIGN KEY (update_id) REFERENCES tosho.product_updates(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho quote_attachments quote_attachments_quote_id_fkey
ALTER TABLE ONLY tosho.quote_attachments
    ADD CONSTRAINT quote_attachments_quote_id_fkey FOREIGN KEY (quote_id) REFERENCES tosho.quotes(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho quote_attachments quote_attachments_quote_item_id_fkey
ALTER TABLE ONLY tosho.quote_attachments
    ADD CONSTRAINT quote_attachments_quote_item_id_fkey FOREIGN KEY (quote_item_id) REFERENCES tosho.quote_items(id) ON DELETE SET NULL;

-- FK CONSTRAINT tosho quote_attachments quote_attachments_team_id_fkey
ALTER TABLE ONLY tosho.quote_attachments
    ADD CONSTRAINT quote_attachments_team_id_fkey FOREIGN KEY (team_id) REFERENCES public.teams(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho quote_attachments quote_attachments_uploaded_by_fkey
ALTER TABLE ONLY tosho.quote_attachments
    ADD CONSTRAINT quote_attachments_uploaded_by_fkey FOREIGN KEY (uploaded_by) REFERENCES auth.users(id) ON DELETE RESTRICT;

-- FK CONSTRAINT tosho quote_comments quote_comments_created_by_fkey
ALTER TABLE ONLY tosho.quote_comments
    ADD CONSTRAINT quote_comments_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE RESTRICT;

-- FK CONSTRAINT tosho quote_comments quote_comments_quote_id_fkey
ALTER TABLE ONLY tosho.quote_comments
    ADD CONSTRAINT quote_comments_quote_id_fkey FOREIGN KEY (quote_id) REFERENCES tosho.quotes(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho quote_comments quote_comments_reply_to_fkey
ALTER TABLE ONLY tosho.quote_comments
    ADD CONSTRAINT quote_comments_reply_to_fkey FOREIGN KEY (reply_to) REFERENCES tosho.quote_comments(id) ON DELETE SET NULL;

-- FK CONSTRAINT tosho quote_comments quote_comments_team_id_fkey
ALTER TABLE ONLY tosho.quote_comments
    ADD CONSTRAINT quote_comments_team_id_fkey FOREIGN KEY (team_id) REFERENCES public.teams(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho quote_counters quote_counters_team_id_fkey
ALTER TABLE ONLY tosho.quote_counters
    ADD CONSTRAINT quote_counters_team_id_fkey FOREIGN KEY (team_id) REFERENCES public.teams(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho quote_item_runs quote_item_runs_quote_id_fkey
ALTER TABLE ONLY tosho.quote_item_runs
    ADD CONSTRAINT quote_item_runs_quote_id_fkey FOREIGN KEY (quote_id) REFERENCES tosho.quotes(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho quote_item_runs quote_item_runs_quote_item_id_fkey
ALTER TABLE ONLY tosho.quote_item_runs
    ADD CONSTRAINT quote_item_runs_quote_item_id_fkey FOREIGN KEY (quote_item_id) REFERENCES tosho.quote_items(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho quote_items quote_items_catalog_kind_fk
ALTER TABLE ONLY tosho.quote_items
    ADD CONSTRAINT quote_items_catalog_kind_fk FOREIGN KEY (catalog_kind_id) REFERENCES tosho.catalog_kinds(id);

-- FK CONSTRAINT tosho quote_items quote_items_catalog_model_fk
ALTER TABLE ONLY tosho.quote_items
    ADD CONSTRAINT quote_items_catalog_model_fk FOREIGN KEY (catalog_model_id) REFERENCES tosho.catalog_models(id);

-- FK CONSTRAINT tosho quote_items quote_items_catalog_type_fk
ALTER TABLE ONLY tosho.quote_items
    ADD CONSTRAINT quote_items_catalog_type_fk FOREIGN KEY (catalog_type_id) REFERENCES tosho.catalog_types(id);

-- FK CONSTRAINT tosho quote_items quote_items_catalog_variant_id_fkey
ALTER TABLE ONLY tosho.quote_items
    ADD CONSTRAINT quote_items_catalog_variant_id_fkey FOREIGN KEY (catalog_variant_id) REFERENCES tosho.catalog_variants(id) ON DELETE SET NULL;

-- FK CONSTRAINT tosho quote_items quote_items_print_position_fk
ALTER TABLE ONLY tosho.quote_items
    ADD CONSTRAINT quote_items_print_position_fk FOREIGN KEY (print_position_id) REFERENCES tosho.catalog_print_positions(id);

-- FK CONSTRAINT tosho quote_items quote_items_quote_id_fkey
ALTER TABLE ONLY tosho.quote_items
    ADD CONSTRAINT quote_items_quote_id_fkey FOREIGN KEY (quote_id) REFERENCES tosho.quotes(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho quote_items quote_items_team_id_fkey
ALTER TABLE ONLY tosho.quote_items
    ADD CONSTRAINT quote_items_team_id_fkey FOREIGN KEY (team_id) REFERENCES public.teams(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho quote_run_markup_approvals quote_run_markup_approvals_quote_id_fkey
ALTER TABLE ONLY tosho.quote_run_markup_approvals
    ADD CONSTRAINT quote_run_markup_approvals_quote_id_fkey FOREIGN KEY (quote_id) REFERENCES tosho.quotes(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho quote_run_markup_approvals quote_run_markup_approvals_run_id_fkey
ALTER TABLE ONLY tosho.quote_run_markup_approvals
    ADD CONSTRAINT quote_run_markup_approvals_run_id_fkey FOREIGN KEY (run_id) REFERENCES tosho.quote_item_runs(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho quote_set_items quote_set_items_quote_id_fkey
ALTER TABLE ONLY tosho.quote_set_items
    ADD CONSTRAINT quote_set_items_quote_id_fkey FOREIGN KEY (quote_id) REFERENCES tosho.quotes(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho quote_set_items quote_set_items_quote_set_id_fkey
ALTER TABLE ONLY tosho.quote_set_items
    ADD CONSTRAINT quote_set_items_quote_set_id_fkey FOREIGN KEY (quote_set_id) REFERENCES tosho.quote_sets(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho quote_status_history quote_status_history_changed_by_fkey
ALTER TABLE ONLY tosho.quote_status_history
    ADD CONSTRAINT quote_status_history_changed_by_fkey FOREIGN KEY (changed_by) REFERENCES auth.users(id) ON DELETE RESTRICT;

-- FK CONSTRAINT tosho quote_status_history quote_status_history_quote_id_fkey
ALTER TABLE ONLY tosho.quote_status_history
    ADD CONSTRAINT quote_status_history_quote_id_fkey FOREIGN KEY (quote_id) REFERENCES tosho.quotes(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho quote_status_history quote_status_history_team_id_fkey
ALTER TABLE ONLY tosho.quote_status_history
    ADD CONSTRAINT quote_status_history_team_id_fkey FOREIGN KEY (team_id) REFERENCES public.teams(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho quotes quotes_assigned_to_fkey
ALTER TABLE ONLY tosho.quotes
    ADD CONSTRAINT quotes_assigned_to_fkey FOREIGN KEY (assigned_to) REFERENCES auth.users(id) ON DELETE SET NULL;

-- FK CONSTRAINT tosho quotes quotes_created_by_fkey
ALTER TABLE ONLY tosho.quotes
    ADD CONSTRAINT quotes_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE RESTRICT;

-- FK CONSTRAINT tosho quotes quotes_customer_id_fkey
ALTER TABLE ONLY tosho.quotes
    ADD CONSTRAINT quotes_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES tosho.customers(id) ON DELETE SET NULL;

-- FK CONSTRAINT tosho quotes quotes_team_id_fkey
ALTER TABLE ONLY tosho.quotes
    ADD CONSTRAINT quotes_team_id_fkey FOREIGN KEY (team_id) REFERENCES public.teams(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho sample_stock_movements sample_stock_movements_item_id_fkey
ALTER TABLE ONLY tosho.sample_stock_movements
    ADD CONSTRAINT sample_stock_movements_item_id_fkey FOREIGN KEY (item_id) REFERENCES tosho.sample_stock_items(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho saved_list_views saved_list_views_user_id_fkey
ALTER TABLE ONLY tosho.saved_list_views
    ADD CONSTRAINT saved_list_views_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho site_listing_items site_listing_items_batch_id_fkey
ALTER TABLE ONLY tosho.site_listing_items
    ADD CONSTRAINT site_listing_items_batch_id_fkey FOREIGN KEY (batch_id) REFERENCES tosho.site_listing_batches(id) ON DELETE SET NULL;

-- FK CONSTRAINT tosho supplier_products supplier_products_contractor_id_fkey
ALTER TABLE ONLY tosho.supplier_products
    ADD CONSTRAINT supplier_products_contractor_id_fkey FOREIGN KEY (contractor_id) REFERENCES tosho.contractors(id) ON DELETE SET NULL;

-- FK CONSTRAINT tosho support_feedback support_feedback_message_id_fkey
ALTER TABLE ONLY tosho.support_feedback
    ADD CONSTRAINT support_feedback_message_id_fkey FOREIGN KEY (message_id) REFERENCES tosho.support_messages(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho support_feedback support_feedback_request_id_fkey
ALTER TABLE ONLY tosho.support_feedback
    ADD CONSTRAINT support_feedback_request_id_fkey FOREIGN KEY (request_id) REFERENCES tosho.support_requests(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho support_messages support_messages_request_id_fkey
ALTER TABLE ONLY tosho.support_messages
    ADD CONSTRAINT support_messages_request_id_fkey FOREIGN KEY (request_id) REFERENCES tosho.support_requests(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho telegram_link_tokens telegram_link_tokens_user_id_fkey
ALTER TABLE ONLY tosho.telegram_link_tokens
    ADD CONSTRAINT telegram_link_tokens_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho thread_reactions thread_reactions_message_id_fkey
ALTER TABLE ONLY tosho.thread_reactions
    ADD CONSTRAINT thread_reactions_message_id_fkey FOREIGN KEY (message_id) REFERENCES tosho.quote_comments(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho thread_reactions thread_reactions_user_id_fkey
ALTER TABLE ONLY tosho.thread_reactions
    ADD CONSTRAINT thread_reactions_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho thread_reads thread_reads_user_id_fkey
ALTER TABLE ONLY tosho.thread_reads
    ADD CONSTRAINT thread_reads_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho ua_workday_exceptions ua_workday_exceptions_updated_by_fkey
ALTER TABLE ONLY tosho.ua_workday_exceptions
    ADD CONSTRAINT ua_workday_exceptions_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES auth.users(id);

-- FK CONSTRAINT tosho ua_workday_exceptions ua_workday_exceptions_workspace_id_fkey
ALTER TABLE ONLY tosho.ua_workday_exceptions
    ADD CONSTRAINT ua_workday_exceptions_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES tosho.workspaces(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho user_notification_settings user_notification_settings_user_id_fkey
ALTER TABLE ONLY tosho.user_notification_settings
    ADD CONSTRAINT user_notification_settings_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho user_profiles user_profiles_user_id_fkey
ALTER TABLE ONLY tosho.user_profiles
    ADD CONSTRAINT user_profiles_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

-- FK CONSTRAINT tosho vchasno_documents vchasno_documents_customer_id_fkey
ALTER TABLE ONLY tosho.vchasno_documents
    ADD CONSTRAINT vchasno_documents_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES tosho.customers(id) ON DELETE SET NULL;

-- FK CONSTRAINT tosho vchasno_documents vchasno_documents_legal_entity_id_fkey
ALTER TABLE ONLY tosho.vchasno_documents
    ADD CONSTRAINT vchasno_documents_legal_entity_id_fkey FOREIGN KEY (legal_entity_id) REFERENCES tosho.finance_legal_entities(id) ON DELETE SET NULL;

-- FK CONSTRAINT tosho workspace_invites workspace_invites_workspace_id_fkey
ALTER TABLE ONLY tosho.workspace_invites
    ADD CONSTRAINT workspace_invites_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES tosho.workspaces(id) ON DELETE CASCADE;

-- POLICY public team_members Read access for team members
CREATE POLICY "Read access for team members" ON public.team_members FOR SELECT TO authenticated USING (((auth.uid() = user_id) OR public.is_team_member(team_id)));

-- ROW SECURITY public activity_log
ALTER TABLE public.activity_log ENABLE ROW LEVEL SECURITY;

-- POLICY public activity_log activity_log_design_task_delete
CREATE POLICY activity_log_design_task_delete ON public.activity_log FOR DELETE USING ((((action = 'design_task'::text) OR (entity_type = 'design_task'::text)) AND public.is_team_member(team_id)));

-- POLICY public activity_log activity_log_design_task_update
CREATE POLICY activity_log_design_task_update ON public.activity_log FOR UPDATE USING (((action = 'design_task'::text) AND public.is_team_member(team_id))) WITH CHECK (((action = 'design_task'::text) AND public.is_team_member(team_id)));

-- POLICY public activity_log activity_log_insert_auth
CREATE POLICY activity_log_insert_auth ON public.activity_log FOR INSERT WITH CHECK ((auth.uid() = user_id));

-- POLICY public activity_log activity_log_read_team
CREATE POLICY activity_log_read_team ON public.activity_log FOR SELECT USING ((EXISTS ( SELECT 1
   FROM public.team_members tm
  WHERE ((tm.team_id = activity_log.team_id) AND (tm.user_id = auth.uid())))));

-- ROW SECURITY public activity_read_state
ALTER TABLE public.activity_read_state ENABLE ROW LEVEL SECURITY;

-- POLICY public activity_read_state activity_read_state_select_own
CREATE POLICY activity_read_state_select_own ON public.activity_read_state FOR SELECT USING ((auth.uid() = user_id));

-- POLICY public activity_read_state activity_read_state_update_own
CREATE POLICY activity_read_state_update_own ON public.activity_read_state FOR UPDATE USING ((auth.uid() = user_id)) WITH CHECK ((auth.uid() = user_id));

-- POLICY public activity_read_state activity_read_state_upsert_own
CREATE POLICY activity_read_state_upsert_own ON public.activity_read_state FOR INSERT WITH CHECK ((auth.uid() = user_id));

-- ROW SECURITY public design_task_number_counters
ALTER TABLE public.design_task_number_counters ENABLE ROW LEVEL SECURITY;

-- POLICY public design_task_number_counters design_task_number_counters_authenticated
CREATE POLICY design_task_number_counters_authenticated ON public.design_task_number_counters TO authenticated USING (true) WITH CHECK (true);

-- ROW SECURITY public design_task_timer_sessions
ALTER TABLE public.design_task_timer_sessions ENABLE ROW LEVEL SECURITY;

-- POLICY public design_task_timer_sessions design_task_timer_sessions_insert
CREATE POLICY design_task_timer_sessions_insert ON public.design_task_timer_sessions FOR INSERT WITH CHECK (((user_id = auth.uid()) AND public.is_team_member(team_id)));

-- POLICY public design_task_timer_sessions design_task_timer_sessions_select
CREATE POLICY design_task_timer_sessions_select ON public.design_task_timer_sessions FOR SELECT USING (public.is_team_member(team_id));

-- POLICY public design_task_timer_sessions design_task_timer_sessions_update
CREATE POLICY design_task_timer_sessions_update ON public.design_task_timer_sessions FOR UPDATE USING (public.is_team_member(team_id)) WITH CHECK (public.is_team_member(team_id));

-- ROW SECURITY public notifications
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

-- POLICY public notifications notifications_insert_own
CREATE POLICY notifications_insert_own ON public.notifications FOR INSERT WITH CHECK ((auth.uid() = user_id));

-- POLICY public notifications notifications_read_own
CREATE POLICY notifications_read_own ON public.notifications FOR SELECT USING ((auth.uid() = user_id));

-- POLICY public notifications notifications_update_own
CREATE POLICY notifications_update_own ON public.notifications FOR UPDATE USING ((auth.uid() = user_id)) WITH CHECK ((auth.uid() = user_id));

-- ROW SECURITY public push_subscriptions
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

-- POLICY public push_subscriptions push_subscriptions_insert_own
CREATE POLICY push_subscriptions_insert_own ON public.push_subscriptions FOR INSERT TO authenticated WITH CHECK ((auth.uid() = user_id));

-- POLICY public push_subscriptions push_subscriptions_select_own
CREATE POLICY push_subscriptions_select_own ON public.push_subscriptions FOR SELECT TO authenticated USING ((auth.uid() = user_id));

-- POLICY public push_subscriptions push_subscriptions_update_own
CREATE POLICY push_subscriptions_update_own ON public.push_subscriptions FOR UPDATE TO authenticated USING ((auth.uid() = user_id)) WITH CHECK ((auth.uid() = user_id));

-- ROW SECURITY public team_members
ALTER TABLE public.team_members ENABLE ROW LEVEL SECURITY;

-- POLICY public team_members team_members_delete_by_super_admin
CREATE POLICY team_members_delete_by_super_admin ON public.team_members FOR DELETE USING ((EXISTS ( SELECT 1
   FROM public.team_members tm
  WHERE ((tm.team_id = team_members.team_id) AND (tm.user_id = auth.uid()) AND (tm.role = 'super_admin'::text)))));

-- POLICY public team_members team_members_select_self
CREATE POLICY team_members_select_self ON public.team_members FOR SELECT TO authenticated USING ((user_id = auth.uid()));

-- ROW SECURITY public teams
ALTER TABLE public.teams ENABLE ROW LEVEL SECURITY;

-- POLICY public teams teams_select
CREATE POLICY teams_select ON public.teams FOR SELECT USING (public.can_read_team(id));

-- POLICY public teams teams_select_current
CREATE POLICY teams_select_current ON public.teams FOR SELECT TO authenticated USING ((id = public.current_team_id()));

-- POLICY public teams teams_update_manage
CREATE POLICY teams_update_manage ON public.teams FOR UPDATE TO authenticated USING (public.can_manage_team(id)) WITH CHECK (public.can_manage_team(id));

-- POLICY public teams teams_write
CREATE POLICY teams_write ON public.teams USING (public.can_write_team(id)) WITH CHECK (public.can_write_team(id));

-- POLICY public teams teams_write_current
CREATE POLICY teams_write_current ON public.teams TO authenticated USING ((public.is_manager() AND (id = public.current_team_id()))) WITH CHECK ((public.is_manager() AND (id = public.current_team_id())));

-- ROW SECURITY public user_presence
ALTER TABLE public.user_presence ENABLE ROW LEVEL SECURITY;

-- POLICY public user_presence user_presence_delete
CREATE POLICY user_presence_delete ON public.user_presence FOR DELETE USING (((user_id = auth.uid()) AND public.is_team_member(team_id)));

-- POLICY public user_presence user_presence_insert
CREATE POLICY user_presence_insert ON public.user_presence FOR INSERT WITH CHECK (((user_id = auth.uid()) AND public.is_team_member(team_id)));

-- POLICY public user_presence user_presence_select
CREATE POLICY user_presence_select ON public.user_presence FOR SELECT USING (public.is_team_member(team_id));

-- POLICY public user_presence user_presence_update
CREATE POLICY user_presence_update ON public.user_presence FOR UPDATE USING (((user_id = auth.uid()) AND public.is_team_member(team_id))) WITH CHECK (((user_id = auth.uid()) AND public.is_team_member(team_id)));

-- POLICY storage objects attachments_delete_team 1mt4rzk_0
CREATE POLICY "attachments_delete_team 1mt4rzk_0" ON storage.objects FOR DELETE TO authenticated USING (((bucket_id = 'attachments'::text) AND (EXISTS ( SELECT 1
   FROM public.team_members tm
  WHERE ((tm.user_id = auth.uid()) AND (objects.name ~~ (('teams/'::text || (tm.team_id)::text) || '/%'::text)) AND ((objects.owner = auth.uid()) OR (tm.role = ANY (ARRAY['super_admin'::text, 'manager'::text]))))))));

-- POLICY storage objects attachments_delete_team 1mt4rzk_1
CREATE POLICY "attachments_delete_team 1mt4rzk_1" ON storage.objects FOR SELECT TO authenticated USING (((bucket_id = 'attachments'::text) AND (EXISTS ( SELECT 1
   FROM public.team_members tm
  WHERE ((tm.user_id = auth.uid()) AND (objects.name ~~ (('teams/'::text || (tm.team_id)::text) || '/%'::text)) AND ((objects.owner = auth.uid()) OR (tm.role = ANY (ARRAY['super_admin'::text, 'manager'::text]))))))));

-- POLICY storage objects attachments_delete_team_member
CREATE POLICY attachments_delete_team_member ON storage.objects FOR DELETE TO authenticated USING (((bucket_id = 'attachments'::text) AND (EXISTS ( SELECT 1
   FROM public.team_members tm
  WHERE ((tm.user_id = auth.uid()) AND (objects.name ~~ (('teams/'::text || (tm.team_id)::text) || '/%'::text)))))));

-- POLICY storage objects attachments_read_team 1mt4rzk_0
CREATE POLICY "attachments_read_team 1mt4rzk_0" ON storage.objects FOR SELECT TO authenticated USING (((bucket_id = 'attachments'::text) AND (EXISTS ( SELECT 1
   FROM public.team_members tm
  WHERE ((tm.user_id = auth.uid()) AND (objects.name ~~ (('teams/'::text || (tm.team_id)::text) || '/%'::text)))))));

-- POLICY storage objects attachments_update_team_member
CREATE POLICY attachments_update_team_member ON storage.objects FOR UPDATE TO authenticated USING (((bucket_id = 'attachments'::text) AND (EXISTS ( SELECT 1
   FROM public.team_members tm
  WHERE ((tm.user_id = auth.uid()) AND (objects.name ~~ (('teams/'::text || (tm.team_id)::text) || '/%'::text))))))) WITH CHECK (((bucket_id = 'attachments'::text) AND (EXISTS ( SELECT 1
   FROM public.team_members tm
  WHERE ((tm.user_id = auth.uid()) AND (objects.name ~~ (('teams/'::text || (tm.team_id)::text) || '/%'::text)))))));

-- POLICY storage objects attachments_upload_team 1mt4rzk_0
CREATE POLICY "attachments_upload_team 1mt4rzk_0" ON storage.objects FOR INSERT TO authenticated WITH CHECK (((bucket_id = 'attachments'::text) AND (EXISTS ( SELECT 1
   FROM public.team_members tm
  WHERE ((tm.user_id = auth.uid()) AND (objects.name ~~ (('teams/'::text || (tm.team_id)::text) || '/%'::text)))))));

-- POLICY storage objects avatars_delete_own 1oj01fe_1
CREATE POLICY "avatars_delete_own 1oj01fe_1" ON storage.objects FOR SELECT USING ((bucket_id = 'avatars'::text));

-- POLICY storage objects avatars_delete_self_or_hr
CREATE POLICY avatars_delete_self_or_hr ON storage.objects FOR DELETE TO authenticated USING (((bucket_id = 'avatars'::text) AND (name ~~ 'avatars/%'::text) AND (tosho.is_owner_or_seo() OR ((split_part(name, '/'::text, 2) = (auth.uid())::text) AND (EXISTS ( SELECT 1
   FROM public.team_members tm
  WHERE (tm.user_id = auth.uid())))))));

-- POLICY storage objects avatars_insert_self_or_hr
CREATE POLICY avatars_insert_self_or_hr ON storage.objects FOR INSERT TO authenticated WITH CHECK (((bucket_id = 'avatars'::text) AND (name ~~ 'avatars/%'::text) AND (tosho.is_owner_or_seo() OR ((split_part(name, '/'::text, 2) = (auth.uid())::text) AND (EXISTS ( SELECT 1
   FROM public.team_members tm
  WHERE (tm.user_id = auth.uid())))))));

-- POLICY storage objects avatars_read_public 1oj01fe_0
CREATE POLICY "avatars_read_public 1oj01fe_0" ON storage.objects FOR SELECT TO authenticated, anon USING ((bucket_id = 'avatars'::text));

-- POLICY storage objects avatars_update_own 1oj01fe_1
CREATE POLICY "avatars_update_own 1oj01fe_1" ON storage.objects FOR SELECT TO authenticated USING ((bucket_id = 'avatars'::text));

-- POLICY storage objects avatars_update_self_or_hr
CREATE POLICY avatars_update_self_or_hr ON storage.objects FOR UPDATE TO authenticated USING (((bucket_id = 'avatars'::text) AND (name ~~ 'avatars/%'::text) AND (tosho.is_owner_or_seo() OR ((split_part(name, '/'::text, 2) = (auth.uid())::text) AND (EXISTS ( SELECT 1
   FROM public.team_members tm
  WHERE (tm.user_id = auth.uid()))))))) WITH CHECK (((bucket_id = 'avatars'::text) AND (name ~~ 'avatars/%'::text) AND (tosho.is_owner_or_seo() OR ((split_part(name, '/'::text, 2) = (auth.uid())::text) AND (EXISTS ( SELECT 1
   FROM public.team_members tm
  WHERE (tm.user_id = auth.uid())))))));

-- POLICY storage objects contract_snapshots_insert
CREATE POLICY contract_snapshots_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK (((bucket_id = 'contract-snapshots'::text) AND (EXISTS ( SELECT 1
   FROM tosho.orders o
  WHERE (((o.id)::text = split_part(objects.name, '/'::text, 1)) AND public.is_team_member(o.team_id))))));

-- POLICY storage objects contract_snapshots_select
CREATE POLICY contract_snapshots_select ON storage.objects FOR SELECT TO authenticated USING (((bucket_id = 'contract-snapshots'::text) AND (EXISTS ( SELECT 1
   FROM tosho.orders o
  WHERE (((o.id)::text = split_part(objects.name, '/'::text, 1)) AND public.is_team_member(o.team_id))))));

-- POLICY storage objects public_assets_delete_team_admin 1qcqrtz_0
CREATE POLICY "public_assets_delete_team_admin 1qcqrtz_0" ON storage.objects FOR DELETE TO authenticated USING (((bucket_id = 'public-assets'::text) AND (EXISTS ( SELECT 1
   FROM public.team_members tm
  WHERE ((tm.user_id = auth.uid()) AND (tm.role = ANY (ARRAY['super_admin'::text, 'manager'::text])) AND (tm.role = ANY (ARRAY['super_admin'::text, 'manager'::text])) AND (objects.name ~~ (('teams/'::text || (tm.team_id)::text) || '/%'::text)))))));

-- POLICY storage objects public_assets_delete_team_admin 1qcqrtz_1
CREATE POLICY "public_assets_delete_team_admin 1qcqrtz_1" ON storage.objects FOR SELECT TO authenticated USING (((bucket_id = 'public-assets'::text) AND (EXISTS ( SELECT 1
   FROM public.team_members tm
  WHERE ((tm.user_id = auth.uid()) AND (tm.role = ANY (ARRAY['super_admin'::text, 'manager'::text])) AND (tm.role = ANY (ARRAY['super_admin'::text, 'manager'::text])) AND (objects.name ~~ (('teams/'::text || (tm.team_id)::text) || '/%'::text)))))));

-- POLICY storage objects public_assets_read_public 1qcqrtz_0
CREATE POLICY "public_assets_read_public 1qcqrtz_0" ON storage.objects FOR SELECT TO authenticated, anon USING ((bucket_id = 'public-assets'::text));

-- POLICY storage objects public_assets_update_team_admin 1qcqrtz_0
CREATE POLICY "public_assets_update_team_admin 1qcqrtz_0" ON storage.objects FOR UPDATE TO authenticated USING (((bucket_id = 'public-assets'::text) AND (EXISTS ( SELECT 1
   FROM public.team_members tm
  WHERE ((tm.user_id = auth.uid()) AND (tm.role = ANY (ARRAY['super_admin'::text, 'manager'::text])) AND (objects.name ~~ (('teams/'::text || (tm.team_id)::text) || '/%'::text)))))));

-- POLICY storage objects public_assets_update_team_admin 1qcqrtz_1
CREATE POLICY "public_assets_update_team_admin 1qcqrtz_1" ON storage.objects FOR SELECT TO authenticated USING (((bucket_id = 'public-assets'::text) AND (EXISTS ( SELECT 1
   FROM public.team_members tm
  WHERE ((tm.user_id = auth.uid()) AND (tm.role = ANY (ARRAY['super_admin'::text, 'manager'::text])) AND (objects.name ~~ (('teams/'::text || (tm.team_id)::text) || '/%'::text)))))));

-- POLICY storage objects public_assets_upload_team_admin 1qcqrtz_0
CREATE POLICY "public_assets_upload_team_admin 1qcqrtz_0" ON storage.objects FOR INSERT TO authenticated WITH CHECK (((bucket_id = 'public-assets'::text) AND (EXISTS ( SELECT 1
   FROM public.team_members tm
  WHERE ((tm.user_id = auth.uid()) AND (tm.role = ANY (ARRAY['super_admin'::text, 'manager'::text])) AND (objects.name ~~ (('teams/'::text || (tm.team_id)::text) || '/%'::text)))))));

-- POLICY storage objects site_listing_exports_insert
CREATE POLICY site_listing_exports_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK (((bucket_id = 'site-listing-exports'::text) AND tosho.has_site_listing_access(tosho.site_listing_path_team(name))));

-- POLICY storage objects site_listing_exports_select
CREATE POLICY site_listing_exports_select ON storage.objects FOR SELECT TO authenticated USING (((bucket_id = 'site-listing-exports'::text) AND tosho.has_site_listing_access(tosho.site_listing_path_team(name))));

-- ROW SECURITY tosho _contractors_phone_backup
ALTER TABLE tosho._contractors_phone_backup ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY tosho _healthcheck
ALTER TABLE tosho._healthcheck ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY tosho activity_log_archive
ALTER TABLE tosho.activity_log_archive ENABLE ROW LEVEL SECURITY;

-- POLICY tosho activity_log_archive activity_log_archive_select
CREATE POLICY activity_log_archive_select ON tosho.activity_log_archive FOR SELECT USING (public.is_team_member(team_id));

-- ROW SECURITY tosho admin_observability_snapshots
ALTER TABLE tosho.admin_observability_snapshots ENABLE ROW LEVEL SECURITY;

-- POLICY tosho admin_observability_snapshots admin_observability_snapshots_select
CREATE POLICY admin_observability_snapshots_select ON tosho.admin_observability_snapshots FOR SELECT USING ((EXISTS ( SELECT 1
   FROM tosho.memberships_view mv
  WHERE ((mv.workspace_id = admin_observability_snapshots.team_id) AND (mv.user_id = auth.uid()) AND ((mv.access_role)::text = ANY (ARRAY['owner'::text, 'admin'::text]))))));

-- ROW SECURITY tosho ai_usage
ALTER TABLE tosho.ai_usage ENABLE ROW LEVEL SECURITY;

-- POLICY tosho ai_usage ai_usage_select
CREATE POLICY ai_usage_select ON tosho.ai_usage FOR SELECT USING ((EXISTS ( SELECT 1
   FROM tosho.memberships_view mv
  WHERE ((mv.workspace_id = ai_usage.workspace_id) AND (mv.user_id = auth.uid()) AND ((mv.access_role)::text = ANY (ARRAY['owner'::text, 'admin'::text]))))));

-- ROW SECURITY tosho alert_state
ALTER TABLE tosho.alert_state ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY tosho assistant_context
ALTER TABLE tosho.assistant_context ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY tosho audit_log
ALTER TABLE tosho.audit_log ENABLE ROW LEVEL SECURITY;

-- POLICY tosho audit_log audit_log_select
CREATE POLICY audit_log_select ON tosho.audit_log FOR SELECT USING (((((workspace_id IS NOT NULL) AND (EXISTS ( SELECT 1
   FROM tosho.memberships_view mv
  WHERE ((mv.workspace_id = audit_log.workspace_id) AND (mv.user_id = auth.uid()) AND (lower(COALESCE((mv.access_role)::text, ''::text)) = ANY (ARRAY['owner'::text, 'admin'::text])))))) OR ((team_id IS NOT NULL) AND public.is_team_member(team_id) AND (EXISTS ( SELECT 1
   FROM tosho.memberships_view mv
  WHERE ((mv.user_id = auth.uid()) AND (lower(COALESCE((mv.access_role)::text, ''::text)) = ANY (ARRAY['owner'::text, 'admin'::text]))))))) AND ((entity_type IS DISTINCT FROM 'dev_request'::text) OR tosho.is_owner_or_seo())));

-- ROW SECURITY tosho backup_runs
ALTER TABLE tosho.backup_runs ENABLE ROW LEVEL SECURITY;

-- POLICY tosho backup_runs backup_runs_select
CREATE POLICY backup_runs_select ON tosho.backup_runs FOR SELECT USING ((EXISTS ( SELECT 1
   FROM tosho.memberships_view mv
  WHERE ((mv.workspace_id = backup_runs.workspace_id) AND (mv.user_id = auth.uid()) AND ((mv.access_role)::text = ANY (ARRAY['owner'::text, 'admin'::text]))))));

-- ROW SECURITY tosho catalog_kinds
ALTER TABLE tosho.catalog_kinds ENABLE ROW LEVEL SECURITY;

-- POLICY tosho catalog_kinds catalog_kinds_delete
CREATE POLICY catalog_kinds_delete ON tosho.catalog_kinds FOR DELETE TO authenticated USING (public.is_team_member(team_id));

-- POLICY tosho catalog_kinds catalog_kinds_insert
CREATE POLICY catalog_kinds_insert ON tosho.catalog_kinds FOR INSERT TO authenticated WITH CHECK (public.is_team_member(team_id));

-- POLICY tosho catalog_kinds catalog_kinds_select
CREATE POLICY catalog_kinds_select ON tosho.catalog_kinds FOR SELECT TO authenticated USING (public.is_team_member(team_id));

-- POLICY tosho catalog_kinds catalog_kinds_update
CREATE POLICY catalog_kinds_update ON tosho.catalog_kinds FOR UPDATE TO authenticated USING (public.is_team_member(team_id)) WITH CHECK (public.is_team_member(team_id));

-- ROW SECURITY tosho catalog_method_merges
ALTER TABLE tosho.catalog_method_merges ENABLE ROW LEVEL SECURITY;

-- POLICY tosho catalog_method_merges catalog_method_merges_team_read
CREATE POLICY catalog_method_merges_team_read ON tosho.catalog_method_merges FOR SELECT USING (public.is_team_member(team_id));

-- ROW SECURITY tosho catalog_methods
ALTER TABLE tosho.catalog_methods ENABLE ROW LEVEL SECURITY;

-- POLICY tosho catalog_methods catalog_methods_delete
CREATE POLICY catalog_methods_delete ON tosho.catalog_methods FOR DELETE TO authenticated USING (public.is_team_member(team_id));

-- POLICY tosho catalog_methods catalog_methods_insert
CREATE POLICY catalog_methods_insert ON tosho.catalog_methods FOR INSERT TO authenticated WITH CHECK (public.is_team_member(team_id));

-- POLICY tosho catalog_methods catalog_methods_select
CREATE POLICY catalog_methods_select ON tosho.catalog_methods FOR SELECT TO authenticated USING (public.is_team_member(team_id));

-- POLICY tosho catalog_methods catalog_methods_update
CREATE POLICY catalog_methods_update ON tosho.catalog_methods FOR UPDATE TO authenticated USING (public.is_team_member(team_id)) WITH CHECK (public.is_team_member(team_id));

-- ROW SECURITY tosho catalog_model_methods
ALTER TABLE tosho.catalog_model_methods ENABLE ROW LEVEL SECURITY;

-- POLICY tosho catalog_model_methods catalog_model_methods_delete
CREATE POLICY catalog_model_methods_delete ON tosho.catalog_model_methods FOR DELETE TO authenticated USING ((EXISTS ( SELECT 1
   FROM tosho.catalog_models m
  WHERE ((m.id = catalog_model_methods.model_id) AND public.is_team_member(m.team_id)))));

-- POLICY tosho catalog_model_methods catalog_model_methods_insert
CREATE POLICY catalog_model_methods_insert ON tosho.catalog_model_methods FOR INSERT TO authenticated WITH CHECK ((EXISTS ( SELECT 1
   FROM tosho.catalog_models m
  WHERE ((m.id = catalog_model_methods.model_id) AND public.is_team_member(m.team_id)))));

-- POLICY tosho catalog_model_methods catalog_model_methods_select
CREATE POLICY catalog_model_methods_select ON tosho.catalog_model_methods FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM tosho.catalog_models m
  WHERE ((m.id = catalog_model_methods.model_id) AND public.is_team_member(m.team_id)))));

-- POLICY tosho catalog_model_methods catalog_model_methods_update
CREATE POLICY catalog_model_methods_update ON tosho.catalog_model_methods FOR UPDATE TO authenticated USING ((EXISTS ( SELECT 1
   FROM tosho.catalog_models m
  WHERE ((m.id = catalog_model_methods.model_id) AND public.is_team_member(m.team_id))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM tosho.catalog_models m
  WHERE ((m.id = catalog_model_methods.model_id) AND public.is_team_member(m.team_id)))));

-- ROW SECURITY tosho catalog_models
ALTER TABLE tosho.catalog_models ENABLE ROW LEVEL SECURITY;

-- POLICY tosho catalog_models catalog_models_delete
CREATE POLICY catalog_models_delete ON tosho.catalog_models FOR DELETE TO authenticated USING (public.is_team_member(team_id));

-- POLICY tosho catalog_models catalog_models_insert
CREATE POLICY catalog_models_insert ON tosho.catalog_models FOR INSERT TO authenticated WITH CHECK (public.is_team_member(team_id));

-- POLICY tosho catalog_models catalog_models_select
CREATE POLICY catalog_models_select ON tosho.catalog_models FOR SELECT TO authenticated USING (public.is_team_member(team_id));

-- POLICY tosho catalog_models catalog_models_update
CREATE POLICY catalog_models_update ON tosho.catalog_models FOR UPDATE TO authenticated USING (public.is_team_member(team_id)) WITH CHECK (public.is_team_member(team_id));

-- ROW SECURITY tosho catalog_price_tiers
ALTER TABLE tosho.catalog_price_tiers ENABLE ROW LEVEL SECURITY;

-- POLICY tosho catalog_price_tiers catalog_price_tiers_delete
CREATE POLICY catalog_price_tiers_delete ON tosho.catalog_price_tiers FOR DELETE TO authenticated USING ((EXISTS ( SELECT 1
   FROM tosho.catalog_models m
  WHERE ((m.id = catalog_price_tiers.model_id) AND public.is_team_member(m.team_id)))));

-- POLICY tosho catalog_price_tiers catalog_price_tiers_insert
CREATE POLICY catalog_price_tiers_insert ON tosho.catalog_price_tiers FOR INSERT TO authenticated WITH CHECK ((EXISTS ( SELECT 1
   FROM tosho.catalog_models m
  WHERE ((m.id = catalog_price_tiers.model_id) AND public.is_team_member(m.team_id)))));

-- POLICY tosho catalog_price_tiers catalog_price_tiers_select
CREATE POLICY catalog_price_tiers_select ON tosho.catalog_price_tiers FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM tosho.catalog_models m
  WHERE ((m.id = catalog_price_tiers.model_id) AND public.is_team_member(m.team_id)))));

-- POLICY tosho catalog_price_tiers catalog_price_tiers_update
CREATE POLICY catalog_price_tiers_update ON tosho.catalog_price_tiers FOR UPDATE TO authenticated USING ((EXISTS ( SELECT 1
   FROM tosho.catalog_models m
  WHERE ((m.id = catalog_price_tiers.model_id) AND public.is_team_member(m.team_id))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM tosho.catalog_models m
  WHERE ((m.id = catalog_price_tiers.model_id) AND public.is_team_member(m.team_id)))));

-- ROW SECURITY tosho catalog_print_positions
ALTER TABLE tosho.catalog_print_positions ENABLE ROW LEVEL SECURITY;

-- POLICY tosho catalog_print_positions catalog_print_positions_delete
CREATE POLICY catalog_print_positions_delete ON tosho.catalog_print_positions FOR DELETE TO authenticated USING ((EXISTS ( SELECT 1
   FROM tosho.catalog_kinds k
  WHERE ((k.id = catalog_print_positions.kind_id) AND public.is_team_member(k.team_id)))));

-- POLICY tosho catalog_print_positions catalog_print_positions_insert
CREATE POLICY catalog_print_positions_insert ON tosho.catalog_print_positions FOR INSERT TO authenticated WITH CHECK ((EXISTS ( SELECT 1
   FROM tosho.catalog_kinds k
  WHERE ((k.id = catalog_print_positions.kind_id) AND public.is_team_member(k.team_id)))));

-- POLICY tosho catalog_print_positions catalog_print_positions_select
CREATE POLICY catalog_print_positions_select ON tosho.catalog_print_positions FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM tosho.catalog_kinds k
  WHERE ((k.id = catalog_print_positions.kind_id) AND public.is_team_member(k.team_id)))));

-- POLICY tosho catalog_print_positions catalog_print_positions_update
CREATE POLICY catalog_print_positions_update ON tosho.catalog_print_positions FOR UPDATE TO authenticated USING ((EXISTS ( SELECT 1
   FROM tosho.catalog_kinds k
  WHERE ((k.id = catalog_print_positions.kind_id) AND public.is_team_member(k.team_id))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM tosho.catalog_kinds k
  WHERE ((k.id = catalog_print_positions.kind_id) AND public.is_team_member(k.team_id)))));

-- ROW SECURITY tosho catalog_types
ALTER TABLE tosho.catalog_types ENABLE ROW LEVEL SECURITY;

-- POLICY tosho catalog_types catalog_types_delete
CREATE POLICY catalog_types_delete ON tosho.catalog_types FOR DELETE TO authenticated USING (public.is_team_member(team_id));

-- POLICY tosho catalog_types catalog_types_insert
CREATE POLICY catalog_types_insert ON tosho.catalog_types FOR INSERT TO authenticated WITH CHECK (public.is_team_member(team_id));

-- POLICY tosho catalog_types catalog_types_select
CREATE POLICY catalog_types_select ON tosho.catalog_types FOR SELECT TO authenticated USING (public.is_team_member(team_id));

-- POLICY tosho catalog_types catalog_types_update
CREATE POLICY catalog_types_update ON tosho.catalog_types FOR UPDATE TO authenticated USING (public.is_team_member(team_id)) WITH CHECK (public.is_team_member(team_id));

-- ROW SECURITY tosho catalog_variants
ALTER TABLE tosho.catalog_variants ENABLE ROW LEVEL SECURITY;

-- POLICY tosho catalog_variants catalog_variants_delete
CREATE POLICY catalog_variants_delete ON tosho.catalog_variants FOR DELETE USING (public.is_team_member(team_id));

-- POLICY tosho catalog_variants catalog_variants_insert
CREATE POLICY catalog_variants_insert ON tosho.catalog_variants FOR INSERT WITH CHECK (public.is_team_member(team_id));

-- POLICY tosho catalog_variants catalog_variants_select
CREATE POLICY catalog_variants_select ON tosho.catalog_variants FOR SELECT USING (public.is_team_member(team_id));

-- POLICY tosho catalog_variants catalog_variants_update
CREATE POLICY catalog_variants_update ON tosho.catalog_variants FOR UPDATE USING (public.is_team_member(team_id)) WITH CHECK (public.is_team_member(team_id));

-- ROW SECURITY tosho commits
ALTER TABLE tosho.commits ENABLE ROW LEVEL SECURITY;

-- POLICY tosho commits commits_privileged_read
CREATE POLICY commits_privileged_read ON tosho.commits FOR SELECT USING (tosho.can_read_all_feature_adoption());

-- ROW SECURITY tosho company_pricing_rate_changes
ALTER TABLE tosho.company_pricing_rate_changes ENABLE ROW LEVEL SECURITY;

-- POLICY tosho company_pricing_rate_changes company_pricing_rate_changes_select
CREATE POLICY company_pricing_rate_changes_select ON tosho.company_pricing_rate_changes FOR SELECT USING ((EXISTS ( SELECT 1
   FROM tosho.memberships_view mv
  WHERE ((mv.workspace_id = company_pricing_rate_changes.workspace_id) AND (mv.user_id = auth.uid()) AND ((mv.access_role = 'owner'::tosho.workspace_role) OR (lower(COALESCE((mv.job_role)::text, ''::text)) = 'seo'::text))))));

-- ROW SECURITY tosho company_pricing_rates
ALTER TABLE tosho.company_pricing_rates ENABLE ROW LEVEL SECURITY;

-- POLICY tosho company_pricing_rates company_pricing_rates_insert
CREATE POLICY company_pricing_rates_insert ON tosho.company_pricing_rates FOR INSERT WITH CHECK ((EXISTS ( SELECT 1
   FROM tosho.memberships_view mv
  WHERE ((mv.workspace_id = company_pricing_rates.workspace_id) AND (mv.user_id = auth.uid()) AND ((mv.access_role = 'owner'::tosho.workspace_role) OR (lower(COALESCE((mv.job_role)::text, ''::text)) = 'seo'::text))))));

-- POLICY tosho company_pricing_rates company_pricing_rates_select
CREATE POLICY company_pricing_rates_select ON tosho.company_pricing_rates FOR SELECT USING ((EXISTS ( SELECT 1
   FROM tosho.memberships_view mv
  WHERE ((mv.workspace_id = company_pricing_rates.workspace_id) AND (mv.user_id = auth.uid())))));

-- POLICY tosho company_pricing_rates company_pricing_rates_update
CREATE POLICY company_pricing_rates_update ON tosho.company_pricing_rates FOR UPDATE USING ((EXISTS ( SELECT 1
   FROM tosho.memberships_view mv
  WHERE ((mv.workspace_id = company_pricing_rates.workspace_id) AND (mv.user_id = auth.uid()) AND ((mv.access_role = 'owner'::tosho.workspace_role) OR (lower(COALESCE((mv.job_role)::text, ''::text)) = 'seo'::text))))));

-- ROW SECURITY tosho contract_revisions
ALTER TABLE tosho.contract_revisions ENABLE ROW LEVEL SECURITY;

-- POLICY tosho contract_revisions contract_revisions_delete
CREATE POLICY contract_revisions_delete ON tosho.contract_revisions FOR DELETE USING (public.is_team_member(team_id));

-- POLICY tosho contract_revisions contract_revisions_insert
CREATE POLICY contract_revisions_insert ON tosho.contract_revisions FOR INSERT WITH CHECK (public.is_team_member(team_id));

-- POLICY tosho contract_revisions contract_revisions_select
CREATE POLICY contract_revisions_select ON tosho.contract_revisions FOR SELECT USING (public.is_team_member(team_id));

-- POLICY tosho contract_revisions contract_revisions_update
CREATE POLICY contract_revisions_update ON tosho.contract_revisions FOR UPDATE USING (public.is_team_member(team_id)) WITH CHECK (public.is_team_member(team_id));

-- ROW SECURITY tosho contractors
ALTER TABLE tosho.contractors ENABLE ROW LEVEL SECURITY;

-- POLICY tosho contractors contractors_delete
CREATE POLICY contractors_delete ON tosho.contractors FOR DELETE USING (public.is_team_member(team_id));

-- POLICY tosho contractors contractors_insert
CREATE POLICY contractors_insert ON tosho.contractors FOR INSERT WITH CHECK (public.is_team_member(team_id));

-- POLICY tosho contractors contractors_select
CREATE POLICY contractors_select ON tosho.contractors FOR SELECT USING (public.is_team_member(team_id));

-- POLICY tosho contractors contractors_update
CREATE POLICY contractors_update ON tosho.contractors FOR UPDATE USING (public.is_team_member(team_id)) WITH CHECK (public.is_team_member(team_id));

-- ROW SECURITY tosho crm_contacts
ALTER TABLE tosho.crm_contacts ENABLE ROW LEVEL SECURITY;

-- POLICY tosho crm_contacts crm_contacts_delete_member
CREATE POLICY crm_contacts_delete_member ON tosho.crm_contacts FOR DELETE TO authenticated USING (((EXISTS ( SELECT 1
   FROM tosho.memberships m
  WHERE ((m.workspace_id = crm_contacts.workspace_id) AND (m.user_id = auth.uid())))) AND (NOT tosho.is_user_blocked(auth.uid()))));

-- POLICY tosho crm_contacts crm_contacts_insert_member
CREATE POLICY crm_contacts_insert_member ON tosho.crm_contacts FOR INSERT TO authenticated WITH CHECK (((auth.uid() IS NOT NULL) AND (EXISTS ( SELECT 1
   FROM tosho.memberships m
  WHERE ((m.workspace_id = crm_contacts.workspace_id) AND (m.user_id = auth.uid())))) AND (NOT tosho.is_user_blocked(auth.uid()))));

-- POLICY tosho crm_contacts crm_contacts_select_member
CREATE POLICY crm_contacts_select_member ON tosho.crm_contacts FOR SELECT TO authenticated USING (((EXISTS ( SELECT 1
   FROM tosho.memberships m
  WHERE ((m.workspace_id = crm_contacts.workspace_id) AND (m.user_id = auth.uid())))) AND (NOT tosho.is_user_blocked(auth.uid()))));

-- POLICY tosho crm_contacts crm_contacts_update_member
CREATE POLICY crm_contacts_update_member ON tosho.crm_contacts FOR UPDATE TO authenticated USING (((EXISTS ( SELECT 1
   FROM tosho.memberships m
  WHERE ((m.workspace_id = crm_contacts.workspace_id) AND (m.user_id = auth.uid())))) AND (NOT tosho.is_user_blocked(auth.uid())))) WITH CHECK (((EXISTS ( SELECT 1
   FROM tosho.memberships m
  WHERE ((m.workspace_id = crm_contacts.workspace_id) AND (m.user_id = auth.uid())))) AND (NOT tosho.is_user_blocked(auth.uid()))));

-- ROW SECURITY tosho cron_config
ALTER TABLE tosho.cron_config ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY tosho customer_contracts
ALTER TABLE tosho.customer_contracts ENABLE ROW LEVEL SECURITY;

-- POLICY tosho customer_contracts customer_contracts_delete
CREATE POLICY customer_contracts_delete ON tosho.customer_contracts FOR DELETE TO authenticated USING ((public.is_team_member(team_id) AND tosho.is_order_document_clerk(auth.uid())));

-- POLICY tosho customer_contracts customer_contracts_insert
CREATE POLICY customer_contracts_insert ON tosho.customer_contracts FOR INSERT TO authenticated WITH CHECK ((public.is_team_member(team_id) AND tosho.is_order_document_clerk(auth.uid()) AND (EXISTS ( SELECT 1
   FROM tosho.customers c
  WHERE ((c.id = customer_contracts.customer_id) AND (c.team_id = customer_contracts.team_id))))));

-- POLICY tosho customer_contracts customer_contracts_select
CREATE POLICY customer_contracts_select ON tosho.customer_contracts FOR SELECT TO authenticated USING (public.is_team_member(team_id));

-- POLICY tosho customer_contracts customer_contracts_update
CREATE POLICY customer_contracts_update ON tosho.customer_contracts FOR UPDATE TO authenticated USING ((public.is_team_member(team_id) AND tosho.is_order_document_clerk(auth.uid()))) WITH CHECK ((public.is_team_member(team_id) AND tosho.is_order_document_clerk(auth.uid()) AND (EXISTS ( SELECT 1
   FROM tosho.customers c
  WHERE ((c.id = customer_contracts.customer_id) AND (c.team_id = customer_contracts.team_id))))));

-- ROW SECURITY tosho customers
ALTER TABLE tosho.customers ENABLE ROW LEVEL SECURITY;

-- POLICY tosho customers customers_delete
CREATE POLICY customers_delete ON tosho.customers FOR DELETE USING (public.has_team_role(team_id, ARRAY['super_admin'::text, 'manager'::text]));

-- POLICY tosho customers customers_insert
CREATE POLICY customers_insert ON tosho.customers FOR INSERT WITH CHECK (public.is_team_member(team_id));

-- POLICY tosho customers customers_select
CREATE POLICY customers_select ON tosho.customers FOR SELECT USING (public.is_team_member(team_id));

-- POLICY tosho customers customers_update
CREATE POLICY customers_update ON tosho.customers FOR UPDATE USING (public.is_team_member(team_id)) WITH CHECK (public.is_team_member(team_id));

-- ROW SECURITY tosho dev_news_last
ALTER TABLE tosho.dev_news_last ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY tosho dev_news_seen
ALTER TABLE tosho.dev_news_seen ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY tosho dev_requests
ALTER TABLE tosho.dev_requests ENABLE ROW LEVEL SECURITY;

-- POLICY tosho dev_requests dev_requests_delete
CREATE POLICY dev_requests_delete ON tosho.dev_requests FOR DELETE USING (tosho.is_owner_or_seo());

-- POLICY tosho dev_requests dev_requests_insert
CREATE POLICY dev_requests_insert ON tosho.dev_requests FOR INSERT WITH CHECK ((public.is_team_member(team_id) AND ((NOT is_private) OR tosho.is_owner_or_seo())));

-- POLICY tosho dev_requests dev_requests_privileged_read
CREATE POLICY dev_requests_privileged_read ON tosho.dev_requests FOR SELECT USING (tosho.is_owner_or_seo());

-- POLICY tosho dev_requests dev_requests_team_read
CREATE POLICY dev_requests_team_read ON tosho.dev_requests FOR SELECT USING (((NOT is_private) AND public.is_team_member(team_id)));

-- POLICY tosho dev_requests dev_requests_update
CREATE POLICY dev_requests_update ON tosho.dev_requests FOR UPDATE USING (tosho.is_owner_or_seo()) WITH CHECK (tosho.is_owner_or_seo());

-- ROW SECURITY tosho digest_log
ALTER TABLE tosho.digest_log ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY tosho document_counters
ALTER TABLE tosho.document_counters ENABLE ROW LEVEL SECURITY;

-- POLICY tosho document_counters document_counters_team_read
CREATE POLICY document_counters_team_read ON tosho.document_counters FOR SELECT USING (public.is_team_member(team_id));

-- POLICY tosho document_counters document_counters_team_write
CREATE POLICY document_counters_team_write ON tosho.document_counters USING (public.is_team_member(team_id)) WITH CHECK (public.is_team_member(team_id));

-- ROW SECURITY tosho employee_pay_defaults
ALTER TABLE tosho.employee_pay_defaults ENABLE ROW LEVEL SECURITY;

-- POLICY tosho employee_pay_defaults employee_pay_defaults_select
CREATE POLICY employee_pay_defaults_select ON tosho.employee_pay_defaults FOR SELECT TO authenticated USING ((tosho.is_workspace_admin(workspace_id) OR (EXISTS ( SELECT 1
   FROM tosho.employee_pay_rates r
  WHERE ((r.workspace_id = employee_pay_defaults.workspace_id) AND (r.user_id = auth.uid()))))));

-- POLICY tosho employee_pay_defaults employee_pay_defaults_write
CREATE POLICY employee_pay_defaults_write ON tosho.employee_pay_defaults TO authenticated USING (tosho.is_workspace_admin(workspace_id)) WITH CHECK (tosho.is_workspace_admin(workspace_id));

-- ROW SECURITY tosho employee_pay_month_close
ALTER TABLE tosho.employee_pay_month_close ENABLE ROW LEVEL SECURITY;

-- POLICY tosho employee_pay_month_close employee_pay_month_close_select
CREATE POLICY employee_pay_month_close_select ON tosho.employee_pay_month_close FOR SELECT TO authenticated USING ((tosho.is_workspace_admin(workspace_id) OR (user_id = auth.uid())));

-- POLICY tosho employee_pay_month_close employee_pay_month_close_write
CREATE POLICY employee_pay_month_close_write ON tosho.employee_pay_month_close TO authenticated USING (tosho.is_workspace_admin(workspace_id)) WITH CHECK (tosho.is_workspace_admin(workspace_id));

-- ROW SECURITY tosho employee_pay_rates
ALTER TABLE tosho.employee_pay_rates ENABLE ROW LEVEL SECURITY;

-- POLICY tosho employee_pay_rates employee_pay_rates_select
CREATE POLICY employee_pay_rates_select ON tosho.employee_pay_rates FOR SELECT TO authenticated USING ((tosho.is_workspace_admin(workspace_id) OR (user_id = auth.uid())));

-- POLICY tosho employee_pay_rates employee_pay_rates_write
CREATE POLICY employee_pay_rates_write ON tosho.employee_pay_rates TO authenticated USING (tosho.is_workspace_admin(workspace_id)) WITH CHECK (tosho.is_workspace_admin(workspace_id));

-- POLICY tosho team_member_employment_events employment_events_select_admin
CREATE POLICY employment_events_select_admin ON tosho.team_member_employment_events FOR SELECT TO authenticated USING (tosho.is_workspace_admin(workspace_id));

-- ROW SECURITY tosho entity_locks
ALTER TABLE tosho.entity_locks ENABLE ROW LEVEL SECURITY;

-- POLICY tosho entity_locks entity_locks_delete
CREATE POLICY entity_locks_delete ON tosho.entity_locks FOR DELETE USING (public.is_team_member(team_id));

-- POLICY tosho entity_locks entity_locks_insert
CREATE POLICY entity_locks_insert ON tosho.entity_locks FOR INSERT WITH CHECK (public.is_team_member(team_id));

-- POLICY tosho entity_locks entity_locks_select
CREATE POLICY entity_locks_select ON tosho.entity_locks FOR SELECT USING (public.is_team_member(team_id));

-- POLICY tosho entity_locks entity_locks_update
CREATE POLICY entity_locks_update ON tosho.entity_locks FOR UPDATE USING (public.is_team_member(team_id)) WITH CHECK (public.is_team_member(team_id));

-- ROW SECURITY tosho feature_adoption
ALTER TABLE tosho.feature_adoption ENABLE ROW LEVEL SECURITY;

-- POLICY tosho feature_adoption feature_adoption_privileged_read
CREATE POLICY feature_adoption_privileged_read ON tosho.feature_adoption FOR SELECT USING (tosho.can_read_all_feature_adoption());

-- POLICY tosho feature_adoption feature_adoption_self_read
CREATE POLICY feature_adoption_self_read ON tosho.feature_adoption FOR SELECT USING ((user_id = auth.uid()));

-- ROW SECURITY tosho feature_hints
ALTER TABLE tosho.feature_hints ENABLE ROW LEVEL SECURITY;

-- POLICY tosho feature_hints feature_hints_self_insert
CREATE POLICY feature_hints_self_insert ON tosho.feature_hints FOR INSERT WITH CHECK ((user_id = auth.uid()));

-- POLICY tosho feature_hints feature_hints_self_read
CREATE POLICY feature_hints_self_read ON tosho.feature_hints FOR SELECT USING ((user_id = auth.uid()));

-- POLICY tosho feature_hints feature_hints_self_update
CREATE POLICY feature_hints_self_update ON tosho.feature_hints FOR UPDATE USING ((user_id = auth.uid())) WITH CHECK ((user_id = auth.uid()));

-- ROW SECURITY tosho file_share_links
ALTER TABLE tosho.file_share_links ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY tosho finance_accounts
ALTER TABLE tosho.finance_accounts ENABLE ROW LEVEL SECURITY;

-- POLICY tosho finance_accounts finance_accounts_delete
CREATE POLICY finance_accounts_delete ON tosho.finance_accounts FOR DELETE USING (tosho.has_finance_access(team_id));

-- POLICY tosho finance_accounts finance_accounts_insert
CREATE POLICY finance_accounts_insert ON tosho.finance_accounts FOR INSERT WITH CHECK (tosho.has_finance_access(team_id));

-- POLICY tosho finance_accounts finance_accounts_select
CREATE POLICY finance_accounts_select ON tosho.finance_accounts FOR SELECT USING (tosho.has_finance_access(team_id));

-- POLICY tosho finance_accounts finance_accounts_update
CREATE POLICY finance_accounts_update ON tosho.finance_accounts FOR UPDATE USING (tosho.has_finance_access(team_id)) WITH CHECK (tosho.has_finance_access(team_id));

-- ROW SECURITY tosho finance_expense_allocations
ALTER TABLE tosho.finance_expense_allocations ENABLE ROW LEVEL SECURITY;

-- POLICY tosho finance_expense_allocations finance_expense_allocations_delete
CREATE POLICY finance_expense_allocations_delete ON tosho.finance_expense_allocations FOR DELETE USING (tosho.has_finance_access(team_id));

-- POLICY tosho finance_expense_allocations finance_expense_allocations_insert
CREATE POLICY finance_expense_allocations_insert ON tosho.finance_expense_allocations FOR INSERT WITH CHECK (tosho.has_finance_access(team_id));

-- POLICY tosho finance_expense_allocations finance_expense_allocations_select
CREATE POLICY finance_expense_allocations_select ON tosho.finance_expense_allocations FOR SELECT USING (tosho.has_finance_access(team_id));

-- POLICY tosho finance_expense_allocations finance_expense_allocations_update
CREATE POLICY finance_expense_allocations_update ON tosho.finance_expense_allocations FOR UPDATE USING (tosho.has_finance_access(team_id)) WITH CHECK (tosho.has_finance_access(team_id));

-- ROW SECURITY tosho finance_expense_categories
ALTER TABLE tosho.finance_expense_categories ENABLE ROW LEVEL SECURITY;

-- POLICY tosho finance_expense_categories finance_expense_categories_delete
CREATE POLICY finance_expense_categories_delete ON tosho.finance_expense_categories FOR DELETE USING (tosho.has_finance_access(team_id));

-- POLICY tosho finance_expense_categories finance_expense_categories_insert
CREATE POLICY finance_expense_categories_insert ON tosho.finance_expense_categories FOR INSERT WITH CHECK (tosho.has_finance_access(team_id));

-- POLICY tosho finance_expense_categories finance_expense_categories_select
CREATE POLICY finance_expense_categories_select ON tosho.finance_expense_categories FOR SELECT USING (tosho.has_finance_access(team_id));

-- POLICY tosho finance_expense_categories finance_expense_categories_update
CREATE POLICY finance_expense_categories_update ON tosho.finance_expense_categories FOR UPDATE USING (tosho.has_finance_access(team_id)) WITH CHECK (tosho.has_finance_access(team_id));

-- ROW SECURITY tosho finance_expense_monthly_amounts
ALTER TABLE tosho.finance_expense_monthly_amounts ENABLE ROW LEVEL SECURITY;

-- POLICY tosho finance_expense_monthly_amounts finance_expense_monthly_amounts_delete
CREATE POLICY finance_expense_monthly_amounts_delete ON tosho.finance_expense_monthly_amounts FOR DELETE USING (public.is_team_member(team_id));

-- POLICY tosho finance_expense_monthly_amounts finance_expense_monthly_amounts_insert
CREATE POLICY finance_expense_monthly_amounts_insert ON tosho.finance_expense_monthly_amounts FOR INSERT WITH CHECK (public.is_team_member(team_id));

-- POLICY tosho finance_expense_monthly_amounts finance_expense_monthly_amounts_select
CREATE POLICY finance_expense_monthly_amounts_select ON tosho.finance_expense_monthly_amounts FOR SELECT USING (public.is_team_member(team_id));

-- POLICY tosho finance_expense_monthly_amounts finance_expense_monthly_amounts_update
CREATE POLICY finance_expense_monthly_amounts_update ON tosho.finance_expense_monthly_amounts FOR UPDATE USING (public.is_team_member(team_id)) WITH CHECK (public.is_team_member(team_id));

-- ROW SECURITY tosho finance_expenses
ALTER TABLE tosho.finance_expenses ENABLE ROW LEVEL SECURITY;

-- POLICY tosho finance_expenses finance_expenses_delete
CREATE POLICY finance_expenses_delete ON tosho.finance_expenses FOR DELETE USING (tosho.has_finance_access(team_id));

-- POLICY tosho finance_expenses finance_expenses_insert
CREATE POLICY finance_expenses_insert ON tosho.finance_expenses FOR INSERT WITH CHECK (tosho.has_finance_access(team_id));

-- POLICY tosho finance_expenses finance_expenses_select
CREATE POLICY finance_expenses_select ON tosho.finance_expenses FOR SELECT USING (tosho.has_finance_access(team_id));

-- POLICY tosho finance_expenses finance_expenses_update
CREATE POLICY finance_expenses_update ON tosho.finance_expenses FOR UPDATE USING (tosho.has_finance_access(team_id)) WITH CHECK (tosho.has_finance_access(team_id));

-- ROW SECURITY tosho finance_invoices
ALTER TABLE tosho.finance_invoices ENABLE ROW LEVEL SECURITY;

-- POLICY tosho finance_invoices finance_invoices_delete
CREATE POLICY finance_invoices_delete ON tosho.finance_invoices FOR DELETE USING (tosho.has_finance_access(team_id));

-- POLICY tosho finance_invoices finance_invoices_insert
CREATE POLICY finance_invoices_insert ON tosho.finance_invoices FOR INSERT WITH CHECK (tosho.has_finance_access(team_id));

-- POLICY tosho finance_invoices finance_invoices_select
CREATE POLICY finance_invoices_select ON tosho.finance_invoices FOR SELECT USING (tosho.has_finance_access(team_id));

-- POLICY tosho finance_invoices finance_invoices_update
CREATE POLICY finance_invoices_update ON tosho.finance_invoices FOR UPDATE USING (tosho.has_finance_access(team_id)) WITH CHECK (tosho.has_finance_access(team_id));

-- ROW SECURITY tosho finance_legal_entities
ALTER TABLE tosho.finance_legal_entities ENABLE ROW LEVEL SECURITY;

-- POLICY tosho finance_legal_entities finance_legal_entities_delete
CREATE POLICY finance_legal_entities_delete ON tosho.finance_legal_entities FOR DELETE USING (tosho.has_finance_access(team_id));

-- POLICY tosho finance_legal_entities finance_legal_entities_insert
CREATE POLICY finance_legal_entities_insert ON tosho.finance_legal_entities FOR INSERT WITH CHECK (tosho.has_finance_access(team_id));

-- POLICY tosho finance_legal_entities finance_legal_entities_select
CREATE POLICY finance_legal_entities_select ON tosho.finance_legal_entities FOR SELECT USING (tosho.has_finance_access(team_id));

-- POLICY tosho finance_legal_entities finance_legal_entities_update
CREATE POLICY finance_legal_entities_update ON tosho.finance_legal_entities FOR UPDATE USING (tosho.has_finance_access(team_id)) WITH CHECK (tosho.has_finance_access(team_id));

-- ROW SECURITY tosho finance_order_meta
ALTER TABLE tosho.finance_order_meta ENABLE ROW LEVEL SECURITY;

-- POLICY tosho finance_order_meta finance_order_meta_delete
CREATE POLICY finance_order_meta_delete ON tosho.finance_order_meta FOR DELETE USING (tosho.has_finance_access(team_id));

-- POLICY tosho finance_order_meta finance_order_meta_insert
CREATE POLICY finance_order_meta_insert ON tosho.finance_order_meta FOR INSERT WITH CHECK (tosho.has_finance_access(team_id));

-- POLICY tosho finance_order_meta finance_order_meta_select
CREATE POLICY finance_order_meta_select ON tosho.finance_order_meta FOR SELECT USING (tosho.has_finance_access(team_id));

-- POLICY tosho finance_order_meta finance_order_meta_update
CREATE POLICY finance_order_meta_update ON tosho.finance_order_meta FOR UPDATE USING (tosho.has_finance_access(team_id)) WITH CHECK (tosho.has_finance_access(team_id));

-- ROW SECURITY tosho finance_payments
ALTER TABLE tosho.finance_payments ENABLE ROW LEVEL SECURITY;

-- POLICY tosho finance_payments finance_payments_delete
CREATE POLICY finance_payments_delete ON tosho.finance_payments FOR DELETE USING (tosho.has_finance_access(team_id));

-- POLICY tosho finance_payments finance_payments_insert
CREATE POLICY finance_payments_insert ON tosho.finance_payments FOR INSERT WITH CHECK (tosho.has_finance_access(team_id));

-- POLICY tosho finance_payments finance_payments_select
CREATE POLICY finance_payments_select ON tosho.finance_payments FOR SELECT USING (tosho.has_finance_access(team_id));

-- POLICY tosho finance_payments finance_payments_update
CREATE POLICY finance_payments_update ON tosho.finance_payments FOR UPDATE USING (tosho.has_finance_access(team_id)) WITH CHECK (tosho.has_finance_access(team_id));

-- ROW SECURITY tosho finance_payout_meta
ALTER TABLE tosho.finance_payout_meta ENABLE ROW LEVEL SECURITY;

-- POLICY tosho finance_payout_meta finance_payout_meta_delete
CREATE POLICY finance_payout_meta_delete ON tosho.finance_payout_meta FOR DELETE USING (tosho.has_payroll_access(team_id));

-- POLICY tosho finance_payout_meta finance_payout_meta_insert
CREATE POLICY finance_payout_meta_insert ON tosho.finance_payout_meta FOR INSERT WITH CHECK (tosho.has_payroll_access(team_id));

-- POLICY tosho finance_payout_meta finance_payout_meta_select
CREATE POLICY finance_payout_meta_select ON tosho.finance_payout_meta FOR SELECT USING (tosho.has_payroll_access(team_id));

-- POLICY tosho finance_payout_meta finance_payout_meta_update
CREATE POLICY finance_payout_meta_update ON tosho.finance_payout_meta FOR UPDATE USING (tosho.has_payroll_access(team_id)) WITH CHECK (tosho.has_payroll_access(team_id));

-- ROW SECURITY tosho finance_taxes
ALTER TABLE tosho.finance_taxes ENABLE ROW LEVEL SECURITY;

-- POLICY tosho finance_taxes finance_taxes_delete
CREATE POLICY finance_taxes_delete ON tosho.finance_taxes FOR DELETE USING (tosho.has_finance_access(team_id));

-- POLICY tosho finance_taxes finance_taxes_insert
CREATE POLICY finance_taxes_insert ON tosho.finance_taxes FOR INSERT WITH CHECK (tosho.has_finance_access(team_id));

-- POLICY tosho finance_taxes finance_taxes_select
CREATE POLICY finance_taxes_select ON tosho.finance_taxes FOR SELECT USING (tosho.has_finance_access(team_id));

-- POLICY tosho finance_taxes finance_taxes_update
CREATE POLICY finance_taxes_update ON tosho.finance_taxes FOR UPDATE USING (tosho.has_finance_access(team_id)) WITH CHECK (tosho.has_finance_access(team_id));

-- POLICY tosho _healthcheck healthcheck_select
CREATE POLICY healthcheck_select ON tosho._healthcheck FOR SELECT TO authenticated USING (true);

-- ROW SECURITY tosho instagram_messages
ALTER TABLE tosho.instagram_messages ENABLE ROW LEVEL SECURITY;

-- POLICY tosho instagram_messages instagram_messages_select
CREATE POLICY instagram_messages_select ON tosho.instagram_messages FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM tosho.instagram_requests r
  WHERE ((r.id = instagram_messages.request_id) AND tosho.can_read_instagram_requests(r.team_id, r.kind)))));

-- ROW SECURITY tosho instagram_request_events
ALTER TABLE tosho.instagram_request_events ENABLE ROW LEVEL SECURITY;

-- POLICY tosho instagram_request_events instagram_request_events_select
CREATE POLICY instagram_request_events_select ON tosho.instagram_request_events FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM tosho.instagram_requests r
  WHERE ((r.id = instagram_request_events.request_id) AND tosho.can_read_instagram_requests(r.team_id, r.kind)))));

-- ROW SECURITY tosho instagram_requests
ALTER TABLE tosho.instagram_requests ENABLE ROW LEVEL SECURITY;

-- POLICY tosho instagram_requests instagram_requests_select
CREATE POLICY instagram_requests_select ON tosho.instagram_requests FOR SELECT TO authenticated USING (tosho.can_read_instagram_requests(team_id, kind));

-- ROW SECURITY tosho instagram_settings
ALTER TABLE tosho.instagram_settings ENABLE ROW LEVEL SECURITY;

-- POLICY tosho instagram_settings instagram_settings_select
CREATE POLICY instagram_settings_select ON tosho.instagram_settings FOR SELECT TO authenticated USING (tosho.can_read_instagram_requests(team_id, 'ad'::text));

-- POLICY tosho workspace_invites invites_delete_owner_admin
CREATE POLICY invites_delete_owner_admin ON tosho.workspace_invites FOR DELETE TO authenticated USING ((EXISTS ( SELECT 1
   FROM tosho.memberships m
  WHERE ((m.workspace_id = workspace_invites.workspace_id) AND (m.user_id = auth.uid()) AND (m.role = ANY (ARRAY['owner'::tosho.workspace_role, 'admin'::tosho.workspace_role]))))));

-- POLICY tosho workspace_invites invites_select_owner_admin
CREATE POLICY invites_select_owner_admin ON tosho.workspace_invites FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM tosho.memberships m
  WHERE ((m.workspace_id = workspace_invites.workspace_id) AND (m.user_id = auth.uid()) AND (m.role = ANY (ARRAY['owner'::tosho.workspace_role, 'admin'::tosho.workspace_role]))))));

-- ROW SECURITY tosho leads
ALTER TABLE tosho.leads ENABLE ROW LEVEL SECURITY;

-- POLICY tosho leads leads_delete
CREATE POLICY leads_delete ON tosho.leads FOR DELETE USING (public.is_team_member(team_id));

-- POLICY tosho leads leads_insert
CREATE POLICY leads_insert ON tosho.leads FOR INSERT WITH CHECK (public.is_team_member(team_id));

-- POLICY tosho leads leads_select
CREATE POLICY leads_select ON tosho.leads FOR SELECT USING (public.is_team_member(team_id));

-- POLICY tosho leads leads_update
CREATE POLICY leads_update ON tosho.leads FOR UPDATE USING (public.is_team_member(team_id)) WITH CHECK (public.is_team_member(team_id));

-- ROW SECURITY tosho marketing_visuals
ALTER TABLE tosho.marketing_visuals ENABLE ROW LEVEL SECURITY;

-- POLICY tosho marketing_visuals marketing_visuals_delete
CREATE POLICY marketing_visuals_delete ON tosho.marketing_visuals FOR DELETE USING (public.is_team_member(team_id));

-- POLICY tosho marketing_visuals marketing_visuals_insert
CREATE POLICY marketing_visuals_insert ON tosho.marketing_visuals FOR INSERT WITH CHECK (public.is_team_member(team_id));

-- POLICY tosho marketing_visuals marketing_visuals_select
CREATE POLICY marketing_visuals_select ON tosho.marketing_visuals FOR SELECT USING (public.is_team_member(team_id));

-- POLICY tosho marketing_visuals marketing_visuals_update
CREATE POLICY marketing_visuals_update ON tosho.marketing_visuals FOR UPDATE USING (public.is_team_member(team_id)) WITH CHECK (public.is_team_member(team_id));

-- ROW SECURITY tosho member_seen_modules
ALTER TABLE tosho.member_seen_modules ENABLE ROW LEVEL SECURITY;

-- POLICY tosho member_seen_modules member_seen_modules_own
CREATE POLICY member_seen_modules_own ON tosho.member_seen_modules TO authenticated USING ((user_id = auth.uid())) WITH CHECK ((user_id = auth.uid()));

-- ROW SECURITY tosho memberships
ALTER TABLE tosho.memberships ENABLE ROW LEVEL SECURITY;

-- POLICY tosho memberships memberships_delete_admin_or_self
CREATE POLICY memberships_delete_admin_or_self ON tosho.memberships FOR DELETE TO authenticated USING (((auth.uid() IS NOT NULL) AND (tosho.is_workspace_admin(workspace_id, auth.uid()) OR (user_id = auth.uid())) AND (NOT tosho.is_last_owner(workspace_id, user_id))));

-- POLICY tosho memberships memberships_delete_owner
CREATE POLICY memberships_delete_owner ON tosho.memberships FOR DELETE TO authenticated USING (tosho.is_workspace_owner(workspace_id));

-- POLICY tosho memberships memberships_insert_owner_admin
CREATE POLICY memberships_insert_owner_admin ON tosho.memberships FOR INSERT TO authenticated WITH CHECK (((auth.uid() IS NOT NULL) AND tosho.is_workspace_admin(workspace_id)));

-- POLICY tosho memberships memberships_select_member
CREATE POLICY memberships_select_member ON tosho.memberships FOR SELECT TO authenticated USING (tosho.is_workspace_member(workspace_id));

-- POLICY tosho memberships memberships_update_owner
CREATE POLICY memberships_update_owner ON tosho.memberships FOR UPDATE TO authenticated USING (tosho.is_workspace_owner(workspace_id)) WITH CHECK (tosho.is_workspace_owner(workspace_id));

-- POLICY tosho memberships memberships_update_owner_role_only
CREATE POLICY memberships_update_owner_role_only ON tosho.memberships FOR UPDATE TO authenticated USING (tosho.is_workspace_owner(workspace_id, auth.uid())) WITH CHECK ((tosho.is_workspace_owner(workspace_id, auth.uid()) AND (workspace_id = ( SELECT m2.workspace_id
   FROM tosho.memberships m2
  WHERE (m2.id = memberships.id))) AND (user_id = ( SELECT m2.user_id
   FROM tosho.memberships m2
  WHERE (m2.id = memberships.id))) AND (NOT ((( SELECT m_old.role
   FROM tosho.memberships m_old
  WHERE (m_old.id = memberships.id)) = 'owner'::tosho.workspace_role) AND (role <> 'owner'::tosho.workspace_role) AND tosho.is_last_owner(workspace_id, user_id)))));

-- ROW SECURITY tosho method_directory
ALTER TABLE tosho.method_directory ENABLE ROW LEVEL SECURITY;

-- POLICY tosho method_directory method_directory_team_delete
CREATE POLICY method_directory_team_delete ON tosho.method_directory FOR DELETE USING (public.is_team_member(team_id));

-- POLICY tosho method_directory method_directory_team_insert
CREATE POLICY method_directory_team_insert ON tosho.method_directory FOR INSERT WITH CHECK (public.is_team_member(team_id));

-- POLICY tosho method_directory method_directory_team_read
CREATE POLICY method_directory_team_read ON tosho.method_directory FOR SELECT USING (public.is_team_member(team_id));

-- POLICY tosho method_directory method_directory_team_update
CREATE POLICY method_directory_team_update ON tosho.method_directory FOR UPDATE USING (public.is_team_member(team_id)) WITH CHECK (public.is_team_member(team_id));

-- ROW SECURITY tosho name_declensions
ALTER TABLE tosho.name_declensions ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY tosho notification_deliveries
ALTER TABLE tosho.notification_deliveries ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY tosho nova_poshta_settings
ALTER TABLE tosho.nova_poshta_settings ENABLE ROW LEVEL SECURITY;

-- POLICY tosho nova_poshta_settings nps_insert_team
CREATE POLICY nps_insert_team ON tosho.nova_poshta_settings FOR INSERT TO authenticated WITH CHECK (public.is_team_member(team_id));

-- POLICY tosho nova_poshta_settings nps_select_team
CREATE POLICY nps_select_team ON tosho.nova_poshta_settings FOR SELECT TO authenticated USING (public.is_team_member(team_id));

-- POLICY tosho nova_poshta_settings nps_update_team
CREATE POLICY nps_update_team ON tosho.nova_poshta_settings FOR UPDATE TO authenticated USING (public.is_team_member(team_id)) WITH CHECK (public.is_team_member(team_id));

-- ROW SECURITY tosho order_approvals
ALTER TABLE tosho.order_approvals ENABLE ROW LEVEL SECURITY;

-- POLICY tosho order_approvals order_approvals_insert
CREATE POLICY order_approvals_insert ON tosho.order_approvals FOR INSERT TO authenticated WITH CHECK (public.is_team_member(team_id));

-- POLICY tosho order_approvals order_approvals_select
CREATE POLICY order_approvals_select ON tosho.order_approvals FOR SELECT TO authenticated USING (public.is_team_member(team_id));

-- POLICY tosho order_approvals order_approvals_update
CREATE POLICY order_approvals_update ON tosho.order_approvals FOR UPDATE TO authenticated USING (public.is_team_member(team_id)) WITH CHECK (public.is_team_member(team_id));

-- ROW SECURITY tosho order_document_dispatches
ALTER TABLE tosho.order_document_dispatches ENABLE ROW LEVEL SECURITY;

-- POLICY tosho order_document_dispatches order_document_dispatches_delete
CREATE POLICY order_document_dispatches_delete ON tosho.order_document_dispatches FOR DELETE TO authenticated USING ((public.is_team_member(team_id) AND (created_by = auth.uid())));

-- POLICY tosho order_document_dispatches order_document_dispatches_insert
CREATE POLICY order_document_dispatches_insert ON tosho.order_document_dispatches FOR INSERT TO authenticated WITH CHECK (public.is_team_member(team_id));

-- POLICY tosho order_document_dispatches order_document_dispatches_select
CREATE POLICY order_document_dispatches_select ON tosho.order_document_dispatches FOR SELECT TO authenticated USING (public.is_team_member(team_id));

-- ROW SECURITY tosho order_items
ALTER TABLE tosho.order_items ENABLE ROW LEVEL SECURITY;

-- POLICY tosho order_items order_items_delete
CREATE POLICY order_items_delete ON tosho.order_items FOR DELETE USING (public.is_team_member(team_id));

-- POLICY tosho order_items order_items_insert
CREATE POLICY order_items_insert ON tosho.order_items FOR INSERT WITH CHECK (public.is_team_member(team_id));

-- POLICY tosho order_items order_items_select
CREATE POLICY order_items_select ON tosho.order_items FOR SELECT USING (public.is_team_member(team_id));

-- POLICY tosho order_items order_items_update
CREATE POLICY order_items_update ON tosho.order_items FOR UPDATE USING (public.is_team_member(team_id)) WITH CHECK (public.is_team_member(team_id));

-- ROW SECURITY tosho order_purchases
ALTER TABLE tosho.order_purchases ENABLE ROW LEVEL SECURITY;

-- POLICY tosho order_purchases order_purchases_select
CREATE POLICY order_purchases_select ON tosho.order_purchases FOR SELECT TO authenticated USING ((public.is_team_member(team_id) AND tosho.has_finance_access(team_id)));

-- ROW SECURITY tosho orders
ALTER TABLE tosho.orders ENABLE ROW LEVEL SECURITY;

-- POLICY tosho orders orders_delete
CREATE POLICY orders_delete ON tosho.orders FOR DELETE USING (public.is_team_member(team_id));

-- POLICY tosho orders orders_insert
CREATE POLICY orders_insert ON tosho.orders FOR INSERT WITH CHECK (public.is_team_member(team_id));

-- POLICY tosho orders orders_select
CREATE POLICY orders_select ON tosho.orders FOR SELECT USING (public.is_team_member(team_id));

-- POLICY tosho orders orders_update
CREATE POLICY orders_update ON tosho.orders FOR UPDATE USING (public.is_team_member(team_id)) WITH CHECK (public.is_team_member(team_id));

-- ROW SECURITY tosho payroll_entries
ALTER TABLE tosho.payroll_entries ENABLE ROW LEVEL SECURITY;

-- POLICY tosho payroll_entries payroll_entries_delete
CREATE POLICY payroll_entries_delete ON tosho.payroll_entries FOR DELETE TO authenticated USING ((EXISTS ( SELECT 1
   FROM tosho.memberships_view mv
  WHERE ((mv.workspace_id = payroll_entries.workspace_id) AND (mv.user_id = auth.uid()) AND ((lower(COALESCE((mv.access_role)::text, ''::text)) = 'owner'::text) OR (lower(COALESCE((mv.job_role)::text, ''::text)) = 'seo'::text))))));

-- POLICY tosho payroll_entries payroll_entries_insert
CREATE POLICY payroll_entries_insert ON tosho.payroll_entries FOR INSERT TO authenticated WITH CHECK ((EXISTS ( SELECT 1
   FROM tosho.memberships_view mv
  WHERE ((mv.workspace_id = payroll_entries.workspace_id) AND (mv.user_id = auth.uid()) AND ((lower(COALESCE((mv.access_role)::text, ''::text)) = 'owner'::text) OR (lower(COALESCE((mv.job_role)::text, ''::text)) = 'seo'::text))))));

-- POLICY tosho payroll_entries payroll_entries_select
CREATE POLICY payroll_entries_select ON tosho.payroll_entries FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM tosho.memberships_view mv
  WHERE ((mv.workspace_id = payroll_entries.workspace_id) AND (mv.user_id = auth.uid()) AND ((lower(COALESCE((mv.access_role)::text, ''::text)) = 'owner'::text) OR (lower(COALESCE((mv.job_role)::text, ''::text)) = 'seo'::text))))));

-- POLICY tosho payroll_entries payroll_entries_update
CREATE POLICY payroll_entries_update ON tosho.payroll_entries FOR UPDATE TO authenticated USING ((EXISTS ( SELECT 1
   FROM tosho.memberships_view mv
  WHERE ((mv.workspace_id = payroll_entries.workspace_id) AND (mv.user_id = auth.uid()) AND ((lower(COALESCE((mv.access_role)::text, ''::text)) = 'owner'::text) OR (lower(COALESCE((mv.job_role)::text, ''::text)) = 'seo'::text)))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM tosho.memberships_view mv
  WHERE ((mv.workspace_id = payroll_entries.workspace_id) AND (mv.user_id = auth.uid()) AND ((lower(COALESCE((mv.access_role)::text, ''::text)) = 'owner'::text) OR (lower(COALESCE((mv.job_role)::text, ''::text)) = 'seo'::text))))));

-- POLICY tosho team_member_probation_events probation_events_select_admin
CREATE POLICY probation_events_select_admin ON tosho.team_member_probation_events FOR SELECT TO authenticated USING (tosho.is_workspace_admin(workspace_id));

-- ROW SECURITY tosho product_update_reads
ALTER TABLE tosho.product_update_reads ENABLE ROW LEVEL SECURITY;

-- POLICY tosho product_update_reads product_update_reads_insert
CREATE POLICY product_update_reads_insert ON tosho.product_update_reads FOR INSERT WITH CHECK ((user_id = auth.uid()));

-- POLICY tosho product_update_reads product_update_reads_privileged
CREATE POLICY product_update_reads_privileged ON tosho.product_update_reads FOR SELECT USING (tosho.can_read_all_feature_adoption());

-- POLICY tosho product_update_reads product_update_reads_self
CREATE POLICY product_update_reads_self ON tosho.product_update_reads FOR SELECT USING ((user_id = auth.uid()));

-- ROW SECURITY tosho product_updates
ALTER TABLE tosho.product_updates ENABLE ROW LEVEL SECURITY;

-- POLICY tosho product_updates product_updates_read
CREATE POLICY product_updates_read ON tosho.product_updates FOR SELECT USING ((auth.uid() IS NOT NULL));

-- POLICY tosho quote_status_history qsh_insert
CREATE POLICY qsh_insert ON tosho.quote_status_history FOR INSERT WITH CHECK (public.is_team_member(team_id));

-- POLICY tosho quote_status_history qsh_select
CREATE POLICY qsh_select ON tosho.quote_status_history FOR SELECT USING (public.is_team_member(team_id));

-- ROW SECURITY tosho quote_attachments
ALTER TABLE tosho.quote_attachments ENABLE ROW LEVEL SECURITY;

-- POLICY tosho quote_attachments quote_attachments_delete
CREATE POLICY quote_attachments_delete ON tosho.quote_attachments FOR DELETE USING (public.has_team_role(team_id, ARRAY['super_admin'::text, 'manager'::text]));

-- POLICY tosho quote_attachments quote_attachments_insert
CREATE POLICY quote_attachments_insert ON tosho.quote_attachments FOR INSERT TO authenticated WITH CHECK (public.is_team_member(team_id));

-- POLICY tosho quote_attachments quote_attachments_select
CREATE POLICY quote_attachments_select ON tosho.quote_attachments FOR SELECT TO authenticated USING (public.is_team_member(team_id));

-- ROW SECURITY tosho quote_comments
ALTER TABLE tosho.quote_comments ENABLE ROW LEVEL SECURITY;

-- POLICY tosho quote_comments quote_comments_delete
CREATE POLICY quote_comments_delete ON tosho.quote_comments FOR DELETE USING ((public.has_team_role(team_id, ARRAY['super_admin'::text, 'manager'::text]) OR (created_by = auth.uid())));

-- POLICY tosho quote_comments quote_comments_insert
CREATE POLICY quote_comments_insert ON tosho.quote_comments FOR INSERT WITH CHECK ((public.is_team_member(team_id) AND ((visibility = 'team'::text) OR tosho.has_finance_access(team_id))));

-- POLICY tosho quote_comments quote_comments_select
CREATE POLICY quote_comments_select ON tosho.quote_comments FOR SELECT USING ((public.is_team_member(team_id) AND ((visibility = 'team'::text) OR tosho.has_finance_access(team_id))));

-- POLICY tosho quote_comments quote_comments_update
CREATE POLICY quote_comments_update ON tosho.quote_comments FOR UPDATE USING ((public.is_team_member(team_id) AND ((created_by = auth.uid()) OR public.has_team_role(team_id, ARRAY['super_admin'::text, 'manager'::text])))) WITH CHECK (public.is_team_member(team_id));

-- ROW SECURITY tosho quote_counters
ALTER TABLE tosho.quote_counters ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY tosho quote_item_runs
ALTER TABLE tosho.quote_item_runs ENABLE ROW LEVEL SECURITY;

-- POLICY tosho quote_item_runs quote_item_runs_delete
CREATE POLICY quote_item_runs_delete ON tosho.quote_item_runs FOR DELETE USING ((EXISTS ( SELECT 1
   FROM tosho.quotes q
  WHERE ((q.id = quote_item_runs.quote_id) AND public.is_team_member(q.team_id)))));

-- POLICY tosho quote_item_runs quote_item_runs_insert
CREATE POLICY quote_item_runs_insert ON tosho.quote_item_runs FOR INSERT WITH CHECK ((EXISTS ( SELECT 1
   FROM tosho.quotes q
  WHERE ((q.id = quote_item_runs.quote_id) AND public.is_team_member(q.team_id)))));

-- POLICY tosho quote_item_runs quote_item_runs_select
CREATE POLICY quote_item_runs_select ON tosho.quote_item_runs FOR SELECT USING ((EXISTS ( SELECT 1
   FROM tosho.quotes q
  WHERE ((q.id = quote_item_runs.quote_id) AND public.is_team_member(q.team_id)))));

-- POLICY tosho quote_item_runs quote_item_runs_update
CREATE POLICY quote_item_runs_update ON tosho.quote_item_runs FOR UPDATE USING ((EXISTS ( SELECT 1
   FROM tosho.quotes q
  WHERE ((q.id = quote_item_runs.quote_id) AND public.is_team_member(q.team_id)))));

-- ROW SECURITY tosho quote_items
ALTER TABLE tosho.quote_items ENABLE ROW LEVEL SECURITY;

-- POLICY tosho quote_items quote_items_delete
CREATE POLICY quote_items_delete ON tosho.quote_items FOR DELETE USING (public.has_team_role(team_id, ARRAY['super_admin'::text, 'manager'::text]));

-- POLICY tosho quote_items quote_items_insert
CREATE POLICY quote_items_insert ON tosho.quote_items FOR INSERT WITH CHECK (public.is_team_member(team_id));

-- POLICY tosho quote_items quote_items_select
CREATE POLICY quote_items_select ON tosho.quote_items FOR SELECT USING (public.is_team_member(team_id));

-- POLICY tosho quote_items quote_items_update
CREATE POLICY quote_items_update ON tosho.quote_items FOR UPDATE USING (public.is_team_member(team_id)) WITH CHECK (public.is_team_member(team_id));

-- ROW SECURITY tosho quote_run_income_changes
ALTER TABLE tosho.quote_run_income_changes ENABLE ROW LEVEL SECURITY;

-- POLICY tosho quote_run_income_changes quote_run_income_changes_select
CREATE POLICY quote_run_income_changes_select ON tosho.quote_run_income_changes FOR SELECT USING ((public.is_team_member(team_id) AND (EXISTS ( SELECT 1
   FROM tosho.memberships_view mv
  WHERE ((mv.user_id = auth.uid()) AND ((mv.access_role = 'owner'::tosho.workspace_role) OR (lower(COALESCE((mv.job_role)::text, ''::text)) = ANY (ARRAY['seo'::text, 'accountant'::text, 'chief_accountant'::text]))))))));

-- ROW SECURITY tosho quote_run_markup_approvals
ALTER TABLE tosho.quote_run_markup_approvals ENABLE ROW LEVEL SECURITY;

-- POLICY tosho quote_run_markup_approvals quote_run_markup_approvals_insert
CREATE POLICY quote_run_markup_approvals_insert ON tosho.quote_run_markup_approvals FOR INSERT TO authenticated WITH CHECK ((public.is_team_member(team_id) AND (EXISTS ( SELECT 1
   FROM (tosho.quote_item_runs r
     JOIN tosho.quotes q ON ((q.id = r.quote_id)))
  WHERE ((r.id = quote_run_markup_approvals.run_id) AND (r.quote_id = quote_run_markup_approvals.quote_id) AND (q.team_id = quote_run_markup_approvals.team_id))))));

-- POLICY tosho quote_run_markup_approvals quote_run_markup_approvals_select
CREATE POLICY quote_run_markup_approvals_select ON tosho.quote_run_markup_approvals FOR SELECT TO authenticated USING (public.is_team_member(team_id));

-- POLICY tosho quote_run_markup_approvals quote_run_markup_approvals_update
CREATE POLICY quote_run_markup_approvals_update ON tosho.quote_run_markup_approvals FOR UPDATE TO authenticated USING (public.is_team_member(team_id)) WITH CHECK (public.is_team_member(team_id));

-- ROW SECURITY tosho quote_set_items
ALTER TABLE tosho.quote_set_items ENABLE ROW LEVEL SECURITY;

-- POLICY tosho quote_set_items quote_set_items_delete
CREATE POLICY quote_set_items_delete ON tosho.quote_set_items FOR DELETE USING (public.is_team_member(team_id));

-- POLICY tosho quote_set_items quote_set_items_insert
CREATE POLICY quote_set_items_insert ON tosho.quote_set_items FOR INSERT WITH CHECK (public.is_team_member(team_id));

-- POLICY tosho quote_set_items quote_set_items_select
CREATE POLICY quote_set_items_select ON tosho.quote_set_items FOR SELECT USING (public.is_team_member(team_id));

-- POLICY tosho quote_set_items quote_set_items_update
CREATE POLICY quote_set_items_update ON tosho.quote_set_items FOR UPDATE USING (public.is_team_member(team_id)) WITH CHECK (public.is_team_member(team_id));

-- ROW SECURITY tosho quote_sets
ALTER TABLE tosho.quote_sets ENABLE ROW LEVEL SECURITY;

-- POLICY tosho quote_sets quote_sets_delete
CREATE POLICY quote_sets_delete ON tosho.quote_sets FOR DELETE USING (public.is_team_member(team_id));

-- POLICY tosho quote_sets quote_sets_insert
CREATE POLICY quote_sets_insert ON tosho.quote_sets FOR INSERT WITH CHECK (public.is_team_member(team_id));

-- POLICY tosho quote_sets quote_sets_select
CREATE POLICY quote_sets_select ON tosho.quote_sets FOR SELECT USING (public.is_team_member(team_id));

-- POLICY tosho quote_sets quote_sets_update
CREATE POLICY quote_sets_update ON tosho.quote_sets FOR UPDATE USING (public.is_team_member(team_id)) WITH CHECK (public.is_team_member(team_id));

-- ROW SECURITY tosho quote_status_history
ALTER TABLE tosho.quote_status_history ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY tosho quotes
ALTER TABLE tosho.quotes ENABLE ROW LEVEL SECURITY;

-- POLICY tosho quotes quotes_delete
CREATE POLICY quotes_delete ON tosho.quotes FOR DELETE USING (public.has_team_role(team_id, ARRAY['super_admin'::text, 'manager'::text]));

-- POLICY tosho quotes quotes_insert
CREATE POLICY quotes_insert ON tosho.quotes FOR INSERT WITH CHECK (public.is_team_member(team_id));

-- POLICY tosho quotes quotes_select
CREATE POLICY quotes_select ON tosho.quotes FOR SELECT USING (public.is_team_member(team_id));

-- POLICY tosho quotes quotes_update
CREATE POLICY quotes_update ON tosho.quotes FOR UPDATE USING (public.is_team_member(team_id)) WITH CHECK (public.is_team_member(team_id));

-- ROW SECURITY tosho releases
ALTER TABLE tosho.releases ENABLE ROW LEVEL SECURITY;

-- POLICY tosho releases releases_privileged_read
CREATE POLICY releases_privileged_read ON tosho.releases FOR SELECT USING (tosho.can_read_all_feature_adoption());

-- ROW SECURITY tosho role_module_defaults
ALTER TABLE tosho.role_module_defaults ENABLE ROW LEVEL SECURITY;

-- POLICY tosho role_module_defaults role_module_defaults_select
CREATE POLICY role_module_defaults_select ON tosho.role_module_defaults FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM tosho.memberships_view mv
  WHERE ((mv.workspace_id = role_module_defaults.workspace_id) AND (mv.user_id = auth.uid())))));

-- POLICY tosho role_module_defaults role_module_defaults_write
CREATE POLICY role_module_defaults_write ON tosho.role_module_defaults TO authenticated USING ((EXISTS ( SELECT 1
   FROM tosho.memberships_view mv
  WHERE ((mv.workspace_id = role_module_defaults.workspace_id) AND (mv.user_id = auth.uid()) AND ((lower(COALESCE((mv.access_role)::text, ''::text)) = 'owner'::text) OR (lower(COALESCE((mv.job_role)::text, ''::text)) = 'seo'::text)))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM tosho.memberships_view mv
  WHERE ((mv.workspace_id = role_module_defaults.workspace_id) AND (mv.user_id = auth.uid()) AND ((lower(COALESCE((mv.access_role)::text, ''::text)) = 'owner'::text) OR (lower(COALESCE((mv.job_role)::text, ''::text)) = 'seo'::text))))));

-- ROW SECURITY tosho runtime_errors
ALTER TABLE tosho.runtime_errors ENABLE ROW LEVEL SECURITY;

-- POLICY tosho runtime_errors runtime_errors_insert_member
CREATE POLICY runtime_errors_insert_member ON tosho.runtime_errors FOR INSERT WITH CHECK (((user_id = auth.uid()) AND public.is_team_member(team_id)));

-- POLICY tosho runtime_errors runtime_errors_select_admin
CREATE POLICY runtime_errors_select_admin ON tosho.runtime_errors FOR SELECT USING ((public.is_team_member(team_id) AND tosho.is_workspace_admin(tosho.my_workspace_id())));

-- ROW SECURITY tosho sample_stock_items
ALTER TABLE tosho.sample_stock_items ENABLE ROW LEVEL SECURITY;

-- POLICY tosho sample_stock_items sample_stock_items_delete
CREATE POLICY sample_stock_items_delete ON tosho.sample_stock_items FOR DELETE USING (public.is_team_member(team_id));

-- POLICY tosho sample_stock_items sample_stock_items_insert
CREATE POLICY sample_stock_items_insert ON tosho.sample_stock_items FOR INSERT WITH CHECK (public.is_team_member(team_id));

-- POLICY tosho sample_stock_items sample_stock_items_select
CREATE POLICY sample_stock_items_select ON tosho.sample_stock_items FOR SELECT USING (public.is_team_member(team_id));

-- POLICY tosho sample_stock_items sample_stock_items_update
CREATE POLICY sample_stock_items_update ON tosho.sample_stock_items FOR UPDATE USING (public.is_team_member(team_id)) WITH CHECK (public.is_team_member(team_id));

-- ROW SECURITY tosho sample_stock_movements
ALTER TABLE tosho.sample_stock_movements ENABLE ROW LEVEL SECURITY;

-- POLICY tosho sample_stock_movements sample_stock_movements_insert
CREATE POLICY sample_stock_movements_insert ON tosho.sample_stock_movements FOR INSERT WITH CHECK (public.is_team_member(team_id));

-- POLICY tosho sample_stock_movements sample_stock_movements_select
CREATE POLICY sample_stock_movements_select ON tosho.sample_stock_movements FOR SELECT USING (public.is_team_member(team_id));

-- ROW SECURITY tosho saved_list_views
ALTER TABLE tosho.saved_list_views ENABLE ROW LEVEL SECURITY;

-- POLICY tosho saved_list_views saved_list_views_delete_own
CREATE POLICY saved_list_views_delete_own ON tosho.saved_list_views FOR DELETE TO authenticated USING ((user_id = ( SELECT auth.uid() AS uid)));

-- POLICY tosho saved_list_views saved_list_views_insert_own
CREATE POLICY saved_list_views_insert_own ON tosho.saved_list_views FOR INSERT TO authenticated WITH CHECK ((user_id = ( SELECT auth.uid() AS uid)));

-- POLICY tosho saved_list_views saved_list_views_select_own
CREATE POLICY saved_list_views_select_own ON tosho.saved_list_views FOR SELECT TO authenticated USING ((user_id = ( SELECT auth.uid() AS uid)));

-- ROW SECURITY tosho schema_migrations
ALTER TABLE tosho.schema_migrations ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY tosho site_listing_announcements
ALTER TABLE tosho.site_listing_announcements ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY tosho site_listing_batches
ALTER TABLE tosho.site_listing_batches ENABLE ROW LEVEL SECURITY;

-- POLICY tosho site_listing_batches site_listing_batches_delete
CREATE POLICY site_listing_batches_delete ON tosho.site_listing_batches FOR DELETE USING (tosho.has_site_listing_access(team_id));

-- POLICY tosho site_listing_batches site_listing_batches_insert
CREATE POLICY site_listing_batches_insert ON tosho.site_listing_batches FOR INSERT WITH CHECK (tosho.has_site_listing_access(team_id));

-- POLICY tosho site_listing_batches site_listing_batches_select
CREATE POLICY site_listing_batches_select ON tosho.site_listing_batches FOR SELECT USING (tosho.has_site_listing_access(team_id));

-- POLICY tosho site_listing_batches site_listing_batches_update
CREATE POLICY site_listing_batches_update ON tosho.site_listing_batches FOR UPDATE USING (tosho.has_site_listing_access(team_id)) WITH CHECK (tosho.has_site_listing_access(team_id));

-- ROW SECURITY tosho site_listing_items
ALTER TABLE tosho.site_listing_items ENABLE ROW LEVEL SECURITY;

-- POLICY tosho site_listing_items site_listing_items_delete
CREATE POLICY site_listing_items_delete ON tosho.site_listing_items FOR DELETE USING (tosho.has_site_listing_access(team_id));

-- POLICY tosho site_listing_items site_listing_items_insert
CREATE POLICY site_listing_items_insert ON tosho.site_listing_items FOR INSERT WITH CHECK (tosho.has_site_listing_access(team_id));

-- POLICY tosho site_listing_items site_listing_items_select
CREATE POLICY site_listing_items_select ON tosho.site_listing_items FOR SELECT USING (tosho.has_site_listing_access(team_id));

-- POLICY tosho site_listing_items site_listing_items_update
CREATE POLICY site_listing_items_update ON tosho.site_listing_items FOR UPDATE USING (tosho.has_site_listing_access(team_id)) WITH CHECK (tosho.has_site_listing_access(team_id));

-- ROW SECURITY tosho site_listing_settings
ALTER TABLE tosho.site_listing_settings ENABLE ROW LEVEL SECURITY;

-- POLICY tosho site_listing_settings site_listing_settings_insert
CREATE POLICY site_listing_settings_insert ON tosho.site_listing_settings FOR INSERT WITH CHECK (tosho.has_site_listing_access(team_id));

-- POLICY tosho site_listing_settings site_listing_settings_select
CREATE POLICY site_listing_settings_select ON tosho.site_listing_settings FOR SELECT USING (tosho.has_site_listing_access(team_id));

-- POLICY tosho site_listing_settings site_listing_settings_update
CREATE POLICY site_listing_settings_update ON tosho.site_listing_settings FOR UPDATE USING (tosho.has_site_listing_access(team_id)) WITH CHECK (tosho.has_site_listing_access(team_id));

-- ROW SECURITY tosho stack_versions
ALTER TABLE tosho.stack_versions ENABLE ROW LEVEL SECURITY;

-- POLICY tosho stack_versions stack_versions_privileged_read
CREATE POLICY stack_versions_privileged_read ON tosho.stack_versions FOR SELECT USING (tosho.can_read_all_feature_adoption());

-- ROW SECURITY tosho stack_watch
ALTER TABLE tosho.stack_watch ENABLE ROW LEVEL SECURITY;

-- POLICY tosho stack_watch stack_watch_privileged_read
CREATE POLICY stack_watch_privileged_read ON tosho.stack_watch FOR SELECT USING (tosho.can_read_all_feature_adoption());

-- ROW SECURITY tosho supplier_pool_stats
ALTER TABLE tosho.supplier_pool_stats ENABLE ROW LEVEL SECURITY;

-- POLICY tosho supplier_pool_stats supplier_pool_stats_select
CREATE POLICY supplier_pool_stats_select ON tosho.supplier_pool_stats FOR SELECT USING (((team_id IN ( SELECT public.get_my_team_ids() AS get_my_team_ids)) AND (NOT ( SELECT tosho.is_user_blocked(( SELECT auth.uid() AS uid)) AS is_user_blocked))));

-- ROW SECURITY tosho supplier_products
ALTER TABLE tosho.supplier_products ENABLE ROW LEVEL SECURITY;

-- POLICY tosho supplier_products supplier_products_select
CREATE POLICY supplier_products_select ON tosho.supplier_products FOR SELECT USING (((team_id IN ( SELECT public.get_my_team_ids() AS get_my_team_ids)) AND (NOT ( SELECT tosho.is_user_blocked(( SELECT auth.uid() AS uid)) AS is_user_blocked))));

-- ROW SECURITY tosho support_feedback
ALTER TABLE tosho.support_feedback ENABLE ROW LEVEL SECURITY;

-- POLICY tosho support_feedback support_feedback_select
CREATE POLICY support_feedback_select ON tosho.support_feedback FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM (tosho.support_requests sr
     JOIN tosho.memberships_view self_mv ON (((self_mv.workspace_id = sr.workspace_id) AND (self_mv.user_id = auth.uid()))))
  WHERE ((sr.id = support_feedback.request_id) AND ((sr.created_by = auth.uid()) OR (sr.assignee_user_id = auth.uid()) OR (self_mv.access_role = ANY (ARRAY['owner'::tosho.workspace_role, 'admin'::tosho.workspace_role])) OR (lower(COALESCE((self_mv.job_role)::text, ''::text)) = ANY (ARRAY['seo'::text, 'manager'::text, 'pm'::text])))))));

-- ROW SECURITY tosho support_knowledge_items
ALTER TABLE tosho.support_knowledge_items ENABLE ROW LEVEL SECURITY;

-- POLICY tosho support_knowledge_items support_knowledge_items_select
CREATE POLICY support_knowledge_items_select ON tosho.support_knowledge_items FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM tosho.memberships_view self_mv
  WHERE ((self_mv.workspace_id = support_knowledge_items.workspace_id) AND (self_mv.user_id = auth.uid()) AND ((support_knowledge_items.status = 'active'::text) OR (self_mv.access_role = ANY (ARRAY['owner'::tosho.workspace_role, 'admin'::tosho.workspace_role])) OR (lower(COALESCE((self_mv.job_role)::text, ''::text)) = ANY (ARRAY['seo'::text, 'manager'::text, 'pm'::text])))))));

-- ROW SECURITY tosho support_messages
ALTER TABLE tosho.support_messages ENABLE ROW LEVEL SECURITY;

-- POLICY tosho support_messages support_messages_select
CREATE POLICY support_messages_select ON tosho.support_messages FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM (tosho.support_requests sr
     JOIN tosho.memberships_view self_mv ON (((self_mv.workspace_id = sr.workspace_id) AND (self_mv.user_id = auth.uid()))))
  WHERE ((sr.id = support_messages.request_id) AND ((sr.created_by = auth.uid()) OR (sr.assignee_user_id = auth.uid()) OR (self_mv.access_role = ANY (ARRAY['owner'::tosho.workspace_role, 'admin'::tosho.workspace_role])) OR (lower(COALESCE((self_mv.job_role)::text, ''::text)) = ANY (ARRAY['seo'::text, 'manager'::text, 'pm'::text])))))));

-- ROW SECURITY tosho support_requests
ALTER TABLE tosho.support_requests ENABLE ROW LEVEL SECURITY;

-- POLICY tosho support_requests support_requests_select
CREATE POLICY support_requests_select ON tosho.support_requests FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM tosho.memberships_view self_mv
  WHERE ((self_mv.workspace_id = support_requests.workspace_id) AND (self_mv.user_id = auth.uid()) AND ((support_requests.created_by = auth.uid()) OR (support_requests.assignee_user_id = auth.uid()) OR (self_mv.access_role = ANY (ARRAY['owner'::tosho.workspace_role, 'admin'::tosho.workspace_role])) OR (lower(COALESCE((self_mv.job_role)::text, ''::text)) = ANY (ARRAY['seo'::text, 'manager'::text, 'pm'::text])))))));

-- ROW SECURITY tosho team_absence_events
ALTER TABLE tosho.team_absence_events ENABLE ROW LEVEL SECURITY;

-- POLICY tosho team_absence_events team_absence_events_select
CREATE POLICY team_absence_events_select ON tosho.team_absence_events FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM tosho.memberships_view mv
  WHERE ((mv.workspace_id = team_absence_events.workspace_id) AND (mv.user_id = auth.uid()) AND ((lower(COALESCE((mv.access_role)::text, ''::text)) = 'owner'::text) OR (lower(COALESCE((mv.job_role)::text, ''::text)) = 'seo'::text))))));

-- ROW SECURITY tosho team_absence_quotas
ALTER TABLE tosho.team_absence_quotas ENABLE ROW LEVEL SECURITY;

-- POLICY tosho team_absence_quotas team_absence_quotas_select
CREATE POLICY team_absence_quotas_select ON tosho.team_absence_quotas FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM tosho.memberships_view mv
  WHERE ((mv.workspace_id = team_absence_quotas.workspace_id) AND (mv.user_id = auth.uid()) AND ((team_absence_quotas.user_id = auth.uid()) OR (lower(COALESCE((mv.access_role)::text, ''::text)) = 'owner'::text) OR (lower(COALESCE((mv.job_role)::text, ''::text)) = 'seo'::text))))));

-- POLICY tosho team_absence_quotas team_absence_quotas_write
CREATE POLICY team_absence_quotas_write ON tosho.team_absence_quotas TO authenticated USING ((EXISTS ( SELECT 1
   FROM tosho.memberships_view mv
  WHERE ((mv.workspace_id = team_absence_quotas.workspace_id) AND (mv.user_id = auth.uid()) AND ((lower(COALESCE((mv.access_role)::text, ''::text)) = 'owner'::text) OR (lower(COALESCE((mv.job_role)::text, ''::text)) = 'seo'::text)))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM tosho.memberships_view mv
  WHERE ((mv.workspace_id = team_absence_quotas.workspace_id) AND (mv.user_id = auth.uid()) AND ((lower(COALESCE((mv.access_role)::text, ''::text)) = 'owner'::text) OR (lower(COALESCE((mv.job_role)::text, ''::text)) = 'seo'::text))))));

-- ROW SECURITY tosho team_absences
ALTER TABLE tosho.team_absences ENABLE ROW LEVEL SECURITY;

-- POLICY tosho team_absences team_absences_cancel_own
CREATE POLICY team_absences_cancel_own ON tosho.team_absences FOR UPDATE TO authenticated USING (((user_id = auth.uid()) AND (status = 'pending'::text))) WITH CHECK (((user_id = auth.uid()) AND (status = 'cancelled'::text)));

-- POLICY tosho team_absences team_absences_delete
CREATE POLICY team_absences_delete ON tosho.team_absences FOR DELETE TO authenticated USING ((EXISTS ( SELECT 1
   FROM tosho.memberships_view mv
  WHERE ((mv.workspace_id = team_absences.workspace_id) AND (mv.user_id = auth.uid()) AND ((lower(COALESCE((mv.access_role)::text, ''::text)) = 'owner'::text) OR (lower(COALESCE((mv.job_role)::text, ''::text)) = 'seo'::text))))));

-- POLICY tosho team_absences team_absences_insert
CREATE POLICY team_absences_insert ON tosho.team_absences FOR INSERT TO authenticated WITH CHECK ((EXISTS ( SELECT 1
   FROM tosho.memberships_view mv
  WHERE ((mv.workspace_id = team_absences.workspace_id) AND (mv.user_id = auth.uid()) AND ((lower(COALESCE((mv.access_role)::text, ''::text)) = 'owner'::text) OR (lower(COALESCE((mv.job_role)::text, ''::text)) = 'seo'::text))))));

-- POLICY tosho team_absences team_absences_insert_self
CREATE POLICY team_absences_insert_self ON tosho.team_absences FOR INSERT TO authenticated WITH CHECK (((user_id = auth.uid()) AND (requested_by = auth.uid()) AND (EXISTS ( SELECT 1
   FROM tosho.memberships_view mv
  WHERE ((mv.workspace_id = team_absences.workspace_id) AND (mv.user_id = auth.uid())))) AND (((kind = ANY (ARRAY['vacation'::text, 'day_off'::text, 'wfh'::text])) AND (status = 'pending'::text) AND (start_date >= (tosho.absence_today() - 31)) AND (end_date <= (tosho.absence_today() + 366))) OR ((kind = 'sick_leave'::text) AND (status = 'approved'::text) AND (start_date >= (tosho.absence_today() - 7)) AND (end_date <= (tosho.absence_today() + 14)) AND ((end_date - start_date) <= 14)))));

-- POLICY tosho team_absences team_absences_select
CREATE POLICY team_absences_select ON tosho.team_absences FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM tosho.memberships_view mv
  WHERE ((mv.workspace_id = team_absences.workspace_id) AND (mv.user_id = auth.uid())))));

-- POLICY tosho team_absences team_absences_update
CREATE POLICY team_absences_update ON tosho.team_absences FOR UPDATE TO authenticated USING ((EXISTS ( SELECT 1
   FROM tosho.memberships_view mv
  WHERE ((mv.workspace_id = team_absences.workspace_id) AND (mv.user_id = auth.uid()) AND ((lower(COALESCE((mv.access_role)::text, ''::text)) = 'owner'::text) OR (lower(COALESCE((mv.job_role)::text, ''::text)) = 'seo'::text)))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM tosho.memberships_view mv
  WHERE ((mv.workspace_id = team_absences.workspace_id) AND (mv.user_id = auth.uid()) AND ((lower(COALESCE((mv.access_role)::text, ''::text)) = 'owner'::text) OR (lower(COALESCE((mv.job_role)::text, ''::text)) = 'seo'::text))))));

-- ROW SECURITY tosho team_member_employment_events
ALTER TABLE tosho.team_member_employment_events ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY tosho team_member_manager_rate_changes
ALTER TABLE tosho.team_member_manager_rate_changes ENABLE ROW LEVEL SECURITY;

-- POLICY tosho team_member_manager_rate_changes team_member_manager_rate_changes_select
CREATE POLICY team_member_manager_rate_changes_select ON tosho.team_member_manager_rate_changes FOR SELECT USING ((EXISTS ( SELECT 1
   FROM tosho.memberships_view mv
  WHERE ((mv.workspace_id = team_member_manager_rate_changes.workspace_id) AND (mv.user_id = auth.uid()) AND ((mv.user_id = team_member_manager_rate_changes.user_id) OR (mv.access_role = 'owner'::tosho.workspace_role) OR (lower(COALESCE((mv.job_role)::text, ''::text)) = 'seo'::text))))));

-- ROW SECURITY tosho team_member_manager_rates
ALTER TABLE tosho.team_member_manager_rates ENABLE ROW LEVEL SECURITY;

-- POLICY tosho team_member_manager_rates team_member_manager_rates_insert
CREATE POLICY team_member_manager_rates_insert ON tosho.team_member_manager_rates FOR INSERT TO authenticated WITH CHECK ((EXISTS ( SELECT 1
   FROM tosho.memberships_view mv
  WHERE ((mv.workspace_id = team_member_manager_rates.workspace_id) AND (mv.user_id = auth.uid()) AND ((mv.access_role = 'owner'::tosho.workspace_role) OR (lower(COALESCE((mv.job_role)::text, ''::text)) = 'seo'::text))))));

-- POLICY tosho team_member_manager_rates team_member_manager_rates_select
CREATE POLICY team_member_manager_rates_select ON tosho.team_member_manager_rates FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM tosho.memberships_view mv
  WHERE ((mv.workspace_id = team_member_manager_rates.workspace_id) AND (mv.user_id = auth.uid()) AND ((mv.user_id = team_member_manager_rates.user_id) OR (mv.access_role = 'owner'::tosho.workspace_role) OR (lower(COALESCE((mv.job_role)::text, ''::text)) = 'seo'::text))))));

-- POLICY tosho team_member_manager_rates team_member_manager_rates_update
CREATE POLICY team_member_manager_rates_update ON tosho.team_member_manager_rates FOR UPDATE TO authenticated USING ((EXISTS ( SELECT 1
   FROM tosho.memberships_view mv
  WHERE ((mv.workspace_id = team_member_manager_rates.workspace_id) AND (mv.user_id = auth.uid()) AND ((mv.access_role = 'owner'::tosho.workspace_role) OR (lower(COALESCE((mv.job_role)::text, ''::text)) = 'seo'::text)))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM tosho.memberships_view mv
  WHERE ((mv.workspace_id = team_member_manager_rates.workspace_id) AND (mv.user_id = auth.uid()) AND ((mv.access_role = 'owner'::tosho.workspace_role) OR (lower(COALESCE((mv.job_role)::text, ''::text)) = 'seo'::text))))));

-- ROW SECURITY tosho team_member_probation_events
ALTER TABLE tosho.team_member_probation_events ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY tosho team_member_profiles
ALTER TABLE tosho.team_member_profiles ENABLE ROW LEVEL SECURITY;

-- POLICY tosho team_member_profiles team_member_profiles_insert
CREATE POLICY team_member_profiles_insert ON tosho.team_member_profiles FOR INSERT TO authenticated WITH CHECK ((EXISTS ( SELECT 1
   FROM tosho.memberships_view self_mv
  WHERE ((self_mv.workspace_id = team_member_profiles.workspace_id) AND (self_mv.user_id = auth.uid()) AND ((self_mv.user_id = team_member_profiles.user_id) OR (self_mv.access_role = 'owner'::tosho.workspace_role) OR (lower(COALESCE((self_mv.job_role)::text, ''::text)) = 'seo'::text))))));

-- POLICY tosho team_member_profiles team_member_profiles_select
CREATE POLICY team_member_profiles_select ON tosho.team_member_profiles FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM tosho.memberships_view mv
  WHERE ((mv.workspace_id = team_member_profiles.workspace_id) AND (mv.user_id = auth.uid())))));

-- POLICY tosho team_member_profiles team_member_profiles_update
CREATE POLICY team_member_profiles_update ON tosho.team_member_profiles FOR UPDATE TO authenticated USING ((EXISTS ( SELECT 1
   FROM tosho.memberships_view self_mv
  WHERE ((self_mv.workspace_id = team_member_profiles.workspace_id) AND (self_mv.user_id = auth.uid()) AND ((self_mv.user_id = team_member_profiles.user_id) OR (self_mv.access_role = 'owner'::tosho.workspace_role) OR (lower(COALESCE((self_mv.job_role)::text, ''::text)) = 'seo'::text)))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM tosho.memberships_view self_mv
  WHERE ((self_mv.workspace_id = team_member_profiles.workspace_id) AND (self_mv.user_id = auth.uid()) AND ((self_mv.user_id = team_member_profiles.user_id) OR (self_mv.access_role = 'owner'::tosho.workspace_role) OR (lower(COALESCE((self_mv.job_role)::text, ''::text)) = 'seo'::text))))));

-- ROW SECURITY tosho team_work_schedules
ALTER TABLE tosho.team_work_schedules ENABLE ROW LEVEL SECURITY;

-- POLICY tosho team_work_schedules team_work_schedules_delete
CREATE POLICY team_work_schedules_delete ON tosho.team_work_schedules FOR DELETE TO authenticated USING ((EXISTS ( SELECT 1
   FROM tosho.memberships_view mv
  WHERE ((mv.workspace_id = team_work_schedules.workspace_id) AND (mv.user_id = auth.uid()) AND ((lower(COALESCE((mv.access_role)::text, ''::text)) = 'owner'::text) OR (lower(COALESCE((mv.job_role)::text, ''::text)) = 'seo'::text))))));

-- POLICY tosho team_work_schedules team_work_schedules_insert
CREATE POLICY team_work_schedules_insert ON tosho.team_work_schedules FOR INSERT TO authenticated WITH CHECK ((EXISTS ( SELECT 1
   FROM tosho.memberships_view mv
  WHERE ((mv.workspace_id = team_work_schedules.workspace_id) AND (mv.user_id = auth.uid()) AND ((lower(COALESCE((mv.access_role)::text, ''::text)) = 'owner'::text) OR (lower(COALESCE((mv.job_role)::text, ''::text)) = 'seo'::text))))));

-- POLICY tosho team_work_schedules team_work_schedules_select
CREATE POLICY team_work_schedules_select ON tosho.team_work_schedules FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM tosho.memberships_view mv
  WHERE ((mv.workspace_id = team_work_schedules.workspace_id) AND (mv.user_id = auth.uid())))));

-- POLICY tosho team_work_schedules team_work_schedules_update
CREATE POLICY team_work_schedules_update ON tosho.team_work_schedules FOR UPDATE TO authenticated USING ((EXISTS ( SELECT 1
   FROM tosho.memberships_view mv
  WHERE ((mv.workspace_id = team_work_schedules.workspace_id) AND (mv.user_id = auth.uid()) AND ((lower(COALESCE((mv.access_role)::text, ''::text)) = 'owner'::text) OR (lower(COALESCE((mv.job_role)::text, ''::text)) = 'seo'::text)))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM tosho.memberships_view mv
  WHERE ((mv.workspace_id = team_work_schedules.workspace_id) AND (mv.user_id = auth.uid()) AND ((lower(COALESCE((mv.access_role)::text, ''::text)) = 'owner'::text) OR (lower(COALESCE((mv.job_role)::text, ''::text)) = 'seo'::text))))));

-- ROW SECURITY tosho telegram_link_tokens
ALTER TABLE tosho.telegram_link_tokens ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY tosho thread_reactions
ALTER TABLE tosho.thread_reactions ENABLE ROW LEVEL SECURITY;

-- POLICY tosho thread_reactions thread_reactions_delete
CREATE POLICY thread_reactions_delete ON tosho.thread_reactions FOR DELETE USING ((auth.uid() = user_id));

-- POLICY tosho thread_reactions thread_reactions_insert
CREATE POLICY thread_reactions_insert ON tosho.thread_reactions FOR INSERT WITH CHECK (((auth.uid() = user_id) AND (EXISTS ( SELECT 1
   FROM tosho.quote_comments c
  WHERE ((c.id = thread_reactions.message_id) AND public.is_team_member(c.team_id))))));

-- POLICY tosho thread_reactions thread_reactions_select
CREATE POLICY thread_reactions_select ON tosho.thread_reactions FOR SELECT USING ((EXISTS ( SELECT 1
   FROM tosho.quote_comments c
  WHERE ((c.id = thread_reactions.message_id) AND public.is_team_member(c.team_id)))));

-- ROW SECURITY tosho thread_reads
ALTER TABLE tosho.thread_reads ENABLE ROW LEVEL SECURITY;

-- POLICY tosho thread_reads thread_reads_own
CREATE POLICY thread_reads_own ON tosho.thread_reads USING ((auth.uid() = user_id)) WITH CHECK ((auth.uid() = user_id));

-- POLICY tosho telegram_link_tokens tlt_insert_own
CREATE POLICY tlt_insert_own ON tosho.telegram_link_tokens FOR INSERT TO authenticated WITH CHECK ((auth.uid() = user_id));

-- POLICY tosho telegram_link_tokens tlt_select_own
CREATE POLICY tlt_select_own ON tosho.telegram_link_tokens FOR SELECT TO authenticated USING ((auth.uid() = user_id));

-- ROW SECURITY tosho ua_workday_exceptions
ALTER TABLE tosho.ua_workday_exceptions ENABLE ROW LEVEL SECURITY;

-- POLICY tosho ua_workday_exceptions ua_workday_exceptions_select
CREATE POLICY ua_workday_exceptions_select ON tosho.ua_workday_exceptions FOR SELECT TO authenticated USING (tosho.is_workspace_member(workspace_id));

-- POLICY tosho ua_workday_exceptions ua_workday_exceptions_write
CREATE POLICY ua_workday_exceptions_write ON tosho.ua_workday_exceptions TO authenticated USING ((EXISTS ( SELECT 1
   FROM tosho.memberships_view mv
  WHERE ((mv.workspace_id = ua_workday_exceptions.workspace_id) AND (mv.user_id = auth.uid()) AND ((lower(COALESCE((mv.access_role)::text, ''::text)) = ANY (ARRAY['owner'::text, 'admin'::text])) OR (lower(COALESCE((mv.job_role)::text, ''::text)) = 'seo'::text)))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM tosho.memberships_view mv
  WHERE ((mv.workspace_id = ua_workday_exceptions.workspace_id) AND (mv.user_id = auth.uid()) AND ((lower(COALESCE((mv.access_role)::text, ''::text)) = ANY (ARRAY['owner'::text, 'admin'::text])) OR (lower(COALESCE((mv.job_role)::text, ''::text)) = 'seo'::text))))));

-- POLICY tosho user_notification_settings uns_insert_own
CREATE POLICY uns_insert_own ON tosho.user_notification_settings FOR INSERT TO authenticated WITH CHECK ((auth.uid() = user_id));

-- POLICY tosho user_notification_settings uns_select_own
CREATE POLICY uns_select_own ON tosho.user_notification_settings FOR SELECT TO authenticated USING ((auth.uid() = user_id));

-- POLICY tosho user_notification_settings uns_update_own
CREATE POLICY uns_update_own ON tosho.user_notification_settings FOR UPDATE TO authenticated USING ((auth.uid() = user_id)) WITH CHECK ((auth.uid() = user_id));

-- ROW SECURITY tosho user_activity_daily
ALTER TABLE tosho.user_activity_daily ENABLE ROW LEVEL SECURITY;

-- POLICY tosho user_activity_daily user_activity_daily_select
CREATE POLICY user_activity_daily_select ON tosho.user_activity_daily FOR SELECT USING ((EXISTS ( SELECT 1
   FROM tosho.memberships_view mv
  WHERE ((mv.workspace_id = user_activity_daily.workspace_id) AND (mv.user_id = auth.uid()) AND ((lower(COALESCE((mv.access_role)::text, ''::text)) = 'owner'::text) OR (lower(COALESCE((mv.job_role)::text, ''::text)) = 'seo'::text))))));

-- ROW SECURITY tosho user_notification_settings
ALTER TABLE tosho.user_notification_settings ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY tosho user_profiles
ALTER TABLE tosho.user_profiles ENABLE ROW LEVEL SECURITY;

-- POLICY tosho user_profiles user_profiles_select_members
CREATE POLICY user_profiles_select_members ON tosho.user_profiles FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM tosho.memberships m
  WHERE (m.user_id = auth.uid()))));

-- ROW SECURITY tosho vchasno_documents
ALTER TABLE tosho.vchasno_documents ENABLE ROW LEVEL SECURITY;

-- POLICY tosho vchasno_documents vchasno_documents_delete
CREATE POLICY vchasno_documents_delete ON tosho.vchasno_documents FOR DELETE USING (public.is_team_member(team_id));

-- POLICY tosho vchasno_documents vchasno_documents_insert
CREATE POLICY vchasno_documents_insert ON tosho.vchasno_documents FOR INSERT WITH CHECK (public.is_team_member(team_id));

-- POLICY tosho vchasno_documents vchasno_documents_select
CREATE POLICY vchasno_documents_select ON tosho.vchasno_documents FOR SELECT USING (public.is_team_member(team_id));

-- POLICY tosho vchasno_documents vchasno_documents_update
CREATE POLICY vchasno_documents_update ON tosho.vchasno_documents FOR UPDATE USING (public.is_team_member(team_id)) WITH CHECK (public.is_team_member(team_id));

-- ROW SECURITY tosho work_sessions
ALTER TABLE tosho.work_sessions ENABLE ROW LEVEL SECURITY;

-- POLICY tosho work_sessions work_sessions_privileged_read
CREATE POLICY work_sessions_privileged_read ON tosho.work_sessions FOR SELECT USING (tosho.can_read_all_feature_adoption());

-- ROW SECURITY tosho workspace_invites
ALTER TABLE tosho.workspace_invites ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY tosho workspaces
ALTER TABLE tosho.workspaces ENABLE ROW LEVEL SECURITY;

-- POLICY tosho workspaces workspaces_delete_owner
CREATE POLICY workspaces_delete_owner ON tosho.workspaces FOR DELETE TO authenticated USING (tosho.is_workspace_owner(id));

-- POLICY tosho workspaces workspaces_insert_own
CREATE POLICY workspaces_insert_own ON tosho.workspaces FOR INSERT TO authenticated WITH CHECK (((auth.uid() IS NOT NULL) AND (created_by = auth.uid())));

-- POLICY tosho workspaces workspaces_select_member
CREATE POLICY workspaces_select_member ON tosho.workspaces FOR SELECT TO authenticated USING (tosho.is_workspace_member(id));

-- POLICY tosho workspaces workspaces_update_owner_admin
CREATE POLICY workspaces_update_owner_admin ON tosho.workspaces FOR UPDATE TO authenticated USING (tosho.is_workspace_admin(id)) WITH CHECK (tosho.is_workspace_admin(id));


-- Права: як у Supabase за замовчуванням — межу тримає RLS.
GRANT USAGE ON SCHEMA tosho TO anon, authenticated, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA tosho TO anon, authenticated, service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA tosho TO anon, authenticated, service_role;
GRANT ALL ON ALL FUNCTIONS IN SCHEMA tosho TO anon, authenticated, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON ALL FUNCTIONS IN SCHEMA public TO anon, authenticated, service_role;
