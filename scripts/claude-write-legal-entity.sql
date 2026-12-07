-- Claude може ДОДАТИ нову юрособу — і більше нічого не записує.
--
-- НАВІЩО. Реквізити ФОП (РНОКПП, домашня адреса) не можна класти в SQL-файл:
-- репозиторій публічний, а файл після злиття лишається в історії назавжди.
-- Рішення Артема 07.12.2026 («2»): дати Claude запис у бойову базу. Тут —
-- найвужчий варіант цього рішення: одна дія, одна таблиця.
--
-- ЩО МОЖНА. tosho.claude_add_legal_entity(p_team_id, p) — ВСТАВИТИ один рядок у
-- tosho.finance_legal_entities. Дозволені поля: name (обов'язкове), kind,
-- vat_payer, tax_group, edrpou, ipn, iban, requisites (об'єкт), is_active,
-- sort_order. Будь-який інший ключ — відмова, а не тихе ігнорування.
--
-- ЧОГО НЕ МОЖНА. Міняти чи видаляти наявні юрособи (тобто підмінити IBAN у
-- рахунках клієнтам), писати vchasno_company_key, чіпати будь-яку іншу таблицю.
-- Правка наявної юрособи — як і раніше через Фінанси → Налаштування.
--
-- КЛЮЧ — той самий x-claude-ro-token, що й для читання (scripts/claude-
-- readonly-access.sql): нового секрету Артему заводити не треба. Ризик того ж
-- ключа — лише поява зайвої юрособи; кожна вставка лягає в журнал змін
-- (tosho.audit_log, actor_name = 'Claude'), а дубль назви в команді — відмова.
--
-- Відкликати: `revoke execute on function tosho.claude_add_legal_entity(uuid, jsonb) from anon;`
--
-- Safe to run multiple times.

begin;

create or replace function tosho.claude_add_legal_entity(p_team_id uuid, p jsonb)
returns uuid
language plpgsql
volatile
security definer
set search_path = tosho, public, pg_temp
set statement_timeout = '10s'
as $fn$
declare
  v_token text;
  v_allowed constant text[] := array[
    'name', 'kind', 'vat_payer', 'tax_group', 'edrpou', 'ipn', 'iban',
    'requisites', 'is_active', 'sort_order'
  ];
  v_extra text;
  v_name text;
  v_id uuid;
begin
  v_token := nullif(current_setting('request.headers', true), '')::json ->> 'x-claude-ro-token';
  if v_token is null
     or encode(sha256(convert_to(v_token, 'UTF8')), 'hex')
        <> '7296229efb968e4410f97b61c5eb36e144123a935f52c632bad97cddb8d6240d' then
    raise exception 'claude_add_legal_entity: доступ заборонено' using errcode = '42501';
  end if;

  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception 'claude_add_legal_entity: p має бути об''єктом' using errcode = '22023';
  end if;

  select string_agg(k, ', ') into v_extra
    from jsonb_object_keys(p) k
   where k <> all (v_allowed);
  if v_extra is not null then
    raise exception 'claude_add_legal_entity: недозволені поля: %', v_extra using errcode = '22023';
  end if;

  v_name := btrim(coalesce(p ->> 'name', ''));
  if v_name = '' or length(v_name) > 200 then
    raise exception 'claude_add_legal_entity: потрібна назва (до 200 символів)' using errcode = '22023';
  end if;

  if p ? 'requisites' and jsonb_typeof(p -> 'requisites') <> 'object' then
    raise exception 'claude_add_legal_entity: requisites має бути об''єктом' using errcode = '22023';
  end if;

  if not exists (select 1 from public.teams t where t.id = p_team_id) then
    raise exception 'claude_add_legal_entity: команди % немає', p_team_id using errcode = '22023';
  end if;

  if exists (select 1 from tosho.finance_legal_entities e
              where e.team_id = p_team_id and lower(btrim(e.name)) = lower(v_name)) then
    raise exception 'claude_add_legal_entity: юрособа «%» уже є', v_name using errcode = '23505';
  end if;

  insert into tosho.finance_legal_entities
    (team_id, name, kind, vat_payer, tax_group, edrpou, ipn, iban, requisites, is_active, sort_order)
  values (
    p_team_id,
    v_name,
    coalesce(nullif(p ->> 'kind', ''), 'sole_prop'),
    coalesce((p ->> 'vat_payer')::boolean, false),
    nullif(btrim(p ->> 'tax_group'), ''),
    nullif(btrim(p ->> 'edrpou'), ''),
    nullif(btrim(p ->> 'ipn'), ''),
    nullif(regexp_replace(coalesce(p ->> 'iban', ''), '\s', '', 'g'), ''),
    coalesce(p -> 'requisites', '{}'::jsonb),
    coalesce((p ->> 'is_active')::boolean, true),
    coalesce((p ->> 'sort_order')::int, 0)
  )
  returning id into v_id;

  -- Журнал: без самих реквізитів — лише факт і назва.
  insert into tosho.audit_log (team_id, actor_name, entity_type, entity_id, action, changed)
  values (p_team_id, 'Claude', 'finance_legal_entity', v_id, 'insert',
          jsonb_build_object('name', jsonb_build_object('from', null, 'to', v_name)));

  return v_id;
end
$fn$;

revoke all on function tosho.claude_add_legal_entity(uuid, jsonb) from public, authenticated;
grant execute on function tosho.claude_add_legal_entity(uuid, jsonb) to anon;

commit;
