"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
    AlertCircle,
    Loader2,
    Plus,
    RotateCcw,
    Search,
    Ticket,
    UserCheck,
} from "lucide-react";
import { useToast } from "@/components/Toast";
import { useConfirm } from "@/components/ConfirmModal";
import { getFriendlyClientErrorMessage, getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import DataTablePagination from "@/components/ui/DataTablePagination";
import { useTablePagination } from "@/hooks/useTablePagination";
import {
    TICKET_FILTER_ORDER,
    getTicketStatusLabel,
    type TicketStatus,
} from "@/features/ga/lib/assetLabels";
import type {
    GaTicketItem,
    TicketRecipientOption,
} from "@/features/ga/lib/assetTicketTypes";
import GaTicketCard from "@/features/ga/components/tickets/GaTicketCard";
import CreateGaTicketModal from "@/features/ga/components/tickets/CreateGaTicketModal";
import DelegateTicketModal from "@/features/ga/components/tickets/DelegateTicketModal";
import TicketActionModal from "@/features/ga/components/tickets/TicketActionModal";
import ExtendDeadlineModal from "@/features/ga/components/tickets/ExtendDeadlineModal";

type DelegationFilter = "ALL" | "DELEGATED" | "UNDELEGATED";

function GATicketsContent() {
    const [tickets, setTickets] = useState<GaTicketItem[]>([]);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState("");
    const [canMutate, setCanMutate] = useState(false);

    const [search, setSearch] = useState("");
    const [statusFilter, setStatusFilter] = useState<"ALL" | TicketStatus>("ALL");
    const [delegationFilter, setDelegationFilter] = useState<DelegationFilter>("ALL");

    // Recipients lazy-loaded once when GA opens Create/Delegate modal
    const [recipients, setRecipients] = useState<TicketRecipientOption[]>([]);
    const [loadingRecipients, setLoadingRecipients] = useState(false);
    const recipientsLoadedRef = useRef(false);

    // Active Modals
    const [showCreateModal, setShowCreateModal] = useState(false);
    const [actionTicket, setActionTicket] = useState<GaTicketItem | null>(null);
    const [delegateTicket, setDelegateTicket] = useState<GaTicketItem | null>(null);
    const [extendTicket, setExtendTicket] = useState<GaTicketItem | null>(null);

    const toast = useToast();
    const confirm = useConfirm();
    const abortRef = useRef<AbortController | null>(null);

    const fetchTickets = useCallback(async () => {
        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;

        setLoading(true);
        setLoadError("");
        try {
            const [meRes, res] = await Promise.all([
                fetch("/api/auth/me", { signal: controller.signal }).catch(() => null),
                fetch("/api/ga/tickets", { signal: controller.signal }),
            ]);

            if (meRes && meRes.ok) {
                const me = (await meRes.json()) as { permissions?: string[] };
                const perms = Array.isArray(me.permissions) ? me.permissions : [];
                setCanMutate(perms.includes("ga.manage") && !perms.includes("hr.manage"));
            }

            if (!res.ok) {
                throw new Error(await getResponseErrorMessage(res, "Daftar tiket belum dapat dimuat."));
            }

            const data = await res.json();
            if (controller.signal.aborted) return;
            setTickets(Array.isArray(data) ? (data as GaTicketItem[]) : []);
        } catch (err) {
            if (err instanceof DOMException && err.name === "AbortError") return;
            reportClientError("GATicketsPage", "Gagal memuat data tiket GA", err);
            const message = getFriendlyClientErrorMessage(
                err,
                "Daftar tiket gagal dimuat. Periksa koneksi lalu coba lagi."
            );
            setTickets([]);
            setLoadError(message);
        } finally {
            if (!controller.signal.aborted) {
                setLoading(false);
            }
        }
    }, []);

    useEffect(() => {
        void fetchTickets();
        return () => abortRef.current?.abort();
    }, [fetchTickets]);

    const ensureRecipientsLoaded = useCallback(async () => {
        if (recipientsLoadedRef.current || loadingRecipients) return;
        setLoadingRecipients(true);
        try {
            const res = await fetch("/api/ga/tickets/recipients");
            if (res.ok) {
                const json = await res.json();
                setRecipients(Array.isArray(json.data) ? (json.data as TicketRecipientOption[]) : []);
                recipientsLoadedRef.current = true;
            }
        } catch (err) {
            reportClientError("GATicketsPage", "Gagal memuat daftar karyawan penerima delegasi", err);
            toast("Daftar karyawan belum berhasil dimuat.", "error");
        } finally {
            setLoadingRecipients(false);
        }
    }, [loadingRecipients, toast]);

    const handleOpenCreate = useCallback(() => {
        void ensureRecipientsLoaded();
        setShowCreateModal(true);
    }, [ensureRecipientsLoaded]);

    const handleOpenDelegate = useCallback(
        (ticket: GaTicketItem) => {
            void ensureRecipientsLoaded();
            setDelegateTicket(ticket);
        },
        [ensureRecipientsLoaded]
    );

    const handleDeleteTicket = useCallback(
        (ticket: GaTicketItem) => {
            const hasOpenTask = Boolean(
                ticket.activeTask &&
                    !ticket.activeTask.isCancelled &&
                    ticket.activeTask.assigneeStatus !== "SELESAI" &&
                    ticket.activeTask.assigneeStatus !== "DIBATALKAN"
            );
            confirm({
                title: `Hapus tiket ${ticket.ticketCode}?`,
                message: hasOpenTask
                    ? `Tiket "${ticket.title}" akan dihapus permanen dan tugas delegasi aktif milik ${ticket.delegatedTo?.name ?? "penerima"} di Tugas Saya akan otomatis dibatalkan.`
                    : `Tiket "${ticket.title}" akan dihapus secara permanen dari sistem.`,
                confirmLabel: "Ya, Hapus Tiket",
                cancelLabel: "Batal",
                variant: "danger",
                onConfirm: async () => {
                    try {
                        const res = await fetch(`/api/ga/tickets/${encodeURIComponent(ticket.id)}`, {
                            method: "DELETE",
                        });
                        if (!res.ok) {
                            throw new Error(await getResponseErrorMessage(res, "Tiket gagal dihapus."));
                        }
                        toast(`Tiket ${ticket.ticketCode} berhasil dihapus.`, "success");
                        await fetchTickets();
                    } catch (err) {
                        reportClientError("GATicketsPage", "Gagal menghapus tiket GA", err, {
                            ticketId: ticket.id,
                        });
                        toast(
                            getFriendlyClientErrorMessage(
                                err,
                                "Tiket belum terhapus. Periksa koneksi lalu coba lagi."
                            ),
                            "error"
                        );
                    }
                },
            });
        },
        [confirm, fetchTickets, toast]
    );

    const summary = useMemo(() => {
        let pending = 0;
        let delegatedActive = 0;
        let resolved = 0;
        for (const t of tickets) {
            if (t.status === "PENDING") pending++;
            if (t.status === "RESOLVED") resolved++;
            if (
                t.activeTask &&
                !t.activeTask.isCancelled &&
                t.activeTask.assigneeStatus !== "SELESAI" &&
                t.activeTask.assigneeStatus !== "DIBATALKAN"
            ) {
                delegatedActive++;
            }
        }
        return { total: tickets.length, pending, delegatedActive, resolved };
    }, [tickets]);

    const filteredTickets = useMemo(() => {
        const q = search.trim().toLowerCase();
        return tickets.filter((t) => {
            const matchSearch =
                !q ||
                t.title.toLowerCase().includes(q) ||
                t.ticketCode.toLowerCase().includes(q) ||
                (t.employee?.name.toLowerCase().includes(q) ?? false) ||
                (t.employee?.employeeId.toLowerCase().includes(q) ?? false) ||
                (t.delegatedTo?.name.toLowerCase().includes(q) ?? false) ||
                (t.asset?.name.toLowerCase().includes(q) ?? false) ||
                (t.asset?.assetCode.toLowerCase().includes(q) ?? false) ||
                (t.simCard?.phoneNumber.toLowerCase().includes(q) ?? false);

            const matchStatus = statusFilter === "ALL" || t.status === statusFilter;

            const isDelegated = Boolean(t.delegatedToEmployeeId);
            const matchDelegation =
                delegationFilter === "ALL" ||
                (delegationFilter === "DELEGATED" && isDelegated) ||
                (delegationFilter === "UNDELEGATED" && !isDelegated);

            return matchSearch && matchStatus && matchDelegation;
        });
    }, [tickets, search, statusFilter, delegationFilter]);

    const { currentPage, pageSize, setPage, setPageSize, resetPage, getSliceIndices } = useTablePagination({
        storageKey: "ga_tickets",
        totalItems: filteredTickets.length,
        defaultPageSize: 9,
    });
    const totalPages = Math.max(1, Math.ceil(filteredTickets.length / pageSize));

    const resetToFirstPage = useCallback(() => {
        if (currentPage !== 1) {
            setPage(1);
        } else {
            resetPage();
        }
    }, [currentPage, setPage, resetPage]);

    const paginatedTickets = useMemo(() => {
        const [start, end] = getSliceIndices(filteredTickets.length);
        return filteredTickets.slice(start, end);
    }, [filteredTickets, getSliceIndices]);

    const resetFilters = () => {
        setSearch("");
        setStatusFilter("ALL");
        setDelegationFilter("ALL");
        resetToFirstPage();
    };

    const hasActiveFilters = Boolean(
        search.trim() || statusFilter !== "ALL" || delegationFilter !== "ALL"
    );

    return (
        <div className="space-y-6 animate-[fadeIn_0.5s_ease]">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                    <h1 className="text-2xl font-bold text-[var(--text-primary)] flex items-center gap-2">
                        <Ticket className="w-6 h-6 text-[var(--accent-foreground)]" />
                        Tiket & Delegasi Aset GA
                    </h1>
                    <p className="text-sm text-[var(--text-secondary)] mt-1">
                        Tinjau tiket karyawan, buat tugas internal aset/SIM, selesaikan langsung, atau delegasikan ke karyawan yang tepat.
                    </p>
                </div>

                {canMutate && (
                    <button
                        type="button"
                        onClick={handleOpenCreate}
                        className="btn btn-primary shrink-0 inline-flex items-center gap-2"
                    >
                        <Plus className="w-4 h-4" />
                        Buat Tiket / Tugas
                    </button>
                )}
            </div>

            {/* Ringkasan Cepat */}
            {!loading && !loadError && (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                    <div className="card p-3.5">
                        <p className="text-[11px] font-semibold text-[var(--text-muted)] uppercase">Total Tiket</p>
                        <p className="text-xl font-extrabold text-[var(--text-primary)] mt-1">
                            {summary.total.toLocaleString("id-ID")}
                        </p>
                    </div>
                    <div className="card p-3.5">
                        <p className="text-[11px] font-semibold text-[var(--warning)] uppercase">Menunggu Tinjauan</p>
                        <p className="text-xl font-extrabold text-[var(--warning)] mt-1">
                            {summary.pending.toLocaleString("id-ID")}
                        </p>
                    </div>
                    <div className="card p-3.5">
                        <p className="text-[11px] font-semibold text-[var(--info)] uppercase flex items-center gap-1">
                            <UserCheck className="w-3.5 h-3.5" /> Delegasi Berjalan
                        </p>
                        <p className="text-xl font-extrabold text-[var(--info)] mt-1">
                            {summary.delegatedActive.toLocaleString("id-ID")}
                        </p>
                    </div>
                    <div className="card p-3.5">
                        <p className="text-[11px] font-semibold text-[var(--success)] uppercase">Selesai</p>
                        <p className="text-xl font-extrabold text-[var(--success)] mt-1">
                            {summary.resolved.toLocaleString("id-ID")}
                        </p>
                    </div>
                </div>
            )}

            {loadError && (
                <div
                    role="alert"
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--destructive-border)] bg-[var(--destructive-bg)] p-3.5 text-sm text-[var(--destructive-text)]"
                >
                    <div className="flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{loadError}</span>
                    </div>
                    <button
                        type="button"
                        onClick={() => void fetchTickets()}
                        className="shrink-0 px-3 py-1 rounded-lg bg-[var(--card)] border border-[var(--destructive-border)] text-xs font-semibold hover:opacity-90"
                    >
                        Coba Lagi
                    </button>
                </div>
            )}

            {/* Bar Filter */}
            <div className="card p-4 space-y-3">
                <div className="flex flex-col lg:flex-row gap-3">
                    <div className="relative flex-1">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-muted)]" />
                        <input
                            type="text"
                            placeholder="Cari kode tiket, judul, aset, nomor SIM, pelapor, atau penerima delegasi..."
                            className="form-input pl-10 w-full"
                            value={search}
                            onChange={(e) => {
                                setSearch(e.target.value);
                                resetToFirstPage();
                            }}
                        />
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                        {TICKET_FILTER_ORDER.map((status) => (
                            <button
                                key={status}
                                type="button"
                                aria-pressed={statusFilter === status}
                                onClick={() => {
                                    setStatusFilter(status);
                                    resetToFirstPage();
                                }}
                                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                                    statusFilter === status
                                        ? "bg-[var(--primary)] text-white shadow-sm"
                                        : "bg-[var(--secondary)] text-[var(--text-secondary)] hover:bg-[var(--muted)]"
                                }`}
                            >
                                {getTicketStatusLabel(status)}
                            </button>
                        ))}
                    </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border)]">
                    <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-medium text-[var(--text-muted)] mr-1">Penugasan:</span>
                        {(
                            [
                                { key: "ALL", label: "Semua" },
                                { key: "DELEGATED", label: "Sudah Didelegasikan" },
                                { key: "UNDELEGATED", label: "Belum Didelegasikan" },
                            ] as const
                        ).map((item) => (
                            <button
                                key={item.key}
                                type="button"
                                aria-pressed={delegationFilter === item.key}
                                onClick={() => {
                                    setDelegationFilter(item.key);
                                    resetToFirstPage();
                                }}
                                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                                    delegationFilter === item.key
                                        ? "bg-[color-mix(in_srgb,var(--primary)_14%,transparent)] text-[var(--primary)] border border-[var(--primary)]"
                                        : "bg-[var(--secondary)] text-[var(--text-secondary)] hover:bg-[var(--muted)] border border-transparent"
                                }`}
                            >
                                {item.label}
                            </button>
                        ))}
                    </div>

                    {hasActiveFilters && (
                        <button
                            type="button"
                            onClick={resetFilters}
                            className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--accent-foreground)] transition-colors"
                        >
                            <RotateCcw className="w-3.5 h-3.5" />
                            Atur Ulang Filter
                        </button>
                    )}
                </div>
            </div>

            {/* Daftar Tiket */}
            {loading ? (
                <div className="card p-12 text-center text-[var(--text-muted)]" role="status">
                    <Loader2 className="w-8 h-8 animate-spin mx-auto mb-3 text-[var(--accent-foreground)] opacity-70" />
                    <p className="text-sm font-medium">Memuat daftar tiket...</p>
                </div>
            ) : loadError ? (
                <div className="card p-10 text-center text-[var(--text-muted)]">
                    <p className="text-sm font-medium">Daftar tiket belum tersedia saat ini.</p>
                    <p className="text-xs mt-1">Gunakan tombol Coba Lagi di atas untuk memuat ulang data.</p>
                </div>
            ) : filteredTickets.length === 0 ? (
                <div className="card p-12 text-center">
                    <Ticket className="w-12 h-12 text-[var(--text-muted)] opacity-25 mx-auto mb-3" />
                    <p className="text-sm font-semibold text-[var(--text-primary)]">
                        {hasActiveFilters ? "Tidak ada tiket yang cocok dengan filter" : "Belum ada tiket masuk"}
                    </p>
                    <p className="text-xs text-[var(--text-muted)] mt-1">
                        {hasActiveFilters
                            ? "Ubah kata kunci pencarian atau pilih filter lain untuk melihat tiket lainnya."
                            : "Permintaan aset baru, laporan kerusakan karyawan, atau tiket internal GA akan muncul di sini."}
                    </p>
                </div>
            ) : (
                <div className="space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                        {paginatedTickets.map((ticket) => (
                            <GaTicketCard
                                key={ticket.id}
                                ticket={ticket}
                                canMutate={canMutate}
                                onOpenAction={setActionTicket}
                                onOpenDelegate={handleOpenDelegate}
                                onOpenExtend={setExtendTicket}
                                onDelete={handleDeleteTicket}
                            />
                        ))}
                    </div>

                    <div className="card overflow-hidden">
                        <DataTablePagination
                            currentPage={currentPage}
                            totalPages={totalPages}
                            totalItems={filteredTickets.length}
                            pageSize={pageSize}
                            onPageChange={setPage}
                            onPageSizeChange={setPageSize}
                            pageSizeOptions={[6, 9, 18, 36]}
                            itemLabel="tiket"
                        />
                    </div>
                </div>
            )}

            {/* Modals */}
            {showCreateModal && (
                <CreateGaTicketModal
                    recipients={recipients}
                    loadingRecipients={loadingRecipients}
                    onClose={() => setShowCreateModal(false)}
                    onSuccess={fetchTickets}
                />
            )}

            {delegateTicket && (
                <DelegateTicketModal
                    ticket={delegateTicket}
                    recipients={recipients}
                    loadingRecipients={loadingRecipients}
                    onClose={() => setDelegateTicket(null)}
                    onSuccess={fetchTickets}
                />
            )}

            {actionTicket && (
                <TicketActionModal
                    ticket={actionTicket}
                    onClose={() => setActionTicket(null)}
                    onSuccess={fetchTickets}
                />
            )}

            {extendTicket && (
                <ExtendDeadlineModal
                    ticket={extendTicket}
                    onClose={() => setExtendTicket(null)}
                    onSuccess={fetchTickets}
                />
            )}
        </div>
    );
}

export default function GATicketsPage() {
    return (
        <Suspense
            fallback={
                <div className="py-12 text-center text-sm text-[var(--text-secondary)]">
                    Memuat halaman tiket aset...
                </div>
            }
        >
            <GATicketsContent />
        </Suspense>
    );
}
