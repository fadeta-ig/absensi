"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
    AlertTriangle,
    ArrowRight,
    Building2,
    CalendarDays,
    CalendarOff,
    CheckCircle2,
    Clock,
    FileCheck2,
    Loader2,
    Mail,
    RefreshCw,
    SlidersHorizontal,
    Users,
    Wrench,
} from "lucide-react";
import InspectionPageHeader from "@/features/ga/components/inspections/InspectionPageHeader";
import { EquipmentCompanyBadge } from "@/components/equipment/EquipmentStatusBadge";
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
    { label: string; badgeClass: string }
> = {
    OPEN: {
        label: "Berjalan",
        badgeClass:
            "bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-300",
    },
    SUBMITTED: {
        label: "Menunggu Verifikasi QC",
        badgeClass:
            "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300",
    },
    DONE: {
        label: "Menunggu Approval",
        badgeClass:
            "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300",
    },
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
        <div className="max-w-6xl mx-auto">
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
                                    <Loader2 className="h-4 w-4 animate-spin" />
                                ) : (
                                    <Mail className="h-4 w-4" />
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
                            <RefreshCw
                                className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`}
                            />
                            Segarkan
                        </button>
                    </>
                }
            />

            {loading && (
                <div className="flex flex-col items-center justify-center py-20 gap-3 text-[var(--text-muted)]">
                    <Loader2 className="h-8 w-8 animate-spin text-[var(--primary)]" />
                    <p className="text-sm">Memuat ringkasan inspeksi ruangan dan peralatan...</p>
                </div>
            )}

            {!loading && forbidden && (
                <div className="card p-8 text-center">
                    <AlertTriangle className="h-8 w-8 text-amber-500 mx-auto mb-2" />
                    <h2 className="text-base font-semibold text-[var(--text-primary)]">
                        Ringkasan inspeksi belum tersedia untuk akun Anda
                    </h2>
                    <p className="text-sm text-[var(--text-muted)] mt-1 max-w-md mx-auto">
                        Halaman ini hanya tersedia untuk Admin GA atau atasan pemantau yang ditunjuk.
                    </p>
                </div>
            )}

            {!loading && error && !forbidden && (
                <div className="p-6 rounded-xl border border-[var(--destructive-border)] bg-[var(--destructive-bg)] text-center">
                    <AlertTriangle className="h-6 w-6 text-[var(--destructive)] mx-auto mb-2" />
                    <p className="text-sm text-[var(--destructive)] font-medium">{error}</p>
                    <button
                        type="button"
                        onClick={() => void fetchSummary(false)}
                        className="btn btn-secondary btn-sm mt-3"
                    >
                        Coba Lagi
                    </button>
                </div>
            )}

            {!loading && !error && !forbidden && data && (
                <div className="space-y-6">
                    {/* Strip konteks tanggal & periode WIB */}
                    <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-xl bg-[var(--card)] border border-[var(--border)] text-xs text-[var(--text-muted)]">
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                            <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
                                <CalendarDays className="h-3.5 w-3.5 text-[var(--primary)]" />
                                {formatWibDateLong(data.todayWib)} (WIB)
                            </span>
                            <span>Periode bulanan: {formatMonthLong(data.monthWib)}</span>
                        </div>
                        <div className="flex items-center gap-3">
                            <span className="inline-flex items-center gap-1.5">
                                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                                Inspeksi Ruangan
                            </span>
                            <span className="inline-flex items-center gap-1.5">
                                <span className="w-2 h-2 rounded-full bg-amber-500" />
                                Inspeksi Peralatan
                            </span>
                        </div>
                    </div>

                    {/* Grid 2-kolom berdampingan: Ruangan vs Peralatan */}
                    <div
                        className={`grid grid-cols-1 gap-6 ${
                            showBothColumns ? "xl:grid-cols-2" : ""
                        }`}
                    >
                        {/* ─── PANEL KIRI: INSPEKSI RUANGAN & KEBERSIHAN ─── */}
                        {data.cleaning && (
                            <section
                                aria-labelledby="hub-cleaning-heading"
                                className="card overflow-hidden flex flex-col border-t-4 border-t-emerald-500"
                            >
                                <div className="p-5 border-b border-[var(--border)] flex items-start justify-between gap-3">
                                    <div className="min-w-0">
                                        <div className="flex flex-wrap items-center gap-2 mb-1">
                                            <span className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 shrink-0">
                                                <Building2 className="h-4 w-4" />
                                            </span>
                                            <h2
                                                id="hub-cleaning-heading"
                                                className="text-lg font-bold text-[var(--text-primary)]"
                                            >
                                                Inspeksi Ruangan
                                            </h2>
                                            {data.cleaning.isFreeDay ? (
                                                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                                                    Hari Libur
                                                </span>
                                            ) : (
                                                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300">
                                                    Hari Kerja
                                                </span>
                                            )}
                                        </div>
                                        <p className="text-xs text-[var(--text-muted)]">
                                            {data.cleaning.totalActiveRooms} ruangan aktif ·{" "}
                                            {data.cleaning.totalTemplates} template ·{" "}
                                            {data.cleaning.activeAssignmentsCount} penugasan aktif
                                        </p>
                                    </div>
                                    <Link
                                        href="/ga/cleaning/recap"
                                        className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:underline shrink-0"
                                    >
                                        Buka Rekap
                                        <ArrowRight className="h-3.5 w-3.5" />
                                    </Link>
                                </div>

                                <div className="p-5 space-y-5 flex-1">
                                    {/* Progress hari ini */}
                                    <div>
                                        <div className="flex items-baseline justify-between gap-2 mb-2">
                                            <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                                                Progres Kebersihan Hari Ini
                                            </span>
                                            <span className="text-sm font-bold text-emerald-700 dark:text-emerald-300">
                                                {data.cleaning.todayCompletedRooms} /{" "}
                                                {data.cleaning.totalActiveRooms} ruangan (
                                                {data.cleaning.todayCompletionPercent}%)
                                            </span>
                                        </div>
                                        <div className="h-2.5 w-full rounded-full bg-[var(--secondary)] overflow-hidden">
                                            <div
                                                className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                                                style={{
                                                    width: `${data.cleaning.todayCompletionPercent}%`,
                                                }}
                                            />
                                        </div>
                                        {data.cleaning.isFreeDay && (
                                            <p className="text-xs text-amber-700 dark:text-amber-300 mt-2">
                                                {data.cleaning.freeDayReason} — ruangan bebas paraf
                                                harian hari ini.
                                            </p>
                                        )}
                                    </div>

                                    {/* 3 KPI ringkas */}
                                    <div className="grid grid-cols-3 gap-2.5">
                                        <div className="p-3 rounded-lg bg-[var(--secondary)]/60 border border-[var(--border)]">
                                            <p className="text-[11px] text-[var(--text-muted)]">
                                                Belum Selesai
                                            </p>
                                            <p className="text-xl font-bold text-[var(--text-primary)] mt-0.5">
                                                {data.cleaning.todayPendingRooms}
                                            </p>
                                            <p className="text-[11px] text-[var(--text-muted)]">
                                                ruangan hari ini
                                            </p>
                                        </div>
                                        <div className="p-3 rounded-lg bg-[var(--secondary)]/60 border border-[var(--border)]">
                                            <p className="text-[11px] text-[var(--text-muted)]">
                                                Paraf Harian
                                            </p>
                                            <p className="text-xl font-bold text-[var(--text-primary)] mt-0.5">
                                                {data.cleaning.todayParafCompleted}
                                                <span className="text-xs font-normal text-[var(--text-muted)]">
                                                    /{data.cleaning.todayParafExpected}
                                                </span>
                                            </p>
                                            <p className="text-[11px] text-[var(--text-muted)]">
                                                paraf tercatat
                                            </p>
                                        </div>
                                        <Link
                                            href="/ga/cleaning/recap"
                                            className="p-3 rounded-lg bg-[var(--secondary)]/60 border border-[var(--border)] hover:border-emerald-400 transition-colors"
                                        >
                                            <p className="text-[11px] text-[var(--text-muted)]">
                                                Usulan Kunci
                                            </p>
                                            <p className="text-xl font-bold text-[var(--text-primary)] mt-0.5">
                                                {data.cleaning.unavailableCandidatesCount}
                                            </p>
                                            <p className="text-[11px] text-[var(--text-muted)]">
                                                item ≥5 hari
                                            </p>
                                        </Link>
                                    </div>

                                    {/* Tanda tangan bulanan */}
                                    <div className="p-3.5 rounded-lg border border-[var(--border)] bg-[var(--background)]/50">
                                        <div className="flex items-center justify-between gap-2 mb-2.5">
                                            <span className="text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                                                <FileCheck2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                                                Tanda Tangan Bulanan ({formatMonthLong(data.cleaning.monthlyApprovals.monthWib)})
                                            </span>
                                            <Link
                                                href="/ga/cleaning/approvals"
                                                className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 hover:underline"
                                            >
                                                Kelola →
                                            </Link>
                                        </div>
                                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                                            <div className="px-2 py-1.5 rounded-md bg-emerald-50 dark:bg-emerald-950/40">
                                                <p className="text-sm font-bold text-emerald-700 dark:text-emerald-300">
                                                    {data.cleaning.monthlyApprovals.complete}
                                                </p>
                                                <p className="text-[10px] text-emerald-800/80 dark:text-emerald-300/80">
                                                    Lengkap
                                                </p>
                                            </div>
                                            <div className="px-2 py-1.5 rounded-md bg-amber-50 dark:bg-amber-950/40">
                                                <p className="text-sm font-bold text-amber-700 dark:text-amber-300">
                                                    {data.cleaning.monthlyApprovals.partial}
                                                </p>
                                                <p className="text-[10px] text-amber-800/80 dark:text-amber-300/80">
                                                    Sebagian
                                                </p>
                                            </div>
                                            <div className="px-2 py-1.5 rounded-md bg-blue-50 dark:bg-blue-950/40">
                                                <p className="text-sm font-bold text-blue-700 dark:text-blue-300">
                                                    {data.cleaning.monthlyApprovals.waiting}
                                                </p>
                                                <p className="text-[10px] text-blue-800/80 dark:text-blue-300/80">
                                                    Menunggu TTD
                                                </p>
                                            </div>
                                            <div className="px-2 py-1.5 rounded-md bg-[var(--secondary)]">
                                                <p className="text-sm font-bold text-[var(--text-primary)]">
                                                    {data.cleaning.monthlyApprovals.unopened}
                                                </p>
                                                <p className="text-[10px] text-[var(--text-muted)]">
                                                    Belum Dibuka
                                                </p>
                                            </div>
                                        </div>
                                    </div>

                                    {/* Daftar ruangan belum selesai hari ini */}
                                    <div>
                                        <div className="flex items-center justify-between mb-2">
                                            <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                                                Ruangan Belum Selesai Hari Ini
                                            </h3>
                                            {data.cleaning.todayPendingRooms > 6 && (
                                                <span className="text-[11px] text-[var(--text-muted)]">
                                                    Menampilkan 6 dari{" "}
                                                    {data.cleaning.todayPendingRooms}
                                                </span>
                                            )}
                                        </div>
                                        {data.cleaning.todayPendingRoomSamples.length === 0 ? (
                                            <div className="flex items-center gap-2 p-3 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-800/50 text-xs text-emerald-800 dark:text-emerald-300">
                                                <CheckCircle2 className="h-4 w-4 shrink-0" />
                                                <span>
                                                    Seluruh ruangan aktif sudah selesai diperiksa
                                                    hari ini.
                                                </span>
                                            </div>
                                        ) : (
                                            <ul className="divide-y divide-[var(--border)] border border-[var(--border)] rounded-lg overflow-hidden">
                                                {data.cleaning.todayPendingRoomSamples.map(
                                                    (room) => (
                                                        <li
                                                            key={room.roomId}
                                                            className="px-3 py-2 flex items-center justify-between gap-3 bg-[var(--card)] text-xs"
                                                        >
                                                            <span className="font-medium text-[var(--text-primary)] truncate">
                                                                {room.roomName}
                                                            </span>
                                                            {room.hasChecklist ? (
                                                                <span className="inline-flex items-center gap-2 shrink-0 text-[var(--text-muted)]">
                                                                    <span>
                                                                        {room.completedItems}/
                                                                        {room.decidableItems} item
                                                                    </span>
                                                                    <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300 font-semibold">
                                                                        {room.percent}%
                                                                    </span>
                                                                </span>
                                                            ) : (
                                                                <span className="px-1.5 py-0.5 rounded bg-[var(--secondary)] text-[var(--text-muted)] shrink-0">
                                                                    Belum mulai
                                                                </span>
                                                            )}
                                                        </li>
                                                    )
                                                )}
                                            </ul>
                                        )}
                                    </div>
                                </div>

                                {/* Footer pintasan Ruangan */}
                                <div className="px-5 py-3 bg-[var(--secondary)]/40 border-t border-[var(--border)] flex flex-wrap items-center gap-2">
                                    <Link
                                        href="/ga/cleaning/recap"
                                        className="btn btn-secondary btn-sm text-xs"
                                    >
                                        <CalendarDays className="h-3.5 w-3.5 text-emerald-600" />
                                        Rekap Ruangan
                                    </Link>
                                    <Link
                                        href="/ga/cleaning/approvals"
                                        className="btn btn-secondary btn-sm text-xs"
                                    >
                                        <FileCheck2 className="h-3.5 w-3.5 text-emerald-600" />
                                        Tanda Tangan
                                    </Link>
                                    <Link
                                        href="/ga/cleaning/holidays"
                                        className="btn btn-secondary btn-sm text-xs"
                                    >
                                        <CalendarOff className="h-3.5 w-3.5 text-emerald-600" />
                                        Hari Libur
                                    </Link>
                                    {data.capabilities.canManageCleaning && (
                                        <Link
                                            href="/ga/cleaning/settings"
                                            className="btn btn-secondary btn-sm text-xs"
                                        >
                                            <SlidersHorizontal className="h-3.5 w-3.5 text-emerald-600" />
                                            Pengaturan
                                        </Link>
                                    )}
                                </div>
                            </section>
                        )}

                        {/* ─── PANEL KANAN: INSPEKSI PERALATAN PRODUKSI ─── */}
                        {data.equipment && (
                            <section
                                aria-labelledby="hub-equipment-heading"
                                className="card overflow-hidden flex flex-col border-t-4 border-t-amber-500"
                            >
                                <div className="p-5 border-b border-[var(--border)] flex items-start justify-between gap-3">
                                    <div className="min-w-0">
                                        <div className="flex flex-wrap items-center gap-2 mb-1">
                                            <span className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 shrink-0">
                                                <Wrench className="h-4 w-4" />
                                            </span>
                                            <h2
                                                id="hub-equipment-heading"
                                                className="text-lg font-bold text-[var(--text-primary)]"
                                            >
                                                Inspeksi Peralatan
                                            </h2>
                                            {data.equipment.activeStatusCounts.pendingActionTotal >
                                            0 ? (
                                                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                                                    {
                                                        data.equipment.activeStatusCounts
                                                            .pendingActionTotal
                                                    }{" "}
                                                    antrean aktif
                                                </span>
                                            ) : (
                                                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300">
                                                    Semua beres
                                                </span>
                                            )}
                                        </div>
                                        <p className="text-xs text-[var(--text-muted)]">
                                            {data.equipment.totalActiveUnits} unit alat ·{" "}
                                            {data.equipment.totalProducts} produk ·{" "}
                                            {data.equipment.activeAssignmentsCount} penugasan aktif
                                        </p>
                                    </div>
                                    <Link
                                        href="/ga/equipment/recap"
                                        className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 dark:text-amber-300 hover:underline shrink-0"
                                    >
                                        Buka Rekap
                                        <ArrowRight className="h-3.5 w-3.5" />
                                    </Link>
                                </div>

                                <div className="p-5 space-y-5 flex-1">
                                    {/* 4 Kartu Status Alur Alat (clickable filter ke /ga/equipment/recap) */}
                                    <div>
                                        <span className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-2">
                                            Status Alur Inspeksi Peralatan (Klik untuk Filter)
                                        </span>
                                        <div className="grid grid-cols-2 gap-2.5">
                                            <Link
                                                href="/ga/equipment/recap?status=OPEN"
                                                className="p-3 rounded-lg bg-yellow-50/70 dark:bg-yellow-950/25 border border-yellow-200/80 dark:border-yellow-900/50 hover:border-yellow-400 transition-colors"
                                            >
                                                <p className="text-[11px] font-medium text-yellow-800 dark:text-yellow-300">
                                                    Berjalan (Operator)
                                                </p>
                                                <p className="text-2xl font-bold text-yellow-900 dark:text-yellow-200 mt-0.5">
                                                    {data.equipment.activeStatusCounts.open}
                                                </p>
                                                <p className="text-[11px] text-yellow-800/75 dark:text-yellow-300/75">
                                                    belum diajukan QC
                                                </p>
                                            </Link>

                                            <Link
                                                href="/ga/equipment/recap?status=SUBMITTED"
                                                className="p-3 rounded-lg bg-blue-50/70 dark:bg-blue-950/25 border border-blue-200/80 dark:border-blue-900/50 hover:border-blue-400 transition-colors"
                                            >
                                                <p className="text-[11px] font-medium text-blue-800 dark:text-blue-300">
                                                    Menunggu Verifikasi QC
                                                </p>
                                                <p className="text-2xl font-bold text-blue-900 dark:text-blue-200 mt-0.5">
                                                    {data.equipment.activeStatusCounts.submitted}
                                                </p>
                                                <p className="text-[11px] text-blue-800/75 dark:text-blue-300/75">
                                                    butuh pemeriksaan QC
                                                </p>
                                            </Link>

                                            <Link
                                                href="/ga/equipment/recap?status=DONE"
                                                className="p-3 rounded-lg bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200/80 dark:border-amber-900/50 hover:border-amber-400 transition-colors"
                                            >
                                                <p className="text-[11px] font-medium text-amber-800 dark:text-amber-300">
                                                    Menunggu Approval
                                                </p>
                                                <p className="text-2xl font-bold text-amber-900 dark:text-amber-200 mt-0.5">
                                                    {data.equipment.activeStatusCounts.done}
                                                </p>
                                                <p className="text-[11px] text-amber-800/75 dark:text-amber-300/75">
                                                    siap disetujui atasan
                                                </p>
                                            </Link>

                                            <Link
                                                href="/ga/equipment/recap?status=APPROVED"
                                                className="p-3 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200/80 dark:border-emerald-900/50 hover:border-emerald-400 transition-colors"
                                            >
                                                <p className="text-[11px] font-medium text-emerald-800 dark:text-emerald-300">
                                                    Selesai Hari Ini
                                                </p>
                                                <p className="text-2xl font-bold text-emerald-900 dark:text-emerald-200 mt-0.5">
                                                    {
                                                        data.equipment.activeStatusCounts
                                                            .approvedToday
                                                    }
                                                </p>
                                                <p className="text-[11px] text-emerald-800/75 dark:text-emerald-300/75">
                                                    {data.equipment.monthApprovedCount} selesai
                                                    bulan ini
                                                </p>
                                            </Link>
                                        </div>
                                    </div>

                                    {/* Daftar antrean peralatan terbaru */}
                                    <div>
                                        <div className="flex items-center justify-between mb-2">
                                            <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                                                Inspeksi Peralatan Butuh Tindak Lanjut
                                            </h3>
                                            {data.equipment.activeStatusCounts.pendingActionTotal >
                                                6 && (
                                                <span className="text-[11px] text-[var(--text-muted)]">
                                                    Menampilkan 6 terbaru
                                                </span>
                                            )}
                                        </div>
                                        {data.equipment.pendingInspections.length === 0 ? (
                                            <div className="flex items-center gap-2 p-3 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-800/50 text-xs text-emerald-800 dark:text-emerald-300">
                                                <CheckCircle2 className="h-4 w-4 shrink-0" />
                                                <span>
                                                    Tidak ada inspeksi peralatan yang menunggu
                                                    verifikasi atau persetujuan.
                                                </span>
                                            </div>
                                        ) : (
                                            <ul className="divide-y divide-[var(--border)] border border-[var(--border)] rounded-lg overflow-hidden">
                                                {data.equipment.pendingInspections.map((item) => {
                                                    const st = EQUIPMENT_STATUS_META[item.status];
                                                    return (
                                                        <li key={item.id}>
                                                            <Link
                                                                href={`/ga/equipment/recap?status=${item.status}&unitId=${encodeURIComponent(item.unitId)}`}
                                                                className="px-3 py-2.5 flex items-center justify-between gap-3 bg-[var(--card)] hover:bg-[var(--secondary)]/60 transition-colors text-xs"
                                                            >
                                                                <div className="min-w-0">
                                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                                        <span className="font-semibold text-[var(--text-primary)] truncate">
                                                                            {item.unitName}
                                                                        </span>
                                                                        <EquipmentCompanyBadge
                                                                            company={item.company}
                                                                            isSharedBoth={
                                                                                item.isSharedBoth
                                                                            }
                                                                            companies={
                                                                                item.companies
                                                                            }
                                                                        />
                                                                    </div>
                                                                    <p className="text-[11px] text-[var(--text-muted)] mt-0.5 flex items-center gap-1.5">
                                                                        <span>
                                                                            {item.starterName}
                                                                        </span>
                                                                        <span>·</span>
                                                                        <span className="inline-flex items-center gap-0.5">
                                                                            <Clock className="h-3 w-3" />
                                                                            {formatWibShortDateTime(
                                                                                item.createdAt
                                                                            )}
                                                                        </span>
                                                                    </p>
                                                                </div>
                                                                <span
                                                                    className={`px-2 py-0.5 rounded-full text-[11px] font-semibold shrink-0 ${st.badgeClass}`}
                                                                >
                                                                    {st.label}
                                                                </span>
                                                            </Link>
                                                        </li>
                                                    );
                                                })}
                                            </ul>
                                        )}
                                    </div>
                                </div>

                                {/* Footer pintasan Peralatan */}
                                <div className="px-5 py-3 bg-[var(--secondary)]/40 border-t border-[var(--border)] flex flex-wrap items-center gap-2">
                                    <Link
                                        href="/ga/equipment/recap"
                                        className="btn btn-secondary btn-sm text-xs"
                                    >
                                        <Wrench className="h-3.5 w-3.5 text-amber-600" />
                                        Rekap Peralatan
                                    </Link>
                                    {data.capabilities.canManageEquipment && (
                                        <Link
                                            href="/ga/equipment/settings"
                                            className="btn btn-secondary btn-sm text-xs"
                                        >
                                            <SlidersHorizontal className="h-3.5 w-3.5 text-amber-600" />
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
                            className="card p-5 border-l-4 border-l-indigo-500 flex flex-col md:flex-row md:items-center md:justify-between gap-4"
                        >
                            <div className="space-y-2 min-w-0">
                                <div className="flex items-center gap-2">
                                    <span className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 shrink-0">
                                        <Users className="h-4 w-4" />
                                    </span>
                                    <div>
                                        <h2
                                            id="hub-outsource-heading"
                                            className="text-base font-bold text-[var(--text-primary)]"
                                        >
                                            Akun Outsource (Lintas Inspeksi)
                                        </h2>
                                        <p className="text-xs text-[var(--text-muted)]">
                                            Satu pusat pengelolaan hak akses petugas outsource
                                            untuk modul Inspeksi Ruangan maupun Inspeksi Peralatan.
                                        </p>
                                    </div>
                                </div>

                                <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                                    <span className="px-2.5 py-1 rounded-full bg-[var(--secondary)] text-[var(--text-primary)] font-semibold">
                                        {data.outsource.activeAccounts} aktif dari{" "}
                                        {data.outsource.totalAccounts} akun
                                    </span>
                                    <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300 font-medium">
                                        Ruangan saja: {data.outsource.cleaningOnlyCount}
                                    </span>
                                    <span className="px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300 font-medium">
                                        Peralatan saja: {data.outsource.equipmentOnlyCount}
                                    </span>
                                    <span className="px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-300 font-medium">
                                        Keduanya: {data.outsource.bothModulesCount}
                                    </span>
                                    {data.outsource.noModuleCount > 0 && (
                                        <span className="px-2.5 py-1 rounded-full bg-[var(--secondary)] text-[var(--text-muted)]">
                                            Belum diberi modul: {data.outsource.noModuleCount}
                                        </span>
                                    )}
                                </div>
                            </div>

                            <Link
                                href="/ga/outsource-users"
                                className="btn btn-primary btn-sm shrink-0 self-start md:self-center"
                            >
                                Kelola Akun Outsource
                                <ArrowRight className="h-4 w-4" />
                            </Link>
                        </section>
                    )}
                </div>
            )}
        </div>
    );
}
