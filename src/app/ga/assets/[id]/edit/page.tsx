"use client";

import { useState, useEffect, useCallback, use } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, RefreshCw } from "lucide-react";
import AssetForm, { AssetFormData } from "@/features/ga/components/AssetForm";
import { AssetWithHistory } from "@/lib/types/asset";
import { useToast } from "@/components/Toast";
import FeedbackMessage from "@/components/ui/FeedbackMessage";
import { getFriendlyClientErrorMessage, getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import { toDateString } from "@/lib/utils";

export default function EditAssetPage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = use(params);
    const router = useRouter();
    const toast = useToast();
    const [initialData, setInitialData] = useState<Partial<AssetFormData> | null>(null);
    const [baselineVersion, setBaselineVersion] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [submitError, setSubmitError] = useState<string | null>(null);

    const fetchInitialData = useCallback(async (signal?: AbortSignal) => {
        setLoading(true);
        setLoadError(null);
        setInitialData(null);
        try {
            const res = await fetch(`/api/assets/${encodeURIComponent(id)}`, { signal });
            if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Data aset tidak ditemukan."));

            const asset: AssetWithHistory = await res.json();

            setBaselineVersion(asset.updatedAt || null);
            setInitialData({
                name: asset.name,
                categoryId: asset.categoryId,
                kondisi: asset.kondisi,
                status: asset.status,
                holderType: asset.holderType,
                assignedToId: asset.assignedToId || "",
                assignedToName: asset.assignedToName || "",
                serialNumber: asset.serialNumber || "",
                imei: asset.imei || "",
                manufacturer: asset.manufacturer || "",
                modelName: asset.modelName || "",
                purchaseDate: asset.purchaseDate ? toDateString(asset.purchaseDate) : "",
                purchasePrice: asset.purchasePrice !== null && asset.purchasePrice !== undefined ? String(asset.purchasePrice) : "",
                warrantyExpiry: asset.warrantyExpiry ? toDateString(asset.warrantyExpiry) : "",
                keterangan: asset.keterangan || "",
            });
        } catch (err) {
            if (err instanceof DOMException && err.name === "AbortError") return;
            reportClientError("EditAssetPage", "Gagal memuat data aset", err, { assetId: id });
            setLoadError(
                getFriendlyClientErrorMessage(
                    err,
                    "Data aset belum dapat dimuat. Muat ulang halaman atau coba lagi nanti."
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

    const handleSubmit = async (data: AssetFormData): Promise<boolean> => {
        setSubmitError(null);
        setSaving(true);

        const trimmedPrice = data.purchasePrice.trim();
        const parsedPrice = trimmedPrice !== "" ? Number(trimmedPrice) : null;
        const payload = {
            name: data.name.trim(),
            categoryId: data.categoryId,
            kondisi: data.kondisi,
            status: data.status,
            holderType: data.holderType,
            assignedToId: data.holderType === "EMPLOYEE" ? data.assignedToId : null,
            assignedToName: data.holderType === "GA_POOL" || data.holderType === "COMPANY_OWNED" ? null : data.assignedToName.trim() || null,
            keterangan: data.keterangan.trim() || null,
            serialNumber: data.serialNumber.trim() || null,
            imei: data.imei.trim() || null,
            manufacturer: data.manufacturer.trim() || null,
            modelName: data.modelName.trim() || null,
            purchaseDate: data.purchaseDate || null,
            purchasePrice: parsedPrice !== null && Number.isFinite(parsedPrice) && parsedPrice >= 0 ? parsedPrice : null,
            warrantyExpiry: data.warrantyExpiry || null,
        };

        try {
            const res = await fetch(`/api/assets/${encodeURIComponent(id)}`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload),
            });
            if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Perubahan aset belum berhasil disimpan."));

            toast("Perubahan aset berhasil disimpan.", "success");
            router.push(`/ga/assets/${id}`);
            router.refresh();
            return true;
        } catch (err: unknown) {
            reportClientError("EditAssetPage", "Gagal menyimpan perubahan aset", err, { assetId: id });
            const message = getFriendlyClientErrorMessage(
                err,
                "Perubahan aset belum tersimpan. Periksa kembali data lalu coba lagi."
            );
            setSubmitError(message);
            toast(message, "error");
            return false;
        } finally {
            setSaving(false);
        }
    };

    if (loading && !initialData && !loadError) {
        return <div className="p-6 text-sm text-[var(--text-secondary)]" role="status">Memuat data aset...</div>;
    }

    return (
        <div className="max-w-4xl mx-auto flex flex-col gap-6">
            <div className="flex items-center gap-4">
                <Link
                    href={`/ga/assets/${id}`}
                    aria-label="Kembali ke detail aset"
                    className="p-2 border border-[var(--border)] bg-[var(--card)] text-[var(--text-secondary)] rounded-lg hover:bg-[var(--secondary)] transition-colors"
                >
                    <ArrowLeft size={18} />
                </Link>
                <div>
                    <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">Ubah Data Aset</h1>
                    <p className="text-sm text-[var(--text-secondary)] mt-1">Perbarui spesifikasi, status, dan informasi aset.</p>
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
                            href="/ga/assets"
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        >
                            Kembali ke Daftar Aset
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
                        <AssetForm
                            key={id}
                            mode="edit"
                            entityId={id}
                            baselineVersion={baselineVersion}
                            initialData={initialData}
                            onSubmit={handleSubmit}
                            saving={saving}
                            cancelHref={`/ga/assets/${id}`}
                        />
                    )}
                </>
            )}
        </div>
    );
}
