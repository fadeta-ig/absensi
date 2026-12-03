"use client";

import { useCallback, useEffect, useState, useMemo, useRef, Suspense } from "react";
import {
    AlertCircle,
    CalendarOff,
    CheckCircle,
    XCircle,
    Clock,
    Paperclip,
    Search,
    Eye,
    Calendar,
    Info,
    Check,
    X,
    LayoutDashboard,
    Loader2,
    CheckSquare,
    Square,
    RotateCcw,
    FileSpreadsheet,
    Trash2
} from "lucide-react";
import { formatIndonesianDate } from "@/lib/utils";
import { useToast } from "@/components/Toast";
import { useConfirm } from "@/components/ConfirmModal";
import DataTablePagination from "@/components/ui/DataTablePagination";
import BulkActionBar from "@/components/ui/BulkActionBar";
import { Table, TableHeader, TableBody, TableRow, TableHead } from "@/components/ui/table";
import { exportToExcel } from "@/lib/export";
import { getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import { useTablePagination } from "@/hooks/useTablePagination";
import { getThisMonthRange, getLastMonthRange, getThisYearRange, isRangeOverlapping } from "@/lib/datePresets";
import { getLeaveStatusLabel, getLeaveTypeLabel, LEAVE_TYPES, LEAVE_TYPE_SHORT_LABELS } from "@/lib/constants/leaveLabels";
import type { EmployeeLeaveBalance } from "@/lib/services/leaveBalanceService";

interface LeaveRequest {
    id: string;
    employeeId: string;
    employee?: { name: string; totalLeave: number; usedLeave: number };
    leaveBalance?: EmployeeLeaveBalance;
    type: string;
    startDate: string;
    endDate: string;
    workingDays?: number | null;
    reason: string;
    status: string;
    attachment?: string | null;
    attachmentUrl?: string | null;
    attachmentMime?: string | null;
    attachmentSize?: number | null;
    createdAt: string;
}

interface DeleteLeaveResponse {
    deleted: { id: string; employeeId: string; type: string; status: string };
    restoredAnnualDays: number;
    employeeQuota: {
        employeeId: string;
        totalLeave: number;
        usedLeave: number;
        remainingLeave: number;
    };
}

function LeaveManagementContent() {
    const toast = useToast();
    const confirm = useConfirm();
    const [leaves, setLeaves] = useState<LeaveRequest[]>([]);
    const [filterStatus, setFilterStatus] = useState("all");
    const [filterType, setFilterType] = useState("all");
    const [searchTerm, setSearchTerm] = useState("");
    const [startDate, setStartDate] = useState("");
    const [endDate, setEndDate] = useState("");
    const [datePreset, setDatePreset] = useState<"all" | "this_month" | "last_month" | "this_year" | "custom">("all");
    
    // Multi-select
    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
    const [bulkProcessing, setBulkProcessing] = useState(false);

    const [selectedLeave, setSelectedLeave] = useState<LeaveRequest | null>(null);
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [editStartDate, setEditStartDate] = useState("");
    const [editEndDate, setEditEndDate] = useState("");
    const [isUpdating, setIsUpdating] = useState(false);
    const [updatingId, setUpdatingId] = useState<string | null>(null);
    const [deletingId, setDeletingId] = useState<string | null>(null);
    const [initialLoading, setInitialLoading] = useState(true);
    const [loadError, setLoadError] = useState("");

    const fetchLeaves = useCallback(async () => {
        const r = await fetch("/api/leave", { cache: "no-store" });
        if (!r.ok) throw new Error(await getResponseErrorMessage(r, "Gagal memuat data cuti."));
        const d = await r.json();
        if (Array.isArray(d)) setLeaves(d);
    }, []);

    useEffect(() => {
        const loadInitialData = async () => {
            setInitialLoading(true);
            setLoadError("");
            try {
                await fetchLeaves();
            } catch (error) {
                reportClientError("LeaveManagementPage", "Gagal memuat data cuti", error);
                const message = error instanceof Error ? error.message : "Gagal memuat data cuti.";
                setLoadError(message);
                toast(message, "error");
            } finally {
                setInitialLoading(false);
            }
        };

        void loadInitialData();
    }, [fetchLeaves, toast]);

    const filtered = useMemo(() => {
        const normalizedSearch = searchTerm.trim().toLowerCase();
        return leaves.filter((l) => {
            const matchesStatus = filterStatus === "all" || l.status === filterStatus;
            const matchesType = filterType === "all" || l.type === filterType;
            const matchesSearch = !normalizedSearch ||
                Boolean(l.employee?.name.toLowerCase().includes(normalizedSearch)) ||
                l.employeeId.toLowerCase().includes(normalizedSearch) ||
                l.reason.toLowerCase().includes(normalizedSearch);
            const matchesDate = isRangeOverlapping(l.startDate, l.endDate, startDate || undefined, endDate || undefined);
            return matchesStatus && matchesType && matchesSearch && matchesDate;
        });
    }, [leaves, filterStatus, filterType, searchTerm, startDate, endDate]);

    // Pagination with URL sync, localStorage pageSize, and smart clamping
    const {
        currentPage,
        pageSize,
        setPage: setCurrentPage,
        setPageSize,
        resetPage,
    } = useTablePagination({
        storageKey: "leave",
        totalItems: filtered.length,
    });

    // Reset pagination to page 1 ONLY on explicit filter changes
    const prevFiltersRef = useRef({ filterStatus, filterType, searchTerm, startDate, endDate });
    useEffect(() => {
        const prev = prevFiltersRef.current;
        if (
            prev.filterStatus !== filterStatus ||
            prev.filterType !== filterType ||
            prev.searchTerm !== searchTerm ||
            prev.startDate !== startDate ||
            prev.endDate !== endDate
        ) {
            resetPage();
            prevFiltersRef.current = { filterStatus, filterType, searchTerm, startDate, endDate };
        }
    }, [filterStatus, filterType, searchTerm, startDate, endDate, resetPage]);

    const stats = useMemo(() => ({
        total: leaves.length,
        pending: leaves.filter(l => l.status === "pending").length,
        approved: leaves.filter(l => l.status === "approved").length,
        rejected: leaves.filter(l => l.status === "rejected").length,
    }), [leaves]);

    const totalPages = Math.ceil(filtered.length / pageSize) || 1;
    const paginatedLeaves = useMemo(() => {
        const start = (currentPage - 1) * pageSize;
        return filtered.slice(start, start + pageSize);
    }, [filtered, currentPage, pageSize]);

    // Selection helpers
    const isAllCurrentPageSelected = paginatedLeaves.length > 0 && paginatedLeaves.every(l => selectedIds.has(l.id));
    const isAllFilteredSelected = filtered.length > 0 && filtered.every(l => selectedIds.has(l.id));

    const selectedPendingLeaves = useMemo(() => {
        return leaves.filter(l => selectedIds.has(l.id) && l.status === "pending");
    }, [leaves, selectedIds]);

    const pendingLeavesCount = selectedPendingLeaves.length;
    const skippedLeavesCount = selectedIds.size - pendingLeavesCount;

    const toggleSelectAllCurrentPage = () => {
        const next = new Set(selectedIds);
        if (isAllCurrentPageSelected) {
            paginatedLeaves.forEach(l => next.delete(l.id));
        } else {
            paginatedLeaves.forEach(l => next.add(l.id));
        }
        setSelectedIds(next);
    };

    const selectAllFiltered = () => {
        const next = new Set(selectedIds);
        filtered.forEach(l => next.add(l.id));
        setSelectedIds(next);
    };

    const toggleSelectOne = (id: string) => {
        const next = new Set(selectedIds);
        if (next.has(id)) {
            next.delete(id);
        } else {
            next.add(id);
        }
        setSelectedIds(next);
    };

    const clearSelection = () => setSelectedIds(new Set());

    const handleOpenDetail = (l: LeaveRequest) => {
        setSelectedLeave(l);
        setEditStartDate(l.startDate.slice(0, 10));
        setEditEndDate(l.endDate.slice(0, 10));
        setIsModalOpen(true);
    };

    const doQuickAction = async (l: LeaveRequest, status: string) => {
        if (updatingId) return;
        setUpdatingId(l.id);
        try {
            // Approve/reject murni by ID: tanggal tidak dikirim ulang agar
            // tak terjegal validasi format (GET ISO vs PUT YYYY-MM-DD).
            const res = await fetch("/api/leave", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ id: l.id, status }),
            });
            if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Gagal memperbarui status cuti."));
            await fetchLeaves();
            toast(status === "approved" ? "Pengajuan cuti disetujui." : "Pengajuan cuti ditolak.", "success");
        } catch (error) {
            reportClientError("LeaveManagementPage", "Gagal memperbarui status cuti dari quick action", error, { leaveId: l.id, status });
            toast(error instanceof Error ? error.message : "Gagal memperbarui status cuti.", "error");
        } finally {
            setUpdatingId(null);
        }
    };

    const formatPeriodLabel = (start: string, end: string) => {
        const isSameDay = start.slice(0, 10) === end.slice(0, 10);
        return isSameDay
            ? formatIndonesianDate(start)
            : `${formatIndonesianDate(start)} s/d ${formatIndonesianDate(end)}`;
    };

    const handleQuickAction = (l: LeaveRequest, status: string) => {
        if (updatingId || deletingId) return;
        const periodLabel = formatPeriodLabel(l.startDate, l.endDate);
        const typeLabel = getLeaveTypeLabel(l.type, "full");
        const employeeName = l.employee?.name || l.employeeId;

        if (status === "rejected") {
            confirm({
                title: "Tolak Pengajuan Cuti?",
                message: `Pengajuan ${typeLabel} dari ${employeeName} (${periodLabel}) akan ditolak.`,
                confirmLabel: "Tolak Pengajuan",
                cancelLabel: "Batal",
                variant: "danger",
                onConfirm: () => {
                    void doQuickAction(l, status);
                },
            });
            return;
        }

        const quotaNote = l.type === "annual"
            ? " Kuota cuti tahunan karyawan akan otomatis berkurang sesuai hari kerja efektif."
            : " Jenis izin ini tidak mengurangi kuota cuti tahunan.";
        confirm({
            title: "Setujui Pengajuan Cuti?",
            message: `Pengajuan ${typeLabel} dari ${employeeName} (${periodLabel}) akan disetujui.${quotaNote}`,
            confirmLabel: "Setujui Pengajuan",
            cancelLabel: "Batal",
            variant: "info",
            onConfirm: () => {
                void doQuickAction(l, status);
            },
        });
    };

    const doDeleteLeave = async (l: LeaveRequest) => {
        if (deletingId) return;
        setDeletingId(l.id);
        try {
            const res = await fetch(`/api/leave?id=${encodeURIComponent(l.id)}`, {
                method: "DELETE",
            });
            if (!res.ok) {
                const message = await getResponseErrorMessage(res, "Gagal menghapus pengajuan cuti.");
                if (res.status === 404 || res.status === 409) {
                    await fetchLeaves().catch(() => undefined);
                    if (selectedLeave?.id === l.id) {
                        setIsModalOpen(false);
                        setSelectedLeave(null);
                    }
                }
                throw new Error(message);
            }
            const data: DeleteLeaveResponse = await res.json();
            const quota = data.employeeQuota;
            const deletedPendingAnnualDays = l.type === "annual" && l.status === "pending"
                ? getEffectiveDays(l)
                : 0;

            // Sinkronisasi state lokal langsung dari respons server tanpa refetch penuh.
            setLeaves((prev) =>
                prev
                    .filter((item) => item.id !== l.id)
                    .map((item) => {
                        if (!quota || item.employeeId !== quota.employeeId || !item.employee) return item;
                        const prevPending = item.leaveBalance?.pendingAnnualDays ?? 0;
                        const nextPending = Math.max(0, prevPending - deletedPendingAnnualDays);
                        const nextRemaining = Math.max(0, quota.totalLeave - quota.usedLeave);
                        return {
                            ...item,
                            employee: {
                                ...item.employee,
                                totalLeave: quota.totalLeave,
                                usedLeave: quota.usedLeave,
                            },
                            leaveBalance: {
                                totalLeave: quota.totalLeave,
                                usedLeave: quota.usedLeave,
                                pendingAnnualDays: nextPending,
                                remainingLeave: nextRemaining,
                                availableAnnualLeave: Math.max(0, nextRemaining - nextPending),
                            },
                        };
                    })
            );
            setSelectedIds((prev) => {
                if (!prev.has(l.id)) return prev;
                const next = new Set(prev);
                next.delete(l.id);
                return next;
            });
            if (selectedLeave?.id === l.id) {
                setIsModalOpen(false);
                setSelectedLeave(null);
            }

            if (data.restoredAnnualDays > 0) {
                toast(
                    `Cuti dihapus. Kuota cuti tahunan dikembalikan ${data.restoredAnnualDays} hari (sisa ${quota.remainingLeave} hari).`,
                    "success"
                );
            } else {
                toast("Pengajuan cuti berhasil dihapus permanen.", "success");
            }
        } catch (error) {
            reportClientError("LeaveManagementPage", "Gagal menghapus pengajuan cuti", error, { leaveId: l.id });
            toast(error instanceof Error ? error.message : "Gagal menghapus pengajuan cuti.", "error");
        } finally {
            setDeletingId(null);
        }
    };

    const handleDeleteLeave = (l: LeaveRequest) => {
        if (deletingId || updatingId || isUpdating) return;
        const periodLabel = formatPeriodLabel(l.startDate, l.endDate);
        const employeeLabel = l.employee?.name || l.employeeId;
        const isApprovedAnnual = l.status === "approved" && l.type === "annual";
        const isApproved = l.status === "approved";

        confirm({
            title: isApproved ? "Batalkan & Hapus Cuti?" : "Hapus Pengajuan Cuti?",
            message: isApprovedAnnual
                ? `Cuti tahunan ${employeeLabel} (${periodLabel}) akan dihapus permanen. Kuota cuti tahunan sesuai hari kerja efektif akan otomatis dikembalikan.`
                : `Pengajuan cuti ${getTypeLabel(l.type)} ${employeeLabel} (${periodLabel}) akan dihapus permanen dari sistem.`,
            confirmLabel: isApprovedAnnual ? "Ya, Hapus & Kembalikan Kuota" : "Ya, Hapus Permanen",
            cancelLabel: "Batal",
            variant: "danger",
            onConfirm: async () => {
                await doDeleteLeave(l);
            },
        });
    };

    const handleUpdate = async (id: string, status: string) => {
        setIsUpdating(true);
        try {
            const res = await fetch("/api/leave", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    id,
                    status,
                    startDate: editStartDate,
                    endDate: editEndDate,
                }),
            });
            if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Gagal memperbarui status cuti."));
            await fetchLeaves();
            setIsModalOpen(false);
            setSelectedLeave(null);
            toast(status === "approved" ? "Pengajuan cuti disetujui." : "Pengajuan cuti ditolak.", "success");
        } catch (error) {
            reportClientError("LeaveManagementPage", "Gagal memperbarui status cuti dari modal", error, { leaveId: id, status });
            toast(error instanceof Error ? error.message : "Gagal memperbarui status cuti.", "error");
        } finally {
            setIsUpdating(false);
        }
    };

    const handleBulkStatusUpdate = async (status: "approved" | "rejected") => {
        if (bulkProcessing) return;
        if (selectedPendingLeaves.length === 0) {
            toast("Tidak ada pengajuan cuti berstatus menunggu yang dipilih.", "warning");
            return;
        }

        const actionWord = status === "approved" ? "disetujui" : "ditolak";
        const actionTitle = status === "approved" ? "Setujui Cuti Massal?" : "Tolak Cuti Massal?";

        confirm({
            title: actionTitle,
            message: `Sebanyak ${pendingLeavesCount} pengajuan cuti akan ${actionWord}.${skippedLeavesCount > 0 ? ` (${skippedLeavesCount} pengajuan yang sudah diproses akan dilewati).` : ""}`,
            confirmLabel: status === "approved" ? "Ya, Setujui Semua" : "Ya, Tolak Semua",
            variant: status === "approved" ? "info" : "danger",
            onConfirm: async () => {
                setBulkProcessing(true);
                try {
                    const res = await fetch("/api/leave", {
                        method: "PUT",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                            ids: selectedPendingLeaves.map((item) => item.id),
                            status,
                        }),
                    });
                    if (!res.ok) {
                        throw new Error(await getResponseErrorMessage(res, "Gagal memproses persetujuan cuti massal."));
                    }
                    const outcome = await res.json();
                    const succeededIds: string[] = Array.isArray(outcome?.succeededIds) ? outcome.succeededIds : [];
                    const failedList: Array<{ id: string; error: string }> = Array.isArray(outcome?.failed) ? outcome.failed : [];
                    const failedCount = failedList.length;

                    await fetchLeaves();
                    setSelectedIds((prev) => {
                        const next = new Set(prev);
                        succeededIds.forEach((id) => next.delete(id));
                        return next;
                    });
                    if (failedCount === 0) {
                        toast(`${succeededIds.length} pengajuan cuti berhasil ${actionWord}.`, "success");
                    } else {
                        const firstReason = failedList[0]?.error ? ` (${failedList[0].error})` : "";
                        toast(`${succeededIds.length} cuti berhasil ${actionWord}, ${failedCount} gagal diproses${firstReason}.`, "error");
                    }
                } catch (error) {
                    reportClientError("LeaveManagementPage", "Gagal memproses persetujuan cuti massal", error);
                    toast(error instanceof Error ? error.message : "Sebagian proses cuti massal gagal diperbarui.", "error");
                } finally {
                    setBulkProcessing(false);
                }
            },
        });
    };

    const handleBulkExportExcel = () => {
        const targetList = leaves.filter(l => selectedIds.has(l.id));
        if (targetList.length === 0) return;

        const data = targetList.map(l => ({
            employeeId: l.employeeId,
            name: l.employee?.name || l.employeeId,
            type: getTypeLabel(l.type),
            startDate: l.startDate,
            endDate: l.endDate,
            duration: `${getEffectiveDays(l)} hari`,
            reason: l.reason,
            status: getStatusInfo(l.status).label,
            createdAt: new Date(l.createdAt).toLocaleDateString("id-ID")
        }));

        exportToExcel(
            data,
            [
                { key: "employeeId", label: "NIP" },
                { key: "name", label: "Nama Karyawan" },
                { key: "type", label: "Jenis Cuti/Izin" },
                { key: "startDate", label: "Tgl Mulai" },
                { key: "endDate", label: "Tgl Selesai" },
                { key: "duration", label: "Durasi" },
                { key: "reason", label: "Alasan" },
                { key: "status", label: "Status" },
                { key: "createdAt", label: "Tgl Pengajuan" }
            ],
            `Data_Cuti_Export_${new Date().toISOString().slice(0, 10)}`,
            "Cuti"
        );
        toast(`${targetList.length} data cuti berhasil diekspor ke Excel.`, "success");
    };

    const getTypeLabel = (t: string) => getLeaveTypeLabel(t, "short");

    const getStatusInfo = (s: string) => {
        const label = getLeaveStatusLabel(s);
        switch (s) {
            case "approved": return { label, badge: "badge-success", icon: CheckCircle };
            case "rejected": return { label, badge: "badge-error", icon: XCircle };
            default: return { label, badge: "badge-warning", icon: Clock };
        }
    };

    const calculateDays = (start: string, end: string) => {
        if (!start || !end) return 0;
        const s = new Date(`${start.slice(0, 10)}T00:00:00Z`).getTime();
        const e = new Date(`${end.slice(0, 10)}T00:00:00Z`).getTime();
        if (Number.isNaN(s) || Number.isNaN(e) || e < s) return 0;
        return Math.round((e - s) / (1000 * 60 * 60 * 24)) + 1;
    };

    const getEffectiveDays = (l: Pick<LeaveRequest, "startDate" | "endDate" | "workingDays">) =>
        typeof l.workingDays === "number" && l.workingDays >= 0
            ? l.workingDays
            : calculateDays(l.startDate, l.endDate);

    const openAttachment = (leave: LeaveRequest) => {
        if (leave.attachmentUrl) {
            window.open(leave.attachmentUrl, "_blank", "noopener,noreferrer");
            return;
        }
        if (leave.attachment) {
            const win = window.open();
            if (win) {
                win.document.write(`<iframe src="${leave.attachment}" frameborder="0" style="border:0; top:0; left:0; bottom:0; right:0; width:100%; height:100%;" allowfullscreen></iframe>`);
            }
        }
    };

    const statsConfig = [
        { label: "Total Pengajuan", value: stats.total, icon: LayoutDashboard, color: "text-[var(--primary)]", bg: "bg-[var(--primary)]/10" },
        { label: "Menunggu", value: stats.pending, icon: Clock, color: "text-orange-600", bg: "bg-orange-500/10", highlight: stats.pending > 0 },
        { label: "Disetujui", value: stats.approved, icon: CheckCircle, color: "text-green-600", bg: "bg-green-500/10" },
        { label: "Ditolak", value: stats.rejected, icon: XCircle, color: "text-red-600", bg: "bg-red-500/10" },
    ];

    const applyDatePreset = (preset: "all" | "this_month" | "last_month" | "this_year") => {
        setDatePreset(preset);
        if (preset === "all") {
            setStartDate("");
            setEndDate("");
        } else if (preset === "this_month") {
            const range = getThisMonthRange();
            setStartDate(range.start);
            setEndDate(range.end);
        } else if (preset === "last_month") {
            const range = getLastMonthRange();
            setStartDate(range.start);
            setEndDate(range.end);
        } else if (preset === "this_year") {
            const range = getThisYearRange();
            setStartDate(range.start);
            setEndDate(range.end);
        }
    };

    const resetFilters = () => {
        setSearchTerm("");
        setFilterStatus("all");
        setFilterType("all");
        setStartDate("");
        setEndDate("");
        setDatePreset("all");
    };

    const hasActiveFilters = Boolean(
        searchTerm ||
        filterStatus !== "all" ||
        filterType !== "all" ||
        startDate ||
        endDate
    );

    const activeFilterCount = [
        Boolean(searchTerm),
        filterStatus !== "all",
        filterType !== "all",
        Boolean(startDate || endDate),
    ].filter(Boolean).length;

    return (
        <div className="space-y-6 animate-[fadeIn_0.5s_ease]">
            {/* Header */}
            <div className="flex items-center justify-between flex-wrap gap-3">
                <div>
                    <h1 className="text-xl font-bold text-[var(--text-primary)] flex items-center gap-2">
                        <CalendarOff className="w-5 h-5 text-[var(--primary)]" />
                        Manajemen Cuti
                    </h1>
                    <p className="text-sm text-[var(--text-muted)] mt-1">Kelola dan tinjau pengajuan cuti karyawan</p>
                </div>
            </div>

            {loadError && (
                <div className="flex items-start gap-2 rounded-lg border border-[var(--destructive)]/30 bg-[var(--destructive)]/10 p-3 text-sm text-[var(--destructive)]">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{loadError}</span>
                </div>
            )}

            {/* Stats Grid */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {statsConfig.map((s) => {
                    const Icon = s.icon;
                    return (
                        <div key={s.label} className={`card p-4 ${s.highlight ? "ring-2 ring-orange-400" : ""}`}>
                            <div className="flex items-center gap-3">
                                <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${s.bg}`}>
                                    <Icon className={`w-5 h-5 ${s.color}`} />
                                </div>
                                <div>
                                    <p className="text-[10px] font-semibold text-[var(--text-muted)] uppercase tracking-wider">{s.label}</p>
                                    <h3 className="text-xl font-bold text-[var(--text-primary)]">{s.value}</h3>
                                </div>
                            </div>
                        </div>
                    );
                })}
            </div>

            {/* Filter Bar */}
            <div className="card p-4 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
                    {/* Search */}
                    <div className="relative sm:col-span-2 lg:col-span-4">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-muted)]" />
                        <input
                            type="text"
                            className="form-input pl-10 w-full"
                            placeholder="Cari nama, NIP, atau alasan cuti..."
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                        />
                    </div>
                    {/* Status */}
                    <div className="lg:col-span-2">
                        <select
                            className="form-select w-full"
                            value={filterStatus}
                            onChange={(e) => setFilterStatus(e.target.value)}
                        >
                            <option value="all">Semua Status</option>
                            <option value="pending">Menunggu</option>
                            <option value="approved">Disetujui</option>
                            <option value="rejected">Ditolak</option>
                        </select>
                    </div>
                    {/* Type */}
                    <div className="lg:col-span-2">
                        <select
                            className="form-select w-full"
                            value={filterType}
                            onChange={(e) => setFilterType(e.target.value)}
                        >
                            <option value="all">Semua Tipe Cuti</option>
                            {LEAVE_TYPES.map((leaveType) => (
                                <option key={leaveType} value={leaveType}>
                                    {LEAVE_TYPE_SHORT_LABELS[leaveType]}
                                </option>
                            ))}
                        </select>
                    </div>
                    {/* Date Inputs */}
                    <div className="flex items-center gap-1.5 sm:col-span-2 lg:col-span-4">
                        <div className="relative flex-1">
                            <input
                                type="date"
                                className="form-input text-xs w-full"
                                value={startDate}
                                onChange={(e) => { setStartDate(e.target.value); setDatePreset("custom"); }}
                                title="Tanggal Mulai"
                            />
                        </div>
                        <span className="text-xs text-[var(--text-muted)] shrink-0">s/d</span>
                        <div className="relative flex-1">
                            <input
                                type="date"
                                className="form-input text-xs w-full"
                                value={endDate}
                                onChange={(e) => { setEndDate(e.target.value); setDatePreset("custom"); }}
                                title="Tanggal Selesai"
                            />
                        </div>
                    </div>
                </div>

                {/* Secondary Row: Quick Date Presets & Reset */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--border)]">
                    <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-medium text-[var(--text-muted)] mr-1 flex items-center gap-1">
                            <Calendar className="w-3.5 h-3.5" />
                            Periode:
                        </span>
                        {[
                            { key: "all", label: "Semua" },
                            { key: "this_month", label: "Bulan Ini" },
                            { key: "last_month", label: "Bulan Lalu" },
                            { key: "this_year", label: "Tahun Ini" },
                        ].map((preset) => (
                            <button
                                key={preset.key}
                                type="button"
                                onClick={() => applyDatePreset(preset.key as "all" | "this_month" | "last_month" | "this_year")}
                                className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                                    datePreset === preset.key
                                        ? "bg-[var(--primary)] text-white shadow-sm"
                                        : "bg-[var(--secondary)]/50 text-[var(--text-secondary)] hover:bg-[var(--secondary)]"
                                }`}
                            >
                                {preset.label}
                            </button>
                        ))}
                    </div>

                    <div className="flex items-center gap-3">
                        {activeFilterCount > 0 && (
                            <span className="text-xs font-medium text-[var(--primary)] bg-[var(--primary)]/10 px-2.5 py-0.5 rounded-full">
                                {activeFilterCount} filter aktif
                            </span>
                        )}
                        {hasActiveFilters && (
                            <button
                                type="button"
                                onClick={resetFilters}
                                className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--primary)] transition-colors"
                            >
                                <RotateCcw className="w-3.5 h-3.5" />
                                Reset Filter
                            </button>
                        )}
                    </div>
                </div>
            </div>

            {/* Table */}
            <div className="card overflow-hidden">
                <Table>
                    <TableHeader>
                        <TableRow>
                            <TableHead className="w-10 text-center">
                                <button
                                    type="button"
                                    onClick={toggleSelectAllCurrentPage}
                                    className="text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors p-0.5"
                                    title={isAllCurrentPageSelected ? "Batalkan halaman ini" : "Pilih halaman ini"}
                                >
                                    {isAllCurrentPageSelected ? (
                                        <CheckSquare className="w-4 h-4 text-[var(--primary)]" />
                                    ) : (
                                        <Square className="w-4 h-4" />
                                    )}
                                </button>
                            </TableHead>
                            <TableHead>Karyawan</TableHead>
                            <TableHead>Jenis Cuti/Izin</TableHead>
                            <TableHead>Periode</TableHead>
                            <TableHead className="text-center">Durasi</TableHead>
                            <TableHead>Sisa Kuota Cuti</TableHead>
                            <TableHead className="hidden lg:table-cell">Alasan</TableHead>
                            <TableHead>Status</TableHead>
                            <TableHead className="text-right">Aksi</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                            {initialLoading ? (
                                <tr>
                                    <td colSpan={9} className="text-center py-12 text-sm text-[var(--text-muted)]">
                                        <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-[var(--primary)] opacity-60" />
                                        Memuat pengajuan cuti...
                                    </td>
                                </tr>
                            ) : filtered.length === 0 ? (
                                <tr>
                                    <td colSpan={9} className="text-center py-10 text-sm text-[var(--text-muted)]">
                                        Tidak ada pengajuan cuti yang cocok
                                    </td>
                                </tr>
                            ) : (
                                paginatedLeaves.map((l) => {
                                    const info = getStatusInfo(l.status);
                                    const StatusIcon = info.icon;
                                    const days = getEffectiveDays(l);
                                    const isSelected = selectedIds.has(l.id);
                                    const remainingQuota = l.leaveBalance
                                        ? l.leaveBalance.remainingLeave
                                        : l.employee
                                            ? Math.max(0, l.employee.totalLeave - l.employee.usedLeave)
                                            : null;
                                    const pendingAnnual = l.leaveBalance?.pendingAnnualDays ?? 0;

                                    return (
                                        <tr key={l.id} className={isSelected ? "bg-[var(--primary)]/5" : undefined}>
                                            <td className="text-center">
                                                <button
                                                    type="button"
                                                    onClick={() => toggleSelectOne(l.id)}
                                                    className="text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors p-0.5"
                                                >
                                                    {isSelected ? (
                                                        <CheckSquare className="w-4 h-4 text-[var(--primary)]" />
                                                    ) : (
                                                        <Square className="w-4 h-4" />
                                                    )}
                                                </button>
                                            </td>
                                            <td>
                                                <div className="flex items-center gap-2.5">
                                                    <div className="w-7 h-7 rounded-full bg-[var(--primary)] text-white flex items-center justify-center text-[10px] font-bold shrink-0">
                                                        {l.employee?.name?.charAt(0) || "?"}
                                                    </div>
                                                    <div>
                                                        <p className="font-semibold text-xs text-[var(--text-primary)]">{l.employee?.name || "Karyawan"}</p>
                                                        <p className="font-mono text-[10px] text-[var(--text-muted)]">{l.employeeId}</p>
                                                    </div>
                                                </div>
                                            </td>
                                            <td>
                                                <span className="badge badge-info text-[10px]">{getTypeLabel(l.type)}</span>
                                            </td>
                                            <td className="text-xs">
                                                <div className="font-medium text-[var(--text-primary)]">{formatIndonesianDate(l.startDate)}</div>
                                                {l.startDate.slice(0, 10) !== l.endDate.slice(0, 10) && (
                                                    <div className="text-[10px] text-[var(--text-muted)]">s/d {formatIndonesianDate(l.endDate)}</div>
                                                )}
                                            </td>
                                            <td className="text-center">
                                                <span className="px-2 py-0.5 rounded-full bg-[var(--secondary)] text-[var(--text-secondary)] font-semibold text-xs">
                                                    {days} Hari
                                                </span>
                                            </td>
                                            <td>
                                                {remainingQuota !== null ? (
                                                    <div className="flex flex-col items-start gap-0.5">
                                                        <span
                                                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                                                                remainingQuota <= 0
                                                                    ? "bg-red-100 text-red-700 border border-red-200"
                                                                    : remainingQuota <= 3
                                                                    ? "bg-amber-100 text-amber-700 border border-amber-200"
                                                                    : "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                                            }`}
                                                        >
                                                            Sisa {remainingQuota} Hari
                                                        </span>
                                                        {pendingAnnual > 0 && (
                                                            <span className="text-[10px] text-[var(--text-muted)]">
                                                                {pendingAnnual} hari menunggu
                                                            </span>
                                                        )}
                                                    </div>
                                                ) : (
                                                    <span className="text-[10px] text-[var(--text-muted)]">-</span>
                                                )}
                                            </td>
                                            <td className="hidden lg:table-cell text-xs text-[var(--text-secondary)] max-w-[200px]">
                                                <p className="truncate" title={l.reason}>{l.reason}</p>
                                                {(l.attachmentUrl || l.attachment) && (
                                                    <button
                                                        onClick={() => openAttachment(l)}
                                                        className="inline-flex items-center gap-1 text-[10px] text-[var(--primary)] hover:underline mt-0.5"
                                                    >
                                                        <Paperclip className="w-3 h-3" /> Bukti Terlampir
                                                    </button>
                                                )}
                                            </td>
                                            <td>
                                                <span className={`badge ${info.badge} flex items-center gap-1 w-fit`}>
                                                    <StatusIcon className="w-3 h-3" />
                                                    {info.label}
                                                </span>
                                            </td>
                                            <td className="text-right">
                                                <div className="flex items-center justify-end gap-1">
                                                    {l.status === "pending" && (
                                                        <>
                                                            {(() => {
                                                                const busy = updatingId === l.id;
                                                                const quotaHabis = l.type === "annual" && remainingQuota !== null && remainingQuota <= 0;
                                                                return (
                                                                    <>
                                                                        <button
                                                                            onClick={() => handleQuickAction(l, "approved")}
                                                                            disabled={busy || quotaHabis}
                                                                            className="btn btn-ghost btn-sm !p-1.5 text-emerald-600 hover:!bg-emerald-50 disabled:opacity-40 min-w-[44px] min-h-[44px] inline-flex items-center justify-center"
                                                                            title={quotaHabis ? "Kuota cuti tahunan karyawan sudah habis (0 hari)." : "Setujui Pengajuan"}
                                                                            aria-label={`Setujui cuti ${l.employee?.name || l.employeeId}`}
                                                                        >
                                                                            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                                                                        </button>
                                                                        <button
                                                                            onClick={() => handleQuickAction(l, "rejected")}
                                                                            disabled={busy}
                                                                            className="btn btn-ghost btn-sm !p-1.5 text-red-600 hover:!bg-red-50 disabled:opacity-40 min-w-[44px] min-h-[44px] inline-flex items-center justify-center"
                                                                            title="Tolak Cuti"
                                                                            aria-label={`Tolak cuti ${l.employee?.name || l.employeeId}`}
                                                                        >
                                                                            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <X className="w-3.5 h-3.5" />}
                                                                        </button>
                                                                    </>
                                                                );
                                                            })()}
                                                        </>
                                                    )}
                                                    {l.status === "approved" && (
                                                        <button
                                                            type="button"
                                                            onClick={() => handleDeleteLeave(l)}
                                                            disabled={Boolean(deletingId || updatingId)}
                                                            className="btn btn-ghost btn-sm !p-1.5 text-red-600 hover:!bg-red-50 disabled:opacity-40 min-w-[44px] min-h-[44px] inline-flex items-center justify-center"
                                                            title={
                                                                l.type === "annual"
                                                                    ? "Batalkan & hapus permanen cuti (kuota tahunan dikembalikan)"
                                                                    : "Batalkan & hapus permanen cuti"
                                                            }
                                                            aria-label={`Batalkan dan hapus cuti ${l.employee?.name || l.employeeId}`}
                                                        >
                                                            {deletingId === l.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                                                        </button>
                                                    )}
                                                    <button
                                                        type="button"
                                                        onClick={() => handleOpenDetail(l)}
                                                        className="btn btn-ghost btn-sm !p-1.5"
                                                        title="Lihat Detail"
                                                        aria-label={`Lihat detail cuti ${l.employee?.name || l.employeeId}`}
                                                    >
                                                        <Eye className="w-3.5 h-3.5" />
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })
                            )}
                        </TableBody>
                    </Table>

                {/* Pagination */}
                <DataTablePagination
                    currentPage={currentPage}
                    totalPages={totalPages}
                    totalItems={filtered.length}
                    pageSize={pageSize}
                    onPageChange={setCurrentPage}
                    onPageSizeChange={setPageSize}
                    itemLabel="pengajuan cuti"
                />
            </div>

            {/* Floating Bulk Action Bar */}
            <BulkActionBar
                selectedCount={selectedIds.size}
                totalCount={filtered.length}
                allSelected={isAllFilteredSelected}
                onSelectAll={selectAllFiltered}
                onClearSelection={clearSelection}
                itemLabel="pengajuan"
                subtitle={
                    selectedIds.size > 0
                        ? `${pendingLeavesCount} menunggu konfirmasi${skippedLeavesCount > 0 ? `, ${skippedLeavesCount} sudah diproses` : ""}`
                        : undefined
                }
            >
                <button
                    type="button"
                    onClick={() => handleBulkStatusUpdate("approved")}
                    disabled={bulkProcessing || pendingLeavesCount === 0}
                    className="btn btn-success btn-sm flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
                    title={pendingLeavesCount === 0 ? "Pilih minimal 1 pengajuan berstatus menunggu" : `Setujui ${pendingLeavesCount} pengajuan cuti`}
                >
                    {bulkProcessing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                    Setujui {pendingLeavesCount > 0 ? `(${pendingLeavesCount} Pending)` : "Terpilih"}
                </button>
                <button
                    type="button"
                    onClick={() => handleBulkStatusUpdate("rejected")}
                    disabled={bulkProcessing || pendingLeavesCount === 0}
                    className="btn btn-danger btn-sm flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
                    title={pendingLeavesCount === 0 ? "Pilih minimal 1 pengajuan berstatus menunggu" : `Tolak ${pendingLeavesCount} pengajuan cuti`}
                >
                    {bulkProcessing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <X className="w-3.5 h-3.5" />}
                    Tolak {pendingLeavesCount > 0 ? `(${pendingLeavesCount} Pending)` : "Terpilih"}
                </button>
                <button
                    type="button"
                    onClick={handleBulkExportExcel}
                    className="btn btn-secondary btn-sm flex items-center gap-1.5 border border-[var(--border)]"
                >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    Ekspor Excel ({selectedIds.size})
                </button>
            </BulkActionBar>

            {/* Detail Modal with Partial Approval */}
            {isModalOpen && selectedLeave && (
                <div className="modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) setIsModalOpen(false); }}>
                    <div className="modal-content !max-w-lg !p-0 overflow-hidden flex flex-col" onClick={(e) => e.stopPropagation()}>
                        <div className="bg-[var(--primary)] p-6 text-white shrink-0">
                            <div className="flex justify-between items-start">
                                <div className="space-y-1">
                                    <p className="text-[10px] font-semibold uppercase tracking-widest opacity-70">Detail Pengajuan Cuti</p>
                                    <h2 className="text-xl font-bold">{selectedLeave.employee?.name}</h2>
                                    <p className="text-sm opacity-80">{selectedLeave.employeeId} • {getTypeLabel(selectedLeave.type)}</p>
                                </div>
                                <button onClick={() => setIsModalOpen(false)} className="w-8 h-8 flex items-center justify-center rounded-lg bg-[var(--card)]/10 hover:bg-[var(--card)]/20 transition-colors">
                                    <X className="w-4 h-4" />
                                </button>
                            </div>
                        </div>

                        <div className="p-6 space-y-5 overflow-y-auto flex-1">
                            <div className="flex items-center justify-between">
                                <span className="form-label">Status Saat Ini</span>
                                <span className={`badge ${getStatusInfo(selectedLeave.status).badge} flex items-center gap-1`}>
                                    {(() => { const Icon = getStatusInfo(selectedLeave.status).icon; return <Icon className="w-3 h-3" />; })()}
                                    {getStatusInfo(selectedLeave.status).label}
                                </span>
                            </div>

                            <div className="bg-[var(--secondary)]/30 p-4 rounded-lg border border-[var(--border)] border-dashed space-y-3">
                                <div className="flex items-center justify-between">
                                    <p className="text-[10px] font-bold text-[var(--text-muted)] uppercase flex items-center gap-1.5">
                                        <Calendar className="w-3 h-3" /> Permohonan Karyawan
                                    </p>
                                    <span className="text-[10px] font-bold text-[var(--text-muted)]">
                                        {getEffectiveDays(selectedLeave)} Hari
                                    </span>
                                </div>
                                <div className="grid grid-cols-2 gap-4">
                                    <div>
                                        <p className="text-[10px] text-[var(--text-muted)]">Tanggal Mulai</p>
                                        <p className="text-xs font-semibold">{formatIndonesianDate(selectedLeave.startDate)}</p>
                                    </div>
                                    <div>
                                        <p className="text-[10px] text-[var(--text-muted)]">Tanggal Selesai</p>
                                        <p className="text-xs font-semibold">{formatIndonesianDate(selectedLeave.endDate)}</p>
                                    </div>
                                </div>
                            </div>

                            <div className="bg-[var(--primary)]/5 p-4 rounded-lg border border-[var(--primary)]/20 space-y-3">
                                <p className="text-[10px] font-bold text-[var(--primary)] uppercase flex items-center gap-1.5">
                                    <CheckCircle className="w-3 h-3" /> Periode Realisasi (Partial Approval)
                                </p>
                                <div className="grid grid-cols-2 gap-3">
                                    <div>
                                        <label className="text-[10px] text-[var(--text-muted)] mb-1 block uppercase font-medium">Ubah Mulai</label>
                                        <input
                                            type="date"
                                            className="form-input text-xs"
                                            value={editStartDate}
                                            onChange={(e) => setEditStartDate(e.target.value)}
                                            readOnly={selectedLeave.status !== "pending"}
                                        />
                                    </div>
                                    <div>
                                        <label className="text-[10px] text-[var(--text-muted)] mb-1 block uppercase font-medium">Ubah Selesai</label>
                                        <input
                                            type="date"
                                            className="form-input text-xs"
                                            value={editEndDate}
                                            onChange={(e) => setEditEndDate(e.target.value)}
                                            readOnly={selectedLeave.status !== "pending"}
                                        />
                                    </div>
                                </div>
                                <div className="flex items-center justify-between pt-2 border-t border-[var(--primary)]/10">
                                    <span className="text-xs font-medium text-[var(--text-secondary)]">Durasi Disetujui</span>
                                    <span className="text-lg font-bold text-[var(--primary)]">{calculateDays(editStartDate, editEndDate)} Hari</span>
                                </div>
                                {selectedLeave.status === "pending" && (
                                    <p className="text-[10px] text-[var(--text-muted)] flex items-center gap-1 italic">
                                        <Info className="w-3 h-3 text-[var(--primary)]" /> Anda dapat mengubah tanggal di atas jika cuti disetujui sebagian.
                                    </p>
                                )}
                            </div>

                            <div>
                                <p className="form-label mb-2">Alasan Pengajuan</p>
                                <p className="text-sm text-[var(--text-secondary)] bg-[var(--card)] p-3 rounded-lg border border-[var(--border)] min-h-[60px]">
                                    {selectedLeave.reason}
                                </p>
                            </div>

                            {(selectedLeave.attachmentUrl || selectedLeave.attachment) && (
                                <div className="flex items-center justify-between p-3 bg-blue-500/5 rounded-lg border border-blue-500/10">
                                    <div className="flex items-center gap-2.5">
                                        <Paperclip className="w-4 h-4 text-blue-600" />
                                        <div>
                                            <p className="text-xs font-semibold text-[var(--text-primary)]">Dokumen Bukti</p>
                                            <p className="text-[10px] text-[var(--text-muted)]">Lampiran surat dokter / dokumen</p>
                                        </div>
                                    </div>
                                    <button
                                        onClick={() => openAttachment(selectedLeave)}
                                        className="btn btn-sm text-blue-600 bg-blue-500/10 hover:bg-blue-500/20"
                                    >
                                        Buka Lampiran
                                    </button>
                                </div>
                            )}

                            {selectedLeave.employee && (() => {
                                const modalTotal = selectedLeave.leaveBalance?.totalLeave ?? selectedLeave.employee.totalLeave;
                                const modalRemaining = selectedLeave.leaveBalance?.remainingLeave ?? Math.max(0, selectedLeave.employee.totalLeave - selectedLeave.employee.usedLeave);
                                const modalPending = selectedLeave.leaveBalance?.pendingAnnualDays ?? 0;
                                return (
                                    <div className="space-y-2">
                                        <div className="flex items-center justify-between p-3 bg-[var(--primary)]/5 rounded-lg border border-[var(--primary)]/10">
                                            <div>
                                                <span className="text-xs font-medium text-[var(--text-secondary)]">Sisa Kuota Cuti Tahunan</span>
                                                {modalPending > 0 && (
                                                    <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                                                        {modalPending} hari cuti tahunan sedang menunggu persetujuan.
                                                    </p>
                                                )}
                                            </div>
                                            <span className="text-sm font-bold text-[var(--primary)]">
                                                {modalRemaining} / {modalTotal} Hari
                                            </span>
                                        </div>
                                        {selectedLeave.status === "pending" &&
                                            selectedLeave.type === "annual" &&
                                            modalRemaining <= 0 && (
                                                <p className="text-xs text-[var(--destructive-text)] font-medium">
                                                    Sisa kuota cuti tahunan karyawan sudah habis (0 hari), sehingga pengajuan ini tidak dapat disetujui.
                                                </p>
                                            )}
                                        {selectedLeave.status === "approved" && selectedLeave.type === "annual" && (
                                            <p className="text-xs text-[var(--text-muted)] flex items-start gap-1.5">
                                                <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[var(--primary)]" />
                                                <span>Menghapus permanen cuti ini akan otomatis mengembalikan kuota cuti tahunan sesuai hari kerja efektif.</span>
                                            </p>
                                        )}
                                    </div>
                                );
                            })()}
                        </div>

                        <div className="p-6 border-t border-[var(--border)] bg-[var(--secondary)]/50 shrink-0">
                            {selectedLeave.status === "pending" ? (
                                <div className="flex gap-3">
                                    <button
                                        type="button"
                                        disabled={isUpdating || Boolean(deletingId)}
                                        onClick={() => handleUpdate(selectedLeave.id, "rejected")}
                                        className="btn btn-danger flex-1"
                                    >
                                        {isUpdating ? <Loader2 className="w-4 h-4 animate-spin" /> : <X className="w-4 h-4" />}
                                        Tolak
                                    </button>
                                    <button
                                        type="button"
                                        disabled={
                                            isUpdating ||
                                            Boolean(deletingId) ||
                                            (selectedLeave.type === "annual" &&
                                                Boolean(selectedLeave.leaveBalance || selectedLeave.employee) &&
                                                (selectedLeave.leaveBalance?.remainingLeave ??
                                                    Math.max(0, (selectedLeave.employee?.totalLeave ?? 0) - (selectedLeave.employee?.usedLeave ?? 0))) <= 0)
                                        }
                                        onClick={() => handleUpdate(selectedLeave.id, "approved")}
                                        className="btn btn-success flex-1 disabled:opacity-50 disabled:cursor-not-allowed"
                                    >
                                        {isUpdating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                                        Setujui
                                    </button>
                                </div>
                            ) : (
                                <div className="flex gap-3">
                                    <button
                                        type="button"
                                        disabled={deletingId === selectedLeave.id}
                                        onClick={() => setIsModalOpen(false)}
                                        className="btn btn-secondary flex-1"
                                    >
                                        Tutup
                                    </button>
                                    <button
                                        type="button"
                                        disabled={Boolean(deletingId)}
                                        onClick={() => handleDeleteLeave(selectedLeave)}
                                        className="btn btn-danger flex-1 disabled:opacity-50"
                                    >
                                        {deletingId === selectedLeave.id ? (
                                            <Loader2 className="w-4 h-4 animate-spin" />
                                        ) : (
                                            <Trash2 className="w-4 h-4" />
                                        )}
                                        {selectedLeave.status === "approved" ? "Batalkan & Hapus" : "Hapus Permanen"}
                                    </button>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

export default function LeaveManagementPage() {
    return (
        <Suspense
            fallback={
                <div className="flex flex-col items-center justify-center py-20 text-[var(--text-muted)] animate-pulse">
                    <Loader2 className="w-8 h-8 animate-spin mb-2" />
                    <p className="text-sm font-medium">Memuat data permohonan cuti...</p>
                </div>
            }
        >
            <LeaveManagementContent />
        </Suspense>
    );
}
