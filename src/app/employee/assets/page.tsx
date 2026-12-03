"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
    CheckCircle2,
    Clock,
    History,
    Monitor,
    Package,
    Plus,
    RefreshCw,
} from "lucide-react";
import { useToast } from "@/components/Toast";
import {
    getFriendlyClientErrorMessage,
    getResponseErrorMessage,
    reportClientError,
} from "@/lib/clientErrors";
import ListSkeleton from "@/components/ui/ListSkeleton";
import PageHeader from "@/components/ui/PageHeader";
import StateCard from "@/components/ui/StateCard";
import StatusBadge from "@/components/ui/StatusBadge";
import { useEmployeeDraft } from "@/hooks/useEmployeeDraft";
import { useEmployeeDraftOwner } from "@/components/employee/EmployeeDraftContext";
import {
    isPlainObject,
    readEmployeeDraft,
    removeEmployeeDraft,
    writeEmployeeDraft,
} from "@/lib/formPersistence";
import type {
    EmployeeAssetItemDto,
    EmployeeAssetsResponseDto,
    EmployeeSimCardItemDto,
    EmployeeTicketWithTimelineDto,
} from "@/lib/services/assetTickets/employeeTimeline";
import AssetInventoryList from "@/features/employee/components/assets/AssetInventoryList";
import TicketHistoryList, {
    type TicketFilterKey,
} from "@/features/employee/components/assets/TicketHistoryList";
import TicketDetailSheet from "@/features/employee/components/assets/TicketDetailSheet";
import TicketFormSheet from "@/features/employee/components/assets/TicketFormSheet";
import { isTicketActiveStatus } from "@/features/employee/components/assets/helpers";

type ActiveTab = "inventory" | "tickets";

function EmployeeAssetsContent() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const toast = useToast();
    const draftOwner = useEmployeeDraftOwner();

    const initialTabParam = searchParams.get("tab");
    const initialTicketIdParam = searchParams.get("ticketId");

    const [activeTab, setActiveTab] = useState<ActiveTab>(
        initialTabParam === "tickets" || initialTicketIdParam ? "tickets" : "inventory"
    );
    const [ticketFilter, setTicketFilter] = useState<TicketFilterKey>("ALL");

    const [assets, setAssets] = useState<EmployeeAssetItemDto[]>([]);
    const [simCards, setSimCards] = useState<EmployeeSimCardItemDto[]>([]);
    const [tickets, setTickets] = useState<EmployeeTicketWithTimelineDto[]>([]);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [loadError, setLoadError] = useState("");
    const abortRef = useRef<AbortController | null>(null);
    const deepLinkHandledRef = useRef(false);

    // Detail timeline sheet state
    const [detailTicket, setDetailTicket] = useState<EmployeeTicketWithTimelineDto | null>(null);

    // Create / damage ticket sheet state
    const [showFormSheet, setShowFormSheet] = useState(false);
    const [modalType, setModalType] = useState<"NEW_REQUEST" | "DAMAGE_REPORT">("NEW_REQUEST");
    const [selectedAsset, setSelectedAsset] = useState<EmployeeAssetItemDto | null>(null);
    const [form, setForm] = useState({ title: "", description: "" });
    const [submitting, setSubmitting] = useState(false);
    const [activeModalChecked, setActiveModalChecked] = useState(false);

    const activeTicketFormKey = showFormSheet
        ? modalType === "NEW_REQUEST"
            ? "assets:ticket:new"
            : selectedAsset
                ? `assets:ticket:damage:${selectedAsset.id}`
                : null
        : null;
    const defaultTicketTitle =
        modalType === "DAMAGE_REPORT" && selectedAsset
            ? `Lapor Kerusakan: ${selectedAsset.name}`
            : "";

    const {
        restored: ticketDraftRestored,
        clearDraft: clearTicketDraft,
        discardDraft: discardTicketDraft,
    } = useEmployeeDraft<{ title: string; description: string }>({
        formKey: activeTicketFormKey,
        value: form,
        enabled: showFormSheet && Boolean(activeTicketFormKey),
        isDirty: (draft) =>
            draft.description.trim().length > 0 ||
            (draft.title.trim().length > 0 && draft.title !== defaultTicketTitle),
        validate: (raw): raw is { title: string; description: string } =>
            isPlainObject(raw) &&
            typeof raw.title === "string" &&
            typeof raw.description === "string",
        onRestore: (draft) => setForm({ title: draft.title, description: draft.description }),
    });

    const fetchData = useCallback(async (isRefresh = false) => {
        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;

        if (isRefresh) setRefreshing(true);
        else setLoading(true);
        setLoadError("");

        try {
            const res = await fetch("/api/employee/assets", {
                cache: "no-store",
                signal: controller.signal,
            });
            if (!res.ok) {
                throw new Error(await getResponseErrorMessage(res, "Gagal memuat data aset."));
            }
            const data = (await res.json()) as Partial<EmployeeAssetsResponseDto>;
            if (controller.signal.aborted) return;

            const nextAssets = Array.isArray(data.assets) ? data.assets : [];
            const nextSimCards = Array.isArray(data.simCards) ? data.simCards : [];
            const nextTickets = Array.isArray(data.tickets) ? data.tickets : [];

            setAssets(nextAssets);
            setSimCards(nextSimCards);
            setTickets(nextTickets);

            // Sinkronkan detail sheet bila sedang terbuka saat refresh
            setDetailTicket((prev) =>
                prev ? nextTickets.find((t) => t.id === prev.id) ?? prev : null
            );

            // Deep-link dari notifikasi (?ticketId=...)
            if (initialTicketIdParam && !deepLinkHandledRef.current) {
                deepLinkHandledRef.current = true;
                const matched = nextTickets.find((t) => t.id === initialTicketIdParam);
                if (matched) {
                    setActiveTab("tickets");
                    setDetailTicket(matched);
                }
            }
        } catch (err) {
            if (err instanceof DOMException && err.name === "AbortError") return;
            reportClientError("EmployeeAssetsPage", "Gagal mengambil data aset employee", err);
            const message = getFriendlyClientErrorMessage(
                err,
                "Data aset belum dapat dimuat. Periksa koneksi lalu coba lagi."
            );
            setLoadError(message);
        } finally {
            if (!controller.signal.aborted) {
                setLoading(false);
                setRefreshing(false);
            }
        }
    }, [initialTicketIdParam]);

    useEffect(() => {
        void fetchData(false);
        return () => abortRef.current?.abort();
    }, [fetchData]);

    // Pulihkan form tiket terakhir bila refresh saat formulir masih terbuka & kotor.
    useEffect(() => {
        if (loading || activeModalChecked || !draftOwner) return;
        setActiveModalChecked(true);
        const saved = readEmployeeDraft<{
            type: "NEW_REQUEST" | "DAMAGE_REPORT";
            assetId: string | null;
        }>(draftOwner, "assets:ticket:active", {
            validate: (
                raw
            ): raw is { type: "NEW_REQUEST" | "DAMAGE_REPORT"; assetId: string | null } =>
                isPlainObject(raw) &&
                (raw.type === "NEW_REQUEST" || raw.type === "DAMAGE_REPORT") &&
                (raw.assetId === null || typeof raw.assetId === "string"),
        });
        if (saved.status !== "found") return;
        if (saved.data.type === "NEW_REQUEST") {
            if (readEmployeeDraft(draftOwner, "assets:ticket:new").status === "found") {
                setModalType("NEW_REQUEST");
                setSelectedAsset(null);
                setForm({ title: "", description: "" });
                setShowFormSheet(true);
            } else {
                removeEmployeeDraft(draftOwner, "assets:ticket:active");
            }
            return;
        }
        const matchedAsset = assets.find((a) => a.id === saved.data.assetId);
        if (
            matchedAsset &&
            readEmployeeDraft(draftOwner, `assets:ticket:damage:${matchedAsset.id}`).status ===
                "found"
        ) {
            setModalType("DAMAGE_REPORT");
            setSelectedAsset(matchedAsset);
            setForm({ title: `Lapor Kerusakan: ${matchedAsset.name}`, description: "" });
            setShowFormSheet(true);
        } else {
            removeEmployeeDraft(draftOwner, "assets:ticket:active");
        }
    }, [loading, activeModalChecked, draftOwner, assets]);

    useEffect(() => {
        if (!draftOwner || !activeModalChecked) return;
        const isCurrentDirty =
            form.description.trim().length > 0 ||
            (form.title.trim().length > 0 && form.title !== defaultTicketTitle);
        if (showFormSheet && isCurrentDirty) {
            writeEmployeeDraft(draftOwner, "assets:ticket:active", {
                type: modalType,
                assetId: modalType === "DAMAGE_REPORT" ? (selectedAsset?.id ?? null) : null,
            });
        } else if (!showFormSheet) {
            removeEmployeeDraft(draftOwner, "assets:ticket:active");
        }
    }, [
        draftOwner,
        activeModalChecked,
        showFormSheet,
        modalType,
        selectedAsset,
        form.title,
        form.description,
        defaultTicketTitle,
    ]);

    const handleTabChange = useCallback(
        (next: ActiveTab) => {
            setActiveTab(next);
            router.replace(next === "tickets" ? "/employee/assets?tab=tickets" : "/employee/assets", {
                scroll: false,
            });
        },
        [router]
    );

    const handleOpenForm = useCallback(
        (type: "NEW_REQUEST" | "DAMAGE_REPORT", asset: EmployeeAssetItemDto | null = null) => {
            setModalType(type);
            setSelectedAsset(asset);
            setForm({
                title: type === "DAMAGE_REPORT" && asset ? `Lapor Kerusakan: ${asset.name}` : "",
                description: "",
            });
            setShowFormSheet(true);
        },
        []
    );

    const handleConfirmSubmit = useCallback(async () => {
        setSubmitting(true);
        try {
            const res = await fetch("/api/employee/assets", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    type: modalType,
                    assetId: selectedAsset?.id,
                    title: form.title.trim(),
                    description: form.description.trim(),
                }),
            });

            if (!res.ok) {
                toast(await getResponseErrorMessage(res, "Gagal mengirim tiket aset."), "error");
                return;
            }

            clearTicketDraft();
            removeEmployeeDraft(draftOwner, "assets:ticket:active");
            toast(
                modalType === "NEW_REQUEST"
                    ? "Pengajuan aset baru berhasil dikirim."
                    : "Laporan kerusakan berhasil dikirim.",
                "success"
            );
            setShowFormSheet(false);
            setActiveTab("tickets");
            setTicketFilter("ACTIVE");
            await fetchData(true);
        } catch (error) {
            reportClientError("EmployeeAssetsPage", "Gagal mengirim tiket aset", error, {
                type: modalType,
                assetId: selectedAsset?.id,
            });
            toast(
                "Tiket aset belum terkirim karena jaringan bermasalah. Periksa koneksi lalu coba lagi.",
                "error"
            );
        } finally {
            setSubmitting(false);
        }
    }, [clearTicketDraft, draftOwner, fetchData, form, modalType, selectedAsset, toast]);

    const summary = useMemo(() => {
        let activeTickets = 0;
        let resolvedTickets = 0;
        for (const t of tickets) {
            if (isTicketActiveStatus(t.status)) activeTickets += 1;
            else if (t.status === "APPROVED" || t.status === "RESOLVED") resolvedTickets += 1;
        }
        return {
            inventoryTotal: assets.length + simCards.length,
            activeTickets,
            resolvedTickets,
        };
    }, [assets.length, simCards.length, tickets]);

    const handleJumpToTickets = (filter: TicketFilterKey) => {
        setTicketFilter(filter);
        handleTabChange("tickets");
    };

    return (
        <div className="space-y-5 animate-[fadeIn_0.3s_ease]">
            <PageHeader
                title="Aset Saya"
                subtitle="Pantau perangkat yang Anda pegang beserta timeline progres pengajuan dan perbaikan aset secara transparan."
                icon={Monitor}
                action={
                    <>
                        <button
                            type="button"
                            onClick={() => void fetchData(true)}
                            disabled={refreshing || loading}
                            className="btn btn-secondary btn-sm"
                            aria-label="Segarkan data aset"
                            title="Segarkan data"
                        >
                            <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`} />
                            <span className="hidden sm:inline">Segarkan</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => handleOpenForm("NEW_REQUEST")}
                            className="btn btn-primary btn-sm"
                        >
                            <Plus className="w-4 h-4" />
                            Ajukan Aset Baru
                        </button>
                    </>
                }
            />

            {loading ? (
                <ListSkeleton count={3} />
            ) : loadError ? (
                <StateCard
                    variant="error"
                    title="Gagal memuat data aset"
                    description={loadError}
                    action={
                        <button
                            type="button"
                            onClick={() => void fetchData(false)}
                            className="btn btn-secondary btn-sm"
                        >
                            Coba Lagi
                        </button>
                    }
                />
            ) : (
                <div className="space-y-5">
                    {/* Ringkasan Cepat (Clickable KPI Cards — 100% token WITS) */}
                    <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
                        <button
                            type="button"
                            onClick={() => handleTabChange("inventory")}
                            className="emp-surface emp-surface-hover p-3 sm:p-3.5 text-left"
                        >
                            <p className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)] flex items-center gap-1">
                                <Package className="w-3.5 h-3.5 text-[var(--primary)] shrink-0" />
                                <span className="truncate">Inventaris</span>
                            </p>
                            <p className="text-xl sm:text-2xl font-extrabold text-[var(--text-primary)] mt-1 tabular-nums">
                                {summary.inventoryTotal}
                            </p>
                            <p className="text-[10px] text-[var(--text-muted)] truncate">
                                {assets.length} aset{simCards.length > 0 ? ` · ${simCards.length} SIM` : ""}
                            </p>
                        </button>

                        <button
                            type="button"
                            onClick={() => handleJumpToTickets("ACTIVE")}
                            className="emp-surface emp-surface-hover p-3 sm:p-3.5 text-left"
                        >
                            <p className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-wide text-[var(--info)] flex items-center gap-1">
                                <Clock className="w-3.5 h-3.5 shrink-0" />
                                <span className="truncate">Tiket Berjalan</span>
                            </p>
                            <p className="text-xl sm:text-2xl font-extrabold text-[var(--text-primary)] mt-1 tabular-nums">
                                {summary.activeTickets}
                            </p>
                            <p className="text-[10px] text-[var(--text-muted)] truncate">
                                sedang diproses GA
                            </p>
                        </button>

                        <button
                            type="button"
                            onClick={() => handleJumpToTickets("DONE")}
                            className="emp-surface emp-surface-hover p-3 sm:p-3.5 text-left"
                        >
                            <p className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-wide text-[var(--success)] flex items-center gap-1">
                                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                <span className="truncate">Selesai</span>
                            </p>
                            <p className="text-xl sm:text-2xl font-extrabold text-[var(--text-primary)] mt-1 tabular-nums">
                                {summary.resolvedTickets}
                            </p>
                            <p className="text-[10px] text-[var(--text-muted)] truncate">
                                dari {tickets.length} tiket
                            </p>
                        </button>
                    </div>

                    {/* Segmented Tab Bar — seragam dengan GreetingSettingsPanel & GreenMeetingNavTabs */}
                    <div
                        role="tablist"
                        aria-label="Bagian Aset Saya"
                        className="bg-[var(--secondary)] p-1.5 rounded-xl border border-[var(--border)] flex items-center gap-1"
                    >
                        <button
                            type="button"
                            role="tab"
                            aria-selected={activeTab === "inventory"}
                            onClick={() => handleTabChange("inventory")}
                            className={`flex-1 inline-flex items-center justify-center gap-2 py-2 px-3 text-xs sm:text-sm font-semibold rounded-lg transition-all whitespace-nowrap ${
                                activeTab === "inventory"
                                    ? "bg-[var(--card)] text-[var(--text-primary)] shadow-sm border border-[var(--border)]"
                                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--card)]/60"
                            }`}
                        >
                            <Package
                                className={`w-4 h-4 shrink-0 ${
                                    activeTab === "inventory" ? "text-[var(--primary)]" : ""
                                }`}
                            />
                            <span>Inventaris Saya</span>
                            <span className="rounded-full bg-[var(--secondary)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--text-secondary)] tabular-nums">
                                {summary.inventoryTotal}
                            </span>
                        </button>

                        <button
                            type="button"
                            role="tab"
                            aria-selected={activeTab === "tickets"}
                            onClick={() => handleTabChange("tickets")}
                            className={`flex-1 inline-flex items-center justify-center gap-2 py-2 px-3 text-xs sm:text-sm font-semibold rounded-lg transition-all whitespace-nowrap ${
                                activeTab === "tickets"
                                    ? "bg-[var(--card)] text-[var(--text-primary)] shadow-sm border border-[var(--border)]"
                                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--card)]/60"
                            }`}
                        >
                            <History
                                className={`w-4 h-4 shrink-0 ${
                                    activeTab === "tickets" ? "text-[var(--primary)]" : ""
                                }`}
                            />
                            <span>Tiket &amp; Progres</span>
                            {summary.activeTickets > 0 ? (
                                <StatusBadge tone="info" className="tabular-nums">
                                    {summary.activeTickets} aktif
                                </StatusBadge>
                            ) : (
                                <span className="rounded-full bg-[var(--secondary)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--text-secondary)] tabular-nums">
                                    {tickets.length}
                                </span>
                            )}
                        </button>
                    </div>

                    {/* Konten Tab Aktif */}
                    {activeTab === "inventory" ? (
                        <AssetInventoryList
                            assets={assets}
                            simCards={simCards}
                            tickets={tickets}
                            onReportDamage={(asset) => handleOpenForm("DAMAGE_REPORT", asset)}
                            onOpenTicketDetail={(ticket) => setDetailTicket(ticket)}
                        />
                    ) : (
                        <TicketHistoryList
                            tickets={tickets}
                            statusFilter={ticketFilter}
                            onChangeStatusFilter={setTicketFilter}
                            onOpenDetail={(ticket) => setDetailTicket(ticket)}
                            onCreateNewRequest={() => handleOpenForm("NEW_REQUEST")}
                        />
                    )}
                </div>
            )}

            {/* Sheet Detail & Timeline Lengkap */}
            <TicketDetailSheet ticket={detailTicket} onClose={() => setDetailTicket(null)} />

            {/* Sheet Formulir Pengajuan / Laporan Kerusakan */}
            <TicketFormSheet
                isOpen={showFormSheet}
                modalType={modalType}
                selectedAsset={selectedAsset}
                form={form}
                submitting={submitting}
                draftRestored={ticketDraftRestored}
                onChangeForm={setForm}
                onDiscardDraft={() => {
                    discardTicketDraft();
                    removeEmployeeDraft(draftOwner, "assets:ticket:active");
                    setForm({ title: defaultTicketTitle, description: "" });
                }}
                onClose={() => !submitting && setShowFormSheet(false)}
                onConfirmSubmit={handleConfirmSubmit}
            />
        </div>
    );
}

export default function EmployeeAssetsPage() {
    return (
        <Suspense fallback={<ListSkeleton count={3} />}>
            <EmployeeAssetsContent />
        </Suspense>
    );
}
