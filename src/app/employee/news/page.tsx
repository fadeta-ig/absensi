"use client";

import { useEffect, useState, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CalendarDays, Lock, Newspaper, Paperclip, Pin } from "lucide-react";
import { formatDisplayDate } from "@/lib/utils";
import { formatAgendaDateRange } from "@/lib/calendar/monthGrid";
import { getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import NewsDetailSheet, { getNewsCategoryMeta } from "@/components/news/NewsDetailSheet";
import DataTablePagination from "@/components/ui/DataTablePagination";
import EmptyState from "@/components/ui/EmptyState";
import ListSkeleton from "@/components/ui/ListSkeleton";
import PageHeader from "@/components/ui/PageHeader";
import StateCard from "@/components/ui/StateCard";
import StatusBadge from "@/components/ui/StatusBadge";
import type { NewsItem } from "@/types";

const NEWS_FILTER_KEY = "employee-news-filter";
const NEWS_FILTERS = ["all", "announcement", "event", "policy", "general"];

function readNewsFilter(): string {
    try {
        const v = window.sessionStorage.getItem(NEWS_FILTER_KEY);
        if (v && NEWS_FILTERS.includes(v)) return v;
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
    const [pageSize, setPageSize] = useState(5);

    useEffect(() => {
        const controller = new AbortController();
        const loadNews = async () => {
            setLoading(true);
            setLoadError("");
            try {
                const res = await fetch("/api/news", { signal: controller.signal });
                if (!res.ok) {
                    throw new Error(await getResponseErrorMessage(res, "Gagal memuat berita."));
                }

                const data = (await res.json()) as NewsItem[];
                if (controller.signal.aborted) return;

                setNews(Array.isArray(data) ? data : []);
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

    const filtered = filter === "all" ? news : news.filter((n) => n.category === filter);
    const paginatedNews = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);
    const totalPages = Math.ceil(filtered.length / pageSize) || 1;

    const filters = [
        { key: "all", label: "Semua" },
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
            <div className="flex gap-2 flex-wrap">
                {filters.map((f) => (
                    <button
                        key={f.key}
                        type="button"
                        onClick={() => {
                            setFilter(f.key);
                            setCurrentPage(1);
                        }}
                        aria-pressed={filter === f.key}
                        className={`px-3.5 py-1.5 rounded-full border text-xs font-medium transition-colors active:scale-[0.99] ${
                            filter === f.key
                                ? "border-[var(--primary)] bg-[color-mix(in_srgb,var(--primary)_10%,transparent)] text-[var(--primary)]"
                                : "border-[var(--border)] bg-[var(--card)] text-[var(--text-secondary)] hover:border-[color-mix(in_srgb,var(--primary)_40%,transparent)] hover:bg-[var(--secondary)]"
                        }`}
                    >
                        {f.label}
                    </button>
                ))}
            </div>

            {/* News List */}
            {loading ? (
                <ListSkeleton label="Memuat berita" />
            ) : loadError ? (
                <StateCard variant="error" title="Berita gagal dimuat" description={loadError} />
            ) : filtered.length === 0 ? (
                <EmptyState icon={Newspaper} title="Tidak ada berita" />
            ) : (
                <div className="space-y-3">
                    {paginatedNews.map((item) => {
                        const info = getNewsCategoryMeta(item.category);
                        const CatIcon = info.icon;
                        return (
                            <button
                                key={item.id}
                                type="button"
                                className="emp-surface emp-surface-hover p-4 w-full text-left active:scale-[0.99] transition-colors"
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
                                            {item.isPinned && (
                                                <Pin className="w-3 h-3 text-[var(--primary)] shrink-0" />
                                            )}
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
                                            <span>{formatDisplayDate(item.createdAt)}</span>
                                        </div>
                                    </div>
                                </div>
                            </button>
                        );
                    })}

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
