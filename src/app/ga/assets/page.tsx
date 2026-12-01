"use client";

import { Suspense, useEffect, useState, useCallback, useRef } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
    Search, Plus, RefreshCw, QrCode, Package, TrendingUp, CheckCircle,
    Wrench, AlertCircle, Download, Pencil, Trash2, Printer, Upload, Smartphone,
} from "lucide-react";
import DataTablePagination from "@/components/ui/DataTablePagination";
import { useTablePagination } from "@/hooks/useTablePagination";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { AssetWithHistory } from "@/lib/types/asset";
import { KondisiBadge, StatusBadge, HolderIcon, CategoryBadge } from "@/features/ga/components/badges/AssetBadges";
import { StatCard, FilterPill } from "@/features/ga/components/AssetStatCards";
import { formatCategoryBadgeName, getHolderDisplayName } from "@/features/ga/lib/assetLabels";
import { formatRupiah } from "@/lib/utils/formatters";
import { toWIBDateString } from "@/lib/timezone";
import { getFriendlyClientErrorMessage, getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import { useToast } from "@/components/Toast";
import { useConfirm } from "@/components/ConfirmModal";

type AssetStats = {
    total: number;
    available: number;
    inUse: number;
    maintenance: number;
    rusak: number;
    totalNilai: number;
};

const VALID_STATUS_FILTERS = new Set(["", "AVAILABLE", "IN_USE", "MAINTENANCE", "RETIRED", "COMPANY_OWNED"]);

function AssetsPageContent() {
    const router = useRouter();
    const pathname = usePathname();
    const searchParams = useSearchParams();
    const toast = useToast();
    const confirm = useConfirm();

    const urlStatusParam = searchParams.get("status") ?? "";
    const initialStatus = VALID_STATUS_FILTERS.has(urlStatusParam) ? urlStatusParam : "";

    const [assets, setAssets] = useState<AssetWithHistory[]>([]);
    const [stats, setStats] = useState<AssetStats | null>(null);
    const [loading, setLoading] = useState(true);
    const [exporting, setExporting] = useState(false);
    const [loadError, setLoadError] = useState("");

    // Filters
    const [searchQuery, setSearchQuery] = useState("");
    const [debouncedSearch, setDebouncedSearch] = useState("");
    const [filterCategory, setFilterCategory] = useState("");
    const [filterStatus, setFilterStatus] = useState(initialStatus);
    const [filterKondisi, setFilterKondisi] = useState("");

    // Server-side pagination via shared hook
    const [totalItems, setTotalItems] = useState(0);
    const [categories, setCategories] = useState<{ id: string; name: string; prefix: string }[]>([]);
    const { currentPage, pageSize, setPage, setPageSize, resetPage } = useTablePagination({
        storageKey: "ga_assets",
        totalItems,
        defaultPageSize: 20,
    });
    const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));

    const resetToFirstPage = useCallback(() => {
        if (currentPage !== 1) {
            setPage(1);
        } else {
            resetPage();
        }
    }, [currentPage, setPage, resetPage]);

    const resetPageRef = useRef(resetToFirstPage);
    resetPageRef.current = resetToFirstPage;

    // Sinkronisasi `?status=` hanya saat parameter status pada URL benar-benar berubah (bukan saat pagination)
    const prevUrlStatusRef = useRef(urlStatusParam);
    useEffect(() => {
        if (urlStatusParam === prevUrlStatusRef.current) return;
        prevUrlStatusRef.current = urlStatusParam;
        if (VALID_STATUS_FILTERS.has(urlStatusParam)) {
            setFilterStatus(urlStatusParam);
        }
    }, [urlStatusParam]);

    const applyStatusFilter = useCallback((nextStatus: string) => {
        setFilterStatus(nextStatus);
        const params = new URLSearchParams(searchParams.toString());
        if (nextStatus) {
            params.set("status", nextStatus);
        } else {
            params.delete("status");
        }
        params.set("page", "1");
        prevUrlStatusRef.current = nextStatus;
        router.replace(`${pathname}?${params.toString()}`, { scroll: false });
    }, [pathname, router, searchParams]);

    const fetchCategories = useCallback(async () => {
        try {
            const res = await fetch("/api/assets/categories");
            if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Daftar kategori aset belum dapat dimuat."));
            const data = await res.json();
            setCategories(Array.isArray(data) ? data : []);
        } catch (error) {
            reportClientError("AssetsPage", "Gagal mengambil kategori", error);
            setCategories([]);
        }
    }, []);

    const assetsAbortRef = useRef<AbortController | null>(null);

    const fetchAssets = useCallback(async () => {
        assetsAbortRef.current?.abort();
        const controller = new AbortController();
        assetsAbortRef.current = controller;

        try {
            setLoading(true);
            setLoadError("");
            const params = new URLSearchParams();
            if (filterCategory) params.set("category", filterCategory);
            if (filterStatus) params.set("status", filterStatus);
            if (filterKondisi) params.set("kondisi", filterKondisi);
            if (debouncedSearch) params.set("search", debouncedSearch);
            params.set("page", String(currentPage));
            params.set("limit", String(pageSize));
            params.set("excludeCategory", "NUM");

            const res = await fetch(`/api/assets?${params.toString()}`, { signal: controller.signal });
            if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Daftar aset belum dapat dimuat."));
            const data = await res.json();
            if (controller.signal.aborted) return;
            setAssets(data.data || []);
            setTotalItems(data.total || 0);
        } catch (error) {
            if (error instanceof DOMException && error.name === "AbortError") return;
            reportClientError("AssetsPage", "Gagal mengambil data aset", error, {
                currentPage,
                pageSize,
                filterCategory,
                filterStatus,
                filterKondisi,
                debouncedSearch,
            });
            setAssets([]);
            setTotalItems(0);
            setLoadError(
                getFriendlyClientErrorMessage(
                    error,
                    "Daftar aset gagal dimuat. Periksa koneksi lalu coba lagi."
                )
            );
        } finally {
            if (!controller.signal.aborted) {
                setLoading(false);
            }
        }
    }, [filterCategory, filterStatus, filterKondisi, debouncedSearch, currentPage, pageSize]);

    const fetchStats = useCallback(async () => {
        try {
            const res = await fetch("/api/assets/stats?excludeCategory=NUM");
            if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Statistik aset belum dapat dimuat."));
            setStats(await res.json());
        } catch (error) {
            reportClientError("AssetsPage", "Gagal mengambil data statistik", error);
            setStats(null);
        }
    }, []);

    useEffect(() => {
        void fetchAssets();
        return () => assetsAbortRef.current?.abort();
    }, [fetchAssets]);

    useEffect(() => {
        void fetchStats();
        void fetchCategories();
    }, [fetchStats, fetchCategories]);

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

    const executeExportXlsx = async () => {
        setExporting(true);
        try {
            const params = new URLSearchParams();
            if (filterCategory) params.set("category", filterCategory);
            if (filterStatus) params.set("status", filterStatus);
            if (filterKondisi) params.set("kondisi", filterKondisi);
            if (debouncedSearch) params.set("search", debouncedSearch);
            params.set("excludeCategory", "NUM");

            const res = await fetch(`/api/assets/export?${params.toString()}`);
            if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Berkas Excel belum berhasil dibuat."));

            const blob = await res.blob();
            const url = URL.createObjectURL(blob);
            const link = document.createElement("a");
            link.href = url;
            link.download = `Data_Aset_WITS_${toWIBDateString()}.xlsx`;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            URL.revokeObjectURL(url);
            toast("Berkas Excel data aset berhasil diunduh.", "success");
        } catch (err) {
            reportClientError("AssetsPage", "Gagal mengekspor data aset", err, {
                filterCategory,
                filterStatus,
                filterKondisi,
                debouncedSearch,
            });
            toast(
                getFriendlyClientErrorMessage(
                    err,
                    "Ekspor data aset belum berhasil. Periksa koneksi lalu coba lagi."
                ),
                "error"
            );
        } finally {
            setExporting(false);
        }
    };

    const handleExportXlsx = () => {
        if (exporting) return;
        if (totalItems === 0) {
            toast("Belum ada data aset yang sesuai untuk diekspor.", "warning");
            return;
        }
        const hasFilter = Boolean(filterCategory || filterStatus || filterKondisi || debouncedSearch);
        confirm({
            title: "Ekspor data aset ke Excel?",
            message: hasFilter
                ? `Sistem akan mengunduh ${totalItems.toLocaleString("id-ID")} data aset sesuai filter yang sedang aktif dalam format Excel (.xlsx).`
                : `Sistem akan mengunduh seluruh ${totalItems.toLocaleString("id-ID")} data aset dalam format Excel (.xlsx).`,
            confirmLabel: "Unduh Excel",
            cancelLabel: "Batal",
            variant: "info",
            onConfirm: executeExportXlsx,
        });
    };

    const handleDelete = (asset: AssetWithHistory) => {
        confirm({
            title: `Hapus aset "${asset.name}"?`,
            message: `Aset "${asset.name}" (${asset.assetCode}) beserta seluruh riwayat mutasi dan inspeksinya akan dihapus permanen. Tindakan ini tidak dapat dibatalkan.`,
            confirmLabel: "Hapus Permanen",
            cancelLabel: "Batal",
            variant: "danger",
            onConfirm: async () => {
                try {
                    const res = await fetch(`/api/assets/${encodeURIComponent(asset.id)}`, { method: "DELETE" });
                    if (!res.ok) {
                        throw new Error(await getResponseErrorMessage(res, "Aset belum berhasil dihapus."));
                    }
                    await Promise.all([fetchAssets(), fetchStats()]);
                    toast("Aset berhasil dihapus.", "success");
                } catch (error) {
                    reportClientError("AssetsPage", "Gagal menghapus aset", error, { assetId: asset.id });
                    toast(
                        getFriendlyClientErrorMessage(
                            error,
                            "Aset belum terhapus. Periksa koneksi lalu coba lagi."
                        ),
                        "error"
                    );
                }
            },
        });
    };

    const hasActiveFilters = Boolean(searchQuery.trim() || filterCategory || filterStatus || filterKondisi);

    const handleResetFilters = () => {
        prevSearchRef.current = "";
        setSearchQuery("");
        setDebouncedSearch("");
        setFilterCategory("");
        setFilterKondisi("");
        applyStatusFilter("");
    };

    return (
        <div className="flex flex-col gap-6">
            {/* Header */}
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                <div>
                    <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">Manajemen Aset</h1>
                    <p className="text-sm text-[var(--text-secondary)] mt-1">
                        Kelola inventaris perangkat, penyerahan karyawan, dan perawatan aset perusahaan.
                    </p>
                </div>
                <div className="flex gap-2 w-full md:w-auto flex-wrap">
                    <button
                        type="button"
                        onClick={() => router.push("/ga/scan")}
                        className="flex-1 md:flex-none flex items-center justify-center gap-2 bg-[var(--card)] border border-[var(--border)] text-[var(--text-secondary)] px-3.5 py-2 rounded-lg text-sm font-semibold hover:bg-[var(--secondary)] transition-colors"
                    >
                        <QrCode size={16} /> Pindai QR
                    </button>
                    <button
                        type="button"
                        onClick={() => router.push("/ga/assets/print")}
                        className="flex-1 md:flex-none flex items-center justify-center gap-2 bg-[var(--card)] border border-[var(--border)] text-[var(--text-secondary)] px-3.5 py-2 rounded-lg text-sm font-semibold hover:bg-[var(--secondary)] transition-colors"
                    >
                        <Printer size={16} /> Cetak Label
                    </button>
                    <button
                        type="button"
                        onClick={() => router.push("/ga/assets/import")}
                        className="flex-1 md:flex-none flex items-center justify-center gap-2 bg-[var(--category-1-bg)] border border-[color-mix(in_srgb,var(--category-1)_25%,transparent)] text-[var(--category-1)] px-3.5 py-2 rounded-lg text-sm font-semibold hover:opacity-90 transition-opacity"
                    >
                        <Upload size={15} /> Impor Massal
                    </button>
                    <button
                        type="button"
                        disabled={exporting || totalItems === 0}
                        onClick={handleExportXlsx}
                        className="flex-1 md:flex-none flex items-center justify-center gap-2 bg-[var(--success-bg)] border border-[var(--success-border)] text-[var(--success)] px-3.5 py-2 rounded-lg text-sm font-semibold hover:opacity-90 transition-opacity disabled:opacity-50"
                    >
                        <Download size={16} /> {exporting ? "Mengekspor..." : "Ekspor Excel"}
                    </button>
                    <button
                        type="button"
                        onClick={() => router.push("/ga/sim")}
                        className="flex-1 md:flex-none flex items-center justify-center gap-2 bg-[var(--info-bg)] border border-[var(--info-border)] text-[var(--info)] px-3.5 py-2 rounded-lg text-sm font-semibold hover:opacity-90 transition-opacity"
                    >
                        <Smartphone size={15} /> Kartu SIM
                    </button>
                    <button
                        type="button"
                        onClick={() => router.push("/ga/assets/create")}
                        className="flex-1 md:flex-none flex items-center justify-center gap-2 bg-[var(--primary)] text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-[var(--primary-light)] transition-colors shadow-sm"
                    >
                        <Plus size={16} /> Tambah Aset
                    </button>
                </div>
            </div>

            {/* Statistik Ringkas */}
            <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
                <StatCard icon={<Package />} label="Total Aset" value={(stats?.total ?? 0).toLocaleString("id-ID")} bg="var(--neutral-bg)" color="var(--neutral)" />
                <StatCard icon={<TrendingUp />} label="Total Nilai Aset" value={formatRupiah(stats?.totalNilai ?? 0)} bg="var(--info-bg)" color="var(--info)" />
                <StatCard icon={<CheckCircle />} label="Tersedia (Stok GA)" value={(stats?.available ?? 0).toLocaleString("id-ID")} bg="var(--success-bg)" color="var(--success)" />
                <StatCard icon={<Wrench />} label="Perbaikan" value={(stats?.maintenance ?? 0).toLocaleString("id-ID")} bg="var(--warning-bg)" color="var(--warning)" />
                <StatCard icon={<AlertCircle />} label="Kondisi Rusak" value={(stats?.rusak ?? 0).toLocaleString("id-ID")} bg="var(--destructive-bg)" color="var(--destructive-text)" />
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
                        onClick={() => { void fetchAssets(); void fetchStats(); }}
                        className="shrink-0 px-3 py-1 rounded-lg bg-[var(--card)] border border-[var(--destructive-border)] text-xs font-semibold hover:opacity-90"
                    >
                        Coba Lagi
                    </button>
                </div>
            )}

            {/* Area Tabel */}
            <div className="bg-[var(--card)] border border-[var(--border)] rounded-xl shadow-sm flex flex-col flex-1 overflow-hidden">
                {/* Filter */}
                <div className="p-4 border-b border-[var(--border)] bg-[var(--secondary)] space-y-4">
                    <div className="flex flex-col md:flex-row gap-3">
                        <div className="relative flex-1">
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" size={16} />
                            <input
                                type="text"
                                placeholder="Cari nama, kode aset, pemegang, atau nomor seri..."
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                className="w-full pl-9 pr-4 py-2 bg-[var(--card)] text-[var(--text-primary)] border border-[var(--border)] rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[var(--ring)] transition-all shadow-sm"
                            />
                        </div>

                        <div className="flex flex-wrap gap-2">
                            <select
                                value={filterCategory}
                                onChange={(e) => { setFilterCategory(e.target.value); resetToFirstPage(); }}
                                aria-label="Filter kategori aset"
                                className="px-3 py-2 bg-[var(--card)] text-[var(--text-primary)] border border-[var(--border)] rounded-xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[var(--ring)] shadow-sm"
                            >
                                <option value="">Semua Kategori</option>
                                {categories.filter(c => c.prefix !== "NUM").map(cat => (
                                    <option key={cat.id} value={cat.prefix}>{formatCategoryBadgeName(cat.name)}</option>
                                ))}
                            </select>

                            <select
                                value={filterKondisi}
                                onChange={(e) => { setFilterKondisi(e.target.value); resetToFirstPage(); }}
                                aria-label="Filter kondisi aset"
                                className="px-3 py-2 bg-[var(--card)] text-[var(--text-primary)] border border-[var(--border)] rounded-xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[var(--ring)] shadow-sm"
                            >
                                <option value="">Semua Kondisi</option>
                                <option value="BAIK">Baik</option>
                                <option value="KURANG_BAIK">Kurang Baik</option>
                                <option value="RUSAK">Rusak</option>
                            </select>

                            {hasActiveFilters && (
                                <button
                                    type="button"
                                    onClick={handleResetFilters}
                                    className="px-3 py-2 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--destructive-text)] transition-colors"
                                >
                                    Atur Ulang Filter
                                </button>
                            )}
                        </div>
                    </div>

                    {/* Pil Status */}
                    <div className="flex justify-between items-center gap-2 bg-[var(--card)] p-1.5 rounded-xl border border-[var(--border)]">
                        <div className="flex gap-1.5 overflow-x-auto">
                            <FilterPill active={filterStatus === ""} label="Semua Status" onClick={() => applyStatusFilter("")} />
                            <FilterPill active={filterStatus === "AVAILABLE"} label="Tersedia" onClick={() => applyStatusFilter("AVAILABLE")} />
                            <FilterPill active={filterStatus === "IN_USE"} label="Digunakan" onClick={() => applyStatusFilter("IN_USE")} />
                            <FilterPill active={filterStatus === "MAINTENANCE"} label="Perbaikan" onClick={() => applyStatusFilter("MAINTENANCE")} />
                            <FilterPill active={filterStatus === "RETIRED"} label="Nonaktif" onClick={() => applyStatusFilter("RETIRED")} />
                            <FilterPill active={filterStatus === "COMPANY_OWNED"} label="Milik Perusahaan" onClick={() => applyStatusFilter("COMPANY_OWNED")} />
                        </div>

                        <button
                            type="button"
                            onClick={() => { void fetchAssets(); void fetchStats(); }}
                            title="Muat ulang daftar aset"
                            aria-label="Muat ulang daftar aset"
                            className="p-2 text-[var(--text-muted)] hover:text-[var(--text-secondary)] transition-colors shrink-0"
                        >
                            <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
                        </button>
                    </div>
                </div>

                {/* Tabel */}
                <div className="flex-1">
                    <Table className="whitespace-nowrap">
                        <TableHeader>
                            <TableRow>
                                <TableHead>Kode Aset</TableHead>
                                <TableHead>Nama Aset</TableHead>
                                <TableHead className="w-1">Kategori</TableHead>
                                <TableHead className="w-1">Kondisi</TableHead>
                                <TableHead className="w-1">Status</TableHead>
                                <TableHead className="min-w-[200px]">Pemegang</TableHead>
                                <TableHead className="w-1 text-right">Aksi</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {loading && assets.length === 0 ? (
                                <TableRow>
                                    <TableCell colSpan={7} className="px-6 py-12 text-center text-[var(--text-muted)]">
                                        Memuat daftar aset...
                                    </TableCell>
                                </TableRow>
                            ) : loadError ? (
                                <TableRow>
                                    <TableCell colSpan={7} className="px-6 py-12 text-center text-[var(--text-muted)]">
                                        Data belum tersedia. Gunakan tombol Coba Lagi di atas untuk memuat ulang.
                                    </TableCell>
                                </TableRow>
                            ) : assets.length === 0 ? (
                                <TableRow>
                                    <TableCell colSpan={7} className="px-6 py-12 text-center text-[var(--text-muted)]">
                                        {hasActiveFilters
                                            ? "Tidak ada aset yang cocok dengan filter saat ini. Coba ubah kata kunci atau atur ulang filter."
                                            : "Belum ada data aset terdaftar. Tambahkan aset pertama lewat tombol Tambah Aset."}
                                    </TableCell>
                                </TableRow>
                            ) : (
                                assets.map((asset) => (
                                    <TableRow
                                        key={asset.id}
                                        onClick={() => router.push(`/ga/assets/${asset.id}`)}
                                        className="hover:bg-[var(--secondary)] transition-colors cursor-pointer group"
                                    >
                                        <TableCell className="font-mono text-xs font-semibold text-[var(--text-secondary)] group-hover:text-[var(--text-primary)] transition-colors">
                                            <Link
                                                href={`/ga/assets/${asset.id}`}
                                                onClick={e => e.stopPropagation()}
                                                className="hover:underline focus:outline-none focus:underline"
                                            >
                                                {asset.assetCode}
                                            </Link>
                                        </TableCell>
                                        <TableCell className="font-medium text-[var(--text-primary)]">
                                            <Link
                                                href={`/ga/assets/${asset.id}`}
                                                onClick={e => e.stopPropagation()}
                                                className="hover:underline focus:outline-none focus:underline"
                                            >
                                                {asset.name}
                                            </Link>
                                        </TableCell>
                                        <TableCell>
                                            <CategoryBadge prefix={asset.category?.prefix} name={asset.category?.name || "Aset"} />
                                        </TableCell>
                                        <TableCell><KondisiBadge kondisi={asset.kondisi} /></TableCell>
                                        <TableCell><StatusBadge status={asset.status} /></TableCell>
                                        <TableCell>
                                            <div className="flex items-center gap-2">
                                                <div className="flex-shrink-0 w-6 h-6 rounded-full bg-[var(--secondary)] flex items-center justify-center border border-[var(--border)]">
                                                    <HolderIcon holderType={asset.holderType} />
                                                </div>
                                                <div className="flex flex-col">
                                                    <span className="font-medium text-[var(--text-primary)] text-xs">
                                                        {getHolderDisplayName(
                                                            asset.holderType,
                                                            asset.assignedEmployee?.name,
                                                            asset.assignedToName,
                                                            { detailedPool: true }
                                                        )}
                                                    </span>
                                                    {asset.assignedEmployee?.department && asset.assignedEmployee.department !== "-" && (
                                                        <span className="text-[10px] text-[var(--text-secondary)] border-l-2 border-[var(--border)] pl-1.5 mt-0.5">
                                                            {asset.assignedEmployee.department}
                                                        </span>
                                                    )}
                                                </div>
                                            </div>
                                        </TableCell>
                                        <TableCell onClick={e => e.stopPropagation()}>
                                            <div className="flex items-center justify-end gap-1">
                                                <Link
                                                    href={`/ga/assets/${asset.id}/edit`}
                                                    className="p-1.5 rounded-md text-[var(--text-muted)] hover:text-[var(--category-1)] hover:bg-[var(--category-1-bg)] transition-colors"
                                                    title="Ubah aset"
                                                    aria-label={`Ubah aset ${asset.name}`}
                                                >
                                                    <Pencil size={14} />
                                                </Link>
                                                <button
                                                    type="button"
                                                    onClick={() => handleDelete(asset)}
                                                    className="p-1.5 rounded-md text-[var(--text-muted)] hover:text-[var(--destructive-text)] hover:bg-[var(--destructive-bg)] transition-colors"
                                                    title="Hapus aset"
                                                    aria-label={`Hapus aset ${asset.name}`}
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

                {/* Pagination */}
                <DataTablePagination
                    currentPage={currentPage}
                    totalPages={totalPages}
                    totalItems={totalItems}
                    pageSize={pageSize}
                    onPageChange={setPage}
                    onPageSizeChange={setPageSize}
                    pageSizeOptions={[10, 20, 50, 100]}
                    itemLabel="aset"
                />
            </div>
        </div>
    );
}

export default function AssetsPage() {
    return (
        <Suspense fallback={<div className="py-12 text-center text-sm text-[var(--text-secondary)]">Memuat halaman manajemen aset...</div>}>
            <AssetsPageContent />
        </Suspense>
    );
}
