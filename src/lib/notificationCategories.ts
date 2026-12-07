// Канонічні категорії сповіщень для матриці налаштувань (тип × канал).
// ВАЖЛИВО: тримати синхронно з netlify/functions/_notificationCategories.ts (та сама структура).
// Ключ категорії передається продюсером у deliverNotifications({ category }) і використовується
// для гейтингу каналів через user_notification_settings.channel_prefs.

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
  description: string;
  /** Категорія доставляється лише в Telegram — у матриці налаштувань push-тумблер не показуємо. */
  telegramOnly?: boolean;
};

export const NOTIFICATION_CATEGORIES: NotificationCategory[] = [
  {
    key: "customer_followup",
    label: "Клієнти та ліди",
    description: "Нагадування зв'язатися з клієнтом або лідом",
  },
  {
    key: "quote_created",
    label: "Нові прорахунки",
    description: "Менеджер завів новий прорахунок",
  },
  {
    key: "quote_deadline",
    label: "Дедлайни прорахунків",
    description: "Наближається термін прорахунку / КП",
  },
  {
    key: "quote_comment",
    label: "Коментарі у прорахунках",
    description: "Нові коментарі та згадки у прорахунках",
  },
  {
    key: "quote_markup_request",
    label: "Запити на погодження ціни",
    description: "Менеджер просить ціну нижче дна — потрібне рішення",
  },
  {
    key: "quote_markup_decision",
    label: "Рішення щодо ціни",
    description: "Вашу ціну нижче дна підтвердили або відхилили",
  },
  {
    key: "order_invoice_request",
    label: "Запити рахунків",
    description: "Менеджер просить виписати рахунок із BAS на замовлення",
  },
  {
    key: "order_invoice_decision",
    label: "Рахунок готовий",
    description: "Бухгалтер виписав рахунок на ваше замовлення або повернув запит",
  },
  {
    key: "order_approval_request",
    label: "Погодження договорів і запусків",
    description: "Менеджер просить погодити договір чи СП або дозволити запуск без оплати чи підпису",
  },
  {
    key: "order_approval_decision",
    label: "Рішення щодо договору й запуску",
    description: "Ваш договір, СП або прохання про запуск погодили чи повернули",
  },
  {
    key: "order_shipment_blocked",
    label: "Готово, але не оплачено",
    description: "Замовлення готове, а відвантажити не можна: бракує оплати до відвантаження",
  },
  {
    key: "order_payment",
    label: "Оплати замовлень",
    description: "Бухгалтерія внесла або скасувала оплату вашого замовлення",
  },
  {
    key: "order_payment_check",
    label: "Перевірити оплату",
    description: "Менеджер каже, що замовник оплатив, — перевірте надходження",
  },
  {
    key: "order_documents",
    label: "Документи замовникам",
    description: "Зведення о 10:00: що не надіслано, не підписано чи не оплачено замовником",
  },
  {
    key: "design",
    label: "Дизайн-задачі",
    description: "Згадки, коментарі та статуси у дизайн-задачах",
  },
  {
    key: "customer_approval",
    label: "Рішення замовника онлайн",
    description: "Замовник погодив КП чи макет за посиланням або просить правки",
  },
  {
    key: "contractor",
    label: "Контрагенти",
    description: "Події по контрагентах і постачальниках",
  },
  {
    key: "team_events",
    label: "Події команди",
    description: "Дні народження, річниці, відпустки",
  },
  {
    key: "team_absences",
    label: "Заявки на відсутність",
    description: "Запити на відпустку чи відгул, рішення по них і лікарняні",
  },
  {
    key: "probation",
    label: "Випробувальний термін",
    description: "Нагадування по випробувальному терміну",
  },
  {
    key: "employment",
    label: "Працевлаштування",
    description: "Зміни статусу співпраці",
  },
  {
    key: "finance_payment",
    label: "Платежі та підписки",
    description: "Нагадування про майбутній платіж / списання підписки",
  },
  {
    key: "finance_month_close",
    label: "Закриття місяця",
    description: "Журнальні витрати (комуналка, прибирання), не внесені за місяць",
  },
  {
    key: "admin_digest",
    label: "Системний дайджест",
    description: "Ранковий звіт про бекапи, storage, базу та cron",
    telegramOnly: true,
  },
  {
    key: "business_digest",
    label: "Бізнес-дайджест",
    description: "Ранковий план на день і вечірній підсумок продажів та дизайну",
    telegramOnly: true,
  },
  {
    key: "team_activity",
    label: "Робота команди в CRM",
    description: "Щоранку: хто коли працював у CRM учора, скільки активно, перерви й кількість змін",
    telegramOnly: true,
  },
  {
    key: "dev_news",
    label: "Підбірка для розробки",
    description: "Нові версії наших пакетів, релізи Claude і те, що варте уваги",
    telegramOnly: true,
  },
  {
    key: "supplier_new_models",
    label: "Нові моделі для сайту",
    description: "У Тотобі з'явились моделі, яких немає на avanprint.ua, або очікувана модель отримала ціну",
  },
  {
    key: "instagram_requests",
    label: "Заявки з сайту та Instagram",
    description: "Нова заявка на вас, нагадування про відповідь, передача й нові повідомлення клієнта",
  },
];

// Видимість категорій за роллю. Чиста функція від рядків ролей —
// та сама логіка в netlify/functions/_notificationCategories.ts (бот). Тримати синхронно.
export type RoleContext = { accessRole: string | null; jobRole: string | null };

const QUOTE_JOB_ROLES = ["manager", "менеджер", "sales_manager", "junior_sales_manager", "pm"];

export function isCategoryVisibleForRole(key: NotificationCategoryKey, ctx: RoleContext): boolean {
  const access = (ctx.accessRole ?? "").trim().toLowerCase();
  const job = (ctx.jobRole ?? "").trim().toLowerCase();
  const isPrivileged = access === "owner" || access === "admin" || job === "seo";
  const isQuoteWorker = isPrivileged || QUOTE_JOB_ROLES.includes(job);
  const isDesigner = job === "designer" || job === "дизайнер";
  // Фінанси — власник + CEO + бухгалтери (той самий набір, що має доступ до Фінансів).
  const isFinance = access === "owner" || access === "admin" || ["seo", "accountant", "chief_accountant"].includes(job);
  // Дзеркало INVOICE_ISSUER_JOB_ROLES (src/lib/permissions.ts): молодший бухгалтер рахунків не виписує.
  const isInvoiceIssuer = access === "owner" || ["seo", "accountant", "chief_accountant"].includes(job);
  switch (key) {
    // Універсальні / персональні — бачать усі.
    case "team_events":
    case "team_absences":
    case "probation":
    case "employment":
      return true;
    // Платежі / підписки й закриття місяця — лише фін-ролі.
    case "finance_payment":
    case "finance_month_close":
      return isFinance;
    // Системний дайджест — лише власник. Свідомо вужче за доступ до
    // Observability: у команді решта «адмінів» — це CEO, і щоденна технічна
    // зведення їм лише шум (бізнес-дайджест вони отримують окремо).
    case "admin_digest":
      return access === "owner";
    // Бізнес-дайджест — власник/адмін + CEO.
    case "business_digest":
      return isPrivileged;
    // Робота команди в CRM — той самий круг, що бачить «Пульс команди»
    // (RLS user_activity_daily): власник і CEO. Адмінові-не-CEO не йде.
    case "team_activity":
      return access === "owner" || job === "seo";
    // Підбірка для розробки — лише власник. Це не звіт про CRM, а читво про
    // інструменти, якими її пишуть: усім іншим у команді воно ні до чого.
    case "dev_news":
      return access === "owner";
    // Нові моделі постачальника для сайту — той самий круг, що бачить блок «На
    // сайт» (hasSiteListingAccess у moduleAccess.ts): власник, CEO, IT. Хто
    // отримує взагалі, вибирають у шапці блоку (REQ-311#p18) — з усієї
    // команди; вибраний поза цим кругом перемикача не бачить, його вимикає той,
    // хто вибирав.
    // Заявки з Instagram: той самий круг, що бачить розділ (can_read_instagram_requests).
    case "instagram_requests":
      return access === "owner" || job === "seo" || ["manager", "sales_manager", "junior_sales_manager", "top_manager"].includes(job);
    case "supplier_new_models":
      return access === "owner" || job === "seo" || job === "it_specialist";
    // Дизайн-задачі — дизайнери + ті, хто з прорахунками/дизайном.
    // Онлайн-погодження (tosho.pro/a/…): той самий круг, що й статуси дизайну —
    // менеджери з прорахунками й дизайнери, яким ідуть правки замовника.
    case "design":
    case "customer_approval":
      return isQuoteWorker || isDesigner;
    // Власник, адміністратор, CEO і проєктний менеджер. Менеджера-автора тут
    // свідомо немає: він і так знає, що щойно завів прорахунок.
    case "quote_created":
      return isPrivileged || job === "pm";
    // Запит на знижену накрутку бачать ТІЛЬКИ ті, хто його вирішує. Це перелік
    // для МЕРЧУ; на поліграфії коло вужче — призначений погоджувач або СЕО, і
    // головбух туди не входить (REQ-182). Тут лишається ширший, бо перемикач
    // керує категорією загалом, а головбух і далі вирішує мерчеві запити.
    // Менеджеру перемикач на це був би брехнею: запити йому не шлють.
    case "quote_markup_request":
      return access === "owner" || job === "seo" || job === "chief_accountant";
    // А відповідь на запит летить назад менеджерові — тому окрема категорія, а
    // не одна на обидва боки: вимкнути «мені більше не приходять чужі запити»
    // не має заодно глушити «на моє прохання відповіли».
    case "quote_markup_decision":
      return isQuoteWorker;
    // Запит рахунку бачать ті, хто його виписує або має знати (REQ-322#p10):
    // власник, СЕО, бухгалтер і головний бухгалтер; молодшого прибрано (REQ-322#p16).
    // Той самий круг пускає в номер рахунку tosho.is_order_invoice_issuer.
    case "order_invoice_request":
      return isInvoiceIssuer;
    // Відповідь летить менеджеру, що просив, — окремо від запиту, як у ціні.
    case "order_invoice_decision":
      return isQuoteWorker;
    // Погодження договору й СП вирішує той самий круг, що виписує рахунок;
    // дозвіл на запуск — СЕО або головний бухгалтер, вони теж у цьому крузі.
    case "order_approval_request":
      return isInvoiceIssuer;
    case "order_approval_decision":
      return isQuoteWorker;
    // Менеджеру — нагадати замовнику, логісту — не везти.
    case "order_shipment_blocked":
      return isQuoteWorker || ["logistics", "head_of_logistics"].includes(job);
    // Внесену чи скасовану оплату — менеджеру замовлення (REQ-322#p26).
    case "order_payment":
      return isQuoteWorker;
    // «Замовник каже, що оплатив» — тим, хто вносить оплати.
    case "order_payment_check":
      return isInvoiceIssuer;
    // Ранкове зведення документів: менеджеру — свої замовлення, власнику й СЕО —
    // затримки всіх менеджерів (REQ-343#p6, p13). Обидва в крузі прорахунків.
    case "order_documents":
      return isQuoteWorker;
    // Збут / прорахунки / контрагенти — лише ті, хто з цим працює.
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
