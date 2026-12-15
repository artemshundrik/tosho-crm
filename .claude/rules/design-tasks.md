---
paths:
  - "src/pages/Design*.tsx"
  - "src/components/design/**"
  - "src/features/design/**"
  - "src/features/designTask/**"
  - "src/lib/designTask*.ts"
---

# Дизайн-задачі

- Окремої таблиці `design_tasks` немає: задача — рядок `activity_log` з `action = 'design_task'`, усе інше — в `metadata`. Події задачі (статус, виконавець, дедлайн, файли) — теж рядки `activity_log` з іншим `action`. Зміна контракту `metadata` зачіпає дошку, картку, прорахунок і замовлення одразу.
- Товар задачі — лише через `src/lib/designTaskQuoteItem.ts` (стереже `check:rule-readers`).
- Тип нанесення — `metadata.print_method` (назва) + `print_method_id`; читання — `src/lib/designTaskPrintMethod.ts`, довідник — `tosho.method_directory`. У вікні нового ТЗ нанесення фільтруються за видом товару: вид з посилання вгадує `src/lib/productKindGuess.ts`, рядки — `DesignTaskProductKind.tsx`.
- Вікно нового ТЗ живе в `DesignPage.tsx`, але його рядки — в `components/design/DesignTaskCreateProps.tsx`, `DesignTaskPrintMethod.tsx`, `DesignTaskProductLink.tsx`. Нове поле — новим компонентом там же.
- Таймер — `design_task_timer_sessions`; час рахуй від `serverNow()` (`src/lib/serverClock.ts`), не від `Date.now()`.
- `DesignPage.tsx` і `DesignTaskPage.tsx` — гіганти під ратчетом. Офсети — `docs/LARGE_FILES_MAP.md`.
