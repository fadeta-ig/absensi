"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
    AlertCircle,
    ArrowLeft,
    CalendarClock,
    CheckCircle2,
    ClipboardList,
    ExternalLink,
    History,
    Loader2,
    Monitor,
    Package,
    Paperclip,
    Search,
    Smartphone,
    Ticket,
    User,
    Wrench,
} from "lucide-react";
import EmptyState from "@/components/ui/EmptyState";
import FeedbackMessage from "@/components/ui/FeedbackMessage";
import ListSkeleton from "@/components/ui/ListSkeleton";
import PageHeader from "@/components/ui/PageHeader";
import StatusBadge, { type StatusTone } from "@/components/ui/StatusBadge";
import { getFriendlyClientErrorMessage, getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import { formatDisplayDate, formatDisplayDateTime } from "@/lib/utils";
import {
    formatCategoryBadgeName,
    formatFileSize,
    getAssetKondisiLabel,
    getAssetStatusLabel,
    getMaintenanceStatusLabel,
    getTicketStatusLabel,
    getTicketTypeMeta,
} from "@/features/ga/lib/assetLabels";
import {
    getDelegationTaskStatusLabel,
    type EmployeeAssetTaskItem,
} from "@/features/ga/lib/assetTicketTypes";
import CompleteAssetTaskModal from "@/features/ga/components/tickets/CompleteAssetTaskModal";

type FilterTab = "open" | "done" | "cancelled" | "all";

function getTaskBadgeTone(item: EmployeeAssetTaskItem): StatusTone {
    if (item.taskCancelled || item.taskStatus === "DIBATALKAN") return "danger";
    if (item.taskStatus === "SELESAI") return "success";
    if (item.isOverdue) return "danger";
    return "info";
}

export default function AssetTasksClient() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const initialTicketId = searchParams.get("ticketId");

    const [items, setItems] = useState<EmployeeAssetTaskItem[]>([]);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState("");
    const [tab, setTab] = useState<FilterTab>("open");
    const [search, setSearch] = useState("");

    const [selectedTicketId, setSelectedTicketId] = useState<string | null>(initialTicketId);
    const [detailItem, setDetailItem] = useState<EmployeeAssetTaskItem | null>(null);
    const [loadingDetail, setLoadingDetail] = useState(false);
    const [completingTask, setCompletingTask] = useState<EmployeeAssetTaskItem | null>(null);

    const listAbortRef = useRef<AbortController | null>(null);
    const detailAbortRef = useRef<AbortController | null>(null);

    const fetchList = useCallback(async () => {
        listAbortRef.current?.abort();
        const controller = new AbortController();
        listAbortRef.current = controller;

        setLoading(true);
        setLoadError("");
        try {
            const res = await fetch("/api/employee/asset-tasks", {
                credentials: "same-origin",
                signal: controller.signal,
            });
            if (!res.ok) {
                throw new Error(
                    await getResponseErrorMessage(res, "Daftar tugas penanganan aset belum dapat dimuat.")
                );
            }
            const json = await res.json();
            if (controller.signal.aborted) return;
            const list = Array.isArray(json.data) ? (json.data as EmployeeAssetTaskItem[]) : [];
            setItems(list);

            // Jika ada ?ticketId= dari notifikasi/My Task, pastikan tab menampilkan item tersebut
            if (initialTicketId) {
                const matched = list.find((it) => it.ticketId === initialTicketId);
                if (matched) {
                    setSelectedTicketId(matched.ticketId);
                    if (matched.taskCancelled || matched.taskStatus === "DIBATALKAN") setTab("cancelled");
                    else if (matched.taskStatus === "SELESAI") setTab("done");
                }
            }
        } catch (err) {
            if (err instanceof DOMException && err.name === "AbortError") return;
            reportClientError("AssetTasksClient", "Gagal memuat daftar delegasi tiket aset", err);
            setLoadError(
                getFriendlyClientErrorMessage(
                    err,
                    "Daftar penanganan aset gagal dimuat. Periksa koneksi lalu coba lagi."
                )
            );
        } finally {
            if (!controller.signal.aborted) setLoading(false);
        }
    }, [initialTicketId]);

    useEffect(() => {
        void fetchList();
        return () => listAbortRef.current?.abort();
    }, [fetchList]);

    const fetchDetail = useCallback(async (ticketId: string) => {
        detailAbortRef.current?.abort();
        const controller = new AbortController();
        detailAbortRef.current = controller;

        setLoadingDetail(true);
        try {
            const res = await fetch(`/api/employee/asset-tasks/${encodeURIComponent(ticketId)}`, {
                credentials: "same-origin",
                signal: controller.signal,
            });
            if (!res.ok) {
                throw new Error(await getResponseErrorMessage(res, "Detail tiket belum dapat dimuat."));
            }
            const json = await res.json();
            if (controller.signal.aborted) return;
            setDetailItem((json.data as EmployeeAssetTaskItem) ?? null);
        } catch (err) {
            if (err instanceof DOMException && err.name === "AbortError") return;
            reportClientError("AssetTasksClient", "Gagal memuat detail delegasi tiket aset", err, {
                ticketId,
            });
        } finally {
            if (!controller.signal.aborted) setLoadingDetail(false);
        }
    }, []);

    useEffect(() => {
        if (!selectedTicketId) {
            setDetailItem(null);
            return;
        }
        void fetchDetail(selectedTicketId);
        return () => detailAbortRef.current?.abort();
    }, [selectedTicketId, fetchDetail]);

    const counts = useMemo(() => {
        let open = 0;
        let done = 0;
        let cancelled = 0;
        for (const it of items) {
            if (it.taskCancelled || it.taskStatus === "DIBATALKAN") cancelled++;
            else if (it.taskStatus === "SELESAI") done++;
            else open++;
        }
        return { open, done, cancelled, all: items.length };
    }, [items]);

    const filteredItems = useMemo(() => {
        const q = search.trim().toLowerCase();
        return items.filter((it) => {
            const isCancelled = it.taskCancelled || it.taskStatus === "DIBATALKAN";
            const isDone = !isCancelled && it.taskStatus === "SELESAI";
            const isOpen = !isCancelled && !isDone;

            if (tab === "open" && !isOpen) return false;
            if (tab === "done" && !isDone) return false;
            if (tab === "cancelled" && !isCancelled) return false;

            if (!q) return true;
            return (
                it.ticketCode.toLowerCase().includes(q) ||
                it.title.toLowerCase().includes(q) ||
                (it.requester?.name.toLowerCase().includes(q) ?? false) ||
                (it.asset?.name.toLowerCase().includes(q) ?? false) ||
                (it.asset?.assetCode.toLowerCase().includes(q) ?? false) ||
                (it.simCard?.phoneNumber.toLowerCase().includes(q) ?? false)
            );
        });
    }, [items, tab, search]);

    const activeDetail = useMemo(() => {
        if (!selectedTicketId) return null;
        if (detailItem && detailItem.ticketId === selectedTicketId) return detailItem;
        return items.find((it) => it.ticketId === selectedTicketId) ?? null;
    }, [selectedTicketId, detailItem, items]);

    const handleRefreshAfterComplete = useCallback(async () => {
        await fetchList();
        if (selectedTicketId) {
            await fetchDetail(selectedTicketId);
        }
    }, [fetchList, fetchDetail, selectedTicketId]);

    const tabs: Array<{ key: FilterTab; label: string; count: number }> = [
        { key: "open", label: "Perlu Dikerjakan", count: counts.open },
        { key: "done", label: "Selesai", count: counts.done },
        { key: "cancelled", label: "Dibatalkan", count: counts.cancelled },
        { key: "all", label: "Semua", count: counts.all },
    ];

    return (
        <div className="space-y-5">
            {/* Header */}
            <div className="flex items-start gap-2">
                <button
                    type="button"
                    onClick={() => router.push("/employee")}
                    className="flex min-h-10 min-w-10 shrink-0 items-center justify-center rounded-xl text-[var(--text-secondary)] transition-colors hover:bg-[var(--secondary)]"
                    aria-label="Kembali ke beranda"
                >
                    <ArrowLeft className="w-5 h-5" />
                </button>
                <PageHeader
                    className="min-w-0 flex-1"
                    title="Penanganan Aset"
                    subtitle="Daftar tiket aset dan kartu SIM yang didelegasikan Admin GA kepada Anda"
                    icon={Wrench}
                    action={
                        <Link
                            href="/employee/my-tasks"
                            className="btn btn-secondary btn-sm min-h-10 inline-flex items-center gap-1.5"
                        >
                            <ClipboardList className="w-4 h-4" />
                            Tugas Saya
                        </Link>
                    }
                />
            </div>

            {/* Filter & Pencarian */}
            <div className="emp-surface p-3.5 space-y-3">
                <div className="relative">
                    <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                        type="text"
                        className="form-input pl-9 w-full"
                        placeholder="Cari kode tiket, judul, aset, nomor SIM, atau pelapor..."
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                    />
                </div>
                <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Filter status penanganan aset">
                    {tabs.map((t) => (
                        <button
                            key={t.key}
                            type="button"
                            role="tab"
                            aria-selected={tab === t.key}
                            onClick={() => setTab(t.key)}
                            className={`px-3 py-1.5 rounded-full border text-xs font-semibold min-h-9 transition-colors ${
                                tab === t.key
                                    ? "border-[var(--primary)] bg-[color-mix(in_srgb,var(--primary)_10%,transparent)] text-[var(--primary)]"
                                    : "border-[var(--border)] bg-[var(--card)] text-[var(--text-secondary)] hover:bg-[var(--secondary)]"
                            }`}
                        >
                            {t.label} ({t.count})
                        </button>
                    ))}
                </div>
            </div>

            {loadError && (
                <FeedbackMessage variant="error">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <span>{loadError}</span>
                        <button
                            type="button"
                            onClick={() => void fetchList()}
                            className="btn btn-secondary btn-sm text-xs"
                        >
                            Coba Lagi
                        </button>
                    </div>
                </FeedbackMessage>
            )}

            {loading ? (
                <ListSkeleton label="Memuat daftar penanganan aset" />
            ) : filteredItems.length === 0 ? (
                <EmptyState
                    icon={Ticket}
                    title={
                        search.trim()
                            ? "Tidak ada tiket yang cocok"
                            : tab === "open"
                              ? "Tidak ada tugas penanganan aset yang menunggu"
                              : "Belum ada data di kategori ini"
                    }
                    description="Tiket aset atau kartu SIM yang didelegasikan Admin GA kepada Anda akan tampil di halaman ini sekaligus di Tugas Saya."
                />
            ) : (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                    {/* Kolom Daftar */}
                    <div className="lg:col-span-5 space-y-2.5">
                        {filteredItems.map((item) => {
                            const selected = activeDetail?.ticketId === item.ticketId;
                            const typeMeta = getTicketTypeMeta(item.type);
                            const isOpen =
                                !item.taskCancelled &&
                                (item.taskStatus === "OPEN" || item.taskStatus === "BELUM_DIKERJAKAN");
                            return (
                                <article
                                    key={item.taskId}
                                    onClick={() => setSelectedTicketId(item.ticketId)}
                                    className={`emp-surface p-4 cursor-pointer transition-all space-y-2.5 ${
                                        selected
                                            ? "ring-2 ring-[var(--primary)] bg-[color-mix(in_srgb,var(--primary)_4%,var(--card))]"
                                            : "hover:border-[var(--primary)]"
                                    }`}
                                >
                                    <div className="flex items-start justify-between gap-2">
                                        <div className="space-y-1 min-w-0">
                                            <div className="flex items-center gap-1.5 flex-wrap">
                                                <span className="text-[11px] font-mono text-[var(--text-muted)] bg-[var(--secondary)] px-1.5 py-0.5 rounded">
                                                    {item.ticketCode}
                                                </span>
                                                <span
                                                    className="text-[10px] font-semibold px-2 py-0.5 rounded-full border"
                                                    style={{
                                                        color: typeMeta.color,
                                                        backgroundColor: typeMeta.bg,
                                                        borderColor: typeMeta.border,
                                                    }}
                                                >
                                                    {typeMeta.label}
                                                </span>
                                            </div>
                                            <h3 className="text-sm font-bold text-[var(--text-primary)] leading-snug">
                                                {item.title}
                                            </h3>
                                        </div>
                                        <StatusBadge tone={getTaskBadgeTone(item)} className="shrink-0">
                                            {item.isOverdue
                                                ? "Terlambat"
                                                : getDelegationTaskStatusLabel(item.taskStatus, item.taskCancelled)}
                                        </StatusBadge>
                                    </div>

                                    {item.asset && (
                                        <p className="text-xs text-[var(--text-secondary)] flex items-center gap-1.5">
                                            <Monitor className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                                            <span className="truncate">
                                                {item.asset.name} ({item.asset.assetCode})
                                            </span>
                                        </p>
                                    )}
                                    {item.simCard && (
                                        <p className="text-xs text-[var(--text-secondary)] flex items-center gap-1.5">
                                            <Smartphone className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                                            <span className="font-mono">{item.simCard.phoneNumber}</span> ({item.simCard.provider})
                                        </p>
                                    )}

                                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border)] text-[11px]">
                                        <span
                                            className={`inline-flex items-center gap-1 ${
                                                item.isOverdue
                                                    ? "text-[var(--destructive-text)] font-semibold"
                                                    : "text-[var(--text-muted)]"
                                            }`}
                                        >
                                            <CalendarClock className="w-3.5 h-3.5" />
                                            {item.deadlineAt
                                                ? formatDisplayDateTime(item.deadlineAt)
                                                : "Tanpa tenggat"}
                                        </span>
                                        {isOpen && (
                                            <button
                                                type="button"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    setCompletingTask(item);
                                                }}
                                                className="btn btn-primary btn-sm text-xs px-2.5 py-1 min-h-8"
                                            >
                                                Selesaikan
                                            </button>
                                        )}
                                    </div>
                                </article>
                            );
                        })}
                    </div>

                    {/* Panel Detail Terpilih */}
                    <div className="lg:col-span-7">
                        {!activeDetail ? (
                            <div className="emp-surface p-10 text-center space-y-2">
                                <Package className="w-10 h-10 text-[var(--text-muted)] opacity-35 mx-auto" />
                                <p className="text-sm font-semibold text-[var(--text-primary)]">
                                    Pilih salah satu tiket untuk memeriksa rincian
                                </p>
                                <p className="text-xs text-[var(--text-muted)]">
                                    Rincian laporan, spesifikasi aset/SIM terkait, instruksi GA, dan tombol penyelesaian akan tampil di sini.
                                </p>
                            </div>
                        ) : (
                            <div className="emp-surface p-5 space-y-4">
                                <div className="flex items-start justify-between gap-3 flex-wrap">
                                    <div className="space-y-1 min-w-0">
                                        <div className="flex items-center gap-2 flex-wrap">
                                            <span className="text-xs font-mono bg-[var(--secondary)] px-2 py-0.5 rounded text-[var(--text-muted)]">
                                                {activeDetail.ticketCode}
                                            </span>
                                            <StatusBadge tone={getTaskBadgeTone(activeDetail)}>
                                                {activeDetail.isOverdue
                                                    ? "Terlambat"
                                                    : getDelegationTaskStatusLabel(
                                                          activeDetail.taskStatus,
                                                          activeDetail.taskCancelled
                                                      )}
                                            </StatusBadge>
                                            <span className="text-xs text-[var(--text-muted)]">
                                                Status Tiket: {getTicketStatusLabel(activeDetail.ticketStatus)}
                                            </span>
                                        </div>
                                        <h2 className="text-lg font-bold text-[var(--text-primary)]">
                                            {activeDetail.title}
                                        </h2>
                                    </div>
                                    <Link
                                        href={`/employee/my-tasks/${activeDetail.taskId}`}
                                        className="btn btn-secondary btn-sm text-xs inline-flex items-center gap-1.5 shrink-0"
                                    >
                                        Buka di Tugas Saya
                                        <ExternalLink className="w-3.5 h-3.5" />
                                    </Link>
                                </div>

                                {activeDetail.taskCancelled && (
                                    <FeedbackMessage variant="warning">
                                        Tugas ini telah dibatalkan oleh Admin GA
                                        {activeDetail.cancelReason ? `: ${activeDetail.cancelReason}` : "."}
                                    </FeedbackMessage>
                                )}

                                {/* Pelapor & Tenggat */}
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                                    <div className="p-3 rounded-xl bg-[var(--secondary)] border border-[var(--border)] space-y-1">
                                        <p className="text-[11px] font-semibold text-[var(--text-muted)] uppercase flex items-center gap-1">
                                            <User className="w-3.5 h-3.5" /> Pelapor / Sumber
                                        </p>
                                        {activeDetail.requester ? (
                                            <>
                                                <p className="font-bold text-[var(--text-primary)]">
                                                    {activeDetail.requester.name}
                                                </p>
                                                <p className="text-[var(--text-muted)]">
                                                    {activeDetail.requester.employeeId}
                                                    {activeDetail.requester.department
                                                        ? ` · ${activeDetail.requester.department}`
                                                        : ""}
                                                </p>
                                            </>
                                        ) : (
                                            <p className="font-semibold text-[var(--text-primary)]">
                                                Tugas Internal Admin GA (WIG002)
                                            </p>
                                        )}
                                    </div>
                                    <div className="p-3 rounded-xl bg-[var(--secondary)] border border-[var(--border)] space-y-1">
                                        <p className="text-[11px] font-semibold text-[var(--text-muted)] uppercase flex items-center gap-1">
                                            <CalendarClock className="w-3.5 h-3.5" /> Tenggat Penyelesaian
                                        </p>
                                        <p
                                            className={`font-bold ${
                                                activeDetail.isOverdue
                                                    ? "text-[var(--destructive-text)]"
                                                    : "text-[var(--text-primary)]"
                                            }`}
                                        >
                                            {activeDetail.deadlineAt
                                                ? formatDisplayDateTime(activeDetail.deadlineAt)
                                                : "-"}
                                        </p>
                                        {activeDetail.delegatedAt && (
                                            <p className="text-[var(--text-muted)]">
                                                Didelegasikan {formatDisplayDateTime(activeDetail.delegatedAt)}
                                            </p>
                                        )}
                                    </div>
                                </div>

                                {/* Deskripsi & Instruksi GA */}
                                <div className="space-y-2">
                                    <p className="text-xs font-bold text-[var(--text-primary)]">Rincian Tiket</p>
                                    <p className="text-xs text-[var(--text-secondary)] whitespace-pre-line p-3 rounded-xl bg-[var(--secondary)] border border-[var(--border)]">
                                        {activeDetail.description}
                                    </p>
                                    {activeDetail.delegationNote && (
                                        <div className="p-3 rounded-xl bg-[var(--info-bg)] border border-[var(--info-border)] text-xs text-[var(--info)]">
                                            <p className="font-bold mb-0.5">Instruksi dari Admin GA:</p>
                                            <p className="whitespace-pre-line">{activeDetail.delegationNote}</p>
                                        </div>
                                    )}
                                </div>

                                {/* Detail Aset Terkait (Tersanitasi) */}
                                {activeDetail.asset && (
                                    <div className="p-4 rounded-xl border border-[var(--border)] bg-[var(--card)] space-y-3">
                                        <div className="flex items-center justify-between gap-2">
                                            <p className="text-xs font-bold text-[var(--text-primary)] flex items-center gap-1.5">
                                                <Monitor className="w-4 h-4 text-[var(--primary)]" />
                                                Informasi Aset Terkait
                                            </p>
                                            <span className="text-[11px] font-mono bg-[var(--secondary)] px-2 py-0.5 rounded text-[var(--text-muted)]">
                                                {activeDetail.asset.assetCode}
                                            </span>
                                        </div>
                                        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                                            <div>
                                                <dt className="text-[var(--text-muted)]">Nama Perangkat</dt>
                                                <dd className="font-semibold text-[var(--text-primary)]">
                                                    {activeDetail.asset.name}
                                                </dd>
                                            </div>
                                            <div>
                                                <dt className="text-[var(--text-muted)]">Kategori</dt>
                                                <dd className="font-semibold text-[var(--text-primary)]">
                                                    {formatCategoryBadgeName(activeDetail.asset.categoryName)}
                                                </dd>
                                            </div>
                                            <div>
                                                <dt className="text-[var(--text-muted)]">Nomor Seri</dt>
                                                <dd className="font-mono text-[var(--text-primary)]">
                                                    {activeDetail.asset.serialNumber || "-"}
                                                </dd>
                                            </div>
                                            <div>
                                                <dt className="text-[var(--text-muted)]">Merek / Model</dt>
                                                <dd className="text-[var(--text-primary)]">
                                                    {[activeDetail.asset.manufacturer, activeDetail.asset.modelName]
                                                        .filter(Boolean)
                                                        .join(" · ") || "-"}
                                                </dd>
                                            </div>
                                            <div>
                                                <dt className="text-[var(--text-muted)]">Kondisi Tercatat</dt>
                                                <dd className="font-semibold text-[var(--text-primary)]">
                                                    {getAssetKondisiLabel(activeDetail.asset.kondisi)}
                                                </dd>
                                            </div>
                                            <div>
                                                <dt className="text-[var(--text-muted)]">Status Aset</dt>
                                                <dd className="font-semibold text-[var(--text-primary)]">
                                                    {getAssetStatusLabel(activeDetail.asset.status)}
                                                </dd>
                                            </div>
                                        </dl>
                                        {activeDetail.asset.keterangan && (
                                            <p className="text-xs text-[var(--text-secondary)] border-t border-[var(--border)] pt-2">
                                                Catatan Aset: {activeDetail.asset.keterangan}
                                            </p>
                                        )}

                                        {loadingDetail ? (
                                            <p className="text-xs text-[var(--text-muted)] flex items-center gap-1.5 pt-1">
                                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                                Memuat riwayat servis dan inspeksi...
                                            </p>
                                        ) : (
                                            <>
                                                {activeDetail.asset.recentMaintenances &&
                                                    activeDetail.asset.recentMaintenances.length > 0 && (
                                                        <div className="border-t border-[var(--border)] pt-2.5 space-y-1.5">
                                                            <p className="text-[11px] font-bold text-[var(--text-muted)] uppercase flex items-center gap-1">
                                                                <History className="w-3 h-3" /> Riwayat Servis Terakhir
                                                            </p>
                                                            <ul className="space-y-1 text-xs">
                                                                {activeDetail.asset.recentMaintenances.map((m) => (
                                                                    <li
                                                                        key={m.id}
                                                                        className="flex justify-between gap-2 text-[var(--text-secondary)]"
                                                                    >
                                                                        <span className="truncate">
                                                                            {formatDisplayDate(m.startDate)} ·{" "}
                                                                            {m.notes || "Catatan servis"}
                                                                        </span>
                                                                        <span className="shrink-0 font-semibold">
                                                                            {getMaintenanceStatusLabel(m.status)}
                                                                        </span>
                                                                    </li>
                                                                ))}
                                                            </ul>
                                                        </div>
                                                    )}

                                                {activeDetail.asset.recentInspections &&
                                                    activeDetail.asset.recentInspections.length > 0 && (
                                                        <div className="border-t border-[var(--border)] pt-2.5 space-y-1.5">
                                                            <p className="text-[11px] font-bold text-[var(--text-muted)] uppercase flex items-center gap-1">
                                                                <AlertCircle className="w-3 h-3" /> Inspeksi Terakhir
                                                            </p>
                                                            <ul className="space-y-1 text-xs">
                                                                {activeDetail.asset.recentInspections.map((ins) => (
                                                                    <li
                                                                        key={ins.id}
                                                                        className="flex justify-between gap-2 text-[var(--text-secondary)]"
                                                                    >
                                                                        <span className="truncate">
                                                                            {formatDisplayDate(ins.inspectedAt)} ·{" "}
                                                                            {ins.notes || "Pemeriksaan rutin"}
                                                                        </span>
                                                                        <span className="shrink-0 font-semibold">
                                                                            {getAssetKondisiLabel(ins.kondisi)}
                                                                        </span>
                                                                    </li>
                                                                ))}
                                                            </ul>
                                                        </div>
                                                    )}
                                            </>
                                        )}
                                    </div>
                                )}

                                {/* Detail Kartu SIM Terkait */}
                                {activeDetail.simCard && (
                                    <div className="p-4 rounded-xl border border-[var(--border)] bg-[var(--card)] space-y-2">
                                        <p className="text-xs font-bold text-[var(--text-primary)] flex items-center gap-1.5">
                                            <Smartphone className="w-4 h-4 text-[var(--primary)]" />
                                            Informasi Kartu SIM Terkait
                                        </p>
                                        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                                            <div>
                                                <dt className="text-[var(--text-muted)]">Nomor Telepon</dt>
                                                <dd className="font-mono font-semibold text-[var(--text-primary)]">
                                                    {activeDetail.simCard.phoneNumber}
                                                </dd>
                                            </div>
                                            <div>
                                                <dt className="text-[var(--text-muted)]">Operator</dt>
                                                <dd className="font-semibold text-[var(--text-primary)]">
                                                    {activeDetail.simCard.provider}
                                                </dd>
                                            </div>
                                            <div>
                                                <dt className="text-[var(--text-muted)]">Masa Berlaku</dt>
                                                <dd className="font-semibold text-[var(--text-primary)]">
                                                    {activeDetail.simCard.expiredDate
                                                        ? formatDisplayDate(activeDetail.simCard.expiredDate)
                                                        : "-"}
                                                </dd>
                                            </div>
                                            <div>
                                                <dt className="text-[var(--text-muted)]">Pemegang Saat Ini</dt>
                                                <dd className="text-[var(--text-primary)]">
                                                    {activeDetail.simCard.assignedToName || "Stok GA"}
                                                </dd>
                                            </div>
                                        </dl>
                                        {activeDetail.simCard.notes && (
                                            <p className="text-xs text-[var(--text-secondary)] border-t border-[var(--border)] pt-2">
                                                Catatan: {activeDetail.simCard.notes}
                                            </p>
                                        )}
                                    </div>
                                )}

                                {/* Hasil Penyelesaian & Lampiran */}
                                {activeDetail.submissions.length > 0 && (
                                    <div className="p-4 rounded-xl bg-[var(--success-bg)] border border-[var(--success-border)] space-y-2">
                                        <p className="text-xs font-bold text-[var(--success)] flex items-center gap-1.5">
                                            <CheckCircle2 className="w-4 h-4" />
                                            Laporan Penyelesaian Anda
                                        </p>
                                        {activeDetail.submissions.map((sub) => (
                                            <div key={sub.id} className="space-y-1.5 text-xs">
                                                <p className="text-[var(--text-primary)] whitespace-pre-line">
                                                    {sub.note || "-"}
                                                </p>
                                                <p className="text-[11px] text-[var(--text-muted)]">
                                                    Dikirim {formatDisplayDateTime(sub.createdAt)}
                                                </p>
                                                {sub.attachments.length > 0 && (
                                                    <div className="flex flex-wrap gap-1.5 pt-1">
                                                        {sub.attachments.map((att, idx) => (
                                                            <a
                                                                key={att.id}
                                                                href={`/api/my-tasks/submissions/attachments/${att.id}`}
                                                                target="_blank"
                                                                rel="noreferrer"
                                                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--card)] border border-[var(--border)] text-[var(--primary)] font-semibold hover:underline"
                                                            >
                                                                <Paperclip className="w-3.5 h-3.5" />
                                                                Lampiran {idx + 1} ({formatFileSize(att.size)})
                                                            </a>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                )}

                                {/* Tombol Selesaikan */}
                                {!activeDetail.taskCancelled &&
                                    (activeDetail.taskStatus === "OPEN" ||
                                        activeDetail.taskStatus === "BELUM_DIKERJAKAN") && (
                                        <div className="pt-2 border-t border-[var(--border)] flex justify-end">
                                            <button
                                                type="button"
                                                onClick={() => setCompletingTask(activeDetail)}
                                                className="btn btn-primary inline-flex items-center gap-2 min-h-11"
                                            >
                                                <CheckCircle2 className="w-4 h-4" />
                                                Selesaikan Penanganan Tiket
                                            </button>
                                        </div>
                                    )}
                            </div>
                        )}
                    </div>
                </div>
            )}

            {completingTask && (
                <CompleteAssetTaskModal
                    task={completingTask}
                    onClose={() => setCompletingTask(null)}
                    onSuccess={handleRefreshAfterComplete}
                />
            )}
        </div>
    );
}
