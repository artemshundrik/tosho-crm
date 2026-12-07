/**
 * Тип нанесення в дизайн-задачі (`metadata.print_method`).
 *
 * Просив власник (07.12.2026): менеджер обирає вид нанесення вже у вікні
 * створення ТЗ, а дизайнер потім підписує його на візуалі. Доти це
 * дописували словами в ТЗ або не писали зовсім.
 *
 * Зберігаємо НАЗВУ з довідника методів (`tosho.method_directory`), а не лише
 * id: дизайнерові потрібен текст, і він не має зникнути, якщо метод колись
 * вимкнуть у довіднику. Id лежить поруч (`print_method_id`) — для звірки.
 */

export type DesignTaskPrintMethodOption = { id: string; name: string };

export function readDesignTaskPrintMethod(metadata: Record<string, unknown> | null | undefined): string | null {
  const value = metadata?.print_method;
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

/**
 * Список для випадайки: активні методи довідника за абеткою, без дублів назв.
 * Значення, яке вже стоїть у задачі, лишається у списку, навіть якщо метод
 * відтоді вимкнули, — інакше селект показав би порожнє поле замість нього.
 */
export function buildPrintMethodOptions(
  rows: Array<{ id: string; name: string; active?: boolean | null }>,
  current?: string | null
): DesignTaskPrintMethodOption[] {
  const byName = new Map<string, DesignTaskPrintMethodOption>();
  for (const row of rows) {
    if (row.active === false) continue;
    const name = row.name.trim();
    if (!name) continue;
    const key = name.toLocaleLowerCase("uk");
    if (!byName.has(key)) byName.set(key, { id: row.id, name });
  }
  const currentName = current?.trim();
  if (currentName && !byName.has(currentName.toLocaleLowerCase("uk"))) {
    byName.set(currentName.toLocaleLowerCase("uk"), { id: `current:${currentName}`, name: currentName });
  }
  return Array.from(byName.values()).sort((a, b) => a.name.localeCompare(b.name, "uk"));
}
