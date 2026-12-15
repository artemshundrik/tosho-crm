/**
 * Вид товару у вікні «Нова дизайн-задача» — щоб нанесення фільтрувались під
 * товар (Артем, 15.12.2026).
 *
 * Звідки вид, за старшинством:
 *   1. товар обрано з каталогу — його вид;
 *   2. менеджер указав вид руками («змінити» / «вказати вид»);
 *   3. угадано з посилання: назва з пулу постачальників чи зі сторінки →
 *      `resolveGuessedKind` (заміри — у `src/lib/productKindGuess.ts`).
 * Не знаємо — вікно показує найчастіші нанесення, і нічого не блокує.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, Link2, Shirt } from "@/components/icons/appIcons";
import { Input } from "@/components/ui/input";
import { PROP_CONTROL_CLASS, PropRow } from "@/components/design/DesignTaskCreateProps";
import { CreatePrintMethodField } from "@/components/design/DesignTaskPrintMethod";
import type { DesignTaskPrintMethodOption } from "@/lib/designTaskPrintMethod";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/lib/supabaseClient";
import { resolveGuessedKind } from "@/lib/productKindGuess";
import { toDesignTaskProductUrl } from "@/lib/designTaskProductUrl";
import { fetchLinkProductInfo, type LinkProductInfo } from "@/features/quotes/quote-import/useLinkPreviews";

export type CatalogKindWithMethods = {
  id: string;
  name: string;
  typeName: string | null;
  methodNames: string[];
};

async function loadKinds(teamId: string): Promise<CatalogKindWithMethods[]> {
  const [kinds, types, methods] = await Promise.all([
    supabase.schema("tosho").from("catalog_kinds").select("id,name,type_id,sort_order").eq("team_id", teamId),
    supabase.schema("tosho").from("catalog_types").select("id,name").eq("team_id", teamId),
    supabase.schema("tosho").from("catalog_methods").select("kind_id,name").eq("team_id", teamId),
  ]);
  if (kinds.error) throw kinds.error;
  const typeNames = new Map((types.data ?? []).map((row) => [row.id, row.name]));
  const methodsByKind = new Map<string, string[]>();
  for (const row of methods.data ?? []) {
    const list = methodsByKind.get(row.kind_id) ?? [];
    list.push(row.name);
    methodsByKind.set(row.kind_id, list);
  }
  return (kinds.data ?? [])
    .map((row) => ({
      id: row.id,
      name: row.name.trim(),
      typeName: typeNames.get(row.type_id) ?? null,
      methodNames: methodsByKind.get(row.id) ?? [],
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "uk"));
}

export function useCatalogKindsWithMethods(teamId: string | null) {
  return useQuery({
    queryKey: ["design-task-catalog-kinds", teamId],
    queryFn: () => loadKinds(teamId!),
    enabled: !!teamId,
    staleTime: 10 * 60_000,
  });
}

type LinkGuess = { url: string; status: "pending" } | { url: string; status: "done"; info: LinkProductInfo | null };

/**
 * Назва товару за посиланням — з паузою, щоб не бігати на кожну літеру.
 * Відповідь кешує react-query: повернулись до того самого посилання — без запиту.
 */
export function useLinkProductInfo(rawUrl: string): LinkGuess | null {
  const url = toDesignTaskProductUrl(rawUrl);
  const [settledUrl, setSettledUrl] = useState<string | null>(null);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettledUrl(url), 500);
    return () => window.clearTimeout(timer);
  }, [url]);
  const ready = !!url && settledUrl === url;
  const query = useQuery({
    queryKey: ["design-task-link-product", url],
    queryFn: () => fetchLinkProductInfo(url!),
    enabled: ready,
    staleTime: 30 * 60_000,
    retry: false,
  });
  if (!url) return null;
  if (!ready || query.isPending) return { url, status: "pending" };
  return { url, status: "done", info: query.data ?? null };
}

type ProductKindLineProps = {
  kinds: CatalogKindWithMethods[];
  linkGuess: LinkGuess | null;
  /** Вид із товару каталогу — сильніший за все інше, і тоді змінювати тут нічого. */
  catalogKindId: string | null;
  overrideKindId: string | null;
  onOverride: (kindId: string | null) => void;
};

/** Обраний вид товару: каталог → ручний → угаданий з посилання. */
export function pickProductKind(
  kinds: CatalogKindWithMethods[],
  catalogKindId: string | null,
  overrideKindId: string | null,
  linkInfo: LinkProductInfo | null
): {
  kind: CatalogKindWithMethods | null;
  source: "catalog" | "manual" | "link" | null;
} {
  const byId = (id: string | null) => (id ? (kinds.find((kind) => kind.id === id) ?? null) : null);
  const fromCatalog = byId(catalogKindId);
  if (fromCatalog) return { kind: fromCatalog, source: "catalog" };
  const manual = byId(overrideKindId);
  if (manual) return { kind: manual, source: "manual" };
  const guessed = linkInfo ? resolveGuessedKind(kinds, linkInfo.title, linkInfo.category) : null;
  return guessed ? { kind: guessed, source: "link" } : { kind: null, source: null };
}

const NONE = "__none__";

/** Рядок під посиланням: що впізнали й можливість поправити вид. */
export function ProductKindLine({ kinds, linkGuess, catalogKindId, overrideKindId, onOverride }: ProductKindLineProps) {
  const linkInfo = linkGuess?.status === "done" ? linkGuess.info : null;
  const { kind, source } = pickProductKind(kinds, catalogKindId, overrideKindId, linkInfo);
  const [editing, setEditing] = useState(false);
  const options = useMemo(
    () => kinds.filter((entry) => entry.methodNames.length > 0 || entry.id === kind?.id),
    [kinds, kind?.id]
  );

  if (source === "catalog") return null;
  if (!linkGuess && !overrideKindId && !editing) {
    return (
      <button
        type="button"
        className="px-3 text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
        onClick={() => setEditing(true)}
      >
        Вказати вид товару — тоді лишаться тільки його нанесення
      </button>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-1 px-3 pb-1 text-xs">
      {linkGuess?.status === "pending" ? (
        <span className="text-muted-foreground">Упізнаю товар за посиланням…</span>
      ) : null}
      {linkInfo?.title ? (
        <span className="truncate text-muted-foreground" title={linkInfo.title}>
          {linkInfo.title}
        </span>
      ) : null}
      {editing || (linkGuess?.status === "done" && !kind) ? (
        <div className="flex min-w-0 items-center gap-2">
          {!kind && linkGuess?.status === "done" ? (
            <span className="shrink-0 text-muted-foreground">Вид не впізнано:</span>
          ) : null}
          <Select
            value={kind?.id ?? NONE}
            onValueChange={(next) => {
              onOverride(next === NONE ? null : next);
              setEditing(false);
            }}
          >
            <SelectTrigger aria-label="Вид товару" controlSize="sm" className="w-56 max-w-full text-xs">
              <SelectValue placeholder="Оберіть вид" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE} className="text-muted-foreground">
                Не вказано
              </SelectItem>
              {options.map((entry) => (
                <SelectItem key={entry.id} value={entry.id}>
                  {entry.name}
                  {entry.typeName && entry.typeName !== entry.name ? ` · ${entry.typeName}` : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : kind ? (
        <span className="inline-flex w-fit max-w-full flex-wrap items-center gap-x-1.5 gap-y-0.5 rounded-md bg-success-soft px-2 py-1 text-success-foreground">
          {source === "link" ? <Check className="h-3.5 w-3.5 shrink-0" /> : <Shirt className="h-3.5 w-3.5 shrink-0" />}
          <span className="min-w-0 break-words">
            Вид товару: <b>{kind.name}</b>
          </span>
          <button type="button" className="shrink-0 underline underline-offset-2" onClick={() => setEditing(true)}>
            змінити
          </button>
        </span>
      ) : null}
    </div>
  );
}

type CreateProductPrintRowsProps = {
  teamId: string | null;
  productUrl: string;
  onProductUrlChange: (next: string) => void;
  /** Вид товару, обраного з каталогу (рядок «Товар з каталогу» нижче). */
  catalogKindId: string | null;
  /** Рядок «Товар з каталогу» — між посиланням і нанесенням. */
  catalogSlot?: ReactNode;
  printMethod: DesignTaskPrintMethodOption | null;
  onPrintMethodChange: (next: DesignTaskPrintMethodOption | null) => void;
};

/**
 * Товар → нанесення, саме в такому порядку: спершу менеджер дає посилання
 * (чи товар з каталогу), CRM упізнає вид, і нанесення вже відфільтровані.
 */
export function CreateProductPrintRows({
  teamId,
  productUrl,
  onProductUrlChange,
  catalogKindId,
  catalogSlot,
  printMethod,
  onPrintMethodChange,
}: CreateProductPrintRowsProps) {
  const { data: kinds = [] } = useCatalogKindsWithMethods(teamId);
  const linkGuess = useLinkProductInfo(productUrl);
  const [overrideKindId, setOverrideKindId] = useState<string | null>(null);
  const linkInfo = linkGuess?.status === "done" ? linkGuess.info : null;
  const { kind } = pickProductKind(kinds, catalogKindId, overrideKindId, linkInfo);

  return (
    <>
      <PropRow icon={<Link2 />} label="Товар на сайті" htmlFor="standalone-design-product-url">
        <Input
          id="standalone-design-product-url"
          type="url"
          inputMode="url"
          value={productUrl}
          onChange={(event) => {
            onProductUrlChange(event.target.value);
            setOverrideKindId(null);
          }}
          placeholder="Вставте посилання — CRM упізнає товар"
          className={PROP_CONTROL_CLASS}
        />
      </PropRow>
      <div className="grid grid-cols-[minmax(0,8rem)_minmax(0,1fr)] gap-x-2 sm:grid-cols-[minmax(0,9.5rem)_minmax(0,1fr)]">
        <div className="col-start-2 min-w-0">
          <ProductKindLine
            kinds={kinds}
            linkGuess={linkGuess}
            catalogKindId={catalogKindId}
            overrideKindId={overrideKindId}
            onOverride={setOverrideKindId}
          />
        </div>
      </div>
      {catalogSlot}
      <CreatePrintMethodField
        teamId={teamId}
        value={printMethod}
        kind={kind && kind.methodNames.length > 0 ? { name: kind.name, methodNames: kind.methodNames } : null}
        onChange={onPrintMethodChange}
      />
    </>
  );
}
