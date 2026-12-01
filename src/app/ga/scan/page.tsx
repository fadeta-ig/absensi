"use client";

import { useEffect, useRef, useState, useCallback, Suspense } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, QrCode, Package, ClipboardCheck, Wrench, X, Loader2 } from "lucide-react";
import type { Html5QrcodeScanner } from "html5-qrcode";
import { getFriendlyClientErrorMessage, getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import FeedbackMessage from "@/components/ui/FeedbackMessage";
import AccessibleModal from "@/components/ui/AccessibleModal";
import { KondisiBadge, StatusBadge } from "@/features/ga/components/badges/AssetBadges";

const RESERVED_ASSET_SEGMENTS = new Set(["create", "import", "print"]);

function parseScannedAssetId(decodedText: string): string {
    const url = new URL(decodedText);
    const allowedOrigins = new Set<string>([window.location.origin]);
    const configuredAppUrl = process.env.NEXT_PUBLIC_APP_URL;
    if (configuredAppUrl) {
        try {
            allowedOrigins.add(new URL(configuredAppUrl).origin);
        } catch {
            // Abaikan bila NEXT_PUBLIC_APP_URL bukan URL penuh
        }
    }

    if (!allowedOrigins.has(url.origin)) {
        throw new Error("Kode QR bukan milik sistem inventaris perusahaan.");
    }

    const match = url.pathname.match(/^\/(?:scan|ga\/assets)\/([^/]+)\/?$/);
    if (!match || !match[1]) {
        throw new Error("Kode QR ini tidak mengarah ke data aset perusahaan.");
    }

    const candidate = decodeURIComponent(match[1]).trim();
    if (!candidate || RESERVED_ASSET_SEGMENTS.has(candidate.toLowerCase())) {
        throw new Error("Kode QR tidak memuat identitas aset yang valid.");
    }

    return candidate;
}

function ScanContent() {
    const router = useRouter();
    const [scanResult, setScanResult] = useState<string | null>(null);
    const [scanning, setScanning] = useState(false);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const [scannerSeed, setScannerSeed] = useState(0);

    const [scannedAsset, setScannedAsset] = useState<{
        id: string;
        name: string;
        code: string;
        status: string;
        kondisi: string;
    } | null>(null);
    const [loadingAsset, setLoadingAsset] = useState(false);

    const scannerRef = useRef<Html5QrcodeScanner | null>(null);
    const fetchAbortRef = useRef<AbortController | null>(null);

    useEffect(() => {
        let cancelled = false;

        import("html5-qrcode").then((html5Qrcode) => {
            if (cancelled || scannerRef.current) return;
            const readerEl = document.getElementById("reader");
            if (!readerEl) return;

            const scanner = new html5Qrcode.Html5QrcodeScanner(
                "reader",
                { fps: 10, qrbox: { width: 250, height: 250 } },
                false
            );

            scanner.render((decodedText) => {
                if (cancelled) return;
                try {
                    scanner.pause(true);
                } catch {
                    // Abaikan bila status pemindai tidak sedang berjalan
                }
                setErrorMsg(null);
                setScanResult(decodedText);

                try {
                    const assetId = parseScannedAssetId(decodedText);

                    fetchAbortRef.current?.abort();
                    const controller = new AbortController();
                    fetchAbortRef.current = controller;

                    setLoadingAsset(true);
                    fetch(`/api/assets/${encodeURIComponent(assetId)}`, { signal: controller.signal })
                        .then(async (res) => {
                            if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Data aset tidak ditemukan."));
                            return res.json();
                        })
                        .then(data => {
                            if (cancelled || controller.signal.aborted) return;
                            setScannedAsset({
                                id: data.id,
                                name: data.name,
                                code: data.assetCode,
                                status: data.status,
                                kondisi: data.kondisi,
                            });
                        })
                        .catch(err => {
                            if (cancelled || (err instanceof DOMException && err.name === "AbortError")) return;
                            reportClientError("AssetScannerPage", "Gagal mengambil data aset hasil pindai", err, { assetId });
                            setErrorMsg(
                                getFriendlyClientErrorMessage(
                                    err,
                                    "Data aset belum dapat dimuat. Periksa koneksi lalu pindai ulang."
                                )
                            );
                        })
                        .finally(() => {
                            if (!cancelled && !controller.signal.aborted) {
                                setLoadingAsset(false);
                            }
                        });
                } catch (error: unknown) {
                    setErrorMsg(
                        getFriendlyClientErrorMessage(
                            error,
                            "Kode QR tidak dikenali. Pastikan Anda memindai label QR aset resmi."
                        )
                    );
                }
            }, (error) => {
                if (cancelled) return;
                const message = String(error).toLowerCase();
                const isCameraRuntimeError =
                    message.includes("permission") ||
                    message.includes("notallowed") ||
                    message.includes("notfound") ||
                    message.includes("camera") ||
                    message.includes("overconstrained") ||
                    message.includes("notreadable");

                if (isCameraRuntimeError) {
                    setScanning(false);
                    setErrorMsg("Kamera belum dapat diakses. Berikan izin kamera di peramban lalu coba lagi.");
                }
            });

            scannerRef.current = scanner;
            setScanning(true);
        }).catch((error) => {
            if (cancelled) return;
            reportClientError("AssetScannerPage", "Pemindai QR gagal dimuat", error);
            setScanning(false);
            setErrorMsg("Pemindai QR gagal dimuat. Muat ulang halaman lalu coba lagi.");
        });

        return () => {
            cancelled = true;
            fetchAbortRef.current?.abort();
            if (scannerRef.current) {
                const instance = scannerRef.current;
                scannerRef.current = null;
                instance.clear().catch(() => {
                    // Abaikan galat pembersihan bila DOM sudah dilepas
                });
            }
        };
    }, [scannerSeed]);

    const handleResume = useCallback(() => {
        fetchAbortRef.current?.abort();
        setScanResult(null);
        setScannedAsset(null);
        setErrorMsg(null);
        setLoadingAsset(false);

        const scanner = scannerRef.current;
        if (scanner) {
            try {
                // Html5QrcodeScannerState.PAUSED === 3
                if (scanner.getState() === 3) {
                    scanner.resume();
                    return;
                }
            } catch {
                // Lanjutkan ke inisialisasi ulang bila resume gagal
            }
        }
        setScanning(false);
        setScannerSeed(prev => prev + 1);
    }, []);

    return (
        <div className="max-w-2xl mx-auto flex flex-col items-center gap-6 relative">
            <style
                dangerouslySetInnerHTML={{
                    __html: `
                    #reader { color: var(--text-primary); border: none !important; }
                    #reader button {
                        background: var(--primary);
                        color: #ffffff;
                        border: none;
                        border-radius: 0.5rem;
                        padding: 0.45rem 0.9rem;
                        font-size: 0.8rem;
                        font-weight: 600;
                        cursor: pointer;
                    }
                    #reader a, #reader span, #reader label {
                        color: var(--text-secondary) !important;
                    }
                    #reader select {
                        background: var(--card);
                        color: var(--text-primary);
                        border: 1px solid var(--border);
                        border-radius: 0.5rem;
                        padding: 0.35rem 0.5rem;
                    }
                `,
                }}
            />
            <div className="w-full flex items-center justify-between pb-4 border-b border-[var(--border)]">
                <Link
                    href="/ga/assets"
                    aria-label="Kembali ke daftar aset"
                    className="p-2 border border-[var(--border)] bg-[var(--card)] text-[var(--text-secondary)] rounded-lg hover:bg-[var(--secondary)] transition-colors"
                >
                    <ArrowLeft size={18} />
                </Link>
                <div className="text-right">
                    <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)]">Pindai QR Aset</h1>
                    <p className="text-xs text-[var(--text-secondary)] mt-1">Arahkan kamera ke stiker kode QR pada perangkat.</p>
                </div>
            </div>

            <div className="w-full bg-[var(--card)] border border-[var(--border)] rounded-xl overflow-hidden shadow-sm flex flex-col items-center p-6 relative z-10">
                <div className="bg-[var(--secondary)] border border-[var(--border)] rounded-lg overflow-hidden w-full max-w-md aspect-square flex flex-col justify-center items-center relative">
                    <div id="reader" className="w-full h-full" />
                    {!scanning && !scanResult && !errorMsg && (
                        <div className="absolute inset-0 flex items-center justify-center bg-[var(--secondary)] flex-col gap-3">
                            <QrCode size={40} className="text-[var(--text-muted)] animate-pulse" />
                            <span className="text-sm font-semibold text-[var(--text-secondary)]">Menyiapkan kamera...</span>
                        </div>
                    )}
                </div>

                {errorMsg && (
                    <FeedbackMessage variant="error" title="Pemindaian terhenti" className="mt-6 w-full">
                        <p className="text-xs">{errorMsg}</p>
                        <button
                            type="button"
                            onClick={handleResume}
                            className="mt-3 px-4 py-1.5 bg-[var(--destructive)] text-[var(--destructive-foreground)] rounded-lg text-xs font-semibold hover:opacity-90 transition-opacity"
                        >
                            Pindai Ulang
                        </button>
                    </FeedbackMessage>
                )}
            </div>

            <p className="text-xs text-center text-[var(--text-muted)] max-w-sm">
                Pastikan izin kamera pada peramban sudah aktif untuk memindai kode QR aset.
            </p>

            {/* Lembar Aksi Hasil Pindai */}
            {scannedAsset && (
                <AccessibleModal
                    ariaLabel={`Aksi untuk aset ${scannedAsset.name}`}
                    onClose={handleResume}
                    className="w-full max-w-md !p-0 rounded-t-3xl sm:rounded-2xl overflow-hidden"
                    overlayClassName="items-end sm:items-center !p-0 sm:!p-5"
                >
                    <div className="p-6 border-b border-[var(--border)] flex items-start justify-between relative">
                        <div>
                            <h2 className="text-xl font-bold text-[var(--text-primary)]">{scannedAsset.name}</h2>
                            <p className="text-sm font-mono text-[var(--text-secondary)] mt-1">{scannedAsset.code}</p>
                            <div className="flex gap-2 mt-2.5 flex-wrap">
                                <StatusBadge status={scannedAsset.status} />
                                <KondisiBadge kondisi={scannedAsset.kondisi} />
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={handleResume}
                            className="p-2 bg-[var(--secondary)] text-[var(--text-muted)] rounded-full hover:bg-[var(--border)] transition-colors"
                            aria-label="Tutup pilihan aksi aset"
                        >
                            <X size={16} />
                        </button>
                    </div>
                    <div className="p-6 flex flex-col gap-3 bg-[var(--secondary)]">
                        <button
                            type="button"
                            onClick={() => router.push(`/ga/assets/${scannedAsset.id}`)}
                            className="w-full flex items-center justify-between p-4 bg-[var(--card)] border border-[var(--border)] rounded-xl hover:border-[var(--accent-foreground)] transition-all group"
                        >
                            <div className="flex items-center gap-3">
                                <div className="w-10 h-10 rounded-lg bg-[var(--secondary)] flex items-center justify-center text-[var(--text-secondary)] group-hover:bg-[var(--accent)] group-hover:text-[var(--accent-foreground)] transition-colors">
                                    <Package size={20} />
                                </div>
                                <div className="text-left">
                                    <div className="text-sm font-bold text-[var(--text-primary)]">Lihat Detail Aset</div>
                                    <div className="text-xs text-[var(--text-secondary)]">Periksa spesifikasi dan riwayat mutasi</div>
                                </div>
                            </div>
                        </button>

                        <button
                            type="button"
                            onClick={() => router.push(`/ga/assets/${scannedAsset.id}?tab=inspections`)}
                            className="w-full flex items-center justify-between p-4 bg-[var(--card)] border border-[var(--border)] rounded-xl hover:border-[var(--success)] transition-all group"
                        >
                            <div className="flex items-center gap-3">
                                <div className="w-10 h-10 rounded-lg bg-[var(--success-bg)] border border-[var(--success-border)] flex items-center justify-center text-[var(--success)] group-hover:scale-105 transition-transform">
                                    <ClipboardCheck size={20} />
                                </div>
                                <div className="text-left">
                                    <div className="text-sm font-bold text-[var(--text-primary)]">Catat Inspeksi</div>
                                    <div className="text-xs text-[var(--text-secondary)]">Isi daftar periksa kondisi fisik terkini</div>
                                </div>
                            </div>
                        </button>

                        <button
                            type="button"
                            onClick={() => router.push(`/ga/assets/${scannedAsset.id}?tab=maintenance`)}
                            className="w-full flex items-center justify-between p-4 bg-[var(--card)] border border-[var(--border)] rounded-xl hover:border-[var(--warning)] transition-all group"
                        >
                            <div className="flex items-center gap-3">
                                <div className="w-10 h-10 rounded-lg bg-[var(--warning-bg)] border border-[var(--warning-border)] flex items-center justify-center text-[var(--warning)] group-hover:scale-105 transition-transform">
                                    <Wrench size={20} />
                                </div>
                                <div className="text-left">
                                    <div className="text-sm font-bold text-[var(--text-primary)]">Catat Servis</div>
                                    <div className="text-xs text-[var(--text-secondary)]">Catat kerusakan atau proses perbaikan</div>
                                </div>
                            </div>
                        </button>
                    </div>
                </AccessibleModal>
            )}

            {loadingAsset && !scannedAsset && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm" role="status" aria-live="polite">
                    <div className="bg-[var(--card)] p-6 rounded-2xl shadow-xl flex flex-col items-center gap-4 border border-[var(--border)]">
                        <Loader2 className="w-8 h-8 animate-spin text-[var(--accent-foreground)]" />
                        <p className="text-sm font-semibold text-[var(--text-primary)]">Mencari data aset...</p>
                    </div>
                </div>
            )}
        </div>
    );
}

export default function AssetScannerPage() {
    return (
        <Suspense fallback={<div className="p-6 flex items-center gap-2 text-sm text-[var(--text-secondary)]"><Loader2 className="w-4 h-4 animate-spin" />Memuat pemindai QR...</div>}>
            <ScanContent />
        </Suspense>
    );
}
