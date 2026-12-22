"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
    Briefcase,
    CheckSquare,
    Copy,
    Download,
    Eye,
    FileSpreadsheet,
    FileText,
    Loader2,
    Plus,
    RotateCcw,
    Search,
    Settings2,
    Square,
    Trash2,
    Wallet,
} from "lucide-react";
import PageHeader from "@/components/ui/PageHeader";
import StatusBadge from "@/components/ui/StatusBadge";
import EmptyState from "@/components/ui/EmptyState";
import StateCard from "@/components/ui/StateCard";
import ListSkeleton from "@/components/ui/ListSkeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import DataTablePagination from "@/components/ui/DataTablePagination";
import BulkActionBar from "@/components/ui/BulkActionBar";
import { useToast } from "@/components/Toast";
import { useConfirm } from "@/components/ConfirmModal";
import { getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import {
    SPT_STATUS_META,
    formatRupiahSpt,
    formatSptDateLong,
    formatSptDateRange,
    type SptBootstrapDto,
    type SptDocumentDetailDto,
    type SptDocumentListItemDto,
} from "@/lib/services/spt/types";
import { exportSptRecap, type SptRecapExportFormat } from "./exportSptRecap";
import SptTiersTab from "./components/SptTiersTab";
import SptSettingsTab from "./components/SptSettingsTab";

type ActiveTab = "list" | "tiers" | "settings";

interface ListSummary {
    total: number;
    draft: number;
    issued: number;
    completed: number;
    cancelled: number;
    totalActiveBudget: number;
}

export default function SuratTugasPage() {
    const router = useRouter();
    const toast = useToast();
    const confirm = useConfirm();

    const [accessState, setAccessState] = useState<"checking" | "allowed" | "denied">("checking");
    const [activeTab, setActiveTab] = useState<ActiveTab>("list");
    const [bootstrap, setBootstrap] = useState<SptBootstrapDto | null>(null);
    const [loadingBootstrap, setLoadingBootstrap] = useState(false);
    const listAbortRef = useRef<AbortController | null>(null);
    const bootstrapAbortRef = useRef<AbortController | null>(null);

    // List & Filter state
    const [items, setItems] = useState<SptDocumentListItemDto[]>([]);
    const [summary, setSummary] = useState<ListSummary>({
        total: 0,
        draft: 0,
        issued: 0,
        completed: 0,
        cancelled: 0,
        totalActiveBudget: 0,
    });
    const [loadingList, setLoadingList] = useState(true);
    const [search, setSearch] = useState("");
    const [debouncedSearch, setDebouncedSearch] = useState("");
    const [companyFilter, setCompanyFilter] = useState("all");
    const [statusFilter, setStatusFilter] = useState("all");
    const [startDate, setStartDate] = useState("");
    const [endDate, setEndDate] = useState("");
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(10);
    const [totalItems, setTotalItems] = useState(0);
    const [totalPages, setTotalPages] = useState(1);

    // Selection & Export
    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
    const [exportingFormat, setExportingFormat] = useState<SptRecapExportFormat | null>(null);
    const [printingId, setPrintingId] = useState<string | null>(null);
    const [duplicatingId, setDuplicatingId] = useState<string | null>(null);

    useEffect(() => {
        if (search === debouncedSearch) return;
        const timer = setTimeout(() => {
            setDebouncedSearch(search);
            setPage(1);
            setSelectedIds(new Set());
        }, 300);
        return () => clearTimeout(timer);
    }, [search, debouncedSearch]);

    const buildFilterParams = useCallback(
        (targetPage: number, targetLimit: number) => {
            const params = new URLSearchParams({
                page: String(targetPage),
                limit: String(targetLimit),
            });
            if (debouncedSearch.trim()) params.set("q", debouncedSearch.trim());
            if (companyFilter !== "all") params.set("companyCode", companyFilter);
            if (statusFilter !== "all") params.set("status", statusFilter);
            if (startDate) params.set("startDate", startDate);
            if (endDate) params.set("endDate", endDate);
            return params;
        },
        [debouncedSearch, companyFilter, statusFilter, startDate, endDate]
    );

    const loadBootstrap = useCallback(async () => {
        bootstrapAbortRef.current?.abort();
        const controller = new AbortController();
        bootstrapAbortRef.current = controller;
        setLoadingBootstrap(true);
        try {
            const res = await fetch("/api/surat-tugas/bootstrap", {
                credentials: "same-origin",
                cache: "no-store",
                signal: controller.signal,
            });
            if (res.status === 403) {
                setAccessState("denied");
                return;
            }
            if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Gagal memuat pengaturan surat tugas."));
            const json = await res.json();
            setBootstrap(json.data as SptBootstrapDto);
            setAccessState("allowed");
        } catch (err) {
            if ((err as Error)?.name === "AbortError") return;
            const msg = err instanceof Error ? err.message : "Gagal memuat pengaturan surat tugas. Muat ulang halaman lalu coba lagi.";
            toast(msg, "error");
            reportClientError("SuratTugasPage", msg, err);
        } finally {
            if (bootstrapAbortRef.current === controller) {
                setLoadingBootstrap(false);
            }
        }
    }, [toast]);

    const loadList = useCallback(async () => {
        listAbortRef.current?.abort();
        const controller = new AbortController();
        listAbortRef.current = controller;
        setLoadingList(true);
        try {
            const params = buildFilterParams(page, pageSize);
            const res = await fetch(`/api/surat-tugas?${params.toString()}`, {
                credentials: "same-origin",
                cache: "no-store",
                signal: controller.signal,
            });
            if (res.status === 403 || res.status === 401) {
                setAccessState("denied");
                return;
            }
            if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Gagal memuat daftar Surat Tugas."));
            const json = await res.json();
            setAccessState("allowed");
            setItems(Array.isArray(json.data) ? (json.data as SptDocumentListItemDto[]) : []);
            if (json.pagination) {
                setTotalItems(json.pagination.total ?? 0);
                setTotalPages(json.pagination.totalPages ?? 1);
            }
            if (json.summary) {
                setSummary(json.summary as ListSummary);
            }
        } catch (err) {
            if ((err as Error)?.name === "AbortError") return;
            const msg = err instanceof Error ? err.message : "Gagal memuat daftar Surat Tugas.";
            toast(msg, "error");
            reportClientError("SuratTugasPage", msg, err);
        } finally {
            if (listAbortRef.current === controller) {
                setLoadingList(false);
            }
        }
    }, [page, pageSize, buildFilterParams, toast]);

    // Langsung muat daftar SPT di mount (tanpa waterfall auth/me -> bootstrap -> list)
    useEffect(() => {
        void loadList();
        return () => {
            listAbortRef.current?.abort();
        };
    }, [loadList]);

    // Muat bootstrap master data secara lazy hanya saat tab Master Tarif atau Pengaturan dibuka
    useEffect(() => {
        if (accessState === "allowed" && (activeTab === "tiers" || activeTab === "settings") && !bootstrap) {
            void loadBootstrap();
        }
    }, [accessState, activeTab, bootstrap, loadBootstrap]);

    useEffect(() => {
        return () => {
            bootstrapAbortRef.current?.abort();
        };
    }, []);

    const selectedItems = useMemo(
        () => items.filter((item) => selectedIds.has(item.id)),
        [items, selectedIds]
    );
    const activeSelectedCount = selectedItems.length;
    const isAllPageSelected = items.length > 0 && items.every((item) => selectedIds.has(item.id));

    const toggleSelectAll = () => {
        const next = new Set(selectedIds);
        if (isAllPageSelected) {
            items.forEach((item) => next.delete(item.id));
        } else {
            items.forEach((item) => next.add(item.id));
        }
        setSelectedIds(next);
    };

    const toggleSelectOne = (id: string) => {
        const next = new Set(selectedIds);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        setSelectedIds(next);
    };

    const handleExportRecap = async (format: SptRecapExportFormat, onlySelected = false) => {
        if (exportingFormat) return;
        let target = onlySelected ? selectedItems : items;
        if (target.length === 0) {
            toast("Tidak ada data Surat Tugas untuk diekspor.", "warning");
            return;
        }
        setExportingFormat(format);
        try {
            // Untuk ekspor rekap penuh (bukan terpilih), ambil seluruh hasil filter (maks 200) jika melintasi banyak halaman
            if (!onlySelected && totalItems > items.length) {
                const params = buildFilterParams(1, Math.min(totalItems, 200));
                const res = await fetch(`/api/surat-tugas?${params.toString()}`, {
                    credentials: "same-origin",
                    cache: "no-store",
                });
                if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Gagal memuat seluruh data rekap."));
                const json = await res.json();
                target = Array.isArray(json.data) ? (json.data as SptDocumentListItemDto[]) : items;
            }
            const periodLabel =
                startDate && endDate ? `Periode ${startDate} s/d ${endDate}` : undefined;
            await exportSptRecap(format, target, { onlySelected, periodLabel });
            toast(
                `${target.length} data Surat Tugas berhasil diekspor ke ${format === "pdf" ? "PDF" : "Excel"}.`,
                "success"
            );
        } catch (err) {
            reportClientError("SuratTugasPage", `Gagal ekspor rekap ${format}`, err);
            toast(`Gagal mengekspor rekap ke ${format === "pdf" ? "PDF" : "Excel"}.`, "error");
        } finally {
            setExportingFormat(null);
        }
    };

    const handleQuickPrintPdf = async (id: string) => {
        if (printingId) return;
        setPrintingId(id);
        try {
            const res = await fetch(`/api/surat-tugas/${id}`, {
                credentials: "same-origin",
                cache: "no-store",
            });
            if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Gagal memuat detail SPT."));
            const json = await res.json();
            const { exportSptPdf } = await import("@/lib/exportSptPdf");
            await exportSptPdf(json.data as SptDocumentDetailDto);
            toast("PDF surat tugas diunduh.", "success");
        } catch (err) {
            const msg = err instanceof Error ? err.message : "Gagal mengunduh PDF. Coba lagi.";
            toast(msg, "error");
            reportClientError("SuratTugasPage", msg, err);
        } finally {
            setPrintingId(null);
        }
    };

    const handleDuplicate = async (item: SptDocumentListItemDto) => {
        if (duplicatingId) return;
        setDuplicatingId(item.id);
        try {
            const res = await fetch(`/api/surat-tugas/${item.id}/duplicate`, {
                method: "POST",
                credentials: "same-origin",
            });
            if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Gagal menyalin surat tugas."));
            const json = await res.json();
            toast("Salinan draf dibuat. Silakan sesuaikan isinya.", "success");
            router.push(`/dashboard/surat-tugas/${json.data.id}?edit=1`);
        } catch (err) {
            const msg = err instanceof Error ? err.message : "Gagal menyalin surat tugas. Coba lagi.";
            toast(msg, "error");
            reportClientError("SuratTugasPage", msg, err);
        } finally {
            setDuplicatingId(null);
        }
    };

    const handleDeleteDraft = (item: SptDocumentListItemDto) => {
        confirm({
            title: "Hapus draf surat tugas?",
            message: `Draf perjalanan dinas tujuan "${item.destination}" akan dihapus permanen dan tidak bisa dikembalikan.`,
            confirmLabel: "Hapus Draf",
            variant: "danger",
            onConfirm: async () => {
                try {
                    const res = await fetch(`/api/surat-tugas/${item.id}`, {
                        method: "DELETE",
                        credentials: "same-origin",
                    });
                    if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Gagal menghapus draf."));
                    setSelectedIds((prev) => {
                        if (!prev.has(item.id)) return prev;
                        const next = new Set(prev);
                        next.delete(item.id);
                        return next;
                    });
                    toast("Draf surat tugas dihapus.", "success");
                    await loadList();
                } catch (err) {
                    const msg = err instanceof Error ? err.message : "Gagal menghapus draf. Coba lagi.";
                    toast(msg, "error");
                    reportClientError("SuratTugasPage", msg, err);
                }
            },
        });
    };

    const hasActiveFilter =
        debouncedSearch.trim().length > 0 ||
        companyFilter !== "all" ||
        statusFilter !== "all" ||
        startDate !== "" ||
        endDate !== "";

    const resetFilters = () => {
        setSearch("");
        setDebouncedSearch("");
        setCompanyFilter("all");
        setStatusFilter("all");
        setStartDate("");
        setEndDate("");
        setPage(1);
        setSelectedIds(new Set());
    };

    if (accessState === "checking") {
        return <StateCard variant="loading" title="Memuat daftar surat tugas…" />;
    }

    if (accessState === "denied") {
        return (
            <StateCard
                variant="error"
                title="Akses Terbatas"
                description="Halaman ini khusus untuk akun HR pengelola Surat Perintah Tugas (WIG001)."
                action={
                    <Link href="/dashboard" className="btn btn-secondary btn-sm">
                        Kembali ke Dashboard
                    </Link>
                }
            />
        );
    }

    return (
        <div className="space-y-5 animate-[fadeIn_0.35s_ease]">
            <PageHeader
                title="Surat Perintah Tugas"
                subtitle="Buat surat tugas dan rincian biaya perjalanan dinas siap cetak, lalu arsipkan hasil scan bertanda tangan."
                icon={Briefcase}
                action={
                    <div className="flex items-center gap-2">
                        {activeTab === "list" && (
                            <>
                                <button
                                    type="button"
                                    disabled={items.length === 0 || exportingFormat !== null}
                                    onClick={() => void handleExportRecap("excel", false)}
                                    className="btn btn-secondary btn-sm text-xs"
                                >
                                    {exportingFormat === "excel" ? (
                                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    ) : (
                                        <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                                    )}
                                    Rekap Excel
                                </button>
                                <button
                                    type="button"
                                    disabled={items.length === 0 || exportingFormat !== null}
                                    onClick={() => void handleExportRecap("pdf", false)}
                                    className="btn btn-secondary btn-sm text-xs"
                                >
                                    {exportingFormat === "pdf" ? (
                                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    ) : (
                                        <Download className="w-3.5 h-3.5 text-red-500" />
                                    )}
                                    Rekap PDF
                                </button>
                            </>
                        )}
                        <Link href="/dashboard/surat-tugas/create" className="btn btn-primary btn-sm">
                            <Plus className="w-4 h-4" /> Buat Surat Tugas
                        </Link>
                    </div>
                }
            />

            {/* Tab Navigasi */}
            <div className="flex flex-wrap gap-1.5 border-b border-[var(--border)]">
                {[
                    { key: "list" as const, label: "Daftar Surat", icon: FileText },
                    { key: "tiers" as const, label: "Tarif Dinas", icon: Wallet },
                    { key: "settings" as const, label: "Pengaturan Kop & Nomor", icon: Settings2 },
                ].map(({ key, label, icon: Icon }) => (
                    <button
                        key={key}
                        type="button"
                        onClick={() => setActiveTab(key)}
                        className={`inline-flex items-center gap-1.5 px-4 py-2.5 text-xs sm:text-sm font-semibold min-h-11 transition-colors ${
                            activeTab === key
                                ? "border-b-2 border-[var(--primary)] text-[var(--primary)]"
                                : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                        }`}
                    >
                        <Icon className="w-4 h-4" />
                        <span>{label}</span>
                    </button>
                ))}
            </div>

            {activeTab === "tiers" ? (
                bootstrap && !loadingBootstrap ? (
                    <SptTiersTab bootstrap={bootstrap} onRefreshBootstrap={loadBootstrap} />
                ) : (
                    <ListSkeleton label="Memuat daftar tarif dinas" />
                )
            ) : activeTab === "settings" ? (
                bootstrap && !loadingBootstrap ? (
                    <SptSettingsTab bootstrap={bootstrap} onRefreshBootstrap={loadBootstrap} />
                ) : (
                    <ListSkeleton label="Memuat pengaturan kop dan nomor surat" />
                )
            ) : (
                <div className="space-y-4">
                    {/* Kartu Ringkasan KPI */}
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                        <div className="card p-3.5 border border-[var(--border)]">
                            <p className="text-[11px] font-semibold text-[var(--text-muted)]">Total Surat</p>
                            <p className="text-xl font-extrabold text-[var(--text-primary)] mt-1">{summary.total}</p>
                        </div>
                        <div className="card p-3.5 border border-[var(--border)]">
                            <p className="text-[11px] font-semibold text-[var(--text-muted)]">Draf</p>
                            <p className="text-xl font-extrabold text-[var(--text-secondary)] mt-1">{summary.draft}</p>
                        </div>
                        <div className="card p-3.5 border border-[var(--border)]">
                            <p className="text-[11px] font-semibold text-[var(--info)]">Terbit</p>
                            <p className="text-xl font-extrabold text-[var(--info)] mt-1">{summary.issued}</p>
                        </div>
                        <div className="card p-3.5 border border-[var(--border)]">
                            <p className="text-[11px] font-semibold text-[var(--success)]">Selesai</p>
                            <p className="text-xl font-extrabold text-[var(--success)] mt-1">{summary.completed}</p>
                        </div>
                        <div className="card p-3.5 border border-[var(--border)] col-span-2 sm:col-span-1">
                            <p className="text-[11px] font-semibold text-[var(--primary)]">Total Biaya Aktif</p>
                            <p className="text-base sm:text-lg font-extrabold font-mono text-[var(--primary)] mt-1 truncate">
                                {formatRupiahSpt(summary.totalActiveBudget)}
                            </p>
                        </div>
                    </div>

                    {/* Bar Filter */}
                    <div className="card p-3.5 border border-[var(--border)] space-y-2.5">
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 items-end">
                            <div className="lg:col-span-4">
                                <label htmlFor="spt-filter-q" className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                                    Cari surat
                                </label>
                                <div className="relative">
                                    <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
                                    <input
                                        id="spt-filter-q"
                                        className="form-input pl-9 text-xs h-9"
                                        value={search}
                                        onChange={(e) => setSearch(e.target.value)}
                                        placeholder="Nomor surat, tujuan, keperluan, atau nama…"
                                    />
                                </div>
                            </div>
                            <div className="lg:col-span-2">
                                <label htmlFor="spt-filter-company" className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                                    Perusahaan
                                </label>
                                <select
                                    id="spt-filter-company"
                                    className="form-select text-xs h-9"
                                    value={companyFilter}
                                    onChange={(e) => {
                                        setCompanyFilter(e.target.value);
                                        setPage(1);
                                        setSelectedIds(new Set());
                                    }}
                                >
                                    <option value="all">Semua Perusahaan</option>
                                    <option value="WIG">WIG</option>
                                    <option value="MKI">MKI</option>
                                </select>
                            </div>
                            <div className="lg:col-span-2">
                                <label htmlFor="spt-filter-status" className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                                    Status
                                </label>
                                <select
                                    id="spt-filter-status"
                                    className="form-select text-xs h-9"
                                    value={statusFilter}
                                    onChange={(e) => {
                                        setStatusFilter(e.target.value);
                                        setPage(1);
                                        setSelectedIds(new Set());
                                    }}
                                >
                                    <option value="all">Semua Status</option>
                                    <option value="DRAFT">Draf</option>
                                    <option value="ISSUED">Terbit</option>
                                    <option value="COMPLETED">Selesai</option>
                                    <option value="CANCELLED">Dibatalkan</option>
                                </select>
                            </div>
                            <div className="lg:col-span-2">
                                <label htmlFor="spt-filter-start" className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                                    Dari tanggal
                                </label>
                                <input
                                    id="spt-filter-start"
                                    type="date"
                                    className="form-input text-xs h-9 px-2"
                                    value={startDate}
                                    onChange={(e) => {
                                        setStartDate(e.target.value);
                                        setPage(1);
                                        setSelectedIds(new Set());
                                    }}
                                />
                            </div>
                            <div className="lg:col-span-2">
                                <label htmlFor="spt-filter-end" className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                                    Sampai tanggal
                                </label>
                                <input
                                    id="spt-filter-end"
                                    type="date"
                                    className="form-input text-xs h-9 px-2"
                                    value={endDate}
                                    min={startDate || undefined}
                                    onChange={(e) => {
                                        setEndDate(e.target.value);
                                        setPage(1);
                                        setSelectedIds(new Set());
                                    }}
                                />
                            </div>
                        </div>
                        {hasActiveFilter && (
                            <div className="flex justify-end">
                                <button
                                    type="button"
                                    onClick={resetFilters}
                                    className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--primary)] hover:underline"
                                >
                                    <RotateCcw className="w-3.5 h-3.5" /> Atur Ulang Filter
                                </button>
                            </div>
                        )}
                    </div>

                    {/* Tabel Daftar SPT */}
                    {loadingList ? (
                        <ListSkeleton label="Memuat daftar surat tugas" />
                    ) : items.length === 0 ? (
                        hasActiveFilter ? (
                            <EmptyState
                                icon={Search}
                                title="Tidak ada surat yang cocok"
                                description="Ubah kata kunci pencarian atau atur ulang filter untuk melihat seluruh surat tugas."
                                action={
                                    <button type="button" onClick={resetFilters} className="btn btn-secondary btn-sm">
                                        <RotateCcw className="w-3.5 h-3.5" /> Atur Ulang Filter
                                    </button>
                                }
                            />
                        ) : (
                            <EmptyState
                                icon={Briefcase}
                                title="Belum ada surat perintah tugas"
                                description="Mulai buat surat pertama untuk mencetak Surat Perintah Tugas beserta lampiran biayanya."
                                action={
                                    <Link href="/dashboard/surat-tugas/create" className="btn btn-primary btn-sm">
                                        <Plus className="w-4 h-4" /> Buat Surat Tugas
                                    </Link>
                                }
                            />
                        )
                    ) : (
                        <div className="card overflow-hidden border border-[var(--border)] shadow-sm">
                            <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead className="w-10 text-center">
                                            <button
                                                type="button"
                                                onClick={toggleSelectAll}
                                                className="text-[var(--text-muted)] hover:text-[var(--text-primary)] p-0.5"
                                                title={isAllPageSelected ? "Batalkan pilihan halaman ini" : "Pilih semua di halaman ini"}
                                                aria-label={isAllPageSelected ? "Batalkan pilihan halaman ini" : "Pilih semua di halaman ini"}
                                            >
                                                {isAllPageSelected ? (
                                                    <CheckSquare className="w-4 h-4 text-[var(--primary)]" />
                                                ) : (
                                                    <Square className="w-4 h-4" />
                                                )}
                                            </button>
                                        </TableHead>
                                        <TableHead>Nomor Surat</TableHead>
                                        <TableHead>Tujuan & Keperluan</TableHead>
                                        <TableHead>Tanggal Dinas</TableHead>
                                        <TableHead>Penerima</TableHead>
                                        <TableHead className="text-right">Total Biaya</TableHead>
                                        <TableHead className="text-center">Status</TableHead>
                                        <TableHead className="text-right">Aksi</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody className="divide-y divide-[var(--border)]">
                                    {items.map((item) => {
                                        const isSelected = selectedIds.has(item.id);
                                        const meta = SPT_STATUS_META[item.status];
                                        return (
                                            <TableRow key={item.id} className={isSelected ? "bg-primary/5" : ""}>
                                                <TableCell className="text-center">
                                                    <button
                                                        type="button"
                                                        onClick={() => toggleSelectOne(item.id)}
                                                        className="text-[var(--text-muted)] hover:text-[var(--text-primary)] p-0.5"
                                                        aria-label={`Pilih surat ${item.letterNumber ?? item.destination}`}
                                                    >
                                                        {isSelected ? (
                                                            <CheckSquare className="w-4 h-4 text-[var(--primary)]" />
                                                        ) : (
                                                            <Square className="w-4 h-4" />
                                                        )}
                                                    </button>
                                                </TableCell>
                                                <TableCell>
                                                    <Link
                                                        href={`/dashboard/surat-tugas/${item.id}`}
                                                        className="font-mono text-xs font-bold text-[var(--primary)] hover:underline block"
                                                    >
                                                        {item.letterNumber ?? "Belum bernomor (Draf)"}
                                                    </Link>
                                                    <div className="flex items-center gap-1.5 mt-0.5">
                                                        <StatusBadge tone="neutral">{item.companyCode}</StatusBadge>
                                                        <span className="text-[10px] text-[var(--text-muted)]">
                                                            {formatSptDateLong(item.issueDateWib)}
                                                        </span>
                                                    </div>
                                                </TableCell>
                                                <TableCell className="max-w-[220px]">
                                                    <p className="text-xs font-semibold text-[var(--text-primary)] truncate">
                                                        {item.destination}
                                                    </p>
                                                    <p className="text-[11px] text-[var(--text-muted)] truncate" title={item.purpose}>
                                                        {item.purpose}
                                                    </p>
                                                </TableCell>
                                                <TableCell className="text-xs text-[var(--text-secondary)] whitespace-nowrap">
                                                    {formatSptDateRange(item.startDateWib, item.endDateWib)}
                                                </TableCell>
                                                <TableCell>
                                                    <p className="text-xs font-semibold text-[var(--text-primary)]">
                                                        {item.assigneeCount} orang
                                                    </p>
                                                    <p className="text-[11px] text-[var(--text-muted)] truncate max-w-[170px]" title={item.assigneeNames.join(", ")}>
                                                        {item.assigneeNames.join(", ")}
                                                    </p>
                                                </TableCell>
                                                <TableCell className="text-right font-mono text-xs font-bold text-[var(--text-primary)] whitespace-nowrap">
                                                    {item.includeCostAttachment ? formatRupiahSpt(item.grandTotal) : (
                                                        <span className="font-sans font-normal text-[var(--text-muted)]">Tanpa biaya</span>
                                                    )}
                                                </TableCell>
                                                <TableCell className="text-center">
                                                    <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
                                                </TableCell>
                                                <TableCell className="text-right">
                                                    <div className="inline-flex items-center gap-1">
                                                        <Link
                                                            href={`/dashboard/surat-tugas/${item.id}`}
                                                            className="btn btn-secondary btn-sm !py-1 !px-2 text-xs"
                                                            title="Lihat Detail"
                                                            aria-label={`Lihat detail surat ${item.letterNumber ?? item.destination}`}
                                                        >
                                                            <Eye className="w-3.5 h-3.5" />
                                                        </Link>
                                                        <button
                                                            type="button"
                                                            disabled={printingId !== null}
                                                            onClick={() => void handleQuickPrintPdf(item.id)}
                                                            className="btn btn-secondary btn-sm !py-1 !px-2 text-xs"
                                                            title="Unduh PDF"
                                                            aria-label={`Unduh PDF surat ${item.letterNumber ?? item.destination}`}
                                                        >
                                                            {printingId === item.id ? (
                                                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                                            ) : (
                                                                <Download className="w-3.5 h-3.5 text-red-500" />
                                                            )}
                                                        </button>
                                                        <button
                                                            type="button"
                                                            disabled={duplicatingId !== null}
                                                            onClick={() => void handleDuplicate(item)}
                                                            className="btn btn-secondary btn-sm !py-1 !px-2 text-xs"
                                                            title="Buat Salinan (Draf)"
                                                            aria-label={`Salin surat ${item.letterNumber ?? item.destination}`}
                                                        >
                                                            {duplicatingId === item.id ? (
                                                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                                            ) : (
                                                                <Copy className="w-3.5 h-3.5" />
                                                            )}
                                                        </button>
                                                        {item.status === "DRAFT" && (
                                                            <button
                                                                type="button"
                                                                onClick={() => handleDeleteDraft(item)}
                                                                className="btn btn-secondary btn-sm !py-1 !px-2 text-xs text-[var(--destructive-text)]"
                                                                title="Hapus Draf"
                                                                aria-label={`Hapus draf ${item.destination}`}
                                                            >
                                                                <Trash2 className="w-3.5 h-3.5" />
                                                            </button>
                                                        )}
                                                    </div>
                                                </TableCell>
                                            </TableRow>
                                        );
                                    })}
                                </TableBody>
                            </Table>

                            <DataTablePagination
                                currentPage={page}
                                totalPages={totalPages}
                                totalItems={totalItems}
                                pageSize={pageSize}
                                onPageChange={setPage}
                                onPageSizeChange={(next) => {
                                    setPageSize(next);
                                    setPage(1);
                                }}
                                itemLabel="surat tugas"
                            />

                            <BulkActionBar
                                selectedCount={activeSelectedCount}
                                totalCount={items.length}
                                allSelected={isAllPageSelected}
                                onSelectAll={() => setSelectedIds(new Set(items.map((i) => i.id)))}
                                onClearSelection={() => setSelectedIds(new Set())}
                                itemLabel="surat tugas"
                            >
                                <button
                                    type="button"
                                    disabled={exportingFormat !== null}
                                    onClick={() => void handleExportRecap("pdf", true)}
                                    className="btn btn-primary btn-sm flex items-center gap-1.5"
                                >
                                    {exportingFormat === "pdf" ? (
                                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    ) : (
                                        <Download className="w-3.5 h-3.5" />
                                    )}
                                    Ekspor PDF ({activeSelectedCount})
                                </button>
                                <button
                                    type="button"
                                    disabled={exportingFormat !== null}
                                    onClick={() => void handleExportRecap("excel", true)}
                                    className="btn btn-secondary btn-sm flex items-center gap-1.5 border border-[var(--border)]"
                                >
                                    {exportingFormat === "excel" ? (
                                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    ) : (
                                        <FileSpreadsheet className="w-3.5 h-3.5" />
                                    )}
                                    Ekspor Excel ({activeSelectedCount})
                                </button>
                            </BulkActionBar>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
