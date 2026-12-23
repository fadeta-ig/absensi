"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, Check, ChevronDown, X } from "lucide-react";
import AccessibleModal from "@/components/ui/AccessibleModal";

type QualityPolicyModalProps = {
    open: boolean;
    onAgree: () => void;
    /** Mode baca ulang setelah pengguna sudah menyetujui sebelumnya. */
    reviewOnly?: boolean;
    onCloseReview?: () => void;
};

type PolicyItem = {
    code: string;
    title: string;
    body: string;
};

const MKI_POLICY: PolicyItem[] = [
    {
        code: "01",
        title: "Mutu",
        body: "Mutu produk dan layanan secara konsisten, andal, serta sesuai dengan kebutuhan dan harapan pelanggan menjadi jaminan utama.",
    },
    {
        code: "02",
        title: "Kepatuhan",
        body: "Kepatuhan terhadap seluruh peraturan, standar, dan persyaratan yang berlaku sebagai wujud komitmen terhadap integritas, keselamatan, dan tanggung jawab perusahaan.",
    },
    {
        code: "03",
        title: "Inovasi Berkelanjutan",
        body: "Inovasi dan perbaikan berkesinambungan dalam setiap proses kerja guna meningkatkan efisiensi, efektivitas, dan daya saing perusahaan.",
    },
];

const WIG_POLICY: PolicyItem[] = [
    {
        code: "01",
        title: "Worth Quality",
        body: "Worth Quality menjadi dasar utama layanan dalam mewujudkan kepuasan pelanggan.",
    },
    {
        code: "02",
        title: "Integrity Compliance",
        body: "Integrity Compliance terhadap regulasi merupakan komitmen utama tanggung jawab perusahaan.",
    },
    {
        code: "03",
        title: "Growth Improvement",
        body: "Growth Improvement menjadi dorongan kuat dalam perbaikan dan peningkatan kinerja organisasi di seluruh tingkatan.",
    },
];

function PolicySection({
    index,
    company,
    subtitle,
    items,
}: {
    index: string;
    company: string;
    subtitle: string;
    items: PolicyItem[];
}) {
    return (
        <section className="py-5 first:pt-1 last:pb-1">
            <div className="flex items-baseline gap-2.5 mb-3">
                <span className="font-mono text-[11px] font-semibold tabular-nums text-[var(--primary)]">
                    {index}
                </span>
                <div>
                    <h3 className="text-sm font-semibold tracking-[-0.01em] text-[var(--text-primary)] leading-snug">
                        {company}
                    </h3>
                    <p className="text-xs text-[var(--text-muted)] mt-0.5">
                        {subtitle}
                    </p>
                </div>
            </div>
            <ol className="space-y-2.5">
                {items.map((item) => (
                    <li
                        key={item.code}
                        className="grid grid-cols-[24px_1fr] gap-2.5 text-[13px] leading-relaxed text-[var(--text-secondary)]"
                    >
                        <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)] pt-0.5">
                            {item.code}
                        </span>
                        <p>
                            <span className="font-semibold text-[var(--text-primary)]">
                                {item.title}
                            </span>
                            {" — "}
                            {item.body}
                        </p>
                    </li>
                ))}
            </ol>
        </section>
    );
}

export default function QualityPolicyModal({
    open,
    onAgree,
    reviewOnly = false,
    onCloseReview,
}: QualityPolicyModalProps) {
    const [agreed, setAgreed] = useState(false);
    const [hasReadAll, setHasReadAll] = useState(false);
    const contentRef = useRef<HTMLDivElement>(null);

    // Jika konten muat tanpa scroll (layar tinggi), langsung anggap sudah dibaca.
    // Diukur via rAF + ResizeObserver (subscription), bukan setState sinkron di effect.
    useEffect(() => {
        if (!open || reviewOnly) return;
        const el = contentRef.current;
        if (!el) return;
        let cancelled = false;
        const check = () => {
            if (!cancelled && el.scrollHeight <= el.clientHeight + 24) {
                setHasReadAll(true);
            }
        };
        const raf = requestAnimationFrame(check);
        const ro = new ResizeObserver(check);
        ro.observe(el);
        return () => {
            cancelled = true;
            cancelAnimationFrame(raf);
            ro.disconnect();
        };
    }, [open, reviewOnly]);

    const handleScroll = () => {
        if (reviewOnly || hasReadAll) return;
        const el = contentRef.current;
        if (!el) return;
        if (el.scrollHeight - el.scrollTop - el.clientHeight <= 24) {
            setHasReadAll(true);
        }
    };

    if (!open) return null;

    const handleClose = () => {
        if (reviewOnly && onCloseReview) {
            onCloseReview();
        }
    };

    return (
        <AccessibleModal
            ariaLabel="Kebijakan Mutu Perusahaan"
            onClose={handleClose}
            disableClose={!reviewOnly}
            closeOnBackdrop={reviewOnly}
            overlayClassName="!p-3 sm:!p-6 !bg-black/50 !backdrop-blur-[2px]"
            className="!p-0 !m-0 !max-w-[540px] !rounded-lg !overflow-hidden !bg-[var(--card)] !border !border-solid !border-[var(--border)] !shadow-xl !animate-none focus:!outline-none flex flex-col max-h-[88dvh]"
        >
            {/* Swiss structural top accent */}
            <div className="h-[3px] w-full bg-[var(--primary)] shrink-0" aria-hidden="true" />

            {/* Header */}
            <div className="px-5 sm:px-7 py-4 sm:py-5 border-b border-[var(--border)] flex items-start justify-between gap-4 shrink-0 bg-[var(--card)]">
                <div>
                    <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--primary)]">
                        {reviewOnly ? "Dokumen Perusahaan" : "Langkah Awal"}
                    </p>
                    <h2 className="text-[17px] sm:text-xl font-semibold tracking-[-0.02em] text-[var(--text-primary)] mt-1 leading-tight">
                        Kebijakan Mutu
                    </h2>
                </div>

                {reviewOnly ? (
                    <button
                        type="button"
                        onClick={handleClose}
                        aria-label="Tutup Kebijakan Mutu"
                        className="w-9 h-9 -mr-1.5 -mt-1 flex items-center justify-center rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--secondary)] transition-colors shrink-0"
                    >
                        <X className="w-4 h-4" />
                    </button>
                ) : (
                    <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-medium shrink-0 border transition-colors ${
                            hasReadAll
                                ? "bg-[var(--success-bg)] text-[var(--success)] border-[var(--success-border)]"
                                : "bg-[var(--secondary)] text-[var(--text-muted)] border-[var(--border)]"
                        }`}
                    >
                        {hasReadAll ? (
                            <>
                                <Check className="w-3 h-3" />
                                Siap disetujui
                            </>
                        ) : (
                            <>
                                <ChevronDown className="w-3 h-3" />
                                Gulir untuk baca
                            </>
                        )}
                    </span>
                )}
            </div>

            {/* Scrollable Body */}
            <div className="relative flex-1 min-h-0">
                <div
                    ref={contentRef}
                    onScroll={handleScroll}
                    className="h-full max-h-[52dvh] overflow-y-auto px-5 sm:px-7 py-4 divide-y divide-[var(--border)] bg-[var(--card)]"
                >
                    <PolicySection
                        index="01"
                        company="PT Mahakarya Kosmetika Indonesia"
                        subtitle="Kebijakan Mutu"
                        items={MKI_POLICY}
                    />
                    <PolicySection
                        index="02"
                        company="PT Wijaya Inovasi Gemilang"
                        subtitle="Kebijakan Mutu dan Keamanan Pangan"
                        items={WIG_POLICY}
                    />
                </div>
                {!reviewOnly && !hasReadAll && (
                    <div
                        className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-[var(--card)] to-transparent"
                        aria-hidden="true"
                    />
                )}
            </div>

            {/* Footer */}
            <div className="px-5 sm:px-7 py-4 sm:py-5 border-t border-[var(--border)] bg-[var(--background)] shrink-0 space-y-4">
                {reviewOnly ? (
                    <button
                        type="button"
                        onClick={handleClose}
                        className="w-full h-12 inline-flex items-center justify-center rounded-md bg-[var(--primary)] text-white text-sm font-semibold hover:bg-[var(--primary-light)] active:scale-[0.99] transition-all"
                    >
                        Tutup
                    </button>
                ) : (
                    <>
                        <label
                            className={`flex items-start gap-3 min-h-[40px] select-none transition-opacity ${
                                hasReadAll ? "cursor-pointer" : "cursor-not-allowed opacity-60"
                            }`}
                        >
                            <input
                                type="checkbox"
                                checked={agreed}
                                disabled={!hasReadAll}
                                onChange={(e) => setAgreed(e.target.checked)}
                                className="mt-0.5 w-4 h-4 shrink-0 rounded border-[var(--border)] accent-[var(--primary)] focus:ring-[var(--primary)] focus:ring-2 disabled:cursor-not-allowed"
                            />
                            <span className="text-xs sm:text-[13px] leading-relaxed text-[var(--text-secondary)]">
                                {hasReadAll
                                    ? "Saya telah membaca dan memahami Kebijakan Mutu di atas."
                                    : "Gulir sampai bawah untuk mengaktifkan kotak persetujuan."}
                            </span>
                        </label>

                        <button
                            type="button"
                            onClick={onAgree}
                            disabled={!agreed}
                            className="w-full h-12 inline-flex items-center justify-center gap-2 rounded-md bg-[var(--primary)] text-white text-sm font-semibold hover:bg-[var(--primary-light)] active:scale-[0.99] transition-all disabled:opacity-45 disabled:cursor-not-allowed disabled:active:scale-100"
                        >
                            <span>Setuju &amp; Lanjut Masuk</span>
                            <ArrowRight className="w-4 h-4" />
                        </button>
                    </>
                )}
            </div>
        </AccessibleModal>
    );
}
