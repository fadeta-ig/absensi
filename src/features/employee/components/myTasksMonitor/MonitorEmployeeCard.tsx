"use client";

import { memo } from "react";
import { ChevronDown, ClipboardCheck, Clock, History } from "lucide-react";
import StatusBadge from "@/components/ui/StatusBadge";
import { stripGelar } from "@/lib/utils/formatters";
import MonitorTaskStepper from "./MonitorTaskStepper";
import {
    formatSelisihHari,
    formatWibDateTimeShort,
    getAccuracyTextClass,
    getTaskAssessmentMeta,
    getTaskSourceMeta,
    getTaskWorkflowBadgeMeta,
    type PantauKinerjaRow,
    type PantauTaskItem,
} from "./helpers";

interface MonitorEmployeeCardProps {
    row: PantauKinerjaRow;
    expanded: boolean;
    onToggleExpand: (employeeId: string) => void;
    onOpenTaskDetail: (employee: PantauKinerjaRow, task: PantauTaskItem) => void;
}

/**
 * Kartu kinerja satu karyawan mobile-first untuk General Manager / Pemantau Tugas.
 * Ketika dibuka, setiap tugas tampil dengan stepper progres 4 tahap, strip progres
 * terkini 1 baris, dan tombol utama "Detail & Timeline (N)" seperti /employee/assets.
 */
function MonitorEmployeeCard({
    row,
    expanded,
    onToggleExpand,
    onOpenTaskDetail,
}: MonitorEmployeeCardProps) {
    const unitLabel = row.division !== "-" ? row.division : row.department;

    const statItems = [
        {
            label: "Tepat",
            value: row.tepat,
            valueClass: row.tepat > 0 ? "text-[var(--success)]" : "text-[var(--text-muted)]",
            boxClass: "bg-[var(--secondary)]",
        },
        {
            label: "Overdue",
            value: row.overdue,
            valueClass: row.overdue > 0 ? "text-[var(--destructive-text)]" : "text-[var(--text-muted)]",
            boxClass: row.overdue > 0
                ? "bg-[var(--destructive-bg)] border border-[var(--destructive-border)]"
                : "bg-[var(--secondary)]",
        },
        {
            label: "Tunggakan",
            value: row.tunggakan,
            valueClass: row.tunggakan > 0 ? "text-[var(--warning)]" : "text-[var(--text-muted)]",
            boxClass: row.tunggakan > 0
                ? "bg-[var(--warning-bg)] border border-[var(--warning-border)]"
                : "bg-[var(--secondary)]",
        },
        {
            label: "Berjalan",
            value: row.onProgress,
            valueClass: row.onProgress > 0 ? "text-[var(--info)]" : "text-[var(--text-muted)]",
            boxClass: "bg-[var(--secondary)]",
        },
    ];

    return (
        <article className="emp-surface p-4 space-y-3">
            {/* Identitas & skor ketepatan */}
            <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-0.5">
                    <h2 className="text-sm sm:text-base font-bold text-[var(--text-primary)] leading-snug truncate">
                        {stripGelar(row.name)}
                    </h2>
                    <p className="text-[11px] text-[var(--text-muted)] truncate">
                        <span className="font-mono">{row.employeeId}</span> · {unitLabel}
                    </p>
                </div>

                <div className="text-right shrink-0">
                    <p className={`text-xl sm:text-2xl font-extrabold leading-none tabular-nums ${getAccuracyTextClass(row.tingkatKetepatan)}`}>
                        {row.tingkatKetepatan === null ? "-" : `${row.tingkatKetepatan}%`}
                    </p>
                    <p className="text-[10px] font-medium text-[var(--text-muted)] mt-0.5">
                        Ketepatan
                    </p>
                </div>
            </div>

            {/* Ringkasan 4 angka inti (label 1 kata agar rapi di layar 360px) */}
            <dl className="grid grid-cols-4 gap-1.5 text-center">
                {statItems.map((s) => (
                    <div key={s.label} className={`rounded-xl px-1.5 py-2 ${s.boxClass}`}>
                        <dd className={`text-sm sm:text-base font-extrabold leading-none tabular-nums ${s.valueClass}`}>
                            {s.value}
                        </dd>
                        <dt className="text-[10px] font-medium text-[var(--text-muted)] mt-1 leading-tight">
                            {s.label}
                        </dt>
                    </div>
                ))}
            </dl>

            {/* Metadata ringkas */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
                <span>
                    Total <strong className="text-[var(--text-primary)] tabular-nums">{row.total}</strong> tugas · Rata-rata kumpul{" "}
                    <strong className="text-[var(--text-secondary)] tabular-nums">
                        {formatSelisihHari(row.rataPengumpulan)}
                    </strong>
                </span>
                {row.awaitingVerification > 0 && (
                    <StatusBadge tone="info" icon={ClipboardCheck}>
                        {row.awaitingVerification} tunggu verifikasi
                    </StatusBadge>
                )}
            </div>

            {/* Tombol buka/tutup daftar tugas */}
            <button
                type="button"
                onClick={() => onToggleExpand(row.employeeId)}
                aria-expanded={expanded}
                className="btn btn-secondary btn-sm w-full min-h-[44px] justify-between px-3.5"
            >
                <span className="font-semibold">
                    {expanded
                        ? "Sembunyikan daftar tugas"
                        : `Lihat ${row.tasks.length} tugas & timeline`}
                </span>
                <ChevronDown
                    className={`w-4 h-4 shrink-0 transition-transform ${expanded ? "rotate-180" : ""}`}
                    aria-hidden="true"
                />
            </button>

            {/* Daftar kartu tugas bergaya /employee/assets */}
            {expanded && (
                <div className="space-y-3 pt-1">
                    {row.tasks.map((task) => {
                        const assessmentMeta = getTaskAssessmentMeta(task);
                        const sourceMeta = getTaskSourceMeta(task.sourceType);
                        const workflowMeta = getTaskWorkflowBadgeMeta(task);

                        return (
                            <div
                                key={`${task.taskId}-${row.employeeId}`}
                                className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-3.5 space-y-2.5 transition-colors hover:border-[color-mix(in_srgb,var(--primary)_40%,var(--border))]"
                            >
                                {/* Baris atas: Sumber, bottleneck, judul, penilaian */}
                                <div className="flex items-start justify-between gap-2.5">
                                    <div className="min-w-0 space-y-1">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            <StatusBadge tone={sourceMeta.tone} icon={sourceMeta.icon}>
                                                {sourceMeta.label}
                                            </StatusBadge>
                                            {workflowMeta && (
                                                <StatusBadge tone={workflowMeta.tone} icon={workflowMeta.icon}>
                                                    {workflowMeta.label}
                                                </StatusBadge>
                                            )}
                                        </div>
                                        <h3 className="text-sm font-bold text-[var(--text-primary)] leading-snug break-words">
                                            {task.title}
                                        </h3>
                                    </div>

                                    <StatusBadge
                                        tone={assessmentMeta.tone}
                                        icon={assessmentMeta.icon}
                                        className="shrink-0"
                                    >
                                        {assessmentMeta.label}
                                    </StatusBadge>
                                </div>

                                {/* Stepper progres 4 tahap */}
                                <MonitorTaskStepper steps={task.progressSteps} />

                                {/* Strip progres terkini 1 baris */}
                                <div className="rounded-xl border border-[var(--border)] bg-[color-mix(in_srgb,var(--secondary)_45%,transparent)] px-3 py-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 text-xs">
                                    <p className="font-semibold text-[var(--text-primary)] leading-snug">
                                        {task.currentProgressHeadline}
                                    </p>
                                    <span className="text-[10px] text-[var(--text-muted)] inline-flex items-center gap-1 tabular-nums shrink-0">
                                        <Clock className="w-3 h-3" aria-hidden="true" />
                                        Update {formatWibDateTimeShort(task.lastActivityAt)}
                                    </span>
                                </div>

                                {/* Footer kartu: pemberi, tenggat, tombol Detail & Timeline */}
                                <div className="pt-2 border-t border-[var(--border)] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                                    <div className="min-w-0 text-[11px] text-[var(--text-muted)] space-y-0.5">
                                        <p className="truncate">
                                            Dari <strong className="font-medium text-[var(--text-secondary)]">{stripGelar(task.assignerName)}</strong>
                                            {task.sourceType === "APPOINTMENTS" && task.meetingTitle ? ` · ${task.meetingTitle}` : ""}
                                        </p>
                                        <p className="tabular-nums">
                                            Tenggat {formatWibDateTimeShort(task.activeDeadlineAt)}
                                            {task.extensionsCount > 0 && (
                                                <span className="text-[var(--warning)] font-medium">
                                                    {" "}({task.extensionsCount}× perpanjang)
                                                </span>
                                            )}
                                            {task.selisihHari !== null && (
                                                <span> · Kumpul {formatSelisihHari(task.selisihHari)}</span>
                                            )}
                                        </p>
                                    </div>

                                    <button
                                        type="button"
                                        onClick={() => onOpenTaskDetail(row, task)}
                                        className="btn btn-primary btn-sm w-full sm:w-auto min-h-[40px] justify-center shrink-0"
                                    >
                                        <History className="w-3.5 h-3.5" aria-hidden="true" />
                                        Detail &amp; Timeline ({task.timeline.length})
                                    </button>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}
        </article>
    );
}

export default memo(MonitorEmployeeCard);
