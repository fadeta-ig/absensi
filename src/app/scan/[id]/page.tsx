"use client";

import { useCallback, useEffect, useRef, useState, use, Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import {
    CheckCircle, AlertCircle, Smartphone, Laptop, Phone, Monitor, Tablet, Mouse,
    Package, ClipboardCheck, X, LogIn, ShieldCheck, User, Clock,
    ChevronRight, Cpu, Tag, Loader2,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { getFriendlyClientErrorMessage, getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import { notifyAuthChanged } from "@/lib/authEvents";
import FeedbackMessage from "@/components/ui/FeedbackMessage";
import AccessibleModal from "@/components/ui/AccessibleModal";
import { useConfirm } from "@/components/ConfirmModal";
import { useToast } from "@/components/Toast";
import { formatDisplayDate } from "@/lib/utils";
import {
    ASSET_KONDISI_META,
    formatCategoryBadgeName,
    getAssetKondisiLabel,
    getAssetKondisiMeta,
    getAssetStatusMeta,
    getCategoryVisualKind,
    getChecklistForCategory,
    getHolderDisplayName,
} from "@/features/ga/lib/assetLabels";
import type { AssetCondition, AssetStatus, HolderType } from "@/lib/types/asset";

type PublicAssetInfo = {
    id: string;
    assetCode: string;
    name: string;
    categoryName: string | null;
    status: AssetStatus;
    kondisi: AssetCondition;
    holderType: HolderType;
    assignedToName: string | null;
    manufacturer: string | null;
    modelName: string | null;
    lastInspection: { inspectedAt: string; kondisiSaat: AssetCondition } | null;
};

type PostLoginIntent = "inspect" | "detail";

function isGaOperatorPermissions(permissions?: string[] | null): boolean {
    return Boolean(permissions?.includes("ga.manage") && !permissions?.includes("hr.manage"));
}

function CategoryIcon({ name, size = 14 }: { name: string | null; size?: number }) {
    const kind = getCategoryVisualKind(null, name);
    if (kind === "phone") return <Smartphone size={size} />;
    if (kind === "laptop") return <Laptop size={size} />;
    if (kind === "tablet") return <Tablet size={size} />;
    if (kind === "computer") return <Monitor size={size} />;
    if (kind === "sim") return <Phone size={size} />;
    if (kind === "accessory") return <Mouse size={size} />;
    return <Package size={size} />;
}

function Badge({ label, color, bg, border }: { label: string; color: string; bg: string; border?: string }) {
    return (
        <span
            className="inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap"
            style={{ color, backgroundColor: bg, borderColor: border ?? "transparent" }}
        >
            {label}
        </span>
    );
}

function InfoRow({ label, value, icon: Icon }: { label: string; value: string | null | undefined; icon?: LucideIcon }) {
    return (
        <div className="flex items-center justify-between py-2.5 border-b border-[var(--border)] last:border-0">
            <span className="flex items-center gap-2 text-xs font-semibold text-[var(--text-secondary)]">
                {Icon && <Icon size={13} className="text-[var(--text-muted)]" />}
                {label}
            </span>
            <span className="text-sm font-medium text-[var(--text-primary)] text-right max-w-[55%] truncate">
                {value || <span className="text-[var(--text-muted)] italic font-normal">-</span>}
            </span>
        </div>
    );
}

function LoginModal({
    intent,
    onSuccess,
    onClose,
}: {
    intent: PostLoginIntent;
    onSuccess: () => void;
    onClose: () => void;
}) {
    const [employeeId, setEmployeeId] = useState("");
    const [password, setPassword] = useState("");
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError(null);
        setLoading(true);
        try {
            const res = await fetch("/api/auth/login", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ employeeId: employeeId.trim(), password }),
            });
            if (res.status === 401) {
                throw new Error("ID akun atau kata sandi tidak sesuai. Periksa kembali lalu coba lagi.");
            }
            if (!res.ok) {
                throw new Error(await getResponseErrorMessage(res, "ID akun atau kata sandi tidak sesuai. Periksa kembali lalu coba lagi."));
            }
            const data = await res.json();
            const allowed =
                intent === "inspect"
                    ? isGaOperatorPermissions(data.permissions)
                    : Boolean(data.permissions?.includes("ga.manage"));

            if (!allowed) {
                // Hapus sesi cookie yang baru saja dibuat agar tidak tertinggal di perangkat bersama
                await fetch("/api/auth/logout", { method: "POST" }).catch(() => undefined);
                notifyAuthChanged("logout");
                throw new Error(
                    intent === "inspect"
                        ? "Akses inspeksi terbatas untuk akun tim GA."
                        : "Akses detail internal aset terbatas untuk akun pengelola GA."
                );
            }
            notifyAuthChanged("login");
            onSuccess();
        } catch (err: unknown) {
            reportClientError("PublicAssetScanLogin", "Gagal masuk akun GA untuk inspeksi aset", err);
            setError(
                getFriendlyClientErrorMessage(
                    err,
                    "Gagal masuk ke akun GA. Periksa koneksi dan data akun lalu coba lagi."
                )
            );
        } finally {
            setLoading(false);
        }
    };

    return (
        <AccessibleModal
            ariaLabel="Masuk akun Admin GA"
            onClose={() => !loading && onClose()}
            disableClose={loading}
            className="w-full sm:max-w-sm !p-6 rounded-t-2xl sm:rounded-xl"
            overlayClassName="items-end sm:items-center !p-0 sm:!p-5"
        >
            <div className="flex items-center justify-between mb-5">
                <div className="flex items-center gap-3">
                    <div className="w-9 h-9 bg-[var(--secondary)] rounded-lg flex items-center justify-center border border-[var(--border)]">
                        <ShieldCheck size={18} className="text-[var(--text-secondary)]" />
                    </div>
                    <div>
                        <h3 className="text-sm font-bold text-[var(--text-primary)]">Masuk Admin GA</h3>
                        <p className="text-[11px] text-[var(--text-secondary)]">
                            {intent === "inspect"
                                ? "Verifikasi akun untuk mencatat inspeksi aset"
                                : "Verifikasi akun untuk membuka detail internal aset"}
                        </p>
                    </div>
                </div>
                <button
                    type="button"
                    disabled={loading}
                    onClick={onClose}
                    aria-label="Tutup jendela masuk"
                    className="p-1.5 text-[var(--text-muted)] hover:text-[var(--text-secondary)] disabled:opacity-50"
                >
                    <X size={18} />
                </button>
            </div>

            {error && (
                <div
                    className="mb-4 p-3 bg-[var(--destructive-bg)] border border-[var(--destructive-border)] rounded-lg text-xs font-medium text-[var(--destructive-text)]"
                    role="alert"
                >
                    {error}
                </div>
            )}

            <form onSubmit={handleSubmit} className="flex flex-col gap-3">
                <div>
                    <label htmlFor="scan-login-id" className="text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-1 block">
                        ID Akun
                    </label>
                    <input
                        id="scan-login-id"
                        type="text"
                        value={employeeId}
                        onChange={e => setEmployeeId(e.target.value)}
                        required
                        placeholder="Contoh: WIG002"
                        className="form-input"
                    />
                </div>
                <div>
                    <label htmlFor="scan-login-password" className="text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-1 block">
                        Kata Sandi
                    </label>
                    <input
                        id="scan-login-password"
                        type="password"
                        value={password}
                        onChange={e => setPassword(e.target.value)}
                        required
                        placeholder="Masukkan kata sandi"
                        className="form-input"
                    />
                </div>
                <button
                    type="submit"
                    disabled={loading}
                    className="mt-2 w-full py-2.5 bg-[var(--primary)] text-white rounded-lg text-sm font-semibold hover:bg-[var(--primary-light)] transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                >
                    {loading ? <><Loader2 size={15} className="animate-spin" /> Memverifikasi...</> : <><LogIn size={15} /> Masuk</>}
                </button>
            </form>
        </AccessibleModal>
    );
}

function InspectionSheet({
    asset,
    onClose,
    onSuccess,
}: {
    asset: PublicAssetInfo;
    onClose: () => void;
    onSuccess: () => void | Promise<void>;
}) {
    const confirm = useConfirm();
    const toast = useToast();
    const checklistItems = getChecklistForCategory(asset.categoryName);
    const [checklist, setChecklist] = useState<Record<string, boolean>>(
        () => Object.fromEntries(checklistItems.map(i => [i.key, true]))
    );
    const [kondisi, setKondisi] = useState<AssetCondition>(asset.kondisi);
    const [notes, setNotes] = useState("");
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const hasTopDialogOpen = () =>
        typeof document !== "undefined" &&
        document.querySelectorAll('[role="dialog"][aria-modal="true"]').length > 1;

    const toggleItem = (key: string) => {
        setChecklist(prev => ({ ...prev, [key]: !prev[key] }));
    };

    const executeSubmit = async () => {
        setSubmitting(true);
        setError(null);
        try {
            const res = await fetch(`/api/assets/${encodeURIComponent(asset.id)}/inspect`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ kondisiSaat: kondisi, checklist, notes: notes.trim() || null }),
            });
            if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Hasil inspeksi belum berhasil disimpan."));
            toast("Hasil inspeksi fisik berhasil disimpan.", "success");
            await onSuccess();
        } catch (err) {
            reportClientError("PublicAssetInspection", "Inspeksi aset gagal disimpan", err, { assetId: asset.id });
            setError(
                getFriendlyClientErrorMessage(
                    err,
                    "Hasil inspeksi belum tersimpan. Periksa koneksi lalu coba lagi."
                )
            );
        } finally {
            setSubmitting(false);
        }
    };

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (submitting) return;
        confirm({
            title: "Simpan hasil inspeksi?",
            message: `Hasil inspeksi fisik untuk "${asset.name}" (${asset.assetCode}) dengan kondisi ${getAssetKondisiLabel(kondisi)} akan dicatat.`,
            confirmLabel: "Simpan Inspeksi",
            cancelLabel: "Batal",
            variant: "info",
            onConfirm: executeSubmit,
        });
    };

    return (
        <AccessibleModal
            ariaLabel={`Formulir inspeksi fisik ${asset.name}`}
            onClose={() => !submitting && !hasTopDialogOpen() && onClose()}
            disableClose={submitting}
            className="w-full max-w-lg !p-0 rounded-t-2xl sm:rounded-xl flex flex-col max-h-[90vh] overflow-hidden"
            overlayClassName="items-end sm:items-center !p-0 sm:!p-5"
        >
            <div className="px-5 py-4 border-b border-[var(--border)] flex items-center justify-between flex-shrink-0">
                <div>
                    <h3 className="text-sm font-bold text-[var(--text-primary)]">Formulir Inspeksi Fisik</h3>
                    <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                        {asset.assetCode} - {asset.name}
                    </p>
                </div>
                <button
                    type="button"
                    onClick={onClose}
                    disabled={submitting}
                    aria-label="Tutup formulir inspeksi"
                    className="p-1.5 text-[var(--text-muted)] hover:text-[var(--text-secondary)] disabled:opacity-50"
                >
                    <X size={18} />
                </button>
            </div>

            <form id="asset-inspection-form" onSubmit={handleSubmit} className="overflow-y-auto flex-1 p-5 space-y-5">
                <div>
                    <span className="text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider block mb-3">
                        Daftar Periksa Komponen
                    </span>
                    <div className="space-y-2">
                        {checklistItems.map(item => (
                            <button
                                key={item.key}
                                type="button"
                                aria-pressed={Boolean(checklist[item.key])}
                                onClick={() => toggleItem(item.key)}
                                className={`w-full flex items-center justify-between px-3.5 py-3 rounded-lg border text-sm font-medium transition-colors ${
                                    checklist[item.key]
                                        ? "bg-[var(--success-bg)] border-[var(--success-border)] text-[var(--success)]"
                                        : "bg-[var(--destructive-bg)] border-[var(--destructive-border)] text-[var(--destructive-text)]"
                                }`}
                            >
                                <span>{item.label}</span>
                                {checklist[item.key] ? (
                                    <CheckCircle size={16} className="text-[var(--success)]" />
                                ) : (
                                    <AlertCircle size={16} className="text-[var(--destructive-text)]" />
                                )}
                            </button>
                        ))}
                    </div>
                </div>

                <div>
                    <span className="text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider block mb-3">
                        Penilaian Kondisi
                    </span>
                    <div className="flex gap-2">
                        {(["BAIK", "KURANG_BAIK", "RUSAK"] as AssetCondition[]).map(k => {
                            const cfg = ASSET_KONDISI_META[k];
                            const selected = kondisi === k;
                            return (
                                <button
                                    key={k}
                                    type="button"
                                    aria-pressed={selected}
                                    onClick={() => setKondisi(k)}
                                    className={`flex-1 py-2.5 rounded-lg text-xs font-bold border-2 transition-all ${
                                        selected
                                            ? "shadow-sm"
                                            : "bg-[var(--card)] text-[var(--text-secondary)] border-[var(--border)] hover:bg-[var(--secondary)]"
                                    }`}
                                    style={
                                        selected
                                            ? { backgroundColor: cfg.bg, color: cfg.color, borderColor: cfg.color }
                                            : undefined
                                    }
                                >
                                    {cfg.label}
                                </button>
                            );
                        })}
                    </div>
                </div>

                <div>
                    <div className="flex items-center justify-between mb-2">
                        <label htmlFor="scan-inspection-notes" className="text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider">
                            Catatan Tambahan
                        </label>
                        <span className="text-[11px] text-[var(--text-muted)]">{notes.length}/500</span>
                    </div>
                    <textarea
                        id="scan-inspection-notes"
                        value={notes}
                        maxLength={500}
                        onChange={e => setNotes(e.target.value)}
                        placeholder="Opsional. Tuliskan temuan fisik atau saran perawatan."
                        rows={3}
                        className="form-textarea resize-none"
                    />
                </div>

                {error && (
                    <FeedbackMessage variant="error">
                        {error}
                    </FeedbackMessage>
                )}
            </form>

            <div className="p-5 border-t border-[var(--border)] flex-shrink-0 bg-[var(--secondary)]">
                <button
                    type="submit"
                    form="asset-inspection-form"
                    disabled={submitting}
                    className="w-full py-2.5 bg-[var(--primary)] text-white rounded-lg text-sm font-semibold hover:bg-[var(--primary-light)] transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                >
                    {submitting ? (
                        <><Loader2 size={16} className="animate-spin" /> Menyimpan...</>
                    ) : (
                        <><ClipboardCheck size={16} /> Simpan Inspeksi</>
                    )}
                </button>
            </div>
        </AccessibleModal>
    );
}

function ScanPageInner({ id }: { id: string }) {
    const searchParams = useSearchParams();
    const router = useRouter();
    const [asset, setAsset] = useState<PublicAssetInfo | null>(null);
    const [loading, setLoading] = useState(true);
    const [notFound, setNotFound] = useState(false);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [showLogin, setShowLogin] = useState(false);
    const [loginIntent, setLoginIntent] = useState<PostLoginIntent>("inspect");
    const [showSheet, setShowSheet] = useState(false);
    const [isSuccess, setIsSuccess] = useState(false);

    const loadAsset = useCallback(async (options?: { silent?: boolean }) => {
        const silent = options?.silent ?? false;
        if (!silent) {
            setLoading(true);
            setNotFound(false);
            setLoadError(null);
        }
        try {
            const res = await fetch(`/api/public/assets/${encodeURIComponent(id)}`, { cache: "no-store" });
            if (res.status === 404) {
                if (!silent) {
                    setAsset(null);
                    setNotFound(true);
                }
                return;
            }
            if (!res.ok) {
                throw new Error(await getResponseErrorMessage(res, "Informasi aset belum dapat dimuat."));
            }
            setAsset(await res.json());
            setNotFound(false);
            setLoadError(null);
        } catch (error) {
            reportClientError("PublicAssetScanPage", "Gagal memuat data aset publik", error, { assetId: id });
            if (!silent) {
                setAsset(null);
                setLoadError(
                    getFriendlyClientErrorMessage(
                        error,
                        "Informasi aset belum dapat dimuat. Periksa koneksi lalu coba lagi."
                    )
                );
            }
        } finally {
            if (!silent) {
                setLoading(false);
            }
        }
    }, [id]);

    useEffect(() => {
        void loadAsset({ silent: false });
    }, [loadAsset]);

    const handleInspect = useCallback(async () => {
        try {
            const res = await fetch("/api/auth/me", { cache: "no-store" });
            const data = res.ok ? await res.json() : null;
            if (isGaOperatorPermissions(data?.permissions)) {
                setShowSheet(true);
            } else {
                setLoginIntent("inspect");
                setShowLogin(true);
            }
        } catch (error) {
            reportClientError("PublicAssetScanPage", "Gagal memeriksa sesi GA sebelum inspeksi", error, { assetId: asset?.id ?? id });
            setLoginIntent("inspect");
            setShowLogin(true);
        }
    }, [asset?.id, id]);

    const handleOpenDetail = useCallback(async () => {
        if (!asset) return;
        try {
            const res = await fetch("/api/auth/me", { cache: "no-store" });
            const data = res.ok ? await res.json() : null;
            if (data?.permissions?.includes("ga.manage")) {
                router.push(`/ga/assets/${asset.id}`);
            } else {
                setLoginIntent("detail");
                setShowLogin(true);
            }
        } catch {
            setLoginIntent("detail");
            setShowLogin(true);
        }
    }, [asset, router]);

    // Trigger ?inspect=true maksimal satu kali per halaman agar tidak membuka ulang setelah submit
    const autoInspectHandledRef = useRef<string | null>(null);
    useEffect(() => {
        if (searchParams.get("inspect") !== "true" || !asset) return;
        if (autoInspectHandledRef.current === id) return;
        autoInspectHandledRef.current = id;

        router.replace(`/scan/${encodeURIComponent(id)}`, { scroll: false });
        void handleInspect();
    }, [searchParams, asset, id, router, handleInspect]);

    if (loading) {
        return (
            <div className="min-h-screen bg-[var(--card)] flex items-center justify-center" role="status">
                <div className="spinner" />
            </div>
        );
    }

    if (!asset) {
        return (
            <div className="min-h-screen bg-[var(--card)] flex flex-col items-center justify-center p-6 text-center">
                <Package size={40} className="text-[var(--text-muted)] opacity-40 mb-4" />
                <h1 className="text-lg font-bold text-[var(--text-primary)]">
                    {notFound ? "Aset Tidak Ditemukan" : "Data Aset Belum Dapat Dimuat"}
                </h1>
                <p className="text-sm text-[var(--text-secondary)] mt-1 max-w-xs">
                    {notFound
                        ? "Kode QR ini tidak terhubung ke aset aktif mana pun."
                        : loadError || "Informasi aset belum dapat dimuat. Periksa koneksi lalu coba lagi."}
                </p>
                {!notFound && (
                    <button
                        type="button"
                        onClick={() => void loadAsset({ silent: false })}
                        className="mt-4 px-4 py-2 rounded-lg bg-[var(--primary)] text-white text-xs font-semibold hover:bg-[var(--primary-light)] transition-colors"
                    >
                        Coba Lagi
                    </button>
                )}
            </div>
        );
    }

    const sts = getAssetStatusMeta(asset.status);
    const knd = getAssetKondisiMeta(asset.kondisi);

    return (
        <div className="min-h-screen bg-[var(--secondary)] flex flex-col">
            <div className="bg-[var(--card)] border-b border-[var(--border)] px-5 py-4 flex items-center gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/assets/wits.png" alt="WITS" className="h-6 w-auto object-contain rounded" />
                <div className="h-4 w-px bg-[var(--border)]" />
                <span className="text-xs font-semibold text-[var(--text-secondary)]">Manajemen Aset</span>
            </div>

            <div className="flex-1 p-4 pb-28 max-w-lg mx-auto w-full space-y-3">
                {/* Kartu Identitas */}
                <div className="bg-[var(--card)] border border-[var(--border)] rounded-xl shadow-sm overflow-hidden">
                    <div className="px-5 py-4 border-b border-[var(--border)] flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-8 h-8 bg-[var(--secondary)] rounded-lg flex items-center justify-center border border-[var(--border)] shrink-0">
                                <CategoryIcon name={asset.categoryName} size={16} />
                            </div>
                            <div className="min-w-0">
                                <h1 className="text-sm font-bold text-[var(--text-primary)] leading-tight truncate">{asset.name}</h1>
                                <span className="text-[11px] font-mono text-[var(--text-secondary)]">{asset.assetCode}</span>
                            </div>
                        </div>
                        {asset.categoryName && (
                            <span className="text-[10px] font-semibold text-[var(--text-secondary)] bg-[var(--secondary)] px-2 py-0.5 rounded-full border border-[var(--border)] uppercase tracking-wider shrink-0">
                                {formatCategoryBadgeName(asset.categoryName)}
                            </span>
                        )}
                    </div>

                    <div className="px-5 py-3 flex items-center gap-2 border-b border-[var(--border)] bg-[var(--secondary)]">
                        <Badge label={sts.label} color={sts.color} bg={sts.bg} border={sts.border} />
                        <Badge label={knd.label} color={knd.color} bg={knd.bg} border={knd.border} />
                    </div>

                    <div className="px-5 py-2">
                        {asset.manufacturer && (
                            <InfoRow icon={Cpu} label="Merek" value={asset.manufacturer} />
                        )}
                        {asset.modelName && (
                            <InfoRow icon={Tag} label="Model" value={asset.modelName} />
                        )}
                        <InfoRow
                            icon={User}
                            label="Pemegang"
                            value={getHolderDisplayName(asset.holderType, null, asset.assignedToName)}
                        />
                        <InfoRow
                            icon={Clock}
                            label="Inspeksi Terakhir"
                            value={asset.lastInspection ? formatDisplayDate(asset.lastInspection.inspectedAt) : "Belum pernah"}
                        />
                    </div>
                </div>

                {/* Kartu Aksi */}
                <div className="bg-[var(--card)] border border-[var(--border)] rounded-xl shadow-sm overflow-hidden">
                    <div className="px-5 py-3">
                        <span className="text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider">Aksi</span>
                    </div>

                    {isSuccess && (
                        <div className="px-5 py-3 border-t border-[var(--border)] bg-[var(--success-bg)] flex items-center gap-3">
                            <CheckCircle size={16} className="text-[var(--success)] shrink-0" />
                            <div>
                                <span className="text-xs font-semibold text-[var(--success)] block">Inspeksi Tersimpan</span>
                                <span className="text-[11px] text-[var(--text-secondary)]">Hasil pemeriksaan fisik terbaru sudah tercatat.</span>
                            </div>
                        </div>
                    )}

                    <button
                        type="button"
                        onClick={() => void handleInspect()}
                        className="w-full px-5 py-3.5 border-t border-[var(--border)] flex items-center justify-between hover:bg-[var(--secondary)] transition-colors group"
                    >
                        <div className="flex items-center gap-3">
                            <div className="w-8 h-8 bg-[var(--category-1-bg)] rounded-lg flex items-center justify-center border border-[color-mix(in_srgb,var(--category-1)_25%,transparent)]">
                                <ClipboardCheck size={15} className="text-[var(--category-1)]" />
                            </div>
                            <div className="text-left">
                                <span className="text-sm font-semibold text-[var(--text-primary)] block">
                                    {isSuccess ? "Catat Inspeksi Lagi" : "Inspeksi Fisik"}
                                </span>
                                <span className="text-[11px] text-[var(--text-secondary)]">Khusus akun Admin GA</span>
                            </div>
                        </div>
                        <ChevronRight size={16} className="text-[var(--text-muted)] group-hover:text-[var(--text-secondary)] transition-colors" />
                    </button>

                    <button
                        type="button"
                        onClick={() => void handleOpenDetail()}
                        className="w-full px-5 py-3.5 border-t border-[var(--border)] flex items-center justify-between hover:bg-[var(--secondary)] transition-colors group"
                    >
                        <div className="flex items-center gap-3">
                            <div className="w-8 h-8 bg-[var(--secondary)] rounded-lg flex items-center justify-center border border-[var(--border)]">
                                <Package size={15} className="text-[var(--text-secondary)]" />
                            </div>
                            <div className="text-left">
                                <span className="text-sm font-semibold text-[var(--text-primary)] block">Buka Detail Aset</span>
                                <span className="text-[11px] text-[var(--text-secondary)]">Portal GA internal</span>
                            </div>
                        </div>
                        <ChevronRight size={16} className="text-[var(--text-muted)] group-hover:text-[var(--text-secondary)] transition-colors" />
                    </button>
                </div>
            </div>

            <div className="bg-[var(--card)] border-t border-[var(--border)] px-5 py-3 text-center">
                <p className="text-[10px] text-[var(--text-muted)] font-medium">
                    WITS - Wijaya Integrated Talent System · Sistem Manajemen Aset {new Date().getFullYear()}
                </p>
            </div>

            {showLogin && (
                <LoginModal
                    intent={loginIntent}
                    onClose={() => setShowLogin(false)}
                    onSuccess={() => {
                        setShowLogin(false);
                        if (loginIntent === "detail") {
                            router.push(`/ga/assets/${asset.id}`);
                        } else {
                            setShowSheet(true);
                        }
                    }}
                />
            )}
            {showSheet && (
                <InspectionSheet
                    asset={asset}
                    onClose={() => setShowSheet(false)}
                    onSuccess={async () => {
                        setShowSheet(false);
                        setIsSuccess(true);
                        await loadAsset({ silent: true });
                    }}
                />
            )}
        </div>
    );
}

export default function ScanPage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = use(params);
    return (
        <Suspense fallback={<div className="min-h-screen bg-[var(--card)] flex items-center justify-center"><div className="spinner" /></div>}>
            <ScanPageInner id={id} />
        </Suspense>
    );
}
