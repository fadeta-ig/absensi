"use client";

import {
    AlertTriangle,
    ArrowRight,
    Calendar,
    Clock,
    Hash,
    Package,
    ShieldCheck,
    Smartphone,
} from "lucide-react";
import EmptyState from "@/components/ui/EmptyState";
import StatusBadge from "@/components/ui/StatusBadge";
import type {
    EmployeeAssetItemDto,
    EmployeeSimCardItemDto,
    EmployeeTicketWithTimelineDto,
} from "@/lib/services/assetTickets/employeeTimeline";
import {
    formatWibDateShort,
    getAssetConditionMeta,
    isTicketActiveStatus,
} from "./helpers";

interface AssetInventoryListProps {
    assets: EmployeeAssetItemDto[];
    simCards: EmployeeSimCardItemDto[];
    tickets: EmployeeTicketWithTimelineDto[];
    onReportDamage: (asset: EmployeeAssetItemDto) => void;
    onOpenTicketDetail: (ticket: EmployeeTicketWithTimelineDto) => void;
}

/**
 * Daftar inventaris aset & kartu SIM yang dipegang karyawan dalam tata letak row vertikal ke bawah.
 * Menampilkan tautan langsung ke timeline tiket bila ada laporan aktif pada aset tersebut.
 */
export default function AssetInventoryList({
    assets,
    simCards,
    tickets,
    onReportDamage,
    onOpenTicketDetail,
}: AssetInventoryListProps) {
    const activeTicketByAssetId = new Map<string, EmployeeTicketWithTimelineDto>();
    for (const ticket of tickets) {
        if (!ticket.assetId || !isTicketActiveStatus(ticket.status)) continue;
        if (!activeTicketByAssetId.has(ticket.assetId)) {
            activeTicketByAssetId.set(ticket.assetId, ticket);
        }
    }

    return (
        <div className="space-y-6">
            {/* ─── Perangkat & Inventaris (Row Grid Vertikal) ─── */}
            <section className="space-y-3" aria-labelledby="emp-assets-heading">
                <div className="flex items-center justify-between gap-2">
                    <h2 id="emp-assets-heading" className="emp-eyebrow flex items-center gap-1.5">
                        <Package className="w-3.5 h-3.5 text-[var(--primary)]" />
                        Perangkat &amp; Inventaris ({assets.length})
                    </h2>
                </div>

                {assets.length === 0 ? (
                    <EmptyState
                        icon={Package}
                        title="Belum ada aset yang dipegang"
                        description="Anda belum tercatat memegang perangkat atau barang inventaris perusahaan. Gunakan tombol Ajukan Aset Baru bila membutuhkan perangkat kerja."
                    />
                ) : (
                    <div className="grid grid-cols-1 gap-3">
                        {assets.map((asset) => {
                            const kondisiMeta = getAssetConditionMeta(asset.kondisi);
                            const activeTicket = activeTicketByAssetId.get(asset.id) ?? null;
                            const specLine = [asset.manufacturer, asset.modelName]
                                .filter(Boolean)
                                .join(" · ");

                            return (
                                <article
                                    key={asset.id}
                                    className="emp-surface emp-surface-hover p-4 space-y-3"
                                >
                                    <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                                        {/* Kiri: Identitas + Metadata Row */}
                                        <div className="min-w-0 flex-1 space-y-1.5">
                                            <div className="flex flex-wrap items-center gap-1.5">
                                                <StatusBadge tone="neutral">
                                                    {asset.categoryRel.name || asset.categoryRel.prefix}
                                                </StatusBadge>
                                                <span className="text-[11px] font-mono font-semibold text-[var(--text-muted)]">
                                                    {asset.assetCode}
                                                </span>
                                                <StatusBadge tone={kondisiMeta.tone}>
                                                    {kondisiMeta.label}
                                                </StatusBadge>
                                            </div>

                                            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                                                <h3 className="text-sm sm:text-base font-bold text-[var(--text-primary)] leading-snug">
                                                    {asset.name}
                                                </h3>
                                                {specLine && (
                                                    <span className="text-xs text-[var(--text-secondary)]">
                                                        · {specLine}
                                                    </span>
                                                )}
                                            </div>

                                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-0.5 text-[11px] text-[var(--text-secondary)]">
                                                <span className="inline-flex items-center gap-1">
                                                    <Hash className="w-3 h-3 text-[var(--text-muted)]" />
                                                    Nomor Seri:{" "}
                                                    <strong className="font-mono font-medium text-[var(--text-primary)]">
                                                        {asset.serialNumber || "-"}
                                                    </strong>
                                                </span>
                                                <span className="inline-flex items-center gap-1">
                                                    <Calendar className="w-3 h-3 text-[var(--text-muted)]" />
                                                    Dipegang:{" "}
                                                    <strong className="font-medium text-[var(--text-primary)]">
                                                        {formatWibDateShort(asset.assignedAt)}
                                                    </strong>
                                                </span>
                                                {asset.imei && (
                                                    <span className="inline-flex items-center gap-1">
                                                        IMEI:{" "}
                                                        <strong className="font-mono font-medium text-[var(--text-primary)]">
                                                            {asset.imei}
                                                        </strong>
                                                    </span>
                                                )}
                                                {asset.warrantyExpiry && (
                                                    <span className="inline-flex items-center gap-1">
                                                        <ShieldCheck className="w-3 h-3 text-[var(--text-muted)]" />
                                                        Garansi s.d.{" "}
                                                        <strong className="font-medium text-[var(--text-primary)]">
                                                            {formatWibDateShort(asset.warrantyExpiry)}
                                                        </strong>
                                                    </span>
                                                )}
                                            </div>
                                        </div>

                                        {/* Kanan: Tombol Aksi */}
                                        <div className="flex flex-wrap items-center gap-2 sm:justify-end shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-[var(--border)]">
                                            {activeTicket && (
                                                <button
                                                    type="button"
                                                    onClick={() => onOpenTicketDetail(activeTicket)}
                                                    className="btn btn-secondary btn-sm"
                                                >
                                                    Pantau Progres
                                                </button>
                                            )}
                                            <button
                                                type="button"
                                                onClick={() => onReportDamage(asset)}
                                                className="btn btn-sm border border-[var(--warning-border)] bg-[var(--warning-bg)] text-[var(--warning)] hover:opacity-90"
                                            >
                                                <AlertTriangle className="w-3.5 h-3.5" />
                                                Lapor Kerusakan
                                            </button>
                                        </div>
                                    </div>

                                    {/* Strip Tiket Aktif (tampil penuh selebar baris bila aset sedang ditangani) */}
                                    {activeTicket && (
                                        <button
                                            type="button"
                                            onClick={() => onOpenTicketDetail(activeTicket)}
                                            className="w-full text-left px-3.5 py-2.5 rounded-xl bg-[var(--info-bg)] border border-[var(--info-border)] hover:opacity-90 transition-opacity flex items-center justify-between gap-3"
                                        >
                                            <div className="min-w-0 flex flex-col sm:flex-row sm:items-center gap-0.5 sm:gap-2">
                                                <span className="text-[11px] font-bold text-[var(--info)] inline-flex items-center gap-1 shrink-0">
                                                    <Clock className="w-3.5 h-3.5 shrink-0" />
                                                    Tiket Aktif · {activeTicket.ticketCode}
                                                </span>
                                                <span className="text-xs text-[var(--text-secondary)] truncate">
                                                    {activeTicket.currentProgressHeadline}
                                                </span>
                                            </div>
                                            <ArrowRight className="w-4 h-4 text-[var(--info)] shrink-0" />
                                        </button>
                                    )}
                                </article>
                            );
                        })}
                    </div>
                )}
            </section>

            {/* ─── Kartu SIM Perusahaan (Row Grid Vertikal) ─── */}
            {simCards.length > 0 && (
                <section className="space-y-3" aria-labelledby="emp-sim-heading">
                    <h2 id="emp-sim-heading" className="emp-eyebrow flex items-center gap-1.5">
                        <Smartphone className="w-3.5 h-3.5 text-[var(--primary)]" />
                        Kartu SIM Perusahaan ({simCards.length})
                    </h2>
                    <div className="grid grid-cols-1 gap-3">
                        {simCards.map((sim) => (
                            <article
                                key={sim.id}
                                className="emp-surface emp-surface-hover p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5"
                            >
                                <div className="min-w-0 space-y-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <StatusBadge tone="neutral">{sim.provider}</StatusBadge>
                                        <span className="font-mono text-sm font-bold text-[var(--text-primary)]">
                                            {sim.phoneNumber}
                                        </span>
                                    </div>
                                    {sim.notes && (
                                        <p className="text-xs text-[var(--text-secondary)]">
                                            {sim.notes}
                                        </p>
                                    )}
                                </div>

                                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[var(--text-muted)] shrink-0">
                                    {sim.assignedAt && (
                                        <span>
                                            Dipegang:{" "}
                                            <strong className="font-medium text-[var(--text-primary)]">
                                                {formatWibDateShort(sim.assignedAt)}
                                            </strong>
                                        </span>
                                    )}
                                    {sim.expiredDate && (
                                        <span>
                                            Aktif s.d.{" "}
                                            <strong className="font-medium text-[var(--text-primary)]">
                                                {formatWibDateShort(sim.expiredDate)}
                                            </strong>
                                        </span>
                                    )}
                                </div>
                            </article>
                        ))}
                    </div>
                </section>
            )}
        </div>
    );
}
