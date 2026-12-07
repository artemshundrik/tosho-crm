---
paths:
  - "src/pages/Quote*.tsx"
  - "src/pages/OrdersEstimate*.tsx"
  - "src/features/quotes/**"
  - "src/components/quotes/**"
  - "src/lib/quote*.ts"
---

# Прорахунки й КП

- Маршрут картки — `/orders/estimates/:id` з UUID, не з номером `TS-…`.
- Ціна — з `quote_item_runs` через `computeRunSalePricing` (`src/lib/quoteRuns.ts`); `quotes.total` і `unit_price` — застарілі знімки.
- Збереження й зміна статусу проходять один гейт — `quoteRequirements` у `QuoteDetailsPage.tsx`; причина заблокованого переходу — `statusBlockReason`. Нова умова — туди, а не окремою перевіркою в кнопці.
- Статусні правила, що мають діяти й поза карткою (масова зміна на дошці), — `quote-details/quoteStatusGates.ts` + `quotes-page/bulkQuoteStatus.ts`.
- Юр. особа-продавець — `features/quotes/quoteSeller.ts`, довідник `list_order_legal_entities`. Колонка може бути ще не застосована — поле тоді ховається, а не падає.
- КП з кількох товарів — `quote_sets.kind = 'kp'`; один товар = один прорахунок.
- `QuotesPage.tsx` і `QuoteDetailsPage.tsx` — гіганти під ратчетом: нове виносиш у `features/quotes/…`, на сторінці лише підключаєш. Офсети — `docs/LARGE_FILES_MAP.md`.
