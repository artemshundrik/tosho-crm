/**
 * Реєстр поверхонь застосунку: що маршрут ОБІЦЯЄ намалювати.
 *
 * Дві речі, які макет має знати ДО того, як сторінка змонтувалась:
 *   1) чи буде в цього розділу смуга дій (щоб зарезервувати її висоту, а не
 *      вставляти смугу в момент, коли кнопки нарешті приїхали);
 *   2) якої форми буде вміст (щоб каркас завантаження був схожий на майбутню
 *      сторінку, а не на універсальну плитку посеред екрана).
 *
 * ЧОМУ САМЕ РЕЄСТР, А НЕ СПОСТЕРЕЖЕННЯ. Перша спроба (21.08.2026) визначала
 * «чи має розділ смугу» за тим, чи вже з'явились кнопки, — і Каталог отримав
 * порожню смугу на 200 px. Причина фундаментальна: макет рендериться ДО своїх
 * дітей, тож у той самий кадр він фізично не може побачити, що сторінка
 * ЗБИРАЄТЬСЯ зареєструвати тулбар. Спостереження тут не працює в принципі —
 * працює лише факт, узятий із коду наперед.
 *
 * ЧОМУ НЕ showPageHeader. Спокусливо взяти готовий прапорець із getHeaderConfig
 * (там рівно 18 маршрутів із showPageHeader: false), але він означає «не малюй
 * стандартну шапку», а не «тут буде смуга дій». Три з тих 18 — Огляд, Каталог і
 * Фінанси — тулбар не реєструють узагалі.
 *
 * ЩО ТАКЕ «МАЄ СМУГУ». Рівно одне: сторінка кличе usePageHeaderActions. Малювати
 * <UnifiedPageToolbar> у власному тілі — не те саме: це звичайний блок усередині
 * сторінки, він нічого не віддає в макет (так роблять «Як ми працюємо» та
 * «Інтеграції», і смуга їм не потрібна).
 *
 * Від розходження реєстру з кодом стереже scripts/check-page-surfaces.mjs у
 * pre-push: нову сторінку з тулбаром, але без запису тут, запушити не дадуть.
 */

import { KANBAN_BOARDS, type KanbanBoardKey } from "@/lib/kanbanBoards";
import { DEV_BACKLOG_COLUMN_WIDTH, QUOTES_COLUMN_WIDTH } from "@/lib/kanbanColumnWidth";

/**
 * Форма майбутнього вмісту — за нею малюється каркас завантаження.
 *
 * Форм більше, ніж «список / картка / дошка», і це навмисно: каркас, який не
 * повторює рамку сторінки, дратує сильніше за його відсутність. Картка
 * прорахунку й дизайн-задача мають праву рейку різної ширини, тож у кожної
 * своя форма. Стрічки («Активність», «Сповіщення») з хвилі Б2 — це «table»:
 * рядки від краю до краю, як у кожної сторінки-списку.
 */
export type PageShape =
  /** Стрічка окремих карток-рядків: сповіщення, релізи, «Що нового». */
  | "list"
  /** Таблиця на всю ширину полотна: замовники, підрядники, склад. */
  | "table"
  /** Канбан: колонки з картками. */
  | "board"
  /** Проста картка сутності: замовлення, профіль, налаштування сервісу. */
  | "detail"
  /** Картка прорахунку: верхня панель + права рейка 360 px. */
  | "quote-record"
  /** Дизайн-задача: права рейка 412 px, без верхньої панелі. */
  | "design-record"
  /** Дашборд: плитки з числами й панелі під ними. */
  | "dashboard"
  /** Галерея однакових карток із фото: каталог. */
  | "grid"
  /**
   * Сітка інформаційних карток 2/3 колонки — «Сервіси», «Постачальники».
   *
   * Не `grid` і не `list`, і саме через це форма й заведена. `grid` малює
   * фотогалерею: 4-5 колонок, у кожної плитки заглушка під картинку 4:3 —
   * а на цих сторінках картинок немає взагалі. `list` малює стрічку вузьких
   * рядків, якої тут теж немає. Обидві сторінки насправді роблять
   * `grid gap-4 sm:grid-cols-2 xl:grid-cols-3` з текстових карток.
   */
  | "cards"
  /** Список ліворуч, деталі праворуч (Каталог, Ролі та доступи). */
  | "split";

/**
 * Смуга дій сторінки.
 * `compact` — один рядок (заголовок + кнопки), `full` — два (ще пошук/фільтри).
 * Різниця тільки у висоті резерву: помилитись на рядок означає повернути той
 * самий стрибок, тільки менший. Заміряно 21.08.2026: `compact` = 44 px вмісту,
 * `full` = 96 px. Точну висоту макет усе одно запам'ятовує при першому показі
 * тулбара (див. toolbarHeights.ts) — це лише оцінка на перший вхід.
 */
export type PageToolbarKind = "none" | "compact" | "full";

export type PageSurface = {
  /** Стабільний ключ поверхні. Дії в шапці належать саме йому. */
  id: string;
  /** Шаблон шляху; `:щось` — будь-який один сегмент. */
  path: string;
  /** true — збіг лише повний, без вкладених сегментів. */
  exact?: boolean;
  /**
   * Файл сторінки — його читає pre-push, звіряючи `toolbar` з фактичними
   * викликами usePageHeaderActions. Тонку обгортку скрипт проходить наскрізь.
   */
  page: string;
  toolbar: PageToolbarKind;
  shape: PageShape;
  /**
   * Режим полотна: контентна колонка йде без бічних відступів і без обмеження
   * ширини, а відступи додає сама сторінка.
   *
   * Живе тут, а не окремим списком шляхів у макеті, бо від цього залежать двоє:
   * сам макет і каркас завантаження. Поки список був один на макет, каркас про
   * нього не знав — і тягнувся від краю до краю там, де сторінка так не робить.
   */
  canvas?: boolean;
  /**
   * Власне обмеження ширини сторінки, якщо воно в неї є.
   *
   * Без цього каркас малювався на всю контентну колонку, а сторінка під ним
   * стискалась до своєї ширини — на широкому екрані було видно, як щойно
   * показаний каркас «згортається». Числа — ті самі, що в самих сторінках.
   */
  maxWidth?: number;
  /**
   * Геометрія дошки, якщо ця поверхня — канбан.
   *
   * Ширина колонки в кожної дошки СВОЯ: «Прорахунки» і беклог ділять полотно
   * націло (мінімум 224 і 300 px), «Дизайн» тягнеться до стелі 312 px,
   * «Замовлення» ділять полотно на три. Каркас маршруту малюється до того, як
   * дошка існує, тож ці числа мусять лежати тут — інакше каркас показує колонки
   * одної ширини, а дошка приїжджає з іншою, і це видно як стрибок.
   *
   * `columnWidth` — значення flex-basis як у самій дошці, слово в слово.
   */
  board?: { columns: number; columnWidth: string };
  /**
   * Подробиці форми `cards`. `search` — сторінка починається смугою пошуку
   * (у «Постачальників» це пошук по товарах усіх джерел), і не зарезервувати
   * її означає, що в момент готовності даних усе з'їде вниз.
   */
  cards?: { search?: boolean };
  /**
   * Сторінка, яка вміє показувати той самий розділ двома виглядами.
   *
   * «Прорахунки» памʼятають вибір людини в localStorage і за замовчуванням
   * відкриваються СПИСКОМ, а не дошкою. Каркас, який цього не знає, малює
   * канбан — і список приїжджає на його місце. Тобто форму треба питати не
   * лише в маршруту, а й у збереженого вибору.
   */
  view?: {
    storageKey: string;
    /** Значення, за якого малюється `shape`; будь-яке інше — `fallbackShape`. */
    boardValue: string;
    fallbackShape: PageShape;
  };
};

/**
 * Ширина колонки на «Дизайні» — тягнеться від ширини полотна до стелі 312 px.
 *
 * «Прорахунки» цю сталу більше не ділять: у них колонок стало чотири, і стеля
 * лишала порожнє місце праворуч (REQ-300). На «Дизайні» колонок шість — при
 * 312 px стрічка й так ширша за екран, тобто розтягувати там нічого.
 */
const DESIGN_FLUID_COLUMN = "clamp(224px, calc((100cqw - 52px) / 4.2), 312px)";

/**
 * Скільки колонок намалює каркас — З ТОГО Ж РЕЄСТРУ, що й самі дошки.
 *
 * Було записано руками, і числа розійшлися з дійсністю: тут стояло 6 і 7, а на
 * прорахунках і дизайні колонок 5 і 6. Каркас малював зайвий стовпчик, а за
 * мить сторінка прибирала його — саме це й читалось як стрибок макета.
 * Списувати число з дошки очима безнадійно: колонки додають і прибирають у
 * kanbanBoards.ts, і згадати про цей файл ніхто не зобов'язаний.
 */
const boardColumnCount = (key: KanbanBoardKey) => KANBAN_BOARDS[key].onBoard.length;

/*
 * Беклог і прорахунки розтягують колонки на всю ширину полотна (REQ-300), тож
 * стала рядком тут більше не годиться: каркас малював би колонки однієї
 * ширини, а дошка наступної миті приїжджала б іншої. Обидві ширини приходять
 * готовими з lib/kanbanColumnWidth.ts — того ж модуля, з якого їх беруть самі
 * дошки, і порахованими з цього ж реєстру колонок.
 */

/**
 * Порядок має значення: перший збіг виграє, тож картки сутностей стоять перед
 * своїми списками (`/design/:id` перед `/design`).
 */
export const PAGE_SURFACES: readonly PageSurface[] = [
  { id: "notifications", path: "/notifications", page: "src/pages/NotificationsPage.tsx", toolbar: "compact", shape: "table", canvas: true },
  { id: "my-turn", path: "/my-turn", page: "src/pages/MyTurnPage.tsx", toolbar: "none", shape: "table", canvas: true },
  { id: "activity", path: "/activity", page: "src/pages/ActivityPage.tsx", toolbar: "full", shape: "table", canvas: true },
  { id: "overview", path: "/overview", page: "src/pages/OverviewPage.tsx", toolbar: "none", shape: "dashboard", maxWidth: 1180 },
  // Перед «/team»: збіг нежорсткий, тож без власного запису картка людини
  // отримала б каркас дашборда команди — з фільтрами й плитками, яких там нема.
  { id: "person", path: "/team/:userId", page: "src/pages/PersonProfilePage.tsx", toolbar: "none", shape: "detail", maxWidth: 1180 },
  { id: "team", path: "/team", page: "src/pages/TeamPage.tsx", toolbar: "full", shape: "dashboard" },

  // Перед «/orders/customers»: збіг нежорсткий, без власного запису картка
  // замовника отримала б каркас таблиці зі смугою фільтрів.
  { id: "customer", path: "/orders/customers/:id", page: "src/pages/CustomerPage.tsx", toolbar: "none", shape: "detail", maxWidth: 1180 },
  { id: "customers", path: "/orders/customers", page: "src/pages/OrdersCustomersPage.tsx", toolbar: "full", shape: "table", canvas: true },
  { id: "quote-details", path: "/orders/estimates/:id", page: "src/pages/OrdersEstimateDetailsPage.tsx", toolbar: "none", shape: "quote-record", canvas: true },
  { id: "quotes", path: "/orders/estimates", page: "src/pages/OrdersEstimatesPage.tsx", toolbar: "full", shape: "board", canvas: true, board: { columns: boardColumnCount("quotes"), columnWidth: QUOTES_COLUMN_WIDTH }, view: { storageKey: "quotes_view_mode", boardValue: "kanban", fallbackShape: "table" } },
  { id: "order-details", path: "/orders/production/:id", page: "src/pages/OrdersProductionDetailsRoutePage.tsx", toolbar: "none", shape: "detail", canvas: true, maxWidth: 1760 },
  // Канбан замовлень прибрано (REQ-322#p12): список — таблиця зі смугою етапів.
  { id: "orders", path: "/orders/production", page: "src/pages/OrdersProductionPage.tsx", toolbar: "full", shape: "table", canvas: true },
  { id: "orders-queue", path: "/orders/queue", page: "src/pages/OrdersQueuePage.tsx", toolbar: "full", shape: "table", canvas: true },
  { id: "ready-to-ship", path: "/orders/ready-to-ship", page: "src/pages/OrdersReadyToShipPage.tsx", toolbar: "none", shape: "list" },

  { id: "catalog", path: "/catalog/products", page: "src/features/catalog/ProductCatalogPage/index.tsx", toolbar: "none", shape: "split" },
  { id: "logistics", path: "/logistics", page: "src/pages/LogisticsPage.tsx", toolbar: "full", shape: "table", canvas: true },
  { id: "design-task", path: "/design/:id", page: "src/pages/DesignTaskPage.tsx", toolbar: "none", shape: "design-record", canvas: true },
  { id: "design", path: "/design", page: "src/pages/DesignPage.tsx", toolbar: "full", shape: "board", canvas: true, board: { columns: boardColumnCount("design"), columnWidth: DESIGN_FLUID_COLUMN } },
  { id: "contractors", path: "/contractors", page: "src/pages/ContractorsPage.tsx", toolbar: "full", shape: "table", canvas: true },
  { id: "stock", path: "/stock/samples", page: "src/pages/SampleStockPage.tsx", toolbar: "full", shape: "table", canvas: true },
  { id: "finances", path: "/finances", page: "src/pages/FinancesPage.tsx", toolbar: "none", shape: "dashboard", canvas: true },
  { id: "documents", path: "/documents", page: "src/pages/DocumentsPage.tsx", toolbar: "full", shape: "table", canvas: true },
  { id: "requests", path: "/requests", page: "src/pages/InstagramRequestsPage.tsx", toolbar: "none", shape: "split", canvas: true },
  { id: "requests-detail", path: "/requests/:id", page: "src/pages/InstagramRequestsPage.tsx", toolbar: "none", shape: "split", canvas: true },
  { id: "marketing", path: "/marketing", page: "src/pages/MarketingPage.tsx", toolbar: "full", shape: "grid" },

  { id: "members-access", path: "/settings/members", page: "src/pages/TeamMembersPage.tsx", toolbar: "compact", shape: "split", canvas: true },
  // Налаштування конкретного сервісу — перед загальною гілкою «Інтеграцій».
  { id: "nova-poshta", path: "/integrations/nova-poshta", page: "src/pages/NovaPoshtaSettingsPage.tsx", toolbar: "none", shape: "detail" },
  // Картка постачальника — перед списком: збіг нежорсткий, як у «/design/:id».
  { id: "supplier", path: "/integrations/suppliers/:id", page: "src/pages/SupplierPage.tsx", toolbar: "none", shape: "detail" },
  // Обидві вкладки «Інтеграцій» віддають смугу в шапку через
  // usePageHeaderActions, тож макет резервує її висоту заздалегідь.
  {
    id: "suppliers",
    path: "/integrations/suppliers",
    page: "src/pages/SuppliersPage.tsx",
    toolbar: "full",
    shape: "cards",
    cards: { search: true },
  },
  {
    id: "integrations",
    path: "/integrations",
    page: "src/pages/IntegrationsPage.tsx",
    toolbar: "full",
    shape: "cards",
  },
  { id: "profile", path: "/profile", page: "src/pages/ProfilePage.tsx", toolbar: "compact", shape: "detail" },

  // Той самий випадок, що й «Інтеграції»: власний тулбар у тілі сторінки.
  { id: "handbook", path: "/whats-new/handbook", page: "src/pages/HandbookPage.tsx", toolbar: "none", shape: "list" },
  { id: "features", path: "/whats-new/features", page: "src/pages/FeaturesPage.tsx", toolbar: "full", shape: "grid" },
  { id: "whats-new", path: "/whats-new", page: "src/pages/WhatsNewPage.tsx", toolbar: "full", shape: "list", maxWidth: 760 },

  { id: "dev-backlog", path: "/dev/backlog", page: "src/pages/DevRequestsPage.tsx", toolbar: "full", shape: "board", canvas: true, board: { columns: boardColumnCount("devRequests"), columnWidth: DEV_BACKLOG_COLUMN_WIDTH } },
  { id: "dev-releases", path: "/dev/releases", page: "src/pages/ReleasesPage.tsx", toolbar: "none", shape: "dashboard", maxWidth: 1180 },
  { id: "dev-health", path: "/dev/health", page: "src/pages/AdminObservabilityPage.tsx", toolbar: "none", shape: "dashboard" },
  // Смуги дій немає навмисно: вкладки «за шарами / за терміновістю» живуть у
  // тілі сторінки, як у затвердженому макеті REQ-116.
  { id: "dev-stack", path: "/dev/stack", page: "src/pages/StackPage.tsx", toolbar: "none", shape: "dashboard", maxWidth: 1180 },
] as const;

function segmentsOf(value: string) {
  return value.split("/").filter(Boolean);
}

function matchesSurface(surface: PageSurface, pathSegments: string[]) {
  const patternSegments = segmentsOf(surface.path);
  if (surface.exact ? pathSegments.length !== patternSegments.length : pathSegments.length < patternSegments.length) {
    return false;
  }
  return patternSegments.every((segment, index) =>
    segment.startsWith(":") ? Boolean(pathSegments[index]) : segment === pathSegments[index]
  );
}

/**
 * Форма поверхні з урахуванням збереженого вибору вигляду.
 *
 * Читаємо той самий ключ, що й сама сторінка, — інакше каркас і сторінка
 * розійдуться саме там, де людина колись перемкнула вигляд.
 */
export function resolveSurfaceShape(surface: PageSurface): PageShape {
  if (!surface.view) return surface.shape;
  try {
    const saved = window.localStorage.getItem(surface.view.storageKey);
    return saved === surface.view.boardValue ? surface.shape : surface.view.fallbackShape;
  } catch {
    return surface.shape;
  }
}

/** Яка поверхня відкрита. `null` — маршрут поза оболонкою (вхід, інвайт, 404). */
export function resolvePageSurface(pathname: string): PageSurface | null {
  const pathSegments = segmentsOf(pathname.split("?")[0] ?? pathname);
  return PAGE_SURFACES.find((surface) => matchesSurface(surface, pathSegments)) ?? null;
}
