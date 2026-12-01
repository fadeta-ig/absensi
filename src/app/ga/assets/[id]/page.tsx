"use client";

import { useEffect, useState, useCallback, useMemo, useRef, use, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
    AlertCircle,
    ArrowLeft, Edit3, ArrowRightLeft, Package, QrCode,
    History, ClipboardCheck, Loader2, Trash2, Wrench, Printer, RefreshCw,
} from "lucide-react";
import { AssetWithHistory, AssetHistoryRow, AssetCondition } from "@/lib/types/asset";
import { KondisiBadge, StatusBadge, CategoryBadge, HolderIcon } from "@/features/ga/components/badges/AssetBadges";
import {
    getAssetKondisiLabel,
    getChecklistForCategory,
    getHolderDisplayName,
    getMaintenanceStatusLabel,
    isSafeHttpUrl,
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

function SpecRow({ label, value }: { label: string; value: string | null | undefined }) {
    return (
        <div className="flex flex-col py-3 border-b border-[var(--border)] last:border-0">
            <span className="text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider">{label}</span>
            <span className="text-sm font-medium text-[var(--text-primary)] mt-1">
                {value || <span className="text-[var(--text-muted)] italic">Belum diisi</span>}
            </span>
        </div>
    );
}

function buildChecklistState(categoryName?: string | null, categoryPrefix?: string | null): Record<string, boolean> {
    const items = getChecklistForCategory(categoryName, categoryPrefix);
    return items.reduce<Record<string, boolean>>((acc, item) => {
        acc[item.key] = true;
        return acc;
    }, {});
}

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
    const hasTopDialogOpen = () =>
        typeof document !== "undefined" &&
        document.querySelectorAll('[role="dialog"][aria-modal="true"]').length > 1;

    // Dialog Inspeksi
    const [showInspection, setShowInspection] = useState(false);
    const [submittingInsp, setSubmittingInsp] = useState(false);
    const [inspData, setInspData] = useState<{ kondisi: AssetCondition; notes: string; chk: Record<string, boolean> }>({
        kondisi: "BAIK",
        notes: "",
        chk: buildChecklistState(null),
    });

    // Dialog Servis & Perawatan
    const [showMaintenance, setShowMaintenance] = useState(false);
    const [submittingMaint, setSubmittingMaint] = useState(false);
    const [maintData, setMaintData] = useState({
        vendorName: "",
        cost: "",
        startDate: toWIBDateString(),
        estimatedEndDate: "",
        status: "IN_PROGRESS",
        notes: "",
        attachmentUrl: "",
    });

    const checklistTemplate = useMemo(
        () => getChecklistForCategory(asset?.category?.name, asset?.category?.prefix),
        [asset?.category?.name, asset?.category?.prefix]
    );

    const openInspectionModal = useCallback(() => {
        setInspData({
            kondisi: asset?.kondisi ?? "BAIK",
            notes: "",
            chk: buildChecklistState(asset?.category?.name, asset?.category?.prefix),
        });
        setShowInspection(true);
    }, [asset?.category?.name, asset?.category?.prefix, asset?.kondisi]);

    // Reset state saat id berubah
    useEffect(() => {
        setHistory([]);
        setHistoryLoaded(false);
        setHistoryError(null);
        setInspections([]);
        setInspLoaded(false);
        setInspError(null);
        setMaintenances([]);
        setMaintLoaded(false);
        setMaintError(null);
    }, [id]);

    const assetAbortRef = useRef<AbortController | null>(null);

    const fetchAsset = useCallback(async (silent = false) => {
        assetAbortRef.current?.abort();
        const controller = new AbortController();
        assetAbortRef.current = controller;

        if (!silent) setLoading(true);
        setLoadError(null);
        try {
            const res = await fetch(`/api/assets/${encodeURIComponent(id)}`, { signal: controller.signal });
            if (res.status === 401 || res.status === 403) {
                router.replace(`/scan/${encodeURIComponent(id)}`);
                return;
            }
            if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Aset tidak ditemukan."));
            const data: AssetWithHistory = await res.json();
            if (controller.signal.aborted) return;
            setAsset(data);
            setQrUrl(`/api/assets/qr?assetId=${encodeURIComponent(data.id)}&v=2`);
        } catch (error) {
            if (error instanceof DOMException && error.name === "AbortError") return;
            reportClientError("GaAssetDetailPage", "Gagal memuat detail aset", error, { assetId: id });
            const message = getFriendlyClientErrorMessage(
                error,
                "Detail aset belum dapat dimuat. Periksa koneksi lalu coba lagi."
            );
            setLoadError(message);
        } finally {
            if (!controller.signal.aborted) {
                setLoading(false);
            }
        }
    }, [id, router]);

    useEffect(() => {
        void fetchAsset(false);
        return () => assetAbortRef.current?.abort();
    }, [fetchAsset]);

    const tabParamHandledRef = useRef<string | null>(null);
    useEffect(() => {
        const tab = searchParams.get("tab");
        if (!tab || !asset || tabParamHandledRef.current === `${id}:${tab}`) return;
        tabParamHandledRef.current = `${id}:${tab}`;
        if (tab === "inspections") {
            setActiveTab("inspections");
            openInspectionModal();
        } else if (tab === "maintenance") {
            setActiveTab("maintenance");
            if (asset.status !== "RETIRED") {
                setShowMaintenance(true);
            }
        }
    }, [searchParams, asset, id, openInspectionModal]);

    const fetchHistory = useCallback(async () => {
        setHistoryError(null);
        try {
            const res = await fetch(`/api/assets/history?assetId=${encodeURIComponent(id)}`);
            if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Riwayat mutasi aset belum dapat dimuat."));
            const data = await res.json();
            setHistory(Array.isArray(data) ? data : []);
        } catch (error) {
            reportClientError("GaAssetDetailPage", "Gagal memuat riwayat mutasi aset", error, { assetId: id });
            setHistoryError(
                getFriendlyClientErrorMessage(
                    error,
                    "Riwayat mutasi belum dapat dimuat. Periksa koneksi lalu coba lagi."
                )
            );
        } finally {
            setHistoryLoaded(true);
        }
    }, [id]);

    const fetchInspections = useCallback(async () => {
        setInspError(null);
        try {
            const res = await fetch(`/api/assets/${encodeURIComponent(id)}/inspect`);
            if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Riwayat inspeksi aset belum dapat dimuat."));
            const data = await res.json();
            setInspections(Array.isArray(data) ? data : []);
        } catch (error) {
            reportClientError("GaAssetDetailPage", "Gagal memuat inspeksi aset", error, { assetId: id });
            setInspError(
                getFriendlyClientErrorMessage(
                    error,
                    "Riwayat inspeksi belum dapat dimuat. Periksa koneksi lalu coba lagi."
                )
            );
        } finally {
            setInspLoaded(true);
        }
    }, [id]);

    const fetchMaintenances = useCallback(async () => {
        setMaintError(null);
        try {
            const res = await fetch(`/api/assets/${encodeURIComponent(id)}/maintenance`);
            if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Riwayat servis aset belum dapat dimuat."));
            const data = await res.json();
            setMaintenances(Array.isArray(data) ? data : []);
        } catch (error) {
            reportClientError("GaAssetDetailPage", "Gagal memuat riwayat servis aset", error, { assetId: id });
            setMaintError(
                getFriendlyClientErrorMessage(
                    error,
                    "Riwayat servis belum dapat dimuat. Periksa koneksi lalu coba lagi."
                )
            );
        } finally {
            setMaintLoaded(true);
        }
    }, [id]);

    useEffect(() => {
        if (activeTab === "history" && !historyLoaded) {
            void fetchHistory();
        }
        if (activeTab === "inspections" && !inspLoaded) {
            void fetchInspections();
        }
        if (activeTab === "maintenance" && !maintLoaded) {
            void fetchMaintenances();
        }
    }, [activeTab, historyLoaded, inspLoaded, maintLoaded, fetchHistory, fetchInspections, fetchMaintenances]);

    const handleRetire = async () => {
        setRetiring(true);
        try {
            const res = await fetch(`/api/assets/${encodeURIComponent(id)}/retire`, { method: "POST" });
            if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Aset belum berhasil dinonaktifkan."));
            toast("Aset berhasil dinonaktifkan.", "success");
            router.push("/ga/assets");
            router.refresh();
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
        if (retiring || !asset) return;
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
            const res = await fetch(`/api/assets/${encodeURIComponent(id)}/inspect`, {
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
            setInspError(null);
            setInspLoaded(true);
            setInspections(prev => [data, ...prev]);
            setShowInspection(false);
            await fetchAsset(true);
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
        const parsedCost = maintData.cost.trim() ? Number(maintData.cost) : 0;
        try {
            const res = await fetch(`/api/assets/${encodeURIComponent(id)}/maintenance`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    vendorName: maintData.vendorName.trim(),
                    cost: Number.isFinite(parsedCost) && parsedCost >= 0 ? parsedCost : 0,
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
            setMaintError(null);
            setMaintLoaded(true);
            setMaintenances(prev => [data, ...prev]);
            setShowMaintenance(false);
            setMaintData({
                vendorName: "",
                cost: "",
                startDate: toWIBDateString(),
                estimatedEndDate: "",
                status: "IN_PROGRESS",
                notes: "",
                attachmentUrl: "",
            });
            await fetchAsset(true);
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

        const trimmedVendor = maintData.vendorName.trim();
        if (!trimmedVendor) {
            toast("Nama tempat servis atau vendor wajib diisi.", "error");
            return;
        }
        if (maintData.estimatedEndDate && maintData.startDate && maintData.estimatedEndDate < maintData.startDate) {
            toast("Perkiraan selesai tidak boleh lebih awal dari tanggal mulai servis.", "error");
            return;
        }
        const trimmedUrl = maintData.attachmentUrl.trim();
        if (trimmedUrl && !isSafeHttpUrl(trimmedUrl)) {
            toast("Tautan bukti atau nota harus diawali http:// atau https://.", "error");
            return;
        }

        const parsedCost = maintData.cost.trim() ? Number(maintData.cost) : 0;
        const safeCost = Number.isFinite(parsedCost) && parsedCost >= 0 ? parsedCost : 0;
        const restoredStatusLabel =
            asset.holderType === "COMPANY_OWNED"
                ? "Milik Perusahaan"
                : asset.holderType === "GA_POOL"
                    ? "Tersedia"
                    : "Digunakan";
        const statusImpact =
            maintData.status === "IN_PROGRESS"
                ? " Status aset otomatis berubah menjadi Perbaikan."
                : maintData.status === "COMPLETED" && asset.status === "MAINTENANCE"
                    ? ` Status aset otomatis kembali menjadi ${restoredStatusLabel}.`
                    : "";

        confirm({
            title: "Simpan catatan servis?",
            message: `Catatan servis di "${trimmedVendor}" dengan status ${getMaintenanceStatusLabel(maintData.status)} dan biaya ${formatRupiah(safeCost)} akan disimpan.${statusImpact}`,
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
            <div className="max-w-3xl mx-auto p-6 space-y-4">
                <div
                    role="alert"
                    className="flex items-start gap-2 rounded-xl border border-[var(--destructive-border)] bg-[var(--destructive-bg)] p-4 text-sm text-[var(--destructive-text)]"
                >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{loadError || "Aset tidak ditemukan."}</span>
                </div>
                <div className="flex items-center gap-3">
                    <button
                        type="button"
                        onClick={() => void fetchAsset(false)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-[var(--border)] bg-[var(--card)] text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--secondary)]"
                    >
                        <RefreshCw size={14} /> Coba Lagi
                    </button>
                    <Link
                        href="/ga/assets"
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                        Kembali ke Daftar Aset
                    </Link>
                </div>
            </div>
        );
    }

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
                    <Link
                        href="/ga/assets"
                        aria-label="Kembali ke daftar aset"
                        className="p-2 border border-[var(--border)] bg-[var(--card)] text-[var(--text-secondary)] rounded-lg hover:bg-[var(--secondary)] transition-colors"
                    >
                        <ArrowLeft size={18} />
                    </Link>
                    <div>
                        <div className="flex items-center gap-2 flex-wrap mb-1">
                            <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">{asset.name}</h1>
                            <CategoryBadge prefix={asset.category?.prefix} name={asset.category?.name || "Aset"} />
                        </div>
                        <p className="text-sm font-mono text-[var(--text-secondary)]">{asset.assetCode}</p>
                    </div>
                </div>
                <div className="flex gap-2 w-full md:w-auto">
                    <Link
                        href={`/ga/assets/${id}/assign`}
                        className="flex-1 md:flex-none flex items-center justify-center gap-2 bg-[var(--info-bg)] text-[var(--info)] border border-[var(--info-border)] px-4 py-2 rounded-lg text-sm font-semibold hover:opacity-90 transition-opacity"
                    >
                        <ArrowRightLeft size={16} /> Serah Terima
                    </Link>
                    <Link
                        href={`/ga/assets/${id}/edit`}
                        className="flex-1 md:flex-none flex items-center justify-center gap-2 bg-[var(--primary)] text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-[var(--primary-light)] transition-colors"
                    >
                        <Edit3 size={16} /> Ubah Aset
                    </Link>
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
                                <div className="flex items-center gap-2 flex-wrap">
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
                        <div className="flex border-b border-[var(--border)]" role="tablist" aria-label="Bagian detail aset">
                            {TABS.map(tab => {
                                const Icon = tab.icon;
                                const isActive = activeTab === tab.key;
                                return (
                                    <button
                                        key={tab.key}
                                        type="button"
                                        role="tab"
                                        aria-selected={isActive}
                                        aria-label={tab.label}
                                        title={tab.label}
                                        onClick={() => setActiveTab(tab.key)}
                                        className={`flex-1 flex items-center justify-center gap-2 px-4 py-3 text-sm font-semibold transition-colors border-b-2 ${
                                            isActive
                                                ? "text-[var(--accent-foreground)] border-[var(--accent-foreground)] bg-[var(--secondary)]"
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
                                <InspectionTab
                                    inspections={inspections}
                                    loaded={inspLoaded}
                                    error={inspError}
                                    onAdd={openInspectionModal}
                                    onRefresh={fetchInspections}
                                />
                            )}

                            {activeTab === "maintenance" && (
                                <MaintenanceTab
                                    maintenances={maintenances}
                                    loaded={maintLoaded}
                                    error={maintError}
                                    disabledAdd={asset.status === "RETIRED"}
                                    onAdd={() => setShowMaintenance(true)}
                                    onRefresh={fetchMaintenances}
                                />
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
                                <img src={qrUrl} alt={`Kode QR ${asset.assetCode}`} className="w-full h-full object-contain" />
                            </div>
                        )}
                        <p className="text-xs text-[var(--text-secondary)]">
                            Pindai kode QR ini untuk melihat informasi aset atau mencatat inspeksi fisik.
                        </p>
                        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                            <button
                                type="button"
                                disabled={!qrUrl}
                                onClick={() => {
                                    if (qrUrl) window.open(qrUrl, "_blank", "noopener,noreferrer");
                                }}
                                className="text-xs font-semibold text-[var(--category-1)] bg-[var(--category-1-bg)] px-3 py-1.5 rounded-lg hover:opacity-90 disabled:opacity-50 transition-opacity"
                            >
                                Buka Gambar QR
                            </button>
                            <Link
                                href={`/ga/assets/print?assetId=${encodeURIComponent(asset.id)}`}
                                className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--text-secondary)] bg-[var(--secondary)] border border-[var(--border)] px-3 py-1.5 rounded-lg hover:bg-[var(--muted)] transition-colors"
                            >
                                <Printer size={13} /> Cetak Label
                            </Link>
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
                    onClose={() => {
                        if (!submittingInsp && !hasTopDialogOpen()) setShowInspection(false);
                    }}
                    className="max-w-md !p-0 overflow-hidden"
                    disableClose={submittingInsp}
                >
                    <div className="p-6 border-b border-[var(--border)] flex items-center justify-between">
                        <h2 className="text-lg font-bold text-[var(--text-primary)]">Catat Inspeksi Baru</h2>
                    </div>
                    <form onSubmit={handleInspect} className="p-6 flex flex-col gap-5">
                        <div>
                            <label htmlFor="insp-kondisi" className="text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2 block">
                                Kondisi Fisik Saat Ini
                            </label>
                            <select
                                id="insp-kondisi"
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
                            <span className="text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2 block">
                                Daftar Periksa Fisik
                            </span>
                            <div className="space-y-2 bg-[var(--secondary)] border border-[var(--border)] p-3 rounded-lg">
                                {checklistTemplate.map(item => (
                                    <label key={item.key} className="flex items-center gap-3 p-1 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={Boolean(inspData.chk[item.key])}
                                            onChange={(e) => setInspData(prev => ({ ...prev, chk: { ...prev.chk, [item.key]: e.target.checked } }))}
                                            className="w-4 h-4 rounded accent-[var(--primary)]"
                                        />
                                        <span className="text-sm font-medium text-[var(--text-primary)]">{item.label}</span>
                                    </label>
                                ))}
                            </div>
                        </div>
                        <div>
                            <label htmlFor="insp-notes" className="text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2 block">
                                Catatan Tambahan
                            </label>
                            <textarea
                                id="insp-notes"
                                value={inspData.notes}
                                maxLength={500}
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
                    onClose={() => {
                        if (!submittingMaint && !hasTopDialogOpen()) setShowMaintenance(false);
                    }}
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
                            <label htmlFor="maint-vendor" className="text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2 block">
                                Nama Vendor / Tempat Servis *
                            </label>
                            <input
                                id="maint-vendor"
                                type="text"
                                required
                                maxLength={191}
                                value={maintData.vendorName}
                                onChange={e => setMaintData(prev => ({ ...prev, vendorName: e.target.value }))}
                                placeholder="Contoh: Pusat Servis Resmi Lenovo"
                                className="form-input"
                            />
                        </div>
                        <div className="grid grid-cols-2 gap-4">
                            <div>
                                <label htmlFor="maint-start" className="text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2 block">
                                    Tanggal Mulai *
                                </label>
                                <input
                                    id="maint-start"
                                    type="date"
                                    required
                                    value={maintData.startDate}
                                    onChange={e => setMaintData(prev => ({ ...prev, startDate: e.target.value }))}
                                    className="form-input"
                                />
                            </div>
                            <div>
                                <label htmlFor="maint-est-end" className="text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2 block">
                                    Perkiraan Selesai
                                </label>
                                <input
                                    id="maint-est-end"
                                    type="date"
                                    min={maintData.startDate || undefined}
                                    value={maintData.estimatedEndDate}
                                    onChange={e => setMaintData(prev => ({ ...prev, estimatedEndDate: e.target.value }))}
                                    className="form-input"
                                />
                            </div>
                        </div>
                        <div className="grid grid-cols-2 gap-4">
                            <div>
                                <label htmlFor="maint-cost" className="text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2 block">
                                    Perkiraan Biaya (Rp)
                                </label>
                                <input
                                    id="maint-cost"
                                    type="number"
                                    min="0"
                                    step="1"
                                    placeholder="0"
                                    value={maintData.cost}
                                    onChange={e => setMaintData(prev => ({ ...prev, cost: e.target.value }))}
                                    className="form-input font-mono"
                                />
                            </div>
                            <div>
                                <label htmlFor="maint-status" className="text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2 block">
                                    Status Pengerjaan
                                </label>
                                <select
                                    id="maint-status"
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
                            <label htmlFor="maint-notes" className="text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2 block">
                                Keluhan / Catatan
                            </label>
                            <textarea
                                id="maint-notes"
                                maxLength={2000}
                                value={maintData.notes}
                                onChange={e => setMaintData(prev => ({ ...prev, notes: e.target.value }))}
                                rows={2}
                                placeholder="Contoh: Baterai mengembung dan perlu penggantian..."
                                className="form-textarea"
                            />
                        </div>
                        <div>
                            <label htmlFor="maint-url" className="text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2 block">
                                Tautan Bukti / Nota (Opsional)
                            </label>
                            <input
                                id="maint-url"
                                type="url"
                                maxLength={500}
                                value={maintData.attachmentUrl}
                                onChange={e => setMaintData(prev => ({ ...prev, attachmentUrl: e.target.value }))}
                                placeholder="https://contoh.com/nota-servis"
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
                                {submittingMaint ? "Menyimpan..." : "Simpan Servis"}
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
