"use client";

import {
    CalendarClock,
    CheckCircle2,
    Clock,
    FileText,
    Paperclip,
    RefreshCw,
    Send,
    ShieldCheck,
    UserCheck,
    Wrench,
    XCircle,
    type LucideIcon,
} from "lucide-react";
import StatusBadge from "@/components/ui/StatusBadge";
import type {
    EmployeeTicketTimelineEvent,
    EmployeeTicketTimelineKind,
    EmployeeTicketWithTimelineDto,
} from "@/lib/services/assetTickets/employeeTimeline";
import { formatWibDateTimeShort, isTicketActiveStatus } from "./helpers";

const EVENT_ICON: Record<EmployeeTicketTimelineKind, LucideIcon> = {
    CREATED: Send,
    IN_PROGRESS: Wrench,
    DELEGATED: UserCheck,
    DEADLINE_EXTENDED: CalendarClock,
    TAKEOVER: RefreshCw,
    TASK_COMPLETED: CheckCircle2,
    APPROVED: ShieldCheck,
    RESOLVED: CheckCircle2,
    REJECTED: XCircle,
};

const TONE_NODE_CLASS: Record<EmployeeTicketTimelineEvent["tone"], string> = {
    neutral: "bg-[var(--neutral-bg)] text-[var(--neutral)] border-[var(--neutral-border)]",
    info: "bg-[var(--info-bg)] text-[var(--info)] border-[var(--info-border)]",
    warning: "bg-[var(--warning-bg)] text-[var(--warning)] border-[var(--warning-border)]",
    success: "bg-[var(--success-bg)] text-[var(--success)] border-[var(--success-border)]",
    danger: "bg-[var(--destructive-bg)] text-[var(--destructive-text)] border-[var(--destructive-border)]",
};

interface TicketTimelineListProps {
    ticket: EmployeeTicketWithTimelineDto;
    /** Tampilkan node status aktif di bagian akhir timeline untuk tiket yang masih berjalan. */
    showLiveStatusNode?: boolean;
    /** Mode ringkas untuk preview inline di dalam kartu. */
    compact?: boolean;
}

/**
 * Daftar timeline kronologis vertikal untuk tiket aset karyawan.
 * Seluruh warna mengikuti token semantik globals.css.
 */
export default function TicketTimelineList({
    ticket,
    showLiveStatusNode = true,
    compact = false,
}: TicketTimelineListProps) {
    const isActive = isTicketActiveStatus(ticket.status);
    const totalNodes = ticket.timeline.length + (showLiveStatusNode && isActive ? 1 : 0);

    if (ticket.timeline.length === 0) {
        return (
            <p className="text-xs text-[var(--text-muted)] py-2">
                Belum ada catatan riwayat pada tiket ini.
            </p>
        );
    }

    return (
        <ol className="relative space-y-0" aria-label={`Timeline progres ${ticket.ticketCode}`}>
            {ticket.timeline.map((event, index) => {
                const Icon = EVENT_ICON[event.kind] ?? FileText;
                const isLastNode = index === totalNodes - 1;

                return (
                    <li key={event.id} className="relative flex gap-3 pb-4 last:pb-0">
                        {/* Garis konektor vertikal */}
                        {!isLastNode && (
                            <span
                                className="absolute left-[15px] top-8 bottom-0 w-px bg-[var(--border)]"
                                aria-hidden="true"
                            />
                        )}

                        {/* Node ikon */}
                        <span
                            className={`relative z-10 w-8 h-8 rounded-full border flex items-center justify-center shrink-0 ${TONE_NODE_CLASS[event.tone]}`}
                        >
                            <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                        </span>

                        {/* Isi event */}
                        <div className={`min-w-0 flex-1 ${compact ? "pt-0.5" : "pt-0.5"}`}>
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
                                    Oleh <span className="font-medium text-[var(--text-secondary)]">{event.actorLabel}</span>
                                </p>
                            )}

                            {event.detail && (
                                <p className="mt-1.5 text-xs text-[var(--text-secondary)] leading-relaxed whitespace-pre-wrap break-words rounded-lg border border-[var(--border)] bg-[color-mix(in_srgb,var(--secondary)_45%,transparent)] px-3 py-2">
                                    {event.detail}
                                </p>
                            )}

                            {event.meta?.attachmentsCount && event.meta.attachmentsCount > 0 ? (
                                <div className="mt-1.5 flex flex-wrap gap-1.5">
                                    <StatusBadge tone="neutral" icon={Paperclip}>
                                        {event.meta.attachmentsCount} lampiran bukti penanganan
                                    </StatusBadge>
                                </div>
                            ) : null}
                        </div>
                    </li>
                );
            })}

            {/* Node status aktif (Live) untuk tiket PENDING / IN_PROGRESS */}
            {showLiveStatusNode && isActive && (
                <li className="relative flex gap-3 pt-0.5">
                    <span className="relative z-10 w-8 h-8 rounded-full border border-[var(--primary)] bg-[var(--accent)] text-[var(--accent-foreground)] flex items-center justify-center shrink-0">
                        <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1 pt-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                            <p className="text-xs sm:text-sm font-bold text-[var(--primary)]">
                                Tahap Berjalan Saat Ini
                            </p>
                            {ticket.activeTaskSummary?.isOverdue && (
                                <StatusBadge tone="danger">Melewati Tenggat</StatusBadge>
                            )}
                        </div>
                        <p className="text-xs text-[var(--text-secondary)] mt-0.5 leading-relaxed">
                            {ticket.currentProgressHeadline}
                        </p>
                    </div>
                </li>
            )}
        </ol>
    );
}
