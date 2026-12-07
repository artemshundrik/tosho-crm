import type { CLSMetricWithAttribution, INPMetricWithAttribution, LCPMetricWithAttribution, MetricWithAttribution } from "web-vitals/attribution";

import { resolvePageSurface } from "@/layout/pageSurfaces";
import { isLocalRuntimeHost } from "@/lib/runtimeErrorLogger";
import { supabase } from "@/lib/supabaseClient";

/**
 * Швидкість CRM у реальних працівників — Web Vitals у tosho.web_vitals.
 *
 * НАВІЩО. Заміри на тестовій машині (07.12.2026) кажуть, як CRM МОЖЕ працювати.
 * Як вона працює насправді, з тим інтернетом і тими телефонами, що є в людей,
 * видно лише з їхніх браузерів. Зведення — на сторінці «Здоровʼя».
 *
 * ЩО ЙДЕ. Числа LCP/INP/CLS/FCP/TTFB, поверхня CRM з реєстру (без id записів),
 * тип пристрою й мережі і, для повільних, селектор елемента. Жодного тексту
 * зі сторінки, жодних даних клієнтів.
 *
 * ЯК ЙДЕ. Пачкою, коли вкладку ховають (так радить web-vitals: INP і CLS
 * остаточні лише тоді), і через fetch з keepalive, щоб запит пережив
 * закриття вкладки, — клієнт бази такого не вміє. Помилка відправки (зокрема
 * «таблиці ще нема» між деплоєм і міграцією) вимикає відправку до
 * перезавантаження: метрики не варті жодного зайвого шуму.
 *
 * ЛОКАЛЬНО МОВЧИТЬ, як і журнал помилок, — інакше заміри з машини розробника
 * псували б картину. Для перевірки: localStorage["tosho:web-vitals-local"] = "1".
 */

type VitalRow = {
  team_id: string;
  user_id: string;
  metric: string;
  value: number;
  rating: string | null;
  surface: string | null;
  device: "mobile" | "desktop";
  connection: string | null;
  navigation_type: string | null;
  target: string | null;
};

type Session = { userId: string; teamId: string; accessToken: string };

const MAX_BUFFER = 50;
let started = false;
let disabled = false;
let session: Session | null = null;
let pending: Array<Omit<VitalRow, "team_id" | "user_id">> = [];

function localAllowed() {
  try {
    return localStorage.getItem("tosho:web-vitals-local") === "1";
  } catch {
    return false;
  }
}

function deviceKind(): "mobile" | "desktop" {
  if (typeof window === "undefined") return "desktop";
  return window.matchMedia?.("(max-width: 767px)").matches ? "mobile" : "desktop";
}

function connectionKind(): string | null {
  const nav = navigator as Navigator & { connection?: { effectiveType?: string } };
  return nav.connection?.effectiveType?.slice(0, 20) ?? null;
}

function targetOf(metric: MetricWithAttribution): string | null {
  let target: string | undefined;
  if (metric.name === "INP") target = (metric as INPMetricWithAttribution).attribution.interactionTarget;
  else if (metric.name === "CLS") target = (metric as CLSMetricWithAttribution).attribution.largestShiftTarget;
  else if (metric.name === "LCP") target = (metric as LCPMetricWithAttribution).attribution.target;
  return target ? target.slice(0, 200) : null;
}

export function webVitalRow(metric: MetricWithAttribution, pathname: string) {
  return {
    metric: metric.name,
    // CLS — частки одиниці, решта — мілісекунди; округлюємо, щоб не тягти шум.
    value: metric.name === "CLS" ? Math.round(metric.value * 10000) / 10000 : Math.round(metric.value),
    rating: metric.rating ?? null,
    surface: resolvePageSurface(pathname)?.id ?? "other",
    device: deviceKind(),
    connection: connectionKind(),
    navigation_type: metric.navigationType?.slice(0, 30) ?? null,
    target: targetOf(metric),
  };
}

function flush() {
  if (disabled || !session || pending.length === 0) return;
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
  if (!url || !key) return;
  const { userId, teamId, accessToken } = session;
  const rows: VitalRow[] = pending.map((row) => ({ ...row, team_id: teamId, user_id: userId }));
  pending = [];
  void fetch(`${url}/rest/v1/web_vitals`, {
    method: "POST",
    keepalive: true,
    headers: {
      apikey: key,
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      "Content-Profile": "tosho",
      Prefer: "return=minimal",
    },
    body: JSON.stringify(rows),
  })
    .then((response) => {
      if (!response.ok) disabled = true;
    })
    .catch(() => {
      disabled = true;
    });
}

export function startWebVitals(resolveTeamId: (userId: string) => Promise<string | null>) {
  if (started || typeof window === "undefined") return;
  started = true;
  if (isLocalRuntimeHost(window.location.hostname) && !localAllowed()) return;

  const remember = async (userId: string | undefined, accessToken: string | undefined) => {
    if (!userId || !accessToken) {
      session = null;
      return;
    }
    if (session?.userId === userId) {
      session = { ...session, accessToken };
      return;
    }
    const teamId = await resolveTeamId(userId).catch(() => null);
    session = teamId ? { userId, teamId, accessToken } : null;
  };
  void supabase.auth.getSession().then(({ data }) => remember(data.session?.user.id, data.session?.access_token));
  supabase.auth.onAuthStateChange((_event, next) => {
    void remember(next?.user.id, next?.access_token);
  });

  // Бібліотеку тягнемо окремим чанком і після першого кадру: вона не має
  // гальмувати те, що сама ж міряє.
  void import("web-vitals/attribution").then(({ onCLS, onFCP, onINP, onLCP, onTTFB }) => {
    const report = (metric: MetricWithAttribution) => {
      if (disabled || pending.length >= MAX_BUFFER) return;
      pending.push(webVitalRow(metric, window.location.pathname));
    };
    onLCP(report);
    onINP(report);
    onCLS(report);
    onFCP(report);
    onTTFB(report);
    // Слухачі — ПІСЛЯ підписок web-vitals: INP і CLS вона віддає в тому ж
    // visibilitychange, і наш флаш має йти за ними, а не перед.
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") flush();
    });
    window.addEventListener("pagehide", flush);
  });
}
