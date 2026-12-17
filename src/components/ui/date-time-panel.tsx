import * as React from "react";
import { addDays, addHours, format, isSameDay, isValid, startOfDay } from "date-fns";
import { uk } from "date-fns/locale";

import { cn } from "@/lib/utils";
import { toneBadgeClass } from "@/lib/statusTones";
import { canAutoFocus } from "@/lib/keyboardInset";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";

/**
 * ЄДИНА ПАНЕЛЬ ВИБОРУ ДАТИ: дедлайни, нагадування й звичайні дати .
 *
 * БУЛО (грудень 2026): три різні панелі. Шапки й чіпи («Дедлайн» у прорахунку,
 * дизайн-задачі, новому ТЗ) — календар з випадайками року на 80 років назад,
 * під ним час двома способами (кнопки 14:00 і нативне поле «02:00 PM»), а під
 * ним «Швидко», де «Тиждень» означав неділю. Вкладка «Дедлайни» мала власний
 * календар без часу, а нагадування в панелі замовника — поле дати висотою 24 px
 * без часу взагалі. Панель була ~600 px заввишки, клік по дню її закривав, і час
 * доводилось ставити, відкривши вдруге.
 *
 * СТАЛО: одна панель, три «види» (`kind`), що відрізняються лише набором
 * швидких варіантів і тим, чи можна обрати минуле:
 *
 *   ┌ підсумок: «Пт, 18 грудня · 14:00»  «завтра»          ┐
 *   │ швидкі варіанти │ календар (лише місяць і стрілки)    │
 *   │ час: 10 12 15 18 [гг:хв]                             │
 *   └ Очистити                       Скасувати  Зберегти   ┘
 *
 * На ПК швидкі варіанти стоять колонкою ліворуч від календаря — панель нижча
 * майже вдвічі. На телефоні (менше 520 px) — сіткою 2×2 над календарем.
 */

export type DatePanelKind = "deadline" | "reminder" | "date";

export type DatePreset = {
  label: string;
  /** Момент, який ставить варіант. Для виду без часу година ігнорується. */
  value: Date;
};

export type PanelChangeReason = "day" | "preset" | "time" | "clear";

/** Робоча година за замовчуванням, коли дату обрали, а часу ще немає. */
export const DEFAULT_TIME = "10:00";

const TIME_PRESETS: Record<DatePanelKind, string[]> = {
  deadline: ["10:00", "12:00", "15:00", "18:00"],
  reminder: ["09:00", "10:00", "14:00", "17:00"],
  date: [],
};

const at = (date: Date, time: string) => {
  const [h, m] = time.split(":").map(Number);
  const next = new Date(date);
  next.setHours(h || 0, m || 0, 0, 0);
  return next;
};

const isWeekend = (date: Date) => date.getDay() === 0 || date.getDay() === 6;

const addWorkingDays = (date: Date, days: number) => {
  let next = startOfDay(date);
  let left = days;
  while (left > 0) {
    next = addDays(next, 1);
    if (!isWeekend(next)) left -= 1;
  }
  return next;
};

/** Вихідний зсуваємо на понеділок: дедлайн у неділю ніхто не виконає. */
const toWorkday = (date: Date) => {
  let next = date;
  while (isWeekend(next)) next = addDays(next, 1);
  return next;
};

/**
 * Швидкі варіанти за видом. Кожен ставить і день, і годину — «Завтра» без
 * години саме й давало половину нагадувань на 00:00.
 */
export function defaultPresets(kind: DatePanelKind, now = new Date()): DatePreset[] {
  const today = startOfDay(now);
  if (kind === "deadline") {
    // «Сьогодні, 18:00» зникає, коли до нього менше години: дедлайн «на вчора»
    // одним кліком — пастка.
    const first: DatePreset =
      now.getHours() < 17
        ? { label: "Сьогодні, 18:00", value: at(today, "18:00") }
        : { label: "Завтра, 12:00", value: at(toWorkday(addDays(today, 1)), "12:00") };
    return [
      first,
      { label: "Завтра, 18:00", value: at(addDays(today, 1), "18:00") },
      { label: "+2 робочі дні", value: at(addWorkingDays(today, 2), "12:00") },
      { label: "Через тиждень", value: at(toWorkday(addDays(today, 7)), "12:00") },
    ];
  }
  if (kind === "reminder") {
    // Через годину — від найближчих 5 хвилин, щоб не було «о 14:37».
    const soon = addHours(now, 1);
    soon.setMinutes(Math.ceil(soon.getMinutes() / 5) * 5, 0, 0);
    const daysToMonday = ((8 - today.getDay()) % 7) || 7;
    return [
      { label: "Через годину", value: soon },
      { label: "Завтра, 10:00", value: at(addDays(today, 1), "10:00") },
      { label: "У понеділок, 10:00", value: at(addDays(today, daysToMonday), "10:00") },
      { label: "Через тиждень", value: at(addDays(today, 7), "10:00") },
    ];
  }
  return [
    { label: "Вчора", value: addDays(today, -1) },
    { label: "Сьогодні", value: today },
    { label: "Завтра", value: addDays(today, 1) },
    { label: "+7 днів", value: addDays(today, 7) },
  ];
}

/** «завтра», «через 3 дні», «2 дні тому» — від початку доби, а не від години. */
export function relativeDayLabel(value: Date, now = new Date()) {
  const days = Math.round((startOfDay(value).getTime() - startOfDay(now).getTime()) / 86400000);
  if (days === 0) return "сьогодні";
  if (days === 1) return "завтра";
  if (days === -1) return "вчора";
  const abs = Math.abs(days);
  const mod10 = abs % 10;
  const mod100 = abs % 100;
  const word = mod10 === 1 && mod100 !== 11 ? "день" : mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14) ? "дні" : "днів";
  return days > 0 ? `через ${abs} ${word}` : `${abs} ${word} тому`;
}

function urgency(kind: DatePanelKind, value: Date | null, withTime: boolean): "neutral" | "warning" | "danger" {
  if (kind !== "deadline" || !value) return "neutral";
  const now = new Date();
  if (withTime ? value.getTime() < now.getTime() : startOfDay(value) < startOfDay(now)) return "danger";
  const days = Math.round((startOfDay(value).getTime() - startOfDay(now).getTime()) / 86400000);
  return days <= 1 ? "warning" : "neutral";
}


const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Шапка панелі: що зараз обрано — словами, а не підсвіченою клітинкою. */
function Summary({ kind, value, withTime, placeholder }: { kind: DatePanelKind; value: Date | null; withTime: boolean; placeholder: string }) {
  if (!value) {
    return (
      <div className="flex h-14 items-center px-4 text-sm text-muted-foreground" data-testid="date-panel-summary">
        {placeholder}
      </div>
    );
  }
  const tone = urgency(kind, value, withTime);
  const showYear = value.getFullYear() !== new Date().getFullYear();
  const dayText = capitalize(format(value, showYear ? "EEEEEE, d MMMM yyyy" : "EEEEEE, d MMMM", { locale: uk }));
  const overdue = tone === "danger";
  return (
    <div className="flex h-14 items-center justify-between gap-3 px-4" data-testid="date-panel-summary">
      {/* key — щоб кожна нова дата м'яко «проявлялась»: видно, що клік спрацював. */}
      <div
        key={value.getTime()}
        className="min-w-0 truncate text-base font-semibold tracking-tight text-foreground animate-in fade-in-0 slide-in-from-bottom-1 duration-200 motion-reduce:animate-none"
      >
        {dayText}
        {withTime ? <span className="tabular-nums text-muted-foreground"> · {format(value, "HH:mm")}</span> : null}
      </div>
      <span className={cn("inline-flex h-6 shrink-0 items-center rounded-full border px-2 text-xs font-medium transition-colors duration-200", toneBadgeClass[tone])}>
        {overdue ? "прострочено" : relativeDayLabel(value)}
      </span>
    </div>
  );
}

/**
 * Підказка під варіантом — лише ДЕНЬ. Година вже в назві («Завтра, 18:00») або
 * в рядку часу нижче; повтор «18:00» двічі в одній кнопці лише шумів.
 */
const presetHint = (value: Date) => format(value, "EEEEEE, d MMM", { locale: uk }).replace(".", "");

function Presets({
  presets,
  value,
  withTime,
  compact,
  onPick,
}: {
  presets: DatePreset[];
  value: Date | null;
  withTime: boolean;
  /** Без підказок під назвою — для простих дат, де варіант і так очевидний. */
  compact: boolean;
  onPick: (preset: DatePreset) => void;
}) {
  const isOn = (preset: DatePreset) =>
    Boolean(value) &&
    (withTime ? value!.getTime() === preset.value.getTime() : isSameDay(value!, preset.value));

  if (compact) {
    return (
      <div className="grid grid-cols-4 gap-1.5 px-3 pb-1">
        {presets.map((preset) => (
          <button
            key={preset.label}
            type="button"
            aria-pressed={isOn(preset)}
            onClick={() => onPick(preset)}
            className={cn(
              "h-8 truncate rounded-lg border px-1 text-xs font-medium transition-[background-color,border-color,transform] duration-150 active:scale-[0.97] motion-reduce:active:scale-100",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/20",
              isOn(preset)
                ? "border-control-active-border bg-control-active text-foreground"
                : "border-line-strong text-foreground hover:border-foreground/30"
            )}
          >
            {preset.label}
          </button>
        ))}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-2 gap-1.5 px-3 pb-1 min-[520px]:flex min-[520px]:flex-col min-[520px]:gap-1 min-[520px]:px-2 min-[520px]:py-2">
      {presets.map((preset, index) => (
        <button
          key={preset.label}
          type="button"
          aria-pressed={isOn(preset)}
          aria-keyshortcuts={String(index + 1)}
          onClick={() => onPick(preset)}
          className={cn(
            "flex min-w-0 flex-col items-start rounded-lg border px-2.5 py-1.5 text-left transition-[background-color,border-color,transform] duration-150 active:scale-[0.98] motion-reduce:active:scale-100",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/20",
            "min-[520px]:border-transparent",
            isOn(preset)
              ? "border-control-active-border bg-control-active min-[520px]:border-control-active-border"
              : "border-line-strong hover:bg-tint"
          )}
        >
          <span className="flex w-full items-center gap-2">
            <span className="min-w-0 flex-1 truncate text-xs font-semibold text-foreground">{preset.label}</span>
            {/* Цифра — клавіша варіанта (1–4). Лише на ПК: на телефоні клавіш немає. */}
            <kbd className="hidden h-4 min-w-4 shrink-0 items-center justify-center rounded border border-line bg-background px-1 font-sans text-3xs text-muted-foreground min-[520px]:[@media(hover:hover)]:inline-flex">
              {index + 1}
            </kbd>
          </span>
          <span className="w-full truncate text-2xs tabular-nums text-muted-foreground">{presetHint(preset.value)}</span>
        </button>
      ))}
    </div>
  );
}

/**
 * Поле часу — ЗАВЖДИ 24 години.
 *
 * Нативний `<input type=time>` малює формат за мовою системи: на Mac з
 * англійським регіоном він показував «02:00 PM» поруч із кнопкою «14:00».
 * Тут звичайне текстове поле: цифри «1430» самі стають «14:30», значення
 * приймається на Enter або коли поле втрачає фокус.
 */
function ClockField({ value, onCommit }: { value: string; onCommit: (next: string) => void }) {
  // Непорожнє — це і є обраний час (не з кнопок), тож підсвічуємо як обране.
  const active = Boolean(value);
  const [text, setText] = React.useState(value);
  const [seen, setSeen] = React.useState(value);
  if (value !== seen) {
    setSeen(value);
    setText(value);
  }
  const [invalid, setInvalid] = React.useState(false);

  const commit = () => {
    const digits = text.replace(/\D/g, "");
    if (!digits) {
      setText(value);
      setInvalid(false);
      return;
    }
    const padded = digits.length <= 2 ? `${digits.padStart(2, "0")}00` : digits.padStart(4, "0").slice(0, 4);
    const h = Number(padded.slice(0, 2));
    const m = Number(padded.slice(2, 4));
    if (h > 23 || m > 59) {
      setInvalid(true);
      return;
    }
    const next = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
    setInvalid(false);
    setText(next);
    if (next !== value) onCommit(next);
  };

  return (
    <input
      type="text"
      inputMode="numeric"
      aria-label="Свій час"
      aria-invalid={invalid || undefined}
      placeholder="гг:хв"
      maxLength={5}
      value={text}
      onChange={(event) => {
        setInvalid(false);
        const raw = event.target.value.replace(/[^\d:]/g, "");
        // «143» → «14:3»: двокрапку ставимо самі, щоб не тягтись до неї на телефоні.
        const digits = raw.replace(/:/g, "");
        setText(digits.length > 2 ? `${digits.slice(0, 2)}:${digits.slice(2, 4)}` : raw);
      }}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          commit();
        }
      }}
      className={cn(
        "h-8 w-full min-w-0 rounded-lg border px-0.5 text-center text-xs font-medium tabular-nums text-foreground",
        "placeholder:font-normal placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/20",
        invalid
          ? "border-destructive text-destructive"
          : active
            ? "border-control-active-border bg-control-active"
            : "border-dashed border-line-strong bg-background"
      )}
    />
  );
}

export type DateTimePanelProps = {
  kind: DatePanelKind;
  value: Date | null;
  withTime: boolean;
  onChange: (next: Date | null, reason: PanelChangeReason) => void;
  /** Свої швидкі варіанти замість типових для виду (вкладка «Дедлайни»). */
  presets?: DatePreset[];
  timePresets?: string[];
  /** Підпис шапки, коли нічого не обрано. */
  placeholder?: string;
  /** Додаткові поля під часом — напр. текст нагадування. */
  extra?: React.ReactNode;
  /** Кнопка «Очистити» — там, де порожнє значення дозволене. */
  clearable?: boolean;
  draft: boolean;
  onDraftCommit?: () => void | Promise<void>;
  onClose: () => void;
  saving: boolean;
};

export function DateTimePanel({
  kind,
  value,
  withTime,
  onChange,
  presets,
  timePresets,
  placeholder,
  extra,
  clearable = true,
  draft,
  onDraftCommit,
  onClose,
  saving,
}: DateTimePanelProps) {
  const safeValue = value && isValid(value) ? value : null;
  const timeValue = safeValue && withTime ? format(safeValue, "HH:mm") : "";
  const list = presets ?? defaultPresets(kind);
  const times = timePresets ?? TIME_PRESETS[kind];
  const compact = kind === "date" || !withTime;
  // Рік і місяць випадайками — лише для простих дат: туди вводять і дати
  // народження. Дедлайн чи нагадування за 80 років уперед нікому не треба,
  // а випадайки забирали рядок і обрізали «грудень» до «груден».
  const longRange = kind === "date";
  const today = startOfDay(new Date());

  /**
   * Показаний місяць — КЕРОВАНИЙ і йде за значенням.
   *
   * Скарга з робочого чату 16.12.2026: перегорнули календар на листопад,
   * натиснули «Сьогодні» — дата обралась, а сітка лишилась у листопаді, і щоб
   * переконатись, що обралось правильно, доводилось гортати назад вручну.
   * `defaultMonth` читається лише при першому показі, тож тепер кожна зміна
   * значення (швидкий варіант, кнопка часу, день іншого місяця) переводить
   * сітку на місяць обраної дати. Стрілки й далі гортають вільно.
   */
  // Ключ — сам момент, а не місяць: «Завтра» в тому ж грудні, поки сітка
  // відгорнута на листопад, теж мусить повернути її на грудень.
  const valueKey = safeValue ? safeValue.getTime() : null;
  const [month, setMonth] = React.useState<Date>(safeValue ?? today);
  const [seenValueKey, setSeenValueKey] = React.useState(valueKey);
  if (valueKey !== seenValueKey) {
    setSeenValueKey(valueKey);
    if (safeValue) setMonth(safeValue);
  }
  const currentYear = today.getFullYear();
  const selectedYear = safeValue?.getFullYear() ?? currentYear;

  const pickDay = (day: Date | undefined) => {
    if (!day) return;
    onChange(withTime ? at(day, timeValue || DEFAULT_TIME) : startOfDay(day), "day");
  };
  const pickTime = (time: string) => {
    // Час без дати — не значення: клік по годині означає найближчий день.
    onChange(at(safeValue ?? today, time), "time");
  };

  // Проста дата без чернетки: день закриває панель, а стерти можна в самому
  // полі — окремий рядок заради «Очистити» тут не потрібен.
  const showFooter = draft || withTime;

  const pickPreset = (preset: DatePreset) => onChange(withTime ? preset.value : startOfDay(preset.value), "preset");

  /**
   * Клавіатура: 1–4 — швидкий варіант, Enter у полі тексту — «Зберегти» /
   * «Готово». У полях цифри лишаються цифрами: «930» у полі часу не має
   * обирати варіанти.
   */
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
    const target = event.target as HTMLElement;
    const typing = target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable;
    if (!typing && /^[1-9]$/.test(event.key)) {
      const preset = list[Number(event.key) - 1];
      if (preset) {
        event.preventDefault();
        pickPreset(preset);
      }
      return;
    }
    if (typing && event.key === "Enter" && (draft || withTime)) {
      event.preventDefault();
      if (draft) void onDraftCommit?.();
      else onClose();
    }
  };

  return (
    <div
      onKeyDown={onKeyDown}
      className={cn("flex flex-col", saving && "pointer-events-none select-none opacity-60")}
    >
      <Summary
        kind={kind}
        value={safeValue}
        withTime={withTime}
        placeholder={placeholder ?? (kind === "reminder" ? "Коли нагадати?" : kind === "deadline" ? "Дедлайн не обрано" : "Дату не обрано")}
      />

      <div
        className={cn(
          "border-t border-line-subtle pt-2",
          !compact && "min-[520px]:grid min-[520px]:grid-cols-[176px_minmax(0,1fr)] min-[520px]:pt-0"
        )}
      >
        {list.length ? (
          <div className={cn(!compact && "min-[520px]:border-r min-[520px]:border-line-subtle")}>
            <Presets
              presets={list}
              value={safeValue}
              withTime={withTime}
              compact={compact}
              onPick={pickPreset}
            />
          </div>
        ) : null}

        <Calendar
          mode="single"
          selected={safeValue ?? undefined}
          month={month}
          onMonthChange={setMonth}
          onSelect={pickDay}
          captionLayout={longRange ? "dropdown" : "label"}
          startMonth={longRange ? new Date(Math.min(currentYear - 80, selectedYear), 0) : undefined}
          endMonth={longRange ? new Date(Math.max(currentYear + 10, selectedYear), 11) : undefined}
          // Минуле для дедлайну й нагадування закреслене: «на вчора» одним
          // кліком — помилка, а не намір. Уже збережену минулу дату видно.
          disabled={kind === "date" ? undefined : { before: today }}
          modifiers={{ weekend: { dayOfWeek: [0, 6] } }}
          locale={uk}
          autoFocus={canAutoFocus()}
          animate
          className="p-2"
          classNames={{
            week: "mt-0.5 flex w-full",
            day: "relative h-9 flex-1 p-0.5 text-center text-sm",
            // Своя кнопка дня: м'яке наведення, легке натискання, тонке кільце
            // фокуса. Базове кільце на обраному дні читалось як друга рамка.
            day_button: cn(
              "relative inline-flex h-full w-full cursor-pointer items-center justify-center rounded-lg text-sm tabular-nums text-foreground",
              "transition-[background-color,color,transform] duration-150 hover:bg-tint active:scale-[0.94] motion-reduce:active:scale-100",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/35"
            ),
            selected:
              "[&>button]:!bg-primary [&>button]:!text-primary-foreground [&>button]:!font-semibold [&>button]:shadow-sm [&>button]:hover:!bg-primary",
            today:
              "[&>button]:font-semibold [&>button]:text-primary [&>button]:after:absolute [&>button]:after:bottom-1 [&>button]:after:left-0 [&>button]:after:right-0 [&>button]:after:mx-auto [&>button]:after:h-1 [&>button]:after:w-1 [&>button]:after:rounded-full [&>button]:after:bg-current [&>button]:after:content-['']",
            // Минуле — просто бліде й некликабельне. Закреслення двох тижнів
            // поспіль на початку місяця перетворювало календар на шум.
            disabled: "[&>button]:text-muted-foreground/40 [&>button]:pointer-events-none",
          }}
          modifiersClassNames={{ weekend: "[&>button]:text-muted-foreground" }}
        />
      </div>

      {withTime ? (
        <div className="flex items-center gap-2 border-t border-line-subtle px-3 py-2.5">
          <span className="w-8 shrink-0 text-xs text-muted-foreground">Час</span>
          <div className="grid min-w-0 flex-1 grid-cols-5 gap-1.5">
            {times.map((time) => (
              <button
                key={time}
                type="button"
                aria-pressed={time === timeValue}
                onClick={() => pickTime(time)}
                className={cn(
                  "h-8 min-w-0 rounded-lg border px-0.5 text-xs font-medium tabular-nums transition-[background-color,border-color,transform] duration-150 active:scale-[0.96] motion-reduce:active:scale-100",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/20",
                  time === timeValue
                    ? "border-control-active-border bg-control-active text-foreground"
                    : "border-line-strong text-foreground hover:border-foreground/30"
                )}
              >
                {time}
              </button>
            ))}
            <ClockField value={times.includes(timeValue) ? "" : timeValue} onCommit={pickTime} />
          </div>
        </div>
      ) : null}

      {extra ? <div className="border-t border-line-subtle px-3 py-2.5">{extra}</div> : null}

      {showFooter ? (
        <div className="flex items-center gap-2 border-t border-line-subtle px-3 py-2.5">
          {clearable && safeValue ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="-ml-1 text-muted-foreground hover:text-foreground"
              onClick={() => onChange(null, "clear")}
            >
              Очистити
            </Button>
          ) : null}
          <div className="ml-auto flex gap-2">
            {draft ? (
              <>
                <Button type="button" variant="ghost" size="sm" disabled={saving} onClick={onClose}>
                  Скасувати
                </Button>
                <Button type="button" size="sm" loading={saving} disabled={!safeValue && !clearable} onClick={() => void onDraftCommit?.()}>
                  Зберегти
                </Button>
              </>
            ) : withTime ? (
              <Button type="button" variant="outline" size="sm" onClick={onClose}>
                Готово
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Ширина панелі. Колонка варіантів + календар на ПК, одна колонка на телефоні
 * і для простих дат. Фіксована: змінюється лише висота, панель не «дихає».
 */
export function panelWidthClass(kind: DatePanelKind, withTime: boolean) {
  return kind === "date" || !withTime ? "w-[320px] p-0" : "w-[320px] min-[520px]:w-[500px] p-0";
}

/**
 * Чи закривати панель після зміни. Готове значення (швидкий варіант, день у
 * панелі без часу, очищення) — закриваємо. День у панелі з часом — ні: далі
 * людина ставить годину, і раніше саме тут панель зникала з-під курсора.
 */
export function shouldCloseAfter(reason: PanelChangeReason, withTime: boolean, draft: boolean) {
  if (draft) return false;
  if (reason === "preset" || reason === "clear") return true;
  if (reason === "day") return !withTime;
  return false;
}
