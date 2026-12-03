"use client";

import {
    AlertTriangle,
    ArrowRight,
    Calendar,
    Clock,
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
 * Daftar inventaris aset & kartu SIM yang dipegang karyawan.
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
            {/* ─── Barang Inventaris ─── */}
            <section className="space-y-3" aria-labelledby="emp-assets-heading">
                <div className="flex items-center justify-between gap-2">
                    <h2 id="emp-assets-heading" className="emp-eyebrow flex items-center gap-1.5">
                        <Package className="w-3.5 h-3.5 text-[var(--primary)]" />
                        Perangkat & Inventaris ({assets.length})
                    </h2>
                </div>

                {assets.length === 0 ? (
                    <EmptyState
                        icon={Package}
                        title="Belum ada aset yang dipegang"
                        description="Anda belum tercatat memegang perangkat atau barang inventaris perusahaan. Gunakan tombol Ajukan Aset Baru bila membutuhkan perangkat kerja."
                    />
                ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {assets.map((asset) => {
                            const kondisiMeta = getAssetConditionMeta(asset.kondisi);
                            const activeTicket = activeTicketByAssetId.get(asset.id) ?? null;
                            const specLine = [asset.manufacturer, asset.modelName]
                                .filter(Boolean)
                                .join(" · ");

                            return (
                                <article
                                    key={asset.id}
                                    className="emp-surface emp-surface-hover p-4 flex flex-col justify-between gap-3"
                                >
                                    <div className="space-y-2.5">
                                        <div className="flex items-start justify-between gap-2">
                                            <div className="min-w-0 space-y-1">
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                    <StatusBadge tone="neutral">
                                                        {asset.categoryRel.name || asset.categoryRel.prefix}
                                                    </StatusBadge>
                                                    <span className="text-[11px] font-mono font-medium text-[var(--text-muted)]">
                                                        {asset.assetCode}
                                                    </span>
                                                </div>
                                                <h3 className="text-sm sm:text-base font-bold text-[var(--text-primary)] leading-snug">
                                                    {asset.name}
                                                </h3>
                                                {specLine && (
                                                    <p className="text-xs text-[var(--text-secondary)]">
                                                        {specLine}
                                                    </p>
                                                )}
                                            </div>
                                            <StatusBadge tone={kondisiMeta.tone} className="shrink-0">
                                                {kondisiMeta.label}
                                            </StatusBadge>
                                        </div>

                                        <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px] pt-2 border-t border-[var(--border)]/70">
                                            <div>
                                                <dt className="text-[var(--text-muted)]">Nomor Seri</dt>
                                                <dd className="font-mono font-medium text-[var(--text-primary)] truncate">
                                                    {asset.serialNumber || "-"}
                                                </dd>
                                            </div>
                                            <div>
                                                <dt className="text-[var(--text-muted)] flex items-center gap-1">
                                                    <Calendar className="w-3 h-3" />
                                                    Mulai Dipegang
                                                </dt>
                                                <dd className="font-medium text-[var(--text-primary)]">
                                                    {formatWibDateShort(asset.assignedAt)}
                                                </dd>
                                            </div>
                                            {asset.imei && (
                                                <div>
                                                    <dt className="text-[var(--text-muted)]">IMEI</dt>
                                                    <dd className="font-mono font-medium text-[var(--text-primary)] truncate">
                                                        {asset.imei}
                                                    </dd>
                                                </div>
                                            )}
                                            {asset.warrantyExpiry && (
                                                <div>
                                                    <dt className="text-[var(--text-muted)] flex items-center gap-1">
                                                        <ShieldCheck className="w-3 h-3" />
                                                        Garansi s.d.
                                                    </dt>
                                                    <dd className="font-medium text-[var(--text-primary)]">
                                                        {formatWibDateShort(asset.warrantyExpiry)}
                                                    </dd>
                                                </div>
                                            )}
                                        </dl>

                                        {/* Tautan cepat bila ada tiket aktif pada aset ini */}
                                        {activeTicket && (
                                            <button
                                                type="button"
                                                onClick={() => onOpenTicketDetail(activeTicket)}
                                                className="w-full text-left px-3 py-2 rounded-xl bg-[var(--info-bg)] border border-[var(--info-border)] hover:opacity-90 transition-opacity flex items-center justify-between gap-2"
                                            >
                                                <div className="min-w-0">
                                                    <p className="text-[11px] font-bold text-[var(--info)] flex items-center gap-1">
                                                        <Clock className="w-3 h-3 shrink-0" />
                                                        Tiket Aktif · {activeTicket.ticketCode}
                                                    </p>
                                                    <p className="text-[11px] text-[var(--text-secondary)] truncate mt-0.5">
                                                        {activeTicket.currentProgressHeadline}
                                                    </p>
                                                </div>
                                                <ArrowRight className="w-4 h-4 text-[var(--info)] shrink-0" />
                                            </button>
                                        )}
                                    </div>

                                    <div className="pt-3 border-t border-[var(--border)] flex items-center justify-end gap-2">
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
                                </article>
                            );
                        })}
                    </div>
                )}
            </section>

            {/* ─── Kartu SIM Perusahaan (tampil bila karyawan memegang kartu SIM) ─── */}
            {simCards.length > 0 && (
                <section className="space-y-3" aria-labelledby="emp-sim-heading">
                    <h2 id="emp-sim-heading" className="emp-eyebrow flex items-center gap-1.5">
                        <Smartphone className="w-3.5 h-3.5 text-[var(--primary)]" />
                        Kartu SIM Perusahaan ({simCards.length})
                    </h2>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {simCards.map((sim) => (
                            <article key={sim.id} className="emp-surface p-4 space-y-2">
                                <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0">
                                        <StatusBadge tone="neutral">{sim.provider}</StatusBadge>
                                        <p className="font-mono text-sm font-bold text-[var(--text-primary)] mt-1">
                                            {sim.phoneNumber}
                                        </p>
                                    </div>
                                    {sim.expiredDate && (
                                        <span className="text-[11px] text-[var(--text-muted)] shrink-0">
                                            Aktif s.d. {formatWibDateShort(sim.expiredDate)}
                                        </span>
                                    )}
                                </div>
                                {sim.notes && (
                                    <p className="text-xs text-[var(--text-secondary)]">{sim.notes}</p>
                                )}
                            </article>
                        ))}
                    </div>
                </section>
            )}
        </div>
    );
}
