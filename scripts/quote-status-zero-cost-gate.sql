-- ---------------------------------------------------------------------------
-- «Пораховано» не можна з нульовою собівартістю (REQ-289).
--
-- ЩО ЛАМАЛОСЯ. Прорахунок переходив у «Пораховано» / «На погодженні» /
-- «Затверджено», коли в тиражі не було ні вартості товару, ні нанесення, ні
-- логістики. Менеджер ішла до клієнта з ціною, порахованою від нуля. На
-- 29.11.2026: 10 прорахунків у «Пораховано», 5 у «На погодженні», 1
-- «Затверджено» мали такий тираж.
--
-- ЧОМУ В БАЗІ, А НЕ ЛИШЕ В ЗАСТОСУНКУ. Сторінка прорахунку перевіряє сама, але
-- канбан і масова зміна статусу йдуть повз її гейти просто в цю функцію.
--
-- ПРАВИЛО — дзеркало src/lib/quoteZeroCost.ts (findZeroCostRuns) і формули
-- getRunCostTotal у src/lib/quoteRuns.ts. Міняєш одне — міняй і друге:
--   - лише тиражі з quantity > 0 (решту інтерфейс ховає);
--   - estimated / awaiting_approval: будь-який тираж із собівартістю <= 0;
--   - approved: лише позиції, які клієнт узяв (is_approved is distinct from
--     false; тираж без позиції — як узята), у кожній — тираж за pickApprovedRun
--     (позначений, інакше єдиний; кілька без позначки — пропускаємо);
--   - перевірка лише на справжній зміні статусу: холостий виклик і далі false.
--
-- ПОМИЛКА. errcode check_violation + hint 'zero_cost_runs' — за hint застосунок
-- (src/lib/setQuoteStatus.ts) перекладає її людською мовою. У тексті НЕМАЄ назви
-- функції: setQuoteStatus за назвою вирішує, чи йти запасним шляхом.
--
-- Сигнатура й тип повернення ті самі, тож CREATE OR REPLACE; права не міняються.
-- Відкат: повторно застосувати scripts/quote-status-rpc-reports-change.sql.
-- ВИКОЧУВАННЯ: спершу фронт, потім цей файл (старий фронт показав би сиру помилку).
-- ---------------------------------------------------------------------------

create or replace function tosho.set_quote_status(
  p_quote_id uuid,
  p_new_status tosho.quote_status,
  p_note text default null
)
returns boolean
language plpgsql
as $$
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

comment on function tosho.set_quote_status(uuid, tosho.quote_status, text) is
  'Міняє статус прорахунку. Повертає true, якщо статус справді змінився, false — якщо вже був таким (REQ-231). Не пускає в estimated/awaiting_approval/approved з нульовою собівартістю тиражу: check_violation, hint zero_cost_runs (REQ-289).';
