"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
    CalendarClock,
    CalendarDays,
    Check,
    ChevronLeft,
    ChevronRight,
    Clock,
    EyeOff,
    Layers,
    Loader2,
    Pencil,
    Quote,
    RefreshCw,
    Save,
    Search,
    Shuffle,
    Trash2,
    UserRound,
    X,
} from "lucide-react";
import { useConfirm } from "@/components/ConfirmModal";
import { useToast } from "@/components/Toast";
import BulkActionBar from "@/components/ui/BulkActionBar";
import ResponsiveSheet from "@/components/ui/ResponsiveSheet";
import StatusBadge, { type StatusTone } from "@/components/ui/StatusBadge";
import StateCard from "@/components/ui/StateCard";
import EmptyState from "@/components/ui/EmptyState";
import GreetingUpcomingStrip from "@/components/greeting/GreetingUpcomingStrip";
import GreetingQuotesBulkSheet from "@/components/greeting/GreetingQuotesBulkSheet";
import QuoteScheduleFields, {
    formatQuoteDateRangeLabel,
    formatShortWibDate,
    normalizeScheduleDraftToPayload,
    validateScheduleDraft,
    type QuoteScheduleDraft,
} from "@/components/greeting/QuoteScheduleFields";
import { getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import {
    DEFAULT_GREETING_COPY,
    GREETING_QUOTE_SCHEDULE_META,
    GREETING_QUOTE_SLOTS,
    GREETING_QUOTE_STATUSES,
    MAX_GREETING_AUTHOR_LENGTH,
    MAX_GREETING_BULK_IDS,
    MAX_GREETING_LENGTH,
    MAX_GREETING_QUOTE_LENGTH,
    formatGreetingQuoteTimeLabel,
    hasCustomQuoteTimeWindow,
    parseTimeToMinutes,
    resolveGreetingSlot,
    type EmployeeGreetingQuoteView,
    type GreetingQuoteScheduleState,
    type GreetingQuoteSlotValue,
    type GreetingQuoteStatusValue,
    type GreetingUpcomingDayPreview,
} from "@/lib/greeting";
import { toWIBDateString } from "@/lib/timezone";

type QuotesTabFilter = "ALL" | "PENDING" | "ACTIVE" | "SCHEDULED" | "EXPIRED" | "REJECTED";

interface QuotesListResponse {
    items: EmployeeGreetingQuoteView[];
    counts: {
        ALL: number;
        PENDING: number;
        APPROVED: number;
        REJECTED: number;
        ACTIVE: number;
        SCHEDULED: number;
        EXPIRED: number;
    };
    todayWib: string;
    upcomingPreview?: GreetingUpcomingDayPreview[];
    pagination: {
        page: number;
        limit: number;
        total: number;
        totalPages: number;
    };
}

interface GreetingQuotesTabProps {
    onPendingCountChange?: (count: number) => void;
}

function getScheduleTone(state: GreetingQuoteScheduleState): StatusTone {
    switch (state) {
        case "ACTIVE":
            return "success";
        case "SCHEDULED":
            return "info";
        case "PENDING":
            return "warning";
        case "EXPIRED":
        case "REJECTED":
            return "neutral";
    }
}

function getPreviewHeadline(schedule: QuoteScheduleDraft, customGreeting: string): string {
    const trimmed = customGreeting.trim();
    if (trimmed) return trimmed;
    if (schedule.timeMode === "CUSTOM" && schedule.startTime) {
        const mins = parseTimeToMinutes(schedule.startTime);
        const derivedSlot = mins !== null ? resolveGreetingSlot(Math.floor(mins / 60)) : null;
        if (derivedSlot) return DEFAULT_GREETING_COPY[derivedSlot].greeting;
    }
    switch (schedule.slot) {
        case "PAGI":
            return DEFAULT_GREETING_COPY.pagi.greeting;
        case "SIANG":
            return DEFAULT_GREETING_COPY.siang.greeting;
        case "SORE":
            return DEFAULT_GREETING_COPY.sore.greeting;
        case "MALAM":
            return DEFAULT_GREETING_COPY.malam.greeting;
        default:
            return DEFAULT_GREETING_COPY.pagi.greeting;
    }
}

function buildScheduleDraftFromQuote(
    item: EmployeeGreetingQuoteView,
    todayWib: string,
    mode: "edit" | "approve" | "reschedule"
): QuoteScheduleDraft {
    const hasCustom = hasCustomQuoteTimeWindow(item);
    const timeMode = hasCustom ? "CUSTOM" : "PRESET";
    const startTime = item.startTime || "07:00";
    const endTime = item.endTime || "11:00";

    if (mode === "reschedule") {
        return {
            timeMode,
            slot: item.slot,
            startTime,
            endTime,
            dateMode: "SINGLE",
            displayStartDate: todayWib,
            displayEndDate: todayWib,
        };
    }

    if (item.displayStartDate || item.displayEndDate) {
        const isSingle = Boolean(
            item.displayStartDate &&
                item.displayEndDate &&
                item.displayStartDate === item.displayEndDate
        );
        return {
            timeMode,
            slot: item.slot,
            startTime,
            endTime,
            dateMode: isSingle ? "SINGLE" : "RANGE",
            displayStartDate: item.displayStartDate ?? "",
            displayEndDate: item.displayEndDate ?? "",
        };
    }

    if (mode === "approve") {
        // Bimbing admin memilih tanggal mulai (default 1 hari: hari ini; bisa 1 klik ke Selamanya/3/7 hari)
        return {
            timeMode,
            slot: item.slot,
            startTime,
            endTime,
            dateMode: "SINGLE",
            displayStartDate: todayWib,
            displayEndDate: todayWib,
        };
    }

    return {
        timeMode,
        slot: item.slot,
        startTime,
        endTime,
        dateMode: "FOREVER",
        displayStartDate: "",
        displayEndDate: "",
    };
}

export default function GreetingQuotesTab({ onPendingCountChange }: GreetingQuotesTabProps) {
    const toast = useToast();
    const confirm = useConfirm();
    const abortRef = useRef<AbortController | null>(null);

    const [activeFilter, setActiveFilter] = useState<QuotesTabFilter>("ALL");
    const [slotFilter, setSlotFilter] = useState<"ALL_SLOTS" | "CUSTOM" | GreetingQuoteSlotValue>(
        "ALL_SLOTS"
    );
    const [search, setSearch] = useState("");
    const [debouncedSearch, setDebouncedSearch] = useState("");
    const [page, setPage] = useState(1);

    const [data, setData] = useState<QuotesListResponse | null>(null);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [busyId, setBusyId] = useState<string | null>(null);
    const [bulkActionBusy, setBulkActionBusy] = useState(false);

    // State seleksi massal atomik (StrictMode-safe, urutan klik terjaga untuk Mode Estafet)
    const [selection, setSelection] = useState<{
        order: string[];
        byId: Record<string, EmployeeGreetingQuoteView>;
    }>({ order: [], byId: {} });
    const [bulkSheetOpen, setBulkSheetOpen] = useState(false);

    // State modal/sheet kurasi & jadwal satuan
    const [activeItem, setActiveItem] = useState<EmployeeGreetingQuoteView | null>(null);
    const [draftQuote, setDraftQuote] = useState("");
    const [draftGreeting, setDraftGreeting] = useState("");
    const [draftAuthorName, setDraftAuthorName] = useState("");
    const [draftStatus, setDraftStatus] = useState<GreetingQuoteStatusValue>("APPROVED");
    const [draftSchedule, setDraftSchedule] = useState<QuoteScheduleDraft>({
        timeMode: "PRESET",
        slot: "ALL",
        startTime: "07:00",
        endTime: "11:00",
        dateMode: "FOREVER",
        displayStartDate: "",
        displayEndDate: "",
    });
    const [savingEdit, setSavingEdit] = useState(false);

    const todayWib = data?.todayWib ?? toWIBDateString();

    useEffect(() => {
        const timer = window.setTimeout(() => {
            setDebouncedSearch(search.trim());
        }, 300);
        return () => window.clearTimeout(timer);
    }, [search]);

    const fetchQuotes = useCallback(async () => {
        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;

        setLoading(true);
        setLoadError(null);
        try {
            const params = new URLSearchParams({
                page: String(page),
                limit: "15",
                includePreview: "1",
            });
            if (activeFilter === "PENDING" || activeFilter === "REJECTED") {
                params.set("status", activeFilter);
            } else if (
                activeFilter === "ACTIVE" ||
                activeFilter === "SCHEDULED" ||
                activeFilter === "EXPIRED"
            ) {
                params.set("schedule", activeFilter);
            }
            if (slotFilter !== "ALL_SLOTS") params.set("slot", slotFilter);
            if (debouncedSearch) params.set("search", debouncedSearch);

            const res = await fetch(`/api/ga/greeting-settings/quotes?${params.toString()}`, {
                cache: "no-store",
                signal: controller.signal,
            });
            if (!res.ok) {
                throw new Error(await getResponseErrorMessage(res, "Gagal memuat quotes karyawan."));
            }
            const json = await res.json();
            if (controller.signal.aborted) return;

            const nextData = json.data as QuotesListResponse;
            setData(nextData);
            if (slotFilter === "ALL_SLOTS" && !debouncedSearch) {
                onPendingCountChange?.(nextData.counts.PENDING);
            }

            // Segarkan salinan data terpilih agar preview di BulkSheet selalu mutakhir
            setSelection((prev) => {
                if (prev.order.length === 0) return prev;
                let changed = false;
                const nextById = { ...prev.byId };
                for (const item of nextData.items) {
                    if (nextById[item.id]) {
                        nextById[item.id] = item;
                        changed = true;
                    }
                }
                return changed ? { order: prev.order, byId: nextById } : prev;
            });
        } catch (err) {
            if (err instanceof DOMException && err.name === "AbortError") return;
            const message = err instanceof Error ? err.message : "Gagal memuat quotes karyawan.";
            setLoadError(message);
            reportClientError("GreetingQuotesTab", "Gagal memuat quotes karyawan", err);
        } finally {
            if (abortRef.current === controller) {
                setLoading(false);
            }
        }
    }, [activeFilter, debouncedSearch, onPendingCountChange, page, slotFilter]);

    useEffect(() => {
        void fetchQuotes();
        return () => abortRef.current?.abort();
    }, [fetchQuotes]);

    const openEditSheet = useCallback(
        (item: EmployeeGreetingQuoteView, mode: "edit" | "approve" | "reschedule" = "edit") => {
            setActiveItem(item);
            setDraftQuote(item.quote);
            setDraftGreeting(item.greeting ?? "");
            setDraftAuthorName(item.authorName ?? "");
            setDraftStatus(
                mode === "approve" || mode === "reschedule"
                    ? "APPROVED"
                    : item.status === "PENDING"
                        ? "APPROVED"
                        : item.status
            );
            setDraftSchedule(buildScheduleDraftFromQuote(item, todayWib, mode));
        },
        [todayWib]
    );

    const closeEditSheet = useCallback(() => {
        if (savingEdit) return;
        setActiveItem(null);
    }, [savingEdit]);

    const selectedSet = useMemo(() => new Set(selection.order), [selection.order]);
    const selectedQuotes = useMemo(
        () =>
            selection.order
                .map((id) => selection.byId[id])
                .filter((item): item is EmployeeGreetingQuoteView => Boolean(item)),
        [selection.byId, selection.order]
    );

    const toggleSelectItem = useCallback(
        (item: EmployeeGreetingQuoteView) => {
            if (selectedSet.has(item.id)) {
                setSelection((prev) => {
                    const nextById = { ...prev.byId };
                    delete nextById[item.id];
                    return {
                        order: prev.order.filter((id) => id !== item.id),
                        byId: nextById,
                    };
                });
                return;
            }
            if (selection.order.length >= MAX_GREETING_BULK_IDS) {
                toast(
                    `Maksimal ${MAX_GREETING_BULK_IDS} quotes dapat dipilih sekaligus.`,
                    "warning"
                );
                return;
            }
            setSelection((prev) => {
                if (prev.order.includes(item.id) || prev.order.length >= MAX_GREETING_BULK_IDS) {
                    return prev;
                }
                return {
                    order: [...prev.order, item.id],
                    byId: { ...prev.byId, [item.id]: item },
                };
            });
        },
        [selectedSet, selection.order.length, toast]
    );

    const clearSelection = useCallback(() => {
        setSelection({ order: [], byId: {} });
    }, []);

    const items = useMemo(() => data?.items ?? [], [data?.items]);
    const allPageSelected = items.length > 0 && items.every((item) => selectedSet.has(item.id));

    const toggleSelectPage = useCallback(() => {
        if (items.length === 0) return;
        if (allPageSelected) {
            const pageIds = new Set(items.map((item) => item.id));
            setSelection((prev) => {
                const nextById = { ...prev.byId };
                for (const id of pageIds) delete nextById[id];
                return {
                    order: prev.order.filter((id) => !pageIds.has(id)),
                    byId: nextById,
                };
            });
            return;
        }
        const toAdd = items.filter((item) => !selectedSet.has(item.id));
        const remainingSlots = MAX_GREETING_BULK_IDS - selection.order.length;
        if (remainingSlots <= 0) {
            toast(`Maksimal ${MAX_GREETING_BULK_IDS} quotes dapat dipilih sekaligus.`, "warning");
            return;
        }
        const accepted = toAdd.slice(0, remainingSlots);
        if (accepted.length < toAdd.length) {
            toast(
                `Hanya ${accepted.length} quotes ditambahkan (batas maksimal ${MAX_GREETING_BULK_IDS}).`,
                "warning"
            );
        }
        setSelection((prev) => {
            const nextById = { ...prev.byId };
            const nextOrder = [...prev.order];
            for (const item of accepted) {
                if (!nextById[item.id] && nextOrder.length < MAX_GREETING_BULK_IDS) {
                    nextOrder.push(item.id);
                    nextById[item.id] = item;
                }
            }
            return { order: nextOrder, byId: nextById };
        });
    }, [allPageSelected, items, selectedSet, selection.order.length, toast]);

    const requestQuickHide = useCallback(
        (item: EmployeeGreetingQuoteView) => {
            if (busyId) return;
            const hideLabel = item.status === "APPROVED" ? "Sembunyikan" : "Tidak Tampilkan";
            confirm({
                title: `${hideLabel} quotes ini?`,
                message: `Quotes dari "${item.submitterName}" tidak akan ditampilkan di beranda karyawan. Anda tetap bisa menjadwalkannya lagi nanti.`,
                confirmLabel: hideLabel,
                cancelLabel: "Batal",
                variant: "warning",
                onConfirm: async () => {
                    setBusyId(item.id);
                    try {
                        const res = await fetch(
                            `/api/ga/greeting-settings/quotes/${encodeURIComponent(item.id)}`,
                            {
                                method: "PATCH",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({
                                    quote: item.quote,
                                    greeting: item.greeting,
                                    authorName: item.authorName,
                                    slot: item.slot,
                                    startTime: item.startTime,
                                    endTime: item.endTime,
                                    displayStartDate: item.displayStartDate,
                                    displayEndDate: item.displayEndDate,
                                    status: "REJECTED",
                                }),
                            }
                        );
                        if (!res.ok) {
                            throw new Error(
                                await getResponseErrorMessage(res, "Gagal memperbarui status quotes.")
                            );
                        }
                        toast("Quotes ditandai tidak ditampilkan.", "success");
                        await fetchQuotes();
                    } catch (err) {
                        const message =
                            err instanceof Error ? err.message : "Gagal memperbarui status quotes.";
                        toast(message, "error");
                        reportClientError("GreetingQuotesTab", "Gagal menyembunyikan quotes", err);
                    } finally {
                        setBusyId(null);
                    }
                },
            });
        },
        [busyId, confirm, fetchQuotes, toast]
    );

    const requestBulkHide = useCallback(() => {
        if (selection.order.length === 0 || bulkActionBusy) return;
        const ids = [...selection.order];
        confirm({
            title: `Sembunyikan ${ids.length} quotes terpilih?`,
            message: `${ids.length} quotes terpilih akan ditandai Tidak Ditampilkan dan langsung berhenti tampil di beranda karyawan (maksimal 60 detik).`,
            confirmLabel: "Sembunyikan Semua",
            cancelLabel: "Batal",
            variant: "warning",
            onConfirm: async () => {
                setBulkActionBusy(true);
                try {
                    const res = await fetch("/api/ga/greeting-settings/quotes/bulk", {
                        method: "PATCH",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                            mode: "status_only",
                            ids,
                            status: "REJECTED",
                        }),
                    });
                    if (!res.ok) {
                        throw new Error(
                            await getResponseErrorMessage(res, "Gagal menyembunyikan quotes massal.")
                        );
                    }
                    toast(`${ids.length} quotes disembunyikan.`, "success");
                    clearSelection();
                    await fetchQuotes();
                } catch (err) {
                    const message =
                        err instanceof Error ? err.message : "Gagal menyembunyikan quotes massal.";
                    toast(message, "error");
                    reportClientError("GreetingQuotesTab", "Gagal bulk hide quotes", err);
                } finally {
                    setBulkActionBusy(false);
                }
            },
        });
    }, [bulkActionBusy, clearSelection, confirm, fetchQuotes, selection.order, toast]);

    const requestBulkDelete = useCallback(() => {
        if (selection.order.length === 0 || bulkActionBusy) return;
        const ids = [...selection.order];
        confirm({
            title: `Hapus permanen ${ids.length} quotes terpilih?`,
            message: `${ids.length} quotes akan dihapus permanen dan tidak bisa dikembalikan.`,
            confirmLabel: "Hapus Semua",
            cancelLabel: "Batal",
            variant: "danger",
            onConfirm: async () => {
                setBulkActionBusy(true);
                try {
                    const res = await fetch("/api/ga/greeting-settings/quotes/bulk", {
                        method: "DELETE",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ ids }),
                    });
                    if (!res.ok) {
                        throw new Error(
                            await getResponseErrorMessage(res, "Gagal menghapus quotes massal.")
                        );
                    }
                    toast(`${ids.length} quotes dihapus.`, "success");
                    clearSelection();
                    await fetchQuotes();
                } catch (err) {
                    const message =
                        err instanceof Error ? err.message : "Gagal menghapus quotes massal.";
                    toast(message, "error");
                    reportClientError("GreetingQuotesTab", "Gagal bulk delete quotes", err);
                } finally {
                    setBulkActionBusy(false);
                }
            },
        });
    }, [bulkActionBusy, clearSelection, confirm, fetchQuotes, selection.order, toast]);

    const handleSaveEdit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!activeItem || savingEdit) return;
        const trimmedQuote = draftQuote.trim();
        if (!trimmedQuote) {
            toast("Teks quotes wajib diisi.", "warning");
            return;
        }
        const scheduleErr = validateScheduleDraft(draftSchedule);
        if (scheduleErr) {
            toast(scheduleErr, "warning");
            return;
        }

        const schedulePayload = normalizeScheduleDraftToPayload(draftSchedule);

        setSavingEdit(true);
        try {
            const res = await fetch(
                `/api/ga/greeting-settings/quotes/${encodeURIComponent(activeItem.id)}`,
                {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        quote: trimmedQuote,
                        greeting: draftGreeting.trim() || null,
                        authorName: draftAuthorName.trim() || null,
                        ...schedulePayload,
                        status: draftStatus,
                    }),
                }
            );
            if (!res.ok) {
                throw new Error(
                    await getResponseErrorMessage(res, "Gagal menyimpan perubahan quotes.")
                );
            }
            toast("Kurasi dan jadwal quotes tersimpan.", "success");
            setActiveItem(null);
            await fetchQuotes();
        } catch (err) {
            const message = err instanceof Error ? err.message : "Gagal menyimpan perubahan quotes.";
            toast(message, "error");
            reportClientError("GreetingQuotesTab", "Gagal menyimpan kurasi quotes", err);
        } finally {
            setSavingEdit(false);
        }
    };

    const requestDelete = useCallback(
        (item: EmployeeGreetingQuoteView) => {
            confirm({
                title: "Hapus quotes karyawan?",
                message: `Quotes dari "${item.submitterName}" akan dihapus permanen dan tidak bisa dikembalikan.`,
                confirmLabel: "Hapus",
                cancelLabel: "Batal",
                variant: "danger",
                onConfirm: async () => {
                    try {
                        const res = await fetch(
                            `/api/ga/greeting-settings/quotes/${encodeURIComponent(item.id)}`,
                            { method: "DELETE" }
                        );
                        if (!res.ok) {
                            throw new Error(
                                await getResponseErrorMessage(res, "Gagal menghapus quotes karyawan.")
                            );
                        }
                        setSelection((prev) => {
                            if (!prev.byId[item.id]) return prev;
                            const nextById = { ...prev.byId };
                            delete nextById[item.id];
                            return {
                                order: prev.order.filter((id) => id !== item.id),
                                byId: nextById,
                            };
                        });
                        toast("Quotes karyawan dihapus.", "success");
                        await fetchQuotes();
                    } catch (err) {
                        const message =
                            err instanceof Error ? err.message : "Gagal menghapus quotes karyawan.";
                        toast(message, "error");
                        reportClientError("GreetingQuotesTab", "Gagal menghapus quotes", err);
                    }
                },
            });
        },
        [confirm, fetchQuotes, toast]
    );

    const counts = data?.counts ?? {
        ALL: 0,
        PENDING: 0,
        APPROVED: 0,
        REJECTED: 0,
        ACTIVE: 0,
        SCHEDULED: 0,
        EXPIRED: 0,
    };
    const pagination = data?.pagination ?? { page: 1, limit: 15, total: 0, totalPages: 1 };
    const upcomingPreview = data?.upcomingPreview ?? [];

    const filterTabs: { value: QuotesTabFilter; label: string; count: number }[] = [
        { value: "ALL", label: "Semua", count: counts.ALL },
        { value: "PENDING", label: "Menunggu", count: counts.PENDING },
        { value: "ACTIVE", label: "Sedang Tayang", count: counts.ACTIVE },
        { value: "SCHEDULED", label: "Terjadwal", count: counts.SCHEDULED },
        { value: "EXPIRED", label: "Selesai Tayang", count: counts.EXPIRED },
        { value: "REJECTED", label: "Tidak Ditampilkan", count: counts.REJECTED },
    ];

    return (
        <div className={`space-y-4 ${selection.order.length > 0 ? "pb-24" : ""}`}>
            <div className="rounded-xl border border-[var(--border)] bg-[color-mix(in_srgb,var(--secondary)_45%,transparent)] px-3.5 py-2.5 text-xs text-[var(--text-secondary)] leading-relaxed">
                Quotes kiriman karyawan yang aktif tayang menjadi{" "}
                <strong className="text-[var(--text-primary)]">prioritas tertinggi</strong> di beranda
                (di atas Aturan Sapaan dan Sapaan Bawaan). Anda dapat mengatur jam tampil (preset atau
                jam custom), menentukan tampil sampai kapan, atau mencentang beberapa quotes untuk{" "}
                <strong className="text-[var(--text-primary)]">Estafet Berurutan (Rolling)</strong>.
                Perubahan berlaku maksimal 60 detik.
            </div>

            {/* ── Strip Interaktif: Jadwal Tayang 7 Hari Ke Depan ─────── */}
            {upcomingPreview.length > 0 && (
                <GreetingUpcomingStrip
                    preview={upcomingPreview}
                    todayWib={todayWib}
                    onSelectQuote={(item) => openEditSheet(item, "edit")}
                />
            )}

            {/* ── Filter Bar ──────────────────────────────────────────── */}
            <div className="space-y-2.5">
                <div className="flex flex-wrap gap-1.5">
                    {filterTabs.map((tab) => {
                        const active = activeFilter === tab.value;
                        return (
                            <button
                                key={tab.value}
                                type="button"
                                onClick={() => {
                                    setActiveFilter(tab.value);
                                    setPage(1);
                                }}
                                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                                    active
                                        ? "border-[var(--primary)] bg-[color-mix(in_srgb,var(--primary)_12%,transparent)] text-[var(--primary)]"
                                        : "border-[var(--border)] bg-[var(--card)] text-[var(--text-secondary)] hover:bg-[var(--secondary)]"
                                }`}
                            >
                                <span>{tab.label}</span>
                                <span className="rounded-full bg-[var(--secondary)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--text-primary)] tabular-nums">
                                    {tab.count}
                                </span>
                            </button>
                        );
                    })}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-[1fr_200px] gap-2.5">
                    <div className="relative">
                        <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
                        <input
                            type="text"
                            value={search}
                            onChange={(e) => {
                                setSearch(e.target.value);
                                setPage(1);
                            }}
                            placeholder="Cari quotes, nama pengirim, NIP, atau departemen..."
                            className="form-input pl-8 pr-8 text-xs"
                        />
                        {search && (
                            <button
                                type="button"
                                aria-label="Bersihkan pencarian"
                                onClick={() => {
                                    setSearch("");
                                    setPage(1);
                                }}
                                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                            >
                                <X className="h-3.5 w-3.5" />
                            </button>
                        )}
                    </div>

                    <select
                        aria-label="Filter slot waktu"
                        value={slotFilter}
                        onChange={(e) => {
                            setSlotFilter(
                                e.target.value as "ALL_SLOTS" | "CUSTOM" | GreetingQuoteSlotValue
                            );
                            setPage(1);
                        }}
                        className="form-select text-xs"
                    >
                        <option value="ALL_SLOTS">Semua Slot Waktu</option>
                        {GREETING_QUOTE_SLOTS.map((slot) => (
                            <option key={slot.value} value={slot.value}>
                                {slot.label}
                            </option>
                        ))}
                        <option value="CUSTOM">Jam Custom</option>
                    </select>
                </div>

                {/* Baris bantu seleksi massal */}
                {items.length > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <label className="inline-flex items-center gap-2 cursor-pointer select-none text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
                            <input
                                type="checkbox"
                                checked={allPageSelected}
                                onChange={toggleSelectPage}
                                className="h-4 w-4 rounded border-[var(--border)] accent-[var(--primary)]"
                            />
                            <span className="font-medium">
                                Pilih semua di halaman ini ({items.length})
                            </span>
                        </label>
                        {selection.order.length > 0 && (
                            <span className="text-[11px] font-semibold text-[var(--primary)]">
                                {selection.order.length} quotes dipilih untuk aksi massal
                            </span>
                        )}
                    </div>
                )}
            </div>

            {/* ── List Content ────────────────────────────────────────── */}
            {loading && !data ? (
                <StateCard variant="loading" title="Memuat quotes karyawan..." />
            ) : loadError ? (
                <StateCard
                    variant="error"
                    title="Gagal memuat quotes karyawan"
                    description={loadError}
                    action={
                        <button
                            type="button"
                            onClick={() => void fetchQuotes()}
                            className="btn btn-secondary btn-sm"
                        >
                            Coba Lagi
                        </button>
                    }
                />
            ) : items.length === 0 ? (
                <EmptyState
                    icon={Quote}
                    title="Belum ada quotes karyawan yang sesuai filter"
                    description="Quotes baru akan muncul otomatis saat karyawan menuliskannya setelah mengisi bintang Stressmeter."
                />
            ) : (
                <div className="space-y-3">
                    {loading && (
                        <div className="flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            Memperbarui daftar...
                        </div>
                    )}

                    {items.map((item) => {
                        const scheduleMeta = GREETING_QUOTE_SCHEDULE_META[item.scheduleState];
                        const isBusy = busyId === item.id;
                        const isSelected = selectedSet.has(item.id);
                        const timeLabel = formatGreetingQuoteTimeLabel(item);
                        const dateRangeLabel = formatQuoteDateRangeLabel(
                            item.displayStartDate,
                            item.displayEndDate
                        );

                        return (
                            <article
                                key={item.id}
                                className={`card p-4 space-y-3 transition-colors ${
                                    isSelected
                                        ? "border-[var(--primary)] bg-[color-mix(in_srgb,var(--primary)_4%,var(--card))]"
                                        : ""
                                }`}
                            >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                        <input
                                            type="checkbox"
                                            checked={isSelected}
                                            onChange={() => toggleSelectItem(item)}
                                            aria-label={`Pilih quotes dari ${item.submitterName}`}
                                            className="h-4 w-4 rounded border-[var(--border)] accent-[var(--primary)] mr-1 cursor-pointer"
                                        />
                                        <StatusBadge tone={getScheduleTone(item.scheduleState)}>
                                            {scheduleMeta.label}
                                        </StatusBadge>
                                        <StatusBadge tone="info" icon={Clock}>
                                            {timeLabel}
                                        </StatusBadge>
                                        {(item.status === "APPROVED" ||
                                            item.displayStartDate ||
                                            item.displayEndDate) && (
                                            <StatusBadge tone="neutral" icon={CalendarClock}>
                                                {dateRangeLabel}
                                            </StatusBadge>
                                        )}
                                        {typeof item.overlapCount === "number" &&
                                            item.overlapCount > 0 && (
                                                <StatusBadge tone="warning" icon={Layers}>
                                                    Rotasi +{item.overlapCount} quote lain
                                                </StatusBadge>
                                            )}
                                    </div>
                                    <span
                                        className="inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)]"
                                        title="Tanggal dikirim karyawan"
                                    >
                                        <CalendarDays className="h-3 w-3" />
                                        Dikirim {formatShortWibDate(item.shiftDate)}
                                    </span>
                                </div>

                                <div className="border-l-2 border-[var(--primary)] pl-3 space-y-0.5">
                                    <p className="text-xs font-semibold italic text-[var(--text-primary)]">
                                        {item.greeting || (
                                            <span className="not-italic font-medium text-[var(--text-muted)]">
                                                Judul otomatis sesuai jam WIB ({timeLabel})
                                            </span>
                                        )}
                                    </p>
                                    <p className="text-sm text-[var(--text-primary)] whitespace-pre-wrap leading-relaxed">
                                        “{item.quote}”
                                    </p>
                                    {item.authorName ? (
                                        <p className="text-[11px] font-medium text-[var(--text-muted)]">
                                            — {item.authorName}
                                        </p>
                                    ) : (
                                        <p className="text-[11px] italic text-[var(--text-muted)]">
                                            Tanpa nama tampil di beranda
                                        </p>
                                    )}
                                </div>

                                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border)]/60">
                                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[var(--text-secondary)]">
                                        <span className="inline-flex items-center gap-1 font-semibold text-[var(--text-primary)]">
                                            <UserRound className="h-3 w-3 text-[var(--text-muted)]" />
                                            {item.submitterName}
                                        </span>
                                        <span className="font-mono text-[10px] text-[var(--text-muted)]">
                                            {item.employeeId}
                                        </span>
                                        <span className="text-[var(--text-muted)]">·</span>
                                        <span>{item.departmentName}</span>
                                    </div>

                                    <div className="flex flex-wrap items-center gap-1.5">
                                        {item.scheduleState === "EXPIRED" ? (
                                            <button
                                                type="button"
                                                disabled={isBusy}
                                                onClick={() => openEditSheet(item, "reschedule")}
                                                className="btn btn-primary btn-sm"
                                            >
                                                <RefreshCw className="h-3.5 w-3.5" />
                                                Jadwalkan Ulang
                                            </button>
                                        ) : item.status !== "APPROVED" ? (
                                            <button
                                                type="button"
                                                disabled={isBusy}
                                                onClick={() => openEditSheet(item, "approve")}
                                                className="btn btn-primary btn-sm"
                                            >
                                                <Check className="h-3.5 w-3.5" />
                                                Tampilkan & Jadwalkan
                                            </button>
                                        ) : null}

                                        {item.status !== "REJECTED" && (
                                            <button
                                                type="button"
                                                disabled={isBusy}
                                                onClick={() => requestQuickHide(item)}
                                                className="btn btn-secondary btn-sm"
                                            >
                                                {isBusy ? (
                                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                                ) : (
                                                    <EyeOff className="h-3.5 w-3.5" />
                                                )}
                                                {item.status === "APPROVED"
                                                    ? "Sembunyikan"
                                                    : "Tidak Tampilkan"}
                                            </button>
                                        )}

                                        <button
                                            type="button"
                                            onClick={() => openEditSheet(item, "edit")}
                                            className="btn btn-secondary btn-sm"
                                        >
                                            <Pencil className="h-3.5 w-3.5" />
                                            {item.status === "APPROVED" ? "Olah & Jadwal" : "Olah"}
                                        </button>

                                        <button
                                            type="button"
                                            onClick={() => requestDelete(item)}
                                            className="btn btn-sm border border-[var(--destructive-border)] bg-[var(--destructive-bg)]/50 text-[var(--destructive-text)] hover:bg-[var(--destructive-bg)]"
                                        >
                                            <Trash2 className="h-3.5 w-3.5" />
                                            Hapus
                                        </button>
                                    </div>
                                </div>
                            </article>
                        );
                    })}

                    {pagination.totalPages > 1 && (
                        <div className="flex items-center justify-between gap-2 pt-2 text-xs text-[var(--text-secondary)]">
                            <span>
                                Halaman {pagination.page} dari {pagination.totalPages} ({pagination.total} quotes)
                            </span>
                            <div className="flex items-center gap-1.5">
                                <button
                                    type="button"
                                    disabled={pagination.page <= 1}
                                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                                    className="btn btn-sm border border-[var(--border)] text-[var(--text-secondary)] disabled:opacity-40"
                                >
                                    <ChevronLeft className="h-3.5 w-3.5" />
                                    Sebelumnya
                                </button>
                                <button
                                    type="button"
                                    disabled={pagination.page >= pagination.totalPages}
                                    onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
                                    className="btn btn-sm border border-[var(--border)] text-[var(--text-secondary)] disabled:opacity-40"
                                >
                                    Berikutnya
                                    <ChevronRight className="h-3.5 w-3.5" />
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            )}

            {/* ── Floating BulkActionBar (Rolling / Serentak / Sembunyikan / Hapus) ── */}
            <BulkActionBar
                selectedCount={selection.order.length}
                totalCount={items.length}
                allSelected={allPageSelected}
                onSelectAll={toggleSelectPage}
                onClearSelection={clearSelection}
                itemLabel="quotes"
                subtitle="Atur estafet tanggal berurutan atau terapkan jadwal serentak"
            >
                <button
                    type="button"
                    disabled={bulkActionBusy}
                    onClick={() => setBulkSheetOpen(true)}
                    className="btn btn-primary btn-sm"
                >
                    <Shuffle className="h-3.5 w-3.5" />
                    Atur Jadwal Massal
                </button>
                <button
                    type="button"
                    disabled={bulkActionBusy}
                    onClick={requestBulkHide}
                    className="btn btn-secondary btn-sm"
                >
                    <EyeOff className="h-3.5 w-3.5" />
                    Sembunyikan
                </button>
                <button
                    type="button"
                    disabled={bulkActionBusy}
                    onClick={requestBulkDelete}
                    className="btn btn-sm border border-[var(--destructive-border)] bg-[var(--destructive-bg)]/50 text-[var(--destructive-text)] hover:bg-[var(--destructive-bg)]"
                >
                    <Trash2 className="h-3.5 w-3.5" />
                    Hapus
                </button>
            </BulkActionBar>

            {/* ── Sheet Kurasi & Penjadwalan Satuan ───────────────────── */}
            <ResponsiveSheet
                isOpen={Boolean(activeItem)}
                onClose={closeEditSheet}
                title="Olah & Jadwalkan Quotes Karyawan"
                description={
                    activeItem
                        ? `Dikirim oleh ${activeItem.submitterName} (${activeItem.employeeId}) · ${activeItem.departmentName}`
                        : undefined
                }
                size="lg"
                closeOnBackdrop={false}
                disableClose={savingEdit}
                closeLabel="Tutup kurasi"
                footer={
                    <div className="flex items-center justify-end gap-2">
                        <button
                            type="button"
                            onClick={closeEditSheet}
                            disabled={savingEdit}
                            className="btn btn-secondary min-h-[42px] px-4"
                        >
                            Batal
                        </button>
                        <button
                            type="submit"
                            form="greeting-quote-curate-form"
                            disabled={savingEdit || !draftQuote.trim()}
                            className="btn btn-primary min-h-[42px] px-4 inline-flex items-center gap-1.5 disabled:opacity-50"
                        >
                            {savingEdit ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                                <Save className="h-4 w-4" />
                            )}
                            Simpan Jadwal & Kurasi
                        </button>
                    </div>
                }
            >
                <form id="greeting-quote-curate-form" onSubmit={handleSaveEdit} className="space-y-4">
                    {/* Pratinjau mini tampilan beranda */}
                    <div className="rounded-xl border border-[var(--border)] bg-[color-mix(in_srgb,var(--secondary)_40%,transparent)] p-3.5">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-2">
                            Pratinjau di Beranda Karyawan
                        </p>
                        <figure className="border-l-2 border-[var(--primary)] pl-3 py-0.5">
                            <blockquote className="text-[13px] font-semibold italic leading-snug text-[var(--text-primary)]">
                                {getPreviewHeadline(draftSchedule, draftGreeting)}
                            </blockquote>
                            <figcaption className="text-[11px] text-[var(--text-secondary)] mt-0.5 leading-relaxed">
                                {draftQuote.trim() || "Teks quotes akan tampil di sini."}
                            </figcaption>
                            {draftAuthorName.trim() && (
                                <p className="text-[11px] font-medium text-[var(--text-muted)] mt-1">
                                    — {draftAuthorName.trim()}
                                </p>
                            )}
                        </figure>
                    </div>

                    <div className="form-group !mb-0">
                        <label className="form-label" htmlFor="curate-quote-text">
                            Teks quotes
                        </label>
                        <textarea
                            id="curate-quote-text"
                            rows={3}
                            maxLength={MAX_GREETING_QUOTE_LENGTH}
                            value={draftQuote}
                            onChange={(e) => setDraftQuote(e.target.value)}
                            className="form-input resize-y"
                        />
                        <p className="mt-1 text-right text-[10px] text-[var(--text-muted)]">
                            {draftQuote.length}/{MAX_GREETING_QUOTE_LENGTH}
                        </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="form-group !mb-0">
                            <label className="form-label" htmlFor="curate-quote-greeting">
                                Judul sapaan (opsional)
                            </label>
                            <input
                                id="curate-quote-greeting"
                                type="text"
                                maxLength={MAX_GREETING_LENGTH}
                                value={draftGreeting}
                                onChange={(e) => setDraftGreeting(e.target.value)}
                                placeholder="Otomatis: Selamat Pagi/Siang/Sore/Malam!"
                                className="form-input"
                            />
                        </div>

                        <div className="form-group !mb-0">
                            <label className="form-label" htmlFor="curate-quote-author">
                                Nama tampil di beranda (opsional)
                            </label>
                            <input
                                id="curate-quote-author"
                                type="text"
                                maxLength={MAX_GREETING_AUTHOR_LENGTH}
                                value={draftAuthorName}
                                onChange={(e) => setDraftAuthorName(e.target.value)}
                                placeholder="Kosongkan bila tanpa atribusi nama"
                                className="form-input"
                            />
                        </div>
                    </div>

                    <div className="form-group !mb-0">
                        <label className="form-label" htmlFor="curate-quote-status">
                            Status kurasi
                        </label>
                        <select
                            id="curate-quote-status"
                            value={draftStatus}
                            onChange={(e) =>
                                setDraftStatus(e.target.value as GreetingQuoteStatusValue)
                            }
                            className="form-select"
                        >
                            {GREETING_QUOTE_STATUSES.map((status) => (
                                <option key={status.value} value={status.value}>
                                    {status.label}
                                </option>
                            ))}
                        </select>
                    </div>

                    <div className="border-t border-[var(--border)] pt-4">
                        <QuoteScheduleFields
                            draft={draftSchedule}
                            todayWib={todayWib}
                            onChange={(patch) =>
                                setDraftSchedule((prev) => ({ ...prev, ...patch }))
                            }
                            idPrefix="curate-quote"
                        />
                    </div>
                </form>
            </ResponsiveSheet>

            {/* ── Sheet Penjadwalan Massal (Estafet Rolling / Serentak) ─ */}
            <GreetingQuotesBulkSheet
                isOpen={bulkSheetOpen}
                selectedQuotes={selectedQuotes}
                todayWib={todayWib}
                onClose={() => setBulkSheetOpen(false)}
                onSuccess={async () => {
                    clearSelection();
                    await fetchQuotes();
                }}
            />
        </div>
    );
}
