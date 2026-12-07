-- ---------------------------------------------------------------------------
-- Правила доступу: «хто я» — один раз на запит, а не на кожен рядок
-- (аудит 07.12.2026).
--
-- НАВІЩО. 96 із 322 політик у tosho/public кличуть auth.uid() (подекуди
-- auth.jwt()/auth.role()) напряму. Postgres не знає, що в межах запиту
-- значення не міняється, і рахує його для КОЖНОГО рядка. Обгортка
-- `(select auth.uid())` робить з нього initPlan: одне обчислення на запит.
-- Це рекомендація самого Supabase (лінтер auth_rls_initplan), і в нашій же
-- docs/DB_MAP.md «RLS: per-row check vs once-per-query» так пишуться нові
-- політики. Зміст правил не міняється ані на символ: та сама функція, той
-- самий результат, лише інший план.
--
-- ЯК. Не переписуємо 96 політик руками (і не розходимось із тим, що на проді):
-- беремо поточний текст USING / WITH CHECK із pg_policies і заміняємо кожен
-- ще не обгорнутий виклик. Уже обгорнутий Postgres показує як
-- `( SELECT auth.uid() AS uid)` — його регулярка пропускає, тож повторний
-- прогін нічого не міняє (ідемпотентно). Ролі й команди політик не чіпаємо:
-- ALTER POLICY міняє лише вирази.
--
-- Сюди НЕ входить заміна is_team_member(team_id) на нескорельований варіант:
-- це свідоме рішення для невеликих таблиць (див. той самий розділ DB_MAP).
--
-- ІНДЕКСИ. Із 43 зовнішніх ключів без індексу більшість — на крихітних
-- таблицях, де індекс лише сповільнив би запис. Беремо п'ять, де справді
-- шукають дітей за батьком (застосунок фільтрує саме так) або де видалення
-- батька інакше перебирало б велику таблицю:
--   order_items(order_id)          позиції замовлення — на кожне відкриття
--   order_purchases(order_item_id) закупівлі позиції
--   customer_contracts(customer_id) договори замовника
--   quote_items(catalog_model_id)  «де вживається модель» у каталозі
--   supplier_products(contractor_id) ~50 тис. рядків; без індексу видалення
--                                    чи зміна картки постачальника перебирає
--                                    весь пул
--
-- Застосування: автоматично після злиття (db-migrations.yml). Ідемпотентно.
-- Відкат індексів: drop index if exists tosho.<назва>; політик — не потрібен
-- (зміст той самий), за потреби текст кожної є в бекапі схеми.
-- ---------------------------------------------------------------------------

do $$
declare
  r record;
  -- Необгорнутий виклик: перед ним немає «SELECT ».
  pat constant text := '(?<!SELECT )auth\.(uid|jwt|role)\(\)';
  rep constant text := '(select auth.\1())';
  new_qual text;
  new_check text;
  changed integer := 0;
begin
  for r in
    select schemaname, tablename, policyname, qual, with_check
    from pg_policies
    where schemaname in ('tosho', 'public')
      and (coalesce(qual, '') ~ pat or coalesce(with_check, '') ~ pat)
  loop
    new_qual := regexp_replace(r.qual, pat, rep, 'g');
    new_check := regexp_replace(r.with_check, pat, rep, 'g');

    if r.qual is not null and r.with_check is not null then
      execute format('alter policy %I on %I.%I using (%s) with check (%s)',
        r.policyname, r.schemaname, r.tablename, new_qual, new_check);
    elsif r.qual is not null then
      execute format('alter policy %I on %I.%I using (%s)',
        r.policyname, r.schemaname, r.tablename, new_qual);
    else
      execute format('alter policy %I on %I.%I with check (%s)',
        r.policyname, r.schemaname, r.tablename, new_check);
    end if;
    changed := changed + 1;
  end loop;

  raise notice 'rls-initplan: оновлено політик: %', changed;
end
$$;

create index if not exists order_items_order_id_idx
  on tosho.order_items (order_id);
create index if not exists order_purchases_order_item_id_idx
  on tosho.order_purchases (order_item_id);
create index if not exists customer_contracts_customer_id_idx
  on tosho.customer_contracts (customer_id);
create index if not exists quote_items_catalog_model_id_idx
  on tosho.quote_items (catalog_model_id);
create index if not exists supplier_products_contractor_id_idx
  on tosho.supplier_products (contractor_id);

notify pgrst, 'reload schema';
