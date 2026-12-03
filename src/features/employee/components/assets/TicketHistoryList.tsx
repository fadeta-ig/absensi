"use client";

import { useMemo, useState } from "react";
import {
    CalendarClock,
    ChevronDown,
    ChevronUp,
    Clock,
    History,
    MessageSquare,
    Package,
    Plus,
    Search,
    Smartphone,
    UserCheck,
    X,
} from "lucide-react";
import EmptyState from "@/components/ui/EmptyState";
import FeedbackMessage from "@/components/ui/FeedbackMessage";
import StatusBadge from "@/components/ui/StatusBadge";
import type { EmployeeTicketWithTimelineDto } from "@/lib/services/assetTickets/employeeTimeline";
import TicketProgressStepper from "./TicketProgressStepper";
import TicketTimelineList from "./TicketTimelineList";
import {
    formatWibDateTimeShort,
    getEmployeeTicketStatusMeta,
    getEmployeeTicketTypeMeta,
    isTicketActiveStatus,
} from "./helpers";

export type TicketFilterKey = "ALL" | "ACTIVE" | "DONE" | "REJECTED";

interface TicketHistoryListProps {
    tickets: EmployeeTicketWithTimelineDto[];
    statusFilter: TicketFilterKey;
    onChangeStatusFilter: (next: TicketFilterKey) => void;
    onOpenDetail: (ticket: EmployeeTicketWithTimelineDto) => void;
    onCreateNewRequest: () => void;
}

/**
 * Daftar tiket aset & riwayat progres karyawan dengan stepper horizontal,
 * strip status aktif, toggle timeline kronologis inline, dan akses ke sheet detail penuh.
 */
export default function TicketHistoryList({
    tickets,
    statusFilter,
    onChangeStatusFilter,
    onOpenDetail,
    onCreateNewRequest,
}: TicketHistoryListProps) {
    const [search, setSearch] = useState("");
    const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

    const counts = useMemo(() => {
        let active = 0;
        let done = 0;
        let rejected = 0;
        for (const t of tickets) {
            if (isTicketActiveStatus(t.status)) active += 1;
            else if (t.status === "REJECTED") rejected += 1;
            else done += 1;
        }
        return { ALL: tickets.length, ACTIVE: active, DONE: done, REJECTED: rejected };
    }, [tickets]);

    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        return tickets.filter((t) => {
            if (statusFilter === "ACTIVE" && !isTicketActiveStatus(t.status)) return false;
            if (statusFilter === "DONE" && t.status !== "APPROVED" && t.status !== "RESOLVED") {
                return false;
            }
            if (statusFilter === "REJECTED" && t.status !== "REJECTED") return false;
            if (!q) return true;
            return (
                t.ticketCode.toLowerCase().includes(q) ||
                t.title.toLowerCase().includes(q) ||
                t.description.toLowerCase().includes(q) ||
                (t.asset?.name.toLowerCase().includes(q) ?? false) ||
                (t.asset?.assetCode.toLowerCase().includes(q) ?? false) ||
                (t.delegatedTo?.name.toLowerCase().includes(q) ?? false)
            );
        });
    }, [tickets, statusFilter, search]);

    const toggleInlineTimeline = (ticketId: string) => {
        setExpandedIds((prev) => ({ ...prev, [ticketId]: !prev[ticketId] }));
    };

    const filterTabs: Array<{ key: TicketFilterKey; label: string }> = [
        { key: "ALL", label: "Semua" },
        { key: "ACTIVE", label: "Berjalan" },
        { key: "DONE", label: "Selesai" },
        { key: "REJECTED", label: "Ditolak" },
    ];

    return (
        <div className="space-y-4">
            {/* Bar Filter & Pencarian */}
            <div className="emp-surface p-3.5 space-y-3">
                <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Filter status tiket">
                    {filterTabs.map((tab) => {
                        const active = statusFilter === tab.key;
                        return (
                            <button
                                key={tab.key}
                                type="button"
                                role="tab"
                                aria-selected={active}
                                onClick={() => onChangeStatusFilter(tab.key)}
                                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                                    active
                                        ? "border-[var(--primary)] bg-[var(--accent)] text-[var(--accent-foreground)]"
                                        : "border-[var(--border)] bg-[var(--card)] text-[var(--text-secondary)] hover:bg-[var(--secondary)]"
                                }`}
                            >
                                <span>{tab.label}</span>
                                <span className="rounded-full bg-[var(--secondary)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--text-primary)] tabular-nums">
                                    {counts[tab.key]}
                                </span>
                            </button>
                        );
                    })}
                </div>

                {tickets.length > 0 && (
                    <div className="relative">
                        <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[var(--text-muted)]" />
                        <input
                            type="text"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Cari kode tiket, judul, nama aset, atau petugas..."
                            className="form-input pl-8 pr-8 text-xs"
                        />
                        {search && (
                            <button
                                type="button"
                                aria-label="Bersihkan pencarian"
                                onClick={() => setSearch("")}
                                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                            >
                                <X className="w-3.5 h-3.5" />
                            </button>
                        )}
                    </div>
                )}
            </div>

            {/* Daftar Tiket */}
            {tickets.length === 0 ? (
                <EmptyState
                    icon={MessageSquare}
                    title="Belum ada tiket aset"
                    description="Pengajuan aset baru maupun laporan kerusakan perangkat yang Anda kirim beserta timeline progresnya akan tampil di sini."
                    action={
                        <button
                            type="button"
                            onClick={onCreateNewRequest}
                            className="btn btn-primary btn-sm"
                        >
                            <Plus className="w-4 h-4" />
                            Ajukan Aset Baru
                        </button>
                    }
                />
            ) : filtered.length === 0 ? (
                <EmptyState
                    icon={Search}
                    title="Tidak ada tiket yang cocok"
                    description="Coba ubah filter status atau kata kunci pencarian."
                    action={
                        <button
                            type="button"
                            onClick={() => {
                                onChangeStatusFilter("ALL");
                                setSearch("");
                            }}
                            className="btn btn-secondary btn-sm"
                        >
                            Tampilkan Semua Tiket
                        </button>
                    }
                />
            ) : (
                <div className="space-y-3">
                    {filtered.map((ticket) => {
                        const statusMeta = getEmployeeTicketStatusMeta(ticket.status);
                        const typeMeta = getEmployeeTicketTypeMeta(ticket.type);
                        const isActive = isTicketActiveStatus(ticket.status);
                        const isExpanded = Boolean(expandedIds[ticket.id]);
                        const latestEvent = ticket.timeline[ticket.timeline.length - 1] ?? null;

                        return (
                            <article
                                key={ticket.id}
                                className="emp-surface emp-surface-hover p-4 space-y-3"
                            >
                                {/* Baris atas: Kode, jenis, judul, status */}
                                <div className="flex items-start justify-between gap-3">
                                    <div className="min-w-0 space-y-1">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            <span className="text-[11px] font-mono font-semibold text-[var(--text-muted)]">
                                                {ticket.ticketCode}
                                            </span>
                                            <StatusBadge tone={typeMeta.tone} icon={typeMeta.icon}>
                                                {typeMeta.label}
                                            </StatusBadge>
                                            {ticket.activeTaskSummary?.isOverdue && (
                                                <StatusBadge tone="danger">Melewati Tenggat</StatusBadge>
                                            )}
                                        </div>
                                        <h3 className="font-bold text-sm sm:text-base text-[var(--text-primary)] leading-snug">
                                            {ticket.title}
                                        </h3>
                                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--text-secondary)]">
                                            {ticket.asset && (
                                                <span className="inline-flex items-center gap-1">
                                                    <Package className="w-3 h-3 text-[var(--text-muted)]" />
                                                    {ticket.asset.name} ({ticket.asset.assetCode})
                                                </span>
                                            )}
                                            {ticket.simCard && (
                                                <span className="inline-flex items-center gap-1">
                                                    <Smartphone className="w-3 h-3 text-[var(--text-muted)]" />
                                                    {ticket.simCard.phoneNumber} ({ticket.simCard.provider})
                                                </span>
                                            )}
                                        </div>
                                    </div>

                                    <StatusBadge
                                        tone={statusMeta.tone}
                                        icon={statusMeta.icon}
                                        className={`shrink-0 ${statusMeta.spinIcon ? "[&_svg]:animate-spin" : ""}`}
                                    >
                                        {statusMeta.label}
                                    </StatusBadge>
                                </div>

                                {/* Stepper Progres 4 Tahap */}
                                <TicketProgressStepper steps={ticket.progressSteps} />

                                {/* Strip Progres Terkini (jelas siapa yang menangani & target waktu) */}
                                <div className="rounded-xl border border-[var(--border)] bg-[color-mix(in_srgb,var(--secondary)_45%,transparent)] px-3 py-2.5 space-y-1.5">
                                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                        <p className="font-semibold text-[var(--text-primary)]">
                                            {ticket.currentProgressHeadline}
                                        </p>
                                        {latestEvent && (
                                            <span className="text-[10px] text-[var(--text-muted)] inline-flex items-center gap-1 tabular-nums">
                                                <Clock className="w-3 h-3" />
                                                Pembaruan {formatWibDateTimeShort(latestEvent.timestamp)}
                                            </span>
                                        )}
                                    </div>

                                    {(ticket.delegatedTo || ticket.activeTaskSummary?.deadlineAt) && (
                                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[var(--text-secondary)]">
                                            {(ticket.delegatedTo?.name || ticket.activeTaskSummary?.assigneeName) && (
                                                <span className="inline-flex items-center gap-1">
                                                    <UserCheck className="w-3.5 h-3.5 text-[var(--primary)]" />
                                                    Petugas:{" "}
                                                    <strong className="text-[var(--text-primary)]">
                                                        {ticket.delegatedTo?.name ?? ticket.activeTaskSummary?.assigneeName}
                                                    </strong>
                                                </span>
                                            )}
                                            {ticket.activeTaskSummary?.deadlineAt && (
                                                <span className="inline-flex items-center gap-1">
                                                    <CalendarClock className="w-3.5 h-3.5 text-[var(--primary)]" />
                                                    Target:{" "}
                                                    <strong className="text-[var(--text-primary)]">
                                                        {formatWibDateTimeShort(ticket.activeTaskSummary.deadlineAt)}
                                                    </strong>
                                                </span>
                                            )}
                                        </div>
                                    )}
                                </div>

                                {/* Tanggapan GA jika sudah ada */}
                                {ticket.gaResponse && (
                                    <FeedbackMessage
                                        variant={ticket.status === "REJECTED" ? "error" : "success"}
                                        title="Tanggapan Admin GA"
                                        compact
                                    >
                                        {ticket.gaResponse}
                                    </FeedbackMessage>
                                )}

                                {/* Timeline Kronologis Inline (expandable langsung di kartu) */}
                                {isExpanded && (
                                    <div className="pt-2 border-t border-[var(--border)]">
                                        <p className="emp-eyebrow mb-3 flex items-center gap-1.5">
                                            <History className="w-3.5 h-3.5 text-[var(--primary)]" />
                                            Riwayat Kronologis ({ticket.timeline.length} aktivitas)
                                        </p>
                                        <TicketTimelineList
                                            ticket={ticket}
                                            showLiveStatusNode={isActive}
                                            compact
                                        />
                                    </div>
                                )}

                                {/* Footer aksi kartu */}
                                <div className="pt-2.5 border-t border-[var(--border)] flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                                        Diajukan {formatWibDateTimeShort(ticket.createdAt)}
                                    </span>

                                    <div className="flex flex-wrap items-center gap-2">
                                        <button
                                            type="button"
                                            onClick={() => toggleInlineTimeline(ticket.id)}
                                            aria-expanded={isExpanded}
                                            className="btn btn-secondary btn-sm"
                                        >
                                            <History className="w-3.5 h-3.5" />
                                            {isExpanded
                                                ? "Sembunyikan Timeline"
                                                : `Timeline (${ticket.timeline.length})`}
                                            {isExpanded ? (
                                                <ChevronUp className="w-3.5 h-3.5" />
                                            ) : (
                                                <ChevronDown className="w-3.5 h-3.5" />
                                            )}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => onOpenDetail(ticket)}
                                            className="btn btn-primary btn-sm"
                                        >
                                            Detail Lengkap
                                        </button>
                                    </div>
                                </div>
                            </article>
                        );
                    })}
                </div>
            )}
        </div>
    );
}
