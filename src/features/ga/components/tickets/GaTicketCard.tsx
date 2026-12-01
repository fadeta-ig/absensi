"use client";

import { memo } from "react";
import {
    ArrowRight,
    CalendarClock,
    CheckCircle,
    Clock,
    Loader2,
    Monitor,
    Package,
    Paperclip,
    Smartphone,
    Trash2,
    UserCheck,
    Wrench,
    XCircle,
} from "lucide-react";
import { formatDisplayDate, formatDisplayDateTime } from "@/lib/utils";
import {
    formatFileSize,
    getTicketStatusMeta,
    getTicketTypeMeta,
    type TicketStatus,
} from "@/features/ga/lib/assetLabels";
import {
    getDelegationTaskStatusLabel,
    type GaTicketItem,
} from "@/features/ga/lib/assetTicketTypes";

interface GaTicketCardProps {
    ticket: GaTicketItem;
    canMutate: boolean;
    onOpenAction: (ticket: GaTicketItem) => void;
    onOpenDelegate: (ticket: GaTicketItem) => void;
    onOpenExtend: (ticket: GaTicketItem) => void;
    onDelete: (ticket: GaTicketItem) => void;
}

function renderStatusBadge(status: TicketStatus) {
    const meta = getTicketStatusMeta(status);
    const icon =
        status === "PENDING" ? (
            <Clock className="w-3 h-3" />
        ) : status === "IN_PROGRESS" ? (
            <Loader2 className="w-3 h-3 animate-spin" />
        ) : status === "REJECTED" ? (
            <XCircle className="w-3 h-3" />
        ) : (
            <CheckCircle className="w-3 h-3" />
        );

    return (
        <span
            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border shrink-0 whitespace-nowrap"
            style={{ color: meta.color, backgroundColor: meta.bg, borderColor: meta.border }}
        >
            {icon}
            {meta.label}
        </span>
    );
}

function getResponseBoxStyle(status: TicketStatus): string {
    if (status === "REJECTED") {
        return "bg-[var(--destructive-bg)] text-[var(--destructive-text)] border-[var(--destructive-border)]";
    }
    if (status === "IN_PROGRESS" || status === "PENDING") {
        return "bg-[var(--info-bg)] text-[var(--info)] border-[var(--info-border)]";
    }
    return "bg-[var(--success-bg)] text-[var(--success)] border-[var(--success-border)]";
}

function GaTicketCardInner({
    ticket,
    canMutate,
    onOpenAction,
    onOpenDelegate,
    onOpenExtend,
    onDelete,
}: GaTicketCardProps) {
    const typeMeta = getTicketTypeMeta(ticket.type);
    const activeTask = ticket.activeTask;
    const isCompanyOwned =
        ticket.asset?.status === "COMPANY_OWNED" || ticket.asset?.holderType === "COMPANY_OWNED";
    const hasOpenDelegation = Boolean(
        activeTask &&
            !activeTask.isCancelled &&
            activeTask.assigneeStatus !== "SELESAI" &&
            activeTask.assigneeStatus !== "DIBATALKAN"
    );
    const attachments = (activeTask?.submissions ?? []).flatMap((s) => s.attachments);

    return (
        <article className="card p-5 space-y-3.5 hover:shadow-md transition-shadow flex flex-col">
            {/* Header Kartu */}
            <div className="flex justify-between items-start gap-2">
                <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-mono text-[var(--text-muted)] bg-[var(--secondary)] px-1.5 py-0.5 rounded">
                            {ticket.ticketCode}
                        </span>
                        <span
                            className="text-[10px] font-semibold px-2 py-0.5 rounded-full inline-flex items-center gap-1 border whitespace-nowrap"
                            style={{
                                color: typeMeta.color,
                                backgroundColor: typeMeta.bg,
                                borderColor: typeMeta.border,
                            }}
                        >
                            {ticket.type === "NEW_REQUEST" ? (
                                <Package className="w-3 h-3" />
                            ) : ticket.type === "DAMAGE_REPORT" ? (
                                <Monitor className="w-3 h-3" />
                            ) : (
                                <Wrench className="w-3 h-3" />
                            )}
                            {typeMeta.label}
                        </span>
                    </div>
                    <h3 className="font-bold text-[var(--text-primary)] text-sm leading-snug">
                        {ticket.title}
                    </h3>
                </div>
                {renderStatusBadge(ticket.status)}
            </div>

            {/* Info Pelapor / Sumber */}
            <div className="flex items-center gap-2.5 py-2 border-y border-[var(--border)]">
                <div className="w-8 h-8 rounded-full bg-[var(--primary)] flex items-center justify-center text-white text-xs font-bold shrink-0">
                    {(ticket.employee?.name ?? ticket.createdBy?.displayName ?? "GA").charAt(0).toUpperCase()}
                </div>
                <div className="flex-1 min-w-0">
                    {ticket.employee ? (
                        <>
                            <p className="text-xs font-bold text-[var(--text-primary)] truncate">
                                {ticket.employee.name}
                            </p>
                            <p className="text-[11px] text-[var(--text-muted)] truncate">
                                {ticket.employee.employeeId}
                                {ticket.employee.department ? ` · ${ticket.employee.department}` : ""}
                            </p>
                        </>
                    ) : (
                        <>
                            <p className="text-xs font-bold text-[var(--text-primary)] truncate">
                                {ticket.createdBy?.displayName ?? "Admin GA"}
                            </p>
                            <p className="text-[11px] text-[var(--text-muted)]">
                                Tiket Internal GA
                            </p>
                        </>
                    )}
                </div>
            </div>

            {/* Aset / Kartu SIM Terkait */}
            {ticket.asset && (
                <div className="p-2.5 bg-[var(--secondary)] rounded-lg text-xs border border-[var(--border)] flex items-center gap-2">
                    <Monitor className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                    <div className="min-w-0">
                        <span className="font-semibold text-[var(--text-primary)]">{ticket.asset.name}</span>{" "}
                        <span className="text-[var(--text-muted)] font-mono">({ticket.asset.assetCode})</span>
                    </div>
                </div>
            )}

            {ticket.simCard && (
                <div className="p-2.5 bg-[var(--secondary)] rounded-lg text-xs border border-[var(--border)] flex items-center gap-2">
                    <Smartphone className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                    <div className="min-w-0">
                        <span className="font-semibold text-[var(--text-primary)] font-mono">
                            {ticket.simCard.phoneNumber}
                        </span>{" "}
                        <span className="text-[var(--text-muted)]">
                            ({ticket.simCard.provider}
                            {ticket.simCard.expiredDate
                                ? ` · Exp ${formatDisplayDate(ticket.simCard.expiredDate)}`
                                : ""}
                            )
                        </span>
                    </div>
                </div>
            )}

            {/* Deskripsi */}
            <p className="text-xs text-[var(--text-secondary)] line-clamp-3 flex-1 whitespace-pre-line">
                {ticket.description}
            </p>

            {/* Panel Delegasi Aktif / Terakhir */}
            {ticket.delegatedTo && (
                <div className="p-2.5 rounded-lg border border-[var(--border)] bg-[color-mix(in_srgb,var(--primary)_6%,transparent)] space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--text-primary)] min-w-0">
                            <UserCheck className="w-3.5 h-3.5 text-[var(--primary)] shrink-0" />
                            <span className="truncate">{ticket.delegatedTo.name}</span>
                        </span>
                        {activeTask && (
                            <span
                                className={`text-[10px] font-semibold px-2 py-0.5 rounded-full shrink-0 ${
                                    activeTask.isOverdue
                                        ? "bg-[var(--destructive-bg)] text-[var(--destructive-text)]"
                                        : activeTask.assigneeStatus === "SELESAI"
                                          ? "bg-[var(--success-bg)] text-[var(--success)]"
                                          : activeTask.isCancelled
                                            ? "bg-[var(--neutral-bg)] text-[var(--text-muted)]"
                                            : "bg-[var(--info-bg)] text-[var(--info)]"
                                }`}
                            >
                                {activeTask.isOverdue
                                    ? "Terlambat"
                                    : getDelegationTaskStatusLabel(
                                          activeTask.assigneeStatus,
                                          activeTask.isCancelled
                                      )}
                            </span>
                        )}
                    </div>
                    <p className="text-[11px] text-[var(--text-muted)] truncate">
                        {ticket.delegatedTo.employeeId}
                        {ticket.delegatedTo.department ? ` · ${ticket.delegatedTo.department}` : ""}
                    </p>
                    {activeTask?.deadlineAt && (
                        <p
                            className={`text-[11px] flex items-center gap-1 ${
                                activeTask.isOverdue
                                    ? "text-[var(--destructive-text)] font-semibold"
                                    : "text-[var(--text-secondary)]"
                            }`}
                        >
                            <CalendarClock className="w-3 h-3 shrink-0" />
                            Tenggat: {formatDisplayDateTime(activeTask.deadlineAt)}
                            {activeTask.extensionsCount > 0
                                ? ` (diperpanjang ${activeTask.extensionsCount}x)`
                                : ""}
                        </p>
                    )}
                    {ticket.delegationNote && (
                        <p className="text-[11px] text-[var(--text-secondary)] italic line-clamp-2">
                            Instruksi: {ticket.delegationNote}
                        </p>
                    )}
                    {attachments.length > 0 && (
                        <div className="pt-1 border-t border-[var(--border)] flex flex-wrap gap-1.5">
                            {attachments.map((att, idx) => (
                                <a
                                    key={att.id}
                                    href={`/api/my-tasks/submissions/attachments/${att.id}`}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[var(--card)] border border-[var(--border)] text-[11px] font-medium text-[var(--primary)] hover:underline"
                                >
                                    <Paperclip className="w-3 h-3" />
                                    Bukti {idx + 1} ({formatFileSize(att.size)})
                                </a>
                            ))}
                        </div>
                    )}
                </div>
            )}

            {/* Tanggapan / Catatan Penyelesaian */}
            {ticket.gaResponse && (
                <div className={`text-[11px] border p-2.5 rounded-lg ${getResponseBoxStyle(ticket.status)}`}>
                    <p className="line-clamp-3 whitespace-pre-line">
                        <span className="font-bold">Catatan Penanganan:</span> {ticket.gaResponse}
                    </p>
                </div>
            )}

            {/* Footer & Tombol Aksi */}
            <div className="pt-3 border-t border-[var(--border)] mt-auto space-y-2.5">
                <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                    <span>Dibuat {formatDisplayDateTime(ticket.createdAt)}</span>
                    {ticket.resolvedAt && (
                        <span className="text-[var(--success)] font-medium">
                            Selesai {formatDisplayDate(ticket.resolvedAt)}
                        </span>
                    )}
                </div>

                {canMutate && (
                    <div className="flex flex-wrap items-center gap-1.5">
                        {!isCompanyOwned && ticket.status !== "REJECTED" && (
                            <button
                                type="button"
                                onClick={() => onOpenDelegate(ticket)}
                                className="btn btn-secondary btn-sm text-xs flex-1 min-w-[110px]"
                            >
                                <UserCheck className="w-3.5 h-3.5" />
                                {hasOpenDelegation ? "Pindahkan PIC" : "Delegasikan"}
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={() => onOpenAction(ticket)}
                            className="btn btn-primary btn-sm text-xs flex-1 min-w-[110px]"
                        >
                            Tindak Lanjut <ArrowRight className="w-3 h-3" />
                        </button>
                        {activeTask?.canExtendDeadline && (
                            <button
                                type="button"
                                onClick={() => onOpenExtend(ticket)}
                                className="btn btn-secondary btn-sm text-xs px-2.5"
                                title="Perpanjang tenggat tugas delegasi"
                                aria-label={`Perpanjang tenggat ${ticket.ticketCode}`}
                            >
                                <CalendarClock className="w-3.5 h-3.5" />
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={() => onDelete(ticket)}
                            className="btn btn-secondary btn-sm text-xs px-2.5 text-[var(--destructive-text)]"
                            title="Hapus tiket"
                            aria-label={`Hapus tiket ${ticket.ticketCode}`}
                        >
                            <Trash2 className="w-3.5 h-3.5" />
                        </button>
                    </div>
                )}
            </div>
        </article>
    );
}

const GaTicketCard = memo(GaTicketCardInner);
export default GaTicketCard;
