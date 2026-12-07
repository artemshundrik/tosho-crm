-- ---------------------------------------------------------------------------
-- Службові функції бази — лише для тих, хто увійшов (аудит 07.12.2026).
--
-- НАВІЩО. Postgres за замовчуванням дає EXECUTE на кожну нову функцію роді
-- PUBLIC, а отже й ролі anon — публічному ключу, що лежить у браузері в
-- кожного. Більшість SECURITY DEFINER-функцій самі перевіряють, хто кличе
-- (auth.uid(), is_team_member…), а ці — ні:
--
--   next_quote_number(uuid)              лічильник номерів прорахунків
--   next_design_task_number(uuid, tstz)  лічильник номерів дизайн-задач
--   archive_activity_log(int)            переносить старий журнал дій в архів
--   archive_activity_log_all(int, int)   те саме, циклом
--
-- Даних через них не дістати, але сторонній із публічним ключем міг би
-- «прокрутити» лічильники (дірки в нумерації) або гнати архівацію циклом.
--
-- ХТО ЇХ КЛИЧЕ НАСПРАВДІ (перевірено grep + pg_proc 07.12.2026):
--   • next_quote_number — тригер tosho.set_quote_number на вставці прорахунку,
--     не SECURITY DEFINER, тобто від імені того, хто вставляє: authenticated;
--   • next_design_task_number — фронт, src/lib/designTaskNumber.ts: authenticated;
--   • archive_activity_log_all — netlify/functions/activity-log-retention.ts
--     через service-role клієнт; archive_activity_log — лише з _all.
-- Тому anon і PUBLIC забираємо, authenticated лишаємо там, де він кличе,
-- service_role — усюди (Netlify-функції, крони).
--
-- public.next_quote_number тут не чіпаємо: це мертвий дублікат, його прибирає
-- scripts/drop-legacy-db-objects.sql.
--
-- Застосування: автоматично після злиття (db-migrations.yml). Ідемпотентно.
-- Відкат: grant execute on function <та сама сигнатура> to anon;
-- ---------------------------------------------------------------------------

do $$
declare
  fn text;
begin
  -- Лічильники: потрібні залогіненим.
  foreach fn in array array[
    'tosho.next_quote_number(uuid)',
    'public.next_design_task_number(uuid, timestamp with time zone)',
    'tosho.next_design_task_number(uuid, timestamp with time zone)'
  ] loop
    if to_regprocedure(fn) is not null then
      execute format('revoke execute on function %s from public, anon', fn);
      execute format('grant execute on function %s to authenticated, service_role', fn);
    end if;
  end loop;

  -- Архівація журналу: лише сервер.
  foreach fn in array array[
    'public.archive_activity_log(integer)',
    'tosho.archive_activity_log(integer)',
    'public.archive_activity_log_all(integer, integer)',
    'tosho.archive_activity_log_all(integer, integer)'
  ] loop
    if to_regprocedure(fn) is not null then
      execute format('revoke execute on function %s from public, anon, authenticated', fn);
      execute format('grant execute on function %s to service_role', fn);
    end if;
  end loop;
end
$$;

-- Закріпити search_path двом SECURITY DEFINER-функціям, що лишаються жити
-- (борг DEFINER_WITHOUT_SEARCH_PATH у scripts/db-guards-baseline.mjs). Тіла
-- обох звертаються до таблиць лише з явною схемою (tosho.quote_counters,
-- public.team_members) і до auth.uid(), тож порожній search_path нічого не
-- ламає, а підмінити таблицю під функцією власною схемою вже не вийде.
-- Решта трьох із того списку (public.next_quote_number, accept_team_invite,
-- create_team_invite) мертві й ідуть у scripts/drop-legacy-db-objects.sql.
do $$
begin
  if to_regprocedure('tosho.next_quote_number(uuid)') is not null then
    alter function tosho.next_quote_number(uuid) set search_path = '';
  end if;
  if to_regprocedure('public.current_team_id()') is not null then
    alter function public.current_team_id() set search_path = '';
  end if;
end
$$;

notify pgrst, 'reload schema';
