/**
 * УСІ ЕКРАНИ CRM для перевірки на тестовій базі.
 *
 * Один рядок — один екран: куди йти і який файл його малює. З цього списку
 * живуть дві речі:
 *   • screens.spec.ts відкриває кожен екран і валить перевірку на винятку в
 *     браузері, зламаному запиті до бази чи «Сталася помилка інтерфейсу»;
 *   • scripts/e2e-changed-screens.mjs за диффом PR вирішує, які з них ганяти:
 *     екран потрапляє у вибірку, якщо змінений файл лежить у дереві імпортів
 *     його `entry`.
 *
 * Новий маршрут у src/App.tsx — новий рядок тут. Без нього екран
 * не перевіряється ні на PR, ні вночі.
 *
 * Файл навмисно без імпортів і з самими даними: його читає Node без збірки.
 */

export type Screen = {
  /** Коротке ім'я; тег у Playwright — `@screen-<id>`. */
  id: string;
  title: string;
  /** Адреса. Для екранів, куди треба клацнути з дошки, — адреса дошки. */
  path: string;
  /** Файл сторінки відносно кореня репозиторію (як у lazy-імпорті App.tsx). */
  entry: string;
};

const OWNER_ID = "e2e00000-0000-4000-b000-000000000001";
const CUSTOMER_ID = "e2e00000-0000-4000-c000-000000000001";
const QUOTE_ID = "e2e00000-0000-4000-f000-000000000001";

export const SCREENS: Screen[] = [
  { id: "overview", title: "Огляд", path: "/overview", entry: "src/pages/OverviewPage.tsx" },
  { id: "my-turn", title: "Моя черга", path: "/my-turn", entry: "src/pages/MyTurnPage.tsx" },
  { id: "notifications", title: "Сповіщення", path: "/notifications", entry: "src/pages/NotificationsPage.tsx" },
  { id: "activity", title: "Активність", path: "/activity", entry: "src/pages/ActivityPage.tsx" },
  { id: "team", title: "Команда", path: "/team", entry: "src/pages/TeamPage.tsx" },
  { id: "person", title: "Профіль колеги", path: `/team/${OWNER_ID}`, entry: "src/pages/PersonProfilePage.tsx" },
  { id: "customers", title: "Замовники", path: "/orders/customers", entry: "src/pages/OrdersCustomersPage.tsx" },
  { id: "customer", title: "Картка замовника", path: `/orders/customers/${CUSTOMER_ID}`, entry: "src/pages/CustomerPage.tsx" },
  { id: "quotes", title: "Прорахунки", path: "/orders/estimates", entry: "src/pages/OrdersEstimatesPage.tsx" },
  { id: "quote", title: "Прорахунок", path: `/orders/estimates/${QUOTE_ID}`, entry: "src/pages/OrdersEstimateDetailsPage.tsx" },
  { id: "production", title: "Замовлення", path: "/orders/production", entry: "src/pages/OrdersProductionPage.tsx" },
  { id: "queue", title: "Черга виробництва", path: "/orders/queue", entry: "src/pages/OrdersQueuePage.tsx" },
  { id: "ready-to-ship", title: "До відвантаження", path: "/orders/ready-to-ship", entry: "src/pages/OrdersReadyToShipPage.tsx" },
  { id: "catalog", title: "Каталог", path: "/catalog/products", entry: "src/features/catalog/ProductCatalogPage.tsx" },
  { id: "logistics", title: "Логістика", path: "/logistics", entry: "src/pages/LogisticsPage.tsx" },
  { id: "design", title: "Дизайн", path: "/design", entry: "src/pages/DesignPage.tsx" },
  { id: "design-task", title: "Дизайн-задача", path: "/design", entry: "src/pages/DesignTaskPage.tsx" },
  { id: "contractors", title: "Підрядники", path: "/contractors", entry: "src/pages/ContractorsPage.tsx" },
  { id: "samples", title: "Зразки", path: "/stock/samples", entry: "src/pages/SampleStockPage.tsx" },
  { id: "finances", title: "Фінанси", path: "/finances", entry: "src/pages/FinancesPage.tsx" },
  { id: "documents", title: "Документи", path: "/documents", entry: "src/pages/DocumentsPage.tsx" },
  { id: "requests", title: "Заявки", path: "/requests", entry: "src/pages/InstagramRequestsPage.tsx" },
  { id: "marketing", title: "Маркетинг", path: "/marketing", entry: "src/pages/MarketingPage.tsx" },
  { id: "members", title: "Учасники", path: "/settings/members", entry: "src/pages/TeamMembersPage.tsx" },
  { id: "integrations", title: "Інтеграції", path: "/integrations", entry: "src/pages/IntegrationsPage.tsx" },
  { id: "suppliers", title: "Постачальники", path: "/integrations/suppliers", entry: "src/pages/SuppliersPage.tsx" },
  { id: "nova-poshta", title: "Нова пошта", path: "/integrations/nova-poshta", entry: "src/pages/NovaPoshtaSettingsPage.tsx" },
  { id: "profile", title: "Мій профіль", path: "/profile", entry: "src/pages/ProfilePage.tsx" },
  { id: "whats-new", title: "Що нового", path: "/whats-new", entry: "src/pages/WhatsNewPage.tsx" },
  { id: "features", title: "Можливості", path: "/whats-new/features", entry: "src/pages/FeaturesPage.tsx" },
  { id: "handbook", title: "Довідник", path: "/whats-new/handbook", entry: "src/pages/HandbookPage.tsx" },
  { id: "dev-backlog", title: "Беклог", path: "/dev/backlog", entry: "src/pages/DevRequestsPage.tsx" },
  { id: "dev-releases", title: "Релізи", path: "/dev/releases", entry: "src/pages/ReleasesPage.tsx" },
  { id: "dev-stack", title: "Стек", path: "/dev/stack", entry: "src/pages/StackPage.tsx" },
  { id: "dev-health", title: "Здоровʼя", path: "/dev/health", entry: "src/pages/AdminObservabilityPage.tsx" },
];
