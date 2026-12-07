-- ---------------------------------------------------------------------------
-- Швидкість CRM у реальних працівників (Web Vitals).
--
-- НАВІЩО. 07.12.2026 Артем попросив міряти швидкість не на тестовій машині, а
-- там, де люди справді працюють. Заміри Playwright на тестовій базі дали ПК
-- ~1,2 с, а телефон на повільній мережі 4–9 с. Але який у людей інтернет,
-- пристрій і де саме вони чекають, видно лише з їхніх браузерів.
--
-- ЩО ПИШЕМО. Стандартні метрики браузера з бібліотеки web-vitals:
--   LCP  — коли з'явився головний вміст (норма ≤ 2,5 с);
--   INP  — як швидко інтерфейс відгукується на натискання (≤ 200 мс);
--   CLS  — наскільки стрибає верстка (≤ 0,1);
--   FCP, TTFB — допоміжні: перший кадр і відповідь сервера.
-- Лише числа + поверхня CRM (id з реєстру pageSurfaces, без id записів у
-- адресі), тип пристрою й мережі. Жодного вмісту сторінок і даних клієнтів.
--
-- ХТО БАЧИТЬ. Пише кожен учасник команди лише від себе (user_id = auth.uid()),
-- читає — лише адмін простору, як журнал помилок runtime_errors.
--
-- СКІЛЬКИ ЖИВЕ. 90 днів: досить, щоб порівняти «до/після» будь-якої зміни, і
-- таблиця не росте без меж (~20 людей × ~30 відкриттів × 5 метрик на день).
--
-- Застосування: автоматично після злиття (db-migrations.yml). Ідемпотентно.
-- Відкат: drop function tosho.web_vitals_summary(int); drop table tosho.web_vitals;
--         select cron.unschedule('web-vitals-retention');
-- ---------------------------------------------------------------------------

create table if not exists tosho.web_vitals (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null,
  user_id uuid not null default auth.uid(),
  metric text not null check (metric in ('LCP', 'INP', 'CLS', 'FCP', 'TTFB')),
  value double precision not null check (value >= 0 and value < 600000),
  rating text check (rating in ('good', 'needs-improvement', 'poor')),
  surface text check (char_length(surface) <= 80),
  device text check (device in ('mobile', 'desktop')),
  connection text check (char_length(connection) <= 20),
  navigation_type text check (char_length(navigation_type) <= 30),
  -- Що саме гальмувало: селектор елемента для INP/CLS, тип ресурсу для LCP.
  -- Обрізаний, без тексту зі сторінки.
  target text check (char_length(target) <= 200),
  created_at timestamptz not null default now()
);

create index if not exists web_vitals_team_created_idx
  on tosho.web_vitals (team_id, created_at desc);

alter table tosho.web_vitals enable row level security;

drop policy if exists web_vitals_insert_member on tosho.web_vitals;
create policy web_vitals_insert_member on tosho.web_vitals
  for insert to authenticated
  with check (user_id = (select auth.uid()) and public.is_team_member(team_id));

drop policy if exists web_vitals_select_admin on tosho.web_vitals;
create policy web_vitals_select_admin on tosho.web_vitals
  for select to authenticated
  using (public.is_team_member(team_id) and tosho.is_workspace_admin(tosho.my_workspace_id()));

revoke all on tosho.web_vitals from anon, public;
grant insert, select on tosho.web_vitals to authenticated;
grant all on tosho.web_vitals to service_role;

-- Зведення для панелі «Здоровʼя»: 75-й перцентиль (так рахує Google) по кожній
-- поверхні, пристрою й метриці. SECURITY INVOKER — рядки ріже RLS вище, тож
-- не-адмін отримує порожньо, а не чужі заміри.
create or replace function tosho.web_vitals_summary(p_days integer default 7)
returns table (
  surface text,
  device text,
  metric text,
  p75 double precision,
  samples bigint,
  poor_share double precision
)
language sql
stable
security invoker
set search_path = tosho, public
as $$
  select
    coalesce(v.surface, '—') as surface,
    coalesce(v.device, '—') as device,
    v.metric,
    percentile_cont(0.75) within group (order by v.value) as p75,
    count(*) as samples,
    avg(case when v.rating = 'poor' then 1.0 else 0.0 end) as poor_share
  from tosho.web_vitals v
  where v.created_at >= now() - make_interval(days => greatest(1, least(coalesce(p_days, 7), 90)))
  group by 1, 2, 3
  order by 1, 2, 3
$$;

revoke all on function tosho.web_vitals_summary(integer) from anon, public;
grant execute on function tosho.web_vitals_summary(integer) to authenticated, service_role;

-- Ретенція. pg_cron є на проді; у локальній тестовій базі його може не бути,
-- тож розклад ставимо лише там, де розширення справді є.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule(
      'web-vitals-retention',
      '50 2 * * *',
      $job$ delete from tosho.web_vitals where created_at < now() - interval '90 days' $job$
    );
  end if;
end
$$;

-- Перевірка після застосування:
--   select * from tosho.web_vitals_summary(7);
--   select jobname, schedule from cron.job where jobname = 'web-vitals-retention';
