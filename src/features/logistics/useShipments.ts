import { useCallback } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { listShipments } from "./shipmentQueries";

const shipmentsKey = (teamId: string | null | undefined) => ["shipments", teamId ?? "none"];

/** Усі відправки команди: один кеш на розділ, картку замовлення і список замовлень. */
export function useShipments(teamId: string | null | undefined) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: shipmentsKey(teamId),
    enabled: Boolean(teamId),
    refetchOnMount: "always",
    queryFn: () => listShipments(teamId!),
  });
  const reload = useCallback(
    () => queryClient.invalidateQueries({ queryKey: shipmentsKey(teamId) }),
    [queryClient, teamId]
  );
  return {
    /** undefined — ще вантажиться; null — таблиці ще немає. */
    shipments: query.data,
    loading: query.isPending,
    error: query.error,
    reload,
  };
}
