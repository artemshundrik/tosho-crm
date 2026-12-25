import * as React from "react";
import { toast } from "sonner";

import { summarizeMonth, type Shipment } from "@/features/logistics/shipments";
import { useShipments } from "@/features/logistics/useShipments";

const NONE: Shipment[] = [];

/** Стаття, за якою логістику вносили руками до появи розділу. */
export const isLogisticsCategory = (category: { name: string } | undefined) =>
  category?.name.trim().toLowerCase() === "логістика";

/**
 * Витрати на логістику вибраного й попереднього місяця — з відправок розділу
 * «Логістика». У finance_expenses їх не копіюємо, тож сума завжди та сама.
 */
export function useFinanceLogistics(teamId: string | null, month: string, prevMonth: string) {
  const { shipments: data, loading, error } = useShipments(teamId);
  const shipments = data ?? NONE;
  React.useEffect(() => {
    if (!error) return;
    toast.error("Витрати на логістику не завантажились", {
      description: "Сума за місяць зараз без них. Онови сторінку.",
    });
  }, [error]);
  return React.useMemo(() => {
    const summary = summarizeMonth(shipments, month);
    // Секція місяця: відправки, за які платить клієнт, — не наша витрата.
    const count = summary.count - summary.paidByClient;
    const label = "Логістика (відправки)";
    return {
      loading,
      hasShipments: shipments.length > 0,
      summary,
      prevTotal: summarizeMonth(shipments, prevMonth).total,
      sections:
        count > 0
          ? [{ key: "logistics", label, legend: label, items: [], count, total: summary.total, perMonth: false }]
          : [],
    };
  }, [shipments, loading, month, prevMonth]);
}
