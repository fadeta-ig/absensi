"use client";

import { useEffect, useState, useCallback, use, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
    AlertCircle,
    ArrowLeft, Edit3, ArrowRightLeft, Package, QrCode,
    History, ClipboardCheck, Loader2, Trash2, Wrench, Printer,
} from "lucide-react";
import { AssetWithHistory, AssetHistoryRow, AssetCondition } from "@/lib/types/asset";
import { KondisiBadge, StatusBadge, CategoryBadge, HolderIcon } from "@/features/ga/components/badges/AssetBadges";
import {
    getAssetKondisiLabel,
    getHolderDisplayName,
    getMaintenanceStatusLabel,
} from "@/features/ga/lib/assetLabels";
import { formatRupiah } from "@/lib/utils/formatters";
import { formatDisplayDate } from "@/lib/utils";
import { toWIBDateString } from "@/lib/timezone";
import { useToast } from "@/components/Toast";
import { useConfirm } from "@/components/ConfirmModal";
import { getFriendlyClientErrorMessage, getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import AccessibleModal from "@/components/ui/AccessibleModal";

import { HistoryTab } from "./components/HistoryTab";
import { InspectionTab, InspectionRow } from "./components/InspectionTab";
import { MaintenanceTab, MaintenanceRow } from "./components/MaintenanceTab";

type TabKey = "spec" | "history" | "inspections" | "maintenance";

const DEFAULT_INSPECTION_CHECKLIST: Record<string, boolean> = {
    "Kondisi Fisik": true,
    "Fungsi dan Sistem": true,
    "Kelengkapan": true,
};

function AssetDetailContent({ id }: { id: string }) {
    const router = useRouter();
    const searchParams = useSearchParams();
    const toast = useToast();
    const confirm = useConfirm();
    const [asset, setAsset] = useState<AssetWithHistory | null>(null);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [qrUrl, setQrUrl] = useState<string | null>(null);

    // Tabs
    const [activeTab, setActiveTab] = useState<TabKey>("spec");
    const [history, setHistory] = useState<AssetHistoryRow[]>([]);
    const [inspections, setInspections] = useState<InspectionRow[]>([]);
    const [historyLoaded, setHistoryLoaded] = useState(false);
    const [inspLoaded, setInspLoaded] = useState(false);
    const [historyError, setHistoryError] = useState<string | null>(null);
    const [inspError, setInspError] = useState<string | null>(null);

    // Maintenance
    const [maintenances, setMaintenances] = useState<MaintenanceRow[]>([]);
    const [maintLoaded, setMaintLoaded] = useState(false);
    const [maintError, setMaintError] = useState<string | null>(null);

    const [retiring, setRetiring] = useState(false);

    // Dialog Inspeksi
    const [showInspection, setShowInspection] = useState(false);
    const [submittingInsp, setSubmittingInsp] = useState(false);
    const [inspData, setInspData] = useState<{ kondisi: AssetCondition; notes: string; chk: Record<string, boolean> }>({
        kondisi: "BAIK",
        notes: "",
        chk: { ...DEFAULT_INSPECTION_CHECKLIST },
    });

    // Dialog Servis & Perawatan
    const [showMaintenance, setShowMaintenance] = useState(false);
    const [submittingMaint, setSubmittingMaint] = useState(false);
    const [maintData, setMaintData] = useState({
        vendorName: "",
        cost: 0,
        startDate: toWIBDateString(),
        estimatedEndDate: "",
        status: "IN_PROGRESS",
        notes: "",
        attachmentUrl: "",
    });

    const fetchAsset = useCallback(async () => {
        setLoadError(null);
        try {
            const res = await fetch(`/api/assets/${id}`);
            if (res.status === 401 || res.status === 403) {
                router.replace(`/scan/${id}`);
                return;
            }
            if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Aset tidak ditemukan."));
            setAsset(await res.json());
            setQrUrl(`/api/assets/qr?assetId=${id}&v=2`);
        } catch (error) {
            reportClientError("GaAssetDetailPage", "Gagal memuat detail aset", error, { assetId: id });
            const message = getFriendlyClientErrorMessage(
                error,
                "Detail aset belum dapat dimuat. Periksa koneksi lalu coba lagi."
            );
            setLoadError(message);
            toast(message, "error");
        } finally {
            setLoading(false);
        }
    }, [id, router, toast]);

    useEffect(() => {
        void fetchAsset();
    }, [fetchAsset]);

    useEffect(() => {
        const tab = searchParams.get("tab");
        if (tab === "inspections") {
            setActiveTab("inspections");
            setShowInspection(true);
        } else if (tab === "maintenance") {
            setActiveTab("maintenance");
            setShowMaintenance(true);
        }
    }, [searchParams]);

    const fetchHistory = useCallback(async () => {
        setHistoryError(null);
        try {
            const res = await fetch(`/api/assets/history?assetId=${id}`);
            if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Riwayat mutasi aset belum dapat dimuat."));
            const data = await res.json();
            setHistory(Array.isArray(data) ? data : []);
        } catch (error) {
            reportClientError("GaAssetDetailPage", "Gagal memuat riwayat mutasi aset", error, { assetId: id });
            const message = getFriendlyClientErrorMessage(
                error,
                "Riwayat mutasi belum dapat dimuat. Periksa koneksi lalu coba lagi."
            );
            setHistoryError(message);
            toast(message, "error");
        }
    }, [id, toast]);

    useEffect(() => {
        if (activeTab === "history" && !historyLoaded) {
            void fetchHistory().finally(() => setHistoryLoaded(true));
        }
        if (activeTab === "inspections" && !inspLoaded) {
            const loadInspections = async () => {
                setInspError(null);
                try {
                    const res = await fetch(`/api/assets/${id}/inspect`);
                    if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Riwayat inspeksi aset belum dapat dimuat."));
                    const data = await res.json();
                    setInspections(Array.isArray(data) ? data : []);
                } catch (error) {
                    reportClientError("GaAssetDetailPage", "Gagal memuat inspeksi aset", error, { assetId: id });
                    const message = getFriendlyClientErrorMessage(
                        error,
                        "Riwayat inspeksi belum dapat dimuat. Periksa koneksi lalu coba lagi."
                    );
                    setInspError(message);
                    toast(message, "error");
                } finally {
                    setInspLoaded(true);
                }
            };
            void loadInspections();
        }
        if (activeTab === "maintenance" && !maintLoaded) {
            const loadMaintenance = async () => {
                setMaintError(null);
                try {
                    const res = await fetch(`/api/assets/${id}/maintenance`);
                    if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Riwayat servis aset belum dapat dimuat."));
                    const data = await res.json();
                    setMaintenances(Array.isArray(data) ? data : []);
                } catch (error) {
                    reportClientError("GaAssetDetailPage", "Gagal memuat riwayat servis aset", error, { assetId: id });
                    const message = getFriendlyClientErrorMessage(
                        error,
                        "Riwayat servis belum dapat dimuat. Periksa koneksi lalu coba lagi."
                    );
                    setMaintError(message);
                    toast(message, "error");
                } finally {
                    setMaintLoaded(true);
                }
            };
            void loadMaintenance();
        }
    }, [activeTab, id, historyLoaded, inspLoaded, maintLoaded, fetchHistory, toast]);

    const handleRetire = async () => {
        setRetiring(true);
        try {
            const res = await fetch(`/api/assets/${id}/retire`, { method: "POST" });
            if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Aset belum berhasil dinonaktifkan."));
            toast("Aset berhasil dinonaktifkan.", "success");
            router.push("/ga/assets");
        } catch (error) {
            reportClientError("GaAssetDetailPage", "Gagal menonaktifkan aset", error, { assetId: id });
            toast(
                getFriendlyClientErrorMessage(
                    error,
                    "Aset belum dinonaktifkan. Periksa koneksi lalu coba lagi."
                ),
                "error"
            );
        } finally {
            setRetiring(false);
        }
    };

    const confirmRetire = () => {
        if (!asset) return;
        confirm({
            title: "Nonaktifkan aset ini?",
            message: `Aset "${asset.name}" (${asset.assetCode}) akan diubah menjadi Nonaktif, dilepas dari pemegang saat ini, dan tidak lagi tersedia untuk operasional.`,
            confirmLabel: "Nonaktifkan Aset",
            cancelLabel: "Batal",
            variant: "danger",
            onConfirm: handleRetire,
        });
    };

    const executeInspect = async () => {
        setSubmittingInsp(true);
        try {
            const res = await fetch(`/api/assets/${id}/inspect`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    kondisiSaat: inspData.kondisi,
                    checklist: inspData.chk,
                    notes: inspData.notes.trim() || null,
                }),
            });
            if (!res.ok) {
                throw new Error(await getResponseErrorMessage(res, "Hasil inspeksi belum berhasil disimpan."));
            }

            const data = await res.json();
            setInspections(prev => [data, ...prev]);
            setShowInspection(false);
            setInspData({ kondisi: "BAIK", notes: "", chk: { ...DEFAULT_INSPECTION_CHECKLIST } });
            await fetchAsset();
            toast("Hasil inspeksi aset berhasil disimpan.", "success");
        } catch (error) {
            reportClientError("GaAssetDetailPage", "Gagal menyimpan inspeksi aset", error, { assetId: id });
            toast(
                getFriendlyClientErrorMessage(
                    error,
                    "Hasil inspeksi belum tersimpan. Periksa koneksi lalu coba lagi."
                ),
                "error"
            );
        } finally {
            setSubmittingInsp(false);
        }
    };

    const handleInspect = (e: React.FormEvent) => {
        e.preventDefault();
        if (submittingInsp || !asset) return;
        confirm({
            title: "Simpan hasil inspeksi?",
            message: `Hasil inspeksi untuk "${asset.name}" (${asset.assetCode}) dengan kondisi ${getAssetKondisiLabel(inspData.kondisi)} akan dicatat dan menyinkronkan kondisi aset.`,
            confirmLabel: "Simpan Inspeksi",
            cancelLabel: "Batal",
            variant: "info",
            onConfirm: executeInspect,
        });
    };

    const executeMaintenanceSubmit = async () => {
        setSubmittingMaint(true);
        try {
            const res = await fetch(`/api/assets/${id}/maintenance`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    vendorName: maintData.vendorName.trim(),
                    cost: Number(maintData.cost),
                    startDate: maintData.startDate,
                    estimatedEndDate: maintData.estimatedEndDate || null,
                    status: maintData.status,
                    notes: maintData.notes.trim() || null,
                    attachmentUrl: maintData.attachmentUrl.trim() || null,
                }),
            });
            if (!res.ok) {
                throw new Error(await getResponseErrorMessage(res, "Catatan servis belum berhasil disimpan."));
            }

            const data = await res.json();
            setMaintenances(prev => [data, ...prev]);
            setShowMaintenance(false);
            setMaintData({
                vendorName: "",
                cost: 0,
                startDate: toWIBDateString(),
                estimatedEndDate: "",
                status: "IN_PROGRESS",
                notes: "",
                attachmentUrl: "",
            });
            await fetchAsset();
            toast("Catatan servis berhasil disimpan.", "success");
        } catch (error) {
            reportClientError("GaAssetDetailPage", "Gagal menyimpan catatan servis aset", error, { assetId: id });
            toast(
                getFriendlyClientErrorMessage(
                    error,
                    "Catatan servis belum tersimpan. Periksa koneksi lalu coba lagi."
                ),
                "error"
            );
        } finally {
            setSubmittingMaint(false);
        }
    };

    const handleMaintenanceSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (submittingMaint || !asset) return;

        const statusImpact =
            maintData.status === "IN_PROGRESS"
                ? " Status aset otomatis berubah menjadi Perbaikan."
                : maintData.status === "COMPLETED" && asset.status === "MAINTENANCE"
                    ? " Status aset otomatis kembali menjadi Tersedia."
                    : "";

        confirm({
            title: "Simpan catatan servis?",
            message: `Catatan servis di "${maintData.vendorName.trim()}" dengan status ${getMaintenanceStatusLabel(maintData.status)} dan biaya ${formatRupiah(Number(maintData.cost) || 0)} akan disimpan.${statusImpact}`,
            confirmLabel: "Simpan Servis",
            cancelLabel: "Batal",
            variant: "info",
            onConfirm: executeMaintenanceSubmit,
        });
    };

    if (loading) {
        return (
            <div className="p-6 flex items-center gap-3 text-sm text-[var(--text-muted)]" role="status">
                <div className="spinner" />
                <span>Memuat detail aset...</span>
            </div>
        );
    }

    if (!asset) {
        return (
            <div className="p-6">
                <div
                    role="alert"
                    className="flex items-start gap-2 rounded-xl border border-[var(--destructive-border)] bg-[var(--destructive-bg)] p-4 text-sm text-[var(--destructive-text)]"
                >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{loadError || "Aset tidak ditemukan."}</span>
                </div>
            </div>
        );
    }

    const SpecRow = ({ label, value }: { label: string; value: string | null | undefined }) => (
        <div className="flex flex-col py-3 border-b border-[var(--border)] last:border-0">
            <span className="text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider">{label}</span>
            <span className="text-sm font-medium text-[var(--text-primary)] mt-1">
                {value || <span className="text-[var(--text-muted)] italic">Belum diisi</span>}
            </span>
        </div>
    );

    const TABS: { key: TabKey; label: string; icon: React.ElementType }[] = [
        { key: "spec", label: "Spesifikasi", icon: Package },
        { key: "history", label: "Riwayat Mutasi", icon: History },
        { key: "inspections", label: "Inspeksi", icon: ClipboardCheck },
        { key: "maintenance", label: "Servis & Perawatan", icon: Wrench },
    ];

    return (
        <div className="max-w-5xl mx-auto flex flex-col gap-6">
            {/* Header */}
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                <div className="flex items-center gap-4">
                    <button
                        type="button"
                        onClick={() => router.push("/ga/assets")}
                        aria-label="Kembali ke daftar aset"
                        className="p-2 border border-[var(--border)] bg-[var(--card)] text-[var(--text-secondary)] rounded-lg hover:bg-[var(--secondary)] transition-colors"
                    >
                        <ArrowLeft size={18} />
                    </button>
                    <div>
                        <div className="flex items-center gap-2 flex-wrap mb-1">
                            <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">{asset.name}</h1>
                            <CategoryBadge prefix={asset.category?.prefix} name={asset.category?.name || "Aset"} />
                        </div>
                        <p className="text-sm font-mono text-[var(--text-secondary)]">{asset.assetCode}</p>
                    </div>
                </div>
                <div className="flex gap-2 w-full md:w-auto">
                    <button
                        type="button"
                        onClick={() => router.push(`/ga/assets/${id}/assign`)}
                        className="flex-1 md:flex-none flex items-center justify-center gap-2 bg-[var(--info-bg)] text-[var(--info)] border border-[var(--info-border)] px-4 py-2 rounded-lg text-sm font-semibold hover:opacity-90 transition-opacity"
                    >
                        <ArrowRightLeft size={16} /> Serah Terima
                    </button>
                    <button
                        type="button"
                        onClick={() => router.push(`/ga/assets/${id}/edit`)}
                        className="flex-1 md:flex-none flex items-center justify-center gap-2 bg-[var(--primary)] text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-[var(--primary-light)] transition-colors"
                    >
                        <Edit3 size={16} /> Ubah Aset
                    </button>
                </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <div className="lg:col-span-2 flex flex-col gap-6">
                    {/* Profil Status & Pemegang */}
                    <div className="bg-[var(--card)] border border-[var(--border)] rounded-xl p-6 shadow-sm">
                        <h2 className="text-base font-semibold text-[var(--text-primary)] mb-4 flex items-center gap-2">
                            <Package size={18} className="text-[var(--text-muted)]" /> Profil Status
                        </h2>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                            <div className="flex flex-col gap-2">
                                <span className="text-xs font-semibold text-[var(--text-secondary)] uppercase">Status & Kondisi</span>
                                <div className="flex items-center gap-2">
                                    <StatusBadge status={asset.status} />
                                    <KondisiBadge kondisi={asset.kondisi} />
                                </div>
                            </div>
                            <div className="flex flex-col gap-2">
                                <span className="text-xs font-semibold text-[var(--text-secondary)] uppercase">Pemegang Saat Ini</span>
                                <div className="flex items-center gap-2">
                                    <div className="w-8 h-8 rounded-full bg-[var(--secondary)] flex items-center justify-center border border-[var(--border)] shrink-0">
                                        <HolderIcon holderType={asset.holderType} />
                                    </div>
                                    <div className="flex flex-col min-w-0">
                                        <span className="font-medium text-[var(--text-primary)] text-sm truncate">
                                            {getHolderDisplayName(asset.holderType, asset.assignedEmployee?.name, asset.assignedToName)}
                                        </span>
                                        {asset.assignedEmployee?.position && asset.assignedEmployee.position !== "-" && (
                                            <span className="text-xs text-[var(--text-secondary)] truncate">{asset.assignedEmployee.position}</span>
                                        )}
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Navigasi Tab */}
                    <div className="bg-[var(--card)] border border-[var(--border)] rounded-xl shadow-sm overflow-hidden">
                        <div className="flex border-b border-[var(--border)]">
                            {TABS.map(tab => {
                                const Icon = tab.icon;
                                const isActive = activeTab === tab.key;
                                return (
                                    <button
                                        key={tab.key}
                                        type="button"
                                        onClick={() => setActiveTab(tab.key)}
                                        className={`flex-1 flex items-center justify-center gap-2 px-4 py-3 text-sm font-semibold transition-colors border-b-2 ${
                                            isActive
                                                ? "text-[var(--primary)] border-[var(--primary)] bg-[var(--secondary)]"
                                                : "text-[var(--text-muted)] border-transparent hover:text-[var(--text-secondary)]"
                                        }`}
                                    >
                                        <Icon size={15} />
                                        <span className="hidden sm:inline">{tab.label}</span>
                                    </button>
                                );
                            })}
                        </div>

                        <div className="p-6">
                            {activeTab === "spec" && (
                                <div>
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6">
                                        <SpecRow label="Merek" value={asset.manufacturer} />
                                        <SpecRow label="Model Spesifik" value={asset.modelName} />
                                        <SpecRow label="Nomor Seri (S/N)" value={asset.serialNumber} />
                                        <SpecRow label="IMEI" value={asset.imei} />
                                    </div>
                                    {asset.keterangan && (
                                        <div className="mt-4 pt-4 border-t border-[var(--border)]">
                                            <span className="text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider">Catatan</span>
                                            <p className="text-sm text-[var(--text-secondary)] mt-1 bg-[var(--secondary)] p-3 rounded-lg border border-[var(--border)]">
                                                {asset.keterangan}
                                            </p>
                                        </div>
                                    )}
                                </div>
                            )}

                            {activeTab === "history" && (
                                <HistoryTab history={history} loaded={historyLoaded} error={historyError} onRefresh={fetchHistory} />
                            )}

                            {activeTab === "inspections" && (
                                <InspectionTab inspections={inspections} loaded={inspLoaded} error={inspError} onAdd={() => setShowInspection(true)} />
                            )}

                            {activeTab === "maintenance" && (
                                <MaintenanceTab maintenances={maintenances} loaded={maintLoaded} error={maintError} onAdd={() => setShowMaintenance(true)} />
                            )}
                        </div>
                    </div>
                </div>

                <div className="flex flex-col gap-6">
                    {/* Kode QR Aset */}
                    <div className="bg-[var(--card)] border border-[var(--border)] rounded-xl p-6 shadow-sm flex flex-col items-center text-center">
                        <h2 className="text-sm font-semibold text-[var(--text-primary)] mb-4 w-full text-left flex items-center gap-2">
                            <QrCode size={16} className="text-[var(--text-muted)]" /> Kode QR Aset
                        </h2>
                        {qrUrl && (
                            <div className="p-2 border-2 border-dashed border-[var(--border)] rounded-xl mb-4 bg-white w-48 h-48 flex items-center justify-center overflow-hidden">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src={`/api/assets/qr?assetId=${asset.id}&v=2`} alt={`Kode QR ${asset.assetCode}`} className="w-full h-full object-contain" />
                            </div>
                        )}
                        <p className="text-xs text-[var(--text-secondary)]">
                            Pindai kode QR ini untuk melihat info aset atau mencatat inspeksi fisik.
                        </p>
                        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                            <button
                                type="button"
                                onClick={() => window.open(qrUrl || "", "_blank", "noopener,noreferrer")}
                                className="text-xs font-semibold text-[var(--category-1)] bg-[var(--category-1-bg)] px-3 py-1.5 rounded-lg hover:opacity-90 transition-opacity"
                            >
                                Buka Gambar QR
                            </button>
                            <button
                                type="button"
                                onClick={() => router.push(`/ga/assets/print?assetId=${asset.id}`)}
                                className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--text-secondary)] bg-[var(--secondary)] border border-[var(--border)] px-3 py-1.5 rounded-lg hover:bg-[var(--muted)] transition-colors"
                            >
                                <Printer size={13} /> Cetak Label
                            </button>
                        </div>
                    </div>

                    {/* Pembelian & Garansi */}
                    <div className="bg-[var(--card)] border border-[var(--border)] rounded-xl p-6 shadow-sm">
                        <h2 className="text-sm font-semibold text-[var(--text-primary)] mb-4">Pembelian & Garansi</h2>
                        <div className="flex flex-col">
                            <SpecRow label="Tanggal Beli" value={asset.purchaseDate ? formatDisplayDate(asset.purchaseDate) : null} />
                            <SpecRow label="Harga Beli" value={asset.purchasePrice !== null && asset.purchasePrice !== undefined ? formatRupiah(asset.purchasePrice) : null} />
                            <SpecRow label="Batas Garansi" value={asset.warrantyExpiry ? formatDisplayDate(asset.warrantyExpiry) : null} />
                        </div>
                    </div>

                    {/* Zona Nonaktif */}
                    {asset.status !== "RETIRED" && (
                        <div className="bg-[var(--card)] border border-[var(--destructive-border)] rounded-xl p-5 shadow-sm">
                            <h2 className="text-sm font-semibold text-[var(--destructive-text)] mb-2 flex items-center gap-2">
                                <Trash2 size={14} /> Penonaktifan Aset
                            </h2>
                            <p className="text-xs text-[var(--text-secondary)] mb-4 leading-relaxed">
                                Aset yang dinonaktifkan akan dilepas dari pemegang saat ini dan tidak dapat dipakai lagi untuk operasional.
                            </p>
                            <button
                                type="button"
                                onClick={confirmRetire}
                                disabled={retiring}
                                className="w-full py-2 bg-[var(--destructive-bg)] text-[var(--destructive-text)] border border-[var(--destructive-border)] rounded-lg text-sm font-semibold hover:opacity-90 transition-opacity disabled:opacity-60"
                            >
                                {retiring ? "Menonaktifkan..." : "Nonaktifkan Aset"}
                            </button>
                        </div>
                    )}
                </div>
            </div>

            {/* Dialog Inspeksi */}
            {showInspection && (
                <AccessibleModal
                    ariaLabel="Catat inspeksi aset"
                    onClose={() => setShowInspection(false)}
                    className="max-w-md !p-0 overflow-hidden"
                    disableClose={submittingInsp}
                >
                    <div className="p-6 border-b border-[var(--border)] flex items-center justify-between">
                        <h2 className="text-lg font-bold text-[var(--text-primary)]">Catat Inspeksi Baru</h2>
                    </div>
                    <form onSubmit={handleInspect} className="p-6 flex flex-col gap-5">
                        <div>
                            <label className="text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2 block">
                                Kondisi Fisik Saat Ini
                            </label>
                            <select
                                required
                                value={inspData.kondisi}
                                onChange={e => setInspData(prev => ({ ...prev, kondisi: e.target.value as AssetCondition }))}
                                className="form-select"
                            >
                                <option value="BAIK">Baik</option>
                                <option value="KURANG_BAIK">Kurang Baik</option>
                                <option value="RUSAK">Rusak</option>
                            </select>
                        </div>
                        <div>
                            <label className="text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2 block">
                                Daftar Periksa Standar
                            </label>
                            <div className="space-y-2 bg-[var(--secondary)] border border-[var(--border)] p-3 rounded-lg">
                                {Object.entries(inspData.chk).map(([key, val]) => (
                                    <label key={key} className="flex items-center gap-3 p-1 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={val}
                                            onChange={(e) => setInspData(prev => ({ ...prev, chk: { ...prev.chk, [key]: e.target.checked } }))}
                                            className="w-4 h-4 rounded accent-[var(--primary)]"
                                        />
                                        <span className="text-sm font-medium text-[var(--text-primary)]">{key}</span>
                                    </label>
                                ))}
                            </div>
                        </div>
                        <div>
                            <label className="text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2 block">
                                Catatan Tambahan
                            </label>
                            <textarea
                                value={inspData.notes}
                                onChange={e => setInspData(prev => ({ ...prev, notes: e.target.value }))}
                                rows={3}
                                placeholder="Tuliskan temuan fisik atau kerusakan bila ada..."
                                className="form-textarea"
                            />
                        </div>
                        <div className="flex justify-end gap-3 pt-2">
                            <button
                                type="button"
                                onClick={() => setShowInspection(false)}
                                disabled={submittingInsp}
                                className="px-4 py-2 border border-[var(--border)] bg-[var(--card)] rounded-lg text-sm font-semibold text-[var(--text-secondary)] hover:bg-[var(--secondary)] transition-colors disabled:opacity-60"
                            >
                                Batal
                            </button>
                            <button
                                type="submit"
                                disabled={submittingInsp}
                                className="px-4 py-2 bg-[var(--primary)] text-white rounded-lg text-sm font-semibold hover:bg-[var(--primary-light)] transition-colors disabled:opacity-50 flex items-center gap-2"
                            >
                                {submittingInsp ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                                {submittingInsp ? "Menyimpan..." : "Simpan Inspeksi"}
                            </button>
                        </div>
                    </form>
                </AccessibleModal>
            )}

            {/* Dialog Servis & Perawatan */}
            {showMaintenance && (
                <AccessibleModal
                    ariaLabel="Catat servis dan perawatan aset"
                    onClose={() => setShowMaintenance(false)}
                    className="max-w-lg !p-0 overflow-hidden max-h-[90vh] flex flex-col"
                    disableClose={submittingMaint}
                >
                    <div className="p-6 border-b border-[var(--border)] flex items-center justify-between shrink-0">
                        <h2 className="text-lg font-bold text-[var(--text-primary)] flex items-center gap-2">
                            <Wrench size={20} className="text-[var(--text-secondary)]" /> Catat Servis & Perawatan
                        </h2>
                    </div>
                    <form onSubmit={handleMaintenanceSubmit} className="p-6 flex flex-col gap-5 overflow-y-auto">
                        <div>
                            <label className="text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2 block">
                                Nama Vendor / Tempat Servis *
                            </label>
                            <input
                                type="text"
                                required
                                value={maintData.vendorName}
                                onChange={e => setMaintData(prev => ({ ...prev, vendorName: e.target.value }))}
                                placeholder="Contoh: Pusat Servis Resmi Lenovo"
                                className="form-input"
                            />
                        </div>
                        <div className="grid grid-cols-2 gap-4">
                            <div>
                                <label className="text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2 block">
                                    Tanggal Mulai *
                                </label>
                                <input
                                    type="date"
                                    required
                                    value={maintData.startDate}
                                    onChange={e => setMaintData(prev => ({ ...prev, startDate: e.target.value }))}
                                    className="form-input"
                                />
                            </div>
                            <div>
                                <label className="text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2 block">
                                    Perkiraan Selesai
                                </label>
                                <input
                                    type="date"
                                    value={maintData.estimatedEndDate}
                                    onChange={e => setMaintData(prev => ({ ...prev, estimatedEndDate: e.target.value }))}
                                    className="form-input"
                                />
                            </div>
                        </div>
                        <div className="grid grid-cols-2 gap-4">
                            <div>
                                <label className="text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2 block">
                                    Perkiraan Biaya (Rp)
                                </label>
                                <input
                                    type="number"
                                    min="0"
                                    value={maintData.cost}
                                    onChange={e => setMaintData(prev => ({ ...prev, cost: Number(e.target.value) }))}
                                    className="form-input"
                                />
                            </div>
                            <div>
                                <label className="text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2 block">
                                    Status Pengerjaan
                                </label>
                                <select
                                    required
                                    value={maintData.status}
                                    onChange={e => setMaintData(prev => ({ ...prev, status: e.target.value }))}
                                    className="form-select"
                                >
                                    <option value="IN_PROGRESS">Sedang Diservis</option>
                                    <option value="COMPLETED">Selesai</option>
                                    <option value="CANCELLED">Dibatalkan</option>
                                </select>
                            </div>
                        </div>
                        <div>
                            <label className="text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2 block">
                                Keluhan / Catatan
                            </label>
                            <textarea
                                value={maintData.notes}
                                onChange={e => setMaintData(prev => ({ ...prev, notes: e.target.value }))}
                                rows={2}
                                placeholder="Contoh: Baterai mengembung dan perlu penggantian..."
                                className="form-textarea"
                            />
                        </div>
                        <div>
                            <label className="text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2 block">
                                Tautan Bukti / Nota (Opsional)
                            </label>
                            <input
                                type="url"
                                value={maintData.attachmentUrl}
                                onChange={e => setMaintData(prev => ({ ...prev, attachmentUrl: e.target.value }))}
                                placeholder="Tempel tautan foto nota atau kuitansi..."
                                className="form-input"
                            />
                        </div>
                        <div className="flex justify-end gap-3 pt-4 border-t border-[var(--border)] shrink-0">
                            <button
                                type="button"
                                onClick={() => setShowMaintenance(false)}
                                disabled={submittingMaint}
                                className="px-4 py-2 border border-[var(--border)] bg-[var(--card)] rounded-lg text-sm font-semibold text-[var(--text-secondary)] hover:bg-[var(--secondary)] transition-colors disabled:opacity-60"
                            >
                                Batal
                            </button>
                            <button
                                type="submit"
                                disabled={submittingMaint}
                                className="px-4 py-2 bg-[var(--primary)] text-white rounded-lg text-sm font-semibold hover:bg-[var(--primary-light)] transition-colors disabled:opacity-50 flex items-center gap-2"
                            >
                                {submittingMaint ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                                {submittingMaint ? "Menyimpan..." : "Simpan Catatan"}
                            </button>
                        </div>
                    </form>
                </AccessibleModal>
            )}
        </div>
    );
}

export default function AssetDetailPage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = use(params);
    return (
        <Suspense fallback={<div className="p-6 text-sm text-[var(--text-secondary)]">Memuat detail aset...</div>}>
            <AssetDetailContent id={id} />
        </Suspense>
    );
}
