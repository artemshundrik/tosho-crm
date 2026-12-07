/**
 * Заміряна висота смуги дій кожної поверхні.
 *
 * НАВІЩО. Резерв висоти працює рівно настільки, наскільки вгадана висота: якщо
 * зарезервувати 88 px там, де тулбар займе 96, стрибок не зникне — він просто
 * стане меншим на 8 px. Класи `compact`/`full` дають добру оцінку (заміряно по
 * живих сторінках), але кожна сторінка трохи своя: у «Замовленнях» вищий рядок
 * заголовка, у «Що нового» другий рядок — сама лише мета.
 *
 * ЯК ЛІКУЄТЬСЯ. Перший показ тулбара — це і є замір: макет запам'ятовує його
 * висоту й далі резервує рівно стільки. Тобто перший вхід у розділ за сеанс
 * може промазати на кілька пікселів, а всі наступні — ні.
 *
 * ЧОМУ З ШИРИНОЮ В КЛЮЧІ І В localStorage. Висота залежить від ширини вікна,
 * тож перша редакція тримала замір лише в пам'яті — і кожне відкриття CRM
 * починалось з оцінки. На телефоні оцінка промахувалась на 100–280 px (тулбар
 * то в один рядок, то в кілька), і вся сторінка підстрибувала: CLS 0.19–0.29
 * на «Замовниках», «Складі», «Підрядниках», «Маркетингу» (заміряно 07.12).
 * Тепер ключ — поверхня + ширина вікна з кроком 40 px: після зміни розміру
 * вікна просто береться інший (або ще не заміряний) запис, а не чуже число.
 */

const STORAGE_KEY = "tosho:toolbar-heights:v1";
const MAX_ENTRIES = 80;
const WIDTH_STEP = 40;

let heights: Map<string, number> | null = null;

function store(): Map<string, number> {
  if (heights) return heights;
  heights = new Map();
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(STORAGE_KEY) : null;
    const parsed = raw ? (JSON.parse(raw) as unknown) : null;
    if (parsed && typeof parsed === "object") {
      for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
        if (typeof value === "number" && Number.isFinite(value) && value > 0) heights.set(key, value);
      }
    }
  } catch {
    // Пошкоджений запис або заборонене сховище — працюємо з пам'яттю.
  }
  return heights;
}

function keyFor(surfaceId: string) {
  const width = typeof window !== "undefined" ? window.innerWidth : 0;
  return `${surfaceId}@${Math.round(width / WIDTH_STEP) * WIDTH_STEP}`;
}

export function rememberToolbarHeight(surfaceId: string | null | undefined, height: number) {
  if (!surfaceId || !Number.isFinite(height) || height <= 0) return;
  const map = store();
  const key = keyFor(surfaceId);
  const rounded = Math.round(height);
  if (map.get(key) === rounded) return;
  map.delete(key);
  map.set(key, rounded);
  // Найстаріші записи — першими в Map; обрізаємо, щоб сховище не росло.
  while (map.size > MAX_ENTRIES) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(map)));
  } catch {
    // Немає місця або сховище заборонене — замір лишається в пам'яті.
  }
}

export function recallToolbarHeight(surfaceId: string | null | undefined) {
  if (!surfaceId) return null;
  return store().get(keyFor(surfaceId)) ?? null;
}
