-- Доступ Claude до бойової бази — ЛИШЕ НА ЧИТАННЯ, без зарплат і секретів.
--
-- НАВІЩО. Щоб Claude відповідав на питання про реальні дані («які в нас юр.
-- особи», «скільки КП без менеджера»), перевіряв крайні випадки перед зміною,
-- звіряв, що міграція лягла, і розбирав скарги на конкретному записі — без
-- скріншотів від Артема. Рішення Артема 07.12.2026: тільки читання.
--
-- ЧОМУ НЕ ЗВИЧАЙНИЙ КОРИСТУВАЧ БАЗИ З ПАРОЛЕМ. Хмарні сесії Claude виходять у
-- мережу лише через HTTPS-проксі: сирий TCP до Postgres (порт 5432) звідти не
-- проходить. Тож вхід — через той самий REST, що й у застосунку:
--   POST https://<ref>.supabase.co/rest/v1/rpc/claude_read   {"q": "select …"}
--   заголовки: apikey (публічний anon), Content-Profile: tosho,
--              x-claude-ro-token (секрет; підставляє проксі середовища Claude).
--   Готовий виклик: npm run db:read -- "select …" (scripts/db-read.mjs).
-- Пароля до бази немає взагалі: роль tosho_claude_ro — NOLOGIN.
--
-- ЧОМУ ЦЕ ЛИШЕ ЧИТАННЯ — ТРИ НЕЗАЛЕЖНІ ЗАМКИ:
--   1. Гранти. Роль має тільки SELECT; жодного INSERT/UPDATE/DELETE ніде.
--      Функція claude_read — SECURITY DEFINER, а власник її — сама ця роль,
--      тож запит виконується з її правами, а не з правами postgres.
--   2. Транзакція READ ONLY. Функція STABLE, а такі PostgREST завжди викликає
--      в read-only транзакції (і GET, і POST); функція ще й сама відмовляє,
--      якщо транзакція раптом не read-only.
--      У такій транзакції Postgres сам відхиляє будь-який запис, навіть з
--      SECURITY DEFINER-функцій, nextval і pg_net.
--   3. Форма запиту. Текст вкладається як підзапит у
--      `select … from (<q>) limit 2000`: туди не влізе ні друга команда, ні
--      INSERT/UPDATE у WITH (Postgres дозволяє їх лише на верхньому рівні).
--
-- ЩО СХОВАНО (ні таблиці, ні в'юхи над ними):
--   • зарплати й виплати: payroll_entries, *_pay_*, finance_payout_meta,
--     ставки менеджерів і їх історія;
--   • гроші фірми поза замовленнями: рахунки (залишки), витрати, податки;
--   • секрети: cron_config (ключ крона), токени Telegram, пуш-підписки,
--     посилання-шаринги, налаштування НП та Instagram;
--   • будь-яка таблиця, чия назва схожа на зарплату чи секрет (див. regex), і
--     колонки, схожі на токен/пароль/ключ, зокрема ключ Вчасно в юрособах
--     (решта колонок таблиці видима).
-- Видно: tosho і public (замовлення, прорахунки, клієнти, каталог, оплати
-- замовлень, журнал міграцій), а також розклад крона (cron.job).
-- Схеми auth, storage, vault, net — НЕ видно.
--
-- НОВІ ТАБЛИЦІ підхоплює tosho.claude_ro_sync_grants() — щоночі кроном і
-- наприкінці цього файлу. Нова зарплатна/секретна таблиця з «чужою» назвою —
-- допиши її в v_deny нижче, інакше вона стане видимою наступної ночі.
--
-- КЛЮЧ. У файлі лише sha256 від ключа (256 біт випадковості — з хешу його не
-- відновити). Сам ключ живе тільки в секретах середовища Claude. Змінити
-- ключ = новий хеш у цьому файлі + новий секрет у середовищі. Відкликати
-- доступ повністю: `revoke execute on function tosho.claude_read(text) from anon;`
-- окремим файлом.
--
-- Safe to run multiple times.

begin;

-- ── 1. Роль ──────────────────────────────────────────────────────────────────
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'tosho_claude_ro') then
    create role tosho_claude_ro nologin noinherit;
  end if;
end $$;

alter role tosho_claude_ro nologin noinherit connection limit 0;

-- RLS: роль має бачити всі рядки (вона не член жодної команди). BYPASSRLS
-- може видати лише роль, що сама його має; якщо postgres без нього — нижче
-- tosho.claude_ro_sync_grants() заведе на кожну таблицю окрему політику
-- «tosho_claude_ro читає все», що діє тільки на цю роль.
do $$
begin
  execute 'alter role tosho_claude_ro bypassrls';
exception when others then
  raise notice 'BYPASSRLS недоступний (%) — читання через окремі політики', sqlerrm;
end $$;

-- Щоб передати роль у власники функції (і на повторному прогоні замінити
-- функцію), postgres має бути членом цієї ролі. Прав у неї — підмножина прав
-- postgres, тож він нічого нового не отримує; навпаки ж членства немає.
do $$
begin
  execute format('grant tosho_claude_ro to %I with inherit true, set true', current_user);
exception when others then
  raise notice 'grant tosho_claude_ro to %: %', current_user, sqlerrm;
end $$;

grant usage on schema tosho, public to tosho_claude_ro;

-- ── 2. Гранти: усе на читання, крім сховано ──────────────────────────────────
create or replace function tosho.claude_ro_sync_grants()
returns text
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $fn$
declare
  v_deny constant text[] := array[
    -- зарплати й виплати
    'tosho.payroll_entries',
    'tosho.employee_pay_defaults', 'tosho.employee_pay_month_close', 'tosho.employee_pay_rates',
    'tosho.designer_pay_defaults', 'tosho.designer_pay_month_close', 'tosho.designer_pay_rates',
    'tosho.finance_payout_meta',
    'tosho.team_member_manager_rates', 'tosho.team_member_manager_rate_changes',
    -- гроші фірми поза замовленнями
    'tosho.finance_accounts', 'tosho.finance_expenses', 'tosho.finance_expense_allocations',
    'tosho.finance_expense_monthly_amounts', 'tosho.finance_expense_categories',
    'tosho.finance_taxes',
    -- секрети й токени
    'tosho.cron_config', 'tosho.telegram_link_tokens', 'public.push_subscriptions',
    'tosho.push_subscriptions', 'tosho.file_share_links', 'tosho.nova_poshta_settings',
    'tosho.instagram_settings'
  ];
  -- назва таблиці, схожа на зарплату чи секрет
  v_deny_name constant text := '(payroll|salar|wage|payout|_pay_|bonus|token|secret|credential|password|api_key)';
  -- колонка, схожа на секрет (input_tokens і т. п. не чіпає: «token» лише як слово)
  v_secret_col constant text := '(^|_)(token|secret|password|passwd|api_?key|private_key|access_key|company_key|refresh_token|auth_key|p256dh|webhook_url)(_|$)';
  v_has_bypass boolean;
  r record;
  v_cols text;
  v_full int := 0;
  v_partial int := 0;
  v_hidden int := 0;
begin
  select rolbypassrls into v_has_bypass from pg_roles where rolname = 'tosho_claude_ro';

  -- з чистого аркуша: прибрати все, що було (разом із колонковими грантами)
  for r in
    select c.oid::regclass as rel
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname in ('tosho', 'public') and c.relkind in ('r', 'p', 'v', 'm', 'f')
  loop
    execute format('revoke all on %s from tosho_claude_ro', r.rel);
  end loop;

  create temp table if not exists _claude_ro_rel (oid oid primary key, full_access boolean) on commit drop;
  truncate _claude_ro_rel;

  -- таблиці
  for r in
    select c.oid, c.oid::regclass as rel, n.nspname || '.' || c.relname as qname, c.relname, c.relrowsecurity
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname in ('tosho', 'public') and c.relkind in ('r', 'p', 'f')
  loop
    if r.qname = any (v_deny) or r.relname ~* v_deny_name then
      v_hidden := v_hidden + 1;
      continue;
    end if;

    select string_agg(format('%I', a.attname), ', ' order by a.attnum)
      into v_cols
      from pg_attribute a
     where a.attrelid = r.oid and a.attnum > 0 and not a.attisdropped
       and a.attname !~* v_secret_col;

    if exists (select 1 from pg_attribute a
                where a.attrelid = r.oid and a.attnum > 0 and not a.attisdropped
                  and a.attname ~* v_secret_col) then
      if v_cols is null then v_hidden := v_hidden + 1; continue; end if;
      execute format('grant select (%s) on %s to tosho_claude_ro', v_cols, r.rel);
      insert into _claude_ro_rel values (r.oid, false);
      v_partial := v_partial + 1;
    else
      execute format('grant select on %s to tosho_claude_ro', r.rel);
      insert into _claude_ro_rel values (r.oid, true);
      v_full := v_full + 1;
    end if;

    -- без BYPASSRLS: окрема політика лише для цієї ролі
    if not v_has_bypass and r.relrowsecurity then
      if not exists (select 1 from pg_policy where polrelid = r.oid and polname = 'tosho_claude_ro_read') then
        execute format('create policy tosho_claude_ro_read on %s for select to tosho_claude_ro using (true)', r.rel);
      end if;
    end if;
  end loop;

  -- в'юхи: лише ті, що стоять ЦІЛКОМ на повністю відкритих таблицях. В'юха без
  -- security_invoker читає правами власника — інакше вона б показала сховане.
  -- Порядок: спершу в'юхи на таблицях, потім в'юхи на в'юхах (кілька проходів).
  for i in 1..5 loop
    for r in
      select c.oid, c.oid::regclass as rel
        from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname in ('tosho', 'public') and c.relkind in ('v', 'm')
         and not exists (select 1 from _claude_ro_rel x where x.oid = c.oid)
         and c.relname !~* v_deny_name
         and not exists (
               select 1
                 from pg_rewrite rw
                 join pg_depend d on d.classid = 'pg_rewrite'::regclass and d.objid = rw.oid
                where rw.ev_class = c.oid
                  and d.refclassid = 'pg_class'::regclass
                  and d.refobjid <> c.oid
                  and not exists (select 1 from _claude_ro_rel x where x.oid = d.refobjid and x.full_access))
    loop
      execute format('grant select on %s to tosho_claude_ro', r.rel);
      insert into _claude_ro_rel values (r.oid, true);
      v_full := v_full + 1;
    end loop;
  end loop;

  return format('повністю: %s, без секретних колонок: %s, сховано таблиць: %s, bypassrls: %s',
                v_full, v_partial, v_hidden, v_has_bypass);
end
$fn$;

revoke all on function tosho.claude_ro_sync_grants() from public, anon, authenticated;

-- ── 3. Вхід: tosho.claude_read(q) ───────────────────────────────────────────
create or replace function tosho.claude_read(q text)
returns jsonb
language plpgsql
stable
security definer
set search_path = tosho, public, pg_temp
set statement_timeout = '20s'
as $fn$
declare
  v_token text;
  v_result jsonb;
begin
  -- Замок 2: тільки read-only транзакція (PostgREST так викликає STABLE-функції).
  if current_setting('transaction_read_only') <> 'on' then
    raise exception 'claude_read: лише в read-only транзакції' using errcode = '25006';
  end if;

  -- Ключ: sha256 від заголовка x-claude-ro-token.
  v_token := nullif(current_setting('request.headers', true), '')::json ->> 'x-claude-ro-token';
  if v_token is null
     or encode(sha256(convert_to(v_token, 'UTF8')), 'hex')
        <> '7296229efb968e4410f97b61c5eb36e144123a935f52c632bad97cddb8d6240d' then
    raise exception 'claude_read: доступ заборонено' using errcode = '42501';
  end if;

  if q is null or btrim(q) = '' then
    raise exception 'claude_read: порожній запит' using errcode = '22023';
  end if;

  -- Замок 3: лише підзапит, не більше 2000 рядків.
  execute format(
    'select coalesce(jsonb_agg(to_jsonb(s)), ''[]''::jsonb) from (select * from (%s) as q limit 2000) as s',
    rtrim(btrim(q), ';'))
    into v_result;
  return v_result;
end
$fn$;

-- Замок 1: функція виконується правами tosho_claude_ro, не postgres.
-- ALTER OWNER вимагає в нової власниці CREATE на схемі — даємо на мить.
grant create on schema tosho to tosho_claude_ro;
alter function tosho.claude_read(text) owner to tosho_claude_ro;
revoke create on schema tosho from tosho_claude_ro;

revoke all on function tosho.claude_read(text) from public, authenticated;
grant execute on function tosho.claude_read(text) to anon;

-- ── 4. Розклад крона (щоб бачити, що й коли запускається; секретів там немає —
--      ключ крона читається з cron_config, яка схована) ─────────────────────
do $$
begin
  execute 'grant usage on schema cron to tosho_claude_ro';
  execute 'grant select on cron.job, cron.job_run_details to tosho_claude_ro';
exception when others then
  raise notice 'cron недоступний для tosho_claude_ro: %', sqlerrm;
end $$;

-- ── 5. Застосувати зараз і щоночі ────────────────────────────────────────────
select tosho.claude_ro_sync_grants();

do $$
begin
  perform cron.schedule('claude-ro-sync-grants', '23 2 * * *', 'select tosho.claude_ro_sync_grants()');
exception when others then
  raise notice 'cron.schedule недоступний: %', sqlerrm;
end $$;

commit;
