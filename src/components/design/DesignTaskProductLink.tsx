/**
 * Рядок «Посилання на товар» над ТЗ дизайн-задачі без прорахунку.
 * Є посилання — кнопка, що відкриває сайт, і олівець поруч; немає — тиха
 * кнопка «Додати посилання на товар». Порожнє збереження прибирає посилання.
 */
import { useState } from "react";
import { Check, ExternalLink, Link2, PencilLine, X } from "@/components/icons/appIcons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DesignTaskProductCard } from "@/components/design/DesignTaskProductCard";
import type { DesignTaskProduct } from "@/lib/designTaskProduct";
import { readDesignTaskProductUrl, toDesignTaskProductUrl } from "@/lib/designTaskProductUrl";
import { supabase } from "@/lib/supabaseClient";
import type { Json } from "@/lib/database.types";
import { toast } from "sonner";
import { DesignTaskPrintMethodRow } from "@/components/design/DesignTaskPrintMethod";
import { readDesignTaskPrintMethod } from "@/lib/designTaskPrintMethod";

type DesignTaskProductLinkProps = {
  url: string | null;
  disabled?: boolean;
  onSave: (nextUrl: string | null) => Promise<boolean>;
};

function shortUrl(url: string): string {
  try {
    const parsed = new URL(url);
    const tail = `${parsed.pathname}${parsed.search}`.replace(/\/$/, "");
    return `${parsed.hostname.replace(/^www\./, "")}${tail}`;
  } catch {
    return url;
  }
}

export function DesignTaskProductLink({ url, disabled, onSave }: DesignTaskProductLinkProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const startEditing = () => {
    setDraft(url ?? "");
    setError(null);
    setEditing(true);
  };

  const save = async () => {
    const next = toDesignTaskProductUrl(draft);
    if (draft.trim() && !next) {
      setError("Це не схоже на адресу сайту — напр. avanprint.ua/…");
      return;
    }
    if (next === url) {
      setEditing(false);
      return;
    }
    setSaving(true);
    const ok = await onSave(next);
    setSaving(false);
    if (ok) setEditing(false);
  };

  if (editing) {
    return (
      <div className="space-y-1.5">
        <div className="flex items-center gap-1.5">
          <Input
            autoFocus
            type="url"
            inputMode="url"
            aria-label="Посилання на товар"
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value);
              setError(null);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                void save();
              } else if (event.key === "Escape") {
                event.preventDefault();
                setEditing(false);
              }
            }}
            placeholder="https://…"
            className="flex-1"
          />
          {/* Тихі значки, а не «Зберегти» кнопкою: просто над полем уже стоїть
              чорна «Правка», і дві однакові кнопки одна під одною сперечались. */}
          <Button
            size="iconSm"
            variant="ghost"
            aria-label="Зберегти посилання"
            title="Зберегти (Enter)"
            onClick={() => void save()}
            disabled={saving}
          >
            <Check className="h-4 w-4" />
          </Button>
          <Button
            size="iconSm"
            variant="ghost"
            className="text-muted-foreground"
            aria-label="Скасувати"
            title="Скасувати (Esc)"
            onClick={() => setEditing(false)}
            disabled={saving}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
        {error ? <div className="text-xs text-destructive">{error}</div> : null}
      </div>
    );
  }

  if (!url) {
    return (
      <Button
        size="sm"
        variant="ghost"
        className="gap-1.5 text-xs text-muted-foreground"
        onClick={startEditing}
        disabled={disabled}
      >
        <Link2 className="h-3.5 w-3.5" />
        Додати посилання на товар
      </Button>
    );
  }

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <span className="text-3xs font-semibold uppercase tracking-caps text-muted-foreground">Товар на сайті</span>
      <Button asChild variant="outline" size="sm" className="min-w-0 max-w-full gap-1.5">
        <a href={url} target="_blank" rel="noopener noreferrer" title={url}>
          <span className="truncate">{shortUrl(url)}</span>
          <ExternalLink className="h-3.5 w-3.5 shrink-0" />
        </a>
      </Button>
      <Button
        size="iconSm"
        variant="ghost"
        className="text-muted-foreground"
        aria-label="Змінити посилання на товар"
        onClick={startEditing}
        disabled={disabled}
      >
        <PencilLine className="h-3.5 w-3.5" />
      </Button>
    </div>
  );
}

type DesignTaskProductSectionProps = {
  product: DesignTaskProduct | null;
  /** Посилання є лише в задач без прорахунку: у прорахункових товар береться з прорахунку. */
  standalone: boolean;
  taskId: string;
  teamId: string | null;
  metadata: Record<string, unknown> | null | undefined;
  locked: boolean;
  /** Що змінилось у metadata після збереження — сторінка вливає це в задачу. */
  onMetadataSaved: (patch: Record<string, unknown>) => void;
};

/**
 * Товар над ТЗ: картка з каталогу (якщо обрано) і посилання на сайт. Живе тут,
 * а не в DesignTaskPage, бо сторінка під ратчетом розміру.
 */
export function DesignTaskProductSection({
  product,
  standalone,
  taskId,
  teamId,
  metadata,
  locked,
  onMetadataSaved,
}: DesignTaskProductSectionProps) {
  const savePatch = async (patch: Record<string, unknown>, errorText: string) => {
    if (!teamId) return false;
    const { error } = await supabase
      .from("activity_log")
      .update({ metadata: { ...(metadata ?? {}), ...patch } as Json })
      .eq("id", taskId)
      .eq("team_id", teamId);
    if (error) {
      toast.error(errorText);
      return false;
    }
    onMetadataSaved(patch);
    return true;
  };
  const save = (nextUrl: string | null) =>
    savePatch({ product_url: nextUrl }, "Не вдалося зберегти посилання на товар");
  const printMethod = readDesignTaskPrintMethod(metadata);

  return (
    <>
      {product ? <DesignTaskProductCard product={product} /> : null}
      {/* У прорахункових задачах нанесення вже є в позиціях прорахунку, тож
          рядок там показуємо, лише якщо тип таки вказали. */}
      {standalone || printMethod ? (
        <DesignTaskPrintMethodRow
          teamId={teamId}
          value={printMethod}
          disabled={locked}
          onSave={(next) =>
            savePatch(
              { print_method: next?.name ?? null, print_method_id: next && !next.id.startsWith("current:") ? next.id : null },
              "Не вдалося зберегти тип нанесення"
            )
          }
        />
      ) : null}
      {standalone ? (
        <DesignTaskProductLink url={readDesignTaskProductUrl(metadata)} disabled={locked} onSave={save} />
      ) : null}
    </>
  );
}
