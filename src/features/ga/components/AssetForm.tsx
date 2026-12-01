"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { Save } from "lucide-react";
import { AssetCategory } from "@/lib/types/asset";
import { getFriendlyClientErrorMessage, getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import FeedbackMessage from "@/components/ui/FeedbackMessage";
import { useFormDraft } from "@/hooks/useFormDraft";
import { useUnsavedChanges } from "@/hooks/useUnsavedChanges";
import { FormDraftBanner } from "@/components/FormDraftBanner";
import { useConfirm } from "@/components/ConfirmModal";
import { getAssetKondisiLabel, getAssetStatusLabel, getHolderTypeLabel } from "@/features/ga/lib/assetLabels";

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
    initialData?: Partial<AssetFormData>;
    onSubmit: (data: AssetFormData) => Promise<boolean>;
    saving: boolean;
};

export default function AssetForm({ mode, entityId, initialData, onSubmit, saving }: AssetFormProps) {
    const router = useRouter();
    const confirm = useConfirm();
    const [categories, setCategories] = useState<AssetCategory[]>([]);
    const [employees, setEmployees] = useState<{ employeeId: string; name: string }[]>([]);
    const [loadingParams, setLoadingParams] = useState(true);
    const [loadError, setLoadError] = useState("");

    const draftKey = mode === "edit"
        ? `draft_asset_edit_${entityId || initialData?.serialNumber || initialData?.name || "item"}`
        : "draft_asset_create";

    const initialFormState: AssetFormData = {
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
    };

    const {
        formData,
        setFormData,
        hasDraft,
        lastSaved,
        clearDraft,
    } = useFormDraft<AssetFormData>({
        key: draftKey,
        initialValue: initialFormState,
    });

    useUnsavedChanges(hasDraft);

    useEffect(() => {
        const fetchData = async () => {
            setLoadError("");
            try {
                const [catRes, empRes] = await Promise.all([
                    fetch("/api/assets/categories"),
                    fetch("/api/employees?limit=1000"),
                ]);

                if (!catRes.ok) {
                    throw new Error(await getResponseErrorMessage(catRes, "Kategori aset belum dapat dimuat."));
                }
                if (!empRes.ok) {
                    throw new Error(await getResponseErrorMessage(empRes, "Daftar karyawan belum dapat dimuat."));
                }

                const data = (await catRes.json()) as AssetCategory[];
                setCategories(data);
                if (data.length > 0 && mode === "create" && !initialData?.categoryId) {
                    setFormData(prev => (prev.categoryId ? prev : { ...prev, categoryId: data[0].id }));
                }

                const empData = await empRes.json();
                const list = Array.isArray(empData) ? empData : empData.data || [];
                setEmployees(list);
            } catch (err) {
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
                setLoadingParams(false);
            }
        };
        void fetchData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
        const { name, value } = e.target;
        setFormData(prev => ({ ...prev, [name]: value }));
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
            assignedToName: emp ? emp.name : "",
        }));
    };

    const handleConfirmClearDraft = () => {
        confirm({
            title: "Hapus draf formulir?",
            message: "Isian sementara yang belum disimpan akan dikembalikan ke data awal.",
            confirmLabel: "Hapus Draf",
            cancelLabel: "Batal",
            variant: "warning",
            onConfirm: () => {
                clearDraft();
            },
        });
    };

    const handleSubmitForm = (e: React.FormEvent) => {
        e.preventDefault();
        if (saving) return;

        const selectedCategory = categories.find(c => c.id === formData.categoryId);
        const categoryLabel = selectedCategory ? `${selectedCategory.name} (${selectedCategory.prefix})` : "Belum dipilih";
        const holderLabel =
            formData.holderType === "GA_POOL" || formData.holderType === "COMPANY_OWNED"
                ? getHolderTypeLabel(formData.holderType)
                : `${getHolderTypeLabel(formData.holderType)}: ${formData.assignedToName || "-"}`;

        confirm({
            title: mode === "create" ? "Simpan aset baru?" : "Simpan perubahan aset?",
            message:
                mode === "create"
                    ? `Aset "${formData.name.trim()}" pada kategori ${categoryLabel} dengan kondisi ${getAssetKondisiLabel(formData.kondisi)} akan didaftarkan ke ${holderLabel}.`
                    : `Perubahan pada aset "${formData.name.trim()}" (${categoryLabel}, status ${getAssetStatusLabel(formData.status || "AVAILABLE")}, kondisi ${getAssetKondisiLabel(formData.kondisi)}) akan langsung diterapkan.`,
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
            <FormDraftBanner
                hasDraft={hasDraft}
                lastSaved={lastSaved}
                onClearDraft={handleConfirmClearDraft}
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
                        <label className="block text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2">Nama Aset</label>
                        <input
                            type="text"
                            name="name"
                            required
                            value={formData.name}
                            onChange={handleChange}
                            placeholder="Contoh: MacBook Pro M2, Samsung Galaxy A04S"
                            className="form-input"
                        />
                    </div>

                    <div>
                        <label className="block text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2">Kategori</label>
                        <select
                            name="categoryId"
                            required
                            value={formData.categoryId}
                            onChange={handleChange}
                            className="form-select"
                        >
                            <option value="" disabled>Pilih kategori aset</option>
                            {categories.map(c => (
                                <option key={c.id} value={c.id}>{c.name} ({c.prefix})</option>
                            ))}
                        </select>
                    </div>

                    <div>
                        <label className="block text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2">
                            Kondisi {mode === "edit" ? "& Status" : "Awal"}
                        </label>
                        <div className="flex gap-2">
                            <select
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
                                    name="status"
                                    value={formData.status}
                                    onChange={handleChange}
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
                        <label className="block text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2">Merek</label>
                        <input
                            type="text"
                            name="manufacturer"
                            value={formData.manufacturer}
                            onChange={handleChange}
                            placeholder="Contoh: Apple, Lenovo, Samsung"
                            className="form-input"
                        />
                    </div>
                    <div>
                        <label className="block text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2">Model Spesifik</label>
                        <input
                            type="text"
                            name="modelName"
                            value={formData.modelName}
                            onChange={handleChange}
                            placeholder="Contoh: ThinkPad E14 Gen 4"
                            className="form-input"
                        />
                    </div>
                    <div>
                        <label className="block text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2">Nomor Seri (S/N)</label>
                        <input
                            type="text"
                            name="serialNumber"
                            value={formData.serialNumber}
                            onChange={handleChange}
                            placeholder="Masukkan nomor seri perangkat"
                            className="form-input font-mono uppercase"
                        />
                    </div>
                    <div>
                        <label className="block text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2">IMEI (Opsional)</label>
                        <input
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
                        <label className="block text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2">Tujuan Penyerahan</label>
                        <select value={formData.holderType} onChange={handleHolderTypeChange} className="form-select">
                            <option value="GA_POOL">Stok GA (Tersedia)</option>
                            <option value="EMPLOYEE">Karyawan Aktif</option>
                            <option value="TEAM">Tim / Divisi</option>
                            <option value="FORMER_EMPLOYEE">Mantan Karyawan</option>
                            {mode === "edit" && <option value="COMPANY_OWNED">Milik Perusahaan (Khusus GA)</option>}
                        </select>
                    </div>

                    {formData.holderType === "EMPLOYEE" && (
                        <div>
                            <label className="block text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2">Pilih Karyawan</label>
                            <select
                                required
                                name="assignedToId"
                                value={formData.assignedToId}
                                onChange={handleEmployeeChange}
                                className="form-select"
                            >
                                <option value="" disabled>Pilih karyawan penerima</option>
                                {employees.map(emp => (
                                    <option key={emp.employeeId} value={emp.employeeId}>{emp.name}</option>
                                ))}
                            </select>
                        </div>
                    )}

                    {(formData.holderType === "TEAM" || formData.holderType === "FORMER_EMPLOYEE") && (
                        <div>
                            <label className="block text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2">Nama Pemegang</label>
                            <input
                                type="text"
                                name="assignedToName"
                                required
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
                        <label className="block text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2">Tanggal Pembelian</label>
                        <input type="date" name="purchaseDate" value={formData.purchaseDate} onChange={handleChange} className="form-input" />
                    </div>
                    <div>
                        <label className="block text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2">Harga Beli (Rp)</label>
                        <input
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
                        <label className="block text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2">Batas Garansi (Opsional)</label>
                        <input type="date" name="warrantyExpiry" value={formData.warrantyExpiry} onChange={handleChange} className="form-input" />
                    </div>
                    <div className="md:col-span-2">
                        <label className="block text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2">Catatan Tambahan</label>
                        <textarea
                            name="keterangan"
                            rows={3}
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
                        onClick={() => router.back()}
                        className="px-5 py-2.5 border border-[var(--border)] bg-[var(--card)] rounded-lg text-sm font-semibold text-[var(--text-secondary)] hover:bg-[var(--muted)] transition-colors"
                    >
                        Batal
                    </button>
                    <button
                        type="submit"
                        disabled={saving}
                        className="px-5 py-2.5 bg-[var(--primary)] text-white rounded-lg text-sm font-semibold hover:bg-[var(--primary-light)] disabled:opacity-50 flex items-center gap-2 transition-colors"
                    >
                        <Save size={16} />
                        {saving ? "Menyimpan..." : mode === "create" ? "Simpan Aset" : "Simpan Perubahan"}
                    </button>
                </div>
            </form>
        </>
    );
}
