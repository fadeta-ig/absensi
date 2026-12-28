"use client";

import { useEffect, useState, useMemo, useRef, useCallback, Suspense } from "react";
import { formatDisplayDate, formatDisplayTime } from "@/lib/utils";
import { stripGelar } from "@/lib/utils/formatters";
import {
    Clock4,
    Search,
    Check,
    CheckCheck,
    X,
    Eye,
    CheckSquare,
    Square,
    Loader2,
    Download,
    FileSpreadsheet,
    Calendar,
    RotateCcw,
    Trash2,
} from "lucide-react";
import { useToast } from "@/components/Toast";
import { useConfirm } from "@/components/ConfirmModal";
import DataTablePagination from "@/components/ui/DataTablePagination";
import BulkActionBar from "@/components/ui/BulkActionBar";
import ResponsiveSheet from "@/components/ui/ResponsiveSheet";
import { NoticeBox } from "@/components/ui/NoticeBox";
import { StepperTimeline } from "@/components/ui/StepperTimeline";
import { Table, TableHeader, TableBody, TableRow, TableHead } from "@/components/ui/table";
import { getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import { useTablePagination } from "@/hooks/useTablePagination";
import { getThisMonthRange, getLastMonthRange, getThisYearRange, isDateInRange } from "@/lib/datePresets";
import {
    buildOvertimeStepperSteps,
    getOvertimeApprovalStatusLabel,
    getOvertimeHrAcknowledgeLabel,
    getOvertimeSourceLabel,
    OVERTIME_MAX_APPROVE_HOURS,
} from "@/lib/constants/overtimeLabels";
import { evaluateOvertimePasal26Limits, type WorkDaySystem } from "@/lib/services/overtimeCalcService";
import { exportOvertimeRecords, type OvertimeExportFormat } from "./exportOvertime";

interface OvertimeRequest {
    id: string;
    employeeId: string;
    source?: "manager_assigned" | "employee_request";
    assignedManagerId?: string | null;
    assignedManager?: { employeeId: string; name: string } | null;
    employee?: {
        name: string;
        department?: string;
        position?: string;
        positionRel?: { name: string } | null;
    };
    date: string;
    startTime: string;
    endTime: string;
    hours: number;
    approvedHours?: number | null;
    isHoliday: boolean;
    overtimePay: number;
    workDaySystem?: WorkDaySystem;
    isShortestWorkday?: boolean;
    monthlySalaryBasis?: number;
    reason: string;
    status: "pending" | "approved" | "rejected";
    createdByNameSnapshot?: string | null;
    decidedByNameSnapshot?: string | null;
    decidedAt?: string | null;
    decisionNote?: string | null;
    hrAcknowledgedAt?: string | null;
    hrAcknowledgedByName?: string | null;
    createdAt: string;
}

const STATUS_BADGE_CLASS: Record<string, string> = {
    pending: "badge-warning",
    approved: "badge-success",
    rejected: "badge-danger",
};

const SCOPE_LABELS: Record<"all" | "hr_direct" | "manager_flow" | "unacknowledged", string> = {
    all: "Semua Alur",
    hr_direct: "Langsung ke HR",
    manager_flow: "Alur Atasan",
    unacknowledged: "Belum Diketahui HR",
};

const FILTER_STATUS_LABELS: Record<string, string> = {
    pending: "Menunggu",
    approved: "Disetujui",
    rejected: "Ditolak",
};

const fmtCurrency = (val: number) =>
    new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", minimumFractionDigits: 0 }).format(val);

function DashboardOvertimeContent() {
    const [requests, setRequests] = useState<OvertimeRequest[]>([]);
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState("");
    const [filterEmployeeId, setFilterEmployeeId] = useState("all");
    const [filterStatus, setFilterStatus] = useState("all");
    const [filterScope, setFilterScope] = useState<"all" | "hr_direct" | "manager_flow" | "unacknowledged">("all");
    const [startDate, setStartDate] = useState("");
    const [endDate, setEndDate] = useState("");
    const [selectedMonth, setSelectedMonth] = useState("");
    const [datePreset, setDatePreset] = useState<"all" | "this_month" | "last_month" | "this_year" | "month" | "custom">("all");
    const [selectedReq, setSelectedReq] = useState<OvertimeRequest | null>(null);
    const [updating, setUpdating] = useState<string | null>(null);
    const [acknowledgingId, setAcknowledgingId] = useState<string | null>(null);
    const [deletingId, setDeletingId] = useState<string | null>(null);
    const [approvedHoursInput, setApprovedHoursInput] = useState<number>(0);
    const [isHolidayInput, setIsHolidayInput] = useState<boolean>(false);
    const [decisionNoteInput, setDecisionNoteInput] = useState<string>("");

    // Multi-select & export
    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
    const [bulkProcessing, setBulkProcessing] = useState(false);
    const [exportingFormat, setExportingFormat] = useState<OvertimeExportFormat | null>(null);

    const toast = useToast();
    const confirm = useConfirm();

    const fetchOvertime = useCallback(async () => {
        const res = await fetch("/api/overtime", { cache: "no-store" });
        if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Gagal memuat data lembur."));
        const data = await res.json();
        setRequests(Array.isArray(data) ? data : []);
    }, []);

    useEffect(() => {
        const load = async () => {
            try {
                await fetchOvertime();
            } catch (err) {
                reportClientError("DashboardOvertimePage", "Gagal memuat data lembur", err);
                toast(err instanceof Error ? err.message : "Gagal memuat data lembur.", "error");
            } finally {
                setLoading(false);
            }
        };
        void load();
    }, [fetchOvertime, toast]);

    const openDetail = (r: OvertimeRequest) => {
        setSelectedReq(r);
        setApprovedHoursInput(r.approvedHours ?? r.hours);
        setIsHolidayInput(Boolean(r.isHoliday));
        setDecisionNoteInput(r.decisionNote ?? "");
    };

    const executeHrDecision = async (
        r: OvertimeRequest,
        status: "approved" | "rejected",
        override?: { approvedHours?: number; isHoliday?: boolean; decisionNote?: string },
    ) => {
        setUpdating(r.id);
        try {
            const payload: Record<string, unknown> = { id: r.id, status };
            if (status === "approved") {
                payload.approvedHours = override?.approvedHours ?? r.approvedHours ?? r.hours;
                payload.isHoliday = override?.isHoliday ?? Boolean(r.isHoliday);
            }
            if (override?.decisionNote !== undefined) {
                payload.decisionNote = override.decisionNote.trim() || null;
            }

            const res = await fetch("/api/overtime", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload),
            });
            if (!res.ok) {
                toast(await getResponseErrorMessage(res, "Gagal memproses pengajuan lembur."), "error");
                return;
            }
            const updated: OvertimeRequest = await res.json();
            setRequests((prev) => prev.map((item) => (item.id === r.id ? { ...item, ...updated } : item)));
            setSelectedReq((prev) => (prev?.id === r.id ? { ...prev, ...updated } : prev));
            toast(status === "approved" ? "Pengajuan lembur disetujui." : "Pengajuan lembur ditolak.", "success");
        } catch (err) {
            reportClientError("DashboardOvertimePage", "Gagal update status lembur", err, { id: r.id, status });
            toast("Gagal memperbarui status lembur. Coba lagi.", "error");
        } finally {
            setUpdating(null);
        }
    };

    const handleHrDecision = (
        r: OvertimeRequest,
        status: "approved" | "rejected",
        override?: { approvedHours?: number; isHoliday?: boolean; decisionNote?: string },
    ) => {
        if (updating) return;

        if (status === "rejected" && !override) {
            confirm({
                title: "Tolak pengajuan lembur?",
                message: `Pengajuan lembur ${stripGelar(r.employee?.name || r.employeeId)} (${r.hours} jam pada ${formatDisplayDate(r.date)}) akan ditolak.`,
                confirmLabel: "Tolak Pengajuan",
                cancelLabel: "Batal",
                variant: "danger",
                onConfirm: () => executeHrDecision(r, status, override),
            });
            return;
        }

        void executeHrDecision(r, status, override);
    };

    const handleAcknowledge = async (ids: string[]) => {
        if (ids.length === 0 || acknowledgingId || bulkProcessing) return;
        const single = ids.length === 1;
        if (single) setAcknowledgingId(ids[0]);
        else setBulkProcessing(true);

        try {
            const res = await fetch("/api/overtime", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(
                    single
                        ? { id: ids[0], action: "acknowledge" }
                        : { ids, action: "acknowledge" },
                ),
            });
            if (!res.ok) {
                toast(await getResponseErrorMessage(res, "Gagal menandai diketahui HR."), "error");
                return;
            }
            const outcome = await res.json();
            const ackCount = typeof outcome?.acknowledgedCount === "number" ? outcome.acknowledgedCount : 0;
            await fetchOvertime();
            if (selectedReq && ids.includes(selectedReq.id)) {
                setSelectedReq(null);
            }
            if (!single) {
                setSelectedIds((prev) => {
                    const next = new Set(prev);
                    ids.forEach((id) => next.delete(id));
                    return next;
                });
            }
            toast(
                ackCount > 0
                    ? `${ackCount} data lembur ditandai Diketahui HR.`
                    : "Data lembur sudah ditandai diketahui sebelumnya.",
                "success",
            );
        } catch (err) {
            reportClientError("DashboardOvertimePage", "Gagal menandai diketahui HR", err);
            toast("Gagal menandai diketahui HR. Coba lagi.", "error");
        } finally {
            setAcknowledgingId(null);
            setBulkProcessing(false);
        }
    };

    const handleDelete = (r: OvertimeRequest) => {
        if (deletingId) return;
        confirm({
            title: "Hapus catatan lembur?",
            message: `Catatan lembur ${stripGelar(r.employee?.name || r.employeeId)} tanggal ${formatDisplayDate(r.date)} (${r.approvedHours ?? r.hours} jam) akan dihapus permanen dan tidak bisa dikembalikan.`,
            confirmLabel: "Hapus Permanen",
            cancelLabel: "Batal",
            variant: "danger",
            onConfirm: async () => {
                setDeletingId(r.id);
                try {
                    const res = await fetch(`/api/overtime?id=${encodeURIComponent(r.id)}`, {
                        method: "DELETE",
                    });
                    if (!res.ok) {
                        toast(await getResponseErrorMessage(res, "Gagal menghapus data lembur."), "error");
                        return;
                    }
                    setRequests((prev) => prev.filter((item) => item.id !== r.id));
                    setSelectedIds((prev) => {
                        const next = new Set(prev);
                        next.delete(r.id);
                        return next;
                    });
                    if (selectedReq?.id === r.id) setSelectedReq(null);
                    toast("Catatan lembur dihapus.", "success");
                } catch (err) {
                    reportClientError("DashboardOvertimePage", "Gagal hapus lembur", err, { id: r.id });
                    toast("Gagal menghapus catatan lembur. Coba lagi.", "error");
                } finally {
                    setDeletingId(null);
                }
            },
        });
    };

    const employeeOptions = useMemo(() => {
        const map = new Map<string, string>();
        for (const r of requests) {
            if (!map.has(r.employeeId)) {
                map.set(r.employeeId, r.employee?.name || r.employeeId);
            }
        }
        return Array.from(map.entries())
            .map(([employeeId, name]) => ({ employeeId, name }))
            .sort((a, b) => a.name.localeCompare(b.name, "id"));
    }, [requests]);

    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        return requests.filter((r) => {
            const matchEmployee = filterEmployeeId === "all" || r.employeeId === filterEmployeeId;
            const matchSearch =
                !q ||
                r.employeeId.toLowerCase().includes(q) ||
                (r.employee?.name || "").toLowerCase().includes(q) ||
                (r.assignedManager?.name || "").toLowerCase().includes(q) ||
                (r.decidedByNameSnapshot || "").toLowerCase().includes(q) ||
                r.reason.toLowerCase().includes(q);
            const matchStatus = filterStatus === "all" || r.status === filterStatus;
            const matchScope =
                filterScope === "all" ||
                (filterScope === "hr_direct"
                    ? !r.assignedManagerId
                    : filterScope === "manager_flow"
                        ? Boolean(r.assignedManagerId)
                        : Boolean(r.assignedManagerId) && r.status !== "pending" && !r.hrAcknowledgedAt);
            const matchDate = isDateInRange(r.date, startDate || undefined, endDate || undefined);
            return matchEmployee && matchSearch && matchStatus && matchScope && matchDate;
        });
    }, [requests, filterEmployeeId, search, filterStatus, filterScope, startDate, endDate]);

    // Hanya baris yang tampil dalam filter aktif yang dihitung sebagai seleksi aktif
    const activeSelectedRecords = useMemo(
        () => filtered.filter((r) => selectedIds.has(r.id)),
        [filtered, selectedIds],
    );
    const activeSelectedCount = activeSelectedRecords.length;

    // Eligible HR-direct pending rows (without assignedManagerId) dalam filter aktif
    const selectedPendingHrDirect = useMemo(
        () => activeSelectedRecords.filter((r) => r.status === "pending" && !r.assignedManagerId),
        [activeSelectedRecords],
    );

    // Eligible unacknowledged manager-flow rows dalam filter aktif
    const selectedUnacknowledged = useMemo(
        () =>
            activeSelectedRecords.filter(
                (r) => Boolean(r.assignedManagerId) && r.status !== "pending" && !r.hrAcknowledgedAt,
            ),
        [activeSelectedRecords],
    );

    const handleBulkStatusUpdate = (status: "approved" | "rejected") => {
        if (selectedPendingHrDirect.length === 0 || bulkProcessing) return;
        const targetIds = selectedPendingHrDirect.map((r) => r.id);
        const skippedCount = activeSelectedCount - targetIds.length;
        const actionLabel = status === "approved" ? "menyetujui" : "menolak";
        confirm({
            title: status === "approved" ? "Setujui Pengajuan Lembur HR" : "Tolak Pengajuan Lembur HR",
            message: `Anda akan ${actionLabel} ${targetIds.length} pengajuan lembur tanpa atasan langsung.${skippedCount > 0 ? ` (${skippedCount} baris lain dilewati karena sudah diproses atau menjadi wewenang atasan.)` : ""}`,
            confirmLabel: status === "approved" ? `Setujui (${targetIds.length})` : `Tolak (${targetIds.length})`,
            cancelLabel: "Batal",
            variant: status === "approved" ? "info" : "danger",
            onConfirm: async () => {
                setBulkProcessing(true);
                try {
                    const res = await fetch("/api/overtime", {
                        method: "PUT",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                            ids: targetIds,
                            status,
                        }),
                    });
                    if (!res.ok) {
                        toast(await getResponseErrorMessage(res, "Gagal memproses aksi massal lembur."), "error");
                        return;
                    }
                    const outcome = await res.json();
                    const succeededIds: string[] = Array.isArray(outcome?.succeededIds) ? outcome.succeededIds : [];
                    const failedCount = Array.isArray(outcome?.failed) ? outcome.failed.length : 0;

                    await fetchOvertime();
                    setSelectedIds((prev) => {
                        const next = new Set(prev);
                        succeededIds.forEach((id) => next.delete(id));
                        return next;
                    });

                    if (succeededIds.length > 0 && failedCount === 0) {
                        toast(`${succeededIds.length} pengajuan lembur berhasil ${status === "approved" ? "disetujui" : "ditolak"}.`, "success");
                    } else if (succeededIds.length > 0) {
                        toast(`${succeededIds.length} berhasil, ${failedCount} gagal diproses.`, "warning");
                    } else {
                        toast(outcome?.failed?.[0]?.error || "Tidak ada pengajuan yang berhasil diproses.", "error");
                    }
                } catch (err) {
                    reportClientError("DashboardOvertimePage", "Gagal aksi massal lembur", err);
                    toast("Gagal memproses aksi massal lembur.", "error");
                } finally {
                    setBulkProcessing(false);
                }
            },
        });
    };

    const handleExport = async (format: OvertimeExportFormat, onlySelected: boolean) => {
        const targetRecords = onlySelected ? activeSelectedRecords : filtered;
        if (targetRecords.length === 0 || exportingFormat !== null || bulkProcessing) return;

        setExportingFormat(format);
        try {
            await exportOvertimeRecords(format, targetRecords, {
                onlySelected,
                startDate: startDate || undefined,
                endDate: endDate || undefined,
                scopeLabel: filterScope !== "all" ? SCOPE_LABELS[filterScope] : undefined,
                statusLabel: filterStatus !== "all" ? FILTER_STATUS_LABELS[filterStatus] : undefined,
            });
            toast(
                `${targetRecords.length} data lembur berhasil diekspor ke ${format === "pdf" ? "PDF" : "Excel"}.`,
                "success",
            );
        } catch (err) {
            reportClientError("DashboardOvertimePage", `Gagal ekspor lembur ke ${format}`, err, {
                count: targetRecords.length,
                onlySelected,
            });
            toast(`Gagal mengekspor data lembur ke ${format === "pdf" ? "PDF" : "Excel"}. Coba lagi.`, "error");
        } finally {
            setExportingFormat(null);
        }
    };

    const {
        currentPage,
        pageSize,
        setPage: setCurrentPage,
        setPageSize,
        resetPage,
    } = useTablePagination({
        storageKey: "overtime",
        totalItems: filtered.length,
    });

    const prevFiltersRef = useRef({ filterEmployeeId, search, filterStatus, filterScope, startDate, endDate });
    useEffect(() => {
        const prev = prevFiltersRef.current;
        if (
            prev.filterEmployeeId !== filterEmployeeId ||
            prev.search !== search ||
            prev.filterStatus !== filterStatus ||
            prev.filterScope !== filterScope ||
            prev.startDate !== startDate ||
            prev.endDate !== endDate
        ) {
            resetPage();
            prevFiltersRef.current = { filterEmployeeId, search, filterStatus, filterScope, startDate, endDate };
        }
    }, [filterEmployeeId, search, filterStatus, filterScope, startDate, endDate, resetPage]);

    const totalPages = Math.ceil(filtered.length / pageSize) || 1;
    const paginatedRequests = useMemo(() => {
        const start = (currentPage - 1) * pageSize;
        return filtered.slice(start, start + pageSize);
    }, [filtered, currentPage, pageSize]);

    const isAllCurrentPageSelected = paginatedRequests.length > 0 && paginatedRequests.every((r) => selectedIds.has(r.id));
    const isAllFilteredSelected = filtered.length > 0 && filtered.every((r) => selectedIds.has(r.id));

    const toggleSelectAllCurrentPage = () => {
        const next = new Set(selectedIds);
        if (isAllCurrentPageSelected) {
            paginatedRequests.forEach((r) => next.delete(r.id));
        } else {
            paginatedRequests.forEach((r) => next.add(r.id));
        }
        setSelectedIds(next);
    };

    const selectAllFiltered = () => {
        const next = new Set(selectedIds);
        filtered.forEach((r) => next.add(r.id));
        setSelectedIds(next);
    };

    const toggleSelectOne = (id: string) => {
        const next = new Set(selectedIds);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        setSelectedIds(next);
    };

    const clearSelection = () => setSelectedIds(new Set());

    const stats = useMemo(() => {
        const pendingHr = requests.filter((r) => r.status === "pending" && !r.assignedManagerId).length;
        const pendingManager = requests.filter((r) => r.status === "pending" && Boolean(r.assignedManagerId)).length;
        const unacknowledged = requests.filter(
            (r) => Boolean(r.assignedManagerId) && r.status !== "pending" && !r.hrAcknowledgedAt,
        ).length;
        const approved = requests.filter((r) => r.status === "approved").length;
        const rejected = requests.filter((r) => r.status === "rejected").length;
        const totalApprovedHours = requests
            .filter((r) => r.status === "approved")
            .reduce((sum, r) => sum + (r.approvedHours ?? r.hours), 0);
        return { pendingHr, pendingManager, unacknowledged, approved, rejected, totalApprovedHours };
    }, [requests]);

    const handleDatePreset = (preset: "all" | "this_month" | "last_month" | "this_year") => {
        setDatePreset(preset);
        setSelectedMonth("");
        if (preset === "all") {
            setStartDate("");
            setEndDate("");
        } else if (preset === "this_month") {
            const range = getThisMonthRange();
            setStartDate(range.start);
            setEndDate(range.end);
            setSelectedMonth(range.start.slice(0, 7));
        } else if (preset === "last_month") {
            const range = getLastMonthRange();
            setStartDate(range.start);
            setEndDate(range.end);
            setSelectedMonth(range.start.slice(0, 7));
        } else {
            const range = getThisYearRange();
            setStartDate(range.start);
            setEndDate(range.end);
        }
    };

    const handleMonthPickerChange = (ym: string) => {
        setSelectedMonth(ym);
        const match = /^(\d{4})-(\d{2})$/.exec(ym);
        if (!match) {
            setStartDate("");
            setEndDate("");
            setDatePreset("all");
            return;
        }
        const year = Number(match[1]);
        const month = Number(match[2]);
        const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
        setStartDate(`${match[1]}-${match[2]}-01`);
        setEndDate(`${match[1]}-${match[2]}-${String(lastDay).padStart(2, "0")}`);
        setDatePreset("month");
    };

    const resetAllFilters = () => {
        setSearch("");
        setFilterEmployeeId("all");
        setFilterStatus("all");
        setFilterScope("all");
        setStartDate("");
        setEndDate("");
        setSelectedMonth("");
        setDatePreset("all");
    };

    const hasActiveFilters = Boolean(
        filterEmployeeId !== "all" || search || filterStatus !== "all" || filterScope !== "all" || startDate || endDate,
    );
    const filteredEmployeeCount = useMemo(() => new Set(filtered.map((r) => r.employeeId)).size, [filtered]);
    const canHrDecideSelected = Boolean(selectedReq && !selectedReq.assignedManagerId && selectedReq.status === "pending");
    const canHrAckSelected = Boolean(
        selectedReq && selectedReq.assignedManagerId && selectedReq.status !== "pending" && !selectedReq.hrAcknowledgedAt,
    );
    const isApprovedHoursValid =
        Number.isFinite(approvedHoursInput) &&
        approvedHoursInput >= 0.1 &&
        approvedHoursInput <= OVERTIME_MAX_APPROVE_HOURS;
    const hrDecisionPasal26Eval = useMemo(() => {
        if (!canHrDecideSelected || !selectedReq || !isApprovedHoursValid) return null;
        return evaluateOvertimePasal26Limits({
            date: selectedReq.date,
            hours: approvedHoursInput,
            isHoliday: isHolidayInput,
            existingRecords: requests.filter((r) => r.employeeId === selectedReq.employeeId),
            excludeId: selectedReq.id,
        });
    }, [canHrDecideSelected, selectedReq, isApprovedHoursValid, approvedHoursInput, isHolidayInput, requests]);
    const hrDirectTotalCount = useMemo(
        () => requests.filter((r) => !r.assignedManagerId).length,
        [requests],
    );

    return (
        <div className="space-y-6 animate-[fadeIn_0.5s_ease]">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-bold text-[var(--text-primary)] flex items-center gap-2.5">
                        <Clock4 className="w-6 h-6 text-[var(--primary)]" />
                        Manajemen Lembur
                    </h1>
                    <p className="text-sm text-[var(--text-secondary)] mt-1">
                        Pantau perintah lembur atasan, tandai Diketahui HR, dan proses pengajuan lembur tanpa atasan langsung.
                    </p>
                </div>
                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        onClick={() => void handleExport("excel", false)}
                        className="btn btn-secondary btn-sm"
                        disabled={filtered.length === 0 || exportingFormat !== null || bulkProcessing}
                        title={`Ekspor Excel per karyawan (${filteredEmployeeCount} orang, format sama dengan PDF + rumus PP 35/2021 siap edit manual)`}
                    >
                        {exportingFormat === "excel" ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                            <FileSpreadsheet className="w-3.5 h-3.5" />
                        )}
                        Export Excel{filteredEmployeeCount > 0 ? ` (${filteredEmployeeCount} org)` : ""}
                    </button>
                    <button
                        type="button"
                        onClick={() => void handleExport("pdf", false)}
                        className="btn btn-primary btn-sm"
                        disabled={filtered.length === 0 || exportingFormat !== null || bulkProcessing}
                        title={`Ekspor PDF per karyawan (${filteredEmployeeCount} orang, ${filtered.length} data sesuai filter aktif)`}
                    >
                        {exportingFormat === "pdf" ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                            <Download className="w-3.5 h-3.5" />
                        )}
                        Export PDF{filteredEmployeeCount > 0 ? ` (${filteredEmployeeCount} org)` : ""}
                    </button>
                </div>
            </div>

            {/* Summary KPI Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                {[
                    { label: "Perlu ACC HR", value: stats.pendingHr, color: "text-amber-600", scope: "hr_direct" as const },
                    { label: "Menunggu Atasan", value: stats.pendingManager, color: "text-blue-600", scope: "manager_flow" as const },
                    { label: "Belum Diketahui HR", value: stats.unacknowledged, color: "text-indigo-600", scope: "unacknowledged" as const },
                    { label: "Disetujui", value: stats.approved, color: "text-emerald-600", scope: null },
                    { label: "Ditolak", value: stats.rejected, color: "text-red-600", scope: null },
                    { label: "Total Jam Disetujui", value: `${Number(stats.totalApprovedHours.toFixed(1))}j`, color: "text-purple-600", scope: null },
                ].map((c) => (
                    <button
                        key={c.label}
                        type="button"
                        onClick={() => {
                            if (c.scope) {
                                setFilterScope(c.scope);
                                if (c.scope === "hr_direct") setFilterStatus("pending");
                                else if (c.scope === "manager_flow") setFilterStatus("pending");
                                else setFilterStatus("all");
                            }
                        }}
                        className={`card p-3.5 text-left transition-all ${c.scope ? "hover:border-[var(--primary)]/50 cursor-pointer" : "cursor-default"}`}
                    >
                        <p className="text-[11px] font-medium text-[var(--text-muted)]">{c.label}</p>
                        <p className={`text-xl font-extrabold mt-0.5 tabular-nums ${c.color}`}>{c.value}</p>
                    </button>
                ))}
            </div>

            {/* Scope Tabs + Search & Date Filters */}
            <div className="card p-4 space-y-3">
                <div className="flex flex-wrap items-center gap-1.5 pb-2 border-b border-[var(--border)]">
                    {(
                        [
                            { key: "all", label: "Semua Alur", count: requests.length },
                            { key: "hr_direct", label: "Langsung ke HR", count: hrDirectTotalCount },
                            { key: "manager_flow", label: "Alur Atasan", count: requests.filter((r) => Boolean(r.assignedManagerId)).length },
                            { key: "unacknowledged", label: "Belum Diketahui HR", count: stats.unacknowledged },
                        ] as const
                    ).map((tab) => (
                        <button
                            key={tab.key}
                            type="button"
                            onClick={() => setFilterScope(tab.key)}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 ${
                                filterScope === tab.key
                                    ? "bg-[var(--primary)] text-white shadow-sm"
                                    : "bg-[var(--secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                            }`}
                        >
                            <span>{tab.label}</span>
                            <span
                                className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums ${
                                    filterScope === tab.key
                                        ? "bg-white/20 text-white"
                                        : tab.count > 0 && (tab.key === "hr_direct" || tab.key === "unacknowledged")
                                            ? "bg-amber-500 text-white"
                                            : "bg-[var(--card)] text-[var(--text-muted)]"
                                }`}
                            >
                                {tab.count}
                            </span>
                        </button>
                    ))}
                </div>

                <div className="flex flex-col sm:flex-row gap-3">
                    <div className="relative flex-1">
                        <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                            className="form-input pl-9"
                            placeholder="Cari nama karyawan, NIP, atasan, atau alasan..."
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                        />
                    </div>
                    <select
                        className="form-select sm:w-64"
                        value={filterEmployeeId}
                        onChange={(e) => setFilterEmployeeId(e.target.value)}
                        aria-label="Filter Karyawan"
                    >
                        <option value="all">Semua Karyawan ({employeeOptions.length})</option>
                        {employeeOptions.map((emp) => (
                            <option key={emp.employeeId} value={emp.employeeId}>
                                {emp.name} ({emp.employeeId})
                            </option>
                        ))}
                    </select>
                    <select
                        className="form-select sm:w-44"
                        value={filterStatus}
                        onChange={(e) => setFilterStatus(e.target.value)}
                    >
                        <option value="all">Semua Status</option>
                        <option value="pending">Menunggu</option>
                        <option value="approved">Disetujui</option>
                        <option value="rejected">Ditolak</option>
                    </select>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--border)]">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)] mr-1">
                        <Calendar className="w-3.5 h-3.5" />
                        <span>Per Bulan:</span>
                    </div>
                    <input
                        type="month"
                        className="form-input !w-auto !py-1.5 text-xs"
                        value={selectedMonth}
                        onChange={(e) => handleMonthPickerChange(e.target.value)}
                        title="Pilih Bulan Tertentu"
                        aria-label="Filter Bulan"
                    />
                    <span className="text-xs text-[var(--text-muted)] ml-1">Rentang:</span>
                    <input
                        type="date"
                        className="form-input !w-auto !py-1.5 text-xs"
                        value={startDate}
                        onChange={(e) => {
                            setStartDate(e.target.value);
                            setSelectedMonth("");
                            setDatePreset("custom");
                        }}
                        title="Tanggal Mulai"
                    />
                    <span className="text-xs text-[var(--text-muted)]">s/d</span>
                    <input
                        type="date"
                        className="form-input !w-auto !py-1.5 text-xs"
                        value={endDate}
                        onChange={(e) => {
                            setEndDate(e.target.value);
                            setSelectedMonth("");
                            setDatePreset("custom");
                        }}
                        title="Tanggal Akhir"
                    />

                    <div className="flex flex-wrap items-center gap-1 ml-1">
                        {(
                            [
                                { key: "all", label: "Semua" },
                                { key: "this_month", label: "Bulan Ini" },
                                { key: "last_month", label: "Bulan Lalu" },
                                { key: "this_year", label: "Tahun Ini" },
                            ] as const
                        ).map((p) => (
                            <button
                                key={p.key}
                                type="button"
                                onClick={() => handleDatePreset(p.key)}
                                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                                    datePreset === p.key
                                        ? "bg-[var(--primary)] text-white"
                                        : "bg-[var(--secondary)] text-[var(--text-secondary)] hover:bg-[var(--border)]"
                                }`}
                            >
                                {p.label}
                            </button>
                        ))}
                    </div>

                    {hasActiveFilters && (
                        <button
                            type="button"
                            onClick={resetAllFilters}
                            className="ml-auto flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium text-red-600 hover:bg-red-50 transition-colors"
                        >
                            <RotateCcw className="w-3 h-3" />
                            Reset Filter
                        </button>
                    )}
                </div>
            </div>

            {/* Table */}
            <div className="card overflow-hidden">
                {loading ? (
                    <div className="p-12 text-center text-sm text-[var(--text-muted)]">Memuat data lembur...</div>
                ) : filtered.length === 0 ? (
                    <div className="p-12 text-center">
                        <Clock4 className="w-10 h-10 text-[var(--text-muted)] mx-auto mb-2 opacity-40" />
                        <p className="text-sm text-[var(--text-muted)]">Tidak ada data lembur sesuai filter saat ini.</p>
                    </div>
                ) : (
                    <>
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead className="w-10">
                                        <button
                                            type="button"
                                            onClick={toggleSelectAllCurrentPage}
                                            className="p-1 rounded hover:bg-[var(--secondary)] text-[var(--text-muted)] hover:text-[var(--primary)] transition-colors"
                                            title={isAllCurrentPageSelected ? "Batalkan pilihan halaman ini" : "Pilih semua di halaman ini"}
                                        >
                                            {isAllCurrentPageSelected ? (
                                                <CheckSquare className="w-4 h-4 text-[var(--primary)]" />
                                            ) : (
                                                <Square className="w-4 h-4" />
                                            )}
                                        </button>
                                    </TableHead>
                                    <TableHead>Karyawan</TableHead>
                                    <TableHead>Sumber & Alur</TableHead>
                                    <TableHead>Tanggal & Jam</TableHead>
                                    <TableHead>Durasi</TableHead>
                                    <TableHead>Upah</TableHead>
                                    <TableHead>Status</TableHead>
                                    <TableHead className="text-right">Aksi</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {paginatedRequests.map((r) => {
                                    const isSelected = selectedIds.has(r.id);
                                    const isHrDirect = !r.assignedManagerId;
                                    const isAssigned = r.source === "manager_assigned";
                                    const needsHrAck = Boolean(r.assignedManagerId) && r.status !== "pending" && !r.hrAcknowledgedAt;
                                    const effHours = r.approvedHours ?? r.hours;

                                    return (
                                        <tr
                                            key={r.id}
                                            className={`border-b border-[var(--border)] transition-colors ${
                                                isSelected ? "bg-[var(--primary)]/5" : "hover:bg-[var(--secondary)]/30"
                                            }`}
                                        >
                                            <td className="px-4 py-3">
                                                <button
                                                    type="button"
                                                    onClick={() => toggleSelectOne(r.id)}
                                                    className="p-1 rounded hover:bg-[var(--secondary)] text-[var(--text-muted)] hover:text-[var(--primary)] transition-colors"
                                                >
                                                    {isSelected ? (
                                                        <CheckSquare className="w-4 h-4 text-[var(--primary)]" />
                                                    ) : (
                                                        <Square className="w-4 h-4" />
                                                    )}
                                                </button>
                                            </td>
                                            <td className="px-4 py-3">
                                                <p className="font-semibold text-[var(--text-primary)]">{r.employee?.name || r.employeeId}</p>
                                                <p className="text-xs text-[var(--text-muted)]">{r.employeeId}</p>
                                            </td>
                                            <td className="px-4 py-3">
                                                <span
                                                    className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                                                        isAssigned
                                                            ? "bg-sky-50 text-sky-700 border border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800"
                                                            : "bg-[var(--secondary)] text-[var(--text-secondary)]"
                                                    }`}
                                                >
                                                    {getOvertimeSourceLabel(r.source)}
                                                </span>
                                                <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                                                    {r.assignedManager?.name
                                                        ? `Atasan: ${stripGelar(r.assignedManager.name)}`
                                                        : "Tanpa atasan (Fallback HR)"}
                                                </p>
                                            </td>
                                            <td className="px-4 py-3 text-xs">
                                                <p className="font-medium text-[var(--text-primary)]">{formatDisplayDate(r.date)}</p>
                                                <p className="text-[var(--text-muted)]">
                                                    {formatDisplayTime(r.startTime)} - {formatDisplayTime(r.endTime)}
                                                </p>
                                            </td>
                                            <td className="px-4 py-3">
                                                <span className="font-bold text-[var(--text-primary)]">{effHours} jam</span>
                                                {r.approvedHours != null && r.approvedHours !== r.hours && (
                                                    <p className="text-[10px] text-[var(--text-muted)]">Diajukan: {r.hours} jam</p>
                                                )}
                                                {r.isHoliday && (
                                                    <span className="ml-1.5 inline-block px-1.5 py-0.5 text-[10px] rounded bg-orange-100 text-orange-700 font-semibold">
                                                        Libur
                                                    </span>
                                                )}
                                            </td>
                                            <td className="px-4 py-3 font-semibold text-xs text-emerald-700 dark:text-emerald-400">
                                                {r.overtimePay > 0 ? fmtCurrency(r.overtimePay) : "-"}
                                            </td>
                                            <td className="px-4 py-3 space-y-1">
                                                <div>
                                                    <span className={`badge ${STATUS_BADGE_CLASS[r.status] || "badge-warning"}`}>
                                                        {getOvertimeApprovalStatusLabel(r)}
                                                    </span>
                                                </div>
                                                <p
                                                    className={`text-[10px] font-medium ${
                                                        r.hrAcknowledgedAt
                                                            ? "text-emerald-600 dark:text-emerald-400"
                                                            : needsHrAck
                                                                ? "text-indigo-600 dark:text-indigo-400 font-semibold"
                                                                : "text-[var(--text-muted)]"
                                                    }`}
                                                >
                                                    {getOvertimeHrAcknowledgeLabel(r)}
                                                </p>
                                            </td>
                                            <td className="px-4 py-3 text-right">
                                                <div className="flex items-center justify-end gap-1">
                                                    <button
                                                        type="button"
                                                        onClick={() => openDetail(r)}
                                                        className="p-1.5 rounded-lg hover:bg-[var(--secondary)] text-[var(--text-secondary)]"
                                                        title="Lihat Detail"
                                                    >
                                                        <Eye className="w-4 h-4" />
                                                    </button>

                                                    {isHrDirect && r.status === "pending" && (
                                                        <>
                                                            <button
                                                                type="button"
                                                                onClick={() => void handleHrDecision(r, "approved")}
                                                                disabled={updating === r.id}
                                                                className="p-1.5 rounded-lg hover:bg-emerald-50 text-emerald-600"
                                                                title="Setujui Lembur"
                                                            >
                                                                <Check className="w-4 h-4" />
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => void handleHrDecision(r, "rejected")}
                                                                disabled={updating === r.id}
                                                                className="p-1.5 rounded-lg hover:bg-red-50 text-red-600"
                                                                title="Tolak Lembur"
                                                            >
                                                                <X className="w-4 h-4" />
                                                            </button>
                                                        </>
                                                    )}

                                                    {needsHrAck && (
                                                        <button
                                                            type="button"
                                                            onClick={() => void handleAcknowledge([r.id])}
                                                            disabled={acknowledgingId === r.id}
                                                            className="px-2 py-1 rounded-lg bg-indigo-50 text-indigo-700 hover:bg-indigo-100 text-[11px] font-semibold inline-flex items-center gap-1 dark:bg-indigo-950/50 dark:text-indigo-300"
                                                            title="Tandai Diketahui HR"
                                                        >
                                                            {acknowledgingId === r.id ? (
                                                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                                            ) : (
                                                                <CheckCheck className="w-3.5 h-3.5" />
                                                            )}
                                                            Diketahui
                                                        </button>
                                                    )}

                                                    <button
                                                        type="button"
                                                        onClick={() => void handleDelete(r)}
                                                        disabled={deletingId === r.id}
                                                        className="p-1.5 rounded-lg hover:bg-red-50 text-[var(--text-muted)] hover:text-red-600"
                                                        title="Hapus Catatan Lembur"
                                                    >
                                                        <Trash2 className="w-4 h-4" />
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </TableBody>
                        </Table>

                        <DataTablePagination
                            currentPage={currentPage}
                            totalPages={totalPages}
                            totalItems={filtered.length}
                            pageSize={pageSize}
                            onPageChange={setCurrentPage}
                            onPageSizeChange={setPageSize}
                            itemLabel="pengajuan lembur"
                        />
                    </>
                )}
            </div>

            {/* Bulk Action Bar */}
            <BulkActionBar
                selectedCount={activeSelectedCount}
                totalCount={filtered.length}
                allSelected={isAllFilteredSelected}
                onSelectAll={selectAllFiltered}
                onClearSelection={clearSelection}
                itemLabel="lembur"
                subtitle={
                    activeSelectedCount > 0
                        ? `${selectedPendingHrDirect.length} perlu ACC HR · ${selectedUnacknowledged.length} belum diketahui`
                        : undefined
                }
            >
                {selectedUnacknowledged.length > 0 && (
                    <button
                        type="button"
                        onClick={() => void handleAcknowledge(selectedUnacknowledged.map((r) => r.id))}
                        disabled={bulkProcessing || exportingFormat !== null}
                        className="btn btn-sm !bg-indigo-600 hover:!bg-indigo-700 !text-white !border-0 flex items-center gap-1.5"
                    >
                        {bulkProcessing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCheck className="w-3.5 h-3.5" />}
                        Tandai Diketahui ({selectedUnacknowledged.length})
                    </button>
                )}
                {selectedPendingHrDirect.length > 0 && (
                    <>
                        <button
                            type="button"
                            onClick={() => void handleBulkStatusUpdate("approved")}
                            disabled={bulkProcessing || exportingFormat !== null}
                            className="btn btn-sm !bg-emerald-600 hover:!bg-emerald-700 !text-white !border-0 flex items-center gap-1.5"
                        >
                            {bulkProcessing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                            Setujui ({selectedPendingHrDirect.length})
                        </button>
                        <button
                            type="button"
                            onClick={() => void handleBulkStatusUpdate("rejected")}
                            disabled={bulkProcessing || exportingFormat !== null}
                            className="btn btn-sm !bg-red-600 hover:!bg-red-700 !text-white !border-0 flex items-center gap-1.5"
                        >
                            {bulkProcessing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <X className="w-3.5 h-3.5" />}
                            Tolak ({selectedPendingHrDirect.length})
                        </button>
                    </>
                )}
                <button
                    type="button"
                    onClick={() => void handleExport("pdf", true)}
                    disabled={bulkProcessing || exportingFormat !== null}
                    className="btn btn-primary btn-sm flex items-center gap-1.5 disabled:opacity-60"
                >
                    {exportingFormat === "pdf" ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                        <Download className="w-3.5 h-3.5" />
                    )}
                    Ekspor PDF ({activeSelectedCount})
                </button>
                <button
                    type="button"
                    onClick={() => void handleExport("excel", true)}
                    disabled={bulkProcessing || exportingFormat !== null}
                    className="btn btn-secondary btn-sm flex items-center gap-1.5 border border-[var(--border)] disabled:opacity-60"
                >
                    {exportingFormat === "excel" ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                        <FileSpreadsheet className="w-3.5 h-3.5" />
                    )}
                    Ekspor Excel ({activeSelectedCount})
                </button>
            </BulkActionBar>

            {/* Detail Sheet */}
            <ResponsiveSheet
                isOpen={Boolean(selectedReq)}
                onClose={() => {
                    if (!updating && !acknowledgingId) setSelectedReq(null);
                }}
                title="Detail Lembur"
                description={
                    selectedReq
                        ? `${selectedReq.employee?.name || selectedReq.employeeId} (${selectedReq.employeeId})`
                        : undefined
                }
                size="lg"
                disableClose={Boolean(updating || acknowledgingId)}
                footer={
                    selectedReq ? (
                        canHrDecideSelected ? (
                            <div className="flex gap-2">
                                <button
                                    type="button"
                                    disabled={updating === selectedReq.id}
                                    onClick={() =>
                                        void handleHrDecision(selectedReq, "rejected", {
                                            decisionNote: decisionNoteInput,
                                        })
                                    }
                                    className="btn btn-danger flex-1"
                                >
                                    <X className="w-4 h-4" /> Tolak
                                </button>
                                <button
                                    type="button"
                                    disabled={updating === selectedReq.id || !isApprovedHoursValid}
                                    onClick={() =>
                                        void handleHrDecision(selectedReq, "approved", {
                                            approvedHours: approvedHoursInput,
                                            isHoliday: isHolidayInput,
                                            decisionNote: decisionNoteInput,
                                        })
                                    }
                                    className="btn btn-primary flex-1"
                                >
                                    <Check className="w-4 h-4" /> Setujui ({isApprovedHoursValid ? approvedHoursInput : 0} jam)
                                </button>
                            </div>
                        ) : canHrAckSelected ? (
                            <button
                                type="button"
                                disabled={acknowledgingId === selectedReq.id}
                                onClick={() => void handleAcknowledge([selectedReq.id])}
                                className="btn btn-primary w-full"
                            >
                                {acknowledgingId === selectedReq.id ? (
                                    <Loader2 className="w-4 h-4 animate-spin" />
                                ) : (
                                    <CheckCheck className="w-4 h-4" />
                                )}
                                Tandai Diketahui HR
                            </button>
                        ) : undefined
                    ) : undefined
                }
            >
                {selectedReq && (
                    <div className="space-y-4 text-sm">
                        <StepperTimeline steps={buildOvertimeStepperSteps(selectedReq)} />

                        <div className="grid grid-cols-2 gap-3 text-xs">
                            <div className="p-2.5 rounded-lg bg-[var(--secondary)]/50">
                                <p className="text-[var(--text-muted)]">Sumber</p>
                                <p className="font-semibold text-[var(--text-primary)] mt-0.5">
                                    {getOvertimeSourceLabel(selectedReq.source)}
                                </p>
                            </div>
                            <div className="p-2.5 rounded-lg bg-[var(--secondary)]/50">
                                <p className="text-[var(--text-muted)]">Atasan Langsung</p>
                                <p className="font-semibold text-[var(--text-primary)] mt-0.5">
                                    {selectedReq.assignedManager?.name
                                        ? stripGelar(selectedReq.assignedManager.name)
                                        : "Tidak ada (Fallback HR)"}
                                </p>
                            </div>
                            <div className="p-2.5 rounded-lg bg-[var(--secondary)]/50">
                                <p className="text-[var(--text-muted)]">Tanggal & Jam</p>
                                <p className="font-semibold text-[var(--text-primary)] mt-0.5">
                                    {formatDisplayDate(selectedReq.date)} · {formatDisplayTime(selectedReq.startTime)} - {formatDisplayTime(selectedReq.endTime)}
                                </p>
                            </div>
                            <div className="p-2.5 rounded-lg bg-[var(--secondary)]/50">
                                <p className="text-[var(--text-muted)]">Durasi &amp; Upah</p>
                                <p className="font-semibold text-[var(--text-primary)] mt-0.5">
                                    {selectedReq.approvedHours ?? selectedReq.hours} jam
                                    {selectedReq.workDaySystem ? ` · ${selectedReq.workDaySystem} hari kerja` : ""}
                                    {selectedReq.overtimePay > 0 ? ` · ${fmtCurrency(selectedReq.overtimePay)}` : ""}
                                </p>
                            </div>
                        </div>

                        <div className="p-3 rounded-lg bg-[var(--secondary)]/50 space-y-1">
                            <p className="text-xs font-semibold text-[var(--text-muted)]">Alasan / Pekerjaan</p>
                            <p className="text-xs text-[var(--text-primary)] whitespace-pre-wrap">{selectedReq.reason}</p>
                        </div>

                        {selectedReq.decisionNote && !canHrDecideSelected && (
                            <div className="p-3 rounded-lg border border-[var(--border)] space-y-1">
                                <p className="text-xs font-semibold text-[var(--text-muted)]">
                                    Catatan {stripGelar(selectedReq.decidedByNameSnapshot || "Peninjau")}
                                </p>
                                <p className="text-xs text-[var(--text-primary)]">{selectedReq.decisionNote}</p>
                            </div>
                        )}

                        {selectedReq.assignedManagerId && selectedReq.status === "pending" && (
                            <NoticeBox kind="info">
                                Pengajuan ini menjadi wewenang atasan langsung ({stripGelar(selectedReq.assignedManager?.name || selectedReq.assignedManagerId)}).
                                Admin HR dapat menandai diketahui setelah atasan memutuskan.
                            </NoticeBox>
                        )}

                        {selectedReq.hrAcknowledgedAt && (
                            <NoticeBox kind="success">
                                Sudah diketahui HR oleh {selectedReq.hrAcknowledgedByName || "Admin HR"}.
                            </NoticeBox>
                        )}

                        {canHrDecideSelected && (
                            <div className="space-y-3 pt-2 border-t border-[var(--border)]">
                                <div className="grid grid-cols-2 gap-3">
                                    <div className="form-group">
                                        <label className="form-label">Jam Disetujui</label>
                                        <input
                                            type="number"
                                            className="form-input"
                                            min={0.5}
                                            max={OVERTIME_MAX_APPROVE_HOURS}
                                            step={0.5}
                                            value={approvedHoursInput}
                                            onChange={(e) => setApprovedHoursInput(Number(e.target.value))}
                                        />
                                    </div>
                                    <div className="form-group flex flex-col justify-end">
                                        <label className="flex items-center gap-2 cursor-pointer text-xs font-medium pb-2.5">
                                            <input
                                                type="checkbox"
                                                checked={isHolidayInput}
                                                onChange={(e) => setIsHolidayInput(e.target.checked)}
                                                className="w-4 h-4 rounded accent-[var(--primary)]"
                                            />
                                            <span>Hari Libur / Istirahat</span>
                                        </label>
                                    </div>
                                </div>
                                {hrDecisionPasal26Eval && hrDecisionPasal26Eval.warnings.length > 0 && (
                                    <NoticeBox kind="warning">
                                        <ul className="list-disc pl-4 space-y-0.5">
                                            {hrDecisionPasal26Eval.warnings.map((msg) => (
                                                <li key={msg}>{msg}</li>
                                            ))}
                                        </ul>
                                    </NoticeBox>
                                )}
                                <div className="form-group">
                                    <label className="form-label">Catatan Keputusan (Opsional)</label>
                                    <textarea
                                        className="form-input min-h-[72px]"
                                        placeholder="Tambahkan catatan persetujuan atau alasan penolakan..."
                                        value={decisionNoteInput}
                                        onChange={(e) => setDecisionNoteInput(e.target.value)}
                                        maxLength={500}
                                    />
                                </div>
                            </div>
                        )}
                    </div>
                )}
            </ResponsiveSheet>
        </div>
    );
}

export default function DashboardOvertimePage() {
    return (
        <Suspense
            fallback={
                <div className="p-8 text-center">
                    <div className="spinner mx-auto mb-3" />
                    <p className="text-sm text-[var(--text-muted)]">Memuat data lembur...</p>
                </div>
            }
        >
            <DashboardOvertimeContent />
        </Suspense>
    );
}
