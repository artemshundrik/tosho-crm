import * as webpush from "web-push";
import { type SupabaseClient } from "@supabase/supabase-js";
import { escapeTelegramHtml, getTelegramBotToken, sendTelegramMessage, sendTelegramPhoto, sendTelegramWidget } from "./_telegram";
import { isChannelEnabled } from "./_notificationCategories";

// Приймаємо реальний Supabase service-role клієнт (як його створюють reminder-функції).
// SupabaseClient, а не ReturnType<typeof createClient>: другий резолвить схему
// в never, після чого .schema("tosho") і .insert() перестають типізуватись.
type AdminClient = SupabaseClient;

type ChannelPrefs = Record<string, Record<string, boolean>>;

type NotificationInsertRow = {
  user_id: string;
  title: string;
  body: string | null;
  href: string | null;
  type: "info" | "success" | "warning";
  /**
   * Кнопки-дії в Telegram (callback_data), поруч із «Перейти в CRM».
   *
   * НЕ колонка таблиці — поле знімається перед insert (toDbRow). Сенс: рішення,
   * яке інакше коштує «відкрий CRM → знайди вкладку → натисни», робиться прямо
   * з повідомлення. Обробник callback має сам перевірити права: кнопку видно
   * тому, кому ми її надіслали, але натиснути її може будь-хто, хто дістався
   * до чату (переслане повідомлення).
   */
  telegramActions?: Array<{ text: string; callbackData: string } | { text: string; href: string }>;
  /**
   * Кнопки-посилання в Telegram, кожна окремим рядком над «Перейти в CRM».
   * Теж не колонка. Для зведень, де в одному повідомленні кілька замовлень:
   * кнопка веде одразу на потрібне, а не в список (REQ-343#p12).
   */
  telegramLinks?: Array<{ text: string; href: string }>;
  /**
   * Віджет (Bot API 10.4) замість тексту в Telegram. Теж не колонка. Кнопки
   * лишаються ті самі; Telegram віджет не прийняв — іде звичайний текст.
   */
  telegramWidget?: { html: string; chatData: string; caption: string } | null;
  /**
   * Фото з підписом замість тексту (макет дизайну, REQ-356). Теж не колонка.
   * Telegram фото не прийняв — іде звичайний текст із тими самими кнопками.
   */
  telegramPhoto?: { photo: Buffer; caption: string } | null;
  /** Свій підпис кнопки, що веде за href («Мої відсутності»). Теж не колонка. */
  telegramOpenText?: string;
};

/** Рядок для БД: без полів, яких немає в таблиці notifications. */
export function toDbRow(row: NotificationInsertRow) {
  const {
    telegramActions: _telegramActions,
    telegramLinks: _telegramLinks,
    telegramWidget: _telegramWidget,
    telegramPhoto: _telegramPhoto,
    telegramOpenText: _telegramOpenText,
    ...dbRow
  } = row;
  return dbRow;
}

/**
 * Клавіатура під повідомленням у Telegram.
 *
 * Дія (якщо є) стоїть ПЕРЕД посиланням: у переважній більшості випадків
 * відповідь — «так», і заради неї не варто йти в браузер. Коли дії немає,
 * лишається рівно те, що було роками, — один рядок «Відкрити в CRM».
 */
export function buildNotificationKeyboard(
  row: NotificationInsertRow,
  url: string,
  resolveUrl: (href: string) => string = (href) => href
) {
  // Дія з href — посилання в тому самому рядку, що й рішення («↩️ Повернути»
  // веде в CRM, бо повернення потребує записки).
  const actionButtons = (row.telegramActions ?? []).map((action) =>
    "href" in action
      ? { text: action.text, url: resolveUrl(action.href) }
      : { text: action.text, callback_data: action.callbackData }
  );
  const linkRows = (row.telegramLinks ?? []).map((link) => [{ text: link.text, url: resolveUrl(link.href) }]);
  const openButton = {
    text: row.telegramOpenText || (actionButtons.length > 0 || linkRows.length > 0 ? "Перейти в CRM" : "Відкрити в CRM"),
    url,
  };
  return [...(actionButtons.length > 0 ? [actionButtons] : []), ...linkRows, [openButton]];
}

type PushSubscriptionRow = {
  endpoint: string;
  user_id: string;
  p256dh: string;
  auth: string;
  origin?: string | null;
  scope?: string | null;
  disabled_at?: string | null;
};

type UserSettingsRow = {
  user_id: string;
  telegram_chat_id: number | null;
  telegram_enabled: boolean | null;
  channel_prefs: ChannelPrefs | null;
};

type DeliverNotificationsOptions = {
  /**
   * Гасить повтори за (user_id, href).
   *
   * ПАСТКА: тримається на ЧАСТКОВОМУ унікальному індексі
   * notifications_user_reminder_href_unique, який діє лише коли href містить
   * «reminder=». З будь-яким іншим параметром прапорець виглядає робочим, але
   * дублікати спокійно вставляються — помилки при цьому немає.
   */
  dedupeByHref?: boolean;
  // Категорія сповіщення (ключ із notificationCategories) — для гейтингу каналів
  // через user_notification_settings.channel_prefs. Одна категорія на батч.
  category?: string;
  /**
   * Записати лише в дзвіночок, без push і Telegram.
   *
   * Для сповіщень, які людині ТРЕБА побачити, але будити заради них не можна
   * (тихі години — див. _lib/quietHours.ts). Мовчазна альтернатива «не слати
   * взагалі» там, де інший механізм події не підхопить.
   */
  silent?: boolean;
};

type DeliveryResult = {
  delivered: number;
  pushDelivered: number;
  pushFailed: number;
  telegramDelivered: number;
  telegramFailed: number;
};

/** Рядок, який уже лежить у notifications: id потрібен для журналу доставки. */
type InsertedRow = NotificationInsertRow & { id: string | null };

/**
 * Запис у журнал доставки (tosho.notification_deliveries).
 *
 * `skipped` не менш цінний за `failed`: найчастіша відповідь на «чому не
 * прийшло» — «бота не прив'язано», і без запису вона невідрізненна від збою.
 */
type DeliveryAttempt = {
  notification_id: string;
  user_id: string;
  channel: "push" | "telegram";
  status: "sent" | "failed" | "skipped";
  reason: string | null;
  category: string | null;
};

/** Рядок журналу. Без id сповіщення прив'язати запис нема до чого — пропускаємо. */
function noteAttempt(
  attempts: DeliveryAttempt[],
  row: InsertedRow,
  channel: DeliveryAttempt["channel"],
  status: DeliveryAttempt["status"],
  reason: string | null,
  category?: string
) {
  if (!row.id) return;
  attempts.push({
    notification_id: row.id,
    user_id: row.user_id,
    channel,
    status,
    reason,
    category: category ?? null,
  });
}

/**
 * Журнал не має права зашкодити доставці: якщо таблиці ще немає або запис не
 * вдався — мовчки йдемо далі. Сповіщення важливіше за свій слід.
 */
async function recordDeliveryAttempts(adminClient: AdminClient, attempts: DeliveryAttempt[]) {
  if (attempts.length === 0) return;
  try {
    await adminClient.schema("tosho").from("notification_deliveries").insert(attempts);
  } catch {
    // навмисно тихо
  }
}

function isDuplicateNotificationError(error: { message?: string; code?: string } | null | undefined) {
  if (!error) return false;
  return error.code === "23505" || /duplicate key/i.test(error.message ?? "");
}

async function insertNotificationRows(
  adminClient: AdminClient,
  rows: NotificationInsertRow[],
  options?: DeliverNotificationsOptions
) {
  // .select(...) — щоб було чим прив'язати запис журналу доставки до сповіщення.
  // Зіставляємо за (user_id, href), а НЕ за порядком: порядок RETURNING ніде не
  // обіцяний, а переплутаний id перетворив би журнал зі свідка на брехуна.
  if (!options?.dedupeByHref) {
    const { data, error } = await adminClient
      .from("notifications")
      .insert(rows.map(toDbRow))
      .select("id,user_id,href");
    if (error) throw new Error(error.message);

    const idsByKey = new Map<string, string[]>();
    for (const returned of (data ?? []) as Array<{ id: string; user_id: string; href: string | null }>) {
      const key = `${returned.user_id}::${returned.href ?? ""}`;
      const queue = idsByKey.get(key) ?? [];
      queue.push(returned.id);
      idsByKey.set(key, queue);
    }

    return rows.map((row) => ({ ...row, id: idsByKey.get(`${row.user_id}::${row.href ?? ""}`)?.shift() ?? null }));
  }

  const insertedRows: InsertedRow[] = [];
  for (const row of rows) {
    const { data, error } = await adminClient.from("notifications").insert([toDbRow(row)]).select("id");
    if (error) {
      if (isDuplicateNotificationError(error)) continue;
      throw new Error(error.message);
    }
    insertedRows.push({ ...row, id: ((data ?? []) as Array<{ id: string }>)[0]?.id ?? null });
  }
  return insertedRows;
}

async function loadUserSettings(adminClient: AdminClient, userIds: string[]) {
  const map = new Map<string, UserSettingsRow>();
  const { data, error } = await adminClient
    .schema("tosho")
    .from("user_notification_settings")
    .select("user_id,telegram_chat_id,telegram_enabled,channel_prefs")
    .in("user_id", userIds);
  if (error || !data) return map;
  for (const row of (data as UserSettingsRow[])) {
    map.set(row.user_id, row);
  }
  return map;
}

async function deliverPush(
  adminClient: AdminClient,
  insertedRows: InsertedRow[],
  settings: Map<string, UserSettingsRow>,
  attempts: DeliveryAttempt[],
  category?: string
) {
  const vapidPublicKey = process.env.WEB_PUSH_VAPID_PUBLIC_KEY;
  const vapidPrivateKey = process.env.WEB_PUSH_VAPID_PRIVATE_KEY;
  const vapidSubject = process.env.WEB_PUSH_VAPID_SUBJECT || "mailto:hello@tosho.agency";

  if (!vapidPublicKey || !vapidPrivateKey) {
    return { pushDelivered: 0, pushFailed: 0 };
  }

  webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);

  const userIds = Array.from(new Set(insertedRows.map((row) => row.user_id)));
  const { data: subscriptions, error: subscriptionsError } = await adminClient
    .from("push_subscriptions")
    .select("endpoint,user_id,p256dh,auth,origin,scope,disabled_at")
    .in("user_id", userIds)
    .is("disabled_at", null);

  if (subscriptionsError) {
    return { pushDelivered: 0, pushFailed: 0 };
  }

  const subscriptionsByUserId = new Map<string, PushSubscriptionRow[]>();
  for (const row of ((subscriptions ?? []) as PushSubscriptionRow[])) {
    const list = subscriptionsByUserId.get(row.user_id) ?? [];
    list.push(row);
    subscriptionsByUserId.set(row.user_id, list);
  }

  let pushDelivered = 0;
  let pushFailed = 0;

  for (const row of insertedRows) {
    // Гейтинг за налаштуваннями користувача (дефолт — увімкнено).
    if (!isChannelEnabled(settings.get(row.user_id)?.channel_prefs, category, "push")) {
      noteAttempt(attempts, row, "push", "skipped", "channel_off", category);
      continue;
    }

    const userSubscriptions = subscriptionsByUserId.get(row.user_id) ?? [];
    const dedupedSubscriptions = Array.from(
      new Map(
        userSubscriptions.map((subscription) => [
          `${subscription.user_id}::${subscription.origin ?? ""}::${subscription.scope ?? ""}::${subscription.p256dh}::${subscription.auth}`,
          subscription,
        ])
      ).values()
    );
    if (dedupedSubscriptions.length === 0) {
      noteAttempt(attempts, row, "push", "skipped", "no_subscription", category);
      continue;
    }

    let sentToDevice = 0;
    let lastFailureReason: string | null = null;

    for (const subscription of dedupedSubscriptions) {
      try {
        await webpush.sendNotification(
          {
            endpoint: subscription.endpoint,
            keys: {
              p256dh: subscription.p256dh,
              auth: subscription.auth,
            },
          },
          JSON.stringify({
            title: row.title,
            body: row.body ?? "",
            href: row.href ?? "/notifications",
            tag: row.href ?? `notification:${row.user_id}`,
          })
        );
        pushDelivered += 1;
        sentToDevice += 1;
      } catch (pushError) {
        pushFailed += 1;
        const statusCode =
          typeof pushError === "object" &&
          pushError !== null &&
          "statusCode" in pushError &&
          typeof (pushError as { statusCode?: unknown }).statusCode === "number"
            ? Number((pushError as { statusCode?: unknown }).statusCode)
            : null;
        lastFailureReason = statusCode ? `http_${statusCode}` : "send_error";
        if (statusCode === 404 || statusCode === 410) {
          await adminClient
            .from("push_subscriptions")
            .update({ disabled_at: new Date().toISOString() })
            .eq("endpoint", subscription.endpoint);
        }
      }
    }

    // Пристроїв може бути кілька: якщо хоч один прийняв — людина побачила.
    if (sentToDevice > 0) {
      const partial = dedupedSubscriptions.length - sentToDevice;
      noteAttempt(attempts, row, "push", "sent", partial > 0 ? `partial_${partial}` : null, category);
    } else {
      noteAttempt(attempts, row, "push", "failed", lastFailureReason, category);
    }
  }

  return { pushDelivered, pushFailed };
}

function buildTelegramUrl(href: string | null) {
  const base = process.env.PUBLIC_APP_URL || "https://tosho.pro";
  if (!href) return `${base}/notifications`;
  try {
    return new URL(href, base).toString();
  } catch {
    return `${base}/notifications`;
  }
}

async function deliverTelegram(
  adminClient: AdminClient,
  insertedRows: InsertedRow[],
  settings: Map<string, UserSettingsRow>,
  attempts: DeliveryAttempt[],
  category?: string
) {
  if (!getTelegramBotToken()) return { telegramDelivered: 0, telegramFailed: 0 };

  let telegramDelivered = 0;
  let telegramFailed = 0;

  for (const row of insertedRows) {
    const setting = settings.get(row.user_id);
    if (!setting || setting.telegram_chat_id == null) {
      // Найчастіша причина «не прийшло в бот» — бота просто не прив'язали.
      noteAttempt(attempts, row, "telegram", "skipped", "not_linked", category);
      continue;
    }
    if (setting.telegram_enabled === false) {
      noteAttempt(attempts, row, "telegram", "skipped", "telegram_off", category);
      continue;
    }
    if (!isChannelEnabled(setting.channel_prefs, category, "telegram")) {
      noteAttempt(attempts, row, "telegram", "skipped", "channel_off", category);
      continue;
    }

    const chatId = setting.telegram_chat_id;
    const keyboard = buildNotificationKeyboard(row, buildTelegramUrl(row.href), buildTelegramUrl);
    const widgetResult = row.telegramWidget
      ? await sendTelegramWidget(chatId, row.telegramWidget, { keyboard })
      : row.telegramPhoto
        ? await sendTelegramPhoto(chatId, { ...row.telegramPhoto, keyboard })
        : null;
    if (widgetResult && !widgetResult.ok && widgetResult.status !== 403 && widgetResult.errorCode !== 403) {
      console.warn("[notifications] widget rejected, sending text", widgetResult.errorCode, widgetResult.description);
    }
    const text = `<b>${escapeTelegramHtml(row.title)}</b>${row.body ? `\n${escapeTelegramHtml(row.body)}` : ""}`;
    const result =
      widgetResult && (widgetResult.ok || widgetResult.status === 403 || widgetResult.errorCode === 403)
        ? widgetResult
        : await sendTelegramMessage(chatId, text, { parseMode: "HTML", replyMarkup: { inline_keyboard: keyboard } });

    if (result.ok) {
      telegramDelivered += 1;
      noteAttempt(attempts, row, "telegram", "sent", null, category);
      continue;
    }
    telegramFailed += 1;
    noteAttempt(attempts, row, "telegram", "failed", `http_${result.status ?? result.errorCode ?? "unknown"}`, category);
    // 403 = бот заблокований користувачем → тиха відв'язка.
    if (result.status === 403 || result.errorCode === 403) {
      await adminClient
        .schema("tosho")
        .from("user_notification_settings")
        .update({ telegram_chat_id: null })
        .eq("user_id", row.user_id);
    }
  }

  return { telegramDelivered, telegramFailed };
}

export async function deliverNotifications(
  adminClient: AdminClient,
  rows: NotificationInsertRow[],
  options?: DeliverNotificationsOptions
): Promise<DeliveryResult> {
  const empty: DeliveryResult = {
    delivered: 0,
    pushDelivered: 0,
    pushFailed: 0,
    telegramDelivered: 0,
    telegramFailed: 0,
  };

  if (rows.length === 0) return empty;

  const insertedRows = await insertNotificationRows(adminClient, rows, options);
  if (insertedRows.length === 0) return empty;

  // Перевірка ДО завантаження налаштувань: у тихому режимі вони не потрібні,
  // а це зайвий запит у базу на кожен батч.
  if (options?.silent) {
    return { ...empty, delivered: insertedRows.length };
  }

  const userIds = Array.from(new Set(insertedRows.map((row) => row.user_id)));
  const settings = await loadUserSettings(adminClient, userIds);

  const attempts: DeliveryAttempt[] = [];
  const push = await deliverPush(adminClient, insertedRows, settings, attempts, options?.category);
  const telegram = await deliverTelegram(adminClient, insertedRows, settings, attempts, options?.category);
  await recordDeliveryAttempts(adminClient, attempts);

  return {
    delivered: insertedRows.length,
    pushDelivered: push.pushDelivered,
    pushFailed: push.pushFailed,
    telegramDelivered: telegram.telegramDelivered,
    telegramFailed: telegram.telegramFailed,
  };
}
