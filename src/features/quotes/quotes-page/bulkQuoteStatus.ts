import { setQuoteStatus } from "@/lib/setQuoteStatus";
import { QuoteZeroCostError } from "@/lib/quoteZeroCost";
import { notifyQuoteInitiatorOnStatusChange } from "@/lib/workflowNotifications";

/**
 * Масова зміна статусу прорахунків зі списку.
 *
 * allSettled, а не all (REQ-289): один прорахунок без собівартості, якого база
 * не пустила, не має зривати решту й лишати список у незрозумілому стані —
 * людина бачить, скільки змінилось і які номери ні та чому.
 */
export async function runBulkQuoteStatus(params: {
  ids: string[];
  nextStatus: string;
  actorUserId: string | null;
  numberOf: (id: string) => string;
  onChanged: (id: string) => void;
}): Promise<{ failedIds: string[]; failure: { title: string; description: string } | null }> {
  const results = await Promise.allSettled(
    params.ids.map(async (id) => {
      await setQuoteStatus({ quoteId: id, status: params.nextStatus });
      try {
        await notifyQuoteInitiatorOnStatusChange({ quoteId: id, toStatus: params.nextStatus, actorUserId: params.actorUserId });
      } catch (notifyError) {
        console.warn("Failed to notify quote initiator about status change", notifyError);
      }
      params.onChanged(id);
    })
  );
  const failed = params.ids.flatMap((id, index) => {
    const result = results[index];
    return result.status === "rejected" ? [{ id, zeroCost: result.reason instanceof QuoteZeroCostError }] : [];
  });
  if (failed.length === 0) return { failedIds: [], failure: null };
  const numbers = (list: typeof failed) => list.map((entry) => params.numberOf(entry.id)).join(", ");
  const zeroCost = failed.filter((entry) => entry.zeroCost);
  const other = failed.filter((entry) => !entry.zeroCost);
  return {
    failedIds: failed.map((entry) => entry.id),
    failure: {
      title: `Змінено ${params.ids.length - failed.length}, не змінено ${failed.length}`,
      description: [
        zeroCost.length > 0 ? `${numbers(zeroCost)} — немає собівартості, попросіть проєктного менеджера внести її.` : "",
        other.length > 0 ? `${numbers(other)} — не вдалося змінити статус.` : "",
      ].filter(Boolean).join(" "),
    },
  };
}
