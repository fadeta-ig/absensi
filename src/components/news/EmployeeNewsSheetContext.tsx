"use client";

import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useRef,
    useState,
    type ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import NewsDetailSheet from "@/components/news/NewsDetailSheet";
import { subscribeAuthChanged } from "@/lib/authEvents";
import { getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import type { NewsItem } from "@/types";

interface CachedNewsDetail {
    item: NewsItem;
    fetchedAt: number;
}

const NEWS_DETAIL_CACHE_TTL_MS = 60_000;
const newsDetailCache = new Map<string, CachedNewsDetail>();

export function clearNewsDetailCache(): void {
    newsDetailCache.clear();
}

let authNewsListenerBound = false;
function ensureNewsCacheAuthIsolation(): void {
    if (authNewsListenerBound || typeof window === "undefined") return;
    authNewsListenerBound = true;
    subscribeAuthChanged(() => {
        newsDetailCache.clear();
    });
}

function getCachedNewsDetail(cacheKey: string): NewsItem | null {
    const entry = newsDetailCache.get(cacheKey);
    if (!entry) return null;
    if (Date.now() - entry.fetchedAt > NEWS_DETAIL_CACHE_TTL_MS) {
        newsDetailCache.delete(cacheKey);
        return null;
    }
    return entry.item;
}

export interface OpenNewsPreviewOptions {
    title?: string;
}

export interface EmployeeNewsSheetContextValue {
    /** Buka sheet secara instan (0ms, tanpa fetch) bila objek `NewsItem` lengkap sudah tersedia. */
    openNewsItem: (item: NewsItem) => void;
    /** Buka sheet langsung dengan judul pratinjau + skeleton sambil memuat `GET /api/news/[id]`. */
    openNewsById: (newsId: string, options?: OpenNewsPreviewOptions) => void;
    closeNews: () => void;
}

const EmployeeNewsSheetContext = createContext<EmployeeNewsSheetContextValue | null>(null);

export function useOptionalEmployeeNewsSheet(): EmployeeNewsSheetContextValue | null {
    return useContext(EmployeeNewsSheetContext);
}

export function useEmployeeNewsSheet(): EmployeeNewsSheetContextValue {
    const ctx = useContext(EmployeeNewsSheetContext);
    if (!ctx) {
        throw new Error("useEmployeeNewsSheet must be used within EmployeeNewsSheetProvider");
    }
    return ctx;
}

interface SheetState {
    isOpen: boolean;
    newsId: string | null;
    item: NewsItem | null;
    previewTitle: string;
    loading: boolean;
    error: string;
}

const CLOSED_STATE: SheetState = {
    isOpen: false,
    newsId: null,
    item: null,
    previewTitle: "",
    loading: false,
    error: "",
};

export interface EmployeeNewsSheetProviderProps {
    viewerKey?: string | null;
    children: ReactNode;
}

/**
 * Provider tunggal di `EmployeeLayout` agar seluruh pintu masuk WITS News
 * (Kalender, Lonceng Notifikasi, Kartu Informasi Beranda, dsb.) dapat langsung
 * membuka `NewsDetailSheet` di tempat tanpa memindahkan user keluar dari halaman aktif.
 */
export function EmployeeNewsSheetProvider({
    viewerKey,
    children,
}: EmployeeNewsSheetProviderProps) {
    const pathname = usePathname();
    const normalizedViewer = viewerKey?.trim() || "session";
    const [sheetState, setSheetState] = useState<SheetState>(CLOSED_STATE);
    const abortRef = useRef<AbortController | null>(null);

    useEffect(() => {
        ensureNewsCacheAuthIsolation();
        return () => {
            abortRef.current?.abort();
            abortRef.current = null;
        };
    }, []);

    const abortInFlight = useCallback(() => {
        abortRef.current?.abort();
        abortRef.current = null;
    }, []);

    const openNewsItem = useCallback(
        (item: NewsItem) => {
            abortInFlight();
            const cacheKey = `${normalizedViewer}:${item.id}`;
            newsDetailCache.set(cacheKey, { item, fetchedAt: Date.now() });
            setSheetState({
                isOpen: true,
                newsId: item.id,
                item,
                previewTitle: item.title,
                loading: false,
                error: "",
            });
        },
        [abortInFlight, normalizedViewer],
    );

    const fetchNewsById = useCallback(
        async (newsId: string, previewTitle: string, bypassCache: boolean) => {
            const trimmedId = newsId.trim();
            if (!trimmedId) return;

            abortInFlight();
            const cacheKey = `${normalizedViewer}:${trimmedId}`;

            if (!bypassCache) {
                const cached = getCachedNewsDetail(cacheKey);
                if (cached) {
                    setSheetState({
                        isOpen: true,
                        newsId: trimmedId,
                        item: cached,
                        previewTitle: cached.title,
                        loading: false,
                        error: "",
                    });
                    return;
                }
            } else {
                newsDetailCache.delete(cacheKey);
            }

            const controller = new AbortController();
            abortRef.current = controller;

            setSheetState({
                isOpen: true,
                newsId: trimmedId,
                item: null,
                previewTitle: previewTitle || "WITS News",
                loading: true,
                error: "",
            });

            try {
                const res = await fetch(`/api/news/${encodeURIComponent(trimmedId)}`, {
                    cache: "no-store",
                    signal: controller.signal,
                });
                if (!res.ok) {
                    throw new Error(
                        await getResponseErrorMessage(
                            res,
                            "Berita tidak ditemukan atau belum dapat dimuat.",
                        ),
                    );
                }

                const item = (await res.json()) as NewsItem;
                if (controller.signal.aborted) return;

                newsDetailCache.set(cacheKey, { item, fetchedAt: Date.now() });
                setSheetState({
                    isOpen: true,
                    newsId: trimmedId,
                    item,
                    previewTitle: item.title,
                    loading: false,
                    error: "",
                });
            } catch (err) {
                if (controller.signal.aborted) return;
                reportClientError(
                    "EmployeeNewsSheetProvider",
                    "Gagal memuat detail berita",
                    err,
                    { newsId: trimmedId },
                );
                setSheetState({
                    isOpen: true,
                    newsId: trimmedId,
                    item: null,
                    previewTitle: previewTitle || "WITS News",
                    loading: false,
                    error:
                        err instanceof Error
                            ? err.message
                            : "Berita tidak ditemukan atau belum dapat dimuat.",
                });
            }
        },
        [abortInFlight, normalizedViewer],
    );

    const openNewsById = useCallback(
        (newsId: string, options?: OpenNewsPreviewOptions) => {
            void fetchNewsById(newsId, options?.title ?? "", false);
        },
        [fetchNewsById],
    );

    const closeNews = useCallback(() => {
        abortInFlight();
        setSheetState(CLOSED_STATE);
    }, [abortInFlight]);

    const handleRetry = useCallback(() => {
        if (!sheetState.newsId) return;
        void fetchNewsById(sheetState.newsId, sheetState.previewTitle, true);
    }, [fetchNewsById, sheetState.newsId, sheetState.previewTitle]);

    const value = useMemo<EmployeeNewsSheetContextValue>(
        () => ({ openNewsItem, openNewsById, closeNews }),
        [openNewsItem, openNewsById, closeNews],
    );

    const isOnNewsArchivePage = Boolean(pathname?.startsWith("/employee/news"));

    return (
        <EmployeeNewsSheetContext.Provider value={value}>
            {children}
            <NewsDetailSheet
                isOpen={sheetState.isOpen}
                onClose={closeNews}
                item={sheetState.item}
                previewTitle={sheetState.previewTitle}
                loading={sheetState.loading}
                error={sheetState.error}
                onRetry={sheetState.newsId ? handleRetry : undefined}
                showArchiveLink={!isOnNewsArchivePage}
            />
        </EmployeeNewsSheetContext.Provider>
    );
}
