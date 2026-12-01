"use client";

import { useState, useEffect, useCallback, use } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, RefreshCw } from "lucide-react";
import SimCardForm, { SimCardFormData } from "@/features/ga/components/SimCardForm";
import { useToast } from "@/components/Toast";
import FeedbackMessage from "@/components/ui/FeedbackMessage";
import { getFriendlyClientErrorMessage, getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import { toDateString } from "@/lib/utils";

export default function SimCardEditPage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = use(params);
    const router = useRouter();
    const toast = useToast();
    const [initialData, setInitialData] = useState<Partial<SimCardFormData> | null>(null);
    const [initialAssignedToName, setInitialAssignedToName] = useState<string | null>(null);
    const [baselineVersion, setBaselineVersion] = useState<string | null>(null);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [submitError, setSubmitError] = useState<string | null>(null);

    const fetchInitialData = useCallback(async (signal?: AbortSignal) => {
        setLoading(true);
        setLoadError(null);
        setInitialData(null);
        try {
            const res = await fetch(`/api/sim-cards/${encodeURIComponent(id)}`, { signal });
            if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Data kartu SIM tidak ditemukan."));

            const simCard = await res.json();

            setBaselineVersion(simCard.updatedAt || null);
            setInitialAssignedToName(simCard.assignedTo?.name ?? null);
            setInitialData({
                provider: simCard.provider,
                assignedToId: simCard.assignedToId || "",
                notes: simCard.notes || "",
                phoneNumber: simCard.phoneNumber || "",
                expiredDate: simCard.expiredDate ? toDateString(simCard.expiredDate) : "",
            });
        } catch (err) {
            if (err instanceof DOMException && err.name === "AbortError") return;
            reportClientError("SimCardEditPage", "Gagal memuat kartu SIM", err, { simId: id });
            setLoadError(
                getFriendlyClientErrorMessage(
                    err,
                    "Data kartu SIM belum dapat dimuat. Muat ulang halaman atau coba lagi nanti."
                )
            );
        } finally {
            if (!signal?.aborted) {
                setLoading(false);
            }
        }
    }, [id]);

    useEffect(() => {
        const controller = new AbortController();
        void fetchInitialData(controller.signal);
        return () => controller.abort();
    }, [fetchInitialData]);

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
            const res = await fetch(`/api/sim-cards/${encodeURIComponent(id)}`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload),
            });
            if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Perubahan kartu SIM belum berhasil disimpan."));

            toast("Perubahan kartu SIM berhasil disimpan.", "success");
            router.push("/ga/sim");
            router.refresh();
            return true;
        } catch (err: unknown) {
            reportClientError("SimCardEditPage", "Gagal menyimpan perubahan kartu SIM", err, { simId: id });
            const message = getFriendlyClientErrorMessage(
                err,
                "Perubahan kartu SIM belum tersimpan. Periksa data lalu coba lagi."
            );
            setSubmitError(message);
            toast(message, "error");
            return false;
        } finally {
            setSaving(false);
        }
    };

    if (loading && !initialData && !loadError) {
        return <div className="p-6 text-sm text-[var(--text-secondary)]" role="status">Memuat data kartu SIM...</div>;
    }

    return (
        <div className="max-w-4xl mx-auto flex flex-col gap-6">
            <div className="flex items-center gap-4">
                <Link
                    href="/ga/sim"
                    aria-label="Kembali ke daftar kartu SIM"
                    className="p-2 border border-[var(--border)] bg-[var(--card)] text-[var(--text-secondary)] rounded-lg hover:bg-[var(--secondary)] transition-colors"
                >
                    <ArrowLeft size={18} />
                </Link>
                <div>
                    <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">Ubah Kartu SIM</h1>
                    <p className="text-sm text-[var(--text-secondary)] mt-1">
                        Perbarui nomor telepon, pemegang, masa berlaku, atau catatan kartu SIM.
                    </p>
                </div>
            </div>

            {loadError ? (
                <div className="flex flex-col gap-3">
                    <FeedbackMessage variant="error">{loadError}</FeedbackMessage>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={() => void fetchInitialData()}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[var(--card)] border border-[var(--border)] text-[var(--text-primary)] hover:bg-[var(--secondary)]"
                        >
                            <RefreshCw size={14} /> Coba Lagi
                        </button>
                        <Link
                            href="/ga/sim"
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        >
                            Kembali ke Daftar Kartu SIM
                        </Link>
                    </div>
                </div>
            ) : (
                <>
                    {submitError && (
                        <FeedbackMessage variant="error">
                            {submitError}
                        </FeedbackMessage>
                    )}
                    {initialData && (
                        <SimCardForm
                            key={id}
                            mode="edit"
                            entityId={id}
                            baselineVersion={baselineVersion}
                            initialAssignedToName={initialAssignedToName}
                            initialData={initialData}
                            onSubmit={handleSubmit}
                            saving={saving}
                            cancelHref="/ga/sim"
                        />
                    )}
                </>
            )}
        </div>
    );
}
