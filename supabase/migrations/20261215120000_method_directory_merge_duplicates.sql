-- Звести три дублі в довіднику нанесень (Артем, 15.12.2026).
--
-- НАВІЩО. У вікні «Нова дизайн-задача» тип нанесення обирають зі спільного
-- довідника `tosho.method_directory`, і там одне й те саме стояло двічі:
--   «Флекс»               → «FLEX (плівка)»   (1 і 5 виборів у прорахунках)
--   «Термотрансфер (DTF)» → «ДТФ»             (0 і 121)
--   «Шильда смоляна»      → «Смоляна шильда»  (0 і 1)
-- Канонічна — та назва, яку частіше обирали. Сумнівні пари («Гравіювання» /
-- «Лазерне гравіювання», «Термодрук» / «Термотрансфер», «Тиснення» /
-- «Конгрев (тиснення)», два «дзеркальні гравіювання») НЕ чіпаємо: це можуть
-- бути різні технології, і вирішує Артем.
--
-- ЯК. Той самий порядок, що й у scripts/method-directory-merge-import-synonyms.sql:
--   * у виду ще немає канонічного методу — переставляємо `directory_id`, рядок
--     зберігає свій id, тож прорахунки (`quote_items.methods` → id) не чіпаються;
--   * уже є (вид «Поло» має і «ДТФ», і «Термотрансфер (DTF)», «Валіза» — обидві
--     шильди) — зводимо штатною `tosho.merge_catalog_method`: вона переносить
--     моделі, позиції прорахунків і замовлень і лишає слід у журналі зведень.
-- Пара, якої в базі немає (тестова база, повторний прогін), просто пропускається.

do $$
declare
  pair record;
  dupe record;
  v_target_dir uuid;
  v_target_method uuid;
begin
  for pair in
    select *
    from (values
      ('Флекс', 'FLEX (плівка)'),
      ('Термотрансфер (DTF)', 'ДТФ'),
      ('Шильда смоляна', 'Смоляна шильда')
    ) as t(dupe_name, target_name)
  loop
    for dupe in
      select m.id, m.kind_id, m.team_id
      from tosho.catalog_methods m
      join tosho.method_directory d on d.id = m.directory_id
      where d.name = pair.dupe_name
    loop
      select id into v_target_dir
      from tosho.method_directory
      where name = pair.target_name and team_id = dupe.team_id;
      if v_target_dir is null then
        raise exception 'Канонічного методу «%» у довіднику команди немає — зливати нема з чим', pair.target_name;
      end if;

      select id into v_target_method
      from tosho.catalog_methods
      where kind_id = dupe.kind_id and directory_id = v_target_dir;

      if v_target_method is null then
        update tosho.catalog_methods set directory_id = v_target_dir where id = dupe.id;
        raise notice '«%» → «%»: переставлено довідник, звʼязки лишились на місці', pair.dupe_name, pair.target_name;
      else
        -- Звичайний шлях зведення: переносить моделі, позиції прорахунків і
        -- замовлень на канонічний метод і пише слід у catalog_method_merges.
        perform tosho.merge_catalog_method(dupe.id, v_target_method);
        raise notice '«%» → «%»: дубль зведено до наявного методу виду', pair.dupe_name, pair.target_name;
      end if;
    end loop;

    -- Порожній запис довідника прибираємо, щоб не спливав у списках нанесень.
    delete from tosho.method_directory d
    where d.name = pair.dupe_name
      and not exists (select 1 from tosho.catalog_methods m where m.directory_id = d.id);
  end loop;
end $$;
