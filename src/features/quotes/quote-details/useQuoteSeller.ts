import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { listOrderLegalEntities, type OrderLegalEntityOption } from "@/features/orders/orderLegalEntityQueries";
import { fetchQuoteSellerIds, saveQuoteSeller } from "@/features/quotes/quoteSeller";

/**
 * Юр. особа-продавець прорахунку — один стан на шапку картки й вікно
 * надсилання, щоб вибір в одному місці одразу був видний в іншому.
 */
export type QuoteSellerState = {
  options: OrderLegalEntityOption[];
  sellerId: string | null;
  /** Поле є: колонка в базі існує і в довіднику є хоч одна юрособа. */
  available: boolean;
  saving: boolean;
  choose: (sellerId: string) => Promise<boolean>;
};

export function useQuoteSeller(teamId: string | null | undefined, quoteId: string | null | undefined): QuoteSellerState {
  const [options, setOptions] = useState<OrderLegalEntityOption[]>([]);
  const [sellerId, setSellerId] = useState<string | null>(null);
  const [columnReady, setColumnReady] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!teamId || !quoteId) return;
    let cancelled = false;
    void Promise.all([
      listOrderLegalEntities(teamId).catch(() => [] as OrderLegalEntityOption[]),
      fetchQuoteSellerIds([quoteId]).catch(() => null),
    ]).then(([nextOptions, ids]) => {
      if (cancelled) return;
      setOptions(nextOptions);
      setColumnReady(ids !== null);
      setSellerId(ids?.get(quoteId) ?? null);
    });
    return () => {
      cancelled = true;
    };
  }, [quoteId, teamId]);

  const choose = useCallback(
    async (next: string) => {
      if (!teamId || !quoteId) return false;
      if (next === sellerId) return true;
      const previous = sellerId;
      setSellerId(next);
      setSaving(true);
      try {
        await saveQuoteSeller({ teamId, quoteId, sellerId: next });
        return true;
      } catch (error: unknown) {
        setSellerId(previous);
        toast.error("Не вдалося зберегти продавця", {
          description: error instanceof Error ? error.message : undefined,
        });
        return false;
      } finally {
        setSaving(false);
      }
    },
    [quoteId, sellerId, teamId]
  );

  return { options, sellerId, available: columnReady && options.length > 0, saving, choose };
}
