"use client";

import { useEffect, useState, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
    CalendarDays, Newspaper, Pin, X, Megaphone, PartyPopper, BookOpen, Globe,
    Download, FileText, Paperclip, Maximize2, ExternalLink, Eye, Lock
} from "lucide-react";
import { formatDisplayDate } from "@/lib/utils";
import { formatAgendaDateRange } from "@/lib/calendar/monthGrid";
import { getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import AccessibleModal from "@/components/ui/AccessibleModal";
import DataTablePagination from "@/components/ui/DataTablePagination";
import EmptyState from "@/components/ui/EmptyState";
import ListSkeleton from "@/components/ui/ListSkeleton";
import PageHeader from "@/components/ui/PageHeader";
import ResponsiveSheet from "@/components/ui/ResponsiveSheet";
import StateCard from "@/components/ui/StateCard";
import StatusBadge from "@/components/ui/StatusBadge";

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

interface NewsItem {
    id: string;
    title: string;
    content: string;
    category: string;
    author: string;
    createdAt: string;
    isPinned: boolean;
    mediaUrl?: string | null;
    mediaName?: string | null;
    audience?: "ALL" | "SELECTED";
    eventStartDate?: string | null;
    eventEndDate?: string | null;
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
    const [previewPdf, setPreviewPdf] = useState<{ url: string; name: string } | null>(null);
    const [previewImage, setPreviewImage] = useState<string | null>(null);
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

                const data = await res.json() as NewsItem[];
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

    const hasNestedLightbox = Boolean(previewPdf || previewImage);

    const handleCloseModal = () => {
        if (hasNestedLightbox) return;
        setManualSelected(null);
        if (queryId) {
            setDismissedQueryId(queryId);
            router.replace("/employee/news", { scroll: false });
        }
    };

    const filtered = filter === "all" ? news : news.filter((n) => n.category === filter);
    const paginatedNews = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);
    const totalPages = Math.ceil(filtered.length / pageSize) || 1;

    const getCategoryInfo = (cat: string) => {
        switch (cat) {
            case "announcement": return { label: "Pengumuman", icon: Megaphone, color: "text-[var(--primary)]", bg: "bg-[color-mix(in_srgb,var(--primary)_10%,transparent)]" };
            case "event": return { label: "Acara", icon: PartyPopper, color: "text-blue-600 dark:text-blue-400", bg: "bg-blue-500/10" };
            case "policy": return { label: "Kebijakan", icon: BookOpen, color: "text-orange-600 dark:text-orange-400", bg: "bg-orange-500/10" };
            default: return { label: "Umum", icon: Globe, color: "text-[var(--text-secondary)]", bg: "bg-[var(--secondary)]" };
        }
    };

    const filters = [
        { key: "all", label: "Semua" },
        { key: "announcement", label: "Pengumuman" },
        { key: "event", label: "Acara" },
        { key: "policy", label: "Kebijakan" },
        { key: "general", label: "Umum" },
    ];

    const isImage = (url: string) => /\.(jpg|jpeg|png|gif|webp|svg)($|\?)/i.test(url);
    const isPdf = (url: string, name?: string | null) =>
        /\.pdf($|\?)/i.test(url) || (Boolean(name) && /\.pdf$/i.test(name!));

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
                        onClick={() => { setFilter(f.key); setCurrentPage(1); }}
                        aria-pressed={filter === f.key}
                        className={`px-3.5 py-1.5 rounded-full border text-xs font-medium transition-colors active:scale-[0.99] ${filter === f.key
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
                        const info = getCategoryInfo(item.category);
                        const CatIcon = info.icon;
                        return (
                            <button key={item.id} type="button" className="emp-surface emp-surface-hover p-4 w-full text-left active:scale-[0.99] transition-colors" onClick={() => setManualSelected(item)}>
                                <div className="flex gap-3">
                                    <div className={`w-10 h-10 rounded-xl ${info.bg} flex items-center justify-center shrink-0`}>
                                        <CatIcon className={`w-5 h-5 ${info.color}`} />
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <div className="flex items-center gap-2 mb-1 flex-wrap">
                                            {item.isPinned && <Pin className="w-3 h-3 text-[var(--primary)] shrink-0" />}
                                            <StatusBadge tone="neutral">{info.label}</StatusBadge>
                                            {item.audience === "SELECTED" && <PrivateNewsBadge />}
                                            {item.mediaUrl && (
                                                <StatusBadge tone="info" icon={Paperclip}>
                                                    Lampiran
                                                </StatusBadge>
                                            )}
                                            {item.eventStartDate && (
                                                <StatusBadge tone="progress" icon={CalendarDays}>
                                                    Agenda: {formatAgendaDateRange(item.eventStartDate, item.eventEndDate)}
                                                </StatusBadge>
                                            )}
                                        </div>
                                        <h3 className="text-sm font-semibold text-[var(--text-primary)] mb-1">{item.title}</h3>
                                        <p className="text-xs text-[var(--text-secondary)] line-clamp-2">{item.content}</p>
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
                        onPageSizeChange={(s) => { setPageSize(s); setCurrentPage(1); }}
                        pageSizeOptions={[5, 10, 20]}
                        itemLabel="berita"
                    />
                </div>
            )}

            {/* Detail Berita (ResponsiveSheet: Bottom Sheet mobile / Centered Modal desktop) */}
            <ResponsiveSheet
                isOpen={Boolean(selected)}
                onClose={handleCloseModal}
                title={selected?.title}
                description={
                    selected
                        ? `Oleh ${selected.author} · ${new Date(selected.createdAt).toLocaleDateString("id-ID", {
                              timeZone: "Asia/Jakarta",
                              day: "numeric",
                              month: "long",
                              year: "numeric",
                          })}`
                        : undefined
                }
                size={
                    selected?.mediaUrl && (isPdf(selected.mediaUrl, selected.mediaName) || isImage(selected.mediaUrl))
                        ? "2xl"
                        : "xl"
                }
                className={
                    selected?.mediaUrl && isPdf(selected.mediaUrl, selected.mediaName)
                        ? "lg:!max-w-3xl"
                        : ""
                }
                closeLabel="Tutup detail berita"
                disableClose={hasNestedLightbox}
                bodyClassName="space-y-4"
            >
                {selected && (
                    <>
                        <div className="flex items-center gap-2 flex-wrap">
                            {selected.isPinned && <Pin className="w-3.5 h-3.5 text-[var(--primary)] shrink-0" />}
                            <StatusBadge tone="neutral">{getCategoryInfo(selected.category).label}</StatusBadge>
                            {selected.audience === "SELECTED" && <PrivateNewsBadge />}
                            {selected.eventStartDate && (
                                <StatusBadge tone="progress" icon={CalendarDays}>
                                    Agenda: {formatAgendaDateRange(selected.eventStartDate, selected.eventEndDate)}
                                </StatusBadge>
                            )}
                        </div>

                        <p className="text-sm text-[var(--text-secondary)] leading-relaxed whitespace-pre-wrap">
                            {selected.content}
                        </p>

                        {/* Media Preview & Download Section */}
                        {selected.mediaUrl && (
                            <div className="pt-4 border-t border-[var(--border)] space-y-3">
                                <div className="flex items-center justify-between flex-wrap gap-2">
                                    <span className="emp-eyebrow flex items-center gap-1.5">
                                        <Paperclip className="w-3.5 h-3.5 text-[var(--primary)]" />
                                        Lampiran Dokumen & Media
                                    </span>
                                    <span className="text-xs text-[var(--text-muted)] font-mono truncate max-w-xs">
                                        {selected.mediaName || "Berkas Terlampir"}
                                    </span>
                                </div>

                                {/* Gambar */}
                                {isImage(selected.mediaUrl) && (
                                    <div className="space-y-3">
                                        <div className="relative group rounded-xl overflow-hidden border border-[var(--border)] bg-[var(--secondary)] max-h-80 flex items-center justify-center">
                                            {/* eslint-disable-next-line @next/next/no-img-element */}
                                            <img
                                                src={selected.mediaUrl}
                                                alt={selected.mediaName || "Lampiran Berita"}
                                                className="w-full max-h-80 object-contain rounded-xl"
                                            />
                                            <button
                                                type="button"
                                                onClick={() => setPreviewImage(selected.mediaUrl!)}
                                                className="absolute inset-0 bg-black/0 hover:bg-black/35 focus-visible:bg-black/35 transition-colors flex items-end justify-end p-2.5"
                                                aria-label="Perbesar Gambar"
                                            >
                                                <span className="inline-flex items-center gap-1.5 rounded-full bg-black/65 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur-sm">
                                                    <Eye className="w-3.5 h-3.5" />
                                                    Perbesar
                                                </span>
                                            </button>
                                        </div>
                                        <div className="flex items-center gap-2 flex-wrap">
                                            <a
                                                href={selected.mediaUrl}
                                                download={selected.mediaName || "gambar"}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="btn btn-primary btn-sm flex items-center gap-1.5"
                                                onClick={(e) => e.stopPropagation()}
                                            >
                                                <Download className="w-3.5 h-3.5" /> Unduh Gambar
                                            </a>
                                            <a
                                                href={selected.mediaUrl}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="btn btn-secondary btn-sm flex items-center gap-1.5 border border-[var(--border)]"
                                                onClick={(e) => e.stopPropagation()}
                                            >
                                                <ExternalLink className="w-3.5 h-3.5" /> Buka Tab Baru
                                            </a>
                                        </div>
                                    </div>
                                )}

                                {/* Dokumen PDF */}
                                {isPdf(selected.mediaUrl, selected.mediaName) && (
                                    <div className="space-y-3">
                                        {/* Document Action & Info Card */}
                                        <div className="p-3.5 rounded-xl bg-[var(--secondary)] border border-[var(--border)] flex flex-wrap items-center justify-between gap-3">
                                            <div className="flex items-center gap-3 min-w-0">
                                                <div className="w-10 h-10 rounded-lg bg-[var(--destructive-bg)] text-[var(--destructive-text)] border border-[var(--destructive-border)] flex items-center justify-center shrink-0">
                                                    <FileText className="w-5 h-5" />
                                                </div>
                                                <div className="min-w-0">
                                                    <p className="text-xs font-bold text-[var(--text-primary)] truncate max-w-xs sm:max-w-md">
                                                        {selected.mediaName || "Dokumen Lampiran.pdf"}
                                                    </p>
                                                    <p className="text-[11px] text-[var(--text-muted)] flex items-center gap-1.5">
                                                        <span className="inline-block w-1.5 h-1.5 rounded-full bg-[var(--destructive)]" />
                                                        Dokumen PDF Resmi
                                                    </p>
                                                </div>
                                            </div>

                                            <div className="flex items-center gap-2 flex-wrap">
                                                <button
                                                    type="button"
                                                    onClick={() => setPreviewPdf({ url: selected.mediaUrl!, name: selected.mediaName || "Dokumen.pdf" })}
                                                    className="btn btn-secondary btn-sm flex items-center gap-1.5 border border-[var(--border)]"
                                                    title="Buka pratinjau mode layar penuh"
                                                >
                                                    <Maximize2 className="w-3.5 h-3.5 text-[var(--primary)]" />
                                                    Layar Penuh
                                                </button>
                                                <a
                                                    href={selected.mediaUrl}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="btn btn-secondary btn-sm flex items-center gap-1.5 border border-[var(--border)]"
                                                    title="Buka PDF di tab browser baru"
                                                    onClick={(e) => e.stopPropagation()}
                                                >
                                                    <ExternalLink className="w-3.5 h-3.5" />
                                                    Tab Baru
                                                </a>
                                                <a
                                                    href={selected.mediaUrl}
                                                    download={selected.mediaName || "dokumen.pdf"}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="btn btn-primary btn-sm flex items-center gap-1.5"
                                                    onClick={(e) => e.stopPropagation()}
                                                >
                                                    <Download className="w-3.5 h-3.5" />
                                                    Unduh PDF
                                                </a>
                                            </div>
                                        </div>

                                        {/* Inline Embedded PDF Viewer */}
                                        <div className="rounded-xl overflow-hidden border border-[var(--border)] bg-[var(--card)]">
                                            <iframe
                                                src={`${selected.mediaUrl}#toolbar=0&navpanes=0&view=FitH`}
                                                className="w-full h-80 sm:h-96 border-0 bg-[var(--card)]"
                                                title={selected.mediaName || "Pratinjau PDF"}
                                            />
                                        </div>
                                    </div>
                                )}

                                {/* Format Dokumen Lain (Word, Excel, dsb) */}
                                {!isImage(selected.mediaUrl) && !isPdf(selected.mediaUrl, selected.mediaName) && (
                                    <div className="p-4 rounded-xl bg-[var(--secondary)] border border-[var(--border)] flex items-center justify-between flex-wrap gap-3">
                                        <div className="flex items-center gap-2.5">
                                            <FileText className="w-5 h-5 text-[var(--primary)]" />
                                            <span className="text-xs font-semibold text-[var(--text-primary)]">
                                                {selected.mediaName || "Dokumen Lampiran"}
                                            </span>
                                        </div>
                                        <a
                                            href={selected.mediaUrl}
                                            download={selected.mediaName || "file"}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="btn btn-primary btn-sm flex items-center gap-1.5"
                                            onClick={(e) => e.stopPropagation()}
                                        >
                                            <Download className="w-3.5 h-3.5" />
                                            Unduh Dokumen
                                        </a>
                                    </div>
                                )}
                            </div>
                        )}
                    </>
                )}
            </ResponsiveSheet>

            {/* Fullscreen PDF Viewer Modal */}
            {previewPdf && (
                <AccessibleModal
                    ariaLabel={`Pratinjau PDF: ${previewPdf.name}`}
                    onClose={() => setPreviewPdf(null)}
                    overlayClassName="!p-2 sm:!p-6 z-[1100]"
                    className="!max-w-5xl !w-full !h-[92vh] flex flex-col !p-0 overflow-hidden border-2 border-[var(--border)]"
                >
                        {/* Viewer Top Bar */}
                        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[var(--border)] bg-[var(--card)]">
                            <div className="flex items-center gap-2.5 min-w-0">
                                <div className="w-8 h-8 rounded-lg bg-[var(--destructive-bg)] text-[var(--destructive-text)] flex items-center justify-center shrink-0">
                                    <FileText className="w-4 h-4" />
                                </div>
                                <div className="min-w-0">
                                    <h3 className="text-sm font-bold text-[var(--text-primary)] truncate max-w-xs sm:max-w-xl">
                                        {previewPdf.name}
                                    </h3>
                                    <p className="text-[10px] text-[var(--text-muted)]">Mode Pratinjau Dokumen PDF Layar Penuh</p>
                                </div>
                            </div>

                            <div className="flex items-center gap-2">
                                <a
                                    href={previewPdf.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="btn btn-secondary btn-sm flex items-center gap-1.5 border border-[var(--border)]"
                                    title="Buka di tab browser baru"
                                >
                                    <ExternalLink className="w-3.5 h-3.5" />
                                    <span className="hidden sm:inline">Tab Baru</span>
                                </a>
                                <a
                                    href={previewPdf.url}
                                    download={previewPdf.name}
                                    className="btn btn-primary btn-sm flex items-center gap-1.5"
                                    title="Unduh berkas PDF"
                                >
                                    <Download className="w-3.5 h-3.5" />
                                    <span className="hidden sm:inline">Unduh PDF</span>
                                </a>
                                <button
                                    type="button"
                                    onClick={() => setPreviewPdf(null)}
                                    className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--secondary)] transition-colors ml-1"
                                    title="Tutup Pratinjau"
                                >
                                    <X className="w-5 h-5" />
                                </button>
                            </div>
                        </div>

                        {/* Viewer Iframe Content */}
                        <div className="flex-1 w-full bg-[color-mix(in_srgb,var(--secondary)_30%,transparent)] relative">
                            <iframe
                                src={`${previewPdf.url}#toolbar=1`}
                                className="w-full h-full border-0 bg-[var(--card)]"
                                title={previewPdf.name}
                            />
                        </div>
                </AccessibleModal>
            )}

            {/* Fullscreen Image Preview Modal */}
            {previewImage && (
                <AccessibleModal
                    ariaLabel="Pratinjau gambar lampiran"
                    onClose={() => setPreviewImage(null)}
                    overlayClassName="!p-2 sm:!p-6 z-[1100]"
                    className="!max-w-4xl !w-full !p-4 flex flex-col items-center justify-center relative bg-[var(--card)]"
                >
                        <button
                            type="button"
                            onClick={() => setPreviewImage(null)}
                            className="absolute top-4 right-4 p-2 rounded-lg bg-[var(--secondary)] text-[var(--text-primary)] hover:bg-[var(--destructive)] hover:text-white transition-colors z-10"
                            title="Tutup"
                        >
                            <X className="w-5 h-5" />
                        </button>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                            src={previewImage}
                            alt="Pratinjau Foto Lampiran"
                            className="max-h-[82vh] w-auto object-contain rounded-xl"
                        />
                </AccessibleModal>
            )}
        </div>
    );
}

export default function NewsPage() {
    return (
        <Suspense fallback={<StateCard variant="loading" title="Memuat berita..." />}>
            <NewsPageContent />
        </Suspense>
    );
}
