"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Briefcase } from "lucide-react";
import PageHeader from "@/components/ui/PageHeader";
import StateCard from "@/components/ui/StateCard";
import { getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import type { SptBootstrapDto } from "@/lib/services/spt/types";
import SptFormEditor from "../components/SptFormEditor";

export default function CreateSuratTugasPage() {
    const router = useRouter();
    const [bootstrap, setBootstrap] = useState<SptBootstrapDto | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    useEffect(() => {
        const controller = new AbortController();
        void (async () => {
            try {
                const res = await fetch("/api/surat-tugas/bootstrap", {
                    credentials: "same-origin",
                    cache: "no-store",
                    signal: controller.signal,
                });
                if (res.status === 403) {
                    setError("Halaman ini khusus untuk akun HR pengelola Surat Perintah Tugas (WIG001).");
                    return;
                }
                if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Gagal memuat formulir surat tugas."));
                const json = await res.json();
                setBootstrap(json.data as SptBootstrapDto);
            } catch (err) {
                if ((err as Error)?.name === "AbortError") return;
                const msg = err instanceof Error ? err.message : "Gagal memuat formulir surat tugas. Coba muat ulang halaman.";
                setError(msg);
                reportClientError("CreateSuratTugasPage", msg, err);
            } finally {
                if (!controller.signal.aborted) {
                    setLoading(false);
                }
            }
        })();
        return () => controller.abort();
    }, []);

    if (loading) return <StateCard variant="loading" title="Menyiapkan formulir surat tugas…" />;
    if (error || !bootstrap) {
        return (
            <StateCard
                variant="error"
                title="Formulir belum bisa dibuka"
                description={error || "Data formulir belum tersedia. Coba muat ulang halaman."}
                action={
                    <Link href="/dashboard/surat-tugas" className="btn btn-secondary btn-sm">
                        Kembali ke Daftar
                    </Link>
                }
            />
        );
    }

    return (
        <div className="space-y-5 animate-[fadeIn_0.35s_ease]">
            <div className="flex items-start gap-2.5">
                <Link
                    href="/dashboard/surat-tugas"
                    className="btn btn-secondary btn-sm min-h-10 shrink-0"
                    aria-label="Kembali ke daftar Surat Tugas"
                >
                    <ArrowLeft className="w-4 h-4" />
                </Link>
                <PageHeader
                    className="min-w-0 flex-1"
                    title="Buat Surat Perintah Tugas"
                    subtitle="Pilih karyawan, atur jadwal dan biaya harian, lalu simpan sebagai draf atau langsung terbitkan."
                    icon={Briefcase}
                />
            </div>

            <SptFormEditor
                bootstrap={bootstrap}
                onCancel={() => router.push("/dashboard/surat-tugas")}
                onSaved={(saved) => router.push(`/dashboard/surat-tugas/${saved.id}`)}
            />
        </div>
    );
}
