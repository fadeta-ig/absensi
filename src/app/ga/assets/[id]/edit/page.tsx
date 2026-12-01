"use client";

import { useState, useEffect, use } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import AssetForm, { AssetFormData } from "@/features/ga/components/AssetForm";
import { AssetWithHistory } from "@/lib/types/asset";
import { useToast } from "@/components/Toast";
import FeedbackMessage from "@/components/ui/FeedbackMessage";
import { getFriendlyClientErrorMessage, getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";

export default function EditAssetPage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = use(params);
    const router = useRouter();
    const toast = useToast();
    const [initialData, setInitialData] = useState<Partial<AssetFormData> | null>(null);
    const [saving, setSaving] = useState(false);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [submitError, setSubmitError] = useState<string | null>(null);

    useEffect(() => {
        const fetchInitialData = async () => {
            setLoadError(null);
            try {
                const res = await fetch(`/api/assets/${id}`);
                if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Data aset tidak ditemukan."));

                const asset: AssetWithHistory = await res.json();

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
                    purchaseDate: asset.purchaseDate ? asset.purchaseDate.split("T")[0] : "",
                    purchasePrice: asset.purchasePrice !== null && asset.purchasePrice !== undefined ? String(asset.purchasePrice) : "",
                    warrantyExpiry: asset.warrantyExpiry ? asset.warrantyExpiry.split("T")[0] : "",
                    keterangan: asset.keterangan || "",
                });
            } catch (err) {
                reportClientError("EditAssetPage", "Gagal memuat data aset", err, { assetId: id });
                setLoadError(
                    getFriendlyClientErrorMessage(
                        err,
                        "Data aset belum dapat dimuat. Muat ulang halaman atau coba lagi nanti."
                    )
                );
            }
        };
        void fetchInitialData();
    }, [id]);

    const handleSubmit = async (data: AssetFormData): Promise<boolean> => {
        setSubmitError(null);
        setSaving(true);

        const parsedPrice = data.purchasePrice.trim() !== "" ? parseFloat(data.purchasePrice) : null;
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
            purchasePrice: parsedPrice !== null && !Number.isNaN(parsedPrice) ? parsedPrice : null,
            warrantyExpiry: data.warrantyExpiry || null,
        };

        try {
            const res = await fetch(`/api/assets/${id}`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload),
            });
            if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Perubahan aset belum berhasil disimpan."));

            toast("Perubahan aset berhasil disimpan.", "success");
            router.push(`/ga/assets/${id}`);
            return true;
        } catch (err: unknown) {
            reportClientError("EditAssetPage", "Gagal menyimpan perubahan aset", err, { assetId: id });
            setSubmitError(
                getFriendlyClientErrorMessage(
                    err,
                    "Perubahan aset belum tersimpan. Periksa kembali data lalu coba lagi."
                )
            );
            return false;
        } finally {
            setSaving(false);
        }
    };

    if (!initialData && !loadError) {
        return <div className="p-6 text-sm text-[var(--text-secondary)]" role="status">Memuat data aset...</div>;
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
                    <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">Ubah Data Aset</h1>
                    <p className="text-sm text-[var(--text-secondary)] mt-1">Perbarui spesifikasi, status, dan informasi aset.</p>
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
                        <AssetForm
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
