/**
 * «Тип нанесення» дизайн-задачі: випадайка у вікні створення ТЗ і рядок над ТЗ
 * на сторінці задачі. Список — спільний довідник методів компанії
 * (`tosho.method_directory`), той самий, що в каталозі й прорахунках.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/lib/supabaseClient";
import { cn } from "@/lib/utils";
import { Check, Printer } from "@/components/icons/appIcons";
import { PropRow } from "@/components/design/DesignTaskCreateProps";
import { Chip } from "@/components/ui/chip";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { buildPrintMethodOptions, rankPrintMethods, type DesignTaskPrintMethodOption } from "@/lib/designTaskPrintMethod";

const NONE = "__none__";

type MethodRow = { id: string; name: string; active?: boolean | null };

async function loadMethodRows(teamId: string): Promise<MethodRow[]> {
  const directory = await supabase
    .schema("tosho")
    .from("method_directory")
    .select("id,name,active")
    .eq("team_id", teamId)
    .order("name", { ascending: true });
  if (!directory.error) return (directory.data ?? []) as MethodRow[];
  // Довідника ще немає в цьому середовищі — беремо назви з методів видів.
  const legacy = await supabase
    .schema("tosho")
    .from("catalog_methods")
    .select("id,name")
    .eq("team_id", teamId)
    .order("name", { ascending: true });
  if (legacy.error) throw legacy.error;
  return (legacy.data ?? []) as MethodRow[];
}

export function usePrintMethodRows(teamId: string | null) {
  return useQuery({
    queryKey: ["design-task-print-methods", teamId],
    queryFn: () => loadMethodRows(teamId!),
    enabled: !!teamId,
    staleTime: 10 * 60_000,
  });
}

type PrintMethodSelectProps = {
  id?: string;
  value: string | null;
  options: DesignTaskPrintMethodOption[];
  loading?: boolean;
  disabled?: boolean;
  className?: string;
  onChange: (next: DesignTaskPrintMethodOption | null) => void;
};

export function PrintMethodSelect({ id, value, options, loading, disabled, className, onChange }: PrintMethodSelectProps) {
  return (
    <Select
      value={value ?? NONE}
      onValueChange={(next) => onChange(next === NONE ? null : options.find((o) => o.name === next) ?? null)}
      disabled={disabled}
    >
      <SelectTrigger id={id} aria-label="Тип нанесення" className={cn(className, !value && "text-muted-foreground")}>
        <SelectValue placeholder={loading ? "Завантаження…" : "Не вказано"} />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE} className="text-muted-foreground">
          Не вказано
        </SelectItem>
        {options.map((option) => (
          <SelectItem key={option.id} value={option.name}>
            {option.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

type CreatePrintMethodFieldProps = {
  teamId: string | null;
  value: DesignTaskPrintMethodOption | null;
  /** Вид товару, якщо відомий: тоді на виду лише його нанесення. */
  kind: { name: string; methodNames: string[] } | null;
  onChange: (next: DesignTaskPrintMethodOption | null) => void;
};

/**
 * Поле у вікні «Нова дизайн-задача»: чипи замість випадайки на 35 пунктів.
 *
 * Артем 15.12.2026: «дуже багато нанесень і незручно вводити». На виду —
 * нанесення виду товару (товар упізнано з посилання чи каталогу) або шість
 * найчастіших; решта довідника — у поповері з пошуком. Повторне натискання на
 * обраний чип знімає вибір.
 */
export function CreatePrintMethodField({ teamId, value, kind, onChange }: CreatePrintMethodFieldProps) {
  const { data, isLoading } = usePrintMethodRows(teamId);
  const [moreOpen, setMoreOpen] = useState(false);
  const options = buildPrintMethodOptions(data ?? [], value?.name);
  const ranked = rankPrintMethods(options, kind?.methodNames, value?.name);
  const selectedKey = value?.name.toLocaleLowerCase("uk") ?? null;
  const isSelected = (option: DesignTaskPrintMethodOption) => option.name.toLocaleLowerCase("uk") === selectedKey;
  const moreLabel = ranked.filteredByKind ? "Усі нанесення…" : `Інші… (ще ${ranked.rest.length})`;

  return (
    <PropRow icon={<Printer />} label="Тип нанесення">
      <div className="space-y-1.5 px-1 py-1" data-testid="print-method-chips">
        {ranked.filteredByKind && kind ? (
          <div className="px-1 text-xs text-muted-foreground">Для виду «{kind.name}»</div>
        ) : null}
        {isLoading && options.length === 0 ? (
          <div className="px-2 text-sm text-muted-foreground">Завантаження…</div>
        ) : (
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Тип нанесення">
            {ranked.primary.map((option) => (
              <Chip
                key={option.id}
                size="sm"
                active={isSelected(option)}
                icon={isSelected(option) ? <Check className="h-3.5 w-3.5" /> : undefined}
                aria-pressed={isSelected(option)}
                className="max-w-full"
                onClick={() => onChange(isSelected(option) ? null : option)}
              >
                <span className="truncate">{option.name}</span>
              </Chip>
            ))}
            {ranked.rest.length > 0 ? (
              <Popover open={moreOpen} onOpenChange={setMoreOpen}>
                <PopoverTrigger asChild>
                  <Chip size="sm" className="border-dashed text-muted-foreground">
                    {moreLabel}
                  </Chip>
                </PopoverTrigger>
                <PopoverContent className="w-72 p-0" align="start" portalled={false}>
                  <Command>
                    <CommandInput placeholder="Пошук нанесення…" />
                    <CommandList className="max-h-64">
                      <CommandEmpty>Такого нанесення немає</CommandEmpty>
                      <CommandGroup>
                        {ranked.rest.map((option) => (
                          <CommandItem
                            key={option.id}
                            value={option.name}
                            onSelect={() => {
                              onChange(option);
                              setMoreOpen(false);
                            }}
                          >
                            {option.name}
                          </CommandItem>
                        ))}
                      </CommandGroup>
                    </CommandList>
                  </Command>
                </PopoverContent>
              </Popover>
            ) : null}
          </div>
        )}
      </div>
    </PropRow>
  );
}

type DesignTaskPrintMethodRowProps = {
  teamId: string | null;
  value: string | null;
  disabled?: boolean;
  onSave: (next: DesignTaskPrintMethodOption | null) => Promise<boolean>;
};

/**
 * Рядок над ТЗ на сторінці задачі. Вибір одразу зберігається: окремої кнопки
 * «Зберегти» тут нема, як і в сусіднього посилання на товар.
 */
export function DesignTaskPrintMethodRow({ teamId, value, disabled, onSave }: DesignTaskPrintMethodRowProps) {
  const { data, isLoading } = usePrintMethodRows(teamId);
  const [saving, setSaving] = useState(false);
  const options = buildPrintMethodOptions(data ?? [], value);
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <span className="text-3xs font-semibold uppercase tracking-caps text-muted-foreground">Тип нанесення</span>
      <PrintMethodSelect
        value={value}
        options={options}
        loading={isLoading}
        disabled={disabled || saving}
        className="w-auto min-w-48"
        onChange={async (next) => {
          if ((next?.name ?? null) === value) return;
          setSaving(true);
          await onSave(next);
          setSaving(false);
        }}
      />
    </div>
  );
}
