"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { Save } from "lucide-react";
import { getFriendlyClientErrorMessage, getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import FeedbackMessage from "@/components/ui/FeedbackMessage";
import { useFormDraft } from "@/hooks/useFormDraft";
import { useUnsavedChanges } from "@/hooks/useUnsavedChanges";
import { FormDraftBanner } from "@/components/FormDraftBanner";
import { useConfirm } from "@/components/ConfirmModal";

export type SimCardFormData = {
    provider: string;
    phoneNumber: string;
    expiredDate: string;
    assignedToId: string;
    notes: string;
};

type SimCardFormProps = {
    mode: "create" | "edit";
    entityId?: string;
    initialData?: Partial<SimCardFormData>;
    onSubmit: (data: SimCardFormData) => Promise<boolean>;
    saving: boolean;
};

export default function SimCardForm({ mode, entityId, initialData, onSubmit, saving }: SimCardFormProps) {
    const router = useRouter();
    const confirm = useConfirm();
    const [employees, setEmployees] = useState<{ employeeId: string; name: string }[]>([]);
    const [loadingParams, setLoadingParams] = useState(true);
    const [loadError, setLoadError] = useState("");

    const draftKey = mode === "edit"
        ? `draft_simcard_edit_${entityId || initialData?.phoneNumber || "item"}`
        : "draft_simcard_create";

    const initialFormState: SimCardFormData = {
        provider: initialData?.provider || "",
        phoneNumber: initialData?.phoneNumber || "",
        expiredDate: initialData?.expiredDate ? initialData.expiredDate.split("T")[0] : "",
        assignedToId: initialData?.assignedToId || "",
        notes: initialData?.notes || "",
    };

    const {
        formData,
        setFormData,
        hasDraft,
        lastSaved,
        clearDraft,
    } = useFormDraft<SimCardFormData>({
        key: draftKey,
        initialValue: initialFormState,
    });

    useUnsavedChanges(hasDraft);

    useEffect(() => {
        const fetchData = async () => {
            setLoadError("");
            try {
                const empRes = await fetch("/api/employees?limit=1000");

                if (!empRes.ok) {
                    throw new Error(await getResponseErrorMessage(empRes, "Daftar karyawan belum dapat dimuat."));
                }

                const empData = await empRes.json();
                const list = Array.isArray(empData) ? empData : empData.data || [];
                setEmployees(list);
            } catch (err) {
                reportClientError("SimCardForm", "Gagal memuat data formulir kartu SIM", err, { mode });
                setEmployees([]);
                setLoadError(
                    getFriendlyClientErrorMessage(
                        err,
                        "Data formulir kartu SIM gagal dimuat. Periksa koneksi lalu muat ulang halaman."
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

    const handleEmployeeChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
        const empId = e.target.value;
        setFormData(prev => ({
            ...prev,
            assignedToId: empId,
        }));
    };

    const handleConfirmClearDraft = () => {
        confirm({
            title: "Hapus draf formulir?",
            message: "Isian sementara kartu SIM yang belum disimpan akan dikembalikan ke data awal.",
            confirmLabel: "Hapus Draf",
            cancelLabel: "Batal",
            variant: "warning",
            onConfirm: () => {
                clearDraft();
            },
        });
    };

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (saving) return;

        const assignedEmployee = employees.find(emp => emp.employeeId === formData.assignedToId);
        const holderText = assignedEmployee ? assignedEmployee.name : "Stok GA (Tersedia)";

        confirm({
            title: mode === "create" ? "Simpan kartu SIM baru?" : "Simpan perubahan kartu SIM?",
            message:
                mode === "create"
                    ? `Nomor ${formData.phoneNumber.trim()} (${formData.provider.trim()}) akan didaftarkan dengan pemegang ${holderText}.`
                    : `Perubahan pada nomor ${formData.phoneNumber.trim()} (${formData.provider.trim()}) dengan pemegang ${holderText} akan disimpan.`,
            confirmLabel: mode === "create" ? "Simpan Kartu SIM" : "Simpan Perubahan",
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
                Memuat formulir kartu SIM...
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
            <form onSubmit={handleSubmit} className="bg-[var(--card)] border border-[var(--border)] rounded-xl shadow-sm overflow-hidden animate-in fade-in">
                <div className="p-6 border-b border-[var(--border)] bg-[var(--secondary)]">
                    <h2 className="text-base font-semibold text-[var(--text-primary)]">Detail Kartu SIM</h2>
                </div>

                <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div>
                        <label className="block text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2">Operator Seluler</label>
                        <input
                            type="text"
                            name="provider"
                            required
                            value={formData.provider}
                            onChange={handleChange}
                            placeholder="Contoh: Indosat, Telkomsel"
                            className="form-input"
                        />
                    </div>
                    <div>
                        <label className="block text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2">Nomor Telepon</label>
                        <input
                            type="text"
                            name="phoneNumber"
                            required
                            value={formData.phoneNumber}
                            onChange={handleChange}
                            placeholder="Contoh: 081234567890"
                            className="form-input font-mono"
                        />
                    </div>

                    <div>
                        <label className="block text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2">Tanggal Masa Berlaku</label>
                        <input
                            type="date"
                            name="expiredDate"
                            value={formData.expiredDate}
                            onChange={handleChange}
                            className="form-input"
                        />
                    </div>
                </div>

                <div className="p-6 border-y border-[var(--border)] bg-[var(--secondary)]">
                    <h2 className="text-base font-semibold text-[var(--text-primary)]">Alokasi & Pemegang</h2>
                </div>
                <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div>
                        <label className="block text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2">Pemegang Kartu</label>
                        <select name="assignedToId" value={formData.assignedToId} onChange={handleEmployeeChange} className="form-select">
                            <option value="">Tersedia di Stok GA</option>
                            {employees.map(emp => (
                                <option key={emp.employeeId} value={emp.employeeId}>{emp.name}</option>
                            ))}
                        </select>
                    </div>
                </div>

                <div className="p-6 border-y border-[var(--border)] bg-[var(--secondary)]">
                    <h2 className="text-base font-semibold text-[var(--text-primary)]">Catatan Administrasi</h2>
                </div>
                <div className="p-6">
                    <textarea
                        name="notes"
                        rows={3}
                        value={formData.notes}
                        onChange={handleChange}
                        placeholder="Tambahkan keterangan paket data, pascabayar, atau catatan lain..."
                        className="form-textarea"
                    />
                </div>

                <div className="p-6 border-t border-[var(--border)] bg-[var(--secondary)] flex justify-end gap-3 rounded-b-xl">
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
                        {saving ? "Menyimpan..." : mode === "create" ? "Simpan Kartu SIM" : "Simpan Perubahan"}
                    </button>
                </div>
            </form>
        </>
    );
}
