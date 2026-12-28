"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { formatDisplayDate, formatDisplayTime } from "@/lib/utils";
import { toWIBDateString } from "@/lib/timezone";
import { stripGelar } from "@/lib/utils/formatters";
import { CheckCheck, Clock4, Loader2, Plus, Trash2 } from "lucide-react";
import ResponsiveSheet from "@/components/ui/ResponsiveSheet";
import { useToast } from "@/components/Toast";
import { useConfirm } from "@/components/ConfirmModal";
import DataTablePagination from "@/components/ui/DataTablePagination";
import EmptyState from "@/components/ui/EmptyState";
import ListSkeleton from "@/components/ui/ListSkeleton";
import PageHeader from "@/components/ui/PageHeader";
import StateCard from "@/components/ui/StateCard";
import StatusBadge from "@/components/ui/StatusBadge";
import DraftNotice from "@/components/ui/DraftNotice";
import { NoticeBox } from "@/components/ui/NoticeBox";
import { StepperTimeline } from "@/components/ui/StepperTimeline";
import { getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import { useEmployeeDraft } from "@/hooks/useEmployeeDraft";
import { isPlainObject } from "@/lib/formPersistence";
import {
    buildOvertimeStepperSteps,
    calculateOvertimeDurationHours,
    getOvertimeApprovalStatusLabel,
    getOvertimeHrAcknowledgeLabel,
    getOvertimeSourceLabel,
    getOvertimeStatusTone,
    OVERTIME_MAX_CREATE_HOURS,
} from "@/lib/constants/overtimeLabels";
import { evaluateOvertimePasal26Limits } from "@/lib/services/overtimeCalcService";

interface OvertimeRequest {
    id: string;
    employeeId: string;
    source?: "manager_assigned" | "employee_request";
    assignedManagerId?: string | null;
    assignedManager?: { employeeId: string; name: string } | null;
    date: string;
    startTime: string;
    endTime: string;
    hours: number;
    approvedHours?: number | null;
    isHoliday?: boolean;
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

interface DirectManagerInfo {
    employeeId: string;
    name: string;
}

interface OvertimeDraftValue {
    showForm: boolean;
    date: string;
    startTime: string;
    endTime: string;
    reason: string;
    isHoliday: boolean;
}

function isOvertimeDraftValue(raw: unknown): raw is OvertimeDraftValue {
    return (
        isPlainObject(raw) &&
        typeof raw.showForm === "boolean" &&
        typeof raw.date === "string" &&
        typeof raw.startTime === "string" &&
        typeof raw.endTime === "string" &&
        typeof raw.reason === "string" &&
        typeof raw.isHoliday === "boolean"
    );
}

export default function EmployeeOvertimePage() {
    const [requests, setRequests] = useState<OvertimeRequest[]>([]);
    const [directManager, setDirectManager] = useState<DirectManagerInfo | null>(null);
    const [showForm, setShowForm] = useState(false);
    const [selectedReq, setSelectedReq] = useState<OvertimeRequest | null>(null);
    const [loading, setLoading] = useState(false);
    const [cancellingId, setCancellingId] = useState<string | null>(null);
    const [loadingList, setLoadingList] = useState(true);
    const [loadError, setLoadError] = useState("");
    const [filterStatus, setFilterStatus] = useState<"all" | "assigned" | "pending" | "approved" | "rejected">("all");
    const toast = useToast();
    const confirm = useConfirm();

    const [currentPage, setCurrentPage] = useState(1);
    const [pageSize, setPageSize] = useState(5);

    const [defaultDate] = useState(() => toWIBDateString());
    const [form, setForm] = useState({
        date: defaultDate,
        startTime: "17:00",
        endTime: "19:00",
        reason: "",
        isHoliday: false,
    });

    const {
        restored: overtimeDraftRestored,
        clearDraft: clearOvertimeDraft,
        discardDraft: discardOvertimeDraft,
    } = useEmployeeDraft<OvertimeDraftValue>({
        formKey: "overtime:create",
        value: {
            showForm,
            date: form.date,
            startTime: form.startTime,
            endTime: form.endTime,
            reason: form.reason,
            isHoliday: form.isHoliday,
        },
        isDirty: (draft) =>
            draft.reason.trim().length > 0 ||
            draft.isHoliday ||
            draft.startTime !== "17:00" ||
            draft.endTime !== "19:00" ||
            draft.date !== defaultDate,
        validate: isOvertimeDraftValue,
        onRestore: (draft) => {
            setForm({
                date: draft.date || defaultDate,
                startTime: draft.startTime || "17:00",
                endTime: draft.endTime || "19:00",
                reason: draft.reason,
                isHoliday: draft.isHoliday,
            });
            if (draft.showForm) {
                setShowForm(true);
            }
        },
    });

    const fetchMyOvertime = useCallback(async () => {
        setLoadingList(true);
        setLoadError("");
        try {
            const res = await fetch("/api/overtime?withContext=1", {
                credentials: "same-origin",
                cache: "no-store",
            });
            if (!res.ok) {
                throw new Error(await getResponseErrorMessage(res, "Gagal memuat data lembur."));
            }
            const data = await res.json();
            if (Array.isArray(data)) {
                setRequests(data);
            } else {
                setRequests(Array.isArray(data?.overtimes) ? data.overtimes : []);
                setDirectManager(data?.directManager ?? null);
            }
        } catch (err) {
            reportClientError("EmployeeOvertimePage", "Gagal memuat pengajuan lembur", err);
            setRequests([]);
            setLoadError(err instanceof Error ? err.message : "Gagal memuat data lembur.");
        } finally {
            setLoadingList(false);
        }
    }, []);

    useEffect(() => {
        void fetchMyOvertime();
    }, [fetchMyOvertime]);

    const resetForm = () => {
        setForm({ date: toWIBDateString(), startTime: "17:00", endTime: "19:00", reason: "", isHoliday: false });
    };

    const durationPreview = useMemo(
        () => calculateOvertimeDurationHours(form.startTime, form.endTime),
        [form.startTime, form.endTime],
    );
    const durationError =
        durationPreview <= 0
            ? "Jam selesai harus berbeda dan setelah jam mulai."
            : durationPreview > OVERTIME_MAX_CREATE_HOURS
                ? `Maksimal durasi lembur ${OVERTIME_MAX_CREATE_HOURS} jam per hari.`
                : "";

    const pasal26Eval = useMemo(() => {
        if (durationError || !form.date) return null;
        return evaluateOvertimePasal26Limits({
            date: form.date,
            hours: durationPreview,
            isHoliday: form.isHoliday,
            existingRecords: requests,
        });
    }, [durationError, form.date, durationPreview, form.isHoliday, requests]);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!form.date || !form.startTime || !form.endTime || !form.reason.trim()) return;
        if (durationError) {
            toast(durationError, "error");
            return;
        }
        setLoading(true);
        try {
            const res = await fetch("/api/overtime", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                credentials: "same-origin",
                body: JSON.stringify({
                    ...form,
                    reason: form.reason.trim(),
                }),
            });
            if (res.ok) {
                const data: OvertimeRequest = await res.json();
                setRequests((prev) => [data, ...prev]);
                clearOvertimeDraft();
                setShowForm(false);
                resetForm();
                toast(
                    data.assignedManagerId
                        ? "Pengajuan lembur dikirim ke atasan langsung Anda."
                        : "Pengajuan lembur dikirim ke HR untuk ditinjau.",
                    "success",
                );
            } else {
                toast(await getResponseErrorMessage(res, "Gagal mengajukan lembur."), "error");
            }
        } catch (error) {
            reportClientError("EmployeeOvertimePage", "Gagal mengirim pengajuan lembur", error, {
                date: form.date,
                startTime: form.startTime,
                endTime: form.endTime,
            });
            toast("Pengajuan lembur belum terkirim karena koneksi bermasalah. Coba lagi.", "error");
        } finally {
            setLoading(false);
        }
    };

    const handleCancelPending = (req: OvertimeRequest) => {
        if (cancellingId) return;
        confirm({
            title: "Batalkan pengajuan lembur?",
            message: `Pengajuan lembur tanggal ${formatDisplayDate(req.date)} (${req.hours} jam) akan dihapus dan tidak dapat dikembalikan.`,
            confirmLabel: "Batalkan Pengajuan",
            cancelLabel: "Kembali",
            variant: "danger",
            onConfirm: async () => {
                setCancellingId(req.id);
                try {
                    const res = await fetch(`/api/overtime?id=${encodeURIComponent(req.id)}`, {
                        method: "DELETE",
                        credentials: "same-origin",
                    });
                    if (!res.ok) {
                        toast(await getResponseErrorMessage(res, "Gagal membatalkan pengajuan lembur."), "error");
                        return;
                    }
                    setRequests((prev) => prev.filter((item) => item.id !== req.id));
                    setSelectedReq(null);
                    toast("Pengajuan lembur dibatalkan.", "success");
                } catch (err) {
                    reportClientError("EmployeeOvertimePage", "Gagal membatalkan lembur", err, { id: req.id });
                    toast("Pembatalan gagal karena koneksi bermasalah. Coba lagi.", "error");
                } finally {
                    setCancellingId(null);
                }
            },
        });
    };

    const totalApproved = requests
        .filter((r) => r.status === "approved")
        .reduce((sum, r) => sum + (r.approvedHours ?? r.hours), 0);

    const filtered = requests.filter((r) => {
        if (filterStatus === "all") return true;
        if (filterStatus === "assigned") return r.source === "manager_assigned";
        return r.status === filterStatus;
    });
    const totalPages = Math.ceil(filtered.length / pageSize) || 1;
    const safeCurrentPage = Math.min(currentPage, totalPages);
    const paginated = filtered.slice((safeCurrentPage - 1) * pageSize, safeCurrentPage * pageSize);

    const canCancelSelected = Boolean(
        selectedReq && selectedReq.status === "pending" && selectedReq.source !== "manager_assigned",
    );

    return (
        <div className="space-y-4">
            <PageHeader
                title="Lembur"
                subtitle={`Total disetujui: ${Number(totalApproved.toFixed(2))} jam`}
                icon={Clock4}
                action={
                    <button
                        type="button"
                        onClick={() => setShowForm(true)}
                        className="btn btn-primary btn-sm"
                    >
                        <Plus className="w-4 h-4" /> Ajukan Lembur
                    </button>
                }
            />

            {/* Filter Pills */}
            <div className="flex gap-1.5 overflow-x-auto pb-1">
                {(
                    [
                        { key: "all", label: "Semua" },
                        { key: "assigned", label: "Perintah Atasan" },
                        { key: "pending", label: "Menunggu" },
                        { key: "approved", label: "Disetujui" },
                        { key: "rejected", label: "Ditolak" },
                    ] as const
                ).map((item) => (
                    <button
                        key={item.key}
                        type="button"
                        onClick={() => {
                            setFilterStatus(item.key);
                            setCurrentPage(1);
                        }}
                        className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap transition-all ${
                            filterStatus === item.key
                                ? "bg-[var(--primary)] text-white shadow-sm"
                                : "bg-[var(--card)] text-[var(--text-secondary)] border border-[var(--border)]"
                        }`}
                    >
                        {item.label}
                    </button>
                ))}
            </div>

            {/* List */}
            {loadingList ? (
                <ListSkeleton count={3} label="Memuat data lembur" />
            ) : loadError ? (
                <StateCard
                    variant="error"
                    title={loadError}
                    action={
                        <button type="button" onClick={() => void fetchMyOvertime()} className="btn btn-secondary btn-sm">
                            Coba Lagi
                        </button>
                    }
                />
            ) : filtered.length === 0 ? (
                <EmptyState
                    icon={Clock4}
                    title={filterStatus === "assigned" ? "Belum ada perintah lembur dari atasan" : "Belum ada catatan lembur"}
                />
            ) : (
                <div className="space-y-2.5">
                    {paginated.map((req) => {
                        const isAssigned = req.source === "manager_assigned";
                        const effHours = req.approvedHours ?? req.hours;
                        return (
                            <button
                                key={req.id}
                                type="button"
                                onClick={() => setSelectedReq(req)}
                                className="w-full text-left emp-surface p-4 space-y-2 transition-colors hover:border-[var(--primary)]/40"
                            >
                                <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            <p className="text-sm font-bold text-[var(--text-primary)]">
                                                {formatDisplayDate(req.date)}
                                            </p>
                                            <span
                                                className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                                                    isAssigned
                                                        ? "bg-sky-50 text-sky-700 border border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800"
                                                        : "bg-[var(--secondary)] text-[var(--text-secondary)]"
                                                }`}
                                            >
                                                {getOvertimeSourceLabel(req.source)}
                                            </span>
                                            {req.isHoliday && (
                                                <span className="px-1.5 py-0.5 rounded bg-orange-50 text-orange-700 text-[10px] font-semibold dark:bg-orange-950/40 dark:text-orange-300">
                                                    Hari Libur
                                                </span>
                                            )}
                                        </div>
                                        <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                                            {formatDisplayTime(req.startTime)} - {formatDisplayTime(req.endTime)} ({effHours} jam)
                                        </p>
                                    </div>
                                    <StatusBadge tone={getOvertimeStatusTone(req.status)}>
                                        {getOvertimeApprovalStatusLabel(req)}
                                    </StatusBadge>
                                </div>

                                <p className="text-xs text-[var(--text-muted)] line-clamp-2">{req.reason}</p>

                                <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[var(--border)] text-[11px] text-[var(--text-muted)]">
                                    <span>
                                        {isAssigned
                                            ? `Ditugaskan oleh ${stripGelar(req.createdByNameSnapshot || req.assignedManager?.name || "Atasan")}`
                                            : req.status === "pending"
                                                ? req.assignedManager?.name
                                                    ? `Menunggu ${stripGelar(req.assignedManager.name)}`
                                                    : "Menunggu persetujuan HR"
                                                : `Oleh ${stripGelar(req.decidedByNameSnapshot || "HR")}`}
                                    </span>
                                    <span
                                        className={`inline-flex items-center gap-1 font-medium ${
                                            req.hrAcknowledgedAt ? "text-emerald-600 dark:text-emerald-400" : ""
                                        }`}
                                    >
                                        {req.hrAcknowledgedAt && <CheckCheck className="w-3 h-3" />}
                                        {getOvertimeHrAcknowledgeLabel(req)}
                                    </span>
                                </div>
                            </button>
                        );
                    })}

                    <DataTablePagination
                        currentPage={safeCurrentPage}
                        totalPages={totalPages}
                        totalItems={filtered.length}
                        pageSize={pageSize}
                        onPageChange={setCurrentPage}
                        onPageSizeChange={(s) => {
                            setPageSize(s);
                            setCurrentPage(1);
                        }}
                        pageSizeOptions={[5, 10, 20]}
                        itemLabel="pengajuan"
                    />
                </div>
            )}

            {/* Create Overtime Sheet (Flow 2 & Flow 3 Fallback) */}
            <ResponsiveSheet
                isOpen={showForm}
                onClose={() => {
                    if (!loading) setShowForm(false);
                }}
                title="Ajukan Lembur"
                description="Isi detail jam lembur mandiri bila belum ada perintah lembur dari atasan."
                size="md"
                disableClose={loading}
                footer={
                    <button
                        type="submit"
                        form="employee-overtime-form"
                        disabled={loading || Boolean(durationError)}
                        className="btn btn-primary w-full"
                    >
                        {loading ? (
                            <>
                                <Loader2 className="w-4 h-4 animate-spin" />
                                Mengirim...
                            </>
                        ) : (
                            "Kirim Pengajuan"
                        )}
                    </button>
                }
            >
                <form id="employee-overtime-form" onSubmit={handleSubmit} className="space-y-3.5">
                    <DraftNotice
                        compact
                        visible={overtimeDraftRestored}
                        onDiscard={() => {
                            discardOvertimeDraft();
                            resetForm();
                        }}
                    />

                    <NoticeBox kind="info">
                        {directManager ? (
                            <>
                                Pengajuan akan dikirim ke atasan langsung Anda (<strong>{stripGelar(directManager.name)}</strong>)
                                untuk persetujuan, lalu diteruskan untuk diketahui HR.
                            </>
                        ) : (
                            <>
                                Anda belum memiliki atasan langsung terdaftar. Pengajuan akan langsung ditinjau oleh <strong>HR</strong>.
                            </>
                        )}
                    </NoticeBox>

                    <div className="form-group">
                        <label className="form-label">Tanggal Lembur</label>
                        <input
                            type="date"
                            className="form-input"
                            value={form.date}
                            onChange={(e) => setForm({ ...form, date: e.target.value })}
                            required
                        />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <div className="form-group">
                            <label className="form-label">Jam Mulai (WIB)</label>
                            <input
                                type="time"
                                className="form-input"
                                value={form.startTime}
                                onChange={(e) => setForm({ ...form, startTime: e.target.value })}
                                required
                            />
                        </div>
                        <div className="form-group">
                            <label className="form-label">Jam Selesai (WIB)</label>
                            <input
                                type="time"
                                className="form-input"
                                value={form.endTime}
                                onChange={(e) => setForm({ ...form, endTime: e.target.value })}
                                required
                            />
                        </div>
                    </div>

                    {durationError ? (
                        <NoticeBox kind="warning">{durationError}</NoticeBox>
                    ) : (
                        <div className="space-y-2">
                            <p className="text-xs text-[var(--text-secondary)]">
                                Estimasi durasi: <strong className="text-[var(--text-primary)]">{durationPreview} jam</strong>
                            </p>
                            {pasal26Eval && pasal26Eval.warnings.length > 0 && (
                                <NoticeBox kind="warning">
                                    <ul className="list-disc pl-4 space-y-0.5">
                                        {pasal26Eval.warnings.map((msg) => (
                                            <li key={msg}>{msg}</li>
                                        ))}
                                    </ul>
                                </NoticeBox>
                            )}
                        </div>
                    )}

                    <div className="form-group">
                        <label className="form-label">Alasan Lembur</label>
                        <textarea
                            className="form-input min-h-[84px]"
                            placeholder="Jelaskan alasan dan pekerjaan yang dilakukan..."
                            value={form.reason}
                            onChange={(e) => setForm({ ...form, reason: e.target.value })}
                            maxLength={1000}
                            required
                        />
                    </div>

                    <label className="flex items-center gap-2.5 p-3 rounded-xl bg-[var(--secondary)]/60 border border-[var(--border)] cursor-pointer">
                        <input
                            type="checkbox"
                            checked={form.isHoliday}
                            onChange={(e) => setForm({ ...form, isHoliday: e.target.checked })}
                            className="w-4 h-4 rounded accent-[var(--primary)]"
                        />
                        <span className="text-xs font-medium text-[var(--text-primary)]">
                            Hari Libur / Istirahat Mingguan
                        </span>
                    </label>
                </form>
            </ResponsiveSheet>

            {/* Detail Sheet */}
            <ResponsiveSheet
                isOpen={Boolean(selectedReq)}
                onClose={() => {
                    if (!cancellingId) setSelectedReq(null);
                }}
                title={selectedReq ? formatDisplayDate(selectedReq.date) : "Detail Lembur"}
                description={selectedReq ? getOvertimeSourceLabel(selectedReq.source) : undefined}
                size="md"
                disableClose={Boolean(cancellingId)}
                footer={
                    canCancelSelected && selectedReq ? (
                        <button
                            type="button"
                            disabled={cancellingId === selectedReq.id}
                            onClick={() => void handleCancelPending(selectedReq)}
                            className="btn btn-secondary text-red-600 w-full"
                        >
                            {cancellingId === selectedReq.id ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                                <Trash2 className="w-4 h-4" />
                            )}
                            Batalkan Pengajuan
                        </button>
                    ) : undefined
                }
            >
                {selectedReq && (
                    <div className="space-y-4">
                        <StepperTimeline steps={buildOvertimeStepperSteps(selectedReq)} />

                        <div className="flex flex-wrap items-center gap-2">
                            <StatusBadge tone={getOvertimeStatusTone(selectedReq.status)}>
                                {getOvertimeApprovalStatusLabel(selectedReq)}
                            </StatusBadge>
                            {selectedReq.isHoliday && (
                                <span className="px-2 py-0.5 rounded-full bg-orange-50 text-orange-700 text-xs font-semibold dark:bg-orange-950/40 dark:text-orange-300">
                                    Hari Libur / Istirahat
                                </span>
                            )}
                        </div>

                        <div className="grid grid-cols-2 gap-3 text-xs">
                            <div className="p-2.5 rounded-lg bg-[var(--secondary)]/50">
                                <p className="text-[11px] text-[var(--text-muted)]">Waktu</p>
                                <p className="font-semibold text-[var(--text-primary)] mt-0.5">
                                    {formatDisplayTime(selectedReq.startTime)} - {formatDisplayTime(selectedReq.endTime)}
                                </p>
                            </div>
                            <div className="p-2.5 rounded-lg bg-[var(--secondary)]/50">
                                <p className="text-[11px] text-[var(--text-muted)]">Durasi</p>
                                <p className="font-semibold text-[var(--text-primary)] mt-0.5">
                                    {selectedReq.approvedHours != null && selectedReq.approvedHours !== selectedReq.hours
                                        ? `${selectedReq.approvedHours} jam (diajukan ${selectedReq.hours} jam)`
                                        : `${selectedReq.approvedHours ?? selectedReq.hours} jam`}
                                </p>
                            </div>
                        </div>

                        <div className="p-3 rounded-lg bg-[var(--secondary)]/50 space-y-1">
                            <p className="text-[11px] font-semibold text-[var(--text-muted)]">Alasan / Pekerjaan</p>
                            <p className="text-xs text-[var(--text-primary)] whitespace-pre-wrap">{selectedReq.reason}</p>
                        </div>

                        {selectedReq.decisionNote && (
                            <div className="p-3 rounded-lg border border-[var(--border)] space-y-1">
                                <p className="text-[11px] font-semibold text-[var(--text-muted)]">
                                    Catatan {stripGelar(selectedReq.decidedByNameSnapshot || "Peninjau")}
                                </p>
                                <p className="text-xs text-[var(--text-primary)]">{selectedReq.decisionNote}</p>
                            </div>
                        )}

                        {selectedReq.assignedManagerId && selectedReq.status !== "pending" && (
                            <NoticeBox kind={selectedReq.hrAcknowledgedAt ? "success" : "info"}>
                                {selectedReq.hrAcknowledgedAt
                                    ? `Sudah diketahui HR (${selectedReq.hrAcknowledgedByName || "Admin HR"}).`
                                    : "Menunggu ditandai diketahui oleh HR."}
                            </NoticeBox>
                        )}
                    </div>
                )}
            </ResponsiveSheet>
        </div>
    );
}
