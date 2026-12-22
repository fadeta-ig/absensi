"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
    AlertTriangle,
    CalendarClock,
    CheckCircle2,
    Clock,
    Plus,
    Search,
    ShieldCheck,
    SlidersHorizontal,
} from "lucide-react";
import EmptyState from "@/components/ui/EmptyState";
import FeedbackMessage from "@/components/ui/FeedbackMessage";
import ListSkeleton from "@/components/ui/ListSkeleton";
import StatusBadge, { type StatusTone } from "@/components/ui/StatusBadge";
import CapaSettingsCard from "@/features/employee/components/capa/CapaSettingsCard";
import { getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import { stripGelar } from "@/lib/utils/formatters";
import {
    CAPA_DOCUMENT_STATUS_META,
    type CapaCapabilitiesDto,
    type CapaDocumentListItemDto,
    type CapaDocumentStatusValue,
} from "@/lib/services/capa/types";

type CapaTabKey =
    | "ALL"
    | "MINE"
    | "PENDING_QA_RELEASE"
    | "ACTIVE"
    | "AWAITING_QA_FINAL"
    | "OVERDUE"
    | "CLOSED"
    | "SETTINGS";

const STATUS_TO_BADGE: Record<string, StatusTone> = {
    neutral: "neutral",
    info: "info",
    warning: "warning",
    success: "success",
    danger: "danger",
};

function formatDateId(wibDate: string | null): string {
    if (!wibDate || !/^\d{4}-\d{2}-\d{2}$/.test(wibDate)) return "-";
    const [y, m, d] = wibDate.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("id-ID", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
    });
}

function renderDeadlineBadge(doc: CapaDocumentListItemDto) {
    if (!doc.dueDateWib || doc.status === "CLOSED" || doc.status === "REISSUED" || doc.status === "CANCELLED") {
        return null;
    }
    if (doc.isOverdue) {
        const daysOver = doc.remainingWorkingDays !== null ? Math.abs(doc.remainingWorkingDays) : 0;
        return (
            <StatusBadge tone="danger" icon={AlertTriangle}>
                {daysOver > 0 ? `Terlambat ${daysOver} hari kerja` : "Melewati batas waktu"}
            </StatusBadge>
        );
    }
    if (doc.remainingWorkingDays !== null) {
        const tone: StatusTone = doc.remainingWorkingDays <= 3 ? "warning" : "info";
        return (
            <StatusBadge tone={tone} icon={Clock}>
                {doc.remainingWorkingDays === 0
                    ? "Batas waktu hari ini"
                    : `Sisa ${doc.remainingWorkingDays} hari kerja`}
            </StatusBadge>
        );
    }
    return null;
}

interface CapaWorkspaceSectionProps {
    onCapabilitiesLoaded?: (cap: CapaCapabilitiesDto) => void;
}

export default function CapaWorkspaceSection({ onCapabilitiesLoaded }: CapaWorkspaceSectionProps) {
    const [tab, setTab] = useState<CapaTabKey>("ALL");
    const [search, setSearch] = useState("");
    const [debouncedQ, setDebouncedQ] = useState("");
    const [docs, setDocs] = useState<CapaDocumentListItemDto[]>([]);
    const [capabilities, setCapabilities] = useState<CapaCapabilitiesDto | null>(null);
    const [page, setPage] = useState(1);
    const [totalPages, setTotalPages] = useState(1);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    const onCapabilitiesLoadedRef = useRef(onCapabilitiesLoaded);
    useEffect(() => {
        onCapabilitiesLoadedRef.current = onCapabilitiesLoaded;
    }, [onCapabilitiesLoaded]);

    useEffect(() => {
        const handle = setTimeout(() => {
            setDebouncedQ(search);
            setPage(1);
        }, 300);
        return () => clearTimeout(handle);
    }, [search]);

    const load = useCallback(async (activeTab: CapaTabKey, q: string, pageNum: number) => {
        if (activeTab === "SETTINGS") {
            setLoading(false);
            return;
        }
        setLoading(true);
        setError("");
        try {
            const params = new URLSearchParams({ page: String(pageNum), limit: "20" });
            if (q.trim()) params.set("q", q.trim());
            if (activeTab === "MINE" || activeTab === "ACTIVE" || activeTab === "OVERDUE") {
                params.set("tab", activeTab);
            } else if (activeTab !== "ALL") {
                params.set("status", activeTab);
            }

            const [capRes, listRes] = await Promise.all([
                fetch("/api/capa/capabilities", { credentials: "same-origin" }),
                fetch(`/api/capa?${params.toString()}`, { credentials: "same-origin" }),
            ]);
            if (capRes.ok) {
                const capJson = await capRes.json();
                const capData = capJson.data as CapaCapabilitiesDto;
                setCapabilities(capData);
                onCapabilitiesLoadedRef.current?.(capData);
            }
            if (!listRes.ok) {
                throw new Error(await getResponseErrorMessage(listRes, "Gagal memuat daftar CAPA Internal."));
            }
            const listJson = await listRes.json();
            setDocs(Array.isArray(listJson.data) ? (listJson.data as CapaDocumentListItemDto[]) : []);
            setTotalPages(Math.max(1, Number(listJson.totalPages ?? 1)));
        } catch (err) {
            reportClientError("CapaWorkspaceSection", "Gagal memuat CAPA Internal", err);
            setError(err instanceof Error ? err.message : "Gagal memuat daftar CAPA Internal.");
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        void load(tab, debouncedQ, page);
    }, [load, tab, debouncedQ, page]);

    const counts = capabilities?.counts;

    const tabs: Array<{ key: CapaTabKey; label: string; count?: number; dangerCount?: boolean }> = [
        { key: "ALL", label: "Semua" },
        { key: "MINE", label: "Perlu Aksi Saya", count: counts?.myAction },
        ...(capabilities?.isQaOfficer || (counts?.pendingQaRelease ?? 0) > 0
            ? [{ key: "PENDING_QA_RELEASE" as const, label: "Menunggu QA", count: counts?.pendingQaRelease }]
            : []),
        { key: "ACTIVE", label: "Sedang Berjalan" },
        ...(capabilities?.isQualityHead || (counts?.awaitingQaFinal ?? 0) > 0
            ? [{ key: "AWAITING_QA_FINAL" as const, label: "Pengesahan", count: counts?.awaitingQaFinal }]
            : []),
        ...((counts?.overdue ?? 0) > 0
            ? [{ key: "OVERDUE" as const, label: "Terlambat", count: counts?.overdue, dangerCount: true }]
            : []),
        { key: "CLOSED", label: "Selesai" },
        ...(capabilities?.isSettingsAdmin ? [{ key: "SETTINGS" as const, label: "Pengaturan Peran" }] : []),
    ];

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Filter dokumen CAPA Internal">
                {tabs.map((t) => (
                    <button
                        key={t.key}
                        type="button"
                        role="tab"
                        aria-selected={tab === t.key}
                        onClick={() => {
                            setTab(t.key);
                            setPage(1);
                        }}
                        className={`px-3 py-1.5 rounded-full border text-xs font-semibold min-h-9 inline-flex items-center gap-1.5 transition-colors ${
                            tab === t.key
                                ? "border-[var(--primary)] bg-[color-mix(in_srgb,var(--primary)_10%,transparent)] text-[var(--primary)]"
                                : "border-[var(--border)] bg-[var(--card)] text-[var(--text-secondary)] hover:bg-[var(--secondary)]"
                        }`}
                    >
                        {t.key === "SETTINGS" && <SlidersHorizontal className="w-3.5 h-3.5" />}
                        {t.label}
                        {typeof t.count === "number" && t.count > 0 && (
                            <span
                                className={`rounded-full px-1.5 py-0.5 text-[10px] ${
                                    t.dangerCount
                                        ? "bg-[color-mix(in_srgb,var(--destructive)_14%,transparent)] text-[var(--destructive-text)]"
                                        : "bg-[color-mix(in_srgb,var(--primary)_15%,transparent)]"
                                }`}
                            >
                                {t.count}
                            </span>
                        )}
                    </button>
                ))}
            </div>

            {tab === "SETTINGS" ? (
                <section className="emp-surface p-4">
                    <CapaSettingsCard />
                </section>
            ) : (
                <>
                    <div className="relative">
                        <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                            type="search"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Cari nomor CAPA, tujuan audit, auditor, atau auditee..."
                            className="form-input pl-9"
                            aria-label="Cari dokumen CAPA"
                        />
                    </div>

                    {error && <FeedbackMessage variant="error">{error}</FeedbackMessage>}

                    {loading ? (
                        <ListSkeleton label="Memuat dokumen CAPA Internal" />
                    ) : docs.length === 0 ? (
                        <EmptyState
                            icon={ShieldCheck}
                            title="Belum ada dokumen CAPA Internal"
                            description="Ajukan temuan audit internal untuk memulai proses perbaikan dan pemantauan hingga selesai."
                            action={
                                <Link href="/employee/my-tasks/create?category=capa-internal" className="btn btn-primary btn-sm min-h-10">
                                    <Plus className="w-4 h-4" /> Tambah CAPA Internal
                                </Link>
                            }
                        />
                    ) : (
                        <div className="space-y-3">
                            {docs.map((doc) => {
                                const statusMeta = CAPA_DOCUMENT_STATUS_META[doc.status as CapaDocumentStatusValue];
                                return (
                                    <Link
                                        key={doc.id}
                                        href={`/employee/capa/${doc.id}`}
                                        className="block emp-surface p-4 hover:border-[var(--primary)] transition-colors space-y-2.5"
                                    >
                                        <div className="flex flex-wrap items-start justify-between gap-2">
                                            <div className="min-w-0 space-y-1">
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <span className="rounded-md bg-[var(--secondary)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--text-secondary)]">
                                                        {doc.companyCode}
                                                    </span>
                                                    <span className="text-xs font-bold text-[var(--primary)]">
                                                        {doc.capaCode ?? "Nomor belum diterbitkan"}
                                                    </span>
                                                    {doc.reissueCount > 0 && (
                                                        <StatusBadge tone="warning">
                                                            CAPA Ulang ke-{doc.reissueCount}
                                                        </StatusBadge>
                                                    )}
                                                </div>
                                                <h2 className="text-sm font-bold text-[var(--text-primary)]">
                                                    {doc.purpose}
                                                </h2>
                                            </div>
                                            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                                {renderDeadlineBadge(doc)}
                                                <StatusBadge tone={STATUS_TO_BADGE[statusMeta?.tone ?? "neutral"] ?? "neutral"}>
                                                    {statusMeta?.label ?? doc.status}
                                                </StatusBadge>
                                            </div>
                                        </div>

                                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs text-[var(--text-secondary)]">
                                            <div>
                                                <span className="block text-[10px] text-[var(--text-muted)]">Auditor</span>
                                                <span className="font-medium">{stripGelar(doc.auditor.name)}</span>
                                            </div>
                                            <div>
                                                <span className="block text-[10px] text-[var(--text-muted)]">Auditee</span>
                                                <span className="font-medium">{stripGelar(doc.auditee.name)}</span>
                                            </div>
                                            <div>
                                                <span className="block text-[10px] text-[var(--text-muted)]">Batas Waktu</span>
                                                <span className="font-medium inline-flex items-center gap-1">
                                                    <CalendarClock className="w-3 h-3" />
                                                    {formatDateId(doc.dueDateWib)}
                                                </span>
                                            </div>
                                            <div>
                                                <span className="block text-[10px] text-[var(--text-muted)]">Temuan Selesai</span>
                                                <span className="font-medium inline-flex items-center gap-1">
                                                    <CheckCircle2 className="w-3 h-3 text-[var(--success)]" />
                                                    {doc.completedItemCount} dari {doc.itemCount}
                                                </span>
                                            </div>
                                        </div>
                                    </Link>
                                );
                            })}

                            {totalPages > 1 && (
                                <div className="flex items-center justify-between pt-2 text-xs text-[var(--text-secondary)]">
                                    <span>
                                        Halaman {page} dari {totalPages}
                                    </span>
                                    <div className="flex gap-2">
                                        <button
                                            type="button"
                                            disabled={page <= 1}
                                            onClick={() => setPage((p) => Math.max(1, p - 1))}
                                            className="btn btn-secondary btn-sm"
                                        >
                                            Sebelumnya
                                        </button>
                                        <button
                                            type="button"
                                            disabled={page >= totalPages}
                                            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                                            className="btn btn-secondary btn-sm"
                                        >
                                            Berikutnya
                                        </button>
                                    </div>
                                </div>
                            )}
                        </div>
                    )}
                </>
            )}
        </div>
    );
}
