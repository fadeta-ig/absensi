"use client";

import {
    CalendarClock,
    CheckCircle2,
    Clock,
    Package,
    Paperclip,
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
    isTicketActiveStatus,
} from "./helpers";

interface TicketDetailSheetProps {
    ticket: EmployeeTicketWithTimelineDto | null;
    onClose: () => void;
}

/**
 * Sheet/Modal detail lengkap & timeline kronologis satu tiket aset karyawan.
 * Bottom sheet di mobile, centered modal di desktop.
 */
export default function TicketDetailSheet({ ticket, onClose }: TicketDetailSheetProps) {
    const statusMeta = ticket ? getEmployeeTicketStatusMeta(ticket.status) : null;
    const typeMeta = ticket ? getEmployeeTicketTypeMeta(ticket.type) : null;
    const active = ticket ? isTicketActiveStatus(ticket.status) : false;

    return (
        <ResponsiveSheet
            isOpen={Boolean(ticket)}
            onClose={onClose}
            size="xl"
            title={ticket ? ticket.title : "Detail Tiket Aset"}
            description={
                ticket
                    ? `${ticket.ticketCode} · Diajukan ${formatWibDateTimeShort(ticket.createdAt)}`
                    : undefined
            }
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
                <div className="space-y-5">
                    {/* Baris badge status & jenis */}
                    <div className="flex flex-wrap items-center gap-2">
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

                    {/* Stepper Progres */}
                    <div className="emp-surface p-3.5">
                        <p className="emp-eyebrow mb-2">Tahapan Penanganan</p>
                        <TicketProgressStepper steps={ticket.progressSteps} />
                        <p className="mt-2.5 text-xs text-[var(--text-secondary)]">
                            {ticket.currentProgressHeadline}
                        </p>
                    </div>

                    {/* Info Petugas & Tenggat (jika ada delegasi) */}
                    {(ticket.delegatedTo || ticket.activeTaskSummary) && (
                        <div className="emp-surface p-3.5 space-y-2">
                            <p className="emp-eyebrow flex items-center gap-1.5">
                                <UserCheck className="w-3.5 h-3.5 text-[var(--primary)]" />
                                Informasi Penanganan
                            </p>
                            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                                {(ticket.delegatedTo?.name || ticket.activeTaskSummary?.assigneeName) && (
                                    <div>
                                        <dt className="text-[11px] text-[var(--text-muted)]">Petugas Ditugaskan</dt>
                                        <dd className="font-semibold text-[var(--text-primary)] mt-0.5">
                                            {ticket.delegatedTo?.name ?? ticket.activeTaskSummary?.assigneeName}
                                            {ticket.delegatedTo?.department && (
                                                <span className="font-normal text-[var(--text-muted)]">
                                                    {" "}· {ticket.delegatedTo.department}
                                                </span>
                                            )}
                                        </dd>
                                    </div>
                                )}
                                {ticket.activeTaskSummary?.deadlineAt && (
                                    <div>
                                        <dt className="text-[11px] text-[var(--text-muted)] flex items-center gap-1">
                                            <CalendarClock className="w-3 h-3" />
                                            Target Selesai
                                        </dt>
                                        <dd className="font-semibold text-[var(--text-primary)] mt-0.5">
                                            {formatWibDateTimeShort(ticket.activeTaskSummary.deadlineAt)}
                                            {ticket.activeTaskSummary.extensionsCount > 0 && (
                                                <span className="font-normal text-[var(--warning)]">
                                                    {" "}({ticket.activeTaskSummary.extensionsCount}× diperpanjang)
                                                </span>
                                            )}
                                        </dd>
                                    </div>
                                )}
                            </dl>
                            {ticket.delegationNote && (
                                <p className="text-xs text-[var(--text-secondary)] pt-2 border-t border-[var(--border)]">
                                    <span className="font-semibold text-[var(--text-primary)]">Catatan GA: </span>
                                    {ticket.delegationNote}
                                </p>
                            )}
                        </div>
                    )}

                    {/* Rincian Pengajuan & Aset Terkait */}
                    <div className="emp-surface p-3.5 space-y-2.5">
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
                    </div>

                    {/* Tanggapan Resmi GA */}
                    {ticket.gaResponse && (
                        <FeedbackMessage
                            variant={ticket.status === "REJECTED" ? "error" : "success"}
                            title="Tanggapan Admin GA"
                            compact
                        >
                            {ticket.gaResponse}
                        </FeedbackMessage>
                    )}

                    {/* Laporan Penyelesaian Petugas (jika selesai via delegasi) */}
                    {ticket.activeTaskSummary?.completedAt && (
                        <div className="rounded-xl border border-[var(--success-border)] bg-[var(--success-bg)] p-3.5 space-y-1.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <p className="text-xs font-bold text-[var(--success)] flex items-center gap-1.5">
                                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                                    Hasil Penanganan Petugas
                                </p>
                                <span className="text-[10px] font-medium text-[var(--success)] tabular-nums">
                                    {formatWibDateTimeShort(ticket.activeTaskSummary.completedAt)}
                                </span>
                            </div>
                            {ticket.activeTaskSummary.completionNote && (
                                <p className="text-xs text-[var(--text-primary)] whitespace-pre-wrap leading-relaxed">
                                    {ticket.activeTaskSummary.completionNote}
                                </p>
                            )}
                            {ticket.activeTaskSummary.attachmentsCount > 0 && (
                                <p className="text-[11px] text-[var(--text-secondary)] flex items-center gap-1 pt-0.5">
                                    <Paperclip className="w-3 h-3" />
                                    {ticket.activeTaskSummary.attachmentsCount} lampiran bukti penyelesaian tercatat oleh petugas.
                                </p>
                            )}
                        </div>
                    )}

                    {/* Timeline Kronologis Lengkap */}
                    <div className="emp-surface p-4 space-y-3">
                        <div className="flex items-center justify-between gap-2">
                            <p className="emp-eyebrow flex items-center gap-1.5">
                                <Clock className="w-3.5 h-3.5 text-[var(--primary)]" />
                                Timeline Progres Lengkap
                            </p>
                            <span className="text-[10px] font-semibold text-[var(--text-muted)] tabular-nums">
                                {ticket.timeline.length} aktivitas tercatat
                            </span>
                        </div>
                        <TicketTimelineList ticket={ticket} showLiveStatusNode={active} />
                    </div>
                </div>
            )}
        </ResponsiveSheet>
    );
}
