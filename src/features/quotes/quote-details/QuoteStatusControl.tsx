import { createElement } from "react";
import { AlertTriangle, BellRing, Check, ChevronDown, Clock, Loader2, Pencil, XCircle } from "@/components/icons/appIcons";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { EntityPropButton } from "@/components/app/headers/EntityHeader";
import { STATUS_OPTIONS, formatStatusLabel, statusIcons } from "@/features/quotes/quote-details/config";
import { quoteStatusDotClass } from "@/lib/statusTones";
import { cn } from "@/lib/utils";

/**
 * Статус прорахунку як контрол, а не бейдж поруч із кнопками.
 *
 * Раніше в шапці стояли підряд бейдж статусу, кнопка переходу, «Змінити статус»
 * і «Створити дизайн-задачу»: чотири рівноцінні прямокутники, з яких неможливо
 * було зчитати ні поточний стан, ні головну дію. Тут стан і дія — один елемент:
 * видно, де ти стоїш, а всі переходи лежать під ним.
 *
 * Тригер НІКОЛИ не буває disabled. Причина, чому перехід зараз неможливий, має
 * бути читабельною — вона написана всередині меню, а не схована в сірій кнопці,
 * по якій нічого не стається.
 */

type QuoteStatusControlProps = {
  currentStatus: string;
  busy: boolean;
  /** Людською мовою: чому перехід зараз неможливий. null — усе гаразд. */
  blockReason: string | null;
  nextStatus: string | null;
  nextActionLabel: string;
  onPrimaryAction: () => void;
  onPickStatus: (status: string) => void;
  onOpenStatusDialog: () => void;
  onOpenCancelDialog: () => void;
  /**
   * Що людина може зробити з причиною блокування просто тут.
   *
   * Зараз це лише «Попросити звільнити» при чужому локу: 02.10.2026 проєктний
   * менеджер прийшов у меню статусу поставити «Пораховано», прочитав, що
   * прорахунок редагує керівник, — і не знайшов кнопки, бо вона жила лише в
   * банері вгорі сторінки, давно прокрученому. `pending` — запит уже пішов.
   */
  blockAction?: { label: string; onSelect: () => void; pending?: boolean } | null;
  /**
   * REQ-289: чому не можна саме в цей статус (нульова собівартість) — або null.
   * Окремо від `blockReason`, бо вимикає лише рух уперед: назад і скасувати
   * лишаються, інакше прорахунок застряг би без виходу.
   */
  zeroCostReasonFor?: (status: string) => string | null;
};

export function QuoteStatusControl({
  currentStatus,
  busy,
  blockReason,
  nextStatus,
  nextActionLabel,
  onPrimaryAction,
  onPickStatus,
  onOpenStatusDialog,
  onOpenCancelDialog,
  blockAction = null,
  zeroCostReasonFor,
}: QuoteStatusControlProps) {
  const nextZeroCostReason = !blockReason && nextStatus ? zeroCostReasonFor?.(nextStatus) ?? null : null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {/* Стан — чипом у рядку властивостей (хвиля Б3), а не кольоровою
            кнопкою поруч із діями: синя «Пораховано ▾» читалась як головна дія. */}
        <EntityPropButton aria-label={`Статус: ${formatStatusLabel(currentStatus)}. Змінити`}>
          <span className={cn("h-2 w-2 shrink-0 rounded-full", quoteStatusDotClass[currentStatus] ?? quoteStatusDotClass.new)} />
          <span className="truncate">{formatStatusLabel(currentStatus)}</span>
          {busy ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : (
            <ChevronDown className="h-3 w-3 text-muted-foreground" />
          )}
        </EntityPropButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-[268px]">
        {blockReason ? (
          <>
            {/* Текст стану замість мертвої кнопки: людина бачить, чого саме бракує. */}
            <div className="tone-warning-subtle m-1 flex items-start gap-2 rounded-lg px-2.5 py-2 text-xs leading-relaxed">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              <span>{blockReason}</span>
            </div>
            {blockAction ? (
              <DropdownMenuItem
                disabled={blockAction.pending}
                className="font-medium"
                onSelect={() => blockAction.onSelect()}
              >
                <BellRing className="mr-2 h-4 w-4 text-muted-foreground" />
                <span className="truncate">{blockAction.label}</span>
              </DropdownMenuItem>
            ) : null}
          </>
        ) : nextZeroCostReason ? (
          <div className="tone-warning-subtle m-1 flex items-start gap-2 rounded-lg px-2.5 py-2 text-xs leading-relaxed">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
            <span>{nextZeroCostReason}</span>
          </div>
        ) : nextStatus ? (
          <>
            <DropdownMenuLabel className="text-3xs uppercase tracking-caps text-muted-foreground">
              Наступний крок
            </DropdownMenuLabel>
            <DropdownMenuItem
              className="tone-success-subtle font-semibold focus:tone-success-subtle"
              onSelect={(event) => {
                event.preventDefault();
                onPrimaryAction();
              }}
            >
              {createElement(statusIcons[nextStatus] ?? Clock, { className: "mr-2 h-4 w-4" })}
              <span className="truncate">{nextActionLabel}</span>
            </DropdownMenuItem>
          </>
        ) : null}
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-3xs uppercase tracking-caps text-muted-foreground">
          Змінити статус
        </DropdownMenuLabel>
        {STATUS_OPTIONS.filter((option) => option !== "cancelled").map((option) => {
          const isCurrent = option === currentStatus;
          return (
            <DropdownMenuItem
              key={`status-${option}`}
              disabled={Boolean(blockReason) || isCurrent || Boolean(!isCurrent && zeroCostReasonFor?.(option))}
              onSelect={(event) => {
                event.preventDefault();
                onPickStatus(option);
              }}
            >
              {createElement(statusIcons[option] ?? Clock, { className: "mr-2 h-4 w-4 text-muted-foreground" })}
              <span className="truncate">{formatStatusLabel(option)}</span>
              {isCurrent ? <Check className="ml-auto h-3.5 w-3.5 text-muted-foreground" /> : null}
            </DropdownMenuItem>
          );
        })}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          disabled={Boolean(blockReason)}
          onSelect={(event) => {
            event.preventDefault();
            onOpenStatusDialog();
          }}
        >
          <Pencil className="mr-2 h-4 w-4 text-muted-foreground" />
          Змінити з приміткою…
        </DropdownMenuItem>
        <DropdownMenuItem
          disabled={Boolean(blockReason) || currentStatus === "cancelled"}
          className="text-destructive focus:text-destructive"
          onSelect={(event) => {
            event.preventDefault();
            onOpenCancelDialog();
          }}
        >
          <XCircle className="mr-2 h-4 w-4" />
          Скасувати прорахунок…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
