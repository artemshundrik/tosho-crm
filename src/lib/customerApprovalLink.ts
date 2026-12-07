import type { CommercialDocument } from "@/features/quotes/commercial-document/document";
import { supabase } from "@/lib/supabaseClient";

/**
 * Онлайн-погодження: посилання tosho.pro/a/<code> для замовника.
 *
 * Сервер (netlify/functions/customer-approval.ts) сам перевіряє доступ до
 * прорахунку, задачі й файлів, тож тут лише зібрати знімок того, що побачить
 * замовник, і віддати помилку людською мовою.
 */

export type ApprovalFileInput = {
  bucket: "attachments";
  path: string;
  name: string;
  outputId?: string;
  outputKind?: "visualization" | "layout";
};

export type ApprovalOfferInput = {
  currency?: string;
  validUntil?: string;
  sellerName?: string;
  managerPhone?: string;
  managerEmail?: string;
  items: Array<{
    id: string;
    position: number;
    name: string;
    description?: string;
    methodsSummary?: string;
    placementSummary?: string;
    unit?: string;
    imageUrl?: string;
    runs: Array<{ id: string; qty: number; unitPrice: number; lineTotal: number }>;
  }>;
};

export type CustomerApprovalInput = {
  quoteId?: string;
  designTaskId?: string;
  title: string;
  customerName?: string;
  versionLabel?: string;
  files: ApprovalFileInput[];
  offer?: ApprovalOfferInput;
};

export type CustomerApprovalResult =
  | { ok: true; url: string; quoteStatusChanged: boolean }
  | { ok: false; error: string };

const clip = (value: string | null | undefined, max: number) => (value ?? "").trim().slice(0, max);

export async function createCustomerApprovalLink(input: CustomerApprovalInput): Promise<CustomerApprovalResult> {
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return { ok: false, error: "Сесія завершилась — увійдіть ще раз." };
    const response = await fetch("/.netlify/functions/customer-approval", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ ...input, title: clip(input.title, 200) || "Погодження" }),
    });
    const payload = (await response.json().catch(() => ({}))) as {
      url?: string;
      error?: string;
      quoteStatusChanged?: boolean;
    };
    if (!response.ok || !payload.url) {
      if (response.status === 403) return { ok: false, error: "Немає доступу до цього прорахунку чи файлів." };
      return { ok: false, error: payload.error || "Не вдалося створити посилання." };
    }
    return { ok: true, url: payload.url, quoteStatusChanged: Boolean(payload.quoteStatusChanged) };
  } catch (error) {
    console.warn("Failed to create customer approval link", error);
    return { ok: false, error: "Немає зв'язку з сервером. Спробуйте ще раз." };
  }
}

/** Знімок пропозиції з уже зібраного КП: ті самі позиції, тиражі й ціни, що в PDF. */
export function approvalOfferFromDocument(doc: CommercialDocument): ApprovalOfferInput {
  return {
    currency: clip(doc.currency, 8) || "грн",
    validUntil: clip(doc.validUntil, 60) || undefined,
    sellerName: clip(doc.seller?.name, 200) || undefined,
    managerPhone: clip(doc.manager?.phone, 40) || undefined,
    managerEmail: clip(doc.manager?.email, 120) || undefined,
    items: doc.sections
      .flatMap((section) => section.items)
      .filter((item) => item.runs.length > 0)
      .slice(0, 60)
      .map((item) => ({
        id: item.id,
        position: item.position,
        name: clip(item.name, 300) || "Позиція",
        description: clip(item.description, 600),
        methodsSummary: clip(item.methodsSummary, 400),
        placementSummary: clip(item.placementSummary, 400),
        unit: clip(item.unit, 20) || "шт",
        imageUrl: clip(item.imageUrl, 2048),
        runs: item.runs.slice(0, 12).map((run) => ({
          id: run.id,
          qty: run.qty,
          unitPrice: run.unitPrice,
          lineTotal: run.lineTotal,
        })),
      })),
  };
}

/**
 * Візуали з КП разом із дизайн-задачею, з якої вони прийшли: тоді рішення
 * замовника посуне й задачу («Затверджено» або «Правки»), а не лише прорахунок.
 */
export async function approvalFilesForQuote(
  quoteId: string,
  doc: CommercialDocument
): Promise<{ files: ApprovalFileInput[]; designTaskId?: string }> {
  const visuals = doc.sections
    .flatMap((section) => section.visualizations)
    .filter((visual) => visual.storage?.bucket === "attachments" && visual.storage.path);
  if (visuals.length === 0) return { files: [] };

  const { data } = await supabase
    .from("activity_log")
    .select("id,metadata,created_at")
    .eq("action", "design_task")
    .eq("entity_id", quoteId)
    .order("created_at", { ascending: false });
  type OutputRow = { id?: unknown; storage_path?: unknown; output_kind?: unknown };
  const tasks = ((data ?? []) as Array<{ id: string; metadata?: { design_output_files?: unknown } | null }>).map(
    (row) => ({
      id: row.id,
      outputs: (Array.isArray(row.metadata?.design_output_files) ? row.metadata.design_output_files : []) as OutputRow[],
    })
  );
  const paths = new Set(visuals.map((visual) => visual.storage!.path));
  const best = tasks
    .map((task) => ({ task, hits: task.outputs.filter((output) => paths.has(String(output.storage_path ?? ""))).length }))
    .sort((left, right) => right.hits - left.hits)[0];
  const task = best && best.hits > 0 ? best.task : null;

  const files = visuals.slice(0, 30).map((visual) => {
    const output = task?.outputs.find((entry) => entry.storage_path === visual.storage!.path);
    const kind = output?.output_kind === "layout" ? "layout" : "visualization";
    return {
      bucket: "attachments" as const,
      path: visual.storage!.path,
      name: clip(visual.name, 255) || "Макет",
      ...(output && typeof output.id === "string" ? { outputId: output.id.slice(0, 80), outputKind: kind } : {}),
    } satisfies ApprovalFileInput;
  });
  return { files, designTaskId: task?.id };
}

/** Копіює посилання; у старих браузерах і без HTTPS буфер недоступний — тоді false. */
export async function copyApprovalLink(url: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(url);
    return true;
  } catch {
    return false;
  }
}
