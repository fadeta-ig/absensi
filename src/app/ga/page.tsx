"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
    Package, Smartphone, Laptop, Phone, Monitor, Tablet, Mouse,
    CheckCircle, AlertCircle, Wrench, TrendingUp, Clock, AlertTriangle, RefreshCw, Plus,
} from "lucide-react";
import Link from "next/link";
import { AssetWithHistory } from "@/lib/types/asset";
import { StatCard, CategoryStat } from "@/features/ga/components/AssetStatCards";
import { CategoryBadge } from "@/features/ga/components/badges/AssetBadges";
import { formatCategoryBadgeName, getCategoryVisualKind, getHolderTypeLabel } from "@/features/ga/lib/assetLabels";
import { formatRupiah } from "@/lib/utils/formatters";
import { getFriendlyClientErrorMessage, getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";

type AssetStats = {
    total: number;
    available: number;
    inUse: number;
    maintenance: number;
    rusak: number;
    totalNilai: number;
    byCategory: Array<{ name: string; prefix: string; count: number }>;
    expiringNomor: number;
    expiringWarranty: number;
};

function getCategoryIcon(prefix: string, name: string) {
    const kind = getCategoryVisualKind(prefix, name);
    switch (kind) {
        case "laptop":
            return { icon: <Laptop size={20} />, color: "var(--category-2)" };
        case "phone":
            return { icon: <Smartphone size={20} />, color: "var(--category-1)" };
        case "tablet":
            return { icon: <Tablet size={20} />, color: "var(--category-5)" };
        case "computer":
            return { icon: <Monitor size={20} />, color: "var(--info)" };
        case "sim":
            return { icon: <Phone size={20} />, color: "var(--success)" };
        case "accessory":
            return { icon: <Mouse size={20} />, color: "var(--warning)" };
        default:
            return { icon: <Package size={20} />, color: "var(--neutral)" };
    }
}

export default function GaDashboard() {
    const [stats, setStats] = useState<AssetStats | null>(null);
    const [recent, setRecent] = useState<AssetWithHistory[]>([]);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [loadError, setLoadError] = useState("");
    const abortRef = useRef<AbortController | null>(null);

    const loadDashboard = useCallback(async (isRefresh = false) => {
        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;

        if (isRefresh) {
            setRefreshing(true);
        } else {
            setLoading(true);
        }
        setLoadError("");

        try {
            const [statsRes, recentRes] = await Promise.all([
                fetch("/api/assets/stats?excludeCategory=NUM", { signal: controller.signal }),
                fetch("/api/assets?status=AVAILABLE&excludeCategory=NUM&limit=8", { signal: controller.signal }),
            ]);

            if (!statsRes.ok) {
                throw new Error(await getResponseErrorMessage(statsRes, "Statistik dasbor GA belum dapat dimuat."));
            }
            if (!recentRes.ok) {
                throw new Error(await getResponseErrorMessage(recentRes, "Daftar aset tersedia belum dapat dimuat."));
            }

            const statsData = (await statsRes.json()) as AssetStats;
            const recentData = await recentRes.json();
            if (controller.signal.aborted) return;

            const list = Array.isArray(recentData?.data) ? recentData.data : Array.isArray(recentData) ? recentData : [];
            setStats(statsData);
            setRecent(list.slice(0, 8));
        } catch (err) {
            if (err instanceof DOMException && err.name === "AbortError") return;
            reportClientError("GaDashboard", "Gagal memuat dasbor GA", err);
            if (!isRefresh) {
                setStats(null);
                setRecent([]);
            }
            setLoadError(
                getFriendlyClientErrorMessage(
                    err,
                    "Data dasbor GA belum dapat dimuat. Periksa koneksi lalu coba lagi."
                )
            );
        } finally {
            if (!controller.signal.aborted) {
                setLoading(false);
                setRefreshing(false);
            }
        }
    }, []);

    useEffect(() => {
        void loadDashboard(false);
        return () => abortRef.current?.abort();
    }, [loadDashboard]);

    if (loading) {
        return (
            <div className="flex flex-col items-center justify-center gap-3 min-h-[400px]" role="status">
                <div className="spinner" />
                <p className="text-sm text-[var(--text-secondary)]">Memuat ringkasan aset...</p>
            </div>
        );
    }

    return (
        <div className="space-y-6">
            {/* Header */}
            <div className="flex flex-col md:flex-row md:items-end md:justify-between border-b border-[var(--border)] pb-5 gap-4">
                <div>
                    <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">Dasbor GA</h1>
                    <p className="text-sm text-[var(--text-secondary)] mt-1">Ringkasan inventaris dan manajemen aset perusahaan WIG</p>
                </div>
                <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-[var(--success)] bg-[var(--success-bg)] px-3 py-1.5 rounded-full border border-[var(--success-border)]">
                        Status Operasional: Aktif
                    </span>
                    <button
                        type="button"
                        disabled={refreshing}
                        onClick={() => void loadDashboard(true)}
                        className="p-2 rounded-lg border border-[var(--border)] bg-[var(--card)] text-[var(--text-secondary)] hover:bg-[var(--secondary)] disabled:opacity-50 transition-colors"
                        title="Muat ulang data dasbor"
                        aria-label="Muat ulang data dasbor"
                    >
                        <RefreshCw size={15} className={refreshing ? "animate-spin" : ""} />
                    </button>
                </div>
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
                        onClick={() => void loadDashboard(Boolean(stats))}
                        className="shrink-0 px-3 py-1 rounded-lg bg-[var(--card)] border border-[var(--destructive-border)] text-xs font-semibold hover:opacity-90 transition-opacity"
                    >
                        Coba Lagi
                    </button>
                </div>
            )}

            {/* Peringatan Masa Berlaku */}
            {stats && (stats.expiringNomor > 0 || stats.expiringWarranty > 0) && (
                <div className="flex flex-col gap-3">
                    {stats.expiringNomor > 0 && (
                        <div className="bg-[var(--warning-bg)] border border-[var(--warning-border)] rounded-xl px-4 py-3 flex flex-wrap items-center gap-3">
                            <AlertTriangle size={18} className="text-[var(--warning)] shrink-0" />
                            <span className="text-sm text-[var(--warning)] font-medium">
                                {stats.expiringNomor.toLocaleString("id-ID")} kartu SIM sudah atau akan kedaluwarsa dalam 30 hari ke depan.
                            </span>
                            <Link
                                href="/ga/sim"
                                className="ml-auto shrink-0 text-sm text-[var(--warning)] underline font-semibold hover:opacity-80"
                            >
                                Lihat Kartu SIM
                            </Link>
                        </div>
                    )}
                    {stats.expiringWarranty > 0 && (
                        <div className="bg-[var(--destructive-bg)] border border-[var(--destructive-border)] rounded-xl px-4 py-3 flex flex-wrap items-center gap-3">
                            <AlertCircle size={18} className="text-[var(--destructive-text)] shrink-0" />
                            <span className="text-sm text-[var(--destructive-text)] font-medium">
                                {stats.expiringWarranty.toLocaleString("id-ID")} aset akan habis masa garansinya dalam 30 hari ke depan.
                            </span>
                            <Link
                                href="/ga/assets"
                                className="ml-auto shrink-0 text-sm text-[var(--destructive-text)] underline font-semibold hover:opacity-80"
                            >
                                Lihat Aset
                            </Link>
                        </div>
                    )}
                </div>
            )}

            {/* Kartu Statistik Utama */}
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
                <StatCard icon={<Package />} label="Total Aset" value={(stats?.total ?? 0).toLocaleString("id-ID")} bg="var(--category-1-bg)" color="var(--category-1)" />
                <StatCard icon={<TrendingUp />} label="Total Nilai Aset" value={formatRupiah(stats?.totalNilai ?? 0)} bg="var(--info-bg)" color="var(--info)" />
                <StatCard icon={<CheckCircle />} label="Tersedia (Stok GA)" value={(stats?.available ?? 0).toLocaleString("id-ID")} bg="var(--success-bg)" color="var(--success)" />
                <StatCard icon={<Clock />} label="Digunakan" value={(stats?.inUse ?? 0).toLocaleString("id-ID")} bg="var(--info-bg)" color="var(--info)" />
                <StatCard icon={<Wrench />} label="Perbaikan" value={(stats?.maintenance ?? 0).toLocaleString("id-ID")} bg="var(--warning-bg)" color="var(--warning)" />
                <StatCard icon={<AlertCircle />} label="Kondisi Rusak" value={(stats?.rusak ?? 0).toLocaleString("id-ID")} bg="var(--destructive-bg)" color="var(--destructive-text)" />
            </div>

            {/* Ringkasan per Kategori */}
            {stats && stats.byCategory.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    {stats.byCategory.map((cat) => {
                        const { icon, color } = getCategoryIcon(cat.prefix, cat.name);
                        return (
                            <CategoryStat
                                key={`${cat.prefix}-${cat.name}`}
                                icon={icon}
                                color={color}
                                label={formatCategoryBadgeName(cat.name)}
                                count={cat.count}
                            />
                        );
                    })}
                </div>
            )}

            {/* Tabel Stok Tersedia */}
            <div className="bg-[var(--card)] border border-[var(--border)] rounded-2xl overflow-hidden shadow-sm">
                <div className="px-5 py-4 border-b border-[var(--border)] flex justify-between items-center gap-3">
                    <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">Aset Tersedia di Stok GA</h2>
                    <Link
                        href="/ga/assets?status=AVAILABLE"
                        className="text-[13px] font-semibold text-[var(--accent-foreground)] hover:underline whitespace-nowrap"
                    >
                        Lihat Semua &rarr;
                    </Link>
                </div>
                <Table className="whitespace-nowrap">
                    <TableHeader>
                        <TableRow>
                            <TableHead>Kode Aset</TableHead>
                            <TableHead>Nama Aset</TableHead>
                            <TableHead>Kategori</TableHead>
                            <TableHead>Penyimpanan</TableHead>
                            <TableHead className="text-right">Aksi</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {recent.length === 0 ? (
                            <TableRow>
                                <TableCell colSpan={5} className="text-center py-8 text-[var(--text-muted)]">
                                    <p className="mb-3">Belum ada aset berstatus tersedia di Stok GA saat ini.</p>
                                    <Link
                                        href="/ga/assets/create"
                                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[var(--primary)] text-white hover:bg-[var(--primary-light)] transition-colors"
                                    >
                                        <Plus size={14} /> Tambah Aset Baru
                                    </Link>
                                </TableCell>
                            </TableRow>
                        ) : (
                            recent.map(asset => (
                                <TableRow key={asset.id} className="hover:bg-[var(--secondary)] transition-colors">
                                    <TableCell className="font-mono text-xs font-semibold text-[var(--text-secondary)]">
                                        {asset.assetCode}
                                    </TableCell>
                                    <TableCell className="font-medium text-[var(--text-primary)]">{asset.name}</TableCell>
                                    <TableCell>
                                        <CategoryBadge prefix={asset.category?.prefix} name={asset.category?.name || "Aset"} />
                                    </TableCell>
                                    <TableCell>
                                        <span className="text-xs text-[var(--text-secondary)] bg-[var(--secondary)] px-2.5 py-1 rounded-md font-medium border border-[var(--border)]">
                                            {getHolderTypeLabel(asset.holderType)}
                                        </span>
                                    </TableCell>
                                    <TableCell className="text-right">
                                        <Link
                                            href={`/ga/assets/${asset.id}`}
                                            className="text-xs font-semibold text-[var(--accent-foreground)] bg-[var(--accent)] hover:opacity-90 px-3 py-1.5 rounded-lg transition-opacity"
                                        >
                                            Lihat Detail
                                        </Link>
                                    </TableCell>
                                </TableRow>
                            ))
                        )}
                    </TableBody>
                </Table>
            </div>
        </div>
    );
}
