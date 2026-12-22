"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
    AlertTriangle,
    ArrowLeft,
    ChevronRight,
    ClipboardCheck,
    Eye,
    RefreshCw,
    Search,
    X,
} from "lucide-react";
import { getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import EmptyState from "@/components/ui/EmptyState";
import FeedbackMessage from "@/components/ui/FeedbackMessage";
import ListSkeleton from "@/components/ui/ListSkeleton";
import PageHeader from "@/components/ui/PageHeader";
import MonitorEmployeeCard from "@/features/employee/components/myTasksMonitor/MonitorEmployeeCard";
import MonitorTaskDetailSheet, {
    type SelectedMonitorTask,
} from "@/features/employee/components/myTasksMonitor/MonitorTaskDetailSheet";
import {
    getAccuracyBarClass,
    getAccuracyTextClass,
    getCurrentWibMonth,
    monthRange,
    type PantauFocusCounts,
    type PantauFocusFilter,
    type PantauKinerjaRow,
    type PantauSummary,
    type PantauTaskItem,
    type PantauTunggakanBulan,
} from "@/features/employee/components/myTasksMonitor/helpers";

import { CAPA_INTERNAL_ENABLED } from "@/lib/constants/capaFeature";

type FocusTabKey = "" | PantauFocusFilter;
type SourceTabKey = "" | "APPOINTMENTS" | "OPERASIONAL" | "CAPA_INTERNAL";

const EMPTY_SUMMARY: PantauSummary = {
    totalEmployees: 0,
    totalTasks: 0,
    tepat: 0,
    overdue: 0,
    tunggakan: 0,
    onProgress: 0,
    awaitingVerification: 0,
    avgKetepatan: null,
};

const EMPTY_FOCUS_COUNTS: PantauFocusCounts = {
    all: 0,
    attention: 0,
    onProgress: 0,
    onTime: 0,
};

const FOCUS_TABS: Array<{ key: FocusTabKey; label: string; countKey: keyof PantauFocusCounts }> = [
    { key: "", label: "Semua", countKey: "all" },
    { key: "ATTENTION", label: "Perlu Perhatian", countKey: "attention" },
    { key: "ON_PROGRESS", label: "Berjalan", countKey: "onProgress" },
    { key: "ON_TIME", label: "Tepat 100%", countKey: "onTime" },
];

const SOURCE_TABS: Array<{ key: SourceTabKey; label: string }> = [
    { key: "", label: "Semua Sumber" },
    { key: "APPOINTMENTS", label: "E-Meeting" },
    { key: "OPERASIONAL", label: "Operasional" },
    ...(CAPA_INTERNAL_ENABLED ? [{ key: "CAPA_INTERNAL" as const, label: "CAPA Internal" }] : []),
];

export default function MeetingMonitorPage() {
    const router = useRouter();
    const [allowed, setAllowed] = useState<boolean | null>(null);
    const [month, setMonth] = useState<string>(() => getCurrentWibMonth());
    const [rows, setRows] = useState<PantauKinerjaRow[]>([]);
    const [summary, setSummary] = useState<PantauSummary>(EMPTY_SUMMARY);
    const [focusCounts, setFocusCounts] = useState<PantauFocusCounts>(EMPTY_FOCUS_COUNTS);
    const [tunggakanLalu, setTunggakanLalu] = useState<PantauTunggakanBulan[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [filterQ, setFilterQ] = useState("");
    const [debouncedQ, setDebouncedQ] = useState("");
    const [filterDivisi, setFilterDivisi] = useState("");
    const [sourceFilter, setSourceFilter] = useState<SourceTabKey>("");
    const [focusFilter, setFocusFilter] = useState<FocusTabKey>("");
    const [serverDivisions, setServerDivisions] = useState<string[]>([]);
    const [page, setPage] = useState(1);
    const [totalRows, setTotalRows] = useState(0);
    const [totalPages, setTotalPages] = useState(1);
    const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
    const [selectedTask, setSelectedTask] = useState<SelectedMonitorTask | null>(null);

    const capabilityCheckedRef = useRef(false);
    const requestSeqRef = useRef(0);
    const abortControllerRef = useRef<AbortController | null>(null);

    const load = useCallback(
        async (opts: {
            from: string;
            to: string;
            source: SourceTabKey;
            focus: FocusTabKey;
            pageNum: number;
            q: string;
            division: string;
            recheckCapability?: boolean;
        }) => {
            const seq = ++requestSeqRef.current;
            abortControllerRef.current?.abort();
            const controller = new AbortController();
            abortControllerRef.current = controller;

            setLoading(true);
            setError("");
            try {
                if (opts.recheckCapability || !capabilityCheckedRef.current) {
                    const capRes = await fetch("/api/my-tasks/capabilities", {
                        credentials: "same-origin",
                        signal: controller.signal,
                    });
                    if (!capRes.ok) {
                        throw new Error(
                            await getResponseErrorMessage(
                                capRes,
                                "Gagal memeriksa akses. Periksa koneksi Anda, lalu coba lagi."
                            )
                        );
                    }
                    const capJson = await capRes.json();
                    capabilityCheckedRef.current = true;
                    if (!capJson.data?.canMonitor) {
                        if (seq === requestSeqRef.current) {
                            setAllowed(false);
                            setLoading(false);
                        }
                        return;
                    }
                    if (seq === requestSeqRef.current) setAllowed(true);
                }

                const params = new URLSearchParams({
                    from: opts.from,
                    to: opts.to,
                    page: String(opts.pageNum),
                    limit: "10",
                });
                if (opts.source) params.set("source", opts.source);
                if (opts.focus) params.set("focus", opts.focus);
                if (opts.q.trim()) params.set("q", opts.q.trim());
                if (opts.division) params.set("division", opts.division);

                const res = await fetch(`/api/my-tasks/monitoring?${params.toString()}`, {
                    credentials: "same-origin",
                    signal: controller.signal,
                });
                if (res.status === 403) {
                    if (seq === requestSeqRef.current) {
                        setAllowed(false);
                        setLoading(false);
                    }
                    return;
                }
                if (!res.ok) {
                    throw new Error(
                        await getResponseErrorMessage(
                            res,
                            "Gagal memuat pantauan. Periksa koneksi Anda, lalu coba lagi."
                        )
                    );
                }

                const json = await res.json();
                if (seq !== requestSeqRef.current) return;

                const nextRows: PantauKinerjaRow[] = Array.isArray(json.data) ? json.data : [];
                setRows(nextRows);
                setTunggakanLalu(Array.isArray(json.tunggakanLalu) ? json.tunggakanLalu : []);
                setTotalRows(typeof json.total === "number" ? json.total : 0);
                setTotalPages(typeof json.totalPages === "number" ? json.totalPages : 1);
                if (typeof json.page === "number" && json.page !== opts.pageNum) {
                    setPage(json.page);
                }
                setServerDivisions(Array.isArray(json.divisions) ? json.divisions : []);
                setSummary(json.summary ?? EMPTY_SUMMARY);
                setFocusCounts(json.focusCounts ?? EMPTY_FOCUS_COUNTS);
            } catch (err) {
                if (err instanceof DOMException && err.name === "AbortError") return;
                if (seq !== requestSeqRef.current) return;
                reportClientError("MeetingMonitorPage", "Gagal memuat pantauan", err);
                setError(
                    err instanceof Error
                        ? err.message
                        : "Gagal memuat pantauan. Periksa koneksi Anda, lalu coba lagi."
                );
            } finally {
                if (seq === requestSeqRef.current) setLoading(false);
            }
        },
        []
    );

    useEffect(() => {
        if (filterQ === debouncedQ) return;
        const timer = setTimeout(() => {
            setDebouncedQ(filterQ);
            setPage(1);
        }, 300);
        return () => clearTimeout(timer);
    }, [filterQ, debouncedQ]);

    useEffect(() => {
        const { from, to } = monthRange(month);
        void load({
            from,
            to,
            source: sourceFilter,
            focus: focusFilter,
            pageNum: page,
            q: debouncedQ,
            division: filterDivisi,
        });
    }, [month, sourceFilter, focusFilter, page, debouncedQ, filterDivisi, load]);

    useEffect(() => {
        return () => {
            abortControllerRef.current?.abort();
        };
    }, []);

    const handleToggleExpand = useCallback((employeeId: string) => {
        setExpanded((prev) => {
            const next = new Set(prev);
            if (next.has(employeeId)) next.delete(employeeId);
            else next.add(employeeId);
            return next;
        });
    }, []);

    const handleOpenTaskDetail = useCallback(
        (employee: PantauKinerjaRow, task: PantauTaskItem) => {
            setSelectedTask({ employee, task });
        },
        []
    );

    const handleRefresh = useCallback(() => {
        const { from, to } = monthRange(month);
        void load({
            from,
            to,
            source: sourceFilter,
            focus: focusFilter,
            pageNum: page,
            q: debouncedQ,
            division: filterDivisi,
            recheckCapability: true,
        });
    }, [month, sourceFilter, focusFilter, page, debouncedQ, filterDivisi, load]);

    const handleResetFilters = useCallback(() => {
        setFilterQ("");
        setDebouncedQ("");
        setFilterDivisi("");
        setSourceFilter("");
        setFocusFilter("");
        setPage(1);
    }, []);

    const hasActiveFilters = Boolean(filterQ || filterDivisi || sourceFilter || focusFilter);

    if (allowed === false && !loading) {
        return (
            <div className="space-y-5">
                <button
                    type="button"
                    onClick={() => router.push("/employee/my-tasks")}
                    className="btn btn-secondary btn-sm min-h-[40px]"
                >
                    <ArrowLeft className="w-4 h-4" />
                    Kembali
                </button>
                <EmptyState
                    icon={Eye}
                    title="Anda belum bisa membuka halaman ini"
                    description="Halaman ini khusus pemantau yang ditunjuk WIG002. Minta WIG002 menunjuk Anda untuk membukanya."
                />
            </div>
        );
    }

    return (
        <div className="space-y-4">
            {/* Header halaman bergaya /employee/assets */}
            <PageHeader
                icon={Eye}
                title="Pantau Tugas"
                subtitle="Ketepatan & timeline penyelesaian tugas seluruh karyawan"
                action={
                    <>
                        <button
                            type="button"
                            onClick={() => router.push("/employee/my-tasks")}
                            className="btn btn-secondary btn-sm min-h-[38px]"
                            aria-label="Kembali ke Tugas Saya"
                        >
                            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Kembali</span>
                        </button>
                        <button
                            type="button"
                            onClick={handleRefresh}
                            disabled={loading}
                            className="btn btn-secondary btn-sm min-h-[38px]"
                            aria-label="Segarkan data pantauan"
                        >
                            <RefreshCw
                                className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`}
                                aria-hidden="true"
                            />
                            <span>Segarkan</span>
                        </button>
                    </>
                }
            />

            {/* Strip pengingat tunggakan bulan lalu */}
            {tunggakanLalu.length > 0 && (
                <section
                    className="rounded-2xl border border-[var(--warning-border)] bg-[var(--warning-bg)] p-3.5 space-y-2"
                    role="status"
                    aria-label="Tunggakan bulan sebelumnya"
                >
                    <p className="text-xs font-bold text-[var(--warning)] flex items-center gap-1.5">
                        <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>Masih ada tunggakan dari bulan sebelumnya yang belum tuntas:</span>
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                        {tunggakanLalu.map((t) => (
                            <button
                                key={t.month}
                                type="button"
                                onClick={() => {
                                    setMonth(t.month);
                                    setPage(1);
                                    setExpanded(new Set());
                                }}
                                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--warning-border)] bg-[var(--card)] px-3 py-1.5 min-h-[36px] text-[11px] font-semibold text-[var(--warning)] hover:opacity-90 transition-opacity"
                            >
                                <span>
                                    {t.label} · {t.taskCount} tugas ({t.employeeCount} karyawan)
                                </span>
                                <ChevronRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            </button>
                        ))}
                    </div>
                </section>
            )}

            {/* Ringkasan Eksekutif Periode */}
            {(!loading || summary.totalEmployees > 0) && (
                <section className="emp-surface p-4 space-y-3" aria-label="Ringkasan periode pantauan">
                    <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                            <p className="emp-eyebrow">Ringkasan Periode</p>
                            <p className="text-xs text-[var(--text-secondary)] mt-0.5 tabular-nums">
                                <strong className="font-semibold text-[var(--text-primary)]">
                                    {summary.totalEmployees}
                                </strong>{" "}
                                karyawan ·{" "}
                                <strong className="font-semibold text-[var(--text-primary)]">
                                    {summary.totalTasks}
                                </strong>{" "}
                                tugas aktif dinilai
                            </p>
                        </div>
                        <div className="text-right shrink-0">
                            <p
                                className={`text-2xl font-extrabold leading-none tabular-nums ${getAccuracyTextClass(
                                    summary.avgKetepatan
                                )}`}
                            >
                                {summary.avgKetepatan === null ? "-" : `${summary.avgKetepatan}%`}
                            </p>
                            <p className="text-[10px] font-medium text-[var(--text-muted)] mt-0.5">
                                Rata-rata Ketepatan
                            </p>
                        </div>
                    </div>

                    {/* Bar ketepatan */}
                    <div
                        className="h-1.5 w-full rounded-full bg-[var(--secondary)] overflow-hidden"
                        aria-hidden="true"
                    >
                        <div
                            className={`h-full rounded-full transition-all ${getAccuracyBarClass(
                                summary.avgKetepatan
                            )}`}
                            style={{ width: `${summary.avgKetepatan ?? 0}%` }}
                        />
                    </div>

                    <dl className="grid grid-cols-4 gap-1.5 text-center">
                        {[
                            {
                                label: "Tepat",
                                value: summary.tepat,
                                cls: summary.tepat > 0 ? "text-[var(--success)]" : "text-[var(--text-muted)]",
                            },
                            {
                                label: "Overdue",
                                value: summary.overdue,
                                cls: summary.overdue > 0 ? "text-[var(--destructive-text)]" : "text-[var(--text-muted)]",
                            },
                            {
                                label: "Tunggakan",
                                value: summary.tunggakan,
                                cls: summary.tunggakan > 0 ? "text-[var(--warning)]" : "text-[var(--text-muted)]",
                            },
                            {
                                label: "Berjalan",
                                value: summary.onProgress,
                                cls: summary.onProgress > 0 ? "text-[var(--info)]" : "text-[var(--text-muted)]",
                            },
                        ].map((item) => (
                            <div key={item.label} className="rounded-xl bg-[var(--secondary)] px-1.5 py-2">
                                <dd className={`text-sm sm:text-base font-extrabold leading-none tabular-nums ${item.cls}`}>
                                    {item.value}
                                </dd>
                                <dt className="text-[10px] font-medium text-[var(--text-muted)] mt-1 leading-tight">
                                    {item.label}
                                </dt>
                            </div>
                        ))}
                    </dl>

                    {summary.awaitingVerification > 0 && (
                        <div className="rounded-xl border border-[var(--info-border)] bg-[var(--info-bg)] px-3 py-2 flex items-center gap-2 text-xs text-[var(--info)]">
                            <ClipboardCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                            <p className="font-medium leading-snug">
                                <strong className="font-bold tabular-nums">
                                    {summary.awaitingVerification} tugas
                                </strong>{" "}
                                sudah dikumpulkan penerima dan sedang menunggu verifikasi pemberi.
                            </p>
                        </div>
                    )}
                </section>
            )}

            {/* Bar Filter, Tab Fokus & Pencarian */}
            <section className="emp-surface p-3.5 space-y-3" aria-label="Filter pantauan tugas">
                {/* Tab Fokus Cepat (1 ketukan) */}
                <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Filter fokus karyawan">
                    {FOCUS_TABS.map((tab) => {
                        const active = focusFilter === tab.key;
                        return (
                            <button
                                key={tab.key || "ALL"}
                                type="button"
                                role="tab"
                                aria-selected={active}
                                onClick={() => {
                                    setFocusFilter(tab.key);
                                    setPage(1);
                                }}
                                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 min-h-[36px] text-xs font-semibold transition-colors ${
                                    active
                                        ? "border-[var(--primary)] bg-[var(--accent)] text-[var(--accent-foreground)]"
                                        : "border-[var(--border)] bg-[var(--card)] text-[var(--text-secondary)] hover:bg-[var(--secondary)]"
                                }`}
                            >
                                <span>{tab.label}</span>
                                <span className="rounded-full bg-[var(--secondary)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--text-primary)] tabular-nums">
                                    {focusCounts[tab.countKey]}
                                </span>
                            </button>
                        );
                    })}
                </div>

                {/* Pencarian */}
                <div className="relative">
                    <Search
                        className="pointer-events-none w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
                        aria-hidden="true"
                    />
                    <input
                        type="text"
                        className="form-input pl-9 pr-9 text-xs min-h-[42px]"
                        value={filterQ}
                        onChange={(e) => setFilterQ(e.target.value)}
                        placeholder="Cari nama atau nomor induk karyawan..."
                        aria-label="Cari karyawan"
                    />
                    {filterQ && (
                        <button
                            type="button"
                            onClick={() => {
                                setFilterQ("");
                                setDebouncedQ("");
                                setPage(1);
                            }}
                            className="absolute right-1.5 top-1/2 -translate-y-1/2 min-w-9 min-h-9 flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                            aria-label="Hapus pencarian"
                        >
                            <X className="w-4 h-4" />
                        </button>
                    )}
                </div>

                {/* Periode & Divisi */}
                <div className="grid grid-cols-2 gap-2">
                    <div className="form-group !mb-0">
                        <label className="form-label text-[11px]" htmlFor="pantau-bulan">
                            Periode
                        </label>
                        <input
                            id="pantau-bulan"
                            type="month"
                            className="form-input text-xs min-h-[40px]"
                            value={month}
                            onChange={(e) => {
                                if (e.target.value) {
                                    setMonth(e.target.value);
                                    setPage(1);
                                    setExpanded(new Set());
                                }
                            }}
                        />
                    </div>
                    <div className="form-group !mb-0">
                        <label className="form-label text-[11px]" htmlFor="pantau-divisi">
                            Divisi
                        </label>
                        <select
                            id="pantau-divisi"
                            className="form-input text-xs min-h-[40px]"
                            value={filterDivisi}
                            onChange={(e) => {
                                setFilterDivisi(e.target.value);
                                setPage(1);
                            }}
                        >
                            <option value="">Semua divisi</option>
                            {serverDivisions.map((d) => (
                                <option key={d} value={d}>
                                    {d}
                                </option>
                            ))}
                        </select>
                    </div>
                </div>

                {/* Segmented Pills Sumber Tugas */}
                <div className="space-y-1">
                    <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
                        Sumber tugas
                    </span>
                    <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Filter sumber tugas">
                        {SOURCE_TABS.map((src) => {
                            const active = sourceFilter === src.key;
                            return (
                                <button
                                    key={src.key || "ALL_SRC"}
                                    type="button"
                                    aria-pressed={active}
                                    onClick={() => {
                                        setSourceFilter(src.key);
                                        setPage(1);
                                    }}
                                    className={`rounded-lg border px-2 py-2 min-h-[38px] text-[11px] font-semibold transition-colors ${
                                        active
                                            ? "border-[var(--primary)] bg-[var(--accent)] text-[var(--accent-foreground)]"
                                            : "border-[var(--border)] bg-[var(--card)] text-[var(--text-secondary)] hover:bg-[var(--secondary)]"
                                    }`}
                                >
                                    {src.label}
                                </button>
                            );
                        })}
                    </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                    <p className="text-[11px] text-[var(--text-muted)] leading-snug">
                        Diurutkan dari ketepatan terendah. Tugas dibatalkan atau ditolak tidak dihitung.
                    </p>
                    {hasActiveFilters && (
                        <button
                            type="button"
                            onClick={handleResetFilters}
                            className="text-[11px] font-semibold text-[var(--primary)] hover:underline shrink-0"
                        >
                            Reset filter
                        </button>
                    )}
                </div>
            </section>

            {error && <FeedbackMessage variant="error">{error}</FeedbackMessage>}

            {/* Daftar Karyawan */}
            {loading ? (
                <ListSkeleton label="Memuat pantauan tugas" />
            ) : rows.length === 0 ? (
                <EmptyState
                    icon={hasActiveFilters ? Search : Eye}
                    title={hasActiveFilters ? "Tidak ada karyawan yang cocok" : "Belum ada data pada periode ini"}
                    description={
                        hasActiveFilters
                            ? "Coba ubah tab fokus, divisi, sumber tugas, atau kata kunci pencarian."
                            : "Pilih periode bulan lain untuk melihat pantauan penyelesaian tugas."
                    }
                    action={
                        hasActiveFilters ? (
                            <button
                                type="button"
                                onClick={handleResetFilters}
                                className="btn btn-secondary btn-sm min-h-[40px]"
                            >
                                Tampilkan Semua
                            </button>
                        ) : undefined
                    }
                />
            ) : (
                <div className="space-y-3">
                    {rows.map((row) => (
                        <MonitorEmployeeCard
                            key={row.employeeId}
                            row={row}
                            expanded={expanded.has(row.employeeId)}
                            onToggleExpand={handleToggleExpand}
                            onOpenTaskDetail={handleOpenTaskDetail}
                        />
                    ))}

                    {totalPages > 1 && (
                        <nav
                            className="emp-surface p-2.5 flex items-center justify-between gap-2"
                            aria-label="Navigasi halaman pantauan"
                        >
                            <button
                                type="button"
                                disabled={loading || page <= 1}
                                onClick={() => setPage((p) => Math.max(1, p - 1))}
                                className="btn btn-secondary btn-sm min-h-[42px] disabled:opacity-50"
                            >
                                Sebelumnya
                            </button>
                            <p className="text-[11px] font-medium text-[var(--text-muted)] text-center tabular-nums">
                                Hal. {page} / {totalPages} · {totalRows} karyawan
                            </p>
                            <button
                                type="button"
                                disabled={loading || page >= totalPages}
                                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                                className="btn btn-secondary btn-sm min-h-[42px] disabled:opacity-50"
                            >
                                Berikutnya
                            </button>
                        </nav>
                    )}
                </div>
            )}

            {/* Sheet Detail & Timeline Progres Tugas */}
            <MonitorTaskDetailSheet
                selection={selectedTask}
                onClose={() => setSelectedTask(null)}
            />
        </div>
    );
}
