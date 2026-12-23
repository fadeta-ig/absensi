"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowRight, Check, X } from "lucide-react";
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
        <section className="py-5 first:pt-1 last:pb-2">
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
            <ol className="space-y-3">
                {items.map((item) => (
                    <li
                        key={item.code}
                        className="grid grid-cols-[24px_1fr] gap-2.5 text-[13.5px] sm:text-[13px] leading-relaxed text-[var(--text-secondary)]"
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
    const [scrollProgress, setScrollProgress] = useState(0);
    const scrollRef = useRef<HTMLDivElement>(null);
    const endSentinelRef = useRef<HTMLDivElement>(null);

    const evaluateScrollState = useCallback(() => {
        const el = scrollRef.current;
        if (!el) return;
        const maxScroll = el.scrollHeight - el.clientHeight;
        if (maxScroll <= 32) {
            setScrollProgress(100);
            if (!reviewOnly) setHasReadAll(true);
            return;
        }
        const pct = Math.min(100, Math.max(0, Math.round((el.scrollTop / maxScroll) * 100)));
        setScrollProgress(pct);
        if (!reviewOnly && maxScroll - el.scrollTop <= 32) {
            setHasReadAll(true);
        }
    }, [reviewOnly]);

    // Ukur tinggi konten & amati akhir bagian kebijakan secara otomatis (rAF + ResizeObserver + IntersectionObserver).
    useEffect(() => {
        if (!open) return;
        const el = scrollRef.current;
        if (!el) return;
        let cancelled = false;

        const runCheck = () => {
            if (!cancelled) evaluateScrollState();
        };

        const raf = requestAnimationFrame(runCheck);
        const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(runCheck) : null;
        ro?.observe(el);

        let io: IntersectionObserver | null = null;
        if (!reviewOnly && endSentinelRef.current && typeof IntersectionObserver !== "undefined") {
            io = new IntersectionObserver(
                (entries) => {
                    if (!cancelled && entries.some((entry) => entry.isIntersecting)) {
                        setHasReadAll(true);
                    }
                },
                { root: el, threshold: 0.1 }
            );
            io.observe(endSentinelRef.current);
        }

        return () => {
            cancelled = true;
            cancelAnimationFrame(raf);
            ro?.disconnect();
            io?.disconnect();
        };
    }, [open, reviewOnly, evaluateScrollState]);

    const handleScrollToBottom = () => {
        const el = scrollRef.current;
        if (!el) return;
        if (typeof el.scrollTo === "function") {
            el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
        } else {
            el.scrollTop = el.scrollHeight;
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
            overlayClassName="!p-0 sm:!p-6 !bg-black/50 !backdrop-blur-[2px] overscroll-contain"
            className="!p-0 !m-0 !w-full !h-[100dvh] !max-h-[100dvh] !max-w-none !rounded-none sm:!h-auto sm:!max-h-[88dvh] sm:!max-w-[560px] sm:!rounded-lg !overflow-hidden !bg-[var(--card)] !border-0 sm:!border sm:!border-solid sm:!border-[var(--border)] !shadow-xl !animate-none focus:!outline-none flex flex-col"
        >
            {/* Swiss structural top accent */}
            <div className="h-[3px] w-full bg-[var(--primary)] shrink-0" aria-hidden="true" />

            {/* Compact Sticky Header (touch-none mencegah swipe dari header menggeser body di iOS) */}
            <div className="px-5 sm:px-7 py-3.5 sm:py-4 border-b border-[var(--border)] flex items-center justify-between gap-3 shrink-0 bg-[var(--card)] touch-none relative">
                <div className="min-w-0">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--primary)] leading-none">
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
                        className="w-9 h-9 -mr-1 flex items-center justify-center rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--secondary)] transition-colors shrink-0"
                    >
                        <X className="w-4 h-4" />
                    </button>
                ) : hasReadAll ? (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded text-[11px] font-medium shrink-0 border bg-[var(--success-bg)] text-[var(--success)] border-[var(--success-border)]">
                        <Check className="w-3 h-3" />
                        <span>Siap disetujui</span>
                    </span>
                ) : (
                    <button
                        type="button"
                        onClick={handleScrollToBottom}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded text-[11px] font-medium shrink-0 !border !border-solid !border-[var(--border)] bg-[var(--secondary)] text-[var(--text-primary)] hover:!border-[var(--primary)]/40 active:scale-[0.98] transition-all"
                    >
                        <ArrowDown className="w-3 h-3 text-[var(--primary)]" />
                        <span>Ke bawah</span>
                    </button>
                )}

                {/* Garis progres baca halus di tepi bawah header */}
                {!reviewOnly && (
                    <div
                        className="absolute inset-x-0 bottom-0 h-[2px] bg-transparent overflow-hidden"
                        aria-hidden="true"
                    >
                        <div
                            className="h-full bg-[var(--primary)] transition-transform duration-150 origin-left"
                            style={{ transform: `scaleX(${(hasReadAll ? 100 : scrollProgress) / 100})` }}
                        />
                    </div>
                )}
            </div>

            {/*
              SATU kontainer scroll penuh mencakup hampir seluruh layar (kebijakan + kotak persetujuan).
              Pengguna bisa menggeser jari di mana saja pada layar tanpa harus mencari kotak khusus.
            */}
            <div className="relative flex-1 min-h-0 flex flex-col">
                <div
                    ref={scrollRef}
                    onScroll={evaluateScrollState}
                    data-testid="policy-scroll-container"
                    className="flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y bg-[var(--card)]"
                    style={{ WebkitOverflowScrolling: "touch" }}
                >
                    <div className="px-5 sm:px-7 pt-4 pb-5 divide-y divide-[var(--border)]">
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

                    {/* Penanda akhir teks kebijakan — saat terlihat di layar, persetujuan langsung aktif */}
                    <div ref={endSentinelRef} className="h-px w-full" aria-hidden="true" />

                    {/* Area Persetujuan di dalam alur scroll yang sama — tidak mengunci setengah layar di mobile */}
                    <div className="px-5 sm:px-7 pt-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:pb-6 border-t border-[var(--border)] bg-[var(--background)] space-y-4">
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
                                    className={`flex items-start gap-3 min-h-[44px] py-1 select-none transition-opacity ${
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
                                    <span className="text-[13px] leading-relaxed text-[var(--text-secondary)]">
                                        {hasReadAll
                                            ? "Saya telah membaca dan memahami Kebijakan Mutu di atas."
                                            : "Gulir sampai akhir Kebijakan Mutu untuk mengaktifkan kotak persetujuan."}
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
                </div>

                {/* Petunjuk mengambang ringan di tepi bawah saat konten belum selesai digulir (area sekitar tetap bebas digulir) */}
                {!reviewOnly && !hasReadAll && (
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 pt-10 pb-[calc(1rem+env(safe-area-inset-bottom))] px-5 flex justify-center bg-gradient-to-t from-[var(--card)] via-[var(--card)]/90 to-transparent">
                        <button
                            type="button"
                            onClick={handleScrollToBottom}
                            className="pointer-events-auto inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[var(--primary)] text-white text-xs font-semibold shadow-md hover:bg-[var(--primary-light)] active:scale-[0.98] transition-all"
                        >
                            <ArrowDown className="w-3.5 h-3.5" />
                            <span>Gulir ke bawah untuk menyetujui</span>
                        </button>
                    </div>
                )}
            </div>
        </AccessibleModal>
    );
}
