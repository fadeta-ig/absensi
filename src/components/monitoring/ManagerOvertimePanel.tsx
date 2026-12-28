"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
    Check,
    CheckCheck,
    CheckSquare,
    Clock4,
    Loader2,
    Plus,
    RefreshCw,
    Search,
    Square,
    Users,
    X,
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
import DataTablePagination from "@/components/ui/DataTablePagination";
import { formatDisplayDate, formatDisplayTime } from "@/lib/utils";
import { toWIBDateString } from "@/lib/timezone";
import { stripGelar } from "@/lib/utils/formatters";
import {
    getFriendlyClientErrorMessage,
    getResponseErrorMessage,
    reportClientError,
} from "@/lib/clientErrors";
import {
    buildOvertimeStepperSteps,
    calculateOvertimeDurationHours,
    getOvertimeApprovalStatusLabel,
    getOvertimeHrAcknowledgeLabel,
    getOvertimeSourceLabel,
    OVERTIME_MAX_APPROVE_HOURS,
    OVERTIME_MAX_CREATE_HOURS,
} from "@/lib/constants/overtimeLabels";
import { evaluateOvertimePasal26Limits } from "@/lib/services/overtimeCalcService";

export interface ManagerOvertimeItem {
    id: string;
    employeeId: string;
    source?: "manager_assigned" | "employee_request";
    assignedManagerId?: string | null;
    date: string;
    startTime: string;
    endTime: string;
    hours: number;
    approvedHours?: number | null;
    isHoliday: boolean;
    overtimePay: number;
    reason: string;
    status: "pending" | "approved" | "rejected";
    canDecide?: boolean;
    createdByNameSnapshot?: string | null;
    decidedByNameSnapshot?: string | null;
    decidedAt?: string | null;
    decisionNote?: string | null;
    hrAcknowledgedAt?: string | null;
    hrAcknowledgedByName?: string | null;
    createdAt: string;
    employee?: {
        id?: string;
        name: string;
        employeeId: string;
        department?: string;
        position?: string;
        departmentRel?: { name: string } | null;
        positionRel?: { name: string } | null;
    };
}

interface DirectSubordinateOption {
    id: string;
    employeeId: string;
    name: string;
    department: string | null;
    position: string | null;
}

type FilterTab = "pending" | "assigned" | "approved" | "rejected" | "all";

interface ManagerOvertimePanelProps {
    onPendingCountChange?: (pendingCount: number) => void;
}

function getStatusToneForItem(item: Pick<ManagerOvertimeItem, "status">): StatusTone {
    if (item.status === "approved") return "success";
    if (item.status === "rejected") return "danger";
    return "warning";
}

function isActionableForManager(item: Pick<ManagerOvertimeItem, "status" | "canDecide">): boolean {
    if (typeof item.canDecide === "boolean") return item.canDecide;
    return item.status === "pending";
}

export function ManagerOvertimePanel({ onPendingCountChange }: ManagerOvertimePanelProps) {
    const toast = useToast();
    const confirm = useConfirm();

    const [items, setItems] = useState<ManagerOvertimeItem[]>([]);
    const [subordinates, setSubordinates] = useState<DirectSubordinateOption[]>([]);
    const [hasAccess, setHasAccess] = useState(true);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [loadError, setLoadError] = useState("");

    const [activeTab, setActiveTab] = useState<FilterTab>("all");
    const initializedTabRef = useRef(false);
    const [search, setSearch] = useState("");
    const [currentPage, setCurrentPage] = useState(1);
    const [pageSize, setPageSize] = useState(10);

    // Bulk selection (pending subordinate requests only)
    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
    const [bulkSubmitting, setBulkSubmitting] = useState(false);

    // Detail & decision sheet
    const [selectedItem, setSelectedItem] = useState<ManagerOvertimeItem | null>(null);
    const [approvedHoursInput, setApprovedHoursInput] = useState<number>(0);
    const [isHolidayInput, setIsHolidayInput] = useState(false);
    const [decisionNoteInput, setDecisionNoteInput] = useState("");
    const [decidingId, setDecidingId] = useState<string | null>(null);

    // Create Perintah Lembur sheet (Flow 1 Default — batch 1..N subordinates)
    const [showCreateSheet, setShowCreateSheet] = useState(false);
    const [subordinateSearch, setSubordinateSearch] = useState("");
    const [chosenEmployeeIds, setChosenEmployeeIds] = useState<Set<string>>(new Set());
    const [assignDate, setAssignDate] = useState(() => toWIBDateString());
    const [assignStartTime, setAssignStartTime] = useState("17:00");
    const [assignEndTime, setAssignEndTime] = useState("19:00");
    const [assignIsHoliday, setAssignIsHoliday] = useState(false);
    const [assignReason, setAssignReason] = useState("");
    const [creatingAssign, setCreatingAssign] = useState(false);

    const loadData = useCallback(async (isRefresh = false) => {
        if (isRefresh) setRefreshing(true);
        else setLoading(true);
        setLoadError("");

        try {
            const res = await fetch("/api/employee/overtime-approvals", {
                credentials: "same-origin",
                cache: "no-store",
            });
            if (!res.ok) {
                throw new Error(await getResponseErrorMessage(res, "Gagal memuat data lembur tim."));
            }
            const json = await res.json();
            const list: ManagerOvertimeItem[] = Array.isArray(json?.overtimes) ? json.overtimes : [];
            const subs: DirectSubordinateOption[] = Array.isArray(json?.subordinates) ? json.subordinates : [];
            const access = json?.hasAccess !== false;
            const pendingCount = typeof json?.pendingCount === "number"
                ? json.pendingCount
                : list.filter(isActionableForManager).length;

            setItems(list);
            setSubordinates(subs);
            setHasAccess(access);
            onPendingCountChange?.(pendingCount);

            if (!initializedTabRef.current) {
                initializedTabRef.current = true;
                setActiveTab(pendingCount > 0 ? "pending" : "all");
            }

            setSelectedIds((prev) => {
                const actionableSet = new Set(list.filter(isActionableForManager).map((item) => item.id));
                const next = new Set<string>();
                prev.forEach((id) => {
                    if (actionableSet.has(id)) next.add(id);
                });
                return next;
            });
        } catch (err) {
            reportClientError("ManagerOvertimePanel", "Gagal memuat lembur tim", err);
            setLoadError(getFriendlyClientErrorMessage(err, "Gagal memuat data lembur tim."));
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    }, [onPendingCountChange]);

    useEffect(() => {
        void loadData(false);
    }, [loadData]);

    const counts = useMemo(() => {
        const pending = items.filter(isActionableForManager).length;
        const assigned = items.filter((item) => item.source === "manager_assigned").length;
        const approved = items.filter((item) => item.status === "approved").length;
        const rejected = items.filter((item) => item.status === "rejected").length;
        return { pending, assigned, approved, rejected, all: items.length };
    }, [items]);

    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        return items.filter((item) => {
            if (activeTab === "pending" && !isActionableForManager(item)) return false;
            if (activeTab === "assigned" && item.source !== "manager_assigned") return false;
            if (activeTab === "approved" && item.status !== "approved") return false;
            if (activeTab === "rejected" && item.status !== "rejected") return false;

            if (!q) return true;
            const empName = item.employee?.name?.toLowerCase() ?? "";
            const dept = (item.employee?.department ?? item.employee?.departmentRel?.name ?? "").toLowerCase();
            return (
                empName.includes(q) ||
                item.employeeId.toLowerCase().includes(q) ||
                dept.includes(q) ||
                item.reason.toLowerCase().includes(q)
            );
        });
    }, [items, activeTab, search]);

    const totalPages = Math.ceil(filtered.length / pageSize) || 1;
    const paginated = useMemo(() => {
        const safePage = Math.min(currentPage, totalPages);
        const start = (safePage - 1) * pageSize;
        return filtered.slice(start, start + pageSize);
    }, [filtered, currentPage, pageSize, totalPages]);

    const actionableFiltered = useMemo(() => filtered.filter(isActionableForManager), [filtered]);
    const selectedActionableIds = useMemo(
        () => Array.from(selectedIds).filter((id) => items.some((item) => item.id === id && isActionableForManager(item))),
        [selectedIds, items],
    );

    const filteredSubordinates = useMemo(() => {
        const q = subordinateSearch.trim().toLowerCase();
        if (!q) return subordinates;
        return subordinates.filter(
            (sub) =>
                sub.name.toLowerCase().includes(q) ||
                sub.employeeId.toLowerCase().includes(q) ||
                (sub.department ?? "").toLowerCase().includes(q) ||
                (sub.position ?? "").toLowerCase().includes(q),
        );
    }, [subordinates, subordinateSearch]);

    const assignDuration = useMemo(
        () => calculateOvertimeDurationHours(assignStartTime, assignEndTime),
        [assignStartTime, assignEndTime],
    );
    const assignDurationError =
        assignDuration <= 0
            ? "Jam selesai harus berbeda dan setelah jam mulai."
            : assignDuration > OVERTIME_MAX_CREATE_HOURS
                ? `Maksimal durasi lembur ${OVERTIME_MAX_CREATE_HOURS} jam per hari.`
                : "";

    const assignPasal26Warnings = useMemo(() => {
        if (assignDurationError || assignIsHoliday || !assignDate) return [];
        const chosenIds = Array.from(chosenEmployeeIds);
        if (chosenIds.length === 0) {
            return evaluateOvertimePasal26Limits({
                date: assignDate,
                hours: assignDuration,
                isHoliday: assignIsHoliday,
            }).warnings;
        }
        const dailyExceededNames: string[] = [];
        const weeklyExceededNames: string[] = [];
        for (const empId of chosenIds) {
            const empEval = evaluateOvertimePasal26Limits({
                date: assignDate,
                hours: assignDuration,
                isHoliday: assignIsHoliday,
                existingRecords: items.filter((item) => item.employeeId === empId),
            });
            const sub = subordinates.find((s) => s.employeeId === empId);
            const label = stripGelar(sub?.name || empId);
            if (empEval.exceedsDailyLimit) {
                dailyExceededNames.push(`${label} (${empEval.projectedDailyHours}j)`);
            }
            if (empEval.exceedsWeeklyLimit) {
                weeklyExceededNames.push(`${label} (${empEval.projectedWeeklyHours}j)`);
            }
        }
        const formatSample = (names: string[]) =>
            names.length <= 3 ? names.join(", ") : `${names.slice(0, 3).join(", ")} +${names.length - 3} lainnya`;
        const out: string[] = [];
        if (dailyExceededNames.length > 0) {
            out.push(
                `Melebihi batas lembur hari kerja 4 jam/hari (PP No. 35 Tahun 2021 Pasal 26) untuk: ${formatSample(dailyExceededNames)}.`,
            );
        }
        if (weeklyExceededNames.length > 0) {
            out.push(
                `Melebihi batas lembur hari kerja 18 jam/minggu (PP No. 35 Tahun 2021 Pasal 26) untuk: ${formatSample(weeklyExceededNames)}.`,
            );
        }
        return out;
    }, [assignDurationError, assignIsHoliday, assignDate, assignDuration, chosenEmployeeIds, items, subordinates]);

    const managerDecisionPasal26Eval = useMemo(() => {
        if (!selectedItem || !isActionableForManager(selectedItem)) return null;
        if (!Number.isFinite(approvedHoursInput) || approvedHoursInput <= 0) return null;
        return evaluateOvertimePasal26Limits({
            date: selectedItem.date,
            hours: approvedHoursInput,
            isHoliday: isHolidayInput,
            existingRecords: items.filter((item) => item.employeeId === selectedItem.employeeId),
            excludeId: selectedItem.id,
        });
    }, [selectedItem, approvedHoursInput, isHolidayInput, items]);

    const openDetail = (item: ManagerOvertimeItem) => {
        setSelectedItem(item);
        setApprovedHoursInput(item.approvedHours ?? item.hours);
        setIsHolidayInput(Boolean(item.isHoliday));
        setDecisionNoteInput(item.decisionNote ?? "");
    };

    const resetAssignForm = () => {
        setSubordinateSearch("");
        setChosenEmployeeIds(new Set());
        setAssignDate(toWIBDateString());
        setAssignStartTime("17:00");
        setAssignEndTime("19:00");
        setAssignIsHoliday(false);
        setAssignReason("");
    };

    const toggleSubordinate = (empId: string) => {
        setChosenEmployeeIds((prev) => {
            const next = new Set(prev);
            if (next.has(empId)) next.delete(empId);
            else next.add(empId);
            return next;
        });
    };

    const handleSelectAllFilteredSubordinates = () => {
        setChosenEmployeeIds((prev) => {
            const next = new Set(prev);
            const allSelected =
                filteredSubordinates.length > 0 &&
                filteredSubordinates.every((sub) => next.has(sub.employeeId));
            if (allSelected) {
                filteredSubordinates.forEach((sub) => next.delete(sub.employeeId));
            } else {
                filteredSubordinates.forEach((sub) => next.add(sub.employeeId));
            }
            return next;
        });
    };

    const handleCreateAssignSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (chosenEmployeeIds.size === 0) {
            toast("Pilih minimal 1 bawahan langsung terlebih dahulu.", "error");
            return;
        }
        if (assignDurationError) {
            toast(assignDurationError, "error");
            return;
        }
        if (!assignReason.trim()) {
            toast("Isi alasan atau tugas lembur terlebih dahulu.", "error");
            return;
        }

        setCreatingAssign(true);
        try {
            const res = await fetch("/api/employee/overtime-approvals", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                credentials: "same-origin",
                body: JSON.stringify({
                    employeeIds: Array.from(chosenEmployeeIds),
                    date: assignDate,
                    startTime: assignStartTime,
                    endTime: assignEndTime,
                    isHoliday: assignIsHoliday,
                    reason: assignReason.trim(),
                }),
            });

            if (!res.ok) {
                toast(await getResponseErrorMessage(res, "Gagal membuat perintah lembur."), "error");
                return;
            }

            const data = await res.json();
            const count = typeof data?.count === "number" ? data.count : chosenEmployeeIds.size;
            toast(
                `Perintah lembur untuk ${count} karyawan berhasil dibuat dan dikirim ke HR untuk diketahui.`,
                "success",
            );
            setShowCreateSheet(false);
            resetAssignForm();
            await loadData(true);
        } catch (err) {
            reportClientError("ManagerOvertimePanel", "Gagal membuat perintah lembur", err);
            toast("Perintah lembur belum terkirim karena koneksi bermasalah. Coba lagi.", "error");
        } finally {
            setCreatingAssign(false);
        }
    };

    const executeSingleDecision = async (
        item: ManagerOvertimeItem,
        status: "approved" | "rejected",
        override?: { approvedHours?: number; isHoliday?: boolean; decisionNote?: string },
    ) => {
        setDecidingId(item.id);
        try {
            const payload: Record<string, unknown> = {
                id: item.id,
                status,
            };
            if (status === "approved") {
                payload.approvedHours = override?.approvedHours ?? item.approvedHours ?? item.hours;
                payload.isHoliday = override?.isHoliday ?? item.isHoliday;
            }
            if (override?.decisionNote !== undefined) {
                payload.decisionNote = override.decisionNote.trim() || null;
            }

            const res = await fetch("/api/employee/overtime-approvals", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                credentials: "same-origin",
                body: JSON.stringify(payload),
            });
            if (!res.ok) {
                toast(await getResponseErrorMessage(res, "Gagal memproses keputusan lembur."), "error");
                return;
            }

            toast(
                status === "approved"
                    ? "Pengajuan lembur disetujui dan diteruskan ke HR untuk diketahui."
                    : "Pengajuan lembur ditolak.",
                "success",
            );
            setSelectedItem(null);
            await loadData(true);
        } catch (err) {
            reportClientError("ManagerOvertimePanel", "Gagal memutuskan lembur bawahan", err, { id: item.id, status });
            toast("Keputusan gagal dikirim karena koneksi bermasalah. Coba lagi.", "error");
        } finally {
            setDecidingId(null);
        }
    };

    const handleSingleDecision = (
        item: ManagerOvertimeItem,
        status: "approved" | "rejected",
        override?: { approvedHours?: number; isHoliday?: boolean; decisionNote?: string },
    ) => {
        if (decidingId) return;

        if (status === "rejected" && !override) {
            confirm({
                title: "Tolak pengajuan lembur?",
                message: `Pengajuan lembur ${stripGelar(item.employee?.name || item.employeeId)} (${item.hours} jam pada ${formatDisplayDate(item.date)}) akan ditolak dan karyawan akan menerima notifikasi.`,
                confirmLabel: "Tolak Pengajuan",
                cancelLabel: "Batal",
                variant: "danger",
                onConfirm: () => executeSingleDecision(item, status, override),
            });
            return;
        }

        void executeSingleDecision(item, status, override);
    };

    const handleBulkDecision = (status: "approved" | "rejected") => {
        if (selectedActionableIds.length === 0 || bulkSubmitting) return;
        const targetIds = [...selectedActionableIds];
        confirm({
            title: status === "approved" ? "Setujui pengajuan lembur terpilih?" : "Tolak pengajuan lembur terpilih?",
            message: `${targetIds.length} pengajuan lembur bawahan akan ${status === "approved" ? "disetujui dan diteruskan ke HR untuk diketahui" : "ditolak"}.`,
            confirmLabel: status === "approved" ? `Setujui (${targetIds.length})` : `Tolak (${targetIds.length})`,
            cancelLabel: "Batal",
            variant: status === "approved" ? "info" : "danger",
            onConfirm: async () => {
                setBulkSubmitting(true);
                try {
                    const res = await fetch("/api/employee/overtime-approvals", {
                        method: "PUT",
                        headers: { "Content-Type": "application/json" },
                        credentials: "same-origin",
                        body: JSON.stringify({ ids: targetIds, status }),
                    });
                    if (!res.ok) {
                        toast(await getResponseErrorMessage(res, "Gagal memproses aksi massal lembur."), "error");
                        return;
                    }
                    const outcome = await res.json();
                    const okCount = Array.isArray(outcome?.succeededIds) ? outcome.succeededIds.length : 0;
                    const failCount = Array.isArray(outcome?.failed) ? outcome.failed.length : 0;
                    if (okCount > 0) {
                        toast(
                            `${okCount} pengajuan lembur berhasil ${status === "approved" ? "disetujui" : "ditolak"}${failCount > 0 ? `, ${failCount} gagal` : ""}.`,
                            failCount > 0 ? "warning" : "success",
                        );
                    } else {
                        toast(outcome?.failed?.[0]?.error || "Tidak ada pengajuan yang berhasil diproses.", "error");
                    }
                    setSelectedIds(new Set());
                    await loadData(true);
                } catch (err) {
                    reportClientError("ManagerOvertimePanel", "Gagal aksi massal lembur", err);
                    toast("Aksi massal gagal karena koneksi bermasalah. Coba lagi.", "error");
                } finally {
                    setBulkSubmitting(false);
                }
            },
        });
    };

    if (loading) {
        return <ListSkeleton count={3} label="Memuat data lembur tim" />;
    }

    if (loadError) {
        return (
            <StateCard
                variant="error"
                title={loadError}
                action={
                    <button type="button" onClick={() => void loadData(false)} className="btn btn-secondary btn-sm">
                        <RefreshCw className="w-3.5 h-3.5" />
                        Coba Lagi
                    </button>
                }
            />
        );
    }

    if (!hasAccess) {
        return (
            <div className="emp-surface p-6 text-center">
                <h2 className="text-base font-bold text-[var(--text-primary)]">Lembur Tim tidak tersedia untuk akun Anda.</h2>
                <p className="text-xs text-[var(--text-muted)] mt-1.5">
                    Halaman ini khusus atasan langsung yang memiliki bawahan aktif atau riwayat persetujuan lembur.
                </p>
            </div>
        );
    }

    const isApprovedHoursValid =
        Number.isFinite(approvedHoursInput) &&
        approvedHoursInput >= 0.1 &&
        approvedHoursInput <= OVERTIME_MAX_APPROVE_HOURS;

    const allFilteredSubordinatesSelected =
        filteredSubordinates.length > 0 &&
        filteredSubordinates.every((sub) => chosenEmployeeIds.has(sub.employeeId));

    return (
        <div className="space-y-4">
            {/* Primary Action Banner — Flow Default (Perintah Lembur) */}
            <div className="emp-surface p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                    <div className="flex items-center gap-2">
                        <span className="inline-flex items-center justify-center w-8 h-8 rounded-xl bg-[var(--primary)]/10 text-[var(--primary)] shrink-0">
                            <Clock4 className="w-4 h-4" />
                        </span>
                        <div className="min-w-0">
                            <h2 className="text-sm font-bold text-[var(--text-primary)]">Perintah & Persetujuan Lembur Tim</h2>
                            <p className="text-xs text-[var(--text-muted)]">
                                {subordinates.length > 0
                                    ? `${subordinates.length} bawahan langsung aktif siap ditugaskan lembur.`
                                    : "Belum ada bawahan langsung aktif terdaftar di bawah Anda."}
                            </p>
                        </div>
                    </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                    <button
                        type="button"
                        onClick={() => void loadData(true)}
                        disabled={refreshing}
                        className="btn btn-secondary btn-sm"
                        aria-label="Muat ulang daftar lembur tim"
                    >
                        <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} />
                    </button>
                    <button
                        type="button"
                        onClick={() => setShowCreateSheet(true)}
                        disabled={subordinates.length === 0}
                        className="btn btn-primary btn-sm"
                    >
                        <Plus className="w-4 h-4" />
                        Buat Perintah Lembur
                    </button>
                </div>
            </div>

            {/* Filter Tabs + Search */}
            <div className="emp-surface p-3.5 space-y-3">
                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                    {(
                        [
                            { key: "pending", label: "Menunggu", count: counts.pending },
                            { key: "assigned", label: "Perintah Saya", count: counts.assigned },
                            { key: "approved", label: "Disetujui", count: counts.approved },
                            { key: "rejected", label: "Ditolak", count: counts.rejected },
                            { key: "all", label: "Semua", count: counts.all },
                        ] as const
                    ).map((tab) => (
                        <button
                            key={tab.key}
                            type="button"
                            onClick={() => {
                                setActiveTab(tab.key);
                                setCurrentPage(1);
                            }}
                            className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-all flex items-center gap-1.5 ${
                                activeTab === tab.key
                                    ? "bg-[var(--primary)] text-white shadow-sm"
                                    : "bg-[var(--secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                            }`}
                        >
                            <span>{tab.label}</span>
                            <span
                                className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold tabular-nums ${
                                    activeTab === tab.key
                                        ? "bg-white/20 text-white"
                                        : tab.key === "pending" && tab.count > 0
                                            ? "bg-amber-500 text-white"
                                            : "bg-[var(--card)] text-[var(--text-muted)]"
                                }`}
                            >
                                {tab.count}
                            </span>
                        </button>
                    ))}
                </div>

                <div className="relative">
                    <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                        type="text"
                        className="form-input pl-9 w-full text-xs"
                        placeholder="Cari nama karyawan, NIP, departemen, atau alasan lembur..."
                        value={search}
                        onChange={(e) => {
                            setSearch(e.target.value);
                            setCurrentPage(1);
                        }}
                    />
                </div>

                {actionableFiltered.length > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border)]">
                        <button
                            type="button"
                            onClick={() => {
                                const allSel = actionableFiltered.every((item) => selectedIds.has(item.id));
                                setSelectedIds((prev) => {
                                    const next = new Set(prev);
                                    if (allSel) actionableFiltered.forEach((item) => next.delete(item.id));
                                    else actionableFiltered.forEach((item) => next.add(item.id));
                                    return next;
                                });
                            }}
                            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--primary)]"
                        >
                            {actionableFiltered.every((item) => selectedIds.has(item.id)) ? (
                                <CheckSquare className="w-4 h-4 text-[var(--primary)]" />
                            ) : (
                                <Square className="w-4 h-4" />
                            )}
                            Pilih Semua Menunggu ({actionableFiltered.length})
                        </button>

                        {selectedActionableIds.length > 0 && (
                            <div className="flex items-center gap-2">
                                <button
                                    type="button"
                                    disabled={bulkSubmitting}
                                    onClick={() => void handleBulkDecision("approved")}
                                    className="btn btn-primary btn-sm text-xs"
                                >
                                    {bulkSubmitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                                    Setujui ({selectedActionableIds.length})
                                </button>
                                <button
                                    type="button"
                                    disabled={bulkSubmitting}
                                    onClick={() => void handleBulkDecision("rejected")}
                                    className="btn btn-secondary btn-sm text-xs text-red-600"
                                >
                                    <X className="w-3.5 h-3.5" />
                                    Tolak ({selectedActionableIds.length})
                                </button>
                            </div>
                        )}
                    </div>
                )}
            </div>

            {/* Request Cards */}
            {filtered.length === 0 ? (
                <EmptyState
                    icon={Clock4}
                    title={
                        activeTab === "pending"
                            ? "Tidak ada pengajuan lembur yang menunggu"
                            : "Belum ada catatan lembur tim"
                    }
                    description={
                        subordinates.length > 0
                            ? "Anda dapat membuat perintah lembur langsung untuk bawahan aktif Anda."
                            : undefined
                    }
                    action={
                        subordinates.length > 0 ? (
                            <button
                                type="button"
                                onClick={() => setShowCreateSheet(true)}
                                className="btn btn-primary btn-sm"
                            >
                                <Plus className="w-4 h-4" />
                                Buat Perintah Lembur
                            </button>
                        ) : undefined
                    }
                />
            ) : (
                <div className="space-y-2.5">
                    {paginated.map((item) => {
                        const actionable = isActionableForManager(item);
                        const isAssigned = item.source === "manager_assigned";
                        const effectiveHours = item.approvedHours ?? item.hours;
                        const hrAckLabel = getOvertimeHrAcknowledgeLabel(item);
                        const deptName = item.employee?.department ?? item.employee?.departmentRel?.name;

                        return (
                            <div
                                key={item.id}
                                className="emp-surface p-4 space-y-2.5 transition-colors hover:border-[var(--primary)]/40"
                            >
                                <div className="flex items-start justify-between gap-2.5">
                                    <div className="flex items-start gap-2.5 min-w-0">
                                        {actionable && (
                                            <button
                                                type="button"
                                                aria-label={`Pilih pengajuan ${item.employee?.name ?? item.employeeId}`}
                                                onClick={() => {
                                                    setSelectedIds((prev) => {
                                                        const next = new Set(prev);
                                                        if (next.has(item.id)) next.delete(item.id);
                                                        else next.add(item.id);
                                                        return next;
                                                    });
                                                }}
                                                className="mt-0.5 text-[var(--text-muted)] hover:text-[var(--primary)] shrink-0"
                                            >
                                                {selectedIds.has(item.id) ? (
                                                    <CheckSquare className="w-4 h-4 text-[var(--primary)]" />
                                                ) : (
                                                    <Square className="w-4 h-4" />
                                                )}
                                            </button>
                                        )}
                                        <button
                                            type="button"
                                            onClick={() => openDetail(item)}
                                            className="text-left min-w-0"
                                        >
                                            <div className="flex flex-wrap items-center gap-1.5">
                                                <span className="text-sm font-bold text-[var(--text-primary)] truncate">
                                                    {stripGelar(item.employee?.name || item.employeeId)}
                                                </span>
                                                <span className="text-[11px] font-mono text-[var(--text-muted)]">
                                                    {item.employeeId}
                                                </span>
                                                <span
                                                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                                                        isAssigned
                                                            ? "bg-sky-50 text-sky-700 border border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800"
                                                            : "bg-[var(--secondary)] text-[var(--text-secondary)]"
                                                    }`}
                                                >
                                                    {getOvertimeSourceLabel(item.source)}
                                                </span>
                                            </div>
                                            {deptName && (
                                                <p className="text-[11px] text-[var(--text-muted)] mt-0.5">{deptName}</p>
                                            )}
                                        </button>
                                    </div>
                                    <StatusBadge tone={getStatusToneForItem(item)}>
                                        {getOvertimeApprovalStatusLabel(item)}
                                    </StatusBadge>
                                </div>

                                <button
                                    type="button"
                                    onClick={() => openDetail(item)}
                                    className="w-full text-left space-y-1.5"
                                >
                                    <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
                                        <span className="font-semibold text-[var(--text-primary)]">
                                            {formatDisplayDate(item.date)}
                                        </span>
                                        <span>
                                            {formatDisplayTime(item.startTime)} - {formatDisplayTime(item.endTime)} ({effectiveHours} jam)
                                        </span>
                                        {item.isHoliday && (
                                            <span className="px-1.5 py-0.5 rounded bg-orange-50 text-orange-700 text-[10px] font-semibold dark:bg-orange-950/40 dark:text-orange-300">
                                                Hari Libur
                                            </span>
                                        )}
                                    </div>
                                    <p className="text-xs text-[var(--text-muted)] line-clamp-2">{item.reason}</p>
                                </button>

                                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border)]">
                                    <span
                                        className={`inline-flex items-center gap-1 text-[11px] font-medium ${
                                            item.hrAcknowledgedAt
                                                ? "text-emerald-600 dark:text-emerald-400"
                                                : "text-[var(--text-muted)]"
                                        }`}
                                    >
                                        {item.hrAcknowledgedAt && <CheckCheck className="w-3.5 h-3.5" />}
                                        {hrAckLabel}
                                    </span>

                                    <div className="flex items-center gap-1.5">
                                        {actionable ? (
                                            <>
                                                <button
                                                    type="button"
                                                    onClick={() => openDetail(item)}
                                                    className="btn btn-secondary btn-sm text-xs"
                                                >
                                                    Tinjau
                                                </button>
                                                <button
                                                    type="button"
                                                    disabled={decidingId === item.id}
                                                    onClick={() => void handleSingleDecision(item, "rejected")}
                                                    className="btn btn-secondary btn-sm text-xs text-red-600"
                                                >
                                                    Tolak
                                                </button>
                                                <button
                                                    type="button"
                                                    disabled={decidingId === item.id}
                                                    onClick={() => void handleSingleDecision(item, "approved")}
                                                    className="btn btn-primary btn-sm text-xs"
                                                >
                                                    {decidingId === item.id ? (
                                                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                                    ) : (
                                                        <Check className="w-3.5 h-3.5" />
                                                    )}
                                                    Setujui
                                                </button>
                                            </>
                                        ) : (
                                            <button
                                                type="button"
                                                onClick={() => openDetail(item)}
                                                className="text-xs font-semibold text-[var(--primary)] hover:underline"
                                            >
                                                Lihat Detail
                                            </button>
                                        )}
                                    </div>
                                </div>
                            </div>
                        );
                    })}

                    <DataTablePagination
                        currentPage={Math.min(currentPage, totalPages)}
                        totalPages={totalPages}
                        totalItems={filtered.length}
                        pageSize={pageSize}
                        onPageChange={setCurrentPage}
                        onPageSizeChange={(size) => {
                            setPageSize(size);
                            setCurrentPage(1);
                        }}
                        pageSizeOptions={[10, 20, 50]}
                        itemLabel="catatan lembur"
                    />
                </div>
            )}

            {/* Sheet 1: Buat Perintah Lembur (Flow 1 Default — Batch) */}
            <ResponsiveSheet
                isOpen={showCreateSheet}
                onClose={() => {
                    if (!creatingAssign) setShowCreateSheet(false);
                }}
                title="Buat Perintah Lembur"
                description="Tugaskan lembur untuk satu atau beberapa bawahan langsung sekaligus."
                size="lg"
                closeOnBackdrop={false}
                disableClose={creatingAssign}
                footer={
                    <button
                        type="submit"
                        form="manager-assign-overtime-form"
                        disabled={creatingAssign || chosenEmployeeIds.size === 0 || Boolean(assignDurationError)}
                        className="btn btn-primary w-full"
                    >
                        {creatingAssign ? (
                            <>
                                <Loader2 className="w-4 h-4 animate-spin" />
                                Menyimpan Perintah Lembur...
                            </>
                        ) : (
                            `Kirim Perintah Lembur (${chosenEmployeeIds.size} Karyawan)`
                        )}
                    </button>
                }
            >
                <form id="manager-assign-overtime-form" onSubmit={handleCreateAssignSubmit} className="space-y-4">
                    <NoticeBox kind="info">
                        Perintah lembur dari atasan langsung berstatus <strong>Disetujui</strong>, otomatis memberitahu
                        karyawan terkait, dan masuk antrean <strong>Diketahui HR</strong>.
                    </NoticeBox>

                    {/* Pilih Bawahan Langsung */}
                    <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                            <label className="form-label mb-0 flex items-center gap-1.5">
                                <Users className="w-3.5 h-3.5 text-[var(--primary)]" />
                                Bawahan Langsung ({chosenEmployeeIds.size} dipilih)
                            </label>
                            {filteredSubordinates.length > 0 && (
                                <button
                                    type="button"
                                    onClick={handleSelectAllFilteredSubordinates}
                                    className="text-xs font-semibold text-[var(--primary)] hover:underline"
                                >
                                    {allFilteredSubordinatesSelected ? "Batalkan Semua" : "Pilih Semua"}
                                </button>
                            )}
                        </div>

                        {subordinates.length > 5 && (
                            <div className="relative">
                                <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                                <input
                                    type="text"
                                    className="form-input pl-8 text-xs"
                                    placeholder="Filter nama atau NIP bawahan..."
                                    value={subordinateSearch}
                                    onChange={(e) => setSubordinateSearch(e.target.value)}
                                />
                            </div>
                        )}

                        <div className="max-h-48 overflow-y-auto rounded-xl border border-[var(--border)] divide-y divide-[var(--border)] bg-[var(--secondary)]/30">
                            {filteredSubordinates.length === 0 ? (
                                <p className="p-3 text-xs text-[var(--text-muted)] text-center">
                                    Tidak ada bawahan yang cocok.
                                </p>
                            ) : (
                                filteredSubordinates.map((sub) => {
                                    const checked = chosenEmployeeIds.has(sub.employeeId);
                                    return (
                                        <label
                                            key={sub.employeeId}
                                            className={`flex items-center gap-2.5 px-3 py-2 cursor-pointer transition-colors ${
                                                checked ? "bg-[var(--primary)]/8" : "hover:bg-[var(--secondary)]/60"
                                            }`}
                                        >
                                            <input
                                                type="checkbox"
                                                checked={checked}
                                                onChange={() => toggleSubordinate(sub.employeeId)}
                                                className="w-4 h-4 rounded accent-[var(--primary)]"
                                            />
                                            <div className="min-w-0 flex-1">
                                                <p className="text-xs font-semibold text-[var(--text-primary)] truncate">
                                                    {stripGelar(sub.name)}
                                                </p>
                                                <p className="text-[11px] text-[var(--text-muted)] truncate">
                                                    {sub.employeeId}
                                                    {sub.position ? ` · ${sub.position}` : ""}
                                                    {sub.department ? ` · ${sub.department}` : ""}
                                                </p>
                                            </div>
                                        </label>
                                    );
                                })
                            )}
                        </div>
                    </div>

                    {/* Jadwal Lembur */}
                    <div className="form-group">
                        <label className="form-label">Tanggal Lembur</label>
                        <input
                            type="date"
                            className="form-input"
                            value={assignDate}
                            onChange={(e) => setAssignDate(e.target.value)}
                            required
                        />
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                        <div className="form-group">
                            <label className="form-label">Jam Mulai (WIB)</label>
                            <input
                                type="time"
                                className="form-input"
                                value={assignStartTime}
                                onChange={(e) => setAssignStartTime(e.target.value)}
                                required
                            />
                        </div>
                        <div className="form-group">
                            <label className="form-label">Jam Selesai (WIB)</label>
                            <input
                                type="time"
                                className="form-input"
                                value={assignEndTime}
                                onChange={(e) => setAssignEndTime(e.target.value)}
                                required
                            />
                        </div>
                    </div>

                    {assignDurationError ? (
                        <NoticeBox kind="warning">{assignDurationError}</NoticeBox>
                    ) : (
                        <div className="space-y-2">
                            <p className="text-xs text-[var(--text-secondary)]">
                                Estimasi durasi: <strong className="text-[var(--text-primary)]">{assignDuration} jam</strong>
                            </p>
                            {assignPasal26Warnings.length > 0 && (
                                <NoticeBox kind="warning">
                                    <ul className="list-disc pl-4 space-y-0.5">
                                        {assignPasal26Warnings.map((msg) => (
                                            <li key={msg}>{msg}</li>
                                        ))}
                                    </ul>
                                </NoticeBox>
                            )}
                        </div>
                    )}

                    <label className="flex items-center gap-2.5 p-3 rounded-xl bg-[var(--secondary)]/60 border border-[var(--border)] cursor-pointer">
                        <input
                            type="checkbox"
                            checked={assignIsHoliday}
                            onChange={(e) => setAssignIsHoliday(e.target.checked)}
                            className="w-4 h-4 rounded accent-[var(--primary)]"
                        />
                        <span className="text-xs font-medium text-[var(--text-primary)]">
                            Hari Libur / Istirahat Mingguan (tarif lembur hari libur)
                        </span>
                    </label>

                    <div className="form-group">
                        <label className="form-label">Tugas / Alasan Lembur</label>
                        <textarea
                            className="form-input min-h-[84px]"
                            placeholder="Jelaskan pekerjaan yang perlu diselesaikan saat lembur..."
                            value={assignReason}
                            onChange={(e) => setAssignReason(e.target.value)}
                            maxLength={1000}
                            required
                        />
                    </div>
                </form>
            </ResponsiveSheet>

            {/* Sheet 2: Detail & Keputusan Lembur Bawahan */}
            <ResponsiveSheet
                isOpen={Boolean(selectedItem)}
                onClose={() => {
                    if (!decidingId) setSelectedItem(null);
                }}
                title={selectedItem ? stripGelar(selectedItem.employee?.name || selectedItem.employeeId) : "Detail Lembur"}
                description={
                    selectedItem
                        ? `${selectedItem.employeeId} · ${getOvertimeSourceLabel(selectedItem.source)}`
                        : undefined
                }
                size="md"
                disableClose={Boolean(decidingId)}
                footer={
                    selectedItem && isActionableForManager(selectedItem) ? (
                        <div className="grid grid-cols-2 gap-2.5">
                            <button
                                type="button"
                                disabled={decidingId === selectedItem.id}
                                onClick={() =>
                                    void handleSingleDecision(selectedItem, "rejected", {
                                        decisionNote: decisionNoteInput,
                                    })
                                }
                                className="btn btn-secondary text-red-600"
                            >
                                <X className="w-4 h-4" />
                                Tolak
                            </button>
                            <button
                                type="button"
                                disabled={decidingId === selectedItem.id || !isApprovedHoursValid}
                                onClick={() =>
                                    void handleSingleDecision(selectedItem, "approved", {
                                        approvedHours: approvedHoursInput,
                                        isHoliday: isHolidayInput,
                                        decisionNote: decisionNoteInput,
                                    })
                                }
                                className="btn btn-primary"
                            >
                                {decidingId === selectedItem.id ? (
                                    <Loader2 className="w-4 h-4 animate-spin" />
                                ) : (
                                    <Check className="w-4 h-4" />
                                )}
                                Setujui Lembur
                            </button>
                        </div>
                    ) : undefined
                }
            >
                {selectedItem && (
                    <div className="space-y-4">
                        <StepperTimeline steps={buildOvertimeStepperSteps(selectedItem)} />

                        <div className="grid grid-cols-2 gap-3 text-xs">
                            <div className="p-2.5 rounded-lg bg-[var(--secondary)]/50">
                                <p className="text-[11px] text-[var(--text-muted)]">Tanggal</p>
                                <p className="font-semibold text-[var(--text-primary)] mt-0.5">
                                    {formatDisplayDate(selectedItem.date)}
                                </p>
                            </div>
                            <div className="p-2.5 rounded-lg bg-[var(--secondary)]/50">
                                <p className="text-[11px] text-[var(--text-muted)]">Jam & Durasi</p>
                                <p className="font-semibold text-[var(--text-primary)] mt-0.5">
                                    {formatDisplayTime(selectedItem.startTime)} - {formatDisplayTime(selectedItem.endTime)} ({selectedItem.approvedHours ?? selectedItem.hours} jam)
                                </p>
                            </div>
                        </div>

                        <div className="p-3 rounded-lg bg-[var(--secondary)]/50 space-y-1">
                            <p className="text-[11px] font-semibold text-[var(--text-muted)]">Alasan / Tugas</p>
                            <p className="text-xs text-[var(--text-primary)] whitespace-pre-wrap">{selectedItem.reason}</p>
                        </div>

                        {selectedItem.hrAcknowledgedAt && (
                            <NoticeBox kind="success">
                                Sudah diketahui HR ({selectedItem.hrAcknowledgedByName || "Admin HR"}).
                            </NoticeBox>
                        )}

                        {!selectedItem.hrAcknowledgedAt && selectedItem.status !== "pending" && (
                            <NoticeBox kind="info">
                                Menunggu ditandai diketahui oleh HR.
                            </NoticeBox>
                        )}

                        {selectedItem.decisionNote && !isActionableForManager(selectedItem) && (
                            <div className="p-3 rounded-lg border border-[var(--border)] space-y-1">
                                <p className="text-[11px] font-semibold text-[var(--text-muted)]">Catatan Keputusan</p>
                                <p className="text-xs text-[var(--text-primary)]">{selectedItem.decisionNote}</p>
                            </div>
                        )}

                        {isActionableForManager(selectedItem) && (
                            <div className="space-y-3 pt-2 border-t border-[var(--border)]">
                                <div className="form-group">
                                    <label className="form-label">Jam Disetujui</label>
                                    <input
                                        type="number"
                                        min={0.5}
                                        max={OVERTIME_MAX_APPROVE_HOURS}
                                        step={0.5}
                                        className="form-input"
                                        value={approvedHoursInput}
                                        onChange={(e) => setApprovedHoursInput(Number(e.target.value))}
                                    />
                                </div>

                                <label className="flex items-center gap-2 text-xs font-medium text-[var(--text-primary)] cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={isHolidayInput}
                                        onChange={(e) => setIsHolidayInput(e.target.checked)}
                                        className="w-4 h-4 rounded accent-[var(--primary)]"
                                    />
                                    <span>Hari Libur / Istirahat Mingguan</span>
                                </label>

                                {managerDecisionPasal26Eval && managerDecisionPasal26Eval.warnings.length > 0 && (
                                    <NoticeBox kind="warning">
                                        <ul className="list-disc pl-4 space-y-0.5">
                                            {managerDecisionPasal26Eval.warnings.map((msg) => (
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
