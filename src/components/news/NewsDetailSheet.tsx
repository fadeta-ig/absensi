"use client";

import { useState } from "react";
import Link from "next/link";
import {
    AlertCircle,
    BookOpen,
    CalendarDays,
    ChevronRight,
    Download,
    ExternalLink,
    Eye,
    FileText,
    Globe,
    Lock,
    Maximize2,
    Megaphone,
    Paperclip,
    PartyPopper,
    Pin,
    RefreshCw,
    X,
} from "lucide-react";
import AccessibleModal from "@/components/ui/AccessibleModal";
import ResponsiveSheet from "@/components/ui/ResponsiveSheet";
import StatusBadge from "@/components/ui/StatusBadge";
import { formatAgendaDateRange } from "@/lib/calendar/monthGrid";
import type { NewsItem } from "@/types";

export function getNewsCategoryMeta(category: string) {
    switch (category) {
        case "announcement":
            return {
                label: "Pengumuman",
                icon: Megaphone,
                color: "text-[var(--primary)]",
                bg: "bg-[color-mix(in_srgb,var(--primary)_10%,transparent)]",
            };
        case "event":
            return {
                label: "Acara",
                icon: PartyPopper,
                color: "text-blue-600 dark:text-blue-400",
                bg: "bg-blue-500/10",
            };
        case "policy":
            return {
                label: "Kebijakan",
                icon: BookOpen,
                color: "text-orange-600 dark:text-orange-400",
                bg: "bg-orange-500/10",
            };
        default:
            return {
                label: "Umum",
                icon: Globe,
                color: "text-[var(--text-secondary)]",
                bg: "bg-[var(--secondary)]",
            };
    }
}

/** Ekstrak ID berita dari URL seperti `/employee/news?id=abc` atau kembalikan null. */
export function extractNewsIdFromHref(href: string | null | undefined): string | null {
    if (!href) return null;
    try {
        const parsed = new URL(href, "http://local.wits");
        if (parsed.pathname !== "/employee/news") return null;
        const id = parsed.searchParams.get("id")?.trim();
        return id ? id : null;
    } catch {
        return null;
    }
}

const isImageUrl = (url: string) => /\.(jpg|jpeg|png|gif|webp|svg)($|\?)/i.test(url);
const isPdfUrl = (url: string, name?: string | null) =>
    /\.pdf($|\?)/i.test(url) || (Boolean(name) && /\.pdf$/i.test(name!));

export interface NewsDetailSheetProps {
    isOpen: boolean;
    onClose: () => void;
    item: NewsItem | null;
    /** Judul sementara saat detail berita sedang dimuat dari `/api/news/[id]`. */
    previewTitle?: string;
    loading?: boolean;
    error?: string;
    onRetry?: () => void;
    /** Tampilkan pintasan "Lihat Semua Berita" di footer (ideal saat dibuka di luar `/employee/news`). */
    showArchiveLink?: boolean;
}

/**
 * Pembaca detail WITS News tunggal berbasis `ResponsiveSheet`.
 * Dipakai bersama oleh portal-wide `EmployeeNewsSheetProvider` (Kalender, Lonceng Notifikasi,
 * Kartu Informasi Beranda) dan halaman arsip `/employee/news`.
 */
export default function NewsDetailSheet(props: NewsDetailSheetProps) {
    if (!props.isOpen) return null;
    return <NewsDetailSheetBody {...props} />;
}

function NewsDetailSheetBody({
    isOpen,
    onClose,
    item,
    previewTitle,
    loading = false,
    error = "",
    onRetry,
    showArchiveLink = false,
}: NewsDetailSheetProps) {
    const [previewPdf, setPreviewPdf] = useState<{ url: string; name: string } | null>(null);
    const [previewImage, setPreviewImage] = useState<string | null>(null);

    const hasNestedLightbox = Boolean(previewPdf || previewImage);

    const handleClose = () => {
        if (hasNestedLightbox) return;
        onClose();
    };

    const hasPdf = Boolean(item?.mediaUrl && isPdfUrl(item.mediaUrl, item.mediaName));
    const hasImage = Boolean(item?.mediaUrl && isImageUrl(item.mediaUrl));

    const headerTitle = item?.title ?? previewTitle ?? "WITS News";
    const headerDescription = item
        ? `Oleh ${item.author} · ${new Date(item.createdAt).toLocaleDateString("id-ID", {
              timeZone: "Asia/Jakarta",
              day: "numeric",
              month: "long",
              year: "numeric",
          })}`
        : loading
            ? "Memuat detail informasi..."
            : undefined;

    return (
        <>
            <ResponsiveSheet
                isOpen={isOpen}
                onClose={handleClose}
                title={headerTitle}
                description={headerDescription}
                size={hasPdf || hasImage ? "2xl" : "xl"}
                className={hasPdf ? "lg:!max-w-3xl" : ""}
                closeLabel="Tutup detail berita"
                disableClose={hasNestedLightbox}
                bodyClassName="space-y-4"
                footer={
                    showArchiveLink ? (
                        <div className="flex items-center justify-between gap-3">
                            <Link
                                href="/employee/news"
                                onClick={handleClose}
                                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--primary)] hover:underline"
                            >
                                <span>Lihat semua WITS News</span>
                                <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                            </Link>
                            <button
                                type="button"
                                onClick={handleClose}
                                className="btn btn-secondary btn-sm"
                            >
                                Tutup
                            </button>
                        </div>
                    ) : undefined
                }
            >
                {loading && !item ? (
                    <div className="space-y-3 py-1" aria-label="Memuat isi berita">
                        <div className="flex items-center gap-2">
                            <div className="h-5 w-24 rounded-full bg-[var(--secondary)] animate-pulse" />
                            <div className="h-5 w-32 rounded-full bg-[var(--secondary)] animate-pulse" />
                        </div>
                        <div className="space-y-2 pt-1">
                            <div className="h-3.5 w-full rounded bg-[var(--secondary)] animate-pulse" />
                            <div className="h-3.5 w-11/12 rounded bg-[var(--secondary)] animate-pulse" />
                            <div className="h-3.5 w-4/5 rounded bg-[var(--secondary)] animate-pulse" />
                            <div className="h-3.5 w-2/3 rounded bg-[var(--secondary)] animate-pulse" />
                        </div>
                    </div>
                ) : error && !item ? (
                    <div className="rounded-2xl border border-[var(--destructive-border)] bg-[var(--destructive-bg)]/60 p-4 text-center space-y-3">
                        <AlertCircle className="w-7 h-7 text-[var(--destructive-text)] mx-auto" />
                        <p className="text-xs font-medium text-[var(--destructive-text)]">
                            {error}
                        </p>
                        {onRetry && (
                            <button
                                type="button"
                                onClick={onRetry}
                                className="btn btn-secondary btn-sm inline-flex items-center gap-1.5"
                            >
                                <RefreshCw className="w-3.5 h-3.5" />
                                Coba lagi
                            </button>
                        )}
                    </div>
                ) : item ? (
                    <>
                        <div className="flex items-center gap-2 flex-wrap">
                            {item.isPinned && (
                                <Pin className="w-3.5 h-3.5 text-[var(--primary)] shrink-0" />
                            )}
                            <StatusBadge tone="neutral">
                                {getNewsCategoryMeta(item.category).label}
                            </StatusBadge>
                            {item.audience === "SELECTED" && (
                                <StatusBadge tone="warning" icon={Lock}>
                                    Khusus Anda
                                </StatusBadge>
                            )}
                            {item.eventStartDate && (
                                <StatusBadge tone="progress" icon={CalendarDays}>
                                    Agenda: {formatAgendaDateRange(item.eventStartDate, item.eventEndDate)}
                                </StatusBadge>
                            )}
                        </div>

                        <p className="text-sm text-[var(--text-secondary)] leading-relaxed whitespace-pre-wrap">
                            {item.content}
                        </p>

                        {/* Media Preview & Download Section */}
                        {item.mediaUrl && (
                            <div className="pt-4 border-t border-[var(--border)] space-y-3">
                                <div className="flex items-center justify-between flex-wrap gap-2">
                                    <span className="emp-eyebrow flex items-center gap-1.5">
                                        <Paperclip className="w-3.5 h-3.5 text-[var(--primary)]" />
                                        Lampiran Dokumen & Media
                                    </span>
                                    <span className="text-xs text-[var(--text-muted)] font-mono truncate max-w-xs">
                                        {item.mediaName || "Berkas Terlampir"}
                                    </span>
                                </div>

                                {/* Gambar */}
                                {hasImage && (
                                    <div className="space-y-3">
                                        <div className="relative group rounded-xl overflow-hidden border border-[var(--border)] bg-[var(--secondary)] max-h-80 flex items-center justify-center">
                                            {/* eslint-disable-next-line @next/next/no-img-element */}
                                            <img
                                                src={item.mediaUrl}
                                                alt={item.mediaName || "Lampiran Berita"}
                                                className="w-full max-h-80 object-contain rounded-xl"
                                            />
                                            <button
                                                type="button"
                                                onClick={() => setPreviewImage(item.mediaUrl!)}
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
                                                href={item.mediaUrl}
                                                download={item.mediaName || "gambar"}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="btn btn-primary btn-sm flex items-center gap-1.5"
                                                onClick={(e) => e.stopPropagation()}
                                            >
                                                <Download className="w-3.5 h-3.5" /> Unduh Gambar
                                            </a>
                                            <a
                                                href={item.mediaUrl}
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
                                {hasPdf && (
                                    <div className="space-y-3">
                                        <div className="p-3.5 rounded-xl bg-[var(--secondary)] border border-[var(--border)] flex flex-wrap items-center justify-between gap-3">
                                            <div className="flex items-center gap-3 min-w-0">
                                                <div className="w-10 h-10 rounded-lg bg-[var(--destructive-bg)] text-[var(--destructive-text)] border border-[var(--destructive-border)] flex items-center justify-center shrink-0">
                                                    <FileText className="w-5 h-5" />
                                                </div>
                                                <div className="min-w-0">
                                                    <p className="text-xs font-bold text-[var(--text-primary)] truncate max-w-xs sm:max-w-md">
                                                        {item.mediaName || "Dokumen Lampiran.pdf"}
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
                                                    onClick={() =>
                                                        setPreviewPdf({
                                                            url: item.mediaUrl!,
                                                            name: item.mediaName || "Dokumen.pdf",
                                                        })
                                                    }
                                                    className="btn btn-secondary btn-sm flex items-center gap-1.5 border border-[var(--border)]"
                                                    title="Buka pratinjau mode layar penuh"
                                                >
                                                    <Maximize2 className="w-3.5 h-3.5 text-[var(--primary)]" />
                                                    Layar Penuh
                                                </button>
                                                <a
                                                    href={item.mediaUrl}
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
                                                    href={item.mediaUrl}
                                                    download={item.mediaName || "dokumen.pdf"}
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

                                        <div className="rounded-xl overflow-hidden border border-[var(--border)] bg-[var(--card)]">
                                            <iframe
                                                src={`${item.mediaUrl}#toolbar=0&navpanes=0&view=FitH`}
                                                className="w-full h-80 sm:h-96 border-0 bg-[var(--card)]"
                                                title={item.mediaName || "Pratinjau PDF"}
                                            />
                                        </div>
                                    </div>
                                )}

                                {/* Format Dokumen Lain (Word, Excel, dsb) */}
                                {!hasImage && !hasPdf && (
                                    <div className="p-4 rounded-xl bg-[var(--secondary)] border border-[var(--border)] flex items-center justify-between flex-wrap gap-3">
                                        <div className="flex items-center gap-2.5">
                                            <FileText className="w-5 h-5 text-[var(--primary)]" />
                                            <span className="text-xs font-semibold text-[var(--text-primary)]">
                                                {item.mediaName || "Dokumen Lampiran"}
                                            </span>
                                        </div>
                                        <a
                                            href={item.mediaUrl}
                                            download={item.mediaName || "file"}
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
                ) : null}
            </ResponsiveSheet>

            {/* Fullscreen PDF Viewer Modal */}
            {previewPdf && (
                <AccessibleModal
                    ariaLabel={`Pratinjau PDF: ${previewPdf.name}`}
                    onClose={() => setPreviewPdf(null)}
                    overlayClassName="!p-2 sm:!p-6 z-[1100]"
                    className="!max-w-5xl !w-full !h-[92vh] flex flex-col !p-0 overflow-hidden border-2 border-[var(--border)]"
                >
                    <div className="flex items-center justify-between px-5 py-3.5 border-b border-[var(--border)] bg-[var(--card)]">
                        <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-8 h-8 rounded-lg bg-[var(--destructive-bg)] text-[var(--destructive-text)] flex items-center justify-center shrink-0">
                                <FileText className="w-4 h-4" />
                            </div>
                            <div className="min-w-0">
                                <h3 className="text-sm font-bold text-[var(--text-primary)] truncate max-w-xs sm:max-w-xl">
                                    {previewPdf.name}
                                </h3>
                                <p className="text-[10px] text-[var(--text-muted)]">
                                    Mode Pratinjau Dokumen PDF Layar Penuh
                                </p>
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
                                aria-label="Tutup pratinjau PDF"
                                title="Tutup Pratinjau"
                            >
                                <X className="w-5 h-5" />
                            </button>
                        </div>
                    </div>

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
                        aria-label="Tutup pratinjau gambar"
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
        </>
    );
}
