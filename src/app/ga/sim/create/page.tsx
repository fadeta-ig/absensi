"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import SimCardForm, { SimCardFormData } from "@/features/ga/components/SimCardForm";
import { useToast } from "@/components/Toast";
import FeedbackMessage from "@/components/ui/FeedbackMessage";
import { getFriendlyClientErrorMessage, getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";

export default function SimCardCreatePage() {
    const router = useRouter();
    const toast = useToast();
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const handleSubmit = async (data: SimCardFormData): Promise<boolean> => {
        setError(null);
        setSaving(true);
        const payload = {
            provider: data.provider.trim(),
            phoneNumber: data.phoneNumber.trim(),
            expiredDate: data.expiredDate || null,
            assignedToId: data.assignedToId || null,
            notes: data.notes.trim() || null,
        };
        try {
            const res = await fetch("/api/sim-cards", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload),
            });

            if (!res.ok) {
                throw new Error(await getResponseErrorMessage(res, "Kartu SIM belum berhasil disimpan."));
            }

            toast("Kartu SIM berhasil disimpan.", "success");
            router.push("/ga/sim");
            router.refresh();
            return true;
        } catch (err) {
            reportClientError("SimCardCreatePage", "Gagal menyimpan kartu SIM", err);
            const message = getFriendlyClientErrorMessage(
                err,
                "Kartu SIM belum tersimpan. Periksa data lalu coba lagi."
            );
            setError(message);
            toast(message, "error");
            return false;
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="max-w-4xl mx-auto flex flex-col gap-6">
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
                    <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">Tambah Kartu SIM Baru</h1>
                    <p className="text-sm text-[var(--text-secondary)] mt-1">
                        Daftarkan nomor telepon perusahaan ke inventaris General Affairs.
                    </p>
                </div>
            </div>

            {error && (
                <FeedbackMessage variant="error">
                    {error}
                </FeedbackMessage>
            )}

            <SimCardForm
                mode="create"
                onSubmit={handleSubmit}
                saving={saving}
            />
        </div>
    );
}
