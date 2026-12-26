import { useCallback } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { listShipments } from "./shipmentQueries";

const shipmentsKey = (teamId: string | null | undefined) => ["shipments", teamId ?? "none"];

/**
 * Відправки: без `orderId` — усі, один кеш на розділ, список замовлень і
 * «Фінанси»; з `orderId` — лише цього замовлення. `reload` оновлює і ті, і ті.
 */
export function useShipments(teamId: string | null | undefined, orderId?: string) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: orderId ? [...shipmentsKey(teamId), orderId] : shipmentsKey(teamId),
    enabled: Boolean(teamId),
    refetchOnMount: "always",
    queryFn: () => listShipments(teamId!, orderId),
  });
  const reload = useCallback(
    () => queryClient.invalidateQueries({ queryKey: shipmentsKey(teamId) }),
    [queryClient, teamId]
  );
  return {
    /** undefined — ще вантажиться; null — таблиці ще немає. */
    shipments: query.data,
    loading: query.isPending,
    /** false — поки що показуємо запам'ятане, свіже ще їде. */
    fresh: query.isFetchedAfterMount,
    error: query.error,
    reload,
  };
}
