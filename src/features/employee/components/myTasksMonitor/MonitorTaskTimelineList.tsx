"use client";

import {
    CalendarClock,
    CheckCircle2,
    ClipboardList,
    FileText,
    Paperclip,
    RotateCcw,
    Upload,
    UserCheck,
    type LucideIcon,
} from "lucide-react";
import StatusBadge from "@/components/ui/StatusBadge";
import type {
    MonitorTaskTimelineEvent,
    MonitorTaskTimelineKind,
} from "@/lib/services/workTaskMonitorTimeline";
import { formatWibDateTimeShort, type PantauTaskItem } from "./helpers";

const EVENT_ICON: Record<MonitorTaskTimelineKind, LucideIcon> = {
    CREATED: ClipboardList,
    ACCEPTED: UserCheck,
    DEADLINE_EXTENDED: CalendarClock,
    SUBMITTED: Upload,
    REVISION_REQUESTED: RotateCcw,
    VERIFIED_DONE: CheckCircle2,
};

const TONE_NODE_CLASS: Record<MonitorTaskTimelineEvent["tone"], string> = {
    neutral: "bg-[var(--neutral-bg)] text-[var(--neutral)] border-[var(--neutral-border)]",
    info: "bg-[var(--info-bg)] text-[var(--info)] border-[var(--info-border)]",
    warning: "bg-[var(--warning-bg)] text-[var(--warning)] border-[var(--warning-border)]",
    success: "bg-[var(--success-bg)] text-[var(--success)] border-[var(--success-border)]",
    danger: "bg-[var(--destructive-bg)] text-[var(--destructive-text)] border-[var(--destructive-border)]",
};

interface MonitorTaskTimelineListProps {
    task: PantauTaskItem;
}

/**
 * Daftar timeline kronologis vertikal baca-saja untuk satu tugas karyawan di Pantau Tugas.
 * Meniru kejelasan visual TicketTimelineList (/employee/assets) dengan batas privasi ketat:
 * lampiran hanya tampil sebagai badge jumlah tanpa tautan unduh.
 */
export default function MonitorTaskTimelineList({ task }: MonitorTaskTimelineListProps) {
    if (!task.timeline || task.timeline.length === 0) {
        return (
            <p className="text-xs text-[var(--text-muted)] py-2">
                Belum ada catatan aktivitas pada tugas ini.
            </p>
        );
    }

    return (
        <ol className="relative space-y-0" aria-label={`Timeline progres ${task.title}`}>
            {task.timeline.map((event, index) => {
                const Icon = EVENT_ICON[event.kind] ?? FileText;
                const isLastNode = index === task.timeline.length - 1;
                // Untuk tugas E-Meeting, nama meeting sudah tampil di bagian Rincian Tugas.
                const showDetail = Boolean(event.detail) && event.kind !== "CREATED";

                return (
                    <li key={event.id} className="relative flex gap-3 pb-4 last:pb-0">
                        {!isLastNode && (
                            <span
                                className="absolute left-[15px] top-8 bottom-0 w-px bg-[var(--border)]"
                                aria-hidden="true"
                            />
                        )}

                        <span
                            className={`relative z-10 w-8 h-8 rounded-full border flex items-center justify-center shrink-0 ${TONE_NODE_CLASS[event.tone]}`}
                        >
                            <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                        </span>

                        <div className="min-w-0 flex-1 pt-0.5">
                            <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                                <p className="text-xs sm:text-sm font-semibold text-[var(--text-primary)] leading-snug">
                                    {event.title}
                                </p>
                                <time
                                    dateTime={event.timestamp}
                                    className="text-[10px] font-medium text-[var(--text-muted)] shrink-0 tabular-nums"
                                >
                                    {formatWibDateTimeShort(event.timestamp)}
                                </time>
                            </div>

                            {event.actorLabel && (
                                <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                                    Oleh{" "}
                                    <span className="font-medium text-[var(--text-secondary)]">
                                        {event.actorLabel}
                                    </span>
                                </p>
                            )}

                            {showDetail && (
                                <p className="mt-1.5 text-xs text-[var(--text-secondary)] leading-relaxed whitespace-pre-wrap break-words rounded-lg border border-[var(--border)] bg-[color-mix(in_srgb,var(--secondary)_45%,transparent)] px-3 py-2">
                                    {event.detail}
                                </p>
                            )}

                            <div className="mt-1.5 flex flex-wrap gap-1.5 empty:hidden">
                                {event.kind === "DEADLINE_EXTENDED" && event.meta?.newDeadlineAt && (
                                    <StatusBadge tone="warning" icon={CalendarClock}>
                                        Tenggat baru: {formatWibDateTimeShort(event.meta.newDeadlineAt)}
                                    </StatusBadge>
                                )}
                                {event.kind === "REVISION_REQUESTED" && event.meta?.resubmitDueAt && (
                                    <StatusBadge tone="danger" icon={CalendarClock}>
                                        Tenggat revisi: {formatWibDateTimeShort(event.meta.resubmitDueAt)}
                                    </StatusBadge>
                                )}
                                {event.meta?.attachmentsCount && event.meta.attachmentsCount > 0 ? (
                                    <StatusBadge tone="neutral" icon={Paperclip}>
                                        {event.meta.attachmentsCount} lampiran dikumpulkan
                                    </StatusBadge>
                                ) : null}
                            </div>
                        </div>
                    </li>
                );
            })}
        </ol>
    );
}
