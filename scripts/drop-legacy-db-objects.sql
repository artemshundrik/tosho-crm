-- ---------------------------------------------------------------------------
-- Прибрати з бази мертве (аудит 07.12.2026).
--
-- УСЕ НИЖЧЕ ПЕРЕВІРЕНО НА ПРОДІ (npm run db:read, 07.12.2026): жодного виклику
-- з src/, netlify/, scripts/*.mjs, e2e/, seed; жодного посилання з інших
-- функцій, тригерів, в'юх, політик (tosho, public, storage) чи cron.job.
--
-- ТАБЛИЦІ
--   tosho.crm_contacts              0 рядків. Контакти давно живуть jsonb у
--                                   customers/leads; таблицю ніхто не читає
--                                   (знахідка ще аудиту 11.07.2026).
--   tosho._contractors_phone_backup 1 рядок — страховка з
--                                   contractor-drop-legacy-phone.sql. Той самий
--                                   номер лежить у contractors.phones[], тобто
--                                   унікального в знімку немає.
--   tosho.stack_watch               1 рядок «typescript_eslint_peer». Чекав,
--                                   поки можна буде взяти TypeScript 7; його
--                                   взяли (REQ-208), а сюди відтоді ніхто не пише
--                                   (останній запис 29.08.2026).
--
-- ФУНКЦІЇ — переважно залишки попереднього проєкту (футбольний клуб: club,
-- матчі, тренування) і старої моделі запрошень через public.team_invites,
-- якої в базі вже немає:
--   tosho.create_contact             писала в crm_contacts
--   tosho.create_workspace           робочі простори створює не вона
--   tosho.create_workspace_invite    запрошення — Netlify-функція
--                                    create-workspace-invite.ts
--   public.accept_team_invite        пише в неіснуючу public.team_invites
--   public.create_team_invite        те саме
--   public.next_quote_number         пише в неіснуючу public.quote_counters
--   public.set_quote_number          тригерна, ні на чому не висить; живий
--                                    двійник — tosho.set_quote_number
--   public.cleanup_entity_locks      ні крону, ні виклику
--   public.current_club_id, public.has_role, public.is_manager_or_super_admin,
--   public.is_super_admin (обидві), public.is_viewer,
--   public.matches_autostatus (тригер на рахунок матчу)
--
-- БЕЗ CASCADE навмисно: якщо щось таки залежить — міграція впаде цілою
-- транзакцією і нічого не видалить, замість тихо знести залежне.
--
-- Застосування: автоматично після злиття (db-migrations.yml). Ідемпотентно.
-- Відкат: таблиці й функції є в щоденному бекапі (docs/BACKUP.md).
-- ---------------------------------------------------------------------------

do $$
declare
  r record;
begin
  for r in
    select p.oid::regprocedure as sig
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where (n.nspname = 'tosho' and p.proname in (
             'create_contact', 'create_workspace', 'create_workspace_invite'))
       or (n.nspname = 'public' and p.proname in (
             'accept_team_invite', 'create_team_invite', 'next_quote_number',
             'set_quote_number', 'cleanup_entity_locks', 'current_club_id',
             'has_role', 'is_manager_or_super_admin', 'is_super_admin',
             'is_viewer', 'matches_autostatus'))
  loop
    execute format('drop function %s', r.sig);
  end loop;
end
$$;

-- Таблиці — після функцій: create_contact повертає тип рядка crm_contacts.
drop table if exists tosho.crm_contacts;
drop table if exists tosho._contractors_phone_backup;
drop table if exists tosho.stack_watch;

notify pgrst, 'reload schema';
