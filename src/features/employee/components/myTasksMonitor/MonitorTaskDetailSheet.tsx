"use client";

import Link from "next/link";
import {
    CalendarClock,
    CheckCircle2,
    Clock,
    ExternalLink,
    History,
    UserCheck,
} from "lucide-react";
import ResponsiveSheet from "@/components/ui/ResponsiveSheet";
import StatusBadge from "@/components/ui/StatusBadge";
import { stripGelar } from "@/lib/utils/formatters";
import MonitorTaskStepper from "./MonitorTaskStepper";
import MonitorTaskTimelineList from "./MonitorTaskTimelineList";
import {
    formatSelisihHari,
    formatWibDateTimeShort,
    getTaskAssessmentMeta,
    getTaskSourceMeta,
    getTaskWorkflowBadgeMeta,
    type PantauKinerjaRow,
    type PantauTaskItem,
} from "./helpers";

export interface SelectedMonitorTask {
    employee: Pick<PantauKinerjaRow, "employeeId" | "name" | "division" | "department">;
    task: PantauTaskItem;
}

interface MonitorTaskDetailSheetProps {
    selection: SelectedMonitorTask | null;
    onClose: () => void;
}

/**
 * Sheet/Modal detail & timeline kronologis satu tugas karyawan (3 bagian ringkas, tanpa duplikasi).
 * Bottom sheet di mobile, centered modal di desktop; penutupan lewat tombol X di header.
 */
export default function MonitorTaskDetailSheet({
    selection,
    onClose,
}: MonitorTaskDetailSheetProps) {
    const task = selection?.task ?? null;
    const employee = selection?.employee ?? null;

    const assessmentMeta = task ? getTaskAssessmentMeta(task) : null;
    const sourceMeta = task ? getTaskSourceMeta(task.sourceType) : null;
    const workflowMeta = task ? getTaskWorkflowBadgeMeta(task) : null;

    const employeeSubtitle = employee
        ? `${stripGelar(employee.name)} · ${employee.division !== "-" ? employee.division : employee.department}`
        : undefined;

    return (
        <ResponsiveSheet
            isOpen={Boolean(selection)}
            onClose={onClose}
            size="xl"
            title={task ? task.title : "Detail Tugas"}
            description={employeeSubtitle}
            closeLabel="Tutup detail tugas"
        >
            {task && assessmentMeta && sourceMeta && (
                <div className="space-y-4">
                    {/* 1. Progres & Penanganan */}
                    <section className="emp-surface p-4 space-y-3" aria-label="Progres dan penanganan">
                        <div className="flex flex-wrap items-center gap-1.5">
                            <StatusBadge tone={assessmentMeta.tone} icon={assessmentMeta.icon}>
                                {assessmentMeta.label}
                            </StatusBadge>
                            <StatusBadge tone={sourceMeta.tone} icon={sourceMeta.icon}>
                                {sourceMeta.label}
                            </StatusBadge>
                            {workflowMeta && (
                                <StatusBadge tone={workflowMeta.tone} icon={workflowMeta.icon}>
                                    {workflowMeta.label}
                                </StatusBadge>
                            )}
                            {task.belumTuntas && task.status === "Overdue" && (
                                <StatusBadge tone="warning">Tunggakan</StatusBadge>
                            )}
                        </div>

                        <MonitorTaskStepper steps={task.progressSteps} />

                        <div className="pt-2.5 border-t border-[var(--border)] flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[var(--text-secondary)]">
                            <span className="inline-flex items-center gap-1.5">
                                <UserCheck className="w-3.5 h-3.5 text-[var(--primary)] shrink-0" />
                                <span>
                                    Pemberi:{" "}
                                    <strong className="font-semibold text-[var(--text-primary)]">
                                        {stripGelar(task.assignerName)}
                                    </strong>
                                </span>
                            </span>

                            <span className="inline-flex items-center gap-1.5">
                                <CalendarClock className="w-3.5 h-3.5 text-[var(--primary)] shrink-0" />
                                <span>
                                    Tenggat:{" "}
                                    <strong className="font-semibold text-[var(--text-primary)] tabular-nums">
                                        {formatWibDateTimeShort(task.activeDeadlineAt)}
                                    </strong>
                                    {task.extensionsCount > 0 && (
                                        <span className="text-[var(--warning)] font-medium">
                                            {" "}({task.extensionsCount}× diperpanjang)
                                        </span>
                                    )}
                                </span>
                            </span>

                            {task.resubmitDueAt && (
                                <span className="inline-flex items-center gap-1.5">
                                    <Clock className="w-3.5 h-3.5 text-[var(--destructive-text)] shrink-0" />
                                    <span>
                                        Tenggat Revisi:{" "}
                                        <strong className="font-semibold text-[var(--destructive-text)] tabular-nums">
                                            {formatWibDateTimeShort(task.resubmitDueAt)}
                                        </strong>
                                    </span>
                                </span>
                            )}

                            {task.submittedAt && (
                                <span className="inline-flex items-center gap-1.5">
                                    <CheckCircle2 className="w-3.5 h-3.5 text-[var(--success)] shrink-0" />
                                    <span>
                                        Kumpul Pertama:{" "}
                                        <strong className="font-semibold text-[var(--text-primary)] tabular-nums">
                                            {formatWibDateTimeShort(task.submittedAt)}
                                        </strong>
                                        {task.selisihHari !== null && (
                                            <span className="text-[var(--text-muted)] font-medium">
                                                {" "}({formatSelisihHari(task.selisihHari)})
                                            </span>
                                        )}
                                    </span>
                                </span>
                            )}
                        </div>
                    </section>

                    {/* 2. Rincian Tugas */}
                    <section className="emp-surface p-4 space-y-2.5" aria-label="Rincian tugas">
                        <p className="emp-eyebrow">Rincian Tugas</p>

                        {task.meetingId && (
                            <div className="rounded-xl border border-[var(--border)] bg-[color-mix(in_srgb,var(--secondary)_55%,transparent)] px-3 py-2.5 space-y-2">
                                <div className="flex items-center gap-2 text-xs">
                                    <CalendarClock className="w-4 h-4 text-[var(--primary)] shrink-0" />
                                    <span className="font-semibold text-[var(--text-primary)] leading-snug">
                                        {task.meetingTitle}
                                    </span>
                                </div>
                                <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2">
                                    <Link
                                        href={`/employee/appointments/detail/${task.meetingId}`}
                                        className="btn btn-secondary btn-sm min-h-[38px] justify-center text-xs"
                                    >
                                        <ExternalLink className="w-3.5 h-3.5" />
                                        Detail E-Meeting
                                    </Link>
                                    <Link
                                        href={`/employee/appointments/detail/${task.meetingId}/history`}
                                        className="btn btn-secondary btn-sm min-h-[38px] justify-center text-xs"
                                    >
                                        <History className="w-3.5 h-3.5" />
                                        Riwayat Meeting
                                    </Link>
                                </div>
                            </div>
                        )}

                        {task.detail?.trim() ? (
                            <p className="text-xs text-[var(--text-secondary)] whitespace-pre-wrap break-words leading-relaxed">
                                {task.detail}
                            </p>
                        ) : (
                            <p className="text-xs text-[var(--text-muted)] italic">
                                Tidak ada catatan rincian tambahan pada tugas ini.
                            </p>
                        )}
                    </section>

                    {/* 3. Timeline Progres Lengkap */}
                    <section className="emp-surface p-4 space-y-3" aria-label="Timeline progres lengkap">
                        <div className="flex items-center justify-between gap-2">
                            <p className="emp-eyebrow flex items-center gap-1.5">
                                <Clock className="w-3.5 h-3.5 text-[var(--primary)]" />
                                Timeline Progres Lengkap
                            </p>
                            <span className="text-[10px] font-semibold text-[var(--text-muted)] tabular-nums">
                                {task.timeline.length} aktivitas
                            </span>
                        </div>
                        <MonitorTaskTimelineList task={task} />
                    </section>
                </div>
            )}
        </ResponsiveSheet>
    );
}
