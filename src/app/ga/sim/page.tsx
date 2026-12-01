"use client";

import { Suspense, useEffect, useState, useCallback, useMemo, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
    Search, Plus, RefreshCw, Smartphone as SimIcon, CheckCircle,
    AlertTriangle, AlertCircle, Download, Pencil, Trash2, RotateCcw,
} from "lucide-react";
import DataTablePagination from "@/components/ui/DataTablePagination";
import { useTablePagination } from "@/hooks/useTablePagination";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { HolderIcon } from "@/features/ga/components/badges/AssetBadges";
import { StatCard, FilterPill } from "@/features/ga/components/AssetStatCards";
import {
    SIM_STATUS_META,
    SimExpiryStatus,
    getSimCardStatus,
} from "@/features/ga/lib/assetLabels";
import { formatDisplayDate } from "@/lib/utils";
import { toWIBDateString } from "@/lib/timezone";
import { getFriendlyClientErrorMessage, getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import { useToast } from "@/components/Toast";
import { useConfirm } from "@/components/ConfirmModal";

interface SimCardRow {
    id: string;
    phoneNumber: string;
    provider: string;
    expiredDate: string | null;
    notes?: string | null;
    assignedTo: {
        name: string;
        departmentRel?: { name: string } | null;
    } | null;
}

type SimStatusFilter = "" | SimExpiryStatus;

function sanitizeCsvValue(value: string | number | null | undefined, forceText = false): string {
    let str = String(value ?? "");
    if (/^[=+\-@\t\r]/.test(str)) {
        str = `'${str}`;
    } else if (forceText && /^0\d+$/.test(str)) {
        str = `'${str}`;
    }
    return `"${str.replace(/"/g, '""')}"`;
}

function SimCardDashboardContent() {
    const router = useRouter();
    const toast = useToast();
    const confirm = useConfirm();

    const [allSims, setAllSims] = useState<SimCardRow[]>([]);
    const [loading, setLoading] = useState(true);
    const [exporting, setExporting] = useState(false);
    const [loadError, setLoadError] = useState("");

    const [searchQuery, setSearchQuery] = useState("");
    const [debouncedSearch, setDebouncedSearch] = useState("");
    const [filterStatus, setFilterStatus] = useState<SimStatusFilter>("");

    const abortRef = useRef<AbortController | null>(null);

    const fetchSimCards = useCallback(async () => {
        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;

        try {
            setLoading(true);
            setLoadError("");
            const res = await fetch("/api/sim-cards", { signal: controller.signal });
            if (!res.ok) {
                throw new Error(await getResponseErrorMessage(res, "Daftar kartu SIM belum dapat dimuat."));
            }

            const data = (await res.json()) as { data?: SimCardRow[] };
            if (controller.signal.aborted) return;
            setAllSims(Array.isArray(data.data) ? data.data : []);
        } catch (error) {
            if (error instanceof DOMException && error.name === "AbortError") return;
            reportClientError("SimCardDashboardPage", "Gagal mengambil data kartu SIM", error);
            setAllSims([]);
            setLoadError(
                getFriendlyClientErrorMessage(
                    error,
                    "Daftar kartu SIM gagal dimuat. Periksa koneksi lalu coba lagi."
                )
            );
        } finally {
            if (!controller.signal.aborted) {
                setLoading(false);
            }
        }
    }, []);

    useEffect(() => {
        void fetchSimCards();
        return () => abortRef.current?.abort();
    }, [fetchSimCards]);

    const enrichedSims = useMemo(
        () => allSims.map(sim => ({ ...sim, computedStatus: getSimCardStatus(sim.expiredDate) })),
        [allSims]
    );

    const simStats = useMemo(() => {
        let active = 0;
        let expiringSoon = 0;
        let expired = 0;
        for (const sim of enrichedSims) {
            if (sim.computedStatus === "EXPIRED") expired++;
            else if (sim.computedStatus === "EXPIRING_SOON") expiringSoon++;
            else active++;
        }
        return {
            total: enrichedSims.length,
            active,
            expiringSoon,
            expired,
        };
    }, [enrichedSims]);

    const filteredSims = useMemo(() => {
        const q = debouncedSearch.trim().toLowerCase();
        return enrichedSims.filter(sim => {
            if (filterStatus && sim.computedStatus !== filterStatus) return false;
            if (!q) return true;
            return (
                sim.phoneNumber.toLowerCase().includes(q) ||
                sim.provider.toLowerCase().includes(q) ||
                (sim.notes?.toLowerCase().includes(q) ?? false) ||
                (sim.assignedTo?.name.toLowerCase().includes(q) ?? false) ||
                (sim.assignedTo?.departmentRel?.name.toLowerCase().includes(q) ?? false)
            );
        });
    }, [enrichedSims, debouncedSearch, filterStatus]);

    const { currentPage, pageSize, setPage, setPageSize, resetPage, getSliceIndices } = useTablePagination({
        storageKey: "ga_sim_cards",
        totalItems: filteredSims.length,
        defaultPageSize: 20,
    });
    const totalPages = Math.max(1, Math.ceil(filteredSims.length / pageSize));

    const resetToFirstPage = useCallback(() => {
        if (currentPage !== 1) {
            setPage(1);
        } else {
            resetPage();
        }
    }, [currentPage, setPage, resetPage]);

    const resetPageRef = useRef(resetToFirstPage);
    resetPageRef.current = resetToFirstPage;

    const prevSearchRef = useRef("");
    useEffect(() => {
        const trimmed = searchQuery.trim();
        const timeoutId = setTimeout(() => {
            if (trimmed !== prevSearchRef.current) {
                prevSearchRef.current = trimmed;
                setDebouncedSearch(trimmed);
                resetPageRef.current();
            }
        }, 300);
        return () => clearTimeout(timeoutId);
    }, [searchQuery]);

    const paginatedSims = useMemo(() => {
        const [start, end] = getSliceIndices(filteredSims.length);
        return filteredSims.slice(start, end);
    }, [filteredSims, getSliceIndices]);

    const executeExportCsv = () => {
        setExporting(true);
        try {
            const headers = ["Nomor Telepon", "Operator", "Status", "Pemegang", "Departemen", "Masa Berlaku", "Catatan"];
            const rows = filteredSims.map((sim) => [
                sanitizeCsvValue(sim.phoneNumber, true),
                sanitizeCsvValue(sim.provider),
                sanitizeCsvValue(SIM_STATUS_META[sim.computedStatus].label),
                sanitizeCsvValue(sim.assignedTo?.name ?? "Stok GA (Tersedia)"),
                sanitizeCsvValue(sim.assignedTo?.departmentRel?.name ?? "-"),
                sanitizeCsvValue(sim.expiredDate ? formatDisplayDate(sim.expiredDate) : "-"),
                sanitizeCsvValue(sim.notes ?? "-"),
            ]);
            const headerLine = headers.map((h) => sanitizeCsvValue(h)).join(",");
            const csv = [headerLine, ...rows.map((row) => row.join(","))].join("\n");
            const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" });
            const url = URL.createObjectURL(blob);
            const link = document.createElement("a");
            link.href = url;
            link.download = `Data_Kartu_SIM_WITS_${toWIBDateString()}.csv`;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            URL.revokeObjectURL(url);
            toast("Berkas CSV kartu SIM berhasil diunduh.", "success");
        } catch (error) {
            reportClientError("SimCardDashboardPage", "Gagal mengekspor data kartu SIM", error, { totalRows: filteredSims.length });
            toast("Berkas CSV gagal dibuat. Coba ulangi beberapa saat lagi.", "error");
        } finally {
            setExporting(false);
        }
    };

    const handleExportCsv = () => {
        if (filteredSims.length === 0) {
            toast("Belum ada data kartu SIM untuk diekspor.", "warning");
            return;
        }
        confirm({
            title: "Ekspor daftar kartu SIM ke CSV?",
            message: `Sebanyak ${filteredSims.length.toLocaleString("id-ID")} data kartu SIM sesuai tampilan saat ini akan diunduh sebagai berkas CSV.`,
            confirmLabel: "Unduh CSV",
            cancelLabel: "Batal",
            variant: "info",
            onConfirm: executeExportCsv,
        });
    };

    const handleDelete = (sim: SimCardRow) => {
        confirm({
            title: `Hapus kartu SIM ${sim.phoneNumber}?`,
            message: `Data kartu SIM ${sim.phoneNumber} (${sim.provider}) akan dihapus permanen dan tidak bisa dikembalikan.`,
            confirmLabel: "Hapus Permanen",
            cancelLabel: "Batal",
            variant: "danger",
            onConfirm: async () => {
                try {
                    const res = await fetch(`/api/sim-cards/${encodeURIComponent(sim.id)}`, { method: "DELETE" });
                    if (!res.ok) {
                        throw new Error(await getResponseErrorMessage(res, "Kartu SIM belum berhasil dihapus."));
                    }
                    await fetchSimCards();
                    toast("Kartu SIM berhasil dihapus.", "success");
                } catch (error) {
                    reportClientError("SimCardDashboardPage", "Gagal menghapus kartu SIM", error, { simId: sim.id });
                    toast(
                        getFriendlyClientErrorMessage(
                            error,
                            "Kartu SIM belum terhapus. Periksa koneksi lalu coba lagi."
                        ),
                        "error"
                    );
                }
            },
        });
    };

    const renderSimBadge = (status: SimExpiryStatus) => {
        const meta = SIM_STATUS_META[status];
        return (
            <span
                className="px-2.5 py-0.5 text-[11px] font-semibold rounded-full border inline-flex whitespace-nowrap"
                style={{ backgroundColor: meta.bg, color: meta.color, borderColor: meta.border }}
            >
                {meta.label}
            </span>
        );
    };

    const hasActiveFilters = Boolean(searchQuery.trim() || filterStatus);

    const handleResetFilters = () => {
        prevSearchRef.current = "";
        setSearchQuery("");
        setDebouncedSearch("");
        setFilterStatus("");
        resetToFirstPage();
    };

    return (
        <div className="flex flex-col gap-6 animate-in fade-in">
            {/* Header */}
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                <div>
                    <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">Manajemen Kartu SIM</h1>
                    <p className="text-sm text-[var(--text-secondary)] mt-1">
                        Kelola nomor telepon operasional perusahaan, pemegang, dan masa berlakunya.
                    </p>
                </div>
                <div className="flex gap-2 w-full md:w-auto flex-wrap">
                    <button
                        type="button"
                        disabled={exporting || filteredSims.length === 0}
                        onClick={handleExportCsv}
                        className="flex-1 md:flex-none flex items-center justify-center gap-2 bg-[var(--success-bg)] border border-[var(--success-border)] text-[var(--success)] px-4 py-2 rounded-lg text-sm font-semibold hover:opacity-90 transition-opacity disabled:opacity-50"
                    >
                        <Download size={16} /> {exporting ? "Mengekspor..." : "Ekspor CSV"}
                    </button>
                    <button
                        type="button"
                        onClick={() => router.push("/ga/sim/create")}
                        className="flex-1 md:flex-none flex items-center justify-center gap-2 bg-[var(--primary)] text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-[var(--primary-light)] transition-colors shadow-sm"
                    >
                        <Plus size={16} /> Tambah Kartu SIM
                    </button>
                </div>
            </div>

            {/* Statistik Ringkas */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <StatCard icon={<SimIcon />} label="Total Kartu SIM" value={simStats.total.toLocaleString("id-ID")} bg="var(--neutral-bg)" color="var(--neutral)" />
                <StatCard icon={<CheckCircle />} label="Aktif" value={simStats.active.toLocaleString("id-ID")} bg="var(--success-bg)" color="var(--success)" />
                <StatCard icon={<AlertTriangle />} label="Akan Kedaluwarsa" value={simStats.expiringSoon.toLocaleString("id-ID")} bg="var(--warning-bg)" color="var(--warning)" />
                <StatCard icon={<AlertCircle />} label="Kedaluwarsa" value={simStats.expired.toLocaleString("id-ID")} bg="var(--destructive-bg)" color="var(--destructive-text)" />
            </div>

            {loadError && (
                <div
                    role="alert"
                    className="rounded-xl border border-[var(--destructive-border)] bg-[var(--destructive-bg)] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-sm text-[var(--destructive-text)]"
                >
                    <div className="flex items-start gap-2">
                        <AlertCircle size={18} className="shrink-0 mt-0.5" />
                        <span>{loadError}</span>
                    </div>
                    <button
                        type="button"
                        onClick={() => void fetchSimCards()}
                        className="shrink-0 px-3 py-1 rounded-lg bg-[var(--card)] border border-[var(--destructive-border)] text-xs font-semibold hover:opacity-90"
                    >
                        Coba Lagi
                    </button>
                </div>
            )}

            {/* Area Tabel */}
            <div className="bg-[var(--card)] border border-[var(--border)] rounded-xl shadow-sm flex flex-col flex-1 overflow-hidden">
                <div className="p-4 border-b border-[var(--border)] bg-[var(--secondary)] space-y-3">
                    <div className="flex flex-col lg:flex-row gap-3">
                        <div className="relative flex-1">
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" size={16} />
                            <input
                                type="text"
                                placeholder="Cari nomor telepon, operator, pemegang, atau catatan..."
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                className="w-full pl-9 pr-4 py-2 bg-[var(--card)] text-[var(--text-primary)] border border-[var(--border)] rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[var(--ring)] transition-all shadow-sm"
                            />
                        </div>

                        <div className="flex items-center gap-2">
                            <div className="flex gap-1.5 bg-[var(--card)] p-1 rounded-xl border border-[var(--border)] overflow-x-auto">
                                <FilterPill active={filterStatus === ""} label="Semua" count={simStats.total} onClick={() => { setFilterStatus(""); resetToFirstPage(); }} />
                                <FilterPill active={filterStatus === "ACTIVE"} label="Aktif" count={simStats.active} onClick={() => { setFilterStatus("ACTIVE"); resetToFirstPage(); }} />
                                <FilterPill active={filterStatus === "EXPIRING_SOON"} label="Akan Kedaluwarsa" count={simStats.expiringSoon} onClick={() => { setFilterStatus("EXPIRING_SOON"); resetToFirstPage(); }} />
                                <FilterPill active={filterStatus === "EXPIRED"} label="Kedaluwarsa" count={simStats.expired} onClick={() => { setFilterStatus("EXPIRED"); resetToFirstPage(); }} />
                            </div>

                            <button
                                type="button"
                                onClick={() => void fetchSimCards()}
                                title="Muat ulang daftar kartu SIM"
                                aria-label="Muat ulang daftar kartu SIM"
                                className="p-2.5 border border-[var(--border)] bg-[var(--card)] rounded-xl text-[var(--text-muted)] hover:text-[var(--text-secondary)] transition-colors shrink-0"
                            >
                                <RefreshCw size={16} className={loading ? "animate-spin" : ""} />
                            </button>
                        </div>
                    </div>

                    {hasActiveFilters && (
                        <div className="flex justify-end pt-2 border-t border-[var(--border)]">
                            <button
                                type="button"
                                onClick={handleResetFilters}
                                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--destructive-text)] transition-colors"
                            >
                                <RotateCcw size={13} />
                                Atur Ulang Filter
                            </button>
                        </div>
                    )}
                </div>

                <div className="flex-1">
                    <Table className="whitespace-nowrap">
                        <TableHeader>
                            <TableRow>
                                <TableHead>Nomor Telepon</TableHead>
                                <TableHead>Operator</TableHead>
                                <TableHead className="w-1">Status</TableHead>
                                <TableHead className="min-w-[200px]">Pemegang</TableHead>
                                <TableHead>Masa Berlaku</TableHead>
                                <TableHead className="w-1 text-right">Aksi</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {loading && allSims.length === 0 ? (
                                <TableRow>
                                    <TableCell colSpan={6} className="px-6 py-12 text-center text-[var(--text-muted)]">
                                        Memuat daftar kartu SIM...
                                    </TableCell>
                                </TableRow>
                            ) : loadError ? (
                                <TableRow>
                                    <TableCell colSpan={6} className="px-6 py-12 text-center text-[var(--text-muted)]">
                                        Data belum tersedia. Gunakan tombol Coba Lagi di atas untuk memuat ulang.
                                    </TableCell>
                                </TableRow>
                            ) : paginatedSims.length === 0 ? (
                                <TableRow>
                                    <TableCell colSpan={6} className="px-6 py-12 text-center text-[var(--text-muted)]">
                                        <p>
                                            {hasActiveFilters
                                                ? "Tidak ada kartu SIM yang cocok dengan filter saat ini."
                                                : "Belum ada kartu SIM terdaftar. Klik Tambah Kartu SIM untuk mulai mencatat."}
                                        </p>
                                        {hasActiveFilters && (
                                            <button
                                                type="button"
                                                onClick={handleResetFilters}
                                                className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--secondary)]"
                                            >
                                                <RotateCcw size={13} /> Atur Ulang Filter
                                            </button>
                                        )}
                                    </TableCell>
                                </TableRow>
                            ) : (
                                paginatedSims.map((sim) => (
                                    <TableRow
                                        key={sim.id}
                                        className="hover:bg-[var(--secondary)] transition-colors cursor-default"
                                    >
                                        <TableCell>
                                            <div className="flex flex-col">
                                                <span className="font-mono font-bold text-[var(--text-primary)]">{sim.phoneNumber}</span>
                                                {sim.notes && (
                                                    <span
                                                        className="text-[11px] text-[var(--text-muted)] max-w-[220px] truncate mt-0.5"
                                                        title={sim.notes}
                                                    >
                                                        {sim.notes}
                                                    </span>
                                                )}
                                            </div>
                                        </TableCell>
                                        <TableCell className="font-medium text-[var(--text-secondary)]">{sim.provider}</TableCell>
                                        <TableCell>{renderSimBadge(sim.computedStatus)}</TableCell>
                                        <TableCell>
                                            <div className="flex items-center gap-2">
                                                <div className="flex-shrink-0 w-6 h-6 rounded-full bg-[var(--secondary)] flex items-center justify-center border border-[var(--border)]">
                                                    <HolderIcon holderType={sim.assignedTo ? "EMPLOYEE" : "GA_POOL"} />
                                                </div>
                                                <div className="flex flex-col">
                                                    <span className="font-medium text-[var(--text-primary)] text-xs">
                                                        {sim.assignedTo ? sim.assignedTo.name : "Stok GA (Tersedia)"}
                                                    </span>
                                                    {sim.assignedTo?.departmentRel?.name && (
                                                        <span className="text-[10px] text-[var(--text-secondary)] mt-0.5">
                                                            {sim.assignedTo.departmentRel.name}
                                                        </span>
                                                    )}
                                                </div>
                                            </div>
                                        </TableCell>
                                        <TableCell className="text-xs text-[var(--text-secondary)]">
                                            {sim.expiredDate ? formatDisplayDate(sim.expiredDate) : "-"}
                                        </TableCell>
                                        <TableCell>
                                            <div className="flex items-center justify-end gap-1">
                                                <Link
                                                    href={`/ga/sim/${sim.id}/edit`}
                                                    title="Ubah kartu SIM"
                                                    aria-label={`Ubah kartu SIM ${sim.phoneNumber}`}
                                                    className="p-1.5 rounded-md text-[var(--text-muted)] hover:text-[var(--category-1)] hover:bg-[var(--category-1-bg)] transition-colors"
                                                >
                                                    <Pencil size={14} />
                                                </Link>
                                                <button
                                                    type="button"
                                                    onClick={() => handleDelete(sim)}
                                                    title="Hapus kartu SIM"
                                                    aria-label={`Hapus kartu SIM ${sim.phoneNumber}`}
                                                    className="p-1.5 rounded-md text-[var(--text-muted)] hover:text-[var(--destructive-text)] hover:bg-[var(--destructive-bg)] transition-colors"
                                                >
                                                    <Trash2 size={14} />
                                                </button>
                                            </div>
                                        </TableCell>
                                    </TableRow>
                                ))
                            )}
                        </TableBody>
                    </Table>
                </div>

                <DataTablePagination
                    currentPage={currentPage}
                    totalPages={totalPages}
                    totalItems={filteredSims.length}
                    pageSize={pageSize}
                    onPageChange={setPage}
                    onPageSizeChange={setPageSize}
                    pageSizeOptions={[10, 20, 50, 100]}
                    itemLabel="kartu SIM"
                />
            </div>
        </div>
    );
}

export default function SimCardDashboardPage() {
    return (
        <Suspense fallback={<div className="py-12 text-center text-sm text-[var(--text-secondary)]">Memuat halaman manajemen kartu SIM...</div>}>
            <SimCardDashboardContent />
        </Suspense>
    );
}
