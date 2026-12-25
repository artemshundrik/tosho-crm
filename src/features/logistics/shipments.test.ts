import { describe, expect, it } from "vitest";
import {
  attentionReason,
  clearTtnFill,
  costMonth,
  emptyShipmentForm,
  fillFromTtn,
  groupShipments,
  logisticsSpent,
  matchesSearch,
  monthLabel,
  npDay,
  orderSpend,
  previousMonth,
  shipmentsToTrack,
  statusFromNpCode,
  summarizeMonth,
  trackingPatch,
  validateShipment,
  withDirection,
  withStatus,
  type Shipment,
} from "./shipments";

const TODAY = "2026-12-25";
const NOW = Date.parse("2026-12-25T10:00:00Z");

const shipment = (patch: Partial<Shipment> = {}): Shipment => ({
  id: "s1",
  orderId: "o1",
  direction: "client",
  title: "Чашки",
  destination: null,
  carrier: "nova_poshta",
  ttnNumber: null,
  status: "to_send",
  dueOn: null,
  shippedOn: null,
  receivedOn: null,
  cost: 100,
  payer: "company",
  paidOn: null,
  notes: null,
  trackingStatus: null,
  trackingCode: null,
  trackingChangedAt: null,
  trackingCheckedAt: null,
  createdBy: null,
  createdAt: "2026-12-20T10:00:00Z",
  updatedAt: "2026-12-20T10:00:00Z",
  ...patch,
});

describe("витрати за місяць", () => {
  it("не рахує скасовані й ті, що оплачує клієнт", () => {
    const summary = summarizeMonth(
      [
        shipment({ cost: 100, paidOn: TODAY }),
        shipment({ cost: 250, carrier: "taxi" }),
        shipment({ cost: 900, status: "cancelled" }),
        shipment({ cost: 500, payer: "client" }),
        shipment({ cost: null }),
      ],
      "2026-12"
    );
    expect(summary).toMatchObject({ total: 350, unpaid: 250, count: 4, paidByClient: 1, withoutCost: 1 });
    expect(summary.byCarrier).toEqual([{ id: "taxi", total: 250 }, { id: "nova_poshta", total: 100 }]);
  });

  it("місяць бере з дня відправлення, а не створення", () => {
    expect(costMonth(shipment({ shippedOn: "2026-11-30" }))).toBe("2026-11");
    expect(costMonth(shipment({ dueOn: "2027-01-02" }))).toBe("2027-01");
    // 23:30 UTC 31 грудня — у Києві вже січень.
    expect(costMonth(shipment({ createdAt: "2026-12-31T23:30:00Z" }))).toBe("2027-01");
  });

  it("порівнює із закладеним усе замовлення, а не лише місяць", () => {
    const list = [shipment({ shippedOn: "2026-11-10", cost: 300 }), shipment({ shippedOn: "2026-12-10", cost: 200 }), shipment({ orderId: null, cost: 50 })];
    expect(summarizeMonth(list, "2026-12").orders).toEqual([
      { orderId: "o1", count: 1, spent: 200, spentTotal: 500 },
      { orderId: null, count: 1, spent: 50, spentTotal: 0 },
    ]);
  });

  it("замовлення без відомої ціни не показує як нуль", () => {
    expect(orderSpend([shipment({ cost: null })]).has("o1")).toBe(false);
    expect(orderSpend([shipment({ cost: 0 })]).get("o1")).toBe(0);
  });

  it("місяці", () => {
    expect(previousMonth("2026-01")).toBe("2025-12");
    expect(monthLabel("2026-12")).toBe("Грудень 2026");
  });
});

describe("увага й групи", () => {
  it("помічає прострочені, проблемні й незабрані", () => {
    expect(attentionReason(shipment({ dueOn: "2026-12-24" }), TODAY, NOW)).toBe("Прострочено відправку");
    expect(attentionReason(shipment({ dueOn: TODAY }), TODAY, NOW)).toBeNull();
    expect(attentionReason(shipment({ status: "problem" }), TODAY, NOW)).toBeTruthy();
    const waiting = (at: string) => shipment({ status: "in_transit", trackingCode: "7", trackingChangedAt: at });
    expect(attentionReason(waiting("2026-12-21T09:00:00Z"), TODAY, NOW)).toBe("Не забирають уже 4 дн.");
    expect(attentionReason(waiting("2026-12-24T09:00:00Z"), TODAY, NOW)).toBeNull();
  });

  it("групує за терміновістю, без дати — внизу", () => {
    const groups = groupShipments(
      [shipment({ id: "a" }), shipment({ id: "b", dueOn: "2026-12-26" }), shipment({ id: "c", dueOn: "2026-12-01" }), shipment({ id: "d", status: "received" })],
      TODAY,
      NOW
    );
    expect(groups.map((group) => [group.key, group.items.map((item) => item.id)])).toEqual([
      ["attention", ["c"]],
      ["to_send", ["b", "a"]],
      ["received", ["d"]],
    ]);
  });
});

describe("Нова пошта", () => {
  it("питає лише незавершені накладні й не частіше ніж раз на пів години", () => {
    const base = { ttnNumber: "20450000000001", status: "in_transit" } as const;
    expect(
      shipmentsToTrack(
        [
          shipment({ id: "ask", ...base }),
          shipment({ id: "fresh", ...base, trackingCheckedAt: "2026-12-25T09:50:00Z" }),
          shipment({ id: "done", ...base, status: "received" }),
          shipment({ id: "taxi", ...base, carrier: "taxi" }),
          shipment({ id: "no-ttn" }),
        ],
        NOW
      ).map((item) => item.id)
    ).toEqual(["ask"]);
  });

  it("невідомий код стану не міняє", () => {
    expect(statusFromNpCode("9")).toBe("received");
    expect(statusFromNpCode("3")).toBeNull();
  });
});

describe("форма", () => {
  const form = (patch = {}) => ({ ...emptyShipmentForm(TODAY), title: "Чашки", ...patch });

  it("вимагає назву й правильну ТТН", () => {
    expect(validateShipment(form(), TODAY)).toEqual({});
    expect(validateShipment(form({ title: "  " }), TODAY)).toHaveProperty("title");
    expect(validateShipment(form({ ttnNumber: "123" }), TODAY)).toHaveProperty("ttnNumber");
    expect(validateShipment(form({ ttnNumber: "20 4500 0000 0001" }), TODAY)).toEqual({});
    expect(validateShipment(form({ ttnNumber: "UK-1", carrier: "cargo" }), TODAY)).toEqual({});
  });

  it("не приймає майбутніх дат і отримання раніше за відправлення", () => {
    expect(validateShipment(form({ shippedOn: "2026-12-26" }), TODAY)).toHaveProperty("shippedOn");
    expect(validateShipment(form({ shippedOn: "2026-12-20", receivedOn: "2026-12-19" }), TODAY)).toHaveProperty("receivedOn");
  });

  it("стан сам ставить дати", () => {
    expect(withStatus(form(), "received", TODAY)).toMatchObject({ shippedOn: TODAY, receivedOn: TODAY });
    expect(withStatus(form({ shippedOn: TODAY }), "to_send", TODAY).shippedOn).toBe("");
  });
});

it("пошук знаходить ТТН, набрану з пробілами", () => {
  expect(matchesSearch(["20450000000001"], "2045 0000")).toBe(true);
  expect(matchesSearch(["Чашки", null], "футболки")).toBe(false);
});

it("витрати за період беруть лише наші відправки цих місяців", () => {
  const items = [
    shipment({ cost: 100, shippedOn: "2026-11-30" }),
    shipment({ cost: 200, shippedOn: "2026-12-01" }),
    shipment({ cost: 400, shippedOn: "2026-12-02", payer: "client" }),
    shipment({ cost: 800, shippedOn: "2027-01-02" }),
  ];
  expect(logisticsSpent(items, "2026-12", "2026-12")).toBe(200);
  expect(logisticsSpent(items, "0000-01", "2026-12")).toBe(300);
});

describe("заповнення за номером ТТН", () => {
  const info = {
    statusCode: "9",
    cost: 95,
    payerType: "Sender",
    destination: "Львів, Відділення №12",
    description: "Чашки",
    shippedAt: "20-12-2026 10:15:00",
    actualDelivery: "2026-12-22 14:00:00",
  };
  const empty = emptyShipmentForm(TODAY);

  it("підставляє ціну, адресу, стан і дати", () => {
    expect(fillFromTtn(empty, info, TODAY).form).toMatchObject({
      title: "Чашки",
      destination: "Львів, Відділення №12",
      cost: 95,
      payer: "company",
      status: "received",
      shippedOn: "2026-12-20",
      receivedOn: "2026-12-22",
    });
  });

  it("вписане руками не перетирає", () => {
    const typed = { ...empty, title: "Моє", destination: "Київ", cost: 0 };
    expect(fillFromTtn(typed, info, TODAY).form).toMatchObject({ title: "Моє", destination: "Київ", cost: 0 });
  });

  it("платника визначає за напрямом", () => {
    const byRecipient = { ...info, payerType: "Recipient" };
    expect(fillFromTtn(empty, byRecipient, TODAY).form.payer).toBe("client");
    expect(fillFromTtn({ ...empty, direction: "supplier" }, byRecipient, TODAY).form.payer).toBe("company");
    expect(fillFromTtn({ ...empty, direction: "supplier" }, info, TODAY).form.payer).toBe("client");
  });

  it("після зміни напряму платника перераховує, вибір людини лишає", () => {
    const { form, fill } = fillFromTtn(empty, { ...info, payerType: "Recipient" }, TODAY);
    expect(withDirection(form, "supplier", "Recipient", fill).form.payer).toBe("company");
    expect(withDirection({ ...form, payer: "company" }, "supplier", "Recipient", fill).form.payer).toBe("company");
    expect(withDirection({ ...form, payer: "company" }, "contractor", "Recipient", fill).form.payer).toBe("company");
    expect(withDirection(empty, "supplier", "", {}).form).toEqual({ ...empty, direction: "supplier" });
  });

  it("фонове оновлення бере дати від НП, а не день відкриття сторінки", () => {
    const late = { ...info, shippedAt: "30-11-2026 18:00:00", actualDelivery: "2026-12-01 10:00:00" };
    expect(trackingPatch(shipment({ cost: null }), late, TODAY)).toEqual({
      cost: 95,
      destination: "Львів, Відділення №12",
      status: "received",
      shipped_on: "2026-11-30",
      received_on: "2026-12-01",
    });
  });

  it("фонове оновлення не вертає стан назад і не бере чужу ціну", () => {
    const onWay = shipment({ status: "in_transit", cost: null, destination: "Київ" });
    expect(trackingPatch(onWay, { ...info, statusCode: "1", payerType: "Recipient" }, TODAY)).toEqual({});
    expect(trackingPatch(shipment({ destination: "Київ", trackingCode: "9" }), info, TODAY)).toEqual({});
  });

  it("коли номер виправили, прибирає лише підставлене", () => {
    const { form, fill } = fillFromTtn(empty, info, TODAY);
    expect(clearTtnFill(form, fill)).toEqual(empty);
    expect(clearTtnFill({ ...form, cost: 120 }, fill).cost).toBe(120);
  });

  it("дати НП читає в усіх форматах, майбутні й порожні відкидає", () => {
    expect(npDay("10:00 25.12.2026", TODAY)).toBe("2026-12-25");
    expect(npDay("0001-01-01 00:00:00", TODAY)).toBe("");
    expect(npDay("2027-01-01", TODAY)).toBe("");
  });
});
