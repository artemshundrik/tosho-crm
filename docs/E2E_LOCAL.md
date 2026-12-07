# Перевірка в браузері на тестовій базі

`npm run e2e:local` — одна команда, яка піднімає ToSho CRM на окремій тестовій
базі й проходить головні процеси Playwright'ом: вхід, новий прорахунок, нове ТЗ.
Бойова база при цьому не задіяна взагалі.

## Як це влаштовано

| Шматок | Де | Що робить |
|---|---|---|
| Локальний Supabase | `supabase/config.toml` | Postgres, Auth, REST, Realtime, Storage у Docker (Supabase CLI) |
| Схема | `supabase/migrations/00000000000000_prod_schema.sql` | Структура бойової бази з бекапу — таблиці, функції, RLS, тригери. **Без даних** |
| Дані | `supabase/seed.sql` | Вигадані: 3 люди, замовники, лід, методи нанесення, каталог, 3 прорахунки, 2 ТЗ |
| Запуск | `scripts/e2e-local.sh` | `supabase start` → `db reset` → збірка з локальною адресою → Playwright |
| Сценарії | `e2e/local/*.ts`, `playwright.local.config.ts` | Пишуть у базу по-справжньому; знімки — у `e2e-screens/` |
| CI | `.github/workflows/e2e-local.yml` | Те саме на кожен PR і щоночі на main; звіт і знімки — артефакт `e2e-local` |

Тестові входи (пароль у всіх `tosho-local-e2e`): `e2e-owner@tosho.test` (власник),
`e2e-manager@tosho.test` (менеджерка), `e2e-designer@tosho.test` (дизайнер).

## Команди

```bash
npm run e2e:local                    # усе з нуля: стек, свіжі дані, усі сценарії
npm run e2e:local -- --keep-db       # без скидання бази
npm run e2e:local -- -g "прорахунок" # лише частина сценаріїв
npm run e2e:local:serve              # просто CRM на тестовій базі: http://localhost:4174
supabase stop                        # прибрати стек
```

Потрібні Docker і Supabase CLI (`brew install supabase/tap/supabase`).

## Запобіжники

- `playwright.local.config.ts` падає, якщо адреса бази не localhost. `.env.local`
  (прод) він не читає — адресу й ключ приносить скрипт із `supabase status`.
- Продівський набір (`playwright.config.ts`) ігнорує `e2e/local/`: сценарії, що
  пишуть, до проду не потрапляють.
- CLI не прив'язаний до бойового проєкту (`supabase link` не робили), тож
  `supabase db push` нікуди не поїде.

## Коли схема на проді змінилась

Схема — знімок. Після SQL-міграції на проді його треба оновити з бекапу (на машині,
де лежать `backups/`):

```bash
node scripts/e2e-schema-from-backup.mjs backups/database/<найсвіжіший>-database.tar.gz
```

Скрипт читає з архіву pg_dump лише зміст (DDL) і до блоків з даними не доходить;
перед записом шукає в результаті схоже на ключі й токени, бо репозиторій публічний.
**Новий `scripts/*.sql` — у тому ж коміті копія в `supabase/migrations/<ррррммддггххсс>_<назва>.sql`.**
Інакше тестова база відстає від коду: так уже було 07.12.2026, коли
`quote-seller-legal-entity.sql` поїхав на прод за три години після бекапу, з якого
знято схему (`supabase/migrations/20261207105300_quote_seller_legal_entity.sql`).

## Новий сценарій

Кладеш `e2e/local/<що>.spec.ts`, імпортуєш `test`, `expect`, `shot` з
`./fixtures`. Сторож у фікстурі сам валить сценарій на винятку в браузері, 5xx від
бази і 400 від REST (запит розійшовся зі схемою). Потрібні дані — додай у
`supabase/seed.sql` зі сталими id.
