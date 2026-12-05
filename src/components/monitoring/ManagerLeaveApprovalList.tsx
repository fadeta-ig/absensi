"use client";

import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
    CalendarDays,
    Check,
    CheckCircle,
    CheckSquare,
    Clock,
    Eye,
    Info,
    Layers,
    Loader2,
    Paperclip,
    RefreshCw,
    RotateCcw,
    Search,
    Square,
    X,
    XCircle,
} from "lucide-react";
import { useToast } from "@/components/Toast";
import { useConfirm } from "@/components/ConfirmModal";
import StatusBadge, { type StatusTone } from "@/components/ui/StatusBadge";
import { StepperTimeline } from "@/components/ui/StepperTimeline";
import { NoticeBox } from "@/components/ui/NoticeBox";
import ResponsiveSheet from "@/components/ui/ResponsiveSheet";
import StateCard from "@/components/ui/StateCard";
import EmptyState from "@/components/ui/EmptyState";
import ListSkeleton from "@/components/ui/ListSkeleton";
import FeedbackMessage from "@/components/ui/FeedbackMessage";
import DataTablePagination from "@/components/ui/DataTablePagination";
import { formatDisplayDate, formatIndonesianDate } from "@/lib/utils";
import { stripGelar } from "@/lib/utils/formatters";
import {
    getFriendlyClientErrorMessage,
    getResponseErrorMessage,
    reportClientError,
} from "@/lib/clientErrors";
import {
    LEAVE_TYPES,
    LEAVE_TYPE_SHORT_LABELS,
    buildLeaveStepperSteps,
    getLeaveApprovalStatusLabel,
    getLeaveHrAcknowledgeLabel,
    getLeaveTypeLabel,
} from "@/lib/constants/leaveLabels";
import type { EmployeeLeaveBalance } from "@/lib/services/leaveBalanceService";

export interface ManagerLeaveItem {
    id: string;
    employeeId: string;
    type: string;
    startDate: string;
    endDate: string;
    workingDays?: number | null;
    reason: string;
    status: string;
    canDecide?: boolean;
    attachment?: string | null;
    attachmentUrl?: string | null;
    createdAt: string;
    assignedManagerId?: string | null;
    decidedByNameSnapshot?: string | null;
    decidedAt?: string | null;
    decisionNote?: string | null;
    hrAcknowledgedAt?: string | null;
    hrAcknowledgedByName?: string | null;
    employee?: {
        id?: string;
        name: string;
        totalLeave: number;
        usedLeave: number;
        department?: string;
        position?: string;
        departmentRel?: { name: string } | null;
        positionRel?: { name: string } | null;
    };
    leaveBalance?: EmployeeLeaveBalance;
}

type StatusTab = "pending" | "approved" | "rejected" | "all";

interface ManagerLeaveApprovalListProps {
    /**
     * `queue`: tampilan antrean seluruh bawahan langsung di `/employee/monitoring/cuti`.
     * `employee`: tampilan tertanam khusus 1 bawahan di tab Cuti `/employee/monitoring/[id]`.
     */
    mode: "queue" | "employee";
    targetEmployeeId?: string;
    targetEmployeeName?: string;
    onPendingCountChange?: (pendingCount: number) => void;
    onDecisionSuccess?: () => void;
}

function calculateCalendarDays(start: string, end: string): number {
    if (!start || !end) return 0;
    const s = new Date(`${start.slice(0, 10)}T00:00:00Z`).getTime();
    const e = new Date(`${end.slice(0, 10)}T00:00:00Z`).getTime();
    if (Number.isNaN(s) || Number.isNaN(e) || e < s) return 0;
    return Math.round((e - s) / (1000 * 60 * 60 * 24)) + 1;
}

function isActionableForManager(item: Pick<ManagerLeaveItem, "status" | "assignedManagerId" | "canDecide">): boolean {
    if (typeof item.canDecide === "boolean") return item.canDecide;
    return item.status === "pending" && Boolean(item.assignedManagerId);
}

function getEffectiveDays(item: Pick<ManagerLeaveItem, "startDate" | "endDate" | "workingDays">): number {
    if (typeof item.workingDays === "number" && item.workingDays >= 0) {
        return item.workingDays;
    }
    return calculateCalendarDays(item.startDate, item.endDate);
}

function formatPeriod(start: string, end: string): string {
    return start.slice(0, 10) === end.slice(0, 10)
        ? formatIndonesianDate(start)
        : `${formatIndonesianDate(start)} s.d. ${formatIndonesianDate(end)}`;
}

function getStatusVisual(item: ManagerLeaveItem): {
    label: string;
    tone: StatusTone;
    icon: typeof Clock;
} {
    const label = getLeaveApprovalStatusLabel(item);
    if (item.status === "approved") {
        return { label, tone: "success", icon: CheckCircle };
    }
    if (item.status === "rejected") {
        return { label, tone: "danger", icon: XCircle };
    }
    return { label, tone: "warning", icon: Clock };
}

function openAttachmentWindow(leave: ManagerLeaveItem) {
    if (leave.attachmentUrl) {
        window.open(leave.attachmentUrl, "_blank", "noopener,noreferrer");
        return;
    }
    if (leave.attachment) {
        const win = window.open();
        if (win) {
            win.document.write(
                `<iframe src="${leave.attachment}" frameborder="0" style="border:0; top:0px; left:0px; bottom:0px; right:0px; width:100%; height:100%;" allowfullscreen></iframe>`
            );
        }
    }
}

export function ManagerLeaveApprovalList({
    mode,
    targetEmployeeId,
    targetEmployeeName,
    onPendingCountChange,
    onDecisionSuccess,
}: ManagerLeaveApprovalListProps) {
    const isEmployeeMode = mode === "employee";
    const router = useRouter();
    const toast = useToast();
    const confirm = useConfirm();
    const toastRef = useRef(toast);
    toastRef.current = toast;
    const onPendingCountChangeRef = useRef(onPendingCountChange);
    onPendingCountChangeRef.current = onPendingCountChange;
    const onDecisionSuccessRef = useRef(onDecisionSuccess);
    onDecisionSuccessRef.current = onDecisionSuccess;

    const [leaves, setLeaves] = useState<ManagerLeaveItem[]>([]);
    const [hasAccess, setHasAccess] = useState<boolean | null>(null);
    const [initialLoading, setInitialLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [loadError, setLoadError] = useState("");

    const [statusTab, setStatusTab] = useState<StatusTab>("pending");
    const [typeFilter, setTypeFilter] = useState("all");
    const [search, setSearch] = useState("");
    const deferredSearch = useDeferredValue(search);

    const [currentPage, setCurrentPage] = useState(1);
    const [pageSize, setPageSize] = useState(isEmployeeMode ? 5 : 8);

    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
    const [actingId, setActingId] = useState<string | null>(null);
    const [bulkProcessing, setBulkProcessing] = useState(false);

    // Sheet Detail, Persetujuan Parsial, dan Catatan Keputusan
    const [activeLeave, setActiveLeave] = useState<ManagerLeaveItem | null>(null);
    const [sheetFocusReject, setSheetFocusReject] = useState(false);
    const [editStartDate, setEditStartDate] = useState("");
    const [editEndDate, setEditEndDate] = useState("");
    const [decisionNote, setDecisionNote] = useState("");
    const [submittingSheet, setSubmittingSheet] = useState(false);

    const initializedTabRef = useRef(false);
    const abortRef = useRef<AbortController | null>(null);
    const noteInputRef = useRef<HTMLTextAreaElement | null>(null);

    const loadApprovals = useCallback(
        async (options?: { silent?: boolean; showToast?: boolean }) => {
            abortRef.current?.abort();
            const controller = new AbortController();
            abortRef.current = controller;

            if (options?.silent) {
                setRefreshing(true);
            } else {
                setInitialLoading(true);
            }
            setLoadError("");

            try {
                const url =
                    isEmployeeMode && targetEmployeeId
                        ? `/api/employee/leave-approvals?employeeId=${encodeURIComponent(targetEmployeeId)}`
                        : "/api/employee/leave-approvals";
                const res = await fetch(url, {
                    signal: controller.signal,
                    cache: "no-store",
                });
                if (!res.ok) {
                    throw new Error(await getResponseErrorMessage(res, "Gagal memuat daftar persetujuan cuti."));
                }
                const payload = await res.json();
                if (controller.signal.aborted) return;

                const list = Array.isArray(payload?.leaves) ? (payload.leaves as ManagerLeaveItem[]) : [];
                const access = Boolean(payload?.hasAccess);
                const pendingCount = list.filter((item) => isActionableForManager(item)).length;

                setHasAccess(access);
                setLeaves(list);
                onPendingCountChangeRef.current?.(pendingCount);

                if (!initializedTabRef.current) {
                    initializedTabRef.current = true;
                    setStatusTab(pendingCount > 0 ? "pending" : "all");
                }

                setSelectedIds((prev) => {
                    if (prev.size === 0) return prev;
                    const validPendingIds = new Set(
                        list.filter((item) => isActionableForManager(item)).map((item) => item.id)
                    );
                    const next = new Set<string>();
                    prev.forEach((id) => {
                        if (validPendingIds.has(id)) next.add(id);
                    });
                    return next;
                });

                if (options?.showToast) {
                    toastRef.current("Daftar persetujuan cuti berhasil diperbarui.", "success");
                }
            } catch (error) {
                if (error instanceof DOMException && error.name === "AbortError") return;
                reportClientError("ManagerLeaveApprovalList", "Gagal memuat persetujuan cuti", error, {
                    mode,
                    targetEmployeeId,
                });
                const message = getFriendlyClientErrorMessage(
                    error,
                    "Daftar persetujuan cuti belum dapat dimuat. Periksa koneksi Anda lalu coba lagi."
                );
                setLoadError(message);
                toastRef.current(message, "error");
            } finally {
                if (abortRef.current === controller) {
                    setInitialLoading(false);
                    setRefreshing(false);
                }
            }
        },
        [isEmployeeMode, mode, targetEmployeeId]
    );

    useEffect(() => {
        initializedTabRef.current = false;
        void loadApprovals();
        return () => abortRef.current?.abort();
    }, [loadApprovals]);

    useEffect(() => {
        if (activeLeave && sheetFocusReject) {
            const timer = window.setTimeout(() => {
                noteInputRef.current?.focus();
            }, 120);
            return () => window.clearTimeout(timer);
        }
        return undefined;
    }, [activeLeave, sheetFocusReject]);

    const notifyAfterDecision = useCallback(() => {
        onDecisionSuccessRef.current?.();
        if (isEmployeeMode) {
            router.refresh();
        }
    }, [isEmployeeMode, router]);

    const counts = useMemo(() => {
        let pending = 0;
        let approved = 0;
        let rejected = 0;
        for (const item of leaves) {
            if (item.status === "approved") approved += 1;
            else if (item.status === "rejected") rejected += 1;
            else pending += 1;
        }
        return { all: leaves.length, pending, approved, rejected };
    }, [leaves]);

    const filtered = useMemo(() => {
        const query = deferredSearch.trim().toLowerCase();
        return leaves.filter((item) => {
            const matchStatus = statusTab === "all" || item.status === statusTab;
            const matchType = typeFilter === "all" || item.type === typeFilter;
            if (isEmployeeMode) {
                return matchStatus && matchType;
            }
            const empName = item.employee?.name?.toLowerCase() ?? "";
            const deptName = (item.employee?.departmentRel?.name ?? item.employee?.department ?? "").toLowerCase();
            const matchSearch =
                !query ||
                empName.includes(query) ||
                item.employeeId.toLowerCase().includes(query) ||
                deptName.includes(query) ||
                item.reason.toLowerCase().includes(query);
            return matchStatus && matchType && matchSearch;
        });
    }, [leaves, statusTab, typeFilter, deferredSearch, isEmployeeMode]);

    const totalPages = Math.ceil(filtered.length / pageSize) || 1;
    const safePage = Math.min(currentPage, totalPages);
    const paginated = useMemo(() => {
        const start = (safePage - 1) * pageSize;
        return filtered.slice(start, start + pageSize);
    }, [filtered, safePage, pageSize]);

    const pendingOnPage = useMemo(
        () => paginated.filter((item) => isActionableForManager(item)),
        [paginated]
    );
    const allPendingOnPageSelected =
        pendingOnPage.length > 0 && pendingOnPage.every((item) => selectedIds.has(item.id));

    const toggleSelectOne = (id: string) => {
        setSelectedIds((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    const toggleSelectPendingOnPage = () => {
        setSelectedIds((prev) => {
            const next = new Set(prev);
            if (allPendingOnPageSelected) {
                pendingOnPage.forEach((item) => next.delete(item.id));
            } else {
                pendingOnPage.forEach((item) => next.add(item.id));
            }
            return next;
        });
    };

    const openDetailSheet = (item: ManagerLeaveItem, focusReject = false) => {
        setActiveLeave(item);
        setSheetFocusReject(focusReject);
        setEditStartDate(item.startDate.slice(0, 10));
        setEditEndDate(item.endDate.slice(0, 10));
        setDecisionNote(item.decisionNote ?? "");
    };

    const closeDetailSheet = () => {
        if (submittingSheet) return;
        setActiveLeave(null);
        setSheetFocusReject(false);
        setDecisionNote("");
    };

    const submitQuickApprove = async (item: ManagerLeaveItem) => {
        if (actingId || bulkProcessing) return;
        setActingId(item.id);
        try {
            const res = await fetch("/api/employee/leave-approvals", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ id: item.id, status: "approved" }),
            });
            if (!res.ok) {
                throw new Error(await getResponseErrorMessage(res, "Pengajuan cuti belum dapat disetujui."));
            }
            await loadApprovals({ silent: true });
            notifyAfterDecision();
            toastRef.current(
                `Pengajuan cuti ${stripGelar(item.employee?.name ?? targetEmployeeName) || item.employeeId} disetujui dan diteruskan ke HR untuk diketahui.`,
                "success"
            );
        } catch (error) {
            reportClientError("ManagerLeaveApprovalList", "Gagal menyetujui cuti anggota tim", error, { leaveId: item.id });
            toastRef.current(
                getFriendlyClientErrorMessage(error, "Pengajuan cuti gagal diproses. Coba beberapa saat lagi."),
                "error"
            );
        } finally {
            setActingId(null);
        }
    };

    const handleQuickApproveClick = (item: ManagerLeaveItem) => {
        const empLabel = stripGelar(item.employee?.name ?? targetEmployeeName) || item.employeeId;
        const typeLabel = getLeaveTypeLabel(item.type, "full");
        const periodLabel = formatPeriod(item.startDate, item.endDate);
        const quotaNote =
            item.type === "annual"
                ? " Kuota cuti tahunan karyawan akan berkurang sesuai hari kerja efektif."
                : " Jenis izin ini tidak mengurangi kuota cuti tahunan.";

        confirm({
            title: "Setujui Pengajuan Cuti?",
            message: `Pengajuan ${typeLabel} dari ${empLabel} (${periodLabel}) akan disetujui.${quotaNote} Setelah itu, HR akan menerima notifikasi untuk mengetahui.`,
            confirmLabel: "Ya, Setujui",
            cancelLabel: "Batal",
            variant: "info",
            onConfirm: () => {
                void submitQuickApprove(item);
            },
        });
    };

    const handleSheetDecision = async (decision: "approved" | "rejected") => {
        if (!activeLeave || submittingSheet) return;
        const trimmedNote = decisionNote.trim();

        if (decision === "approved" && editStartDate && editEndDate && editEndDate < editStartDate) {
            toastRef.current("Tanggal selesai harus sama atau setelah tanggal mulai.", "warning");
            return;
        }

        const empLabel = stripGelar(activeLeave.employee?.name ?? targetEmployeeName) || activeLeave.employeeId;
        const typeLabel = getLeaveTypeLabel(activeLeave.type, "full");
        const periodLabel = formatPeriod(editStartDate || activeLeave.startDate, editEndDate || activeLeave.endDate);

        confirm({
            title: decision === "approved" ? "Setujui Pengajuan Cuti?" : "Tolak Pengajuan Cuti?",
            message:
                decision === "approved"
                    ? `Pengajuan ${typeLabel} dari ${empLabel} (${periodLabel}) akan disetujui dan diteruskan ke HR untuk diketahui.`
                    : `Pengajuan ${typeLabel} dari ${empLabel} (${periodLabel}) akan ditolak.${trimmedNote ? "" : " Catatan alasan masih kosong, namun Anda tetap dapat melanjutkan."}`,
            confirmLabel: decision === "approved" ? "Ya, Setujui" : "Ya, Tolak",
            cancelLabel: "Batal",
            variant: decision === "approved" ? "info" : "danger",
            onConfirm: async () => {
                setSubmittingSheet(true);
                try {
                    const payload: Record<string, unknown> = {
                        id: activeLeave.id,
                        status: decision,
                        decisionNote: trimmedNote || null,
                    };
                    if (decision === "approved" && editStartDate && editEndDate) {
                        const originalStart = activeLeave.startDate.slice(0, 10);
                        const originalEnd = activeLeave.endDate.slice(0, 10);
                        if (editStartDate !== originalStart || editEndDate !== originalEnd) {
                            payload.startDate = editStartDate;
                            payload.endDate = editEndDate;
                        }
                    }

                    const res = await fetch("/api/employee/leave-approvals", {
                        method: "PUT",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify(payload),
                    });
                    if (!res.ok) {
                        throw new Error(await getResponseErrorMessage(res, "Keputusan cuti gagal disimpan."));
                    }

                    setActiveLeave(null);
                    setSheetFocusReject(false);
                    setDecisionNote("");
                    await loadApprovals({ silent: true });
                    notifyAfterDecision();
                    toastRef.current(
                        decision === "approved"
                            ? `Pengajuan cuti ${empLabel} disetujui.`
                            : `Pengajuan cuti ${empLabel} ditolak.`,
                        "success"
                    );
                } catch (error) {
                    reportClientError("ManagerLeaveApprovalList", "Gagal menyimpan keputusan cuti dari sheet", error, {
                        leaveId: activeLeave.id,
                        decision,
                    });
                    toastRef.current(
                        getFriendlyClientErrorMessage(error, "Keputusan cuti gagal disimpan. Periksa koneksi lalu coba lagi."),
                        "error"
                    );
                } finally {
                    setSubmittingSheet(false);
                }
            },
        });
    };

    const handleBulkDecision = (decision: "approved" | "rejected") => {
        const ids = Array.from(selectedIds);
        if (ids.length === 0 || bulkProcessing) return;
        const actionWord = decision === "approved" ? "disetujui" : "ditolak";

        confirm({
            title: decision === "approved" ? "Setujui Pengajuan Terpilih?" : "Tolak Pengajuan Terpilih?",
            message: `Sebanyak ${ids.length} pengajuan cuti anggota tim akan ${actionWord} sekaligus. Setelah diputuskan, HR menerima pemberitahuan untuk mengetahui.`,
            confirmLabel: decision === "approved" ? `Ya, Setujui (${ids.length})` : `Ya, Tolak (${ids.length})`,
            cancelLabel: "Batal",
            variant: decision === "approved" ? "info" : "danger",
            onConfirm: async () => {
                setBulkProcessing(true);
                try {
                    const res = await fetch("/api/employee/leave-approvals", {
                        method: "PUT",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ ids, status: decision }),
                    });
                    if (!res.ok) {
                        throw new Error(await getResponseErrorMessage(res, "Gagal memproses keputusan massal."));
                    }
                    const outcome = await res.json();
                    const succeededIds: string[] = Array.isArray(outcome?.succeededIds) ? outcome.succeededIds : [];
                    const failedList: Array<{ id: string; error: string }> = Array.isArray(outcome?.failed)
                        ? outcome.failed
                        : [];

                    setSelectedIds((prev) => {
                        const next = new Set(prev);
                        succeededIds.forEach((id) => next.delete(id));
                        return next;
                    });
                    await loadApprovals({ silent: true });
                    notifyAfterDecision();

                    if (failedList.length === 0) {
                        toastRef.current(`${succeededIds.length} pengajuan cuti berhasil ${actionWord}.`, "success");
                    } else {
                        const firstError = failedList[0]?.error ? ` (${failedList[0].error})` : "";
                        toastRef.current(
                            `${succeededIds.length} berhasil ${actionWord}, ${failedList.length} gagal diproses${firstError}.`,
                            "error"
                        );
                    }
                } catch (error) {
                    reportClientError("ManagerLeaveApprovalList", "Gagal memproses keputusan cuti massal", error);
                    toastRef.current(
                        getFriendlyClientErrorMessage(error, "Proses keputusan massal belum selesai. Coba lagi."),
                        "error"
                    );
                } finally {
                    setBulkProcessing(false);
                }
            },
        });
    };

    const hasActiveFilters = Boolean((!isEmployeeMode && search.trim()) || typeFilter !== "all");
    const resetFilters = () => {
        setSearch("");
        setTypeFilter("all");
        setCurrentPage(1);
    };

    if (!isEmployeeMode && !initialLoading && hasAccess === false) {
        return (
            <StateCard
                variant="error"
                title="Halaman khusus atasan langsung"
                description="Menu persetujuan cuti tim hanya tersedia untuk karyawan yang terdaftar sebagai atasan langsung. Hubungi HR jika struktur tim Anda belum diperbarui."
                action={
                    <Link href="/employee/leave" className="btn btn-primary btn-sm">
                        Buka Cuti Saya
                    </Link>
                }
            />
        );
    }

    return (
        <div className="space-y-4">
            <NoticeBox kind="info">
                {isEmployeeMode
                    ? "Sebagai atasan langsung, Anda dapat menyetujui, menolak, atau mengubah tanggal realisasi pengajuan cuti karyawan ini. Setelah diputuskan, HR menerima notifikasi untuk mengetahui."
                    : "Keputusan Anda menentukan disetujui atau ditolaknya pengajuan cuti anggota tim. Setelah diputuskan, HR menerima notifikasi untuk mengetahui dan mengarsipkannya."}
            </NoticeBox>

            {loadError && (
                <FeedbackMessage variant="error" title="Gagal memuat persetujuan cuti">
                    <div className="flex items-center justify-between gap-2">
                        <span>{loadError}</span>
                        <button
                            type="button"
                            onClick={() => void loadApprovals()}
                            className="font-semibold underline shrink-0"
                        >
                            Coba lagi
                        </button>
                    </div>
                </FeedbackMessage>
            )}

            {/* Ringkasan Cepat (hanya pada tampilan antrean penuh) */}
            {!isEmployeeMode && (
                <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
                    <button
                        type="button"
                        onClick={() => {
                            setStatusTab("pending");
                            setCurrentPage(1);
                        }}
                        className={`emp-surface p-3.5 text-center transition-all ${
                            statusTab === "pending" ? "ring-2 ring-[var(--warning)]" : "hover:border-[var(--primary)]/40"
                        }`}
                    >
                        <p className="text-xl font-extrabold text-[var(--warning)] tabular-nums">
                            {initialLoading ? "..." : counts.pending}
                        </p>
                        <p className="text-[11px] font-semibold text-[var(--text-muted)] mt-0.5">Menunggu Anda</p>
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            setStatusTab("approved");
                            setCurrentPage(1);
                        }}
                        className={`emp-surface p-3.5 text-center transition-all ${
                            statusTab === "approved" ? "ring-2 ring-[var(--success)]" : "hover:border-[var(--primary)]/40"
                        }`}
                    >
                        <p className="text-xl font-extrabold text-[var(--success)] tabular-nums">
                            {initialLoading ? "..." : counts.approved}
                        </p>
                        <p className="text-[11px] font-semibold text-[var(--text-muted)] mt-0.5">Disetujui</p>
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            setStatusTab("rejected");
                            setCurrentPage(1);
                        }}
                        className={`emp-surface p-3.5 text-center transition-all ${
                            statusTab === "rejected" ? "ring-2 ring-[var(--destructive-text)]" : "hover:border-[var(--primary)]/40"
                        }`}
                    >
                        <p className="text-xl font-extrabold text-[var(--destructive-text)] tabular-nums">
                            {initialLoading ? "..." : counts.rejected}
                        </p>
                        <p className="text-[11px] font-semibold text-[var(--text-muted)] mt-0.5">Ditolak</p>
                    </button>
                </div>
            )}

            {/* Filter & Pencarian */}
            <div className={isEmployeeMode ? "card p-4 space-y-3" : "emp-surface p-4 space-y-3"}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="inline-flex flex-wrap rounded-xl border border-[var(--border)] bg-[var(--secondary)]/50 p-1 text-xs">
                        {(
                            [
                                ["pending", `Menunggu (${counts.pending})`],
                                ["approved", `Disetujui (${counts.approved})`],
                                ["rejected", `Ditolak (${counts.rejected})`],
                                ["all", `Semua (${counts.all})`],
                            ] as Array<[StatusTab, string]>
                        ).map(([key, label]) => (
                            <button
                                key={key}
                                type="button"
                                onClick={() => {
                                    setStatusTab(key);
                                    setCurrentPage(1);
                                }}
                                className={`px-2.5 py-1.5 rounded-lg font-semibold transition-colors ${
                                    statusTab === key
                                        ? "bg-[var(--card)] text-[var(--primary)] shadow-sm"
                                        : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                                }`}
                            >
                                {label}
                            </button>
                        ))}
                    </div>

                    <div className="flex items-center gap-2">
                        {pendingOnPage.length > 0 && (
                            <button
                                type="button"
                                onClick={toggleSelectPendingOnPage}
                                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--primary)] transition-colors min-h-[36px] px-2"
                            >
                                {allPendingOnPageSelected ? (
                                    <CheckSquare className="w-4 h-4 text-[var(--primary)]" />
                                ) : (
                                    <Square className="w-4 h-4" />
                                )}
                                <span>{allPendingOnPageSelected ? "Batalkan pilih" : "Pilih menunggu"}</span>
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={() => void loadApprovals({ silent: true, showToast: true })}
                            disabled={refreshing}
                            className="btn btn-secondary btn-sm min-h-[36px] inline-flex items-center gap-1.5"
                            aria-label="Muat ulang daftar persetujuan cuti"
                        >
                            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} />
                            <span className="hidden sm:inline">Muat Ulang</span>
                        </button>
                    </div>
                </div>

                {!isEmployeeMode && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <div className="relative sm:col-span-2">
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-muted)]" />
                            <input
                                type="text"
                                className="form-input pl-10 w-full"
                                placeholder="Cari nama anggota tim, NIP, atau alasan..."
                                value={search}
                                onChange={(e) => {
                                    setSearch(e.target.value);
                                    setCurrentPage(1);
                                }}
                            />
                        </div>
                        <select
                            className="form-select w-full"
                            aria-label="Filter jenis cuti"
                            value={typeFilter}
                            onChange={(e) => {
                                setTypeFilter(e.target.value);
                                setCurrentPage(1);
                            }}
                        >
                            <option value="all">Semua Jenis Cuti</option>
                            {LEAVE_TYPES.map((t) => (
                                <option key={t} value={t}>
                                    {LEAVE_TYPE_SHORT_LABELS[t]}
                                </option>
                            ))}
                        </select>
                    </div>
                )}

                {hasActiveFilters && (
                    <div className="flex justify-end pt-1 border-t border-[var(--border)]">
                        <button
                            type="button"
                            onClick={resetFilters}
                            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--primary)] transition-colors"
                        >
                            <RotateCcw className="w-3.5 h-3.5" />
                            Reset Filter
                        </button>
                    </div>
                )}
            </div>

            {/* Bilah Aksi Massal */}
            {selectedIds.size > 0 && (
                <div className="emp-surface p-3.5 border-[var(--primary)]/40 bg-[color-mix(in_srgb,var(--primary)_6%,var(--card))] flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs font-semibold text-[var(--text-primary)]">
                        {selectedIds.size} pengajuan menunggu dipilih
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        <button
                            type="button"
                            onClick={() => handleBulkDecision("approved")}
                            disabled={bulkProcessing}
                            className="btn btn-success btn-sm min-h-[40px] inline-flex items-center gap-1.5"
                        >
                            {bulkProcessing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                            Setujui ({selectedIds.size})
                        </button>
                        <button
                            type="button"
                            onClick={() => handleBulkDecision("rejected")}
                            disabled={bulkProcessing}
                            className="btn btn-danger btn-sm min-h-[40px] inline-flex items-center gap-1.5"
                        >
                            {bulkProcessing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <X className="w-3.5 h-3.5" />}
                            Tolak ({selectedIds.size})
                        </button>
                        <button
                            type="button"
                            onClick={() => setSelectedIds(new Set())}
                            disabled={bulkProcessing}
                            className="btn btn-secondary btn-sm min-h-[40px]"
                        >
                            Batal
                        </button>
                    </div>
                </div>
            )}

            {/* Daftar Pengajuan */}
            {initialLoading ? (
                <ListSkeleton label="Memuat pengajuan cuti" />
            ) : filtered.length === 0 ? (
                <EmptyState
                    icon={CalendarDays}
                    title={
                        statusTab === "pending"
                            ? "Tidak ada pengajuan menunggu"
                            : "Belum ada pengajuan yang cocok"
                    }
                    description={
                        statusTab === "pending"
                            ? isEmployeeMode
                                ? "Karyawan ini tidak memiliki pengajuan cuti yang menunggu persetujuan Anda."
                                : "Semua pengajuan cuti anggota tim Anda sudah diputuskan."
                            : "Ubah filter status atau kata kunci pencarian untuk melihat data lainnya."
                    }
                    action={
                        statusTab === "pending" && counts.all > 0 ? (
                            <button
                                type="button"
                                onClick={() => setStatusTab("all")}
                                className="btn btn-secondary btn-sm"
                            >
                                Lihat Semua Riwayat ({counts.all})
                            </button>
                        ) : undefined
                    }
                />
            ) : (
                <div className="space-y-3">
                    {paginated.map((item) => {
                        const visual = getStatusVisual(item);
                        const StatusIcon = visual.icon;
                        const isPending = item.status === "pending";
                        const canDecide = isActionableForManager(item);
                        const isSelected = selectedIds.has(item.id);
                        const isBusy = actingId === item.id;
                        const effectiveDays = getEffectiveDays(item);
                        const empName = stripGelar(item.employee?.name ?? targetEmployeeName) || item.employeeId;
                        const empDept = item.employee?.departmentRel?.name ?? item.employee?.department ?? "";
                        const empPos = item.employee?.positionRel?.name ?? item.employee?.position ?? "";

                        const totalQuota = item.leaveBalance?.totalLeave ?? item.employee?.totalLeave ?? null;
                        const remainingQuota = item.leaveBalance
                            ? item.leaveBalance.remainingLeave
                            : item.employee
                                ? Math.max(0, item.employee.totalLeave - item.employee.usedLeave)
                                : null;
                        const pendingAnnual = item.leaveBalance?.pendingAnnualDays ?? 0;
                        const quotaDepleted = item.type === "annual" && remainingQuota !== null && remainingQuota <= 0;

                        return (
                            <div
                                key={item.id}
                                className={`${isEmployeeMode ? "card" : "emp-surface"} p-4 space-y-3 transition-colors ${
                                    isSelected ? "ring-2 ring-[var(--primary)] bg-[color-mix(in_srgb,var(--primary)_4%,var(--card))]" : ""
                                }`}
                            >
                                {/* Header kartu */}
                                <div className="flex items-start justify-between gap-2.5">
                                    <div className="flex items-start gap-2.5 min-w-0">
                                        {canDecide && (
                                            <button
                                                type="button"
                                                onClick={() => toggleSelectOne(item.id)}
                                                aria-label={`Pilih pengajuan ${empName}`}
                                                className="mt-0.5 text-[var(--text-muted)] hover:text-[var(--primary)] p-1 -ml-1 shrink-0"
                                            >
                                                {isSelected ? (
                                                    <CheckSquare className="w-4 h-4 text-[var(--primary)]" />
                                                ) : (
                                                    <Square className="w-4 h-4" />
                                                )}
                                            </button>
                                        )}
                                        {!isEmployeeMode ? (
                                            <>
                                                <div className="w-9 h-9 rounded-full bg-[var(--primary)] text-white flex items-center justify-center text-xs font-bold shrink-0">
                                                    {empName.charAt(0).toUpperCase()}
                                                </div>
                                                <div className="min-w-0">
                                                    <p className="text-sm font-bold text-[var(--text-primary)] truncate leading-snug">
                                                        {empName}
                                                    </p>
                                                    <p className="text-[11px] text-[var(--text-muted)] truncate">
                                                        <span className="font-mono">{item.employeeId}</span>
                                                        {empPos ? ` · ${empPos}` : ""}
                                                        {empDept ? ` · ${empDept}` : ""}
                                                    </p>
                                                </div>
                                            </>
                                        ) : (
                                            <div className="flex flex-wrap items-center gap-2">
                                                <StatusBadge tone="info">{getLeaveTypeLabel(item.type, "full")}</StatusBadge>
                                                <span className="px-2 py-0.5 rounded-full bg-[var(--secondary)] text-[var(--text-primary)] font-semibold text-[11px]">
                                                    {effectiveDays} hari kerja
                                                </span>
                                            </div>
                                        )}
                                    </div>
                                    <StatusBadge tone={visual.tone} icon={StatusIcon} className="shrink-0">
                                        {visual.label}
                                    </StatusBadge>
                                </div>

                                {/* Ringkasan cuti, durasi, kuota */}
                                <div className="flex flex-wrap items-center gap-2 text-xs">
                                    {!isEmployeeMode && (
                                        <>
                                            <StatusBadge tone="info">{getLeaveTypeLabel(item.type, "full")}</StatusBadge>
                                            <span className="px-2 py-0.5 rounded-full bg-[var(--secondary)] text-[var(--text-primary)] font-semibold text-[11px]">
                                                {effectiveDays} hari kerja
                                            </span>
                                        </>
                                    )}
                                    {remainingQuota !== null && totalQuota !== null && (
                                        <span
                                            className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                                                remainingQuota <= 0
                                                    ? "bg-[var(--destructive-bg)] text-[var(--destructive-text)] border-[var(--destructive-border)]"
                                                    : remainingQuota <= 3
                                                        ? "bg-[var(--warning-bg)] text-[var(--warning)] border-[var(--warning-border)]"
                                                        : "bg-[var(--success-bg)] text-[var(--success)] border-[var(--success-border)]"
                                            }`}
                                        >
                                            Sisa kuota {remainingQuota}/{totalQuota} hari
                                            {pendingAnnual > 0 ? ` (+${pendingAnnual} menunggu)` : ""}
                                        </span>
                                    )}
                                    {(item.attachmentUrl || item.attachment) && (
                                        <button
                                            type="button"
                                            onClick={() => openAttachmentWindow(item)}
                                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--secondary)] text-[var(--primary)] font-semibold text-[11px] hover:underline"
                                        >
                                            <Paperclip className="w-3 h-3" /> Bukti
                                        </button>
                                    )}
                                    {!isEmployeeMode && item.employee?.id && (
                                        <Link
                                            href={`/employee/monitoring/${item.employee.id}?tab=leaves`}
                                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--secondary)] text-[var(--text-secondary)] hover:text-[var(--primary)] font-semibold text-[11px] transition-colors"
                                        >
                                            <Layers className="w-3 h-3" /> Profil 360
                                        </Link>
                                    )}
                                </div>

                                {/* Periode & Alasan */}
                                <div className="space-y-1">
                                    <p className="text-xs sm:text-sm font-semibold text-[var(--text-primary)]">
                                        {formatPeriod(item.startDate, item.endDate)}
                                    </p>
                                    <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                                        {item.reason}
                                    </p>
                                </div>

                                {quotaDepleted && canDecide && (
                                    <p className="text-xs font-medium text-[var(--destructive-text)]">
                                        Kuota Cuti Tahunan karyawan sudah habis (0 hari), sehingga pengajuan ini tidak dapat disetujui.
                                    </p>
                                )}

                                {item.decisionNote && (
                                    <div className="rounded-lg border border-[var(--border)] bg-[var(--secondary)]/50 px-3 py-2 text-xs text-[var(--text-secondary)]">
                                        <span className="font-semibold text-[var(--text-primary)]">Catatan keputusan: </span>
                                        {item.decisionNote}
                                    </div>
                                )}

                                <StepperTimeline steps={buildLeaveStepperSteps(item)} />

                                {/* Footer meta & aksi */}
                                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                                    <div className="text-[11px] text-[var(--text-muted)]">
                                        <span>Diajukan {formatDisplayDate(item.createdAt)}</span>
                                        {!isPending && (
                                            <span> · {getLeaveHrAcknowledgeLabel(item)}</span>
                                        )}
                                    </div>

                                    {canDecide ? (
                                        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                                            <button
                                                type="button"
                                                disabled={isBusy || bulkProcessing || quotaDepleted}
                                                onClick={() => handleQuickApproveClick(item)}
                                                className="btn btn-success btn-sm min-h-[44px] flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 disabled:opacity-45"
                                                title={quotaDepleted ? "Kuota cuti tahunan karyawan habis." : "Setujui pengajuan"}
                                            >
                                                {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                                                Setujui
                                            </button>
                                            <button
                                                type="button"
                                                disabled={isBusy || bulkProcessing}
                                                onClick={() => openDetailSheet(item, true)}
                                                className="btn btn-danger btn-sm min-h-[44px] flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 disabled:opacity-45"
                                            >
                                                <X className="w-3.5 h-3.5" />
                                                Tolak
                                            </button>
                                            <button
                                                type="button"
                                                disabled={isBusy || bulkProcessing}
                                                onClick={() => openDetailSheet(item, false)}
                                                className="btn btn-secondary btn-sm min-h-[44px] flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5"
                                            >
                                                <Eye className="w-3.5 h-3.5" />
                                                Detail / Ubah
                                            </button>
                                        </div>
                                    ) : (
                                        <button
                                            type="button"
                                            onClick={() => openDetailSheet(item, false)}
                                            className="btn btn-secondary btn-sm min-h-[40px] inline-flex items-center gap-1.5"
                                        >
                                            <Eye className="w-3.5 h-3.5" />
                                            Lihat Detail
                                        </button>
                                    )}
                                </div>
                            </div>
                        );
                    })}

                    <div className={isEmployeeMode ? "card overflow-hidden" : "emp-surface overflow-hidden"}>
                        <DataTablePagination
                            currentPage={safePage}
                            totalPages={totalPages}
                            totalItems={filtered.length}
                            pageSize={pageSize}
                            onPageChange={setCurrentPage}
                            onPageSizeChange={(s) => {
                                setPageSize(s);
                                setCurrentPage(1);
                            }}
                            pageSizeOptions={isEmployeeMode ? [5, 10, 20] : [5, 8, 16, 32]}
                            itemLabel="pengajuan cuti"
                        />
                    </div>
                </div>
            )}

            {/* Sheet Detail, Persetujuan Parsial, dan Catatan Keputusan */}
            <ResponsiveSheet
                isOpen={Boolean(activeLeave)}
                onClose={closeDetailSheet}
                title={
                    activeLeave
                        ? stripGelar(activeLeave.employee?.name ?? targetEmployeeName) || activeLeave.employeeId
                        : "Detail Pengajuan"
                }
                description={
                    activeLeave
                        ? `${activeLeave.employeeId} · ${getLeaveTypeLabel(activeLeave.type, "full")}`
                        : undefined
                }
                size="lg"
                disableClose={submittingSheet}
                closeLabel="Tutup detail pengajuan"
                footer={
                    activeLeave ? (
                        isActionableForManager(activeLeave) ? (
                            <div className="flex items-center gap-2.5">
                                <button
                                    type="button"
                                    disabled={submittingSheet}
                                    onClick={() => void handleSheetDecision("rejected")}
                                    className="btn btn-danger flex-1 min-h-[44px] inline-flex items-center justify-center gap-1.5"
                                >
                                    {submittingSheet ? <Loader2 className="w-4 h-4 animate-spin" /> : <X className="w-4 h-4" />}
                                    Tolak Pengajuan
                                </button>
                                <button
                                    type="button"
                                    disabled={
                                        submittingSheet ||
                                        (activeLeave.type === "annual" &&
                                            (activeLeave.leaveBalance?.remainingLeave ??
                                                Math.max(
                                                    0,
                                                    (activeLeave.employee?.totalLeave ?? 0) -
                                                        (activeLeave.employee?.usedLeave ?? 0)
                                                )) <= 0)
                                    }
                                    onClick={() => void handleSheetDecision("approved")}
                                    className="btn btn-success flex-1 min-h-[44px] inline-flex items-center justify-center gap-1.5 disabled:opacity-45"
                                >
                                    {submittingSheet ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                                    Setujui Pengajuan
                                </button>
                            </div>
                        ) : (
                            <button
                                type="button"
                                onClick={closeDetailSheet}
                                className="btn btn-secondary w-full min-h-[44px]"
                            >
                                Tutup
                            </button>
                        )
                    ) : undefined
                }
            >
                {activeLeave && (
                    <div className="space-y-4">
                        <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-[var(--text-muted)] uppercase tracking-wider">
                                Status Alur
                            </span>
                            <StatusBadge tone={getStatusVisual(activeLeave).tone} icon={getStatusVisual(activeLeave).icon}>
                                {getStatusVisual(activeLeave).label}
                            </StatusBadge>
                        </div>

                        <StepperTimeline steps={buildLeaveStepperSteps(activeLeave)} />

                        <div className="rounded-xl border border-dashed border-[var(--border)] bg-[var(--secondary)]/40 p-3.5 space-y-2">
                            <div className="flex items-center justify-between">
                                <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                                    Permohonan Karyawan
                                </p>
                                <span className="text-xs font-bold text-[var(--text-primary)]">
                                    {getEffectiveDays(activeLeave)} hari kerja
                                </span>
                            </div>
                            <p className="text-sm font-semibold text-[var(--text-primary)]">
                                {formatPeriod(activeLeave.startDate, activeLeave.endDate)}
                            </p>
                            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                                {activeLeave.reason}
                            </p>
                        </div>

                        {isActionableForManager(activeLeave) && (
                            <div className="rounded-xl border border-[var(--primary)]/25 bg-[color-mix(in_srgb,var(--primary)_5%,transparent)] p-3.5 space-y-3">
                                <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--primary)]">
                                    Periode Realisasi (Opsional Ubah Tanggal)
                                </p>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    <div>
                                        <label htmlFor="mgr-start-date" className="text-[11px] font-semibold text-[var(--text-secondary)] block mb-1">
                                            Tanggal Mulai
                                        </label>
                                        <input
                                            id="mgr-start-date"
                                            type="date"
                                            className="form-input text-xs w-full"
                                            value={editStartDate}
                                            onChange={(e) => setEditStartDate(e.target.value)}
                                        />
                                    </div>
                                    <div>
                                        <label htmlFor="mgr-end-date" className="text-[11px] font-semibold text-[var(--text-secondary)] block mb-1">
                                            Tanggal Selesai
                                        </label>
                                        <input
                                            id="mgr-end-date"
                                            type="date"
                                            className="form-input text-xs w-full"
                                            value={editEndDate}
                                            min={editStartDate || undefined}
                                            onChange={(e) => setEditEndDate(e.target.value)}
                                        />
                                    </div>
                                </div>
                                <div className="flex items-center justify-between text-xs pt-1 border-t border-[var(--primary)]/15">
                                    <span className="text-[var(--text-secondary)]">Rentang kalender terpilih</span>
                                    <span className="font-bold text-[var(--primary)]">
                                        {calculateCalendarDays(editStartDate, editEndDate)} hari
                                    </span>
                                </div>
                                <p className="text-[11px] text-[var(--text-muted)] flex items-start gap-1.5">
                                    <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[var(--primary)]" />
                                    <span>Ubah tanggal bila cuti disetujui sebagian. Hari kerja efektif dihitung otomatis berdasarkan jadwal shift dan hari libur.</span>
                                </p>
                            </div>
                        )}

                        {(activeLeave.attachmentUrl || activeLeave.attachment) && (
                            <div className="flex items-center justify-between p-3 rounded-xl border border-[var(--border)] bg-[var(--secondary)]/40">
                                <div className="flex items-center gap-2.5">
                                    <Paperclip className="w-4 h-4 text-[var(--primary)]" />
                                    <div>
                                        <p className="text-xs font-semibold text-[var(--text-primary)]">Dokumen Bukti</p>
                                        <p className="text-[11px] text-[var(--text-muted)]">Lampiran pengajuan karyawan</p>
                                    </div>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => openAttachmentWindow(activeLeave)}
                                    className="btn btn-secondary btn-sm min-h-[38px]"
                                >
                                    Buka Lampiran
                                </button>
                            </div>
                        )}

                        {activeLeave.employee && (() => {
                            const total = activeLeave.leaveBalance?.totalLeave ?? activeLeave.employee.totalLeave;
                            const remaining =
                                activeLeave.leaveBalance?.remainingLeave ??
                                Math.max(0, activeLeave.employee.totalLeave - activeLeave.employee.usedLeave);
                            const pending = activeLeave.leaveBalance?.pendingAnnualDays ?? 0;
                            return (
                                <div className="flex items-center justify-between p-3 rounded-xl border border-[var(--border)] bg-[var(--card)]">
                                    <div>
                                        <p className="text-xs font-semibold text-[var(--text-primary)]">
                                            Sisa Kuota Cuti Tahunan
                                        </p>
                                        {pending > 0 && (
                                            <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                                                {pending} hari cuti tahunan sedang menunggu persetujuan.
                                            </p>
                                        )}
                                    </div>
                                    <span className="text-sm font-bold text-[var(--primary)] tabular-nums">
                                        {remaining} / {total} hari
                                    </span>
                                </div>
                            );
                        })()}

                        {isActionableForManager(activeLeave) ? (
                            <div className="form-group !mb-0">
                                <label htmlFor="mgr-decision-note" className="form-label">
                                    Catatan Keputusan {sheetFocusReject ? "(Disarankan saat menolak)" : "(Opsional)"}
                                </label>
                                <textarea
                                    ref={noteInputRef}
                                    id="mgr-decision-note"
                                    rows={3}
                                    maxLength={500}
                                    className="form-textarea"
                                    value={decisionNote}
                                    onChange={(e) => setDecisionNote(e.target.value)}
                                    placeholder="Tuliskan catatan untuk karyawan, misalnya jadwal serah terima tugas atau alasan penolakan..."
                                />
                            </div>
                        ) : (
                            <div className="rounded-xl border border-[var(--border)] bg-[var(--secondary)]/30 p-3.5 space-y-1.5 text-xs">
                                <div className="flex justify-between gap-2">
                                    <span className="text-[var(--text-muted)]">Diputuskan oleh</span>
                                    <span className="font-semibold text-[var(--text-primary)]">
                                        {activeLeave.decidedByNameSnapshot || "Atasan Langsung"}
                                    </span>
                                </div>
                                {activeLeave.decidedAt && (
                                    <div className="flex justify-between gap-2">
                                        <span className="text-[var(--text-muted)]">Waktu keputusan</span>
                                        <span className="font-medium text-[var(--text-primary)]">
                                            {formatDisplayDate(activeLeave.decidedAt)}
                                        </span>
                                    </div>
                                )}
                                <div className="flex justify-between gap-2">
                                    <span className="text-[var(--text-muted)]">Status HR</span>
                                    <span className="font-semibold text-[var(--text-primary)]">
                                        {activeLeave.hrAcknowledgedAt
                                            ? `Diketahui ${activeLeave.hrAcknowledgedByName || "HR"} (${formatDisplayDate(activeLeave.hrAcknowledgedAt)})`
                                            : "Menunggu diketahui HR"}
                                    </span>
                                </div>
                                {activeLeave.decisionNote && (
                                    <div className="pt-2 mt-1 border-t border-[var(--border)]">
                                        <p className="text-[var(--text-muted)] mb-0.5">Catatan keputusan</p>
                                        <p className="text-[var(--text-primary)] leading-relaxed">{activeLeave.decisionNote}</p>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                )}
            </ResponsiveSheet>
        </div>
    );
}
