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

/**
 * Найчастіші нанесення — у такому порядку вони стоять першими.
 *
 * ЗВІДКИ. Усі позиції прорахунків на проді 15.12.2026: ДТФ 121, УФ-друк 96,
 * Вишивка 66, Гравіювання 65, Деколь 29, Шовкодрук 27 — разом 9 виборів із 10.
 * Далі за спаданням ідуть ті, що трапляються хоч якось; решта довідника (11
 * методів не обирали жодного разу) — за абеткою, у «Інші…».
 * Список короткий і живе в коді свідомо: рахувати частоти на кожне відкриття
 * вікна означало б тягти всі позиції прорахунків заради шести назв.
 */
export const POPULAR_PRINT_METHODS = ["ДТФ", "УФ-друк", "Вишивка", "Гравіювання", "Деколь", "Шовкодрук"] as const;

const USAGE_ORDER = [
  ...POPULAR_PRINT_METHODS,
  "УФ-ДТФ",
  "Сублімація",
  "Лазерне гравіювання",
  "Термотрансфер",
  "Тамподрук",
  "FLEX (плівка)",
  "Шеврон",
  "Конгрев (тиснення)",
  "Смоляна наліпка",
];

function usageRank(name: string): number {
  const key = name.toLocaleLowerCase("uk");
  const index = USAGE_ORDER.findIndex((entry) => entry.toLocaleLowerCase("uk") === key);
  return index < 0 ? USAGE_ORDER.length : index;
}

function byUsage(a: DesignTaskPrintMethodOption, b: DesignTaskPrintMethodOption): number {
  return usageRank(a.name) - usageRank(b.name) || a.name.localeCompare(b.name, "uk");
}

export type RankedPrintMethods = {
  /** Чипи на виду: нанесення виду товару або шість найчастіших. */
  primary: DesignTaskPrintMethodOption[];
  /** Решта довідника — у «Усі нанесення…» / «Інші…» з пошуком. */
  rest: DesignTaskPrintMethodOption[];
  /** true — `primary` відфільтровано під вид товару. */
  filteredByKind: boolean;
};

/**
 * Розкласти довідник на «на виду» й «решта».
 *
 * Вид товару відомий і в нього є свої нанесення — на виду саме вони, у порядку
 * частоти. Не відомий (чи в каталозі виду нанесень не задано) — шість
 * найчастіших. Обране значення завжди на виду, навіть якщо воно з «решти»:
 * інакше менеджер не побачив би, що вже обрав.
 */
export function rankPrintMethods(
  options: DesignTaskPrintMethodOption[],
  kindMethodNames: readonly string[] | null | undefined,
  selectedName?: string | null
): RankedPrintMethods {
  const kindKeys = new Set((kindMethodNames ?? []).map((name) => name.trim().toLocaleLowerCase("uk")));
  const filteredByKind = kindKeys.size > 0 && options.some((o) => kindKeys.has(o.name.toLocaleLowerCase("uk")));
  const popularKeys = new Set(POPULAR_PRINT_METHODS.map((name) => name.toLocaleLowerCase("uk")));
  const selectedKey = selectedName?.trim().toLocaleLowerCase("uk") ?? null;
  const onTop = (option: DesignTaskPrintMethodOption) => {
    const key = option.name.toLocaleLowerCase("uk");
    return (filteredByKind ? kindKeys.has(key) : popularKeys.has(key)) || key === selectedKey;
  };
  const sorted = [...options].sort(byUsage);
  return {
    primary: sorted.filter(onTop),
    rest: sorted.filter((option) => !onTop(option)).sort((a, b) => a.name.localeCompare(b.name, "uk")),
    filteredByKind,
  };
}
