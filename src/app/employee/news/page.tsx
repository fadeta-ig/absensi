"use client";

import { useEffect, useMemo, useState, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CalendarDays, Clock, Lock, Newspaper, Paperclip, Pin } from "lucide-react";
import { formatDisplayDateTime } from "@/lib/utils";
import { formatAgendaDateRange } from "@/lib/calendar/monthGrid";
import { getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import { partitionPinnedNews, sortNewsItems } from "@/lib/newsSort";
import NewsDetailSheet, { getNewsCategoryMeta, PinnedNewsBadge } from "@/components/news/NewsDetailSheet";
import DataTablePagination from "@/components/ui/DataTablePagination";
import EmptyState from "@/components/ui/EmptyState";
import ListSkeleton from "@/components/ui/ListSkeleton";
import PageHeader from "@/components/ui/PageHeader";
import StateCard from "@/components/ui/StateCard";
import StatusBadge from "@/components/ui/StatusBadge";
import type { NewsItem } from "@/types";

const NEWS_FILTER_KEY = "employee-news-filter";
const NEWS_FILTERS = ["all", "private", "announcement", "event", "policy", "general"] as const;
type NewsFilterKey = (typeof NEWS_FILTERS)[number];

function readNewsFilter(): NewsFilterKey {
    try {
        const v = window.sessionStorage.getItem(NEWS_FILTER_KEY);
        if (v && (NEWS_FILTERS as readonly string[]).includes(v)) return v as NewsFilterKey;
    } catch {
        // abaikan (mode privat)
    }
    return "all";
}

function PrivateNewsBadge() {
    return (
        <StatusBadge tone="warning" icon={Lock}>
            Khusus Anda
        </StatusBadge>
    );
}

function NewsPageContent() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const queryId = searchParams.get("id");

    const [news, setNews] = useState<NewsItem[]>([]);
    const [manualSelected, setManualSelected] = useState<NewsItem | null>(null);
    const [dismissedQueryId, setDismissedQueryId] = useState<string | null>(null);
    const [filter, setFilter] = useState(() => readNewsFilter());

    useEffect(() => {
        try {
            window.sessionStorage.setItem(NEWS_FILTER_KEY, filter);
        } catch {
            // abaikan (mode privat)
        }
    }, [filter]);

    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState("");
    const [currentPage, setCurrentPage] = useState(1);
    const [pageSize, setPageSize] = useState(10);

    useEffect(() => {
        const controller = new AbortController();
        const loadNews = async () => {
            setLoading(true);
            setLoadError("");
            try {
                const res = await fetch("/api/news", {
                    cache: "no-store",
                    signal: controller.signal,
                });
                if (!res.ok) {
                    throw new Error(await getResponseErrorMessage(res, "Gagal memuat berita."));
                }

                const data = (await res.json()) as NewsItem[];
                if (controller.signal.aborted) return;

                setNews(Array.isArray(data) ? sortNewsItems(data) : []);
            } catch (err) {
                if (controller.signal.aborted) return;
                reportClientError("EmployeeNewsPage", "Gagal memuat berita employee", err);
                setNews([]);
                setLoadError(err instanceof Error ? err.message : "Gagal memuat berita.");
            } finally {
                if (!controller.signal.aborted) {
                    setLoading(false);
                }
            }
        };

        void loadNews();
        return () => controller.abort();
    }, []);

    // Derivasi murni: tangani deep-link ?id=... baik saat buka halaman baru maupun navigasi SPA.
    const querySelected =
        queryId && queryId !== dismissedQueryId
            ? (news.find((item) => item.id === queryId) ?? null)
            : null;
    const selected = manualSelected ?? querySelected;

    const handleCloseModal = () => {
        setManualSelected(null);
        if (queryId) {
            setDismissedQueryId(queryId);
            router.replace("/employee/news", { scroll: false });
        }
    };

    const privateCount = useMemo(
        () => news.filter((n) => n.audience === "SELECTED").length,
        [news],
    );

    const filtered = useMemo(() => {
        if (filter === "all") return news;
        if (filter === "private") return news.filter((n) => n.audience === "SELECTED");
        return news.filter((n) => n.category === filter);
    }, [news, filter]);

    const paginatedNews = useMemo(
        () => filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize),
        [filtered, currentPage, pageSize],
    );
    const { pinned: pinnedPageItems, regular: regularPageItems } = useMemo(
        () => partitionPinnedNews(paginatedNews),
        [paginatedNews],
    );
    const totalPages = Math.ceil(filtered.length / pageSize) || 1;

    const renderNewsCard = (item: NewsItem) => {
        const info = getNewsCategoryMeta(item.category);
        const CatIcon = info.icon;
        return (
            <button
                key={item.id}
                type="button"
                className={`emp-surface emp-surface-hover p-4 w-full text-left active:scale-[0.99] transition-colors ${
                    item.isPinned
                        ? "border-[color-mix(in_srgb,var(--primary)_35%,transparent)]"
                        : ""
                }`}
                onClick={() => setManualSelected(item)}
            >
                <div className="flex gap-3">
                    <div
                        className={`w-10 h-10 rounded-xl ${info.bg} flex items-center justify-center shrink-0`}
                    >
                        <CatIcon className={`w-5 h-5 ${info.color}`} />
                    </div>
                    <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-1 flex-wrap">
                            {item.isPinned && <PinnedNewsBadge />}
                            <StatusBadge tone="neutral">{info.label}</StatusBadge>
                            {item.audience === "SELECTED" && <PrivateNewsBadge />}
                            {item.mediaUrl && (
                                <StatusBadge tone="info" icon={Paperclip}>
                                    Lampiran
                                </StatusBadge>
                            )}
                            {item.eventStartDate && (
                                <StatusBadge tone="progress" icon={CalendarDays}>
                                    Agenda:{" "}
                                    {formatAgendaDateRange(
                                        item.eventStartDate,
                                        item.eventEndDate,
                                    )}
                                </StatusBadge>
                            )}
                        </div>
                        <h3 className="text-sm font-semibold text-[var(--text-primary)] mb-1">
                            {item.title}
                        </h3>
                        <p className="text-xs text-[var(--text-secondary)] line-clamp-2">
                            {item.content}
                        </p>
                        <div className="flex items-center gap-2 mt-2 text-[10px] text-[var(--text-muted)]">
                            <span>Oleh {item.author}</span>
                            <span>·</span>
                            <span>{formatDisplayDateTime(item.createdAt)}</span>
                        </div>
                    </div>
                </div>
            </button>
        );
    };

    const filters: Array<{ key: NewsFilterKey; label: string; isPrivate?: boolean }> = [
        { key: "all", label: "Semua" },
        { key: "private", label: "Khusus Anda", isPrivate: true },
        { key: "announcement", label: "Pengumuman" },
        { key: "event", label: "Acara" },
        { key: "policy", label: "Kebijakan" },
        { key: "general", label: "Umum" },
    ];

    return (
        <div className="space-y-5 animate-[fadeIn_0.5s_ease]">
            <PageHeader
                title="WITS News"
                subtitle="Informasi dan pengumuman perusahaan"
                icon={Newspaper}
            />

            {/* Filters */}
            <div className="flex gap-2 flex-wrap" role="group" aria-label="Filter kategori dan audiens berita">
                {filters.map((f) => {
                    const isActive = filter === f.key;
                    return (
                        <button
                            key={f.key}
                            type="button"
                            onClick={() => {
                                setFilter(f.key);
                                setCurrentPage(1);
                            }}
                            aria-pressed={isActive}
                            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border text-xs font-medium transition-colors active:scale-[0.99] ${
                                isActive
                                    ? f.isPrivate
                                        ? "border-[var(--warning-border)] bg-[var(--warning-bg)] text-[var(--warning)] font-semibold"
                                        : "border-[var(--primary)] bg-[color-mix(in_srgb,var(--primary)_10%,transparent)] text-[var(--primary)] font-semibold"
                                    : "border-[var(--border)] bg-[var(--card)] text-[var(--text-secondary)] hover:border-[color-mix(in_srgb,var(--primary)_40%,transparent)] hover:bg-[var(--secondary)]"
                            }`}
                        >
                            {f.isPrivate && <Lock className="w-3 h-3 shrink-0" aria-hidden="true" />}
                            <span>{f.label}</span>
                            {f.isPrivate && privateCount > 0 && (
                                <span
                                    className={`inline-flex items-center justify-center rounded-full px-1.5 py-px text-[10px] font-bold leading-none ${
                                        isActive
                                            ? "bg-[color-mix(in_srgb,var(--warning)_18%,transparent)] text-[var(--warning)]"
                                            : "bg-[var(--warning-bg)] text-[var(--warning)] border border-[var(--warning-border)]"
                                    }`}
                                >
                                    {privateCount}
                                </span>
                            )}
                        </button>
                    );
                })}
            </div>

            {/* News List */}
            {loading ? (
                <ListSkeleton label="Memuat berita" />
            ) : loadError ? (
                <StateCard variant="error" title="Berita gagal dimuat" description={loadError} />
            ) : filtered.length === 0 ? (
                filter === "private" ? (
                    <EmptyState
                        icon={Lock}
                        title="Belum ada berita khusus untuk Anda"
                        description="Berita yang ditujukan khusus untuk Anda oleh HR akan tampil di sini."
                        action={
                            news.length > 0 ? (
                                <button
                                    type="button"
                                    onClick={() => {
                                        setFilter("all");
                                        setCurrentPage(1);
                                    }}
                                    className="btn btn-secondary btn-sm"
                                >
                                    Lihat semua berita
                                </button>
                            ) : undefined
                        }
                    />
                ) : filter !== "all" && news.length > 0 ? (
                    <EmptyState
                        icon={Newspaper}
                        title="Tidak ada berita di kategori ini"
                        action={
                            <button
                                type="button"
                                onClick={() => {
                                    setFilter("all");
                                    setCurrentPage(1);
                                }}
                                className="btn btn-secondary btn-sm"
                            >
                                Lihat semua berita
                            </button>
                        }
                    />
                ) : (
                    <EmptyState icon={Newspaper} title="Tidak ada berita" />
                )
            ) : (
                <div className="space-y-4">
                    {pinnedPageItems.length > 0 && (
                        <section className="space-y-2.5" aria-label="Berita disematkan oleh HR">
                            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--primary)]">
                                <Pin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                <span>Disematkan oleh HR</span>
                            </div>
                            <div className="space-y-3">
                                {pinnedPageItems.map(renderNewsCard)}
                            </div>
                        </section>
                    )}

                    {regularPageItems.length > 0 && (
                        <section className="space-y-2.5" aria-label="Berita terbaru">
                            {pinnedPageItems.length > 0 && (
                                <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] pt-1">
                                    <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                    <span>Berita Terbaru</span>
                                </div>
                            )}
                            <div className="space-y-3">
                                {regularPageItems.map(renderNewsCard)}
                            </div>
                        </section>
                    )}

                    <DataTablePagination
                        currentPage={currentPage}
                        totalPages={totalPages}
                        totalItems={filtered.length}
                        pageSize={pageSize}
                        onPageChange={setCurrentPage}
                        onPageSizeChange={(s) => {
                            setPageSize(s);
                            setCurrentPage(1);
                        }}
                        pageSizeOptions={[5, 10, 20]}
                        itemLabel="berita"
                    />
                </div>
            )}

            {/* Detail Berita via komponen bersama NewsDetailSheet */}
            <NewsDetailSheet
                isOpen={Boolean(selected)}
                onClose={handleCloseModal}
                item={selected}
            />
        </div>
    );
}

export default function EmployeeNewsPage() {
    return (
        <Suspense fallback={<ListSkeleton label="Memuat berita" />}>
            <NewsPageContent />
        </Suspense>
    );
}
