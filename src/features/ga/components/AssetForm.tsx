"use client";

import { useState, useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Save } from "lucide-react";
import { AssetCategory } from "@/lib/types/asset";
import { getFriendlyClientErrorMessage, getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import FeedbackMessage from "@/components/ui/FeedbackMessage";
import { useUnsavedChanges } from "@/hooks/useUnsavedChanges";
import { useConfirm } from "@/components/ConfirmModal";
import { useToast } from "@/components/Toast";
import { useGaFormDraft } from "@/features/ga/hooks/useGaFormDraft";
import { GaDraftBanner } from "@/features/ga/components/GaDraftBanner";
import {
    formatCategoryBadgeName,
    getAssetKondisiLabel,
    getAssetStatusLabel,
    getCategoryVisualKind,
    getHolderTypeLabel,
} from "@/features/ga/lib/assetLabels";

export type AssetFormData = {
    name: string;
    categoryId: string;
    kondisi: string;
    status?: string;
    holderType: string;
    assignedToId: string;
    assignedToName: string;
    serialNumber: string;
    imei: string;
    manufacturer: string;
    modelName: string;
    purchaseDate: string;
    purchasePrice: string;
    warrantyExpiry: string;
    keterangan: string;
};

type AssetFormProps = {
    mode: "create" | "edit";
    entityId?: string;
    baselineVersion?: string | null;
    initialData?: Partial<AssetFormData>;
    onSubmit: (data: AssetFormData) => Promise<boolean>;
    saving: boolean;
    cancelHref?: string;
};

export default function AssetForm({
    mode,
    entityId,
    baselineVersion = null,
    initialData,
    onSubmit,
    saving,
    cancelHref = "/ga/assets",
}: AssetFormProps) {
    const router = useRouter();
    const confirm = useConfirm();
    const toast = useToast();
    const [categories, setCategories] = useState<AssetCategory[]>([]);
    const [employees, setEmployees] = useState<{ employeeId: string; name: string }[]>([]);
    const [loadingParams, setLoadingParams] = useState(true);
    const [loadError, setLoadError] = useState("");

    const draftKey = mode === "edit"
        ? `draft_asset_edit_${entityId || initialData?.serialNumber || initialData?.name || "item"}`
        : "draft_asset_create";

    const initialFormState = useMemo<AssetFormData>(() => ({
        name: initialData?.name || "",
        categoryId: initialData?.categoryId || "",
        kondisi: initialData?.kondisi || "BAIK",
        status: initialData?.status || "AVAILABLE",
        holderType: initialData?.holderType || "GA_POOL",
        assignedToId: initialData?.assignedToId || "",
        assignedToName: initialData?.assignedToName || "",
        serialNumber: initialData?.serialNumber || "",
        imei: initialData?.imei || "",
        manufacturer: initialData?.manufacturer || "",
        modelName: initialData?.modelName || "",
        purchaseDate: initialData?.purchaseDate || "",
        purchasePrice: initialData?.purchasePrice || "",
        warrantyExpiry: initialData?.warrantyExpiry || "",
        keterangan: initialData?.keterangan || "",
    }), [initialData]);

    const {
        formData,
        setFormData,
        setBaselineField,
        hasDraft,
        lastSaved,
        clearDraft,
        resetDraft,
    } = useGaFormDraft<AssetFormData>({
        key: draftKey,
        initialValue: initialFormState,
        baselineVersion,
    });

    useUnsavedChanges(hasDraft);

    useEffect(() => {
        const controller = new AbortController();
        const fetchData = async () => {
            setLoadError("");
            try {
                const [catRes, empRes] = await Promise.all([
                    fetch("/api/assets/categories", { signal: controller.signal }),
                    fetch("/api/employees", { signal: controller.signal }),
                ]);

                if (!catRes.ok) {
                    throw new Error(await getResponseErrorMessage(catRes, "Kategori aset belum dapat dimuat."));
                }
                if (!empRes.ok) {
                    throw new Error(await getResponseErrorMessage(empRes, "Daftar karyawan belum dapat dimuat."));
                }

                const rawCategories = (await catRes.json()) as AssetCategory[];
                const filteredCategories = rawCategories.filter(
                    c =>
                        getCategoryVisualKind(c.prefix, c.name) !== "sim" ||
                        (mode === "edit" && c.id === initialData?.categoryId)
                );
                setCategories(filteredCategories);
                if (filteredCategories.length > 0 && mode === "create" && !initialData?.categoryId) {
                    setBaselineField(prev => (prev.categoryId ? prev : { ...prev, categoryId: filteredCategories[0].id }));
                }

                const empData = await empRes.json();
                const list = Array.isArray(empData) ? empData : empData.data || [];
                setEmployees(list);
            } catch (err) {
                if (err instanceof DOMException && err.name === "AbortError") return;
                reportClientError("AssetForm", "Gagal memuat data formulir aset", err, { mode });
                setCategories([]);
                setEmployees([]);
                setLoadError(
                    getFriendlyClientErrorMessage(
                        err,
                        "Data formulir aset gagal dimuat. Periksa koneksi lalu muat ulang halaman."
                    )
                );
            } finally {
                if (!controller.signal.aborted) {
                    setLoadingParams(false);
                }
            }
        };
        void fetchData();
        return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
        const { name, value } = e.target;
        if (name === "serialNumber") {
            setFormData(prev => ({ ...prev, serialNumber: value.toUpperCase() }));
            return;
        }
        setFormData(prev => ({ ...prev, [name]: value }));
    };

    const handleStatusChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
        const nextStatus = e.target.value;
        setFormData(prev => {
            if (nextStatus === "AVAILABLE" || nextStatus === "RETIRED") {
                return { ...prev, status: nextStatus, holderType: "GA_POOL", assignedToId: "", assignedToName: "" };
            }
            if (nextStatus === "COMPANY_OWNED") {
                return { ...prev, status: nextStatus, holderType: "COMPANY_OWNED", assignedToId: "", assignedToName: "" };
            }
            return { ...prev, status: nextStatus };
        });
    };

    const handleHolderTypeChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
        const value = e.target.value;
        const updates: Partial<AssetFormData> = {
            holderType: value,
            assignedToId: "",
            assignedToName: "",
        };

        if (mode === "edit") {
            if (value === "GA_POOL") updates.status = "AVAILABLE";
            else if (value === "COMPANY_OWNED") updates.status = "COMPANY_OWNED";
            else updates.status = "IN_USE";
        }

        setFormData(prev => ({ ...prev, ...updates }));
    };

    const handleEmployeeChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
        const empId = e.target.value;
        const emp = employees.find(em => em.employeeId === empId);
        setFormData(prev => ({
            ...prev,
            assignedToId: empId,
            assignedToName: emp ? emp.name : prev.assignedToName,
        }));
    };

    const hasInactiveAssignedEmployee = Boolean(
        formData.holderType === "EMPLOYEE" &&
        formData.assignedToId &&
        !employees.some(emp => emp.employeeId === formData.assignedToId)
    );

    const handleConfirmClearDraft = () => {
        confirm({
            title: "Hapus draf formulir?",
            message: "Isian sementara yang belum disimpan akan dikembalikan ke data awal.",
            confirmLabel: "Hapus Draf",
            cancelLabel: "Batal",
            variant: "warning",
            onConfirm: () => {
                resetDraft();
            },
        });
    };

    const handleCancel = () => {
        if (!hasDraft) {
            router.push(cancelHref);
            return;
        }
        confirm({
            title: "Tinggalkan formulir ini?",
            message: "Perubahan yang belum disimpan akan tetap tersimpan sebagai draf sementara di peramban ini.",
            confirmLabel: "Tinggalkan Halaman",
            cancelLabel: "Lanjut Mengisi",
            variant: "warning",
            onConfirm: () => {
                router.push(cancelHref);
            },
        });
    };

    const handleSubmitForm = (e: React.FormEvent) => {
        e.preventDefault();
        if (saving) return;

        const trimmedName = formData.name.trim();
        if (!trimmedName) {
            toast("Nama aset wajib diisi.", "error");
            return;
        }
        if (!formData.categoryId) {
            toast("Pilih kategori aset terlebih dahulu.", "error");
            return;
        }
        if (formData.holderType === "EMPLOYEE" && !formData.assignedToId) {
            toast("Pilih karyawan penerima aset terlebih dahulu.", "error");
            return;
        }
        if (
            (formData.holderType === "TEAM" || formData.holderType === "FORMER_EMPLOYEE") &&
            !formData.assignedToName.trim()
        ) {
            toast("Nama pemegang aset wajib diisi.", "error");
            return;
        }

        const selectedCategory = categories.find(c => c.id === formData.categoryId);
        const categoryLabel = selectedCategory
            ? `${formatCategoryBadgeName(selectedCategory.name)} (${selectedCategory.prefix})`
            : "Belum dipilih";
        const holderLabel =
            formData.holderType === "GA_POOL" || formData.holderType === "COMPANY_OWNED"
                ? getHolderTypeLabel(formData.holderType)
                : `${getHolderTypeLabel(formData.holderType)}: ${formData.assignedToName.trim() || "-"}`;

        confirm({
            title: mode === "create" ? "Simpan aset baru?" : "Simpan perubahan aset?",
            message:
                mode === "create"
                    ? `Aset "${trimmedName}" pada kategori ${categoryLabel} dengan kondisi ${getAssetKondisiLabel(formData.kondisi)} akan didaftarkan ke ${holderLabel}.`
                    : `Perubahan pada aset "${trimmedName}" (${categoryLabel}, status ${getAssetStatusLabel(formData.status || "AVAILABLE")}, kondisi ${getAssetKondisiLabel(formData.kondisi)}) akan langsung diterapkan.`,
            confirmLabel: mode === "create" ? "Simpan Aset" : "Simpan Perubahan",
            cancelLabel: "Batal",
            variant: "info",
            onConfirm: async () => {
                const ok = await onSubmit(formData);
                if (ok) clearDraft();
            },
        });
    };

    if (loadingParams) {
        return (
            <div className="p-6 text-sm text-[var(--text-secondary)]" role="status">
                Memuat formulir aset...
            </div>
        );
    }

    return (
        <>
            <GaDraftBanner
                hasDraft={hasDraft}
                lastSaved={lastSaved}
                onReset={handleConfirmClearDraft}
                className="mb-4"
            />
            {loadError && (
                <FeedbackMessage variant="error" className="mb-4">
                    {loadError}
                </FeedbackMessage>
            )}
            <form onSubmit={handleSubmitForm} className="bg-[var(--card)] border border-[var(--border)] rounded-xl shadow-sm overflow-hidden animate-in fade-in">
                <div className="p-6 border-b border-[var(--border)] bg-[var(--secondary)]">
                    <h2 className="text-base font-semibold text-[var(--text-primary)]">Identifikasi Utama</h2>
                </div>
                <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="md:col-span-2">
                        <label htmlFor="asset-name" className="block text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2">
                            Nama Aset
                        </label>
                        <input
                            id="asset-name"
                            type="text"
                            name="name"
                            required
                            maxLength={191}
                            value={formData.name}
                            onChange={handleChange}
                            placeholder="Contoh: MacBook Pro M2, Samsung Galaxy A04S"
                            className="form-input"
                        />
                    </div>

                    <div>
                        <label htmlFor="asset-category" className="block text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2">
                            Kategori
                        </label>
                        <select
                            id="asset-category"
                            name="categoryId"
                            required
                            value={formData.categoryId}
                            onChange={handleChange}
                            className="form-select"
                        >
                            <option value="" disabled>Pilih kategori aset</option>
                            {categories.map(c => (
                                <option key={c.id} value={c.id}>{formatCategoryBadgeName(c.name)} ({c.prefix})</option>
                            ))}
                        </select>
                    </div>

                    <div>
                        <label htmlFor="asset-kondisi" className="block text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2">
                            Kondisi {mode === "edit" ? "& Status" : "Awal"}
                        </label>
                        <div className="flex gap-2">
                            <select
                                id="asset-kondisi"
                                name="kondisi"
                                value={formData.kondisi}
                                onChange={handleChange}
                                className={`${mode === "edit" ? "w-1/2" : "w-full"} form-select`}
                            >
                                <option value="BAIK">Baik</option>
                                <option value="KURANG_BAIK">Kurang Baik</option>
                                <option value="RUSAK">Rusak</option>
                            </select>
                            {mode === "edit" && (
                                <select
                                    id="asset-status"
                                    aria-label="Status aset"
                                    name="status"
                                    value={formData.status}
                                    onChange={handleStatusChange}
                                    className="w-1/2 form-select"
                                >
                                    <option value="AVAILABLE">Tersedia</option>
                                    <option value="IN_USE">Digunakan</option>
                                    <option value="MAINTENANCE">Perbaikan</option>
                                    <option value="RETIRED">Nonaktif</option>
                                    <option value="COMPANY_OWNED">Milik Perusahaan</option>
                                </select>
                            )}
                        </div>
                    </div>
                </div>

                <div className="p-6 border-y border-[var(--border)] bg-[var(--secondary)]">
                    <h2 className="text-base font-semibold text-[var(--text-primary)]">Spesifikasi Perangkat</h2>
                </div>
                <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div>
                        <label htmlFor="asset-manufacturer" className="block text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2">
                            Merek
                        </label>
                        <input
                            id="asset-manufacturer"
                            type="text"
                            name="manufacturer"
                            maxLength={191}
                            value={formData.manufacturer}
                            onChange={handleChange}
                            placeholder="Contoh: Apple, Lenovo, Samsung"
                            className="form-input"
                        />
                    </div>
                    <div>
                        <label htmlFor="asset-model" className="block text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2">
                            Model Spesifik
                        </label>
                        <input
                            id="asset-model"
                            type="text"
                            name="modelName"
                            maxLength={191}
                            value={formData.modelName}
                            onChange={handleChange}
                            placeholder="Contoh: ThinkPad E14 Gen 4"
                            className="form-input"
                        />
                    </div>
                    <div>
                        <label htmlFor="asset-sn" className="block text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2">
                            Nomor Seri (S/N)
                        </label>
                        <input
                            id="asset-sn"
                            type="text"
                            name="serialNumber"
                            maxLength={191}
                            value={formData.serialNumber}
                            onChange={handleChange}
                            placeholder="Masukkan nomor seri perangkat"
                            className="form-input font-mono uppercase"
                        />
                    </div>
                    <div>
                        <label htmlFor="asset-imei" className="block text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2">
                            IMEI (Opsional)
                        </label>
                        <input
                            id="asset-imei"
                            type="text"
                            name="imei"
                            value={formData.imei}
                            onChange={e => setFormData(p => ({ ...p, imei: e.target.value.replace(/[^0-9]/g, "") }))}
                            maxLength={15}
                            placeholder="15 digit angka"
                            className="form-input font-mono"
                        />
                    </div>
                </div>

                <div className="p-6 border-y border-[var(--border)] bg-[var(--secondary)]">
                    <h2 className="text-base font-semibold text-[var(--text-primary)]">Status & Penyerahan</h2>
                </div>
                <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div>
                        <label htmlFor="asset-holder-type" className="block text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2">
                            Tujuan Penyerahan
                        </label>
                        <select id="asset-holder-type" value={formData.holderType} onChange={handleHolderTypeChange} className="form-select">
                            <option value="GA_POOL">Stok GA (Tersedia)</option>
                            <option value="EMPLOYEE">Karyawan Aktif</option>
                            <option value="TEAM">Tim / Divisi</option>
                            <option value="FORMER_EMPLOYEE">Mantan Karyawan</option>
                            <option value="COMPANY_OWNED">Milik Perusahaan (Khusus GA)</option>
                        </select>
                    </div>

                    {formData.holderType === "EMPLOYEE" && (
                        <div>
                            <label htmlFor="asset-employee" className="block text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2">
                                Pilih Karyawan
                            </label>
                            <select
                                id="asset-employee"
                                required
                                name="assignedToId"
                                value={formData.assignedToId}
                                onChange={handleEmployeeChange}
                                className="form-select"
                            >
                                <option value="" disabled>Pilih karyawan penerima</option>
                                {hasInactiveAssignedEmployee && (
                                    <option value={formData.assignedToId}>
                                        {formData.assignedToName || formData.assignedToId} (Tidak Aktif)
                                    </option>
                                )}
                                {employees.map(emp => (
                                    <option key={emp.employeeId} value={emp.employeeId}>{emp.name}</option>
                                ))}
                            </select>
                        </div>
                    )}

                    {(formData.holderType === "TEAM" || formData.holderType === "FORMER_EMPLOYEE") && (
                        <div>
                            <label htmlFor="asset-holder-name" className="block text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2">
                                Nama Pemegang
                            </label>
                            <input
                                id="asset-holder-name"
                                type="text"
                                name="assignedToName"
                                required
                                maxLength={191}
                                value={formData.assignedToName}
                                onChange={handleChange}
                                placeholder="Contoh: Tim Kreatif, Budi (Mantan Karyawan)"
                                className="form-input"
                            />
                        </div>
                    )}
                </div>

                <div className="p-6 border-y border-[var(--border)] bg-[var(--secondary)]">
                    <h2 className="text-base font-semibold text-[var(--text-primary)]">Pembelian & Garansi</h2>
                </div>
                <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div>
                        <label htmlFor="asset-purchase-date" className="block text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2">
                            Tanggal Pembelian
                        </label>
                        <input id="asset-purchase-date" type="date" name="purchaseDate" value={formData.purchaseDate} onChange={handleChange} className="form-input" />
                    </div>
                    <div>
                        <label htmlFor="asset-purchase-price" className="block text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2">
                            Harga Beli (Rp)
                        </label>
                        <input
                            id="asset-purchase-price"
                            type="number"
                            min="0"
                            step="1"
                            name="purchasePrice"
                            value={formData.purchasePrice}
                            onChange={handleChange}
                            placeholder="0"
                            className="form-input font-mono"
                        />
                    </div>
                    <div>
                        <label htmlFor="asset-warranty" className="block text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2">
                            Batas Garansi (Opsional)
                        </label>
                        <input id="asset-warranty" type="date" name="warrantyExpiry" value={formData.warrantyExpiry} onChange={handleChange} className="form-input" />
                    </div>
                    <div className="md:col-span-2">
                        <label htmlFor="asset-keterangan" className="block text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2">
                            Catatan Tambahan
                        </label>
                        <textarea
                            id="asset-keterangan"
                            name="keterangan"
                            rows={3}
                            maxLength={2000}
                            value={formData.keterangan}
                            onChange={handleChange}
                            placeholder="Tambahkan kelengkapan atau catatan khusus jika ada..."
                            className="form-textarea"
                        />
                    </div>
                </div>

                <div className="p-6 border-t border-[var(--border)] bg-[var(--secondary)] flex justify-end gap-3">
                    <button
                        type="button"
                        onClick={handleCancel}
                        className="px-5 py-2.5 border border-[var(--border)] bg-[var(--card)] rounded-lg text-sm font-semibold text-[var(--text-secondary)] hover:bg-[var(--muted)] transition-colors"
                    >
                        Batal
                    </button>
                    <button
                        type="submit"
                        disabled={saving}
                        className="px-5 py-2.5 bg-[var(--primary)] text-white rounded-lg text-sm font-semibold hover:bg-[var(--primary-light)] disabled:opacity-50 flex items-center gap-2 transition-colors"
                    >
                        {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                        {saving ? "Menyimpan..." : mode === "create" ? "Simpan Aset" : "Simpan Perubahan"}
                    </button>
                </div>
            </form>
        </>
    );
}
