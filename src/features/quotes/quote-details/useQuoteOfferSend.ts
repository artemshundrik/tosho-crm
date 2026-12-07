import { useCallback, useMemo, useState } from "react";
import { toast } from "sonner";

import { buildCommercialDocument } from "@/features/quotes/commercial-document/build";
import {
  approvalFilesForQuote,
  approvalOfferFromDocument,
  copyApprovalLink,
  createCustomerApprovalLink,
} from "@/lib/customerApprovalLink";
import { supabase } from "@/lib/supabaseClient";

import { logQuoteActivity } from "./queries";
import {
  assertOfferReady,
  renderCommercialDocumentHtml,
  type CommercialDocument,
} from "@/features/quotes/commercial-document/document";
import { resolveOfferSeller } from "@/features/quotes/quoteSeller";
import type { QuoteSellerState } from "./useQuoteSeller";
import {
  downloadCommercialPdf,
  downloadCommercialWorkbook,
  printCommercialHtml,
} from "@/features/quotes/commercial-document/outputs";

/**
 * «Надіслати пропозицію» з картки прорахунку (REQ-296#p2, #p3).
 *
 * ВІКНО ВІДКРИВАЄТЬСЯ ОДРАЗУ, А НЕ ПІСЛЯ ЗБИРАННЯ. Документ збирається 6–10
 * секунд (заміряно на дошці), і весь цей час єдиною відповіддю на клік була б
 * сіра кнопка. Саме на цьому роками горіло «Прев'ю» в наборах: люди тиснули
 * вдруге й приписували успіх другому кліку. Тому спершу вікно, потім вміст; а
 * швидкі дії зі стрілочки показують тост зі станом, бо вікна в них немає.
 *
 * ПОМИЛКА ЛИШАЄТЬСЯ У ВІКНІ. Гейт націнки (REQ-149) відмовляє зібрати документ
 * цілком законно — і його текст пояснює, що робити. Тост із цим текстом зникає
 * за кілька секунд разом із поясненням, тож повідомлення живе там, де людина
 * дивиться.
 */

export type OfferFormat = "pdf" | "xlsx" | "print";
/** «Посилання» — онлайн-погодження tosho.pro/a/…: не файл, тож у швидкі дії не йде. */
export type OfferSendMode = OfferFormat | "link";

export type QuoteOfferSource = {
  id: string;
  sent_at?: string | null;
  assigned_to?: string | null;
  number?: string | null;
  status?: string | null;
  created_at?: string | null;
  total?: number | null;
  customer_name?: string | null;
};

/**
 * Дефолт терміну — КІНЕЦЬ ПОТОЧНОГО МІСЯЦЯ (власник, 21.09.2026), а не «плюс
 * два тижні». Ціни живуть календарем постачальників, і «до 30 вересня» замовник
 * читає без арифметики. Поле у формі лишається: конкретну дату можна змінити.
 */
const endOfMonthIso = () => {
  const now = new Date();
  const last = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${last.getFullYear()}-${pad(last.getMonth() + 1)}-${pad(last.getDate())}`;
};

const formatValidUntil = (iso: string) => {
  if (!iso) return "";
  const date = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("uk-UA", { day: "numeric", month: "long", year: "numeric" });
};

export function useQuoteOfferSend(params: {
  teamId: string;
  quote: QuoteOfferSource | null;
  managerName?: string | null;
  /** Юр. особа-продавець — без неї документ не віддається (власник, 07.12.2026). */
  seller?: QuoteSellerState;
}) {
  const { teamId, quote, managerName, seller } = params;

  const [open, setOpen] = useState(false);
  const [building, setBuilding] = useState(false);
  const [doc, setDoc] = useState<CommercialDocument | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [format, setFormat] = useState<OfferSendMode>("pdf");
  const [approvalUrl, setApprovalUrl] = useState<string | null>(null);
  const [creatingLink, setCreatingLink] = useState(false);
  const [validUntil, setValidUntil] = useState(() => endOfMonthIso());
  const [includeVisualizations, setIncludeVisualizations] = useState(true);
  const [markSent, setMarkSent] = useState(true);
  /**
   * Дату тримаємо локально ПОВЕРХ прорахунку: сторінка перечитує картку не
   * одразу, а менеджер має побачити відповідь на свою дію негайно.
   */
  const [sentAtLocal, setSentAtLocal] = useState<string | null>(null);
  /**
   * Контакти менеджера в документі (власник, 21.09.2026). Тягнемо окремо: у
   * картці є саме ім'я.
   *
   * ДВА РІЗНІ ДЖЕРЕЛА, і це не примха. Телефон лежить у профілі співробітника
   * (`team_member_profiles.phone`), а пошта — у `memberships_view.email`, тобто
   * там же, звідки застосунок читає склад команди. Шукати пошту в профілі
   * марно: її там немає, і саме через це я спершу оголосив, що пошти немає
   * взагалі. Немає її в ОДНІЙ таблиці.
   */
  const [managerPhone, setManagerPhone] = useState<string | null>(null);
  const [managerEmail, setManagerEmail] = useState<string | null>(null);

  const build = useCallback(async () => {
    if (!quote) return null;
    if (quote.assigned_to) {
      const [profile, membership] = await Promise.all([
        supabase
          .schema("tosho")
          .from("team_member_profiles")
          .select("phone")
          .eq("user_id", quote.assigned_to)
          .maybeSingle(),
        supabase
          .schema("tosho")
          .from("memberships_view")
          .select("email")
          .eq("user_id", quote.assigned_to)
          .maybeSingle(),
      ]);
      setManagerPhone(((profile.data as { phone?: string | null } | null)?.phone ?? "").trim() || null);
      setManagerEmail(((membership.data as { email?: string | null } | null)?.email ?? "").trim() || null);
    }
    return buildCommercialDocument({
      teamId,
      quotes: [
        {
          id: quote.id,
          number: quote.number,
          status: quote.status,
          createdAt: quote.created_at,
          total: quote.total,
        },
      ],
      title: "Комерційна пропозиція",
      customerName: quote.customer_name,
      createdAt: quote.created_at ?? null,
    });
  }, [quote, teamId]);

  /**
   * Продавець — з живого стану картки, а не з бази на момент збирання: вибір у
   * вікні має одразу стати рядком у прев'ю й відімкнути кнопку.
   */
  const liveSeller = useMemo(() => {
    if (!seller || !quote) return null;
    return resolveOfferSeller({
      quotes: [{ id: quote.id, number: quote.number }],
      sellerIds: seller.available ? new Map([[quote.id, seller.sellerId]]) : null,
      options: seller.options,
    });
  }, [quote, seller]);
  const sellerPatch = useMemo(
    () => (liveSeller ? { seller: liveSeller.seller ?? undefined, sellerIssue: liveSeller.issue } : {}),
    [liveSeller]
  );

  /**
   * Налаштування форми накладаються НА ГОТОВИЙ документ, а не викликають
   * перезбирання: зняти галочку з візуалізацій і чекати ще вісім секунд —
   * покарання за цікавість.
   */
  const decorated = useMemo(() => {
    if (!doc) return null;
    return {
      ...doc,
      validUntil: formatValidUntil(validUntil) || undefined,
      manager: managerName
        ? { name: managerName, phone: managerPhone ?? undefined, email: managerEmail ?? undefined }
        : undefined,
      sections: includeVisualizations
        ? doc.sections
        : doc.sections.map((section) => ({ ...section, visualizations: [] })),
      ...sellerPatch,
    } satisfies CommercialDocument;
  }, [doc, includeVisualizations, managerEmail, managerName, managerPhone, sellerPatch, validUntil]);

  const previewHtml = useMemo(
    () => (decorated ? renderCommercialDocumentHtml(decorated) : ""),
    [decorated]
  );

  /** Позиції без фото — те, що менеджер має побачити ДО надсилання. */
  const itemsWithoutPhoto = useMemo(() => {
    if (!doc) return [] as number[];
    return doc.sections.flatMap((section) =>
      section.items.filter((item) => !item.imageUrl).map((item) => item.position)
    );
  }, [doc]);

  const visualizationCount = useMemo(
    () => doc?.sections.reduce((sum, section) => sum + section.visualizations.length, 0) ?? 0,
    [doc]
  );

  const openDialog = useCallback(() => {
    setDoc(null);
    setError(null);
    setApprovalUrl(null);
    setOpen(true);
    setBuilding(true);
    void build()
      .then((next) => {
        if (!next) {
          setError("Немає даних для документа.");
          return;
        }
        setDoc(next);
      })
      .catch((cause: unknown) => {
        setError(cause instanceof Error ? cause.message : "Не вдалося зібрати документ.");
      })
      .finally(() => setBuilding(false));
  }, [build]);

  const emit = useCallback(async (target: CommercialDocument, kind: OfferFormat) => {
    if (kind === "xlsx") {
      await downloadCommercialWorkbook(target);
      toast.success("Файл для Excel збережено");
      return;
    }
    if (kind === "pdf") {
      await downloadCommercialPdf(target);
      toast.success("PDF збережено");
      return;
    }
    assertOfferReady(target);
    printCommercialHtml(renderCommercialDocumentHtml(target));
  }, []);

  /**
   * Слід надсилання (REQ-296#p7): дата в `quotes.sent_at` і рядок у стрічці.
   *
   * ДО 21.09.2026 ЦЬОГО НЕ БУЛО НІДЕ: `sent_at` стояв порожнім у всіх 322
   * прорахунках, а статус `sent` не вжили жодного разу. На питання «а що я йому
   * відправляв минулого тижня» відповісти було нічим.
   *
   * СТАТУС НЕ ЧІПАЄМО. Конвеєр іде через «На погодженні», і додавати на дошку
   * колонку заради факту надсилання не треба: це подія, а не етап.
   */
  const rememberSent = useCallback(
    async (kind: OfferFormat) => {
      if (!quote) return;
      const stamp = new Date().toISOString();
      const { error } = await supabase
        .schema("tosho")
        .from("quotes")
        .update({ sent_at: stamp } as never)
        .eq("id", quote.id);
      if (error) {
        toast.error("Файл збережено, але позначку не записано", { description: error.message });
        return;
      }
      setSentAtLocal(stamp);
      void logQuoteActivity(
        {
          teamId,
          action: "надіслав пропозицію",
          entityType: "quotes",
          entityId: quote.id,
          title: `Пропозиція ${kind === "xlsx" ? "в Excel" : kind === "pdf" ? "у PDF" : "на друк"}`,
          href: `/orders/estimates/${quote.id}`,
          metadata: { source: "quote_offer_send", format: kind },
        },
        "Не вдалося записати подію"
      );
    },
    [quote, teamId]
  );

  /**
   * Онлайн-погодження: вікно НЕ закривається, бо посилання треба побачити й
   * скопіювати. Дату надсилання ставимо самі; подію в стрічку пише сервер.
   */
  const createLink = useCallback(async () => {
    if (!decorated || !quote) return;
    setCreatingLink(true);
    try {
      const { files, designTaskId } = includeVisualizations
        ? await approvalFilesForQuote(quote.id, decorated)
        : { files: [], designTaskId: undefined };
      const offer = approvalOfferFromDocument(decorated);
      const result = await createCustomerApprovalLink({
        quoteId: quote.id,
        designTaskId,
        title: offer.items.length === 1 ? offer.items[0].name : decorated.title,
        customerName: decorated.customerName || undefined,
        files,
        offer,
      });
      if (!result.ok) {
        toast.error("Посилання не створено", { description: result.error });
        return;
      }
      setApprovalUrl(result.url);
      const copied = await copyApprovalLink(result.url);
      toast.success(copied ? "Посилання скопійовано" : "Посилання створено", {
        description: result.quoteStatusChanged ? "Прорахунок перейшов у «На погодженні»." : undefined,
      });
      if (markSent) {
        const stamp = new Date().toISOString();
        const { error: sentError } = await supabase
          .schema("tosho")
          .from("quotes")
          .update({ sent_at: stamp } as never)
          .eq("id", quote.id);
        if (!sentError) setSentAtLocal(stamp);
      }
    } finally {
      setCreatingLink(false);
    }
  }, [decorated, includeVisualizations, markSent, quote]);

  const submit = useCallback(() => {
    if (!decorated) return;
    if (decorated.sellerIssue) {
      toast.error(decorated.sellerIssue);
      return;
    }
    if (format === "link") {
      if (approvalUrl) setOpen(false);
      else void createLink();
      return;
    }
    void emit(decorated, format)
      .then(() => {
        if (markSent) return rememberSent(format);
      })
      .catch((cause: unknown) => {
        toast.error("Не вдалося зберегти документ", {
          description: cause instanceof Error ? cause.message : undefined,
        });
      });
    setOpen(false);
  }, [approvalUrl, createLink, decorated, emit, format, markSent, rememberSent]);

  /** Швидка дія зі стрілочки: без вікна, але зі станом у тості. */
  const runQuick = useCallback(
    async (kind: OfferFormat) => {
      // Без продавця швидкий шлях веде у вікно: там поле, яке треба заповнити.
      if (liveSeller?.issue) {
        toast.error(liveSeller.issue);
        openDialog();
        return;
      }
      const progress = toast.loading("Збираємо документ…");
      try {
        const next = await build();
        if (!next) {
          toast.error("Немає даних для документа", { id: progress });
          return;
        }
        toast.dismiss(progress);
        await emit(
          {
            ...next,
            validUntil: formatValidUntil(validUntil) || undefined,
            manager: managerName
              ? { name: managerName, phone: managerPhone ?? undefined, email: managerEmail ?? undefined }
              : undefined,
            ...sellerPatch,
          },
          kind
        );
      } catch (cause: unknown) {
        toast.error("Не вдалося зібрати документ", {
          id: progress,
          description: cause instanceof Error ? cause.message : undefined,
        });
      }
    },
    [build, emit, liveSeller, managerEmail, managerName, managerPhone, openDialog, sellerPatch, validUntil]
  );

  return {
    open,
    setOpen,
    openDialog,
    building,
    error,
    doc: decorated,
    previewHtml,
    format,
    setFormat,
    approvalUrl,
    creatingLink,
    validUntil,
    setValidUntil,
    includeVisualizations,
    setIncludeVisualizations,
    markSent,
    setMarkSent,
    sentAt: sentAtLocal ?? quote?.sent_at ?? null,
    itemsWithoutPhoto,
    visualizationCount,
    submit,
    runQuick,
    sellerIssue: decorated?.sellerIssue ?? liveSeller?.issue ?? null,
  };
}
