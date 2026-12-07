// Канонічні категорії сповіщень (копія src/lib/notificationCategories.ts — тримати синхронно).
// Використовується в доставці (гейтинг каналів) та в боті (/settings інлайн-кнопки).

export type NotificationCategoryKey =
  | "customer_followup"
  | "quote_created"
  | "quote_deadline"
  | "quote_comment"
  | "quote_markup_request"
  | "quote_markup_decision"
  | "order_invoice_request"
  | "order_invoice_decision"
  | "order_approval_request"
  | "order_approval_decision"
  | "order_shipment_blocked"
  | "order_payment"
  | "order_payment_check"
  | "order_documents"
  | "design"
  | "customer_approval"
  | "contractor"
  | "team_events"
  | "team_absences"
  | "probation"
  | "employment"
  | "finance_payment"
  | "finance_month_close"
  | "admin_digest"
  | "business_digest"
  | "team_activity"
  | "dev_news"
  | "supplier_new_models"
  | "instagram_requests";

export type NotificationCategory = {
  key: NotificationCategoryKey;
  label: string;
};

export const NOTIFICATION_CATEGORIES: NotificationCategory[] = [
  { key: "customer_followup", label: "Клієнти та ліди" },
  { key: "quote_created", label: "Нові прорахунки" },
  { key: "quote_deadline", label: "Дедлайни прорахунків" },
  { key: "quote_comment", label: "Коментарі у прорахунках" },
  { key: "quote_markup_request", label: "Запити на погодження ціни" },
  { key: "quote_markup_decision", label: "Рішення щодо ціни" },
  { key: "order_invoice_request", label: "Запити рахунків" },
  { key: "order_invoice_decision", label: "Рахунок готовий" },
  { key: "order_approval_request", label: "Погодження договорів і запусків" },
  { key: "order_approval_decision", label: "Рішення щодо договору й запуску" },
  { key: "order_shipment_blocked", label: "Готово, але не оплачено" },
  { key: "order_payment", label: "Оплати замовлень" },
  { key: "order_payment_check", label: "Перевірити оплату" },
  { key: "order_documents", label: "Документи замовникам" },
  { key: "design", label: "Дизайн-задачі" },
  { key: "customer_approval", label: "Рішення замовника онлайн" },
  { key: "contractor", label: "Контрагенти" },
  { key: "team_events", label: "Події команди" },
  { key: "team_absences", label: "Заявки на відсутність" },
  { key: "probation", label: "Випробувальний термін" },
  { key: "employment", label: "Працевлаштування" },
  { key: "finance_payment", label: "Платежі та підписки" },
  { key: "finance_month_close", label: "Закриття місяця" },
  { key: "admin_digest", label: "Системний дайджест" },
  { key: "business_digest", label: "Бізнес-дайджест" },
  { key: "team_activity", label: "Робота команди в CRM" },
  { key: "dev_news", label: "Підбірка для розробки" },
  { key: "supplier_new_models", label: "Нові моделі для сайту" },
  { key: "instagram_requests", label: "Заявки з сайту та Instagram" },
];

// Видимість категорій за роллю — копія src/lib/notificationCategories.ts (тримати синхронно).
export type RoleContext = { accessRole: string | null; jobRole: string | null };

const QUOTE_JOB_ROLES = ["manager", "менеджер", "sales_manager", "junior_sales_manager", "pm"];

export function isCategoryVisibleForRole(key: NotificationCategoryKey, ctx: RoleContext): boolean {
  const access = (ctx.accessRole ?? "").trim().toLowerCase();
  const job = (ctx.jobRole ?? "").trim().toLowerCase();
  const isPrivileged = access === "owner" || access === "admin" || job === "seo";
  const isQuoteWorker = isPrivileged || QUOTE_JOB_ROLES.includes(job);
  const isDesigner = job === "designer" || job === "дизайнер";
  const isFinance = access === "owner" || access === "admin" || ["seo", "accountant", "chief_accountant"].includes(job);
  // Дзеркало INVOICE_ISSUER_JOB_ROLES (src/lib/permissions.ts): молодший бухгалтер рахунків не виписує.
  const isInvoiceIssuer = access === "owner" || ["seo", "accountant", "chief_accountant"].includes(job);
  switch (key) {
    case "team_events":
    case "team_absences":
    case "probation":
    case "employment":
      return true;
    case "finance_payment":
    case "finance_month_close":
      return isFinance;
    case "admin_digest":
      return access === "owner";
    case "business_digest":
      return isPrivileged;
    // Робота команди в CRM — як «Пульс команди»: власник і CEO (див. src/lib/notificationCategories.ts).
    case "team_activity":
      return access === "owner" || job === "seo";
    // Підбірка для розробки — лише власник (див. src/lib/notificationCategories.ts).
    case "dev_news":
      return access === "owner";
    // Нові моделі для сайту — власник, CEO, IT (див. src/lib/notificationCategories.ts).
    // Заявки з Instagram: той самий круг, що бачить розділ (can_read_instagram_requests).
    case "instagram_requests":
      return access === "owner" || job === "seo" || ["manager", "sales_manager", "junior_sales_manager", "top_manager"].includes(job);
    case "supplier_new_models":
      return access === "owner" || job === "seo" || job === "it_specialist";
    // Онлайн-погодження: той самий круг, що отримує статуси дизайну й КП.
    case "design":
    case "customer_approval":
      return isQuoteWorker || isDesigner;
    // Нові прорахунки: власник, адміністратор, CEO і PM
    // (див. src/lib/notificationCategories.ts — тримати синхронно).
    case "quote_created":
      return isPrivileged || job === "pm";
    // Запит бачать лише ті, хто його вирішує; відповідь — той, хто просив.
    case "quote_markup_request":
      return access === "owner" || job === "seo" || job === "chief_accountant";
    case "quote_markup_decision":
      return isQuoteWorker;
    // Запит рахунку — власник, СЕО і бухгалтери (див. src/lib/notificationCategories.ts).
    case "order_invoice_request":
      return isInvoiceIssuer;
    case "order_invoice_decision":
      return isQuoteWorker;
    case "order_approval_request":
      return isInvoiceIssuer;
    case "order_approval_decision":
      return isQuoteWorker;
    case "order_shipment_blocked":
      return isQuoteWorker || ["logistics", "head_of_logistics"].includes(job);
    case "order_payment":
      return isQuoteWorker;
    case "order_payment_check":
      return isInvoiceIssuer;
    case "order_documents":
      return isQuoteWorker;
    case "customer_followup":
    case "quote_deadline":
    case "quote_comment":
    case "contractor":
      return isQuoteWorker;
    default:
      return true;
  }
}

export function visibleNotificationCategories(ctx: RoleContext): NotificationCategory[] {
  return NOTIFICATION_CATEGORIES.filter((c) => isCategoryVisibleForRole(c.key, ctx));
}

export type NotificationChannel = "push" | "telegram";

/** Чи дозволяє користувач конкретний канал для категорії (дефолт — увімкнено). */
export function isChannelEnabled(
  channelPrefs: Record<string, Record<string, boolean>> | null | undefined,
  category: string | null | undefined,
  channel: NotificationChannel
): boolean {
  if (!category) return true;
  const entry = channelPrefs?.[category];
  if (!entry) return true;
  return entry[channel] !== false;
}
