"use client";

import {
    CalendarClock,
    Clock,
    Package,
    Smartphone,
    UserCheck,
} from "lucide-react";
import ResponsiveSheet from "@/components/ui/ResponsiveSheet";
import StatusBadge from "@/components/ui/StatusBadge";
import FeedbackMessage from "@/components/ui/FeedbackMessage";
import type { EmployeeTicketWithTimelineDto } from "@/lib/services/assetTickets/employeeTimeline";
import TicketProgressStepper from "./TicketProgressStepper";
import TicketTimelineList from "./TicketTimelineList";
import {
    formatWibDateTimeShort,
    getEmployeeTicketStatusMeta,
    getEmployeeTicketTypeMeta,
} from "./helpers";

interface TicketDetailSheetProps {
    ticket: EmployeeTicketWithTimelineDto | null;
    onClose: () => void;
}

/**
 * Sheet/Modal detail & timeline kronologis satu tiket aset karyawan (3 bagian ringkas, tanpa duplikasi).
 * Bottom sheet di mobile, centered modal di desktop.
 */
export default function TicketDetailSheet({ ticket, onClose }: TicketDetailSheetProps) {
    const statusMeta = ticket ? getEmployeeTicketStatusMeta(ticket.status) : null;
    const typeMeta = ticket ? getEmployeeTicketTypeMeta(ticket.type) : null;

    const assigneeName =
        ticket?.delegatedTo?.name ?? ticket?.activeTaskSummary?.assigneeName ?? null;
    const deadlineAt = ticket?.activeTaskSummary?.deadlineAt ?? null;
    const hasHandlingMeta = Boolean(assigneeName || deadlineAt);

    // Safeguard anti-hilang: tampilkan banner Tanggapan GA hanya bila belum tercatat di salah satu event timeline.
    const trimmedGaResponse = ticket?.gaResponse?.trim() ?? "";
    const hasUnloggedGaResponse =
        trimmedGaResponse.length > 0 &&
        !(ticket?.timeline ?? []).some((ev) => ev.detail?.includes(trimmedGaResponse));

    return (
        <ResponsiveSheet
            isOpen={Boolean(ticket)}
            onClose={onClose}
            size="xl"
            title={ticket ? ticket.title : "Detail Tiket Aset"}
            description={ticket ? ticket.ticketCode : undefined}
            closeLabel="Tutup detail tiket"
            footer={
                <div className="flex justify-end">
                    <button
                        type="button"
                        onClick={onClose}
                        className="btn btn-secondary btn-sm min-h-[40px] px-5"
                    >
                        Tutup
                    </button>
                </div>
            }
        >
            {ticket && statusMeta && typeMeta && (
                <div className="space-y-4">
                    {/* 1. Progres & Penanganan */}
                    <section className="emp-surface p-4 space-y-3" aria-label="Progres dan penanganan">
                        <div className="flex flex-wrap items-center gap-1.5">
                            <StatusBadge
                                tone={statusMeta.tone}
                                icon={statusMeta.icon}
                                className={statusMeta.spinIcon ? "[&_svg]:animate-spin" : ""}
                            >
                                {statusMeta.label}
                            </StatusBadge>
                            <StatusBadge tone={typeMeta.tone} icon={typeMeta.icon}>
                                {typeMeta.label}
                            </StatusBadge>
                            {ticket.activeTaskSummary?.isOverdue && (
                                <StatusBadge tone="danger">Melewati Tenggat</StatusBadge>
                            )}
                        </div>

                        <TicketProgressStepper steps={ticket.progressSteps} />

                        {hasHandlingMeta ? (
                            <div className="pt-2.5 border-t border-[var(--border)] flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-[var(--text-secondary)]">
                                {assigneeName && (
                                    <span className="inline-flex items-center gap-1.5">
                                        <UserCheck className="w-3.5 h-3.5 text-[var(--primary)] shrink-0" />
                                        <span>
                                            Petugas:{" "}
                                            <strong className="font-semibold text-[var(--text-primary)]">
                                                {assigneeName}
                                            </strong>
                                            {ticket.delegatedTo?.department && (
                                                <span className="text-[var(--text-muted)]">
                                                    {" "}· {ticket.delegatedTo.department}
                                                </span>
                                            )}
                                        </span>
                                    </span>
                                )}
                                {deadlineAt && (
                                    <span className="inline-flex items-center gap-1.5">
                                        <CalendarClock className="w-3.5 h-3.5 text-[var(--primary)] shrink-0" />
                                        <span>
                                            Target:{" "}
                                            <strong className="font-semibold text-[var(--text-primary)] tabular-nums">
                                                {formatWibDateTimeShort(deadlineAt)}
                                            </strong>
                                            {ticket.activeTaskSummary &&
                                                ticket.activeTaskSummary.extensionsCount > 0 && (
                                                    <span className="text-[var(--warning)] font-medium">
                                                        {" "}({ticket.activeTaskSummary.extensionsCount}× diperpanjang)
                                                    </span>
                                                )}
                                        </span>
                                    </span>
                                )}
                            </div>
                        ) : (
                            <p className="pt-2 border-t border-[var(--border)] text-xs text-[var(--text-secondary)]">
                                {ticket.currentProgressHeadline}
                            </p>
                        )}
                    </section>

                    {/* 2. Rincian Pengajuan */}
                    <section className="emp-surface p-4 space-y-2.5" aria-label="Rincian pengajuan">
                        <p className="emp-eyebrow">Rincian Pengajuan</p>
                        {ticket.asset && (
                            <div className="flex items-center gap-2 text-xs px-3 py-2 rounded-lg bg-[color-mix(in_srgb,var(--secondary)_55%,transparent)] border border-[var(--border)]">
                                <Package className="w-4 h-4 text-[var(--primary)] shrink-0" />
                                <span className="font-semibold text-[var(--text-primary)]">
                                    {ticket.asset.name}
                                </span>
                                <span className="font-mono text-[11px] text-[var(--text-muted)]">
                                    ({ticket.asset.assetCode})
                                </span>
                            </div>
                        )}
                        {ticket.simCard && (
                            <div className="flex items-center gap-2 text-xs px-3 py-2 rounded-lg bg-[color-mix(in_srgb,var(--secondary)_55%,transparent)] border border-[var(--border)]">
                                <Smartphone className="w-4 h-4 text-[var(--primary)] shrink-0" />
                                <span className="font-semibold text-[var(--text-primary)]">
                                    {ticket.simCard.phoneNumber}
                                </span>
                                <span className="text-[11px] text-[var(--text-muted)]">
                                    · {ticket.simCard.provider}
                                </span>
                            </div>
                        )}
                        <p className="text-xs text-[var(--text-secondary)] whitespace-pre-wrap break-words leading-relaxed">
                            {ticket.description}
                        </p>
                    </section>

                    {/* Fallback Tanggapan GA (hanya bila belum tercatat di timeline) */}
                    {hasUnloggedGaResponse && (
                        <FeedbackMessage
                            variant={ticket.status === "REJECTED" ? "error" : "success"}
                            title="Tanggapan Admin GA"
                            compact
                        >
                            {trimmedGaResponse}
                        </FeedbackMessage>
                    )}

                    {/* 3. Timeline Progres Lengkap */}
                    <section className="emp-surface p-4 space-y-3" aria-label="Timeline progres lengkap">
                        <div className="flex items-center justify-between gap-2">
                            <p className="emp-eyebrow flex items-center gap-1.5">
                                <Clock className="w-3.5 h-3.5 text-[var(--primary)]" />
                                Timeline Progres Lengkap
                            </p>
                            <span className="text-[10px] font-semibold text-[var(--text-muted)] tabular-nums">
                                {ticket.timeline.length} aktivitas
                            </span>
                        </div>
                        <TicketTimelineList ticket={ticket} />
                    </section>
                </div>
            )}
        </ResponsiveSheet>
    );
}
