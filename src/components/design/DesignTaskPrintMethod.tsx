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
import { Printer } from "@/components/icons/appIcons";
import { PROP_CONTROL_CLASS, PropRow } from "@/components/design/DesignTaskCreateProps";
import {
  buildPrintMethodOptions,
  type DesignTaskPrintMethodOption,
} from "@/lib/designTaskPrintMethod";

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
  onChange: (next: DesignTaskPrintMethodOption | null) => void;
};

/** Поле у вікні «Нова дизайн-задача». */
export function CreatePrintMethodField({ teamId, value, onChange }: CreatePrintMethodFieldProps) {
  const { data, isLoading } = usePrintMethodRows(teamId);
  const options = buildPrintMethodOptions(data ?? [], value?.name);
  return (
    <PropRow icon={<Printer />} label="Тип нанесення" htmlFor="standalone-design-print-method">
      <PrintMethodSelect
        id="standalone-design-print-method"
        value={value?.name ?? null}
        options={options}
        loading={isLoading}
        className={PROP_CONTROL_CLASS}
        onChange={onChange}
      />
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
