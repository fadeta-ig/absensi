"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import AssetForm, { AssetFormData } from "@/features/ga/components/AssetForm";
import { useToast } from "@/components/Toast";
import FeedbackMessage from "@/components/ui/FeedbackMessage";
import { getFriendlyClientErrorMessage, getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";

export default function CreateAssetPage() {
    const router = useRouter();
    const toast = useToast();
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const handleSubmit = async (data: AssetFormData): Promise<boolean> => {
        setError(null);
        setSaving(true);

        const trimmedPrice = data.purchasePrice.trim();
        const parsedPrice = trimmedPrice !== "" ? Number(trimmedPrice) : null;
        const payload = {
            name: data.name.trim(),
            categoryId: data.categoryId,
            kondisi: data.kondisi,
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
            const res = await fetch("/api/assets", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload),
            });
            if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Aset baru belum berhasil disimpan."));

            toast("Aset baru berhasil disimpan.", "success");
            router.push("/ga/assets");
            router.refresh();
            return true;
        } catch (err: unknown) {
            reportClientError("CreateAssetPage", "Gagal membuat aset GA", err, { name: data.name, categoryId: data.categoryId });
            const message = getFriendlyClientErrorMessage(
                err,
                "Aset belum tersimpan. Periksa kembali isian formulir lalu coba lagi."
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
                <Link
                    href="/ga/assets"
                    aria-label="Kembali ke daftar aset"
                    className="p-2 border border-[var(--border)] bg-[var(--card)] text-[var(--text-secondary)] rounded-lg hover:bg-[var(--secondary)] transition-colors"
                >
                    <ArrowLeft size={18} />
                </Link>
                <div>
                    <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">Tambah Aset Baru</h1>
                    <p className="text-sm text-[var(--text-secondary)] mt-1">Daftarkan aset baru ke inventaris perusahaan.</p>
                </div>
            </div>

            {error && (
                <FeedbackMessage variant="error">
                    {error}
                </FeedbackMessage>
            )}

            <AssetForm mode="create" onSubmit={handleSubmit} saving={saving} cancelHref="/ga/assets" />
        </div>
    );
}
