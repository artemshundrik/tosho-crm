import * as React from "react";
import { format, parse, isValid } from "date-fns";
import { CalendarDays, Clock } from "@/components/icons/appIcons";

import { cn } from "@/lib/utils";
import { Input, type InputControlSize } from "@/components/ui/input";
import {
  DateTimePanel,
  panelWidthClass,
  shouldCloseAfter,
  type DatePanelKind,
  type DatePreset,
  type PanelChangeReason,
} from "@/components/ui/date-time-panel";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

/**
 * Поля дати, часу й дати-часу з єдиною панеллю.
 *
 * ЧОМУ ВЗАГАЛІ ОКРЕМИЙ КОМПОНЕНТ: у `src/index.css` глобально сховано
 * `::-webkit-calendar-picker-indicator` — інакше системна іконка ламала висоту
 * контролів. Побічний ефект: зникає єдина точка, якою відкривався пікер.
 *
 * ЧОМУ ПОЛЕ НАТИВНЕ, А КАЛЕНДАР СВІЙ: у CRM жили два несумісні патерни — наш
 * Popover зі швидкими діями і голий нативний інпут. Вони не конкуренти: перший
 * виграє там, де думають відносно («нагадай через тиждень»), другий — там, де
 * знають точну дату («народився 15.03.1988»). Тому злиті: поле лишається
 * нативним (набір із клавіатури, системне колесо на мобільному), а іконка
 * відкриває наш календар.
 */

type PickerKind = "date" | "time" | "datetime-local";

type PickerInputProps = Omit<React.ComponentProps<"input">, "type"> & {
  controlSize?: InputControlSize;
};


/**
 * Геометрія й вміст панелі — у `date-time-panel.tsx`, спільному для всіх
 * поповерів дати: полів, чіпів у шапках і вкладки «Дедлайни».
 */

/**
 * Захист від обрізання краєм вікна — усі чотири боки.
 *
 * `collisionPadding` тримає зазор від краю: без нього Radix ставить панель
 * впритул і тінь зрізається. `sticky="always"` не дає їй відірватись від поля
 * при прокрутці, `hideWhenDetached` ховає її, якщо поле виїхало зі
 * скрол-контейнера (у Фінансах панелі мають власний `overflow-y`).
 *
 * По висоті працює база `PopoverContent`: `max-h` від
 * `--radix-popover-content-available-height` плюс `overflow-y-auto` — на низькому
 * екрані панель стискається і скролиться всередині. Порталювання лишаємо
 * ввімкненим (дефолт): без нього будь-який предок з `overflow: hidden` обріже
 * панель незалежно від колізій.
 */
const COLLISION_PROPS = {
  sideOffset: 6,
  collisionPadding: 12,
  sticky: "always",
  hideWhenDetached: true,
} as const;

/**
 * Записати значення так, щоб React побачив звичайний onChange.
 *
 * Календар живе поза інпутом, а всі виклики вже написані під
 * `onChange={(e) => setX(e.target.value)}`. Ставимо значення нативним сеттером і
 * кидаємо `input` — React ловить його штатно. Просте `node.value = …` він НЕ
 * помітить: тримає власний кеш попереднього значення на DOM-вузлі.
 */
function commitNativeValue(node: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
  if (setter) setter.call(node, value);
  else node.value = value;
  node.dispatchEvent(new Event("input", { bubbles: true }));
}

/**
 * Записати вузол у передане посилання. Окремою функцією поза хуком, як
 * `mergeRefs` у tabs.tsx: той самий запис усередині хука компілятор React
 * рахує мутацією аргументу (react-hooks/immutability, REQ-90).
 */
function assignRef(ref: React.ForwardedRef<HTMLInputElement>, node: HTMLInputElement | null) {
  if (typeof ref === "function") ref(node);
  else if (ref) ref.current = node;
}

function useForwardedInputRef(forwardedRef: React.ForwardedRef<HTMLInputElement>) {
  const innerRef = React.useRef<HTMLInputElement | null>(null);
  const setRefs = React.useCallback(
    (node: HTMLInputElement | null) => {
      innerRef.current = node;
      assignRef(forwardedRef, node);
    },
    [forwardedRef]
  );
  return { innerRef, setRefs };
}

/**
 * Свій підпис порожнього поля замість браузерного.
 *
 * На `<input type=date|time|datetime-local>` НЕ МОЖНА поставити placeholder:
 * підказку формату малює сам браузер за локаллю ОС. Тому вона в кожного своя й
 * латиницею. Поки значення порожнє і поле не у фокусі — гасимо текст інпута
 * (`text-transparent`) і кладемо поверх власний підпис.
 *
 * Умова «не у фокусі» обовʼязкова: під час набору невалідна часткова дата дає
 * порожнє value, і без неї підпис вилазив би поверх того, що друкують.
 */
const PLACEHOLDER_TEXT: Record<PickerKind, string> = {
  date: "дд.мм.рррр",
  time: "гг:хв",
  "datetime-local": "дд.мм.рррр, гг:хв",
};

/** Відступ підпису мусить збігатися з падінгом інпута — він залежить від розміру. */
const PLACEHOLDER_POSITION: Record<InputControlSize, string> = {
  sm: "left-2.5 text-xs",
  md: "left-3 text-sm",
  lg: "left-3 text-sm",
};

function useEmptyPlaceholder(params: {
  kind: PickerKind;
  value: React.ComponentProps<"input">["value"];
  placeholder?: string;
  controlSize: InputControlSize;
  onFocus?: React.FocusEventHandler<HTMLInputElement>;
  onBlur?: React.FocusEventHandler<HTMLInputElement>;
}) {
  const [focused, setFocused] = React.useState(false);
  const isEmpty = !(typeof params.value === "string" ? params.value : "");

  return {
    visible: isEmpty && !focused,
    text: params.placeholder ?? PLACEHOLDER_TEXT[params.kind],
    className: PLACEHOLDER_POSITION[params.controlSize],
    handlers: {
      onFocus: (event: React.FocusEvent<HTMLInputElement>) => {
        setFocused(true);
        params.onFocus?.(event);
      },
      onBlur: (event: React.FocusEvent<HTMLInputElement>) => {
        setFocused(false);
        params.onBlur?.(event);
      },
    },
  };
}

const ICON_BUTTON_CLASS = cn(
  // inset-y-0 + flex замість -translate-y-1/2: проєкт на Tailwind v4, де
  // центрування живе у властивості translate і v3-рецепти з нею конфліктують.
  // Без власного радіуса: кнопка прозора, кут дає саме поле (rounded-lg).
  // Ширина w-8 — квадрат у полі 32px (REQ-271#p3).
  "absolute inset-y-0 right-0 flex w-8 items-center justify-center text-muted-foreground",
  "transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/20",
  "disabled:pointer-events-none disabled:opacity-50"
);

function EmptyHint({ hint }: { hint: ReturnType<typeof useEmptyPlaceholder> }) {
  if (!hint.visible) return null;
  return (
    <span
      aria-hidden
      className={cn("pointer-events-none absolute inset-y-0 flex items-center text-muted-foreground", hint.className)}
    >
      {hint.text}
    </span>
  );
}


type PanelBehaviourProps = {
  /**
   * Режим чернетки: панель не закривається на вибір, а чекає «Зберегти».
   *
   * Правило одне: підтвердження потрібне ЛИШЕ там, де клік сам пише в базу.
   * Якщо поруч є спільне «Зберегти» (форма) або окрема кнопка запису — панель
   * закривається одразу, інакше на екрані два «Зберегти» й незрозуміло, котре
   * справжнє.
   */
  draft?: boolean;
  onDraftCommit?: () => void | Promise<void>;
  /** Запит у дорозі: панель не приймає кліків, кнопка показує спінер. */
  saving?: boolean;
  timePresets?: string[];
  /** Вид панелі: швидкі варіанти й чи можна обрати минуле. */
  kind?: DatePanelKind;
  /** Свої швидкі варіанти замість типових для виду. */
  presets?: DatePreset[];
  /** Підпис шапки панелі, коли нічого не обрано. */
  emptyLabel?: string;
  /** Додаткові поля в панелі під часом (текст нагадування тощо). */
  extra?: React.ReactNode;
  /** Чи можна очистити значення з панелі. */
  clearable?: boolean;
};

function usePanelOpen(openProp?: boolean, onOpenChange?: (next: boolean) => void) {
  const [openState, setOpenState] = React.useState(false);
  const open = openProp ?? openState;
  const setOpen = React.useCallback(
    (next: boolean) => {
      setOpenState(next);
      onOpenChange?.(next);
    },
    [onOpenChange]
  );
  return [open, setOpen] as const;
}

/** Поле дати: набір із клавіатури + наш календар зі швидкими діями. */
const DateInput = React.forwardRef<HTMLInputElement, PickerInputProps & PanelBehaviourProps>(
  (
    { className, disabled, draft = false, onDraftCommit, saving = false, timePresets, kind = "date", presets, emptyLabel, extra, clearable = true, controlSize = "lg", placeholder, ...props },
    forwardedRef
  ) => {
    const { innerRef, setRefs } = useForwardedInputRef(forwardedRef);
    const [open, setOpen] = React.useState(false);
    const hint = useEmptyPlaceholder({ kind: "date", value: props.value, placeholder, controlSize, onFocus: props.onFocus, onBlur: props.onBlur });

    const rawValue = typeof props.value === "string" ? props.value : "";
    const selected = React.useMemo(() => {
      if (!rawValue) return null;
      const parsed = parse(rawValue, "yyyy-MM-dd", new Date());
      return isValid(parsed) ? parsed : null;
    }, [rawValue]);

    const change = React.useCallback(
      (date: Date | null, reason: PanelChangeReason) => {
        const node = innerRef.current;
        if (node) commitNativeValue(node, date ? format(date, "yyyy-MM-dd") : "");
        if (shouldCloseAfter(reason, false, draft)) setOpen(false);
      },
      [innerRef, draft]
    );

    return (
      <div className="relative">
        <Input
          {...props}
          {...hint.handlers}
          type="date"
          controlSize={controlSize}
          disabled={disabled}
          ref={setRefs}
          className={cn("pr-9", hint.visible && "text-transparent", className)}
        />
        <EmptyHint hint={hint} />
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button type="button" tabIndex={-1} aria-label="Відкрити календар" disabled={disabled} className={ICON_BUTTON_CLASS}>
              <CalendarDays className="h-4 w-4" aria-hidden />
            </button>
          </PopoverTrigger>
          <PopoverContent align="end" className={panelWidthClass(kind, false)} {...COLLISION_PROPS}>
            <DateTimePanel
              kind={kind}
              value={selected}
              withTime={false}
              onChange={change}
              presets={presets}
              timePresets={timePresets}
              placeholder={emptyLabel}
              extra={extra}
              clearable={clearable}
              draft={draft}
              onDraftCommit={onDraftCommit}
              onClose={() => setOpen(false)}
              saving={saving}
            />
          </PopoverContent>
        </Popover>
      </div>
    );
  }
);
DateInput.displayName = "DateInput";

/**
 * Поле дати-часу — одним контролом.
 *
 * Дедлайни й нагадування завжди йдуть парою «день + година», і двома полями це
 * два окремі рухи: половина нагадувань у базі стоїть на 00:00, бо час просто
 * забували. Тут «Завтра, 10:00» ставить і день, і годину, а саме поле показує
 * обидві частини — не треба відкривати панель, щоб побачити час.
 *
 * Значення — нативний формат `datetime-local`: «YYYY-MM-DDTHH:MM».
 */
const DateTimeInput = React.forwardRef<HTMLInputElement, PickerInputProps & PanelBehaviourProps>(
  (
    { className, disabled, draft = false, onDraftCommit, saving = false, timePresets, kind = "reminder", presets, emptyLabel, extra, clearable = true, controlSize = "lg", placeholder, ...props },
    forwardedRef
  ) => {
    const { innerRef, setRefs } = useForwardedInputRef(forwardedRef);
    const [open, setOpen] = React.useState(false);
    const hint = useEmptyPlaceholder({ kind: "datetime-local", value: props.value, placeholder, controlSize, onFocus: props.onFocus, onBlur: props.onBlur });

    const rawValue = typeof props.value === "string" ? props.value : "";
    const selected = React.useMemo(() => {
      if (!rawValue) return null;
      const parsed = parse(rawValue.slice(0, 16), "yyyy-MM-dd'T'HH:mm", new Date());
      return isValid(parsed) ? parsed : null;
    }, [rawValue]);

    const change = React.useCallback(
      (date: Date | null, reason: PanelChangeReason) => {
        const node = innerRef.current;
        if (node) commitNativeValue(node, date ? format(date, "yyyy-MM-dd'T'HH:mm") : "");
        if (shouldCloseAfter(reason, true, draft)) setOpen(false);
      },
      [innerRef, draft]
    );

    return (
      <div className="relative">
        <Input
          {...props}
          {...hint.handlers}
          type="datetime-local"
          controlSize={controlSize}
          disabled={disabled}
          ref={setRefs}
          className={cn("pr-9", hint.visible && "text-transparent", className)}
        />
        <EmptyHint hint={hint} />
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button type="button" tabIndex={-1} aria-label="Відкрити календар" disabled={disabled} className={ICON_BUTTON_CLASS}>
              <CalendarDays className="h-4 w-4" aria-hidden />
            </button>
          </PopoverTrigger>
          <PopoverContent align="end" className={panelWidthClass(kind, true)} {...COLLISION_PROPS}>
            <DateTimePanel
              kind={kind}
              value={selected}
              withTime
              onChange={change}
              presets={presets}
              timePresets={timePresets}
              placeholder={emptyLabel}
              extra={extra}
              clearable={clearable}
              draft={draft}
              onDraftCommit={onDraftCommit}
              onClose={() => setOpen(false)}
              saving={saving}
            />
          </PopoverContent>
        </Popover>
      </div>
    );
  }
);
DateTimeInput.displayName = "DateTimeInput";

/**
 * Поле часу окремо — там, де дати поруч немає (журнал витрат тощо), і всередині
 * `PickerPanel` як «свій час» під пресетами.
 *
 * Свого пікера часу в проєкті немає, та він і не потрібен: швидких дій на
 * кшталт «Завтра» для години не буває, а нативний уже дає і колесо на
 * мобільному, і контроль формату.
 */
const TimeInput = React.forwardRef<HTMLInputElement, PickerInputProps>(
  ({ className, disabled, controlSize = "lg", placeholder, ...props }, forwardedRef) => {
    const { innerRef, setRefs } = useForwardedInputRef(forwardedRef);
    const hint = useEmptyPlaceholder({ kind: "time", value: props.value, placeholder, controlSize, onFocus: props.onFocus, onBlur: props.onBlur });

    const openPicker = React.useCallback(() => {
      const node = innerRef.current;
      if (!node || node.disabled) return;
      try {
        if (typeof node.showPicker === "function") node.showPicker();
        else node.focus();
      } catch {
        // showPicker кидає, якщо браузер не вважає виклик жестом користувача.
        node.focus();
      }
    }, [innerRef]);

    return (
      <div className="relative">
        <Input
          {...props}
          {...hint.handlers}
          type="time"
          controlSize={controlSize}
          disabled={disabled}
          ref={setRefs}
          className={cn("pr-9", hint.visible && "text-transparent", className)}
        />
        <EmptyHint hint={hint} />
        <button
          type="button"
          tabIndex={-1}
          aria-label="Відкрити вибір часу"
          onClick={openPicker}
          disabled={disabled}
          className={ICON_BUTTON_CLASS}
        >
          <Clock className="h-4 w-4" aria-hidden />
        </button>
      </div>
    );
  }
);
TimeInput.displayName = "TimeInput";

/**
 * Тон терміновості для дедлайну.
 *
 * ЛИШЕ для дедлайнів (рішення 2026-08-06). У фінансах і профілі минула дата —
 * це норма (дата оплати завжди позаду), і фарбувати кожне таке поле означало б
 * зробити півсторінки червоною без причини. Колір має стояти там, де є наслідок
 * пропуску.
 */
export function deadlineUrgencyTone(value: Date | null | undefined): "neutral" | "warning" | "danger" {
  if (!value || Number.isNaN(value.getTime())) return "neutral";
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOfDay(value) - startOfDay(new Date())) / 86400000);
  if (days < 0) return "danger";
  if (days <= 1) return "warning";
  return "neutral";
}


/**
 * Пікер із ДОВІЛЬНИМ тригером — для шапок і тулбарів, де дата не вводиться, а
 * читається («Дедлайн: Завтра 14:00»).
 *
 * Тригер свідомо лишається за викликачем. Ці пікери стоять у рядах з іншими
 * чіпами (валюта, менеджер, замовник), і власний вигляд кнопки тут розсинхронив
 * би весь ряд. Уніфікуємо ПАНЕЛЬ і поведінку, а не форму того, за що її смикають.
 */
const DateTimePicker = React.forwardRef<
  HTMLDivElement,
  {
    value: Date | null;
    onChange: (next: Date | null) => void;
    /** Будь-який елемент; отримує onClick від Popover через asChild. */
    trigger: React.ReactNode;
    withTime?: boolean;
    align?: "start" | "center" | "end";
    /**
     * Контрольоване відкриття — коли панель має відкриватись ззовні. Напр.
     * валідація «Вкажіть дедлайн» одразу розкриває пікер, замість того щоб
     * лишати людину самій шукати, куди тиснути.
     */
    open?: boolean;
    onOpenChange?: (next: boolean) => void;
  } & PanelBehaviourProps
>(
  (
    { value, onChange, trigger, withTime = true, timePresets, align = "start", open: openProp, onOpenChange, draft = false, onDraftCommit, saving = false, kind = "deadline", presets, emptyLabel, extra, clearable = true },
    forwardedRef
  ) => {
    const [open, setOpen] = usePanelOpen(openProp, onOpenChange);

    const change = React.useCallback(
      (next: Date | null, reason: PanelChangeReason) => {
        onChange(next);
        if (shouldCloseAfter(reason, withTime, draft)) setOpen(false);
      },
      [onChange, withTime, draft, setOpen]
    );

    return (
      <div ref={forwardedRef} className="contents">
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>{trigger}</PopoverTrigger>
          <PopoverContent align={align} className={panelWidthClass(kind, withTime)} {...COLLISION_PROPS}>
            <DateTimePanel
              kind={kind}
              value={value}
              withTime={withTime}
              onChange={change}
              presets={presets}
              timePresets={timePresets}
              placeholder={emptyLabel}
              extra={extra}
              clearable={clearable}
              draft={draft}
              onDraftCommit={onDraftCommit}
              onClose={() => setOpen(false)}
              saving={saving}
            />
          </PopoverContent>
        </Popover>
      </div>
    );
  }
);
DateTimePicker.displayName = "DateTimePicker";

export { DateInput, DateTimeInput, DateTimePicker, TimeInput };
export type { DatePanelKind, DatePreset };
