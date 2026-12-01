"use client";

import { useState, useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Save } from "lucide-react";
import { getFriendlyClientErrorMessage, getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import { toDateString } from "@/lib/utils";
import FeedbackMessage from "@/components/ui/FeedbackMessage";
import { useUnsavedChanges } from "@/hooks/useUnsavedChanges";
import { useConfirm } from "@/components/ConfirmModal";
import { useToast } from "@/components/Toast";
import { useGaFormDraft } from "@/features/ga/hooks/useGaFormDraft";
import { GaDraftBanner } from "@/features/ga/components/GaDraftBanner";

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
    baselineVersion?: string | null;
    initialAssignedToName?: string | null;
    initialData?: Partial<SimCardFormData>;
    onSubmit: (data: SimCardFormData) => Promise<boolean>;
    saving: boolean;
    cancelHref?: string;
};

export default function SimCardForm({
    mode,
    entityId,
    baselineVersion = null,
    initialAssignedToName = null,
    initialData,
    onSubmit,
    saving,
    cancelHref = "/ga/sim",
}: SimCardFormProps) {
    const router = useRouter();
    const confirm = useConfirm();
    const toast = useToast();
    const [employees, setEmployees] = useState<{ employeeId: string; name: string }[]>([]);
    const [loadingParams, setLoadingParams] = useState(true);
    const [loadError, setLoadError] = useState("");

    const draftKey = mode === "edit"
        ? `draft_simcard_edit_${entityId || initialData?.phoneNumber || "item"}`
        : "draft_simcard_create";

    const initialFormState = useMemo<SimCardFormData>(() => ({
        provider: initialData?.provider || "",
        phoneNumber: initialData?.phoneNumber || "",
        expiredDate: initialData?.expiredDate
            ? (/^\d{4}-\d{2}-\d{2}$/.test(initialData.expiredDate)
                ? initialData.expiredDate
                : toDateString(initialData.expiredDate))
            : "",
        assignedToId: initialData?.assignedToId || "",
        notes: initialData?.notes || "",
    }), [initialData]);

    const {
        formData,
        setFormData,
        hasDraft,
        lastSaved,
        clearDraft,
        resetDraft,
    } = useGaFormDraft<SimCardFormData>({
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
                const empRes = await fetch("/api/employees", { signal: controller.signal });

                if (!empRes.ok) {
                    throw new Error(await getResponseErrorMessage(empRes, "Daftar karyawan belum dapat dimuat."));
                }

                const empData = await empRes.json();
                const list = Array.isArray(empData) ? empData : empData.data || [];
                setEmployees(list);
            } catch (err) {
                if (err instanceof DOMException && err.name === "AbortError") return;
                reportClientError("SimCardForm", "Gagal memuat data formulir kartu SIM", err, { mode });
                setEmployees([]);
                setLoadError(
                    getFriendlyClientErrorMessage(
                        err,
                        "Data formulir kartu SIM gagal dimuat. Periksa koneksi lalu muat ulang halaman."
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
        setFormData(prev => ({ ...prev, [name]: value }));
    };

    const handleEmployeeChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
        const empId = e.target.value;
        setFormData(prev => ({
            ...prev,
            assignedToId: empId,
        }));
    };

    const hasInactiveAssignedEmployee = Boolean(
        formData.assignedToId &&
        !employees.some(emp => emp.employeeId === formData.assignedToId)
    );

    const handleConfirmClearDraft = () => {
        confirm({
            title: "Hapus draf formulir?",
            message: "Isian sementara kartu SIM yang belum disimpan akan dikembalikan ke data awal.",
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

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (saving) return;

        const trimmedProvider = formData.provider.trim();
        const trimmedPhone = formData.phoneNumber.trim();
        if (!trimmedProvider) {
            toast("Operator seluler wajib diisi.", "error");
            return;
        }
        if (!trimmedPhone) {
            toast("Nomor telepon wajib diisi.", "error");
            return;
        }

        const assignedEmployee = employees.find(emp => emp.employeeId === formData.assignedToId);
        const holderText = formData.assignedToId
            ? (assignedEmployee?.name || initialAssignedToName || formData.assignedToId)
            : "Stok GA (Tersedia)";

        confirm({
            title: mode === "create" ? "Simpan kartu SIM baru?" : "Simpan perubahan kartu SIM?",
            message:
                mode === "create"
                    ? `Nomor ${trimmedPhone} (${trimmedProvider}) akan didaftarkan dengan pemegang ${holderText}.`
                    : `Perubahan pada nomor ${trimmedPhone} (${trimmedProvider}) dengan pemegang ${holderText} akan disimpan.`,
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
            <form onSubmit={handleSubmit} className="bg-[var(--card)] border border-[var(--border)] rounded-xl shadow-sm overflow-hidden animate-in fade-in">
                <div className="p-6 border-b border-[var(--border)] bg-[var(--secondary)]">
                    <h2 className="text-base font-semibold text-[var(--text-primary)]">Detail Kartu SIM</h2>
                </div>

                <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div>
                        <label htmlFor="sim-provider" className="block text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2">
                            Operator Seluler
                        </label>
                        <input
                            id="sim-provider"
                            type="text"
                            name="provider"
                            required
                            maxLength={191}
                            value={formData.provider}
                            onChange={handleChange}
                            placeholder="Contoh: Indosat, Telkomsel"
                            className="form-input"
                        />
                    </div>
                    <div>
                        <label htmlFor="sim-phone" className="block text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2">
                            Nomor Telepon
                        </label>
                        <input
                            id="sim-phone"
                            type="text"
                            name="phoneNumber"
                            required
                            maxLength={50}
                            value={formData.phoneNumber}
                            onChange={handleChange}
                            placeholder="Contoh: 081234567890"
                            className="form-input font-mono"
                        />
                    </div>

                    <div>
                        <label htmlFor="sim-expired-date" className="block text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2">
                            Tanggal Masa Berlaku
                        </label>
                        <input
                            id="sim-expired-date"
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
                        <label htmlFor="sim-holder" className="block text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2">
                            Pemegang Kartu
                        </label>
                        <select id="sim-holder" name="assignedToId" value={formData.assignedToId} onChange={handleEmployeeChange} className="form-select">
                            <option value="">Stok GA (Tersedia)</option>
                            {hasInactiveAssignedEmployee && (
                                <option value={formData.assignedToId}>
                                    {initialAssignedToName || formData.assignedToId} (Tidak Aktif)
                                </option>
                            )}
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
                    <label htmlFor="sim-notes" className="block text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2">
                        Catatan (Opsional)
                    </label>
                    <textarea
                        id="sim-notes"
                        name="notes"
                        rows={3}
                        maxLength={2000}
                        value={formData.notes}
                        onChange={handleChange}
                        placeholder="Tambahkan keterangan paket data, pascabayar, atau catatan lain..."
                        className="form-textarea"
                    />
                </div>

                <div className="p-6 border-t border-[var(--border)] bg-[var(--secondary)] flex justify-end gap-3 rounded-b-xl">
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
                        {saving ? "Menyimpan..." : mode === "create" ? "Simpan Kartu SIM" : "Simpan Perubahan"}
                    </button>
                </div>
            </form>
        </>
    );
}
