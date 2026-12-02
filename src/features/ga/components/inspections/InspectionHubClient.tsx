"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
    ArrowRight,
    CalendarDays,
    CalendarOff,
    CheckCircle2,
    ClipboardCheck,
    Clock,
    DoorOpen,
    FileCheck2,
    Loader2,
    Mail,
    RefreshCw,
    SlidersHorizontal,
    Users,
    Wrench,
} from "lucide-react";
import InspectionPageHeader from "@/features/ga/components/inspections/InspectionPageHeader";
import { StatCard } from "@/features/ga/components/AssetStatCards";
import { EquipmentCompanyBadge } from "@/components/equipment/EquipmentStatusBadge";
import StatusBadge, { type StatusTone } from "@/components/ui/StatusBadge";
import StateCard from "@/components/ui/StateCard";
import EmptyState from "@/components/ui/EmptyState";
import { useToast } from "@/components/Toast";
import { useConfirm } from "@/components/ConfirmModal";
import {
    getFriendlyClientErrorMessage,
    getResponseErrorMessage,
    reportClientError,
} from "@/lib/clientErrors";
import type { GaInspectionSummaryData } from "@/lib/services/inspectionSummaryService";

const EQUIPMENT_STATUS_META: Record<
    "OPEN" | "SUBMITTED" | "DONE",
    { label: string; tone: StatusTone }
> = {
    OPEN: { label: "Berjalan", tone: "warning" },
    SUBMITTED: { label: "Menunggu Verifikasi QC", tone: "info" },
    DONE: { label: "Menunggu Approval", tone: "warning" },
};

function formatWibDateLong(wibDate: string): string {
    try {
        return new Date(`${wibDate}T00:00:00+07:00`).toLocaleDateString("id-ID", {
            timeZone: "Asia/Jakarta",
            weekday: "long",
            day: "numeric",
            month: "long",
            year: "numeric",
        });
    } catch {
        return wibDate;
    }
}

function formatMonthLong(monthWib: string): string {
    const [y, m] = monthWib.split("-").map(Number);
    if (!y || !m) return monthWib;
    const months = [
        "Januari",
        "Februari",
        "Maret",
        "April",
        "Mei",
        "Juni",
        "Juli",
        "Agustus",
        "September",
        "Oktober",
        "November",
        "Desember",
    ];
    return `${months[m - 1] ?? monthWib} ${y}`;
}

function formatWibShortDateTime(iso: string): string {
    try {
        return new Date(iso).toLocaleString("id-ID", {
            timeZone: "Asia/Jakarta",
            day: "numeric",
            month: "short",
            hour: "2-digit",
            minute: "2-digit",
        });
    } catch {
        return iso;
    }
}

export default function InspectionHubClient() {
    const toast = useToast();
    const confirm = useConfirm();
    const [data, setData] = useState<GaInspectionSummaryData | null>(null);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [forbidden, setForbidden] = useState(false);
    const [sendingTestEmail, setSendingTestEmail] = useState(false);
    const abortRef = useRef<AbortController | null>(null);

    const fetchSummary = useCallback(async (isRefresh = false) => {
        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;

        if (isRefresh) setRefreshing(true);
        else setLoading(true);
        setError(null);
        setForbidden(false);

        try {
            const res = await fetch("/api/ga/inspections/summary", {
                signal: controller.signal,
            });
            if (res.status === 403) {
                setForbidden(true);
                setData(null);
                return;
            }
            if (!res.ok) {
                throw new Error(
                    await getResponseErrorMessage(res, "Gagal memuat ringkasan inspeksi.")
                );
            }
            const json = (await res.json()) as { data?: GaInspectionSummaryData };
            if (!controller.signal.aborted) {
                setData(json.data ?? null);
            }
        } catch (err) {
            if (err instanceof DOMException && err.name === "AbortError") return;
            const msg = getFriendlyClientErrorMessage(
                err,
                "Ringkasan inspeksi belum dapat dimuat. Periksa koneksi lalu coba lagi."
            );
            setError(msg);
            reportClientError("GaInspectionHub", msg, err);
        } finally {
            if (!controller.signal.aborted) {
                setLoading(false);
                setRefreshing(false);
            }
        }
    }, []);

    useEffect(() => {
        void fetchSummary(false);
        return () => {
            abortRef.current?.abort();
        };
    }, [fetchSummary]);

    const handleSendTestRecapEmail = useCallback(() => {
        if (sendingTestEmail || !data) return;
        confirm({
            title: "Kirim pratinjau email rekap harian?",
            message: `Ringkasan gabungan Inspeksi Ruangan dan Inspeksi Peralatan untuk tanggal ${formatWibDateLong(data.todayWib)} akan dikirim sebagai pratinjau ke email IT (tidak dikirim ke karyawan).`,
            confirmLabel: "Kirim Pratinjau",
            cancelLabel: "Batal",
            variant: "info",
            onConfirm: () => {
                void (async () => {
                    setSendingTestEmail(true);
                    try {
                        const res = await fetch("/api/ga/recap/test-email", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ date: data.todayWib }),
                        });
                        if (!res.ok) {
                            throw new Error(
                                await getResponseErrorMessage(
                                    res,
                                    "Gagal mengirim pratinjau email rekap."
                                )
                            );
                        }
                        toast("Pratinjau email rekap harian berhasil dikirim ke email IT.", "success");
                    } catch (err) {
                        const msg = getFriendlyClientErrorMessage(
                            err,
                            "Pratinjau email rekap gagal dikirim. Coba lagi beberapa saat."
                        );
                        toast(msg, "error");
                        reportClientError("GaInspectionHubTestEmail", msg, err);
                    } finally {
                        setSendingTestEmail(false);
                    }
                })();
            },
        });
    }, [confirm, data, sendingTestEmail, toast]);

    const showBothColumns = Boolean(data?.cleaning && data?.equipment);

    return (
        <div className="space-y-6">
            <InspectionPageHeader
                domain="hub"
                title="Ringkasan Inspeksi"
                description="Pantau kondisi Inspeksi Ruangan dan Inspeksi Peralatan secara berdampingan untuk membedakan progres dan antrean tindak lanjut dengan cepat."
                showDomainNav={false}
                actions={
                    <>
                        {data?.capabilities.canManageCleaning && (
                            <button
                                type="button"
                                onClick={handleSendTestRecapEmail}
                                disabled={sendingTestEmail || loading}
                                className="btn btn-secondary btn-sm"
                                title="Kirim pratinjau email rekap harian ke email IT"
                            >
                                {sendingTestEmail ? (
                                    <Loader2 className="w-4 h-4 animate-spin" />
                                ) : (
                                    <Mail className="w-4 h-4" />
                                )}
                                Uji Email Rekap
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={() => void fetchSummary(true)}
                            disabled={refreshing || loading}
                            className="btn btn-secondary btn-sm"
                        >
                            <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`} />
                            Segarkan
                        </button>
                    </>
                }
            />

            {loading && (
                <StateCard
                    variant="loading"
                    title="Memuat ringkasan inspeksi..."
                    description="Mengambil progres Inspeksi Ruangan, Inspeksi Peralatan, dan Akun Outsource."
                />
            )}

            {!loading && forbidden && (
                <EmptyState
                    icon={ClipboardCheck}
                    title="Ringkasan inspeksi belum tersedia untuk akun Anda"
                    description="Halaman ini hanya tersedia untuk Admin GA atau atasan pemantau yang ditunjuk."
                />
            )}

            {!loading && error && !forbidden && (
                <StateCard
                    variant="error"
                    title="Ringkasan inspeksi belum dapat dimuat"
                    description={error}
                    action={
                        <button
                            type="button"
                            onClick={() => void fetchSummary(false)}
                            className="btn btn-secondary btn-sm"
                        >
                            Coba Lagi
                        </button>
                    }
                />
            )}

            {!loading && !error && !forbidden && data && (
                <div className="space-y-6">
                    {/* Bar konteks tanggal & periode WIB */}
                    <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-xl bg-[var(--card)] border border-[var(--border)] text-xs text-[var(--text-secondary)]">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                            <CalendarDays className="w-4 h-4 text-[var(--primary)]" />
                            {formatWibDateLong(data.todayWib)} (WIB)
                        </span>
                        <span className="text-[var(--text-muted)]">
                            Periode bulanan: <strong className="text-[var(--text-primary)]">{formatMonthLong(data.monthWib)}</strong>
                        </span>
                    </div>

                    {/* Baris KPI Utama — reuse StatCard yang sama dengan /ga */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                        {data.cleaning && (
                            <StatCard
                                icon={<DoorOpen />}
                                label="Ruangan Selesai Hari Ini"
                                value={`${data.cleaning.todayCompletedRooms} / ${data.cleaning.totalActiveRooms}`}
                                bg="var(--success-bg)"
                                color="var(--success)"
                            />
                        )}
                        {data.cleaning && (
                            <StatCard
                                icon={<FileCheck2 />}
                                label={`TTD ${formatMonthLong(data.cleaning.monthlyApprovals.monthWib)}`}
                                value={`${data.cleaning.monthlyApprovals.complete} / ${data.cleaning.monthlyApprovals.totalRooms}`}
                                bg="var(--info-bg)"
                                color="var(--info)"
                            />
                        )}
                        {data.equipment && (
                            <StatCard
                                icon={<Wrench />}
                                label="Antrean Inspeksi Alat"
                                value={data.equipment.activeStatusCounts.pendingActionTotal.toLocaleString("id-ID")}
                                bg="var(--warning-bg)"
                                color="var(--warning)"
                            />
                        )}
                        {data.outsource && (
                            <StatCard
                                icon={<Users />}
                                label="Akun Outsource Aktif"
                                value={`${data.outsource.activeAccounts} / ${data.outsource.totalAccounts}`}
                                bg="var(--accent)"
                                color="var(--accent-foreground)"
                            />
                        )}
                    </div>

                    {/* Grid 2-Kolom Berdampingan: Inspeksi Ruangan vs Inspeksi Peralatan */}
                    <div className={`grid grid-cols-1 gap-6 ${showBothColumns ? "xl:grid-cols-2" : ""}`}>
                        {/* ─── PANEL KIRI: INSPEKSI RUANGAN ─── */}
                        {data.cleaning && (
                            <section
                                aria-labelledby="hub-cleaning-heading"
                                className="bg-[var(--card)] border border-[var(--border)] rounded-2xl overflow-hidden shadow-sm flex flex-col"
                            >
                                <div className="px-5 py-4 border-b border-[var(--border)] flex items-start justify-between gap-3">
                                    <div className="flex items-start gap-3 min-w-0">
                                        <div className="w-10 h-10 rounded-xl bg-[var(--accent)] text-[var(--accent-foreground)] flex items-center justify-center shrink-0">
                                            <DoorOpen className="w-5 h-5" aria-hidden="true" />
                                        </div>
                                        <div className="min-w-0">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <h2
                                                    id="hub-cleaning-heading"
                                                    className="text-base font-bold text-[var(--text-primary)]"
                                                >
                                                    Inspeksi Ruangan
                                                </h2>
                                                <StatusBadge tone={data.cleaning.isFreeDay ? "warning" : "success"}>
                                                    {data.cleaning.isFreeDay ? "Hari Libur" : "Hari Kerja"}
                                                </StatusBadge>
                                            </div>
                                            <p className="text-xs text-[var(--text-muted)] mt-0.5">
                                                {data.cleaning.totalActiveRooms} ruangan aktif ·{" "}
                                                {data.cleaning.totalTemplates} template ·{" "}
                                                {data.cleaning.activeAssignmentsCount} penugasan
                                            </p>
                                        </div>
                                    </div>
                                    <Link
                                        href="/ga/cleaning/recap"
                                        className="text-xs font-semibold text-[var(--accent-foreground)] hover:underline inline-flex items-center gap-1 shrink-0 mt-1"
                                    >
                                        Buka Rekap
                                        <ArrowRight className="w-3.5 h-3.5" />
                                    </Link>
                                </div>

                                <div className="p-5 space-y-5 flex-1">
                                    {/* Progres kebersihan hari ini */}
                                    <div>
                                        <div className="flex items-baseline justify-between gap-2 mb-2">
                                            <span className="emp-eyebrow">Progres Kebersihan Hari Ini</span>
                                            <span className="text-sm font-bold text-[var(--text-primary)] tabular-nums">
                                                {data.cleaning.todayCompletedRooms} / {data.cleaning.totalActiveRooms} ruangan ({data.cleaning.todayCompletionPercent}%)
                                            </span>
                                        </div>
                                        <div className="h-2 w-full rounded-full bg-[var(--secondary)] overflow-hidden">
                                            <div
                                                className="h-full rounded-full transition-all duration-300"
                                                style={{
                                                    width: `${data.cleaning.todayCompletionPercent}%`,
                                                    backgroundColor:
                                                        data.cleaning.todayCompletionPercent === 100
                                                            ? "var(--success)"
                                                            : "var(--primary)",
                                                }}
                                            />
                                        </div>
                                        {data.cleaning.isFreeDay && (
                                            <div className="mt-2.5 px-3 py-2 rounded-lg bg-[var(--warning-bg)] border border-[var(--warning-border)] text-xs font-medium text-[var(--warning)]">
                                                {data.cleaning.freeDayReason} — ruangan bebas paraf harian hari ini.
                                            </div>
                                        )}
                                    </div>

                                    {/* 3 KPI ringkas */}
                                    <div className="grid grid-cols-3 gap-3">
                                        <div className="p-3 rounded-xl bg-[var(--secondary)]/60 border border-[var(--border)]">
                                            <p className="text-[11px] font-medium text-[var(--text-muted)]">Belum Selesai</p>
                                            <p className="text-xl font-bold text-[var(--text-primary)] mt-0.5 tabular-nums">
                                                {data.cleaning.todayPendingRooms}
                                            </p>
                                            <p className="text-[11px] text-[var(--text-muted)]">ruangan</p>
                                        </div>
                                        <div className="p-3 rounded-xl bg-[var(--secondary)]/60 border border-[var(--border)]">
                                            <p className="text-[11px] font-medium text-[var(--text-muted)]">Paraf Harian</p>
                                            <p className="text-xl font-bold text-[var(--text-primary)] mt-0.5 tabular-nums">
                                                {data.cleaning.todayParafCompleted}
                                                <span className="text-xs font-normal text-[var(--text-muted)]">
                                                    /{data.cleaning.todayParafExpected}
                                                </span>
                                            </p>
                                            <p className="text-[11px] text-[var(--text-muted)]">paraf tercatat</p>
                                        </div>
                                        <Link
                                            href="/ga/cleaning/recap"
                                            className="p-3 rounded-xl bg-[var(--secondary)]/60 border border-[var(--border)] hover:border-[var(--primary)]/40 transition-colors"
                                        >
                                            <p className="text-[11px] font-medium text-[var(--text-muted)]">Usulan Kunci</p>
                                            <p className="text-xl font-bold text-[var(--text-primary)] mt-0.5 tabular-nums">
                                                {data.cleaning.unavailableCandidatesCount}
                                            </p>
                                            <p className="text-[11px] text-[var(--text-muted)]">item ≥5 hari</p>
                                        </Link>
                                    </div>

                                    {/* Tanda tangan bulanan */}
                                    <div className="p-3.5 rounded-xl border border-[var(--border)] bg-[var(--background)]">
                                        <div className="flex items-center justify-between gap-2 mb-2.5">
                                            <span className="text-xs font-semibold text-[var(--text-primary)] inline-flex items-center gap-1.5">
                                                <FileCheck2 className="w-3.5 h-3.5 text-[var(--primary)]" />
                                                Tanda Tangan Bulanan ({formatMonthLong(data.cleaning.monthlyApprovals.monthWib)})
                                            </span>
                                            <Link
                                                href="/ga/cleaning/approvals"
                                                className="text-xs font-semibold text-[var(--accent-foreground)] hover:underline"
                                            >
                                                Kelola &rarr;
                                            </Link>
                                        </div>
                                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                                            <div className="px-2 py-2 rounded-lg bg-[var(--success-bg)] border border-[var(--success-border)]">
                                                <p className="text-sm font-bold text-[var(--success)] tabular-nums">
                                                    {data.cleaning.monthlyApprovals.complete}
                                                </p>
                                                <p className="text-[10px] font-medium text-[var(--success)]">Lengkap</p>
                                            </div>
                                            <div className="px-2 py-2 rounded-lg bg-[var(--warning-bg)] border border-[var(--warning-border)]">
                                                <p className="text-sm font-bold text-[var(--warning)] tabular-nums">
                                                    {data.cleaning.monthlyApprovals.partial}
                                                </p>
                                                <p className="text-[10px] font-medium text-[var(--warning)]">Sebagian</p>
                                            </div>
                                            <div className="px-2 py-2 rounded-lg bg-[var(--info-bg)] border border-[var(--info-border)]">
                                                <p className="text-sm font-bold text-[var(--info)] tabular-nums">
                                                    {data.cleaning.monthlyApprovals.waiting}
                                                </p>
                                                <p className="text-[10px] font-medium text-[var(--info)]">Menunggu TTD</p>
                                            </div>
                                            <div className="px-2 py-2 rounded-lg bg-[var(--neutral-bg)] border border-[var(--neutral-border)]">
                                                <p className="text-sm font-bold text-[var(--neutral)] tabular-nums">
                                                    {data.cleaning.monthlyApprovals.unopened}
                                                </p>
                                                <p className="text-[10px] font-medium text-[var(--neutral)]">Belum Dibuka</p>
                                            </div>
                                        </div>
                                    </div>

                                    {/* Ruangan belum selesai hari ini */}
                                    <div>
                                        <div className="flex items-center justify-between mb-2">
                                            <h3 className="emp-eyebrow">Ruangan Belum Selesai Hari Ini</h3>
                                            {data.cleaning.todayPendingRooms > 6 && (
                                                <span className="text-[11px] text-[var(--text-muted)]">
                                                    Menampilkan 6 dari {data.cleaning.todayPendingRooms}
                                                </span>
                                            )}
                                        </div>
                                        {data.cleaning.todayPendingRoomSamples.length === 0 ? (
                                            <div className="flex items-center gap-2 p-3 rounded-xl bg-[var(--success-bg)] border border-[var(--success-border)] text-xs font-medium text-[var(--success)]">
                                                <CheckCircle2 className="w-4 h-4 shrink-0" />
                                                <span>Seluruh ruangan aktif sudah selesai diperiksa hari ini.</span>
                                            </div>
                                        ) : (
                                            <ul className="divide-y divide-[var(--border)] border border-[var(--border)] rounded-xl overflow-hidden">
                                                {data.cleaning.todayPendingRoomSamples.map((room) => (
                                                    <li
                                                        key={room.roomId}
                                                        className="px-3.5 py-2.5 flex items-center justify-between gap-3 bg-[var(--card)] text-xs"
                                                    >
                                                        <span className="font-medium text-[var(--text-primary)] truncate">
                                                            {room.roomName}
                                                        </span>
                                                        {room.hasChecklist ? (
                                                            <span className="inline-flex items-center gap-2 shrink-0 text-[var(--text-muted)]">
                                                                <span className="tabular-nums">
                                                                    {room.completedItems}/{room.decidableItems} item
                                                                </span>
                                                                <StatusBadge tone="warning">{room.percent}%</StatusBadge>
                                                            </span>
                                                        ) : (
                                                            <StatusBadge tone="neutral">Belum mulai</StatusBadge>
                                                        )}
                                                    </li>
                                                ))}
                                            </ul>
                                        )}
                                    </div>
                                </div>

                                <div className="px-5 py-3 bg-[var(--secondary)]/50 border-t border-[var(--border)] flex flex-wrap items-center gap-2">
                                    <Link href="/ga/cleaning/recap" className="btn btn-secondary btn-sm">
                                        <CalendarDays className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                                        Rekap Ruangan
                                    </Link>
                                    <Link href="/ga/cleaning/approvals" className="btn btn-secondary btn-sm">
                                        <FileCheck2 className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                                        Tanda Tangan
                                    </Link>
                                    <Link href="/ga/cleaning/holidays" className="btn btn-secondary btn-sm">
                                        <CalendarOff className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                                        Hari Libur
                                    </Link>
                                    {data.capabilities.canManageCleaning && (
                                        <Link href="/ga/cleaning/settings" className="btn btn-secondary btn-sm">
                                            <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                                            Pengaturan
                                        </Link>
                                    )}
                                </div>
                            </section>
                        )}

                        {/* ─── PANEL KANAN: INSPEKSI PERALATAN ─── */}
                        {data.equipment && (
                            <section
                                aria-labelledby="hub-equipment-heading"
                                className="bg-[var(--card)] border border-[var(--border)] rounded-2xl overflow-hidden shadow-sm flex flex-col"
                            >
                                <div className="px-5 py-4 border-b border-[var(--border)] flex items-start justify-between gap-3">
                                    <div className="flex items-start gap-3 min-w-0">
                                        <div className="w-10 h-10 rounded-xl bg-[var(--accent)] text-[var(--accent-foreground)] flex items-center justify-center shrink-0">
                                            <Wrench className="w-5 h-5" aria-hidden="true" />
                                        </div>
                                        <div className="min-w-0">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <h2
                                                    id="hub-equipment-heading"
                                                    className="text-base font-bold text-[var(--text-primary)]"
                                                >
                                                    Inspeksi Peralatan
                                                </h2>
                                                <StatusBadge
                                                    tone={
                                                        data.equipment.activeStatusCounts.pendingActionTotal > 0
                                                            ? "warning"
                                                            : "success"
                                                    }
                                                >
                                                    {data.equipment.activeStatusCounts.pendingActionTotal > 0
                                                        ? `${data.equipment.activeStatusCounts.pendingActionTotal} antrean aktif`
                                                        : "Semua beres"}
                                                </StatusBadge>
                                            </div>
                                            <p className="text-xs text-[var(--text-muted)] mt-0.5">
                                                {data.equipment.totalActiveUnits} unit alat ·{" "}
                                                {data.equipment.totalProducts} produk ·{" "}
                                                {data.equipment.activeAssignmentsCount} penugasan
                                            </p>
                                        </div>
                                    </div>
                                    <Link
                                        href="/ga/equipment/recap"
                                        className="text-xs font-semibold text-[var(--accent-foreground)] hover:underline inline-flex items-center gap-1 shrink-0 mt-1"
                                    >
                                        Buka Rekap
                                        <ArrowRight className="w-3.5 h-3.5" />
                                    </Link>
                                </div>

                                <div className="p-5 space-y-5 flex-1">
                                    {/* 4 Kartu Status Alur — seragam dengan kartu ringkasan di /ga/tickets */}
                                    <div>
                                        <span className="emp-eyebrow block mb-2">
                                            Status Alur Inspeksi Peralatan (Klik untuk Filter)
                                        </span>
                                        <div className="grid grid-cols-2 gap-3">
                                            <Link
                                                href="/ga/equipment/recap?status=OPEN"
                                                className="p-3.5 rounded-xl bg-[var(--secondary)]/60 border border-[var(--border)] hover:border-[var(--primary)]/40 transition-colors"
                                            >
                                                <p className="text-[11px] font-semibold text-[var(--warning)] uppercase">
                                                    Berjalan (Operator)
                                                </p>
                                                <p className="text-2xl font-extrabold text-[var(--text-primary)] mt-1 tabular-nums">
                                                    {data.equipment.activeStatusCounts.open}
                                                </p>
                                                <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                                                    belum diajukan QC
                                                </p>
                                            </Link>

                                            <Link
                                                href="/ga/equipment/recap?status=SUBMITTED"
                                                className="p-3.5 rounded-xl bg-[var(--secondary)]/60 border border-[var(--border)] hover:border-[var(--primary)]/40 transition-colors"
                                            >
                                                <p className="text-[11px] font-semibold text-[var(--info)] uppercase">
                                                    Verifikasi QC
                                                </p>
                                                <p className="text-2xl font-extrabold text-[var(--text-primary)] mt-1 tabular-nums">
                                                    {data.equipment.activeStatusCounts.submitted}
                                                </p>
                                                <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                                                    butuh pemeriksaan QC
                                                </p>
                                            </Link>

                                            <Link
                                                href="/ga/equipment/recap?status=DONE"
                                                className="p-3.5 rounded-xl bg-[var(--secondary)]/60 border border-[var(--border)] hover:border-[var(--primary)]/40 transition-colors"
                                            >
                                                <p className="text-[11px] font-semibold text-[var(--warning)] uppercase">
                                                    Menunggu Approval
                                                </p>
                                                <p className="text-2xl font-extrabold text-[var(--text-primary)] mt-1 tabular-nums">
                                                    {data.equipment.activeStatusCounts.done}
                                                </p>
                                                <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                                                    siap disetujui atasan
                                                </p>
                                            </Link>

                                            <Link
                                                href="/ga/equipment/recap?status=APPROVED"
                                                className="p-3.5 rounded-xl bg-[var(--secondary)]/60 border border-[var(--border)] hover:border-[var(--primary)]/40 transition-colors"
                                            >
                                                <p className="text-[11px] font-semibold text-[var(--success)] uppercase">
                                                    Selesai Hari Ini
                                                </p>
                                                <p className="text-2xl font-extrabold text-[var(--text-primary)] mt-1 tabular-nums">
                                                    {data.equipment.activeStatusCounts.approvedToday}
                                                </p>
                                                <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                                                    {data.equipment.monthApprovedCount} selesai bulan ini
                                                </p>
                                            </Link>
                                        </div>
                                    </div>

                                    {/* Daftar antrean peralatan terbaru */}
                                    <div>
                                        <div className="flex items-center justify-between mb-2">
                                            <h3 className="emp-eyebrow">Inspeksi Peralatan Butuh Tindak Lanjut</h3>
                                            {data.equipment.activeStatusCounts.pendingActionTotal > 6 && (
                                                <span className="text-[11px] text-[var(--text-muted)]">
                                                    Menampilkan 6 terbaru
                                                </span>
                                            )}
                                        </div>
                                        {data.equipment.pendingInspections.length === 0 ? (
                                            <div className="flex items-center gap-2 p-3 rounded-xl bg-[var(--success-bg)] border border-[var(--success-border)] text-xs font-medium text-[var(--success)]">
                                                <CheckCircle2 className="w-4 h-4 shrink-0" />
                                                <span>
                                                    Tidak ada inspeksi peralatan yang menunggu verifikasi atau persetujuan.
                                                </span>
                                            </div>
                                        ) : (
                                            <ul className="divide-y divide-[var(--border)] border border-[var(--border)] rounded-xl overflow-hidden">
                                                {data.equipment.pendingInspections.map((item) => {
                                                    const st = EQUIPMENT_STATUS_META[item.status];
                                                    return (
                                                        <li key={item.id}>
                                                            <Link
                                                                href={`/ga/equipment/recap?status=${item.status}&unitId=${encodeURIComponent(item.unitId)}`}
                                                                className="px-3.5 py-2.5 flex items-center justify-between gap-3 bg-[var(--card)] hover:bg-[var(--secondary)]/60 transition-colors text-xs"
                                                            >
                                                                <div className="min-w-0">
                                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                                        <span className="font-semibold text-[var(--text-primary)] truncate">
                                                                            {item.unitName}
                                                                        </span>
                                                                        <EquipmentCompanyBadge
                                                                            company={item.company}
                                                                            isSharedBoth={item.isSharedBoth}
                                                                            companies={item.companies}
                                                                        />
                                                                    </div>
                                                                    <p className="text-[11px] text-[var(--text-muted)] mt-0.5 flex items-center gap-1.5">
                                                                        <span>{item.starterName}</span>
                                                                        <span>·</span>
                                                                        <span className="inline-flex items-center gap-0.5">
                                                                            <Clock className="w-3 h-3" />
                                                                            {formatWibShortDateTime(item.createdAt)}
                                                                        </span>
                                                                    </p>
                                                                </div>
                                                                <StatusBadge tone={st.tone} className="shrink-0">
                                                                    {st.label}
                                                                </StatusBadge>
                                                            </Link>
                                                        </li>
                                                    );
                                                })}
                                            </ul>
                                        )}
                                    </div>
                                </div>

                                <div className="px-5 py-3 bg-[var(--secondary)]/50 border-t border-[var(--border)] flex flex-wrap items-center gap-2">
                                    <Link href="/ga/equipment/recap" className="btn btn-secondary btn-sm">
                                        <Wrench className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                                        Rekap Peralatan
                                    </Link>
                                    {data.capabilities.canManageEquipment && (
                                        <Link href="/ga/equipment/settings" className="btn btn-secondary btn-sm">
                                            <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                                            Pengaturan Peralatan
                                        </Link>
                                    )}
                                </div>
                            </section>
                        )}
                    </div>

                    {/* ─── STRIP BAWAH: AKUN OUTSOURCE (LINTAS INSPEKSI) ─── */}
                    {data.outsource && (
                        <section
                            aria-labelledby="hub-outsource-heading"
                            className="bg-[var(--card)] border border-[var(--border)] rounded-2xl p-5 shadow-sm flex flex-col md:flex-row md:items-center md:justify-between gap-4"
                        >
                            <div className="space-y-2.5 min-w-0">
                                <div className="flex items-start gap-3">
                                    <div className="w-10 h-10 rounded-xl bg-[var(--accent)] text-[var(--accent-foreground)] flex items-center justify-center shrink-0">
                                        <Users className="w-5 h-5" aria-hidden="true" />
                                    </div>
                                    <div>
                                        <h2
                                            id="hub-outsource-heading"
                                            className="text-base font-bold text-[var(--text-primary)]"
                                        >
                                            Akun Outsource (Lintas Inspeksi)
                                        </h2>
                                        <p className="text-xs text-[var(--text-muted)] mt-0.5">
                                            Satu pusat pengelolaan hak akses petugas outsource untuk modul Inspeksi Ruangan maupun Inspeksi Peralatan.
                                        </p>
                                    </div>
                                </div>

                                <div className="flex flex-wrap items-center gap-2">
                                    <StatusBadge tone="success">
                                        {data.outsource.activeAccounts} aktif dari {data.outsource.totalAccounts} akun
                                    </StatusBadge>
                                    <StatusBadge tone="neutral">
                                        Ruangan saja: {data.outsource.cleaningOnlyCount}
                                    </StatusBadge>
                                    <StatusBadge tone="neutral">
                                        Peralatan saja: {data.outsource.equipmentOnlyCount}
                                    </StatusBadge>
                                    <StatusBadge tone="info">
                                        Keduanya: {data.outsource.bothModulesCount}
                                    </StatusBadge>
                                    {data.outsource.noModuleCount > 0 && (
                                        <StatusBadge tone="warning">
                                            Belum diberi modul: {data.outsource.noModuleCount}
                                        </StatusBadge>
                                    )}
                                </div>
                            </div>

                            <Link
                                href="/ga/outsource-users"
                                className="btn btn-primary btn-sm shrink-0 self-start md:self-center"
                            >
                                Kelola Akun Outsource
                                <ArrowRight className="w-4 h-4" />
                            </Link>
                        </section>
                    )}
                </div>
            )}
        </div>
    );
}
