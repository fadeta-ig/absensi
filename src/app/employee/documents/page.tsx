"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { FileText, Send } from "lucide-react";
import { useToast } from "@/components/Toast";
import DataTablePagination from "@/components/ui/DataTablePagination";
import EmptyState from "@/components/ui/EmptyState";
import FeedbackMessage from "@/components/ui/FeedbackMessage";
import ListSkeleton from "@/components/ui/ListSkeleton";
import PageHeader from "@/components/ui/PageHeader";
import { useEmployeeDraft } from "@/hooks/useEmployeeDraft";
import { getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import {
    isLetterType,
    LETTER_PURPOSE_MIN_LENGTH,
    type LetterType,
} from "@/lib/constants/letterLabels";
import { isPlainObject } from "@/lib/formPersistence";
import type { LetterRequestDTO } from "@/lib/services/letterRequestService";
import LetterRequestCard from "./components/LetterRequestCard";
import LetterRequestSheet from "./components/LetterRequestSheet";

type HistoryFilter = "ALL" | "ACTIVE" | "READY" | "REJECTED";

interface LetterDraftState {
    showForm: boolean;
    selectedType: LetterType;
    purpose: string;
}

export default function DocumentsPage() {
    const toast = useToast();

    const [requests, setRequests] = useState<LetterRequestDTO[]>([]);
    const [loadingList, setLoadingList] = useState(true);
    const [loadError, setLoadError] = useState("");
    const [showForm, setShowForm] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [statusFilter, setStatusFilter] = useState<HistoryFilter>("ALL");
    const [currentPage, setCurrentPage] = useState(1);
    const [pageSize, setPageSize] = useState(5);
    const [selectedType, setSelectedType] = useState<LetterType>("SK_KERJA");
    const [purpose, setPurpose] = useState("");

    const {
        restored: letterDraftRestored,
        clearDraft: clearLetterDraft,
        discardDraft: discardLetterDraft,
    } = useEmployeeDraft<LetterDraftState>({
        formKey: "documents:letter-request",
        value: { showForm, selectedType, purpose },
        isDirty: (draft) =>
            draft.purpose.trim().length > 0 || draft.selectedType !== "SK_KERJA",
        validate: (raw): raw is LetterDraftState =>
            isPlainObject(raw) &&
            typeof raw.showForm === "boolean" &&
            typeof raw.purpose === "string" &&
            isLetterType(raw.selectedType),
        onRestore: (draft) => {
            setSelectedType(draft.selectedType);
            setPurpose(draft.purpose);
            if (draft.showForm) {
                setShowForm(true);
            }
        },
    });

    const loadRequests = useCallback(async (signal?: AbortSignal) => {
        setLoadingList(true);
        setLoadError("");
        try {
            const res = await fetch("/api/letter-requests", {
                cache: "no-store",
                signal,
            });
            if (!res.ok) {
                throw new Error(
                    await getResponseErrorMessage(res, "Riwayat permintaan belum dapat dimuat."),
                );
            }
            const data = (await res.json()) as LetterRequestDTO[];
            if (!signal?.aborted) {
                setRequests(Array.isArray(data) ? data : []);
            }
        } catch (err) {
            if (signal?.aborted) return;
            reportClientError("EmployeeDocumentsPage", "Gagal memuat data surat", err);
            setLoadError(
                err instanceof Error ? err.message : "Riwayat permintaan belum dapat dimuat.",
            );
        } finally {
            if (!signal?.aborted) {
                setLoadingList(false);
            }
        }
    }, []);

    useEffect(() => {
        const controller = new AbortController();
        void loadRequests(controller.signal);
        return () => controller.abort();
    }, [loadRequests]);

    const handleDiscardDraft = useCallback(() => {
        discardLetterDraft();
        setSelectedType("SK_KERJA");
        setPurpose("");
    }, [discardLetterDraft]);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        const trimmed = purpose.trim();
        if (trimmed.length < LETTER_PURPOSE_MIN_LENGTH) {
            toast(`Keperluan surat minimal ${LETTER_PURPOSE_MIN_LENGTH} karakter.`, "warning");
            return;
        }

        setSubmitting(true);
        try {
            const res = await fetch("/api/letter-requests", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ type: selectedType, purpose: trimmed }),
            });
            if (res.ok) {
                const created = (await res.json()) as LetterRequestDTO;
                setRequests((prev) => [created, ...prev]);
                setStatusFilter("ALL");
                setCurrentPage(1);
                clearLetterDraft();
                setShowForm(false);
                setSelectedType("SK_KERJA");
                setPurpose("");
                toast("Permintaan surat berhasil dikirim ke HR.", "success");
            } else {
                toast(
                    await getResponseErrorMessage(res, "Permintaan surat belum dapat dikirim."),
                    "error",
                );
            }
        } catch (error) {
            reportClientError("EmployeeDocumentsPage", "Gagal mengirim permintaan surat", error, {
                type: selectedType,
            });
            toast(
                "Permintaan surat belum terkirim karena koneksi terganggu. Periksa jaringan lalu coba lagi.",
                "error",
            );
        } finally {
            setSubmitting(false);
        }
    };

    const filterCounts = useMemo(() => {
        let active = 0;
        let ready = 0;
        let rejected = 0;
        for (const req of requests) {
            if (req.status === "PENDING" || req.status === "PROCESSING") active += 1;
            else if (req.status === "READY") ready += 1;
            else if (req.status === "REJECTED") rejected += 1;
        }
        return { all: requests.length, active, ready, rejected };
    }, [requests]);

    const filteredRequests = useMemo(() => {
        if (statusFilter === "ALL") return requests;
        if (statusFilter === "ACTIVE") {
            return requests.filter(
                (req) => req.status === "PENDING" || req.status === "PROCESSING",
            );
        }
        return requests.filter((req) => req.status === statusFilter);
    }, [requests, statusFilter]);

    const totalPages = Math.max(1, Math.ceil(filteredRequests.length / pageSize));
    const safePage = Math.min(currentPage, totalPages);
    const paginated = filteredRequests.slice((safePage - 1) * pageSize, safePage * pageSize);

    return (
        <div className="space-y-5 animate-[fadeIn_0.5s_ease]">
            <PageHeader
                title="Dokumen & Surat"
                subtitle="Ajukan surat keterangan ke HR. Estimasi proses 1–3 hari kerja."
                icon={FileText}
                action={
                    <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => setShowForm(true)}
                    >
                        <Send className="w-4 h-4" />
                        Minta Surat
                    </button>
                }
            />

            {loadError && (
                <FeedbackMessage variant="error" title="Gagal memuat data surat">
                    <div className="flex items-center justify-between gap-2">
                        <span>{loadError}</span>
                        <button
                            type="button"
                            onClick={() => void loadRequests()}
                            className="font-semibold underline shrink-0"
                        >
                            Coba lagi
                        </button>
                    </div>
                </FeedbackMessage>
            )}

            <LetterRequestSheet
                isOpen={showForm}
                onClose={() => setShowForm(false)}
                selectedType={selectedType}
                onSelectType={setSelectedType}
                purpose={purpose}
                onPurposeChange={setPurpose}
                submitting={submitting}
                draftRestored={letterDraftRestored}
                onDiscardDraft={handleDiscardDraft}
                onSubmit={handleSubmit}
            />

            {/* Riwayat Permintaan */}
            <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="emp-eyebrow flex items-center gap-1.5">
                        <FileText className="w-3.5 h-3.5" />
                        Riwayat Permintaan
                    </h2>

                    {!loadingList && requests.length > 0 && (
                        <div className="inline-flex flex-wrap rounded-lg border border-[var(--border)] bg-[var(--secondary)]/60 p-0.5 text-[11px]">
                            {(
                                [
                                    ["ALL", `Semua (${filterCounts.all})`],
                                    ["ACTIVE", `Proses (${filterCounts.active})`],
                                    ["READY", `Siap (${filterCounts.ready})`],
                                    ["REJECTED", `Ditolak (${filterCounts.rejected})`],
                                ] as Array<[HistoryFilter, string]>
                            ).map(([key, label]) => (
                                <button
                                    key={key}
                                    type="button"
                                    onClick={() => {
                                        setStatusFilter(key);
                                        setCurrentPage(1);
                                    }}
                                    className={`px-2 py-1 rounded-md font-medium transition-colors ${
                                        statusFilter === key
                                            ? "bg-[var(--card)] text-[var(--primary)] shadow-sm"
                                            : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                                    }`}
                                >
                                    {label}
                                </button>
                            ))}
                        </div>
                    )}
                </div>

                {loadingList ? (
                    <ListSkeleton label="Memuat riwayat permintaan" />
                ) : requests.length === 0 ? (
                    !loadError && (
                        <EmptyState
                            icon={FileText}
                            title="Belum ada permintaan surat"
                            description="Ketuk Minta Surat untuk membuat permintaan baru."
                        />
                    )
                ) : filteredRequests.length === 0 ? (
                    <div className="emp-surface p-6 text-center text-xs text-[var(--text-muted)]">
                        Tidak ada permintaan dengan status ini.
                    </div>
                ) : (
                    <>
                        <div className="space-y-3">
                            {paginated.map((req) => (
                                <LetterRequestCard key={req.id} request={req} />
                            ))}
                        </div>

                        {(filteredRequests.length > pageSize || safePage > 1) && (
                            <DataTablePagination
                                currentPage={safePage}
                                totalPages={totalPages}
                                totalItems={filteredRequests.length}
                                pageSize={pageSize}
                                onPageChange={setCurrentPage}
                                onPageSizeChange={(size) => {
                                    setPageSize(size);
                                    setCurrentPage(1);
                                }}
                                pageSizeOptions={[5, 10, 20]}
                                itemLabel="permintaan"
                            />
                        )}
                    </>
                )}
            </div>
        </div>
    );
}
