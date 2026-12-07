import { AlertTriangle, Download, FileDown, Link2, Loader2, Printer } from "@/components/icons/appIcons";

import { ApprovalLinkPanel } from "@/components/customer-approval/ApprovalLinkPanel";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DateInput } from "@/components/ui/picker-input";
import { SegmentedGroup } from "@/components/ui/segmented-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { executorBadge } from "@/features/orders/orderExecutor";
import { cn } from "@/lib/utils";

import type { OfferSendMode } from "./useQuoteOfferSend";
import type { QuoteSellerState } from "./useQuoteSeller";

/**
 * Коротка форма надсилання пропозиції (REQ-296#p3).
 *
 * ПРЕВ'Ю — САМ ДОКУМЕНТ В IFRAME, а не його переказ розміткою. У наборах прев'ю
 * зібране вручну з React-компонентів, і воно рік розходилось із тим, що
 * друкується. Тут показуємо рівно той HTML, який поїде, зменшеним до ширини
 * колонки: розійтися нема з чим.
 *
 * ВІКНО ВІДКРИВАЄТЬСЯ ПОРОЖНІМ і наповнюється на очах — документ збирається
 * 6–10 секунд (див. `useQuoteOfferSend`).
 */

const FORMATS: Array<{ value: OfferSendMode; label: string; hint: string }> = [
  {
    value: "pdf",
    label: "PDF",
    hint: "Готовий файл — можна одразу переслати замовнику.",
  },
  {
    value: "xlsx",
    label: "Excel",
    hint: "Таблиця з рядком на кожен тираж; числа лишаються числами, їх можна рахувати.",
  },
  { value: "print", label: "Друк", hint: "Одразу на принтер, без файла." },
  {
    value: "link",
    label: "Посилання",
    hint: "Сторінка для замовника: він гляне КП і макети з телефона, обере тираж і натисне «Погоджую» або «Потрібні правки». Рішення прийде вам сповіщенням, статус зміниться сам.",
  },
];

const SUBMIT_LABEL: Record<OfferSendMode, string> = {
  pdf: "Зберегти PDF",
  xlsx: "Завантажити Excel",
  print: "Друкувати",
  link: "Створити посилання",
};

const SUBMIT_ICON: Record<OfferSendMode, typeof FileDown> = {
  pdf: FileDown,
  xlsx: Download,
  print: Printer,
  link: Link2,
};

export function QuoteOfferSendDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  quoteNumber: string;
  customerName: string;
  building: boolean;
  error: string | null;
  previewHtml: string;
  format: OfferSendMode;
  onFormatChange: (format: OfferSendMode) => void;
  /** Створене посилання на погодження — показується замість кнопки «Створити». */
  approvalUrl?: string | null;
  creatingLink?: boolean;
  validUntil: string;
  onValidUntilChange: (value: string) => void;
  includeVisualizations: boolean;
  onIncludeVisualizationsChange: (value: boolean) => void;
  visualizationCount: number;
  itemsWithoutPhoto: number[];
  markSent: boolean;
  onMarkSentChange: (value: boolean) => void;
  onSubmit: () => void;
  seller?: QuoteSellerState;
  /** Чому документ не можна віддати (продавця не обрано) — кнопка стоїть, поки є. */
  sellerIssue?: string | null;
}) {
  const activeFormat = FORMATS.find((item) => item.value === props.format) ?? FORMATS[0];
  const SubmitIcon = SUBMIT_ICON[props.format];
  const ready = !props.building && !props.error && Boolean(props.previewHtml);
  const seller = props.seller?.available ? props.seller : null;
  const linkDone = props.format === "link" && Boolean(props.approvalUrl);
  const markSentField = (
    <label className="flex cursor-pointer items-start gap-2.5 text-sm md:items-center">
      <Checkbox
        checked={props.markSent}
        onCheckedChange={(value) => props.onMarkSentChange(value === true)}
        className="max-md:mt-0.5"
      />
      <span>
        Позначити як надіслану{" "}
        <span className="text-muted-foreground">— дата й формат підуть у стрічку</span>
      </span>
    </label>
  );

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent
        dismissible
        /* Фіксована висота, а не «по вмісту»: прев'ю — головне у вікні, і воно
           мусить мати місце. За вмістом вікно виходило на третину екрана, а
           документ було видно до другої позиції. */
        className="flex h-[min(860px,90vh)] w-[min(1080px,calc(100vw-32px))] max-w-[1080px] flex-col gap-0 overflow-hidden p-0 sm:p-0"
      >
        <DialogHeader className="shrink-0 border-b border-line-subtle px-6 py-5 pr-14">
          <DialogTitle>Надіслати пропозицію</DialogTitle>
          <DialogDescription>
            {props.quoteNumber} · {props.customerName}
          </DialogDescription>
        </DialogHeader>

        {/* Телефон: прев'ю ховаємо (масштабований A4 на 390 px не читається й
            налазив на поля), а налаштування гортаються. */}
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto md:flex-row md:overflow-hidden">
          <div className="flex flex-col gap-3 p-5 empty:hidden max-md:pb-0 md:min-h-0 md:flex-1 md:border-r md:border-line-subtle">
            {props.building ? (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                Збираємо документ…
              </div>
            ) : null}
            {props.error ? (
              <div className="flex items-start gap-2 rounded-lg border border-danger-soft-border bg-danger-soft px-4 py-3 text-sm text-danger-foreground">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{props.error}</span>
              </div>
            ) : null}
            {ready ? (
              /* 794 px — ширина сторінки A4 у документі; масштабуємо її під
                 колонку, щоб прев'ю лишалось тим самим документом, а не його
                 вузькою версією. */
              <div className="hidden min-h-[320px] flex-1 overflow-hidden rounded-xl border border-line bg-tint-subtle md:block">
                <div className="h-full w-full origin-top-left scale-[0.72]" style={{ width: "139%", height: "139%" }}>
                  <iframe
                    title="Прев'ю пропозиції"
                    srcDoc={props.previewHtml}
                    sandbox=""
                    className="h-full w-full border-0 bg-white"
                  />
                </div>
              </div>
            ) : null}
          </div>

          <div className="flex w-full shrink-0 flex-col gap-5 p-5 md:w-[320px] md:overflow-y-auto">
            {props.approvalUrl ? <ApprovalLinkPanel url={props.approvalUrl} /> : null}
            {/* Продавець — ПЕРШИМ і обов'язковим (власник, 07.12.2026): від нього
                залежить ПДВ у цінах, і саме його замовник побачить у шапці. */}
            {seller ? (
              <div className="space-y-2">
                <label
                  htmlFor="offer-seller"
                  className="text-2xs font-medium uppercase tracking-wide text-muted-foreground"
                >
                  Юр. особа-продавець <span className="text-danger-foreground">*</span>
                </label>
                <Select
                  value={seller.sellerId ?? ""}
                  disabled={seller.saving}
                  onValueChange={(value) => void seller.choose(value)}
                >
                  <SelectTrigger
                    id="offer-seller"
                    className={cn(props.sellerIssue && "border-danger-soft-border")}
                    aria-invalid={Boolean(props.sellerIssue)}
                  >
                    <SelectValue placeholder="Оберіть, від кого КП" />
                  </SelectTrigger>
                  <SelectContent>
                    {seller.options.map((option) => (
                      <SelectItem key={option.row.id} value={option.row.id}>
                        {executorBadge(option.executor)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p
                  className={cn(
                    "text-xs leading-relaxed",
                    props.sellerIssue ? "text-danger-foreground" : "text-muted-foreground"
                  )}
                >
                  {props.sellerIssue ?? "Стане рядком «Продавець» у шапці й перейде в замовлення."}
                </p>
              </div>
            ) : null}

            <div className="space-y-2">
              <div className="text-2xs font-medium uppercase tracking-wide text-muted-foreground">
                Формат
              </div>
              <SegmentedGroup className="w-full">
                {FORMATS.map((item) => (
                  <Button
                    key={item.value}
                    variant="segmented"
                    size="xs"
                    aria-pressed={props.format === item.value}
                    onClick={() => props.onFormatChange(item.value)}
                    className={cn("flex-1")}
                  >
                    {item.label}
                  </Button>
                ))}
              </SegmentedGroup>
              <p className="text-xs leading-relaxed text-muted-foreground">{activeFormat.hint}</p>
            </div>

            <div className="space-y-2">
              <label
                htmlFor="offer-valid-until"
                className="text-2xs font-medium uppercase tracking-wide text-muted-foreground"
              >
                Пропозиція дійсна до
              </label>
              <DateInput
                id="offer-valid-until"
                className="h-9"
                value={props.validUntil}
                onChange={(event) => props.onValidUntilChange(event.target.value)}
              />
              <p className="text-xs leading-relaxed text-muted-foreground">
                Стане рядком у шапці документа. Порожнє — рядка не буде.
              </p>
            </div>

            {props.visualizationCount > 0 ? (
              <label className="flex cursor-pointer items-start gap-2.5 text-sm">
                <Checkbox
                  checked={props.includeVisualizations}
                  onCheckedChange={(value) => props.onIncludeVisualizationsChange(value === true)}
                  className="mt-0.5"
                />
                <span>
                  Візуалізації{" "}
                  <span className="text-muted-foreground">— {props.visualizationCount} шт.</span>
                </span>
              </label>
            ) : null}

            <div className="md:hidden">{markSentField}</div>

            {props.itemsWithoutPhoto.length > 0 ? (
              <div className="flex items-start gap-2 rounded-lg border border-warning-soft-border bg-warning-soft px-3 py-2.5 text-xs leading-relaxed text-warning-foreground">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  Без фото{" "}
                  {props.itemsWithoutPhoto.length === 1 ? "позиція" : "позиції"}{" "}
                  {props.itemsWithoutPhoto.join(", ")} — у документі стане плитка з літерами.
                </span>
              </div>
            ) : null}
          </div>
        </div>

        <DialogFooter className="shrink-0 border-t border-line-subtle px-5 py-4 md:items-center sm:justify-between">
          {/* На телефоні підвал робить кожну кнопку (і чекбокс теж) на всю
              ширину, тож галочка живе в колонці налаштувань. */}
          <span className="max-md:hidden">{markSentField}</span>
          <div className="flex items-center gap-2">
          <Button variant="ghost" onClick={() => props.onOpenChange(false)}>
            Скасувати
          </Button>
          {linkDone ? (
            <Button onClick={props.onSubmit}>Готово</Button>
          ) : (
            <Button
              disabled={!ready || Boolean(props.sellerIssue) || props.creatingLink}
              loading={props.creatingLink}
              onClick={props.onSubmit}
            >
              <SubmitIcon className="mr-1.5 h-4 w-4" />
              {SUBMIT_LABEL[props.format]}
            </Button>
          )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
