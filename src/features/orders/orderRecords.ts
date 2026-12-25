import {
  compactOrderItemMetadata,
  parseOrderItemMetadata,
  type OrderItemMetadata,
  type OrderItemMetadataInput,
} from "@/features/orders/orderItemMetadata";
import { DESIGN_STATUS_LABELS, type DesignStatus } from "@/lib/designTaskStatus";
import { parseDesignTaskType, type DesignTaskType } from "@/lib/designTaskType";
import { getNextDesignTaskNumber } from "@/lib/designTaskNumber";
import { withDesignTaskCollaboratorMetadata } from "@/lib/designTaskCollaborators";
import type { Database, Json } from "@/lib/database.types";
import type { OrderApproval, SignatureVia } from "./orderApprovals";
import { loadOrderApprovalsByOrderId } from "./orderApprovalQueries";
import { loadOrderDispatchesByOrderId, type OrderDocumentDispatch } from "./orderDocumentDispatchQueries";
import { externalContractLabel, isCustomerContractActive, type CustomerContract } from "./customerContracts";
import { listCustomerContracts } from "./customerContractsQueries";
import { legalEntityInsertColumns, resolveOrderLegalEntity } from "./orderLegalEntityQueries";
import { fetchQuoteSellerId } from "@/features/quotes/quoteSeller";
import {
  DEFAULT_ORDER_EXECUTOR,
  defaultClosingDocument,
  executorFromSnapshot,
  parseClosingDocument,
  parseItemKind,
  type ClosingDocument,
  type OrderExecutor,
  type OrderItemKind,
} from "./orderExecutor";
import {
  formatCustomerLegalEntityTitle,
  isVatPayerRate,
  parseCustomerLegalEntities,
} from "@/lib/customerLegalEntities";
import { supabase } from "@/lib/supabaseClient";
import {
  describeOrderItemConflict,
  discardEmptyOrder,
  loadForeignOrderQuotes,
  loadOrderAppendTargets,
  loadOrderedQuoteItemNumbers,
  roundMoney,
  toOrderItemPayload,
  type OrderAppendTarget,
} from "./orderQuoteLinks";
import { getNextOrderNumber } from "./orderNumbers";
import { resolveOrderRequisites } from "./orderRequisites";
import {
  listQuoteRunsForQuotes,
  listCatalogModelsByIds,
  listQuoteItemsForQuotes,
  listQuotesByIds,
  listQuotes,
  type CatalogModelLookupRow,
  type QuoteItemExportRow,
  type QuoteListRow,
  type QuoteRun,
} from "@/lib/toshoApi";
import { needsApprovedRunChoice, pickApprovedRun } from "@/lib/quoteRuns";
import { isQuoteItemIncluded } from "@/lib/quoteItemApproval";
import { collectRunsForItem, getPlannedLogistics, getRunLineTotal, getRunUnitPrice } from "@/features/orders/orderItemPricing";
import { formatQuoteItemMethodsSummary } from "@/features/orders/quoteItemMethodsSummary";
import {
  PAYMENT_METHOD_LABELS,
  type BalanceDaysKind,
  customerRequiresDocuments,
  isCashlessPaymentMethod,
  normalizeBalanceDaysKind,
  normalizePaymentMethodId,
  resolveOrderPaymentMethod,
} from "./paymentRules";
import { buildDerivedReadinessSteps, getReadinessColumn } from "./orderReadiness";
import { isLayoutApprovedByTask, isVisualizationApprovedByTask, isVisualizationPending } from "./orderVisualGate";
import { normalizeUnitLabel } from "@/lib/units";
import { isMissingOrdersColumnMessage, isMissingOrdersRelationMessage } from "./ordersSchemaErrors";
import { listStoredOrderItems } from "./storedOrderItems";
import { parseSpecTemplate, type SpecTemplate } from "./specTemplate";
import { listViewerWorkspaceMembers } from "@/lib/workspaceMemberDirectory";

type CustomerContact = {
  name?: string;
  position?: string;
  phone?: string;
  email?: string;
  birthday?: string;
  telegram?: string;
};

type CustomerRecord = {
  id: string;
  name?: string | null;
  legal_name?: string | null;
  logo_url?: string | null;
  contacts?: CustomerContact[] | null;
  contact_phone?: string | null;
  contact_email?: string | null;
  tax_id?: string | null;
  iban?: string | null;
  signatory_name?: string | null;
  signatory_position?: string | null;
  legal_entities?: unknown;
  payment_type?: string | null;
};

type LeadRecord = {
  id: string;
  company_name?: string | null;
  legal_name?: string | null;
  logo_url?: string | null;
  email?: string | null;
  phone_numbers?: string[] | null;
  signatory_name?: string | null;
  signatory_position?: string | null;
};

type DesignTaskSnapshot = {
  status: DesignStatus;
  type: DesignTaskType | null;
  hasSelectedVisualization: boolean;
  hasSelectedLayout: boolean;
  hasLegacySelectedOutput: boolean;
  approvedVisualizationFiles: OrderDesignAsset[];
  approvedLayoutFiles: OrderDesignAsset[];
};

export type OrderDesignAsset = {
  id: string;
  kind: "file" | "link";
  label: string;
  url: string | null;
  mimeType?: string | null;
  createdAt?: string | null;
  storageBucket?: string | null;
  storagePath?: string | null;
};

/**
 * ЦІНА ДЛЯ ЗАМОВЛЕННЯ — ПРОДАЖНА, А НЕ СОБІВАРТІСТЬ.
 *
 * Тут два роки жила формула `model + print + логістика` — тобто рівно те, у що
 * товар обходиться НАМ. Націнку (валовий прибуток під заробіток менеджера,
 * постійні витрати, ПДВ) вона не бачила зовсім, і замовлення, рахунок та
 * специфікація виходили за собівартістю. Заміряно на проді 25.08.2026:
 * TS-0726-0013 — 74 300 ₴ замість 152 300 ₴, TS-0526-0024 — 35 184 ₴ замість
 * 69 504 ₴.
 *
 * Той самий баг уже ловили в КП (коміт e715f29, 24.06.2026) — тоді полагодили
 * КП, а шлях у замовлення лишили. Тому рахунок тепер один на всіх:
 * `getRunSalePricingFromRun` із `src/lib/quoteRuns.ts`, і власної арифметики
 * грошей у цьому файлі більше немає.
 */
const parseStringArray = (value: unknown) =>
  Array.isArray(value)
    ? value.map((entry) => (typeof entry === "string" ? entry.trim() : "")).filter((entry): entry is string => !!entry)
    : [];

const getSelectedOutputIds = (
  metadata: Record<string, unknown>,
  kind?: "visualization" | "layout"
) => {
  if (kind) {
    const idsKey = kind === "visualization" ? "selected_visual_output_file_ids" : "selected_layout_output_file_ids";
    const idKey = kind === "visualization" ? "selected_visual_output_file_id" : "selected_layout_output_file_id";
    const many = parseStringArray(metadata[idsKey]);
    if (many.length > 0) return Array.from(new Set(many));
    const single = typeof metadata[idKey] === "string" ? metadata[idKey].trim() : "";
    return single ? [single] : [];
  }
  const many = parseStringArray(metadata.selected_design_output_file_ids);
  if (many.length > 0) return Array.from(new Set(many));
  const single = typeof metadata.selected_design_output_file_id === "string" ? metadata.selected_design_output_file_id.trim() : "";
  return single ? [single] : [];
};

const parseOrderDesignAssets = async (
  metadata: Record<string, unknown>,
  kind: "visualization" | "layout"
): Promise<OrderDesignAsset[]> => {
  const selectedIds = new Set(getSelectedOutputIds(metadata, kind));
  const assets: OrderDesignAsset[] = [];

  const rawFiles = Array.isArray(metadata.design_output_files) ? metadata.design_output_files : [];
  for (const row of rawFiles) {
    if (!row || typeof row !== "object") continue;
    const entry = row as Record<string, unknown>;
    const id = typeof entry.id === "string" ? entry.id : "";
    if (!id || !selectedIds.has(id)) continue;
    const outputKind = entry.output_kind === "visualization" || entry.output_kind === "layout" ? entry.output_kind : "layout";
    if (outputKind !== kind) continue;
    const storageBucket = typeof entry.storage_bucket === "string" ? entry.storage_bucket : "";
    const storagePath = typeof entry.storage_path === "string" ? entry.storage_path : "";
    assets.push({
      id,
      kind: "file",
      label: (typeof entry.file_name === "string" && entry.file_name.trim()) || "Файл",
      url: null,
      mimeType: typeof entry.mime_type === "string" ? entry.mime_type : null,
      createdAt: typeof entry.created_at === "string" ? entry.created_at : null,
      storageBucket: storageBucket || null,
      storagePath: storagePath || null,
    });
  }

  const rawLinks = Array.isArray(metadata.design_output_links) ? metadata.design_output_links : [];
  for (const row of rawLinks) {
    if (!row || typeof row !== "object") continue;
    const entry = row as Record<string, unknown>;
    const outputKind = entry.output_kind === "visualization" || entry.output_kind === "layout" ? entry.output_kind : "layout";
    if (outputKind !== kind) continue;
    const url = typeof entry.url === "string" ? entry.url.trim() : "";
    if (!url) continue;
    assets.push({
      id: typeof entry.id === "string" ? entry.id : url,
      kind: "link",
      label: (typeof entry.label === "string" && entry.label.trim()) || url,
      url,
      createdAt: typeof entry.created_at === "string" ? entry.created_at : null,
    });
  }

  return assets;
};

const isUuid = (value?: string | null) =>
  !!value && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

/**
 * Договір із замовником підписується ОДИН раз, а специфікація — окрема на кожне
 * замовлення. Тому замовлення без власного договору успадковує реквізити й умови
 * найсвіжішого договору того самого замовника. Рахується у памʼяті зі списку
 * замовлень, який і так завантажено, — без міграції та зайвих запитів.
 */
type InheritedContract = {
  orderNumber: string;
  createdAt: string;
  number: string | null;
  date: string | null;
  productionDays: number | null;
  prepaymentPct: number | null;
  balancePct: number | null;
  balanceTiming: "before_shipment" | "after_shipment" | null;
  balanceDaysAfterShipment: number | null;
  balanceDaysKind: BalanceDaysKind | null;
  autoProlongation: boolean;
  signedAt: string | null;
  signedVia: SignatureVia | null;
  orderId: string | null;
  /** Договір, підписаний поза CRM (REQ-322#p39); null — договір із CRM-замовлення. */
  external: CustomerContract | null;
};

const parseSignatureVia = (value: unknown): SignatureVia | null =>
  value === "paper" || value === "vchasno" || value === "medoc" ? value : null;

const parseNullableNumber = (value: unknown) => {
  if (value === null || value === undefined || value === "") return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
};

const parseBalanceTiming = (value: unknown) =>
  value === "before_shipment" || value === "after_shipment" ? value : null;

/**
 * Договір укладено між замовником і КОНКРЕТНОЮ нашою юрособою: договір із ТОВ не
 * покриває замовлення від ФОП. Тому ключ — замовник + юрособа.
 */
export const contractInheritanceKey = (customerId: string, ourLegalEntityId: string | null | undefined) =>
  `${customerId}|${ourLegalEntityId?.trim() || ""}`;

const buildContractByCustomerId = (orders: StoredOrderRow[], externalContracts: CustomerContract[] = []) => {
  const byCustomerId = new Map<string, InheritedContract>();
  const today = new Date().toISOString().slice(0, 10);
  const candidates: Array<{ key: string; contract: InheritedContract }> = externalContracts
    .filter((contract) => isCustomerContractActive(contract, today))
    .map((contract) => ({
      key: contractInheritanceKey(contract.customerId, contract.ourLegalEntityId),
      contract: {
        // Умови оплати й строки — з замовлення; договір поза CRM їх не задає.
        ...{ productionDays: null, prepaymentPct: null, balancePct: null, balanceTiming: null },
        ...{ balanceDaysAfterShipment: null, balanceDaysKind: null },
        orderNumber: externalContractLabel(contract),
        createdAt: contract.createdAt,
        number: contract.number,
        date: contract.date,
        autoProlongation: contract.autoProlongation,
        // Вносять лише підписаний: від дати договору й рахуємо підпис.
        signedAt: `${contract.date}T00:00:00.000Z`,
        signedVia: contract.signedVia,
        orderId: null,
        external: contract,
      },
    }));
  for (const order of orders) {
    const customerId = order.customer_id?.trim?.() || "";
    const createdAt = order.contract_created_at ?? null;
    if (!customerId || !createdAt) continue;
    const candidate: InheritedContract = {
      orderNumber: order.quote_number?.trim() || order.id.slice(0, 8),
      createdAt,
      number: order.contract_number?.trim?.() || null,
      date: order.contract_date?.trim?.() || null,
      productionDays: parseNullableNumber(order.contract_production_days),
      prepaymentPct: parseNullableNumber(order.prepayment_pct),
      balancePct: parseNullableNumber(order.balance_pct),
      balanceTiming: parseBalanceTiming(order.balance_timing),
      balanceDaysAfterShipment: parseNullableNumber(order.balance_days_after_shipment),
      balanceDaysKind: order.balance_days_kind ? normalizeBalanceDaysKind(order.balance_days_kind) : null,
      autoProlongation: order.contract_auto_prolongation === true,
      signedAt: order.contract_signed_at ?? null,
      signedVia: parseSignatureVia(order.contract_signed_via),
      orderId: order.id,
      external: null,
    };
    candidates.push({ key: contractInheritanceKey(customerId, order.our_legal_entity_id), contract: candidate });
  }
  for (const { key, contract: candidate } of candidates) {
    const current = byCustomerId.get(key);
    // Найсвіжіший договір виграє: якщо з замовником переукладали — нові замовлення йдуть за новим.
    const sortKey = (contract: InheritedContract) => contract.date || contract.createdAt;
    if (!current || sortKey(candidate) > sortKey(current)) byCustomerId.set(key, candidate);
  }
  return byCustomerId;
};

const dedupeDesignAssets = (assets: OrderDesignAsset[]) =>
  Array.from(new Map(assets.map((asset) => [asset.id, asset] as const)).values());

/** Знімок дизайн-задачі з activity_log.metadata — спільний для прорахунків і замовлень. */
const buildDesignTaskSnapshot = async (metadata: Record<string, unknown>): Promise<DesignTaskSnapshot> => {
  const statusRaw = typeof metadata.status === "string" ? metadata.status.trim().toLowerCase() : "new";
  const status = (statusRaw in DESIGN_STATUS_LABELS ? statusRaw : "new") as DesignStatus;
  const type = parseDesignTaskType(metadata.design_task_type);
  const selectedVisualizationIds = getSelectedOutputIds(metadata, "visualization");
  const selectedLayoutIds = getSelectedOutputIds(metadata, "layout");
  const legacySelectedIds = getSelectedOutputIds(metadata);
  const approvedVisualizationFiles = await parseOrderDesignAssets(metadata, "visualization");
  const approvedLayoutFiles = await parseOrderDesignAssets(metadata, "layout");
  return {
    status,
    type,
    hasSelectedVisualization:
      selectedVisualizationIds.length > 0 ||
      ((type === "visualization" || !type) && selectedLayoutIds.length === 0 && legacySelectedIds.length > 0),
    hasSelectedLayout:
      selectedLayoutIds.length > 0 ||
      ((type === "layout" || type === "layout_adaptation" || !type) &&
        selectedVisualizationIds.length === 0 &&
        legacySelectedIds.length > 0),
    hasLegacySelectedOutput: legacySelectedIds.length > 0,
    approvedVisualizationFiles,
    approvedLayoutFiles,
  };
};

export type DerivedOrderItem = {
  id: string;
  quoteItemId?: string | null;
  position: number;
  name: string;
  /** Назва в рахунку, СП, ВН і акті (REQ-322#p38); null — назва позиції. */
  documentName?: string | null;
  description?: string | null;
  methodsSummary?: string | null;
  catalogModelId?: string | null;
  catalogSourceUrl?: string | null;
  qty: number;
  unit: string;
  unitPrice: number;
  lineTotal: number;
  imageUrl?: string | null;
  thumbUrl?: string | null;
  kind?: OrderItemKind;
  metadata?: OrderItemMetadata | null;
  /** Текст позиції в СП, поправлений менеджером; null — типовий. Входить у відбиток погодження. */
  specText?: string | null;
};

export type DerivedReadinessStep = {
  label: string;
  done: boolean;
  blocking?: boolean;
};

export type DerivedOrderRecord = {
  id: string;
  source: "stored" | "derived";
  quoteId: string;
  /**
   * Реальний привʼязаний прорахунок. null — замовлення створене без прорахунку
   * (тоді quoteId вище дорівнює id самого замовлення, це лише fallback для ключів).
   */
  linkedQuoteId: string | null;
  quoteNumber: string;
  sourceQuoteNumber?: string | null; // прорахунок, з якого зроблене замовлення (TS-…)
  /** Логістика: у ручних замовлень живе на самому замовленні, інакше — у прорахунку. */
  deliveryType: string | null;
  deliveryDetails: unknown | null;
  /** Скільки на логістику заклали в прорахунку (погоджені тиражі позицій). null — прорахунку немає. */
  plannedLogistics?: number | null;
  /** Пакування — вільний опис (лише ручні замовлення). */
  packaging: string | null;
  /** Soft-link на дизайн-задачу, обрану/створену із замовлення. */
  designTaskId: string | null;
  designTaskNumber: string | null;
  customerId: string | null;
  customerName: string;
  customerLogoUrl: string | null;
  partyType: "customer" | "lead";
  /** Хто веде замовлення — для «Мій хід» у списку. null — не призначено. */
  managerUserId: string | null;
  managerLabel: string;
  managerAvatarUrl: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  currency: string;
  total: number;
  items: DerivedOrderItem[];
  itemCount: number;
  paymentMethodId: string;
  paymentRail: string;
  paymentTerms: string;
  /** % передоплати перед запуском. null = старі замовлення без явного breakdown. */
  prepaymentPct: number | null;
  /** % доплати. null = breakdown ще не задано. */
  balancePct: number | null;
  /** Коли відбувається доплата: 'before_shipment' (до відвантаження) / 'after_shipment' (після). */
  balanceTiming: "before_shipment" | "after_shipment" | null;
  /** Через скільки робочих днів після відвантаження має бути доплата. Релевантно лише для balanceTiming='after_shipment'. */
  balanceDaysAfterShipment: number | null;
  /** Робочі чи календарні дні у відтермінуванні. Старі замовлення — робочі. */
  balanceDaysKind: BalanceDaysKind;
  incotermsCode: string;
  incotermsPlace: string | null;
  orderStatus: string;
  paymentStatus: string;
  deliveryStatus: string;
  contactEmail: string | null;
  contactPhone: string | null;
  contactTelegram: string | null;
  legalEntityLabel: string | null;
  customerTaxId: string | null;
  customerVatId: string | null;
  customerVatRate: string | null;
  customerIban: string | null;
  customerBankDetails: string | null;
  customerLegalAddress: string | null;
  customerSignatoryName: string | null;
  customerSignatoryPosition: string | null;
  customerSignatoryAuthority: string | null;
  signatoryLabel: string | null;
  contractCreatedAt: string | null;
  specificationCreatedAt: string | null;
  specificationNumber: number | null; // № СП у межах договору, видає тригер бази (REQ-322#p22)
  /** Чи друкувати погоджений візуал у СП (REQ-322#p37). null — так, якщо він погоджений. */
  specIncludeVisualization?: boolean | null;
  /** Шаблон СП (REQ-358): null — товари, як до появи видів. */
  specTemplate?: SpecTemplate | null;
  /** Manual override of the contract number (owner/seo only). Falls back to quoteNumber when null. */
  contractNumber: string | null;
  /** Manual override of the contract date (owner/seo only). Falls back to contractCreatedAt when null. */
  contractDate: string | null;
  /** Persisted contract generation param: working days for p.2.2. Null → default 50. */
  contractProductionDays: number | null;
  /** Persisted contract generation param: auto-prolongation clause (p.8.5). */
  contractAutoProlongation: boolean;
  /**
   * Номер рахунку з BAS — вносить бухгалтер (REQ-322#p10). На відміну від
   * договору, ніколи не успадковується від іншого замовлення того самого клієнта.
   * invoiceCreatedAt — коли номер внесено; дата самого рахунку — invoiceDate.
   * Старі рахунки 001–003 пронумерувала ще CRM: дати з BAS у них немає.
   */
  invoiceNumber: string | null;
  invoiceCreatedAt: string | null;
  invoiceDate: string | null;
  /** Менеджер попросив рахунок, бухгалтерія ще не відповіла (див. orderInvoice.ts). */
  invoiceRequestedAt: string | null;
  invoiceRequestedBy: string | null;
  /** Хто з бухгалтерії вніс номер рахунку — ставить тригер бази. */
  invoiceIssuedBy?: string | null;
  invoiceReturnedAt: string | null;
  invoiceReturnNote: string | null;
  /**
   * Підписи (REQ-322#p7). Договір — свій або успадкований від першого
   * замовлення замовника: підписаний раз, він діє й далі.
   */
  contractSignedAt: string | null;
  contractSignedVia: SignatureVia | null;
  specificationSignedAt: string | null;
  specificationSignedVia: SignatureVia | null;
  /** Запити погодження договору, СП і винятку для запуску (p6, p8), свіжі першими. */
  approvals: OrderApproval[];
  /** Надсилання договору, СП і рахунку замовнику (REQ-343), свіжі першими. */
  documentDispatches: OrderDocumentDispatch[];
  /** Nova Poshta ТТН (Phase 2). null → ще не створено. */
  npTtnNumber: string | null;
  npTtnRef: string | null;
  npTtnCost: number | null;
  npTtnEstimatedDelivery: string | null;
  npTtnCreatedAt: string | null;
  designStatuses: string[];
  docs: {
    contract: boolean;
    invoice: boolean;
    specification: boolean;
    techCard: boolean;
  };
  readinessSteps: DerivedReadinessStep[];
  blockers: string[];
  readinessColumn: "counterparty" | "design" | "ready";
  /**
   * Номер замовлення, з якого успадковано договір (договір підписується один раз на
   * замовника). null — договір власний або його ще немає.
   */
  inheritedContractOrderNumber: string | null;
  /** Замовлення, на якому живе успадкований договір: підпис ставиться саме туди. */
  inheritedContractOrderId: string | null;
  /** Успадкований договір підписано поза CRM (REQ-322#p39): «Відкрити» показує файл. */
  externalContract: CustomerContract | null;
  /** Наша юрособа, від якої йдуть документи (REQ-322#p1). null — ТОВ за замовчуванням. */
  ourLegalEntityId: string | null;
  /** Реквізити виконавця для документів — знімок на замовленні, інакше ТОВ. */
  executor: OrderExecutor;
  /** Закривальний документ: ВН чи акт (p3). null — ще не обрано. */
  closingDocument: ClosingDocument | null;
  /** Номер і дата акта з BAS — вносить бухгалтерія. */
  actNumber: string | null;
  actDate: string | null;
  /** Номер і дата ВН з BAS — вносить бухгалтерія; від дати рахується відтермінування (p5). */
  waybillNumber: string | null;
  waybillDate: string | null;
  /**
   * Чи замовлення взагалі потребує погодження дизайну. false — товар без нанесення:
   * ні візуал, ні макет не потрібні, документи не блокуються дизайном.
   */
  requiresDesignApproval: boolean;
  hasApprovedVisualization: boolean;
  /** Візуал ще погоджують — СП з ним і запуск чекають; див. orderVisualGate. */
  visualizationPending: boolean;
  hasApprovedLayout: boolean;
  approvedVisualizationAssets: OrderDesignAsset[];
  approvedLayoutAssets: OrderDesignAsset[];
};

type StoredOrderRow = {
  id: string;
  team_id?: string | null;
  quote_id?: string | null;
  quote_number?: string | null;
  customer_id?: string | null;
  customer_name?: string | null;
  customer_logo_url?: string | null;
  party_type?: "customer" | "lead" | null;
  manager_user_id?: string | null;
  manager_label?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  currency?: string | null;
  total?: number | null;
  payment_method_id?: string | null;
  payment_method_label?: string | null;
  payment_terms?: string | null;
  prepayment_pct?: number | string | null;
  balance_pct?: number | string | null;
  balance_timing?: string | null;
  balance_days_after_shipment?: number | string | null;
  balance_days_kind?: string | null;
  incoterms_code?: string | null;
  incoterms_place?: string | null;
  order_status?: string | null;
  payment_status?: string | null;
  delivery_status?: string | null;
  contact_email?: string | null;
  contact_phone?: string | null;
  legal_entity_label?: string | null;
  customer_tax_id?: string | null;
  customer_iban?: string | null;
  customer_bank_details?: string | null;
  customer_legal_address?: string | null;
  signatory_label?: string | null;
  customer_signatory_authority?: string | null;
  contract_created_at?: string | null;
  specification_created_at?: string | null;
  specification_number?: number | null;
  spec_include_visualization?: boolean | null;
  spec_template?: string | null;
  contract_number?: string | null;
  contract_date?: string | null;
  contract_production_days?: number | string | null;
  contract_auto_prolongation?: boolean | null;
  invoice_number?: string | null;
  invoice_created_at?: string | null;
  invoice_date?: string | null;
  invoice_requested_at?: string | null;
  invoice_requested_by?: string | null;
  invoice_issued_by?: string | null;
  invoice_returned_at?: string | null;
  invoice_return_note?: string | null;
  contract_signed_at?: string | null;
  contract_signed_via?: string | null;
  specification_signed_at?: string | null;
  specification_signed_via?: string | null;
  our_legal_entity_id?: string | null;
  our_legal_entity?: unknown;
  closing_document?: string | null;
  act_number?: string | null;
  act_date?: string | null;
  waybill_number?: string | null;
  waybill_date?: string | null;
  np_ttn_number?: string | null;
  np_ttn_ref?: string | null;
  np_ttn_cost?: number | string | null;
  np_ttn_estimated_delivery?: string | null;
  np_ttn_created_at?: string | null;
  delivery_type?: string | null;
  delivery_details?: unknown;
  packaging?: string | null;
  design_task_id?: string | null;
  design_task_number?: string | null;
  design_statuses?: string[] | null;
  documents?: {
    contract?: boolean;
    invoice?: boolean;
    specification?: boolean;
    techCard?: boolean;
  } | null;
  readiness_steps?: DerivedReadinessStep[] | null;
  blockers?: string[] | null;
  readiness_column?: "counterparty" | "design" | "ready" | null;
  has_approved_visualization?: boolean | null;
  has_approved_layout?: boolean | null;
};

const parseQuoteItemAttachmentImage = (attachment: unknown) => {
  if (!attachment || typeof attachment !== "object") return null;
  const entry = attachment as Record<string, unknown>;
  const url = typeof entry.url === "string" ? entry.url.trim() : "";
  const type = typeof entry.type === "string" ? entry.type.trim().toLowerCase() : "";
  if (!url || !type.startsWith("image/")) return null;
  return url;
};

export type OrderCreationDraft = {
  quoteId: string;
  quoteNumber: string;
  readiness: DerivedOrderRecord;
  selectableItems: DerivedOrderItem[];
  /** quote_item_id → номер замовлення, у яке позиція вже пішла. Такі позиції не обираються. */
  orderedItemNumbers: Record<string, string>;
  /** Відкриті замовлення того ж замовника й валюти: рахунок не запитано, СП не підписана. */
  appendTargets: OrderAppendTarget[];
};

/** Одне нанесення (друк) на товарі — метод/позиція з каталогу, розмір у мм. */
export type ManualOrderPrintApplication = {
  methodId?: string | null;
  methodLabel?: string | null;
  positionId?: string | null;
  positionLabel?: string | null;
  width?: string | null;
  height?: string | null;
};

/** Позиція замовлення, створеного вручну: товар із каталогу, пулу, за посиланням або просто за назвою. */
export type ManualOrderItemInput = {
  name: string;
  description?: string | null;
  qty: number;
  unit: string;
  unitPrice: number;
  catalogModelId?: string | null;
  imageUrl?: string | null;
  thumbUrl?: string | null;
  /** Послуга — рядок без товару з каталогу (макет, доставка); закривається актом. */
  kind?: OrderItemKind;
  /** Нанесення саме цього товару. Порожньо = товар без друку. */
  printApplications?: ManualOrderPrintApplication[];
  /** Звідки товар, коли моделі каталогу немає: артикул, колір, посилання (REQ-353). */
  metadata?: OrderItemMetadataInput | null;
};

/**
 * Вибір дизайну на етапі «Дизайн» (актуально лише коли хоч один товар із друком):
 * none — без дизайн-задачі; existing — привʼязати наявну; create — створити нову.
 */
export type ManualOrderDesignChoice =
  | { mode: "none" }
  | { mode: "existing"; designTaskId: string; designTaskNumber?: string | null; designApproved?: boolean }
  | {
      mode: "create";
      designTaskType: DesignTaskType;
      brief?: string | null;
      assigneeUserId?: string | null;
      assigneeLabel?: string | null;
      /** ISO-рядок дедлайну (локальний wall-clock), напр. 2026-07-30T10:00:00. */
      deadline?: string | null;
    };

export type CreateManualOrderParams = {
  teamId: string;
  /** Хто натиснув «створити» — стає менеджером замовлення (можна перевизначити нижче). */
  userId?: string | null;
  /** Явно призначений менеджер (user_id). Якщо не задано — береться userId. */
  managerUserId?: string | null;
  managerLabel?: string | null;
  /** Обовʼязково: існуючий Замовник (не лід). */
  customerId: string;
  currency: string;
  paymentMethodId: string;
  paymentTerms: string;
  incotermsCode: string;
  incotermsPlace?: string | null;
  items: ManualOrderItemInput[];
  /** Логістика — як у прорахунку (delivery_type + delivery_details). */
  deliveryType?: string | null;
  deliveryDetails?: Json | null;
  /** Пакування — вільний опис. */
  packaging?: string | null;
  /** Вибір дизайну (враховується лише коли хоч один товар із нанесенням). */
  design?: ManualOrderDesignChoice;
  /** Наша юрособа (REQ-322#p1). Не задано — з останнього замовлення замовника. */
  ourLegalEntityId?: string | null;
};

/** Селектований елемент для «Дизайн вже готовий». */
export type CustomerDesignTaskOption = {
  id: string;
  number: string | null;
  title: string;
  status: DesignStatus;
  type: DesignTaskType | null;
  createdAt: string | null;
  /** Дизайн реально «готовий» — затверджений. */
  isApproved: boolean;
  /**
   * Товар, для якого робився цей дизайн. Дістається лише через прорахунок задачі
   * (сама дизайн-задача товар НЕ зберігає), тому часто null — це нормально.
   */
  product: { name: string; catalogModelId: string | null; imageUrl: string | null } | null;
};

const normalizeLookupKey = (value?: string | null) =>
  (value ?? "").trim().toLowerCase().replace(/\s+/g, " ");

const isValidCurrency = (value?: string | null) => {
  const normalized = (value ?? "").trim().toUpperCase();
  return normalized === "UAH" || normalized === "USD" || normalized === "EUR";
};

const DEFAULT_PAYMENT_TERMS = "70/30";
const DEFAULT_INCOTERMS_CODE = "FCA";

export { isCashlessPaymentMethod } from "./paymentRules";
export { updateOrderDocumentSettings } from "./orderDocumentSettings";



const parseCustomerContacts = (row?: CustomerRecord | null): CustomerContact[] => {
  const raw = Array.isArray(row?.contacts) ? row.contacts : [];
  const normalized = raw
    .map((entry) => ({
      name: entry?.name?.trim() ?? "",
      position: entry?.position?.trim() ?? "",
      phone: entry?.phone?.trim() ?? "",
      email: entry?.email?.trim() ?? "",
      birthday: entry?.birthday?.trim() ?? "",
      telegram: entry?.telegram?.trim() ?? "",
    }))
    .filter((entry) => Object.values(entry).some(Boolean));

  if (normalized.length > 0) return normalized;

  const legacy = {
    phone: row?.contact_phone?.trim?.() ?? "",
    email: row?.contact_email?.trim?.() ?? "",
  };
  return Object.values(legacy).some(Boolean) ? [legacy] : [];
};

const parseQuoteItemMethodIds = (methods: unknown) => {
  if (!Array.isArray(methods)) return [];
  return methods
    .map((entry) => {
      if (!entry || typeof entry !== "object") return "";
      const raw = (entry as Record<string, unknown>).method_id;
      return typeof raw === "string" ? raw.trim() : "";
    })
    .filter(Boolean);
};

async function listCatalogMethodNamesByIds(ids: string[]) {
  const uniqueIds = Array.from(new Set(ids.map((id) => id.trim()).filter(Boolean)));
  if (uniqueIds.length === 0) return new Map<string, string>();
  const { data, error } = await supabase
    .schema("tosho")
    .from("catalog_methods")
    .select("id,name")
    .in("id", uniqueIds);
  if (error) throw error;
  return new Map(
    ((data ?? []) as Array<{ id?: string | null; name?: string | null }>)
      .filter((row): row is { id: string; name?: string | null } => Boolean(row.id))
      .map((row) => [row.id, row.name?.trim() || "Метод нанесення"])
  );
}

/**
 * «Є нанесення» — хоч одна позиція з друком. Товар без нанесення нічого не потребує
 * від дизайну (ні візуалу, ні макета), тож і документи не мають на них чекати.
 */
const hasImprintItems = (items: Array<Pick<DerivedOrderItem, "methodsSummary">>) =>
  items.some((item) => Boolean(item.methodsSummary?.trim()));

const resolveQuoteItemDescription = (
  quoteItem: QuoteItemExportRow | null | undefined,
  catalogModel: CatalogModelLookupRow | null | undefined
) => quoteItem?.description?.trim?.() || catalogModel?.description?.trim?.() || null;

const resolveDeliveryPlace = (quote: QuoteListRow) => {
  const details = quote.delivery_details && typeof quote.delivery_details === "object" ? quote.delivery_details : {};
  const record = details as Record<string, unknown>;
  const parts = [
    typeof record.region === "string" ? record.region.trim() : "",
    typeof record.city === "string" ? record.city.trim() : "",
    typeof record.street === "string" ? record.street.trim() : "",
    typeof record.address === "string" ? record.address.trim() : "",
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(", ") : null;
};

const getOrderDocuments = (order: StoredOrderRow) =>
  order.documents && typeof order.documents === "object" ? order.documents : {};

const buildSignatoryLabel = (name?: string | null, position?: string | null) => {
  const normalizedName = name?.trim() ?? "";
  const normalizedPosition = position?.trim() ?? "";
  if (normalizedName && normalizedPosition) return `${normalizedName}, ${normalizedPosition}`;
  return normalizedName || normalizedPosition || null;
};

export const formatOrderMoney = (value: number, currency?: string | null) =>
  new Intl.NumberFormat("uk-UA", {
    style: "currency",
    currency: isValidCurrency(currency) ? (currency as string).toUpperCase() : "UAH",
    maximumFractionDigits: 0,
  }).format(value || 0);

/** З копійками — там, де ціна має бути точна до 6 коп (рахунок ТОВ: ціна з ПДВ ділиться на 1,2). */
export const formatOrderMoneyExact = (value: number, currency?: string | null) =>
  new Intl.NumberFormat("uk-UA", {
    style: "currency",
    currency: isValidCurrency(currency) ? (currency as string).toUpperCase() : "UAH",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value || 0);

export const formatOrderDate = (value?: string | null) => {
  if (!value) return "Не вказано";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Не вказано";
  return date.toLocaleDateString("uk-UA", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
};

async function listStoredOrders(teamId: string): Promise<StoredOrderRow[]> {
  const baseColumns =
    "id,team_id,quote_id,quote_number,customer_id,customer_name,customer_logo_url,party_type,manager_user_id,manager_label,created_at,updated_at,currency,total,payment_method_label,order_status,payment_status,delivery_status,contact_email,contact_phone,legal_entity_label,signatory_label,design_statuses,documents,readiness_steps,blockers,readiness_column,has_approved_visualization,has_approved_layout";
  const extendedColumns =
    `${baseColumns},payment_method_id,payment_terms,prepayment_pct,balance_pct,balance_timing,balance_days_after_shipment,balance_days_kind,incoterms_code,incoterms_place,customer_tax_id,customer_iban,customer_bank_details,customer_legal_address,customer_signatory_authority,contract_created_at,specification_created_at,specification_number,spec_include_visualization,spec_template,contract_number,contract_date,contract_production_days,contract_auto_prolongation,invoice_number,invoice_created_at,invoice_date,invoice_requested_at,invoice_requested_by,invoice_issued_by,invoice_returned_at,invoice_return_note,contract_signed_at,contract_signed_via,specification_signed_at,specification_signed_via,our_legal_entity_id,our_legal_entity,closing_document,act_number,act_date,waybill_number,waybill_date,np_ttn_number,np_ttn_ref,np_ttn_cost,np_ttn_estimated_delivery,np_ttn_created_at,delivery_type,delivery_details,packaging,design_task_id,design_task_number`;
  const readRows = async (columns: string) =>
    await supabase
      .schema("tosho")
      .from("orders")
      .select(columns)
      .eq("team_id", teamId)
      .order("created_at", { ascending: false });

  let { data, error } = await readRows(extendedColumns);
  if (error && isMissingOrdersColumnMessage(error.message)) {
    ({ data, error } = await readRows(baseColumns));
  }
  if (error) {
    if (isMissingOrdersRelationMessage(error.message)) return [];
    throw error;
  }

  return ((data ?? []) as unknown) as StoredOrderRow[];
}

async function loadApprovedQuoteDerivedOrders(teamId: string, userId?: string | null): Promise<DerivedOrderRecord[]> {
  const approvedQuotes = await listQuotes({ teamId, status: "approved" });
  const quoteIds = approvedQuotes.map((quote) => quote.id).filter(Boolean);

  const uniqueCustomerIds = Array.from(
    new Set(approvedQuotes.map((quote) => quote.customer_id ?? "").filter(Boolean))
  );

  const leadLookupNames = Array.from(
    new Set(
      approvedQuotes
        .filter((quote) => !quote.customer_id)
        .map((quote) => (quote.customer_name ?? quote.title ?? "").trim())
        .filter(Boolean)
    )
  );

  const [itemRows, activityRows, customersResult, membersResult, leadsResult, quoteRunsResult] = await Promise.all([
    listQuoteItemsForQuotes({ teamId, quoteIds }),
    quoteIds.length > 0
      ? supabase
          .from("activity_log")
          .select("entity_id,metadata,created_at")
          .eq("team_id", teamId)
          .eq("action", "design_task")
          .in("entity_id", quoteIds)
          .order("created_at", { ascending: false })
      : Promise.resolve({ data: [], error: null }),
    uniqueCustomerIds.length > 0
      ? supabase
          .schema("tosho")
          .from("customers")
          .select(
            "id,name,legal_name,logo_url,contacts,contact_phone,contact_email,tax_id,iban,signatory_name,signatory_position,legal_entities,payment_type"
          )
          .in("id", uniqueCustomerIds)
      : Promise.resolve({ data: [] as unknown[], error: null }),
    listViewerWorkspaceMembers(userId),
    (async () => {
      if (leadLookupNames.length === 0) return [] as LeadRecord[];
      const [byCompany, byLegal] = await Promise.all([
        supabase
          .schema("tosho")
          .from("leads")
          .select("id,company_name,legal_name,logo_url,email,phone_numbers,signatory_name,signatory_position")
          .eq("team_id", teamId)
          .in("company_name", leadLookupNames),
        supabase
          .schema("tosho")
          .from("leads")
          .select("id,company_name,legal_name,logo_url,email,phone_numbers,signatory_name,signatory_position")
          .eq("team_id", teamId)
          .in("legal_name", leadLookupNames),
      ]);
      const merged = [
        ...(((byCompany.data ?? []) as unknown) as LeadRecord[]),
        ...(((byLegal.data ?? []) as unknown) as LeadRecord[]),
      ];
      const unique = new Map<string, LeadRecord>();
      merged.forEach((row) => {
        if (row?.id) unique.set(row.id, row);
      });
      return Array.from(unique.values());
    })(),
    listQuoteRunsForQuotes({ quoteIds }).then((runsByQuote) =>
      quoteIds.map((quoteId) => ({ quoteId, runs: runsByQuote.get(quoteId) ?? [] }))
    ),
  ]);

  if (customersResult.error) throw customersResult.error;

  const itemsByQuoteId = new Map<string, DerivedOrderItem[]>();
  const quoteItemById = new Map<string, QuoteItemExportRow>();
  const catalogModelIds = new Set<string>();
  const quoteMethodIds = new Set<string>();
  ((itemRows ?? []) as QuoteItemExportRow[]).forEach((item) => {
    const quoteId = item.quote_id;
    if (!quoteId) return;
    quoteItemById.set(item.id, item);
    /*
      Позиція, від якої клієнт відмовився, у замовлення НЕ їде (REQ-267#p1).

      Відсів стоїть саме тут, на вході, а не в мапері нижче: із цієї мапи
      ростуть і підсумок картки замовлення, і список у вікні «Створити
      замовлення», і сума `orderTotal` при самому створенні. Відсіяти в одному
      з трьох означало б розвести їх між собою — рівно та помилка, через яку
      TS-0826-0036 показував 43 823 ₴ замість 13 199 ₴.

      `isQuoteItemIncluded` пропускає і `null`: прорахунки, про які питання не
      ставили, лишаються з усіма позиціями, як були.
    */
    if (!isQuoteItemIncluded(item)) return;
    if (typeof item.catalog_model_id === "string" && item.catalog_model_id.trim()) {
      catalogModelIds.add(item.catalog_model_id.trim());
    }
    parseQuoteItemMethodIds(item.methods).forEach((methodId) => quoteMethodIds.add(methodId));
    const list = itemsByQuoteId.get(quoteId) ?? [];
    list.push({
      id: item.id,
      position: Number(item.position ?? list.length + 1) || list.length + 1,
      name: (item.name ?? "").trim() || "Позиція без назви",
      description: item.description?.trim?.() || null,
      methodsSummary: null,
      catalogModelId: item.catalog_model_id?.trim?.() || null,
      catalogSourceUrl: null,
      qty: Number(item.qty ?? 0) || 0,
      unit: normalizeUnitLabel(item.unit ?? "шт."),
      unitPrice: Number(item.unit_price ?? 0) || 0,
      lineTotal: Number(item.line_total ?? 0) || 0,
      imageUrl: null,
      thumbUrl: null,
    });
    itemsByQuoteId.set(quoteId, list);
  });
  const [catalogModelsById, methodNamesById] = await Promise.all([
    listCatalogModelsByIds(Array.from(catalogModelIds)),
    listCatalogMethodNamesByIds(Array.from(quoteMethodIds)),
  ]);

  const runsByQuoteId = new Map<string, QuoteRun[]>();
  quoteRunsResult.forEach((entry) => {
    runsByQuoteId.set(entry.quoteId, entry.runs);
  });

  const customerById = new Map<string, CustomerRecord>();
  (((customersResult.data ?? []) as unknown) as CustomerRecord[]).forEach((customer) => {
    customerById.set(customer.id, customer);
  });

  const leadByLookup = new Map<string, LeadRecord>();
  leadsResult.forEach((lead) => {
    const companyKey = normalizeLookupKey(lead.company_name);
    const legalKey = normalizeLookupKey(lead.legal_name);
    if (companyKey) leadByLookup.set(companyKey, lead);
    if (legalKey) leadByLookup.set(legalKey, lead);
  });

  const memberById = new Map(
    membersResult.map((member) => [
      member.userId,
      { label: member.label, avatarUrl: member.avatarDisplayUrl ?? null },
    ])
  );

  const designTasksByQuoteId = new Map<string, DesignTaskSnapshot[]>();
  for (const row of (((activityRows.data ?? []) as unknown) as Array<{
    entity_id?: string | null;
    metadata?: Record<string, unknown> | null;
  }>)) {
    const metadata = row.metadata ?? {};
    const quoteId =
      typeof metadata.quote_id === "string" && metadata.quote_id.trim()
        ? metadata.quote_id.trim()
        : typeof row.entity_id === "string" && row.entity_id.trim()
          ? row.entity_id.trim()
          : "";
    if (!quoteId || !quoteIds.includes(quoteId)) continue;
    const list = designTasksByQuoteId.get(quoteId) ?? [];
    list.push(await buildDesignTaskSnapshot(metadata));
    designTasksByQuoteId.set(quoteId, list);
  }

  return approvedQuotes.map((quote) => {
    const manager = quote.assigned_to ? memberById.get(quote.assigned_to) : null;
    const baseItems = itemsByQuoteId.get(quote.id) ?? [];
    const quoteRuns = runsByQuoteId.get(quote.id) ?? [];
    // Чи лишився невирішеним вибір «який тираж погодив клієнт» — хоч в одній
    // позиції. Нижче з цього виростає блокер: доки вибору немає, замовлення
    // бралось за першим створеним тиражем, і ніхто про це не знав.
    let runChoicePending = false;
    const items = baseItems.map((item) => {
      const quoteItem = quoteItemById.get(item.id);
      const catalogModelId = quoteItem?.catalog_model_id?.trim?.() || "";
      const catalogModel = catalogModelId ? catalogModelsById.get(catalogModelId) ?? null : null;
      const attachmentImage = parseQuoteItemAttachmentImage(quoteItem?.attachment);
      const nextThumbUrl = catalogModel?.thumb_url ?? catalogModel?.image_url ?? attachmentImage ?? null;
      const nextImageUrl = catalogModel?.image_url ?? catalogModel?.thumb_url ?? attachmentImage ?? null;
      const description = resolveQuoteItemDescription(quoteItem, catalogModel);
      const methodsSummary = formatQuoteItemMethodsSummary(quoteItem?.methods, methodNamesById);
      const itemRuns = collectRunsForItem(quoteRuns, item, baseItems.length);
      if (needsApprovedRunChoice(itemRuns)) runChoicePending = true;
      // Поки вибір не зроблено, для картки беремо перший тираж — але лише щоб
      // показати суму: створити з неї замовлення не дасть блокер.
      const itemRun = pickApprovedRun(itemRuns) ?? itemRuns[0] ?? null;
      if (!itemRun) {
        return {
          ...item,
          description,
          methodsSummary,
          catalogSourceUrl: catalogModel?.source_url ?? null,
          imageUrl: nextImageUrl,
          thumbUrl: nextThumbUrl,
        };
      }
      const runQuantity = Math.max(0, Number(itemRun.quantity) || 0);
      const unitPrice = getRunUnitPrice(itemRun);
      const lineTotal = getRunLineTotal(itemRun);
      return {
        ...item,
        qty: runQuantity > 0 ? runQuantity : item.qty,
        unitPrice: unitPrice > 0 ? unitPrice : item.unitPrice,
        lineTotal: lineTotal > 0 ? lineTotal : item.lineTotal,
        description,
        methodsSummary,
        catalogSourceUrl: catalogModel?.source_url ?? null,
        imageUrl: nextImageUrl,
        thumbUrl: nextThumbUrl,
      };
    });
    const customer = quote.customer_id ? customerById.get(quote.customer_id) ?? null : null;
    const lead = !quote.customer_id ? leadByLookup.get(normalizeLookupKey(quote.customer_name ?? quote.title)) ?? null : null;
    const customerContacts = parseCustomerContacts(customer);
    const primaryLegalEntity = customer ? parseCustomerLegalEntities(customer)[0] ?? null : null;
    const contactEmail =
      customerContacts.find((entry) => (entry.email ?? "").trim())?.email?.trim() ??
      customer?.contact_email?.trim?.() ??
      lead?.email?.trim?.() ??
      null;
    const contactPhone =
      customerContacts.find((entry) => (entry.phone ?? "").trim())?.phone?.trim() ??
      customer?.contact_phone?.trim?.() ??
      lead?.phone_numbers?.find((entry) => (entry ?? "").trim())?.trim() ??
      null;
    const contactTelegram =
      customerContacts.find((entry) => (entry.telegram ?? "").trim())?.telegram?.trim() ?? null;
    const legalEntityLabel =
      primaryLegalEntity && primaryLegalEntity.legalName.trim()
        ? formatCustomerLegalEntityTitle(primaryLegalEntity)
        : customer?.legal_name?.trim?.() ?? null;
    const taxId = primaryLegalEntity?.taxId?.trim() || customer?.tax_id?.trim?.() || "";
    const vatId = primaryLegalEntity?.vatId?.trim() || "";
    const vatRate = primaryLegalEntity?.vatRate || "none";
    const customerIban = primaryLegalEntity?.iban?.trim() || customer?.iban?.trim?.() || "";
    const customerLegalAddress = primaryLegalEntity?.legalAddress?.trim() || "";
    const signatoryName =
      primaryLegalEntity?.signatoryName?.trim() ||
      customer?.signatory_name?.trim?.() ||
      lead?.signatory_name?.trim?.() ||
      "";
    const signatoryPosition =
      primaryLegalEntity?.signatoryPosition?.trim() ||
      customer?.signatory_position?.trim?.() ||
      lead?.signatory_position?.trim?.() ||
      "";
    const signatoryAuthority = primaryLegalEntity?.signatoryAuthority?.trim() || "";
    const tasks = designTasksByQuoteId.get(quote.id) ?? [];
    const hasImprint = hasImprintItems(items);
    const requiresVisualization = tasks.some(
      (task) => !task.type || task.type === "visualization"
    );
    // "Візуалізація/адаптація" requires a layout only when one was actually
    // produced (presence-based) — a merged task that added a layout still holds
    // the order for it; one that didn't, doesn't. Pure layout types always do.
    const requiresLayout = tasks.some(
      (task) =>
        !task.type ||
        task.type === "layout" ||
        task.type === "layout_adaptation" ||
        (task.type === "visualization" && task.hasSelectedLayout)
    );
    let hasApprovedVisualization = tasks.some(isVisualizationApprovedByTask);
    let hasApprovedLayout = tasks.some(isLayoutApprovedByTask);
    const approvedVisualizationAssets = Array.from(
      new Map(
        tasks
          .flatMap((task) => (task.status === "approved" ? task.approvedVisualizationFiles : []))
          .map((asset) => [asset.id, asset] as const)
      ).values()
    );
    const approvedLayoutAssets = Array.from(
      new Map(
        tasks
          .flatMap((task) => (task.status === "approved" ? task.approvedLayoutFiles : []))
          .map((asset) => [asset.id, asset] as const)
      ).values()
    );
    // Дизайн-задачі — джерело правди про потребу в дизайні. Якщо їх немає взагалі,
    // вирішує нанесення: товар без друку не потребує ні візуалу, ні макета. Із нанесенням
    // же без задачі вимогу не закриваємо, але й нового блокера не додаємо — інакше
    // прорахунки зі standalone-задачею (не привʼязаною до прорахунку) перестали б
    // переводитись у замовлення.
    const designUnneeded = tasks.length === 0 && !hasImprint;
    if (!requiresVisualization && (tasks.length > 0 || designUnneeded)) {
      hasApprovedVisualization = true;
    }
    if (!requiresLayout && (tasks.length > 0 || designUnneeded)) {
      hasApprovedLayout = true;
    }
    const hasLegalEntityIdentity = Boolean(
      legalEntityLabel && taxId && customerIban && customerLegalAddress && signatoryName && signatoryPosition && signatoryAuthority
    );
    // Платник ПДВ (ставка > 0) зобовʼязаний мати ІПН платника ПДВ — рівно 12 цифр.
    // «немає» і «0%» — не платники, і вимагати з них ІПН означало б намертво
    // заблокувати готовність замовлення номером, якого в них немає.
    const isVatPayer = isVatPayerRate(vatRate);
    const hasValidVatId = /^\d{12}$/.test(vatId.trim());
    // Підписант має бути вказаний повним ПІБ (прізвище + імʼя + по-батькові) — тягнеться у договір/СП.
    const hasFullSignatoryName = signatoryName.trim().split(/\s+/).filter(Boolean).length >= 3;
    const partyType = quote.customer_id ? "customer" : "lead";
    const paymentMethod = resolveOrderPaymentMethod({
      partyType,
      customerPaymentType: customer?.payment_type ?? null,
      currency: quote.currency,
      hasLegalEntityIdentity,
    });
    const requiresCustomerDocuments = customerRequiresDocuments(customer?.payment_type);
    const canCreateSpecification = false;
    const readinessSteps = buildDerivedReadinessSteps({
      partyType,
      requiresCustomerDocuments,
      hasEmail: Boolean(contactEmail),
      hasPhone: Boolean(contactPhone),
      hasLegalEntityIdentity,
      hasFullSignatoryName,
      isVatPayer,
      hasValidVatId,
      hasItems: items.length > 0,
      runChoicePending,
      requiresVisualization,
      hasApprovedVisualization,
      requiresLayout,
      hasApprovedLayout,
    });
    const blockers = readinessSteps.filter((step) => !step.done && step.blocking).map((step) => step.label);
    const readinessColumn = getReadinessColumn(blockers);

    return {
      id: quote.id,
      source: "derived",
      quoteId: quote.id,
      linkedQuoteId: quote.id,
      quoteNumber: quote.number ?? quote.id.slice(0, 8),
      sourceQuoteNumber: quote.number ?? null,
      // Для derived-записів логістика приходить із самого прорахунку.
      deliveryType: quote.delivery_type?.trim?.() || null,
      deliveryDetails: quote.delivery_details ?? null,
      packaging: null,
      designTaskId: null,
      designTaskNumber: null,
      customerId: quote.customer_id ?? null,
      customerName:
        customer?.name?.trim?.() ??
        customer?.legal_name?.trim?.() ??
        lead?.company_name?.trim?.() ??
        lead?.legal_name?.trim?.() ??
        quote.customer_name?.trim?.() ??
        quote.title?.trim?.() ??
        "Контрагент без назви",
      customerLogoUrl: customer?.logo_url?.trim?.() ?? lead?.logo_url?.trim?.() ?? quote.customer_logo_url?.trim?.() ?? null,
      partyType,
      managerUserId: quote.assigned_to ?? null,
      managerLabel: manager?.label ?? "Менеджер не призначений",
      managerAvatarUrl: manager?.avatarUrl ?? null,
      createdAt: quote.created_at ?? null,
      updatedAt: quote.updated_at ?? null,
      currency: isValidCurrency(quote.currency) ? String(quote.currency).toUpperCase() : "UAH",
      total: Number(quote.total ?? 0) || items.reduce((sum, item) => sum + item.lineTotal, 0),
      items: items.map((item) => ({ ...item, quoteItemId: item.id })),
      itemCount: items.length,
      paymentMethodId: paymentMethod.id,
      paymentRail: paymentMethod.label,
      paymentTerms: DEFAULT_PAYMENT_TERMS,
      prepaymentPct: null,
      balancePct: null,
      balanceTiming: null,
      balanceDaysAfterShipment: null,
      balanceDaysKind: "working",
      incotermsCode: DEFAULT_INCOTERMS_CODE,
      incotermsPlace: resolveDeliveryPlace(quote),
      orderStatus: "new",
      paymentStatus: "awaiting_payment",
      deliveryStatus: "not_shipped",
      contactEmail,
      contactPhone,
      contactTelegram,
      legalEntityLabel: legalEntityLabel ?? null,
      customerTaxId: taxId || null,
      customerVatId: vatId || null,
      customerVatRate: vatRate || null,
      customerIban: customerIban || null,
      customerBankDetails: null,
      customerLegalAddress: customerLegalAddress || null,
      customerSignatoryName: signatoryName || null,
      customerSignatoryPosition: signatoryPosition || null,
      customerSignatoryAuthority: signatoryAuthority || null,
      signatoryLabel: buildSignatoryLabel(signatoryName, signatoryPosition),
      contractCreatedAt: null,
      specificationCreatedAt: null,
      specificationNumber: null,
      contractNumber: null,
      contractDate: null,
      contractProductionDays: null,
      contractAutoProlongation: false,
      // Замовлення ще навіть не створене (це прорахунок), тож рахунку теж немає.
      invoiceNumber: null,
      invoiceCreatedAt: null,
      invoiceDate: null,
      invoiceRequestedAt: null,
      invoiceRequestedBy: null,
      invoiceReturnedAt: null,
      invoiceReturnNote: null,
      contractSignedAt: null,
      contractSignedVia: null,
      specificationSignedAt: null,
      specificationSignedVia: null,
      approvals: [],
      documentDispatches: [],
      npTtnNumber: null,
      npTtnRef: null,
      npTtnCost: null,
      npTtnEstimatedDelivery: null,
      npTtnCreatedAt: null,
      designStatuses: Array.from(new Set(tasks.map((task) => DESIGN_STATUS_LABELS[task.status] ?? task.status))),
      docs: {
        contract:
          requiresCustomerDocuments &&
          partyType === "customer" &&
          hasLegalEntityIdentity &&
          Boolean(contactEmail && contactPhone),
        invoice: requiresCustomerDocuments && items.length > 0,
        specification: canCreateSpecification,
        techCard: items.length > 0 && hasApprovedVisualization && hasApprovedLayout,
      },
      readinessSteps,
      blockers,
      readinessColumn,
      inheritedContractOrderNumber: null,
      inheritedContractOrderId: null,
      externalContract: null,
      ourLegalEntityId: null,
      executor: DEFAULT_ORDER_EXECUTOR,
      closingDocument: null,
      actNumber: null,
      actDate: null,
      waybillNumber: null,
      waybillDate: null,
      requiresDesignApproval: hasImprint || requiresVisualization || requiresLayout,
      hasApprovedVisualization,
      visualizationPending: requiresVisualization && !hasApprovedVisualization,
      hasApprovedLayout,
      approvedVisualizationAssets,
      approvedLayoutAssets,
    } satisfies DerivedOrderRecord;
  });
}

export async function loadDerivedOrders(teamId: string, userId?: string | null): Promise<DerivedOrderRecord[]> {
  const [storedOrders, membersResult, approvalsByOrderId, dispatchesByOrderId] = await Promise.all([
    listStoredOrders(teamId),
    listViewerWorkspaceMembers(userId),
    loadOrderApprovalsByOrderId(teamId),
    loadOrderDispatchesByOrderId(teamId),
  ]);

  const approvedQuoteDerivedOrdersPromise = loadApprovedQuoteDerivedOrders(teamId, userId);

  if (storedOrders.length > 0) {
    const storedQuoteIds = Array.from(new Set(storedOrders.map((order) => order.quote_id ?? "").filter(Boolean)));
    const storedCustomerIds = Array.from(
      new Set(storedOrders.map((order) => order.customer_id?.trim?.() ?? "").filter(Boolean))
    );
    const storedLeadLookupNames = Array.from(
      new Set(
        storedOrders
          .filter((order) => !(order.customer_id?.trim?.()))
          .map((order) => (order.customer_name ?? "").trim())
          .filter(Boolean)
      )
    );
    // Standalone-задачі (ручні замовлення) не знайти за quote_id — тільки за soft-link на замовленні.
    // Колонка текстова, а activity_log.id — uuid: непридатне значення завалило б увесь запит.
    const storedDesignTaskIds = Array.from(
      new Set(storedOrders.map((order) => order.design_task_id?.trim?.() ?? "").filter(isUuid))
    );
    const [
      orderItems,
      storedQuoteItems,
      linkedQuotes,
      linkedQuoteRuns,
      designTaskRows,
      linkedDesignTaskRows,
      storedCustomersResult,
      storedLeadsResult,
      approvedQuoteDerivedOrders,
      externalContracts,
    ] = await Promise.all([
      listStoredOrderItems(teamId, storedOrders.map((order) => order.id)),
      storedQuoteIds.length > 0 ? listQuoteItemsForQuotes({ teamId, quoteIds: storedQuoteIds }) : [],
      storedQuoteIds.length > 0 ? listQuotesByIds(teamId, storedQuoteIds) : [],
      listQuoteRunsForQuotes({ quoteIds: storedQuoteIds }).then((runsByQuote) =>
        storedQuoteIds.map((quoteId) => ({ quoteId, runs: runsByQuote.get(quoteId) ?? [] }))
      ),
      storedQuoteIds.length > 0
        ? supabase
            .from("activity_log")
            .select("entity_id,metadata")
            .eq("team_id", teamId)
            .eq("action", "design_task")
            .in("entity_id", storedQuoteIds)
            .order("created_at", { ascending: false })
        : Promise.resolve({ data: [], error: null }),
      storedDesignTaskIds.length > 0
        ? supabase
            .from("activity_log")
            .select("id,metadata")
            .eq("team_id", teamId)
            .eq("action", "design_task")
            .in("id", storedDesignTaskIds)
        : Promise.resolve({ data: [], error: null }),
      storedCustomerIds.length > 0
        ? supabase
            .schema("tosho")
            .from("customers")
            .select(
              "id,name,legal_name,logo_url,contacts,contact_phone,contact_email,tax_id,iban,signatory_name,signatory_position,legal_entities,payment_type"
            )
            .in("id", storedCustomerIds)
        : Promise.resolve({ data: [] as unknown[], error: null }),
      (async () => {
        if (storedLeadLookupNames.length === 0) return [] as LeadRecord[];
        const [byCompany, byLegal] = await Promise.all([
          supabase
            .schema("tosho")
            .from("leads")
            .select("id,company_name,legal_name,logo_url,email,phone_numbers,signatory_name,signatory_position")
            .eq("team_id", teamId)
            .in("company_name", storedLeadLookupNames),
          supabase
            .schema("tosho")
            .from("leads")
            .select("id,company_name,legal_name,logo_url,email,phone_numbers,signatory_name,signatory_position")
            .eq("team_id", teamId)
            .in("legal_name", storedLeadLookupNames),
        ]);
        const merged = [
          ...(((byCompany.data ?? []) as unknown) as LeadRecord[]),
          ...(((byLegal.data ?? []) as unknown) as LeadRecord[]),
        ];
        const unique = new Map<string, LeadRecord>();
        merged.forEach((row) => {
          if (row?.id) unique.set(row.id, row);
        });
        return Array.from(unique.values());
      })(),
      approvedQuoteDerivedOrdersPromise,
      listCustomerContracts(teamId, storedCustomerIds),
    ] as const);
    if (storedCustomersResult.error) throw storedCustomersResult.error;

    // Позиції, докладені з інших прорахунків (REQ-344), тягнуть і свої прорахунки.
    const foreign = await loadForeignOrderQuotes({
      teamId,
      orderQuoteItemIds: orderItems.map((item) => item.quote_item_id),
      knownQuoteItemIds: new Set((storedQuoteItems ?? []).map((item) => item.id)),
      knownQuoteIds: storedQuoteIds,
    });
    const orderedQuoteIds = new Set([...storedQuoteIds, ...foreign.quoteIds]);

    const storedQuoteItemById = new Map<string, QuoteItemExportRow>();
    const storedCatalogModelIds = new Set<string>();
    const storedMethodIds = new Set<string>();
    [...(storedQuoteItems ?? []), ...foreign.quoteItems].forEach((item) => {
      storedQuoteItemById.set(item.id, item);
      if (typeof item.catalog_model_id === "string" && item.catalog_model_id.trim()) {
        storedCatalogModelIds.add(item.catalog_model_id.trim());
      }
      parseQuoteItemMethodIds(item.methods).forEach((methodId) => storedMethodIds.add(methodId));
    });
    orderItems.forEach((item) => {
      if (typeof item.catalog_model_id === "string" && item.catalog_model_id.trim()) {
        storedCatalogModelIds.add(item.catalog_model_id.trim());
      }
      parseQuoteItemMethodIds(item.methods).forEach((methodId) => storedMethodIds.add(methodId));
    });
    const [storedCatalogModelsById, storedMethodNamesById] = await Promise.all([
      listCatalogModelsByIds(Array.from(storedCatalogModelIds)),
      listCatalogMethodNamesByIds(Array.from(storedMethodIds)),
    ]);
    const itemsByOrderId = new Map<string, DerivedOrderItem[]>();
    orderItems.forEach((item) => {
      const orderId = item.order_id ?? "";
      if (!orderId) return;
      const list = itemsByOrderId.get(orderId) ?? [];
      list.push({
        id: item.id,
        quoteItemId: item.quote_item_id ?? null,
        position: Number(item.position ?? list.length + 1) || list.length + 1,
        name: (item.name ?? "").trim() || "Позиція без назви",
        documentName: item.document_name?.trim?.() || null,
        description: item.description?.trim?.() || null,
        methodsSummary: formatQuoteItemMethodsSummary(item.methods, storedMethodNamesById),
        catalogModelId: item.catalog_model_id?.trim?.() || null,
        catalogSourceUrl: null,
        qty: Number(item.qty ?? 0) || 0,
        unit: normalizeUnitLabel(item.unit ?? "шт."),
        unitPrice: Number(item.unit_price ?? 0) || 0,
        lineTotal: Number(item.line_total ?? 0) || 0,
        imageUrl: item.image_url?.trim?.() || null,
        thumbUrl: item.thumb_url?.trim?.() || null,
        kind: parseItemKind(item.item_kind),
        metadata: parseOrderItemMetadata(item.metadata),
        specText: item.spec_text?.trim?.() || null,
      });
      itemsByOrderId.set(orderId, list);
    });
    const linkedQuoteById = new Map(linkedQuotes.map((quote) => [quote.id, quote]));
    const linkedRunsByQuoteId = new Map([...linkedQuoteRuns, ...foreign.quoteRuns].map((entry) => [entry.quoteId, entry.runs]));
    const storedCustomerById = new Map<string, CustomerRecord>();
    (((storedCustomersResult.data ?? []) as unknown) as CustomerRecord[]).forEach((customer) => {
      storedCustomerById.set(customer.id, customer);
    });
    const storedLeadByLookup = new Map<string, LeadRecord>();
    storedLeadsResult.forEach((lead) => {
      const companyKey = normalizeLookupKey(lead.company_name);
      const legalKey = normalizeLookupKey(lead.legal_name);
      if (companyKey) storedLeadByLookup.set(companyKey, lead);
      if (legalKey) storedLeadByLookup.set(legalKey, lead);
    });
    const designAssetsByQuoteId = new Map<string, { visualization: OrderDesignAsset[]; layout: OrderDesignAsset[] }>();
    // Без них замовлення, створене до погодження візуалу, його б не побачило (p42).
    const designTaskSnapshotsByQuoteId = new Map<string, DesignTaskSnapshot[]>();
    for (const row of ([...(designTaskRows.data ?? []), ...foreign.designTaskRows] as unknown) as Array<{
      entity_id?: string | null;
      metadata?: Record<string, unknown> | null;
    }>) {
      const metadata = row.metadata ?? {};
      const quoteId =
        typeof metadata.quote_id === "string" && metadata.quote_id.trim()
          ? metadata.quote_id.trim()
          : typeof row.entity_id === "string" && row.entity_id.trim()
            ? row.entity_id.trim()
            : "";
      if (!quoteId || !orderedQuoteIds.has(quoteId)) continue;
      const snapshot = await buildDesignTaskSnapshot(metadata);
      designTaskSnapshotsByQuoteId.set(quoteId, [...(designTaskSnapshotsByQuoteId.get(quoteId) ?? []), snapshot]);
      const statusRaw = typeof metadata.status === "string" ? metadata.status.trim().toLowerCase() : "new";
      if (!(statusRaw in DESIGN_STATUS_LABELS) || statusRaw !== "approved") continue;
      const existing = designAssetsByQuoteId.get(quoteId) ?? { visualization: [], layout: [] };
      const visualizationAssets = await parseOrderDesignAssets(metadata, "visualization");
      const layoutAssets = await parseOrderDesignAssets(metadata, "layout");
      designAssetsByQuoteId.set(quoteId, {
        visualization: dedupeDesignAssets([...existing.visualization, ...visualizationAssets]),
        layout: dedupeDesignAssets([...existing.layout, ...layoutAssets]),
      });
    }

    // Задача, привʼязана до самого замовлення (orders.design_task_id). Її поточний стан —
    // єдине джерело правди про дизайн для ручних замовлень: колонки has_approved_* пишуться
    // лише при створенні й після погодження задачі не оновлюються.
    const designTaskByLinkId = new Map<string, DesignTaskSnapshot>();
    for (const row of (((linkedDesignTaskRows.data ?? []) as unknown) as Array<{
      id?: string | null;
      metadata?: Record<string, unknown> | null;
    }>)) {
      const taskId = typeof row.id === "string" ? row.id.trim() : "";
      if (!taskId) continue;
      designTaskByLinkId.set(taskId, await buildDesignTaskSnapshot(row.metadata ?? {}));
    }

    const memberById = new Map(
      membersResult.map((member) => [
        member.userId,
        { label: member.label, avatarUrl: member.avatarDisplayUrl ?? null },
      ])
    );

    const contractByCustomerId = buildContractByCustomerId(storedOrders, externalContracts);

    const storedRecords = storedOrders.map((order) => {
      const manager = order.manager_user_id ? memberById.get(order.manager_user_id) : null;
      const baseItems = itemsByOrderId.get(order.id) ?? [];
      const linkedQuote = order.quote_id ? linkedQuoteById.get(order.quote_id) ?? null : null;
      // Прорахунки замовлення — усі, з яких прийшли його позиції, а не лише той, з якого почали.
      const orderQuoteIds = new Set<string>(order.quote_id ? [order.quote_id] : []);
      baseItems.forEach((item) => {
        const sourceQuoteId = item.quoteItemId ? storedQuoteItemById.get(item.quoteItemId)?.quote_id : null;
        if (sourceQuoteId) orderQuoteIds.add(sourceQuoteId);
      });
      const items = baseItems.map((item) => {
        const quoteItem = item.quoteItemId ? storedQuoteItemById.get(item.quoteItemId) ?? null : null;
        const itemQuoteId = quoteItem?.quote_id ?? order.quote_id ?? null;
        const linkedRuns = itemQuoteId ? linkedRunsByQuoteId.get(itemQuoteId) ?? [] : [];
        const catalogModelId = quoteItem?.catalog_model_id?.trim?.() || item.catalogModelId?.trim?.() || "";
        const catalogModel = catalogModelId ? storedCatalogModelsById.get(catalogModelId) ?? null : null;
        const attachmentImage = parseQuoteItemAttachmentImage(quoteItem?.attachment);
        const nextThumbUrl = item.thumbUrl ?? catalogModel?.thumb_url ?? catalogModel?.image_url ?? attachmentImage ?? null;
        const nextImageUrl = item.imageUrl ?? catalogModel?.image_url ?? catalogModel?.thumb_url ?? attachmentImage ?? null;
        const description = resolveQuoteItemDescription(quoteItem, catalogModel) ?? item.description ?? null;
        const methodsSummary =
          quoteItem?.methods ? formatQuoteItemMethodsSummary(quoteItem.methods, storedMethodNamesById) : item.methodsSummary;
        const itemRuns = collectRunsForItem(linkedRuns, item, baseItems.length);
        const itemRun = pickApprovedRun(itemRuns) ?? itemRuns[0] ?? null;
        if (!itemRun) {
          return {
            ...item,
            description,
            methodsSummary,
            catalogSourceUrl: catalogModel?.source_url ?? item.catalogSourceUrl ?? null,
            imageUrl: nextImageUrl,
            thumbUrl: nextThumbUrl,
          };
        }
        // ЗБЕРЕЖЕНЕ ЗАМОВЛЕННЯ — ЗНІМОК, І ЙОГО ВЛАСНІ ЧИСЛА ГОЛОВНІ.
        //
        // Було навпаки: тираж прорахунку перебивав збережену позицію. Через це
        // правка прорахунку тихо рухала суму вже підписаного замовлення — при
        // тому, що сама картка прорахунку позиції після замовлення закриває
        // саме щоб «не розвести документи». Тепер тираж лише заповнює
        // порожнечу (нуль) у старих замовленнях, а не переписує домовлене.
        const runQuantity = Math.max(0, Number(itemRun.quantity) || 0);
        const unitPrice = getRunUnitPrice(itemRun);
        const lineTotal = getRunLineTotal(itemRun);
        return {
          ...item,
          qty: item.qty > 0 ? item.qty : runQuantity,
          unitPrice: item.unitPrice > 0 ? item.unitPrice : unitPrice,
          lineTotal: item.lineTotal > 0 ? item.lineTotal : lineTotal,
          description,
          methodsSummary,
          catalogSourceUrl: catalogModel?.source_url ?? item.catalogSourceUrl ?? null,
          imageUrl: nextImageUrl,
          thumbUrl: nextThumbUrl,
        };
      });
      const computedTotal = items.reduce((sum, item) => sum + item.lineTotal, 0);
      const plannedLogistics = getPlannedLogistics(
        baseItems.map((item) => {
          const itemQuoteId = (item.quoteItemId ? storedQuoteItemById.get(item.quoteItemId)?.quote_id : null) ?? order.quote_id;
          const itemRuns = collectRunsForItem(itemQuoteId ? linkedRunsByQuoteId.get(itemQuoteId) ?? [] : [], item, baseItems.length);
          return pickApprovedRun(itemRuns) ?? itemRuns[0] ?? null;
        })
      );
      // Прапорці погодження пишуться один раз при створенні замовлення. Замовлення без
      // нанесення дизайну не потребує взагалі — вважаємо вимогу закритою, інакше СП і
      // техкарта вічно чекали б на візуал, якого ніхто не малюватиме.
      const requiresDesignApproval = hasImprintItems(items);
      const linkedDesignTaskId = order.design_task_id?.trim?.() || "";
      const linkedDesignTask = linkedDesignTaskId ? designTaskByLinkId.get(linkedDesignTaskId) ?? null : null;
      // Прапорець із моменту створення тільки додає, ніколи не забирає: задачу могли погодити
      // вже після того, як замовлення завели (ручні замовлення з новою дизайн-задачею).
      const knownDesignTasks = [
        ...Array.from(orderQuoteIds).flatMap((quoteId) => designTaskSnapshotsByQuoteId.get(quoteId) ?? []),
        ...(linkedDesignTask ? [linkedDesignTask] : []),
      ];
      const hasApprovedVisualization =
        Boolean(order.has_approved_visualization) ||
        !requiresDesignApproval ||
        knownDesignTasks.some(isVisualizationApprovedByTask);
      const visualizationPending = isVisualizationPending(requiresDesignApproval, order.has_approved_visualization, knownDesignTasks);
      const hasApprovedLayout =
        Boolean(order.has_approved_layout) ||
        !requiresDesignApproval ||
        Boolean(linkedDesignTask && isLayoutApprovedByTask(linkedDesignTask));
      const orderQuoteDesignAssets = Array.from(orderQuoteIds).flatMap((quoteId) => {
        const assets = designAssetsByQuoteId.get(quoteId);
        return assets ? [assets] : [];
      });
      const quoteDesignAssets =
        orderQuoteDesignAssets.length > 0
          ? {
              visualization: orderQuoteDesignAssets.flatMap((assets) => assets.visualization),
              layout: orderQuoteDesignAssets.flatMap((assets) => assets.layout),
            }
          : null;
      const linkedTaskAssets =
        linkedDesignTask?.status === "approved"
          ? {
              visualization: linkedDesignTask.approvedVisualizationFiles,
              layout: linkedDesignTask.approvedLayoutFiles,
            }
          : null;
      const linkedDesignAssets = {
        visualization: dedupeDesignAssets([
          ...(quoteDesignAssets?.visualization ?? []),
          ...(linkedTaskAssets?.visualization ?? []),
        ]),
        layout: dedupeDesignAssets([...(quoteDesignAssets?.layout ?? []), ...(linkedTaskAssets?.layout ?? [])]),
      };
      const customer =
        order.customer_id?.trim?.() ? storedCustomerById.get(order.customer_id.trim()) ?? null : null;
      const leadLookupName =
        order.customer_name?.trim?.() ||
        linkedQuote?.customer_name?.trim?.() ||
        "";
      const lead =
        !customer && leadLookupName
          ? storedLeadByLookup.get(normalizeLookupKey(leadLookupName)) ?? null
          : null;
      // Картка виграє у знімка, поки СП не підписана — див. resolveOrderRequisites.
      const requisites = resolveOrderRequisites({
        entities: customer ? parseCustomerLegalEntities(customer) : [],
        snapshot: {
          legalEntityLabel: order.legal_entity_label,
          taxId: order.customer_tax_id,
          iban: order.customer_iban,
          bankDetails: order.customer_bank_details,
          legalAddress: order.customer_legal_address,
          signatoryLabel: order.signatory_label,
          signatoryAuthority: order.customer_signatory_authority,
        },
        customer: customer
          ? {
              legalName: customer.legal_name,
              taxId: customer.tax_id,
              iban: customer.iban,
              signatoryName: customer.signatory_name,
              signatoryPosition: customer.signatory_position,
            }
          : null,
        lead: lead ? { signatoryName: lead.signatory_name, signatoryPosition: lead.signatory_position } : null,
        signed: Boolean(order.specification_signed_at),
      });
      const {
        legalEntityLabel,
        taxId: customerTaxId,
        vatId: customerVatId,
        vatRate: customerVatRate,
        iban: customerIban,
        legalAddress: customerLegalAddress,
        signatoryName: customerSignatoryName,
        signatoryPosition: customerSignatoryPosition,
        signatoryAuthority: customerSignatoryAuthority,
      } = requisites;
      const paymentMethodId =
        normalizePaymentMethodId(order.payment_method_id) ||
        (isCashlessPaymentMethod(null, order.payment_method_label) ? "bank_uah" : "cash");
      const paymentMethodLabel =
        order.payment_method_label?.trim() || PAYMENT_METHOD_LABELS[paymentMethodId] || "Не вказано";
      // Власний договір завжди виграє; успадкований підставляється лише там, де порожньо.
      const ownContractCreatedAt = order.contract_created_at ?? null;
      const inheritedContract = ownContractCreatedAt
        ? null
        : order.customer_id?.trim?.()
          ? (contractByCustomerId.get(contractInheritanceKey(order.customer_id.trim(), order.our_legal_entity_id)) ?? null)
          : null;
      const contractCreatedAt = ownContractCreatedAt ?? inheritedContract?.createdAt ?? null;
      const orderDocuments = getOrderDocuments(order);
      const contractReady = Boolean(
        order.party_type !== "lead" &&
          legalEntityLabel &&
          customerTaxId &&
          customerIban &&
          customerLegalAddress &&
          customerSignatoryName &&
          customerSignatoryPosition &&
          customerSignatoryAuthority &&
          (order.contact_email?.trim?.() || customer?.contact_email?.trim?.()) &&
          (order.contact_phone?.trim?.() || customer?.contact_phone?.trim?.())
      );
      const specificationReady = Boolean(
        items.length > 0 &&
          isCashlessPaymentMethod(paymentMethodId, paymentMethodLabel) &&
          contractCreatedAt
      );
      return {
        id: order.id,
        source: "stored",
        quoteId: order.quote_id ?? order.id,
        linkedQuoteId: order.quote_id ?? null,
        quoteNumber: order.quote_number?.trim() || order.quote_id?.slice(0, 8) || order.id.slice(0, 8),
        sourceQuoteNumber: linkedQuote?.number ?? null,
        deliveryType: order.delivery_type?.trim?.() || null,
        deliveryDetails: order.delivery_details ?? null,
        plannedLogistics,
        packaging: order.packaging?.trim?.() || null,
        designTaskId: order.design_task_id?.trim?.() || null,
        designTaskNumber: order.design_task_number?.trim?.() || null,
        customerId: order.customer_id?.trim?.() || null,
        customerName: order.customer_name?.trim() || "Контрагент без назви",
        customerLogoUrl:
          customer?.logo_url?.trim?.() ??
          lead?.logo_url?.trim?.() ??
          linkedQuote?.customer_logo_url?.trim?.() ??
          order.customer_logo_url?.trim?.() ??
          null,
        partyType: order.party_type === "lead" ? "lead" : "customer",
        managerUserId: order.manager_user_id ?? null,
        managerLabel: manager?.label ?? order.manager_label?.trim?.() ?? "Менеджер не призначений",
        managerAvatarUrl: manager?.avatarUrl ?? null,
        createdAt: order.created_at ?? null,
        updatedAt: order.updated_at ?? null,
        currency: isValidCurrency(order.currency) ? String(order.currency).toUpperCase() : "UAH",
        total: Number(order.total ?? 0) || Number(linkedQuote?.total ?? 0) || computedTotal,
        items,
        itemCount: items.length,
        paymentMethodId,
        paymentRail: paymentMethodLabel,
        paymentTerms: order.payment_terms?.trim() || DEFAULT_PAYMENT_TERMS,
        prepaymentPct: parseNullableNumber(order.prepayment_pct) ?? inheritedContract?.prepaymentPct ?? null,
        balancePct: parseNullableNumber(order.balance_pct) ?? inheritedContract?.balancePct ?? null,
        balanceTiming: parseBalanceTiming(order.balance_timing) ?? inheritedContract?.balanceTiming ?? null,
        balanceDaysAfterShipment:
          parseNullableNumber(order.balance_days_after_shipment) ??
          inheritedContract?.balanceDaysAfterShipment ??
          null,
        balanceDaysKind: normalizeBalanceDaysKind(order.balance_days_kind ?? inheritedContract?.balanceDaysKind),
        incotermsCode: order.incoterms_code?.trim() || DEFAULT_INCOTERMS_CODE,
        incotermsPlace: order.incoterms_place?.trim?.() || (linkedQuote ? resolveDeliveryPlace(linkedQuote) : null),
        orderStatus: order.order_status?.trim() || "new",
        paymentStatus: order.payment_status?.trim() || "awaiting_payment",
        deliveryStatus: order.delivery_status?.trim() || "not_shipped",
        contactEmail: order.contact_email?.trim?.() || null,
        contactPhone: order.contact_phone?.trim?.() || null,
        contactTelegram:
          parseCustomerContacts(customer).find((entry) => (entry.telegram ?? "").trim())?.telegram?.trim() || null,
        legalEntityLabel,
        customerTaxId,
        customerVatId,
        customerVatRate,
        customerIban,
        customerBankDetails: requisites.bankDetails,
        customerLegalAddress,
        customerSignatoryName,
        customerSignatoryPosition,
        customerSignatoryAuthority,
        signatoryLabel: buildSignatoryLabel(customerSignatoryName, customerSignatoryPosition),
        contractCreatedAt,
        specificationCreatedAt: order.specification_created_at ?? null,
        specificationNumber: order.specification_number ?? null,
        specIncludeVisualization: order.spec_include_visualization ?? null,
        specTemplate: parseSpecTemplate(order.spec_template),
        contractNumber: order.contract_number?.trim?.() || inheritedContract?.number || null,
        contractDate: order.contract_date?.trim?.() || inheritedContract?.date || null,
        // На відміну від договору, номер рахунку належить лише цьому замовленню — ніколи не успадковується.
        invoiceNumber: order.invoice_number?.trim?.() || null,
        invoiceCreatedAt: order.invoice_created_at ?? null,
        invoiceDate: order.invoice_date ?? null,
        invoiceRequestedAt: order.invoice_requested_at ?? null,
        invoiceRequestedBy: order.invoice_requested_by ?? null,
        invoiceIssuedBy: order.invoice_issued_by ?? null,
        invoiceReturnedAt: order.invoice_returned_at ?? null,
        invoiceReturnNote: order.invoice_return_note?.trim?.() || null,
        contractSignedAt: order.contract_signed_at ?? inheritedContract?.signedAt ?? null,
        contractSignedVia: parseSignatureVia(order.contract_signed_via) ?? inheritedContract?.signedVia ?? null,
        specificationSignedAt: order.specification_signed_at ?? null,
        specificationSignedVia: parseSignatureVia(order.specification_signed_via),
        approvals: approvalsByOrderId.get(order.id) ?? [],
        documentDispatches: dispatchesByOrderId.get(order.id) ?? [],
        npTtnNumber: order.np_ttn_number?.trim?.() || null,
        npTtnRef: order.np_ttn_ref?.trim?.() || null,
        npTtnCost:
          order.np_ttn_cost === null || order.np_ttn_cost === undefined || order.np_ttn_cost === ""
            ? null
            : Number(order.np_ttn_cost),
        npTtnEstimatedDelivery: order.np_ttn_estimated_delivery?.trim?.() || null,
        npTtnCreatedAt: order.np_ttn_created_at ?? null,
        contractProductionDays:
          parseNullableNumber(order.contract_production_days) || inheritedContract?.productionDays || null,
        contractAutoProlongation:
          order.contract_auto_prolongation === true || inheritedContract?.autoProlongation === true,
        // Ручні замовлення створюються з порожнім знімком статусів — показуємо живий стан задачі.
        designStatuses:
          Array.isArray(order.design_statuses) && order.design_statuses.length > 0
            ? order.design_statuses
            : linkedDesignTask
              ? [DESIGN_STATUS_LABELS[linkedDesignTask.status] ?? linkedDesignTask.status]
              : [],
        docs: {
          contract: contractReady,
          invoice: items.length > 0 || Boolean(orderDocuments.invoice),
          specification: specificationReady,
          techCard: (items.length > 0 && hasApprovedVisualization && hasApprovedLayout) || Boolean(orderDocuments.techCard),
        },
        readinessSteps: Array.isArray(order.readiness_steps) ? order.readiness_steps : [],
        blockers: Array.isArray(order.blockers) ? order.blockers : [],
        // Колонка теж знімок: ручне замовлення лягає в «Дизайн» і саме звідти не вийде.
        // Погодили задачу — випускаємо картку далі (у зворотний бік не рухаємо).
        readinessColumn:
          order.readiness_column === "design" && hasApprovedVisualization && hasApprovedLayout
            ? "ready"
            : order.readiness_column ?? "ready",
        inheritedContractOrderNumber: inheritedContract?.orderNumber ?? null,
        inheritedContractOrderId: inheritedContract?.orderId ?? null,
        externalContract: inheritedContract?.external ?? null,
        ourLegalEntityId: order.our_legal_entity_id ?? null,
        executor: executorFromSnapshot(order.our_legal_entity),
        closingDocument: parseClosingDocument(order.closing_document),
        actNumber: order.act_number?.trim?.() || null,
        actDate: order.act_date ?? null,
        waybillNumber: order.waybill_number?.trim?.() || null,
        waybillDate: order.waybill_date ?? null,
        requiresDesignApproval,
        hasApprovedVisualization,
        visualizationPending,
        hasApprovedLayout,
        approvedVisualizationAssets: linkedDesignAssets.visualization,
        approvedLayoutAssets: linkedDesignAssets.layout,
      } satisfies DerivedOrderRecord;
    });

    // Прорахунок, хоч одна позиція якого вже в замовленні, у «чекають замовлення» не показуємо:
    // решту його позицій додають із картки прорахунку.
    const derivedPendingRecords = approvedQuoteDerivedOrders.filter((record) => !orderedQuoteIds.has(record.quoteId));

    return [...storedRecords, ...derivedPendingRecords];
  }

  return await approvedQuoteDerivedOrdersPromise;
}

export async function loadOrderCreationDraft(teamId: string, quoteId: string, userId?: string | null) {
  const approvedQuotes = await loadApprovedQuoteDerivedOrders(teamId, userId);
  const readiness = approvedQuotes.find((entry) => entry.quoteId === quoteId || entry.id === quoteId) ?? null;
  if (!readiness) {
    throw new Error("Замовлення можна створити тільки із затвердженого прорахунку.");
  }

  const selectableItems = readiness.items.map((item) => ({
    ...item,
    quoteItemId: item.quoteItemId ?? item.id,
  }));
  const [orderedItemNumbers, appendTargets] = await Promise.all([
    loadOrderedQuoteItemNumbers(teamId, selectableItems.map((item) => item.quoteItemId ?? item.id)),
    loadOrderAppendTargets(teamId, readiness.customerId, readiness.currency),
  ]);

  return {
    quoteId,
    quoteNumber: readiness.quoteNumber,
    readiness,
    selectableItems,
    orderedItemNumbers,
    appendTargets,
  } satisfies OrderCreationDraft;
}

export async function createOrderFromApprovedQuote(params: {
  teamId: string;
  quoteId: string;
  selectedQuoteItemIds: string[];
  userId?: string | null;
}) {
  const draft = await loadOrderCreationDraft(params.teamId, params.quoteId, params.userId);
  const selectedIds = new Set(params.selectedQuoteItemIds.filter(Boolean));
  // Позиції, що вже пішли в інше замовлення, вдруге не продаємо (REQ-344): з прорахунку
  // можна взяти частину зараз, а решту — пізніше окремим замовленням.
  const selectedItems = draft.selectableItems.filter((item) => {
    const id = item.quoteItemId ?? item.id;
    return selectedIds.has(id) && !draft.orderedItemNumbers[id];
  });

  if (draft.readiness.partyType !== "customer") {
    throw new Error("Не можна створити замовлення на ліда. Спочатку переведіть його у замовника.");
  }
  if (draft.readiness.blockers.length > 0) {
    throw new Error(`Не можна створити замовлення. Блокери: ${draft.readiness.blockers.join(", ")}.`);
  }
  if (selectedItems.length === 0) {
    throw new Error("Виберіть хоча б одну позицію, якої ще немає в замовленні.");
  }

  const orderId = crypto.randomUUID();
  const nowIso = new Date().toISOString();
  const orderTotal = roundMoney(selectedItems.reduce((sum, item) => sum + roundMoney(item.lineTotal), 0));

  const orderNumber = await getNextOrderNumber(params.teamId);
  const orderPayload = {
    id: orderId,
    team_id: params.teamId,
    quote_id: params.quoteId,
    quote_number: orderNumber,
    customer_id: draft.readiness.customerId,
    customer_name: draft.readiness.customerName,
    customer_logo_url: draft.readiness.customerLogoUrl,
    party_type: draft.readiness.partyType,
    manager_user_id: params.userId ?? null,
    manager_label: draft.readiness.managerLabel,
    currency: draft.readiness.currency,
    total: orderTotal,
    payment_method_id: draft.readiness.paymentMethodId,
    payment_method_label: draft.readiness.paymentRail,
    payment_terms: draft.readiness.paymentTerms,
    incoterms_code: draft.readiness.incotermsCode,
    incoterms_place: draft.readiness.incotermsPlace,
    order_status: "new",
    payment_status: "awaiting_payment",
    delivery_status: "not_shipped",
    contact_email: draft.readiness.contactEmail,
    contact_phone: draft.readiness.contactPhone,
    legal_entity_label: draft.readiness.legalEntityLabel,
    customer_tax_id: draft.readiness.customerTaxId,
    customer_iban: draft.readiness.customerIban,
    customer_bank_details: draft.readiness.customerBankDetails,
    customer_legal_address: draft.readiness.customerLegalAddress,
    signatory_label: draft.readiness.signatoryLabel,
    customer_signatory_authority: draft.readiness.customerSignatoryAuthority,
    design_statuses: draft.readiness.designStatuses,
    documents: {
      contract: draft.readiness.docs.contract,
      invoice: draft.readiness.docs.invoice,
      specification: false,
      techCard: draft.readiness.docs.techCard,
    },
    readiness_steps: draft.readiness.readinessSteps,
    blockers: [],
    readiness_column: "ready",
    has_approved_visualization: draft.readiness.hasApprovedVisualization,
    has_approved_layout: draft.readiness.hasApprovedLayout,
    // Продавець із КП — той, від кого замовник бачив ціну; немає — як раніше,
    // з останнього замовлення замовника.
    ...legalEntityInsertColumns(
      await resolveOrderLegalEntity({
        teamId: params.teamId,
        customerId: draft.readiness.customerId,
        explicitId: await fetchQuoteSellerId(params.quoteId),
      })
    ),
    created_at: nowIso,
    updated_at: nowIso,
  };

  const { error: insertOrderError } = await supabase.schema("tosho").from("orders").insert(orderPayload);
  if (insertOrderError) {
    if (isMissingOrdersRelationMessage(insertOrderError.message)) {
      throw new Error("Таблиці замовлень ще не створені. Запустіть scripts/orders-schema.sql.");
    }
    if (isMissingOrdersColumnMessage(insertOrderError.message)) {
      throw new Error("Таблиця замовлень не має полів для СП. Запустіть оновлений scripts/orders-schema.sql.");
    }
    throw insertOrderError;
  }

  const orderItemsPayload = selectedItems.map((item, index) => ({
    ...toOrderItemPayload(item),
    id: crypto.randomUUID(),
    team_id: params.teamId,
    order_id: orderId,
    position: Number(item.position ?? index + 1) || index + 1,
  }));

  const { error: insertItemsError } = await supabase.schema("tosho").from("order_items").insert(orderItemsPayload);
  if (insertItemsError) {
    await discardEmptyOrder(params.teamId, orderId, orderNumber);
    const conflict = describeOrderItemConflict(insertItemsError);
    if (conflict) throw conflict;
    if (isMissingOrdersRelationMessage(insertItemsError.message) || isMissingOrdersColumnMessage(insertItemsError.message)) {
      throw new Error("Таблиці позицій замовлень не мають полів для СП. Запустіть оновлений scripts/orders-schema.sql.");
    }
    throw insertItemsError;
  }

  return { id: orderId, created: true as const };
}

/**
 * Створити замовлення напряму, без затвердженого прорахунку.
 * Позиції та ціни задаються вручну; реквізити/контакти/підписант підтягуються
 * з картки Замовника (як у deriv-потоці). quote_id лишається null.
 */
export async function createManualOrder(params: CreateManualOrderParams) {
  const items = params.items
    .map((item) => {
      // Нанесення цього товару: тримаємо і id (для звʼязку з каталогом), і label (для рендеру).
      const prints = (item.printApplications ?? [])
        .map((app) => ({
          method_id: app.methodId?.trim() || null,
          print_position_id: app.positionId?.trim() || null,
          print_width_mm: app.width?.trim() ? Number(app.width) || null : null,
          print_height_mm: app.height?.trim() ? Number(app.height) || null : null,
          label: [
            app.methodLabel?.trim() || "Нанесення",
            app.positionLabel?.trim() || "",
            app.width?.trim() || app.height?.trim() ? `${app.width?.trim() || "?"}×${app.height?.trim() || "?"} мм` : "",
          ]
            .filter(Boolean)
            .join(" · "),
        }))
        .filter((app) => app.method_id || app.print_position_id || app.print_width_mm || app.print_height_mm);

      return {
        name: (item.name ?? "").trim(),
        description: item.description?.trim() || null,
        qty: Math.max(0, Number(item.qty) || 0),
        unit: normalizeUnitLabel(item.unit || "шт."),
        unitPrice: Math.max(0, Number(item.unitPrice) || 0),
        catalogModelId: item.catalogModelId?.trim() || null,
        imageUrl: item.imageUrl?.trim() || null,
        thumbUrl: item.thumbUrl?.trim() || null,
        kind: parseItemKind(item.kind),
        prints,
        metadata: compactOrderItemMetadata(item.metadata),
      };
    })
    .filter((item) => item.name.length > 0);

  if (!params.customerId?.trim()) {
    throw new Error("Оберіть Замовника для замовлення.");
  }
  if (items.length === 0) {
    throw new Error("Додайте хоча б одну позицію з назвою.");
  }

  const customerQuery = await supabase
    .schema("tosho")
    .from("customers")
    .select(
      "id,name,legal_name,logo_url,contacts,contact_phone,contact_email,tax_id,iban,signatory_name,signatory_position,legal_entities,payment_type"
    )
    .eq("team_id", params.teamId)
    .eq("id", params.customerId)
    .maybeSingle<CustomerRecord>();
  if (customerQuery.error) throw customerQuery.error;
  const customer = customerQuery.data ?? null;
  if (!customer) {
    throw new Error("Замовника не знайдено. Оновіть сторінку й спробуйте ще раз.");
  }

  const contacts = parseCustomerContacts(customer);
  const primaryLegalEntity = parseCustomerLegalEntities(customer)[0] ?? null;
  const contactEmail =
    contacts.find((entry) => (entry.email ?? "").trim())?.email?.trim() ??
    customer.contact_email?.trim?.() ??
    null;
  const contactPhone =
    contacts.find((entry) => (entry.phone ?? "").trim())?.phone?.trim() ??
    customer.contact_phone?.trim?.() ??
    null;
  const legalEntityLabel =
    primaryLegalEntity && primaryLegalEntity.legalName.trim()
      ? formatCustomerLegalEntityTitle(primaryLegalEntity)
      : customer.legal_name?.trim?.() ?? null;
  const signatoryName =
    primaryLegalEntity?.signatoryName?.trim() || customer.signatory_name?.trim?.() || "";
  const signatoryPosition =
    primaryLegalEntity?.signatoryPosition?.trim() || customer.signatory_position?.trim?.() || "";

  const currency = isValidCurrency(params.currency) ? params.currency.toUpperCase() : "UAH";
  const paymentMethodId = normalizePaymentMethodId(params.paymentMethodId) || "cash";
  const orderTotal = roundMoney(items.reduce((sum, item) => sum + roundMoney(item.qty * item.unitPrice), 0));
  const orderNumber = await getNextOrderNumber(params.teamId);

  // «Є друк» = хоч один товар має нанесення (як у прорахунку — похідне, без окремого прапорця).
  const printCount = items.reduce((sum, item) => sum + item.prints.length, 0);
  const hasPrint = printCount > 0;

  const customerName = customer.name?.trim?.() || customer.legal_name?.trim?.() || "Контрагент без назви";
  const customerLogoUrl = customer.logo_url?.trim?.() ?? null;

  const orderId = crypto.randomUUID();
  const nowIso = new Date().toISOString();

  // Дизайн враховується лише коли є друк.
  const designChoice: ManualOrderDesignChoice = hasPrint ? params.design ?? { mode: "none" } : { mode: "none" };

  // Етап «Дизайн»: очікує лише тоді, коли ми щойно завели нову дизайн-задачу.
  // Готовий дизайн (або відсутність друку) => етап пройдено, рухаємось до Виробництва.
  const designPending = designChoice.mode === "create";
  const designAlreadyApproved = designChoice.mode === "existing" && designChoice.designApproved === true;

  const orderPayload = {
    id: orderId,
    team_id: params.teamId,
    quote_id: null,
    quote_number: orderNumber,
    customer_id: customer.id,
    customer_name: customerName,
    customer_logo_url: customerLogoUrl,
    party_type: "customer",
    manager_user_id: params.managerUserId ?? params.userId ?? null,
    manager_label: params.managerLabel?.trim() || null,
    currency,
    total: orderTotal,
    payment_method_id: paymentMethodId,
    payment_method_label: PAYMENT_METHOD_LABELS[paymentMethodId] ?? PAYMENT_METHOD_LABELS.cash,
    payment_terms: (params.paymentTerms ?? "").trim() || DEFAULT_PAYMENT_TERMS,
    incoterms_code: (params.incotermsCode ?? "").trim() || DEFAULT_INCOTERMS_CODE,
    incoterms_place: params.incotermsPlace?.trim() || null,
    delivery_type: params.deliveryType?.trim() || null,
    delivery_details: params.deliveryDetails ?? null,
    packaging: params.packaging?.trim() || null,
    order_status: designPending ? "in_progress" : "approved",
    payment_status: "awaiting_payment",
    delivery_status: "not_shipped",
    contact_email: contactEmail,
    contact_phone: contactPhone,
    legal_entity_label: legalEntityLabel,
    customer_tax_id: primaryLegalEntity?.taxId?.trim() || customer.tax_id?.trim?.() || null,
    customer_iban: primaryLegalEntity?.iban?.trim() || customer.iban?.trim?.() || null,
    customer_bank_details: null,
    customer_legal_address: primaryLegalEntity?.legalAddress?.trim() || null,
    signatory_label: buildSignatoryLabel(signatoryName, signatoryPosition),
    customer_signatory_authority: primaryLegalEntity?.signatoryAuthority?.trim() || null,
    design_statuses: [],
    documents: { contract: false, invoice: items.length > 0, specification: false, techCard: false },
    readiness_steps: [],
    blockers: [],
    readiness_column: designPending ? "design" : "ready",
    // Без друку дизайн не потрібен — одразу закриваємо вимогу, щоб СП/техкарта не чекали візуалу.
    has_approved_visualization: designAlreadyApproved || !hasPrint,
    has_approved_layout: designAlreadyApproved || !hasPrint,
    closing_document: isCashlessPaymentMethod(paymentMethodId, null)
      ? defaultClosingDocument(items.map((item) => item.kind))
      : null,
    ...legalEntityInsertColumns(
      await resolveOrderLegalEntity({
        teamId: params.teamId,
        customerId: customer.id,
        explicitId: params.ourLegalEntityId,
      })
    ),
    created_at: nowIso,
    updated_at: nowIso,
  };

  let { error: insertOrderError } = await supabase.schema("tosho").from("orders").insert(orderPayload);
  // Grace path: якщо scripts/orders-manual-order-fields.sql ще не застосовано —
  // прибираємо нові колонки й вставляємо базовий набір (логістика/пакування/лінк дизайну втратяться).
  if (insertOrderError && isMissingOrdersColumnMessage(insertOrderError.message)) {
    const {
      delivery_type: _dt,
      delivery_details: _dd,
      packaging: _pk,
      ...baseOrderPayload
    } = orderPayload;
    void _dt;
    void _dd;
    void _pk;
    ({ error: insertOrderError } = await supabase.schema("tosho").from("orders").insert(baseOrderPayload));
  }
  if (insertOrderError) {
    if (isMissingOrdersRelationMessage(insertOrderError.message)) {
      throw new Error("Таблиці замовлень ще не створені. Запустіть scripts/orders-schema.sql.");
    }
    if (isMissingOrdersColumnMessage(insertOrderError.message)) {
      throw new Error("Таблиця замовлень не має потрібних полів. Запустіть оновлений scripts/orders-schema.sql.");
    }
    throw insertOrderError;
  }

  const orderItemsPayload = items.map((item, index) => ({
    id: crypto.randomUUID(),
    team_id: params.teamId,
    order_id: orderId,
    quote_item_id: null,
    position: index + 1,
    name: item.name,
    description: item.description,
    qty: item.qty,
    unit: item.unit,
    unit_price: item.unitPrice,
    line_total: roundMoney(item.qty * item.unitPrice),
    methods: item.prints.length > 0 ? item.prints : null,
    catalog_model_id: item.catalogModelId,
    image_url: item.imageUrl,
    thumb_url: item.thumbUrl,
    item_kind: item.kind,
    metadata: item.metadata,
  }));

  const { error: insertItemsError } = await supabase.schema("tosho").from("order_items").insert(orderItemsPayload);
  if (insertItemsError) {
    // Позиції не збереглися — прибираємо порожнє замовлення, щоб не лишати «сироту».
    await supabase.schema("tosho").from("orders").delete().eq("id", orderId).eq("team_id", params.teamId);
    if (isMissingOrdersRelationMessage(insertItemsError.message) || isMissingOrdersColumnMessage(insertItemsError.message)) {
      throw new Error("Таблиці позицій замовлень ще не готові. Запустіть оновлений scripts/orders-schema.sql.");
    }
    throw insertItemsError;
  }

  // Етап «Дизайн» — привʼязати наявну або створити нову дизайн-задачу (лише коли є друк).
  let designTask: { id: string; number: string | null } | null = null;
  if (designChoice.mode === "existing" && designChoice.designTaskId) {
    designTask = { id: designChoice.designTaskId, number: designChoice.designTaskNumber ?? null };
  } else if (designChoice.mode === "create") {
    designTask = await createStandaloneDesignTaskForOrder({
      teamId: params.teamId,
      userId: params.userId,
      managerUserId: params.managerUserId ?? params.userId ?? null,
      managerLabel: params.managerLabel ?? null,
      customerId: customer.id,
      customerName,
      customerLogoUrl,
      designTaskType: designChoice.designTaskType,
      brief: designChoice.brief ?? null,
      assigneeUserId: designChoice.assigneeUserId ?? null,
      assigneeLabel: designChoice.assigneeLabel ?? null,
      deadline: designChoice.deadline ?? null,
      subject: `Дизайн для ${orderNumber} · ${customerName}`,
      orderId,
      methodsCount: printCount,
    });
  }

  if (designTask) {
    // Окремий const — щоб excess-property-check не спіткнувся об ще-не-згенеровані типи колонок.
    const designLinkPatch = { design_task_id: designTask.id, design_task_number: designTask.number };
    const { error: linkError } = await supabase
      .schema("tosho")
      .from("orders")
      .update(designLinkPatch)
      .eq("id", orderId)
      .eq("team_id", params.teamId);
    // Не валимо все замовлення через невдалий soft-link — воно вже створене.
    if (linkError && !isMissingOrdersColumnMessage(linkError.message)) throw linkError;
  }

  return { id: orderId, created: true as const, orderNumber, designTaskId: designTask?.id ?? null };
}

/**
 * Список дизайн-задач Замовника для «Обрати готовий дизайн».
 * Union двох ознак (як у картці замовника, partyLinkedRecords):
 *   metadata.customer_id === customerId  АБО  metadata.quote_id ∈ (прорахунки цього замовника).
 */
export async function listCustomerDesignTasks(teamId: string, customerId: string): Promise<CustomerDesignTaskOption[]> {
  if (!customerId?.trim()) return [];

  const quotesResult = await supabase
    .schema("tosho")
    .from("quotes")
    .select("id")
    .eq("team_id", teamId)
    .eq("customer_id", customerId);
  if (quotesResult.error) throw quotesResult.error;
  const customerQuoteIds = new Set(
    ((quotesResult.data ?? []) as Array<{ id?: string | null }>)
      .map((row) => row.id ?? "")
      .filter(Boolean)
  );

  type DesignTaskRow = {
    id: string;
    title?: string | null;
    created_at?: string | null;
    status?: string | null;
    design_task_number?: string | null;
    design_task_type?: string | null;
    customer_id?: string | null;
    quote_id?: string | null;
  };
  const columns =
    "id,title,created_at,status:metadata->>status,design_task_number:metadata->>design_task_number,design_task_type:metadata->>design_task_type,customer_id:metadata->>customer_id,quote_id:metadata->>quote_id";
  const baseQuery = () =>
    supabase
      .from("activity_log")
      .select(columns)
      .eq("team_id", teamId)
      .eq("action", "design_task")
      .order("created_at", { ascending: false })
      .limit(200);

  // ВАЖЛИВО: фільтруємо на сервері. Раніше бралися 200 найновіших задач по всій
  // команді й фільтрувались на клієнті — у замовника зі старшими задачами
  // список виходив порожній.
  const byCustomer = await baseQuery().eq("metadata->>customer_id", customerId);
  if (byCustomer.error) throw byCustomer.error;

  const quoteIds = Array.from(customerQuoteIds);
  let byQuoteRows: unknown[] = [];
  if (quoteIds.length > 0) {
    try {
      const byQuote = await baseQuery().in("metadata->>quote_id", quoteIds);
      if (!byQuote.error) byQuoteRows = byQuote.data ?? [];
    } catch {
      // Фільтр по JSON-полю може не підтримуватись — тоді лишаємось на вибірці за customer_id.
      byQuoteRows = [];
    }
  }

  const merged = new Map<string, DesignTaskRow>();
  for (const row of ([...(byCustomer.data ?? []), ...byQuoteRows] as unknown) as DesignTaskRow[]) {
    if (row?.id && !merged.has(row.id)) merged.set(row.id, row);
  }

  const rows = Array.from(merged.values()).sort((a, b) =>
    (b.created_at ?? "").localeCompare(a.created_at ?? "")
  );

  // Товар дизайн-задачі дістається ТІЛЬКИ через її прорахунок — сама задача його не
  // зберігає (перевірено: 0 із 501 задачі має metadata.product). Тож підказка «цей
  // дизайн робили для…» доступна лише для quote-linked задач.
  const linkedQuoteIds = Array.from(new Set(rows.map((row) => row.quote_id).filter(isUuid))) as string[];

  const productByQuoteId = new Map<string, { name: string; catalogModelId: string | null; imageUrl: string | null }>();
  if (linkedQuoteIds.length > 0) {
    try {
      const itemsResult = await supabase
        .schema("tosho")
        .from("quote_items")
        .select("quote_id,name,catalog_model_id,position")
        .in("quote_id", linkedQuoteIds)
        .order("position", { ascending: true });
      if (!itemsResult.error) {
        const itemRows =
          ((itemsResult.data ?? []) as unknown) as Array<{
            quote_id?: string | null;
            name?: string | null;
            catalog_model_id?: string | null;
          }>;
        const modelIds = Array.from(
          new Set(itemRows.map((item) => item.catalog_model_id ?? "").filter(Boolean))
        );
        const modelsById = modelIds.length > 0 ? await listCatalogModelsByIds(modelIds) : new Map();
        for (const item of itemRows) {
          const quoteId = item.quote_id ?? "";
          if (!quoteId || productByQuoteId.has(quoteId)) continue; // перша позиція = репрезентативна
          const model = item.catalog_model_id ? modelsById.get(item.catalog_model_id) ?? null : null;
          productByQuoteId.set(quoteId, {
            name: item.name?.trim() || model?.name?.trim() || "Товар",
            catalogModelId: item.catalog_model_id ?? null,
            imageUrl: model?.thumb_url ?? model?.image_url ?? null,
          });
        }
      }
    } catch {
      // Підказка про товар — необовʼязкова; без неї вибір дизайну все одно працює.
    }
  }

  return rows.map((row) => {
    const statusRaw = (row.status ?? "new").trim().toLowerCase();
    const status = (statusRaw in DESIGN_STATUS_LABELS ? statusRaw : "new") as DesignStatus;
    return {
      id: row.id,
      number: row.design_task_number?.trim() || null,
      title: row.title?.trim() || "Дизайн-задача",
      status,
      type: parseDesignTaskType(row.design_task_type),
      createdAt: row.created_at ?? null,
      isApproved: status === "approved",
      product: isUuid(row.quote_id) ? productByQuoteId.get(row.quote_id as string) ?? null : null,
    } satisfies CustomerDesignTaskOption;
  });
}

/**
 * Створити standalone дизайн-задачу прямо із замовлення (quote_id null, привʼязка через customer_id + order_id).
 * Дзеркалить insert зі стандартного standalone-потоку в DesignPage.
 */
async function createStandaloneDesignTaskForOrder(params: {
  teamId: string;
  userId?: string | null;
  managerUserId: string | null;
  managerLabel: string | null;
  customerId: string;
  customerName: string;
  customerLogoUrl: string | null;
  designTaskType: DesignTaskType;
  brief: string | null;
  assigneeUserId: string | null;
  assigneeLabel: string | null;
  deadline: string | null;
  subject: string;
  orderId: string;
  methodsCount: number;
}): Promise<{ id: string; number: string }> {
  const entityId = `standalone-${crypto.randomUUID()}`;
  const createdAtIso = new Date().toISOString();
  const number = await getNextDesignTaskNumber(params.teamId, createdAtIso);
  const actorName = params.managerLabel?.trim() || "Менеджер";

  const metadata = withDesignTaskCollaboratorMetadata(
    {
      source: "design_task_created_manual",
      task_kind: "standalone",
      task_owner_role: "manager",
      created_by_user_id: params.userId ?? null,
      status: "new",
      design_task_number: number,
      quote_id: null,
      order_id: params.orderId,
      assignee_user_id: params.assigneeUserId,
      assignee_label: params.assigneeLabel,
      assignee_avatar_url: null,
      assigned_at: params.assigneeUserId ? createdAtIso : null,
      manager_user_id: params.managerUserId,
      manager_label: params.managerLabel?.trim() || actorName,
      customer_id: params.customerId,
      customer_name: params.customerName || null,
      customer_type: params.customerName ? "customer" : null,
      customer_logo_url: params.customerLogoUrl,
      design_task_type: params.designTaskType,
      design_brief: params.brief?.trim() || null,
      standalone_brief_files: [],
      design_deadline: params.deadline,
      deadline: params.deadline,
      methods_count: params.methodsCount,
      has_files: false,
    },
    [],
    { assigneeUserId: params.assigneeUserId, resolveLabel: (id) => id, resolveAvatar: () => null }
  );

  const { data, error } = await supabase
    .from("activity_log")
    .insert({
      team_id: params.teamId,
      user_id: params.userId ?? null,
      actor_name: actorName,
      action: "design_task",
      entity_type: "design_task",
      entity_id: entityId,
      title: params.subject,
      metadata: metadata as Json,
    })
    .select("id")
    .single();
  if (error) throw error;
  const id = (data as { id?: string } | null)?.id;
  if (!id) throw new Error("Не вдалося створити дизайн-задачу для замовлення.");
  return { id, number };
}

export async function updateOrderStatuses(params: {
  teamId: string;
  orderId: string;
  orderStatus?: string;
  paymentStatus?: string;
  deliveryStatus?: string;
}) {
  const payload: Database["tosho"]["Tables"]["orders"]["Update"] = {
    updated_at: new Date().toISOString(),
  };
  if (params.orderStatus !== undefined) payload.order_status = params.orderStatus;
  if (params.paymentStatus !== undefined) payload.payment_status = params.paymentStatus;
  if (params.deliveryStatus !== undefined) payload.delivery_status = params.deliveryStatus;

  const { error } = await supabase
    .schema("tosho")
    .from("orders")
    .update(payload)
    .eq("team_id", params.teamId)
    .eq("id", params.orderId);

  if (error) {
    if (isMissingOrdersRelationMessage(error.message)) {
      throw new Error("Таблиці замовлень ще не створені. Запустіть scripts/orders-schema.sql.");
    }
    throw error;
  }
}

export async function updateOrderNovaPoshtaTtn(params: {
  teamId: string;
  orderId: string;
  ttn: { number: string; ref: string; cost: number; estimatedDelivery: string } | null;
}) {
  const payload: Database["tosho"]["Tables"]["orders"]["Update"] = { updated_at: new Date().toISOString() };
  if (params.ttn) {
    payload.np_ttn_number = params.ttn.number;
    payload.np_ttn_ref = params.ttn.ref || null;
    payload.np_ttn_cost = params.ttn.cost || null;
    payload.np_ttn_estimated_delivery = params.ttn.estimatedDelivery || null;
    payload.np_ttn_created_at = new Date().toISOString();
  } else {
    payload.np_ttn_number = null;
    payload.np_ttn_ref = null;
    payload.np_ttn_cost = null;
    payload.np_ttn_estimated_delivery = null;
    payload.np_ttn_created_at = null;
  }

  const { data, error } = await supabase
    .schema("tosho")
    .from("orders")
    .update(payload)
    .eq("team_id", params.teamId)
    .eq("id", params.orderId)
    .select("id");

  if (error) {
    if (isMissingOrdersRelationMessage(error.message)) {
      throw new Error("Таблиці замовлень ще не створені. Запустіть scripts/orders-schema.sql.");
    }
    throw error;
  }
  if (!data || data.length === 0) {
    throw new Error("Замовлення не знайдено для збереження ТТН");
  }
}

export async function markOrderDocumentCreated(params: {
  teamId: string;
  orderId: string;
  documentKind: "contract" | "specification";
}) {
  const nowIso = new Date().toISOString();
  const payload: Database["tosho"]["Tables"]["orders"]["Update"] = {
    updated_at: nowIso,
  };
  if (params.documentKind === "contract") {
    payload.contract_created_at = nowIso;
  } else {
    payload.specification_created_at = nowIso;
  }

  const { data, error } = await supabase // номери договору й СП видає тригер у цьому ж оновленні
    .schema("tosho")
    .from("orders")
    .update(payload)
    .eq("team_id", params.teamId)
    .eq("id", params.orderId)
    .select("contract_number,contract_date,specification_number")
    .maybeSingle();

  if (error) {
    if (isMissingOrdersRelationMessage(error.message) || isMissingOrdersColumnMessage(error.message)) {
      throw new Error("Таблиця замовлень не має полів для документів. Запустіть оновлений scripts/orders-schema.sql.");
    }
    throw error;
  }

  return {
    createdAt: nowIso,
    contractNumber: data?.contract_number ?? null,
    contractDate: data?.contract_date ?? null,
    specificationNumber: data?.specification_number ?? null,
  };
}

