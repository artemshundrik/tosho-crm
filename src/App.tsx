// src/App.tsx
import React, { Suspense, lazy, useEffect, useLayoutEffect, useState, type ErrorInfo, type ReactNode } from "react";
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  Link,
  useNavigationType,
} from "react-router-dom";
import type { Session } from "@supabase/supabase-js";

import { supabase } from "./lib/supabaseClient";
import { logRuntimeError } from "@/lib/runtimeErrorLogger";
import { startWebVitals } from "@/lib/webVitals";
import { isNetworkFailureMessage } from "@/lib/runtimeErrorSignature";
import { describeRecentNetworkFailure } from "@/lib/networkFailureTrail";
import { resolveWorkspaceId } from "@/lib/workspace";
import { useAuth } from "@/auth/AuthProvider";
import { Toaster } from "@/components/ui/sonner";
import { Button } from "@/components/ui/button";
import { PasswordInput } from "@/components/ui/password-input";
import { AppVersionWatcher } from "@/components/app/AppVersionWatcher";
import { RouteFallback } from "@/components/app/page-loading";
import { AppShell } from "@/components/app/AppShell";
import { BackendUnavailable } from "@/components/app/BackendUnavailable";
import { migrateAndPruneSessionCaches } from "@/lib/sessionCache";
import { preloadRoute } from "@/routes/routePreload";
import {
  getModuleDefinition,
  hasDefaultFinanceAccess,
  hasModuleAccess,
  type ModuleKey,
} from "@/lib/moduleAccess";
import { getCurrentUser } from "@/lib/currentUser";
import { PartyCardProvider } from "@/components/customers/PartyCardProvider";

// =======================
// Helpers UI
// =======================
function cx(...classes: Array<string | false | undefined | null>) {
  return classes.filter(Boolean).join(" ");
}

function lazyWithRetry<T extends { default: React.ComponentType<unknown> }>(
  importer: () => Promise<T>
) {
  return lazy(async () => {
    try {
      return await importer();
    } catch (error) {
      if (isChunkLikeError(error) && reloadOnceForChunkError()) {
        return await new Promise<T>(() => {
          // Keep suspense pending while the hard reload is in progress.
        });
      }
      throw error;
    }
  });
}

/**
 * Оболонка застосунку — теж лінива, і це найбільша частина стартового коду.
 *
 * НАВІЩО (REQ-220). `AppLayout` статично тягне за собою весь авторизований
 * інтерфейс: сайдбар, меню користувача, сповіщення, таймер дизайнера, віджет
 * заробітку, присутність, нижню панель. Разом із ним у стартовий граф їхали
 * `kanbanBoards`, `teamAbsences`, `designerPayrollMath`, `designWorkload`,
 * `KanbanSkeleton` і половина Radix — на екрані ВХОДУ, де немає жодного з цих
 * елементів. Заміряно 29.08.2026 на прод-збірці: /login тягнув 46 чанків, і
 * 358 із 360 мс LCP припадало на розбір і виконання цього JavaScript.
 *
 * ЧОМУ ЦЕ НЕ РОБИТЬ ГІРШЕ ЗАЛОГІНЕНИМ. Лінива оболонка сама по собі додала б
 * зайвий похід у мережу перед першим кадром CRM: спершу чанк оболонки, і лише
 * потім — чанк сторінки з `<Outlet />`. Тому нижче `primeAuthenticatedShell()`
 * стартує обидва завантаження ще на етапі обчислення модуля, паралельно з
 * перевіркою сесії, — але тільки тим, у кого сесія в сховищі вже є.
 */
const AppLayout = lazyWithRetry(() =>
  // Обгортка без пропсів навмисно: тут оболонка малюється порожньою, а вміст
  // приходить через `<Outlet />`. Так тип збігається з рештою лінивих екранів.
  import("@/layout/AppLayout").then(({ AppLayout: LoadedAppLayout }) => ({
    default: () => <LoadedAppLayout />,
  }))
);

/** Почати везти оболонку, не чекаючи на рендер. Повторний виклик безкоштовний. */
function preloadAppShellChunk() {
  void import("@/layout/AppLayout").catch(() => {
    // Мовчки: це прогрів. Справжня помилка завантаження прилетить у
    // `lazyWithRetry`, де є перезавантаження на застарілий чанк.
  });
}

/**
 * Чи є в цієї вкладки збережена сесія Supabase.
 *
 * Дешева синхронна перевірка сховища замість очікування на `getSession()`:
 * потрібна саме тому, що рішення «везти оболонку чи ні» треба ухвалити ДО
 * першого мережевого походу. Помилитись тут не страшно — це лише прогрів.
 */
function hasStoredSupabaseSession() {
  try {
    for (let index = 0; index < window.localStorage.length; index += 1) {
      const key = window.localStorage.key(index);
      if (key?.startsWith("sb-") && key.endsWith("-auth-token")) return true;
    }
  } catch {
    // Приватний режим або заблоковане сховище — просто не прогріваємо.
  }
  return false;
}

function primeAuthenticatedShell() {
  if (typeof window === "undefined") return;
  if (!hasStoredSupabaseSession()) return;
  preloadAppShellChunk();
  // Чанк сторінки — паралельно з оболонкою, а не після неї.
  preloadRoute(window.location.pathname);
}

primeAuthenticatedShell();

const InvitePage = lazyWithRetry(() => import("./pages/InvitePage"));
const EnterPage = lazyWithRetry(() => import("./pages/EnterPage"));
const TeamMembersPage = lazyWithRetry(() =>
  import("./pages/TeamMembersPage").then((module) => ({ default: module.TeamMembersPage }))
);
const NovaPoshtaSettingsPage = lazyWithRetry(() => import("./pages/NovaPoshtaSettingsPage"));
const IntegrationsPage = lazyWithRetry(() => import("./pages/IntegrationsPage"));
const HandbookPage = lazyWithRetry(() => import("./pages/HandbookPage"));
const TeamPage = lazyWithRetry(() =>
  import("./pages/TeamPage").then((module) => ({ default: module.TeamPage }))
);
const PersonProfilePage = lazyWithRetry(() => import("./pages/PersonProfilePage"));
const FeaturesPage = lazyWithRetry(() => import("./pages/FeaturesPage"));
const WhatsNewPage = lazyWithRetry(() => import("./pages/WhatsNewPage"));
const ReleasesPage = lazyWithRetry(() => import("./pages/ReleasesPage"));
const DevRequestsPage = lazyWithRetry(() => import("./pages/DevRequestsPage"));
const StackPage = lazyWithRetry(() => import("./pages/StackPage"));
const ProfilePage = lazyWithRetry(() =>
  import("./pages/ProfilePage").then((module) => ({ default: module.ProfilePage }))
);
const OrdersEstimatesPage = lazyWithRetry(() => import("./pages/OrdersEstimatesPage"));
const OrdersCustomersPage = lazyWithRetry(() => import("./pages/OrdersCustomersPage"));
const CustomerPage = lazyWithRetry(() => import("./pages/CustomerPage"));
const OrdersEstimateDetailsPage = lazyWithRetry(() => import("./pages/OrdersEstimateDetailsPage"));
const ProductCatalogPage = lazyWithRetry(() => import("./features/catalog/ProductCatalogPage"));
const OrdersProductionPage = lazyWithRetry(() => import("./pages/OrdersProductionPage"));
const OrdersQueuePage = lazyWithRetry(() => import("./pages/OrdersQueuePage"));
const OrdersProductionDetailsRoutePage = lazyWithRetry(() => import("./pages/OrdersProductionDetailsRoutePage"));
const OrdersReadyToShipPage = lazyWithRetry(() => import("./pages/OrdersReadyToShipPage"));
const LogisticsPage = lazyWithRetry(() => import("./pages/LogisticsPage"));
const DesignPage = lazyWithRetry(() => import("./pages/DesignPage"));
const DesignTaskPage = lazyWithRetry(() => import("./pages/DesignTaskPage"));
const ContractorsPage = lazyWithRetry(() => import("./pages/ContractorsPage"));
const SuppliersPage = lazyWithRetry(() => import("./pages/SuppliersPage"));
const SupplierPage = lazyWithRetry(() => import("./pages/SupplierPage"));
const SampleStockPage = lazyWithRetry(() => import("./pages/SampleStockPage"));
const FinancesPage = lazyWithRetry(() => import("./pages/FinancesPage"));
const MarketingPage = lazyWithRetry(() => import("./pages/MarketingPage"));
const InstagramRequestsPage = lazyWithRetry(() => import("./pages/InstagramRequestsPage"));
const DocumentsPage = lazyWithRetry(() => import("./pages/DocumentsPage"));
const OverviewPage = lazyWithRetry(() =>
  import("./pages/OverviewPage").then((module) => ({ default: module.OverviewPage }))
);
const ResetPasswordPage = lazyWithRetry(() => import("./pages/ResetPasswordPage"));
const UpdatePasswordPage = lazyWithRetry(() => import("./pages/UpdatePasswordPage"));
const NotificationsPage = lazyWithRetry(() => import("./pages/NotificationsPage"));
const MyTurnPage = lazyWithRetry(() => import("./pages/MyTurnPage"));
const ActivityPage = lazyWithRetry(() => import("./pages/ActivityPage"));
const AdminObservabilityPage = lazyWithRetry(() => import("./pages/AdminObservabilityPage"));

/**
 * Обгортка маршруту: межа помилок + очікування чанка сторінки.
 *
 * `shell` нарешті щось означає (REQ-19). Раніше прапорець приймався й ніде не
 * використовувався: маршрути всередині оболонки й окремі повноекранні сторінки
 * (вхід, інвайт, скидання пароля) отримували однаковий фолбек. Тепер він каже
 * фолбеку, чи є в цієї адреси форма сторінки в реєстрі поверхонь: усередині
 * оболонки малюємо каркас саме тієї форми, поза нею — нічого, бо там свій
 * повноекранний макет і будь-який каркас списку був би чужим.
 */
function RouteSuspense({
  children,
  shell = false,
}: {
  children: React.ReactNode;
  shell?: boolean;
}) {
  return (
    <RouteRuntimeBoundary>
      <Suspense fallback={<RouteFallback shell={shell} />}>{children}</Suspense>
    </RouteRuntimeBoundary>
  );
}

const CHUNK_RELOAD_GUARD_KEY = "app_chunk_reload_once";
const RUNTIME_ERROR_LOG_GUARD_KEY = "app_runtime_error_log_once";
const RUNTIME_RECOVERY_RELOAD_COOLDOWN_MS = 30_000;

type ReloadGuardPayload = {
  path: string;
  ts: number;
};

function getRuntimeErrorMessage(error: unknown): string {
  if (typeof error === "string") return error;
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    return typeof message === "string" ? message : "";
  }
  return "";
}

function isChunkLikeError(error: unknown): boolean {
  const message = getRuntimeErrorMessage(error).toLowerCase();
  return (
    message.includes("chunkloaderror") ||
    message.includes("loading chunk") ||
    message.includes("failed to fetch dynamically imported module") ||
    message.includes("dynamically imported module")
  );
}

function isDomDetachRaceError(error: unknown): boolean {
  const message = getRuntimeErrorMessage(error).toLowerCase();
  return (
    message.includes("failed to execute 'removechild'") ||
    (message.includes("the node to be removed is not a child of this node") &&
      message.includes("removechild"))
  );
}

function isIgnorableWindowError(error: unknown): boolean {
  const message = getRuntimeErrorMessage(error).toLowerCase();
  return (
    message.includes("resizeobserver loop completed with undelivered notifications") ||
    message.includes("resizeobserver loop limit exceeded")
  );
}

function consumeReloadGuard(key: string): boolean {
  if (typeof window === "undefined") return false;

  const path = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  const now = Date.now();

  try {
    const raw = window.sessionStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ReloadGuardPayload>;
      if (
        parsed.path === path &&
        typeof parsed.ts === "number" &&
        now - parsed.ts < RUNTIME_RECOVERY_RELOAD_COOLDOWN_MS
      ) {
        return false;
      }
    }

    const payload: ReloadGuardPayload = { path, ts: now };
    window.sessionStorage.setItem(key, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

function consumeRuntimeErrorLogGuard(signature: string): boolean {
  if (typeof window === "undefined") return false;

  const path = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  const now = Date.now();

  try {
    const raw = window.sessionStorage.getItem(RUNTIME_ERROR_LOG_GUARD_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ReloadGuardPayload> & { signature?: string };
      if (
        parsed.path === path &&
        parsed.signature === signature &&
        typeof parsed.ts === "number" &&
        now - parsed.ts < RUNTIME_RECOVERY_RELOAD_COOLDOWN_MS
      ) {
        return false;
      }
    }

    window.sessionStorage.setItem(
      RUNTIME_ERROR_LOG_GUARD_KEY,
      JSON.stringify({ path, ts: now, signature })
    );
    return true;
  } catch {
    return false;
  }
}

async function resolveRuntimeLogTeamId(userId?: string | null) {
  const normalizedUserId = userId?.trim();
  if (!normalizedUserId) return null;

  try {
    const { data, error } = await supabase
      .from("team_members")
      .select("team_id")
      .eq("user_id", normalizedUserId)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle<{ team_id?: string | null }>();
    if (!error && data?.team_id) return data.team_id;
  } catch {
    // ignore and try workspace fallback
  }

  try {
    return await resolveWorkspaceId(normalizedUserId);
  } catch {
    return null;
  }
}

function summarizeComponentStack(info?: ErrorInfo | null) {
  const stack = info?.componentStack?.trim();
  if (!stack) return null;
  return stack.split("\n").map((line) => line.trim()).filter(Boolean).slice(0, 8).join(" | ");
}

function getRuntimeRouteContext(pathname: string) {
  const normalized = pathname.trim() || "/";

  const routeMatchers: Array<{
    pattern: string;
    scope: string;
    group: string;
    test: (value: string) => boolean;
  }> = [
    { pattern: "/overview", scope: "page", group: "overview", test: (value) => value === "/overview" },
    { pattern: "/notifications", scope: "page", group: "account", test: (value) => value.startsWith("/notifications") },
    { pattern: "/my-turn", scope: "page", group: "account", test: (value) => value === "/my-turn" },
    { pattern: "/activity", scope: "page", group: "account", test: (value) => value.startsWith("/activity") },
    { pattern: "/profile", scope: "page", group: "account", test: (value) => value === "/profile" },
    { pattern: "/settings/members", scope: "page", group: "account", test: (value) => value.startsWith("/settings/members") },
    { pattern: "/integrations/suppliers/:id", scope: "details", group: "account", test: (value) => /^\/integrations\/suppliers\/[^/]+$/.test(value) },
    { pattern: "/integrations/suppliers", scope: "page", group: "account", test: (value) => value === "/integrations/suppliers" },
    { pattern: "/integrations", scope: "page", group: "account", test: (value) => value.startsWith("/integrations") },
    { pattern: "/admin", scope: "page", group: "admin", test: (value) => value === "/admin" },
    { pattern: "/admin/observability", scope: "page", group: "admin", test: (value) => value.startsWith("/admin/observability") },
    { pattern: "/dev/health", scope: "page", group: "dev", test: (value) => value.startsWith("/dev/health") },
    { pattern: "/dev/releases", scope: "page", group: "dev", test: (value) => value.startsWith("/dev/releases") },
    { pattern: "/dev/backlog", scope: "page", group: "dev", test: (value) => value.startsWith("/dev/backlog") },
    { pattern: "/dev/stack", scope: "page", group: "dev", test: (value) => value.startsWith("/dev/stack") },
    { pattern: "/orders/customers", scope: "page", group: "orders", test: (value) => value.startsWith("/orders/customers") },
    { pattern: "/orders/estimates", scope: "page", group: "orders", test: (value) => value === "/orders/estimates" },
    { pattern: "/orders/estimates/:id", scope: "details", group: "orders", test: (value) => /^\/orders\/estimates\/[^/]+$/.test(value) },
    { pattern: "/orders/production", scope: "page", group: "orders", test: (value) => value === "/orders/production" },
    { pattern: "/orders/queue", scope: "page", group: "orders", test: (value) => value === "/orders/queue" },
    { pattern: "/orders/production/:id", scope: "details", group: "orders", test: (value) => /^\/orders\/production\/[^/]+$/.test(value) },
    { pattern: "/orders/ready-to-ship", scope: "page", group: "orders", test: (value) => value.startsWith("/orders/ready-to-ship") },
    { pattern: "/catalog/products", scope: "page", group: "catalog", test: (value) => value.startsWith("/catalog/products") },
    { pattern: "/logistics", scope: "page", group: "operations", test: (value) => value.startsWith("/logistics") },
    { pattern: "/design", scope: "page", group: "operations", test: (value) => value === "/design" },
    { pattern: "/design/:id", scope: "details", group: "operations", test: (value) => /^\/design\/[^/]+$/.test(value) },
    { pattern: "/contractors", scope: "page", group: "operations", test: (value) => value.startsWith("/contractors") },
    { pattern: "/stock/samples", scope: "page", group: "operations", test: (value) => value.startsWith("/stock/samples") },
    { pattern: "/finances", scope: "page", group: "operations", test: (value) => value.startsWith("/finances") },
    { pattern: "/documents", scope: "page", group: "operations", test: (value) => value.startsWith("/documents") },
  ];

  const matched = routeMatchers.find((entry) => entry.test(normalized));
  if (matched) {
    return {
      route_pattern: matched.pattern,
      route_scope: matched.scope,
      route_group: matched.group,
    };
  }

  const rootSegment = normalized.split("/").filter(Boolean)[0] ?? "root";
  return {
    route_pattern: null,
    route_scope: "unknown",
    route_group: rootSegment,
  };
}

/**
 * Витягуємо стек акуратно: у нього іноді потрапляє токен із адреси, а рядок
 * буває на кілька кілобайт. Ріжемо до 12 кадрів — далі вже шум збірника.
 */
function extractErrorStack(error: unknown): string | null {
  if (!error || typeof error !== "object") return null;
  const stack = (error as { stack?: unknown }).stack;
  if (typeof stack !== "string" || !stack.trim()) return null;
  return stack.split("\n").slice(0, 12).join("\n").slice(0, 4000);
}

function reportRuntimeError(params: { error: unknown; info?: ErrorInfo | null; source: "boundary" | "window_error" | "unhandledrejection" }) {
  // Розробка сюди не пише. Раніше писала — і саме тому в таблиці лежить купа
  // «X is not defined»: так виглядає частково застосований гарячий перезапуск
  // на localhost. У проді ці рядки нічого не означають, але тонуть у них
  // справжні помилки, яких ніхто через це не бачить. У розробника помилка й
  // так перед очима в консолі.
  if (import.meta.env.DEV) return;

  // Помилку завантаження чанка не пишемо: це не збій застосунку, а стара
  // вкладка після викочування. На неї вже є окрема реакція — одноразове
  // перезавантаження, — і в журналі вона лише створює масовку.
  if (isChunkLikeError(params.error)) return;

  const message = getRuntimeErrorMessage(params.error) || "Unknown runtime error";
  // Обрив мережі клієнт бази віддає без стека, і `throw error` поза try
  // лишає в журналі тільки «Failed to fetch». Який запит упав, знає лише
  // обгортка над fetch — беремо зараз, поки слід свіжий.
  const networkRequest = isNetworkFailureMessage(message) ? describeRecentNetworkFailure() : null;
  const path = typeof window !== "undefined"
    ? `${window.location.pathname}${window.location.search}${window.location.hash}`
    : "/";
  const pathname = typeof window !== "undefined" ? window.location.pathname : "/";
  const search = typeof window !== "undefined" ? window.location.search : "";
  const hash = typeof window !== "undefined" ? window.location.hash : "";
  const routeContext = getRuntimeRouteContext(pathname);
  const signature = `${params.source}:${message.slice(0, 200)}:${path}`;
  if (!consumeRuntimeErrorLogGuard(signature)) return;

  void (async () => {
    try {
      const user = await getCurrentUser();
      const userId = user?.id ?? null;
      const teamId = await resolveRuntimeLogTeamId(userId);
      if (!teamId || !userId) return;

      await logRuntimeError({
        teamId,
        userId,
        source: params.source,
        title: `${params.source}: ${message.slice(0, 180)}`,
        href: path,
        metadata: {
          source: params.source,
          message,
          path,
          pathname,
          search,
          hash,
          route_pattern: routeContext.route_pattern,
          route_scope: routeContext.route_scope,
          route_group: routeContext.route_group,
          user_agent: typeof navigator !== "undefined" ? navigator.userAgent : null,
          language: typeof navigator !== "undefined" ? navigator.language ?? null : null,
          platform: typeof navigator !== "undefined" ? navigator.platform ?? null : null,
          viewport:
            typeof window !== "undefined"
              ? {
                  width: window.innerWidth,
                  height: window.innerHeight,
                  devicePixelRatio: window.devicePixelRatio ?? 1,
                }
              : null,
          component_stack: summarizeComponentStack(params.info),
          // Стек і версія збірки — те, без чого запис лишається здогадом:
          // «Cannot read properties of undefined» без стека не веде нікуди, а
          // без версії неможливо сказати, чи помилка ще жива після викочування.
          stack: extractErrorStack(params.error),
          network_request: networkRequest,
          release: __APP_VERSION__.buildId,
          app_version: __APP_VERSION__.version,
          origin: typeof window !== "undefined" ? window.location.origin : null,
        },
      });
    } catch (loggingError) {
      console.warn("Failed to log runtime error", loggingError);
    }
  })();
}

function reloadOnceForChunkError(): boolean {
  if (typeof window === "undefined") return false;
  if (!consumeReloadGuard(CHUNK_RELOAD_GUARD_KEY)) {
    return false;
  }
  window.location.reload();
  return true;
}

type AppBoundaryProps = {
  children: ReactNode;
  /**
   * "screen" — повноекранна заглушка (глобальний boundary над усім деревом).
   * "route" — картка в потоці сторінки: шел із сайдбаром лишається живим,
   * падає тільки зона контенту. Без route-рівня будь-який рендер-краш однієї
   * сторінки зносив увесь застосунок, хоча винна була одна в'юха.
   */
  layout?: "screen" | "route";
};
type AppBoundaryState = { hasError: boolean; message: string };

class AppRuntimeBoundary extends React.Component<AppBoundaryProps, AppBoundaryState> {
  state: AppBoundaryState = { hasError: false, message: "" };

  static getDerivedStateFromError(error: unknown): AppBoundaryState {
    return {
      hasError: true,
      message: getRuntimeErrorMessage(error) || "Сталася помилка рендеру сторінки.",
    };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error("App runtime error:", error, info);
    reportRuntimeError({ error, info, source: "boundary" });
    if (isChunkLikeError(error)) {
      const reloaded = reloadOnceForChunkError();
      if (!reloaded) {
        this.setState({
          hasError: true,
          message: "Не вдалося завантажити оновлення сторінки. Спробуйте оновити сторінку.",
        });
      }
      return;
    }
    if (isDomDetachRaceError(error)) {
      this.setState({
        hasError: true,
        message:
          "Сталася тимчасова помилка DOM. Спробуйте ще раз без авто-перекладу та браузерних розширень, що змінюють сторінку.",
      });
      return;
    }
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    const card = (
      <div className="w-full max-w-lg rounded-inner border border-line bg-card p-5">
        <div className="text-base font-semibold">Сталася помилка інтерфейсу</div>
        <div className="mt-2 text-sm text-muted-foreground">{this.state.message}</div>
        <div className="mt-4 flex gap-2">
          <Button type="button" onClick={() => window.location.reload()}>
            Оновити сторінку
          </Button>
          <Button type="button" variant="outline" asChild>
            <Link to="/overview">На головну</Link>
          </Button>
        </div>
      </div>
    );
    if (this.props.layout === "route") {
      return <div className="flex justify-center p-6 md:p-10">{card}</div>;
    }
    return <div className="min-h-screen flex items-center justify-center bg-background p-6">{card}</div>;
  }
}

/**
 * Route-рівневий boundary. key={pathname} — це і є механізм відновлення:
 * перехід на інший маршрут перемонтовує boundary й скидає hasError, тож
 * «На головну» працює без повного перезавантаження — решта застосунку
 * (сайдбар, сповіщення, presence) увесь цей час лишалась живою.
 */
function RouteRuntimeBoundary({ children }: { children: ReactNode }) {
  const location = useLocation();
  return (
    <AppRuntimeBoundary layout="route" key={location.pathname}>
      {children}
    </AppRuntimeBoundary>
  );
}

// =======================
// Route guards
// =======================
function RequireAuth({
  children,
  session,
  loading,
}: {
  children: React.ReactNode;
  session: Session | null;
  loading: boolean;
}) {
  const location = useLocation();
  const { backendUnavailable } = useAuth();

  if (loading) return <AppShell />;

  // Бекенд мовчить — це НЕ «вийшов з системи». Форма входу тут була б брехнею:
  // вхід іде через ту саму базу й теж не спрацює.
  if (backendUnavailable && !session) return <BackendUnavailable />;

  if (!session) {
    const redirect = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/login?next=${redirect}`} replace />;
  }

  return <>{children}</>;
}

function ProtectedAppLayout({
  session,
  loading,
}: {
  session: Session | null;
  loading: boolean;
}) {
  return (
    <RequireAuth session={session} loading={loading}>
      {/* Той самий екран запуску, що й доти показує `RequireAuth` під час
          перевірки сесії: між ними немає порожнього кадру, бо `AppShell`
          тримає естафету завантаження. */}
      <Suspense fallback={<AppShell />}>
        {/* Картка замовника, відкрита кліком будь-де в застосунку (REQ-348). */}
        <PartyCardProvider>
          <AppLayout />
        </PartyCardProvider>
      </Suspense>
    </RequireAuth>
  );
}

function PermissionGate({
  allowed,
  requirement,
  accessRole,
  jobRole,
  children,
}: {
  allowed: boolean;
  requirement: string;
  accessRole: string | null;
  jobRole: string | null;
  children: React.ReactNode;
}) {
  if (!allowed) {
    return (
      <div className="p-6">
        <div className="rounded-xl border bg-card p-4 text-sm">
          <div className="font-semibold">Немає доступу</div>
          <div className="text-muted-foreground mt-1">
            Потрібно: <code className="px-1 py-0.5 rounded bg-muted">{requirement}</code>
          </div>
          <div className="text-muted-foreground mt-1">
            Твій доступ: <code className="px-1 py-0.5 rounded bg-muted">{accessRole ?? "member"}</code>
            {" · "}
            роль у команді: <code className="px-1 py-0.5 rounded bg-muted">{jobRole ?? "member"}</code>
          </div>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}

/**
 * Захист маршруту за доступом до модуля.
 *
 * Читає доступи з `useAuth()`, а не з довідника напряму — тому автоматично
 * поважає режим «Дивитись як» і не дублює логіку завантаження. Раніше тут
 * (і в окремому TeamMembersRouteGate) стояв власний виклик
 * `getCurrentWorkspaceMemberDirectoryEntry`, який завжди повертав ЛИШЕ свій
 * запис, тож у режимі перегляду гейти лишалися owner-івськими.
 */
function ModuleRouteGate({ moduleKey, children }: { moduleKey: ModuleKey; children: React.ReactNode }) {
  const { accessRole, jobRole, permissions, moduleAccess } = useAuth();
  const label = getModuleDefinition(moduleKey)?.label ?? moduleKey;

  // Фінанси обмежені роллю в самій БД (RLS) — уповноважені ролі проходять
  // незалежно від галочки, інакше UI розійшовся б із базою.
  const roleAllowed =
    permissions.isSuperAdmin || (moduleKey === "finance" && hasDefaultFinanceAccess(accessRole, jobRole));

  // Доступи ще вантажаться — нічого не малюємо, щоб не блимнути екраном
  // «потрібен доступ» на кожному перезавантаженні сторінки.
  if (!roleAllowed && moduleAccess === undefined) return null;

  return (
    <PermissionGate
      allowed={roleAllowed || hasModuleAccess(moduleAccess, moduleKey)}
      requirement={`картка доступів: ${label} або access_role: owner (Super Admin)`}
      accessRole={accessRole}
      jobRole={jobRole}
    >
      {children}
    </PermissionGate>
  );
}

// =======================
// Login page
// =======================
// src/App.tsx (Заміни тільки функцію LoginPage)

function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { session, loading: authLoading } = useAuth();

  const params = new URLSearchParams(location.search);
  const rawNext = params.get("next") ? decodeURIComponent(params.get("next") as string) : "/overview";
  const next = rawNext.startsWith("/") ? rawNext : "/overview";
  const isInviteFlow = next.startsWith("/invite");

  // Інвайт-флоу раніше жорстко вмикав "magic" і ховав поле пароля: людина, яка
  // вже задала пароль, не могла увійти взагалі, а єдина кнопка слала лист —
  // і цим гасила посилання, видане адміністратором (спільний слот recovery).
  const [mode, setMode] = useState<"password" | "magic">("password");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (authLoading || !session) return;
    navigate(next, { replace: true });
  }, [authLoading, navigate, next, session]);

  async function onLogin(e: React.FormEvent) {
    e.preventDefault();
    if (loading || authLoading) return;
    setError(null);
    setMsg(null);
    setLoading(true);
    // Оболонку веземо паралельно з перевіркою пароля: інакше після успішного
    // входу людина чекала б на чанк оболонки окремим походом уже після відповіді
    // сервера. Для того, хто просто відкрив /login, цей код так і не поїде.
    preloadAppShellChunk();

    try {
      if (!email.trim()) {
        setError("Вкажи email.");
        return;
      }

      if (mode === "password") {
        if (!password) {
          setError("Вкажи пароль.");
          return;
        }

        const { error: signInError } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });

        if (signInError) {
          setError(signInError.message);
          return;
        }

        setMsg("Вхід виконано. Перенаправляю...");
        return;
      }

      const { error: otpError } = await supabase.auth.signInWithOtp({
        email: email.trim(),
        options: {
          emailRedirectTo: `${window.location.origin}${next}`,
          shouldCreateUser: true,
        },
      });

      if (otpError) {
        setError(otpError.message);
        return;
      }

      setMsg("Готово. Я надіслав magic link на пошту. Відкрий лист і перейди за посиланням.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-[100dvh] w-full flex items-center justify-center bg-background p-6">
      <div className="w-full max-w-md rounded-xl border border-line bg-card p-6 text-card-foreground">
        <div className="mb-5">
          <div className="text-xl font-extrabold text-foreground">
            {isInviteFlow ? "Вхід за інвайтом" : "Вхід у ToSho CRM"}
          </div>
          <div className="text-sm text-muted-foreground mt-1">
            {isInviteFlow
              ? "Увійди, щоб прийняти запрошення в команду."
              : "Увійди, щоб працювати з задачами, прорахунками, дизайнами та файлами."}
          </div>
        </div>

        {(error || msg) && (
          <div
            className={cx(
              "mb-4 rounded-xl border p-3 text-sm font-medium",
              error 
                ? "bg-danger-soft border-danger-soft-border text-danger-foreground" 
                : "bg-success-soft border-success-soft-border text-success-foreground"
            )}
          >
            <div className="font-bold">{error ? "Помилка" : "Ок"}</div>
            <div className="mt-0.5 opacity-90">{error ?? msg}</div>
          </div>
        )}


        <form onSubmit={onLogin} className="space-y-4">
          {/*
            htmlFor/id тут не косметика: без звʼязку підпис і поле лишаються
            двома чужими елементами. Читалка каже «поле для введення» без назви,
            клік по слову «Email» не ставить курсор у поле, а наскрізні
            перевірки не можуть знайти його інакше, ніж за текстом-заповнювачем
            (e2e/globalSetup.ts саме сюди й вводить пошту з паролем).
          */}
          <div>
            <label htmlFor="login-email" className="text-sm font-medium text-foreground">
              Email
            </label>
            <input
              id="login-email"
              className="mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground outline-none transition-all placeholder:text-muted-foreground focus:border-ring focus:ring-2 focus:ring-foreground/20"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@gmail.com"
              type="email"
              inputMode="email"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              autoComplete="email"
            />
          </div>

          {mode === "password" && (
            <div>
              <label htmlFor="login-password" className="text-sm font-medium text-foreground">
                Пароль
              </label>
              <PasswordInput
                id="login-password"
                wrapperClassName="mt-1.5"
                inputClassName="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground outline-none transition-all placeholder:text-muted-foreground focus:border-ring focus:ring-2 focus:ring-foreground/20"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                autoComplete="current-password"
              />
            </div>
          )}

          <Button
            type="submit"
            disabled={loading || authLoading}
            className="w-full"
          >
            {loading || authLoading ? "Входимо..." : "Увійти"}
          </Button>
        </form>

        <div className="mt-4 space-y-3 text-center text-xs text-muted-foreground">
          {mode === "password" ? (
            <>
              <div>
                <Link className="underline hover:text-primary transition-colors" to="/reset-password">
                  Забув пароль?
                </Link>
              </div>
              {isInviteFlow ? (
                <button
                  type="button"
                  onClick={() => setMode("magic")}
                  className="underline hover:text-primary transition-colors"
                >
                  Ще немає пароля? Надіслати лист для входу
                </button>
              ) : null}
            </>
          ) : (
            <>
              <div className="rounded-xl border border-warning-soft-border bg-warning-soft p-3 text-left text-warning-foreground">
                Лист скасує посилання, яке міг дати адміністратор. Якщо воно у тебе вже є —
                краще відкрий його, а не замовляй новий лист.
              </div>
              <button
                type="button"
                onClick={() => setMode("password")}
                className="underline hover:text-primary transition-colors"
              >
                Увійти паролем
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// =======================
// App routes
// =======================
/**
 * Скидання прокрутки на новій сторінці.
 *
 * ЧИТАЄМО ТУ САМУ АДРЕСУ, ЩО Й `<Routes>` (REQ-145, REQ-274). Скидання мусить
 * потрапити в ТОЙ САМИЙ коміт, що й перемикання маршруту, — інакше нова сторінка
 * на кадр показується прокрученою посередині й смикається вгору (заміряно на деві
 * 24.08.2026: 54 мс на беклозі). Раніше обидва читали синхронний знімок
 * `window.history`; тепер обидва читають адресу роутера, яку той оновлює
 * всередині transition разом із самою сторінкою. Джерело одне — проміжного кадру
 * не існує за побудовою.
 */
function ScrollToTop() {
  const location = useLocation();
  const navigationType = useNavigationType();

  useLayoutEffect(() => {
    if (navigationType === "POP") return;

    if (location.hash) {
      const target = document.getElementById(location.hash.slice(1));
      if (target) {
        target.scrollIntoView({ behavior: "auto", block: "start" });
        return;
      }
    }

    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
  }, [location.hash, location.pathname, location.search, navigationType]);

  return null;
}

function AppRoutes() {
  const { session, loading, accessRole, jobRole, permissions } = useAuth();
  /*
   * МАРШРУТИ ЙДУТЬ ЗА АДРЕСОЮ РОУТЕРА, А НЕ ЗА ЗНІМКОМ БРАУЗЕРА (REQ-274).
   *
   * Тут стояло `location={browserLocation}` із useSyncExternalStore: перемикання
   * маршруту йшло синхронно, і вся нова сторінка — дошка на сто карток —
   * рендерилась однією блокуючою задачею, а разом із нею чекала й підсвітка
   * пункту меню. React Router оновлює адресу всередині transition: рендер
   * ріжеться на шматки, стара сторінка лишається на екрані, доки нова не
   * готова, а підсвітка меню бере адресу з синхронного джерела окремо
   * (див. layout/browserLocation.ts). Каркас на холодному вході не втрачено:
   * межа Suspense кожного маршруту — нова (RouteRuntimeBoundary ключується
   * адресою), а нову межу transition показує одразу, не чекаючи на чанк.
   */
  return (
    <Routes>
      {/* public */}
      <Route path="/login" element={<LoginPage />} />
      <Route
        path="/reset-password"
        element={
          <RouteSuspense>
            <ResetPasswordPage />
          </RouteSuspense>
        }
      />
      <Route
        path="/update-password"
        element={
          <RouteSuspense>
            <UpdatePasswordPage />
          </RouteSuspense>
        }
      />
      {/* Проміжна сторінка посилань входу: токен їде в hash, щоб краулери
          прев'ю в месенджерах не спалювали його до людини. */}
      <Route
        path="/enter"
        element={
          <RouteSuspense>
            <EnterPage />
          </RouteSuspense>
        }
      />
      {/* --- ВИПРАВЛЕНО: Інвайт тепер "публічний" (має свій лейаут всередині) --- */}
      <Route
        path="/invite"
        element={
          <RouteSuspense>
            <InvitePage />
          </RouteSuspense>
        }
      />

      <Route element={<ProtectedAppLayout session={session} loading={loading} />}>
        <Route
          path="notifications"
          element={
            <RouteSuspense shell>
              <NotificationsPage />
            </RouteSuspense>
          }
        />
        <Route
          path="my-turn"
          element={
            <RouteSuspense shell>
              <MyTurnPage />
            </RouteSuspense>
          }
        />
        <Route
          path="activity"
          element={
            <RouteSuspense shell>
              <ActivityPage />
            </RouteSuspense>
          }
        />
        <Route
          path="overview"
          element={
            <ModuleRouteGate moduleKey="overview">
              <RouteSuspense shell>
                <OverviewPage />
              </RouteSuspense>
            </ModuleRouteGate>
          }
        />
        <Route
          path="team"
          element={
            <RouteSuspense shell>
              <TeamPage />
            </RouteSuspense>
          }
        />
        {/* Картка людини — одна поверхня на два входи: «Команда» і адмін-центр.
            Гейт тут `team` (він alwaysOn), а не `members_access`: профіль колеги
            має відкриватись усім, а що саме видно — вирішують розділи всередині. */}
        <Route
          path="team/:userId"
          element={
            <ModuleRouteGate moduleKey="team">
              <RouteSuspense shell>
                <PersonProfilePage />
              </RouteSuspense>
            </ModuleRouteGate>
          }
        />
        <Route
          path="orders/customers"
          element={
            <ModuleRouteGate moduleKey="customers">
              <RouteSuspense shell>
                <OrdersCustomersPage />
              </RouteSuspense>
            </ModuleRouteGate>
          }
        />
        <Route
          path="orders/customers/:id"
          element={
            <ModuleRouteGate moduleKey="customers">
              <RouteSuspense shell>
                <CustomerPage />
              </RouteSuspense>
            </ModuleRouteGate>
          }
        />
        <Route
          path="orders/estimates"
          element={
            <ModuleRouteGate moduleKey="quotes">
              <RouteSuspense shell>
                <OrdersEstimatesPage />
              </RouteSuspense>
            </ModuleRouteGate>
          }
        />
        <Route
          path="orders/estimates/:id"
          element={
            <ModuleRouteGate moduleKey="quotes">
              <RouteSuspense shell>
                <OrdersEstimateDetailsPage />
              </RouteSuspense>
            </ModuleRouteGate>
          }
        />
        <Route
          path="orders/production"
          element={
            <ModuleRouteGate moduleKey="orders">
              <RouteSuspense shell>
                <OrdersProductionPage />
              </RouteSuspense>
            </ModuleRouteGate>
          }
        />
        <Route
          path="orders/queue"
          element={
            <ModuleRouteGate moduleKey="orders">
              <RouteSuspense shell>
                <OrdersQueuePage />
              </RouteSuspense>
            </ModuleRouteGate>
          }
        />
        <Route
          path="orders/production/:id"
          element={
            <ModuleRouteGate moduleKey="orders">
              <RouteSuspense shell>
                <OrdersProductionDetailsRoutePage />
              </RouteSuspense>
            </ModuleRouteGate>
          }
        />
        <Route
          path="orders/ready-to-ship"
          element={
            <ModuleRouteGate moduleKey="shipping">
              <RouteSuspense shell>
                <OrdersReadyToShipPage />
              </RouteSuspense>
            </ModuleRouteGate>
          }
        />
        <Route
          path="catalog/products"
          element={
            <ModuleRouteGate moduleKey="catalog">
              <RouteSuspense shell>
                <ProductCatalogPage />
              </RouteSuspense>
            </ModuleRouteGate>
          }
        />
        <Route
          path="logistics"
          element={
            <ModuleRouteGate moduleKey="logistics">
              <RouteSuspense shell>
                <LogisticsPage />
              </RouteSuspense>
            </ModuleRouteGate>
          }
        />
        <Route
          path="design"
          element={
            <ModuleRouteGate moduleKey="design">
              <RouteSuspense shell>
                <DesignPage />
              </RouteSuspense>
            </ModuleRouteGate>
          }
        />
        <Route
          path="design/:id"
          element={
            <ModuleRouteGate moduleKey="design">
              <RouteSuspense shell>
                <DesignTaskPage />
              </RouteSuspense>
            </ModuleRouteGate>
          }
        />
        <Route
          path="contractors"
          element={
            <ModuleRouteGate moduleKey="contractors">
              <RouteSuspense shell>
                <ContractorsPage />
              </RouteSuspense>
            </ModuleRouteGate>
          }
        />
        <Route
          path="stock/samples"
          element={
            <ModuleRouteGate moduleKey="stock">
              <RouteSuspense shell>
                <SampleStockPage />
              </RouteSuspense>
            </ModuleRouteGate>
          }
        />
        <Route
          path="finances"
          element={
            <ModuleRouteGate moduleKey="finance">
              <RouteSuspense shell>
                <FinancesPage />
              </RouteSuspense>
            </ModuleRouteGate>
          }
        />
        <Route
          path="documents"
          element={
            <ModuleRouteGate moduleKey="documents">
              <RouteSuspense shell>
                <DocumentsPage />
              </RouteSuspense>
            </ModuleRouteGate>
          }
        />
        <Route
          path="requests"
          element={
            <ModuleRouteGate moduleKey="instagram_requests">
              <RouteSuspense shell>
                <InstagramRequestsPage />
              </RouteSuspense>
            </ModuleRouteGate>
          }
        />
        <Route
          path="requests/:id"
          element={
            <ModuleRouteGate moduleKey="instagram_requests">
              <RouteSuspense shell>
                <InstagramRequestsPage />
              </RouteSuspense>
            </ModuleRouteGate>
          }
        />
        <Route
          path="marketing"
          element={
            <ModuleRouteGate moduleKey="marketing">
              <RouteSuspense shell>
                <MarketingPage />
              </RouteSuspense>
            </ModuleRouteGate>
          }
        />
        <Route
          path="settings/members"
          element={
            <ModuleRouteGate moduleKey="members_access">
              <RouteSuspense shell>
                <TeamMembersPage />
              </RouteSuspense>
            </ModuleRouteGate>
          }
        />
        {/* «Інтеграції» — список карток зі станом кожного зовнішнього сервісу.
            Налаштування конкретного сервісу живуть підмаршрутом: аркуш НП надто
            великий, щоб тулити його в шторку деталей (REQ-9). */}
        <Route
          path="integrations"
          element={
            <ModuleRouteGate moduleKey="nova_poshta">
              <RouteSuspense shell>
                <IntegrationsPage />
              </RouteSuspense>
            </ModuleRouteGate>
          }
        />
        {/* «Постачальники» — друга вкладка «Інтеграцій» (картка 259): стан
            під'єднаних кабінетів і пошук по їхніх товарах. Сторінка одного
            постачальника — окремою адресою: під товари потрібна ширина. */}
        <Route
          path="integrations/suppliers"
          element={
            <ModuleRouteGate moduleKey="nova_poshta">
              <RouteSuspense shell>
                <SuppliersPage />
              </RouteSuspense>
            </ModuleRouteGate>
          }
        />
        <Route
          path="integrations/suppliers/:id"
          element={
            <ModuleRouteGate moduleKey="nova_poshta">
              <RouteSuspense shell>
                <SupplierPage />
              </RouteSuspense>
            </ModuleRouteGate>
          }
        />
        <Route
          path="integrations/nova-poshta"
          element={
            <ModuleRouteGate moduleKey="nova_poshta">
              <RouteSuspense shell>
                <NovaPoshtaSettingsPage />
              </RouteSuspense>
            </ModuleRouteGate>
          }
        />
        {/* Стара адреса лишається робочою: на неї є закладки — і веде вона саме
            в налаштування НП, а не в загальний список. */}
        <Route path="settings/nova-poshta" element={<Navigate to="/integrations/nova-poshta" replace />} />
        <Route
          path="profile"
          element={
            <RouteSuspense shell>
              <ProfilePage />
            </RouteSuspense>
          }
        />
        {/* Стрічка змін і каталог можливостей — вкладки однієї сторінки: це
            одна сутність, різниця лише в тому, чи це нове. Гейта немає ні там,
            ні там: і анонси, і можливості звужуються за доступами людини
            всередині самих сторінок. */}
        <Route
          path="whats-new"
          element={
            <RouteSuspense shell>
              <WhatsNewPage />
            </RouteSuspense>
          }
        />
        <Route
          path="whats-new/features"
          element={
            <RouteSuspense shell>
              <FeaturesPage />
            </RouteSuspense>
          }
        />
        {/* Стара адреса: на неї ведуть плашка в сайдбарі й закладки. */}
        <Route
          path="whats-new/handbook"
          element={
            <RouteSuspense shell>
              <HandbookPage />
            </RouteSuspense>
          }
        />
        <Route path="features" element={<Navigate to="/whats-new/features" replace />} />
        {/* Розділ «Dev»: беклог доробок, релізи, здоровʼя системи.
            Три поверхні, які раніше жили в трьох різних місцях (сайдбар і два
            рядки меню акаунта), зведені в одну групу меню — сценарій у них один.

            ModuleRouteGate тут доречний, бо ключ `dev` позначений у реєстрі як
            `restrictedTo`: для таких модулів hasModuleAccess вимагає ЯВНОГО
            true, тож старий JSON без цього ключа розділ не відкриває. Саме
            через зворотне правило («незаписаний ключ = дозволено») запити
            досі гейтились повз реєстр, вручну. */}
        <Route path="dev" element={<Navigate to="/dev/backlog" replace />} />
        <Route
          path="dev/backlog"
          element={
            <ModuleRouteGate moduleKey="dev">
              <RouteSuspense shell>
                <DevRequestsPage />
              </RouteSuspense>
            </ModuleRouteGate>
          }
        />
        <Route
          path="dev/releases"
          element={
            <ModuleRouteGate moduleKey="dev">
              <RouteSuspense shell>
                <ReleasesPage />
              </RouteSuspense>
            </ModuleRouteGate>
          }
        />
        {/* «Стек» бачать ті самі двоє, що й «Релізи», — гейт живе всередині
            сторінки, як у ReleasesPage: RLS на tosho.stack_versions стоїть на
            тому самому предикаті, тож розходження між UI і базою тут неможливе. */}
        <Route
          path="dev/stack"
          element={
            <ModuleRouteGate moduleKey="dev">
              <RouteSuspense shell>
                <StackPage />
              </RouteSuspense>
            </ModuleRouteGate>
          }
        />
        <Route
          path="dev/health"
          element={
            <PermissionGate
              allowed={permissions.isSuperAdmin || permissions.isAdmin}
              requirement="access_role: owner/admin"
              accessRole={accessRole}
              jobRole={jobRole}
            >
              <RouteSuspense shell>
                <AdminObservabilityPage />
              </RouteSuspense>
            </PermissionGate>
          }
        />

        {/* Старі адреси. Не прибрані, а перетворені на редиректи: на них
            тримаються закладки й href у вже розісланих сповіщеннях. */}
        <Route path="releases" element={<Navigate to="/dev/releases" replace />} />
        <Route path="dev-requests" element={<Navigate to="/dev/backlog" replace />} />
        <Route path="admin/observability" element={<Navigate to="/dev/health" replace />} />
      </Route>

      {/* Default */}
      <Route path="/" element={<Navigate to="/overview" replace />} />
      <Route path="*" element={<Navigate to="/overview" replace />} />
    </Routes>
  );
}

export default function App() {
  useEffect(() => {
    document.documentElement.lang = "uk";
    document.documentElement.setAttribute("translate", "no");
    document.documentElement.classList.add("notranslate");
    document.body.setAttribute("translate", "no");
    document.body.classList.add("notranslate");
  }, []);

  useEffect(() => {
    migrateAndPruneSessionCaches();
  }, []);

  useEffect(() => {
    const handleUnhandledRejection = (event: PromiseRejectionEvent) => {
      reportRuntimeError({ error: event.reason, source: "unhandledrejection" });
      if (!isChunkLikeError(event.reason)) return;
      event.preventDefault();
      reloadOnceForChunkError();
    };

    const handleWindowError = (event: ErrorEvent) => {
      const error = event.error ?? event.message;
      if (isIgnorableWindowError(error)) {
        event.preventDefault();
        return;
      }
      reportRuntimeError({ error, source: "window_error" });
      if (!isChunkLikeError(error)) return;
      reloadOnceForChunkError();
    };

    window.addEventListener("unhandledrejection", handleUnhandledRejection);
    window.addEventListener("error", handleWindowError);
    startWebVitals(resolveRuntimeLogTeamId);
    return () => {
      window.removeEventListener("unhandledrejection", handleUnhandledRejection);
      window.removeEventListener("error", handleWindowError);
    };
  }, []);

  return (
    <BrowserRouter>
      <ScrollToTop />
      <AppVersionWatcher />
      <AppRuntimeBoundary>
        <AppRoutes />
      </AppRuntimeBoundary>
      <Toaster position="top-center" />
    </BrowserRouter>
  );
}
