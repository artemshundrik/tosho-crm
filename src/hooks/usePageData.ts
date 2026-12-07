import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useMinimumLoading } from "./useMinimumLoading";

type PageCacheEntry<T> = {
  data: T;
  updatedAt: number;
};

type UsePageDataOptions<T> = {
  /** Унікальний ключ для кешу */
  cacheKey: string;
  /** Функція завантаження даних */
  loadFn: () => Promise<T>;
  /** Час життя кешу в мілісекундах (за замовчуванням 5 хвилин) */
  cacheTTL?: number;
  /** Чи показувати skeleton при наявності кешу (stale-while-revalidate) */
  showSkeletonOnStale?: boolean;
  /** Чи автоматично оновлювати дані в фоні */
  backgroundRefetch?: boolean;
  /** Інтервал для background refetch (мс) */
  refetchInterval?: number;
  /**
   * Оновлювати мовчки, коли людина повертається до вкладки, а кеш устиг
   * протухнути.
   *
   * НАВІЩО. Без цього сторінка з `backgroundRefetch: false` не оновлюється
   * НІКОЛИ: гілка «кеш застарів» нічого не робить, і показане число може
   * висіти годинами. Саме через це на «Огляді» була кнопка «Оновити» — вона
   * закривала діру в шарі даних кнопкою в інтерфейсі.
   *
   * Вимкнено за замовчуванням: сторінки з важким завантаженням (картка
   * прорахунку, дизайн-задача) не мусять перечитувати все підряд щоразу, коли
   * людина перемкнулась у пошту й назад.
   */
  refetchOnFocus?: boolean;
};

/**
 * Уніфікований hook для завантаження даних сторінки з кешуванням та skeleton логікою.
 * 
 * Стратегія stale-while-revalidate:
 * - Якщо є свіжий кеш (< TTL) → показуємо одразу, без skeleton
 * - Якщо кеш застарів → показуємо кеш + skeleton, оновлюємо в фоні
 * - Якщо немає кешу → показуємо skeleton, завантажуємо дані
 * 
 * @example
 * ```tsx
 * const { data, loading, showSkeleton, error } = usePageData({
 *   cacheKey: `quote:${quoteId}`,
 *   loadFn: async () => {
 *     const { data } = await supabase.from('quotes').select('*').eq('id', quoteId).single();
 *     return data;
 *   },
 *   cacheTTL: 5 * 60 * 1000, // 5 хвилин
 *   backgroundRefetch: true,
 * });
 * ```
 */
export function usePageData<T>({
  cacheKey,
  loadFn,
  cacheTTL = 5 * 60 * 1000, // 5 хвилин за замовчуванням
  showSkeletonOnStale = false,
  backgroundRefetch = true,
  refetchInterval,
  refetchOnFocus = false,
}: UsePageDataOptions<T>) {
  const queryClient = useQueryClient();
  const fullCacheKey = ["page-cache", cacheKey];
  const cached = queryClient.getQueryData<PageCacheEntry<T>>(fullCacheKey);
  
  // Перевіряємо чи кеш застарів
  const isStale = cached ? Date.now() - cached.updatedAt > cacheTTL : true;
  
  const [data, setData] = useState<T | null>(cached?.data ?? null);
  // loading = true тільки якщо немає кешу або треба показати skeleton на застарілому кеші
  const [loading, setLoading] = useState(!cached || (isStale && showSkeletonOnStale));
  const [error, setError] = useState<Error | null>(null);
  const [isInitialLoad, setIsInitialLoad] = useState(!cached);

  const isStaleRef = useRef(isStale);
  const loadPromiseRef = useRef<Promise<T> | null>(null);
  const loadFnRef = useRef(loadFn);
  const activeCacheKeyRef = useRef(cacheKey);

  // Оновлюємо ref при зміні функції
  useEffect(() => {
    loadFnRef.current = loadFn;
  }, [loadFn]);

  useEffect(() => {
    activeCacheKeyRef.current = cacheKey;
  }, [cacheKey]);

  // Оновлюємо isStale ref
  useEffect(() => {
    isStaleRef.current = isStale;
  }, [isStale]);

  // Skeleton логіка: показуємо якщо:
  // 1. Немає кешу (перше завантаження) - завжди показуємо skeleton
  // 2. Кеш застарів і showSkeletonOnStale = true - показуємо skeleton
  // НЕ показуємо skeleton якщо є свіжий кеш
  const shouldShowSkeleton = (!cached && loading) || (isStale && showSkeletonOnStale && loading);
  const showSkeleton = useMinimumLoading(shouldShowSkeleton);

  // Функція завантаження даних
  const loadData = async (isBackground = false) => {
    // Якщо вже завантажуємо, не запускаємо повторно
    if (loadPromiseRef.current) {
      return loadPromiseRef.current;
    }

    const requestCacheKey = cacheKey;

    if (!isBackground) {
      setLoading(true);
      setError(null);
    }

    const promise = loadFnRef.current()
      .then((newData) => {
        if (activeCacheKeyRef.current !== requestCacheKey) {
          return newData;
        }
        setData(newData);
        setError(null);
        
        // Зберігаємо в кеш
        queryClient.setQueryData<PageCacheEntry<T>>(fullCacheKey, {
          data: newData,
          updatedAt: Date.now(),
        });
        
        return newData;
      })
      .catch((err) => {
        const error = err instanceof Error ? err : new Error(String(err));
        if (activeCacheKeyRef.current === requestCacheKey) {
          setError(error);
        }
        console.error(`[usePageData] Error loading data for ${cacheKey}:`, error);
        throw error;
      })
      .finally(() => {
        if (!isBackground && activeCacheKeyRef.current === requestCacheKey) {
          setLoading(false);
        }
        if (loadPromiseRef.current === promise) {
          loadPromiseRef.current = null;
        }
        if (activeCacheKeyRef.current === requestCacheKey) {
          setIsInitialLoad(false);
        }
      });

    loadPromiseRef.current = promise;
    return promise;
  };

  // Ефекти нижче викликають завжди свіжу loadData, але не перезапускаються
  // від того, що вона перестворюється на кожному рендері.
  const loadDataFromEffect = useEffectEvent((background: boolean) => loadData(background));

  useEffect(() => {
    loadPromiseRef.current = null;
    setData(cached?.data ?? null);
    setError(null);
    setLoading(!cached || (isStale && showSkeletonOnStale));
    setIsInitialLoad(!cached);

    if (!cached) {
      // Немає кешу - завантажуємо з skeleton
      loadDataFromEffect(false);
    } else if (isStale) {
      // Кеш застарів
      if (showSkeletonOnStale) {
        // Показуємо skeleton і завантажуємо
        loadDataFromEffect(false);
      } else if (backgroundRefetch && (typeof document === "undefined" || document.visibilityState !== "hidden")) {
        // Показуємо кеш, оновлюємо в фоні
        loadDataFromEffect(true);
      }
    }
  }, [cacheKey, cached, isStale, showSkeletonOnStale, backgroundRefetch]);

  // Background refetch
  useEffect(() => {
    if (!backgroundRefetch || !refetchInterval) return;
    if (!cached) return; // Не запускаємо якщо немає кешу

    const interval = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      // Оновлюємо тільки якщо кеш застарів
      if (isStaleRef.current) {
        loadDataFromEffect(true);
      }
    }, refetchInterval);

    return () => clearInterval(interval);
  }, [backgroundRefetch, refetchInterval, cached, cacheKey]);

  /**
   * Повернення до вкладки.
   *
   * Свіжість рахуємо В МОМЕНТ ПОДІЇ, читаючи кеш напряму, а не з `isStaleRef`:
   * поки вкладка була у фоні, компонент не перемальовувався, тож збережений
   * прапорець показував би вік, заміряний до того, як людина пішла.
   */
  useEffect(() => {
    if (!refetchOnFocus || typeof document === "undefined") return;

    const refreshIfStale = () => {
      if (document.visibilityState === "hidden") return;
      const entry = queryClient.getQueryData<PageCacheEntry<T>>(["page-cache", activeCacheKeyRef.current]);
      if (entry && Date.now() - entry.updatedAt <= cacheTTL) return;
      void loadDataFromEffect(true);
    };

    document.addEventListener("visibilitychange", refreshIfStale);
    window.addEventListener("focus", refreshIfStale);
    return () => {
      document.removeEventListener("visibilitychange", refreshIfStale);
      window.removeEventListener("focus", refreshIfStale);
    };
  }, [refetchOnFocus, cacheTTL, cacheKey, queryClient]);

  /**
   * Ручне оновлення.
   *
   * `background: true` — перечитати БЕЗ каркаса: дані міняються під тим, що
   * вже на екрані. Це потрібно жесту «потягнути вниз» і будь-якому оновленню
   * на місці: без цього `refetch()` піднімає `loading`, і сторінка на мить
   * підміняється каркасом — тобто зникає рівно те, що людина щойно тягнула.
   */
  const refetch = async (options?: { background?: boolean }) => {
    return loadData(options?.background ?? false);
  };

  // Функція для очищення кешу
  const clearCache = () => {
    queryClient.removeQueries({ queryKey: fullCacheKey });
    setData(null);
  };

  return {
    /** Дані з кешу або завантажені */
    data,
    /** Чи зараз відбувається завантаження */
    loading,
    /** Чи потрібно показувати skeleton (з урахуванням мінімального часу) */
    showSkeleton,
    /** Помилка завантаження */
    error,
    /** Чи є кешовані дані */
    hasCache: Boolean(cached),
    /** Чи кеш застарів */
    isStale,
    /** Коли дані востаннє приїхали. Для підпису «оновлено N хв тому». */
    updatedAt: cached?.updatedAt ?? null,
    /** Чи це перше завантаження (немає кешу) */
    isInitialLoad,
    /** Ручне оновлення даних */
    refetch,
    /** Очищення кешу */
    clearCache,
  };
}
