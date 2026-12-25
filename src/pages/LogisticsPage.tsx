import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";

import { useAuth } from "@/auth/AuthProvider";
import { AppSectionLoader } from "@/components/app/AppSectionLoader";
import { usePageHeaderActions } from "@/components/app/usePageHeaderActions";
import { UnifiedPageToolbar } from "@/components/app/headers/UnifiedPageToolbar";
import {
  ToolbarFilterBar,
  ToolbarFilterSelect,
  ToolbarMeta,
  ToolbarSearch,
  ToolbarTabs,
} from "@/components/app/headers/toolbarPrimitives";
import { PageCanvas, PageCanvasBody } from "@/components/canvas/PageCanvas";
import { Plus } from "@/components/icons/appIcons";
import { Button } from "@/components/ui/button";
import { TOOLBAR_ACTION_BUTTON } from "@/components/ui/controlStyles";
import { EmptyStateCard } from "@/components/ui/empty-state-card";
import { LogisticsCosts } from "@/features/logistics/LogisticsCosts";
import { ShipmentSheet } from "@/features/logistics/ShipmentSheet";
import { ShipmentsTable } from "@/features/logistics/ShipmentsTable";
import { refreshTracking, updateShipment } from "@/features/logistics/shipmentQueries";
import {
  CARRIER_LABELS,
  DIRECTION_LABELS,
  availableMonths,
  groupShipments,
  matchesSearch,
  ourCost,
  monthLabel,
  summarizeMonth,
  type Shipment,
} from "@/features/logistics/shipments";
import { useShipments } from "@/features/logistics/useShipments";
import { kyivDay } from "@/features/orders/kyivDate";
import { useOrderRecords } from "@/features/orders/order-list/useOrderRecords";
import { formatOrderMoney } from "@/features/orders/orderRecords";
import { useIsNarrowViewport } from "@/hooks/useIsNarrowViewport";
import { canManageShipments } from "@/lib/permissions";

const ALL = "all";
type Tab = "shipments" | "costs";

const filterOptions = (allLabel: string, labels: Record<string, string>) => [
  { value: ALL, label: allLabel },
  ...Object.entries(labels).map(([value, label]) => ({ value, label })),
];

/** «Логістика»: список відправок і витрати за місяць. Дані — tosho.shipments. */
export default function LogisticsPage() {
  const navigate = useNavigate();
  const { teamId, userId, accessRole, jobRole } = useAuth();
  const { shipments, loading, fresh, error, reload } = useShipments(teamId);
  const { records, loading: ordersLoading } = useOrderRecords(teamId, userId);
  const [params, setParams] = useSearchParams();
  const tab: Tab = params.get("tab") === "costs" ? "costs" : "shipments";

  const isNarrow = useIsNarrowViewport();
  const today = kyivDay();
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [search, setSearch] = useState("");
  const [direction, setDirection] = useState(ALL);
  const [carrier, setCarrier] = useState(ALL);
  const [month, setMonth] = useState(() => today.slice(0, 7));
  const [sheet, setSheet] = useState<{ open: boolean; shipment: Shipment | null }>({ open: false, shipment: null });
  const [busyId, setBusyId] = useState<string | null>(null);
  const [trackingFailed, setTrackingFailed] = useState(false);

  const orders = useMemo(() => records.filter((record) => record.source === "stored"), [records]);
  const orderById = useMemo(() => new Map(orders.map((record) => [record.id, record])), [orders]);

  // Нову пошту питаємо раз на відкриття; що й коли питали — пам'ятає сам рядок.
  const trackedRef = useRef(false);
  useEffect(() => {
    // Лише зі свіжих рядків: у запам'ятаних можуть бути вже виправлені кимось номер чи ціна.
    if (!shipments || !fresh || trackedRef.current) return;
    trackedRef.current = true;
    void refreshTracking(shipments, kyivDay())
      .then((changed) => {
        setNowMs(Date.now());
        if (changed) return reload();
      })
      .catch(() => setTrackingFailed(true));
  }, [shipments, fresh, reload]);

  const deferredSearch = useDeferredValue(search);
  const filtered = useMemo(
    () =>
      (shipments ?? []).filter((item) => {
        if (direction !== ALL && item.direction !== direction) return false;
        if (carrier !== ALL && item.carrier !== carrier) return false;
        const order = item.orderId ? orderById.get(item.orderId) : undefined;
        return matchesSearch(
          [item.title, item.destination, item.ttnNumber, item.notes, order?.quoteNumber, order?.customerName],
          deferredSearch
        );
      }),
    [shipments, direction, carrier, deferredSearch, orderById]
  );
  const groups = useMemo(() => groupShipments(filtered, today, nowMs), [filtered, today, nowMs]);
  const months = useMemo(() => availableMonths(shipments ?? [], today.slice(0, 7)), [shipments, today]);
  const monthTotal = useMemo(() => summarizeMonth(shipments ?? [], today.slice(0, 7)).total, [shipments, today]);

  const ready = Boolean(shipments);
  const openNew = useCallback(() => setSheet({ open: true, shipment: null }), []);
  const setTab = useCallback(
    (value: Tab) => setParams(value === "costs" ? { tab: "costs" } : {}, { replace: true }),
    [setParams]
  );
  const activeFilters = [direction, carrier].filter((value) => value !== ALL).length;
  const resetFilters = useCallback(() => {
    setDirection(ALL);
    setCarrier(ALL);
    setSearch("");
  }, []);

  const tabs = useMemo(
    () => (
      <ToolbarTabs<Tab>
        ariaLabel="Розділи логістики"
        items={[
          { value: "shipments", label: "Відправки" },
          { value: "costs", label: "Витрати" },
        ]}
        value={tab}
        onValueChange={setTab}
      />
    ),
    [tab, setTab]
  );
  const headerActions = useMemo(() => {
    const monthSelect = (
      <ToolbarFilterSelect
        ariaLabel="Місяць"
        value={month}
        onValueChange={setMonth}
        className="w-full sm:w-[190px]"
        options={months.map((value) => ({ value, label: monthLabel(value) }))}
      />
    );
    return (
      <UnifiedPageToolbar
        mobileCompact
        mobileFilterCount={activeFilters}
        mobilePrimary={
          <Button type="button" size="icon" className="h-11 w-11 shrink-0" aria-label="Нова відправка" onClick={openNew} disabled={!ready}>
            <Plus className="h-4 w-4" />
          </Button>
        }
        topLeft={isNarrow ? undefined : tabs}
        topRight={
          <Button onClick={openNew} disabled={!ready} className={TOOLBAR_ACTION_BUTTON}>
            <Plus className="h-4 w-4" />
            Нова відправка
          </Button>
        }
        search={
          tab === "shipments" ? (
            <ToolbarSearch value={search} onChange={setSearch} placeholder="Замовлення, клієнт, ТТН..." />
          ) : (
            monthSelect
          )
        }
        filters={
          tab === "shipments" ? (
            <ToolbarFilterBar>
              <ToolbarFilterSelect
                label="Напрям"
                value={direction}
                onValueChange={setDirection}
                neutralValue={ALL}
                options={filterOptions("Усі напрями", DIRECTION_LABELS)}
              />
              <ToolbarFilterSelect
                label="Перевізник"
                value={carrier}
                onValueChange={setCarrier}
                neutralValue={ALL}
                options={filterOptions("Усі перевізники", CARRIER_LABELS)}
              />
            </ToolbarFilterBar>
          ) : undefined
        }
        meta={
          tab === "shipments" ? (
            <ToolbarMeta
              count={filtered.length}
              unit={["відправка", "відправки", "відправок"]}
              extra={
                activeFilters > 0 || Boolean(search)
                  ? `на ${formatOrderMoney(filtered.reduce((sum, item) => sum + ourCost(item), 0), "UAH")}`
                  : `${formatOrderMoney(monthTotal, "UAH")} цього місяця`
              }
              onReset={resetFilters}
              showReset={activeFilters > 0 || Boolean(search)}
              loading={loading}
            />
          ) : undefined
        }
      />
    );
  }, [tab, tabs, isNarrow, month, months, activeFilters, openNew, ready, search, direction, carrier, filtered, monthTotal, resetFilters, loading]);
  usePageHeaderActions(headerActions, [headerActions]);

  const advance = async (item: Shipment) => {
    setBusyId(item.id);
    try {
      const day = kyivDay();
      const toTransit = item.status === "to_send";
      await updateShipment(
        item.id,
        toTransit
          ? { status: "in_transit", shipped_on: day }
          : { status: "received", shipped_on: item.shippedOn ?? day, received_on: day }
      );
      await reload();
      toast.success(toTransit ? "Відправлено" : "Отримано");
    } catch (advanceError) {
      toast.error(advanceError instanceof Error ? advanceError.message : "Не вдалося змінити стан");
    } finally {
      setBusyId(null);
    }
  };

  const openOrder = (orderId: string) => navigate(`/orders/production/${orderId}?tab=delivery`);

  let content;
  if (loading) content = <AppSectionLoader label="Готуємо відправки..." variant="table" />;
  else if (error)
    content = (
      <EmptyStateCard
        badgeLabel="Помилка"
        tone="danger"
        title={error.message}
        description="Перевір інтернет і спробуй ще раз."
        actionLabel="Спробувати ще раз"
        onAction={() => void reload()}
      />
    );
  else if (!shipments)
    content = (
      <EmptyStateCard
        badgeLabel="Оновлюємо CRM"
        title="Розділ запрацює за кілька хвилин"
        description="База ще оновлюється. Онови сторінку трохи згодом."
      />
    );
  else if (tab === "costs")
    content = <LogisticsCosts shipments={shipments} month={month} orderById={orderById} onOpenOrder={openOrder} />;
  else if (shipments.length === 0)
    content = (
      <EmptyStateCard
        badgeLabel="Відправки"
        title="Відправок ще немає"
        description="Додай першу: що, куди й чим веземо. ТТН, створені в замовленнях, з'являться тут самі."
        actionLabel="Нова відправка"
        onAction={openNew}
      />
    );
  else if (groups.length === 0)
    content = (
      <EmptyStateCard
        badgeLabel="Нічого не знайдено"
        title="За цими фільтрами відправок немає"
        actionLabel="Скинути фільтри"
        onAction={resetFilters}
      />
    );
  else
    content = (
      <ShipmentsTable
        groups={groups}
        orderById={orderById}
        today={today}
        nowMs={nowMs}
        busyId={busyId}
        onOpen={(shipment) => setSheet({ open: true, shipment })}
        onAdvance={(shipment) => void advance(shipment)}
        onOpenOrder={openOrder}
      />
    );

  return (
    <PageCanvas>
      <PageCanvasBody className="space-y-3 py-3 pb-24 md:pb-6">
        {/* На телефоні смуга дій ховає вкладки в аркуш фільтрів — тут вони на виду. */}
        {isNarrow ? <div className="px-4">{tabs}</div> : null}
        {trackingFailed && tab === "shipments" ? (
          <p className="px-5 text-xs text-muted-foreground max-md:px-4">
            Нова пошта зараз не відповідає, статуси посилок можуть бути застарілі.
          </p>
        ) : null}
        {content}
      </PageCanvasBody>
      {teamId ? (
        <ShipmentSheet
          open={sheet.open}
          onOpenChange={(open) => setSheet((current) => ({ ...current, open }))}
          teamId={teamId}
          shipment={sheet.shipment}
          orders={orders}
          ordersLoading={ordersLoading}
          canDelete={sheet.shipment?.createdBy === userId || canManageShipments(accessRole, jobRole)}
          onSaved={() => void reload()}
        />
      ) : null}
    </PageCanvas>
  );
}
