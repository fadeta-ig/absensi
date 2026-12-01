"use client";

import { useState, useEffect, use } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import SimCardForm, { SimCardFormData } from "@/features/ga/components/SimCardForm";
import { useToast } from "@/components/Toast";
import FeedbackMessage from "@/components/ui/FeedbackMessage";
import { getFriendlyClientErrorMessage, getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";

export default function SimCardEditPage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = use(params);
    const router = useRouter();
    const toast = useToast();
    const [initialData, setInitialData] = useState<Partial<SimCardFormData> | null>(null);
    const [saving, setSaving] = useState(false);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [submitError, setSubmitError] = useState<string | null>(null);

    useEffect(() => {
        const fetchInitialData = async () => {
            setLoadError(null);
            try {
                const res = await fetch(`/api/sim-cards/${id}`);
                if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Data kartu SIM tidak ditemukan."));

                const simCard = await res.json();

                setInitialData({
                    provider: simCard.provider,
                    assignedToId: simCard.assignedToId || "",
                    notes: simCard.notes || "",
                    phoneNumber: simCard.phoneNumber || "",
                    expiredDate: simCard.expiredDate ? simCard.expiredDate.split("T")[0] : "",
                });
            } catch (err) {
                reportClientError("SimCardEditPage", "Gagal memuat kartu SIM", err, { simId: id });
                setLoadError(
                    getFriendlyClientErrorMessage(
                        err,
                        "Data kartu SIM belum dapat dimuat. Muat ulang halaman atau coba lagi nanti."
                    )
                );
            }
        };
        void fetchInitialData();
    }, [id]);

    const handleSubmit = async (data: SimCardFormData): Promise<boolean> => {
        setSubmitError(null);
        setSaving(true);

        const payload = {
            provider: data.provider.trim(),
            phoneNumber: data.phoneNumber.trim(),
            expiredDate: data.expiredDate || null,
            assignedToId: data.assignedToId || null,
            notes: data.notes.trim() || null,
        };

        try {
            const res = await fetch(`/api/sim-cards/${id}`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload),
            });
            if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Perubahan kartu SIM belum berhasil disimpan."));

            toast("Perubahan kartu SIM berhasil disimpan.", "success");
            router.push("/ga/sim");
            return true;
        } catch (err: unknown) {
            reportClientError("SimCardEditPage", "Gagal menyimpan perubahan kartu SIM", err, { simId: id });
            setSubmitError(
                getFriendlyClientErrorMessage(
                    err,
                    "Perubahan kartu SIM belum tersimpan. Periksa data lalu coba lagi."
                )
            );
            return false;
        } finally {
            setSaving(false);
        }
    };

    if (!initialData && !loadError) {
        return <div className="p-6 text-sm text-[var(--text-secondary)]" role="status">Memuat data kartu SIM...</div>;
    }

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
                    <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">Ubah Kartu SIM</h1>
                    <p className="text-sm text-[var(--text-secondary)] mt-1">
                        Perbarui nomor telepon, pemegang, masa berlaku, atau catatan kartu SIM.
                    </p>
                </div>
            </div>

            {loadError ? (
                <FeedbackMessage variant="error">
                    {loadError}
                </FeedbackMessage>
            ) : (
                <>
                    {submitError && (
                        <FeedbackMessage variant="error">
                            {submitError}
                        </FeedbackMessage>
                    )}
                    {initialData && (
                        <SimCardForm
                            mode="edit"
                            entityId={id}
                            initialData={initialData}
                            onSubmit={handleSubmit}
                            saving={saving}
                        />
                    )}
                </>
            )}
        </div>
    );
}
