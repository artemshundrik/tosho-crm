/**
 * Рядки властивостей у вікні «Нова дизайн-задача»: підпис зі значком ліворуч,
 * значення праворуч, як у документі.
 *
 * Доти поля стояли рядом чіпів: поки їх було чотири, це читалось, а коли
 * додались менеджер, співвиконавці, товар, посилання й тип нанесення, ряд
 * переносився в дві-три смуги і вже не було видно, що заповнено, а що ні.
 * Тут кожне поле має свій рядок і свою назву, а порожнє значення сіре.
 */
import * as React from "react";
import { ChevronDown } from "@/components/icons/appIcons";
import { cn } from "@/lib/utils";

/**
 * Тихе тло для контролів усередині рядка: без рамки в спокої, з тлом під
 * курсором. Для `Select`/`Input`, які не є `PropValue`.
 */
export const PROP_CONTROL_CLASS =
  "w-full border-transparent bg-transparent shadow-none hover:bg-tint-subtle focus-visible:border-line-strong";

/**
 * `required` ставить червону зірочку біля підпису — щоб обов'язкове було видно
 * ще до натискання «Створити». `error` (після невдалої спроби) фарбує рядок і
 * пише під значенням, чого бракує; зникає, щойно поле заповнили.
 */
export function PropRow({
  icon,
  label,
  htmlFor,
  required,
  error,
  children,
}: {
  icon: React.ReactNode;
  label: string;
  htmlFor?: string;
  required?: boolean;
  error?: string | null;
  children: React.ReactNode;
}) {
  return (
    <div className="grid grid-cols-[minmax(0,8rem)_minmax(0,1fr)] items-center gap-x-2 py-1 sm:grid-cols-[minmax(0,9.5rem)_minmax(0,1fr)]">
      <label
        htmlFor={htmlFor}
        className={cn(
          "flex items-center gap-2 text-sm text-muted-foreground [&>svg]:h-4 [&>svg]:w-4 [&>svg]:shrink-0 max-sm:[&>svg]:hidden",
          error && "text-destructive"
        )}
      >
        {icon}
        <span className="truncate">{label}</span>
        {required ? <span aria-hidden="true" className="-ml-1.5 text-destructive">*</span> : null}
      </label>
      <div className={cn("min-w-0 rounded-lg", error && "bg-destructive/5 ring-1 ring-destructive/40")}>{children}</div>
      {error ? (
        <div role="alert" className="col-start-2 px-3 pt-1 text-xs text-destructive">
          {error}
        </div>
      ) : null}
    </div>
  );
}

type PropValueProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  /** Аватар чи логотип перед значенням. */
  leading?: React.ReactNode;
  /** Значення не обране — текст сірий. */
  empty?: boolean;
  /** Сховати стрілку, коли значення не змінюється (виконавець за правилом). */
  static?: boolean;
};

/** Кнопка-значення: тригер для поповера чи пікера дати. */
export const PropValue = React.forwardRef<HTMLButtonElement, PropValueProps>(
  ({ leading, empty, static: isStatic, className, children, ...props }, ref) => (
    <button
      ref={ref}
      type="button"
      className={cn(
        "flex h-(--control-h) w-full min-w-0 items-center gap-2 rounded-lg px-3 text-left text-sm text-foreground transition-colors",
        "hover:bg-tint-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/20",
        "disabled:pointer-events-none",
        empty && "text-muted-foreground",
        className
      )}
      {...props}
    >
      {leading ? <span className="inline-flex shrink-0 items-center">{leading}</span> : null}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {isStatic ? null : <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />}
    </button>
  )
);
PropValue.displayName = "PropValue";
