import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { DateTimePicker, deadlineUrgencyTone } from "@/components/ui/picker-input";
import { PageLoading } from "@/components/app/page-loading";
import { useNavigate, useParams } from "react-router-dom";
import { supabase } from "@/lib/supabaseClient";
import { DesignerStatusLoad } from "@/components/design/DesignerStatusLoad";
import type { Json } from "@/lib/database.types";
import { useAuth } from "@/auth/AuthProvider";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ConfirmDialog } from "@/components/app/ConfirmDialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FileDropOverlay, useFileDropPanel } from "@/components/ui/file-drop-zone";
import { HoldButton } from "@/components/ui/hold-button";
import { useDesignTaskDictation } from "@/features/designTask/useDesignTaskDictation";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent } from "@/components/ui/card";
import { DropboxIcon } from "@/components/icons/DropboxIcon";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Loader2,
  Timer,
  Play,
  Pause,
  CalendarDays,
  Building2,
  Eye,
  Upload,
  Download,
  Palette,
  UserRound,
  ChevronDown,
  Image as ImageIcon,
  MoreVertical,
  ExternalLink,
  Link2,
  Link2Off,
  CornerUpLeft,
  Trash2,
  Check,
  Copy,
  PencilLine,
  X,
  Bold,
  Italic,
  List,
  ListOrdered,
  Heading2,
  Archive,
  FolderOpen,
  CloudUpload,
  CheckCircle2,
  AlertTriangle,
  Mail,
  PhoneCall,
  Send,
  Users,
  FileText,
  Paperclip,
  MessageSquare,
  Layers,
  CircleHelp,
  History,
  Plus,
  UserPlus,
  SmilePlus,
  type AppIcon,
} from "@/components/icons/appIcons";
import { resolveWorkspaceId } from "@/lib/workspace";
import { AvatarBase, EntityAvatar } from "@/components/app/avatar-kit";
import { TaskThreadRail } from "@/features/taskChat/TaskThreadRail";
import { ThreadDock, ThreadDockButton, ThreadDockProvider } from "@/features/taskChat/ThreadDock";
import { RecordRailResizer } from "@/components/app/RecordRailResizer";
import { threadKeys } from "@/features/taskChat/queries";
import { THREAD_EVENT_ACTIONS } from "@/features/taskChat/threadEvents";
import { quoteIdFromRef, threadKeyForQuote } from "@/lib/taskThread";
import { useQueryClient } from "@tanstack/react-query";
import { StorageObjectImage } from "@/components/app/StorageObjectImage";
import { StorageObjectVideo } from "@/components/app/StorageObjectVideo";
import { listWorkspaceMembersForDisplay } from "@/lib/workspaceMemberDirectory";
import { isInactiveEmployment } from "@/lib/employment";
import { listCatalogModelsByIds } from "@/lib/toshoApi";
import { fetchSpecPresetsByModelId } from "@/features/quotes/quote-details/catalogSpecPresets";
import { PrintModelTile } from "@/features/quotes/quote-wizard/printModelArt";
import {
  listCustomerLeadLogoDirectory,
  normalizeCustomerLogoUrl as normalizeLogoUrl,
} from "@/lib/customerLogo";
import {
  getAttachmentDisplayFileName,
  getAttachmentDownloadFileName,
  getAttachmentVariantPath,
  getSignedAttachmentUrl,
  getSignedAttachmentDownloadUrl,
  isServerPreviewableStoragePath,
  removeAttachmentWithVariants,
  uploadAttachmentWithVariants,
  waitForSignedAttachmentUrl,
  type AttachmentPreviewVariant,
} from "@/lib/attachmentPreview";
import { createFileShareLink } from "@/lib/fileShareLink";
import {
  parseStoredDesignOutputFiles,
  recoverDesignOutputFilesFromHistory,
  serializeStoredDesignOutputFiles,
  syncDesignOutputFilesToQuoteAttachments,
} from "@/lib/designTaskOutputSync";
import { fetchDesignTaskMetadata } from "@/lib/designTaskMetadata";
import { countQuoteDesignTasksSafe, quoteBriefFallback } from "@/lib/designTaskQuoteBrief";
import {
  applyDesignOutputVersion,
  parseDesignOutputVersion,
  resolveDesignOutputVersion,
} from "@/lib/designOutputVersion";
import { LiveCursorsLayer } from "@/components/app/LiveCursorsLayer";
import { EntityHeader, EntityProp, EntityPropButton } from "@/components/app/headers/EntityHeader";
import { TabBar, TabBarItem } from "@/components/ui/tab-bar";
import { KanbanImageZoomPreview } from "@/components/kanban";
import { useEntityLock } from "@/hooks/useEntityLock";
import { useRecordPageHeight } from "@/hooks/useRecordPageHeight";
import { EntityLockBanner } from "@/components/app/EntityLockBanner";
import { type ActivityRow } from "@/lib/activity";
import {
  CHANGE_REQUEST_AUTO_CHANGES_STATUSES,
  UnsentChangeRequestDialog,
  useChangeRequestGuard,
} from "@/components/design/UnsentChangeRequestDialog";
import { logDesignTaskActivity, notifyUsers } from "@/lib/designTaskActivity";
import {
  APPROVAL_GATE_HINT,
  canChangeDesignStatus,
  DESIGN_ALL_STATUSES,
  DESIGN_STATUS_LABELS,
  getApprovalBlockers,
  getDesignStatusActionLabel,
  getMissingApprovalKind,
  resolveApprovalRequirements,
  resolveDesignTaskActions,
  type DesignStatus,
  type DesignTaskAction,
} from "@/lib/designTaskStatus";
import { designStatusDotClass, toneSubtleClass, type Tone } from "@/lib/statusTones";
import { DESIGN_STATUS_ICON_BY_STATUS, DESIGN_STATUS_ICON_COLOR_BY_STATUS } from "@/lib/designStatusIcons";
import {
  notifyDesignTaskCollaboratorsChanged,
  notifyDesignTaskCollaboratorsOnStatusChange,
  notifyQuoteInitiatorOnDesignStatusChange,
} from "@/lib/workflowNotifications";
import {
  DESIGN_TASK_TIMER_UPDATED_EVENT,
  createEmptyTimerSummary,
  formatElapsedSeconds,
  getDesignTaskTimerSummary,
  getDesignTaskTimerBreakdown,
  getTimerElapsedSeconds,
  pauseDesignTaskTimer,
  startDesignTaskTimer,
  type DesignTaskTimerSummary,
  type DesignTaskTimerBreakdown,
} from "@/lib/designTaskTimer";
import { serverNow } from "@/lib/serverClock";
import {
  pickNewestChangeRequestId,
  shouldPauseTimerForStatusChange,
  shouldStartTimerForStatusChange,
} from "@/lib/designTimerStatusRules";
import { toast } from "sonner";
import { format } from "date-fns";
import { AppSectionLoader } from "@/components/app/AppSectionLoader";
import { HoverCopyText } from "@/components/ui/hover-copy-text";
import { copyText, renderInlineRichText, renderRichTextBlocks } from "@/components/ui/rich-text-links";
import { HoverTip } from "@/components/ui/hover-tip";
import {
  BRIEF_SURFACE_FRAME_CLASS,
  BRIEF_SURFACE_TEXT_CLASS,
  BRIEF_TEXTAREA_CLASS,
  BRIEF_DIALOG_TEXTAREA_MAX_HEIGHT,
  BRIEF_INLINE_TEXTAREA_MAX_HEIGHT,
  resizeBriefTextarea,
} from "@/components/brief/briefSurfaceStyles";
import {
  DESIGN_TASK_TYPE_ICONS,
  DESIGN_TASK_TYPE_LABELS,
  DESIGN_TASK_TYPE_OPTIONS,
  parseDesignTaskType,
  type DesignTaskType,
} from "@/lib/designTaskType";
import { toLocalDate, isValidDeadlineTime } from "@/lib/designTaskDeadline";
import { applyDesignStatusWrite, isDesignStatusAlreadyApplied, readStatusWitness } from "@/lib/designStatusIdempotency";
import {
  normalizeQuoteAttachmentAudience,
  type QuoteAttachmentAudience,
} from "@/lib/quoteAttachmentAudience";
import { DesignTaskProductSection } from "@/components/design/DesignTaskProductLink";
import { CreativePayControl } from "@/components/design/CreativePayControl";
import { loadPayDefaults } from "@/lib/designerPayroll";
import { designTaskTypeShowsProduct, parseDesignTaskProduct } from "@/lib/designTaskProduct";
import { fetchDesignTaskQuoteItem, type DesignTaskQuoteItem } from "@/lib/designTaskQuoteItem";
import { findParty } from "@/lib/partyNameMatch";
import { calculateDesignWorkload, getDesignTaskEstimateMinutes } from "@/lib/designWorkload";
import { formatTelegramHandle } from "@/lib/telegramContact";
import {
  convertWebpBlobForSharing,
  isWebpBlob,
  isWebpStoragePath,
  swapFilenameExtension,
} from "@/lib/imageConversion";
import {
  getDesignTaskCollaboratorIds,
  resolveDesignTaskCollaborators,
  withDesignTaskCollaboratorMetadata,
} from "@/lib/designTaskCollaborators";
import { resolveDesignerReadiness } from "@/lib/designTaskReadiness";
import { describeAcceptedWithout, runDesignerReadyAction } from "@/features/designTask/designerReadyAction";
import { groupDesignOutputsByKind } from "@/features/designTask/groupDesignOutputs";
import { DesignerReadinessProp } from "@/components/design/DesignerReadinessProp";
import { DesignTaskHandoverMenuItems, DesignTaskHandoverNote } from "@/features/designTask/DesignTaskHandover";
import {
  buildMentionAlias,
  extractMentionKeys,
  isMentionTerminator,
  normalizeMentionKey,
  toEmailLocalPart,
} from "@/features/quotes/quote-details/config";
import { useOpenPartyCard } from "@/components/customers/partyCardContext";
import { PartyHoverCard } from "@/components/app/PartyHoverCard";

type DesignTask = {
  id: string;
  quoteId: string;
  title: string | null;
  status: DesignStatus;
  designTaskType?: DesignTaskType | null;
  creatorUserId?: string | null;
  assigneeUserId?: string | null;
  assignedAt?: string | null;
  metadata?: Record<string, unknown>;
  methodsCount?: number;
  hasFiles?: boolean;
  designDeadline?: string | null;
  designTaskNumber?: string | null;
  quoteNumber?: string | null;
  customerId?: string | null;
  customerName?: string | null;
  customerLogoUrl?: string | null;
  quoteManagerUserId?: string | null;
  designBrief?: string | null;
  createdAt?: string | null;
};

type DesignTaskClientContact = {
  entityKind: "customer" | "lead" | null;
  email: string | null;
  phone: string | null;
  telegram: string | null;
};



type QuoteItemRow = DesignTaskQuoteItem;

type AttachmentRow = {
  id: string;
  file_name: string | null;
  file_size?: number | null;
  mime_type?: string | null;
  created_at?: string | null;
  storage_bucket: string | null;
  storage_path: string | null;
  signed_url?: string | null;
  uploaded_by?: string | null;
  audience?: QuoteAttachmentAudience;
};

/**
 * Файли замовника (`tosho.quote_attachments`) разом із прорахунком, для якого їх
 * завантажено. Прорахунок у парі робить «завантажено» похідним: перепривʼязка до
 * іншого прорахунку сама по собі знецінює старий список, скидати його руками не треба.
 */
type CustomerAttachmentsState = { quoteId: string | null; rows: AttachmentRow[] };

const EMPTY_CUSTOMER_ATTACHMENTS: CustomerAttachmentsState = { quoteId: null, rows: [] };

type DesignOutputFile = {
  id: string;
  file_name: string;
  file_size: number | null;
  mime_type: string | null;
  storage_bucket: string;
  storage_path: string;
  uploaded_by: string | null;
  created_at: string;
  group_label?: string | null;
  output_kind?: DesignOutputKind | null;
  // Optional backlink to the change request (правка) this output answers.
  change_request_id?: string | null;
  signed_url?: string | null;
};

type DesignOutputLink = {
  id: string;
  label: string;
  url: string;
  created_at: string;
  created_by: string | null;
  group_label?: string | null;
  output_kind?: DesignOutputKind | null;
  // Optional backlink to the change request (правка) this output answers.
  change_request_id?: string | null;
};

type StorageBackedFile = {
  file_name?: string | null;
  mime_type?: string | null;
  signed_url?: string | null;
  storage_bucket?: string | null;
  storage_path?: string | null;
};

type QuoteCandidate = {
  id: string;
  number: string | null;
  status: string | null;
  customerName: string | null;
  customerLogoUrl: string | null;
  createdAt: string | null;
};

type QuoteMentionComment = {
  id: string;
  body: string;
  created_at: string;
  created_by: string;
};

type DesignTaskComment = {
  id: string;
  body: string;
  created_at: string;
  created_by: string;
};

function collectDesignTaskStorageFiles(metadata: Record<string, unknown> | null | undefined) {
  const collected = new Map<string, { bucket: string; path: string }>();

  const pushFile = (value: unknown) => {
    if (!value || typeof value !== "object") return;
    const bucket =
      typeof (value as { storage_bucket?: unknown }).storage_bucket === "string"
        ? (value as { storage_bucket: string }).storage_bucket
        : null;
    const path =
      typeof (value as { storage_path?: unknown }).storage_path === "string"
        ? (value as { storage_path: string }).storage_path
        : null;
    if (!bucket || !path) return;
    collected.set(`${bucket}:${path}`, { bucket, path });
  };

  const standaloneBriefFiles = Array.isArray(metadata?.standalone_brief_files) ? metadata.standalone_brief_files : [];
  const designOutputFiles = Array.isArray(metadata?.design_output_files) ? metadata.design_output_files : [];

  standaloneBriefFiles.forEach(pushFile);
  designOutputFiles.forEach(pushFile);
  pushFile({
    storage_bucket: metadata?.selected_design_output_storage_bucket,
    storage_path: metadata?.selected_design_output_storage_path,
  });
  pushFile({
    storage_bucket: metadata?.selected_visual_output_storage_bucket,
    storage_path: metadata?.selected_visual_output_storage_path,
  });
  pushFile({
    storage_bucket: metadata?.selected_layout_output_storage_bucket,
    storage_path: metadata?.selected_layout_output_storage_path,
  });

  return Array.from(collected.values());
}

type MentionContext = {
  start: number;
  end: number;
  query: string;
};

type MentionSuggestion = {
  id: string;
  label: string;
  alias: string;
  avatarUrl: string | null;
};

type MentionDropdownState = {
  side: "top" | "bottom";
  maxHeight: number;
};

type FilePreviewState = {
  name: string;
  url: string;
  kind: "image" | "pdf" | "video";
  mimeType?: string | null;
  storageBucket?: string | null;
  storagePath?: string | null;
};

type DesignOutputKind = "visualization" | "layout";
type DesignTaskPageTab = "brief" | "result" | "methods" | "files" | "discussion";
type DropboxExportRole = "final" | "archive";

type DropboxExportPlanFile = {
  file: DesignOutputFile;
  role: DropboxExportRole;
  outputKind: DesignOutputKind;
  archiveVersion?: number;
  exportLabel?: string;
};

type DropboxExportMetadataFile = {
  source_file_id?: string | null;
  file_name?: string | null;
  output_kind?: string | null;
  role?: string | null;
  dropbox_path?: string | null;
  dropbox_shared_url?: string | null;
  exported_at?: string | null;
};

const DESIGN_OUTPUT_ALLOWED_EXTENSIONS: Record<DesignOutputKind, string[]> = {
  visualization: ["webp", "png", "jpg", "jpeg"],
  layout: ["pdf", "ai", "cdr", "mp4", "mov"],
};

const DESIGN_OUTPUT_ACCEPT_BY_KIND: Record<DesignOutputKind, string> = {
  visualization: ".webp,.png,.jpg,.jpeg,image/webp,image/png,image/jpeg",
  layout:
    ".pdf,.ai,.cdr,.mp4,.mov,application/pdf,application/postscript,application/illustrator,application/x-coreldraw,video/mp4,video/quicktime",
};

const formatExtensionList = (extensions: string[]) =>
  extensions.map((entry) => `.${entry}`).join(", ");

const getDesignOutputKindForExtension = (ext: string): DesignOutputKind | null => {
  const lower = ext.toLowerCase();
  if (DESIGN_OUTPUT_ALLOWED_EXTENSIONS.visualization.includes(lower)) return "visualization";
  if (DESIGN_OUTPUT_ALLOWED_EXTENSIONS.layout.includes(lower)) return "layout";
  return null;
};

const DESIGN_OUTPUT_KIND_LABELS: Record<DesignOutputKind, string> = {
  visualization: "Візуал",
  layout: "Макет",
};


const CHANGE_REQUEST_REACTION_EMOJIS = ["👍", "❤️", "👀", "✅", "🤔", "🎉"] as const;

const DESIGN_TASK_DRAFT_PREFIX = "tosho:design-task-draft";

const buildDesignTaskDraftKey = (
  taskId: string | undefined,
  kind: "brief" | "change-request" | "change-request-edit" | "change-request-attachments"
): string | null => {
  if (!taskId) return null;
  return `${DESIGN_TASK_DRAFT_PREFIX}:${taskId}:${kind}`;
};

const readDesignTaskDraft = (key: string | null): string => {
  if (!key || typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
};

const writeDesignTaskDraft = (key: string | null, value: string): void => {
  if (!key || typeof window === "undefined") return;
  try {
    if (value) window.localStorage.setItem(key, value);
    else window.localStorage.removeItem(key);
  } catch {
    // ignore quota/private-mode errors
  }
};

const clearDesignTaskDraft = (key: string | null): void => {
  if (!key || typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // ignore
  }
};

type DesignTaskEditDraftPayload = { requestId: string; text: string };

const readDesignTaskEditDraft = (key: string | null): DesignTaskEditDraftPayload | null => {
  if (!key || typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<DesignTaskEditDraftPayload>;
    if (typeof parsed.requestId === "string" && typeof parsed.text === "string") {
      return { requestId: parsed.requestId, text: parsed.text };
    }
    return null;
  } catch {
    return null;
  }
};

const writeDesignTaskEditDraft = (
  key: string | null,
  payload: DesignTaskEditDraftPayload | null
): void => {
  if (!key || typeof window === "undefined") return;
  try {
    if (payload && payload.requestId && payload.text)
      window.localStorage.setItem(key, JSON.stringify(payload));
    else window.localStorage.removeItem(key);
  } catch {
    // ignore
  }
};

const readDesignTaskAttachmentsDraft = (key: string | null): DesignBriefChangeRequestAttachment[] => {
  if (!key || typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return parseBriefChangeRequestAttachments(parsed);
  } catch {
    return [];
  }
};

const writeDesignTaskAttachmentsDraft = (
  key: string | null,
  attachments: DesignBriefChangeRequestAttachment[]
): void => {
  if (!key || typeof window === "undefined") return;
  try {
    if (attachments.length > 0) window.localStorage.setItem(key, JSON.stringify(attachments));
    else window.localStorage.removeItem(key);
  } catch {
    // ignore
  }
};

const normalizePartyLabel = (value?: string | null) => {
  const raw = (value ?? "").trim().toLowerCase();
  if (!raw) return "";
  return raw.replace(/[`"'’«»]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
};

const compactPartyLabel = (value?: string | null) => normalizePartyLabel(value).replace(/\s+/g, "");

function sanitizeDropboxNameSegment(value: string, fallback: string) {
  const normalized = value
    .normalize("NFKC")
    // Контрольні символи \x00–\x1f матчимо НАВМИСНО: Dropbox відхиляє їх в
    // іменах, тож ми їх вирізаємо. Саме цього no-control-regex і не очікує.
    // eslint-disable-next-line no-control-regex
    .replace(/[<>:"|?*\u0000-\u001f]/g, " ")
    .replace(/[\\/]+/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/g, "");
  return normalized || fallback;
}

function buildDropboxClientFolderPath(clientName: string) {
  return `Tosho Team Folder/Замовники/${sanitizeDropboxNameSegment(clientName, "Замовник")}`;
}

function buildDropboxBrandFolderPath(clientPath: string) {
  return `${clientPath}/Бренд`;
}

function formatDropboxDate(value?: string | null) {
  const date = value ? new Date(value) : new Date();
  if (Number.isNaN(date.getTime())) return formatDropboxDate(null);
  return date.toISOString().slice(0, 10);
}

function getDropboxFileExtension(fileName?: string | null) {
  const trimmed = (fileName ?? "").trim();
  const dotIndex = trimmed.lastIndexOf(".");
  if (dotIndex <= 0 || dotIndex === trimmed.length - 1) return "";
  return trimmed.slice(dotIndex);
}

function buildDropboxExportFileName(params: {
  clientLabel: string;
  outputKind: DesignOutputKind;
  projectName: string;
  orderNumber: string;
  dateLabel: string;
  extension?: string;
  archiveVersion?: number;
  exportLabel?: string;
}) {
  const baseParts =
    params.archiveVersion != null
      ? [
          params.clientLabel,
          params.orderNumber,
          "Архів",
          DESIGN_OUTPUT_KIND_LABELS[params.outputKind],
          params.projectName,
          params.exportLabel,
          params.dateLabel,
          `v${params.archiveVersion}`,
        ]
      : [
          params.clientLabel,
          params.orderNumber,
          DESIGN_OUTPUT_KIND_LABELS[params.outputKind],
          params.projectName,
          params.exportLabel,
          params.dateLabel,
        ];
  const baseName = sanitizeDropboxNameSegment(baseParts.filter(Boolean).join(" - "), "Export");
  return `${baseName}${params.extension ?? ""}`;
}

function normalizeDropboxFolderNameDraft(value?: string | null, fallback = "Замовлення") {
  return sanitizeDropboxNameSegment((value ?? "").trim(), fallback);
}

function formatBriefSelection(
  textarea: HTMLTextAreaElement,
  formatter: (params: {
    value: string;
    selectionStart: number;
    selectionEnd: number;
    selectedText: string;
  }) => { nextText: string; replaceStart?: number; replaceEnd?: number; selectionStart: number; selectionEnd: number }
) {
  const selectionStart = textarea.selectionStart ?? 0;
  const selectionEnd = textarea.selectionEnd ?? selectionStart;
  const selectedText = textarea.value.slice(selectionStart, selectionEnd);
  const formatted = formatter({
    value: textarea.value,
    selectionStart,
    selectionEnd,
    selectedText,
  });
  const replaceStart = formatted.replaceStart ?? selectionStart;
  const replaceEnd = formatted.replaceEnd ?? selectionEnd;
  const nextValue = `${textarea.value.slice(0, replaceStart)}${formatted.nextText}${textarea.value.slice(replaceEnd)}`;
  return {
    nextValue,
    selectionStart: replaceStart + formatted.selectionStart,
    selectionEnd: replaceStart + formatted.selectionEnd,
  };
}

function toggleWrappedFormatting(
  value: string,
  selectionStart: number,
  selectionEnd: number,
  marker: string,
  fallback: string
) {
  const selectedText = value.slice(selectionStart, selectionEnd);
  const beforeSelection = value.slice(Math.max(0, selectionStart - marker.length), selectionStart);
  const afterSelection = value.slice(selectionEnd, selectionEnd + marker.length);
  const hasWrappedSelection = beforeSelection === marker && afterSelection === marker;
  if (hasWrappedSelection) {
    const unwrapped = selectedText;
    return {
      nextText: unwrapped,
      replaceStart: selectionStart - marker.length,
      replaceEnd: selectionEnd + marker.length,
      selectionStart: 0,
      selectionEnd: unwrapped.length,
    };
  }
  const inlineWrapped =
    selectedText.startsWith(marker) && selectedText.endsWith(marker) && selectedText.length >= marker.length * 2;
  if (inlineWrapped) {
    const unwrapped = selectedText.slice(marker.length, selectedText.length - marker.length);
    return {
      nextText: unwrapped,
      selectionStart: 0,
      selectionEnd: unwrapped.length,
    };
  }
  const nextValue = selectedText || fallback;
  return {
    nextText: `${marker}${nextValue}${marker}`,
    selectionStart: marker.length,
    selectionEnd: marker.length + nextValue.length,
  };
}

function toggleLinePrefix(selectedText: string, prefixFactory: (index: number) => string, matcher: RegExp, fallback: string) {
  const source = selectedText || fallback;
  const lines = source.split("\n");
  const allFormatted = lines.every((line) => matcher.test(line));
  const nextText = allFormatted
    ? lines.map((line) => line.replace(matcher, "")).join("\n")
    : lines.map((line, index) => `${prefixFactory(index)}${line}`).join("\n");
  return {
    nextText,
    selectionStart: 0,
    selectionEnd: nextText.length,
  };
}

function renderBriefRichText(value: string | null | undefined) {
  return renderRichTextBlocks(value, { emptyFallback: <span>Порожнє ТЗ</span> });
}


type DesignBriefVersion = {
  id: string;
  version: number;
  brief: string | null;
  created_at: string;
  created_by: string | null;
  created_by_label: string | null;
  change_request_id: string | null;
  note: string | null;
};

type DesignBriefChangeRequestStatus = "pending" | "approved" | "rejected";

type DesignBriefChangeRequestAttachment = {
  id: string;
  file_name: string;
  file_size: number | null;
  mime_type: string | null;
  storage_bucket: string;
  storage_path: string;
  uploaded_by: string | null;
  created_at: string;
};

type DesignBriefChangeRequestReaction = {
  user_id: string;
  user_label: string | null;
  emoji: string;
  created_at: string;
};

type DesignBriefChangeRequest = {
  id: string;
  status: DesignBriefChangeRequestStatus;
  request_text: string;
  reason: string | null;
  priority: string | null;
  impact: string | null;
  requested_by: string | null;
  requested_by_label: string | null;
  requested_at: string;
  decision_at: string | null;
  decided_by: string | null;
  decided_by_label: string | null;
  decision_note: string | null;
  applied_version_id: string | null;
  edited_at?: string | null;
  edited_by?: string | null;
  edited_by_label?: string | null;
  attachments?: DesignBriefChangeRequestAttachment[];
  reactions?: DesignBriefChangeRequestReaction[];
};

type DesignTaskPageCachePayload = {
  task: DesignTask;
  quoteItem: QuoteItemRow | null;
  productPreviewUrl: string | null;
  productZoomPreviewUrl: string | null;
  attachments: AttachmentRow[];
  customerAttachmentsLoaded?: boolean;
  designOutputFiles: DesignOutputFile[];
  designOutputLinks: DesignOutputLink[];
  designOutputGroups: string[];
  cachedAt: number;
};

function sanitizeDesignTaskMetadataForCache(metadata?: Record<string, unknown> | null) {
  if (!metadata) return undefined;
  // Cache the full metadata. Previous stripping caused write handlers that did
  // `metadata: { ...task.metadata, ...patch }` to wipe missing keys
  // (design_brief, design_output_files, design_brief_versions, etc.) whenever
  // a write fired in the brief window between cache hydration and DB load.
  // Per-row metadata is small (~2 KB p50, ~18 KB max), so caching everything
  // is safe. The cache key version (-v2) below invalidates older stripped
  // entries so existing tabs don't continue to poison writes.
  return { ...metadata };
}

function sanitizeDesignTaskForCache(task: DesignTask): DesignTask {
  return {
    id: task.id,
    quoteId: task.quoteId,
    title: task.title ?? null,
    status: task.status,
    designTaskType: task.designTaskType ?? null,
    creatorUserId: task.creatorUserId ?? null,
    assigneeUserId: task.assigneeUserId ?? null,
    assignedAt: task.assignedAt ?? null,
    metadata: sanitizeDesignTaskMetadataForCache(task.metadata),
    methodsCount: task.methodsCount ?? 0,
    hasFiles: task.hasFiles ?? false,
    designDeadline: task.designDeadline ?? null,
    designTaskNumber: task.designTaskNumber ?? null,
    quoteNumber: task.quoteNumber ?? null,
    customerName: task.customerName ?? null,
    customerLogoUrl: task.customerLogoUrl ?? null,
    quoteManagerUserId: task.quoteManagerUserId ?? null,
    designBrief: null,
    createdAt: task.createdAt ?? null,
  };
}

function buildDesignTaskPageCachePayload(params: {
  task: DesignTask;
  quoteItem?: QuoteItemRow | null;
  productPreviewUrl?: string | null;
  productZoomPreviewUrl?: string | null;
  customerAttachmentsLoaded?: boolean;
  attachments?: AttachmentRow[];
  designOutputLinks?: DesignOutputLink[];
  designOutputGroups?: string[];
}): DesignTaskPageCachePayload {
  return {
    task: sanitizeDesignTaskForCache(params.task),
    quoteItem: params.quoteItem ?? null,
    productPreviewUrl: params.productPreviewUrl ?? null,
    productZoomPreviewUrl: params.productZoomPreviewUrl ?? null,
    attachments: Array.isArray(params.attachments) ? params.attachments.slice(0, 20) : [],
    customerAttachmentsLoaded: params.customerAttachmentsLoaded ?? false,
    designOutputFiles: [],
    designOutputLinks: Array.isArray(params.designOutputLinks) ? params.designOutputLinks.slice(0, 20) : [],
    designOutputGroups: Array.isArray(params.designOutputGroups) ? params.designOutputGroups.slice(0, 20) : [],
    cachedAt: Date.now(),
  };
}

const statusLabels = DESIGN_STATUS_LABELS;

const allStatuses = DESIGN_ALL_STATUSES;
const parseDesignStatus = (value: unknown, fallback: DesignStatus = "new"): DesignStatus => {
  const normalized = typeof value === "string" ? value.trim() : "";
  return allStatuses.includes(normalized as DesignStatus) ? (normalized as DesignStatus) : fallback;
};

const CAPACITY_BADGE_CLASS_BY_LEVEL = {
  low: "border-success-soft-border bg-success-soft text-success-foreground",
  medium: "border-info-soft-border bg-info-soft text-info-foreground",
  high: "border-warning-soft-border bg-warning-soft text-warning-foreground",
  critical: "border-danger-soft-border bg-danger-soft text-danger-foreground",
} as const;

const CAPACITY_LABEL_BY_LEVEL = {
  low: "Низьке",
  medium: "Середнє",
  high: "Високе",
  critical: "Перевантаження",
} as const;

const isUuid = (value: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

const getQuoteMonthCode = (value?: string | null) => {
  const date = value ? new Date(value) : new Date();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const year = String(date.getFullYear()).slice(-2);
  return `${month}${year}`;
};

const formatDesignTaskNumber = (monthCode: string, sequence: number) => `TS-${monthCode}-${String(Math.max(1, sequence)).padStart(4, "0")}`;

const getInitials = (name?: string | null) => {
  if (!name) return "C";
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "C";
  return parts
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
};

const isGenericMentionLabel = (label?: string | null) => {
  const normalized = (label ?? "").trim().toLowerCase();
  return normalized === "користувач" || normalized === "невідомий користувач";
};

const formatFileSize = (bytes?: number | null) => {
  if (!bytes || Number.isNaN(bytes)) return "Розмір невідомий";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const getFileExtension = (name?: string | null) => {
  if (!name) return "FILE";
  const dot = name.lastIndexOf(".");
  if (dot < 0 || dot === name.length - 1) return "FILE";
  return name.slice(dot + 1).toUpperCase();
};

const normalizeOutputGroupLabel = (value?: string | null) => {
  const normalized = toNonEmptyString(value);
  return normalized && normalized !== "__none__" ? normalized : null;
};

const parseStringArray = (value: unknown) =>
  Array.isArray(value)
    ? value.map((entry) => toNonEmptyString(entry)).filter((entry): entry is string => !!entry)
    : [];

const parseDesignOutputKind = (
  value: unknown,
  fallbackTaskType?: DesignTaskType | null
): DesignOutputKind | null => {
  if (value === "visualization" || value === "layout") return value;
  if (fallbackTaskType === "visualization") return "visualization";
  if (fallbackTaskType === "layout" || fallbackTaskType === "layout_adaptation") {
    return "layout";
  }
  return "layout";
};

const getSelectedDesignOutputFileIdsFromMetadata = (
  metadata?: Record<string, unknown>,
  kind?: DesignOutputKind
) => {
  if (kind) {
    const idsKey = kind === "visualization" ? "selected_visual_output_file_ids" : "selected_layout_output_file_ids";
    const idKey = kind === "visualization" ? "selected_visual_output_file_id" : "selected_layout_output_file_id";
    const many = parseStringArray(metadata?.[idsKey]);
    if (many.length > 0) return Array.from(new Set(many));
    const legacy = toNonEmptyString(metadata?.[idKey]);
    return legacy ? [legacy] : [];
  }
  const many = parseStringArray(metadata?.selected_design_output_file_ids);
  if (many.length > 0) return Array.from(new Set(many));
  const legacy = toNonEmptyString(metadata?.selected_design_output_file_id);
  return legacy ? [legacy] : [];
};

/**
 * Погодження зберігаються окремо по типах, але старі задачі мають лише спільні
 * ключі (selected_design_output_file_ids). Резолвер один на всі місця: запис,
 * зроблений без цього fallback, зносив би легасі-погодження цілком.
 */
const resolveSelectedOutputIdsFromMetadata = (
  metadata: Record<string, unknown> | undefined,
  files: Array<{ id: string; output_kind?: DesignOutputKind | null }>,
  kind: DesignOutputKind
) => {
  const explicit = getSelectedDesignOutputFileIdsFromMetadata(metadata, kind);
  if (explicit.length > 0) return explicit;
  const legacy = getSelectedDesignOutputFileIdsFromMetadata(metadata);
  return legacy.filter((id) => files.some((file) => file.id === id && file.output_kind === kind));
};

const getSelectedDesignOutputLabelsFromMetadata = (
  metadata?: Record<string, unknown>,
  kind?: DesignOutputKind
) => {
  const key = kind === "visualization" ? "selected_visual_output_labels" : "selected_layout_output_labels";
  const raw = kind ? metadata?.[key] : null;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {} as Record<string, string>;
  return Object.entries(raw as Record<string, unknown>).reduce<Record<string, string>>((acc, [fileId, value]) => {
    const normalizedFileId = toNonEmptyString(fileId);
    const normalizedValue = toNonEmptyString(value);
    if (normalizedFileId && normalizedValue) acc[normalizedFileId] = normalizedValue;
    return acc;
  }, {});
};

const buildDropboxExportLabelFallback = (fileName?: string | null, fallback = "Варіант") => {
  const withoutExtension = (fileName ?? "").trim().replace(/\.[^.]+$/u, "");
  const cleaned = sanitizeDropboxNameSegment(withoutExtension.replace(/[_-]+/g, " "), fallback);
  return cleaned || fallback;
};

const buildDropboxFinalLabelDefault = (
  fileName: string | null | undefined,
  options?: { multiple?: boolean; index?: number }
) => {
  if (!options?.multiple) return "";
  return buildDropboxExportLabelFallback(fileName, `${String((options?.index ?? 0) + 1).padStart(2, "0")}`);
};

const canPreviewImage = (extension?: string | null) =>
  !!extension && ["PNG", "JPG", "JPEG", "WEBP", "GIF", "BMP", "SVG"].includes(extension);

const canPreviewPdf = (extension?: string | null) => extension === "PDF";

const canPreviewTiff = (extension?: string | null) => extension === "TIF" || extension === "TIFF";

const canPreviewVideo = (extension?: string | null) =>
  !!extension && ["MP4", "MOV"].includes(extension);

const getVideoMimeType = (extension?: string | null) => {
  const normalized = extension?.toUpperCase();
  if (normalized === "MP4") return "video/mp4";
  if (normalized === "MOV") return "video/quicktime";
  return undefined;
};

const canRenderStoragePreview = (extension?: string | null) =>
  canPreviewImage(extension) ||
  canPreviewPdf(extension) ||
  canPreviewTiff(extension) ||
  canPreviewVideo(extension);

const isUsableStorageUrl = (value?: string | null) => {
  if (!value) return false;
  try {
    const parsed = new URL(value);
    if (parsed.pathname.includes("/storage/v1/object/sign/")) {
      return parsed.searchParams.has("token");
    }
    return true;
  } catch {
    return false;
  }
};

const DESIGN_OUTPUT_BUCKET =
  (import.meta.env.VITE_SUPABASE_ITEM_VISUAL_BUCKET as string | undefined) || "attachments";
const STORAGE_CACHE_CONTROL = "31536000, immutable";

const parseActivityMetadata = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return value as Record<string, unknown>;
};

const toNonEmptyString = (value: unknown) => {
  if (typeof value !== "string") return null;
  const normalized = value.trim();
  return normalized ? normalized : null;
};

const parseBriefVersions = (value: unknown): DesignBriefVersion[] => {
  if (!Array.isArray(value)) return [];
  const rows = value
    .map((entry) => {
      if (!entry || typeof entry !== "object") return null;
      const row = entry as Record<string, unknown>;
      const id = toNonEmptyString(row.id);
      const versionRaw = typeof row.version === "number" ? row.version : Number(row.version);
      const createdAt = toNonEmptyString(row.created_at);
      const brief =
        row.brief === null || row.brief === undefined
          ? null
          : typeof row.brief === "string"
            ? row.brief
            : String(row.brief);
      if (!id || !Number.isFinite(versionRaw) || versionRaw < 1 || !createdAt) return null;
      return {
        id,
        version: Math.round(versionRaw),
        brief,
        created_at: createdAt,
        created_by: toNonEmptyString(row.created_by),
        created_by_label: toNonEmptyString(row.created_by_label),
        change_request_id: toNonEmptyString(row.change_request_id),
        note: toNonEmptyString(row.note),
      } satisfies DesignBriefVersion;
    })
    .filter(Boolean) as DesignBriefVersion[];
  return rows.sort((a, b) => a.version - b.version);
};

function readDesignTaskPageCache(teamId: string, taskId: string): DesignTaskPageCachePayload | null {
  if (typeof window === "undefined" || !teamId || !taskId) return null;
  try {
    const raw = sessionStorage.getItem(`design-task-page-cache:${teamId}:${taskId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DesignTaskPageCachePayload;
    if (!parsed.task || typeof parsed.task !== "object") return null;
    return {
      task: parsed.task,
      quoteItem: parsed.quoteItem ?? null,
      productPreviewUrl: typeof parsed.productPreviewUrl === "string" ? parsed.productPreviewUrl : null,
      productZoomPreviewUrl:
        typeof parsed.productZoomPreviewUrl === "string" ? parsed.productZoomPreviewUrl : null,
      attachments: [],
      designOutputFiles: [],
      designOutputLinks: Array.isArray(parsed.designOutputLinks) ? parsed.designOutputLinks : [],
      designOutputGroups: Array.isArray(parsed.designOutputGroups) ? parsed.designOutputGroups : [],
      cachedAt: Number(parsed.cachedAt ?? Date.now()),
    };
  } catch {
    return null;
  }
}

function syncDesignPageCacheTask(
  teamId: string,
  task: Pick<
    DesignTask,
    | "id"
    | "title"
    | "quoteId"
    | "status"
    | "designTaskType"
    | "assigneeUserId"
    | "assignedAt"
    | "metadata"
    | "methodsCount"
    | "hasFiles"
    | "designDeadline"
    | "designTaskNumber"
    | "quoteNumber"
    | "customerName"
    | "customerLogoUrl"
    | "quoteManagerUserId"
    | "createdAt"
  > | null
) {
  if (typeof window === "undefined" || !teamId || !task) return;
  try {
    const raw = sessionStorage.getItem(`design-page-cache:${teamId}`);
    if (!raw) return;
    const parsed = JSON.parse(raw) as { tasks?: DesignTask[]; cachedAt?: number };
    if (!Array.isArray(parsed.tasks)) return;
    const nextTasks = parsed.tasks.map((row) =>
      row.id === task.id
        ? {
            ...row,
            title: task.title ?? row.title ?? null,
            quoteId: task.quoteId,
            status: task.status,
            designTaskType: task.designTaskType ?? row.designTaskType ?? null,
            assigneeUserId: task.assigneeUserId ?? null,
            assignedAt: task.assignedAt ?? null,
            metadata: task.metadata ?? row.metadata ?? undefined,
            methodsCount: task.methodsCount ?? row.methodsCount ?? 0,
            hasFiles: task.hasFiles ?? row.hasFiles ?? false,
            designDeadline: task.designDeadline ?? row.designDeadline ?? null,
            designTaskNumber: task.designTaskNumber ?? row.designTaskNumber ?? null,
            quoteNumber: task.quoteNumber ?? row.quoteNumber ?? null,
            customerName: task.customerName ?? row.customerName ?? null,
            customerLogoUrl: task.customerLogoUrl ?? row.customerLogoUrl ?? null,
            quoteManagerUserId: task.quoteManagerUserId ?? row.quoteManagerUserId ?? null,
            createdAt: task.createdAt ?? row.createdAt ?? null,
          }
        : row
    );
    const changed = nextTasks.some((row, index) => row !== parsed.tasks?.[index]);
    if (!changed) return;
    sessionStorage.setItem(
      `design-page-cache:${teamId}`,
      JSON.stringify({
        ...parsed,
        tasks: nextTasks.map((row) => sanitizeDesignTaskForCache(row)),
        cachedAt: Date.now(),
      })
    );
    window.dispatchEvent(
      new CustomEvent("design:page-cache-updated", {
        detail: { teamId },
      })
    );
  } catch {
    // ignore cache sync failures
  }
}

const parseBriefChangeRequestReactions = (value: unknown): DesignBriefChangeRequestReaction[] => {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry) => {
      if (!entry || typeof entry !== "object") return null;
      const row = entry as Record<string, unknown>;
      const userId = toNonEmptyString(row.user_id);
      const emoji = toNonEmptyString(row.emoji);
      const createdAt = toNonEmptyString(row.created_at);
      if (!userId || !emoji) return null;
      return {
        user_id: userId,
        user_label: toNonEmptyString(row.user_label),
        emoji,
        created_at: createdAt ?? new Date().toISOString(),
      } satisfies DesignBriefChangeRequestReaction;
    })
    .filter(Boolean) as DesignBriefChangeRequestReaction[];
};

const parseBriefChangeRequestAttachments = (value: unknown): DesignBriefChangeRequestAttachment[] => {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry) => {
      if (!entry || typeof entry !== "object") return null;
      const row = entry as Record<string, unknown>;
      const id = toNonEmptyString(row.id);
      const fileName = toNonEmptyString(row.file_name);
      const storageBucket = toNonEmptyString(row.storage_bucket);
      const storagePath = toNonEmptyString(row.storage_path);
      const createdAt = toNonEmptyString(row.created_at);
      if (!id || !fileName || !storageBucket || !storagePath) return null;
      return {
        id,
        file_name: fileName,
        file_size: typeof row.file_size === "number" ? row.file_size : Number(row.file_size) || null,
        mime_type: toNonEmptyString(row.mime_type),
        storage_bucket: storageBucket,
        storage_path: storagePath,
        uploaded_by: toNonEmptyString(row.uploaded_by),
        created_at: createdAt ?? new Date().toISOString(),
      } satisfies DesignBriefChangeRequestAttachment;
    })
    .filter(Boolean) as DesignBriefChangeRequestAttachment[];
};

const parseBriefChangeRequests = (value: unknown): DesignBriefChangeRequest[] => {
  if (!Array.isArray(value)) return [];
  const rows = value
    .map((entry) => {
      if (!entry || typeof entry !== "object") return null;
      const row = entry as Record<string, unknown>;
      const id = toNonEmptyString(row.id);
      const requestText = toNonEmptyString(row.request_text);
      const requestedAt = toNonEmptyString(row.requested_at);
      const statusRaw = toNonEmptyString(row.status) ?? "pending";
      const status: DesignBriefChangeRequestStatus =
        statusRaw === "approved" || statusRaw === "rejected" ? statusRaw : "pending";
      if (!id || !requestText || !requestedAt) return null;
      return {
        id,
        status,
        request_text: requestText,
        reason: toNonEmptyString(row.reason),
        priority: toNonEmptyString(row.priority),
        impact: toNonEmptyString(row.impact),
        requested_by: toNonEmptyString(row.requested_by),
        requested_by_label: toNonEmptyString(row.requested_by_label),
        requested_at: requestedAt,
        decision_at: toNonEmptyString(row.decision_at),
        decided_by: toNonEmptyString(row.decided_by),
        decided_by_label: toNonEmptyString(row.decided_by_label),
        decision_note: toNonEmptyString(row.decision_note),
        applied_version_id: toNonEmptyString(row.applied_version_id),
        edited_at: toNonEmptyString(row.edited_at),
        edited_by: toNonEmptyString(row.edited_by),
        edited_by_label: toNonEmptyString(row.edited_by_label),
        attachments: parseBriefChangeRequestAttachments(row.attachments),
        reactions: parseBriefChangeRequestReactions(row.reactions),
      } satisfies DesignBriefChangeRequest;
    })
    .filter(Boolean) as DesignBriefChangeRequest[];
  return rows.sort((a, b) => new Date(b.requested_at).getTime() - new Date(a.requested_at).getTime());
};

const isDesignerRole = (value?: string | null) => {
  const normalized = (value ?? "").trim().toLowerCase();
  return normalized === "designer" || normalized === "дизайнер";
};

const isManagerRole = (accessRole?: string | null, jobRole?: string | null) => {
  const normalizedAccess = (accessRole ?? "").trim().toLowerCase();
  const normalizedJob = (jobRole ?? "").trim().toLowerCase();
  return (
    normalizedAccess === "owner" ||
    normalizedAccess === "admin" ||
    normalizedAccess === "manager" ||
    normalizedJob === "manager" ||
    normalizedJob === "менеджер"
  );
};

const formatQuantityWithUnit = (qty?: number | null, unit?: string | null) => {
  if (qty == null || Number.isNaN(Number(qty))) return "Не вказано";
  const qtyText = new Intl.NumberFormat("uk-UA").format(Number(qty));
  const rawUnit = (unit ?? "").trim().toLowerCase();
  const normalizedUnit =
    rawUnit === "pcs" || rawUnit === "pc" || rawUnit === "piece" || rawUnit === "pieces" || rawUnit === "шт" || rawUnit === "шт."
      ? "шт."
      : (unit ?? "").trim() || "од.";
  return `${qtyText} ${normalizedUnit}`;
};

const formatEstimateMinutes = (minutes?: number | null) => {
  if (!minutes || !Number.isFinite(minutes) || minutes <= 0) return "Не вказано";
  const value = Math.round(minutes);
  const days = Math.floor(value / 480);
  const hours = Math.floor((value % 480) / 60);
  const mins = value % 60;
  const parts: string[] = [];
  if (days) parts.push(`${days} д`);
  if (hours) parts.push(`${hours} год`);
  if (mins) parts.push(`${mins} хв`);
  return parts.length > 0 ? parts.join(" ") : "0 хв";
};

const getErrorMessage = (error: unknown, fallback: string) => {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "object" && error !== null) {
    const record = error as Record<string, unknown>;
    if (typeof record.message === "string" && record.message) return record.message;
  }
  return fallback;
};

const normalizePartyMatch = (value?: string | null) =>
  (value ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[«»"'`]/g, "");

const getTaskOwnerRole = (
  metadata: Record<string, unknown> | undefined,
  creatorUserId: string | null | undefined,
  memberRoleById: Record<string, string>
): "designer" | "manager" => {
  const raw = typeof metadata?.task_owner_role === "string" ? metadata.task_owner_role.trim().toLowerCase() : "";
  if (raw === "designer") return "designer";
  if (raw === "manager") return "manager";
  if (creatorUserId && isDesignerRole(memberRoleById[creatorUserId] ?? null)) return "designer";
  return "manager";
};

// На рівні модуля, а не всередині компонента: всередині воно оголошувалось
// нижче за виклик, і компілятор React читав це як звертання до змінної до
// оголошення (`react-hooks/immutability` у ратчеті боргу).
const parseJsonSafe = async <T,>(response: Response): Promise<T | null> => {
  const raw = await response.text();
  if (!raw.trim()) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
};

export default function DesignTaskPage() {
  const { id } = useParams();
  const { teamId, userId, accessRole, jobRole, permissions } = useAuth();
  const navigate = useNavigate();
  // Кеш читається ОДИН раз, а не на кожен рендер: значення потрібні лише для
  // початкових станів нижче. Чому це важливо — див. readInitialDesignPageState.
  const initialCache = useMemo(() => readDesignTaskPageCache(teamId ?? "", id ?? ""), [teamId, id]);
  const [task, setTask] = useState<DesignTask | null>(() => initialCache?.task ?? null);
  const [titleEditing, setTitleEditing] = useState(false);
  const [titleDraft, setTitleDraft] = useState(() => initialCache?.task?.title ?? "");
  const [renameSaving, setRenameSaving] = useState(false);
  const [renameError, setRenameError] = useState<string | null>(null);
  const [quoteItem, setQuoteItem] = useState<QuoteItemRow | null>(() => initialCache?.quoteItem ?? null);
  const [productPreviewUrl, setProductPreviewUrl] = useState<string | null>(() => initialCache?.productPreviewUrl ?? null);
  const [productZoomPreviewUrl, setProductZoomPreviewUrl] = useState<string | null>(
    () => initialCache?.productZoomPreviewUrl ?? null
  );
  // Файли ТЗ (standalone_brief_files у metadata) і файли замовника (quote_attachments)
  // мають різних власників: перші кладе load(), другі — loadCustomerAttachments. Поки
  // обидва жили в одному масиві, load() затирав файли замовника: при повторному
  // відкритті кеш уже знає quoteId, тож файли замовника приходять ПЕРШИМИ, а load(),
  // завершившись пізніше, скидав список і прапорець «завантажено» — і повторно їх
  // ніхто не просив. Людина бачила «Файли замовника ще не завантажені» й
  // вантажила ті самі файли вдруге (REQ-295).
  const [briefAttachments, setBriefAttachments] = useState<AttachmentRow[]>(() => initialCache?.attachments ?? []);
  const [customerAttachmentsState, setCustomerAttachmentsState] =
    useState<CustomerAttachmentsState>(EMPTY_CUSTOMER_ATTACHMENTS);
  // Задача, яку load() уже звірив із базою. Файли замовника вантажаться лише після
  // цього: з кешу не приходять файли-результати дизайнера (designOutputFiles), а
  // саме їх loadCustomerAttachments вирізає зі списку файлів прорахунку.
  const [syncedTaskId, setSyncedTaskId] = useState<string | null>(null);
  const customerAttachmentsLoaded = Boolean(
    task && isUuid(task.quoteId) && customerAttachmentsState.quoteId === task.quoteId
  );
  const attachments = useMemo(
    () => (customerAttachmentsLoaded ? [...briefAttachments, ...customerAttachmentsState.rows] : briefAttachments),
    [briefAttachments, customerAttachmentsLoaded, customerAttachmentsState.rows]
  );
  const [customerAttachmentsLoading, setCustomerAttachmentsLoading] = useState(false);
  const [customerAttachmentsError, setCustomerAttachmentsError] = useState<string | null>(null);
  const [clientContact, setClientContact] = useState<DesignTaskClientContact>({
    entityKind: null,
    email: null,
    phone: null,
    telegram: null,
  });
  const [sendingToClientKind, setSendingToClientKind] = useState<`${DesignOutputKind}:${"email" | "telegram" | "viber"}` | null>(null);
  const [designOutputFiles, setDesignOutputFiles] = useState<DesignOutputFile[]>(() => initialCache?.designOutputFiles ?? []);
  const [designOutputLinks, setDesignOutputLinks] = useState<DesignOutputLink[]>(() => initialCache?.designOutputLinks ?? []);
  const [designOutputGroups, setDesignOutputGroups] = useState<string[]>(() => initialCache?.designOutputGroups ?? []);
  const [fileAccessUrlByKey, setFileAccessUrlByKey] = useState<Record<string, string>>({});
  const [downloadPreparingKey, setDownloadPreparingKey] = useState<string | null>(null);
  const [previewPreparingKey, setPreviewPreparingKey] = useState<string | null>(null);
  const [outputSelectionIds, setOutputSelectionIds] = useState<string[]>([]);
  const [clientShareSelectionIds, setClientShareSelectionIds] = useState<string[]>([]);
  const [methodLabelById, setMethodLabelById] = useState<Record<string, string>>({});
  const [positionLabelById, setPositionLabelById] = useState<Record<string, string>>({});
  const [memberById, setMemberById] = useState<Record<string, string>>({});
  const [memberAvatarById, setMemberAvatarById] = useState<Record<string, string | null>>({});
  const [memberRoleById, setMemberRoleById] = useState<Record<string, string>>({});
  const [memberInactiveById, setMemberInactiveById] = useState<Record<string, boolean>>({});
  const [designerMembers, setDesignerMembers] = useState<Array<{ id: string; label: string; avatarUrl?: string | null }>>([]);
  const [managerMembers, setManagerMembers] = useState<Array<{ id: string; label: string }>>([]);
  const [designQueueTasks, setDesignQueueTasks] = useState<DesignTask[]>([]);
  const [assigningSelf, setAssigningSelf] = useState(false);
  const [assigningMemberId, setAssigningMemberId] = useState<string | null>(null);
  const [collaboratorSaving, setCollaboratorSaving] = useState(false);
  const [managerSaving, setManagerSaving] = useState(false);
  const [statusSaving, setStatusSaving] = useState<DesignStatus | null>(null);
  const [designerReadySaving, setDesignerReadySaving] = useState(false);
  const [outputUploading, setOutputUploading] = useState(false);
  const [outputSaving, setOutputSaving] = useState(false);
  const [dropboxClientPath, setDropboxClientPath] = useState<string | null>(null);
  // Посилання на теку «Бренд» замовника — матеріали ВІД клієнта. Тримаємо
  // збережений url, щоб кнопка була справжнім <a> (середній клік, «копіювати
  // посилання»), а не async-обробником.
  const [dropboxBrandUrl, setDropboxBrandUrl] = useState<string | null>(null);
  const [brandLinkBusy, setBrandLinkBusy] = useState(false);
  const [dropboxFolderDialogOpen, setDropboxFolderDialogOpen] = useState(false);
  const [dropboxFolderDraft, setDropboxFolderDraft] = useState("");
  const [dropboxFolderError, setDropboxFolderError] = useState<string | null>(null);
  const [dropboxExporting, setDropboxExporting] = useState(false);
  const [dropboxFolderReachable, setDropboxFolderReachable] = useState<boolean | null>(null);
  const [dropboxFinalLabelDrafts, setDropboxFinalLabelDrafts] = useState<Record<string, string>>({});
  const [filePreview, setFilePreview] = useState<FilePreviewState | null>(null);
  // Клік по замовнику — повна картка на місці, наведення на лого — довідка (REQ-348).
  // customerId задачі — це id ЛІДА, коли metadata.customer_type = "lead".
  const openPartyCard = useOpenPartyCard();
  const taskPartyKind: "customer" | "lead" =
    typeof task?.metadata?.customer_type === "string" && task.metadata.customer_type.trim().toLowerCase() === "lead"
      ? "lead"
      : "customer";
  const taskCustomerId = task?.customerId ?? null;
  const taskCustomerName = task?.customerName ?? null;
  const taskCustomerLogoUrl = task?.customerLogoUrl ?? null;
  const taskPartyHover = useMemo(
    () =>
      taskCustomerId
        ? {
            kind: taskPartyKind,
            id: taskCustomerId,
            name: taskCustomerName ?? "",
            logoUrl: taskCustomerLogoUrl,
          }
        : null,
    [taskCustomerId, taskCustomerLogoUrl, taskCustomerName, taskPartyKind]
  );
  const openTaskParty = useCallback(() => {
    openPartyCard?.({
      customerId: taskPartyKind === "customer" ? task?.customerId : null,
      leadId: taskPartyKind === "lead" ? task?.customerId : null,
      name: task?.customerName,
    });
  }, [openPartyCard, task?.customerId, task?.customerName, taskPartyKind]);
  const [historyRows, setHistoryRows] = useState<ActivityRow[]>([]);
  const [quoteMentionComments, setQuoteMentionComments] = useState<QuoteMentionComment[]>([]);
  const [quoteMentionsLoading, setQuoteMentionsLoading] = useState(false);
  const [quoteMentionsError, setQuoteMentionsError] = useState<string | null>(null);
  const [quoteCommentDraft, setQuoteCommentDraft] = useState("");
  const [quoteCommentSaving, setQuoteCommentSaving] = useState(false);
  const [mentionContext, setMentionContext] = useState<MentionContext | null>(null);
  const [mentionActiveIndex, setMentionActiveIndex] = useState(0);
  const [mentionDropdown, setMentionDropdown] = useState<MentionDropdownState>({
    side: "bottom",
    maxHeight: 224,
  });
  const [addLinkOpen, setAddLinkOpen] = useState(false);
  const [addLinkUrl, setAddLinkUrl] = useState("https://");
  const [addLinkLabel, setAddLinkLabel] = useState("");
  const [addLinkGroupValue, setAddLinkGroupValue] = useState("__none__");
  const [addLinkGroupDraft, setAddLinkGroupDraft] = useState("");
  const [addLinkKind, setAddLinkKind] = useState<DesignOutputKind>("layout");
  const [addLinkError, setAddLinkError] = useState<string | null>(null);
  const [createGroupOpen, setCreateGroupOpen] = useState(false);
  const [createGroupDraft, setCreateGroupDraft] = useState("");
  const [createGroupError, setCreateGroupError] = useState<string | null>(null);
  const [uploadTargetGroup, setUploadTargetGroup] = useState("__none__");
  const [dropboxDetailsOpen, setDropboxDetailsOpen] = useState(false);
  // Стартуємо з дизайнерських матеріалів, а не з «Усі»: до дизайн-задачі
  // тепер прив'язані й файли прорахунку (договори, розміри), які дизайнера
  // не стосуються. Побачити їх можна одним кліком по чипу — приховані, але
  // не заховані.
  const [filesSourceFilter, setFilesSourceFilter] = useState<"all" | "quote" | "brief">("brief");
  const [uploadTargetKind, setUploadTargetKind] = useState<DesignOutputKind>("layout");
  const [activeDesignOutputTab, setActiveDesignOutputTab] = useState<DesignOutputKind>("visualization");
  const [activeDesignTab, setActiveDesignTab] = useState<DesignTaskPageTab>("brief");
  // Cross-tab navigation between правки (ТЗ) and their visuals (Результат).
  const [pendingAnchorTarget, setPendingAnchorTarget] = useState<{
    kind: "output" | "change_request";
    id: string;
  } | null>(null);
  const [highlightedAnchorId, setHighlightedAnchorId] = useState<string | null>(null);
  // Which output's "link to правка" popover is open (keyed by output id).
  const [outputLinkPickerId, setOutputLinkPickerId] = useState<string | null>(null);
  // Which правка's "attach result" popover is open (keyed by change request id).
  const [changeRequestAttachPickerId, setChangeRequestAttachPickerId] = useState<string | null>(null);
  const [attachQuoteDialogOpen, setAttachQuoteDialogOpen] = useState(false);
  const [quoteCandidates, setQuoteCandidates] = useState<QuoteCandidate[]>([]);
  const [quoteCandidatesLoading, setQuoteCandidatesLoading] = useState(false);
  const [attachingQuoteId, setAttachingQuoteId] = useState<string | null>(null);
  const [estimateDialogOpen, setEstimateDialogOpen] = useState(false);
  const [estimateInput, setEstimateInput] = useState("2");
  const [estimateUnit, setEstimateUnit] = useState<"minutes" | "hours" | "days">("hours");
  const [estimateError, setEstimateError] = useState<string | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const [headerTypePopoverOpen, setHeaderTypePopoverOpen] = useState(false);
  // Умови оплати креативу — щоб показати менеджеру, скільки отримає дизайнер.
  // Читаються з employee_pay_defaults; ролям без доступу RLS поверне null,
  // і прев'ю просто не показується (сама вартість зберігається однаково).
  const [creativePayDefaults, setCreativePayDefaults] = useState<{ percent: number; minCost: number } | null>(null);
  const [creativePaySaving, setCreativePaySaving] = useState(false);
  const [headerDeadlinePopoverOpen, setHeaderDeadlinePopoverOpen] = useState(false);
  const [deadlineSaving, setDeadlineSaving] = useState(false);
  const [typeSaving, setTypeSaving] = useState(false);
  const [deadlineDraftDate, setDeadlineDraftDate] = useState<Date | undefined>();
  const [deadlineTime, setDeadlineTime] = useState("12:00");
  /** Дата й час чернетки одним значенням — саме так їх приймає спільний пікер. */
  const deadlineDraftValue = useMemo(() => {
    if (!deadlineDraftDate) return null;
    const [hours, minutes] = (deadlineTime || "12:00").split(":").map((part) => Number(part) || 0);
    const next = new Date(deadlineDraftDate);
    next.setHours(hours, minutes, 0, 0);
    return next;
  }, [deadlineDraftDate, deadlineTime]);
  const [estimatePendingAction, setEstimatePendingAction] = useState<
    | { mode: "assign"; nextAssigneeUserId: string | null }
    | { mode: "assign_self"; alsoStart: boolean }
    | { mode: "status"; nextStatus: DesignStatus }
    | { mode: "manual" }
    | null
  >(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deletingTask, setDeletingTask] = useState(false);
  const objectUrlRegistryRef = useRef<Set<string>>(new Set());
  const ghostOutputReconciledTaskIdRef = useRef<string | null>(null);
  const restoredDesignOutputsTaskIdRef = useRef<string | null>(null);
  const migratedDesignOutputsTaskIdRef = useRef<string | null>(null);
  // Serializes design-output file removals. Each removal is read-latest-metadata
  // → drop one → write-back; running them concurrently let the last writer
  // clobber the others, re-adding files whose storage was already deleted
  // (ghosts). Chaining forces strictly sequential removals so each one sees the
  // previous write.
  const designOutputRemovalChainRef = useRef<Promise<unknown>>(Promise.resolve());
  const [loading, setLoading] = useState(() => !initialCache?.task);
  // Лише для завантаження задачі: цей стан заміняє собою всю сторінку. Невдала
  // дія (файл, статус, дедлайн…) — це тост і відкат, а не setError.
  const [error, setError] = useState<string | null>(null);
  const [briefDraft, setBriefDraft] = useState("");
  const [briefDirty, setBriefDirty] = useState(false);
  const [briefSaving, setBriefSaving] = useState(false);
  const [briefEditorOpen, setBriefEditorOpen] = useState(false);
  const [briefEditorMode, setBriefEditorMode] = useState<"write" | "preview">("write");
  const [briefInlineEditing, setBriefInlineEditing] = useState(false);
  const [briefSelection, setBriefSelection] = useState({ start: 0, end: 0 });
  const [changeRequestDraft, setChangeRequestDraft] = useState("");
  const [changeRequestSaving, setChangeRequestSaving] = useState(false);
  const [changeRequestOpen, setChangeRequestOpen] = useState(false);
  /**
   * Режим внесення правки: контекст навколо форми згортається.
   *
   * ТЗ буває на два екрани, і форма правки, відкрита під ним, губилась —
   * натиснув «Правка», а на екрані не змінилось нічого. Тому на час набору
   * документ і попередні правки згортаються в компактні блоки: контекст видно,
   * але він більше не конкурує з тим, що зараз пишуть. Розгортається вручну і
   * лишається розгорнутим, доки форму не закриють.
   */
  const [changeRequestContextExpanded, setChangeRequestContextExpanded] = useState(false);
  /**
   * Лічильник запитів на фокус, а не булеве «треба сфокусувати».
   *
   * Скролити й фокусувати можна ЛИШЕ на явну дію людини. Форма відкривається ще
   * й сама — коли зі сховища піднімається незбережена чернетка, — і робити при
   * завантаженні сторінки ривок до низу було б грубо. Кнопки смикають лічильник,
   * відновлення чернетки — ні.
   */
  const [changeRequestFocusTick, setChangeRequestFocusTick] = useState(0);
  const changeRequestComposerRef = useRef<HTMLDivElement | null>(null);
  const changeRequestTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  /** Кнопка-тригер дедлайну в шапці: до неї прокручують гейти, що її відкривають. */
  const deadlineTriggerRef = useRef<HTMLButtonElement | null>(null);
  const [changeRequestEditingId, setChangeRequestEditingId] = useState<string | null>(null);
  const [changeRequestEditDraft, setChangeRequestEditDraft] = useState("");
  const [changeRequestEditSavingId, setChangeRequestEditSavingId] = useState<string | null>(null);
  const [changeRequestDraftAttachments, setChangeRequestDraftAttachments] = useState<DesignBriefChangeRequestAttachment[]>([]);
  const [changeRequestUploading, setChangeRequestUploading] = useState(false);
  // Кидок ловить УСЯ форма правки, а не текстове поле: файл із прикладом
  // тягнуть на картку цілком, і поки форма мовчала, жест був таємним знанням.
  const { over: changeRequestDropOver, dropHandlers: changeRequestDropHandlers } = useFileDropPanel({
    disabled: changeRequestUploading,
    onFiles: (files) => void uploadChangeRequestDraftAttachments(files),
  });
  const [changeRequestDeletingId, setChangeRequestDeletingId] = useState<string | null>(null);
  const [changeRequestReactionTogglingKey, setChangeRequestReactionTogglingKey] = useState<string | null>(null);
  const [changeRequestReactionPickerId, setChangeRequestReactionPickerId] = useState<string | null>(null);
  const [historyExpanded, setHistoryExpanded] = useState(false);
  const changeRequestFileInputRef = useRef<HTMLInputElement | null>(null);
  const briefDraftKey = useMemo(() => buildDesignTaskDraftKey(id, "brief"), [id]);
  const changeRequestDraftKey = useMemo(() => buildDesignTaskDraftKey(id, "change-request"), [id]);
  const changeRequestEditDraftKey = useMemo(
    () => buildDesignTaskDraftKey(id, "change-request-edit"),
    [id]
  );
  const changeRequestAttachmentsDraftKey = useMemo(
    () => buildDesignTaskDraftKey(id, "change-request-attachments"),
    [id]
  );
  const draftRestoredKeyRef = useRef<string | null>(null);
  const [discardDialog, setDiscardDialog] = useState<{
    open: boolean;
    label: string;
    description: string;
    confirm: (() => void) | null;
  }>({ open: false, label: "", description: "", confirm: null });
  const [timerSummary, setTimerSummary] = useState<DesignTaskTimerSummary>(createEmptyTimerSummary);
  const [timerBusy, setTimerBusy] = useState<"start" | "pause" | null>(null);
  const [timerNowMs, setTimerNowMs] = useState<number>(() => serverNow());
  // Per-change-request timer breakdown (null until loaded / if migration pending).
  const [designTimerBreakdown, setDesignTimerBreakdown] = useState<DesignTaskTimerBreakdown | null>(null);
  const [changeRequestTimerBusyId, setChangeRequestTimerBusyId] = useState<string | null>(null);
  const outputInputRef = useRef<HTMLInputElement | null>(null);
  const attachmentInputRef = useRef<HTMLInputElement | null>(null);
  const quoteCommentTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const briefTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const briefDialogTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [attachmentUploading, setAttachmentUploading] = useState(false);
  const [attachmentDeletingId, setAttachmentDeletingId] = useState<string | null>(null);
  const [bulkDeleteDialog, setBulkDeleteDialog] = useState<{ open: boolean; keys: string[] }>({
    open: false,
    keys: [],
  });

  const effectiveTeamId = teamId;
  const threadQueryClient = useQueryClient();

  /** Згорнуті «Деталі» — щоб віддати висоту обговоренню. Вибір запам'ятовуємо. */
  const [detailsCollapsed, setDetailsCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem("tosho_design_task_details_collapsed") === "1";
    } catch {
      return false;
    }
  });

  const toggleDetailsCollapsed = useCallback(() => {
    setDetailsCollapsed((previous) => {
      const next = !previous;
      try {
        window.localStorage.setItem("tosho_design_task_details_collapsed", next ? "1" : "0");
      } catch {
        // приватний режим — просто не запам'ятовуємо
      }
      return next;
    });
  }, []);

  /** Корінь сторінки: контейнер `record` і висота повноекранної розкладки. */
  const layoutRootRef = useRef<HTMLDivElement>(null);
  useRecordPageHeight(layoutRootRef);
  const canManageAssignments = permissions.canManageAssignments;
  const canManageDesignStatuses = permissions.canManageDesignStatuses;
  const canEditBriefChangeRequests = permissions.canEditDesignBriefChangeRequests;
  const canSelfAssign = permissions.canSelfAssignDesign;
  // Збереження ТЗ оголошене значно нижче, а лок потрібен тут — тримаємо його
  // через ref, щоб не тягнути півсторінки коду вгору заради одного виклику.
  const saveBriefBeforeReleaseRef = useRef<null | (() => Promise<void>)>(null);

  const designTaskLock = useEntityLock({
    teamId: effectiveTeamId,
    entityType: "design_task",
    entityId: id ?? null,
    userId,
    userLabel: userId ? memberById[userId] ?? null : null,
    enabled: !!effectiveTeamId && !!id && !!userId,
    // Перед тим як віддати лок — зберегти недописане й покласти версію в
    // історію. Інакше автозвільнення через простій означало б, що людина
    // повертається до порожнього поля.
    onBeforeRelease: () => saveBriefBeforeReleaseRef.current?.(),
  });
  const designTaskLockedByOther = designTaskLock.lockedByOther;
  /** Стерти чернетку правки разом із її вкладеннями. */
  const discardChangeRequestDraft = async () => {
    const attachmentsCopy = [...changeRequestDraftAttachments];
    setChangeRequestDraft("");
    setChangeRequestDraftAttachments([]);
    setChangeRequestOpen(false);
    setChangeRequestContextExpanded(false);
    await Promise.allSettled(attachmentsCopy.map((a) => removeAttachmentWithVariants(a.storage_bucket, a.storage_path)));
  };

  /** Диктування ТЗ і правки — обидва смугою під полем. */
  const dictation = useDesignTaskDictation({
    briefRef: briefTextareaRef, briefValue: briefDraft,
    onBrief: (next) => { setBriefDraft(next); setBriefDirty(true); setBriefInlineEditing(true); },
    onBriefInserted: () => resizeBriefTextarea(briefTextareaRef.current, BRIEF_INLINE_TEXTAREA_MAX_HEIGHT),
    briefDisabled: briefSaving || designTaskLockedByOther,
    changeRef: changeRequestTextareaRef, changeValue: changeRequestDraft,
    onChange: setChangeRequestDraft, changeDisabled: changeRequestSaving || designTaskLockedByOther,
    commentRef: quoteCommentTextareaRef, commentValue: quoteCommentDraft,
    onComment: setQuoteCommentDraft, commentDisabled: quoteCommentSaving,
  });

  useEffect(() => {
    syncDesignPageCacheTask(effectiveTeamId ?? "", task);
  }, [effectiveTeamId, task]);

  // useCallback: використовується в deps кількох мемо-колбеків (експорт у
  // Dropbox тощо), тож має бути стабільною, інакше ті колбеки перестворюються щорендер.
  const ensureCanEdit = useCallback(() => {
    if (!designTaskLockedByOther) return true;
    toast.error(
      `Запис зараз редагує ${designTaskLock.holderName ?? "інший користувач"}. Доступно лише перегляд.`
    );
    return false;
  }, [designTaskLock, designTaskLockedByOther]);

  // useCallback, щоб мемо-споживачі (getTaskCollaborators) тримали самі
  // функції в deps замість вручну виписаних memberById/memberAvatarById.
  const getMemberLabel = useCallback((id: string | null | undefined) => {
    if (!id) return "Без виконавця";
    return memberById[id] ?? id.slice(0, 8);
  }, [memberById]);
  const getMemberAvatar = useCallback((id: string | null | undefined) => {
    if (!id) return null;
    return memberAvatarById[id] ?? null;
  }, [memberAvatarById]);
  const getTaskCollaborators = useCallback(
    (targetTask?: Pick<DesignTask, "assigneeUserId" | "metadata"> | null) =>
      targetTask
        ? resolveDesignTaskCollaborators(targetTask.metadata, {
            assigneeUserId: targetTask.assigneeUserId,
            resolveLabel: getMemberLabel,
            resolveAvatar: getMemberAvatar,
          })
        : [],
    [getMemberLabel, getMemberAvatar]
  );
  const taskCollaborators = useMemo(() => getTaskCollaborators(task), [getTaskCollaborators, task]);
  const isCollaboratorOnTask = !!userId && taskCollaborators.some((entry) => entry.userId === userId);
  const isAssignedToMe =
    !!userId && ((!!task?.assigneeUserId && task.assigneeUserId === userId) || isCollaboratorOnTask);
  // REQ-365: у задачі з кількома дизайнерами кожен здає свою версію окремо.
  const designerReadiness = useMemo(
    () =>
      resolveDesignerReadiness({
        status: task?.status,
        metadata: task?.metadata,
        assigneeUserId: task?.assigneeUserId,
      }),
    [task?.status, task?.metadata, task?.assigneeUserId]
  );

  const canDeleteTaskBriefAttachment = useCallback(
    (attachment: AttachmentRow) => {
      const managerUserId =
        typeof task?.metadata?.manager_user_id === "string" && task.metadata.manager_user_id
          ? (task.metadata.manager_user_id as string)
          : task?.quoteManagerUserId ?? null;
      return Boolean(managerUserId && userId && managerUserId === userId && attachment.uploaded_by === userId);
    },
    [task, userId]
  );

  const getTaskDisplayNumber = (value: DesignTask | null) => {
    if (!value) return "";
    if (value.designTaskNumber) return value.designTaskNumber;
    if (isUuid(value.quoteId) && value.quoteNumber) return value.quoteNumber;
    return value.quoteId.slice(0, 8);
  };

  const getDesignTaskOrdinalByCreatedAt = async (teamIdValue: string, createdAt: string) => {
    const date = new Date(createdAt);
    const monthCode = getQuoteMonthCode(createdAt);
    const monthStartIso = new Date(date.getFullYear(), date.getMonth(), 1).toISOString();
    const nextMonthStartIso = new Date(date.getFullYear(), date.getMonth() + 1, 1).toISOString();
    const { count, error: countError } = await supabase
      .from("activity_log")
      .select("id", { count: "exact", head: true })
      .eq("team_id", teamIdValue)
      .eq("action", "design_task")
      .gte("created_at", monthStartIso)
      .lte("created_at", createdAt)
      .lt("created_at", nextMonthStartIso);
    if (countError) throw countError;
    return formatDesignTaskNumber(monthCode, count ?? 1);
  };

  const getMethodLabel = (value: string | null | undefined) => {
    if (!value) return "Не вказано";
    if (methodLabelById[value]) return methodLabelById[value];
    return isUuid(value) ? "Метод з каталогу" : value;
  };

  const getPrintPositionLabel = (value: string | null | undefined) => {
    if (!value) return "Не вказано";
    if (positionLabelById[value]) return positionLabelById[value];
    return isUuid(value) ? "Позиція з каталогу" : value;
  };

  const briefVersions = useMemo(() => parseBriefVersions(task?.metadata?.design_brief_versions), [task?.metadata]);
  const briefChangeRequests = useMemo(
    () => parseBriefChangeRequests(task?.metadata?.design_brief_change_requests),
    [task?.metadata]
  );
  const activeBriefVersion = useMemo(() => {
    if (briefVersions.length === 0) return null;
    const activeVersionId = toNonEmptyString(task?.metadata?.design_brief_active_version_id);
    if (activeVersionId) {
      const found = briefVersions.find((row) => row.id === activeVersionId);
      if (found) return found;
    }
    return briefVersions[briefVersions.length - 1] ?? null;
  }, [briefVersions, task?.metadata]);
  const briefChangeRequestById = useMemo(
    () => new Map(briefChangeRequests.map((row) => [row.id, row] as const)),
    [briefChangeRequests]
  );
  // Newest change request by requested_at (tie-break by id) — independent of array order.
  // Non-privileged authors may only edit/delete the newest правка.
  const newestChangeRequestId = useMemo(() => {
    let newest: DesignBriefChangeRequest | null = null;
    for (const row of briefChangeRequests) {
      if (!newest) {
        newest = row;
        continue;
      }
      const candidateMs = new Date(row.requested_at).getTime();
      const currentMs = new Date(newest.requested_at).getTime();
      const isNewer =
        Number.isFinite(candidateMs) &&
        (!Number.isFinite(currentMs) ||
          candidateMs > currentMs ||
          (candidateMs === currentMs && row.id > newest.id));
      if (isNewer) newest = row;
    }
    return newest?.id ?? null;
  }, [briefChangeRequests]);
  const hasBriefHistory = briefVersions.length > 1;

  const newestChangeRequest = useMemo(
    () => briefChangeRequests.find((cr) => cr.id === newestChangeRequestId) ?? null,
    [briefChangeRequests, newestChangeRequestId]
  );

  // A new правка opens a new round that needs its own (re)set deadline. The
  // deadline counts as "fresh for the round" only if it was updated after that
  // правка was added (mirrors the existing return-to-«Правки» deadline gate).
  const deadlineStaleForRound = useMemo(() => {
    if (!newestChangeRequest) return false;
    if (!task?.designDeadline) return true;
    const deadlineUpdatedAt =
      typeof task?.metadata?.deadline_updated_at === "string" ? task.metadata.deadline_updated_at : null;
    if (!deadlineUpdatedAt) return true;
    return new Date(deadlineUpdatedAt).getTime() <= new Date(newestChangeRequest.requested_at).getTime();
  }, [newestChangeRequest, task?.designDeadline, task?.metadata]);

  // Required fields for «Записати документ». Empty → save is blocked + surfaced.
  const documentBlockers = useMemo(() => {
    const list: string[] = [];
    if (!briefDraft.trim()) list.push("текст ТЗ");
    if (deadlineStaleForRound) list.push("дедлайн для нової правки");
    return list;
  }, [briefDraft, deadlineStaleForRound]);

  // Outputs grouped by the change request (правка) they answer.
  const designOutputsByChangeRequestId = useMemo(() => {
    const map = new Map<string, { files: DesignOutputFile[]; links: DesignOutputLink[] }>();
    const ensure = (id: string) => {
      const existing = map.get(id);
      if (existing) return existing;
      const created = { files: [] as DesignOutputFile[], links: [] as DesignOutputLink[] };
      map.set(id, created);
      return created;
    };
    designOutputFiles.forEach((file) => {
      if (file.change_request_id) ensure(file.change_request_id).files.push(file);
    });
    designOutputLinks.forEach((link) => {
      if (link.change_request_id) ensure(link.change_request_id).links.push(link);
    });
    return map;
  }, [designOutputFiles, designOutputLinks]);

  // Jump from a правка to its visual in the Результат tab (and the right sub-tab).
  const jumpToDesignOutput = (outputId: string) => {
    const file = designOutputFiles.find((entry) => entry.id === outputId);
    const link = designOutputLinks.find((entry) => entry.id === outputId);
    const kind = (file?.output_kind ?? link?.output_kind ?? "visualization") as DesignOutputKind;
    setActiveDesignTab("result");
    setActiveDesignOutputTab(kind);
    setPendingAnchorTarget({ kind: "output", id: outputId });
  };

  // Jump from a visual back to the originating правка in the ТЗ tab.
  const jumpToChangeRequest = (changeRequestId: string) => {
    setActiveDesignTab("brief");
    setPendingAnchorTarget({ kind: "change_request", id: changeRequestId });
  };

  // After the tab switches, scroll the anchored element into view and flash a highlight ring.
  useEffect(() => {
    if (!pendingAnchorTarget) return;
    const anchorId = `${pendingAnchorTarget.kind}:${pendingAnchorTarget.id}`;
    const timer = window.setTimeout(() => {
      const el = document.querySelector(`[data-anchor-id="${anchorId}"]`);
      if (el) {
        const prefersReduced =
          typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
        el.scrollIntoView({ behavior: prefersReduced ? "auto" : "smooth", block: "center" });
        setHighlightedAnchorId(anchorId);
      }
      setPendingAnchorTarget(null);
    }, 80);
    return () => window.clearTimeout(timer);
  }, [pendingAnchorTarget]);

  useEffect(() => {
    if (!highlightedAnchorId) return;
    const timer = window.setTimeout(() => setHighlightedAnchorId(null), 2200);
    return () => window.clearTimeout(timer);
  }, [highlightedAnchorId]);

  const loadTimerSummary = async (taskId: string) => {
    if (!effectiveTeamId) return;
    try {
      const summary = await getDesignTaskTimerSummary(effectiveTeamId, taskId);
      setTimerNowMs(serverNow());
      setTimerSummary(summary);
    } catch (e) {
      console.warn("Failed to load timer summary", e);
      setTimerNowMs(serverNow());
      setTimerSummary(createEmptyTimerSummary());
    }
    // Per-change-request breakdown — requires the migration; degrade silently if absent.
    try {
      const breakdown = await getDesignTaskTimerBreakdown(effectiveTeamId, taskId);
      setDesignTimerBreakdown(breakdown);
    } catch (e) {
      console.warn("Failed to load timer breakdown (migration may be pending)", e);
      setDesignTimerBreakdown(null);
    }
  };

  useEffect(() => {
    const loadMembers = async () => {
      if (!userId) return;
      try {
        const workspaceId = await resolveWorkspaceId(userId);
        if (!workspaceId) {
          return;
        }
        const rows = await listWorkspaceMembersForDisplay(workspaceId);

        const labels: Record<string, string> = {};
        const avatars: Record<string, string | null> = {};
        const inactiveById: Record<string, boolean> = {};
        rows.forEach((row) => {
          labels[row.userId] = row.label;
          avatars[row.userId] = row.avatarDisplayUrl;
          if (isInactiveEmployment(row.employmentStatus)) inactiveById[row.userId] = true;
        });

        setMemberById(labels);
        setMemberAvatarById(avatars);
        setMemberInactiveById(inactiveById);

        const resolvedRoleById: Record<string, string> = {};
        rows.forEach((row) => {
          const role = row.jobRole;
          if (typeof role === "string" && role.trim()) {
            resolvedRoleById[row.userId] = role.trim();
          }
        });
        setMemberRoleById(resolvedRoleById);

        setDesignerMembers(
          rows
            .filter((row) => isDesignerRole(row.jobRole) && !isInactiveEmployment(row.employmentStatus))
            .map((row) => ({
              id: row.userId,
              label: labels[row.userId] ?? row.userId,
              avatarUrl: avatars[row.userId] ?? null,
            }))
        );
        let managerRows = rows.filter(
          (row) => isManagerRole(row.accessRole, row.jobRole) && !isInactiveEmployment(row.employmentStatus)
        );
        if (managerRows.length === 0 && userId) {
          const me = rows.find((row) => row.userId === userId);
          if (me) managerRows = [me];
        }
        if (managerRows.length === 0) managerRows = rows;
        setManagerMembers(
          managerRows.map((row) => ({
            id: row.userId,
            label: labels[row.userId] ?? row.userId,
          }))
        );
      } catch {
        // Optional UI context; keep page functional even if membership lookup fails.
      }
    };
    void loadMembers();
  }, [userId, effectiveTeamId]);

  useEffect(() => {
    let active = true;
    const loadDesignQueue = async () => {
      if (!effectiveTeamId) return;
      try {
        const { data, error: fetchError } = await supabase
          .from("activity_log")
          .select(
            "id,entity_id,title,status:metadata->>status,quote_id:metadata->>quote_id,design_task_type:metadata->>design_task_type,assignee_user_id:metadata->>assignee_user_id,assigned_at:metadata->>assigned_at,design_deadline:metadata->>design_deadline,deadline:metadata->>deadline,estimate_minutes:metadata->>estimate_minutes,created_at"
          )
          .eq("team_id", effectiveTeamId)
          .eq("action", "design_task");
        if (fetchError) throw fetchError;

        const parsed = ((data ?? []) as Array<{
          id: string;
          entity_id?: string | null;
          title?: string | null;
          status?: string | null;
          quote_id?: string | null;
          design_task_type?: string | null;
          assignee_user_id?: string | null;
          assigned_at?: string | null;
          design_deadline?: string | null;
          deadline?: string | null;
          estimate_minutes?: string | null;
          created_at?: string | null;
        }>).map((row) => {
          const metadata: Record<string, unknown> = {};
          if (typeof row.estimate_minutes === "string" && row.estimate_minutes.trim()) {
            metadata.estimate_minutes = row.estimate_minutes.trim();
          }
          const metadataQuoteId = typeof row.quote_id === "string" && row.quote_id.trim() ? row.quote_id.trim() : null;
          return {
            id: row.id,
            quoteId: metadataQuoteId ?? (typeof row.entity_id === "string" ? row.entity_id : ""),
            title: row.title ?? null,
            status:
              typeof row.status === "string" && row.status.trim()
                ? (row.status.trim() as DesignStatus)
                : "new",
            designTaskType: parseDesignTaskType(row.design_task_type),
            assigneeUserId: typeof row.assignee_user_id === "string" && row.assignee_user_id.trim() ? row.assignee_user_id.trim() : null,
            assignedAt: typeof row.assigned_at === "string" ? row.assigned_at : null,
            metadata,
            designDeadline:
              typeof row.design_deadline === "string"
                ? row.design_deadline
                : typeof row.deadline === "string"
                  ? row.deadline
                  : null,
            createdAt: typeof row.created_at === "string" ? row.created_at : null,
          } as DesignTask;
        });

        if (active) setDesignQueueTasks(parsed);
      } catch (queueError) {
        console.warn("Failed to load design queue for workload insights", queueError);
        if (active) setDesignQueueTasks([]);
      }
    };

    void loadDesignQueue();

    return () => {
      active = false;
    };
  }, [effectiveTeamId]);

  useEffect(() => {
    const nextInitialCache = readDesignTaskPageCache(teamId ?? "", id ?? "");
    setTask(nextInitialCache?.task ?? null);
    setTitleDraft(nextInitialCache?.task?.title ?? "");
    setQuoteItem(nextInitialCache?.quoteItem ?? null);
    setProductPreviewUrl(nextInitialCache?.productPreviewUrl ?? null);
    setProductZoomPreviewUrl(nextInitialCache?.productZoomPreviewUrl ?? null);
    setBriefAttachments(nextInitialCache?.attachments ?? []);
    setCustomerAttachmentsState(EMPTY_CUSTOMER_ATTACHMENTS);
    setSyncedTaskId(null);
    setCustomerAttachmentsError(null);
    setDesignOutputFiles(nextInitialCache?.designOutputFiles ?? []);
    setDesignOutputLinks(nextInitialCache?.designOutputLinks ?? []);
    setDesignOutputGroups(nextInitialCache?.designOutputGroups ?? []);
    setHistoryRows([]);
    setQuoteMentionComments([]);
    setQuoteMentionsError(null);
    setLoading(!nextInitialCache?.task);
    setError(null);
  }, [teamId, id]);

  useEffect(() => {
    const load = async () => {
      if (!id || !effectiveTeamId) return;
      setError(null);
      try {
        const { data: row, error: rowError } = await supabase
          .from("activity_log")
          .select("id,entity_id,metadata,title,created_at,user_id")
          .eq("team_id", effectiveTeamId)
          .eq("id", id)
          // maybeSingle, а не single: на видаленій задачі single кидає сирий
          // PostgREST-текст «Cannot coerce the result to a single JSON object»,
          // і користувач бачить саме його замість пояснення.
          .maybeSingle();
        if (rowError) throw rowError;
        if (!row) {
          setError("Задачу не знайдено — схоже, її видалили.");
          setLoading(false);
          return;
        }
        const meta = (row?.metadata as Record<string, unknown> | null) ?? {};
        const metadataQuoteId =
          typeof meta.quote_id === "string" && meta.quote_id.trim() ? meta.quote_id.trim() : null;
        const entityQuoteId = typeof row?.entity_id === "string" ? row.entity_id : "";
        const quoteId = metadataQuoteId ?? entityQuoteId;
        const rowStatus = parseDesignStatus(meta.status);
        const rowDesignTaskType = parseDesignTaskType(meta.design_task_type);
        const rowCreatorUserId =
          typeof row?.user_id === "string" && row.user_id.trim()
            ? row.user_id.trim()
            : (typeof meta.created_by_user_id === "string" && meta.created_by_user_id.trim()
                ? meta.created_by_user_id.trim()
                : null);
        const rowAssigneeUserId =
          typeof meta.assignee_user_id === "string" && meta.assignee_user_id ? meta.assignee_user_id : null;
        const rowAssignedAt = typeof meta.assigned_at === "string" ? meta.assigned_at : null;
        const rowDesignDeadline =
          (typeof meta.design_deadline === "string" ? meta.design_deadline : null) ??
          (typeof meta.deadline === "string" ? meta.deadline : null);
        const rowCreatedAt = typeof row?.created_at === "string" && row.created_at ? row.created_at : null;

        setTask((prev) =>
          prev && prev.id === id
            ? {
                ...prev,
                quoteId,
                title: typeof row?.title === "string" ? row.title : prev.title ?? null,
                status: rowStatus,
                designTaskType: rowDesignTaskType ?? prev.designTaskType ?? null,
                creatorUserId: rowCreatorUserId,
                assigneeUserId: rowAssigneeUserId,
                assignedAt: rowAssignedAt,
                metadata: meta,
                designDeadline: rowDesignDeadline ?? prev.designDeadline ?? null,
                createdAt: rowCreatedAt ?? prev.createdAt ?? null,
              }
            : prev
        );

        // quote basics
        // Скільки задач на прорахунку — від цього залежить, чи можна взяти ТЗ прорахунку (REQ-330).
        const quoteTaskCountPromise = isUuid(quoteId) ? countQuoteDesignTasksSafe(effectiveTeamId, quoteId) : Promise.resolve(0);
        let quote: {
          number?: string | null;
          customer_id?: string | null;
          customer_name?: string | null;
          customer_logo_url?: string | null;
          title?: string | null;
          assigned_to?: string | null;
          created_at?: string | null;
          design_brief?: string | null;
          comment?: string | null;
        } | null = null;
        if (isUuid(quoteId)) {
          const { data: quoteData, error: quoteError } = await supabase
            .schema("tosho")
            .from("quotes")
            .select("number, customer_id, customer_name, customer_logo_url, title, assigned_to, created_at, design_brief, comment")
            .eq("id", quoteId)
            .maybeSingle();
          if (
            quoteError &&
            /column/i.test(quoteError.message ?? "") &&
            /design_brief/i.test(quoteError.message ?? "")
          ) {
            const { data: quoteFallback, error: quoteFallbackError } = await supabase
              .schema("tosho")
              .from("quotes")
              .select("number, customer_id, customer_name, title, assigned_to, created_at, comment")
              .eq("id", quoteId)
              .maybeSingle();
            if (quoteFallbackError) throw quoteFallbackError;
            quote = quoteFallback as {
              number?: string | null;
              customer_id?: string | null;
              customer_name?: string | null;
              title?: string | null;
              assigned_to?: string | null;
              created_at?: string | null;
              comment?: string | null;
            } | null;
          } else if (quoteError) {
            throw quoteError;
          } else {
            quote = quoteData as {
              number?: string | null;
              customer_id?: string | null;
              customer_name?: string | null;
              customer_logo_url?: string | null;
              title?: string | null;
              assigned_to?: string | null;
              created_at?: string | null;
              design_brief?: string | null;
              comment?: string | null;
            } | null;
          }
        }

        const quoteTaskCount = await quoteTaskCountPromise;
        let customerName: string | null =
          (typeof meta.customer_name === "string" && meta.customer_name.trim() ? meta.customer_name.trim() : null) ??
          (typeof quote?.customer_name === "string" && quote.customer_name.trim() ? quote.customer_name.trim() : null) ??
          (typeof quote?.title === "string" && quote.title.trim() ? quote.title.trim() : null);
        let customerLogoUrl: string | null = null;
        const metadataCustomerId =
          typeof meta.customer_id === "string" && meta.customer_id.trim() ? meta.customer_id.trim() : null;
        const metadataCustomerTypeRaw =
          typeof meta.customer_type === "string" && meta.customer_type.trim()
            ? meta.customer_type.trim().toLowerCase()
            : null;
        const metadataCustomerType =
          metadataCustomerTypeRaw === "lead" || metadataCustomerTypeRaw === "customer"
            ? metadataCustomerTypeRaw
            : null;
        const loadDirectCustomerLogoEntry = async (
          entityType: "customer" | "lead",
          entityId: string
        ): Promise<{ label: string | null; legalName: string | null; logoUrl: string | null } | null> => {
          if (!effectiveTeamId || !entityId) return null;
          if (entityType === "lead") {
            const { data, error } = await supabase
              .schema("tosho")
              .from("leads")
              .select("company_name,legal_name,logo_url")
              .eq("team_id", effectiveTeamId)
              .eq("id", entityId)
              .maybeSingle();
            if (error) return null;
            const row = (data ?? null) as { company_name?: string | null; legal_name?: string | null; logo_url?: string | null } | null;
            return row
              ? {
                  label: row.company_name?.trim() || row.legal_name?.trim() || null,
                  legalName: row.legal_name?.trim() || null,
                  logoUrl: normalizeLogoUrl(row.logo_url ?? null),
                }
              : null;
          }

          const { data, error } = await supabase
            .schema("tosho")
            .from("customers")
            .select("name,legal_name,logo_url")
            .eq("team_id", effectiveTeamId)
            .eq("id", entityId)
            .maybeSingle();
          if (error) return null;
          const row = (data ?? null) as { name?: string | null; legal_name?: string | null; logo_url?: string | null } | null;
          return row
            ? {
                label: row.name?.trim() || row.legal_name?.trim() || null,
                legalName: row.legal_name?.trim() || null,
                logoUrl: normalizeLogoUrl(row.logo_url ?? null),
              }
            : null;
        };

        const directPartyId = quote?.customer_id ?? metadataCustomerId;
        const directPartyType: "customer" | "lead" | null = quote?.customer_id
          ? "customer"
          : metadataCustomerId && metadataCustomerType
            ? metadataCustomerType
            : null;
        const directPartyLogoEntry =
          directPartyId && directPartyType ? await loadDirectCustomerLogoEntry(directPartyType, directPartyId) : null;
        if (directPartyLogoEntry) {
          customerName = directPartyLogoEntry.label || directPartyLogoEntry.legalName || customerName;
          customerLogoUrl = directPartyLogoEntry.logoUrl ?? customerLogoUrl;
        }

        const logoDirectory = effectiveTeamId ? await listCustomerLeadLogoDirectory(effectiveTeamId, { force: true }) : [];
        const entryByTypedId = new Map(
          logoDirectory.map((entry) => [`${entry.entityType}:${entry.id}`, entry] as const)
        );
        const entryByLabel = new Map<string, (typeof logoDirectory)[number]>();
        const entryByCompactLabel = new Map<string, (typeof logoDirectory)[number]>();
        logoDirectory.forEach((entry) => {
          [entry.label, entry.legalName].forEach((label) => {
            const normalized = normalizePartyLabel(label);
            const compact = compactPartyLabel(label);
            if (normalized && !entryByLabel.has(normalized)) entryByLabel.set(normalized, entry);
            if (compact && !entryByCompactLabel.has(compact)) entryByCompactLabel.set(compact, entry);
          });
        });

        const directEntry =
          (quote?.customer_id ? entryByTypedId.get(`customer:${quote.customer_id}`) : null) ??
          (metadataCustomerId && metadataCustomerType ? entryByTypedId.get(`${metadataCustomerType}:${metadataCustomerId}`) : null) ??
          null;

        if (directEntry) {
          customerName = directEntry.label || directEntry.legalName || customerName;
          customerLogoUrl = directEntry.logoUrl ?? customerLogoUrl;
        } else {
          const lookupName = (customerName ?? quote?.title ?? "").trim();
          if (lookupName) {
            const normalizedLookup = normalizePartyLabel(lookupName);
            const compactLookup = compactPartyLabel(lookupName);
            const matchedEntry =
              entryByLabel.get(normalizedLookup) ??
              entryByCompactLabel.get(compactLookup) ??
              // Тут стояв пошук ПІДРЯДКОМ — та сама міна, що вибухнула у швидкому
              // перегляді; чому це небезпечно, написано в lib/partyNameMatch.
              findParty(
                logoDirectory.map((entry) => ({
                  entry,
                  name: entry.label ?? "",
                  legalName: entry.legalName ?? null,
                })),
                lookupName
              )?.entry ??
              null;
            if (matchedEntry) {
              // СВІЖА НАЗВА ПЕРЕМАГАЄ ЗАМОРОЖЕНУ — як логотип рядком нижче й як у
              // двох гілках вище. Доти тут стояло `customerName ?? ...`, тобто
              // навпаки, і після перейменування ліда логотип оновлювався, а назва
              // лишалась старою (REQ-191).
              customerName = matchedEntry.label || matchedEntry.legalName || customerName;
              customerLogoUrl = matchedEntry.logoUrl ?? customerLogoUrl;
            }
          }
        }

        if (!customerLogoUrl) {
          customerLogoUrl =
            normalizeLogoUrl(typeof meta.customer_logo_url === "string" ? meta.customer_logo_url : null) ??
            normalizeLogoUrl(quote?.customer_logo_url ?? null);
        }

        // Яку саме позицію показує задача — вирішує designTaskQuoteItem:
        // помилка тут узгоджено бреше в чотирьох полях одразу.
        const item = isUuid(quoteId) ? await fetchDesignTaskQuoteItem(supabase, quoteId, meta) : null;

        let itemPreviewUrl: string | null = null;
        let itemZoomPreviewUrl: string | null = null;
        if (item?.catalog_model_id) {
          const [modelRows, specPresets] = await Promise.all([
            listCatalogModelsByIds([item.catalog_model_id as string]),
            fetchSpecPresetsByModelId([item.catalog_model_id as string]),
          ]);
          item.spec_preset = specPresets.get(item.catalog_model_id as string) ?? null;
          const modelRow = modelRows.get(item.catalog_model_id as string);
          itemPreviewUrl = modelRow?.thumb_url ?? modelRow?.image_url ?? null;
          itemZoomPreviewUrl = modelRow?.image_url ?? modelRow?.thumb_url ?? null;
        }
        // Keep product image independent from design visualizations.

        const rawStandaloneBriefFiles = Array.isArray(meta.standalone_brief_files)
          ? meta.standalone_brief_files
          : [];
        const parsedStandaloneBriefFiles = rawStandaloneBriefFiles
          .map((row: unknown) => {
            if (!row || typeof row !== "object") return null;
            const entry = row as Record<string, unknown>;
            const fileName = typeof entry.file_name === "string" && entry.file_name ? entry.file_name : null;
            const storageBucket = typeof entry.storage_bucket === "string" && entry.storage_bucket ? entry.storage_bucket : null;
            const storagePath = typeof entry.storage_path === "string" && entry.storage_path ? entry.storage_path : null;
            if (!fileName || !storageBucket || !storagePath) return null;
            return {
              id: typeof entry.id === "string" && entry.id ? entry.id : crypto.randomUUID(),
              file_name: fileName,
              file_size: entry.file_size == null ? null : Number(entry.file_size),
              mime_type: typeof entry.mime_type === "string" ? entry.mime_type : null,
              created_at: typeof entry.created_at === "string" ? entry.created_at : new Date().toISOString(),
              storage_bucket: storageBucket,
              storage_path: storagePath,
              uploaded_by: typeof entry.uploaded_by === "string" ? entry.uploaded_by : null,
            } satisfies AttachmentRow;
          })
          .filter(Boolean) as AttachmentRow[];

        const standaloneBriefFilesWithUrls = parsedStandaloneBriefFiles.map((file) => ({ ...file, signed_url: null }));

        const rawDesignFiles = Array.isArray(meta.design_output_files) ? meta.design_output_files : [];
        const designOutputFallbackType = rowDesignTaskType;
        const parsedDesignFiles: DesignOutputFile[] = parseStoredDesignOutputFiles(rawDesignFiles).map((file) => ({
          ...file,
          group_label: normalizeOutputGroupLabel(file.group_label),
          output_kind: parseDesignOutputKind(file.output_kind, designOutputFallbackType),
          signed_url: null,
        }));

        const designFilesWithUrls = parsedDesignFiles;

        const rawDesignLinks = Array.isArray(meta.design_output_links) ? meta.design_output_links : [];
        const parsedDesignLinks: DesignOutputLink[] = rawDesignLinks
          .map((row: unknown) => {
            if (!row || typeof row !== "object") return null;
            const entry = row as Record<string, unknown>;
            const url = typeof entry.url === "string" ? entry.url.trim() : "";
            if (!url) return null;
            return {
              id: typeof entry.id === "string" && entry.id ? entry.id : crypto.randomUUID(),
              label: (typeof entry.label === "string" && entry.label.trim()) || "Посилання",
              url,
              created_at: typeof entry.created_at === "string" ? entry.created_at : new Date().toISOString(),
              created_by: typeof entry.created_by === "string" ? entry.created_by : null,
              group_label: normalizeOutputGroupLabel(typeof entry.group_label === "string" ? entry.group_label : null),
              output_kind: parseDesignOutputKind(entry.output_kind, designOutputFallbackType),
              change_request_id:
                typeof entry.change_request_id === "string" && entry.change_request_id.trim()
                  ? entry.change_request_id.trim()
                  : null,
            } satisfies DesignOutputLink;
          })
          .filter(Boolean) as DesignOutputLink[];
        const parsedOutputGroups = Array.from(
          new Set([
            ...parseStringArray(meta.design_output_groups),
            ...parsedDesignFiles.map((file) => normalizeOutputGroupLabel(file.group_label)).filter((value): value is string => !!value),
            ...parsedDesignLinks.map((link) => normalizeOutputGroupLabel(link.group_label)).filter((value): value is string => !!value),
          ])
        );

        let designTaskNumber: string | null =
          typeof meta.design_task_number === "string" && meta.design_task_number.trim()
            ? (/^DZ-/i.test(meta.design_task_number.trim()) ? null : meta.design_task_number.trim())
            : null;
        if (!designTaskNumber && typeof row?.created_at === "string" && row.created_at) {
          try {
            designTaskNumber = await getDesignTaskOrdinalByCreatedAt(effectiveTeamId, row.created_at);
          } catch (numberError) {
            console.warn("Failed to derive design task number", numberError);
          }
        }

        const metaBriefVersions = parseBriefVersions(meta.design_brief_versions);
        const metaActiveBriefVersionId = toNonEmptyString(meta.design_brief_active_version_id);
        const activeBriefVersion =
          (metaActiveBriefVersionId
            ? metaBriefVersions.find((entry) => entry.id === metaActiveBriefVersionId)
            : null) ??
          metaBriefVersions[metaBriefVersions.length - 1] ??
          null;

        const nextTask = {
          id,
          quoteId,
          title: (row?.title as string) ?? null,
          status: rowStatus,
          designTaskType: rowDesignTaskType,
          creatorUserId: rowCreatorUserId,
          designTaskNumber,
          assigneeUserId: rowAssigneeUserId,
          assignedAt: rowAssignedAt,
          metadata: meta,
          methodsCount: (meta.methods_count as number | undefined) ?? ((item?.methods as unknown[] | null | undefined)?.length ?? 0),
          hasFiles:
            typeof meta.has_files === "boolean" ? meta.has_files : parsedStandaloneBriefFiles.length > 0,
          designDeadline: rowDesignDeadline,
          quoteNumber:
            (typeof meta.quote_number === "string" && meta.quote_number.trim() ? meta.quote_number.trim() : null) ??
            (quote?.number as string) ??
            null,
          customerId:
            (typeof meta.customer_id === "string" && meta.customer_id.trim() ? meta.customer_id.trim() : null) ??
            (quote?.customer_id as string | null | undefined) ??
            null,
          customerName,
          customerLogoUrl,
          quoteManagerUserId:
            (typeof meta.manager_user_id === "string" && meta.manager_user_id.trim()
              ? meta.manager_user_id
              : null) ??
            (typeof quote?.assigned_to === "string" && quote.assigned_to.trim() ? quote.assigned_to : null),
          designBrief:
            activeBriefVersion?.brief ??
            (typeof meta.design_brief === "string" && meta.design_brief.trim() ? meta.design_brief.trim() : null) ??
            quoteBriefFallback({ quoteTaskCount, quoteBrief: quote?.design_brief, quoteComment: quote?.comment }),
          createdAt: rowCreatedAt ?? (quote?.created_at as string | null),
        };
        const nextQuoteItem = item ?? null;
        const nextProductPreviewUrl = itemPreviewUrl;
        const nextProductZoomPreviewUrl = itemZoomPreviewUrl;
        const nextAttachments = [...standaloneBriefFilesWithUrls];
        const nextDesignOutputFiles = designFilesWithUrls;
        const nextDesignOutputLinks = parsedDesignLinks;
        const nextDesignOutputGroups = parsedOutputGroups;

        setTask(nextTask);
        setQuoteItem(nextQuoteItem);
        setProductPreviewUrl(nextProductPreviewUrl);
        setProductZoomPreviewUrl(nextProductZoomPreviewUrl);
        // Лише файли ТЗ: файли замовника має свій завантажувач, і load() їх не чіпає.
        setBriefAttachments(nextAttachments);
        setDesignOutputFiles(nextDesignOutputFiles);
        setDesignOutputLinks(nextDesignOutputLinks);
        setDesignOutputGroups(nextDesignOutputGroups);
        setSyncedTaskId(id);
        if (typeof window !== "undefined") {
          try {
            sessionStorage.setItem(
              `design-task-page-cache:${effectiveTeamId}:${id}`,
              JSON.stringify(
                buildDesignTaskPageCachePayload({
                  task: nextTask,
                  quoteItem: nextQuoteItem,
                  productPreviewUrl: nextProductPreviewUrl,
                  productZoomPreviewUrl: nextProductZoomPreviewUrl,
                  customerAttachmentsLoaded: false,
                  attachments: nextAttachments,
                  designOutputLinks: nextDesignOutputLinks,
                  designOutputGroups: nextDesignOutputGroups,
                })
              )
            );
          } catch {
            // ignore cache persistence failures
          }
        }
      } catch (e: unknown) {
        setError(getErrorMessage(e, "Не вдалося завантажити задачу"));
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, [effectiveTeamId, id]);

  useEffect(() => {
    let active = true;

    const loadDropboxClientPath = async () => {
      const metadataPath =
        typeof task?.metadata?.dropbox_client_path === "string" && task.metadata.dropbox_client_path.trim()
          ? task.metadata.dropbox_client_path.trim()
          : "";
      if (!task?.customerId) {
        if (active) setDropboxClientPath(metadataPath || null);
        return;
      }
      try {
        const { data, error } = await supabase
          .schema("tosho")
          .from("customers")
          .select("dropbox_client_path,dropbox_brand_shared_url")
          .eq("id", task.customerId)
          .maybeSingle();
        if (error) {
          const message = error.message ?? "";
          if (/column/i.test(message) && /dropbox_(client_path|brand_shared_url)/i.test(message)) {
            if (active) setDropboxClientPath(null);
            return;
          }
          throw error;
        }
        if (!active) return;
        const nextPath =
          data && typeof (data as { dropbox_client_path?: string | null }).dropbox_client_path === "string"
            ? (data as { dropbox_client_path: string }).dropbox_client_path.trim()
            : "";
        setDropboxClientPath(nextPath || metadataPath || null);
        const brandUrl = (data as { dropbox_brand_shared_url?: string | null } | null)?.dropbox_brand_shared_url;
        setDropboxBrandUrl(typeof brandUrl === "string" && brandUrl.trim() ? brandUrl.trim() : null);
      } catch (loadError) {
        console.warn("Failed to load Dropbox client path", loadError);
        if (active) setDropboxClientPath(metadataPath || null);
      }
    };

    void loadDropboxClientPath();

    return () => {
      active = false;
    };
  }, [task?.customerId, task?.metadata]);

  const loadCustomerAttachments = useCallback(async (options?: { force?: boolean }) => {
    if (!effectiveTeamId || !task || !isUuid(task.quoteId)) return;
    if (customerAttachmentsLoading) return;
    if (customerAttachmentsLoaded && !options?.force) return;

    const quoteId = task.quoteId;
    setCustomerAttachmentsLoading(true);
    setCustomerAttachmentsError(null);
    try {
      const { data, error } = await supabase
        .schema("tosho")
        .from("quote_attachments")
        .select("id,file_name,file_size,created_at,storage_bucket,storage_path,uploaded_by,audience")
        .eq("quote_id", quoteId);
      if (error) throw error;

      const attachmentRows = ((data as AttachmentRow[] | null) ?? []).map((file) => ({ ...file, signed_url: null }));
      const designOutputKeys = new Set(
        designOutputFiles.map((file) => `${file.storage_bucket}:${file.storage_path}`)
      );
      const customerOnlyAttachments = attachmentRows.filter(
        (file) => !designOutputKeys.has(`${file.storage_bucket}:${file.storage_path}`)
      );

      setCustomerAttachmentsState({ quoteId, rows: customerOnlyAttachments });

      if (typeof window !== "undefined" && id) {
        const cacheKey = `design-task-page-cache:${effectiveTeamId}:${id}`;
        try {
          const cachedRaw = sessionStorage.getItem(cacheKey);
          const cached = cachedRaw ? (JSON.parse(cachedRaw) as Partial<DesignTaskPageCachePayload>) : null;
          const nextCachedAttachments = [...briefAttachments, ...customerOnlyAttachments];
          sessionStorage.setItem(
            cacheKey,
            JSON.stringify({
              ...(cached ?? {}),
              ...buildDesignTaskPageCachePayload({
                task,
                quoteItem,
                productPreviewUrl,
                productZoomPreviewUrl,
                customerAttachmentsLoaded: true,
                attachments: nextCachedAttachments,
                designOutputLinks,
                designOutputGroups,
              }),
            } satisfies DesignTaskPageCachePayload)
          );
        } catch {
          // ignore cache persistence failures
        }
      }
    } catch (e: unknown) {
      setCustomerAttachmentsError(getErrorMessage(e, "Не вдалося завантажити файли замовника"));
    } finally {
      setCustomerAttachmentsLoading(false);
    }
  }, [
    briefAttachments,
    customerAttachmentsLoaded,
    customerAttachmentsLoading,
    designOutputFiles,
    designOutputGroups,
    designOutputLinks,
    effectiveTeamId,
    id,
    productPreviewUrl,
    productZoomPreviewUrl,
    quoteItem,
    task,
  ]);

  // Файли замовника підтягуються самі, щойно задачу звірено з базою, — і знову, коли
  // список знецінився: перепривʼязка до іншого прорахунку, перехід на іншу задачу.
  // Раніше ефект слухав лише quoteId, а той із кешу відомий одразу, тож після
  // скидання в load() повторного запиту не було (REQ-295). Поки файлів немає,
  // інтерфейс показує «Підтягуємо…» без кнопки, тому ефект мусить дочекатись і
  // чужого запиту в дорозі (loading), а після помилки — зупинитись: там є кнопка.
  useEffect(() => {
    if (
      task &&
      isUuid(task.quoteId) &&
      syncedTaskId === task.id &&
      !customerAttachmentsLoaded &&
      !customerAttachmentsLoading &&
      !customerAttachmentsError
    ) {
      void loadCustomerAttachments();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [task?.quoteId, syncedTaskId, customerAttachmentsLoaded, customerAttachmentsLoading, customerAttachmentsError]);

  /**
   * Раніше тут вантажилась історія для секції правої колонки. Секцію замінено
   * на обговорення (TaskThreadRail), яке має власний запит подій, тож замість
   * другого завантаження просто скидаємо кеш нитки — усі 8 місць виклику після
   * зміни статусу/дедлайну далі працюють, але тепер оновлюють саме те, що видно.
   */
  const loadHistory = useCallback(async () => {
    const quoteRef = task?.quoteId ? String(task.quoteId) : null;
    if (!quoteRef) return;
    await threadQueryClient.invalidateQueries({ queryKey: threadKeys.entries(threadKeyForQuote(quoteRef)) });
  }, [threadQueryClient, task?.quoteId]);

  useEffect(() => {
    if (!task?.id) return;
    void loadHistory();
// eslint-disable-next-line react-hooks/exhaustive-deps
  }, [task?.id, effectiveTeamId]);

  useEffect(() => {
    if (!task?.id) return;
    void loadTimerSummary(task.id);
// eslint-disable-next-line react-hooks/exhaustive-deps
  }, [task?.id, effectiveTeamId]);

  useEffect(() => {
    if (!task?.id || !effectiveTeamId) return;
    const handleTimerUpdated = (event: Event) => {
      const detail = (event as CustomEvent<{ teamId?: string | null; taskId?: string | null }>).detail;
      if (detail?.teamId && detail.teamId !== effectiveTeamId) return;
      if (detail?.taskId && detail.taskId !== task.id) return;
      void loadTimerSummary(task.id);
    };
    window.addEventListener(DESIGN_TASK_TIMER_UPDATED_EVENT, handleTimerUpdated);
    window.addEventListener("focus", handleTimerUpdated);
    return () => {
      window.removeEventListener(DESIGN_TASK_TIMER_UPDATED_EVENT, handleTimerUpdated);
      window.removeEventListener("focus", handleTimerUpdated);
    };
// eslint-disable-next-line react-hooks/exhaustive-deps
  }, [task?.id, effectiveTeamId]);

  const taskIdForMentions = task?.id ?? null;
  const taskQuoteIdForMentions = task?.quoteId ?? null;
  useEffect(() => {
    const loadQuoteMentions = async () => {
      if (!taskIdForMentions || !taskQuoteIdForMentions || !isUuid(taskQuoteIdForMentions)) {
        setQuoteMentionComments([]);
        setQuoteMentionsError(null);
        setQuoteMentionsLoading(false);
        return;
      }

      setQuoteMentionsLoading(true);
      setQuoteMentionsError(null);
      try {
        let rows: QuoteMentionComment[] = [];
          const { data, error: commentsError } = await supabase
            .schema("tosho")
            .from("quote_comments")
            .select("id,body,created_at,created_by")
            .eq("quote_id", taskQuoteIdForMentions)
            .order("created_at", { ascending: false })
            .limit(30);

        if (!commentsError) {
          rows =
            ((data as Array<{ id: string; body: string | null; created_at: string; created_by: string | null }> | null) ?? [])
              .map((row) => ({
                id: row.id,
                body: row.body ?? "",
                created_at: row.created_at,
                created_by: row.created_by ?? "",
              }));
        } else {
          const sessionData = await supabase.auth.getSession();
          const token = sessionData.data.session?.access_token;
          if (!token) throw commentsError;
          const response = await fetch("/.netlify/functions/quote-comments", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ mode: "list", quoteId: taskQuoteIdForMentions }),
          });
          if (!response.ok) throw commentsError;
          const payload = await parseJsonSafe<{ comments?: unknown[] }>(response);
          rows = (Array.isArray(payload?.comments) ? payload.comments : [])
            .map((row) => {
              if (!row || typeof row !== "object") return null;
              const data = row as Record<string, unknown>;
              if (typeof data.id !== "string" || typeof data.created_at !== "string") return null;
              return {
                id: data.id,
                body: typeof data.body === "string" ? data.body : "",
                created_at: data.created_at,
                created_by: typeof data.created_by === "string" ? data.created_by : "",
              } satisfies QuoteMentionComment;
            })
            .filter(Boolean) as QuoteMentionComment[];
        }

        setQuoteMentionComments(rows.filter((row) => row.body.includes("@")));
      } catch (e: unknown) {
        setQuoteMentionComments([]);
        setQuoteMentionsError(getErrorMessage(e, "Не вдалося завантажити згадки з прорахунку."));
      } finally {
        setQuoteMentionsLoading(false);
      }
    };
    void loadQuoteMentions();
  }, [taskIdForMentions, taskQuoteIdForMentions]);

  useEffect(() => {
    if (!task) return;
    if (briefDirty) return;
    setBriefDraft(activeBriefVersion?.brief ?? task.designBrief ?? "");
  }, [task, briefDirty, activeBriefVersion]);

  useEffect(() => {
    if (!briefDraftKey) return;
    if (draftRestoredKeyRef.current === briefDraftKey) return;
    draftRestoredKeyRef.current = briefDraftKey;

    const savedBrief = readDesignTaskDraft(briefDraftKey);
    if (savedBrief) {
      setBriefDraft(savedBrief);
      setBriefDirty(true);
      setBriefInlineEditing(true);
    }

    const savedChangeRequest = readDesignTaskDraft(changeRequestDraftKey);
    const savedAttachments = readDesignTaskAttachmentsDraft(changeRequestAttachmentsDraftKey);
    if (savedChangeRequest || savedAttachments.length > 0) {
      if (savedChangeRequest) setChangeRequestDraft(savedChangeRequest);
      if (savedAttachments.length > 0) setChangeRequestDraftAttachments(savedAttachments);
      setChangeRequestOpen(true);
    }

    const savedEdit = readDesignTaskEditDraft(changeRequestEditDraftKey);
    if (savedEdit && savedEdit.text) {
      setChangeRequestEditingId(savedEdit.requestId);
      setChangeRequestEditDraft(savedEdit.text);
    }
  }, [briefDraftKey, changeRequestDraftKey, changeRequestEditDraftKey, changeRequestAttachmentsDraftKey]);

  useEffect(() => {
    if (!briefDraftKey) return;
    if (briefDirty) writeDesignTaskDraft(briefDraftKey, briefDraft);
    else clearDesignTaskDraft(briefDraftKey);
  }, [briefDraft, briefDirty, briefDraftKey]);

  useEffect(() => {
    if (!changeRequestDraftKey) return;
    writeDesignTaskDraft(changeRequestDraftKey, changeRequestDraft);
  }, [changeRequestDraft, changeRequestDraftKey]);

  useEffect(() => {
    if (!changeRequestAttachmentsDraftKey) return;
    writeDesignTaskAttachmentsDraft(changeRequestAttachmentsDraftKey, changeRequestDraftAttachments);
  }, [changeRequestDraftAttachments, changeRequestAttachmentsDraftKey]);

  useEffect(() => {
    if (!changeRequestEditDraftKey) return;
    if (changeRequestEditingId && changeRequestEditDraft) {
      writeDesignTaskEditDraft(changeRequestEditDraftKey, {
        requestId: changeRequestEditingId,
        text: changeRequestEditDraft,
      });
    } else {
      writeDesignTaskEditDraft(changeRequestEditDraftKey, null);
    }
  }, [changeRequestEditDraft, changeRequestEditingId, changeRequestEditDraftKey]);

  useEffect(() => {
    resizeBriefTextarea(briefTextareaRef.current, BRIEF_INLINE_TEXTAREA_MAX_HEIGHT);
    resizeBriefTextarea(briefDialogTextareaRef.current, BRIEF_DIALOG_TEXTAREA_MAX_HEIGHT);
  }, [briefDraft, briefEditorOpen, briefInlineEditing]);

  useEffect(() => {
    if (!briefInlineEditing) return;
    const frameId = requestAnimationFrame(() => {
      const textarea = briefTextareaRef.current;
      if (!textarea) return;
      textarea.focus();
      // Place the caret at the END so continuing to type appends to existing
      // ТЗ text instead of prepending at position 0.
      const length = textarea.value.length;
      textarea.setSelectionRange(length, length);
    });
    return () => cancelAnimationFrame(frameId);
  }, [briefInlineEditing]);

  const handleBriefInlineBlur = useCallback(() => {
    if (briefDirty) return;
    requestAnimationFrame(() => {
      if (document.activeElement === briefTextareaRef.current) return;
      setBriefInlineEditing(false);
    });
  }, [briefDirty]);

  useEffect(() => {
    if (!briefEditorOpen) return;
    const frameId = requestAnimationFrame(() => {
      briefDialogTextareaRef.current?.focus();
      const length = briefDialogTextareaRef.current?.value.length ?? 0;
      briefDialogTextareaRef.current?.setSelectionRange(length, length);
      setBriefSelection({ start: length, end: length });
    });
    return () => cancelAnimationFrame(frameId);
  }, [briefEditorOpen]);

  const applyBriefFormatting = useCallback(
    (formatter: (params: {
      value: string;
      selectionStart: number;
      selectionEnd: number;
      selectedText: string;
    }) => { nextText: string; replaceStart?: number; replaceEnd?: number; selectionStart: number; selectionEnd: number }) => {
      const textarea = briefDialogTextareaRef.current;
      if (!textarea || briefSaving || designTaskLockedByOther) return;
      const formatted = formatBriefSelection(textarea, formatter);
      setBriefDraft(formatted.nextValue);
      setBriefDirty(true);
      requestAnimationFrame(() => {
        const target = briefDialogTextareaRef.current;
        if (!target) return;
        target.focus();
        target.setSelectionRange(formatted.selectionStart, formatted.selectionEnd);
        resizeBriefTextarea(target, BRIEF_DIALOG_TEXTAREA_MAX_HEIGHT);
      });
    },
    [briefSaving, designTaskLockedByOther]
  );

  const syncBriefSelection = useCallback(() => {
    const textarea = briefDialogTextareaRef.current;
    if (!textarea) return;
    setBriefSelection({
      start: textarea.selectionStart ?? 0,
      end: textarea.selectionEnd ?? 0,
    });
  }, []);

  const selectedBriefText = useMemo(() => {
    const start = Math.min(briefSelection.start, briefSelection.end);
    const end = Math.max(briefSelection.start, briefSelection.end);
    return briefDraft.slice(start, end);
  }, [briefDraft, briefSelection.end, briefSelection.start]);

  const briefSelectionStart = Math.min(briefSelection.start, briefSelection.end);
  const briefSelectionEnd = Math.max(briefSelection.start, briefSelection.end);
  const briefSelectionBeforeBold = briefDraft.slice(Math.max(0, briefSelectionStart - 2), briefSelectionStart);
  const briefSelectionAfterBold = briefDraft.slice(briefSelectionEnd, briefSelectionEnd + 2);
  const briefSelectionBeforeItalic = briefDraft.slice(Math.max(0, briefSelectionStart - 1), briefSelectionStart);
  const briefSelectionAfterItalic = briefDraft.slice(briefSelectionEnd, briefSelectionEnd + 1);

  const boldActive =
    (selectedBriefText.startsWith("**") && selectedBriefText.endsWith("**") && selectedBriefText.length > 4) ||
    (selectedBriefText.length > 0 && briefSelectionBeforeBold === "**" && briefSelectionAfterBold === "**");
  const italicActive =
    ((selectedBriefText.startsWith("*") && selectedBriefText.endsWith("*") && !boldActive && selectedBriefText.length > 2) ||
      (selectedBriefText.length > 0 && briefSelectionBeforeItalic === "*" && briefSelectionAfterItalic === "*")) &&
    !boldActive;
  const headingActive = /^##\s+.+$/m.test(selectedBriefText.trim());
  const bulletActive = selectedBriefText.trim().length > 0 && selectedBriefText.split("\n").every((line) => /^-\s+/.test(line));
  const orderedActive =
    selectedBriefText.trim().length > 0 && selectedBriefText.split("\n").every((line) => /^\d+\.\s+/.test(line));

  const insertMentionIntoComment = (memberId: string) => {
    const suggestion = mentionSuggestions.find((entry) => entry.id === memberId);
    if (!suggestion) return;
    setQuoteCommentDraft((prev) => `${prev.trimEnd()}${prev.trim() ? " " : ""}@${suggestion.alias} `);
    setMentionContext(null);
    setMentionActiveIndex(0);
    requestAnimationFrame(() => quoteCommentTextareaRef.current?.focus());
  };

  const measureMentionDropdown = () => {
    const textarea = quoteCommentTextareaRef.current;
    if (!textarea || typeof window === "undefined") return;

    const rect = textarea.getBoundingClientRect();
    const viewportPadding = 16;
    const gap = 8;
    const maxDropdownHeight = 224;
    const spaceBelow = window.innerHeight - rect.bottom - viewportPadding - gap;
    const spaceAbove = rect.top - viewportPadding - gap;
    const side =
      spaceBelow >= maxDropdownHeight || spaceBelow >= spaceAbove ? "bottom" : "top";
    const availableSpace = side === "bottom" ? spaceBelow : spaceAbove;

    setMentionDropdown({
      side,
      maxHeight: Math.max(96, Math.min(maxDropdownHeight, Math.floor(Math.max(availableSpace, 96)))),
    });
  };

  const resolveMentionContext = (text: string, cursor: number): MentionContext | null => {
    if (!text || cursor <= 0) return null;

    const start = text.lastIndexOf("@", Math.max(0, cursor - 1));
    if (start < 0) return null;

    const prevChar = start > 0 ? text[start - 1] : "";
    if (start > 0 && !/[\s(]/u.test(prevChar)) return null;

    const query = text.slice(start + 1, cursor);
    if (query.includes("@")) return null;
    if ([...query].some((char) => isMentionTerminator(char))) return null;

    let end = cursor;
    while (end < text.length && !isMentionTerminator(text[end])) {
      end += 1;
    }

    return { start, end, query };
  };

  const syncMentionContext = (text: string, cursor: number) => {
    const nextContext = resolveMentionContext(text, cursor);
    setMentionContext(nextContext);
    if (nextContext) {
      measureMentionDropdown();
    }
    setMentionActiveIndex(0);
  };

  const applyMentionSuggestion = (suggestion: MentionSuggestion) => {
    if (!mentionContext) return;

    const before = quoteCommentDraft.slice(0, mentionContext.start);
    const after = quoteCommentDraft.slice(mentionContext.end);
    const mentionToken = `@${suggestion.alias}`;
    const needsSpaceAfter = after.length > 0 && !/^[\s,;:!?()[\]{}<>]/u.test(after);
    const insertText = `${mentionToken}${needsSpaceAfter ? " " : ""}`;
    const nextValue = `${before}${insertText}${after}`;
    const caretPosition = before.length + insertText.length;

    setQuoteCommentDraft(nextValue);
    setMentionContext(null);
    setMentionActiveIndex(0);

    requestAnimationFrame(() => {
      const input = quoteCommentTextareaRef.current;
      if (!input) return;
      input.focus();
      input.setSelectionRange(caretPosition, caretPosition);
    });
  };

  const handleQuoteCommentKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (!mentionContext) return;

    if (event.key === "Escape") {
      event.preventDefault();
      setMentionContext(null);
      setMentionActiveIndex(0);
      return;
    }

    if (filteredMentionSuggestions.length === 0) return;

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setMentionActiveIndex((prev) => (prev + 1) % filteredMentionSuggestions.length);
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      setMentionActiveIndex((prev) =>
        prev === 0 ? filteredMentionSuggestions.length - 1 : prev - 1
      );
      return;
    }

    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      const selected =
        filteredMentionSuggestions[Math.max(0, mentionActiveIndex)] ?? filteredMentionSuggestions[0];
      if (selected) {
        applyMentionSuggestion(selected);
      }
    }
  };

  useEffect(() => {
    if (!mentionContext) return;
    const handleViewportChange = () => measureMentionDropdown();
    window.addEventListener("resize", handleViewportChange);
    window.addEventListener("scroll", handleViewportChange, true);
    return () => {
      window.removeEventListener("resize", handleViewportChange);
      window.removeEventListener("scroll", handleViewportChange, true);
    };
  }, [mentionContext]);

  const handleSubmitQuoteComment = async () => {
    if (!task?.id) return;
    const body = quoteCommentDraft.trim();
    if (!body) {
      toast.error("Введіть коментар.");
      return;
    }
    setQuoteCommentSaving(true);
    try {
      const mentionKeys = extractMentionKeys(body);
      const mentionedUserIds = Array.from(
        new Set(
          mentionKeys
            .map((key) => mentionLookup.get(key))
            .filter((set): set is Set<string> => !!set && set.size === 1)
            .flatMap((set) => Array.from(set))
            .filter((memberId) => memberId !== userId)
        )
      );

      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (isUuid(task.quoteId)) {
        if (!token) throw new Error("Не вдалося визначити сесію користувача.");

        const response = await fetch("/.netlify/functions/quote-comments", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            mode: "add",
            quoteId: task.quoteId,
            body,
            mentionedUserIds,
          }),
        });
        const payload = await parseJsonSafe<{ error?: string; comment?: QuoteMentionComment; mentionError?: string }>(response);
        if (!response.ok) {
          throw new Error(payload?.error || `HTTP ${response.status}`);
        }

        const savedComment = payload?.comment;
        if (savedComment && body.includes("@")) {
          setQuoteMentionComments((prev) => [savedComment, ...prev].slice(0, 30));
        } else {
          void (async () => {
            if (task?.id) await loadHistory();
          })();
        }
        if (payload?.mentionError) {
          toast.error(payload.mentionError);
        }
      } else {
        await logDesignTaskActivity({
          teamId: effectiveTeamId,
          designTaskId: task.id,
          quoteId: null,
          userId,
          action: "comment",
          title: body.length > 80 ? `${body.slice(0, 77)}...` : body,
          href: `/design/${task.id}`,
          metadata: {
            source: "design_task_comment",
            comment_body: body,
            mentioned_user_ids: mentionedUserIds,
          },
        });
        if (mentionedUserIds.length > 0) {
          const actorLabel = userId ? getMemberLabel(userId) : "System";
          await notifyUsers({
            userIds: mentionedUserIds,
            title: `${actorLabel} згадав(ла) вас у дизайн-задачі ${getTaskDisplayNumber(task)}`,
            body: body.length > 160 ? `${body.slice(0, 157)}...` : body,
            href: `/design/${task.id}`,
            type: "info",
          });
        }
        await loadHistory();
      }
      setQuoteCommentDraft("");
      toast.success(
        mentionedUserIds.length > 0 ? "Коментар і згадки надіслано" : "Коментар збережено"
      );
    } catch (e: unknown) {
      toast.error(getErrorMessage(e, "Не вдалося зберегти коментар"));
    } finally {
      setQuoteCommentSaving(false);
    }
  };

  useEffect(() => {
    if (!timerSummary.activeStartedAt) return;
    const interval = window.setInterval(() => {
      setTimerNowMs(serverNow());
    }, 1000);
    return () => window.clearInterval(interval);
  }, [timerSummary.activeStartedAt]);

  useEffect(() => {
    if (!headerDeadlinePopoverOpen) return;
    setDeadlineDraftDate(toLocalDate(task?.designDeadline));
    const match = (task?.designDeadline ?? null)?.match(/t(\d{2}):(\d{2})/i);
    if (!match) {
      setDeadlineTime("12:00");
      return;
    }
    const parsed = `${match[1]}:${match[2]}`;
    setDeadlineTime(isValidDeadlineTime(parsed) ? parsed : "12:00");
  }, [headerDeadlinePopoverOpen, task?.designDeadline]);

  /** Форма правки відкрита, а контекст навколо неї ще не розгорнули руками. */
  const changeRequestContextCollapsed = changeRequestOpen && !changeRequestContextExpanded;
  /** ТЗ згортаємо лише поки його не редагують — інакше сховали б власний набір. */
  const briefCollapsedForComposer = changeRequestContextCollapsed && !briefInlineEditing && !briefDirty;

  /** Єдиний вхід у режим правки — усі кнопки «Правка» ведуть сюди. */
  const openChangeRequestComposer = useCallback(() => {
    setChangeRequestOpen(true);
    setChangeRequestContextExpanded(false);
    setChangeRequestFocusTick((tick) => tick + 1);
  }, []);

  const changeRequestGuard = useChangeRequestGuard(
    useCallback(() => {
      setActiveDesignTab("brief");
      openChangeRequestComposer();
    }, [openChangeRequestComposer])
  );

  /**
   * Гейт дедлайну відкриває пікер — і сам довозить до нього.
   *
   * Пікер живе в шапці, а всі три гейти спрацьовують унизу сторінки: біля форми
   * правки або біля «Записати документ». Без прокрутки виходило те саме, на що
   * скаржаться в самій формі — тост є, а панель відкрилась за межами екрана.
   */
  const openDeadlinePickerForGate = useCallback(() => {
    setHeaderDeadlinePopoverOpen(true);
    window.requestAnimationFrame(() => {
      deadlineTriggerRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  }, []);

  useEffect(() => {
    if (!changeRequestFocusTick) return;
    // Кадр очікування: форма щойно змонтувалась цим же рендером, і скролити до
    // вузла, якого ще немає в лейауті, нема куди.
    const frame = window.requestAnimationFrame(() => {
      changeRequestComposerRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      changeRequestTextareaRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [changeRequestFocusTick]);

  const deadlineLabel = useMemo(() => {
    if (!task?.designDeadline) return { label: "Без дедлайну", className: "text-muted-foreground" };
    const d = new Date(task.designDeadline);
    if (Number.isNaN(d.getTime())) return { label: "Без дедлайну", className: "text-muted-foreground" };
    const today = new Date();
    const startOfDeadline = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const diff = Math.round((startOfDeadline.getTime() - startOfToday.getTime()) / (1000 * 60 * 60 * 24));
    const hasTime = /t\d{2}:\d{2}/i.test(task.designDeadline ?? "");
    const timeSuffix = hasTime
      ? ` ${d.toLocaleTimeString("uk-UA", { hour: "2-digit", minute: "2-digit" })}`
      : "";
    if (diff < 0) return { label: `Прострочено ${Math.abs(diff)} дн.${timeSuffix}`, className: "text-danger-foreground" };
    if (diff === 0) return { label: `Сьогодні${timeSuffix}`, className: "text-warning-foreground" };
    if (diff === 1) return { label: `Завтра${timeSuffix}`, className: "text-warning-foreground" };
    return {
      label: `${d.toLocaleDateString("uk-UA", { day: "numeric", month: "short" })}${timeSuffix}`,
      className: "text-muted-foreground",
    };
  }, [task?.designDeadline]);
  const estimateLabel = useMemo(() => {
    const minutes = getTaskEstimateMinutes(task);
    return formatEstimateMinutes(minutes);
// eslint-disable-next-line react-hooks/exhaustive-deps
  }, [task?.metadata]);
  const isTimerRunning = !!timerSummary.activeSessionId && !!timerSummary.activeStartedAt;
  // Свій таймер і «чийсь таймер» — різні речі, і плутати їх не можна: задачу
  // ведуть двоє, а сесія в кожного власна.
  const isOwnTimerRunning = !!userId && timerSummary.activeSessions.some((session) => session.userId === userId);
  const foreignTimerUserId =
    timerSummary.activeSessions.find((session) => session.userId !== userId)?.userId ?? null;
  const foreignTimerLabel = foreignTimerUserId ? getMemberLabel(foreignTimerUserId) : null;
  const timerElapsedSeconds = getTimerElapsedSeconds(timerSummary, timerNowMs);
  const isTimerPaused = !isTimerRunning && timerElapsedSeconds > 0;
  const timerElapsedLabel = formatElapsedSeconds(timerElapsedSeconds);
  const canStartTimer =
    !!task &&
    !!userId &&
    // Старт таймера дозволений і з «стартових» статусів — він сам переведе у «В роботі».
    (task.status === "in_progress" || task.status === "new" || task.status === "changes") &&
    // Заважає тільки ВЛАСНИЙ активний таймер. Раніше тут стояло «жоден таймер
    // не йде», і забутий таймер колеги замикав задачу для другої людини: свій
    // запустити не можна, чужий зупинити не можна. У базі паралельні сесії
    // двох людей дозволені навмисно — інтерфейс просто про це не знав.
    !isOwnTimerRunning &&
    !!task.assigneeUserId &&
    (task.assigneeUserId === userId || isCollaboratorOnTask || canManageAssignments);
  // Per-change-request timer: same gate as the general timer, minus the !isTimerRunning
  // condition — starting a правка timer pauses any active session first.
  const canUseChangeRequestTimer =
    !!task &&
    !!userId &&
    task.status === "in_progress" &&
    !!task.assigneeUserId &&
    (task.assigneeUserId === userId || isCollaboratorOnTask || canManageAssignments);
  // Пауза зупиняє СВІЙ таймер (так задумано: чужий рахунок часу не чіпаємо).
  // Тож і кнопка має з'являтись тільки тоді, коли є що зупиняти. Доти вона
  // світилась і для чужої сесії, натискалась — і мовчки не робила нічого.
  const canPauseTimer =
    !!task &&
    isOwnTimerRunning &&
    !!userId &&
    !!task.assigneeUserId &&
    (task.assigneeUserId === userId || isCollaboratorOnTask || canManageAssignments);
  const pauseTimerBlockedReason = !task
    ? "Задача не завантажена"
    : !userId
      ? "Потрібна авторизація"
      : !isOwnTimerRunning
        ? foreignTimerLabel
          ? `Це таймер ${foreignTimerLabel}. Зупинити його можна зміною статусу задачі — свій таймер запускай кнопкою «Старт»`
          : "Таймер не запущено"
        : !task.assigneeUserId
          ? "Виконавець не вказаний"
          : task.assigneeUserId !== userId && !isCollaboratorOnTask && !canManageAssignments
            ? "Ставити на паузу може виконавець або співвиконавець задачі"
            : null;

  const methods = useMemo(() => {
    const raw = quoteItem?.methods;
    if (!raw || !Array.isArray(raw)) return [];
    return raw as {
      method_id?: string;
      print_position_id?: string;
      // Місце, вписане руками у вікні прорахунку (REQ-182#p24): рядка
      // довідника може не бути, а сказане місце є.
      print_position_label?: string | null;
      print_width_mm?: number | null;
      print_height_mm?: number | null;
    }[];
  }, [quoteItem?.methods]);

  useEffect(() => {
    const loadMethodAndPositionLabels = async () => {
      const methodIds = Array.from(
        new Set(
          methods
            .map((method) => method.method_id)
            .filter((value): value is string => !!value && isUuid(value))
        )
      );
      const positionIds = Array.from(
        new Set(
          methods
            .map((method) => method.print_position_id)
            .filter((value): value is string => !!value && isUuid(value))
        )
      );

      if (methodIds.length === 0 && positionIds.length === 0) {
        setMethodLabelById({});
        setPositionLabelById({});
        return;
      }

      try {
        if (methodIds.length > 0) {
          let methodsQuery;
          if (effectiveTeamId) {
            methodsQuery = await supabase
              .schema("tosho")
              .from("catalog_methods")
              .select("id,name")
              .eq("team_id", effectiveTeamId)
              .in("id", methodIds)
              .order("name", { ascending: true });
            if (
              methodsQuery.error &&
              /column/i.test(methodsQuery.error.message ?? "") &&
              /team_id/i.test(methodsQuery.error.message ?? "")
            ) {
              methodsQuery = await supabase
                .schema("tosho")
                .from("catalog_methods")
                .select("id,name")
                .in("id", methodIds)
                .order("name", { ascending: true });
            }
          } else {
            methodsQuery = await supabase
              .schema("tosho")
              .from("catalog_methods")
              .select("id,name")
              .in("id", methodIds)
              .order("name", { ascending: true });
          }

          if (!methodsQuery.error) {
            const labelMap: Record<string, string> = {};
            ((methodsQuery.data as Array<{ id: string; name: string | null }> | null) ?? []).forEach((row) => {
              if (row.id) labelMap[row.id] = row.name ?? row.id;
            });
            setMethodLabelById(labelMap);
          }
        } else {
          setMethodLabelById({});
        }

        if (positionIds.length > 0) {
          const { data: positionsData, error: positionsError } = await supabase
            .schema("tosho")
            .from("catalog_print_positions")
            .select("id,label")
            .in("id", positionIds)
            .order("label", { ascending: true });
          if (!positionsError) {
            const labelMap: Record<string, string> = {};
            ((positionsData as Array<{ id: string; label: string | null }> | null) ?? []).forEach((row) => {
              if (row.id) labelMap[row.id] = row.label ?? row.id;
            });
            setPositionLabelById(labelMap);
          }
        } else {
          setPositionLabelById({});
        }
      } catch {
        // Keep UI working even if dictionary lookup fails.
      }
    };

    void loadMethodAndPositionLabels();
  }, [effectiveTeamId, methods]);

  const allowedStatusTransitions = useMemo(
    () =>
      task
        ? allStatuses.filter((nextStatus) =>
            canChangeDesignStatus({
              currentStatus: task.status,
              nextStatus,
              canManageAssignments: canManageDesignStatuses,
              isAssignedToCurrentUser: isAssignedToMe,
              designerCount: designerReadiness.designerIds.length,
            })
          )
        : [],
    [canManageDesignStatuses, designerReadiness.designerIds.length, isAssignedToMe, task]
  );
  function getTaskEstimateMinutes(sourceTask: DesignTask | null) {
    return getDesignTaskEstimateMinutes(sourceTask);
  }

  const designerWorkloadById = useMemo(() => {
    const map = new Map<
      string,
      ReturnType<typeof calculateDesignWorkload>
    >();
    designerMembers.forEach((member) => {
      const tasks = designQueueTasks.filter((queueTask) => queueTask.assigneeUserId === member.id);
      map.set(member.id, calculateDesignWorkload(tasks));
    });
    return map;
  }, [designQueueTasks, designerMembers]);

  const designerStatusScale = useMemo(
    () => designerMembers.reduce((max, member) => Math.max(max, designerWorkloadById.get(member.id)?.activeTaskCount ?? 0), 0),
    [designerMembers, designerWorkloadById]
  );

  const sortedDesignerMembers = useMemo(
    () =>
      [...designerMembers].sort((a, b) => {
        const aWorkload = designerWorkloadById.get(a.id);
        const bWorkload = designerWorkloadById.get(b.id);
        if (aWorkload && bWorkload && aWorkload.score !== bWorkload.score) {
          return aWorkload.score - bWorkload.score;
        }
        if (aWorkload && !bWorkload) return -1;
        if (!aWorkload && bWorkload) return 1;
        return a.label.localeCompare(b.label, "uk", { sensitivity: "base" });
      }),
    [designerMembers, designerWorkloadById]
  );

  const requestEstimateDialog = (
    pending: { mode: "assign"; nextAssigneeUserId: string | null } | { mode: "assign_self"; alsoStart: boolean } | { mode: "status"; nextStatus: DesignStatus }
  ) => {
    setEstimatePendingAction(pending);
    setEstimateInput("2");
    setEstimateUnit("hours");
    setEstimateError(null);
    setEstimateDialogOpen(true);
  };

  const quantityLabel = useMemo(
    () => formatQuantityWithUnit(quoteItem?.qty ?? null, quoteItem?.unit ?? null),
    [quoteItem?.qty, quoteItem?.unit]
  );

  const formatDate = (value: string | null | undefined, withTime = false) => {
    if (!value) return "Не вказано";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "Не вказано";
    return withTime
      ? date.toLocaleString("uk-UA", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
      : date.toLocaleDateString("uk-UA", { day: "numeric", month: "short", year: "numeric" });
  };


  const formatDeadlineDateTime = (value: string | null | undefined) => {
    if (!value) return "Без дедлайну";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "Без дедлайну";
    const hasTime = /t\d{2}:\d{2}/i.test(value);
    return hasTime
      ? date.toLocaleString("uk-UA", {
          day: "numeric",
          month: "short",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        })
      : date.toLocaleDateString("uk-UA", { day: "numeric", month: "short", year: "numeric" });
  };







  const standaloneComments = useMemo<DesignTaskComment[]>(
    () =>
      historyRows
        .map((row) => {
          const metadata = parseActivityMetadata(row.metadata);
          const source = typeof metadata.source === "string" ? metadata.source : "";
          if (source !== "design_task_comment") return null;
          const body =
            typeof metadata.comment_body === "string" && metadata.comment_body.trim()
              ? metadata.comment_body
              : row.title?.trim() || "";
          return {
            id: row.id,
            body,
            created_at: row.created_at,
            created_by: row.user_id ?? "",
          } satisfies DesignTaskComment;
        })
        .filter(Boolean) as DesignTaskComment[],
    [historyRows]
  );

  const getStorageFileKey = useCallback((
    file: Pick<StorageBackedFile, "storage_bucket" | "storage_path">,
    variant: AttachmentPreviewVariant = "original"
  ) => {
    if (!file.storage_bucket || !file.storage_path) return null;
    return `${file.storage_bucket}:${getAttachmentVariantPath(file.storage_path, variant)}`;
  }, []);

  const ensureFileAccessUrl = useCallback(async (
    file: StorageBackedFile,
    options?: { forceRefresh?: boolean; variant?: AttachmentPreviewVariant }
  ) => {
    const variant = options?.variant ?? "original";
    const key = getStorageFileKey(file, variant);
    if (!key || !file.storage_bucket || !file.storage_path) return null;
    const existingUrl = fileAccessUrlByKey[key];
    if (!options?.forceRefresh && existingUrl) return existingUrl;

    const signedUrl =
      variant !== "original" && isServerPreviewableStoragePath(file.storage_path)
        ? await waitForSignedAttachmentUrl(file.storage_bucket, file.storage_path, variant, {
            attempts: 8,
            delayMs: 1500,
            ttlSeconds: 60 * 60 * 24 * 7,
            queueServerPreview: true,
          })
        : await getSignedAttachmentUrl(file.storage_bucket, file.storage_path, variant, 60 * 60 * 24 * 7);
    if (isUsableStorageUrl(signedUrl)) {
      if (typeof signedUrl !== "string") return null;
      const resolvedUrl = signedUrl;
      if (existingUrl?.startsWith("blob:")) {
        URL.revokeObjectURL(existingUrl);
        objectUrlRegistryRef.current.delete(existingUrl);
      }
      setFileAccessUrlByKey((prev) => ({ ...prev, [key]: resolvedUrl }));
      return resolvedUrl;
    }

    if (variant !== "original") return null;

    const { data: blobData, error: downloadError } = await supabase.storage
      .from(file.storage_bucket)
      .download(file.storage_path);
    if (downloadError || !blobData) return null;

    const objectUrl = URL.createObjectURL(blobData);
    if (existingUrl?.startsWith("blob:")) {
      URL.revokeObjectURL(existingUrl);
      objectUrlRegistryRef.current.delete(existingUrl);
    }
    objectUrlRegistryRef.current.add(objectUrl);
    setFileAccessUrlByKey((prev) => ({ ...prev, [key]: objectUrl }));
    return objectUrl;
  }, [fileAccessUrlByKey, getStorageFileKey]);

  const triggerBrowserDownload = useCallback((url: string, filename?: string | null) => {
    const link = document.createElement("a");
    link.href = url;
    const normalizedFilename = filename?.trim();
    if (normalizedFilename) link.download = normalizedFilename;
    link.rel = "noopener";
    link.style.display = "none";
    document.body.appendChild(link);
    link.click();
    link.remove();
  }, []);

  const downloadFileToDevice = useCallback(async (url: string, filename?: string | null) => {
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      let blob = await response.blob();
      let outputFilename = (filename && filename.trim()) || "file";
      // WebP → JPEG (or PNG when alpha is present). Telegram on Windows treats
      // WebP bytes as a sticker no matter what the filename says, so we must
      // actually re-encode. JPEG keeps the file ~1.5–2× source size; PNG is
      // only used when the source has transparency. See src/lib/imageConversion.ts.
      if (isWebpBlob(blob)) {
        try {
          const converted = await convertWebpBlobForSharing(blob);
          blob = converted.blob;
          outputFilename = swapFilenameExtension(outputFilename, converted.extension);
        } catch (conversionError) {
          console.warn("Failed to convert WebP attachment for sharing, falling back to raw bytes", conversionError);
        }
      }
      const blobUrl = URL.createObjectURL(blob);
      triggerBrowserDownload(blobUrl, outputFilename);
      URL.revokeObjectURL(blobUrl);
    } catch (error) {
      toast.error("Не вдалося завантажити файл", {
        description: getErrorMessage(error, "Спробуйте ще раз."),
      });
    }
  }, [triggerBrowserDownload]);

  const getPreviewOpenVariant = useCallback((fileName?: string | null): AttachmentPreviewVariant => {
    const extension = getFileExtension(fileName);
    const previewable =
      canPreviewImage(extension) || canPreviewTiff(extension) || canPreviewPdf(extension);
    return previewable ? "preview" : "original";
  }, []);

  const openStorageFileInNewTab = useCallback(async (file: StorageBackedFile) => {
    const url = await ensureFileAccessUrl(file, { variant: getPreviewOpenVariant(file.file_name) });
    if (!url) {
      toast.error("Не вдалося відкрити файл");
      return;
    }
    window.open(url, "_blank", "noopener,noreferrer");
  }, [ensureFileAccessUrl, getPreviewOpenVariant]);

  const downloadStorageBackedFile = useCallback(async (file: StorageBackedFile) => {
    if (!file.storage_bucket || !file.storage_path) {
      toast.error("Не вдалося завантажити файл");
      return;
    }
    const downloadKey = getStorageFileKey(file);
    if (downloadKey && downloadPreparingKey === downloadKey) return;

    const filename = getAttachmentDownloadFileName(file.file_name, file.storage_path, file.mime_type);
    // WebP files always go through the fetch+convert path (downloadFileToDevice)
    // so we can re-encode as real PNG bytes. The direct signed-URL path would
    // hand the user untouched WebP bytes, which Telegram on Windows treats as
    // a sticker.
    const requiresPngConversion = isWebpStoragePath(file.storage_path);
    if (downloadKey) setDownloadPreparingKey(downloadKey);
    try {
      if (!requiresPngConversion) {
        const downloadUrl = await getSignedAttachmentDownloadUrl(
          file.storage_bucket,
          file.storage_path,
          filename,
          60 * 60 * 24 * 7
        );
        if (downloadUrl) {
          triggerBrowserDownload(downloadUrl, filename);
          return;
        }
      }

      const url = await ensureFileAccessUrl(file);
      if (!url) throw new Error("Не вдалося отримати посилання на файл.");
      await downloadFileToDevice(url, filename);
    } catch (error) {
      toast.error("Не вдалося завантажити файл", {
        description: getErrorMessage(error, "Спробуйте ще раз."),
      });
    } finally {
      if (downloadKey) {
        setDownloadPreparingKey((current) => (current === downloadKey ? null : current));
      }
    }
  }, [
    downloadFileToDevice,
    downloadPreparingKey,
    ensureFileAccessUrl,
    getStorageFileKey,
    triggerBrowserDownload,
  ]);

  const openStorageFilePreview = useCallback(async (
    file: StorageBackedFile & { file_name?: string | null },
    options?: { onMissingCleanup?: () => void }
  ) => {
    const extension = getFileExtension(file.file_name);
    const kind: FilePreviewState["kind"] | null =
      canPreviewImage(extension) || canPreviewTiff(extension)
        ? "image"
        : canPreviewPdf(extension)
          ? "pdf"
          : canPreviewVideo(extension)
            ? "video"
            : null;
    if (!kind) {
      await openStorageFileInNewTab(file);
      return;
    }
    if (!file.storage_bucket || !file.storage_path) {
      toast.error("Не вдалося відкрити превʼю файлу");
      return;
    }
    const previewKey = getStorageFileKey(file, "preview");
    if (previewKey) setPreviewPreparingKey(previewKey);
    try {
      const probe = await supabase.storage
        .from(file.storage_bucket)
        .createSignedUrl(file.storage_path, 60);
      if (probe.error || !probe.data?.signedUrl) {
        toast.error("Файл відсутній у сховищі", {
          description: "Ймовірно, його видалили. Прибрати запис зі списку?",
          action: options?.onMissingCleanup
            ? { label: "Прибрати запис", onClick: () => options.onMissingCleanup?.() }
            : undefined,
        });
        return;
      }
      const url = await ensureFileAccessUrl(file, {
        variant: kind === "video" ? "original" : "preview",
      });
      if (!url) {
        // Прев'ю немає (TIFF, який сервер не розібрав, або PDF без мініатюри),
        // а сам браузер такий файл не покаже — тоді віддаємо оригінал. Раніше
        // тут був лише тост після ~20 с тиші: людина вирішувала, що клік не
        // спрацював, і файла так і не отримувала.
        toast.message("Переглянути в CRM не вийшло — завантажую файл");
        await downloadStorageBackedFile(file);
        return;
      }
      setFilePreview({
        name: getAttachmentDisplayFileName(file.file_name, file.storage_path, file.mime_type),
        url,
        kind,
        mimeType: file.mime_type ?? null,
        storageBucket: file.storage_bucket ?? null,
        storagePath: file.storage_path ?? null,
      });
    } finally {
      if (previewKey) {
        setPreviewPreparingKey((current) => (current === previewKey ? null : current));
      }
    }
  }, [downloadStorageBackedFile, ensureFileAccessUrl, openStorageFileInNewTab, getStorageFileKey]);

  useEffect(() => {
    const objectUrls = objectUrlRegistryRef.current;
    return () => {
      objectUrls.forEach((url) => URL.revokeObjectURL(url));
      objectUrls.clear();
    };
  }, []);

  useEffect(() => {
    if (!filePreview || typeof document === "undefined") return;
    const scrollY = window.scrollY;
    const previousOverflow = document.body.style.overflow;
    const previousPosition = document.body.style.position;
    const previousTop = document.body.style.top;
    const previousWidth = document.body.style.width;
    document.body.style.overflow = "hidden";
    document.body.style.position = "fixed";
    document.body.style.top = `-${scrollY}px`;
    document.body.style.width = "100%";
    return () => {
      document.body.style.overflow = previousOverflow;
      document.body.style.position = previousPosition;
      document.body.style.top = previousTop;
      document.body.style.width = previousWidth;
      window.scrollTo(0, scrollY);
    };
  }, [filePreview]);

  const persistDesignOutputs = async (
    nextFiles: DesignOutputFile[],
    nextLinks: DesignOutputLink[],
    options?: {
      nextGroups?: string[];
      metadataPatch?: Record<string, unknown>;
    }
  ) => {
    if (!task || !effectiveTeamId) return;
    if (!ensureCanEdit()) return;
    const filesForMeta = serializeStoredDesignOutputFiles(
      nextFiles.map((file) => ({
        ...file,
        group_label: normalizeOutputGroupLabel(file.group_label),
        output_kind: file.output_kind ?? null,
      }))
    );
    const linksForMeta = nextLinks.map((link) => ({
      id: link.id,
      label: link.label,
      url: link.url,
      created_at: link.created_at,
      created_by: link.created_by,
      group_label: normalizeOutputGroupLabel(link.group_label),
      output_kind: link.output_kind ?? null,
      change_request_id: link.change_request_id ?? null,
    }));
    const nextGroups = Array.from(
      new Set(
        (options?.nextGroups ?? designOutputGroups)
          .map((entry) => normalizeOutputGroupLabel(entry))
          .filter((entry): entry is string => !!entry)
      )
    );

    const nextMetadata: Record<string, unknown> = {
      ...(task.metadata ?? {}),
      design_output_files: filesForMeta,
      design_output_links: linksForMeta,
      design_output_groups: nextGroups,
      ...(options?.metadataPatch ?? {}),
    };

    setOutputSaving(true);
    try {
      const { error: updateError } = await supabase
        .from("activity_log")
        .update({ metadata: nextMetadata as Json })
        .eq("id", task.id)
        .eq("team_id", effectiveTeamId);
      if (updateError) throw updateError;
      setTask((prev) => (prev ? { ...prev, metadata: nextMetadata } : prev));
      setDesignOutputGroups(nextGroups);
    } finally {
      setOutputSaving(false);
    }
  };

  // Set/clear the change-request backlink on an output (file or link).
  const linkDesignOutputToChangeRequest = async (
    target: { id: string; kind: "file" | "link" },
    changeRequestId: string | null
  ) => {
    if (!task || !effectiveTeamId) return;
    if (!ensureCanEdit()) return;
    try {
      if (target.kind === "file") {
        const nextFiles = designOutputFiles.map((entry) =>
          entry.id === target.id ? { ...entry, change_request_id: changeRequestId } : entry
        );
        await persistDesignOutputs(nextFiles, designOutputLinks);
        setDesignOutputFiles(nextFiles);
      } else {
        const nextLinks = designOutputLinks.map((entry) =>
          entry.id === target.id ? { ...entry, change_request_id: changeRequestId } : entry
        );
        await persistDesignOutputs(designOutputFiles, nextLinks);
        setDesignOutputLinks(nextLinks);
      }
      toast.success(changeRequestId ? "Привʼязано до правки" : "Привʼязку прибрано");
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, "Не вдалося оновити привʼязку"));
    }
  };

  const syncDesignFileToQuoteVisualizations = async (file: DesignOutputFile) => {
    if (!task || !effectiveTeamId || !isUuid(task.quoteId)) return;
    if (!ensureCanEdit()) return;
    await syncDesignOutputFilesToQuoteAttachments({
      teamId: effectiveTeamId,
      quoteId: task.quoteId,
      files: [file],
      fallbackUploadedBy: userId ?? null,
    });
  };

  const buildOutputSelectionMetadata = useCallback((
    metadata: Record<string, unknown>,
    nextSelectedByKind: Record<DesignOutputKind, string[]>,
    actorLabel: string,
    files = designOutputFiles,
    labelOverrides?: Partial<Record<DesignOutputKind, Record<string, string>>>
  ) => {
    const nextMetadata = { ...metadata };
    const unionSelectedIds = Array.from(
      new Set(
        (["visualization", "layout"] as DesignOutputKind[]).flatMap((kind) =>
          nextSelectedByKind[kind].map((entry) => entry.trim()).filter(Boolean)
        )
      )
    );

    (["visualization", "layout"] as DesignOutputKind[]).forEach((kind) => {
      const normalizedSelectedIds = Array.from(
        new Set(nextSelectedByKind[kind].map((entry) => entry.trim()).filter(Boolean))
      );
      const existingLabels = getSelectedDesignOutputLabelsFromMetadata(metadata, kind);
      const nextLabels = normalizedSelectedIds.reduce<Record<string, string>>((acc, fileId) => {
        const overrideValue = labelOverrides?.[kind]?.[fileId];
        const normalizedValue = toNonEmptyString(overrideValue) ?? existingLabels[fileId] ?? null;
        if (normalizedValue) acc[fileId] = normalizedValue;
        return acc;
      }, {});
      const primarySelected =
        files.find((file) => file.id === normalizedSelectedIds[0] && file.output_kind === kind) ?? null;
      const prefix = kind === "visualization" ? "selected_visual_output" : "selected_layout_output";
      nextMetadata[`${prefix}_file_ids`] = normalizedSelectedIds;
      nextMetadata[`${prefix}_labels`] = nextLabels;
      nextMetadata[`${prefix}_file_id`] = primarySelected?.id ?? null;
      nextMetadata[`${prefix}_file_name`] = primarySelected?.file_name ?? null;
      nextMetadata[`${prefix}_storage_bucket`] = primarySelected?.storage_bucket ?? null;
      nextMetadata[`${prefix}_storage_path`] = primarySelected?.storage_path ?? null;
      nextMetadata[`${prefix}_mime_type`] = primarySelected?.mime_type ?? null;
      nextMetadata[`${prefix}_file_size`] = primarySelected?.file_size ?? null;
      nextMetadata[`${prefix}_selected_at`] = normalizedSelectedIds.length > 0 ? new Date().toISOString() : null;
      nextMetadata[`${prefix}_selected_by`] = normalizedSelectedIds.length > 0 ? (userId ?? null) : null;
      nextMetadata[`${prefix}_selected_by_label`] = normalizedSelectedIds.length > 0 ? actorLabel : null;
    });

    const primarySelected = files.find((file) => file.id === unionSelectedIds[0]) ?? null;
    nextMetadata.selected_design_output_file_ids = unionSelectedIds;
    nextMetadata.selected_design_output_file_id = primarySelected?.id ?? null;
    nextMetadata.selected_design_output_file_name = primarySelected?.file_name ?? null;
    nextMetadata.selected_design_output_storage_bucket = primarySelected?.storage_bucket ?? null;
    nextMetadata.selected_design_output_storage_path = primarySelected?.storage_path ?? null;
    nextMetadata.selected_design_output_mime_type = primarySelected?.mime_type ?? null;
    nextMetadata.selected_design_output_file_size = primarySelected?.file_size ?? null;
    nextMetadata.selected_design_output_selected_at = unionSelectedIds.length > 0 ? new Date().toISOString() : null;
    nextMetadata.selected_design_output_selected_by = unionSelectedIds.length > 0 ? (userId ?? null) : null;
    nextMetadata.selected_design_output_selected_by_label = unionSelectedIds.length > 0 ? actorLabel : null;
    return nextMetadata;
  }, [designOutputFiles, userId]);

  const reconcileGhostDesignOutputs = useCallback(async () => {
    if (!task || !effectiveTeamId || !isUuid(task.quoteId) || designOutputFiles.length === 0) return;
    if (ghostOutputReconciledTaskIdRef.current === task.id) return;
    const insertedCount = await syncDesignOutputFilesToQuoteAttachments({
      teamId: effectiveTeamId,
      quoteId: task.quoteId,
      files: designOutputFiles,
      fallbackUploadedBy: userId ?? null,
    });
    ghostOutputReconciledTaskIdRef.current = task.id;
    if (insertedCount > 0) {
      toast.success("Відновлено зв’язок матеріалів з прорахунком", {
        description: `Повернуто ${insertedCount} файл(и) в quote attachments.`,
      });
    }
  }, [
    designOutputFiles,
    effectiveTeamId,
    task,
    userId,
  ]);

  useEffect(() => {
    if (ghostOutputReconciledTaskIdRef.current && ghostOutputReconciledTaskIdRef.current !== task?.id) {
      ghostOutputReconciledTaskIdRef.current = null;
    }
  }, [task?.id]);

  const restoreDesignOutputsFromHistoryIfNeeded = useCallback(async () => {
    if (!task || !effectiveTeamId || !isUuid(task.quoteId)) return;
    // Gate on the PERSISTED metadata, not the transient `designOutputFiles`
    // state. On load that state is briefly empty while the task fetch resolves;
    // gating on it let this recovery fire in that window and re-add files from
    // the append-only upload history — resurrecting files the user had deleted.
    // Only recover when the saved task genuinely has zero output files.
    const persistedOutputFiles = Array.isArray(task.metadata?.design_output_files)
      ? (task.metadata.design_output_files as unknown[])
      : [];
    if (persistedOutputFiles.length > 0) return;
    if (restoredDesignOutputsTaskIdRef.current === task.id) return;

    const metadata = task.metadata ?? {};
    const isLinkedTask = metadata.task_kind === "linked" || typeof metadata.attached_quote_at === "string";
    if (!isLinkedTask) {
      restoredDesignOutputsTaskIdRef.current = task.id;
      return;
    }

    const recoveredFiles = (await recoverDesignOutputFilesFromHistory(task.id)).map((file) => ({
      ...file,
      group_label: normalizeOutputGroupLabel(file.group_label),
      output_kind: parseDesignOutputKind(file.output_kind, parseDesignTaskType(metadata.design_task_type)),
      signed_url: null,
    })) as DesignOutputFile[];
    if (recoveredFiles.length === 0) {
      restoredDesignOutputsTaskIdRef.current = task.id;
      return;
    }

    await syncDesignOutputFilesToQuoteAttachments({
      teamId: effectiveTeamId,
      quoteId: task.quoteId,
      files: recoveredFiles,
      fallbackUploadedBy: userId ?? null,
    });

    const nextMetadata: Record<string, unknown> = {
      ...metadata,
      design_output_files: serializeStoredDesignOutputFiles(recoveredFiles),
    };

    const { error: updateError } = await supabase
      .from("activity_log")
      .update({ metadata: nextMetadata as Json })
      .eq("id", task.id)
      .eq("team_id", effectiveTeamId);
    if (updateError) throw updateError;

    setTask((prev) => (prev ? { ...prev, metadata: nextMetadata } : prev));
    setDesignOutputFiles(recoveredFiles);
    restoredDesignOutputsTaskIdRef.current = task.id;
    toast.success("Матеріали дизайн-задачі відновлено", {
      description: `Повернуто ${recoveredFiles.length} файл(и) з історії завантажень.`,
    });
  }, [effectiveTeamId, task, userId]);

  useEffect(() => {
    if (restoredDesignOutputsTaskIdRef.current && restoredDesignOutputsTaskIdRef.current !== task?.id) {
      restoredDesignOutputsTaskIdRef.current = null;
    }
    if (migratedDesignOutputsTaskIdRef.current && migratedDesignOutputsTaskIdRef.current !== task?.id) {
      migratedDesignOutputsTaskIdRef.current = null;
    }
  }, [task?.id]);

  useEffect(() => {
    if (!task?.id || designTaskLockedByOther) return;
    if (migratedDesignOutputsTaskIdRef.current === task.id) return;
    if (designOutputFiles.length === 0) return;

    let changed = false;
    const corrected = designOutputFiles.map((file) => {
      const dot = file.file_name?.lastIndexOf(".") ?? -1;
      const ext = dot >= 0 && file.file_name ? file.file_name.slice(dot + 1) : "";
      const correctKind = getDesignOutputKindForExtension(ext);
      if (correctKind && file.output_kind !== correctKind) {
        changed = true;
        return { ...file, output_kind: correctKind };
      }
      return file;
    });

    migratedDesignOutputsTaskIdRef.current = task.id;
    if (changed) {
      setDesignOutputFiles(corrected);
      void persistDesignOutputs(corrected, designOutputLinks);
    }
    // persistDesignOutputs навмисно поза deps: це одноразова міграція з
    // ref-guard'ом (migratedDesignOutputsTaskIdRef === task.id → return), і
    // persist — імперативна ДІЯ всередині захищеної гілки, а не тригер. Її
    // deps не мають перезапускати міграцію.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [task?.id, designOutputFiles, designOutputLinks, designTaskLockedByOther]);

  const handleUploadDesignOutputs = async (files: FileList | null) => {
    if (!files || files.length === 0 || !task || !effectiveTeamId || !userId || outputUploading) return;
    if (!ensureCanEdit()) return;

    const allowedExts = DESIGN_OUTPUT_ALLOWED_EXTENSIONS[uploadTargetKind];
    const kindLabel = DESIGN_OUTPUT_KIND_LABELS[uploadTargetKind];
    const filesArray = Array.from(files);
    const accepted: File[] = [];
    const rejected: string[] = [];
    for (const file of filesArray) {
      const dot = file.name.lastIndexOf(".");
      const ext = dot >= 0 ? file.name.slice(dot + 1).toLowerCase() : "";
      if (allowedExts.includes(ext)) accepted.push(file);
      else rejected.push(file.name);
    }
    if (rejected.length > 0) {
      const allowedLabel = formatExtensionList(allowedExts);
      toast.error(
        rejected.length === 1
          ? `Файл «${rejected[0]}» не підходить для вкладки «${kindLabel}». Дозволено: ${allowedLabel}.`
          : `${rejected.length} файлів не підходять для вкладки «${kindLabel}» (${rejected.slice(0, 3).join(", ")}${rejected.length > 3 ? "…" : ""}). Дозволено: ${allowedLabel}.`
      );
    }
    if (accepted.length === 0) {
      if (outputInputRef.current) outputInputRef.current.value = "";
      return;
    }

    const targetGroupLabel = normalizeOutputGroupLabel(uploadTargetGroup);
    setOutputUploading(true);
    try {
      const uploaded: DesignOutputFile[] = [];
      // If a per-правка timer is currently running, auto-link the uploaded visuals to it.
      const autoLinkChangeRequestId = designTimerBreakdown?.activeChangeRequestId ?? null;
      // Номер версії рахуємо ОДИН раз на пачку: усі файли одного завантаження
      // належать до того самого раунду правок і мають ділити суфікс. Візуали
      // й макети рахуються окремо — перший макет після правок по візуалах
      // усе одно його перша версія.
      const uploadVersion = resolveDesignOutputVersion({
        changeRequests: briefChangeRequests,
        existingFiles: designOutputFiles.filter((entry) => entry.output_kind === uploadTargetKind),
      });
      for (const file of accepted) {
        const versionedName = applyDesignOutputVersion(file.name, uploadVersion);
        const safeName = versionedName.replace(/[^\w.-]+/g, "_");
        const baseName = `${Date.now()}-${safeName}`;
        const candidatePaths = [`teams/${effectiveTeamId}/design-outputs/${task.quoteId}/${baseName}`];

        let storagePath = "";
        let storedContentType: string | null = file.type || null;
        let storedSize = file.size;
        let lastError: unknown = null;
        for (const candidate of candidatePaths) {
          try {
            const uploadResult = await uploadAttachmentWithVariants({
              bucket: DESIGN_OUTPUT_BUCKET,
              storagePath: candidate,
              file,
              cacheControl: STORAGE_CACHE_CONTROL,
            });
            storagePath = uploadResult.storagePath;
            storedContentType = uploadResult.contentType || storedContentType;
            storedSize = uploadResult.size || storedSize;
            break;
          } catch (uploadError) {
            lastError = uploadError;
          }
        }
        if (!storagePath) throw lastError ?? new Error(`Не вдалося завантажити файл ${file.name}`);

        uploaded.push({
          id: crypto.randomUUID(),
          file_name: versionedName,
          file_size: storedSize,
          mime_type: storedContentType,
          storage_bucket: DESIGN_OUTPUT_BUCKET,
          storage_path: storagePath,
          uploaded_by: userId,
          created_at: new Date().toISOString(),
          group_label: targetGroupLabel,
          output_kind: uploadTargetKind,
          change_request_id: autoLinkChangeRequestId,
          signed_url: null,
        });
      }

      const nextFiles = [...uploaded, ...designOutputFiles];
      const nextGroups =
        targetGroupLabel && !designOutputGroups.includes(targetGroupLabel)
          ? [...designOutputGroups, targetGroupLabel]
          : designOutputGroups;
      await persistDesignOutputs(nextFiles, designOutputLinks, { nextGroups });
      setDesignOutputFiles(nextFiles);
      try {
        if (uploaded.length > 0) {
          await Promise.all(uploaded.map((file) => syncDesignFileToQuoteVisualizations(file)));
        }
      } catch (syncError: unknown) {
        console.warn("Failed to sync design file to quote visualizations", syncError);
      }
      try {
        const actorLabel = userId ? getMemberLabel(userId) : "System";
        await logDesignTaskActivity({
          teamId: effectiveTeamId,
          designTaskId: task.id,
          quoteId: task.quoteId,
          userId,
          actorName: actorLabel,
          action: "design_output_upload",
          title: `Додано файлів до ${uploadTargetKind === "visualization" ? "візуалів" : "макетів"}: ${uploaded.length}`,
          metadata: {
            source: "design_output_upload",
            output_kind: uploadTargetKind,
            uploaded_files: uploaded.map((file) => ({
              id: file.id,
              file_name: file.file_name,
              storage_bucket: file.storage_bucket,
              storage_path: file.storage_path,
            })),
          },
        });
        await loadHistory();
      } catch (logError) {
        console.warn("Failed to log design output upload", logError);
      }
      if (autoLinkChangeRequestId && uploaded.length > 0) {
        const linkedRequest = briefChangeRequestById.get(autoLinkChangeRequestId);
        const linkedSnippet = linkedRequest
          ? linkedRequest.request_text.replace(/\s+/g, " ").trim().slice(0, 30)
          : "";
        const autoLinkedIds = new Set(uploaded.map((entry) => entry.id));
        toast.success(
          `Додано файлів: ${uploaded.length} · привʼязано до активної правки${linkedSnippet ? `: ${linkedSnippet}` : ""}`,
          {
            action: {
              label: "Відвʼязати",
              onClick: () => {
                const reverted = nextFiles.map((entry) =>
                  autoLinkedIds.has(entry.id) ? { ...entry, change_request_id: null } : entry
                );
                void (async () => {
                  try {
                    await persistDesignOutputs(reverted, designOutputLinks);
                    setDesignOutputFiles(reverted);
                    toast.success("Привʼязку скасовано");
                  } catch (undoError: unknown) {
                    toast.error(getErrorMessage(undoError, "Не вдалося скасувати привʼязку"));
                  }
                })();
              },
            },
          }
        );
      } else {
        toast.success(`Додано файлів: ${uploaded.length}`);
      }
      // Правило команди: таймер ведеться на кожній задачі. Нагадуємо саме тут —
      // у момент здачі результату видно, що по задачі не набігло ні секунди, і
      // ця робота випаде з середнього часу та зі структури часу.
      if (designTimerBreakdown && !designTimerBreakdown.hasActive) {
        const trackedSeconds =
          designTimerBreakdown.generalSeconds +
          Object.values(designTimerBreakdown.byChangeRequestSeconds).reduce((sum, value) => sum + value, 0);
        if (trackedSeconds === 0) {
          toast.warning("Таймер по цій задачі не вівся — вона не потрапить у статистику часу", {
            description: "Роботи рахуються, а час — ні. Далі вмикайте таймер на початку роботи.",
          });
        }
      }
    } catch (e: unknown) {
      const message = getErrorMessage(e, "Не вдалося завантажити файли");
      toast.error(message);
    } finally {
      setOutputUploading(false);
      if (outputInputRef.current) outputInputRef.current.value = "";
    }
  };

  const handleUploadTaskAttachments = async (files: FileList | null): Promise<AttachmentRow[] | undefined> => {
    if (!files || files.length === 0 || !task || !effectiveTeamId || !userId || attachmentUploading) return;
    if (!ensureCanEdit()) return;

    setAttachmentUploading(true);
    const uploadedAttachments: AttachmentRow[] = [];
    // Дописуємо лише до вже підтягнутого списку цього прорахунку. Якщо його ще
    // немає (впав запит), підтягуємо весь, разом із новими: дописати самі нові й
    // назвати список завантаженим означало б сховати давніші файли.
    const showSavedCustomerAttachments = (quoteId: string) => {
      setCustomerAttachmentsState((prev) =>
        prev.quoteId === quoteId ? { quoteId, rows: [...uploadedAttachments, ...prev.rows] } : prev
      );
      if (!customerAttachmentsLoaded && syncedTaskId === task.id) void loadCustomerAttachments();
    };
    try {
      for (const file of Array.from(files)) {
        const safeName = file.name.replace(/[^\w.-]+/g, "_");
        const baseName = `${Date.now()}-${safeName}`;
        const storagePath = isUuid(task.quoteId)
          ? `teams/${effectiveTeamId}/quote-attachments/${task.quoteId}/${baseName}`
          : `teams/${effectiveTeamId}/design-brief-files/${task.id}/${baseName}`;

        const uploadResult = await uploadAttachmentWithVariants({
          bucket: DESIGN_OUTPUT_BUCKET,
          storagePath,
          file,
          cacheControl: STORAGE_CACHE_CONTROL,
        });

        const nextAttachment: AttachmentRow = {
          id: crypto.randomUUID(),
          file_name: file.name,
          file_size: uploadResult.size,
          created_at: new Date().toISOString(),
          storage_bucket: DESIGN_OUTPUT_BUCKET,
          storage_path: uploadResult.storagePath,
          uploaded_by: userId,
          signed_url: null,
        };

        if (isUuid(task.quoteId)) {
          const { error: insertError } = await supabase.schema("tosho").from("quote_attachments").insert({
            team_id: effectiveTeamId as string,
            quote_id: task.quoteId,
            file_name: nextAttachment.file_name as string,
            mime_type: uploadResult.contentType || file.type || null,
            file_size: nextAttachment.file_size,
            storage_bucket: nextAttachment.storage_bucket as string,
            storage_path: nextAttachment.storage_path as string,
            uploaded_by: userId as string,
            // Файл, доданий на самій дизайн-задачі, — дизайнерський матеріал
            // за визначенням: його кладуть саме сюди, саме для цієї роботи.
            audience: "design",
          });
          if (insertError) throw insertError;
        }

        uploadedAttachments.push(nextAttachment);
      }

      if (!isUuid(task.quoteId)) {
        const standaloneBriefFiles = uploadedAttachments.map((file) => ({
          id: file.id,
          file_name: file.file_name,
          file_size: file.file_size,
          created_at: file.created_at,
          storage_bucket: file.storage_bucket,
          storage_path: file.storage_path,
          uploaded_by: file.uploaded_by,
        }));
        const previousBriefFiles = task.metadata?.standalone_brief_files;
        const nextMetadata: Record<string, unknown> = {
          ...(task.metadata ?? {}),
          standalone_brief_files: [
            ...standaloneBriefFiles,
            ...(Array.isArray(previousBriefFiles) ? (previousBriefFiles as unknown[]) : []),
          ],
        };

        const { error: updateError } = await supabase
          .from("activity_log")
          .update({ metadata: nextMetadata as Json })
          .eq("id", task.id)
          .eq("team_id", effectiveTeamId);
        if (updateError) throw updateError;

        setTask((prev) => (prev ? { ...prev, metadata: nextMetadata } : prev));
      }

      if (isUuid(task.quoteId)) {
        showSavedCustomerAttachments(task.quoteId);
      } else {
        setBriefAttachments((prev) => [...uploadedAttachments, ...prev]);
      }

      try {
        const actorLabel = userId ? getMemberLabel(userId) : "System";
        await logDesignTaskActivity({
          teamId: effectiveTeamId,
          designTaskId: task.id,
          quoteId: task.quoteId,
          userId,
          actorName: actorLabel,
          action: "design_task_attachment",
          title: `Додано файлів до задачі: ${uploadedAttachments.length}`,
          metadata: {
            source: "design_task_attachment",
            uploaded_files: uploadedAttachments.map((file) => ({
              id: file.id,
              file_name: file.file_name,
              storage_bucket: file.storage_bucket,
              storage_path: file.storage_path,
            })),
          },
        });
        await loadHistory();
      } catch (logError) {
        console.warn("Failed to log task attachment upload", logError);
      }

      toast.success(`Додано файлів: ${uploadedAttachments.length}`);
      return uploadedAttachments;
    } catch (e: unknown) {
      const message = getErrorMessage(e, "Не вдалося додати файли");
      // До прорахунку файли пишуться в базу по одному: коли падає третій, перші
      // два вже збережені. Якщо їх не показати, людина завантажить їх удруге.
      if (isUuid(task.quoteId) && uploadedAttachments.length > 0) {
        showSavedCustomerAttachments(task.quoteId);
        toast.error(message, { description: `Збережено ${uploadedAttachments.length} з ${files.length}` });
      } else {
        toast.error(message);
      }
    } finally {
      setAttachmentUploading(false);
      if (attachmentInputRef.current) attachmentInputRef.current.value = "";
    }
  };

  const handleRemoveTaskAttachment = async (attachmentId: string) => {
    if (!task || !effectiveTeamId || attachmentDeletingId) return;
    if (!ensureCanEdit()) return;

    const target = attachments.find((file) => file.id === attachmentId);
    if (!target) return;
    if (!canDeleteTaskBriefAttachment(target)) {
      toast.error("Недостатньо прав", {
        description: "Видаляти ці файли може лише менеджер задачі, який їх завантажив.",
      });
      return;
    }

    setAttachmentDeletingId(attachmentId);
    try {
      if (target.storage_bucket && target.storage_path) {
        await removeAttachmentWithVariants(target.storage_bucket, target.storage_path);
      }

      if (isUuid(task.quoteId)) {
        const { error: deleteError } = await supabase
          .schema("tosho")
          .from("quote_attachments")
          .delete()
          .eq("quote_id", task.quoteId)
          .eq("storage_bucket", target.storage_bucket as string)
          .eq("storage_path", target.storage_path as string);
        if (deleteError) throw deleteError;
      } else {
        const currentFiles = Array.isArray(task.metadata?.standalone_brief_files)
          ? (task.metadata.standalone_brief_files as Array<Record<string, unknown>>)
          : [];
        const nextFiles = currentFiles.filter(
          (file) =>
            !(
              typeof file.storage_bucket === "string" &&
              typeof file.storage_path === "string" &&
              file.storage_bucket === target.storage_bucket &&
              file.storage_path === target.storage_path
            )
        );
        const nextMetadata: Record<string, unknown> = {
          ...(task.metadata ?? {}),
          standalone_brief_files: nextFiles,
        };
        const { error: updateError } = await supabase
          .from("activity_log")
          .update({ metadata: nextMetadata as Json })
          .eq("id", task.id)
          .eq("team_id", effectiveTeamId);
        if (updateError) throw updateError;
        setTask((prev) => (prev ? { ...prev, metadata: nextMetadata } : prev));
      }

      setBriefAttachments((prev) => prev.filter((file) => file.id !== attachmentId));
      setCustomerAttachmentsState((prev) => ({ ...prev, rows: prev.rows.filter((file) => file.id !== attachmentId) }));
      toast.success("Файл видалено");
    } catch (e: unknown) {
      toast.error(getErrorMessage(e, "Не вдалося видалити файл"));
    } finally {
      setAttachmentDeletingId(null);
    }
  };

  const openAddDesignLinkModal = (kind: DesignOutputKind) => {
    setAddLinkUrl("https://");
    setAddLinkLabel("");
    setAddLinkGroupValue(uploadTargetGroup);
    setAddLinkGroupDraft("");
    setAddLinkKind(kind);
    setAddLinkError(null);
    setAddLinkOpen(true);
  };

  const handleSubmitDesignLink = async () => {
    if (!task) return;
    if (!ensureCanEdit()) return;
    const trimmedUrl = addLinkUrl.trim();
    if (!trimmedUrl) {
      setAddLinkError("Вставте URL посилання.");
      return;
    }
    try {
      const parsed = new URL(trimmedUrl);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        setAddLinkError("Дозволені тільки http/https посилання.");
        return;
      }
      if (addLinkGroupValue === "__new__" && !normalizeOutputGroupLabel(addLinkGroupDraft)) {
        setAddLinkError("Вкажіть назву нової групи.");
        return;
      }
      const nextGroupLabel = normalizeOutputGroupLabel(
        addLinkGroupValue === "__new__" ? addLinkGroupDraft : addLinkGroupValue
      );
      const nextGroups =
        nextGroupLabel && !designOutputGroups.includes(nextGroupLabel)
          ? [...designOutputGroups, nextGroupLabel]
          : designOutputGroups;
      const nextLink: DesignOutputLink = {
        id: crypto.randomUUID(),
        label: addLinkLabel.trim() || parsed.hostname,
        url: parsed.toString(),
        created_at: new Date().toISOString(),
        created_by: userId ?? null,
        group_label: nextGroupLabel,
        output_kind: addLinkKind,
      };
      const nextLinks = [nextLink, ...designOutputLinks];
      await persistDesignOutputs(designOutputFiles, nextLinks, { nextGroups });
      setDesignOutputLinks(nextLinks);
      setAddLinkOpen(false);
      setAddLinkError(null);
      toast.success("Посилання додано");
    } catch {
      setAddLinkError("Некоректний URL.");
    }
  };

  const removeDesignFileInner = async (fileId: string, options?: { silent?: boolean }) => {
    if (!ensureCanEdit()) {
      // У пачці «не зміг» мусить бути помилкою, інакше файл потрапить у звіт
      // як успішно видалений.
      if (options?.silent) throw new Error("Задачу редагує інший користувач.");
      return;
    }
    const target = designOutputFiles.find((file) => file.id === fileId);
    if (!target) {
      if (options?.silent) throw new Error("Файл уже відсутній у списку.");
      return;
    }
    const taskQuoteId = task?.quoteId ?? null;
    setOutputSaving(true);
    try {
      // Storage delete FIRST so any concurrent recovery (history scan) sees the
      // object as missing and skips restoration. Only then update metadata and
      // local state.
      if (target.storage_bucket && target.storage_path) {
        await removeAttachmentWithVariants(target.storage_bucket, target.storage_path);
      }
      if (taskQuoteId && isUuid(taskQuoteId) && target.storage_bucket && target.storage_path) {
        const { error: quoteAttachmentDeleteError } = await supabase
          .schema("tosho")
          .from("quote_attachments")
          .delete()
          .eq("quote_id", taskQuoteId)
          .eq("storage_bucket", target.storage_bucket)
          .eq("storage_path", target.storage_path);
        if (quoteAttachmentDeleteError) throw quoteAttachmentDeleteError;
      }

      const { data: latestRow, error: latestRowError } = await supabase
        .from("activity_log")
        .select("metadata")
        .eq("id", task?.id as string)
        .eq("team_id", effectiveTeamId as string)
        .maybeSingle();
      if (latestRowError) throw latestRowError;

      const latestMetadata = ((latestRow?.metadata as Record<string, unknown> | null) ?? task?.metadata ?? {}) as Record<string, unknown>;
      const latestRawFiles = Array.isArray(latestMetadata.design_output_files)
        ? (latestMetadata.design_output_files as Array<Record<string, unknown>>)
        : [];
      const nextFilesForMeta = latestRawFiles.filter((file) => {
        const rowId = typeof file.id === "string" ? file.id : null;
        const storageBucket = typeof file.storage_bucket === "string" ? file.storage_bucket : null;
        const storagePath = typeof file.storage_path === "string" ? file.storage_path : null;
        if (rowId === fileId) return false;
        if (
          target.storage_bucket &&
          target.storage_path &&
          storageBucket === target.storage_bucket &&
          storagePath === target.storage_path
        ) {
          return false;
        }
        return true;
      });
      const actorLabel = userId ? getMemberLabel(userId) : "System";
      // Явний список файлів зі СВІЖИХ metadata: інакше primarySelected
      // резолвиться у вже стертий файл і в metadata лишається його storage_path.
      const fallbackOutputKind = parseDesignTaskType(latestMetadata.design_task_type);
      const remainingFilesForSelection = nextFilesForMeta
        .map((row) => ({
          id: typeof row.id === "string" ? row.id : "",
          file_name: typeof row.file_name === "string" ? row.file_name : "",
          storage_bucket: typeof row.storage_bucket === "string" ? row.storage_bucket : null,
          storage_path: typeof row.storage_path === "string" ? row.storage_path : null,
          mime_type: typeof row.mime_type === "string" ? row.mime_type : null,
          file_size: typeof row.file_size === "number" ? row.file_size : null,
          output_kind: parseDesignOutputKind(row.output_kind, fallbackOutputKind),
          created_at: typeof row.created_at === "string" ? row.created_at : "",
          uploaded_by: typeof row.uploaded_by === "string" ? row.uploaded_by : null,
        }))
        .filter((row) => row.id) as DesignOutputFile[];
      // Набір погоджених — зі свіжих metadata, а не зі стейту: при масовому
      // видаленні всі ітерації йдуть одним замиканням, тож стейт показував би
      // набір на момент кліку і кожна наступна ітерація повертала б у metadata
      // id вже видаленого файла.
      const nextSelectedByKind: Record<DesignOutputKind, string[]> = {
        visualization: resolveSelectedOutputIdsFromMetadata(
          latestMetadata,
          remainingFilesForSelection,
          "visualization"
        ).filter((id) => id !== fileId),
        layout: resolveSelectedOutputIdsFromMetadata(
          latestMetadata,
          remainingFilesForSelection,
          "layout"
        ).filter((id) => id !== fileId),
      };
      const nextMetadataPatch = buildOutputSelectionMetadata(
        latestMetadata,
        nextSelectedByKind,
        actorLabel,
        remainingFilesForSelection
      );
      const nextMetadata: Record<string, unknown> = {
        ...latestMetadata,
        // Selection metadata FIRST: buildOutputSelectionMetadata returns a full
        // copy of latestMetadata (including the OLD design_output_files), so the
        // authoritative lists below MUST come after it. Spreading it last re-added
        // the just-removed file (confirmed via [del-debug]: writtenLen 3 vs
        // expectedLen 2) — that was the delete-doesn't-stick bug.
        ...nextMetadataPatch,
        design_output_files: nextFilesForMeta,
        design_output_links: designOutputLinks.map((link) => ({
          id: link.id,
          label: link.label,
          url: link.url,
          created_at: link.created_at,
          created_by: link.created_by,
          group_label: normalizeOutputGroupLabel(link.group_label),
          output_kind: link.output_kind ?? null,
          // Без цього поля кожне видалення файла стирало привʼязку всіх
          // посилань до правок — контракт «правка ↔ результат».
          change_request_id: link.change_request_id ?? null,
        })),
        design_output_groups: Array.from(
          new Set(
            designOutputGroups
              .map((entry) => normalizeOutputGroupLabel(entry))
              .filter((entry): entry is string => !!entry)
          )
        ),
      };
      const { data: updatedRows, error: updateError } = await supabase
        .from("activity_log")
        .update({ metadata: nextMetadata as Json })
        .eq("id", task?.id as string)
        .eq("team_id", effectiveTeamId as string)
        .select("id");
      if (updateError) throw updateError;
      // Guard against a silent no-op write (e.g. RLS/lock filtering the row):
      // without it the toast would falsely report success while the file stays.
      if (!updatedRows || updatedRows.length === 0) {
        throw new Error("Видалення не збережено (0 рядків оновлено).");
      }
      setTask((prev) => (prev ? { ...prev, metadata: nextMetadata } : prev));
      // Functional update: under serialized removals the closure's
      // `designOutputFiles` may be stale, so filter from the latest state to
      // avoid an already-removed file flashing back into the list.
      setDesignOutputFiles((prev) =>
        prev.filter((file) => {
          if (file.id === fileId) return false;
          if (
            target.storage_bucket &&
            target.storage_path &&
            file.storage_bucket === target.storage_bucket &&
            file.storage_path === target.storage_path
          ) {
            return false;
          }
          return true;
        })
      );
      setFileAccessUrlByKey((prev) => {
        if (!target.storage_bucket || !target.storage_path) return prev;
        const key = `${target.storage_bucket}:${target.storage_path}`;
        if (!(key in prev)) return prev;
        const next = { ...prev };
        delete next[key];
        return next;
      });
      // Видалення ЛОГУЄМО. Без цієї події неможливо відрізнити «залив помилково
      // і прибрав за хвилину» від «здав, показав клієнту й прибрав через місяць»
      // — а саме від цієї різниці залежить, чи має робота рахуватись у виробітку.
      try {
        await logDesignTaskActivity({
          teamId: effectiveTeamId as string,
          designTaskId: task?.id as string,
          quoteId: task?.quoteId ?? null,
          userId,
          actorName: actorLabel,
          action: "design_output_delete",
          title: `Видалено з «Результату»: ${target.file_name}`,
          metadata: {
            source: "design_output_delete",
            output_kind: target.output_kind ?? null,
            deleted_files: [
              {
                id: target.id,
                file_name: target.file_name,
                storage_bucket: target.storage_bucket ?? null,
                storage_path: target.storage_path ?? null,
              },
            ],
          },
        });
      } catch (logError) {
        // Лог — не привід валити саме видалення: файла вже немає.
        console.warn("Failed to log design output delete", logError);
      }
      if (!options?.silent) toast.success("Файл видалено");
    } catch (e: unknown) {
      // У пачці помилку має побачити викликач, щоб не рапортувати успіх за
      // файли, які насправді лишились.
      if (options?.silent) throw e;
      toast.error(getErrorMessage(e, "Не вдалося видалити файл"));
    } finally {
      setOutputSaving(false);
    }
  };

  // Public entry point: enqueue removals on a single chain so concurrent deletes
  // run strictly sequentially. Each removal re-reads the latest metadata before
  // writing it back; without serialization a second delete reads the same
  // pre-delete snapshot and the last write clobbers the first, re-adding files
  // whose storage was already removed (ghosts).
  const handleRemoveDesignFile = (fileId: string) => {
    const next = designOutputRemovalChainRef.current
      .catch(() => {})
      .then(() => removeDesignFileInner(fileId));
    designOutputRemovalChainRef.current = next;
    return next;
  };

  const handleRemoveDesignLink = async (linkId: string) => {
    if (!ensureCanEdit()) return;
    try {
      const nextLinks = designOutputLinks.filter((link) => link.id !== linkId);
      await persistDesignOutputs(designOutputFiles, nextLinks);
      setDesignOutputLinks(nextLinks);
      toast.success("Посилання видалено");
    } catch (e: unknown) {
      toast.error(getErrorMessage(e, "Не вдалося видалити посилання"));
    }
  };

  /**
   * Пачка посилань — одним записом, і обовʼязково від СВІЖИХ metadata з БД.
   * persistDesignOutputs пише повні списки зі знімка стану, тож у ланцюжку з
   * видаленням файлів він повернув би вже видалені файли назад.
   */
  const removeDesignLinksInner = async (linkIds: string[]) => {
    if (!task || !effectiveTeamId) return;
    if (!ensureCanEdit()) return;
    const removalSet = new Set(linkIds);
    if (removalSet.size === 0) return;

    setOutputSaving(true);
    try {
      const { data: latestRow, error: latestRowError } = await supabase
        .from("activity_log")
        .select("metadata")
        .eq("id", task.id)
        .eq("team_id", effectiveTeamId)
        .maybeSingle();
      if (latestRowError) throw latestRowError;

      const latestMetadata = ((latestRow?.metadata as Record<string, unknown> | null) ??
        task.metadata ??
        {}) as Record<string, unknown>;
      const latestRawLinks = Array.isArray(latestMetadata.design_output_links)
        ? (latestMetadata.design_output_links as Array<Record<string, unknown>>)
        : [];
      const nextMetadata: Record<string, unknown> = {
        ...latestMetadata,
        design_output_links: latestRawLinks.filter(
          (link) => !(typeof link.id === "string" && removalSet.has(link.id))
        ),
      };

      const { data: updatedRows, error: updateError } = await supabase
        .from("activity_log")
        .update({ metadata: nextMetadata as Json })
        .eq("id", task.id)
        .eq("team_id", effectiveTeamId)
        .select("id");
      if (updateError) throw updateError;
      if (!updatedRows || updatedRows.length === 0) {
        throw new Error("Видалення не збережено (0 рядків оновлено).");
      }

      setTask((prev) => (prev ? { ...prev, metadata: nextMetadata } : prev));
      setDesignOutputLinks((prev) => prev.filter((link) => !removalSet.has(link.id)));
    } finally {
      setOutputSaving(false);
    }
  };

  /**
   * Порядок важливий: спершу файли, потім посилання. removeDesignFileInner
   * перезаписує design_output_links зі знімка стану, тож видалені раніше
   * посилання він би відновив.
   */
  const handleBulkRemoveOutputs = async (keys: string[]) => {
    if (!ensureCanEdit()) return;
    const fileIds = keys
      .filter((key) => key.startsWith("file:"))
      .map((key) => key.slice("file:".length));
    const linkIds = keys
      .filter((key) => key.startsWith("link:"))
      .map((key) => key.slice("link:".length));
    const total = fileIds.length + linkIds.length;
    if (total === 0) return;

    const run = designOutputRemovalChainRef.current
      .catch(() => {})
      .then(async () => {
        const removedKeys: string[] = [];
        const failures: string[] = [];
        for (const fileId of fileIds) {
          try {
            await removeDesignFileInner(fileId, { silent: true });
            removedKeys.push(`file:${fileId}`);
          } catch (e: unknown) {
            failures.push(getErrorMessage(e, "Не вдалося видалити файл"));
          }
        }
        if (linkIds.length > 0) {
          try {
            await removeDesignLinksInner(linkIds);
            linkIds.forEach((linkId) => removedKeys.push(`link:${linkId}`));
          } catch (e: unknown) {
            // Посилання йдуть одним записом, але у звіті мають рахуватись
            // поштучно — інакше «1 з 3» читається як «2 пройшли».
            const message = getErrorMessage(e, "Не вдалося видалити посилання");
            linkIds.forEach(() => failures.push(message));
          }
        }
        return { removedKeys, failures };
      });
    designOutputRemovalChainRef.current = run.then(
      () => {},
      () => {}
    );

    const { removedKeys, failures } = await run.catch(() => ({
      removedKeys: [] as string[],
      failures: ["Не вдалося видалити матеріали"],
    }));
    const removedSet = new Set(removedKeys);
    setOutputSelectionIds((prev) => prev.filter((key) => !removedSet.has(key)));

    if (removedKeys.length > 0) {
      toast.success(
        removedKeys.length === 1 ? "Матеріал видалено" : `Видалено матеріалів: ${removedKeys.length}`
      );
    }
    if (failures.length > 0) {
      toast.error(
        failures.length === total
          ? failures[0]
          : `Не вдалося видалити: ${failures.length} з ${total}. ${failures[0]}`
      );
    }
  };

  useEffect(() => {
    void reconcileGhostDesignOutputs().catch((error) => {
      console.warn("Failed to reconcile ghost design outputs", error);
    });
  }, [reconcileGhostDesignOutputs]);

  useEffect(() => {
    void restoreDesignOutputsFromHistoryIfNeeded().catch((error) => {
      console.warn("Failed to restore design outputs from history", error);
    });
  }, [restoreDesignOutputsFromHistoryIfNeeded]);

  const handleCreateDesignOutputGroup = async () => {
    try {
      const nextGroup = normalizeOutputGroupLabel(createGroupDraft);
      if (!nextGroup) {
        setCreateGroupError("Вкажіть назву групи.");
        return;
      }
      if (designOutputGroups.includes(nextGroup)) {
        setCreateGroupError("Така група вже існує.");
        return;
      }
      await persistDesignOutputs(designOutputFiles, designOutputLinks, { nextGroups: [...designOutputGroups, nextGroup] });
      setUploadTargetGroup(nextGroup);
      setCreateGroupDraft("");
      setCreateGroupError(null);
      setCreateGroupOpen(false);
      toast.success("Групу створено");
    } catch (e: unknown) {
      setCreateGroupError(getErrorMessage(e, "Не вдалося створити групу"));
    }
  };

  const toggleOutputSelection = (entityKey: string) => {
    setOutputSelectionIds((prev) =>
      prev.includes(entityKey) ? prev.filter((id) => id !== entityKey) : [...prev, entityKey]
    );
  };

  const toggleClientShareSelection = (entityKey: string) => {
    setClientShareSelectionIds((prev) =>
      prev.includes(entityKey) ? prev.filter((id) => id !== entityKey) : [...prev, entityKey]
    );
  };

  /** Черга «клієнту» живе тільки в памʼяті — масова зміна без запису в БД. */
  const applyClientShareToSelection = (entityKeys: string[], share: boolean) => {
    setClientShareSelectionIds((prev) => {
      const next = new Set(prev);
      entityKeys.forEach((key) => {
        if (share) next.add(key);
        else next.delete(key);
      });
      return Array.from(next);
    });
  };

  // scopedKeys — вибір, обмежений видимим табом. Панель масових дій завжди
  // передає його явно, щоб дія не зачепила матеріали іншого типу.
  const moveSelectedOutputsToGroup = async (groupLabel: string | null, selectionKeys: string[]) => {
    const nextGroupLabel = normalizeOutputGroupLabel(groupLabel);
    if (selectionKeys.length === 0) {
      throw new Error("Немає вибраних матеріалів.");
    }
    const fileSelectionIds = new Set(
      selectionKeys
        .filter((entry) => entry.startsWith("file:"))
        .map((entry) => entry.slice("file:".length))
    );
    const linkSelectionIds = new Set(
      selectionKeys
        .filter((entry) => entry.startsWith("link:"))
        .map((entry) => entry.slice("link:".length))
    );

    const nextFiles = designOutputFiles.map((file) =>
      fileSelectionIds.has(file.id) ? { ...file, group_label: nextGroupLabel } : file
    );
    const nextLinks = designOutputLinks.map((link) =>
      linkSelectionIds.has(link.id) ? { ...link, group_label: nextGroupLabel } : link
    );
    const nextGroups =
      nextGroupLabel && !designOutputGroups.includes(nextGroupLabel)
        ? [...designOutputGroups, nextGroupLabel]
        : designOutputGroups;

    await persistDesignOutputs(nextFiles, nextLinks, { nextGroups });
    setDesignOutputFiles(nextFiles);
    setDesignOutputLinks(nextLinks);
    const movedKeys = new Set(selectionKeys);
    setOutputSelectionIds((prev) => prev.filter((key) => !movedKeys.has(key)));
  };

  const handleMoveSelectedOutputsToSpecificGroup = async (
    groupLabel: string | null,
    selectionKeys: string[]
  ) => {
    if (!ensureCanEdit()) return;
    if (selectionKeys.length === 0) {
      toast.error("Спочатку відмітьте файли або посилання для переміщення.");
      return;
    }
    try {
      await moveSelectedOutputsToGroup(groupLabel, selectionKeys);
      toast.success("Матеріали переміщено у групу");
    } catch (e: unknown) {
      toast.error(getErrorMessage(e, "Не вдалося перемістити матеріали у групу"));
    }
  };

  const handleUngroupSelectedOutputsFromGroup = async (groupKey: string, scopedKeys: string[]) => {
    if (!ensureCanEdit()) return;
    // Групи спільні для «Візуалу» й «Макету», тому без скоупу дія зачепила б
    // однойменну групу невидимого табу.
    const scoped = new Set(scopedKeys);
    const selectedKeysInGroup = new Set(
      selectedOutputItems
        .filter((item) => item.groupKey === groupKey && scoped.has(item.key))
        .map((item) => item.key)
    );
    if (selectedKeysInGroup.size === 0) {
      toast.error("У цій групі немає вибраних матеріалів.");
      return;
    }
    try {
      const nextFiles = designOutputFiles.map((file) =>
        selectedKeysInGroup.has(`file:${file.id}`) ? { ...file, group_label: null } : file
      );
      const nextLinks = designOutputLinks.map((link) =>
        selectedKeysInGroup.has(`link:${link.id}`) ? { ...link, group_label: null } : link
      );
      await persistDesignOutputs(nextFiles, nextLinks);
      setDesignOutputFiles(nextFiles);
      setDesignOutputLinks(nextLinks);
      setOutputSelectionIds((prev) => prev.filter((key) => !selectedKeysInGroup.has(key)));
      toast.success("Матеріали прибрано з групи");
    } catch (e: unknown) {
      toast.error(getErrorMessage(e, "Не вдалося прибрати матеріали з групи"));
    }
  };

  const ensureCanApproveOutputs = () => {
    if (!canManageAssignments) {
      toast.error("Тільки менеджер може зафіксувати обраний варіант замовника.");
      return false;
    }
    return ensureCanEdit();
  };

  /**
   * Один UPDATE на весь наступний набір погоджених. Погоджувати пачку циклом по
   * handleSelectDesignOutputFile не можна: кожен виклик рахує наступний набір із
   * того самого (ще не перезаписаного) task.metadata, тож усі записи, крім
   * останнього, губляться.
   */
  const applyDesignOutputApproval = async (
    nextSelectedByKind: Record<DesignOutputKind, string[]>,
    kind: DesignOutputKind
  ) => {
    if (!task || !effectiveTeamId) return;
    const nextSelectedIds = nextSelectedByKind[kind];
    const selectedFiles = designOutputFiles.filter((file) => nextSelectedIds.includes(file.id));
    const actorLabel = userId ? getMemberLabel(userId) : "System";

    setOutputSaving(true);
    try {
      const nextMetadata = buildOutputSelectionMetadata(task.metadata ?? {}, nextSelectedByKind, actorLabel);
      const { error: updateError } = await supabase
        .from("activity_log")
        .update({ metadata: nextMetadata as Json })
        .eq("id", task.id)
        .eq("team_id", effectiveTeamId);
      if (updateError) throw updateError;

      setTask((prev) => (prev ? { ...prev, metadata: nextMetadata } : prev));
      if (selectedFiles.length > 0) {
        try {
          await Promise.all(selectedFiles.map((file) => syncDesignFileToQuoteVisualizations(file)));
        } catch (syncError) {
          console.warn("Failed to sync selected design file to quote visualizations", syncError);
        }
      }
      await logDesignTaskActivity({
        teamId: effectiveTeamId,
        designTaskId: task.id,
        quoteId: task.quoteId,
        userId,
        actorName: actorLabel,
        action: "design_output_selection",
        title:
          nextSelectedIds.length > 0
            ? `Замовник погодив ${kind === "visualization" ? "візуали" : "макети"}: ${selectedFiles.map((file) => file.file_name).slice(0, 3).join(", ")}${selectedFiles.length > 3 ? ` +${selectedFiles.length - 3}` : ""}`
            : `Скасовано погоджені ${kind === "visualization" ? "візуали" : "макети"} замовника`,
        metadata: {
          source: "design_output_selection",
          output_kind: kind,
          selected_design_output_file_ids: nextSelectedIds,
        },
      });
      await loadHistory();
      toast.success(
        nextSelectedIds.length > 0
          ? `Погоджені ${kind === "visualization" ? "візуали" : "макети"} оновлено`
          : `Погоджені ${kind === "visualization" ? "візуали" : "макети"} очищено`
      );
    } catch (e: unknown) {
      toast.error(getErrorMessage(e, "Не вдалося зберегти вибір варіанту"));
    } finally {
      setOutputSaving(false);
    }
  };

  const buildNextApprovalByKind = (
    nextSelectedIds: string[],
    kind: DesignOutputKind
  ): Record<DesignOutputKind, string[]> => ({
    visualization: kind === "visualization" ? nextSelectedIds : [...selectedVisualizationOutputFileIds],
    layout: kind === "layout" ? nextSelectedIds : [...selectedLayoutOutputFileIds],
  });

  const handleSelectDesignOutputFile = async (fileId: string, kind: DesignOutputKind) => {
    if (!task || !effectiveTeamId) return;
    if (!ensureCanApproveOutputs()) return;
    if (outputSaving) return;

    const selectedIdsForKind =
      kind === "visualization" ? selectedVisualizationOutputFileIds : selectedLayoutOutputFileIds;
    const selectedIdSetForKind =
      kind === "visualization" ? selectedVisualizationOutputFileIdSet : selectedLayoutOutputFileIdSet;
    const nextSelectedIds = selectedIdSetForKind.has(fileId)
      ? selectedIdsForKind.filter((id) => id !== fileId)
      : [...selectedIdsForKind, fileId];

    await applyDesignOutputApproval(buildNextApprovalByKind(nextSelectedIds, kind), kind);
  };

  const handleBulkApproveDesignOutputs = async (
    fileIds: string[],
    kind: DesignOutputKind,
    approve: boolean
  ) => {
    if (!task || !effectiveTeamId) return;
    if (!ensureCanApproveOutputs()) return;
    if (outputSaving) return;
    if (fileIds.length === 0) return;

    const selectedIdsForKind =
      kind === "visualization" ? selectedVisualizationOutputFileIds : selectedLayoutOutputFileIds;
    const touched = new Set(fileIds);
    const nextSelectedIds = approve
      ? Array.from(new Set([...selectedIdsForKind, ...fileIds]))
      : selectedIdsForKind.filter((id) => !touched.has(id));

    await applyDesignOutputApproval(buildNextApprovalByKind(nextSelectedIds, kind), kind);
  };

  const loadQuoteCandidates = async () => {
    if (!effectiveTeamId || !task) {
      setQuoteCandidates([]);
      return;
    }
    setQuoteCandidatesLoading(true);
    try {
      const metadata = task.metadata ?? {};
      const customerId =
        typeof metadata.customer_id === "string" && metadata.customer_id.trim()
          ? metadata.customer_id.trim()
          : null;
      const customerName = normalizePartyMatch(task.customerName ?? null);

      const quotesQuery = supabase
        .schema("tosho")
        .from("quotes")
        .select("id,number,status,customer_id,customer_name,customer_logo_url,created_at,title")
        .eq("team_id", effectiveTeamId)
        .order("created_at", { ascending: false });

      const { data, error } = customerId
        ? await quotesQuery.eq("customer_id", customerId)
        : await quotesQuery;
      if (error) throw error;

      const rowsSource = ((data ?? []) as Array<{
        id: string;
        number?: string | null;
        status?: string | null;
        customer_id?: string | null;
        customer_name?: string | null;
        customer_logo_url?: string | null;
        created_at?: string | null;
        title?: string | null;
      }>);

      const nextCandidates = (rowsSource
        .filter((row) => row.id !== task.quoteId)
        .filter((row) => {
          if (customerId && row.customer_id) return row.customer_id === customerId;
          return normalizePartyMatch(row.customer_name ?? row.title ?? null) === customerName;
        })
        .map((row) => ({
          id: row.id,
          number: row.number ?? null,
          status: row.status ?? null,
          customerName: row.customer_name ?? row.title ?? null,
          customerLogoUrl: normalizeLogoUrl(row.customer_logo_url ?? null),
          createdAt: row.created_at ?? null,
        }))) as QuoteCandidate[];

      setQuoteCandidates(nextCandidates);
    } catch (e) {
      console.warn("Failed to load quote candidates", e);
      setQuoteCandidates([]);
    } finally {
      setQuoteCandidatesLoading(false);
    }
  };

  const attachTaskToQuote = async (quoteCandidate: QuoteCandidate) => {
    if (!task || !effectiveTeamId || attachingQuoteId) return;
    if (!ensureCanEdit()) return;
    setAttachingQuoteId(quoteCandidate.id);
    try {
      const actorLabel = userId ? getMemberLabel(userId) : "System";
      const selectedFiles = designOutputFiles.filter((file) => selectedApprovedDesignOutputFileIdSet.has(file.id));
      const nextMetadata: Record<string, unknown> = {
        ...(task.metadata ?? {}),
        quote_id: quoteCandidate.id,
        quote_number: quoteCandidate.number,
        task_kind: "linked",
        attached_quote_at: new Date().toISOString(),
        attached_quote_by: userId ?? null,
      };

      const { error: updateError } = await supabase
        .from("activity_log")
        .update({ metadata: nextMetadata as Json, entity_id: quoteCandidate.id })
        .eq("id", task.id)
        .eq("team_id", effectiveTeamId);
      if (updateError) throw updateError;

      await syncDesignOutputFilesToQuoteAttachments({
        teamId: effectiveTeamId,
        quoteId: quoteCandidate.id,
        files: designOutputFiles,
        fallbackUploadedBy: userId ?? null,
      });

      try {
        await logDesignTaskActivity({
          teamId: effectiveTeamId,
          designTaskId: task.id,
          quoteId: quoteCandidate.id,
          userId,
          actorName: actorLabel,
          action: "design_task_attachment",
          title: `Задачу прив’язано до прорахунку ${quoteCandidate.number ?? quoteCandidate.id.slice(0, 8)}`,
          metadata: {
            source: "design_task_attachment",
            from_quote_id: isUuid(task.quoteId) ? task.quoteId : null,
            to_quote_id: quoteCandidate.id,
            selected_design_output_file_ids: selectedFiles.map((file) => file.id),
          },
        });
      } catch (logError) {
        console.warn("Failed to log design task quote attachment event", logError);
      }

      setTask((prev) =>
        prev
          ? {
              ...prev,
              quoteId: quoteCandidate.id,
              quoteNumber: quoteCandidate.number,
              metadata: nextMetadata,
            }
          : prev
      );
      setAttachQuoteDialogOpen(false);
      toast.success("Задачу прив’язано до прорахунку");
    } catch (e: unknown) {
      const message = getErrorMessage(e, "Не вдалося прив’язати задачу до прорахунку");
      toast.error(message);
    } finally {
      setAttachingQuoteId(null);
    }
  };

  const handleStartTimer = async () => {
    if (!task || !effectiveTeamId || !userId || timerBusy) return;
    if (!ensureCanEdit()) return;
    if (!task.assigneeUserId) {
      toast.error("Спочатку призначте виконавця.");
      return;
    }
    if (task.assigneeUserId !== userId && !isCollaboratorOnTask && !canManageAssignments) {
      toast.error("Таймер може запускати виконавець або співвиконавець задачі.");
      return;
    }
    // Старт таймера = старт роботи: якщо задача ще не «В роботі», автоматично переводимо туди
    // (інакше колонка «В роботі» лишається порожньою — дизайнери стрибають одразу в «Дизайн готовий»).
    if (task.status !== "in_progress") {
      if (task.status !== "new" && task.status !== "changes") {
        toast.error("Таймер можна запустити лише у статусах «Новий», «Правки» або «В роботі».");
        return;
      }
      if (
        !canChangeDesignStatus({
          currentStatus: task.status,
          nextStatus: "in_progress",
          canManageAssignments: canManageDesignStatuses,
          // Старт роботи з таймера доступний і співвиконавцю, не лише основному виконавцю.
          isAssignedToCurrentUser: isAssignedToMe || isCollaboratorOnTask,
        })
      ) {
        toast.error("Спочатку переведіть задачу у статус «В роботі».");
        return;
      }
      const hasEstimate = !!getTaskEstimateMinutes(task);
      await updateTaskStatus("in_progress");
      // Без естімейту updateTaskStatus відкриє діалог естімейту замість переходу;
      // статус стане «В роботі» після підтвердження, а таймер запустять повторним кліком.
      if (!hasEstimate) return;
    }
    setTimerBusy("start");
    try {
      // The newest правка is the "active round": attribute time to it automatically.
      // Before any правка (or before the migration loads the breakdown) it stays general/ТЗ.
      const changeRequestId = designTimerBreakdown ? newestChangeRequestId : null;
      const { pausedOtherTaskId } = await startDesignTaskTimer({
        teamId: effectiveTeamId,
        taskId: task.id,
        userId,
        changeRequestId,
      });
      await loadTimerSummary(task.id);
      toast.success(changeRequestId ? "Таймер запущено для останньої правки" : "Таймер запущено", {
        // Мовчки зупинити чужий рахунок часу не можна — людина має розуміти,
        // чому попередня задача більше не тікає.
        description: pausedOtherTaskId ? "Таймер на попередній задачі зупинено." : undefined,
      });
    } catch (e: unknown) {
      toast.error(getErrorMessage(e, "Не вдалося запустити таймер"));
    } finally {
      setTimerBusy(null);
    }
  };

  const handlePauseTimer = async (options?: { silent?: boolean; allUsers?: boolean }) => {
    if (!task || !effectiveTeamId || timerBusy) return false;
    if (!ensureCanEdit()) return false;
    setTimerBusy("pause");
    try {
      const wasPaused = await pauseDesignTaskTimer({
        teamId: effectiveTeamId,
        taskId: task.id,
        // Ручна пауза зупиняє СВІЙ таймер: задачу може паралельно вести колега.
        userId: options?.allUsers ? null : userId,
      });
      await loadTimerSummary(task.id);
      if (wasPaused && !options?.silent) {
        toast.success("Таймер на паузі");
      }
      // Мовчазна кнопка — найгірше, що може бути: людина тисне «Пауза», нічого
      // не відбувається, і вона не розуміє, це збій чи так задумано. Зупиняти
      // чужу сесію ми навмисно не даємо, тож принаймні скажемо це вголос.
      if (!wasPaused && !options?.silent) {
        toast.error("Твій таймер на цій задачі не запущено", {
          description: foreignTimerLabel
            ? `Зараз іде таймер, який запустив(ла) ${foreignTimerLabel}. Чужий зупиняється лише зміною статусу задачі.`
            : undefined,
        });
      }
      return wasPaused;
    } catch (e: unknown) {
      if (!options?.silent) toast.error(getErrorMessage(e, "Не вдалося зупинити таймер"));
      return false;
    } finally {
      setTimerBusy(null);
    }
  };

  const handleStartChangeRequestTimer = async (changeRequestId: string) => {
    if (!task || !effectiveTeamId || !userId) return;
    if (changeRequestTimerBusyId || timerBusy) return;
    if (!ensureCanEdit()) return;
    if (task.status !== "in_progress") {
      toast.error("Таймер можна запустити тільки у статусі «В роботі».");
      return;
    }
    if (!task.assigneeUserId) {
      toast.error("Спочатку призначте виконавця.");
      return;
    }
    if (task.assigneeUserId !== userId && !isCollaboratorOnTask && !canManageAssignments) {
      toast.error("Таймер може запускати виконавець або співвиконавець задачі.");
      return;
    }
    setChangeRequestTimerBusyId(changeRequestId);
    try {
      // One active session per task — pause whatever is running before switching правку.
      if (timerSummary.activeSessionId) {
        await pauseDesignTaskTimer({ teamId: effectiveTeamId, taskId: task.id, userId });
      }
      await startDesignTaskTimer({
        teamId: effectiveTeamId,
        taskId: task.id,
        userId,
        changeRequestId,
      });
      await loadTimerSummary(task.id);
      toast.success("Таймер правки запущено");
    } catch (e: unknown) {
      toast.error(getErrorMessage(e, "Не вдалося запустити таймер правки"));
    } finally {
      setChangeRequestTimerBusyId(null);
    }
  };

  const updateTaskStatus = async (
    nextStatus: DesignStatus,
    options?: {
      estimateMinutes?: number;
      skipUnsentChangeRequestGuard?: boolean;
      /** Останній дизайнер здав версію — перехід робить правило готовності, а не людина. */
      viaReadiness?: boolean;
    }
  ) => {
    if (!task || !effectiveTeamId || task.status === nextStatus) return;
    if (!ensureCanEdit()) return;
    if (
      !canChangeDesignStatus({
        currentStatus: task.status,
        nextStatus,
        canManageAssignments: canManageDesignStatuses,
        // Співвиконавець теж «робітник» над задачею (потрібно для старту роботи з таймера).
        // Меню статусів окремо обмежене isAssignedToMe (allowedStatusTransitions), тож зайвих
        // переходів у UI це помічнику не відкриває.
        isAssignedToCurrentUser: isAssignedToMe || isCollaboratorOnTask,
        designerCount: options?.viaReadiness ? 1 : designerReadiness.designerIds.length,
      })
    ) {
      toast.error("Ви не можете перевести задачу в цей статус");
      return;
    }

    // Гейт «без правки не повертаємо» — тут, а не на кнопці: дверей четверо
    // (див. `useChangeRequestGuard`).
    if (
      nextStatus === "changes" &&
      !options?.skipUnsentChangeRequestGuard &&
      changeRequestGuard.blocks({
        changeRequests: task.metadata?.design_brief_change_requests,
        statusChangedAt:
          typeof task.metadata?.status_changed_at === "string" ? task.metadata.status_changed_at : null,
        hasUnsentDraft: changeRequestDraft.trim().length > 0 || changeRequestDraftAttachments.length > 0,
      })
    ) {
      return;
    }

    const statusChangedAt = typeof task.metadata?.status_changed_at === "string" ? task.metadata.status_changed_at : null;
    const deadlineUpdatedAt =
      typeof task.metadata?.deadline_updated_at === "string" ? task.metadata.deadline_updated_at : null;
    const deadlineWasUpdatedAfterCurrentStatus =
      !!deadlineUpdatedAt &&
      (!statusChangedAt || new Date(deadlineUpdatedAt).getTime() > new Date(statusChangedAt).getTime());
    if (nextStatus === "changes" && !deadlineWasUpdatedAfterCurrentStatus) {
      setDeadlineDraftDate(toLocalDate(task.designDeadline));
      const match = (task.designDeadline ?? null)?.match(/t(\d{2}):(\d{2})/i);
      setDeadlineTime(match ? `${match[1]}:${match[2]}` : "12:00");
      openDeadlinePickerForGate();
      toast.error("Щоб повернути задачу в «Правки», спочатку оновіть дедлайн.");
      return;
    }
    const existingEstimateMinutes = getTaskEstimateMinutes(task);
    if (nextStatus === "in_progress" && !existingEstimateMinutes && !options?.estimateMinutes) {
      requestEstimateDialog({ mode: "status", nextStatus });
      return;
    }
    if (nextStatus === "approved" && approvalBlockers.length > 0) {
      // Той самий підхід, що й у гейта дедлайну вище: не просто відмова, а
      // перехід туди, де це закривають — потрібний таб «Результату».
      if (missingApprovalKind) {
        setActiveDesignTab("result");
        setActiveDesignOutputTab(missingApprovalKind);
        setUploadTargetKind(missingApprovalKind);
        setAddLinkKind(missingApprovalKind);
      }
      toast.error(`Щоб затвердити дизайн, закрийте блокери: ${approvalBlockers.join(", ")}.`, {
        description: APPROVAL_GATE_HINT,
      });
      return;
    }
    const previousStatus = task.status;
    const previousTask = task;
    const estimateMinutes = options?.estimateMinutes ?? existingEstimateMinutes;
    const acceptedWithout = describeAcceptedWithout({
      nextStatus, viaReadiness: !!options?.viaReadiness, readiness: designerReadiness, getMemberLabel,
    });

    // Optimistic status flip only — defer metadata replacement until after we
    // re-read the live metadata from DB. The local task.metadata may be the
    // stripped sessionStorage cache, and spreading it would wipe DB fields.
    setTask((prev) => (prev ? { ...prev, status: nextStatus } : prev));
    setStatusSaving(nextStatus);

    try {
      const liveMetadata = await fetchDesignTaskMetadata(task.id, effectiveTeamId, task.metadata);

      // Оптимістичний фліп вище лишається чинним: база каже те саме.
      if (isDesignStatusAlreadyApplied(liveMetadata, nextStatus)) return;

      const estimateSetAt =
        options?.estimateMinutes != null
          ? new Date().toISOString()
          : (liveMetadata.estimate_set_at as string | null | undefined) ?? null;
      const estimatedByUserId =
        options?.estimateMinutes != null
          ? (userId ?? null)
          : (liveMetadata.estimated_by_user_id as string | null | undefined) ?? null;
      const nextMetadata: Record<string, unknown> = {
        ...liveMetadata,
        status: nextStatus,
        status_changed_at: new Date().toISOString(),
        methods_count: task.methodsCount ?? 0,
        has_files: task.hasFiles ?? false,
        quote_id: task.quoteId,
        design_deadline: task.designDeadline ?? null,
        deadline: task.designDeadline ?? null,
        assignee_user_id: task.assigneeUserId ?? null,
        assigned_at: task.assignedAt ?? null,
        estimate_minutes: estimateMinutes,
        estimate_set_at: estimateSetAt,
        estimated_by_user_id: estimatedByUserId,
      };

      // Запис зі звіркою: хто перший, той і змінив рядок (designStatusIdempotency.ts).
      const { applied } = await applyDesignStatusWrite(
        supabase.from("activity_log").update({ metadata: nextMetadata as Json }).eq("id", task.id).eq("team_id", effectiveTeamId),
        readStatusWitness(liveMetadata)
      );
      if (!applied) return;

      setTask((prev) => (prev ? { ...prev, metadata: nextMetadata } : prev));

      if (shouldPauseTimerForStatusChange(previousStatus, nextStatus)) {
        await handlePauseTimer({ silent: true, allUsers: true });
      }

      // Дзеркало канбану: узяв задачу в роботу — таймер стартує сам. Правило
      // спільне (designTimerStatusRules), щоб дві сторінки не розійшлися.
      if (
        shouldStartTimerForStatusChange({
          previousStatus,
          nextStatus,
          actorUserId: userId,
          assigneeUserId: task.assigneeUserId,
          collaboratorUserIds: getDesignTaskCollaboratorIds(task.metadata, task.assigneeUserId),
        })
      ) {
        try {
          await startDesignTaskTimer({
            teamId: effectiveTeamId,
            taskId: task.id,
            userId: userId as string,
            changeRequestId: pickNewestChangeRequestId(liveMetadata ?? task.metadata),
          });
          await loadTimerSummary(task.id);
        } catch (timerError) {
          const message = getErrorMessage(timerError, "");
          if (!/вже запущено/i.test(message)) {
            toast.error("Статус змінено, але таймер не запустився", { description: message });
          }
        }
      }

      const actorLabel = userId ? getMemberLabel(userId) : "System";
      try {
        if (options?.estimateMinutes != null) {
          await logDesignTaskActivity({
            teamId: effectiveTeamId,
            designTaskId: task.id,
            quoteId: task.quoteId,
            userId,
            actorName: actorLabel,
            action: "design_task_estimate",
            title: `Естімейт: ${formatEstimateMinutes(options.estimateMinutes)}`,
            metadata: {
              source: "design_task_estimate",
              estimate_minutes: options.estimateMinutes,
            },
          });
        }
        await logDesignTaskActivity({
          teamId: effectiveTeamId,
          designTaskId: task.id,
          quoteId: task.quoteId,
          userId,
          actorName: actorLabel,
          action: "design_task_status",
          title: `Статус: ${statusLabels[previousStatus] ?? previousStatus} → ${statusLabels[nextStatus] ?? nextStatus}${acceptedWithout.titleSuffix}`,
          metadata: {
            source: "design_task_status",
            from_status: previousStatus,
            to_status: nextStatus,
            assignee_user_id: task.assigneeUserId ?? null,
            design_task_type: task.designTaskType ?? null,
            ...acceptedWithout.metadata,
          },
        });
        await loadHistory();
      } catch (logError) {
        console.warn("Failed to log design task status event", logError);
      }
      try {
        await notifyQuoteInitiatorOnDesignStatusChange({
          quoteId: task.quoteId,
          designTaskId: task.id,
          toStatus: nextStatus,
          actorUserId: userId ?? null,
          taskLabel: task.title ?? null,
        });
        await notifyDesignTaskCollaboratorsOnStatusChange({
          designTaskId: task.id,
          taskLabel: `#${getTaskDisplayNumber(task)}`,
          toStatus: nextStatus,
          actorUserId: userId ?? null,
          actorName: actorLabel,
          collaboratorUserIds: taskCollaborators.map((entry) => entry.userId),
        });
      } catch (notifyError) {
        console.warn("Failed to notify quote initiator about design status change", notifyError);
      }

      toast.success(`Статус оновлено: ${statusLabels[nextStatus]}`);
    } catch (e: unknown) {
      setTask(previousTask);
      const message = getErrorMessage(e, "Не вдалося змінити статус");
      toast.error(message);
    } finally {
      setStatusSaving(null);
    }
  };

  // «Моя версія готова» / «Ще не готово» (REQ-365) — див. designerReadyAction.ts.
  const setMyDesignerReady = async (ready: boolean) => {
    if (!task || !effectiveTeamId || !userId || !ensureCanEdit()) return;
    if (!designerReadiness.required || !designerReadiness.designerIds.includes(userId)) return;
    setDesignerReadySaving(true);
    try {
      await runDesignerReadyAction({
        task, teamId: effectiveTeamId, userId, ready, getMemberLabel, loadHistory,
        onMetadata: (metadata) => setTask((prev) => (prev ? { ...prev, metadata } : prev)),
        pauseOwnTimer: async () => { if (isOwnTimerRunning) await handlePauseTimer({ silent: true }); },
        moveToReady: () => updateTaskStatus("pm_review", { viaReadiness: true }),
      });
    } catch (e: unknown) {
      toast.error(getErrorMessage(e, "Не вдалося зберегти"));
    } finally {
      setDesignerReadySaving(false);
    }
  };

  const submitRenameDialog = async (nextTitle: string) => {
    if (!task || !effectiveTeamId || !canEditTaskTitle) return;
    if (!ensureCanEdit()) return;

    const normalizedTitle = nextTitle.trim();
    if (!normalizedTitle) {
      setRenameError("Вкажіть назву задачі.");
      return;
    }

    const previousTask = task;
    const previousTitle = previousTask.title?.trim() || "";
    if (previousTitle === normalizedTitle) {
      setTitleEditing(false);
      setRenameError(null);
      return;
    }

    const nextTask = { ...previousTask, title: normalizedTitle };
    setRenameError(null);
    setRenameSaving(true);
    setTask(nextTask);

    try {
      const { error: updateError } = await supabase
        .from("activity_log")
        .update({ title: normalizedTitle })
        .eq("id", previousTask.id)
        .eq("team_id", effectiveTeamId);
      if (updateError) throw updateError;

      const actorLabel = userId ? getMemberLabel(userId) : "System";
      try {
        await logDesignTaskActivity({
          teamId: effectiveTeamId,
          designTaskId: previousTask.id,
          quoteId: previousTask.quoteId,
          userId,
          actorName: actorLabel,
          action: "design_task_title",
          title: `Назва задачі: ${previousTitle || "Без назви"} → ${normalizedTitle}`,
          metadata: {
            source: "design_task_title",
            from_title: previousTitle || null,
            to_title: normalizedTitle,
          },
        });
        await loadHistory();
      } catch (logError) {
        console.warn("Failed to log design task title event", logError);
      }

      if (typeof window !== "undefined" && id) {
        sessionStorage.setItem(
          `design-task-page-cache:${effectiveTeamId}:${id}`,
          JSON.stringify(
            buildDesignTaskPageCachePayload({
              task: nextTask,
              quoteItem,
              productPreviewUrl,
              productZoomPreviewUrl,
              customerAttachmentsLoaded: false,
              designOutputLinks,
              designOutputGroups,
            })
          )
        );
      }
      syncDesignPageCacheTask(effectiveTeamId, nextTask);

      toast.success("Назву задачі оновлено");
      setTitleEditing(false);
    } catch (e: unknown) {
      setTask(previousTask);
      const message = getErrorMessage(e, "Не вдалося оновити назву задачі");
      setRenameError(message);
      toast.error(message);
    } finally {
      setRenameSaving(false);
    }
  };

  const updateTaskDeadline = async (nextDate: Date | null, nextTime?: string) => {
    if (!task || !effectiveTeamId) return;
    if (!ensureCanEdit()) return;
    const previousDeadline = task.designDeadline ?? null;
    const rawTime = (nextTime ?? deadlineTime).trim();
    const normalizedTime = isValidDeadlineTime(rawTime) ? rawTime : "12:00";
    const nextDeadline = nextDate ? `${format(nextDate, "yyyy-MM-dd")}T${normalizedTime}:00` : null;
    if (previousDeadline === nextDeadline) return;

    const nextMetadata: Record<string, unknown> = {
      ...(task.metadata ?? {}),
      status: task.status,
      deadline_updated_at: new Date().toISOString(),
      methods_count: task.methodsCount ?? 0,
      has_files: task.hasFiles ?? false,
      quote_id: task.quoteId,
      design_deadline: nextDeadline,
      deadline: nextDeadline,
      assignee_user_id: task.assigneeUserId ?? null,
      assigned_at: task.assignedAt ?? null,
      estimate_minutes: getTaskEstimateMinutes(task),
      estimate_set_at: (task.metadata ?? {}).estimate_set_at ?? null,
      estimated_by_user_id: (task.metadata ?? {}).estimated_by_user_id ?? null,
    };

    const previousTask = task;
    setDeadlineSaving(true);
    setTask((prev) =>
      prev
        ? {
            ...prev,
            designDeadline: nextDeadline,
            metadata: nextMetadata,
          }
        : prev
    );

    try {
      const { error: updateError } = await supabase
        .from("activity_log")
        .update({ metadata: nextMetadata as Json })
        .eq("id", task.id)
        .eq("team_id", effectiveTeamId);
      if (updateError) throw updateError;

      const actorLabel = userId ? getMemberLabel(userId) : "System";
      try {
        await logDesignTaskActivity({
          teamId: effectiveTeamId,
          designTaskId: task.id,
          quoteId: task.quoteId,
          userId,
          actorName: actorLabel,
          action: "design_task_deadline",
          title: `Дедлайн: ${formatDeadlineDateTime(previousDeadline)} → ${formatDeadlineDateTime(nextDeadline)}`,
          metadata: {
            source: "design_task_deadline",
            from_deadline: previousDeadline,
            to_deadline: nextDeadline,
          },
        });
        await loadHistory();
      } catch (logError) {
        console.warn("Failed to log design task deadline event", logError);
      }

      toast.success(nextDeadline ? `Дедлайн оновлено: ${formatDeadlineDateTime(nextDeadline)}` : "Дедлайн очищено");
    } catch (e: unknown) {
      setTask(previousTask);
      const message = getErrorMessage(e, "Не вдалося оновити дедлайн");
      toast.error(message);
    } finally {
      setDeadlineSaving(false);
      setHeaderDeadlinePopoverOpen(false);
    }
  };

  // Умови оплати креативу вантажимо лише для задач типу «Креатив» — решті вони не потрібні.
  useEffect(() => {
    let cancelled = false;
    if (task?.designTaskType !== "creative" || !userId) return;
    (async () => {
      const workspaceId = await resolveWorkspaceId(userId);
      if (!workspaceId || cancelled) return;
      const defaults = await loadPayDefaults(workspaceId);
      if (!defaults || cancelled) return;
      setCreativePayDefaults({ percent: defaults.creativePercent, minCost: defaults.minCreativeCost });
    })().catch(() => {
      // Немає доступу до payroll-дефолтів — прев'ю суми просто не показуємо.
    });
    return () => {
      cancelled = true;
    };
  }, [task?.designTaskType, userId]);

  /** Платний/безкоштовний креатив + вартість проєкту. Пише менеджер. */
  const applyCreativePay = async (next: { paid: boolean; projectCost: number | null }) => {
    if (!task || !effectiveTeamId || creativePaySaving) return;
    if (!ensureCanEdit()) return;

    const nextMetadata: Record<string, unknown> = {
      ...(task.metadata ?? {}),
      design_creative_paid: next.paid,
      design_creative_project_cost: next.paid ? next.projectCost : null,
    };
    const previousTask = task;
    setCreativePaySaving(true);
    setTask((prev) => (prev ? { ...prev, metadata: nextMetadata } : prev));

    try {
      const { error: updateError } = await supabase
        .from("activity_log")
        .update({ metadata: nextMetadata as Json })
        .eq("id", task.id)
        .eq("team_id", effectiveTeamId);
      if (updateError) throw updateError;

      const actorLabel = userId ? getMemberLabel(userId) : "System";
      await logDesignTaskActivity({
        teamId: effectiveTeamId,
        designTaskId: task.id,
        quoteId: task.quoteId,
        userId,
        actorName: actorLabel,
        action: "design_task_event",
        title: next.paid
          ? `Креатив: платний, ${Math.round(next.projectCost ?? 0).toLocaleString("uk-UA")} ₴`
          : "Креатив: безкоштовний",
        metadata: {
          source: "design_creative_pay",
          design_creative_paid: next.paid,
          design_creative_project_cost: next.projectCost,
        },
      }).catch(() => {
        // Лог — допоміжний; сама зміна вже збережена.
      });
      toast.success(next.paid ? "Креатив позначено платним" : "Креатив позначено безкоштовним");
    } catch (saveError) {
      console.error("Failed to save creative pay", saveError);
      setTask(previousTask);
      toast.error("Не вдалося зберегти оплату креативу");
    } finally {
      setCreativePaySaving(false);
    }
  };

  const applyTaskType = async (nextType: DesignTaskType) => {
    if (!task || !effectiveTeamId || typeSaving) return;
    if (!ensureCanEdit()) return;
    if (task.designTaskType === nextType) {
      setHeaderTypePopoverOpen(false);
      return;
    }

    const previousType = task.designTaskType ?? null;
    const previousLabel = previousType ? DESIGN_TASK_TYPE_LABELS[previousType] : "Не вказано";
    const nextLabel = DESIGN_TASK_TYPE_LABELS[nextType];
    const nextMetadata: Record<string, unknown> = {
      ...(task.metadata ?? {}),
      design_task_type: nextType,
    };

    const previousTask = task;
    setTypeSaving(true);
    setTask((prev) => (prev ? { ...prev, designTaskType: nextType, metadata: nextMetadata } : prev));

    try {
      const { error: updateError } = await supabase
        .from("activity_log")
        .update({ metadata: nextMetadata as Json })
        .eq("id", task.id)
        .eq("team_id", effectiveTeamId);
      if (updateError) throw updateError;

      const actorLabel = userId ? getMemberLabel(userId) : "System";
      try {
        await logDesignTaskActivity({
          teamId: effectiveTeamId,
          designTaskId: task.id,
          quoteId: task.quoteId,
          userId,
          actorName: actorLabel,
          action: "design_task_type",
          title: `Тип задачі: ${previousLabel} → ${nextLabel}`,
          metadata: {
            source: "design_task_type",
            from_design_task_type: previousType,
            to_design_task_type: nextType,
          },
        });
        await loadHistory();
      } catch (logError) {
        console.warn("Failed to log design task type update", logError);
      }

      toast.success(`Тип задачі оновлено: ${nextLabel}`);
      setHeaderTypePopoverOpen(false);
    } catch (e: unknown) {
      setTask(previousTask);
      const message = getErrorMessage(e, "Не вдалося оновити тип задачі");
      toast.error(message);
    } finally {
      setTypeSaving(false);
    }
  };

  const applyDeadlineDraft = () => {
    const normalizedTime = isValidDeadlineTime(deadlineTime.trim()) ? deadlineTime.trim() : "12:00";
    setDeadlineTime(normalizedTime);
    void updateTaskDeadline(deadlineDraftDate ?? null, normalizedTime);
  };

  const saveDesignBrief = async () => {
    if (!task || !effectiveTeamId || briefSaving) return;
    if (!ensureCanEdit()) return;
    // «Записати документ»: block until required fields are filled, and highlight
    // what's missing (auto-open the deadline popover for a stale-round deadline).
    if (documentBlockers.length > 0) {
      if (deadlineStaleForRound) {
        setDeadlineDraftDate(toLocalDate(task.designDeadline));
        const match = (task.designDeadline ?? null)?.match(/t(\d{2}):(\d{2})/i);
        setDeadlineTime(match ? `${match[1]}:${match[2]}` : "12:00");
        // Пікер дедлайну на сторінці рівно один — у шапці. Раніше тут
        // відкривався окремий `deadlinePopoverOpen`, якого немає в розмітці:
        // тост про дедлайн з'являвся, а панель — ні, і людину відправляли
        // шукати її самотужки.
        openDeadlinePickerForGate();
      }
      toast.error(`Заповніть обовʼязкові поля: ${documentBlockers.join(", ")}.`);
      return;
    }
    const nextBrief = briefDraft.trim() ? briefDraft.trim() : null;
    const previousBrief = activeBriefVersion?.brief ?? task.designBrief ?? null;
    if ((previousBrief ?? null) === (nextBrief ?? null)) {
      setBriefDirty(false);
      setBriefInlineEditing(false);
      return;
    }

    const nowIso = new Date().toISOString();
    const actorLabel = userId ? getMemberLabel(userId) : "System";
    const baselineVersions =
      briefVersions.length > 0
        ? briefVersions
        : previousBrief !== null
          ? [
              {
                id: crypto.randomUUID(),
                version: 1,
                brief: previousBrief,
                created_at: task.createdAt ?? nowIso,
                created_by: null,
                created_by_label: "System",
                change_request_id: null,
                note: "Initial brief",
              } satisfies DesignBriefVersion,
            ]
          : [];
    const nextVersionNumber =
      baselineVersions.reduce((max, row) => Math.max(max, row.version), 0) + 1;
    const nextVersion: DesignBriefVersion = {
      id: crypto.randomUUID(),
      version: nextVersionNumber,
      brief: nextBrief,
      created_at: nowIso,
      created_by: userId ?? null,
      created_by_label: actorLabel,
      change_request_id: newestChangeRequestId,
      note: "Manual update",
    };
    const nextVersions = [...baselineVersions, nextVersion];

    const nextMetadata: Record<string, unknown> = {
      ...(task.metadata ?? {}),
      design_brief: nextBrief,
      design_brief_versions: nextVersions,
      design_brief_active_version_id: nextVersion.id,
    };

    const previousTask = task;
    setBriefSaving(true);
    setTask((prev) =>
      prev
        ? {
            ...prev,
            designBrief: nextBrief,
            metadata: nextMetadata,
          }
        : prev
    );

    try {
      const { error: updateError } = await supabase
        .from("activity_log")
        .update({ metadata: nextMetadata as Json })
        .eq("id", task.id)
        .eq("team_id", effectiveTeamId);
      if (updateError) throw updateError;

      // У прорахунок — лише ТЗ єдиної задачі: інакше ТЗ однієї позиції стає ТЗ усіх (REQ-330).
      if (isUuid(task.quoteId) && (await countQuoteDesignTasksSafe(effectiveTeamId, task.quoteId)) === 1) {
        const { error: quoteBriefError } = await supabase
          .schema("tosho")
          .from("quotes")
          .update({ design_brief: nextBrief })
          .eq("id", task.quoteId);

        if (
          quoteBriefError &&
          /column/i.test(quoteBriefError.message ?? "") &&
          /design_brief/i.test(quoteBriefError.message ?? "")
        ) {
          const { error: quoteFallbackError } = await supabase
            .schema("tosho")
            .from("quotes")
            .update({ comment: nextBrief })
          .eq("id", task.quoteId);
          if (quoteFallbackError) throw quoteFallbackError;
        } else if (quoteBriefError) {
          throw quoteBriefError;
        }
      }

      try {
        await logDesignTaskActivity({
          teamId: effectiveTeamId,
          designTaskId: task.id,
          quoteId: task.quoteId,
          userId,
          actorName: actorLabel,
          action: "design_task_brief_version",
          title: `Оновлено ТЗ: v${nextVersion.version}`,
          metadata: {
            source: "design_task_brief_version",
            from_brief: previousBrief,
            to_brief: nextBrief,
            brief_version: nextVersion.version,
            brief_version_id: nextVersion.id,
          },
        });
        await loadHistory();
      } catch (logError) {
        console.warn("Failed to log design task brief event", logError);
      }

      setBriefDirty(false);
      setBriefInlineEditing(false);
      toast.success(`ТЗ оновлено до v${nextVersion.version}`);
    } catch (e: unknown) {
      setTask(previousTask);
      const message = getErrorMessage(e, "Не вдалося оновити ТЗ");
      toast.error(message);
    } finally {
      setBriefSaving(false);
    }
  };

  // Автозбереження перед віддачею лока. Зберігаємо ЛИШЕ якщо є незбережене:
  // інакше кожне автозвільнення плодило б порожню версію в історії.
  saveBriefBeforeReleaseRef.current = async () => {
    if (!briefDirty || briefSaving) return;
    await saveDesignBrief();
  };


  /** `true` — правка справді поїхала в базу. Навіщо: див. `useChangeRequestGuard`. */
  const createBriefChangeRequest = async (): Promise<boolean> => {
    if (!task || !effectiveTeamId || changeRequestSaving) return false;
    if (!ensureCanEdit()) return false;
    const requestText = changeRequestDraft.trim();
    if (!requestText) {
      toast.error("Опишіть суть правки");
      return false;
    }

    // Правка відкриває НОВИЙ раунд роботи, а раунд «на вчора» не буває: до цього
    // прострочений дедлайн лише горів червоним у шапці й нічого не блокував, тож
    // правки заводили поверх мертвої дати. Тепер він зупиняє надсилання і одразу
    // відкриває пікер — той самий прийом, що вже стоїть на «Записати документ».
    // Критерій навмисно той самий, що й у мітки шапки (`deadlineUrgencyTone`):
    // блокує рівно те, що людина бачить червоним, без другої, невидимої межі.
    const deadlineDate = task.designDeadline ? new Date(task.designDeadline) : null;
    const deadlineUnusable =
      !deadlineDate || Number.isNaN(deadlineDate.getTime()) || deadlineUrgencyTone(deadlineDate) === "danger";
    if (deadlineUnusable) {
      openDeadlinePickerForGate();
      toast.error(
        task.designDeadline
          ? "Дедлайн прострочено — оновіть його, і правка надішлеться"
          : "Спочатку поставте дедлайн для цієї правки"
      );
      return false;
    }

    const actorLabel = userId ? getMemberLabel(userId) : "System";
    const nowIso = new Date().toISOString();

    const nextChangeRequest: DesignBriefChangeRequest = {
      id: crypto.randomUUID(),
      status: "pending",
      request_text: requestText,
      reason: null,
      priority: null,
      impact: null,
      requested_by: userId ?? null,
      requested_by_label: actorLabel,
      requested_at: nowIso,
      decision_at: null,
      decided_by: null,
      decided_by_label: null,
      decision_note: null,
      applied_version_id: null,
      attachments: changeRequestDraftAttachments.length > 0 ? [...changeRequestDraftAttachments] : undefined,
    };
    const nextRequests = [nextChangeRequest, ...briefChangeRequests];
    const previousStatus = task.status;
    const shouldAutoMoveToChanges =
      CHANGE_REQUEST_AUTO_CHANGES_STATUSES.has(previousStatus) &&
      canChangeDesignStatus({
        currentStatus: previousStatus,
        nextStatus: "changes",
        canManageAssignments: canManageDesignStatuses,
        isAssignedToCurrentUser: isAssignedToMe,
      });
    const nextMetadata: Record<string, unknown> = {
      ...(task.metadata ?? {}),
      design_brief_change_requests: nextRequests,
      // Дедлайн щойно пройшов перевірку вище, тож раунд стартує із ЗАБЕЗПЕЧЕНИМ
      // дедлайном. Без цієї позначки `deadlineStaleForRound` одразу після
      // надсилання вважав би його застарілим (оновлений РАНІШЕ за правку) і
      // вимагав би поставити дедлайн удруге поспіль — за секунду після першого.
      deadline_updated_at: nowIso,
      ...(shouldAutoMoveToChanges
        ? {
            status: "changes",
            status_changed_at: nowIso,
            methods_count: task.methodsCount ?? 0,
            has_files: task.hasFiles ?? false,
            quote_id: task.quoteId,
            design_deadline: task.designDeadline ?? null,
            deadline: task.designDeadline ?? null,
            assignee_user_id: task.assigneeUserId ?? null,
            assigned_at: task.assignedAt ?? null,
            estimate_minutes: getTaskEstimateMinutes(task),
            estimate_set_at: ((task.metadata ?? {}).estimate_set_at as string | null | undefined) ?? null,
            estimated_by_user_id: ((task.metadata ?? {}).estimated_by_user_id as string | null | undefined) ?? null,
          }
        : {}),
    };

    setChangeRequestSaving(true);
    if (shouldAutoMoveToChanges) setStatusSaving("changes");
    try {
      const { error: updateError } = await supabase
        .from("activity_log")
        .update({ metadata: nextMetadata as Json })
        .eq("id", task.id)
        .eq("team_id", effectiveTeamId);
      if (updateError) throw updateError;

      setTask((prev) =>
        prev
          ? {
              ...prev,
              status: shouldAutoMoveToChanges ? "changes" : prev.status,
              metadata: nextMetadata,
            }
          : prev
      );

      setChangeRequestDraft("");
      setChangeRequestDraftAttachments([]);
      setChangeRequestOpen(false);
      setChangeRequestContextExpanded(false);

      try {
        await logDesignTaskActivity({
          teamId: effectiveTeamId,
          designTaskId: task.id,
          quoteId: task.quoteId,
          userId,
          actorName: actorLabel,
          action: "design_task_brief_change_request",
          title: "Додано правку до ТЗ",
          metadata: {
            source: "design_task_brief_change_request",
            change_request_id: nextChangeRequest.id,
            status: "pending",
            attachments_count: nextChangeRequest.attachments?.length ?? 0,
          },
        });
        if (shouldAutoMoveToChanges) {
          await logDesignTaskActivity({
            teamId: effectiveTeamId,
            designTaskId: task.id,
            quoteId: task.quoteId,
            userId,
            actorName: actorLabel,
            action: "design_task_status",
            title: `Статус: ${statusLabels[previousStatus] ?? previousStatus} → ${statusLabels.changes}`,
            metadata: {
              source: "design_task_status",
              from_status: previousStatus,
              to_status: "changes",
              assignee_user_id: task.assigneeUserId ?? null,
              design_task_type: task.designTaskType ?? null,
              reason: "brief_change_request",
              change_request_id: nextChangeRequest.id,
            },
          });
        }
        await loadHistory();
      } catch (logError) {
        console.warn("Failed to log design task brief change request event", logError);
      }
      if (shouldAutoMoveToChanges) {
        try {
          await notifyQuoteInitiatorOnDesignStatusChange({
            quoteId: task.quoteId,
            designTaskId: task.id,
            toStatus: "changes",
            actorUserId: userId ?? null,
            taskLabel: task.title ?? null,
          });
          await notifyDesignTaskCollaboratorsOnStatusChange({
            designTaskId: task.id,
            taskLabel: `#${getTaskDisplayNumber(task)}`,
            toStatus: "changes",
            actorUserId: userId ?? null,
            actorName: actorLabel,
            collaboratorUserIds: taskCollaborators.map((entry) => entry.userId),
          });
        } catch (notifyError) {
          console.warn("Failed to notify quote initiator about design status change", notifyError);
        }
      }
      toast.success(shouldAutoMoveToChanges ? "Правку додано, статус оновлено: Правки" : "Правку додано");
      return true;
    } catch (e: unknown) {
      toast.error(getErrorMessage(e, "Не вдалося додати правку"));
      return false;
    } finally {
      setChangeRequestSaving(false);
      if (shouldAutoMoveToChanges) setStatusSaving(null);
    }
  };

  const cancelBriefChangeRequestEdit = () => {
    setChangeRequestEditingId(null);
    setChangeRequestEditDraft("");
  };

  const uploadChangeRequestDraftAttachments = async (files: FileList | File[] | null) => {
    if (!files || files.length === 0 || !task || !effectiveTeamId || !userId) return;
    if (!ensureCanEdit()) return;
    setChangeRequestUploading(true);
    try {
      const uploaded: DesignBriefChangeRequestAttachment[] = [];
      for (const file of Array.from(files)) {
        const safeName = file.name.replace(/[^\w.-]+/g, "_");
        const baseName = `${Date.now()}-${safeName}`;
        const storagePath = `teams/${effectiveTeamId}/design-brief-changes/${task.id}/draft/${baseName}`;
        try {
          const uploadResult = await uploadAttachmentWithVariants({
            bucket: DESIGN_OUTPUT_BUCKET,
            storagePath,
            file,
            cacheControl: STORAGE_CACHE_CONTROL,
          });
          uploaded.push({
            id: crypto.randomUUID(),
            file_name: file.name,
            file_size: uploadResult.size || file.size,
            mime_type: uploadResult.contentType || file.type || null,
            storage_bucket: DESIGN_OUTPUT_BUCKET,
            storage_path: uploadResult.storagePath,
            uploaded_by: userId,
            created_at: new Date().toISOString(),
          });
        } catch (uploadError) {
          console.warn("Failed to upload change request attachment", uploadError);
          toast.error(`Не вдалося завантажити файл «${file.name}»`);
        }
      }
      if (uploaded.length > 0) {
        setChangeRequestDraftAttachments((prev) => [...prev, ...uploaded]);
      }
    } finally {
      setChangeRequestUploading(false);
      if (changeRequestFileInputRef.current) changeRequestFileInputRef.current.value = "";
    }
  };

  const removeChangeRequestDraftAttachment = async (attachment: DesignBriefChangeRequestAttachment) => {
    setChangeRequestDraftAttachments((prev) => prev.filter((entry) => entry.id !== attachment.id));
    try {
      await removeAttachmentWithVariants(attachment.storage_bucket, attachment.storage_path);
    } catch (error) {
      console.warn("Failed to remove change request draft attachment from storage", error);
    }
  };

  const persistChangeRequests = async (
    nextRequests: DesignBriefChangeRequest[],
    options?: { extraMetadata?: Record<string, unknown> }
  ) => {
    if (!task || !effectiveTeamId) throw new Error("task is not loaded");
    const nextMetadata: Record<string, unknown> = {
      ...(task.metadata ?? {}),
      design_brief_change_requests: nextRequests,
      ...(options?.extraMetadata ?? {}),
    };
    const { error: updateError } = await supabase
      .from("activity_log")
      .update({ metadata: nextMetadata as Json })
      .eq("id", task.id)
      .eq("team_id", effectiveTeamId);
    if (updateError) throw updateError;
    setTask((prev) => (prev ? { ...prev, metadata: nextMetadata } : prev));
    return nextMetadata;
  };

  const toggleChangeRequestReaction = async (requestId: string, emoji: string) => {
    if (!task || !effectiveTeamId || !userId) return;
    if (!ensureCanEdit()) return;
    const target = briefChangeRequests.find((entry) => entry.id === requestId);
    if (!target) return;
    const reactionKey = `${requestId}:${emoji}`;
    if (changeRequestReactionTogglingKey === reactionKey) return;

    const actorLabel = getMemberLabel(userId);
    const currentReactions = target.reactions ?? [];
    const existingIndex = currentReactions.findIndex(
      (entry) => entry.user_id === userId && entry.emoji === emoji
    );
    const nextReactions =
      existingIndex >= 0
        ? currentReactions.filter((_, idx) => idx !== existingIndex)
        : [
            ...currentReactions,
            {
              user_id: userId,
              user_label: actorLabel,
              emoji,
              created_at: new Date().toISOString(),
            },
          ];
    const nextRequests = briefChangeRequests.map((entry) =>
      entry.id === requestId ? { ...entry, reactions: nextReactions } : entry
    );

    const isAdding = existingIndex < 0;
    const reactorAlreadyHasReaction = currentReactions.some((entry) => entry.user_id === userId);
    const recipientUserId = target.requested_by ?? null;
    const shouldNotify =
      isAdding && !reactorAlreadyHasReaction && recipientUserId && recipientUserId !== userId;

    setChangeRequestReactionTogglingKey(reactionKey);
    try {
      await persistChangeRequests(nextRequests);
      if (shouldNotify && recipientUserId) {
        try {
          const previewText = target.request_text.length > 80
            ? `${target.request_text.slice(0, 80)}…`
            : target.request_text;
          await notifyUsers({
            userIds: [recipientUserId],
            title: `${actorLabel} відреагував ${emoji} на вашу правку`,
            body: previewText,
            href: `/design/${task.id}`,
            type: "info",
          });
        } catch (notifyError) {
          console.warn("Failed to notify change request author about reaction", notifyError);
        }
      }
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, "Не вдалося оновити реакцію"));
    } finally {
      setChangeRequestReactionTogglingKey(null);
    }
  };

  const deleteBriefChangeRequest = async (request: DesignBriefChangeRequest) => {
    if (!task || !effectiveTeamId || changeRequestDeletingId) return;
    if (!ensureCanEdit()) return;
    const isOwn = Boolean(request.requested_by && userId === request.requested_by);
    const isNewest = request.id === newestChangeRequestId;
    if (!(isOwn && isNewest) && !canEditBriefChangeRequests) {
      toast.error(
        isOwn
          ? "Видалити можна лише найновішу правку."
          : "Недостатньо прав для видалення правки"
      );
      return;
    }
    const nextRequests = briefChangeRequests.filter((entry) => entry.id !== request.id);
    setChangeRequestDeletingId(request.id);
    try {
      await persistChangeRequests(nextRequests);
      const attachments = request.attachments ?? [];
      await Promise.allSettled(
        attachments.map((attachment) =>
          removeAttachmentWithVariants(attachment.storage_bucket, attachment.storage_path)
        )
      );
      const actorLabel = userId ? getMemberLabel(userId) : "System";
      try {
        await logDesignTaskActivity({
          teamId: effectiveTeamId,
          designTaskId: task.id,
          quoteId: task.quoteId,
          userId,
          actorName: actorLabel,
          action: "design_task_brief_change_request",
          title: "Правку видалено",
          metadata: {
            source: "design_task_brief_change_request_delete",
            change_request_id: request.id,
          },
        });
        await loadHistory();
      } catch (logError) {
        console.warn("Failed to log change request delete", logError);
      }
      toast.success("Правку видалено");
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, "Не вдалося видалити правку"));
    } finally {
      setChangeRequestDeletingId(null);
    }
  };

  const closeDiscardDialog = () => setDiscardDialog((prev) => ({ ...prev, open: false }));


  const startBriefChangeRequestEdit = (request: DesignBriefChangeRequest) => {
    const isOwn = Boolean(request.requested_by && userId && request.requested_by === userId);
    const isNewest = request.id === newestChangeRequestId;
    if ((!(isOwn && isNewest) && !canEditBriefChangeRequests) || designTaskLockedByOther) return;
    setChangeRequestOpen(false);
    setChangeRequestEditingId(request.id);
    setChangeRequestEditDraft(request.request_text);
  };

  const saveBriefChangeRequestEdit = async (requestId: string) => {
    if (!task || !effectiveTeamId || changeRequestEditSavingId) return;
    if (!ensureCanEdit()) return;

    const previousRequest = briefChangeRequests.find((request) => request.id === requestId);
    if (!previousRequest) {
      toast.error("Правку не знайдено");
      cancelBriefChangeRequestEdit();
      return;
    }

    const isOwn = Boolean(
      previousRequest.requested_by && userId && previousRequest.requested_by === userId
    );
    const isNewest = previousRequest.id === newestChangeRequestId;
    if (!(isOwn && isNewest) && !canEditBriefChangeRequests) {
      toast.error(
        isOwn
          ? "Редагувати можна лише найновішу правку."
          : "Недостатньо прав для редагування правки"
      );
      return;
    }

    const nextText = changeRequestEditDraft.trim();
    if (!nextText) {
      toast.error("Правка не може бути порожньою");
      return;
    }
    if (nextText === previousRequest.request_text) {
      cancelBriefChangeRequestEdit();
      return;
    }

    const nowIso = new Date().toISOString();
    const actorLabel = userId ? getMemberLabel(userId) : "System";
    const nextRequests: DesignBriefChangeRequest[] = briefChangeRequests.map((request) =>
      request.id === requestId
        ? {
            ...request,
            request_text: nextText,
            edited_at: nowIso,
            edited_by: userId ?? null,
            edited_by_label: actorLabel,
          }
        : request
    );
    const nextMetadata: Record<string, unknown> = {
      ...(task.metadata ?? {}),
      design_brief_change_requests: nextRequests,
    };

    const previousTask = task;
    setChangeRequestEditSavingId(requestId);
    setTask((prev) => (prev ? { ...prev, metadata: nextMetadata } : prev));

    try {
      const { error: updateError } = await supabase
        .from("activity_log")
        .update({ metadata: nextMetadata as Json })
        .eq("id", task.id)
        .eq("team_id", effectiveTeamId);
      if (updateError) throw updateError;

      try {
        await logDesignTaskActivity({
          teamId: effectiveTeamId,
          designTaskId: task.id,
          quoteId: task.quoteId,
          userId,
          actorName: actorLabel,
          action: "design_task_brief_change_request",
          title: "Оновлено правку до ТЗ",
          metadata: {
            source: "design_task_brief_change_request_edit",
            change_request_id: requestId,
            from_request_text: previousRequest.request_text,
            to_request_text: nextText,
          },
        });
        await loadHistory();
      } catch (logError) {
        console.warn("Failed to log design task brief change request edit", logError);
      }

      cancelBriefChangeRequestEdit();
      toast.success("Правку оновлено");
    } catch (e: unknown) {
      setTask(previousTask);
      toast.error(getErrorMessage(e, "Не вдалося оновити правку"));
    } finally {
      setChangeRequestEditSavingId(null);
    }
  };

  const applyAssignee = async (nextAssigneeUserId: string | null, options?: { estimateMinutes?: number }) => {
    if (!task || !effectiveTeamId || !canManageAssignments) return;
    if (!ensureCanEdit()) return;
    if (nextAssigneeUserId === task.assigneeUserId) return;
    const existingEstimateMinutes = getTaskEstimateMinutes(task);
    if (nextAssigneeUserId && !existingEstimateMinutes && !options?.estimateMinutes) {
      requestEstimateDialog({ mode: "assign", nextAssigneeUserId });
      return;
    }

    const previousAssignee = task.assigneeUserId ?? null;
    const previousAssigneeLabel = getMemberLabel(previousAssignee);
    const nextAssigneeLabel = getMemberLabel(nextAssigneeUserId);
    const nextAssignedAt = nextAssigneeUserId ? new Date().toISOString() : null;
    const estimateMinutes = options?.estimateMinutes ?? existingEstimateMinutes;
    const estimateSetAt =
      options?.estimateMinutes != null
        ? new Date().toISOString()
        : ((task.metadata ?? {}).estimate_set_at as string | null | undefined) ?? null;
    const estimatedByUserId =
      options?.estimateMinutes != null
        ? (userId ?? null)
        : ((task.metadata ?? {}).estimated_by_user_id as string | null | undefined) ?? null;
    const collaboratorUserIds = getDesignTaskCollaboratorIds(task.metadata, task.assigneeUserId).filter(
      (value) => value !== nextAssigneeUserId
    );
    const nextMetadata = withDesignTaskCollaboratorMetadata(
      {
        ...(task.metadata ?? {}),
        status: task.status,
        methods_count: task.methodsCount ?? 0,
        has_files: task.hasFiles ?? false,
        quote_id: task.quoteId,
        design_deadline: task.designDeadline ?? null,
        deadline: task.designDeadline ?? null,
        assignee_user_id: nextAssigneeUserId,
        assigned_at: nextAssignedAt,
        estimate_minutes: estimateMinutes,
        estimate_set_at: estimateSetAt,
        estimated_by_user_id: estimatedByUserId,
      },
      collaboratorUserIds,
      {
        assigneeUserId: nextAssigneeUserId,
        resolveLabel: getMemberLabel,
        resolveAvatar: getMemberAvatar,
      }
    );

    const previousTask = task;
    setAssigningMemberId(nextAssigneeUserId ?? "__clear__");
    setTask((prev) =>
      prev
        ? {
            ...prev,
            assigneeUserId: nextAssigneeUserId,
            assignedAt: nextAssignedAt,
            metadata: nextMetadata,
          }
        : prev
    );
    setDesignQueueTasks((prev) =>
      prev.map((queueTask) =>
        queueTask.id === task.id
          ? {
              ...queueTask,
              assigneeUserId: nextAssigneeUserId,
              assignedAt: nextAssignedAt,
              metadata: nextMetadata,
            }
          : queueTask
      )
    );

    try {
      const query = supabase
        .from("activity_log")
        .update({ metadata: nextMetadata as Json })
        .eq("id", task.id)
        .eq("team_id", effectiveTeamId);
      const { error: updateError } = await query;
      if (updateError) throw updateError;

      if (previousAssignee !== nextAssigneeUserId) {
        await handlePauseTimer({ silent: true, allUsers: true });
      }

      const actorLabel = userId ? getMemberLabel(userId) : "System";
      try {
        if (options?.estimateMinutes != null) {
          await logDesignTaskActivity({
            teamId: effectiveTeamId,
            designTaskId: task.id,
            quoteId: task.quoteId,
            userId,
            actorName: actorLabel,
            action: "design_task_estimate",
            title: `Естімейт: ${formatEstimateMinutes(options.estimateMinutes)}`,
            metadata: {
              source: "design_task_estimate",
              estimate_minutes: options.estimateMinutes,
            },
          });
        }
        await logDesignTaskActivity({
          teamId: effectiveTeamId,
          designTaskId: task.id,
          quoteId: task.quoteId,
          userId,
          actorName: actorLabel,
          action: "design_task_assignment",
          title: nextAssigneeUserId
            ? `Призначено виконавця: ${nextAssigneeLabel}`
            : `Знято виконавця (${previousAssigneeLabel})`,
          metadata: {
            source: "design_task_assignment",
            from_assignee_user_id: previousAssignee,
            from_assignee_label: previousAssigneeLabel,
            to_assignee_user_id: nextAssigneeUserId,
            to_assignee_label: nextAssigneeUserId ? nextAssigneeLabel : null,
            collaborator_user_ids: collaboratorUserIds,
          },
        });
      } catch (logError) {
        console.warn("Failed to log design task assignment event", logError);
      }

      const isLinkedQuoteTask = isUuid(task.quoteId);
      const taskLabel = isLinkedQuoteTask
        ? `#${getTaskDisplayNumber(task)}`
        : `«${task.title ?? getTaskDisplayNumber(task)}»`;
      try {
        if (nextAssigneeUserId && nextAssigneeUserId !== userId) {
          await notifyUsers({
            userIds: [nextAssigneeUserId],
            title: "Вас призначено на дизайн-задачу",
            body: isLinkedQuoteTask
              ? `${actorLabel} призначив(ла) вас на задачу по прорахунку ${taskLabel}.`
              : `${actorLabel} призначив(ла) вас на дизайн-задачу ${taskLabel}.`,
            href: `/design/${task.id}`,
            type: "info",
          });
        }
        if (previousAssignee && previousAssignee !== userId && previousAssignee !== nextAssigneeUserId) {
          await notifyUsers({
            userIds: [previousAssignee],
            title: "Вас знято з дизайн-задачі",
            body: isLinkedQuoteTask
              ? `${actorLabel} зняв(ла) вас із задачі по прорахунку ${taskLabel}.`
              : `${actorLabel} зняв(ла) вас із дизайн-задачі ${taskLabel}.`,
            href: `/design/${task.id}`,
            type: "warning",
          });
        }
      } catch (notifyError) {
        console.warn("Failed to send design task assignment notification", notifyError);
      }

      await loadHistory();
      toast.success(nextAssigneeUserId ? `Виконавця змінено: ${getMemberLabel(nextAssigneeUserId)}` : "Виконавця знято");
    } catch (e: unknown) {
      setTask(previousTask);
      setDesignQueueTasks((prev) => prev.map((queueTask) => (queueTask.id === previousTask.id ? previousTask : queueTask)));
      const message = getErrorMessage(e, "Не вдалося оновити виконавця");
      toast.error(message);
    } finally {
      setAssigningMemberId(null);
    }
  };

  const updateCollaborators = async (nextCollaboratorUserIds: string[]) => {
    if (!task || !effectiveTeamId || collaboratorSaving || !canManageAssignments) return;
    if (!ensureCanEdit()) return;

    const previousCollaboratorIds = getDesignTaskCollaboratorIds(task.metadata, task.assigneeUserId);
    const normalizedNextIds = Array.from(new Set(nextCollaboratorUserIds.filter(Boolean))).filter(
      (value) => value !== task.assigneeUserId
    );

    if (
      previousCollaboratorIds.length === normalizedNextIds.length &&
      previousCollaboratorIds.every((value, index) => value === normalizedNextIds[index])
    ) {
      return;
    }

    const previousTask = task;
    const nextMetadata = withDesignTaskCollaboratorMetadata(task.metadata, normalizedNextIds, {
      assigneeUserId: task.assigneeUserId,
      resolveLabel: getMemberLabel,
      resolveAvatar: getMemberAvatar,
    });

    const addedUserIds = normalizedNextIds.filter((value) => !previousCollaboratorIds.includes(value));
    const removedUserIds = previousCollaboratorIds.filter((value) => !normalizedNextIds.includes(value));

    setCollaboratorSaving(true);
    setTask((prev) => (prev ? { ...prev, metadata: nextMetadata } : prev));
    setDesignQueueTasks((prev) =>
      prev.map((queueTask) => (queueTask.id === task.id ? { ...queueTask, metadata: nextMetadata } : queueTask))
    );

    try {
      const { error: updateError } = await supabase
        .from("activity_log")
        .update({ metadata: nextMetadata as Json })
        .eq("id", task.id)
        .eq("team_id", effectiveTeamId);
      if (updateError) throw updateError;

      const actorLabel = userId ? getMemberLabel(userId) : "System";
      try {
        const addedLabels = addedUserIds.map((value) => getMemberLabel(value));
        const removedLabels = removedUserIds.map((value) => getMemberLabel(value));
        await logDesignTaskActivity({
          teamId: effectiveTeamId,
          designTaskId: task.id,
          quoteId: task.quoteId,
          userId,
          actorName: actorLabel,
          action: "design_task_collaborators",
          title:
            addedLabels.length > 0 && removedLabels.length > 0
              ? `Співвиконавці: +${addedLabels.join(", ")} · -${removedLabels.join(", ")}`
              : addedLabels.length > 0
                ? `Додано співвиконавців: ${addedLabels.join(", ")}`
                : `Знято співвиконавців: ${removedLabels.join(", ")}`,
          metadata: {
            source: "design_task_collaborators",
            from_collaborator_user_ids: previousCollaboratorIds,
            to_collaborator_user_ids: normalizedNextIds,
          },
        });
        await notifyDesignTaskCollaboratorsChanged({
          designTaskId: task.id,
          actorUserId: userId ?? null,
          actorName: actorLabel,
          taskLabel: `#${getTaskDisplayNumber(task)}`,
          addedUserIds,
          removedUserIds,
        });
        await loadHistory();
      } catch (logError) {
        console.warn("Failed to log design task collaborator update", logError);
      }

      toast.success(
        normalizedNextIds.length > 0
          ? `Співвиконавців оновлено: ${normalizedNextIds.length}`
          : "Співвиконавців очищено"
      );
    } catch (e: unknown) {
      setTask(previousTask);
      setDesignQueueTasks((prev) => prev.map((queueTask) => (queueTask.id === previousTask.id ? previousTask : queueTask)));
      const message = getErrorMessage(e, "Не вдалося оновити співвиконавців");
      toast.error(message);
    } finally {
      setCollaboratorSaving(false);
    }
  };

  const applyManager = async (nextManagerUserId: string | null) => {
    if (!task || !effectiveTeamId || managerSaving) return;
    if (!ensureCanEdit()) return;
    const previousManagerUserId =
      typeof task.metadata?.manager_user_id === "string" && task.metadata.manager_user_id
        ? (task.metadata.manager_user_id as string)
        : null;
    if (previousManagerUserId === nextManagerUserId) return;

    const previousManagerLabel =
      (typeof task.metadata?.manager_label === "string" && task.metadata.manager_label.trim()) ||
      (previousManagerUserId ? getMemberLabel(previousManagerUserId) : "Не вказано");
    const nextManagerLabel = nextManagerUserId ? getMemberLabel(nextManagerUserId) : "Не вказано";
    const ownerRole = getTaskOwnerRole(task.metadata, task.creatorUserId ?? null, memberRoleById);
    const roleLabel = ownerRole === "designer" ? "Дизайнер" : "Менеджер";
    const roleLabelLower = ownerRole === "designer" ? "дизайнера" : "менеджера";
    const nextMetadata: Record<string, unknown> = {
      ...(task.metadata ?? {}),
      manager_user_id: nextManagerUserId,
      manager_label: nextManagerUserId ? nextManagerLabel : null,
    };

    const previousTask = task;
    setManagerSaving(true);
    setTask((prev) => (prev ? { ...prev, metadata: nextMetadata } : prev));

    try {
      const { error: updateError } = await supabase
        .from("activity_log")
        .update({ metadata: nextMetadata as Json })
        .eq("id", task.id)
        .eq("team_id", effectiveTeamId);
      if (updateError) throw updateError;

      const actorLabel = userId ? getMemberLabel(userId) : "System";
      try {
        await logDesignTaskActivity({
          teamId: effectiveTeamId,
          designTaskId: task.id,
          quoteId: task.quoteId,
          userId,
          actorName: actorLabel,
          action: "design_task_manager",
          title: `${roleLabel}: ${previousManagerLabel} → ${nextManagerLabel}`,
          metadata: {
            source: "design_task_manager",
            role_label: roleLabel,
            from_manager_user_id: previousManagerUserId,
            from_manager_label: previousManagerLabel,
            to_manager_user_id: nextManagerUserId,
            to_manager_label: nextManagerLabel,
          },
        });
        await loadHistory();
      } catch (logError) {
        console.warn("Failed to log manager update", logError);
      }

      toast.success(nextManagerUserId ? `${roleLabel}а змінено: ${nextManagerLabel}` : `${roleLabelLower} очищено`);
    } catch (e: unknown) {
      setTask(previousTask);
      const message = getErrorMessage(e, `Не вдалося оновити ${roleLabelLower}`);
      toast.error(message);
    } finally {
      setManagerSaving(false);
    }
  };

  const assignTaskToMe = async (options?: { alsoStart?: boolean; estimateMinutes?: number }) => {
    if (!task || !effectiveTeamId || !userId || !canSelfAssign || isAssignedToMe || assigningSelf) return;
    if (!ensureCanEdit()) return;
    if (!canManageAssignments && task.assigneeUserId && task.assigneeUserId !== userId) {
      toast.error("Задача вже призначена іншому дизайнеру");
      return;
    }
    const previousAssignee = task.assigneeUserId ?? null;
    const previousAssigneeLabel = getMemberLabel(previousAssignee);
    const alsoStart = !!options?.alsoStart;
    const nextStatus: DesignStatus =
      alsoStart && (task.status === "new" || task.status === "changes") ? "in_progress" : task.status;
    const existingEstimateMinutes = getTaskEstimateMinutes(task);
    if (!existingEstimateMinutes && !options?.estimateMinutes) {
      requestEstimateDialog({ mode: "assign_self", alsoStart });
      return;
    }
    setAssigningSelf(true);
    const nextAssignedAt = new Date().toISOString();
    const estimateMinutes = options?.estimateMinutes ?? existingEstimateMinutes;
    const estimateSetAt =
      options?.estimateMinutes != null
        ? new Date().toISOString()
        : ((task.metadata ?? {}).estimate_set_at as string | null | undefined) ?? null;
    const estimatedByUserId =
      options?.estimateMinutes != null
        ? userId
        : (((task.metadata ?? {}).estimated_by_user_id as string | null | undefined) ?? userId);
    const collaboratorUserIds = getDesignTaskCollaboratorIds(task.metadata, task.assigneeUserId).filter(
      (value) => value !== userId
    );
    const nextMetadata = withDesignTaskCollaboratorMetadata(
      {
        ...(task.metadata ?? {}),
        status: nextStatus,
        methods_count: task.methodsCount ?? 0,
        has_files: task.hasFiles ?? false,
        quote_id: task.quoteId,
        design_deadline: task.designDeadline ?? null,
        deadline: task.designDeadline ?? null,
        assignee_user_id: userId,
        assigned_at: nextAssignedAt,
        estimate_minutes: estimateMinutes,
        estimate_set_at: estimateSetAt,
        estimated_by_user_id: estimatedByUserId,
      },
      collaboratorUserIds,
      {
        assigneeUserId: userId,
        resolveLabel: getMemberLabel,
        resolveAvatar: getMemberAvatar,
      }
    );

    const previousTask = task;
    setTask((prev) =>
      prev
        ? {
            ...prev,
            status: nextStatus,
            assigneeUserId: userId,
            assignedAt: nextAssignedAt,
            metadata: nextMetadata,
          }
        : prev
    );
    setDesignQueueTasks((prev) =>
      prev.map((queueTask) =>
        queueTask.id === task.id
          ? {
              ...queueTask,
              status: nextStatus,
              assigneeUserId: userId,
              assignedAt: nextAssignedAt,
              metadata: nextMetadata,
            }
          : queueTask
      )
    );

    try {
      const query = supabase
        .from("activity_log")
        .update({ metadata: nextMetadata as Json })
        .eq("id", task.id)
        .eq("team_id", effectiveTeamId);
      const { error: updateError } = await query;
      if (updateError) throw updateError;

      if (previousAssignee && previousAssignee !== userId) {
        await handlePauseTimer({ silent: true, allUsers: true });
      }

      const actorLabel = getMemberLabel(userId);
      try {
        if (options?.estimateMinutes != null) {
          await logDesignTaskActivity({
            teamId: effectiveTeamId,
            designTaskId: task.id,
            quoteId: task.quoteId,
            userId,
            actorName: actorLabel,
            action: "design_task_estimate",
            title: `Естімейт: ${formatEstimateMinutes(options.estimateMinutes)}`,
            metadata: {
              source: "design_task_estimate",
              estimate_minutes: options.estimateMinutes,
            },
          });
        }
        await logDesignTaskActivity({
          teamId: effectiveTeamId,
          designTaskId: task.id,
          quoteId: task.quoteId,
          userId,
          actorName: actorLabel,
          action: "design_task_assignment",
          title: `Призначено виконавця: ${getMemberLabel(userId)}`,
          metadata: {
            source: "design_task_assignment",
            from_assignee_user_id: previousAssignee,
            from_assignee_label: previousAssigneeLabel,
            to_assignee_user_id: userId,
            to_assignee_label: getMemberLabel(userId),
            collaborator_user_ids: collaboratorUserIds,
          },
        });

        if (nextStatus !== task.status) {
          await logDesignTaskActivity({
            teamId: effectiveTeamId,
            designTaskId: task.id,
            quoteId: task.quoteId,
            userId,
            actorName: actorLabel,
            action: "design_task_status",
            title: `Статус: ${statusLabels[task.status] ?? task.status} → ${statusLabels[nextStatus] ?? nextStatus}`,
            metadata: {
              source: "design_task_status",
              from_status: task.status,
              to_status: nextStatus,
              assignee_user_id: task.assigneeUserId ?? null,
              design_task_type: task.designTaskType ?? null,
            },
          });
        }

        if (previousAssignee && previousAssignee !== userId) {
          const isLinkedQuoteTask = isUuid(task.quoteId);
        const taskLabel = isLinkedQuoteTask
            ? `#${getTaskDisplayNumber(task)}`
            : `«${task.title ?? getTaskDisplayNumber(task)}»`;
          await notifyUsers({
            userIds: [previousAssignee],
            title: "Вас знято з дизайн-задачі",
            body: isLinkedQuoteTask
              ? `${actorLabel} зняв(ла) вас із задачі по прорахунку ${taskLabel}.`
              : `${actorLabel} зняв(ла) вас із дизайн-задачі ${taskLabel}.`,
            href: `/design/${task.id}`,
            type: "warning",
          });
        }

        await loadHistory();
      } catch (logError) {
        console.warn("Failed to log/notify assignment", logError);
      }

      toast.success(
        nextStatus !== task.status
          ? "Задача призначена на вас і переведена в статус «В роботі»"
          : "Задача призначена на вас"
      );
    } catch (e: unknown) {
      setTask(previousTask);
      setDesignQueueTasks((prev) => prev.map((queueTask) => (queueTask.id === previousTask.id ? previousTask : queueTask)));
      const message = getErrorMessage(e, "Не вдалося призначити задачу");
      toast.error(message);
    } finally {
      setAssigningSelf(false);
    }
  };

  const openManualEstimateDialog = () => {
    const currentEstimate = getTaskEstimateMinutes(task);
    if (currentEstimate && currentEstimate % 480 === 0) {
      setEstimateInput(String(currentEstimate / 480));
      setEstimateUnit("days");
    } else if (currentEstimate && currentEstimate % 60 === 0) {
      setEstimateInput(String(currentEstimate / 60));
      setEstimateUnit("hours");
    } else if (currentEstimate) {
      setEstimateInput(String(currentEstimate));
      setEstimateUnit("minutes");
    } else {
      setEstimateInput("2");
      setEstimateUnit("hours");
    }
    setEstimateError(null);
    setEstimatePendingAction({ mode: "manual" });
    setEstimateDialogOpen(true);
  };

  const updateTaskEstimate = async (estimateMinutes: number) => {
    if (!task || !effectiveTeamId) return;
    if (!ensureCanEdit()) return;
    const previousEstimate = getTaskEstimateMinutes(task);
    const previousTask = task;
    const nextMetadata: Record<string, unknown> = {
      ...(task.metadata ?? {}),
      estimate_minutes: estimateMinutes,
      estimate_set_at: new Date().toISOString(),
      estimated_by_user_id: userId ?? null,
    };

    setTask((prev) => (prev ? { ...prev, metadata: nextMetadata } : prev));
    try {
      const { error: updateError } = await supabase
        .from("activity_log")
        .update({ metadata: nextMetadata as Json })
        .eq("id", task.id)
        .eq("team_id", effectiveTeamId);
      if (updateError) throw updateError;

      const actorLabel = userId ? getMemberLabel(userId) : "System";
      try {
        await logDesignTaskActivity({
          teamId: effectiveTeamId,
          designTaskId: task.id,
          quoteId: task.quoteId,
          userId,
          actorName: actorLabel,
          action: "design_task_estimate",
          title: previousEstimate
            ? `Естімейт: ${formatEstimateMinutes(previousEstimate)} → ${formatEstimateMinutes(estimateMinutes)}`
            : `Естімейт: ${formatEstimateMinutes(estimateMinutes)}`,
          metadata: {
            source: "design_task_estimate",
            from_estimate_minutes: previousEstimate,
            to_estimate_minutes: estimateMinutes,
          },
        });
        await loadHistory();
      } catch (logError) {
        console.warn("Failed to log design task estimate event", logError);
      }
      toast.success(previousEstimate ? "Естімейт оновлено" : "Естімейт встановлено");
    } catch (e: unknown) {
      setTask(previousTask);
      const message = getErrorMessage(e, "Не вдалося оновити естімейт");
      toast.error(message);
    }
  };

  const submitEstimateDialog = async () => {
    if (!estimatePendingAction) return;
    const amount = Number(estimateInput);
    if (!Number.isFinite(amount) || amount <= 0) {
      setEstimateError("Вкажіть коректний естімейт.");
      return;
    }
    const unitMultiplier = estimateUnit === "minutes" ? 1 : estimateUnit === "hours" ? 60 : 480;
    const normalized = Math.round(amount * unitMultiplier);
    setEstimateError(null);
    setEstimateDialogOpen(false);

    if (estimatePendingAction.mode === "assign") {
      await applyAssignee(estimatePendingAction.nextAssigneeUserId, { estimateMinutes: normalized });
    } else if (estimatePendingAction.mode === "assign_self") {
      await assignTaskToMe({ alsoStart: estimatePendingAction.alsoStart, estimateMinutes: normalized });
    } else if (estimatePendingAction.mode === "status") {
      await updateTaskStatus(estimatePendingAction.nextStatus, { estimateMinutes: normalized });
    } else if (estimatePendingAction.mode === "manual") {
      await updateTaskEstimate(normalized);
    }
    setEstimatePendingAction(null);
  };

  const requestDeleteTask = () => {
    if (!canManageAssignments) {
      toast.error("Немає прав для видалення задачі");
      return;
    }
    setDeleteDialogOpen(true);
  };

  const handleDeleteTask = async () => {
    if (!task || !effectiveTeamId || !canManageAssignments || deletingTask) return;
    if (!ensureCanEdit()) return;
    setDeletingTask(true);
    try {
      const storageFiles = collectDesignTaskStorageFiles(task.metadata);
      await Promise.all(storageFiles.map((file) => removeAttachmentWithVariants(file.bucket, file.path)));

      if (isUuid(task.quoteId) && storageFiles.length > 0) {
        const { error: quoteAttachmentDeleteError } = await supabase
          .schema("tosho")
          .from("quote_attachments")
          .delete()
          .eq("quote_id", task.quoteId)
          .in(
            "storage_path",
            storageFiles.map((file) => file.path)
          );
        if (quoteAttachmentDeleteError) throw quoteAttachmentDeleteError;
      }

      const { error: taskDeleteError } = await supabase
        .from("activity_log")
        .delete()
        .eq("team_id", effectiveTeamId)
        .eq("id", task.id)
        .eq("action", "design_task");
      if (taskDeleteError) throw taskDeleteError;

      const { error: historyDeleteError } = await supabase
        .from("activity_log")
        .delete()
        .eq("team_id", effectiveTeamId)
        .eq("entity_type", "design_task")
        .eq("entity_id", task.id);
      if (historyDeleteError) {
        console.warn("Failed to delete design task history events", historyDeleteError);
      }

      setDeleteDialogOpen(false);
      toast.success("Задачу видалено");
      navigate("/design", { replace: true });
    } catch (e: unknown) {
      const message = getErrorMessage(e, "Не вдалося видалити задачу");
      toast.error(message);
    } finally {
      setDeletingTask(false);
    }
  };

  const isAssignedToOther = !!task?.assigneeUserId && !!userId && task.assigneeUserId !== userId && !isCollaboratorOnTask;
  const selectedVisualizationOutputFileIds = useMemo(
    () => resolveSelectedOutputIdsFromMetadata(task?.metadata, designOutputFiles, "visualization"),
    [designOutputFiles, task?.metadata]
  );
  const selectedLayoutOutputFileIds = useMemo(
    () => resolveSelectedOutputIdsFromMetadata(task?.metadata, designOutputFiles, "layout"),
    [designOutputFiles, task?.metadata]
  );
  const selectedVisualizationOutputFileIdSet = useMemo(
    () => new Set(selectedVisualizationOutputFileIds),
    [selectedVisualizationOutputFileIds]
  );
  const selectedLayoutOutputFileIdSet = useMemo(
    () => new Set(selectedLayoutOutputFileIds),
    [selectedLayoutOutputFileIds]
  );
  const selectedApprovedDesignOutputFileIdSet = useMemo(
    () => new Set([...selectedVisualizationOutputFileIds, ...selectedLayoutOutputFileIds]),
    [selectedLayoutOutputFileIds, selectedVisualizationOutputFileIds]
  );
  const selectedVisualizationOutputLabels = useMemo(
    () => getSelectedDesignOutputLabelsFromMetadata(task?.metadata, "visualization"),
    [task?.metadata]
  );
  const selectedLayoutOutputLabels = useMemo(
    () => getSelectedDesignOutputLabelsFromMetadata(task?.metadata, "layout"),
    [task?.metadata]
  );
  // Total files per kind for the tab counters (shows 0 when empty).
  const designOutputCountByKind = useMemo(
    () => ({
      visualization: designOutputFiles.filter((file) => file.output_kind === "visualization").length,
      layout: designOutputFiles.filter((file) => file.output_kind === "layout").length,
    }),
    [designOutputFiles]
  );
  // Presence-based: "Візуалізація/адаптація" requires an approved layout only
  // when a layout output was actually added. Pure layout types always require one.
  const hasLayoutOutputs = designOutputCountByKind.layout > 0;
  const { requiresVisualization: requiresVisualizationOutput, requiresLayout: requiresLayoutOutput } =
    resolveApprovalRequirements({ designTaskType: task?.designTaskType ?? null, hasLayoutOutputs });
  const approvalBlockers = useMemo(
    () =>
      getApprovalBlockers({
        designTaskType: task?.designTaskType ?? null,
        approvedVisualizationCount: selectedVisualizationOutputFileIds.length,
        approvedLayoutCount: selectedLayoutOutputFileIds.length,
        hasLayoutOutputs,
      }),
    [
      hasLayoutOutputs,
      selectedLayoutOutputFileIds.length,
      selectedVisualizationOutputFileIds.length,
      task?.designTaskType,
    ]
  );

  // Без useMemo навмисно: правило дешеве, а React Compiler на такому `useMemo`
  // спотикався й додавав три борги в `preserve-manual-memoization`.
  const missingApprovalKind = getMissingApprovalKind({
    designTaskType: task?.designTaskType ?? null,
    approvedVisualizationCount: selectedVisualizationOutputFileIds.length,
    approvedLayoutCount: selectedLayoutOutputFileIds.length,
    hasLayoutOutputs,
  });

  useEffect(() => {
    let active = true;

    const loadClientContact = async () => {
      if (!effectiveTeamId || !task?.customerId) {
        if (active) {
          setClientContact({ entityKind: null, email: null, phone: null, telegram: null });
        }
        return;
      }

      const metadata = task.metadata ?? {};
      const rawEntityKind =
        typeof metadata.customer_type === "string" && metadata.customer_type.trim()
          ? metadata.customer_type.trim().toLowerCase()
          : "customer";
      const entityKind: "customer" | "lead" = rawEntityKind === "lead" ? "lead" : "customer";

      try {
        if (entityKind === "lead") {
          const { data, error } = await supabase
            .schema("tosho")
            .from("leads")
            .select("email, phone_numbers, telegram")
            .eq("team_id", effectiveTeamId)
            .eq("id", task.customerId)
            .maybeSingle();
          if (error) throw error;
          const row = (data ?? null) as
            | { email?: string | null; phone_numbers?: string[] | null; telegram?: string | null }
            | null;
          if (!active) return;
          setClientContact({
            entityKind,
            email: row?.email?.trim() || null,
            phone: row?.phone_numbers?.find((value) => typeof value === "string" && value.trim())?.trim() || null,
            // Лід буває тільки з Telegram — без цього в задачі не було б чим звʼязатись (REQ-298).
            telegram: row?.telegram?.trim() || null,
          });
          return;
        }

        const { data, error } = await supabase
          .schema("tosho")
          .from("customers")
          .select("contact_email, contact_phone, contacts")
          .eq("id", task.customerId)
          .maybeSingle();
        if (error) throw error;
        const row = (data ?? null) as {
          contact_email?: string | null;
          contact_phone?: string | null;
          contacts?: Array<{ telegram?: string | null }> | null;
        } | null;
        if (!active) return;
        const primaryTelegram = Array.isArray(row?.contacts)
          ? row?.contacts.find((entry) => entry && typeof entry.telegram === "string" && entry.telegram.trim())?.telegram?.trim() ?? null
          : null;
        setClientContact({
          entityKind,
          email: row?.contact_email?.trim() || null,
          phone: row?.contact_phone?.trim() || null,
          telegram: primaryTelegram,
        });
      } catch (contactError) {
        console.warn("Failed to load design task client contact", contactError);
        if (active) {
          setClientContact({ entityKind, email: null, phone: null, telegram: null });
        }
      }
    };

    void loadClientContact();
    return () => {
      active = false;
    };
  }, [effectiveTeamId, task?.customerId, task?.metadata]);

  const buildSelectedOutputSharePayload = useCallback(
    async (kind: DesignOutputKind) => {
      const selectedKeys = new Set(clientShareSelectionIds);
      const selectedFiles = designOutputFiles.filter(
        (file) => file.output_kind === kind && selectedKeys.has(`file:${file.id}`)
      );
      const selectedLinks = designOutputLinks.filter(
        (link) => link.output_kind === kind && selectedKeys.has(`link:${link.id}`)
      );
      const selectedLabels = [
        ...selectedFiles.map((file) =>
          getAttachmentDisplayFileName(file.file_name, file.storage_path, file.mime_type)
        ),
        ...selectedLinks.map((link) => link.label),
      ];
      const kindTitle = kind === "visualization" ? "Візуали" : "Макети";
      const taskNumber = task?.quoteNumber?.trim() || task?.designTaskNumber?.trim();
      const customerName = task?.customerName?.trim();
      // Сторінка на короткій адресі (картка 357). Не вийшло — лишаються прямі
      // посилання: довге краще, ніж нічого не надіслати замовнику.
      const shortUrl =
        selectedFiles.length > 0 && selectedFiles.every((file) => file.storage_bucket && file.storage_path)
          ? await createFileShareLink({
              title: [customerName ? `${kindTitle} для ${customerName}` : kindTitle, taskNumber]
                .filter(Boolean)
                .join(" · ")
                .slice(0, 200),
              files: selectedFiles.map((file) => ({
                bucket: file.storage_bucket as string,
                path: file.storage_path as string,
                name: getAttachmentDisplayFileName(file.file_name, file.storage_path, file.mime_type),
              })),
            })
          : null;
      const resolvedFileLinks = await Promise.all(
        (shortUrl ? [] : selectedFiles).map(async (file) => {
          if (!file.storage_bucket || !file.storage_path) return null;
          const url = await getSignedAttachmentUrl(file.storage_bucket, file.storage_path, "original", 60 * 60 * 8);
          if (!url) return null;
          return {
            label: getAttachmentDisplayFileName(file.file_name, file.storage_path, file.mime_type),
            url,
          };
        })
      );

      return {
        selectedIds: [...selectedFiles.map((file) => `file:${file.id}`), ...selectedLinks.map((link) => `link:${link.id}`)],
        selectedFiles,
        selectedLabels,
        links: [
          ...(shortUrl
            ? [{ label: selectedFiles.length === 1 ? selectedLabels[0] : `Файли (${selectedFiles.length})`, url: shortUrl }]
            : []),
          ...(resolvedFileLinks.filter(Boolean) as Array<{ label: string; url: string }>),
          ...selectedLinks.map((link) => ({ label: link.label, url: link.url })),
        ],
      };
    },
    [
      clientShareSelectionIds,
      designOutputFiles,
      designOutputLinks,
      task?.customerName,
      task?.designTaskNumber,
      task?.quoteNumber,
    ]
  );

  const openClientDraft = useCallback(
    async (channel: "email" | "telegram" | "viber", kind: DesignOutputKind) => {
      if (!task) return;
      if (channel === "email" && !clientContact.email) {
        toast.error("У замовника не вказаний email.");
        return;
      }
      if ((channel === "viber" || channel === "telegram") && !clientContact.phone && channel === "viber") {
        toast.error("У замовника не вказаний телефон для Viber.");
        return;
      }

      const sendingKey = `${kind}:${channel}` as const;
      setSendingToClientKind(sendingKey);
      try {
        const payload = await buildSelectedOutputSharePayload(kind);
        if (payload.selectedIds.length === 0) {
          toast.error(`Немає вибраних ${kind === "visualization" ? "візуалів" : "макетів"} для відправки.`);
          return;
        }

        const channelLabel = kind === "visualization" ? "візуали" : "макети";
        const quoteLabel = task.quoteNumber?.trim() || "без номера";
        const intro = [
          "Вітаю!",
          "",
          `Надсилаємо ${channelLabel} по прорахунку ${quoteLabel}.`,
          task.customerName ? `Замовник: ${task.customerName}` : null,
        ].filter(Boolean);
        const linkLines =
          payload.links.length > 0
            ? ["", `${kind === "visualization" ? "Візуали" : "Макети"}:`, ...payload.links.map((entry, index) => `${index + 1}. ${entry.label}: ${entry.url}`)]
            : payload.selectedLabels.length > 0
              ? ["", `${kind === "visualization" ? "Візуали" : "Макети"}:`, ...payload.selectedLabels.map((label: string, index: number) => `${index + 1}. ${label}`)]
              : [];
        const text = [...intro, ...linkLines].join("\n");

        if (channel === "email") {
          const subject = encodeURIComponent(`${kind === "visualization" ? "Візуали" : "Макети"} по прорахунку ${quoteLabel}`);
          const body = encodeURIComponent(text);
          window.location.href = `mailto:${encodeURIComponent(clientContact.email || "")}?subject=${subject}&body=${body}`;
          return;
        }

        if (channel === "telegram") {
          window.open(`https://t.me/share/url?url=&text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
          return;
        }

        window.location.href = `viber://forward?text=${encodeURIComponent(text)}`;
      } catch (draftError) {
        console.error("Failed to prepare client draft from design task", draftError);
        toast.error("Не вдалося підготувати повідомлення для замовника.");
      } finally {
        setSendingToClientKind(null);
      }
    },
    [buildSelectedOutputSharePayload, clientContact.email, clientContact.phone, task]
  );
  useEffect(() => {
    if (requiresVisualizationOutput) {
      setUploadTargetKind((prev) => (prev === "visualization" ? prev : "visualization"));
      setAddLinkKind((prev) => (prev === "visualization" ? prev : "visualization"));
      setActiveDesignOutputTab((prev) => (prev === "visualization" ? prev : "visualization"));
      return;
    }
    if (requiresLayoutOutput) {
      setUploadTargetKind((prev) => (prev === "layout" ? prev : "layout"));
      setAddLinkKind((prev) => (prev === "layout" ? prev : "layout"));
      setActiveDesignOutputTab((prev) => (prev === "layout" ? prev : "layout"));
    }
  }, [requiresLayoutOutput, requiresVisualizationOutput]);
  useEffect(() => {
    const nextDrafts: Record<string, string> = {};
    (["visualization", "layout"] as DesignOutputKind[]).forEach((kind) => {
      const selectedIds = kind === "visualization" ? selectedVisualizationOutputFileIds : selectedLayoutOutputFileIds;
      const selectedLabels = kind === "visualization" ? selectedVisualizationOutputLabels : selectedLayoutOutputLabels;
      const multiple = selectedIds.length > 1;
      selectedIds.forEach((fileId, index) => {
        const file = designOutputFiles.find((entry) => entry.id === fileId && entry.output_kind === kind);
        nextDrafts[fileId] =
          selectedLabels[fileId] ??
          buildDropboxFinalLabelDefault(file?.file_name, { multiple, index });
      });
    });
    setDropboxFinalLabelDrafts((prev) => {
      const prevKeys = Object.keys(prev);
      const nextKeys = Object.keys(nextDrafts);
      if (
        prevKeys.length === nextKeys.length &&
        nextKeys.every((key) => prev[key] === nextDrafts[key])
      ) {
        return prev;
      }
      return nextDrafts;
    });
  }, [
    designOutputFiles,
    selectedLayoutOutputFileIds,
    selectedLayoutOutputLabels,
    selectedVisualizationOutputFileIds,
    selectedVisualizationOutputLabels,
  ]);
  const groupedDesignOutputsByKind = useMemo(
    () =>
      groupDesignOutputsByKind({
        files: designOutputFiles,
        links: designOutputLinks,
        groupOrder: designOutputGroups,
        normalizeLabel: normalizeOutputGroupLabel,
        // У спільній задачі «Без групи» ділиться на версії дизайнерів (REQ-365).
        authorLabel: designerReadiness.designerIds.length > 1 ? getMemberLabel : null,
      }),
    [designOutputFiles, designOutputGroups, designOutputLinks, designerReadiness.designerIds.length, getMemberLabel]
  );
  const selectedOutputItems = useMemo(() => {
    const selectedKeys = new Set(outputSelectionIds);
    return [
      ...designOutputFiles
        .filter((file) => selectedKeys.has(`file:${file.id}`))
        .map((file) => ({
          key: `file:${file.id}`,
          groupKey: normalizeOutputGroupLabel(file.group_label) ?? "__ungrouped__",
        })),
      ...designOutputLinks
        .filter((link) => selectedKeys.has(`link:${link.id}`))
        .map((link) => ({
          key: `link:${link.id}`,
          groupKey: normalizeOutputGroupLabel(link.group_label) ?? "__ungrouped__",
        })),
    ];
  }, [designOutputFiles, designOutputLinks, outputSelectionIds]);
  const selectedClientShareItems = useMemo(() => {
    const selectedKeys = new Set(clientShareSelectionIds);
    return [
      ...designOutputFiles
        .filter((file) => selectedKeys.has(`file:${file.id}`))
        .map((file) => ({
          key: `file:${file.id}`,
          kind: file.output_kind,
          label: getAttachmentDisplayFileName(file.file_name, file.storage_path, file.mime_type),
          groupKey: normalizeOutputGroupLabel(file.group_label) ?? "__ungrouped__",
        })),
      ...designOutputLinks
        .filter((link) => selectedKeys.has(`link:${link.id}`))
        .map((link) => ({
          key: `link:${link.id}`,
          kind: link.output_kind,
          label: link.label,
          groupKey: normalizeOutputGroupLabel(link.group_label) ?? "__ungrouped__",
        })),
    ];
  }, [clientShareSelectionIds, designOutputFiles, designOutputLinks]);
  // Адресат вкладення береться з колонки `audience`, а не вгадується зі
  // storage-шляху, як було раніше. Поки від ознаки залежав лише вигляд
  // чипа-фільтра, здогадка по підрядку була прийнятною; тепер від неї
  // залежить, ЩО дизайнер вважає своїм завданням, — а це вже не здогадка.
  const attachmentSourceById = useMemo(() => {
    const map = new Map<string, "quote" | "brief">();
    attachments.forEach((file) => {
      map.set(file.id, normalizeQuoteAttachmentAudience(file.audience) === "project" ? "quote" : "brief");
    });
    return map;
  }, [attachments]);
  const attachmentSourceCounts = useMemo(() => {
    let quote = 0;
    let brief = 0;
    attachmentSourceById.forEach((source) => {
      if (source === "quote") quote += 1;
      else brief += 1;
    });
    return { quote, brief };
  }, [attachmentSourceById]);
  // Чипи показуються, щойно є бодай один файл, а не лише коли є обидва
  // джерела. Причина змінилась разом із дефолтом: тепер список за
  // замовчуванням звужений до дизайнерських матеріалів, тож якщо приховати
  // чипи на однорідному наборі, файли прорахунку стали б недосяжними — без
  // жодного натяку, що вони взагалі існують.
  const attachmentFilterAvailable = attachments.length > 0;
  const visibleAttachments = useMemo(
    () =>
      filesSourceFilter === "all"
        ? attachments
        : attachments.filter((file) => attachmentSourceById.get(file.id) === filesSourceFilter),
    [attachments, attachmentSourceById, filesSourceFilter]
  );
  const mentionSuggestions = useMemo<MentionSuggestion[]>(
    () =>
      Object.entries(memberById)
        .filter(([memberId]) => memberId !== userId && !memberInactiveById[memberId])
        .map(([memberId, label]) => ({
          id: memberId,
          label,
          alias: buildMentionAlias(label, memberId).toLowerCase(),
          avatarUrl: memberAvatarById[memberId] ?? null,
        }))
        .sort((a, b) => {
          const aGeneric = isGenericMentionLabel(a.label);
          const bGeneric = isGenericMentionLabel(b.label);
          if (aGeneric !== bGeneric) return aGeneric ? 1 : -1;
          return a.label.localeCompare(b.label, "uk");
        }),
    [memberAvatarById, memberById, memberInactiveById, userId]
  );
  const mentionLookup = useMemo(() => {
    const lookup = new Map<string, Set<string>>();
    const addKey = (raw: string | null | undefined, memberId: string) => {
      const normalized = normalizeMentionKey(raw);
      if (!normalized) return;
      const current = lookup.get(normalized) ?? new Set<string>();
      current.add(memberId);
      lookup.set(normalized, current);
    };

    for (const suggestion of mentionSuggestions) {
      addKey(suggestion.id, suggestion.id);
      addKey(suggestion.alias, suggestion.id);
      addKey(suggestion.label, suggestion.id);
      addKey(suggestion.label.replace(/\s+/g, ""), suggestion.id);
      addKey(suggestion.label.replace(/\s+/g, "."), suggestion.id);
      addKey(suggestion.label.replace(/\s+/g, "_"), suggestion.id);
      addKey(toEmailLocalPart(suggestion.label), suggestion.id);

      for (const part of suggestion.label.split(/\s+/).filter((token) => token.length >= 2)) {
        addKey(part, suggestion.id);
      }
    }
    return lookup;
  }, [mentionSuggestions]);
  const filteredMentionSuggestions = useMemo(() => {
    if (!mentionContext) return [];
    const query = normalizeMentionKey(mentionContext.query);
    return mentionSuggestions
      .filter((member) => {
        if (!query) return true;
        return (
          normalizeMentionKey(member.alias).includes(query) ||
          normalizeMentionKey(member.label).includes(query)
        );
      })
      .slice(0, 12);
  }, [mentionContext, mentionSuggestions]);
  useEffect(() => {
    if (filteredMentionSuggestions.length === 0) {
      setMentionActiveIndex(0);
      return;
    }
    setMentionActiveIndex((prev) => Math.max(0, Math.min(prev, filteredMentionSuggestions.length - 1)));
  }, [filteredMentionSuggestions.length]);
  useEffect(() => {
    if (!attachQuoteDialogOpen || !task || isUuid(task.quoteId)) return;
    void loadQuoteCandidates();
// eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attachQuoteDialogOpen, task?.id, task?.quoteId, task?.customerName]);
  useEffect(() => {
    setTitleDraft(task?.title ?? "");
  }, [task?.id, task?.title]);
  const canTakeOverForSelf =
    !!task &&
    canSelfAssign &&
    !assigningSelf &&
    (!task.assigneeUserId || task.assigneeUserId === userId || isCollaboratorOnTask || canManageAssignments);

  // Що показати в смузі дій — вирішує один резолвер (див.
  // docs/DESIGN_TASK_ACTIONS_MATRIX.md). Сторінка лише малює його відповідь і
  // підставляє обробники: одна основна дія, максимум одна вторинна, решта в «⋮».
  const statusChangedAtRaw =
    typeof task?.metadata?.status_changed_at === "string" ? task.metadata.status_changed_at : null;
  const deadlineUpdatedAtRaw =
    typeof task?.metadata?.deadline_updated_at === "string" ? task.metadata.deadline_updated_at : null;
  // Та сама умова, що гейтить повернення в «Правки» в updateTaskStatus.
  const deadlineUpdatedAfterStatus =
    !!deadlineUpdatedAtRaw &&
    (!statusChangedAtRaw ||
      new Date(deadlineUpdatedAtRaw).getTime() > new Date(statusChangedAtRaw).getTime());

  const actionPlan = resolveDesignTaskActions({
    status: task?.status ?? "new",
    canManageStatuses: canManageDesignStatuses,
    canManageAssignments,
    canSelfAssign,
    isAssignee: !!isAssignedToMe,
    hasAssignee: !!task?.assigneeUserId,
    assigneeName: task?.assigneeUserId ? getMemberLabel(task.assigneeUserId) : null,
    locked: designTaskLockedByOther,
    approvedAtLabel:
      task?.status === "approved" && statusChangedAtRaw ? formatDate(statusChangedAtRaw) : null,
    readiness: designerReadiness.required
      ? {
          meReady: !!userId && designerReadiness.readyIds.includes(userId),
          readyNames: designerReadiness.readyIds.map((id) => getMemberLabel(id)),
          waitingNames: designerReadiness.waitingIds.map((id) => getMemberLabel(id)),
        }
      : null,
  });

  const runTaskAction = (action: DesignTaskAction | null) => {
    if (!action) return;
    switch (action.id.kind) {
      case "assign_designer":
        // Рендериться як власний DropdownMenu зі списком дизайнерів — окремого
        // обробника не потребує.
        break;
      case "self_assign":
        void assignTaskToMe({ alsoStart: action.id.alsoStart });
        break;
      case "status":
        // Захист від ненадісланої правки живе в самому updateTaskStatus — див.
        // там: дверей у «Правки» більше, ніж ця кнопка.
        void updateTaskStatus(action.id.next);
        break;
      case "timer":
        if (isOwnTimerRunning) void handlePauseTimer();
        else void handleStartTimer();
        break;
      case "change_request":
        setActiveDesignTab("brief");
        openChangeRequestComposer();
        break;
      case "designer_ready":
        void setMyDesignerReady(action.id.ready);
        break;
    }
  };

  const isActionBusy = (action: DesignTaskAction | null) => {
    if (!action) return false;
    if (action.id.kind === "self_assign") return assigningSelf;
    if (action.id.kind === "status") return statusSaving === action.id.next;
    if (action.id.kind === "timer") return timerBusy !== null;
    if (action.id.kind === "designer_ready") return designerReadySaving || statusSaving !== null;
    return false;
  };

  // Причина, чому дія не спрацює, показується ПІД кнопкою заздалегідь, а не
  // тостом після кліку. Саму кнопку не гасимо — клік веде туди, де це виправляють.
  const actionBlockReason = (action: DesignTaskAction | null): string | null => {
    if (!action || action.id.kind !== "status") return null;
    if (action.id.next === "approved" && approvalBlockers.length > 0) {
      return approvalBlockers.join(", ");
    }
    if (action.id.next === "changes" && !deadlineUpdatedAfterStatus) {
      return "Спочатку оновіть дедлайн";
    }
    return null;
  };

  const timerActionLabel = isOwnTimerRunning ? "Пауза" : "Старт";

  /** Переходи, які вже показані кнопками — щоб не дублювати їх у меню «⋮». */
  const surfacedStatusActions = new Set<DesignStatus>(
    [actionPlan.primary, actionPlan.secondary]
      .filter((action): action is DesignTaskAction => !!action)
      .flatMap((action) => (action.id.kind === "status" ? [action.id.next] : []))
  );

  const dropboxFolderNameDefault = useMemo(
    () => normalizeDropboxFolderNameDraft(task?.title ?? quoteItem?.name ?? "Замовлення"),
    [quoteItem?.name, task?.title]
  );
  const latestDropboxFolderName =
    typeof task?.metadata?.dropbox_order_folder_name === "string" && task.metadata.dropbox_order_folder_name.trim()
      ? normalizeDropboxFolderNameDraft(task.metadata.dropbox_order_folder_name)
      : null;
  const dropboxClientLabel = useMemo(() => {
    const raw = (task?.customerName ?? "").trim();
    if (!raw) return "Замовник";
    const beforeParenthesis = raw.split("(")[0]?.trim();
    return sanitizeDropboxNameSegment(beforeParenthesis || raw, "Замовник");
  }, [task?.customerName]);
  const dropboxDisplayedFolderName = latestDropboxFolderName || dropboxFolderNameDefault;
  const dropboxOrderNumber = useMemo(
    () => sanitizeDropboxNameSegment(task?.quoteNumber?.trim() || getTaskDisplayNumber(task), "TS"),
    [task]
  );
  const dropboxDateLabel = useMemo(() => formatDropboxDate(task?.createdAt), [task?.createdAt]);

  const dropboxPlanByKind = useMemo(() => {
    const buildPlan = (kind: DesignOutputKind) => {
      const files = designOutputFiles.filter((file) => file.output_kind === kind);
      const selectedIds = kind === "visualization" ? selectedVisualizationOutputFileIds : selectedLayoutOutputFileIds;
      const selectedSet = new Set(selectedIds);
      const finalFiles = files.filter((file) => selectedSet.has(file.id));
      const archiveFiles = files.filter((file) => !selectedSet.has(file.id));
      const multipleFinals = finalFiles.length > 1;
      const finalLabels = finalFiles.reduce<Record<string, string>>((acc, file, index) => {
        const fallback = buildDropboxFinalLabelDefault(file.file_name, { multiple: multipleFinals, index });
        const draftValue = toNonEmptyString(dropboxFinalLabelDrafts[file.id]);
        acc[file.id] = draftValue ?? fallback;
        return acc;
      }, {});
      return {
        kind,
        files,
        finalFiles,
        archiveFiles,
        finalLabels,
      };
    };

    return {
      visualization: buildPlan("visualization"),
      layout: buildPlan("layout"),
    };
  }, [designOutputFiles, dropboxFinalLabelDrafts, selectedLayoutOutputFileIds, selectedVisualizationOutputFileIds]);

  const dropboxExportWarnings = useMemo(() => {
    const warnings: string[] = [];
    return warnings;
  }, []);

  const dropboxExportPlan = useMemo(() => {
    const exported: DropboxExportPlanFile[] = [];

    (["visualization", "layout"] as DesignOutputKind[]).forEach((kind) => {
      const kindPlan = dropboxPlanByKind[kind];
      kindPlan.finalFiles.forEach((file) => {
        exported.push({
          file,
          role: "final",
          outputKind: kind,
          exportLabel: kindPlan.finalLabels[file.id],
        });
      });
      kindPlan.archiveFiles.forEach((file, index) => {
        exported.push({
          file,
          role: "archive",
          outputKind: kind,
          archiveVersion: index + 1,
          exportLabel: buildDropboxExportLabelFallback(file.file_name, `${String(index + 1).padStart(2, "0")}`),
        });
      });
    });

    return exported;
  }, [dropboxPlanByKind]);

  const dropboxExportCount = dropboxExportPlan.length;
  const dropboxCanExport =
    !!task &&
    !!dropboxClientPath &&
    dropboxExportCount > 0 &&
    dropboxExportWarnings.length === 0 &&
    !dropboxExporting;
  const latestDropboxFolderPath =
    typeof task?.metadata?.dropbox_order_folder_path === "string" && task.metadata.dropbox_order_folder_path.trim()
      ? task.metadata.dropbox_order_folder_path.trim()
      : null;
  const latestDropboxFolderSharedUrl =
    typeof task?.metadata?.dropbox_order_folder_shared_url === "string" && task.metadata.dropbox_order_folder_shared_url.trim()
      ? task.metadata.dropbox_order_folder_shared_url.trim()
      : null;
  const latestDropboxExportedAt =
    typeof task?.metadata?.dropbox_last_exported_at === "string" && task.metadata.dropbox_last_exported_at.trim()
      ? task.metadata.dropbox_last_exported_at.trim()
      : null;
  const latestDropboxExports = useMemo(() => {
    const raw = Array.isArray(task?.metadata?.dropbox_exports) ? task.metadata.dropbox_exports : [];
    return raw
      .filter((entry): entry is DropboxExportMetadataFile => !!entry && typeof entry === "object")
      .map((entry) => ({
        source_file_id: typeof entry.source_file_id === "string" ? entry.source_file_id : null,
        file_name: typeof entry.file_name === "string" ? entry.file_name : null,
        output_kind: typeof entry.output_kind === "string" ? entry.output_kind : null,
        role: typeof entry.role === "string" ? entry.role : null,
      }))
      .filter((entry) => entry.source_file_id && entry.file_name && entry.output_kind && entry.role);
  }, [task?.metadata?.dropbox_exports]);
  const buildDropboxPlanSignature = useCallback(
    (folderName: string, entries: DropboxExportPlanFile[]) =>
      entries
        .map((entry) =>
          [
            entry.file.id,
            entry.role,
            entry.outputKind,
            buildDropboxExportFileName({
              clientLabel: dropboxClientLabel,
              outputKind: entry.outputKind,
              projectName: folderName,
              orderNumber: dropboxOrderNumber,
              dateLabel: dropboxDateLabel,
              extension: getDropboxFileExtension(entry.file.file_name),
              archiveVersion: entry.role === "archive" ? entry.archiveVersion : undefined,
              exportLabel: entry.exportLabel,
            }),
          ].join("|")
        )
        .sort()
        .join("::"),
    [dropboxClientLabel, dropboxDateLabel, dropboxOrderNumber]
  );
  const latestDropboxPlanSignature = useMemo(
    () =>
      latestDropboxExports
        .map((entry) => [entry.source_file_id, entry.role, entry.output_kind, entry.file_name].join("|"))
        .sort()
        .join("::"),
    [latestDropboxExports]
  );
  const currentDropboxPlanSignature = useMemo(
    () => buildDropboxPlanSignature(dropboxDisplayedFolderName, dropboxExportPlan),
    [buildDropboxPlanSignature, dropboxDisplayedFolderName, dropboxExportPlan]
  );
  const dropboxPlanDiffSummary = useMemo(() => {
    const currentEntries = new Set(currentDropboxPlanSignature ? currentDropboxPlanSignature.split("::").filter(Boolean) : []);
    const latestEntries = new Set(latestDropboxPlanSignature ? latestDropboxPlanSignature.split("::").filter(Boolean) : []);
    let addedOrChanged = 0;
    let removed = 0;
    currentEntries.forEach((entry) => {
      if (!latestEntries.has(entry)) addedOrChanged += 1;
    });
    latestEntries.forEach((entry) => {
      if (!currentEntries.has(entry)) removed += 1;
    });
    const messages: string[] = [];
    if (latestDropboxFolderName && latestDropboxFolderName !== dropboxDisplayedFolderName) {
      messages.push(`назва папки зміниться на «${dropboxDisplayedFolderName}»`);
    }
    if (addedOrChanged > 0) {
      messages.push(`оновиться ${addedOrChanged} ${addedOrChanged === 1 ? "файл" : "файли"}`);
    }
    if (removed > 0) {
      messages.push(`з папки Фінал буде прибрано ${removed} ${removed === 1 ? "файл" : "файли"}`);
    }
    return messages;
  }, [currentDropboxPlanSignature, dropboxDisplayedFolderName, latestDropboxFolderName, latestDropboxPlanSignature]);
  const dropboxFolderRenameRequested =
    !!latestDropboxFolderName && latestDropboxFolderName !== normalizeDropboxFolderNameDraft(dropboxFolderDraft || dropboxDisplayedFolderName);
  const dropboxOnlyFolderRenameChange =
    dropboxFolderRenameRequested &&
    latestDropboxPlanSignature === buildDropboxPlanSignature(normalizeDropboxFolderNameDraft(dropboxFolderDraft || dropboxDisplayedFolderName), dropboxExportPlan);
  const dropboxSyncState = useMemo(() => {
    const hasExportedState = !!latestDropboxFolderPath && latestDropboxExports.length > 0;
    if (!hasExportedState) return "not_exported" as const;
    if (dropboxFolderReachable === false) return "stale" as const;
    return latestDropboxPlanSignature === currentDropboxPlanSignature ? ("synced" as const) : ("stale" as const);
  }, [currentDropboxPlanSignature, dropboxFolderReachable, latestDropboxExports.length, latestDropboxFolderPath, latestDropboxPlanSignature]);
  const dropboxStatusLabel =
    dropboxSyncState === "synced"
      ? "У Dropbox актуально"
      : dropboxSyncState === "stale"
        ? "Є нові зміни"
        : "Ще не експортовано";
  const dropboxStatusToneClass =
    dropboxSyncState === "synced"
      ? "tone-success-subtle text-foreground"
      : dropboxSyncState === "stale"
        ? "tone-warning-subtle text-foreground"
        : "border-line bg-background-soft text-muted-foreground";
  const latestDropboxExportedLabel = useMemo(() => {
    if (!latestDropboxExportedAt) return null;
    const date = new Date(latestDropboxExportedAt);
    if (Number.isNaN(date.getTime())) return null;
    return format(date, "dd.MM.yyyy, HH:mm");
  }, [latestDropboxExportedAt]);

  const inspectDropboxFolder = useCallback(async (path: string) => {
    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData.session?.access_token;
    const response = await fetch(
      `/.netlify/functions/dropbox-manage?action=inspect&path=${encodeURIComponent(path)}`,
      { headers: token ? { Authorization: `Bearer ${token}` } : undefined }
    );
    const payload = (await response.json().catch(() => null)) as { sharedUrl?: string | null; error?: string | null } | null;
    if (!response.ok || !payload) {
      throw new Error(payload?.error || "Не вдалося отримати Dropbox-папку.");
    }
    return payload.sharedUrl?.trim() || "";
  }, []);

  useEffect(() => {
    let active = true;
    if (!latestDropboxFolderPath) {
      setDropboxFolderReachable(null);
      return () => {
        active = false;
      };
    }
    setDropboxFolderReachable(null);
    void inspectDropboxFolder(latestDropboxFolderPath)
      .then(() => {
        if (active) setDropboxFolderReachable(true);
      })
      .catch(() => {
        if (active) setDropboxFolderReachable(false);
      });
    return () => {
      active = false;
    };
  }, [inspectDropboxFolder, latestDropboxFolderPath]);

  const openDropboxOrderFolder = useCallback(async () => {
    const targetUrl = latestDropboxFolderSharedUrl || (latestDropboxFolderPath ? await inspectDropboxFolder(latestDropboxFolderPath) : "");
    if (!targetUrl) {
      toast.error("Папка Dropbox ще не підготовлена.");
      return;
    }
    window.open(targetUrl, "_blank", "noopener,noreferrer");
  }, [inspectDropboxFolder, latestDropboxFolderPath, latestDropboxFolderSharedUrl]);

  const openDropboxExportDialog = useCallback(() => {
    setDropboxFolderDraft(dropboxDisplayedFolderName);
    setDropboxFolderError(null);
    setDropboxFolderDialogOpen(true);
  }, [dropboxDisplayedFolderName]);

  /**
   * Відкриває теку «Бренд» замовника — матеріали ВІД клієнта (брендбук, лого,
   * шрифти). Якщо посилання ще немає, бекенд створює теку й видає його, і ми
   * зберігаємо його на замовнику, щоб далі це був звичайний <a>.
   *
   * Вікно відкриваємо ДО запиту: браузер блокує window.open, викликаний після
   * await, бо це вже не реакція на клік.
   */
  const openBrandFolder = useCallback(async () => {
    if (!task) return;
    if (dropboxBrandUrl) {
      window.open(dropboxBrandUrl, "_blank", "noopener");
      return;
    }
    const customerName = (task.customerName ?? "").trim();
    if (!dropboxClientPath && !customerName) {
      toast.error("Не вдалося визначити замовника для теки матеріалів.");
      return;
    }

    const pending = window.open("", "_blank", "noopener");
    setBrandLinkBusy(true);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      const response = await fetch("/.netlify/functions/dropbox-manage", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          action: "brand-link",
          clientPath: dropboxClientPath ?? undefined,
          clientName: dropboxClientPath ? undefined : customerName,
        }),
      });
      const payload = (await response.json().catch(() => null)) as
        | { ok?: boolean; brandSharedUrl?: string | null; clientPath?: string | null; error?: string | null }
        | null;
      if (!response.ok || !payload?.ok || !payload.brandSharedUrl) {
        throw new Error(payload?.error || "Не вдалося відкрити теку матеріалів.");
      }

      const nextUrl = payload.brandSharedUrl.trim();
      setDropboxBrandUrl(nextUrl);
      if (payload.clientPath) setDropboxClientPath(payload.clientPath.trim());

      if (task.customerId) {
        const { error: saveError } = await supabase
          .schema("tosho")
          .from("customers")
          .update({ dropbox_brand_shared_url: nextUrl })
          .eq("id", task.customerId);
        // Не зберегли посилання — не привід не відкрити теку: наступного разу
        // просто буде ще один запит.
        if (saveError) console.warn("Failed to store brand folder link", saveError);
      }

      if (pending) pending.location.href = nextUrl;
      else window.open(nextUrl, "_blank", "noopener");
    } catch (error) {
      pending?.close();
      toast.error(getErrorMessage(error, "Не вдалося відкрити теку матеріалів."));
    } finally {
      setBrandLinkBusy(false);
    }
  }, [dropboxBrandUrl, dropboxClientPath, task]);


  const createDropboxClientFolder = useCallback(
    async (options?: { openExportDialog?: boolean }) => {
      const currentTask = task;
      if (!currentTask || !effectiveTeamId) return;

      const customerName = (currentTask.customerName ?? "").trim();
      if (!customerName) {
        toast.error("Не вдалося визначити назву замовника для Dropbox.");
        return;
      }

      if (!ensureCanEdit()) return;

      setDropboxFolderError(null);
      setDropboxExporting(true);
      try {
        const { data: sessionData } = await supabase.auth.getSession();
        const token = sessionData.session?.access_token;
        const response = await fetch("/.netlify/functions/dropbox-manage", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            action: "create-client",
            clientName: customerName,
          }),
        });

        const payload = (await response.json().catch(() => null)) as
          | {
              ok?: boolean;
              clientPath?: string | null;
              brandPath?: string | null;
              clientSharedUrl?: string | null;
              error?: string | null;
            }
          | null;
        if (!response.ok || !payload?.ok || !payload.clientPath) {
          throw new Error(payload?.error || "Не вдалося створити Dropbox-папку замовника.");
        }

        const nextClientPath = payload.clientPath.trim();
        const nextBrandPath = (payload.brandPath ?? buildDropboxBrandFolderPath(nextClientPath)).trim();
        const nextSharedUrl = payload.clientSharedUrl?.trim() || "";

        const updatePayload = {
          dropbox_client_path: nextClientPath,
          dropbox_brand_path: nextBrandPath,
          dropbox_shared_url: nextSharedUrl || null,
        };
        if (currentTask.customerId) {
          const { error: updateError } = await supabase
            .schema("tosho")
            .from("customers")
            .update(updatePayload)
            .eq("id", currentTask.customerId);
          if (updateError) {
            const message = updateError.message ?? "";
            if (!(/column/i.test(message) && /dropbox_/i.test(message))) {
              throw updateError;
            }
          }
        }

        const nextMetadata = {
          ...(currentTask.metadata ?? {}),
          dropbox_client_path: nextClientPath,
          dropbox_brand_path: nextBrandPath,
          dropbox_client_shared_url: nextSharedUrl || null,
        };
        const { error: taskUpdateError } = await supabase
          .from("activity_log")
          .update({ metadata: nextMetadata as Json })
          .eq("id", currentTask.id)
          .eq("team_id", effectiveTeamId);
        if (taskUpdateError) throw taskUpdateError;

        setDropboxClientPath(nextClientPath);
        setTask((prev) => (prev ? { ...prev, metadata: nextMetadata } : prev));
        toast.success("Dropbox-папку замовника створено");
        if (options?.openExportDialog) {
          setDropboxFolderDraft(dropboxDisplayedFolderName);
          setDropboxFolderDialogOpen(true);
        }
      } catch (error) {
        const fallbackPath = buildDropboxClientFolderPath(customerName);
        try {
          const fallbackUrl = await inspectDropboxFolder(fallbackPath);
          if (currentTask.customerId) {
            const { error: updateError } = await supabase
              .schema("tosho")
              .from("customers")
              .update({
                dropbox_client_path: fallbackPath,
                dropbox_brand_path: buildDropboxBrandFolderPath(fallbackPath),
                dropbox_shared_url: fallbackUrl || null,
              })
              .eq("id", currentTask.customerId);
            if (updateError) {
              const message = updateError.message ?? "";
              if (!( /column/i.test(message) && /dropbox_/i.test(message) )) {
                throw updateError;
              }
            }
          }
          const nextMetadata = {
            ...(currentTask.metadata ?? {}),
            dropbox_client_path: fallbackPath,
            dropbox_brand_path: buildDropboxBrandFolderPath(fallbackPath),
            dropbox_client_shared_url: fallbackUrl || null,
          };
          const { error: taskUpdateError } = await supabase
            .from("activity_log")
            .update({ metadata: nextMetadata as Json })
            .eq("id", currentTask.id)
            .eq("team_id", effectiveTeamId);
          if (taskUpdateError) throw taskUpdateError;
          setDropboxClientPath(fallbackPath);
          setTask((prev) => (prev ? { ...prev, metadata: nextMetadata } : prev));
          toast.success("Dropbox-папку замовника підхоплено");
          if (options?.openExportDialog) {
            setDropboxFolderDraft(dropboxDisplayedFolderName);
            setDropboxFolderDialogOpen(true);
          }
          return;
        } catch {
          const message = getErrorMessage(error, "Не вдалося створити Dropbox-папку замовника");
          setDropboxFolderError(message);
          toast.error(message);
        }
      } finally {
        setDropboxExporting(false);
      }
    },
    [dropboxDisplayedFolderName, effectiveTeamId, ensureCanEdit, inspectDropboxFolder, task]
  );

  const handleExportToDropbox = useCallback(async () => {
    if (!task || !effectiveTeamId || !dropboxClientPath) return;
    if (!ensureCanEdit()) return;

    const normalizedFolderName = normalizeDropboxFolderNameDraft(dropboxFolderDraft);
    if (!normalizedFolderName) {
      setDropboxFolderError("Вкажіть назву папки замовлення.");
      return;
    }
    if (dropboxExportWarnings.length > 0) {
      setDropboxFolderError(dropboxExportWarnings[0]);
      return;
    }
    if (dropboxExportPlan.length === 0) {
      setDropboxFolderError("Немає файлів для експорту в Dropbox.");
      return;
    }

    setDropboxFolderError(null);
    setDropboxExporting(true);

    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) {
        throw new Error("Сесія закінчилась. Увійдіть знову, щоб експортувати в Dropbox.");
      }

      const { data: projectSessionData } = await supabase.auth.getSession();
      const projectToken = projectSessionData.session?.access_token;
      const projectResponse = await fetch("/.netlify/functions/dropbox-manage", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(projectToken ? { Authorization: `Bearer ${projectToken}` } : {}),
        },
        body: JSON.stringify({
          action: "create-project",
          clientPath: dropboxClientPath,
          projectName: normalizedFolderName,
        }),
      });
      const projectPayload = (await projectResponse.json().catch(() => null)) as
        | { projectPath?: string | null; projectSharedUrl?: string | null; error?: string | null }
        | null;
      if (!projectResponse.ok || !projectPayload?.projectPath) {
        throw new Error(projectPayload?.error || "Не вдалося підготувати Dropbox-папку замовлення.");
      }

      const projectPath = projectPayload.projectPath.trim();
      const filesPayload = [];
      for (const entry of dropboxExportPlan) {
        const storageBucket = entry.file.storage_bucket?.trim();
        const storagePath = entry.file.storage_path?.trim();
        if (!storageBucket || !storagePath) {
          throw new Error(`Не вдалося підготувати файл «${entry.file.file_name}» до експорту.`);
        }
        const fileName = buildDropboxExportFileName({
          clientLabel: dropboxClientLabel,
          outputKind: entry.outputKind,
          projectName: normalizedFolderName,
          orderNumber: dropboxOrderNumber,
          dateLabel: dropboxDateLabel,
          extension: getDropboxFileExtension(entry.file.file_name),
          archiveVersion: entry.role === "archive" ? entry.archiveVersion : undefined,
          exportLabel: entry.exportLabel,
        });
        filesPayload.push({
          storageBucket,
          storagePath,
          sourceFileId: entry.file.id,
          fileName,
          outputKind: entry.outputKind,
          role: entry.role,
          targetPath: `${projectPath}/${entry.role === "final" ? "Фінал" : "Архів"}/${fileName}`,
        });
      }

      const exportResponse = await fetch("/.netlify/functions/dropbox-export", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          teamId: effectiveTeamId,
          taskId: task.id,
          projectPath,
          files: filesPayload,
        }),
      });
      const exportPayload = (await exportResponse.json().catch(() => null)) as
        | {
            ok?: boolean;
            error?: string | null;
            projectSharedUrl?: string | null;
            uploaded?: Array<{
              sourceFileId?: string | null;
              fileName?: string | null;
              outputKind?: string | null;
              role?: string | null;
              dropboxPath?: string | null;
              dropboxSharedUrl?: string | null;
            }>;
          }
        | null;
      if (!exportResponse.ok || !exportPayload?.ok) {
        throw new Error(exportPayload?.error || "Не вдалося експортувати файли в Dropbox.");
      }

      const actorLabel = userId ? getMemberLabel(userId) : "System";
      const nowIso = new Date().toISOString();
      const selectionMetadataPatch = buildOutputSelectionMetadata(
        task.metadata ?? {},
        {
          visualization: [...selectedVisualizationOutputFileIds],
          layout: [...selectedLayoutOutputFileIds],
        },
        actorLabel,
        undefined,
        {
          visualization: Object.fromEntries(
            selectedVisualizationOutputFileIds
              .map((fileId, index) => {
                const value =
                  toNonEmptyString(dropboxFinalLabelDrafts[fileId]) ??
                  buildDropboxFinalLabelDefault(
                    designOutputFiles.find((file) => file.id === fileId && file.output_kind === "visualization")?.file_name,
                    { multiple: selectedVisualizationOutputFileIds.length > 1, index }
                  );
                return value ? ([fileId, value] as const) : null;
              })
              .filter((entry): entry is readonly [string, string] => !!entry)
          ),
          layout: Object.fromEntries(
            selectedLayoutOutputFileIds
              .map((fileId, index) => {
                const value =
                  toNonEmptyString(dropboxFinalLabelDrafts[fileId]) ??
                  buildDropboxFinalLabelDefault(
                    designOutputFiles.find((file) => file.id === fileId && file.output_kind === "layout")?.file_name,
                    { multiple: selectedLayoutOutputFileIds.length > 1, index }
                  );
                return value ? ([fileId, value] as const) : null;
              })
              .filter((entry): entry is readonly [string, string] => !!entry)
          ),
        }
      );
      const nextMetadata = {
        ...(task.metadata ?? {}),
        ...selectionMetadataPatch,
        dropbox_order_folder_name: normalizedFolderName,
        dropbox_order_folder_path: projectPath,
        dropbox_order_folder_shared_url: exportPayload.projectSharedUrl ?? projectPayload.projectSharedUrl ?? null,
        dropbox_last_exported_at: nowIso,
        dropbox_exports: (exportPayload.uploaded ?? []).map((file) => ({
          source_file_id: file.sourceFileId ?? null,
          file_name: file.fileName ?? null,
          output_kind: file.outputKind ?? null,
          role: file.role ?? null,
          dropbox_path: file.dropboxPath ?? null,
          dropbox_shared_url: file.dropboxSharedUrl ?? null,
          exported_at: nowIso,
        })),
      };

      const { error: updateError } = await supabase
        .from("activity_log")
        .update({ metadata: nextMetadata as Json })
        .eq("id", task.id)
        .eq("team_id", effectiveTeamId);
      if (updateError) throw updateError;

      setTask((prev) => (prev ? { ...prev, metadata: nextMetadata } : prev));
      setDropboxFolderDialogOpen(false);

      await logDesignTaskActivity({
        teamId: effectiveTeamId,
        designTaskId: task.id,
        quoteId: task.quoteId,
        userId,
        actorName: actorLabel,
        action: "design_output_selection",
        title: `Dropbox: експортовано ${filesPayload.length} файлів у «${normalizedFolderName}»`,
        metadata: {
          source: "dropbox_export",
          dropbox_order_folder_name: normalizedFolderName,
          dropbox_order_folder_path: projectPath,
          exported_count: filesPayload.length,
        },
      });
      await loadHistory();
      toast.success(`Експортовано в Dropbox: ${filesPayload.length} файлів`);
    } catch (error) {
      const message = getErrorMessage(error, "Не вдалося експортувати файли в Dropbox");
      setDropboxFolderError(message);
      toast.error(message);
    } finally {
      setDropboxExporting(false);
    }
  }, [
    buildOutputSelectionMetadata,
    dropboxClientLabel,
    dropboxClientPath,
    dropboxDateLabel,
    dropboxExportPlan,
    dropboxExportWarnings,
    dropboxFinalLabelDrafts,
    dropboxFolderDraft,
    dropboxOrderNumber,
    designOutputFiles,
    effectiveTeamId,
    ensureCanEdit,
    getMemberLabel,
    loadHistory,
    selectedLayoutOutputFileIds,
    selectedVisualizationOutputFileIds,
    task,
    userId,
  ]);

  if (loading) {
    return <PageLoading />;
  }

  if (error || !task) {
    return (
      <div className="p-6 text-destructive">
        Помилка: {error ?? "Задачу не знайдено"}
      </div>
    );
  }

  const isLinkedQuote = isUuid(task.quoteId);
  // Standalone Візуалізація tasks carry their own catalog product snapshot in
  // metadata.product (linked-quote tasks pull product data from the quote instead).
  const standaloneProduct =
    !isLinkedQuote && designTaskTypeShowsProduct(task.designTaskType)
      ? parseDesignTaskProduct((task.metadata as Record<string, unknown> | undefined)?.product)
      : null;
  const taskHeaderTitle = getTaskDisplayNumber(task);
  const taskHeaderName = task.title?.trim() || "Без назви";
  const taskManagerUserId =
    typeof task.metadata?.manager_user_id === "string" && task.metadata.manager_user_id
      ? (task.metadata.manager_user_id as string)
      : task.quoteManagerUserId ?? null;
  const taskOwnerRole = getTaskOwnerRole(task.metadata, task.creatorUserId ?? null, memberRoleById);
  const taskRoleLabel = taskOwnerRole === "designer" ? "Дизайнер" : "Менеджер";
  const taskRoleLabelLower = taskOwnerRole === "designer" ? "дизайнера" : "менеджера";
  const taskManagerLabel =
    (typeof task.metadata?.manager_label === "string" && task.metadata.manager_label.trim()) ||
    (taskManagerUserId ? getMemberLabel(taskManagerUserId) : "Не вказано");
  const taskManagerAvatar = taskManagerUserId ? getMemberAvatar(taskManagerUserId) : null;
  const canEditTaskTitle = !!task && !!userId && (task.assigneeUserId === userId || isCollaboratorOnTask || canManageAssignments);
  const startInlineTitleEdit = () => {
    if (!canEditTaskTitle) return;
    setRenameError(null);
    setTitleDraft(task?.title ?? "");
    setTitleEditing(true);
    window.setTimeout(() => {
      const input = titleInputRef.current;
      if (!input) return;
      input.focus();
      const nextValue = input.value ?? "";
      input.setSelectionRange(nextValue.length, nextValue.length);
    }, 0);
  };
  const cancelInlineTitleEdit = () => {
    setTitleDraft(task?.title ?? "");
    setRenameError(null);
    setTitleEditing(false);
  };
  const handleInlineTitleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      void submitRenameDialog(titleDraft);
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      cancelInlineTitleEdit();
    }
  };

  const changeRequestSnippet = (text: string, max = 60) => {
    const normalized = (text ?? "").replace(/\s+/g, " ").trim();
    if (!normalized) return "правка без опису";
    return normalized.length > max ? `${normalized.slice(0, max)}…` : normalized;
  };

  // Output card → backlink to the правка it answers, plus link/change/unlink popover.
  const renderOutputChangeRequestControl = (target: {
    id: string;
    kind: "file" | "link";
    changeRequestId: string | null;
  }) => {
    const linkedRequest = target.changeRequestId
      ? briefChangeRequestById.get(target.changeRequestId) ?? null
      : null;
    const canManageLink = !designTaskLockedByOther;
    const pickerOpen = outputLinkPickerId === target.id;
    const hasChangeRequests = briefChangeRequests.length > 0;
    if (!linkedRequest && !(canManageLink && hasChangeRequests)) return null;

    return (
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {linkedRequest ? (
          <HoverTip asChild label="Перейти до правки">
            <button
              type="button"
              onClick={() => jumpToChangeRequest(linkedRequest.id)}
              className="inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-1 text-2xs font-medium text-primary transition-colors hover:bg-primary/20"
            >
              <CornerUpLeft className="h-3 w-3 shrink-0" />
              <span className="truncate">У відповідь на: {changeRequestSnippet(linkedRequest.request_text, 40)}</span>
            </button>
          </HoverTip>
        ) : null}
        {canManageLink && hasChangeRequests ? (
          <Popover open={pickerOpen} onOpenChange={(open) => setOutputLinkPickerId(open ? target.id : null)}>
            <PopoverTrigger asChild>
              <Button type="button" size="xs" variant="ghost" className="gap-1 rounded-full px-2 text-2xs text-muted-foreground">
                <Link2 className="h-3 w-3" />
                {linkedRequest ? "Змінити" : "Привʼязати до правки"}
              </Button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-72 p-2">
              <div className="mb-1.5 px-1 text-2xs font-medium uppercase tracking-wide text-muted-foreground">
                Привʼязати до правки
              </div>
              <div className="max-h-64 space-y-1 overflow-y-auto">
                {briefChangeRequests.map((request) => {
                  const isCurrent = request.id === target.changeRequestId;
                  return (
                    <button
                      key={request.id}
                      type="button"
                      onClick={() => {
                        setOutputLinkPickerId(null);
                        if (!isCurrent) void linkDesignOutputToChangeRequest(target, request.id);
                      }}
                      className={cn(
                        "flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-muted",
                        isCurrent && "bg-primary/10"
                      )}
                    >
                      <MessageSquare className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                      <span className="min-w-0">
                        <span className="block truncate font-medium text-foreground">
                          {changeRequestSnippet(request.request_text, 44)}
                        </span>
                        <span className="block truncate text-3xs text-muted-foreground">
                          {request.requested_by_label ?? "Користувач"} · {formatDate(request.requested_at, true)}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
              {linkedRequest ? (
                <>
                  <div className="my-1 border-t border-line-subtle" />
                  <button
                    type="button"
                    onClick={() => {
                      setOutputLinkPickerId(null);
                      void linkDesignOutputToChangeRequest(target, null);
                    }}
                    className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-destructive transition-colors hover:bg-destructive/10"
                  >
                    <Link2Off className="h-3.5 w-3.5 shrink-0" />
                    Прибрати привʼязку
                  </button>
                </>
              ) : null}
            </PopoverContent>
          </Popover>
        ) : null}
      </div>
    );
  };

  // Live per-change-request elapsed time (accumulated + active session tick).
  const getChangeRequestTimerSeconds = (changeRequestId: string) => {
    const breakdown = designTimerBreakdown;
    const base = breakdown?.byChangeRequestSeconds?.[changeRequestId] ?? 0;
    if (!breakdown || breakdown.activeChangeRequestId !== changeRequestId || !breakdown.activeStartedAt) {
      return base;
    }
    const activeSeconds = Math.max(
      0,
      Math.floor((timerNowMs - new Date(breakdown.activeStartedAt).getTime()) / 1000)
    );
    return base + activeSeconds;
  };

  // Live time on initial/general work (sessions not attributed to a правка).

  // Правка card → time chip (accumulated time + play/pause for the designer).
  const renderChangeRequestTimerChip = (request: DesignBriefChangeRequest) => {
    const seconds = getChangeRequestTimerSeconds(request.id);
    const isActive =
      !!designTimerBreakdown &&
      designTimerBreakdown.activeChangeRequestId === request.id &&
      designTimerBreakdown.hasActive;
    const busy = changeRequestTimerBusyId === request.id;
    const hasTime = seconds > 0;
    const isNewest = request.id === newestChangeRequestId;
    // Only the newest правка (the active round) gets play/pause; older ones show read-only time.
    const canControl = canUseChangeRequestTimer && isNewest;
    if (!hasTime && !canControl && !isActive) return null;

    return (
      <div
        className={cn(
          "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-1 text-xs font-medium tabular-nums transition-colors",
          isActive
            ? "border-success/40 bg-success/10 text-success-foreground"
            : "border-line bg-tint-subtle text-muted-foreground"
        )}
        title={isActive ? "Таймер цієї правки активний" : "Час, витрачений на цю правку"}
      >
        <Timer className={cn("h-3.5 w-3.5", isActive && "animate-pulse")} />
        <span>{formatElapsedSeconds(seconds)}</span>
        {canControl ? (
          isActive ? (
            <HoverTip asChild label="Пауза">
              <button
                type="button"
                disabled={busy || !!timerBusy}
                onClick={() => void handlePauseTimer()}
                className="ml-0.5 inline-flex h-5 w-5 items-center justify-center rounded-full text-success-foreground transition-colors hover:bg-success/20 disabled:opacity-50"
                aria-label="Поставити таймер правки на паузу"
              >
                {busy || timerBusy === "pause" ? <Loader2 className="h-3 w-3 animate-spin" /> : <Pause className="h-3 w-3" />}
              </button>
            </HoverTip>
          ) : (
            <HoverTip asChild label="Запустити таймер цієї правки">
              <button
                type="button"
                disabled={busy || !!timerBusy || !!changeRequestTimerBusyId}
                onClick={() => void handleStartChangeRequestTimer(request.id)}
                className="ml-0.5 inline-flex h-5 w-5 items-center justify-center rounded-full text-foreground transition-colors hover:bg-primary/15 disabled:opacity-50"
                aria-label="Запустити таймер цієї правки"
              >
                {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Play className="h-3 w-3" />}
              </button>
            </HoverTip>
          )
        ) : null}
      </div>
    );
  };

  // Правка card → strip of visuals linked to it (preview + jump), plus an attach popover.
  const renderChangeRequestResultsStrip = (request: DesignBriefChangeRequest) => {
    const linked = designOutputsByChangeRequestId.get(request.id);
    const linkedFiles = linked?.files ?? [];
    const linkedLinks = linked?.links ?? [];
    const linkedCount = linkedFiles.length + linkedLinks.length;
    const canManageLink = !designTaskLockedByOther;
    const attachableFiles = designOutputFiles.filter((file) => file.change_request_id !== request.id);
    const attachableLinks = designOutputLinks.filter((link) => link.change_request_id !== request.id);
    const hasAttachable = attachableFiles.length + attachableLinks.length > 0;
    const pickerOpen = changeRequestAttachPickerId === request.id;
    if (linkedCount === 0 && !(canManageLink && hasAttachable)) return null;

    return (
      <div className="mt-3 rounded-lg border border-line bg-tint-subtle p-2.5">
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-2xs font-medium uppercase tracking-wide text-muted-foreground">
            <ImageIcon className="h-3.5 w-3.5" />
            Результати по цій правці
            {linkedCount > 0 ? (
              <span className="rounded-full bg-muted px-1.5 text-3xs text-foreground">{linkedCount}</span>
            ) : null}
          </div>
          {canManageLink && hasAttachable ? (
            <Popover
              open={pickerOpen}
              onOpenChange={(open) => setChangeRequestAttachPickerId(open ? request.id : null)}
            >
              <PopoverTrigger asChild>
                <Button type="button" size="xs" variant="ghost" className="gap-1 px-2 text-2xs text-muted-foreground">
                  <Link2 className="h-3 w-3" />
                  Привʼязати результат
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-72 p-2">
                <div className="mb-1.5 px-1 text-2xs font-medium uppercase tracking-wide text-muted-foreground">
                  Привʼязати результат до правки
                </div>
                <div className="max-h-64 space-y-1 overflow-y-auto">
                  {attachableFiles.map((file) => {
                    const displayName = getAttachmentDisplayFileName(file.file_name, file.storage_path, file.mime_type);
                    return (
                      <button
                        key={file.id}
                        type="button"
                        onClick={() => {
                          setChangeRequestAttachPickerId(null);
                          void linkDesignOutputToChangeRequest({ id: file.id, kind: "file" }, request.id);
                        }}
                        className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-muted"
                      >
                        <ImageIcon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                        <span className="min-w-0 flex-1 truncate text-foreground">{displayName}</span>
                        {file.change_request_id ? (
                          <span className="shrink-0 text-3xs text-warning-foreground">перепривʼязати</span>
                        ) : null}
                      </button>
                    );
                  })}
                  {attachableLinks.map((link) => (
                    <button
                      key={link.id}
                      type="button"
                      onClick={() => {
                        setChangeRequestAttachPickerId(null);
                        void linkDesignOutputToChangeRequest({ id: link.id, kind: "link" }, request.id);
                      }}
                      className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-muted"
                    >
                      <ExternalLink className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                      <span className="min-w-0 flex-1 truncate text-foreground">{link.label}</span>
                    </button>
                  ))}
                </div>
              </PopoverContent>
            </Popover>
          ) : null}
        </div>

        {linkedCount > 0 ? (
          <div className="flex flex-wrap gap-2">
            {linkedFiles.map((file) => {
              const displayName = getAttachmentDisplayFileName(file.file_name, file.storage_path, file.mime_type);
              const ext = getFileExtension(displayName);
              const isVideoFile = canPreviewVideo(ext) && Boolean(file.storage_bucket && file.storage_path);
              const previewable =
                canRenderStoragePreview(ext) && Boolean(file.storage_bucket && file.storage_path) && !isVideoFile;
              return (
                <div
                  key={file.id}
                  className="group/thumb relative h-16 w-16 overflow-hidden rounded-lg border border-line bg-tint-subtle"
                >
                  <button
                    type="button"
                    className="block h-full w-full cursor-pointer"
                    onClick={() => void openStorageFilePreview(file)}
                    title={`Переглянути: ${displayName}`}
                    aria-label={`Переглянути ${displayName}`}
                  >
                    {previewable ? (
                      <StorageObjectImage bucket={file.storage_bucket} path={file.storage_path} alt={displayName} variant="thumb" className="h-full w-full" />
                    ) : isVideoFile ? (
                      <StorageObjectVideo bucket={file.storage_bucket} path={file.storage_path} label={displayName} className="h-full w-full" />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-3xs font-semibold uppercase text-muted-foreground">
                        {ext}
                      </div>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => jumpToDesignOutput(file.id)}
                    className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-1 bg-background-glass py-0.5 text-3xs text-foreground opacity-0 transition-opacity group-hover/thumb:opacity-100"
                    title="Перейти до результату"
                  >
                    <ExternalLink className="h-2.5 w-2.5" /> до результату
                  </button>
                  {canManageLink ? (
                    <HoverTip asChild label="Відвʼязати">
                      <button
                        type="button"
                        onClick={() => void linkDesignOutputToChangeRequest({ id: file.id, kind: "file" }, null)}
                        className="absolute right-0.5 top-0.5 inline-flex h-4 w-4 items-center justify-center rounded-full bg-background-glass text-muted-foreground opacity-0 transition-opacity hover:text-destructive group-hover/thumb:opacity-100"
                        aria-label="Відвʼязати результат"
                      >
                        <X className="h-2.5 w-2.5" />
                      </button>
                    </HoverTip>
                  ) : null}
                </div>
              );
            })}
            {linkedLinks.map((link) => (
              <div
                key={link.id}
                className="group/thumb relative inline-flex items-center gap-1.5 rounded-lg border border-line bg-background-soft px-2.5 py-1.5 text-xs"
              >
                <HoverTip asChild label="Перейти до результату">
                  <button
                    type="button"
                    onClick={() => jumpToDesignOutput(link.id)}
                    className="inline-flex cursor-pointer items-center gap-1.5"
                  >
                    <ExternalLink className="h-3 w-3 text-muted-foreground" />
                    <span className="max-w-[160px] truncate text-foreground">{link.label}</span>
                  </button>
                </HoverTip>
                {canManageLink ? (
                  <HoverTip asChild label="Відвʼязати">
                    <button
                      type="button"
                      onClick={() => void linkDesignOutputToChangeRequest({ id: link.id, kind: "link" }, null)}
                      className="text-muted-foreground hover:text-destructive"
                      aria-label="Відвʼязати результат"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </HoverTip>
                ) : null}
              </div>
            ))}
          </div>
        ) : (
          <div className="text-2xs text-muted-foreground">Ще немає привʼязаних результатів.</div>
        )}
      </div>
    );
  };

  /** Список дизайнерів — спільний для олівця в сайдбарі і кнопки «Призначити дизайнера». */
  const renderAssigneeMenuItems = () => (
    <>
      <DropdownMenuLabel>Дизайнери</DropdownMenuLabel>
      {sortedDesignerMembers.length === 0 ? (
        <DropdownMenuItem disabled>Немає дизайнерів</DropdownMenuItem>
      ) : (
        sortedDesignerMembers.map((member) => {
          const workload = designerWorkloadById.get(member.id);
          return (
            <DropdownMenuItem key={member.id} onClick={() => void applyAssignee(member.id)} disabled={task.assigneeUserId === member.id} className="items-start gap-2 py-2">
              <AvatarBase src={member.avatarUrl ?? getMemberAvatar(member.id)} name={member.label} fallback={getInitials(member.label)} size={18} className="shrink-0 border-line" fallbackClassName="text-3xs font-semibold" />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline gap-2">
                  <span className="min-w-0 flex-1 truncate">{member.label}</span>
                  {workload ? <span className="shrink-0 text-2xs text-muted-foreground">{CAPACITY_LABEL_BY_LEVEL[workload.level]}</span> : null}
                </div>
                {workload ? <DesignerStatusLoad counts={workload} scaleMax={designerStatusScale} /> : null}
              </div>
              {workload ? (
                <Badge variant="outline" className={cn("ml-auto text-3xs", CAPACITY_BADGE_CLASS_BY_LEVEL[workload.level])}>
                  {workload.score}
                </Badge>
              ) : null}
              <Check className={cn("h-3.5 w-3.5 text-primary", task.assigneeUserId === member.id ? "opacity-100" : "opacity-0")} />
            </DropdownMenuItem>
          );
        })
      )}
      {task.assigneeUserId ? (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => void applyAssignee(null)}>Зняти виконавця</DropdownMenuItem>
        </>
      ) : null}
    </>
  );

  /** Смуга дій: основна, вторинна і текст стану. Рендер один — для шапки і для мобільної панелі. */
  const renderTaskActionBar = (options?: { className?: string }) => {
    const { primary, secondary, stateText } = actionPlan;
    if (!primary && !secondary && !stateText) return null;
    // Причину показуємо лише для ОСНОВНОЇ дії. Для вторинної вона йде в title:
    // «Повернути на правки» вимагає свіжого дедлайну майже завжди, і постійний
    // помаранчевий рядок під здоровою задачею читався б як поломка.
    const primaryReason = actionBlockReason(primary);
    const secondaryReason = actionBlockReason(secondary);

    const renderAction = (action: DesignTaskAction, variant: "primary" | "outline", reason: string | null) => {
      const label = action.id.kind === "timer" ? timerActionLabel : action.label;
      const busy = isActionBusy(action);
      return (
        <HoverTip asChild label={reason ?? undefined}>
          <Button
            variant={variant}
            className="gap-2"
            disabled={busy}
            aria-label={reason ?? undefined}
            onClick={() => runTaskAction(action)}
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {label}
          </Button>
        </HoverTip>
      );
    };

    return (
      <div className={cn("flex flex-col gap-1.5", options?.className)}>
        <div className="flex flex-wrap items-center gap-2">
          {stateText ? (
            <span className="inline-flex items-center gap-2 rounded-lg bg-tint px-3 py-1.5 text-sm text-muted-foreground">
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-muted-foreground/60" />
              {stateText}
            </span>
          ) : null}
          {primary && primary.id.kind === "assign_designer" ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button className="gap-2" disabled={!!assigningMemberId}>
                  {assigningMemberId ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
                  {primary.label}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-72">
                {renderAssigneeMenuItems()}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : primary ? (
            renderAction(primary, "primary", primaryReason)
          ) : null}
          {secondary ? renderAction(secondary, "outline", secondaryReason) : null}
        </div>
        {primaryReason ? (
          <div className="flex items-start gap-1.5 text-2xs tone-text-warning">
            <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
            <span>{primaryReason}</span>
          </div>
        ) : null}
      </div>
    );
  };

  const renderDesignOutputSection = (kind: DesignOutputKind) => {
    const groupedOutputs = groupedDesignOutputsByKind[kind];
    const selectedIdSet = kind === "visualization" ? selectedVisualizationOutputFileIdSet : selectedLayoutOutputFileIdSet;
    const selectedShareItems = selectedClientShareItems.filter((item) => item.kind === kind);
    const selectedShareIds = selectedShareItems.map((item) => item.key);
    const selectedShareIdSet = new Set(selectedShareIds);
    const requiresThisKind = kind === "visualization" ? requiresVisualizationOutput : requiresLayoutOutput;
    const kindLabel = DESIGN_OUTPUT_KIND_LABELS[kind];
    const kindIcon =
      kind === "visualization" ? <ImageIcon className="h-4 w-4 tone-text-info" /> : <PencilLine className="h-4 w-4 tone-text-success" />;
    const canSendSelectedOutputs = selectedShareIds.length > 0;
    const canSendEmail = canSendSelectedOutputs && Boolean(clientContact.email);
    const canSendViber = canSendSelectedOutputs && Boolean(clientContact.phone);
    // Вибір рядків спільний для обох табів, тому масові дії працюють тільки з
    // тим, що видно в поточному табі — інакше «Погодити» зачепило б приховане.
    const kindFileIds = groupedOutputs.flatMap((group) => group.files.map((file) => file.id));
    const kindRowKeys = new Set<string>([
      ...kindFileIds.map((id) => `file:${id}`),
      ...groupedOutputs.flatMap((group) => group.links.map((link) => `link:${link.id}`)),
    ]);
    const selectedRowKeysInKind = outputSelectionIds.filter((key) => kindRowKeys.has(key));
    const selectedFileIdsInKind = selectedRowKeysInKind
      .filter((key) => key.startsWith("file:"))
      .map((key) => key.slice("file:".length));
    const everySelectedFileApproved =
      selectedFileIdsInKind.length > 0 && selectedFileIdsInKind.every((id) => selectedIdSet.has(id));
    const everySelectedShared =
      selectedRowKeysInKind.length > 0 && selectedRowKeysInKind.every((key) => selectedShareIdSet.has(key));
    const totalFilesInKind = kindFileIds.length;
    const approvedCount = kindFileIds.filter((id) => selectedIdSet.has(id)).length;
    const sendHint =
      clientContact.entityKind === "lead"
        ? "Відправка лідові"
        : clientContact.entityKind === "customer"
          ? "Відправка замовнику"
          : "Контакт ще не визначений";

    const statusTone: Tone = approvedCount > 0 ? "success" : requiresThisKind ? "warning" : "neutral";
    const statusLine = (
      <div
        className={cn(
          "flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border px-4 py-3",
          toneSubtleClass[statusTone]
        )}
      >
        {kindIcon}
        <span className="text-sm font-semibold text-foreground">{kindLabel}</span>
        <span className="text-sm font-medium">
          {approvedCount > 0
            ? `Погоджено ${approvedCount} з ${totalFilesInKind}`
            : requiresThisKind
              ? "Обовʼязково для погодження — ще нічого не погоджено"
              : "Опціонально — погодження не обовʼязкове"}
        </span>
        <span className="text-xs text-muted-foreground">
          {approvedCount > 0
            ? "Погоджене піде у «Фінал» при експорті в Dropbox, решта — в «Архів»."
            : requiresThisKind && totalFilesInKind > 0
              ? // Смуга, на яку людина дивиться, коли гейт не пускає, — тут і має
                // стояти відповідь «а чим погоджують». Без неї галочка зліва
                // читалась як «обраний варіант». Порожньому розділу цей текст ні
                // до чого — там ще нічого погоджувати, і корисніша підказка
                // «що сюди кладуть».
                APPROVAL_GATE_HINT
              : kind === "visualization"
                ? "Тут має бути превʼю виробу або нанесення, яке погоджує замовник."
                : "Тут має бути фінальний друкарський / виробничий макет."}
        </span>
      </div>
    );

    const sendPanel = (
        <div className="rounded-xl border border-line bg-tint-subtle p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <Send className="h-4 w-4 text-muted-foreground" />
                <div className="text-sm font-semibold text-foreground">Відправка клієнту</div>
                <Badge variant="outline" className="text-3xs">
                  {selectedShareIds.length > 0 ? `У черзі: ${selectedShareIds.length}` : "Черга порожня"}
                </Badge>
              </div>
              <div className="max-w-2xl text-xs text-muted-foreground">
                {canSendSelectedOutputs
                  ? `${sendHint}. Черга не впливає на «Погоджено» — це окремий список для відправки.`
                  : `Познач матеріали тегом «Клієнту» в списку вище — вони зберуться сюди.`}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-2xs text-muted-foreground">
              <span className="inline-flex items-center gap-1 rounded-full border border-line bg-background-soft px-2 py-1">
                <Mail className="h-3 w-3 shrink-0" />
                {clientContact.email ?? "—"}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-line bg-background-soft px-2 py-1">
                <PhoneCall className="h-3 w-3 shrink-0" />
                {clientContact.phone ?? "—"}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-line bg-background-soft px-2 py-1">
                <Send className="h-3 w-3 shrink-0" />
                {clientContact.telegram ? formatTelegramHandle(clientContact.telegram) : "—"}
              </span>
              {selectedShareIds.length > 0 ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="rounded-full px-3 text-2xs"
                  disabled={sendingToClientKind !== null}
                  onClick={() =>
                    setClientShareSelectionIds((prev) =>
                      prev.filter((entry) => !selectedShareIdSet.has(entry))
                    )
                  }
                >
                  Очистити чергу
                </Button>
              ) : null}
            </div>
          </div>

          {selectedShareItems.length > 0 ? (
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              {selectedShareItems.map((item) => (
                <span
                  key={`share-chip-${item.key}`}
                  className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-primary/30 bg-primary/10 py-1 pl-2.5 pr-1 text-2xs text-primary"
                >
                  <span className="truncate" title={item.label}>
                    {item.label}
                  </span>
                  <button
                    type="button"
                    aria-label={`Прибрати з черги: ${item.label}`}
                    className="rounded-md p-0.5 text-primary/70 transition-colors hover:bg-primary/15 hover:text-primary"
                    onClick={() => toggleClientShareSelection(item.key)}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          ) : null}

          <div className="mt-3 grid gap-2 sm:grid-cols-3">
            <Button
              type="button"
              variant="outline"
              className="justify-center gap-2"
              disabled={!canSendEmail || sendingToClientKind !== null}
              onClick={() => void openClientDraft("email", kind)}
            >
              {sendingToClientKind === `${kind}:email` ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
              Email
              {!clientContact.email ? (
                <span className="text-3xs font-normal text-muted-foreground">немає адреси</span>
              ) : null}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="justify-center gap-2"
              disabled={!canSendSelectedOutputs || sendingToClientKind !== null}
              onClick={() => void openClientDraft("telegram", kind)}
            >
              {sendingToClientKind === `${kind}:telegram` ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              Telegram
            </Button>
            <Button
              type="button"
              variant="outline"
              className="justify-center gap-2"
              disabled={!canSendViber || sendingToClientKind !== null}
              onClick={() => void openClientDraft("viber", kind)}
            >
              {sendingToClientKind === `${kind}:viber` ? <Loader2 className="h-4 w-4 animate-spin" /> : <PhoneCall className="h-4 w-4" />}
              Viber
              {!clientContact.phone ? (
                <span className="text-3xs font-normal text-muted-foreground">немає телефону</span>
              ) : null}
            </Button>
          </div>
        </div>
    );

    return (
      <div className="space-y-4">
        {statusLine}

        {groupedOutputs.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-line bg-tint-subtle px-4 py-10 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full border border-line bg-tint-subtle text-muted-foreground">
              {kind === "visualization" ? <ImageIcon className="h-5 w-5" /> : <PencilLine className="h-5 w-5" />}
            </div>
            <div className="space-y-1">
              <div className="text-sm font-medium text-foreground">
                {kind === "visualization" ? "Ще немає візуалів" : "Ще немає макетів"}
              </div>
              <p className="mx-auto max-w-sm text-xs text-muted-foreground">
                {kind === "visualization"
                  ? "Для друку в замовлення має бути окремо погоджений візуал. Завантаж перший файл або додай посилання."
                  : "Для запуску в замовлення має бути окремо погоджений макет. Завантаж перший файл або додай посилання."}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button
                size="sm"
                className="gap-1.5"
                disabled={outputUploading || outputSaving}
                onClick={() => {
                  setUploadTargetKind(kind);
                  outputInputRef.current?.click();
                }}
              >
                {outputUploading && uploadTargetKind === kind ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Upload className="h-3.5 w-3.5" />
                )}
                Завантажити {kindLabel.toLowerCase()}
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="gap-1.5"
                disabled={outputSaving}
                onClick={() => openAddDesignLinkModal(kind)}
              >
                <Link2 className="h-3.5 w-3.5" />
                Додати посилання
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            {groupedOutputs.map((group) => {
              const selectedCountInGroup = selectedOutputItems.filter(
                (item) => item.groupKey === group.key && kindRowKeys.has(item.key)
              ).length;
              const hasSelection = selectedRowKeysInKind.length > 0;
              const allSelectedAlreadyInGroup =
                hasSelection && selectedCountInGroup === selectedRowKeysInKind.length;
              const canUngroup = group.key !== "__ungrouped__" && selectedCountInGroup > 0;
              return (
                <div key={`${kind}:${group.renderKey}`} className="space-y-2">
                  <div className="flex items-center gap-2.5">
                    <div className="text-2xs font-semibold uppercase tracking-caps text-muted-foreground">
                      {group.label}
                    </div>
                    <span className="text-2xs tabular-nums text-muted-foreground/70">
                      {group.files.length + group.links.length}
                    </span>
                    <div className="h-px flex-1 bg-border/50" />
                    {canUngroup ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="px-2 text-2xs"
                        disabled={outputSaving}
                        onClick={() => void handleUngroupSelectedOutputsFromGroup(group.key, selectedRowKeysInKind)}
                      >
                        Забрати з групи
                      </Button>
                    ) : null}
                    {hasSelection && !allSelectedAlreadyInGroup ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="px-2 text-2xs"
                        disabled={outputSaving}
                        onClick={() =>
                          void handleMoveSelectedOutputsToSpecificGroup(
                            group.key === "__ungrouped__" ? null : group.label,
                            selectedRowKeysInKind
                          )
                        }
                      >
                        Перемістити сюди
                      </Button>
                    ) : null}
                  </div>
                  <div className="space-y-2">
                    {group.files.map((file) => {
                      const displayName = getAttachmentDisplayFileName(file.file_name, file.storage_path, file.mime_type);
                      const ext = getFileExtension(displayName);
                      const isVideoFile = canPreviewVideo(ext) && Boolean(file.storage_bucket && file.storage_path);
                      const previewableFile = canRenderStoragePreview(ext) && Boolean(file.storage_bucket && file.storage_path) && !isVideoFile;
                      const downloadKey = getStorageFileKey(file);
                      const isDownloadPreparing = Boolean(downloadKey && downloadPreparingKey === downloadKey);
                      const previewKey = getStorageFileKey(file, "preview");
                      const isPreviewPreparing = Boolean(previewKey && previewPreparingKey === previewKey);
                      const rowKey = `file:${file.id}`;
                      const isApproved = selectedIdSet.has(file.id);
                      const isSharedWithClient = selectedShareIdSet.has(rowKey);
                      const isRowSelected = outputSelectionIds.includes(rowKey);
                      // Версію читаємо з самого імені: воно і є носієм правди
                      // за межами CRM. Файли до цієї зміни версії не мають —
                      // бейджа в них просто не буде.
                      const fileVersion = parseDesignOutputVersion(file.file_name);
                      return (
                        <div
                          key={file.id}
                          data-anchor-id={`output:${file.id}`}
                          className={cn(
                            "group/item rounded-xl border p-3 transition-colors",
                            isApproved
                              ? "border-success/40 bg-success/5 hover:bg-success/10"
                              : "border-line bg-background-soft hover:border-line-strong hover:bg-background-glass",
                            isRowSelected && !isApproved && "border-primary/40 bg-primary/5",
                            highlightedAnchorId === `output:${file.id}` &&
                              "ring-2 ring-primary/60 ring-offset-2 ring-offset-background"
                          )}
                        >
                          <div className="flex items-start gap-3">
                            <Checkbox
                              className="mt-1 shrink-0"
                              checked={isRowSelected}
                              disabled={outputSaving}
                              onCheckedChange={() => toggleOutputSelection(rowKey)}
                              aria-label={`Вибрати матеріал: ${displayName}`}
                            />
                            {isVideoFile ? (
                              <StorageObjectVideo
                                bucket={file.storage_bucket}
                                path={file.storage_path}
                                label={displayName}
                                onClick={() => void openStorageFilePreview(file, {
                                  onMissingCleanup: () => void handleRemoveDesignFile(file.id),
                                })}
                                className="h-11 w-11 shrink-0 cursor-pointer rounded-lg border border-line"
                              />
                            ) : previewableFile ? (
                              <StorageObjectImage
                                bucket={file.storage_bucket}
                                path={file.storage_path}
                                alt={displayName}
                                variant="thumb"
                                hoverPreview
                                className="h-11 w-11 shrink-0 rounded-lg border border-line bg-tint-subtle"
                              />
                            ) : (
                              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-line bg-tint-subtle text-3xs font-semibold uppercase text-muted-foreground">
                                {ext}
                              </div>
                            )}

                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-start justify-between gap-2">
                                <div className="min-w-0 flex-1 basis-48">
                                  <div className="flex min-w-0 items-center gap-1.5">
                                    {fileVersion && fileVersion > 1 ? (
                                      <span
                                        className="shrink-0 rounded-md border border-line bg-tint px-1.5 py-0.5 text-3xs font-semibold uppercase tracking-wide text-muted-foreground"
                                        title={`Версія ${fileVersion} — завантажено після ${fileVersion - 1}-ї правки`}
                                      >
                                        v{fileVersion}
                                      </span>
                                    ) : null}
                                    <div className="truncate text-sm font-medium text-foreground" title={displayName}>
                                      {displayName}
                                    </div>
                                  </div>
                                  <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground">
                                    <span>{formatFileSize(file.file_size)}</span>
                                    <span aria-hidden>·</span>
                                    <span>{formatDate(file.created_at, true)}</span>
                                    <span aria-hidden>·</span>
                                    <span className="inline-flex items-center gap-1">
                                      <AvatarBase
                                        src={file.uploaded_by ? getMemberAvatar(file.uploaded_by) : null}
                                        name={file.uploaded_by ? getMemberLabel(file.uploaded_by) : "Невідомий"}
                                        fallback={getInitials(file.uploaded_by ? getMemberLabel(file.uploaded_by) : "Невідомий")}
                                        size={14}
                                        className="shrink-0 border-line"
                                      />
                                      <span>{file.uploaded_by ? getMemberLabel(file.uploaded_by) : "Невідомий"}</span>
                                    </span>
                                  </div>
                                </div>

                                <div className="flex flex-wrap items-center justify-end gap-1.5">
                                  <button
                                    type="button"
                                    disabled={outputSaving}
                                    aria-pressed={isSharedWithClient}
                                    onClick={() => toggleClientShareSelection(rowKey)}
                                    title={
                                      isSharedWithClient
                                        ? "Прибрати з добірки для клієнта"
                                        : "Додати в добірку для клієнта"
                                    }
                                    className={cn(
                                      "inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-2xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50",
                                      isSharedWithClient
                                        ? "border border-primary/40 bg-primary/10 text-primary"
                                        : "border border-dashed border-line text-muted-foreground hover:border-line-strong hover:text-foreground"
                                    )}
                                  >
                                    <Send className="h-3 w-3" />
                                    Клієнту
                                  </button>
                                  <button
                                    type="button"
                                    disabled={outputSaving || !canManageAssignments}
                                    aria-pressed={isApproved}
                                    onClick={() => void handleSelectDesignOutputFile(file.id, kind)}
                                    title={
                                      !canManageAssignments
                                        ? "Погоджувати може тільки менеджер"
                                        : isApproved
                                          ? "Зняти погодження"
                                          : "Позначити як погоджене замовником"
                                    }
                                    className={cn(
                                      "inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-2xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50",
                                      isApproved
                                        ? "border border-success/40 bg-success/10 text-success-foreground hover:bg-success/20"
                                        : "border border-line-strong text-muted-foreground hover:border-success/40 hover:text-success-foreground"
                                    )}
                                  >
                                    <CheckCircle2 className="h-3 w-3" />
                                    {isApproved ? "Погоджено → Фінал" : "Погодити"}
                                  </button>
                                  <div className="flex items-center gap-0.5 border-l border-line-subtle pl-1.5">
                                  {file.storage_bucket && file.storage_path ? (
                                    <>
                                      <HoverTip asChild label={isPreviewPreparing ? "Готуємо превʼю" : "Переглянути файл"}>
                                        <Button
                                          size="iconSm"
                                          variant="ghost"
                                          aria-label={isPreviewPreparing ? "Готуємо превʼю файлу" : "Переглянути файл"}
                                          disabled={isPreviewPreparing}
                                          onClick={() => void openStorageFilePreview(file, {
                                            onMissingCleanup: () => void handleRemoveDesignFile(file.id),
                                          })}
                                        >
                                          {isPreviewPreparing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Eye className="h-4 w-4" />}
                                        </Button>
                                      </HoverTip>
                                      <HoverTip asChild label={isDownloadPreparing ? "Готуємо завантаження" : "Завантажити файл"}>
                                        <Button
                                          size="iconSm"
                                          variant="ghost"
                                          aria-label={isDownloadPreparing ? "Готуємо завантаження файлу" : "Завантажити файл"}
                                          disabled={isDownloadPreparing}
                                          onClick={() => void downloadStorageBackedFile(file)}
                                        >
                                          {isDownloadPreparing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                                        </Button>
                                      </HoverTip>
                                    </>
                                  ) : (
                                    <>
                                      <Button size="iconSm" variant="ghost" disabled aria-label="Перегляд недоступний">
                                        <Eye className="h-4 w-4" />
                                      </Button>
                                      <Button size="iconSm" variant="ghost" disabled aria-label="Завантаження недоступне">
                                        <Download className="h-4 w-4" />
                                      </Button>
                                    </>
                                  )}
                                  <Button
                                    size="iconSm"
                                    variant="ghost"
                                    className="text-destructive hover:text-destructive"
                                    aria-label="Видалити файл"
                                    disabled={outputSaving}
                                    onClick={() => void handleRemoveDesignFile(file.id)}
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </Button>
                                  </div>
                                </div>
                              </div>

                              {renderOutputChangeRequestControl({
                                id: file.id,
                                kind: "file",
                                changeRequestId: file.change_request_id ?? null,
                              })}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                    {group.links.map((link) => {
                      const rowKey = `link:${link.id}`;
                      const isSharedWithClient = selectedShareIdSet.has(rowKey);
                      const isRowSelected = outputSelectionIds.includes(rowKey);
                      return (
                      <div
                        key={link.id}
                        data-anchor-id={`output:${link.id}`}
                        className={cn(
                          "group/item rounded-xl border p-3 transition-colors",
                          isRowSelected
                            ? "border-primary/40 bg-primary/5"
                            : "border-line bg-background-soft hover:border-line-strong hover:bg-background-glass",
                          highlightedAnchorId === `output:${link.id}` &&
                            "ring-2 ring-primary/60 ring-offset-2 ring-offset-background"
                        )}
                      >
                        <div className="flex items-start gap-3">
                          <Checkbox
                            className="mt-1 shrink-0"
                            checked={isRowSelected}
                            disabled={outputSaving}
                            onCheckedChange={() => toggleOutputSelection(rowKey)}
                            aria-label={`Вибрати матеріал: ${link.label}`}
                          />
                          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-line bg-tint-subtle text-muted-foreground">
                            <Link2 className="h-4 w-4" />
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="min-w-0 flex-1 basis-48">
                                <a
                                  href={link.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="block min-w-0 truncate text-sm font-medium text-primary hover:underline"
                                  title={link.url}
                                >
                                  {link.label}
                                </a>
                                <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground">
                                  <span>{formatDate(link.created_at, true)}</span>
                                  <span aria-hidden>·</span>
                                  <span className="inline-flex items-center gap-1">
                                    <AvatarBase
                                      src={link.created_by ? getMemberAvatar(link.created_by) : null}
                                      name={link.created_by ? getMemberLabel(link.created_by) : "Невідомий"}
                                      fallback={getInitials(link.created_by ? getMemberLabel(link.created_by) : "Невідомий")}
                                      size={14}
                                      className="shrink-0 border-line"
                                    />
                                    <span>{link.created_by ? getMemberLabel(link.created_by) : "Невідомий"}</span>
                                  </span>
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  disabled={outputSaving}
                                  aria-pressed={isSharedWithClient}
                                  onClick={() => toggleClientShareSelection(rowKey)}
                                  title={
                                    isSharedWithClient
                                      ? "Прибрати з добірки для клієнта"
                                      : "Додати в добірку для клієнта"
                                  }
                                  className={cn(
                                    "inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-2xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50",
                                    isSharedWithClient
                                      ? "border border-primary/40 bg-primary/10 text-primary"
                                      : "border border-dashed border-line text-muted-foreground hover:border-line-strong hover:text-foreground"
                                  )}
                                >
                                  <Send className="h-3 w-3" />
                                  Клієнту
                                </button>
                                <div className="flex items-center gap-0.5 border-l border-line-subtle pl-1.5">
                                <Button size="iconSm" variant="ghost" asChild>
                                  <a href={link.url} target="_blank" rel="noopener noreferrer" aria-label="Відкрити посилання">
                                    <ExternalLink className="h-4 w-4" />
                                  </a>
                                </Button>
                                <Button
                                  size="iconSm"
                                  variant="ghost"
                                  aria-label="Скопіювати посилання"
                                  onClick={() => void copyText(link.url).catch(() => toast.error("Не вдалося скопіювати посилання"))}
                                >
                                  <Copy className="h-4 w-4" />
                                </Button>
                                <Button
                                  size="iconSm"
                                  variant="ghost"
                                  className="text-destructive hover:text-destructive"
                                  aria-label="Видалити посилання"
                                  disabled={outputSaving}
                                  onClick={() => void handleRemoveDesignLink(link.id)}
                                >
                                  <Trash2 className="h-4 w-4" />
                                </Button>
                                </div>
                              </div>
                            </div>

                            {renderOutputChangeRequestControl({
                              id: link.id,
                              kind: "link",
                              changeRequestId: link.change_request_id ?? null,
                            })}
                          </div>
                        </div>
                      </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {selectedRowKeysInKind.length > 0 ? (
          <div className="sticky bottom-3 z-docked flex flex-wrap items-center gap-1.5 rounded-xl border border-line bg-card-glass px-3 py-2 backdrop-blur">
            <span className="px-1 text-sm font-semibold text-foreground">
              Вибрано {selectedRowKeysInKind.length}
            </span>
            <div className="mx-1 h-5 w-px bg-border" />
            <Button
              size="sm"
              variant="ghost"
              className="gap-1.5 text-xs"
              disabled={outputSaving}
              onClick={() => applyClientShareToSelection(selectedRowKeysInKind, !everySelectedShared)}
            >
              <Send className="h-3.5 w-3.5" />
              {everySelectedShared ? "Прибрати з добірки" : "Клієнту"}
            </Button>
            {selectedFileIdsInKind.length > 0 ? (
              <HoverTip asChild label={canManageAssignments ? undefined : "Погоджувати може тільки менеджер"}>
                <Button
                  size="sm"
                  variant="ghost"
                  className="gap-1.5 text-xs"
                  disabled={outputSaving || !canManageAssignments}
                  aria-label={canManageAssignments ? undefined : "Погоджувати може тільки менеджер"}
                  onClick={() =>
                    void handleBulkApproveDesignOutputs(
                      selectedFileIdsInKind,
                      kind,
                      !everySelectedFileApproved
                    )
                  }
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {everySelectedFileApproved ? "Зняти погодження" : "Погодити"}
                </Button>
              </HoverTip>
            ) : null}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" variant="ghost" className="gap-1.5 text-xs" disabled={outputSaving}>
                  <FolderOpen className="h-3.5 w-3.5" />
                  У групу
                  <ChevronDown className="h-3 w-3" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                <DropdownMenuItem
                  onClick={() => void handleMoveSelectedOutputsToSpecificGroup(null, selectedRowKeysInKind)}
                >
                  Без групи
                </DropdownMenuItem>
                {designOutputGroups.map((groupLabel) => (
                  <DropdownMenuItem
                    key={`bulk-group-${groupLabel}`}
                    onClick={() =>
                      void handleMoveSelectedOutputsToSpecificGroup(groupLabel, selectedRowKeysInKind)
                    }
                  >
                    {groupLabel}
                  </DropdownMenuItem>
                ))}
                <DropdownMenuItem
                  onClick={() => {
                    setCreateGroupDraft("");
                    setCreateGroupError(null);
                    setCreateGroupOpen(true);
                  }}
                >
                  Створити групу…
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button
              size="sm"
              variant="ghost"
              className="gap-1.5 text-xs text-destructive hover:text-destructive"
              disabled={outputSaving}
              onClick={() => setBulkDeleteDialog({ open: true, keys: selectedRowKeysInKind })}
            >
              <Trash2 className="h-3.5 w-3.5" />
              Видалити
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="ml-auto text-xs text-muted-foreground"
              onClick={() => setOutputSelectionIds((prev) => prev.filter((key) => !kindRowKeys.has(key)))}
            >
              Зняти вибір
            </Button>
          </div>
        ) : null}

        {sendPanel}
      </div>
    );
  };

  const filePreviewDownloadKey =
    filePreview?.storageBucket && filePreview.storagePath
      ? getStorageFileKey({
          storage_bucket: filePreview.storageBucket,
          storage_path: filePreview.storagePath,
        })
      : null;
  const filePreviewDownloadPreparing = Boolean(
    filePreviewDownloadKey && downloadPreparingKey === filePreviewDownloadKey
  );

  const designResultCount = designOutputFiles.length + designOutputLinks.length;
  const designTaskTabs: Array<{
    value: DesignTaskPageTab;
    label: string;
    icon: AppIcon;
    badge?: string | number | null;
    attention?: boolean;
  }> = [
    {
      value: "brief",
      label: "ТЗ",
      icon: FileText,
      badge: briefChangeRequests.length > 0 ? `v${activeBriefVersion?.version ?? 1} · ${briefChangeRequests.length}` : `v${activeBriefVersion?.version ?? 1}`,
      attention: Boolean(renameError),
    },
    {
      value: "result",
      label: "Результат",
      icon: ImageIcon,
      badge: designResultCount || null,
    },
    ...(isLinkedQuote
      ? ([
          {
            value: "methods" as const,
            label: "Нанесення",
            icon: Layers,
            badge: task.methodsCount || null,
          },
        ] satisfies Array<{
          value: DesignTaskPageTab;
          label: string;
          icon: AppIcon;
          badge?: string | number | null;
          attention?: boolean;
        }>)
      : []),
    {
      value: "files",
      label: "Файли",
      icon: Paperclip,
      badge: attachments.length || null,
      attention: Boolean(customerAttachmentsError),
    },
  ];

  return (
    <div ref={layoutRootRef} className="@container/record w-full max-w-none pb-20 md:pb-0">
      {/* Курсори колег — див. QuoteDetailsPage. Канал на кожну задачу окремо. */}
      <LiveCursorsLayer pageKey={`design-task:${id ?? ""}`} />
      {/* Дві колонки — коли їх вміщає СТОРІНКА, а не вікно (`record-split`,
          REQ-294). Вужче рейка обговорення йде в шторку. */}
      <ThreadDockProvider>
      <div className="grid grid-cols-1 record-split:relative [--record-rail-w:21.25rem] record-wide:[--record-rail-w:25.75rem] record-split:h-(--record-page-h) record-split:grid-cols-[minmax(0,1.75fr)_var(--record-rail-w)] record-split:items-start record-split:overflow-hidden">
        <div className="min-w-0 space-y-4 record-split:min-h-0 record-split:h-full record-split:overflow-y-auto">
      {/* Шапка картки — спільна будова (хвиля Б3): крихти й дії, назва, один ряд властивостей. */}
      <EntityHeader
        className="px-4 pb-0 sm:px-5 md:px-6 xl:px-8"
        section="Дизайн"
        onBack={() => navigate("/design")}
        number={taskHeaderTitle}
        numberCopyMessage="Номер дизайн-задачі скопійовано"
        title={
          canEditTaskTitle ? (
            <div className="min-w-0">
                <Input
                  ref={titleInputRef}
                  value={titleDraft}
                  onChange={(event) => {
                    setTitleDraft(event.target.value);
                    if (renameError) setRenameError(null);
                  }}
                  onFocus={() => setTitleEditing(true)}
                  onBlur={() => {
                    if (renameSaving) return;
                    void submitRenameDialog(titleDraft);
                  }}
                  onKeyDown={handleInlineTitleKeyDown}
                  disabled={renameSaving || designTaskLockedByOther}
                  className={cn(
                    "h-auto min-w-0 rounded-none border-transparent bg-transparent px-0 py-0 text-xl font-semibold tracking-tight outline-none ring-0 transition-colors md:text-xl",
                    "cursor-text overflow-visible text-ellipsis whitespace-nowrap hover:border-transparent hover:bg-transparent focus:border-transparent focus:bg-transparent focus-visible:border-transparent focus-visible:ring-0",
                    titleEditing ? "text-foreground" : "text-foreground hover:text-foreground/90"
                  )}
                  placeholder="Вкажіть назву задачі"
                  title={taskHeaderName}
                />
                {renameError ? <div className="mt-1 text-xs font-normal text-destructive">{renameError}</div> : null}
            </div>
          ) : (
            <span className="block truncate" title={taskHeaderName}>{taskHeaderName}</span>
          )
        }
        properties={
          <>
            <EntityProp>
              <span className={cn("h-2 w-2 shrink-0 rounded-full", designStatusDotClass[task.status])} />
              {statusLabels[task.status]}
            </EntityProp>
            {designerReadiness.required ? (
              <DesignerReadinessProp readiness={designerReadiness} metadata={task.metadata} getLabel={getMemberLabel}
                getAvatar={getMemberAvatar} isInactive={(id) => memberInactiveById[id] ?? false} formatAt={(iso) => formatDate(iso, true)} />
            ) : (
              <>
            <EntityProp>
              <AvatarBase
                src={getMemberAvatar(task.assigneeUserId)}
                name={getMemberLabel(task.assigneeUserId)}
                fallback={getInitials(getMemberLabel(task.assigneeUserId))}
                size={16}
                className="border-line"
                inactive={task.assigneeUserId ? (memberInactiveById[task.assigneeUserId] ?? false) : false}
              />
              <span className="truncate max-w-[160px]">{getMemberLabel(task.assigneeUserId)}</span>
            </EntityProp>
            {taskCollaborators.length > 0 ? (
              <EntityProp>
                <span className="flex items-center -space-x-1.5">
                  {taskCollaborators.slice(0, 2).map((entry) => (
                    <AvatarBase
                      key={`task-meta-collaborator-${entry.userId}`}
                      src={entry.avatarUrl}
                      name={entry.label}
                      fallback={getInitials(entry.label)}
                      size={16}
                      className="border-line ring-2 ring-background"
                      inactive={memberInactiveById[entry.userId] ?? false}
                    />
                  ))}
                </span>
                <span className="truncate max-w-[180px]">
                  {taskCollaborators.length > 1 ? `Співвиконавці · ${taskCollaborators.length}` : "Співвиконавець"}
                </span>
              </EntityProp>
            ) : null}
              </>
            )}
            <Popover open={headerTypePopoverOpen} onOpenChange={setHeaderTypePopoverOpen}>
              <PopoverTrigger asChild>
                <EntityPropButton disabled={typeSaving || designTaskLockedByOther}>
                  {task.designTaskType ? (
                    (() => {
                      const TypeIcon = DESIGN_TASK_TYPE_ICONS[task.designTaskType];
                      return <TypeIcon className="h-3.5 w-3.5" />;
                    })()
                  ) : (
                    <Palette className="h-3.5 w-3.5" />
                  )}
                  <span>{task.designTaskType ? DESIGN_TASK_TYPE_LABELS[task.designTaskType] : "Тип задачі"}</span>
                  {typeSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                </EntityPropButton>
              </PopoverTrigger>
              <PopoverContent className="w-72 p-2" align="start">
                <div className="space-y-1">
                  {DESIGN_TASK_TYPE_OPTIONS.map((option) => {
                    const TypeIcon = DESIGN_TASK_TYPE_ICONS[option.value];
                    return (
                      <Button
                        key={option.value}
                        type="button"
                        variant="ghost"
                        size="md"
                        className="w-full justify-start gap-2 text-sm"
                        disabled={typeSaving || task.designTaskType === option.value}
                        onClick={() => void applyTaskType(option.value)}
                      >
                        <TypeIcon className="h-3.5 w-3.5" />
                        <span>{option.label}</span>
                        {task.designTaskType === option.value ? <Check className="ml-auto h-4 w-4" /> : null}
                      </Button>
                    );
                  })}
                </div>
              </PopoverContent>
            </Popover>
            {/* Оплата — лише для креативів: решті типів це поле не має сенсу. */}
            {task.designTaskType === "creative" ? (
              <CreativePayControl
                paid={Boolean(task.metadata?.design_creative_paid)}
                projectCost={
                  Number.isFinite(Number(task.metadata?.design_creative_project_cost))
                    ? Number(task.metadata?.design_creative_project_cost)
                    : null
                }
                creativePercent={creativePayDefaults?.percent ?? null}
                minCreativeCost={creativePayDefaults?.minCost ?? null}
                disabled={creativePaySaving || designTaskLockedByOther}
                saving={creativePaySaving}
                onSave={applyCreativePay}
              />
            ) : null}
            {/* Дедлайн — спільний пікер у режимі чернетки: клік по дню тут пише
                в базу, тому вибір застосовує «Зберегти», а не сам клік. */}
            <DateTimePicker
              value={deadlineDraftValue}
              onChange={(next) => {
                if (!next) {
                  setDeadlineDraftDate(undefined);
                  return;
                }
                setDeadlineDraftDate(next);
                setDeadlineTime(format(next, "HH:mm"));
              }}
              open={headerDeadlinePopoverOpen}
              onOpenChange={setHeaderDeadlinePopoverOpen}
              draft
              onDraftCommit={applyDeadlineDraft}
              saving={deadlineSaving}
              trigger={
                <EntityPropButton ref={deadlineTriggerRef} label="Дедлайн" disabled={deadlineSaving || designTaskLockedByOther}>
                  <span className={deadlineLabel.className}>{deadlineLabel.label}</span>
                </EntityPropButton>
              }
            />
            {/* Таймер і естімейт — один чип «витрачено / заплановано»: окремими
                вони не влазили в рядок поруч із рейкою. Клік — змінити естімейт. */}
            <EntityPropButton
              className={cn("tabular-nums", isTimerRunning && "border-success-soft-border bg-success-soft text-success-foreground")}
              disabled={designTaskLockedByOther}
              onClick={() => void openManualEstimateDialog()}
              title={estimateLabel === "Не вказано" ? "Додати естімейт" : "Змінити естімейт"}
            >
              <Timer className="h-3.5 w-3.5" />
              {timerElapsedLabel}
              <span className="text-muted-foreground">
                {estimateLabel === "Не вказано" ? "+ естімейт" : `/ ${estimateLabel}`}
              </span>
            </EntityPropButton>
          </>
        }
        actions={
          <>
            {/* У вузькому вигляді смуга живе в липкій панелі внизу — інакше вона видима двічі. */}
            {renderTaskActionBar({ className: "hidden record-split:flex" })}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="shrink-0">
                  <MoreVertical className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {isLinkedQuote ? (
                  <DropdownMenuItem onClick={() => navigate(`/orders/estimates/${task.quoteId}`)}>
                    <ExternalLink className="mr-2 h-4 w-4" />
                    Відкрити прорахунок
                  </DropdownMenuItem>
                ) : (
                  <DropdownMenuItem onClick={() => setAttachQuoteDialogOpen(true)}>
                    <Link2 className="mr-2 h-4 w-4" />
                    Привʼязати до прорахунку
                  </DropdownMenuItem>
                )}
                {canEditTaskTitle ? (
                  <DropdownMenuItem onClick={startInlineTitleEdit} disabled={renameSaving || designTaskLockedByOther}>
                    Редагувати назву
                  </DropdownMenuItem>
                ) : null}
                {/* У меню лишається те, чого немає в смузі дій: інакше та сама
                    дія дублюється кнопкою і пунктом. */}
                {allowedStatusTransitions
                  .filter((status) => !surfacedStatusActions.has(status))
                  .map((status) => {
                    const StatusIcon = DESIGN_STATUS_ICON_BY_STATUS[status];
                    return (
                      <DropdownMenuItem key={status} disabled={!!statusSaving} onClick={() => void updateTaskStatus(status)}>
                        <StatusIcon className={`mr-2 h-4 w-4 ${DESIGN_STATUS_ICON_COLOR_BY_STATUS[status]}`} />
                        {task ? getDesignStatusActionLabel(task.status, status) : statusLabels[status]}
                      </DropdownMenuItem>
                    );
                  })}
                {canManageAssignments && isAssignedToOther && canTakeOverForSelf ? (
                  <DropdownMenuItem disabled={!!assigningSelf} onClick={() => void assignTaskToMe()}>
                    {assigningSelf ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <UserPlus className="mr-2 h-4 w-4" />}
                    Призначити себе
                  </DropdownMenuItem>
                ) : null}
                <DesignTaskHandoverMenuItems task={task} teamId={effectiveTeamId} userId={userId} members={sortedDesignerMembers} canManageAssignments={canManageAssignments} getLabel={getMemberLabel} getAvatar={getMemberAvatar} ensureCanEdit={ensureCanEdit} pauseTimer={handlePauseTimer} loadHistory={loadHistory}
                  onApplied={(patch) => { setTask((prev) => (prev ? { ...prev, ...patch } : prev)); setDesignQueueTasks((prev) => prev.map((entry) => (entry.id === task.id ? { ...entry, ...patch } : entry))); }} />
                {canManageAssignments ? (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem className="text-destructive focus:text-destructive" disabled={deletingTask} onClick={() => requestDeleteTask()}>
                      {deletingTask ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Trash2 className="mr-2 h-4 w-4" />}
                      Видалити задачу
                    </DropdownMenuItem>
                  </>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        }
      />

      <EntityLockBanner
        lock={designTaskLock}
        subject="ТЗ"
        onRelease={designTaskLock.release}
        canForceRelease={accessRole === "owner" || jobRole === "seo"}
        className="mx-4 sm:mx-5 md:mx-6 xl:mx-8"
      />

      {/* У вузькому вигляді сторінку скролить вікно, і `top-0` ховав смугу ПІД
          шапкою застосунку — тож там вона липне під обв'язкою. Там же кнопка
          «Обговорення»: смуга видна завжди, хоч би куди догортали. */}
      <div className="sticky top-[var(--page-chrome-offset,var(--app-header-height))] z-30 flex items-center gap-2 border-b border-line-subtle bg-background-glass px-4 backdrop-blur record-split:top-0 sm:px-5 md:px-6 xl:px-8 xl:pr-10">
        {/* Вкладки підкресленням, як на прорахунку й замовленні (хвиля Б3), а не рамковими кнопками. */}
        <TabBar value={activeDesignTab} wrapperClassName="min-w-0 flex-1">
          {designTaskTabs.map((tab) => (
            <TabBarItem key={tab.value} value={tab.value} onSelect={(next) => setActiveDesignTab(next as DesignTaskPageTab)}>
              <span>{tab.label}</span>
              {tab.badge ? (
                <span className="inline-flex h-[18px] min-w-[18px] max-w-[120px] items-center justify-center truncate rounded-md bg-muted px-1.5 text-2xs tabular-nums text-muted-foreground">
                  {tab.badge}
                </span>
              ) : null}
              {tab.attention ? <span className="h-1.5 w-1.5 rounded-full bg-destructive" aria-hidden /> : null}
            </TabBarItem>
          ))}
        </TabBar>
        {effectiveTeamId ? <ThreadDockButton look="tab" /> : null}
      </div>

      <div className="space-y-8 px-4 sm:px-5 md:px-6 xl:px-8 xl:pr-10">
          <details open className={cn("group pb-4", activeDesignTab !== "brief" && "hidden")}>
            <summary className="mb-4 flex cursor-pointer list-none flex-wrap items-center justify-between gap-x-3 gap-y-2">
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-foreground/10 text-foreground ring-1 ring-foreground/10">
                  <FileText className="h-4 w-4" />
                </div>
                <div className="text-base font-semibold tracking-tight text-foreground">ТЗ для дизайнера</div>
                <div className="relative">
                  <button
                    type="button"
                    className="peer flex h-5 w-5 items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground"
                    aria-label="Інформація про ТЗ"
                    onClick={(event) => event.preventDefault()}
                  >
                    <CircleHelp className="h-3.5 w-3.5" />
                  </button>
                  <div className="pointer-events-none absolute left-1/2 top-full z-20 mt-2 w-56 -translate-x-1/2 rounded-md border border-line bg-popover px-3 py-2 text-2xs text-muted-foreground opacity-0 transition-opacity peer-hover:opacity-100 peer-focus-visible:opacity-100">
                    Опис задачі для дизайнера, версії ТЗ і правки від менеджера.
                  </div>
                </div>
                <Badge variant="outline" className="h-5 px-1.5 text-3xs font-normal">
                  v{activeBriefVersion?.version ?? 1}
                </Badge>
              </div>
              {/* Дії секції. Кнопки всередині <summary> самі згортали б блок —
                  тому кожна глушить подію. */}
              <div className="flex flex-wrap items-center justify-end gap-1.5">
                {hasBriefHistory ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="gap-1.5 text-xs text-muted-foreground"
                    aria-expanded={historyExpanded}
                    onClick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      setHistoryExpanded((prev) => !prev);
                    }}
                  >
                    <History className="h-3.5 w-3.5" />
                    Історія
                    <span className="tabular-nums">{briefVersions.length}</span>
                  </Button>
                ) : null}
                <Button
                  size="sm"
                  variant="outline"
                  className="gap-1.5 text-xs"
                  onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    setBriefEditorOpen(true);
                  }}
                >
                  <PencilLine className="h-3.5 w-3.5" />
                  Редагувати
                </Button>
                <Button
                  size="sm"
                  className="gap-1.5 text-xs"
                  disabled={changeRequestSaving || designTaskLockedByOther}
                  onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    openChangeRequestComposer();
                  }}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Правка
                </Button>
                <ChevronDown className="ml-1 h-4 w-4 text-muted-foreground transition-transform group-open:rotate-180" />
              </div>
            </summary>
            <div className="space-y-4">
              <DesignTaskProductSection product={standaloneProduct} standalone={!isLinkedQuote} taskId={task.id} teamId={effectiveTeamId} metadata={task.metadata} locked={designTaskLockedByOther} onMetadataSaved={(patch) => setTask((prev) => (prev ? { ...prev, metadata: { ...prev.metadata, ...patch } } : prev))} />
              {/* CARD 1: Brief */}
              <Card className="border-line bg-card-soft">
                <CardContent className="space-y-4 p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-2xs font-semibold uppercase tracking-caps text-muted-foreground">
                      Документ
                      {isLinkedQuote && quantityLabel !== "Не вказано" ? (
                        <Badge variant="outline" className="h-5 px-1.5 text-3xs font-normal normal-case tracking-normal">
                          Тираж: {quantityLabel}
                        </Badge>
                      ) : null}
                    </div>
                    {dictation.brief.button}
                  </div>

                  {briefInlineEditing || briefDirty ? (
                    <Textarea
                      ref={briefTextareaRef}
                      value={briefDraft}
                      onChange={(event) => {
                        setBriefDraft(event.target.value);
                        setBriefDirty(true);
                        resizeBriefTextarea(event.currentTarget, BRIEF_INLINE_TEXTAREA_MAX_HEIGHT);
                      }}
                      onBlur={handleBriefInlineBlur}
                      placeholder="Опишіть задачу для дизайнера…"
                      rows={1}
                      disabled={briefSaving || designTaskLockedByOther}
                      className={cn(BRIEF_TEXTAREA_CLASS, "min-h-[44px] overflow-hidden")}
                    />
                  ) : (
                    <div className="space-y-2">
                      <div className={cn("relative", briefCollapsedForComposer && "max-h-32 overflow-hidden")}>
                        <div
                          role="button"
                          tabIndex={0}
                          className={cn(
                            BRIEF_SURFACE_FRAME_CLASS,
                            "px-4 py-4",
                            briefCollapsedForComposer ? "cursor-pointer" : "cursor-text"
                          )}
                          aria-readonly="true"
                          // Поки триває набір правки, клік по згорнутому ТЗ РОЗГОРТАЄ
                          // його, а не вмикає редагування: людина зараз пише правку,
                          // і провалитись у редактор чужого документа з одного кліку —
                          // це не те, чого вона хотіла.
                          onClick={() =>
                            briefCollapsedForComposer
                              ? setChangeRequestContextExpanded(true)
                              : setBriefInlineEditing(true)
                          }
                          onKeyDown={(event) => {
                            if (event.key === "Enter" || event.key === " ") {
                              event.preventDefault();
                              if (briefCollapsedForComposer) setChangeRequestContextExpanded(true);
                              else setBriefInlineEditing(true);
                            }
                          }}
                        >
                          {briefDraft.trim() ? (
                            <div className={cn(BRIEF_SURFACE_TEXT_CLASS, "whitespace-pre-wrap break-words")}>
                              {renderInlineRichText(briefDraft)}
                            </div>
                          ) : (
                            <div className="text-sm italic leading-7 text-muted-foreground">
                              ТЗ ще не заповнено. Клікніть, щоб написати.
                            </div>
                          )}
                        </div>
                        {briefCollapsedForComposer ? (
                          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-card to-transparent" />
                        ) : null}
                      </div>
                      {changeRequestContextCollapsed || (changeRequestOpen && changeRequestContextExpanded) ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="gap-1.5 px-2 text-2xs text-muted-foreground hover:text-foreground"
                          onClick={() => setChangeRequestContextExpanded((prev) => !prev)}
                        >
                          <ChevronDown
                            className={cn("h-3.5 w-3.5 transition-transform", changeRequestContextExpanded && "rotate-180")}
                          />
                          {changeRequestContextExpanded ? "Згорнути ТЗ" : "Показати ТЗ повністю"}
                        </Button>
                      ) : null}
                    </div>
                  )}

                  {dictation.brief.strip}

                  {(briefInlineEditing || briefDirty) && (
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      {briefDirty && documentBlockers.length > 0 ? (
                        <p className="mr-auto text-xs text-destructive">
                          Заповніть обовʼязкові поля: {documentBlockers.join(", ")}.
                        </p>
                      ) : null}
                      {briefDirty ? (
                            <HoldButton
                              className="h-8 px-3 text-xs"
                              disabled={briefSaving || designTaskLockedByOther}
                              guard={briefDraft.trim().length > 0}
                              holdingLabel="Не відпускайте — скасую"
                              onConfirm={() => {
                                setBriefDraft(activeBriefVersion?.brief ?? task.designBrief ?? "");
                                setBriefDirty(false);
                                setBriefInlineEditing(false);
                              }}
                              tone="neutral"
                            >
                              Скасувати
                            </HoldButton>
                      ) : null}
                      <Button
                        size="sm"
                        onClick={() => void saveDesignBrief()}
                        disabled={briefSaving || designTaskLockedByOther || !briefDirty}
                        className="gap-1.5"
                      >
                        {briefSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                        Записати документ
                      </Button>
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* CARD 2: Change requests */}
              <Card className="border-line bg-card-soft">
                <CardContent className="space-y-3 p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-foreground">Правки та обговорення</span>
                      <Badge variant="outline" className="h-5 px-1.5 text-3xs font-normal">
                        {briefChangeRequests.length}
                      </Badge>
                    </div>
                    {!changeRequestOpen ? (
                      <Button
                        size="sm"
                        variant="outline"
                        className="gap-1.5"
                        disabled={changeRequestSaving || designTaskLockedByOther}
                        onClick={openChangeRequestComposer}
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Додати правку
                      </Button>
                    ) : null}
                  </div>

                  {changeRequestOpen ? (
                    <div
                      ref={changeRequestComposerRef}
                      // Акцент рамкою + кільцем: форма стоїть у стосі однакових
                      // сірих карток, і без власного тону її поява не читалась як
                      // «CRM перейшла в режим внесення правки».
                      className="relative space-y-3 rounded-lg border border-foreground/25 bg-foreground/[0.02] p-3 ring-1 ring-foreground/10"
                      {...changeRequestDropHandlers}
                    >
                      <FileDropOverlay
                        active={changeRequestDropOver}
                        hint="Приклад або скрін приліпиться до цієї правки"
                      />
                      <div className="flex items-center gap-2 text-2xs font-semibold uppercase tracking-caps text-foreground">
                        <Plus className="h-3.5 w-3.5" />
                        Нова правка
                      </div>
                      <Textarea
                        ref={changeRequestTextareaRef}
                        value={changeRequestDraft}
                        onChange={(event) => setChangeRequestDraft(event.target.value)}
                        placeholder="Опишіть правку. Що змінити, як саме, з посиланнями. Можна прикріпити приклади або скріни."
                        disabled={changeRequestSaving || designTaskLockedByOther}
                        className="min-h-[110px] resize-y border-0 bg-transparent px-0 focus-visible:ring-0 focus-visible:ring-offset-0"
                      />
                      {dictation.changeRequest.strip}

                      {changeRequestDraftAttachments.length > 0 ? (
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
                          {changeRequestDraftAttachments.map((attachment) => {
                            const extension = getFileExtension(attachment.file_name);
                            const isVideo =
                              canPreviewVideo(extension) && Boolean(attachment.storage_bucket && attachment.storage_path);
                            const previewable =
                              canRenderStoragePreview(extension) && Boolean(attachment.storage_bucket && attachment.storage_path) && !isVideo;
                            const previewKey = getStorageFileKey(attachment, "preview");
                            const isPreviewPreparing = Boolean(previewKey && previewPreparingKey === previewKey);
                            return (
                              <div
                                key={attachment.id}
                                className="group relative h-24 overflow-hidden rounded-md border border-line bg-tint-subtle"
                              >
                                <button
                                  type="button"
                                  className="block h-full w-full text-left"
                                  onClick={() => {
                                    if (isPreviewPreparing) return;
                                    void openStorageFilePreview({
                                      storage_bucket: attachment.storage_bucket,
                                      storage_path: attachment.storage_path,
                                      file_name: attachment.file_name,
                                      mime_type: attachment.mime_type,
                                    });
                                  }}
                                  aria-busy={isPreviewPreparing || undefined}
                                  aria-label={`Переглянути ${attachment.file_name}`}
                                >
                                  {isVideo ? (
                                    <StorageObjectVideo
                                      bucket={attachment.storage_bucket}
                                      path={attachment.storage_path}
                                      label={attachment.file_name}
                                      className="h-full w-full"
                                    />
                                  ) : previewable ? (
                                    <StorageObjectImage
                                      bucket={attachment.storage_bucket}
                                      path={attachment.storage_path}
                                      alt={attachment.file_name}
                                      variant="thumb"
                                      className="h-full w-full"
                                      imageClassName="bg-transparency-grid"
                                    />
                                  ) : (
                                    <div className="flex h-full w-full flex-col items-center justify-center gap-1 p-2 text-muted-foreground">
                                      <FileText className="h-6 w-6" />
                                      <span className="text-3xs uppercase">{extension}</span>
                                    </div>
                                  )}
                                  {isPreviewPreparing ? (
                                    <div className="pointer-events-none absolute inset-0 grid place-items-center bg-background-glass">
                                      <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                                    </div>
                                  ) : null}
                                </button>
                                <div className="pointer-events-none absolute bottom-0 left-0 right-0 truncate bg-background-glass px-1.5 py-0.5 text-3xs text-foreground">
                                  {attachment.file_name}
                                </div>
                                <Button
                                  type="button"
                                  size="icon"
                                  variant="destructive"
                                  className="absolute right-1 top-1 h-5 w-5 rounded-full opacity-0 transition-opacity group-hover:opacity-100"
                                  onClick={() => void removeChangeRequestDraftAttachment(attachment)}
                                  aria-label={`Прибрати ${attachment.file_name}`}
                                >
                                  <X className="h-3 w-3" />
                                </Button>
                              </div>
                            );
                          })}
                        </div>
                      ) : null}

                      <input
                        ref={changeRequestFileInputRef}
                        type="file"
                        multiple
                        className="hidden"
                        onChange={(event) => void uploadChangeRequestDraftAttachments(event.target.files)}
                      />

                      <div className="flex flex-wrap items-center gap-2 border-t border-line-subtle pt-3">
                        <Button
                          size="sm"
                          variant="ghost"
                          className="gap-1.5"
                          disabled={changeRequestUploading || changeRequestSaving || designTaskLockedByOther}
                          onClick={() => changeRequestFileInputRef.current?.click()}
                        >
                          {changeRequestUploading ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Paperclip className="h-3.5 w-3.5" />
                          )}
                          {changeRequestDraftAttachments.length > 0
                            ? `Прикріпити ще (${changeRequestDraftAttachments.length})`
                            : "Прикріпити файл"}
                        </Button>
                        {dictation.changeRequest.button}
                        <div className="ml-auto flex items-center gap-2">
                          {/* Затиск ЗАМІСТЬ вікна «Ви впевнені?»: один запобіжник, а не два
                              поспіль. Порожню чернетку скасовує звичайний натиск. */}
                          {changeRequestDraft.trim().length > 0 || changeRequestDraftAttachments.length > 0 ? (
                            <HoldButton
                              className="h-8 px-3 text-xs"
                              disabled={changeRequestSaving || designTaskLockedByOther}
                              holdingLabel="Не відпускайте — зітру"
                              onConfirm={() => void discardChangeRequestDraft()}
                              tone="neutral"
                            >
                              Скасувати
                            </HoldButton>
                          ) : (
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={changeRequestSaving || designTaskLockedByOther}
                              onClick={() => void discardChangeRequestDraft()}
                            >
                              Скасувати
                            </Button>
                          )}
                          <Button
                            size="sm"
                            className="gap-1.5"
                            onClick={() => void createBriefChangeRequest()}
                            disabled={
                              changeRequestSaving ||
                              designTaskLockedByOther ||
                              !changeRequestDraft.trim() ||
                              changeRequestUploading
                            }
                          >
                            {changeRequestSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                            Надіслати правку
                          </Button>
                        </div>
                      </div>
                    </div>
                  ) : null}

                  {briefChangeRequests.length === 0 && !changeRequestOpen ? (
                    <div className="rounded-lg border border-dashed border-line bg-tint-subtle px-4 py-8 text-center">
                      <MessageSquare className="mx-auto mb-2 h-8 w-8 text-muted-foreground/30" />
                      <p className="text-sm text-muted-foreground">Правок ще немає</p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Натисніть «Додати правку», щоб запропонувати зміну до ТЗ.
                      </p>
                    </div>
                  ) : null}

                  {/*
                   * Поки пишуть нову правку, стос попередніх згортається в один
                   * рядок. Інакше форма тонула між ними: попередні правки — це
                   * така сама «стіна тексту», як і саме ТЗ.
                   */}
                  {changeRequestContextCollapsed && briefChangeRequests.length > 0 ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="w-full justify-start gap-1.5 px-2 text-2xs text-muted-foreground hover:text-foreground"
                      onClick={() => setChangeRequestContextExpanded(true)}
                    >
                      <ChevronDown className="h-3.5 w-3.5" />
                      Показати попередні правки ({briefChangeRequests.length})
                    </Button>
                  ) : null}

                  {briefChangeRequests.length > 0 && !changeRequestContextCollapsed ? (
                    <div className="space-y-2">
                      {briefChangeRequests.map((request) => {
                        const isEditingChangeRequest = changeRequestEditingId === request.id;
                        const isSavingChangeRequest = changeRequestEditSavingId === request.id;
                        const isDeleting = changeRequestDeletingId === request.id;
                        const isOwn = Boolean(request.requested_by && userId && request.requested_by === userId);
                        const isNewestChangeRequest = request.id === newestChangeRequestId;
                        // Author may manage only the newest правка; CEO/admin manage any.
                        const canManageOwnChangeRequest =
                          (isOwn && isNewestChangeRequest) || canEditBriefChangeRequests;
                        const canDelete = canManageOwnChangeRequest;
                        const canEditOwn = canManageOwnChangeRequest;
                        const attachments = request.attachments ?? [];
                        const reactions = request.reactions ?? [];
                        const reactionGroups = reactions.reduce<Map<string, DesignBriefChangeRequestReaction[]>>(
                          (acc, reaction) => {
                            const list = acc.get(reaction.emoji) ?? [];
                            list.push(reaction);
                            acc.set(reaction.emoji, list);
                            return acc;
                          },
                          new Map()
                        );
                        const isPickerOpen = changeRequestReactionPickerId === request.id;
                        return (
                          <div
                            key={request.id}
                            data-anchor-id={`change_request:${request.id}`}
                            className={cn(
                              "rounded-lg border p-4 transition",
                              isNewestChangeRequest && briefChangeRequests.length > 1
                                ? "border-primary/60 bg-card-soft"
                                : "border-line bg-card-soft",
                              // Older правки recede (museum) but stay fully interactive — opacity restores on hover.
                              !isNewestChangeRequest &&
                                briefChangeRequests.length > 1 &&
                                highlightedAnchorId !== `change_request:${request.id}` &&
                                "opacity-70 hover:opacity-100",
                              highlightedAnchorId === `change_request:${request.id}` &&
                                "ring-2 ring-primary/60 ring-offset-2 ring-offset-background"
                            )}
                          >
                            {isNewestChangeRequest && briefChangeRequests.length > 1 ? (
                              <div className="mb-2.5 flex items-center gap-1.5">
                                <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 text-3xs font-medium text-primary">
                                  <span className="h-1.5 w-1.5 rounded-full bg-primary" />
                                  Активна правка
                                </span>
                              </div>
                            ) : null}
                            <div className="flex items-start justify-between gap-3">
                              <div className="flex min-w-0 items-center gap-2.5">
                                <AvatarBase
                                  src={getMemberAvatar(request.requested_by)}
                                  name={request.requested_by_label ?? "Користувач"}
                                  fallback={getInitials(request.requested_by_label ?? "Користувач")}
                                  size={28}
                                  className="text-3xs font-semibold"
                                />
                                <div className="min-w-0">
                                  <div className="truncate text-sm font-medium">
                                    {request.requested_by_label ?? "Користувач"}
                                  </div>
                                  <div className="text-xs text-muted-foreground">
                                    {formatDate(request.requested_at, true)}
                                    {request.edited_at ? (
                                      <span className="ml-1 italic">· ред. {formatDate(request.edited_at, true)}</span>
                                    ) : null}
                                  </div>
                                </div>
                              </div>
                              {renderChangeRequestTimerChip(request)}
                            </div>

                            <div className="mt-3">
                              {isEditingChangeRequest ? (
                                <Textarea
                                  value={changeRequestEditDraft}
                                  onChange={(event) => setChangeRequestEditDraft(event.target.value)}
                                  disabled={isSavingChangeRequest || designTaskLockedByOther}
                                  className="min-h-[96px] resize-y"
                                />
                              ) : (
                                <div className="whitespace-pre-wrap break-words text-sm text-foreground">
                                  {renderInlineRichText(request.request_text)}
                                </div>
                              )}
                            </div>

                            {!isEditingChangeRequest && attachments.length > 0 ? (
                              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
                                {attachments.map((attachment) => {
                                  const extension = getFileExtension(attachment.file_name);
                                  const isVideo =
                                    canPreviewVideo(extension) &&
                                    Boolean(attachment.storage_bucket && attachment.storage_path);
                                  const previewable =
                                    canRenderStoragePreview(extension) &&
                                    Boolean(attachment.storage_bucket && attachment.storage_path) &&
                                    !isVideo;
                                  const previewKey = getStorageFileKey(attachment, "preview");
                                  const isPreviewPreparing = Boolean(previewKey && previewPreparingKey === previewKey);
                                  return (
                                    <button
                                      key={attachment.id}
                                      type="button"
                                      className="group relative h-24 overflow-hidden rounded-md border border-line-strong bg-tint-subtle transition-colors hover:border-primary/40"
                                      onClick={() => {
                                        if (isPreviewPreparing) return;
                                        void openStorageFilePreview({
                                          storage_bucket: attachment.storage_bucket,
                                          storage_path: attachment.storage_path,
                                          file_name: attachment.file_name,
                                          mime_type: attachment.mime_type,
                                        });
                                      }}
                                      aria-busy={isPreviewPreparing || undefined}
                                      aria-label={`Переглянути ${attachment.file_name}`}
                                    >
                                      {isVideo ? (
                                        <StorageObjectVideo
                                          bucket={attachment.storage_bucket}
                                          path={attachment.storage_path}
                                          label={attachment.file_name}
                                          className="h-full w-full"
                                        />
                                      ) : previewable ? (
                                        <StorageObjectImage
                                          bucket={attachment.storage_bucket}
                                          path={attachment.storage_path}
                                          alt={attachment.file_name}
                                          variant="thumb"
                                          className="h-full w-full"
                                          imageClassName="bg-transparency-grid"
                                        />
                                      ) : (
                                        <div className="flex h-full w-full flex-col items-center justify-center gap-1 p-2 text-muted-foreground">
                                          <FileText className="h-6 w-6" />
                                          <span className="text-3xs uppercase">{extension}</span>
                                        </div>
                                      )}
                                      {isPreviewPreparing ? (
                                        <div className="pointer-events-none absolute inset-0 grid place-items-center bg-background-glass">
                                          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                                        </div>
                                      ) : null}
                                      <div className="pointer-events-none absolute bottom-0 left-0 right-0 truncate bg-background-glass px-1.5 py-0.5 text-3xs text-foreground">
                                        {attachment.file_name}
                                      </div>
                                    </button>
                                  );
                                })}
                              </div>
                            ) : null}

                            {!isEditingChangeRequest ? renderChangeRequestResultsStrip(request) : null}

                            {isEditingChangeRequest ? (
                              <div className="mt-3 flex items-center justify-end gap-2 border-t border-line-subtle pt-3">
                        <HoldButton
                          className="h-8 px-3 text-xs"
                          disabled={isSavingChangeRequest}
                          guard={changeRequestEditDraft.trim() !== (request.request_text ?? "").trim()}
                          holdingLabel="Не відпускайте — скасую"
                          onConfirm={cancelBriefChangeRequestEdit}
                          tone="neutral"
                        >
                          Скасувати
                        </HoldButton>
                                <Button
                                  size="sm"
                                  className="gap-1.5"
                                  disabled={isSavingChangeRequest || designTaskLockedByOther || !changeRequestEditDraft.trim()}
                                  onClick={() => void saveBriefChangeRequestEdit(request.id)}
                                >
                                  {isSavingChangeRequest ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                                  Зберегти
                                </Button>
                              </div>
                            ) : (
                              <div className="mt-3 flex items-center justify-between gap-2 border-t border-line-subtle pt-3">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {Array.from(reactionGroups.entries()).map(([emoji, entries]) => {
                                    const reactedByMe = entries.some((entry) => entry.user_id === userId);
                                    const reactionKey = `${request.id}:${emoji}`;
                                    const isToggling = changeRequestReactionTogglingKey === reactionKey;
                                    return (
                                      <div key={emoji} className="relative">
                                        <button
                                          type="button"
                                          disabled={isToggling || designTaskLockedByOther}
                                          onClick={() => void toggleChangeRequestReaction(request.id, emoji)}
                                          className={cn(
                                            "peer inline-flex h-7 items-center gap-1 rounded-full border px-2 text-xs transition-colors",
                                            reactedByMe
                                              ? "border-primary/40 bg-primary/10 text-primary"
                                              : "border-line bg-tint-subtle text-foreground hover:border-line-strong hover:bg-tint"
                                          )}
                                        >
                                          <span className="text-sm leading-none">{emoji}</span>
                                          <span className="font-medium">{entries.length}</span>
                                        </button>
                                        <div className="pointer-events-none absolute bottom-full left-1/2 z-30 mb-2 w-max max-w-[220px] -translate-x-1/2 rounded-md border border-line bg-popover px-2.5 py-2 opacity-0 transition-opacity peer-hover:opacity-100 peer-focus-visible:opacity-100">
                                          <div className="mb-1 flex items-center gap-1.5 text-3xs uppercase tracking-wider text-muted-foreground">
                                            <span className="text-sm leading-none">{emoji}</span>
                                            <span>
                                              {entries.length}{" "}
                                              {entries.length === 1
                                                ? "реакція"
                                                : entries.length < 5
                                                  ? "реакції"
                                                  : "реакцій"}
                                            </span>
                                          </div>
                                          <ul className="space-y-1">
                                            {entries.map((reaction) => {
                                              const label = reaction.user_label ?? "Користувач";
                                              return (
                                                <li
                                                  key={`${reaction.user_id}-${reaction.created_at}`}
                                                  className="flex items-center gap-1.5 text-xs text-foreground"
                                                >
                                                  <AvatarBase
                                                    src={getMemberAvatar(reaction.user_id)}
                                                    name={label}
                                                    fallback={getInitials(label)}
                                                    size={16}
                                                    className="border-line text-[8px] font-semibold"
                                                  />
                                                  <span className="truncate">{label}</span>
                                                </li>
                                              );
                                            })}
                                          </ul>
                                        </div>
                                      </div>
                                    );
                                  })}
                                  <Popover
                                    open={isPickerOpen}
                                    onOpenChange={(open) =>
                                      setChangeRequestReactionPickerId(open ? request.id : null)
                                    }
                                  >
                                    <PopoverTrigger asChild>
                                      <Button
                                        type="button"
                                        size="iconSm"
                                        variant="ghost"
                                        className="text-muted-foreground"
                                        disabled={designTaskLockedByOther || !userId}
                                        aria-label="Додати реакцію"
                                      >
                                        <SmilePlus className="h-3.5 w-3.5" />
                                      </Button>
                                    </PopoverTrigger>
                                    <PopoverContent className="w-auto p-2" align="start">
                                      <div className="flex items-center gap-1">
                                        {CHANGE_REQUEST_REACTION_EMOJIS.map((emoji) => (
                                          <button
                                            key={emoji}
                                            type="button"
                                            className="flex h-8 w-8 items-center justify-center rounded-md text-lg transition-colors hover:bg-muted"
                                            onClick={() => {
                                              setChangeRequestReactionPickerId(null);
                                              void toggleChangeRequestReaction(request.id, emoji);
                                            }}
                                          >
                                            {emoji}
                                          </button>
                                        ))}
                                      </div>
                                    </PopoverContent>
                                  </Popover>
                                </div>
                                <div className="flex items-center gap-1">
                                  {canEditOwn ? (
                                    <HoverTip asChild label="Редагувати">
                                      <Button
                                        type="button"
                                        size="iconSm"
                                        variant="ghost"
                                        disabled={designTaskLockedByOther || !!changeRequestEditSavingId}
                                        onClick={() => startBriefChangeRequestEdit(request)}
                                        aria-label="Редагувати правку"
                                      >
                                        <PencilLine className="h-3.5 w-3.5" />
                                      </Button>
                                    </HoverTip>
                                  ) : null}
                                  {canDelete ? (
                            <HoldButton
                              className="h-7 w-7 px-0 text-destructive"
                              disabled={isDeleting || designTaskLockedByOther}
                              holdingLabel={<Trash2 className="h-3.5 w-3.5" />}
                              onConfirm={() => void deleteBriefChangeRequest(request)}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </HoldButton>
                                  ) : null}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : null}
                </CardContent>
              </Card>

              {/* CARD 3: Історія версій — розкривається кнопкою «Історія» в шапці секції */}
              {hasBriefHistory && historyExpanded ? (
                <Card className="border-line bg-card-soft">
                  <CardContent className="p-5">
                    <div className="flex w-full items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <History className="h-4 w-4 text-muted-foreground" />
                        <span className="text-sm font-semibold text-foreground">Історія версій</span>
                        <Badge variant="outline" className="h-5 px-1.5 text-3xs font-normal">
                          {briefVersions.length}
                        </Badge>
                      </div>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="px-2 text-xs text-muted-foreground"
                        onClick={() => setHistoryExpanded(false)}
                      >
                        Згорнути
                      </Button>
                    </div>
                    {historyExpanded ? (
                      <div className="mt-4 space-y-3">
                        {[...briefVersions].reverse().map((version) => {
                          const linkedRequest = version.change_request_id
                            ? briefChangeRequestById.get(version.change_request_id)
                            : null;
                          return (
                            <div
                              key={version.id}
                              className="border-l-2 border-line-subtle pl-3"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                  <Badge variant="outline" className="h-5 px-1.5 text-3xs font-medium">
                                    v{version.version}
                                  </Badge>
                                  <span className="text-xs text-muted-foreground">
                                    {version.created_by_label ?? "System"}
                                  </span>
                                </div>
                                <span className="text-xs text-muted-foreground">
                                  {formatDate(version.created_at, true)}
                                </span>
                              </div>
                              {linkedRequest ? (
                                <div className="mt-1 text-xs text-muted-foreground">
                                  ↳ з правки:{" "}
                                  <span className="text-foreground">
                                    {linkedRequest.request_text.length > 80
                                      ? `${linkedRequest.request_text.slice(0, 80)}…`
                                      : linkedRequest.request_text}
                                  </span>
                                </div>
                              ) : null}
                              {version.brief ? (
                                <div className="mt-2 line-clamp-3 break-words text-xs text-muted-foreground">
                                  {version.brief}
                                </div>
                              ) : null}
                            </div>
                          );
                        })}
                      </div>
                    ) : null}
                  </CardContent>
                </Card>
              ) : null}
            </div>
          </details>

          <details open className={cn("group pb-4", activeDesignTab !== "discussion" && "hidden")}>
            <summary className="mb-4 flex cursor-pointer list-none items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary ring-1 ring-primary/15">
                  <MessageSquare className="h-4 w-4" />
                </div>
                <div className="text-base font-semibold tracking-tight text-foreground">Обговорення</div>
                <div className="relative">
                  <button
                    type="button"
                    className="peer flex h-5 w-5 items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground"
                    aria-label="Інформація про обговорення"
                    onClick={(event) => event.preventDefault()}
                  >
                    <CircleHelp className="h-3.5 w-3.5" />
                  </button>
                  <div className="pointer-events-none absolute left-1/2 top-full z-20 mt-2 w-56 -translate-x-1/2 rounded-md border border-line bg-popover px-3 py-2 text-2xs text-muted-foreground opacity-0 transition-opacity peer-hover:opacity-100 peer-focus-visible:opacity-100">
                    Коментарі дизайн-задачі та згадки з відповідного прорахунку.
                  </div>
                </div>
              </div>
              <ChevronDown className="h-4 w-4 text-muted-foreground transition-transform group-open:rotate-180" />
            </summary>
            <div className="pb-3">
              <span className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground/70">Коментарі та згадки</span>
            </div>
            {/* Композер іде після стрічки (order-2): спершу читаєш обговорення,
                потім пишеш — як у будь-якому чаті. */}
            <div className="flex flex-col gap-4">
              <div className="order-2 space-y-3 rounded-xl border border-line bg-card-soft p-4">
                <div className="text-sm font-medium text-foreground">Повідомити через коментар</div>
                {managerMembers.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {managerMembers.slice(0, 6).map((member) => (
                      <Button
                        key={member.id}
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => insertMentionIntoComment(member.id)}
                      >
                        @{mentionSuggestions.find((entry) => entry.id === member.id)?.alias ?? member.label}
                      </Button>
                    ))}
                  </div>
                ) : null}
                <div className="relative">
                  <Textarea
                    ref={quoteCommentTextareaRef}
                    value={quoteCommentDraft}
                    onChange={(event) => {
                      const cursor = event.target.selectionStart ?? event.target.value.length;
                      setQuoteCommentDraft(event.target.value);
                      syncMentionContext(event.target.value, cursor);
                    }}
                    onSelect={(event) => {
                      const cursor = event.currentTarget.selectionStart ?? event.currentTarget.value.length;
                      syncMentionContext(event.currentTarget.value, cursor);
                    }}
                    onKeyDown={handleQuoteCommentKeyDown}
                    placeholder={
                      isLinkedQuote
                        ? "Наприклад: @tania макети погоджені, можна запускати у виробництво."
                        : "Наприклад: @tania підготуй, будь ласка, ще варіант із темним фоном."
                    }
                    className="min-h-[110px]"
                  />
                  {mentionContext ? (
                    <div
                      className={cn(
                        "absolute left-0 right-0 z-30 overflow-hidden rounded-lg border border-line bg-popover",
                        mentionDropdown.side === "bottom" ? "top-full mt-1" : "bottom-full mb-1"
                      )}
                    >
                      {filteredMentionSuggestions.length > 0 ? (
                        <div className="overflow-y-auto py-1" style={{ maxHeight: `${mentionDropdown.maxHeight}px` }}>
                          {filteredMentionSuggestions.map((member, index) => (
                            <button
                              key={member.id}
                              type="button"
                              className={cn(
                                "flex w-full items-center gap-3 px-3 py-2 text-left transition-colors",
                                index === mentionActiveIndex ? "bg-foreground/10 text-foreground" : "hover:bg-tint"
                              )}
                              onMouseDown={(event) => {
                                event.preventDefault();
                                applyMentionSuggestion(member);
                              }}
                            >
                              <AvatarBase
                                src={member.avatarUrl}
                                name={member.label}
                                fallback={getInitials(member.label)}
                                size={24}
                                className="text-3xs font-semibold"
                              />
                              <div className="min-w-0 flex-1">
                                <div className="truncate text-sm font-medium">{member.label}</div>
                                <div className="truncate text-xs text-muted-foreground">@{member.alias}</div>
                              </div>
                            </button>
                          ))}
                        </div>
                      ) : (
                        <div className="px-3 py-2 text-xs text-muted-foreground">
                          {mentionContext.query ? `Немає збігів для @${mentionContext.query}` : "Немає доступних користувачів"}
                        </div>
                      )}
                    </div>
                  ) : null}
                </div>
                <div className="flex items-center justify-end gap-2">
                  {dictation.quoteComment.button}
                  <Button onClick={() => void handleSubmitQuoteComment()} disabled={quoteCommentSaving}>
                    {quoteCommentSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                    Надіслати коментар
                  </Button>
                </div>
              </div>
              <div className="order-1 space-y-3">
              {isLinkedQuote ? (
                <>
                  {quoteMentionsLoading ? (
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Завантаження згадок...
                    </div>
                  ) : quoteMentionsError ? (
                    <div className="text-sm text-destructive">{quoteMentionsError}</div>
                  ) : quoteMentionComments.length === 0 ? (
                    <p className="text-sm text-muted-foreground">Поки немає згадок у коментарях цього прорахунку.</p>
                  ) : (
                    <div className="space-y-3.5">
                      {quoteMentionComments.slice(0, 5).map((comment) => (
                        <div key={comment.id} className="flex items-start gap-2.5">
                          <AvatarBase
                            src={getMemberAvatar(comment.created_by)}
                            name={getMemberLabel(comment.created_by)}
                            fallback={getInitials(getMemberLabel(comment.created_by))}
                            size={28}
                            className="mt-0.5 shrink-0 border-line"
                            inactive={comment.created_by ? (memberInactiveById[comment.created_by] ?? false) : false}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-baseline gap-x-2">
                              <span className="text-sm font-semibold text-foreground">
                                {getMemberLabel(comment.created_by)}
                              </span>
                              <span className="text-2xs text-muted-foreground">
                                {formatDate(comment.created_at, true)}
                              </span>
                            </div>
                            <div className="mt-1 w-fit max-w-full whitespace-pre-wrap break-words rounded-xl rounded-tl-sm border border-line bg-tint-subtle px-3 py-2 text-sm line-clamp-3">
                              {renderInlineRichText(comment.body ?? "", { highlightMentions: true })}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  <Button variant="outline" className="w-full justify-start gap-2" onClick={() => navigate(`/orders/estimates/${task.quoteId}`)}>
                    <ExternalLink className="h-4 w-4" />
                    Відкрити коментарі прорахунку
                  </Button>
                </>
              ) : standaloneComments.length === 0 ? (
                <p className="text-sm text-muted-foreground">Поки немає коментарів у цій дизайн-задачі.</p>
              ) : (
                <div className="space-y-3.5">
                  {standaloneComments.slice(0, 10).map((comment) => (
                    <div key={comment.id} className="flex items-start gap-2.5">
                      <AvatarBase
                        src={getMemberAvatar(comment.created_by)}
                        name={getMemberLabel(comment.created_by)}
                        fallback={getInitials(getMemberLabel(comment.created_by))}
                        size={28}
                        className="mt-0.5 shrink-0 border-line"
                        inactive={comment.created_by ? (memberInactiveById[comment.created_by] ?? false) : false}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline gap-x-2">
                          <span className="text-sm font-semibold text-foreground">
                            {getMemberLabel(comment.created_by)}
                          </span>
                          <span className="text-2xs text-muted-foreground">
                            {formatDate(comment.created_at, true)}
                          </span>
                        </div>
                        <div className="mt-1 w-fit max-w-full whitespace-pre-wrap break-words rounded-xl rounded-tl-sm border border-line bg-tint-subtle px-3 py-2 text-sm">
                          {renderInlineRichText(comment.body ?? "", { highlightMentions: true })}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              </div>
            </div>
          </details>

          <details open className={cn("group pb-4", activeDesignTab !== "files" && "hidden")}>
            <summary className="mb-4 flex cursor-pointer list-none items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary ring-1 ring-primary/15">
                  <Paperclip className="h-4 w-4" />
                </div>
                <div className="text-base font-semibold tracking-tight text-foreground">Файли</div>
                <div className="relative">
                  <button
                    type="button"
                    className="peer flex h-5 w-5 items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground"
                    aria-label="Інформація про файли"
                    onClick={(event) => event.preventDefault()}
                  >
                    <CircleHelp className="h-3.5 w-3.5" />
                  </button>
                  <div className="pointer-events-none absolute left-1/2 top-full z-20 mt-2 w-56 -translate-x-1/2 rounded-md border border-line bg-popover px-3 py-2 text-2xs text-muted-foreground opacity-0 transition-opacity peer-hover:opacity-100 peer-focus-visible:opacity-100">
                    Матеріали для дизайну — те, що додали в дизайн-зону. Файли прорахунку
                    (договори, розміри) лежать на сусідньому чипі: вони тут для довідки,
                    а не як завдання.
                  </div>
                </div>
              </div>
              <ChevronDown className="h-4 w-4 text-muted-foreground transition-transform group-open:rotate-180" />
            </summary>
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3">
              {attachmentFilterAvailable ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { value: "brief" as const, label: "Для дизайну", count: attachmentSourceCounts.brief },
                      { value: "quote" as const, label: "Прорахунку", count: attachmentSourceCounts.quote },
                      { value: "all" as const, label: "Усі", count: attachments.length },
                    ]
                  ).map((chip) => (
                    <button
                      key={`files-filter-${chip.value}`}
                      type="button"
                      aria-pressed={filesSourceFilter === chip.value}
                      onClick={() => setFilesSourceFilter(chip.value)}
                      className={cn(
                        "inline-flex h-7 items-center gap-1.5 rounded-full border px-3 text-2xs font-medium transition-colors",
                        filesSourceFilter === chip.value
                          ? "border-primary/40 bg-primary/10 text-primary"
                          : "border-line text-muted-foreground hover:border-line-strong hover:text-foreground"
                      )}
                    >
                      {chip.label}
                      <span className="tabular-nums opacity-70">{chip.count}</span>
                    </button>
                  ))}
                </div>
              ) : (
                <span className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground/70">
                  {isLinkedQuote ? "Файли від замовника" : "Файли до ТЗ"}
                </span>
              )}
              <div className="flex items-center gap-2">
                <input
                  ref={attachmentInputRef}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={(event) => void handleUploadTaskAttachments(event.target.files)}
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="gap-1.5"
                  disabled={attachmentUploading}
                  onClick={() => attachmentInputRef.current?.click()}
                >
                  {attachmentUploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                  Додати файл
                </Button>
              </div>
            </div>
            <div className="space-y-2">
              {attachments.length === 0 ? (
                // Файли замовника підтягуються самі. Кнопка — лише після помилки: колишні
                // «Файли замовника ще не завантажені» + «Завантажити файли замовника»
                // читались як «ви ще нічого не вивантажили», і файли вантажили вдруге (REQ-295).
                isLinkedQuote && !customerAttachmentsLoaded ? (
                  customerAttachmentsError ? (
                    <div className="rounded-lg border border-dashed border-line p-3 text-sm text-muted-foreground space-y-3">
                      <div>Не вдалося показати файли замовника.</div>
                      <div className="text-xs text-destructive">{customerAttachmentsError}</div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={customerAttachmentsLoading}
                        onClick={() => void loadCustomerAttachments()}
                      >
                        Спробувати ще раз
                      </Button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 rounded-lg border border-dashed border-line p-3 text-sm text-muted-foreground">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Підтягуємо файли замовника…
                    </div>
                  )
                ) : (
                  <div className="rounded-lg border border-dashed border-line p-3 text-sm text-muted-foreground">
                    Немає вкладень
                  </div>
                )
              ) : (
                <div className="space-y-2.5">
                  {isLinkedQuote && !customerAttachmentsLoaded ? (
                    customerAttachmentsError ? (
                      <div className="flex items-center justify-between gap-3 rounded-lg border border-dashed border-line px-3 py-2 text-xs text-muted-foreground">
                        <span>Не вдалося показати файли замовника. Зараз показані лише файли з ТЗ.</span>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="px-2.5"
                          disabled={customerAttachmentsLoading}
                          onClick={() => void loadCustomerAttachments()}
                        >
                          Спробувати ще раз
                        </Button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 rounded-lg border border-dashed border-line px-3 py-2 text-xs text-muted-foreground">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Підтягуємо файли замовника…
                      </div>
                    )
                  ) : null}
                  {customerAttachmentsError ? <div className="text-xs text-destructive">{customerAttachmentsError}</div> : null}
                  <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
                  {visibleAttachments.map((file) => {
                    const displayName = getAttachmentDisplayFileName(file.file_name, file.storage_path, file.mime_type);
                    const extension = getFileExtension(displayName);
                    const isVideoFile = canPreviewVideo(extension) && Boolean(file.storage_bucket && file.storage_path);
                    const previewableImage = canRenderStoragePreview(extension) && Boolean(file.storage_bucket && file.storage_path) && !isVideoFile;
                    const downloadKey = getStorageFileKey(file);
                    const isDownloadPreparing = Boolean(downloadKey && downloadPreparingKey === downloadKey);
                    const attachmentSource = attachmentSourceById.get(file.id) ?? "brief";
                    return (
                      <div
                        key={file.id}
                        className="overflow-hidden rounded-xl border border-line bg-tint-subtle transition-colors hover:border-line-strong"
                      >
                        <div className="relative aspect-[16/10] w-full overflow-hidden bg-tint-subtle">
                          {isVideoFile ? (
                            <StorageObjectVideo
                              bucket={file.storage_bucket}
                              path={file.storage_path}
                              label={displayName}
                              onClick={() => void openStorageFilePreview(file)}
                              className="h-full w-full"
                            />
                          ) : previewableImage ? (
                            <StorageObjectImage
                              bucket={file.storage_bucket}
                              path={file.storage_path}
                              alt={displayName}
                              variant="thumb"
                              hoverPreview
                              className="h-full w-full"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-sm font-semibold uppercase text-muted-foreground">
                              {extension}
                            </div>
                          )}
                          <span
                            className={cn(
                              "absolute left-2 top-2 rounded-full border px-2 py-0.5 text-3xs font-medium",
                              attachmentSource === "quote"
                                ? "tone-info"
                                : "border-line bg-background-glass text-muted-foreground"
                            )}
                          >
                            {attachmentSource === "quote" ? "Прорахунку" : "Для дизайну"}
                          </span>
                        </div>
                        <div className="space-y-1.5 p-2.5">
                          <div className="truncate text-sm font-medium" title={displayName}>
                            {displayName}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                            <span>{formatFileSize(file.file_size)}</span>
                            <span aria-hidden>·</span>
                            <span>{formatDate(file.created_at, true)}</span>
                          </div>
                          <div className="flex items-center gap-1 border-t border-line-subtle pt-1.5">
                            {file.uploaded_by ? (
                              <span className="inline-flex min-w-0 items-center gap-1 text-2xs text-muted-foreground">
                                <AvatarBase
                                  src={getMemberAvatar(file.uploaded_by)}
                                  name={getMemberLabel(file.uploaded_by)}
                                  fallback={getInitials(getMemberLabel(file.uploaded_by))}
                                  size={14}
                                  className="shrink-0 border-line"
                                />
                                <span className="truncate">{getMemberLabel(file.uploaded_by)}</span>
                              </span>
                            ) : null}
                            <span className="flex-1" />
                            {file.storage_bucket && file.storage_path ? (
                              <>
                                <Button size="iconSm" variant="ghost" aria-label="Переглянути файл" onClick={() => void openStorageFilePreview(file)}>
                                  <Eye className="h-4 w-4" />
                                </Button>
                                <HoverTip asChild label={isDownloadPreparing ? "Готуємо завантаження" : "Завантажити файл"}>
                                  <Button
                                    size="iconSm"
                                    variant="ghost"
                                    aria-label={isDownloadPreparing ? "Готуємо завантаження файлу" : "Завантажити файл"}
                                    disabled={isDownloadPreparing}
                                    onClick={() => void downloadStorageBackedFile(file)}
                                  >
                                    {isDownloadPreparing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                                  </Button>
                                </HoverTip>
                              </>
                            ) : (
                              <>
                                <Button size="iconSm" variant="ghost" disabled aria-label="Перегляд недоступний">
                                  <Eye className="h-4 w-4" />
                                </Button>
                                <Button size="iconSm" variant="ghost" disabled aria-label="Завантаження недоступне">
                                  <Download className="h-4 w-4" />
                                </Button>
                              </>
                            )}
                            {canDeleteTaskBriefAttachment(file) ? (
                              <Button
                                size="iconSm"
                                variant="ghost"
                                className="text-destructive hover:text-destructive"
                                aria-label="Видалити файл"
                                disabled={attachmentDeletingId === file.id}
                                onClick={() => void handleRemoveTaskAttachment(file.id)}
                              >
                                {attachmentDeletingId === file.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                              </Button>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                  </div>
                  {visibleAttachments.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-line p-3 text-sm text-muted-foreground">
                      У цьому фільтрі немає файлів.
                    </div>
                  ) : null}
                </div>
              )}
            </div>
          </details>

          {isLinkedQuote ? (
            <details open className={cn("group pb-4", activeDesignTab !== "methods" && "hidden")}>
              <summary className="mb-4 flex cursor-pointer list-none items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary ring-1 ring-primary/15">
                    <Layers className="h-4 w-4" />
                  </div>
                  <div className="text-base font-semibold tracking-tight text-foreground">Нанесення</div>
                  <div className="relative">
                    <button
                      type="button"
                      className="peer flex h-5 w-5 items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground"
                      aria-label="Інформація про нанесення"
                      onClick={(event) => event.preventDefault()}
                    >
                      <CircleHelp className="h-3.5 w-3.5" />
                    </button>
                    <div className="pointer-events-none absolute left-1/2 top-full z-20 mt-2 w-56 -translate-x-1/2 rounded-md border border-line bg-popover px-3 py-2 text-2xs text-muted-foreground opacity-0 transition-opacity peer-hover:opacity-100 peer-focus-visible:opacity-100">
                      Методи нанесення, позиції та розміри з привʼязаного прорахунку.
                    </div>
                  </div>
                </div>
                <ChevronDown className="h-4 w-4 text-muted-foreground transition-transform group-open:rotate-180" />
              </summary>
              <div className="flex items-center justify-between pb-3">
                <span className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground/70">Нанесення</span>
                {task.methodsCount ? <Badge variant="outline" className="text-xs font-normal">{task.methodsCount} нанес.</Badge> : null}
              </div>
              <div className="space-y-2">
                {methods.length > 0 ? (
                  methods.map((method, idx) => (
                    <div key={idx} className="border-b border-line-subtle py-2.5 text-sm last:border-b-0">
                      <div className="font-medium text-foreground/90">Метод {idx + 1}: {getMethodLabel(method.method_id ?? null)}</div>
                      <div className="text-xs text-muted-foreground mt-1">
                        {getPrintPositionLabel(method.print_position_id ?? method.print_position_label ?? null)} ·{" "}
                        {method.print_width_mm ?? "—"} × {method.print_height_mm ?? "—"} мм
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="rounded-lg border border-dashed border-line px-3 py-4 text-sm text-muted-foreground/70 text-center">
                    Немає даних про нанесення
                  </div>
                )}
              </div>
            </details>
          ) : null}

          <details open className={cn("group pb-4", activeDesignTab !== "result" && "hidden")}>
            <summary className="mb-4 flex cursor-pointer list-none items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary ring-1 ring-primary/15">
                  <ImageIcon className="h-4 w-4" />
                </div>
                <div className="text-base font-semibold tracking-tight text-foreground">Результат дизайнера</div>
                <div className="relative">
                  <button
                    type="button"
                    className="peer flex h-5 w-5 items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground"
                    aria-label="Інформація про результат"
                    onClick={(event) => event.preventDefault()}
                  >
                    <CircleHelp className="h-3.5 w-3.5" />
                  </button>
                  <div className="pointer-events-none absolute left-1/2 top-full z-20 mt-2 w-56 -translate-x-1/2 rounded-md border border-line bg-popover px-3 py-2 text-2xs text-muted-foreground opacity-0 transition-opacity peer-hover:opacity-100 peer-focus-visible:opacity-100">
                    Готові візуалізації, макети та посилання від дизайнера.
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2.5">
                <Badge variant="outline" className="text-xs font-normal text-muted-foreground">
                  {designOutputFiles.length + designOutputLinks.length} матеріалів
                </Badge>
                <ChevronDown className="h-4 w-4 text-muted-foreground transition-transform group-open:rotate-180" />
              </div>
            </summary>
            <div className="space-y-4">
            <input
              ref={outputInputRef}
              type="file"
              className="hidden"
              multiple
              accept={DESIGN_OUTPUT_ACCEPT_BY_KIND[uploadTargetKind]}
              onChange={(event) => void handleUploadDesignOutputs(event.target.files)}
            />
            <Tabs
              value={activeDesignOutputTab}
              onValueChange={(value) => {
                const nextKind = value as DesignOutputKind;
                setActiveDesignOutputTab(nextKind);
                setUploadTargetKind(nextKind);
                setAddLinkKind(nextKind);
                // Масові дії показуються під видимим табом, тож вибір із
                // попереднього не має «тягнутись» у наступний невидимим.
                setOutputSelectionIds([]);
              }}
              className="w-full"
            >
              <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <TabsList className="h-auto justify-start gap-1 border border-line bg-transparent p-1">
                  <TabsTrigger value="visualization" className="gap-2">
                    <ImageIcon className="h-4 w-4" />
                    <span>Візуал</span>
                    <span className="rounded-full border border-line bg-tint px-1.5 py-0.5 text-3xs tabular-nums text-muted-foreground">
                      {designOutputCountByKind.visualization}
                    </span>
                    {selectedVisualizationOutputFileIds.length > 0 ? (
                      <span className="rounded-full border border-success/30 bg-success/10 px-1.5 py-0.5 text-3xs text-success-foreground">
                        {selectedVisualizationOutputFileIds.length}
                      </span>
                    ) : null}
                  </TabsTrigger>
                  <TabsTrigger value="layout" className="gap-2">
                    <PencilLine className="h-4 w-4" />
                    <span>Макет</span>
                    <span className="rounded-full border border-line bg-tint px-1.5 py-0.5 text-3xs tabular-nums text-muted-foreground">
                      {designOutputCountByKind.layout}
                    </span>
                    {selectedLayoutOutputFileIds.length > 0 ? (
                      <span className="rounded-full border border-success/30 bg-success/10 px-1.5 py-0.5 text-3xs text-success-foreground">
                        {selectedLayoutOutputFileIds.length}
                      </span>
                    ) : null}
                  </TabsTrigger>
                </TabsList>

                <div className="flex flex-wrap items-center gap-2">
                  <Select value={uploadTargetGroup} onValueChange={setUploadTargetGroup}>
                    <SelectTrigger
                      className="w-full text-xs sm:w-auto sm:min-w-[150px]"
                      aria-label="Група для нових матеріалів"
                      title="Куди потраплять нові завантаження й посилання"
                    >
                      <SelectValue placeholder="Без групи" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">Без групи</SelectItem>
                      {designOutputGroups.map((group) => (
                        <SelectItem key={group} value={group}>
                          {group}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button
                    size="md"
                    className="gap-1.5"
                    disabled={outputUploading || outputSaving}
                    onClick={() => outputInputRef.current?.click()}
                  >
                    {outputUploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                    Завантажити {DESIGN_OUTPUT_KIND_LABELS[uploadTargetKind].toLowerCase()}
                  </Button>
                  <Button
                    size="md"
                    variant="outline"
                    className="gap-1.5"
                    disabled={outputSaving}
                    onClick={() => openAddDesignLinkModal(uploadTargetKind)}
                  >
                    <Link2 className="h-3.5 w-3.5" />
                    Посилання
                  </Button>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button size="icon" variant="ghost" disabled={outputSaving} aria-label="Більше дій">
                        <MoreVertical className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem
                        onClick={() => {
                          setCreateGroupDraft("");
                          setCreateGroupError(null);
                          setCreateGroupOpen(true);
                        }}
                      >
                        Створити групу
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </div>

              <TabsContent value="visualization" className="mt-0">
                {renderDesignOutputSection("visualization")}
              </TabsContent>
              <TabsContent value="layout" className="mt-0">
                {renderDesignOutputSection("layout")}
              </TabsContent>
            </Tabs>

            <Card className="overflow-hidden border border-line bg-card-soft">
              <CardContent className="p-0">
                {/* Матеріали ВІД замовника живуть у теці «Бренд», а не у вкладеннях
                    задачі: брендбук належить клієнту, а не одній роботі, і не має
                    роздувати наше сховище. Досі теки були порожні у всіх 12
                    замовників — просто тому, що дороги до них з CRM не існувало. */}
                <div className="flex flex-wrap items-center gap-x-4 gap-y-3 border-b border-line-subtle p-4">
                  <DropboxIcon className="h-8 w-8 shrink-0 opacity-80" />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-foreground">Матеріали замовника</div>
                    <div
                      className="truncate text-xs text-muted-foreground"
                      title={`Tosho Team Folder/Замовники/${dropboxClientLabel}/Бренд`}
                    >
                      Брендбук, лого, шрифти — {`Замовники/${dropboxClientLabel}/Бренд`}
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    className="gap-2"
                    disabled={brandLinkBusy}
                    onClick={() => void openBrandFolder()}
                  >
                    {brandLinkBusy ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <ExternalLink className="h-4 w-4" />
                    )}
                    {dropboxBrandUrl ? "Відкрити теку" : "Створити й відкрити"}
                  </Button>
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-3 p-4">
                  <DropboxIcon className="h-8 w-8 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-foreground">Експорт у папку замовлення</div>
                    <div
                      className="truncate text-xs text-muted-foreground"
                      title={`Tosho Team Folder/Замовники/${dropboxClientLabel}/Замовлення/${dropboxDisplayedFolderName}`}
                    >
                      {`Tosho Team Folder/Замовники/${dropboxClientLabel}/Замовлення/${dropboxDisplayedFolderName}`}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="rounded-lg border border-success/30 bg-success/5 px-3 py-1.5 text-center">
                      <div className="text-base font-semibold tabular-nums text-success-foreground">
                        {dropboxExportPlan.filter((entry) => entry.role === "final").length}
                      </div>
                      <div className="text-3xs uppercase tracking-caps text-muted-foreground">Фінал</div>
                    </div>
                    <div className="rounded-lg border border-line bg-tint-subtle px-3 py-1.5 text-center">
                      <div className="text-base font-semibold tabular-nums text-foreground">
                        {dropboxExportPlan.filter((entry) => entry.role === "archive").length}
                      </div>
                      <div className="text-3xs uppercase tracking-caps text-muted-foreground">Архів</div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {dropboxClientPath && dropboxSyncState === "synced" ? (
                      <>
                        <Button
                          size="sm"
                          className="gap-2"
                          disabled={!latestDropboxFolderPath && !latestDropboxFolderSharedUrl}
                          onClick={() => void openDropboxOrderFolder()}
                        >
                          <FolderOpen className="h-4 w-4" />
                          Відкрити папку
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="gap-2"
                          disabled={dropboxExporting || !dropboxCanExport}
                          onClick={openDropboxExportDialog}
                        >
                          {dropboxExporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <CloudUpload className="h-4 w-4" />}
                          Оновити
                        </Button>
                      </>
                    ) : (
                      <>
                        <Button
                          size="sm"
                          className="gap-2"
                          disabled={dropboxExporting || (!dropboxCanExport && !!dropboxClientPath)}
                          onClick={dropboxClientPath ? openDropboxExportDialog : () => void createDropboxClientFolder({ openExportDialog: true })}
                        >
                          {dropboxExporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <CloudUpload className="h-4 w-4" />}
                          {dropboxClientPath
                            ? dropboxSyncState === "stale"
                              ? "Оновити в Dropbox"
                              : "Перенести в Dropbox"
                            : "Створити папку і продовжити"}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="gap-2"
                          disabled={!latestDropboxFolderPath && !latestDropboxFolderSharedUrl}
                          onClick={() => void openDropboxOrderFolder()}
                        >
                          <FolderOpen className="h-4 w-4" />
                          Відкрити папку
                        </Button>
                      </>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      className="gap-1.5 text-xs text-muted-foreground"
                      aria-expanded={dropboxDetailsOpen}
                      onClick={() => setDropboxDetailsOpen((prev) => !prev)}
                    >
                      Деталі
                      <ChevronDown
                        className={cn("h-3.5 w-3.5 transition-transform", dropboxDetailsOpen && "rotate-180")}
                      />
                    </Button>
                  </div>
                </div>

                <div
                  className={cn(
                    "flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-line-subtle px-4 py-2 text-xs",
                    dropboxStatusToneClass
                  )}
                >
                  <span className="font-medium">{dropboxStatusLabel}</span>
                  <span className="opacity-80">
                    {dropboxFolderReachable === false
                      ? "CRM більше не може відкрити цю папку або посилання в Dropbox. Експорт треба оновити."
                      : latestDropboxExportedLabel
                        ? `Останній експорт: ${latestDropboxExportedLabel}`
                        : "Після першого експорту тут з’явиться стан синхронізації."}
                  </span>
                  {dropboxSyncState === "stale" && dropboxPlanDiffSummary.length > 0 ? (
                    <span className="opacity-80">Буде змінено: {dropboxPlanDiffSummary.join(", ")}.</span>
                  ) : null}
                </div>

                {dropboxExportWarnings.length > 0 ? (
                  <div className="flex items-start gap-2 border-t border-line-subtle px-4 py-2.5 text-xs text-foreground tone-warning-subtle">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>
                      <span className="font-medium">Потрібно уточнення перед експортом. </span>
                      {dropboxExportWarnings[0]}
                    </span>
                  </div>
                ) : null}

                {dropboxDetailsOpen ? (
                  <div className="space-y-3 border-t border-line-subtle bg-tint-subtle p-4">
                    <p className="text-xs text-muted-foreground">
                      Погоджені файли → <span className="font-medium text-foreground">Фінал</span>, решта →{" "}
                      <span className="font-medium text-foreground">Архів</span>.
                    </p>
                    <div className="grid gap-3 lg:grid-cols-2">
                      {(["visualization", "layout"] as DesignOutputKind[]).map((planKind) => {
                        const plan = dropboxPlanByKind[planKind];
                        return (
                          <div
                            key={`dropbox-plan-${planKind}`}
                            className="rounded-xl border border-line bg-background-faint p-3"
                          >
                            <div className="mb-2 flex items-center justify-between gap-2">
                              <div className="inline-flex items-center gap-2 text-sm font-semibold text-foreground">
                                {planKind === "visualization" ? (
                                  <ImageIcon className="h-4 w-4 tone-text-info" />
                                ) : (
                                  <PencilLine className="h-4 w-4 tone-text-success" />
                                )}
                                {DESIGN_OUTPUT_KIND_LABELS[planKind]}
                              </div>
                              <Badge variant="outline" className="border-line bg-transparent text-3xs">
                                Архів: {plan.archiveFiles.length}
                              </Badge>
                            </div>
                            {plan.finalFiles.length > 0 ? (
                              <div className="rounded-lg border border-success/20 bg-success/5 p-2.5">
                                <div className="mb-1.5 inline-flex items-center gap-1.5 text-2xs font-medium uppercase tracking-caps text-success-foreground">
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  Фінал: {plan.finalFiles.length}
                                </div>
                                <div className="space-y-1.5">
                                  {plan.finalFiles.map((finalFile) => (
                                    <div
                                      key={`dropbox-summary-${planKind}-${finalFile.id}`}
                                      className="rounded-lg border border-success/10 bg-background-soft px-2.5 py-1.5"
                                    >
                                      <div className="truncate text-xs font-medium text-foreground" title={finalFile.file_name}>
                                        {finalFile.file_name}
                                      </div>
                                      <div className="mt-0.5 text-2xs text-muted-foreground">
                                        Мітка: <span className="font-medium text-foreground">{plan.finalLabels[finalFile.id]}</span>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            ) : (
                              <div className="rounded-lg border border-dashed border-line p-2.5 text-xs text-muted-foreground">
                                Немає погодженого файла — усе піде в архів.
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                    <div className="text-xs leading-5 text-muted-foreground">
                      {!dropboxClientPath
                        ? "Якщо папка замовника ще не створена, її можна підготувати прямо тут. Після цього відкриється модалка експорту."
                        : dropboxSyncState === "synced"
                          ? "Dropbox вже містить актуальний фінал і архів для цієї задачі. Основна дія тепер — відкрити папку, а оновлення доступне окремо."
                          : dropboxSyncState === "stale" && dropboxPlanDiffSummary.length > 0
                            ? `Оновлення ${dropboxPlanDiffSummary.join(", ")}.`
                            : "Експорт підготує папку замовлення, збереже фінальні файли окремо від архіву й запам’ятає шлях у задачі."}
                    </div>
                  </div>
                ) : null}
              </CardContent>
            </Card>
            </div>
          </details>
        </div>

        </div>

        <aside className="self-start record-split:min-h-0 record-split:h-full record-split:self-stretch record-split:overflow-hidden record-split:border-l record-split:border-[hsl(var(--app-structure-divider))] record-split:bg-[hsl(var(--design-task-details-bg))]">
          {/* Щільне обрамлення: поля 10 px, проміжок 8 px. Сіре тло лишається
              тонкою рамкою, картки — максимально широкі (варіант 2). */}
          <div className="flex flex-col gap-2 p-2.5 record-split:h-full record-split:min-h-0 record-split:overflow-hidden">
          {/* Ховер на всю картку: падінги перенесені на дітей, тож кнопка
              заголовка тягнеться від краю до краю, а має-селектор підсвічує
              всю секцію — незалежно від того, куди саме навели, на підпис чи
              на стрілку. */}
          <section className="shrink-0 overflow-hidden rounded-inner border border-line bg-card transition-colors has-[.details-toggle:hover]:bg-tint">
            <button
              type="button"
              onClick={toggleDetailsCollapsed}
              aria-expanded={!detailsCollapsed}
              className="details-toggle flex w-full flex-col gap-2 px-3 pb-2 pt-2.5 text-left"
            >
              <span className="flex w-full items-center gap-2">
                <span className="design-task-side-heading">Деталі</span>
                <ChevronDown
                  className={cn(
                    "ml-auto h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform",
                    detailsCollapsed && "-rotate-90"
                  )}
                />
              </span>

              {detailsCollapsed ? (
                <span className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-line py-0.5 pl-0.5 pr-2.5">
                    <EntityAvatar
                      src={task.customerLogoUrl ?? null}
                      name={task.customerName ?? undefined}
                      fallback={getInitials(task.customerName)}
                      size={18}
                    />
                    <span className="truncate text-2xs font-medium">
                      {task.customerName ?? "Без замовника"}
                    </span>
                  </span>

                  {taskManagerUserId ? (
                    <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-line py-0.5 pl-0.5 pr-2.5">
                      <AvatarBase size={18} src={taskManagerAvatar} name={taskManagerLabel} className="shrink-0" />
                      <span className="truncate text-2xs font-medium">{taskManagerLabel}</span>
                    </span>
                  ) : null}

                  {task.assigneeUserId ? (
                    <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-line py-0.5 pl-0.5 pr-2.5">
                      <AvatarBase
                        size={18}
                        src={getMemberAvatar(task.assigneeUserId)}
                        name={getMemberLabel(task.assigneeUserId)}
                        className="shrink-0"
                      />
                      <span className="truncate text-2xs font-medium">
                        {getMemberLabel(task.assigneeUserId)}
                      </span>
                    </span>
                  ) : null}

                  {task.createdAt ? (
                    <span className="inline-flex items-center rounded-full border border-line px-2.5 py-1 text-2xs tabular-nums text-muted-foreground">
                      {formatDate(task.createdAt)}
                    </span>
                  ) : null}
                </span>
              ) : null}
            </button>

            <div className={cn("design-task-detail-list px-3 pb-2", detailsCollapsed && "hidden")}>
              <button
                type="button"
                onClick={openTaskParty}
                className="group design-task-detail-row w-full text-left focus-visible:outline-none"
                data-interactive="true"
              >
                <span className="design-task-detail-label">
                  <Building2 className="h-4 w-4 text-muted-foreground/70" />
                  Замовник
                </span>
                <div className="design-task-detail-value relative">
                  <PartyHoverCard target={taskPartyHover} side="left">
                    <EntityAvatar src={task.customerLogoUrl ?? null} name={task.customerName ?? undefined} fallback={getInitials(task.customerName)} size={24} />
                  </PartyHoverCard>
                  <span className="truncate">{task.customerName ?? "Не вказано"}</span>
                  <span className="pointer-events-none absolute right-0 top-1/2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md bg-background-glass text-muted-foreground opacity-0 backdrop-blur-sm transition group-hover:opacity-100">
                    <ExternalLink className="h-3.5 w-3.5" />
                  </span>
                </div>
              </button>

              <div className="group design-task-detail-row" data-interactive="true">
                <span className="design-task-detail-label">
                  <UserRound className="h-4 w-4 text-muted-foreground/70" />
                  {taskRoleLabel}
                </span>
                <div className="design-task-detail-value relative">
                  <AvatarBase src={taskManagerAvatar} name={taskManagerLabel} fallback={getInitials(taskManagerLabel)} size={24} className="shrink-0 border-line" inactive={taskManagerUserId ? (memberInactiveById[taskManagerUserId] ?? false) : false} />
                  <span className="truncate">{taskManagerLabel}</span>
                </div>
                {!designTaskLockedByOther && managerMembers.length > 0 ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button size="iconSm" variant="ghost" className="absolute right-0 shrink-0 bg-background-glass opacity-0 backdrop-blur-sm transition focus-visible:ring-0 group-hover:opacity-100" disabled={managerSaving}>
                        {managerSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PencilLine className="h-3.5 w-3.5" />}
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-64">
                      <DropdownMenuLabel>{`Відповідальний ${taskRoleLabelLower}`}</DropdownMenuLabel>
                      {managerMembers.map((member) => (
                        <DropdownMenuItem key={member.id} onClick={() => void applyManager(member.id)} disabled={taskManagerUserId === member.id || managerSaving} className="gap-2">
                          <AvatarBase src={getMemberAvatar(member.id)} name={member.label} fallback={getInitials(member.label)} size={18} className="shrink-0 border-line" fallbackClassName="text-3xs font-semibold" />
                          <span className="truncate">{member.label}</span>
                          <Check className={cn("ml-auto h-3.5 w-3.5 text-primary", taskManagerUserId === member.id ? "opacity-100" : "opacity-0")} />
                        </DropdownMenuItem>
                      ))}
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onClick={() => void applyManager(null)} disabled={!taskManagerUserId || managerSaving}>
                        <span className="truncate">{`Очистити ${taskRoleLabelLower}`}</span>
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : null}
              </div>

              <div className="group design-task-detail-row" data-interactive="true">
                <span className="design-task-detail-label">
                  <Palette className="h-4 w-4 text-muted-foreground/70" />
                  Дизайнер
                </span>
                <div className="design-task-detail-value relative">
                  {task.assigneeUserId ? (
                    <>
                      <AvatarBase src={getMemberAvatar(task.assigneeUserId)} name={getMemberLabel(task.assigneeUserId)} fallback={getInitials(getMemberLabel(task.assigneeUserId))} size={24} className="shrink-0 border-line" inactive={memberInactiveById[task.assigneeUserId] ?? false} />
                      <span className="truncate">{getMemberLabel(task.assigneeUserId)}</span>
                    </>
                  ) : (
                    <span className="text-muted-foreground/60 italic">Не призначено</span>
                  )}
                </div>
                {canManageAssignments ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button size="iconSm" variant="ghost" className="absolute right-0 shrink-0 bg-background-glass opacity-0 backdrop-blur-sm transition focus-visible:ring-0 group-hover:opacity-100" disabled={!!assigningMemberId}>
                        {assigningMemberId ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PencilLine className="h-3.5 w-3.5" />}
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-72">
                      {renderAssigneeMenuItems()}
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : !task.assigneeUserId && canTakeOverForSelf ? (
                  <Button size="iconSm" variant="ghost" className="absolute right-0 shrink-0 bg-background-glass opacity-0 backdrop-blur-sm transition focus-visible:ring-0 group-hover:opacity-100" disabled={!!assigningSelf} onClick={() => void assignTaskToMe()}>
                    {assigningSelf ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PencilLine className="h-3.5 w-3.5" />}
                  </Button>
                ) : null}
              </div>

              <div className="group design-task-detail-row" data-interactive="true">
                <span className="design-task-detail-label">
                  <Users className="h-4 w-4 text-muted-foreground/70" />
                  Співвиконавці
                </span>
                <div className="design-task-detail-value relative">
                  {taskCollaborators.length > 0 ? (
                    <>
                      <span className="flex items-center -space-x-2">
                        {taskCollaborators.slice(0, 3).map((entry) => (
                          <AvatarBase
                            key={`task-detail-collaborator-${entry.userId}`}
                            src={entry.avatarUrl}
                            name={entry.label}
                            fallback={getInitials(entry.label)}
                            size={24}
                            className="shrink-0 border-line ring-2 ring-background"
                            inactive={memberInactiveById[entry.userId] ?? false}
                          />
                        ))}
                      </span>
                      <span className="truncate">
                        {taskCollaborators.length === 1
                          ? taskCollaborators[0]?.label
                          : `${taskCollaborators.slice(0, 2).map((entry) => entry.label).join(", ")}${taskCollaborators.length > 2 ? ` +${taskCollaborators.length - 2}` : ""}`}
                      </span>
                    </>
                  ) : (
                    <span className="text-muted-foreground/60 italic">Не додано</span>
                  )}
                </div>
                {canManageAssignments ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        size="iconSm"
                        variant="ghost"
                        className="absolute right-0 shrink-0 bg-background-glass opacity-0 backdrop-blur-sm transition focus-visible:ring-0 group-hover:opacity-100"
                        disabled={collaboratorSaving}
                      >
                        {collaboratorSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PencilLine className="h-3.5 w-3.5" />}
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-64">
                      <DropdownMenuLabel>Співвиконавці</DropdownMenuLabel>
                      {sortedDesignerMembers.length === 0 ? (
                        <DropdownMenuItem disabled>Немає дизайнерів</DropdownMenuItem>
                      ) : (
                        sortedDesignerMembers.map((member) => {
                          const checked = taskCollaborators.some((entry) => entry.userId === member.id);
                          const disabled = task.assigneeUserId === member.id;
                          return (
                            <DropdownMenuCheckboxItem
                              key={`collaborator-${member.id}`}
                              checked={checked}
                              disabled={disabled || collaboratorSaving}
                              className="gap-2 py-2"
                              onSelect={(event) => event.preventDefault()}
                              onCheckedChange={(nextChecked) => {
                                const nextIds = nextChecked
                                  ? [...taskCollaborators.map((entry) => entry.userId), member.id]
                                  : taskCollaborators.map((entry) => entry.userId).filter((value) => value !== member.id);
                                void updateCollaborators(nextIds);
                              }}
                            >
                              <AvatarBase
                                src={member.avatarUrl ?? getMemberAvatar(member.id)}
                                name={member.label}
                                fallback={getInitials(member.label)}
                                size={18}
                                className="shrink-0 border-line"
                                fallbackClassName="text-3xs font-semibold"
                              />
                              <span className="truncate">{member.label}</span>
                              {disabled ? <span className="ml-auto text-3xs text-muted-foreground">Основний</span> : null}
                            </DropdownMenuCheckboxItem>
                          );
                        })
                      )}
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        onClick={() => void updateCollaborators([])}
                        disabled={taskCollaborators.length === 0 || collaboratorSaving}
                      >
                        Очистити співвиконавців
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : null}
              </div>
              <DesignTaskHandoverNote metadata={task.metadata} getLabel={getMemberLabel} />

              {isLinkedQuote ? (
                <div className="design-task-detail-row">
                  <span className="design-task-detail-label">
                    <ImageIcon className="h-4 w-4 text-muted-foreground/70" />
                    Робота
                  </span>
                  <div className="design-task-detail-value">
                    {quoteItem?.spec_preset ? (
                      <PrintModelTile presetKey={quoteItem.spec_preset} className="h-8 w-8 rounded-md" iconClassName="h-5 w-5" />
                    ) : productPreviewUrl ? (
                      <KanbanImageZoomPreview imageUrl={productPreviewUrl} zoomImageUrl={productZoomPreviewUrl ?? productPreviewUrl} alt={quoteItem?.name ?? "Товар"} loadStrategy="eager" className="h-8 w-8 shrink-0 rounded-md border border-line bg-tint-subtle" />
                    ) : (
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-line bg-tint-subtle">
                        <ImageIcon className="h-3.5 w-3.5 text-muted-foreground" />
                      </div>
                    )}
                    <span className="truncate">{quoteItem?.name ?? "Не вказано"}</span>
                  </div>
                </div>
              ) : null}

              <div className="design-task-detail-row">
                <span className="design-task-detail-label">
                  <CalendarDays className="h-4 w-4 text-muted-foreground/70" />
                  Створено
                </span>
                <span className="design-task-detail-value">{formatDate(task.createdAt, true)}</span>
              </div>

            </div>


          </section>

          <section className="shrink-0 rounded-inner border border-line bg-card">
            <div className="flex items-center gap-2 px-3 pb-1 pt-2.5">
              <span className="design-task-side-heading">Таймер</span>
              {isTimerRunning ? (
                <span className="rounded-full bg-success-soft px-1.5 py-0.5 text-3xs font-semibold uppercase tracking-wide text-success-foreground">
                  іде
                </span>
              ) : isTimerPaused ? (
                <span className="rounded-full bg-warning-soft px-1.5 py-0.5 text-3xs font-semibold uppercase tracking-wide text-warning-foreground">
                  на паузі
                </span>
              ) : null}
              {/* Чий саме таймер іде. Без цього рядка «іде» на спільній задачі
                  читається як «мій», і людина не розуміє, чому пауза мовчить. */}
              {!isOwnTimerRunning && foreignTimerLabel ? (
                <span className="min-w-0 truncate text-3xs text-muted-foreground" title={`Таймер запустив(ла) ${foreignTimerLabel}`}>
                  {foreignTimerLabel}
                </span>
              ) : null}
            </div>
            <div className="flex items-center gap-3 px-3 pb-3">
              <span className="flex flex-col gap-0.5">
                <span
                  className={cn(
                    "text-xl font-bold leading-none tracking-tight tabular-nums",
                    isTimerRunning ? "text-success-foreground" : isTimerPaused ? "text-warning-foreground" : "text-foreground"
                  )}
                >
                  {timerElapsedLabel}
                </span>
                <span className="text-3xs text-muted-foreground">усього по задачі</span>
              </span>
              {isOwnTimerRunning ? (
                <HoverTip asChild label={pauseTimerBlockedReason ?? undefined}>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="ml-auto gap-1.5 rounded-full border-success-soft-border bg-success-soft px-3 text-xs text-success-foreground"
                    disabled={!canPauseTimer || timerBusy === "pause"}
                    aria-label={pauseTimerBlockedReason ?? undefined}
                    onClick={() => void handlePauseTimer()}
                  >
                    {timerBusy === "pause" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Pause className="h-3.5 w-3.5" />}
                    Пауза
                  </Button>
                </HoverTip>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="ml-auto gap-1.5 rounded-full px-3 text-xs"
                  disabled={!canStartTimer || timerBusy === "start"}
                  onClick={() => void handleStartTimer()}
                >
                  {timerBusy === "start" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                  Старт
                </Button>
              )}
            </div>
          </section>

          {/* У двох колонках колонка зафіксована й не скролиться взагалі:
              тягнеться лише обговорення. У вузькому вигляді воно не падає під
              «Деталі» й «Таймер», а живе в шторці (ThreadDock, REQ-294). */}
          {effectiveTeamId ? (
            <ThreadDock
              className="min-h-0 flex-1"
              renderRail={(slot) => (
              <TaskThreadRail
                {...slot}
                threadKey={threadKeyForQuote(String(task.quoteId))}
                eventActions={THREAD_EVENT_ACTIONS}
                quoteId={quoteIdFromRef(String(task.quoteId))}
                designTaskId={task.id}
                teamId={effectiveTeamId}
                canManage={canManageAssignments}
                onAttachFiles={async (files) => {
                  const uploaded = await handleUploadTaskAttachments(files);
                  return (uploaded ?? []).map((file) => ({
                    fileName: file.file_name ?? "Файл",
                    fileSize: file.file_size ?? null,
                    mimeType: file.mime_type ?? null,
                    bucket: file.storage_bucket ?? "",
                    path: file.storage_path ?? "",
                  }));
                }}
                attaching={attachmentUploading}
              />
              )}
            />
          ) : null}
          </div>
        </aside>
        <RecordRailResizer storageKey="tosho_design_task_rail_width" />
      </div>
      </ThreadDockProvider>

      <Dialog open={briefEditorOpen} onOpenChange={setBriefEditorOpen}>
        <DialogContent className="flex h-[min(92dvh,860px)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(920px,92vw)]">
          <DialogHeader className="flex-row items-center justify-between gap-3 border-b border-line-subtle px-5 py-3 space-y-0">
            <div className="flex items-center gap-2">
              <DialogTitle className="text-base">Редактор ТЗ</DialogTitle>
              <Badge variant="outline" className="h-5 px-1.5 text-3xs font-normal">
                v{activeBriefVersion?.version ?? 1}
              </Badge>
            </div>
            <Tabs
              value={briefEditorMode}
              onValueChange={(value) => setBriefEditorMode(value as "write" | "preview")}
            >
              <TabsList>
                <TabsTrigger value="write" className="px-3 text-xs">
                  <PencilLine className="mr-1.5 h-3.5 w-3.5" />
                  Писати
                </TabsTrigger>
                <TabsTrigger value="preview" className="px-3 text-xs">
                  <Eye className="mr-1.5 h-3.5 w-3.5" />
                  Перегляд
                </TabsTrigger>
              </TabsList>
            </Tabs>
          </DialogHeader>

          {briefEditorMode === "write" ? (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex flex-wrap items-center gap-1 border-b border-line-subtle px-3 py-2">
                <HoverTip asChild label="Заголовок">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className={cn("w-8 p-0", headingActive && "bg-primary/12 text-primary ring-1 ring-primary/20")}
                    disabled={briefSaving || designTaskLockedByOther}
                    onClick={() =>
                      applyBriefFormatting(({ selectedText }) =>
                        toggleLinePrefix(selectedText, () => "## ", /^##\s+/, "Заголовок")
                      )
                    }
                    aria-label="Заголовок"
                  >
                    <Heading2 className="h-4 w-4" />
                  </Button>
                </HoverTip>
                <HoverTip asChild label="Жирний (Ctrl+B)">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className={cn("w-8 p-0", boldActive && "bg-primary/12 text-primary ring-1 ring-primary/20")}
                    disabled={briefSaving || designTaskLockedByOther}
                    onClick={() =>
                      applyBriefFormatting(({ value, selectionStart, selectionEnd }) =>
                        toggleWrappedFormatting(value, selectionStart, selectionEnd, "**", "жирний текст")
                      )
                    }
                    aria-label="Жирний (Ctrl+B)"
                  >
                    <Bold className="h-4 w-4" />
                  </Button>
                </HoverTip>
                <HoverTip asChild label="Курсив (Ctrl+I)">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className={cn("w-8 p-0", italicActive && "bg-primary/12 text-primary ring-1 ring-primary/20")}
                    disabled={briefSaving || designTaskLockedByOther}
                    onClick={() =>
                      applyBriefFormatting(({ value, selectionStart, selectionEnd }) =>
                        toggleWrappedFormatting(value, selectionStart, selectionEnd, "*", "курсив")
                      )
                    }
                    aria-label="Курсив (Ctrl+I)"
                  >
                    <Italic className="h-4 w-4" />
                  </Button>
                </HoverTip>
                <div className="mx-1 h-5 w-px bg-border/60" />
                <HoverTip asChild label="Маркований список">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className={cn("w-8 p-0", bulletActive && "bg-primary/12 text-primary ring-1 ring-primary/20")}
                    disabled={briefSaving || designTaskLockedByOther}
                    onClick={() =>
                      applyBriefFormatting(({ selectedText }) =>
                        toggleLinePrefix(selectedText, () => "- ", /^-\s+/, "Пункт списку")
                      )
                    }
                    aria-label="Маркований список"
                  >
                    <List className="h-4 w-4" />
                  </Button>
                </HoverTip>
                <HoverTip asChild label="Нумерований список">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className={cn("w-8 p-0", orderedActive && "bg-primary/12 text-primary ring-1 ring-primary/20")}
                    disabled={briefSaving || designTaskLockedByOther}
                    onClick={() =>
                      applyBriefFormatting(({ selectedText }) =>
                        toggleLinePrefix(selectedText, (index) => `${index + 1}. `, /^\d+\.\s+/, "Пункт списку")
                      )
                    }
                    aria-label="Нумерований список"
                  >
                    <ListOrdered className="h-4 w-4" />
                  </Button>
                </HoverTip>
              </div>
              <Textarea
                ref={briefDialogTextareaRef}
                value={briefDraft}
                onChange={(event) => {
                  setBriefDraft(event.target.value);
                  setBriefDirty(true);
                }}
                onSelect={syncBriefSelection}
                onKeyUp={syncBriefSelection}
                onClick={syncBriefSelection}
                onWheelCapture={(event) => event.stopPropagation()}
                placeholder="Опишіть задачу для дизайнера. Використовуйте ## для заголовків, - для списків, **жирний** і *курсив*."
                disabled={briefSaving || designTaskLockedByOther}
                className={cn(
                  "min-h-0 flex-1 resize-none border-0 bg-transparent px-5 py-4 text-sm leading-7 focus-visible:ring-0 focus-visible:ring-offset-0"
                )}
              />
            </div>
          ) : (
            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
              {briefDraft.trim() ? (
                <div className={BRIEF_SURFACE_TEXT_CLASS}>{renderBriefRichText(briefDraft)}</div>
              ) : (
                <div className="flex h-full items-center justify-center text-sm italic text-muted-foreground">
                  Поки нічого не написано.
                </div>
              )}
            </div>
          )}

          <DialogFooter className="flex-row items-center justify-between gap-3 border-t border-line-subtle bg-tint-subtle px-5 py-3 space-y-0">
            <div className="flex items-center gap-3 text-xs text-muted-foreground">
              <span>{briefDraft.length} символів</span>
              <span>·</span>
              <span>{briefDraft.split(/\s+/).filter(Boolean).length} слів</span>
              {briefDirty ? (
                <Badge variant="outline" className="h-5 border-warning-soft-border bg-warning-soft px-1.5 text-3xs text-warning-foreground">
                  Незбережено
                </Badge>
              ) : null}
            </div>
            <div className="flex items-center gap-2">
              {briefDirty ? (
                      <HoldButton
                        className="h-8 px-3 text-xs"
                        disabled={briefSaving || designTaskLockedByOther}
                        guard={briefDraft.trim().length > 0}
                        holdingLabel="Не відпускайте — скасую"
                        onConfirm={() => {
                          setBriefDraft(activeBriefVersion?.brief ?? task?.designBrief ?? "");
                          setBriefDirty(false);
                        }}
                        tone="neutral"
                      >
                        Скасувати зміни
                      </HoldButton>
              ) : null}
              {briefDirty && documentBlockers.length > 0 ? (
                <p className="mr-auto text-xs text-destructive">
                  Заповніть обовʼязкові поля: {documentBlockers.join(", ")}.
                </p>
              ) : null}
              <Button variant="outline" size="sm" onClick={() => setBriefEditorOpen(false)}>
                Закрити
              </Button>
              <Button
                size="sm"
                onClick={() => void saveDesignBrief()}
                disabled={briefSaving || designTaskLockedByOther || !briefDirty}
                className="gap-1.5"
              >
                {briefSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                Записати документ
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={estimateDialogOpen}
        onOpenChange={(open) => {
          setEstimateDialogOpen(open);
          if (!open) {
            setEstimateError(null);
            setEstimatePendingAction(null);
          }
        }}
      >
        <DialogContent className="max-w-[420px]">
          <DialogHeader>
            <DialogTitle>Вкажіть естімейт задачі</DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="task-estimate-value">Естімейт</Label>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_150px]">
              <Input
                id="task-estimate-value"
                type="number"
                min={0.25}
                step={0.25}
                value={estimateInput}
                onChange={(event) => setEstimateInput(event.target.value)}
                placeholder="Напр. 2"
              />
              <Select value={estimateUnit} onValueChange={(value) => setEstimateUnit(value as "minutes" | "hours" | "days")}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="minutes">Хвилини</SelectItem>
                  <SelectItem value="hours">Години</SelectItem>
                  <SelectItem value="days">Дні</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <p className="text-xs text-muted-foreground">
              Потрібно вказати естімейт, щоб призначити виконавця або почати роботу. 1 день = 8 годин.
            </p>
            {estimateError ? <p className="text-sm text-destructive">{estimateError}</p> : null}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEstimateDialogOpen(false)}>
              Скасувати
            </Button>
            <Button onClick={() => void submitEstimateDialog()}>Зберегти естімейт</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={dropboxFolderDialogOpen}
        onOpenChange={(open) => {
          setDropboxFolderDialogOpen(open);
          if (!open) setDropboxFolderError(null);
        }}
      >
        <DialogContent className="flex max-h-[92vh] max-w-3xl flex-col overflow-hidden">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-3">
              <DropboxIcon className="h-10 w-10 shrink-0 rounded-[22%]" />
              Підготовка експорту в Dropbox
            </DialogTitle>
            <DialogDescription>
              Назва папки підставлена з задачі автоматично, але її можна змінити перед експортом.
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto pr-1">
            <div className="space-y-1.5">
              <Label htmlFor="dropbox-folder-name">Назва папки замовлення</Label>
              <Input
                id="dropbox-folder-name"
                value={dropboxFolderDraft}
                onChange={(event) => setDropboxFolderDraft(event.target.value)}
                placeholder="Напр. Віндер - 2.4x0.6"
              />
              <div className="text-xs leading-5 text-muted-foreground">
                Шлях буде створено як{" "}
                <span className="font-medium text-foreground">
                  Tosho Team Folder/Замовники/{dropboxClientLabel}/Замовлення/{normalizeDropboxFolderNameDraft(dropboxFolderDraft)}
                </span>
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              {(["visualization", "layout"] as DesignOutputKind[]).map((kind) => {
                const plan = dropboxPlanByKind[kind];
                return (
                  <div key={`dropbox-dialog-${kind}`} className="rounded-xl border border-line bg-tint-subtle p-4">
                    <div className="mb-3 flex items-center justify-between gap-2">
                      <div className="inline-flex items-center gap-2 text-sm font-semibold text-foreground">
                        {kind === "visualization" ? (
                          <ImageIcon className="h-4 w-4 tone-text-info" />
                        ) : (
                          <PencilLine className="h-4 w-4 tone-text-success" />
                        )}
                        {DESIGN_OUTPUT_KIND_LABELS[kind]}
                      </div>
                      <Badge variant="outline">{plan.files.length} файлів</Badge>
                    </div>

                    <div className="space-y-2">
                      <div className="rounded-xl border border-success/20 bg-success/5 p-3">
                        <div className="mb-1 text-2xs font-medium uppercase tracking-caps text-success-foreground">
                          Фінал
                        </div>
                        {plan.finalFiles.length > 0 ? (
                          <div className="space-y-3">
                            {plan.finalFiles.map((file, index) => (
                              <div key={`dropbox-final-label-${kind}-${file.id}`} className="rounded-xl border border-success/10 bg-background-soft p-3">
                                <div className="text-sm font-medium text-foreground">{file.file_name}</div>
                                <div className="mt-2 space-y-1.5">
                                  <Label htmlFor={`dropbox-final-label-${file.id}`} className="text-xs text-muted-foreground">
                                    {plan.finalFiles.length > 1 ? "Мітка фіналу" : "Мітка фіналу, якщо потрібна"}
                                  </Label>
                                  <Input
                                    id={`dropbox-final-label-${file.id}`}
                                    value={dropboxFinalLabelDrafts[file.id] ?? plan.finalLabels[file.id] ?? ""}
                                    onChange={(event) =>
                                      setDropboxFinalLabelDrafts((prev) => ({
                                        ...prev,
                                        [file.id]: event.target.value,
                                      }))
                                    }
                                    placeholder={
                                      plan.finalFiles.length > 1
                                        ? `Напр. ${index === 0 ? "лицьова" : `нанесення ${index + 1}`}`
                                        : "Напр. лицьова або back"
                                    }
                                  />
                                  <div className="text-2xs leading-5 text-muted-foreground">
                                    {plan.finalFiles.length > 1
                                      ? "Для кількох фінальних файлів мітка допомагає дати їм різні й читабельні назви в Dropbox."
                                      : "Якщо поле порожнє, файл піде в Dropbox без додаткового суфікса."}
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="text-sm text-foreground">Немає затвердженого файла</div>
                        )}
                      </div>

                      <div className="rounded-xl border border-line bg-background-soft p-3">
                        <div className="mb-1 inline-flex items-center gap-1.5 text-2xs font-medium uppercase tracking-caps text-muted-foreground">
                          <Archive className="h-3.5 w-3.5" />
                          Архів
                        </div>
                        <div className="text-sm text-foreground">
                          {plan.archiveFiles.length > 0
                            ? `${plan.archiveFiles.length} ${plan.archiveFiles.length === 1 ? "файл" : "файлів"}`
                            : "Немає архівних файлів"}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {dropboxFolderRenameRequested ? (
              <div className="rounded-xl border tone-warning-subtle px-4 py-3 text-sm text-foreground">
                {dropboxOnlyFolderRenameChange
                  ? "Змінена тільки назва папки. При оновленні буде створено нову папку замовлення з цією назвою, а стара папка в Dropbox залишиться без змін."
                  : "Назву папки змінено. Експорт піде в нову папку замовлення з цією назвою, а попередня папка в Dropbox автоматично не перейменовується."}
              </div>
            ) : null}

            {dropboxSyncState === "stale" && dropboxPlanDiffSummary.length > 0 ? (
              <div className="rounded-xl border tone-warning-subtle px-4 py-3 text-sm text-foreground">
                Буде змінено: {dropboxPlanDiffSummary.join(", ")}.
              </div>
            ) : null}

            {dropboxFolderError ? (
              <div className="rounded-xl border border-destructive/20 bg-destructive/5 px-4 py-3 text-sm text-destructive">
                {dropboxFolderError}
              </div>
            ) : null}
          </div>
          <DialogFooter className="border-t border-line-subtle pt-4">
            <Button variant="outline" onClick={() => setDropboxFolderDialogOpen(false)} disabled={dropboxExporting}>
              Скасувати
            </Button>
            <Button onClick={() => void handleExportToDropbox()} disabled={!dropboxCanExport}>
              {dropboxExporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <CloudUpload className="h-4 w-4" />}
              {dropboxFolderRenameRequested
                ? "Створити нову папку і перенести"
                : dropboxSyncState === "synced"
                  ? "Оновити експорт у Dropbox"
                  : dropboxSyncState === "stale"
                    ? "Оновити в Dropbox"
                    : "Перенести в Dropbox"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={addLinkOpen}
        onOpenChange={(open) => {
          setAddLinkOpen(open);
          if (!open) setAddLinkError(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Додати посилання на {addLinkKind === "visualization" ? "візуал" : "макет"}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>Тип матеріалу</Label>
              <Select value={addLinkKind} onValueChange={(value) => setAddLinkKind(value as DesignOutputKind)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="visualization">Візуал</SelectItem>
                  <SelectItem value="layout">Макет</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Група</Label>
              <Select value={addLinkGroupValue} onValueChange={setAddLinkGroupValue}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">Без групи</SelectItem>
                  {designOutputGroups.map((group) => (
                    <SelectItem key={group} value={group}>
                      {group}
                    </SelectItem>
                  ))}
                  <SelectItem value="__new__">Нова група…</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {addLinkGroupValue === "__new__" ? (
              <div className="space-y-1.5">
                <Label htmlFor="design-link-group">Назва нової групи</Label>
                <Input
                  id="design-link-group"
                  value={addLinkGroupDraft}
                  onChange={(event) => setAddLinkGroupDraft(event.target.value)}
                  placeholder="Напр. Наліпки"
                />
              </div>
            ) : null}
            <div className="space-y-1.5">
              <Label htmlFor="design-link-url">URL</Label>
              <Input
                id="design-link-url"
                value={addLinkUrl}
                onChange={(event) => {
                  setAddLinkUrl(event.target.value);
                  if (addLinkError) setAddLinkError(null);
                }}
                onBlur={() => {
                  if (addLinkLabel.trim()) return;
                  try {
                    const parsed = new URL(addLinkUrl.trim());
                    if (parsed.hostname) setAddLinkLabel(parsed.hostname);
                  } catch {
                    // ignore invalid URL while typing
                  }
                }}
                placeholder="https://www.figma.com/file/..."
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="design-link-label">Назва (опціонально)</Label>
              <Input
                id="design-link-label"
                value={addLinkLabel}
                onChange={(event) => setAddLinkLabel(event.target.value)}
                placeholder="Figma · Головний макет"
              />
            </div>
            {addLinkError ? <div className="text-sm text-destructive">{addLinkError}</div> : null}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddLinkOpen(false)}>
              Скасувати
            </Button>
            <Button onClick={() => void handleSubmitDesignLink()} disabled={outputSaving}>
              {outputSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Додати
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(filePreview)}
        onOpenChange={(open) => {
          if (!open) setFilePreview(null);
        }}
      >
      <DialogContent
        // Перегляд файлу — не форма: зберігати тут нема чого, а типовий захист
        // від втрати введеного питав «Закрити без збереження?» на закритті.
        // Позначку «щось міняли» ставить КЛІК ПО БУДЬ-ЯКІЙ КНОПЦІ всередині
        // вікна, тож достатньо було натиснути «Відкрити окремо» чи
        // «Завантажити» — і вихід починав питати про збереження неіснуючих змін.
        dismissible
        className="w-fit max-h-[94vh] max-w-[calc(100vw-1.5rem)] overflow-hidden sm:max-w-[calc(100vw-3rem)]"
      >
        <DialogHeader>
          <DialogTitle className="max-w-[calc(100vw-6rem)] truncate pr-8 sm:max-w-[min(72vw,960px)]">
            {filePreview?.name ?? "Перегляд файлу"}
          </DialogTitle>
        </DialogHeader>
          <div className="flex justify-center overflow-auto overscroll-contain rounded-xl bg-tint-subtle p-2 sm:p-3">
            {filePreview?.kind === "image" ? (
              <img
                src={filePreview.url}
                alt={filePreview.name}
                className="bg-transparency-grid block max-h-[80vh] w-auto max-w-[calc(100vw-3rem)] rounded-lg object-contain sm:max-w-[calc(100vw-6rem)]"
              />
            ) : filePreview?.kind === "pdf" ? (
              <img
                src={filePreview.url}
                alt={filePreview.name}
                className="block max-h-[80vh] w-auto max-w-[calc(100vw-3rem)] rounded-lg object-contain sm:max-w-[calc(100vw-6rem)]"
              />
            ) : filePreview?.kind === "video" ? (
              <video
                src={filePreview.url}
                controls
                playsInline
                preload="metadata"
                className="block max-h-[80vh] w-auto max-w-[calc(100vw-3rem)] rounded-lg bg-black sm:max-w-[calc(100vw-6rem)]"
              >
                {getVideoMimeType(getFileExtension(filePreview.name)) ? (
                  <source src={filePreview.url} type={getVideoMimeType(getFileExtension(filePreview.name))} />
                ) : null}
              </video>
            ) : null}
          </div>
          <DialogFooter>
            {filePreview?.url ? (
              <>
                <Button
                  type="button"
                  variant="outline"
                  onClick={async () => {
                    const url =
                      filePreview.storageBucket && filePreview.storagePath
                        ? await getSignedAttachmentUrl(
                            filePreview.storageBucket,
                            filePreview.storagePath,
                            getPreviewOpenVariant(filePreview.name),
                            60 * 60 * 24 * 7
                          )
                        : filePreview.url;
                    if (!url) return;
                    window.open(url, "_blank", "noopener,noreferrer");
                  }}
                >
                  Відкрити окремо
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="gap-2"
                  disabled={filePreviewDownloadPreparing}
                  onClick={async () => {
                    const filename = getAttachmentDownloadFileName(filePreview.name, filePreview.storagePath, filePreview.mimeType);
                    if (filePreview.storageBucket && filePreview.storagePath) {
                      await downloadStorageBackedFile({
                        file_name: filePreview.name,
                        mime_type: filePreview.mimeType,
                        storage_bucket: filePreview.storageBucket,
                        storage_path: filePreview.storagePath,
                      });
                      return;
                    }
                    await downloadFileToDevice(filePreview.url, filename);
                  }}
                >
                  {filePreviewDownloadPreparing ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  Завантажити
                </Button>
              </>
            ) : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={createGroupOpen}
        onOpenChange={(open) => {
          setCreateGroupOpen(open);
          if (!open) setCreateGroupError(null);
        }}
      >
        <DialogContent className="max-w-[420px]">
          <DialogHeader>
            <DialogTitle>Створити групу макетів</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="design-output-group-name">Назва групи</Label>
              <Input
                id="design-output-group-name"
                value={createGroupDraft}
                onChange={(event) => setCreateGroupDraft(event.target.value)}
                placeholder="Напр. Самокопіюючі бланки"
              />
            </div>
            {createGroupError ? <div className="text-sm text-destructive">{createGroupError}</div> : null}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateGroupOpen(false)}>
              Скасувати
            </Button>
            <Button onClick={() => void handleCreateDesignOutputGroup()} disabled={outputSaving}>
              {outputSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Створити
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={attachQuoteDialogOpen} onOpenChange={setAttachQuoteDialogOpen}>
        <DialogContent
          // Список із дією, а не форма: «Привʼязати» виконується одразу, чернетки
          // тут нема. Без опт-ауту клік по кнопці в списку (або по номеру, який
          // копіюється) вмикав питання «Закрити без збереження?».
          dismissible
          className="sm:max-w-[760px]"
        >
          <DialogHeader>
            <DialogTitle>Привʼязати до прорахунку</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="text-sm text-muted-foreground">
              Показані прорахунки цього ж замовника. Якщо у задачі вже обрано візуал, він одразу потрапить у вибраний
              прорахунок.
            </div>
            {quoteCandidatesLoading ? (
              <AppSectionLoader label="Завантаження..." compact />
            ) : quoteCandidates.length === 0 ? (
              <div className="rounded-xl border border-dashed border-line px-4 py-6 text-sm text-muted-foreground">
                Немає прорахунків цього замовника для привʼязки.
              </div>
            ) : (
              <div className="space-y-2">
                {quoteCandidates.map((candidate) => (
                  <div
                    key={candidate.id}
                    className="flex items-start justify-between gap-3 rounded-xl border border-line px-4 py-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <HoverCopyText
                          value={candidate.number ?? candidate.id.slice(0, 8)}
                          textClassName="font-mono text-sm font-semibold text-foreground"
                          successMessage="Номер прорахунку скопійовано"
                          copyLabel="Скопіювати номер прорахунку"
                        >
                          {candidate.number ?? candidate.id.slice(0, 8)}
                        </HoverCopyText>
                        {candidate.status ? (
                          <Badge variant="outline" className="h-5 px-2 text-3xs">
                            {candidate.status}
                          </Badge>
                        ) : null}
                        <div className="text-xs text-muted-foreground">
                          {candidate.createdAt
                            ? new Date(candidate.createdAt).toLocaleDateString("uk-UA", {
                                day: "numeric",
                                month: "short",
                                year: "numeric",
                              })
                            : "Без дати"}
                        </div>
                      </div>
                      <div className="mt-2 flex items-center gap-2">
                        <EntityAvatar
                          src={candidate.customerLogoUrl}
                          name={candidate.customerName ?? undefined}
                          fallback={getInitials(candidate.customerName)}
                          size={24}
                        />
                        <div className="truncate text-sm text-foreground">
                          {candidate.customerName ?? "Замовника не вказано"}
                        </div>
                      </div>
                    </div>
                    <Button
                      size="sm"
                      onClick={() => void attachTaskToQuote(candidate)}
                      disabled={attachingQuoteId === candidate.id}
                    >
                      {attachingQuoteId === candidate.id ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                      Привʼязати
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAttachQuoteDialogOpen(false)}>
              Закрити
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={bulkDeleteDialog.open}
        onOpenChange={(open) => setBulkDeleteDialog((prev) => ({ ...prev, open }))}
        title={
          bulkDeleteDialog.keys.length === 1
            ? "Видалити матеріал?"
            : `Видалити матеріали (${bulkDeleteDialog.keys.length})?`
        }
        description="Файли буде стерто зі сховища — відновити їх не можна. Погодження з видалених файлів теж знімається."
        confirmLabel="Видалити"
        cancelLabel="Скасувати"
        confirmClassName="bg-destructive text-destructive-foreground hover:bg-destructive/90"
        onConfirm={() => {
          const keys = bulkDeleteDialog.keys;
          setBulkDeleteDialog({ open: false, keys: [] });
          void handleBulkRemoveOutputs(keys);
        }}
      />

      <ConfirmDialog
        open={discardDialog.open}
        onOpenChange={(open) => {
          if (!open) closeDiscardDialog();
          else setDiscardDialog((prev) => ({ ...prev, open: true }));
        }}
        title={discardDialog.label || "Скасувати зміни?"}
        description={discardDialog.description}
        confirmLabel="Скасувати зміни"
        cancelLabel="Продовжити редагування"
        confirmClassName="bg-destructive text-destructive-foreground hover:bg-destructive/90"
        onConfirm={() => {
          discardDialog.confirm?.();
        }}
      />

      <UnsentChangeRequestDialog
        open={changeRequestGuard.dialogOpen}
        onOpenChange={(open) => {
          if (!changeRequestGuard.sending) changeRequestGuard.setDialogOpen(open);
        }}
        sending={changeRequestGuard.sending}
        onConfirm={() =>
          void changeRequestGuard.confirmSend({
            currentStatus: task?.status ?? null,
            send: createBriefChangeRequest,
            // Прапорець обовʼязковий: без нього гейт спіймав би сам себе. Тут
            // правка вже в базі, а чернетка щойно очищена.
            move: () => updateTaskStatus("changes", { skipUnsentChangeRequestGuard: true }),
          })
        }
      />

      <ConfirmDialog
        open={deleteDialogOpen}
        onOpenChange={setDeleteDialogOpen}
        title="Видалити дизайн-задачу?"
        description={
          isLinkedQuote
            ? `Задача по прорахунку ${getTaskDisplayNumber(task)} буде видалена без можливості відновлення.`
            : `Дизайн-задача «${task.title ?? getTaskDisplayNumber(task)}» буде видалена без можливості відновлення.`
        }
        confirmLabel="Видалити"
        cancelLabel="Скасувати"
        icon={<Trash2 className="h-5 w-5 text-destructive" />}
        confirmClassName="bg-destructive text-destructive-foreground hover:bg-destructive/90"
        loading={deletingTask}
        onConfirm={() => void handleDeleteTask()}
      />

      {/* Мобільна панель дій — та сама смуга, що й у шапці. Раніше вона мала
          власну гілку і, на відміну від шапки, не враховувала блокування. */}
      {renderTaskActionBar({
        className:
          "sticky bottom-3 z-10 mt-4 record-split:hidden rounded-lg border border-line bg-card-glass px-3 py-2 backdrop-blur",
      })}
    </div>
  );
}
