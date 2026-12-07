---
paths:
  - "scripts/*.sql"
  - "supabase/**"
---

# SQL і міграції

- Після злиття в `main` кожен змінений `scripts/*.sql` сам застосовує `.github/workflows/db-migrations.yml` (`scripts/db-apply.mjs`, одна транзакція, журнал `tosho.schema_migrations`). Файл із рядком `-- manual` або `-- rollback` пропускається.
- Тому скрипт ідемпотентний: `if not exists`, `create or replace`, `drop … if exists` перед `create policy`. Бойову базу руками не чіпаєш.
- Схема — `tosho`, не `public`. Нова таблиця — одразу RLS deny-by-default і політики; перевірка ролей — агент `rls-verifier`, правила — `docs/SECURITY.md`.
- Фронтенд має пережити хвилини між деплоєм і міграцією: нову колонку читай окремим запитом і ховай поле, якщо колонки ще немає (зразок — `fetchQuoteSellerIds` у `src/features/quotes/quoteSeller.ts`).
- Нова колонка — допиши її рядок у `src/lib/database.types.ts` і в `docs/DB_MAP.md`.
