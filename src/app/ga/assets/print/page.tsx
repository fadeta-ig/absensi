"use client";

import { Suspense, useEffect, useState, useCallback } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Printer, CheckSquare, Square, Search, Filter, AlertCircle, Loader2, X } from "lucide-react";
import QRCode from "react-qr-code";
import { AssetWithHistory } from "@/lib/types/asset";
import { formatCategoryBadgeName, getCategoryPrintColor } from "@/features/ga/lib/assetLabels";
import { getFriendlyClientErrorMessage, getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import { useConfirm } from "@/components/ConfirmModal";

function PrintLabelsContent() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const confirm = useConfirm();

    const preselectedAssetId = searchParams.get("assetId");

    const [assets, setAssets] = useState<AssetWithHistory[]>([]);
    const [categories, setCategories] = useState<{ id: string; name: string; prefix: string }[]>([]);
    const [loading, setLoading] = useState(true);
    const [selectedIds, setSelectedIds] = useState<Set<string>>(() =>
        preselectedAssetId ? new Set([preselectedAssetId]) : new Set()
    );
    const [loadError, setLoadError] = useState("");

    const [search, setSearch] = useState("");
    const [categoryFilter, setCategoryFilter] = useState("ALL");

    useEffect(() => {
        const loadCategories = async () => {
            try {
                const res = await fetch("/api/assets/categories");
                if (!res.ok) {
                    throw new Error(await getResponseErrorMessage(res, "Daftar kategori aset belum dapat dimuat."));
                }
                const data = await res.json();
                setCategories(Array.isArray(data) ? data : []);
            } catch (err) {
                reportClientError("PrintLabelsPage", "Gagal memuat kategori aset untuk cetak label", err);
                setCategories([]);
            }
        };

        void loadCategories();
    }, []);

    const fetchAssets = useCallback(async () => {
        setLoading(true);
        setLoadError("");
        try {
            const params = new URLSearchParams({ limit: "5000" });
            if (search.trim()) params.set("search", search.trim());
            if (categoryFilter !== "ALL") params.set("category", categoryFilter);

            const res = await fetch(`/api/assets?${params.toString()}`);
            if (!res.ok) {
                throw new Error(await getResponseErrorMessage(res, "Daftar aset untuk cetak label belum dapat dimuat."));
            }

            const parsed = await res.json();
            const list: AssetWithHistory[] = Array.isArray(parsed?.data)
                ? parsed.data
                : Array.isArray(parsed)
                    ? parsed
                    : [];
            setAssets(list);
        } catch (err) {
            reportClientError("PrintLabelsPage", "Gagal memuat aset untuk cetak label", err, { search, categoryFilter });
            setAssets([]);
            setLoadError(
                getFriendlyClientErrorMessage(
                    err,
                    "Daftar aset gagal dimuat. Periksa koneksi lalu coba lagi."
                )
            );
        } finally {
            setLoading(false);
        }
    }, [search, categoryFilter]);

    useEffect(() => {
        const timer = setTimeout(() => {
            void fetchAssets();
        }, 300);
        return () => clearTimeout(timer);
    }, [fetchAssets]);

    const toggleSelection = (id: string) => {
        setSelectedIds(prev => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    const allVisibleSelected = assets.length > 0 && assets.every(a => selectedIds.has(a.id));

    const toggleAll = () => {
        if (allVisibleSelected) {
            setSelectedIds(prev => {
                const next = new Set(prev);
                assets.forEach(a => next.delete(a.id));
                return next;
            });
        } else {
            setSelectedIds(prev => {
                const next = new Set(prev);
                assets.forEach(a => next.add(a.id));
                return next;
            });
        }
    };

    const handleClearSelection = () => {
        if (selectedIds.size === 0) return;
        confirm({
            title: "Kosongkan pilihan label?",
            message: `${selectedIds.size} aset yang sudah dipilih akan dibatalkan dari daftar cetak.`,
            confirmLabel: "Kosongkan Pilihan",
            cancelLabel: "Batal",
            variant: "warning",
            onConfirm: () => {
                setSelectedIds(new Set());
            },
        });
    };

    const selectedAssets = assets.filter(a => selectedIds.has(a.id));

    const handlePrint = () => {
        if (selectedAssets.length === 0) return;
        confirm({
            title: `Cetak ${selectedAssets.length} label QR?`,
            message: `Sistem akan membuka jendela cetak peramban dengan tata letak kertas A4 (4 kolom) untuk ${selectedAssets.length} label aset terpilih.`,
            confirmLabel: "Buka Jendela Cetak",
            cancelLabel: "Batal",
            variant: "info",
            onConfirm: () => {
                setTimeout(() => window.print(), 150);
            },
        });
    };

    return (
        <div className="max-w-5xl mx-auto flex flex-col gap-6">
            {/* Tampilan Layar (Disembunyikan Saat Cetak) */}
            <div className="print:hidden flex flex-col gap-6">
                {/* Header */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-center gap-4">
                        <button
                            type="button"
                            onClick={() => router.back()}
                            aria-label="Kembali ke halaman sebelumnya"
                            className="p-2 border border-[var(--border)] bg-[var(--card)] text-[var(--text-secondary)] rounded-lg hover:bg-[var(--secondary)] transition-colors"
                        >
                            <ArrowLeft size={18} />
                        </button>
                        <div>
                            <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">Cetak Label QR</h1>
                            <p className="text-sm text-[var(--text-secondary)] mt-1">
                                Pilih aset yang akan dicetak menjadi stiker QR pada kertas A4.
                            </p>
                        </div>
                    </div>
                    <div className="flex items-center gap-2">
                        {selectedAssets.length > 0 && (
                            <button
                                type="button"
                                onClick={handleClearSelection}
                                className="flex items-center gap-1.5 border border-[var(--border)] bg-[var(--card)] text-[var(--text-secondary)] px-3.5 py-2.5 rounded-lg text-sm font-semibold hover:bg-[var(--secondary)] transition-colors"
                            >
                                <X size={15} /> Kosongkan
                            </button>
                        )}
                        <button
                            type="button"
                            disabled={selectedAssets.length === 0}
                            onClick={handlePrint}
                            className="flex items-center gap-2 bg-[var(--primary)] text-white px-5 py-2.5 rounded-lg text-sm font-semibold hover:bg-[var(--primary-light)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors shadow-sm"
                        >
                            <Printer size={16} />
                            Cetak {selectedAssets.length > 0 ? `(${selectedAssets.length})` : ""}
                        </button>
                    </div>
                </div>

                {loadError && (
                    <div
                        role="alert"
                        className="rounded-xl border border-[var(--destructive-border)] bg-[var(--destructive-bg)] px-4 py-3 flex items-center justify-between gap-3 text-sm text-[var(--destructive-text)]"
                    >
                        <div className="flex items-start gap-2">
                            <AlertCircle size={18} className="shrink-0 mt-0.5" />
                            <span>{loadError}</span>
                        </div>
                        <button
                            type="button"
                            onClick={() => void fetchAssets()}
                            className="shrink-0 px-3 py-1 rounded-lg bg-[var(--card)] border border-[var(--destructive-border)] text-xs font-semibold hover:opacity-90"
                        >
                            Coba Lagi
                        </button>
                    </div>
                )}

                {/* Pemilih Aset */}
                <div className="bg-[var(--card)] border border-[var(--border)] rounded-xl overflow-hidden shadow-sm flex flex-col max-h-[500px]">
                    <div className="px-4 py-3 border-b border-[var(--border)] flex flex-col sm:flex-row gap-3 items-center bg-[var(--secondary)] justify-between">
                        <div className="flex gap-2 items-center w-full sm:w-auto">
                            <button
                                type="button"
                                onClick={toggleAll}
                                disabled={loading || assets.length === 0}
                                className="flex items-center gap-2 text-sm font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors disabled:opacity-50"
                            >
                                {allVisibleSelected ? (
                                    <CheckSquare size={16} className="text-[var(--primary)]" />
                                ) : (
                                    <Square size={16} />
                                )}
                                Pilih Semua ({assets.length})
                            </button>
                            <span className="text-xs font-bold text-[var(--primary)] bg-[color-mix(in_srgb,var(--primary)_12%,transparent)] border border-[color-mix(in_srgb,var(--primary)_30%,transparent)] px-2.5 py-1 rounded-full whitespace-nowrap">
                                {selectedAssets.length} Terpilih
                            </span>
                        </div>
                        <div className="flex gap-2 w-full sm:w-auto">
                            <div className="relative flex-1 sm:w-52">
                                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" size={14} />
                                <input
                                    type="text"
                                    placeholder="Cari kode atau nama aset..."
                                    value={search}
                                    onChange={(e) => setSearch(e.target.value)}
                                    className="w-full pl-8 pr-3 py-1.5 text-sm bg-[var(--card)] text-[var(--text-primary)] border border-[var(--border)] rounded-lg focus:outline-none focus:ring-2 focus:ring-[var(--ring)]"
                                />
                            </div>
                            <div className="relative w-full sm:w-44">
                                <Filter className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" size={14} />
                                <select
                                    value={categoryFilter}
                                    onChange={(e) => setCategoryFilter(e.target.value)}
                                    aria-label="Filter kategori cetak label"
                                    className="w-full pl-8 pr-3 py-1.5 text-sm bg-[var(--card)] text-[var(--text-primary)] border border-[var(--border)] rounded-lg focus:outline-none focus:ring-2 focus:ring-[var(--ring)] appearance-none"
                                >
                                    <option value="ALL">Semua Kategori</option>
                                    {categories.map(c => (
                                        <option key={c.id} value={c.prefix}>{c.name} ({c.prefix})</option>
                                    ))}
                                </select>
                            </div>
                        </div>
                    </div>

                    <div className="overflow-y-auto p-3 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2 bg-[var(--secondary)]">
                        {loading ? (
                            <div className="col-span-full p-10 text-center text-[var(--text-muted)] flex flex-col items-center gap-2" role="status">
                                <Loader2 className="w-6 h-6 animate-spin text-[var(--primary)]" />
                                <p className="text-sm font-medium">Memuat daftar aset...</p>
                            </div>
                        ) : loadError ? (
                            <div className="col-span-full p-8 text-center text-[var(--destructive-text)]">
                                <AlertCircle className="w-8 h-8 mx-auto mb-2 opacity-70" />
                                <p className="text-sm font-semibold">{loadError}</p>
                            </div>
                        ) : assets.length === 0 ? (
                            <div className="col-span-full p-8 text-center text-[var(--text-muted)]">
                                <p className="text-sm font-semibold">Tidak ada aset yang cocok untuk dicetak.</p>
                            </div>
                        ) : (
                            assets.map(asset => {
                                const isSelected = selectedIds.has(asset.id);
                                return (
                                    <button
                                        key={asset.id}
                                        type="button"
                                        onClick={() => toggleSelection(asset.id)}
                                        className={`text-left flex items-center gap-3 p-3 border rounded-lg cursor-pointer transition-all ${
                                            isSelected
                                                ? "bg-[color-mix(in_srgb,var(--primary)_10%,var(--card))] border-[var(--primary)] shadow-sm"
                                                : "bg-[var(--card)] border-[var(--border)] hover:bg-[var(--muted)]"
                                        }`}
                                    >
                                        <div className={isSelected ? "text-[var(--primary)]" : "text-[var(--text-muted)]"}>
                                            {isSelected ? <CheckSquare size={16} /> : <Square size={16} />}
                                        </div>
                                        <div className="flex flex-col overflow-hidden">
                                            <span className="text-xs font-bold font-mono text-[var(--text-primary)] truncate">
                                                {asset.assetCode}
                                            </span>
                                            <span className="text-[11px] text-[var(--text-secondary)] truncate">{asset.name}</span>
                                        </div>
                                    </button>
                                );
                            })
                        )}
                    </div>
                </div>

                {/* Bagian Pratinjau */}
                {selectedAssets.length > 0 && (
                    <div>
                        <p className="font-semibold text-[var(--text-secondary)] mb-3 uppercase tracking-wider text-xs">
                            Pratinjau Label
                        </p>
                        <div className="flex flex-wrap gap-4">
                            {selectedAssets.slice(0, 4).map(asset => (
                                <QrLabel key={`preview-${asset.id}`} asset={asset} />
                            ))}
                            {selectedAssets.length > 4 && (
                                <div className="w-[148px] h-[205px] border-2 border-dashed border-[var(--border)] rounded-xl flex items-center justify-center text-[var(--text-muted)] text-sm font-semibold">
                                    +{selectedAssets.length - 4} lainnya
                                </div>
                            )}
                        </div>
                    </div>
                )}
            </div>

            {/* Area Cetak (Hanya Terlihat Saat Print) */}
            {selectedAssets.length > 0 && (
                <div>
                    <style
                        dangerouslySetInnerHTML={{
                            __html: `
                        @media print {
                            body * { visibility: hidden; }
                            .print-area, .print-area * { visibility: visible; }
                            .print-area { position: absolute; left: 0; top: 0; width: 100%; padding: 8mm; box-sizing: border-box; }
                            @page { margin: 8mm; size: A4; }
                        }
                    `,
                        }}
                    />
                    <div className="print-area hidden print:block">
                        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "6mm" }}>
                            {selectedAssets.map(asset => (
                                <QrLabel key={`print-${asset.id}`} asset={asset} />
                            ))}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

function QrLabel({ asset }: { asset: AssetWithHistory }) {
    const accentColor = getCategoryPrintColor(asset.category?.prefix, asset.category?.name);

    return (
        <div
            style={{
                width: "4.8cm",
                height: "6.6cm",
                background: "#ffffff",
                border: `2px solid ${accentColor}`,
                borderRadius: "10px",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "space-between",
                padding: "6px 6px 8px",
                overflow: "hidden",
                breakInside: "avoid",
                boxShadow: "0 2px 8px rgba(0,0,0,0.08)",
                fontFamily: "system-ui, sans-serif",
            }}
        >
            {/* Baris Atas: Logo & Kategori */}
            <div
                style={{
                    width: "100%",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    padding: "0 2px",
                    marginBottom: "2px",
                }}
            >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                    src="/assets/wits.png"
                    alt="WITS"
                    style={{ height: "22px", width: "auto", objectFit: "contain", borderRadius: "4px" }}
                />
                <span
                    style={{
                        fontSize: "7px",
                        fontWeight: 700,
                        color: accentColor,
                        background: `${accentColor}18`,
                        padding: "2px 6px",
                        borderRadius: "999px",
                        letterSpacing: "0.06em",
                        textTransform: "uppercase",
                    }}
                >
                    {formatCategoryBadgeName(asset.category?.name)}
                </span>
            </div>

            {/* Kode QR */}
            <div
                style={{
                    background: "#f8fafc",
                    borderRadius: "8px",
                    padding: "6px",
                    border: "1px solid #e2e8f0",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                }}
            >
                <QRCode
                    value={typeof window !== "undefined" ? `${window.location.origin}/scan/${asset.id}` : ""}
                    size={98}
                    level="M"
                    fgColor="#000000"
                    bgColor="#f8fafc"
                    style={{ width: "2.8cm", height: "2.8cm", display: "block" }}
                />
            </div>

            {/* Informasi Aset */}
            <div
                style={{
                    width: "100%",
                    textAlign: "center",
                    paddingTop: "4px",
                }}
            >
                <div
                    style={{
                        width: "32px",
                        height: "2px",
                        background: accentColor,
                        borderRadius: "999px",
                        margin: "0 auto 4px",
                    }}
                />
                <div
                    style={{
                        fontFamily: "monospace",
                        fontSize: "10px",
                        fontWeight: 800,
                        color: "#1e293b",
                        letterSpacing: "0.08em",
                    }}
                >
                    {asset.assetCode}
                </div>
                <div
                    style={{
                        fontSize: "8px",
                        color: "#64748b",
                        marginTop: "2px",
                        lineHeight: 1.3,
                        overflow: "hidden",
                        display: "-webkit-box",
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: "vertical",
                    }}
                >
                    {asset.name}
                </div>
            </div>
        </div>
    );
}

export default function PrintLabelsPage() {
    return (
        <Suspense fallback={<div className="py-12 text-center text-sm text-[var(--text-secondary)]">Memuat halaman cetak label QR...</div>}>
            <PrintLabelsContent />
        </Suspense>
    );
}
