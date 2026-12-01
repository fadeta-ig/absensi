"use client";

import { Suspense, useEffect, useState, useMemo, useCallback, useRef } from "react";
import {
    Ticket, Search, MessageSquare, CheckCircle, XCircle, X, Clock,
    Package, Monitor, Loader2, ArrowRight, AlertCircle, RotateCcw,
} from "lucide-react";
import { useToast } from "@/components/Toast";
import { useConfirm } from "@/components/ConfirmModal";
import { getFriendlyClientErrorMessage, getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import AccessibleModal from "@/components/ui/AccessibleModal";
import DataTablePagination from "@/components/ui/DataTablePagination";
import { useTablePagination } from "@/hooks/useTablePagination";
import { formatDisplayDateTime } from "@/lib/utils";
import {
    TICKET_FILTER_ORDER,
    TICKET_STATUS_META,
    TicketStatus,
    TicketType,
    getTicketStatusLabel,
    getTicketStatusMeta,
    getTicketTypeMeta,
} from "@/features/ga/lib/assetLabels";

interface TicketData {
    id: string;
    ticketCode: string;
    employeeId: string;
    employee: { name: string; employeeId: string };
    type: TicketType;
    assetId: string | null;
    asset: { name: string; assetCode: string; serialNumber: string | null } | null;
    title: string;
    description: string;
    status: TicketStatus;
    gaResponse: string | null;
    createdAt: string;
}

const TICKET_STATUS_LIST: TicketStatus[] = ["PENDING", "IN_PROGRESS", "APPROVED", "RESOLVED", "REJECTED"];

function GATicketsContent() {
    const [tickets, setTickets] = useState<TicketData[]>([]);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState("");
    const [search, setSearch] = useState("");
    const [statusFilter, setStatusFilter] = useState<"ALL" | TicketStatus>("ALL");
    const toast = useToast();
    const confirm = useConfirm();

    // Modal Tindak Lanjut
    const [selectedTicket, setSelectedTicket] = useState<TicketData | null>(null);
    const [newStatus, setNewStatus] = useState<TicketStatus>("IN_PROGRESS");
    const [gaResponse, setGaResponse] = useState("");
    const [submitting, setSubmitting] = useState(false);
    const hasTopDialogOpen = () =>
        typeof document !== "undefined" &&
        document.querySelectorAll('[role="dialog"][aria-modal="true"]').length > 1;

    const abortRef = useRef<AbortController | null>(null);

    const fetchTickets = useCallback(async () => {
        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;

        setLoading(true);
        setLoadError("");
        try {
            const res = await fetch("/api/ga/tickets", { signal: controller.signal });
            if (!res.ok) {
                throw new Error(await getResponseErrorMessage(res, "Daftar tiket belum dapat dimuat."));
            }

            const data = await res.json();
            if (controller.signal.aborted) return;
            setTickets(Array.isArray(data) ? data : []);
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

    const filteredTickets = useMemo(() => {
        const q = search.trim().toLowerCase();
        return tickets.filter(t => {
            const matchSearch =
                !q ||
                t.title.toLowerCase().includes(q) ||
                t.ticketCode.toLowerCase().includes(q) ||
                t.employee.name.toLowerCase().includes(q) ||
                t.employee.employeeId.toLowerCase().includes(q) ||
                (t.asset?.name.toLowerCase().includes(q) ?? false) ||
                (t.asset?.assetCode.toLowerCase().includes(q) ?? false);
            const matchStatus = statusFilter === "ALL" || t.status === statusFilter;
            return matchSearch && matchStatus;
        });
    }, [tickets, search, statusFilter]);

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

    const executeActionSubmit = async () => {
        if (!selectedTicket) return;
        setSubmitting(true);
        try {
            const res = await fetch("/api/ga/tickets", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    id: selectedTicket.id,
                    status: newStatus,
                    gaResponse: gaResponse.trim(),
                }),
            });

            if (!res.ok) {
                throw new Error(await getResponseErrorMessage(res, "Status tiket belum berhasil diperbarui."));
            }

            toast("Tindak lanjut tiket berhasil disimpan.", "success");
            setSelectedTicket(null);
            await fetchTickets();
        } catch (error) {
            reportClientError("GATicketsPage", "Gagal memperbarui status tiket GA", error, {
                ticketId: selectedTicket.id,
                status: newStatus,
            });
            toast(
                getFriendlyClientErrorMessage(
                    error,
                    "Status tiket belum tersimpan. Periksa koneksi lalu coba lagi."
                ),
                "error"
            );
        } finally {
            setSubmitting(false);
        }
    };

    const handleActionSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (!selectedTicket || submitting) return;
        if (!gaResponse.trim()) {
            toast("Isi tanggapan atau catatan GA terlebih dahulu.", "warning");
            return;
        }

        const targetStatusLabel = getTicketStatusLabel(newStatus);
        confirm({
            title: newStatus === "REJECTED" ? "Tolak tiket ini?" : "Simpan tindak lanjut tiket?",
            message: `Status tiket ${selectedTicket.ticketCode} ("${selectedTicket.title}") akan diubah menjadi ${targetStatusLabel} beserta tanggapan yang Anda tulis.`,
            confirmLabel: newStatus === "REJECTED" ? "Tolak Tiket" : "Simpan Tindak Lanjut",
            cancelLabel: "Batal",
            variant: newStatus === "REJECTED" ? "danger" : "info",
            onConfirm: executeActionSubmit,
        });
    };

    const renderStatusBadge = (status: TicketStatus) => {
        const meta = getTicketStatusMeta(status);
        const icon =
            status === "PENDING" ? <Clock className="w-3 h-3" /> :
            status === "IN_PROGRESS" ? <Loader2 className="w-3 h-3 animate-spin" /> :
            status === "REJECTED" ? <XCircle className="w-3 h-3" /> :
            <CheckCircle className="w-3 h-3" />;

        return (
            <span
                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border shrink-0 whitespace-nowrap"
                style={{ color: meta.color, backgroundColor: meta.bg, borderColor: meta.border }}
            >
                {icon}
                {meta.label}
            </span>
        );
    };

    const resetFilters = () => {
        setSearch("");
        setStatusFilter("ALL");
        resetToFirstPage();
    };

    const hasActiveFilters = Boolean(search.trim() || statusFilter !== "ALL");

    const getResponseBoxStyle = (status: TicketStatus) => {
        if (status === "REJECTED") {
            return "bg-[var(--destructive-bg)] text-[var(--destructive-text)] border-[var(--destructive-border)]";
        }
        if (status === "IN_PROGRESS" || status === "PENDING") {
            return "bg-[var(--info-bg)] text-[var(--info)] border-[var(--info-border)]";
        }
        return "bg-[var(--success-bg)] text-[var(--success)] border-[var(--success-border)]";
    };

    return (
        <div className="space-y-6 animate-[fadeIn_0.5s_ease]">
            {/* Header */}
            <div>
                <h1 className="text-2xl font-bold text-[var(--text-primary)] flex items-center gap-2">
                    <Ticket className="w-6 h-6 text-[var(--accent-foreground)]" />
                    Tiket & Permintaan Aset
                </h1>
                <p className="text-sm text-[var(--text-secondary)] mt-1">
                    Tinjau permintaan perangkat baru dan laporan kerusakan aset dari karyawan.
                </p>
            </div>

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
                <div className="flex flex-col sm:flex-row gap-3">
                    <div className="relative flex-1">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-muted)]" />
                        <input
                            type="text"
                            placeholder="Cari kode tiket, judul, aset, atau nama pelapor..."
                            className="form-input pl-10 w-full"
                            value={search}
                            onChange={(e) => { setSearch(e.target.value); resetToFirstPage(); }}
                        />
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                        {TICKET_FILTER_ORDER.map(status => (
                            <button
                                key={status}
                                type="button"
                                aria-pressed={statusFilter === status}
                                onClick={() => { setStatusFilter(status); resetToFirstPage(); }}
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

                {hasActiveFilters && (
                    <div className="flex justify-end pt-2 border-t border-[var(--border)]">
                        <button
                            type="button"
                            onClick={resetFilters}
                            className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--accent-foreground)] transition-colors"
                        >
                            <RotateCcw className="w-3.5 h-3.5" />
                            Atur Ulang Filter
                        </button>
                    </div>
                )}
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
                            ? "Ubah kata kunci pencarian atau pilih status lain untuk melihat tiket lainnya."
                            : "Permintaan aset baru atau laporan kerusakan dari karyawan akan muncul di sini."}
                    </p>
                </div>
            ) : (
                <div className="space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                        {paginatedTickets.map(ticket => {
                            const typeMeta = getTicketTypeMeta(ticket.type);
                            return (
                                <div key={ticket.id} className="card p-5 space-y-4 hover:shadow-md transition-shadow group flex flex-col">
                                    {/* Header Kartu */}
                                    <div className="flex justify-between items-start gap-2">
                                        <div className="space-y-1 min-w-0">
                                            <div className="flex items-center gap-2">
                                                <span className="text-xs font-mono text-[var(--text-muted)] bg-[var(--secondary)] px-1.5 py-0.5 rounded">
                                                    {ticket.ticketCode}
                                                </span>
                                            </div>
                                            <h3 className="font-bold text-[var(--text-primary)] text-sm">{ticket.title}</h3>
                                        </div>
                                        {renderStatusBadge(ticket.status)}
                                    </div>

                                    {/* Info Pelapor & Jenis Tiket */}
                                    <div className="flex items-center gap-3 py-2 border-y border-[var(--border)]">
                                        <div className="w-8 h-8 rounded-full bg-[var(--primary)] flex items-center justify-center text-white text-xs font-bold shrink-0">
                                            {ticket.employee.name.charAt(0)}
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            <p className="text-xs font-bold text-[var(--text-primary)] truncate">{ticket.employee.name}</p>
                                            <p className="text-[11px] text-[var(--text-muted)]">{ticket.employee.employeeId}</p>
                                        </div>
                                        <div className="shrink-0 text-right">
                                            <span
                                                className="text-[10px] font-semibold px-2 py-1 rounded-full inline-flex items-center gap-1 border whitespace-nowrap"
                                                style={{ color: typeMeta.color, backgroundColor: typeMeta.bg, borderColor: typeMeta.border }}
                                            >
                                                {ticket.type === "NEW_REQUEST" ? <Package className="w-3 h-3" /> : <Monitor className="w-3 h-3" />}
                                                {typeMeta.label}
                                            </span>
                                        </div>
                                    </div>

                                    {/* Aset Terkait */}
                                    {ticket.asset && (
                                        <div className="p-2.5 bg-[var(--secondary)] rounded-lg text-xs border border-[var(--border)]">
                                            <span className="font-semibold text-[var(--text-primary)]">Aset:</span> {ticket.asset.name}{" "}
                                            <span className="text-[var(--text-muted)] font-mono">({ticket.asset.assetCode})</span>
                                        </div>
                                    )}

                                    {/* Deskripsi */}
                                    <p className="text-xs text-[var(--text-secondary)] line-clamp-3 flex-1">
                                        {ticket.description}
                                    </p>

                                    {/* Tanggapan GA */}
                                    {ticket.gaResponse && (
                                        <div className={`text-[11px] border p-2.5 rounded-lg mt-auto ${getResponseBoxStyle(ticket.status)}`}>
                                            <p className="line-clamp-2">
                                                <span className="font-bold">Tanggapan GA:</span> {ticket.gaResponse}
                                            </p>
                                        </div>
                                    )}

                                    {/* Tombol Tindak Lanjut */}
                                    <div className="pt-3 border-t border-[var(--border)] mt-auto flex justify-between items-center gap-2">
                                        <span className="text-[11px] text-[var(--text-muted)]">
                                            {formatDisplayDateTime(ticket.createdAt)}
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setSelectedTicket(ticket);
                                                setNewStatus(ticket.status === "PENDING" ? "IN_PROGRESS" : ticket.status);
                                                setGaResponse(ticket.gaResponse || "");
                                            }}
                                            className="btn btn-primary btn-sm text-xs px-3"
                                        >
                                            Tindak Lanjut <ArrowRight className="w-3 h-3 ml-1" />
                                        </button>
                                    </div>
                                </div>
                            );
                        })}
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

            {/* Modal Tindak Lanjut */}
            {selectedTicket && (
                <AccessibleModal
                    ariaLabel={`Tindak lanjut tiket ${selectedTicket.title}`}
                    onClose={() => {
                        if (!submitting && !hasTopDialogOpen()) setSelectedTicket(null);
                    }}
                    className="max-w-lg"
                    disableClose={submitting}
                >
                    <div className="modal-header">
                        <h2 className="modal-title flex items-center gap-2">
                            <MessageSquare className="w-5 h-5 text-[var(--accent-foreground)]" /> Tindak Lanjut Tiket
                        </h2>
                        <button
                            type="button"
                            className="modal-close"
                            onClick={() => !submitting && !hasTopDialogOpen() && setSelectedTicket(null)}
                            disabled={submitting}
                            aria-label="Tutup jendela tindak lanjut tiket"
                        >
                            <X className="w-5 h-5" />
                        </button>
                    </div>
                    <div className="p-4 bg-[var(--secondary)] border-b border-[var(--border)] mb-4 space-y-1.5 rounded-lg">
                        <p className="text-sm font-bold text-[var(--text-primary)]">
                            {selectedTicket.ticketCode} - {selectedTicket.title}
                        </p>
                        <p className="text-xs text-[var(--text-muted)]">
                            Pelapor: <strong className="text-[var(--text-primary)]">{selectedTicket.employee.name}</strong> ({selectedTicket.employee.employeeId})
                        </p>
                        <p className="text-xs text-[var(--text-secondary)] italic">{selectedTicket.description}</p>
                    </div>

                    <form onSubmit={handleActionSubmit} className="space-y-4">
                        <div className="form-group">
                            <label htmlFor="ticket-status-select" className="form-label">Ubah Status Tiket</label>
                            <select
                                id="ticket-status-select"
                                className="form-select"
                                value={newStatus}
                                onChange={(e) => setNewStatus(e.target.value as TicketStatus)}
                                required
                            >
                                {TICKET_STATUS_LIST.map(st => (
                                    <option key={st} value={st}>
                                        {TICKET_STATUS_META[st].label} ({TICKET_STATUS_META[st].optionDescription})
                                    </option>
                                ))}
                            </select>
                        </div>

                        <div className="form-group">
                            <label htmlFor="ticket-ga-response" className="form-label">Tanggapan / Catatan GA</label>
                            <textarea
                                id="ticket-ga-response"
                                className="form-textarea"
                                rows={4}
                                maxLength={2000}
                                placeholder="Tuliskan informasi tindak lanjut atau arahan untuk pelapor..."
                                value={gaResponse}
                                onChange={(e) => setGaResponse(e.target.value)}
                                required
                            />
                        </div>

                        <div className="modal-footer">
                            <button
                                type="button"
                                className="btn btn-secondary"
                                onClick={() => setSelectedTicket(null)}
                                disabled={submitting}
                            >
                                Batal
                            </button>
                            <button
                                type="submit"
                                className="btn btn-primary inline-flex items-center gap-2"
                                disabled={submitting}
                            >
                                {submitting ? (
                                    <>
                                        <Loader2 className="w-4 h-4 animate-spin" />
                                        Menyimpan...
                                    </>
                                ) : (
                                    "Simpan Tindak Lanjut"
                                )}
                            </button>
                        </div>
                    </form>
                </AccessibleModal>
            )}
        </div>
    );
}

export default function GATicketsPage() {
    return (
        <Suspense fallback={<div className="py-12 text-center text-sm text-[var(--text-secondary)]">Memuat halaman tiket aset...</div>}>
            <GATicketsContent />
        </Suspense>
    );
}
