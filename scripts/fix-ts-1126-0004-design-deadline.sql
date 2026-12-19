-- Повернути дедлайн дизайну прорахунку TS-1126-0004 (Артем, 19.12.2026).
--
-- НАВІЩО. 19.12.2026 об 11:46 (Київ) Артем випадково поставив дедлайн дизайну
-- «сьогодні, 18:00» швидкою кнопкою, яка зберігає одразу. До цього дедлайну
-- дизайну не було (журнал: «Без дедлайну → 19 грудня 2026 р., 18:00»,
-- metadata.from = null). Прибрати дату в інтерфейсі нічим: календар має лише
-- «Готово», кнопки «Очистити» немає. Тому разова правка.
--
-- ЯК. Оновлюємо лише якщо в полі досі ТЕ САМЕ випадкове значення: якщо хтось
-- уже поставив іншу дату руками, файл нічого не чіпає. Слід у стрічці
-- прорахунку пишемо тим самим форматом, що й CRM, від імені Артема, щоб у
-- стрічці було видно і випадкову зміну, і відкат.

do $$
declare
  v_quote uuid := '56253169-f256-44f5-8802-34ff8c673bd2';
  v_team uuid;
begin
  update tosho.quotes
     set design_deadline_at = null
   where id = v_quote
     and design_deadline_at = '2026-12-19 18:00:00+00'::timestamptz
  returning team_id into v_team;

  if v_team is null then
    raise notice 'TS-1126-0004: дедлайн дизайну вже інший, нічого не змінено';
    return;
  end if;

  insert into public.activity_log
    (team_id, user_id, actor_name, action, entity_type, entity_id, title, href, metadata)
  values
    (v_team, '438b2643-e6fb-4366-bb92-83a88475c1f4', 'Артем Ш.', 'змінив дедлайн дизайну',
     'quotes', v_quote::text,
     'Дедлайн дизайну: 19 грудня 2026 р., 18:00 → Без дедлайну (відкат випадкової зміни)',
     '/orders/estimates/' || v_quote::text,
     jsonb_build_object('source', 'design_deadline_at', 'from', '2026-12-19T18:00:00', 'to', null));
end $$;
