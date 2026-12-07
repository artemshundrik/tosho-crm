import { canAutoFocus } from "@/lib/keyboardInset";
import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "@/components/icons/appIcons";
import { cn } from "@/lib/utils";
import { UnsavedChangesPrompt, UnsavedGuardListener, useUnsavedGuard } from "@/components/ui/unsaved-guard";
import { OverlayPresenceMarker } from "@/components/ui/overlayPresence";

const Dialog = DialogPrimitive.Root;
const DialogTrigger = DialogPrimitive.Trigger;
const DialogPortal = DialogPrimitive.Portal;
const DialogClose = DialogPrimitive.Close;

const DialogOverlay = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn(
      "fixed inset-0 z-50 bg-background-glass backdrop-blur-sm notranslate",
      // Підкладка приходить м'яко й трохи довше за вікно: спершу гасне тло,
      // на ньому вже проявляється модалка. Крива smooth, а не пружна: для
      // чистого фейду пружність не читається, лише вкорочує реальний час.
      // Розмиття НЕ анімуємо — ramp backdrop-filter коштує кадрів на слабких
      // машинах, а виграшу не дає: око ловить зміну яскравості, не різкості.
      "data-[state=open]:animate-in data-[state=open]:fade-in-0",
      "data-[state=closed]:animate-out data-[state=closed]:fade-out-0",
      "data-[state=open]:duration-slow data-[state=closed]:duration-fast ease-smooth",
      "motion-reduce:animate-none",
      className
    )}
    translate="no"
    {...props}
  />
));
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName;

type DialogContentProps = React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & {
  hideClose?: boolean;
  /**
   * Чи закривати модалку кліком повз неї. За замовчуванням — НІ.
   *
   * Те саме правило й з тієї ж причини, що в `SheetContent`: клік повз — промах,
   * а не намір, і донедавна він стирав усе введене. Замовчування захисне, бо
   * ціна помилки асиметрична: забутий захист коштує роботи, забутий
   * `dismissible` — лише секунди роздратування.
   *
   * `AlertDialog` (на ньому `ConfirmDialog`) сюди не входить: Radix там ігнорує
   * клік повз від початку, тож підтвердження вже захищені.
   *
   * Вмикати лише там, де втрачати нічого: перегляд, звіт, промо, налаштування,
   * що зберігаються одразу. Esc і хрестик закривають у будь-якому разі.
   */
  dismissible?: boolean;
  /**
   * Явний сигнал «є незбережені зміни». Якщо не переданий, модалка визначає це
   * сама — див. `useUnsavedGuard`.
   */
  isDirty?: boolean;
  /**
   * Класи для затемнення під модалкою. Потрібні там, де тло має розмиватись
   * сильніше за типове — наприклад, у палітрі на телефоні, де аркуш займає
   * пів екрана й решта має відійти на задній план.
   */
  overlayClassName?: string;
};

const DialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  DialogContentProps
>(({ className, children, hideClose = false, dismissible = false, isDirty, overlayClassName, onInteractOutside, onEscapeKeyDown, onOpenAutoFocus, ...props }, ref) => {
  const guard = useUnsavedGuard({ enabled: !dismissible, isDirty });
  // Прихований Close, щоб закрити модалку з-під вікна підтвердження: покласти
  // `DialogClose` всередину AlertDialog не можна — там він підхопить контекст
  // того діалогу й закриє підтвердження замість модалки.
  const closeRef = React.useRef<HTMLButtonElement>(null);

  return (
  <DialogPortal>
    <DialogOverlay className={overlayClassName} />

    <DialogPrimitive.Content
      ref={ref}
      onOpenAutoFocus={(event) => {
        onOpenAutoFocus?.(event);
        // На дотику перше поле у фокусі — це клавіатура на пів екрана ще до
        // того, як людина побачила вікно. Фокус лишаємо на самому вікні.
        if (!event.defaultPrevented && !canAutoFocus()) {
          event.preventDefault();
          (event.currentTarget as HTMLElement | null)?.focus({ preventScroll: true });
        }
      }}
      className={cn(
        "fixed left-1/2 top-1/2 z-50 w-[calc(100vw-20px)] max-w-lg translate-x-[-50%] translate-y-[-50%] notranslate",
        "max-h-[calc(100dvh-1.5rem)]",
        // iPad: клавіатура закривала нижню половину центрованого вікна. Поки вона
        // відкрита, центр і стеля рахуються від видимої частини над нею.
        "md:in-data-[keyboard=open]:top-[calc((100dvh-var(--keyboard-inset))/2)]",
        "md:in-data-[keyboard=open]:max-h-[calc(100dvh-var(--keyboard-inset)-1.5rem)]",
        "rounded-2xl border border-line bg-card shadow-elevated-lg ring-1 ring-black/5 dark:ring-white/5 outline-none",
        "flex flex-col gap-2 overflow-hidden p-4 sm:gap-3 sm:p-5",
        // ВІДКРИТТЯ: проявлення + легкий приріст масштабу + підйом на 8px.
        // Разом це читається як «вікно виринає», а не «кадр підмінили». Крива —
        // токен ease-out (cubic-bezier(.32,.72,0,1), «пружне виринання»), тривалість
        // slow (240ms): саме під це токен і заведений — «розгортання, поява панелей».
        //
        // ЗАКРИТТЯ навмисно вдвічі коротше (fast, 110ms) і без підйому: піти має
        // швидко. Симетрична анімація закриття читається як гальмування інтерфейсу.
        //
        // ПРО slide-in-from-bottom-2 і Tailwind v4. Забороняти треба не slide взагалі,
        // а ВІДСОТКОВІ зсуви з рецептів shadcn (slide-in-from-top-[48%] і подібні):
        // ті писані під v3, де центрування жило в transform і зсув його ЗАМІНЯВ. У v4
        // центрування в окремій властивості translate, тож зсув до нього ДОДАЄТЬСЯ —
        // і 48% викидають вікно за екран. Фіксовані 8px (-2) додаються так само, але
        // це рівно той підйом, який тут і потрібен. Перевірено заміром: вікно
        // стартує на 8px нижче центру й доїжджає рівно в центр.
        "data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[state=open]:slide-in-from-bottom-2",
        "data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95",
        "data-[state=open]:duration-slow data-[state=closed]:duration-fast ease-out",
        "motion-reduce:animate-none",
        /*
         * ТЕЛЕФОН: модалка стає нижнім аркушем.
         *
         * Центроване вікно на 375px — це або майже весь екран із полями по
         * краях, або, коли вміст високий, штука, до якої не дотягнутись великим
         * пальцем. Тому на вузькому екрані вона прилипає до низу, отримує
         * заокруглення лише згори й виїжджає знизу — так само, як фільтри й
         * помічник ToSho AI.
         *
         * `translate-x-0`/`translate-y-0` тут обов'язкові: у Tailwind v4
         * центрування живе в окремій властивості `translate`, і без явного
         * скидання воно лишилось би поверх `bottom-0` — вікно поїхало б за
         * межі екрана ([[project_tailwind_v4_transform]]).
         */
        // `!` тут не забаганка: базові класи вікна — `left-1/2 top-1/2`,
        // `w-[calc(100vw-20px)]` — це утиліти тієї ж ваги, і без важливості
        // вони перемагають за порядком у зібраному CSS. Заміряно: без `!`
        // вікно лишалось центрованим і вилазило на 27px під край екрана.
        "max-md:!inset-x-0 max-md:!bottom-[var(--keyboard-inset)] max-md:!top-auto max-md:!w-full max-md:!max-w-none",
        "max-md:!translate-x-0 max-md:!translate-y-0",
        "max-md:!max-h-[min(88dvh,calc(100dvh-var(--keyboard-inset)-var(--safe-top)-12px))] max-md:!rounded-b-none max-md:!rounded-t-[28px] max-md:!border-x-0 max-md:!border-b-0",
        "max-md:pb-[calc(env(safe-area-inset-bottom)+1rem)] in-data-[keyboard=open]:max-md:pb-4",
        /*
         * Знизу вгору — і згори вниз. Жест той самий, що в аркушів.
         *
         * ПАРА, А НЕ ОДНА ПОЛОВИНА. Спершу тут стояв лише вхід
         * (`slide-in-from-bottom-[2.5rem]`; у tw-animate-css голе «-10» означає 10 %, а не 2,5rem), а вихід лишався базовим — `zoom-out-95`
         * із згасанням. Виходило, що вікно виїжджає знизу, а зникає,
         * здуваючись на місці: рух туди й назад читався як два різні предмети.
         * Аркуш (`sheet.tsx`, варіант `bottom`) завжди тримав обидві половини
         * симетричними, і модалка на телефоні — це той самий аркуш.
         *
         * Масштаб на телефоні гаситься навмисно (`zoom-*-100`): коли поверхня
         * приклеєна до нижнього краю на всю ширину, зменшувати її нема куди —
         * зум лише розмиває чистий вертикальний рух.
         */
        "max-md:data-[state=open]:slide-in-from-bottom-[2.5rem] max-md:data-[state=open]:zoom-in-100",
        "max-md:data-[state=closed]:slide-out-to-bottom-[2.5rem] max-md:data-[state=closed]:zoom-out-100",
        className
      )}
      translate="no"
      onInteractOutside={(event) => {
        // Спершу віддаємо подію споживачу: він міг сам вирішити її скасувати.
        onInteractOutside?.(event);
        if (event.defaultPrevented || dismissible) return;
        /**
         * Клік повз поводиться так само, як Esc: порожню форму закриває, а
         * заповнену — питає.
         *
         * Раніше тут стояв беззастережний preventDefault, тобто клік повз
         * НЕ РОБИВ НІЧОГО: ні закривав, ні питав. Порожня форма ігнорувала
         * клік так само, як заповнена, і це читалось як зламана взаємодія —
         * саме на це поскаржився Артем (REQ-5). Захист від втрати введеного
         * при цьому нікуди не подівся: він просто питає, замість мовчати.
         */
        if (guard.shouldBlock()) {
          event.preventDefault();
          guard.ask();
        }
      }}
      onEscapeKeyDown={(event) => {
        onEscapeKeyDown?.(event);
        if (event.defaultPrevented) return;
        if (guard.shouldBlock()) {
          event.preventDefault();
          guard.ask();
        }
      }}
      {...props}
    >
      {/* Поки модалка відкрита, смуга вкладок на телефоні ховається: вона
          висить поверх нижнього краю, а саме там тепер живуть кнопки вікна.
          Маркер стоїть ВСЕРЕДИНІ вмісту порталу — обгортка `DialogContent`
          лишається в дереві й при закритому вікні (див. overlayPresence). */}
      <OverlayPresenceMarker />
      {/* НЕ прибирати tabIndex={-1}: Radix шукає перший елемент із tabIndex >= 0
          і поставив би сюди фокус при відкритті. CSS-клас `hidden` не рятує —
          фільтр дивиться на властивість, а не на стилі. */}
      {/* Слухач захисту — саме ТУТ, усередині вмісту: він має жити рівно стільки,
          скільки відкрите вікно. Ззовні він висів би й на закритому, і клік, яким
          вікно відкривають, позначав би форму зміненою. */}
      <UnsavedGuardListener enabled={guard.listening} touchedRef={guard.touchedRef} />
      <DialogClose ref={closeRef} data-unsaved-ignore className="hidden" aria-hidden tabIndex={-1} />
      {children}

      {!hideClose && (
        <DialogClose
          data-unsaved-ignore
          onClick={(event) => {
            // Radix пропускає власний обробник, якщо подію скасували.
            if (guard.shouldBlock()) {
              event.preventDefault();
              guard.ask();
            }
          }}
          className={cn(
            "absolute right-4 top-4 rounded-[var(--radius-md)] p-1.5 text-muted-foreground opacity-60 transition-all hover:opacity-100 hover:bg-tint hover:text-foreground",
            // На телефоні — коло з підкладкою, як в аркушів: голий значок
            // у кутку не читався як кнопка й не мав тач-таргета.
            "max-md:right-3 max-md:top-3 max-md:flex max-md:h-9 max-md:w-9 max-md:items-center max-md:justify-center max-md:rounded-full max-md:bg-muted max-md:p-0 max-md:opacity-100",
            "focus:outline-none focus-visible:ring-2 focus-visible:ring-foreground/20"
          )}
        >
          <X className="h-4 w-4" />
          <span className="sr-only">Close</span>
        </DialogClose>
      )}
      <UnsavedChangesPrompt
        open={guard.asking}
        onDismiss={guard.dismiss}
        onDiscard={() => {
          guard.dismiss();
          closeRef.current?.click();
        }}
      />
    </DialogPrimitive.Content>
  </DialogPortal>
  );
});
DialogContent.displayName = DialogPrimitive.Content.displayName;

const DialogHeader = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    data-slot="dialog-header"
    className={cn("flex flex-col space-y-1 text-left", className)}
    {...props}
  />
);
DialogHeader.displayName = "DialogHeader";

const DialogFooter = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    data-slot="dialog-footer"
    className={cn(
      "flex flex-col-reverse gap-2 sm:flex-row sm:justify-end sm:space-x-2",
      /*
       * ТЕЛЕФОН: кнопки на всю ширину, стосом, з тач-розміром.
       *
       * Десктопний підвал — це маленькі кнопки в рядку праворуч, і на
       * телефоні вони лишались такими ж: у «Редагувати відсутність» три дії
       * («Видалити», «Скасувати», «Зберегти») тіснились у два ряди дрібними
       * прямокутниками. Тепер кожна кнопка — окремий рядок заввишки 48px.
       *
       * Порядок дає `flex-col-reverse` (він тут і був): у розмітці підвал
       * іде «руйнівна → скасувати → головна», а на екрані читається згори
       * вниз як ГОЛОВНА → скасувати → руйнівна. Внутрішню групу кнопок
       * розвертаємо так само, інакше «Скасувати» опинялась би над
       * «Зберегти».
       */
      "max-md:gap-2",
      "max-md:[&>*]:w-full",
      "max-md:[&>div]:flex max-md:[&>div]:flex-col-reverse max-md:[&>div]:gap-2",
      "max-md:[&_button]:h-12 max-md:[&_button]:w-full max-md:[&_button]:justify-center max-md:[&_button]:text-[15px]",
      className
    )}
    {...props}
  />
);
DialogFooter.displayName = "DialogFooter";

const DialogTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title ref={ref} className={cn("text-lg font-semibold", className)} {...props} />
));
DialogTitle.displayName = DialogPrimitive.Title.displayName;

const DialogDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description ref={ref} className={cn("text-sm text-muted-foreground", className)} {...props} />
));
DialogDescription.displayName = DialogPrimitive.Description.displayName;

export {
  Dialog,
  DialogTrigger,
  DialogPortal,
  DialogClose,
  DialogOverlay,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
};
