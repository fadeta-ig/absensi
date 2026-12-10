"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
    ArrowDown,
    ArrowUp,
    CalendarClock,
    Layers,
    Loader2,
    Save,
    Shuffle,
} from "lucide-react";
import ResponsiveSheet from "@/components/ui/ResponsiveSheet";
import QuoteScheduleFields, {
    formatCompactWibDate,
    formatQuoteDateRangeLabel,
    normalizeScheduleDraftToPayload,
    validateScheduleDraft,
    type QuoteScheduleDraft,
} from "@/components/greeting/QuoteScheduleFields";
import { useToast } from "@/components/Toast";
import { getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import {
    GREETING_DAYS,
    GREETING_QUOTE_STATUSES,
    MAX_ROLLING_DAYS_PER_QUOTE,
    computeRollingQuoteSchedules,
    shiftDateString,
    wibDayOfWeek,
    type EmployeeGreetingQuoteView,
    type GreetingQuoteBulkUpdateInput,
    type GreetingQuoteStatusValue,
    type RollingSkipDaysMode,
} from "@/lib/greeting";

interface GreetingQuotesBulkSheetProps {
    isOpen: boolean;
    selectedQuotes: EmployeeGreetingQuoteView[];
    todayWib: string;
    onClose: () => void;
    onSuccess: () => Promise<void> | void;
}

type BulkMode = "rolling" | "uniform";

function nextMondayFrom(wibDate: string): string {
    const dow = wibDayOfWeek(wibDate);
    const delta = dow === 1 ? 7 : (8 - dow) % 7 || 7;
    return shiftDateString(wibDate, delta);
}

export default function GreetingQuotesBulkSheet({
    isOpen,
    selectedQuotes,
    todayWib,
    onClose,
    onSuccess,
}: GreetingQuotesBulkSheetProps) {
    const toast = useToast();

    const [mode, setMode] = useState<BulkMode>("rolling");
    const [orderedIds, setOrderedIds] = useState<string[]>([]);
    const [rollingStartDate, setRollingStartDate] = useState(todayWib);
    const [daysPerQuoteInput, setDaysPerQuoteInput] = useState("1");
    const [skipDaysMode, setSkipDaysMode] = useState<RollingSkipDaysMode>("NONE");
    const [uniformStatus, setUniformStatus] = useState<GreetingQuoteStatusValue>("APPROVED");
    const [scheduleDraft, setScheduleDraft] = useState<QuoteScheduleDraft>({
        timeMode: "PRESET",
        slot: "ALL",
        startTime: "07:00",
        endTime: "11:00",
        dateMode: "RANGE",
        displayStartDate: todayWib,
        displayEndDate: shiftDateString(todayWib, 6),
    });
    const [saving, setSaving] = useState(false);
    const wasOpenRef = useRef(false);

    const parsedDaysPerQuote = Number.parseInt(daysPerQuoteInput, 10);
    const effectiveDaysPerQuote =
        Number.isInteger(parsedDaysPerQuote) &&
        parsedDaysPerQuote >= 1 &&
        parsedDaysPerQuote <= MAX_ROLLING_DAYS_PER_QUOTE
            ? parsedDaysPerQuote
            : 1;

    const quotesById = useMemo(() => {
        const map = new Map<string, EmployeeGreetingQuoteView>();
        for (const q of selectedQuotes) map.set(q.id, q);
        return map;
    }, [selectedQuotes]);

    // Inisialisasi hanya saat transisi tertutup -> terbuka agar edit tidak ter-reset saat re-render
    useEffect(() => {
        if (isOpen && !wasOpenRef.current) {
            setOrderedIds(selectedQuotes.map((q) => q.id));
            setMode(selectedQuotes.length >= 2 ? "rolling" : "uniform");
            setRollingStartDate(todayWib);
            setDaysPerQuoteInput("1");
            setSkipDaysMode("NONE");
            setUniformStatus("APPROVED");
            setScheduleDraft({
                timeMode: "PRESET",
                slot: "ALL",
                startTime: "07:00",
                endTime: "11:00",
                dateMode: "RANGE",
                displayStartDate: todayWib,
                displayEndDate: shiftDateString(todayWib, 6),
            });
        }
        wasOpenRef.current = isOpen;
    }, [isOpen, selectedQuotes, todayWib]);

    const rollingPreview = useMemo(() => {
        if (mode !== "rolling") return [];
        return computeRollingQuoteSchedules(
            orderedIds,
            rollingStartDate,
            effectiveDaysPerQuote,
            skipDaysMode
        );
    }, [mode, orderedIds, rollingStartDate, effectiveDaysPerQuote, skipDaysMode]);

    const moveItem = (index: number, delta: -1 | 1) => {
        setOrderedIds((prev) => {
            const nextIndex = index + delta;
            if (nextIndex < 0 || nextIndex >= prev.length) return prev;
            const copy = [...prev];
            const [moved] = copy.splice(index, 1);
            copy.splice(nextIndex, 0, moved);
            return copy;
        });
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (saving || orderedIds.length === 0) return;

        const validationErr = validateScheduleDraft(scheduleDraft, {
            skipDateCheck: mode === "rolling",
        });
        if (validationErr) {
            toast(validationErr, "warning");
            return;
        }
        if (mode === "rolling") {
            if (!rollingStartDate) {
                toast("Pilih tanggal mulai estafet terlebih dahulu.", "warning");
                return;
            }
            if (
                !Number.isInteger(parsedDaysPerQuote) ||
                parsedDaysPerQuote < 1 ||
                parsedDaysPerQuote > MAX_ROLLING_DAYS_PER_QUOTE
            ) {
                toast(`Durasi per quote harus antara 1 sampai ${MAX_ROLLING_DAYS_PER_QUOTE} hari.`, "warning");
                return;
            }
        }

        const normalizedSchedule = normalizeScheduleDraftToPayload(scheduleDraft);
        const payload: GreetingQuoteBulkUpdateInput =
            mode === "rolling"
                ? {
                      mode: "rolling",
                      ids: orderedIds,
                      startDate: rollingStartDate,
                      daysPerQuote: parsedDaysPerQuote,
                      skipDaysMode,
                      slot: normalizedSchedule.slot,
                      startTime: normalizedSchedule.startTime,
                      endTime: normalizedSchedule.endTime,
                  }
                : {
                      mode: "uniform",
                      ids: orderedIds,
                      status: uniformStatus,
                      slot: normalizedSchedule.slot,
                      startTime: normalizedSchedule.startTime,
                      endTime: normalizedSchedule.endTime,
                      displayStartDate: normalizedSchedule.displayStartDate,
                      displayEndDate: normalizedSchedule.displayEndDate,
                  };

        setSaving(true);
        try {
            const res = await fetch("/api/ga/greeting-settings/quotes/bulk", {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload),
            });
            if (!res.ok) {
                throw new Error(
                    await getResponseErrorMessage(res, "Gagal menyimpan penjadwalan massal quotes.")
                );
            }
            toast(
                mode === "rolling"
                    ? `${orderedIds.length} quotes dijadwalkan secara estafet berurutan.`
                    : `${orderedIds.length} quotes berhasil diperbarui serentak.`,
                "success"
            );
            onClose();
            await onSuccess();
        } catch (err) {
            const message =
                err instanceof Error ? err.message : "Gagal menyimpan penjadwalan massal quotes.";
            toast(message, "error");
            reportClientError("GreetingQuotesBulkSheet", "Gagal bulk schedule quotes", err);
        } finally {
            setSaving(false);
        }
    };

    const firstRollingDate = rollingPreview[0]?.displayStartDate ?? null;
    const lastRollingDate = rollingPreview[rollingPreview.length - 1]?.displayEndDate ?? null;

    return (
        <ResponsiveSheet
            isOpen={isOpen}
            onClose={() => {
                if (!saving) onClose();
            }}
            title={`Atur Jadwal Massal (${orderedIds.length} Quotes)`}
            description="Pilih mode Estafet untuk membagi tanggal otomatis secara berurutan, atau mode Serentak untuk jadwal yang sama."
            size="lg"
            closeOnBackdrop={false}
            disableClose={saving}
            closeLabel="Tutup penjadwalan massal"
            footer={
                <div className="flex items-center justify-end gap-2">
                    <button
                        type="button"
                        onClick={onClose}
                        disabled={saving}
                        className="btn btn-secondary min-h-[42px] px-4"
                    >
                        Batal
                    </button>
                    <button
                        type="submit"
                        form="greeting-quote-bulk-form"
                        disabled={saving || orderedIds.length === 0 || (mode === "rolling" && !rollingStartDate)}
                        className="btn btn-primary min-h-[42px] px-4 inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                        {saving ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                            <Save className="h-4 w-4" />
                        )}
                        {mode === "rolling" ? "Terapkan Jadwal Estafet" : "Terapkan Serentak"}
                    </button>
                </div>
            }
        >
            <form id="greeting-quote-bulk-form" onSubmit={handleSubmit} className="space-y-4">
                {/* Mode Switcher */}
                <div
                    role="tablist"
                    aria-label="Mode penjadwalan massal"
                    className="grid grid-cols-2 gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--secondary)] p-1"
                >
                    <button
                        type="button"
                        role="tab"
                        aria-selected={mode === "rolling"}
                        onClick={() => setMode("rolling")}
                        className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 px-3 text-xs font-semibold transition-all ${
                            mode === "rolling"
                                ? "bg-[var(--card)] text-[var(--text-primary)] shadow-sm border border-[var(--border)]"
                                : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                        }`}
                    >
                        <Shuffle className="h-3.5 w-3.5 text-[var(--primary)]" />
                        Estafet Berurutan (Rolling)
                    </button>
                    <button
                        type="button"
                        role="tab"
                        aria-selected={mode === "uniform"}
                        onClick={() => setMode("uniform")}
                        className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 px-3 text-xs font-semibold transition-all ${
                            mode === "uniform"
                                ? "bg-[var(--card)] text-[var(--text-primary)] shadow-sm border border-[var(--border)]"
                                : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                        }`}
                    >
                        <Layers className="h-3.5 w-3.5 text-[var(--primary)]" />
                        Terapkan Serentak
                    </button>
                </div>

                {mode === "rolling" ? (
                    <div className="space-y-4">
                        <div className="rounded-xl border border-[var(--border)] bg-[color-mix(in_srgb,var(--secondary)_35%,transparent)] p-3.5 space-y-3">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div className="form-group !mb-0">
                                    <label className="form-label" htmlFor="bulk-rolling-start">
                                        Mulai tanggal estafet
                                    </label>
                                    <input
                                        id="bulk-rolling-start"
                                        type="date"
                                        value={rollingStartDate}
                                        onChange={(e) => setRollingStartDate(e.target.value)}
                                        className="form-input"
                                    />
                                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                                        <button
                                            type="button"
                                            onClick={() => setRollingStartDate(todayWib)}
                                            className="rounded-full border border-[var(--border)] bg-[var(--card)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-secondary)] hover:border-[var(--primary)] hover:text-[var(--primary)]"
                                        >
                                            Hari ini
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setRollingStartDate(shiftDateString(todayWib, 1))}
                                            className="rounded-full border border-[var(--border)] bg-[var(--card)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-secondary)] hover:border-[var(--primary)] hover:text-[var(--primary)]"
                                        >
                                            Besok
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setRollingStartDate(nextMondayFrom(todayWib))}
                                            className="rounded-full border border-[var(--border)] bg-[var(--card)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-secondary)] hover:border-[var(--primary)] hover:text-[var(--primary)]"
                                        >
                                            Senin depan
                                        </button>
                                    </div>
                                </div>

                                <div className="form-group !mb-0">
                                    <label className="form-label" htmlFor="bulk-rolling-days">
                                        Durasi tayang per quote (hari)
                                    </label>
                                    <input
                                        id="bulk-rolling-days"
                                        type="number"
                                        min={1}
                                        max={MAX_ROLLING_DAYS_PER_QUOTE}
                                        value={daysPerQuoteInput}
                                        onChange={(e) => setDaysPerQuoteInput(e.target.value)}
                                        className="form-input"
                                    />
                                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                                        {[1, 2, 3, 7].map((d) => (
                                            <button
                                                key={d}
                                                type="button"
                                                onClick={() => setDaysPerQuoteInput(String(d))}
                                                className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                                                    parsedDaysPerQuote === d
                                                        ? "border-[var(--primary)] bg-[color-mix(in_srgb,var(--primary)_12%,transparent)] text-[var(--primary)]"
                                                        : "border-[var(--border)] bg-[var(--card)] text-[var(--text-secondary)] hover:border-[var(--primary)]"
                                                }`}
                                            >
                                                {d} Hari
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            </div>

                            <div className="space-y-1.5">
                                <span className="text-xs font-semibold text-[var(--text-secondary)]">
                                    Penyesuaian akhir pekan
                                </span>
                                <div className="flex flex-wrap gap-1.5">
                                    {(
                                        [
                                            { value: "NONE", label: "Semua hari" },
                                            { value: "SUNDAY", label: "Lewati Minggu" },
                                            { value: "WEEKEND", label: "Lewati Sab & Min" },
                                        ] as const
                                    ).map((opt) => (
                                        <button
                                            key={opt.value}
                                            type="button"
                                            onClick={() => setSkipDaysMode(opt.value)}
                                            className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors ${
                                                skipDaysMode === opt.value
                                                    ? "border-[var(--primary)] bg-[color-mix(in_srgb,var(--primary)_12%,transparent)] text-[var(--primary)]"
                                                    : "border-[var(--border)] bg-[var(--card)] text-[var(--text-secondary)] hover:bg-[var(--secondary)]"
                                            }`}
                                        >
                                            {opt.label}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        </div>

                        <QuoteScheduleFields
                            draft={scheduleDraft}
                            todayWib={todayWib}
                            onChange={(patch) => setScheduleDraft((prev) => ({ ...prev, ...patch }))}
                            hideDateRange
                            idPrefix="bulk-rolling"
                        />

                        {/* Live Preview Urutan Estafet */}
                        <div className="space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="form-label !mb-0 inline-flex items-center gap-1.5">
                                    <CalendarClock className="h-3.5 w-3.5 text-[var(--primary)]" />
                                    Pratinjau Urutan Estafet ({rollingPreview.length} Quotes)
                                </span>
                                {firstRollingDate && lastRollingDate && (
                                    <span className="text-[11px] font-semibold text-[var(--primary)]">
                                        {formatQuoteDateRangeLabel(firstRollingDate, lastRollingDate)}
                                    </span>
                                )}
                            </div>
                            <div className="max-h-60 overflow-y-auto space-y-1.5 pr-1">
                                {rollingPreview.map((plan, index) => {
                                    const quote = quotesById.get(plan.id);
                                    if (!quote) return null;
                                    const startDow = GREETING_DAYS.find(
                                        (d) => d.value === wibDayOfWeek(plan.displayStartDate)
                                    )?.short;
                                    return (
                                        <div
                                            key={plan.id}
                                            className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--card)] px-3 py-2"
                                        >
                                            <div className="flex items-center gap-2.5 min-w-0">
                                                <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--primary)_12%,transparent)] text-[10px] font-bold text-[var(--primary)] shrink-0 tabular-nums">
                                                    {index + 1}
                                                </span>
                                                <div className="min-w-0">
                                                    <p className="text-xs font-semibold text-[var(--text-primary)] truncate">
                                                        {quote.authorName || quote.submitterName}
                                                    </p>
                                                    <p className="text-[11px] text-[var(--text-secondary)] truncate">
                                                        “{quote.quote}”
                                                    </p>
                                                </div>
                                            </div>
                                            <div className="flex items-center gap-1.5 shrink-0">
                                                <span className="rounded-lg bg-[var(--secondary)] border border-[var(--border)] px-2 py-0.5 text-[10px] font-semibold text-[var(--text-primary)] tabular-nums">
                                                    {plan.displayStartDate === plan.displayEndDate
                                                        ? `${startDow}, ${formatCompactWibDate(plan.displayStartDate)}`
                                                        : `${formatCompactWibDate(plan.displayStartDate)} – ${formatCompactWibDate(plan.displayEndDate)}`}
                                                </span>
                                                <button
                                                    type="button"
                                                    aria-label={`Geser urutan ${index + 1} naik`}
                                                    disabled={index === 0}
                                                    onClick={() => moveItem(index, -1)}
                                                    className="p-1 rounded-md border border-[var(--border)] text-[var(--text-secondary)] hover:bg-[var(--secondary)] disabled:opacity-35"
                                                >
                                                    <ArrowUp className="h-3 w-3" />
                                                </button>
                                                <button
                                                    type="button"
                                                    aria-label={`Geser urutan ${index + 1} turun`}
                                                    disabled={index === rollingPreview.length - 1}
                                                    onClick={() => moveItem(index, 1)}
                                                    className="p-1 rounded-md border border-[var(--border)] text-[var(--text-secondary)] hover:bg-[var(--secondary)] disabled:opacity-35"
                                                >
                                                    <ArrowDown className="h-3 w-3" />
                                                </button>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                            <p className="text-[10px] text-[var(--text-muted)]">
                                Semua quotes pada mode estafet otomatis berstatus Ditampilkan sesuai jadwal tanggalnya masing-masing.
                            </p>
                        </div>
                    </div>
                ) : (
                    <div className="space-y-4">
                        <div className="form-group !mb-0">
                            <label className="form-label" htmlFor="bulk-uniform-status">
                                Status kurasi
                            </label>
                            <select
                                id="bulk-uniform-status"
                                value={uniformStatus}
                                onChange={(e) =>
                                    setUniformStatus(e.target.value as GreetingQuoteStatusValue)
                                }
                                className="form-select"
                            >
                                {GREETING_QUOTE_STATUSES.map((st) => (
                                    <option key={st.value} value={st.value}>
                                        {st.label}
                                    </option>
                                ))}
                            </select>
                        </div>

                        <QuoteScheduleFields
                            draft={scheduleDraft}
                            todayWib={todayWib}
                            onChange={(patch) => setScheduleDraft((prev) => ({ ...prev, ...patch }))}
                            idPrefix="bulk-uniform"
                        />
                    </div>
                )}
            </form>
        </ResponsiveSheet>
    );
}
