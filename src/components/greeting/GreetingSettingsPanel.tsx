"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
    AlertTriangle,
    CalendarDays,
    Clock,
    Loader2,
    MessageSquareText,
    Pencil,
    Plus,
    Power,
    Quote,
    Save,
    Trash2,
    UserCheck,
} from "lucide-react";
import { useConfirm } from "@/components/ConfirmModal";
import { useToast } from "@/components/Toast";
import DraftNotice from "@/components/ui/DraftNotice";
import ResponsiveSheet from "@/components/ui/ResponsiveSheet";
import StatusBadge from "@/components/ui/StatusBadge";
import StateCard from "@/components/ui/StateCard";
import EmptyState from "@/components/ui/EmptyState";
import { useEmployeeDraftOwner } from "@/components/employee/EmployeeDraftContext";
import GreetingQuotesTab from "@/components/greeting/GreetingQuotesTab";
import { useEmployeeDraft } from "@/hooks/useEmployeeDraft";
import {
    deepEqual,
    isPlainObject,
    readEmployeeDraft,
    removeEmployeeDraft,
    writeEmployeeDraft,
} from "@/lib/formPersistence";
import { getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import {
    GREETING_DAYS,
    MAX_GREETING_AUTHOR_LENGTH,
    MAX_GREETING_LENGTH,
    MAX_GREETING_NAME_LENGTH,
    MAX_GREETING_PRIORITY,
    MAX_SUB_GREETING_LENGTH,
    formatGreetingDays,
    formatGreetingWindow,
    type GreetingRuleInput,
    type GreetingRuleView,
} from "@/lib/greeting";

interface EditorInfo {
    employeeId: string;
    name: string | null;
    isActive: boolean;
}

interface EditorCandidate {
    employeeId: string;
    name: string;
}

export type GreetingSettingsTab = "rules" | "quotes";

interface GreetingSettingsPanelProps {
    /** True hanya di portal GA (WIG002): menampilkan penunjukan karyawan editor. */
    canManageEditor?: boolean;
    /** Tab awal yang dipilih dari query `?tab=quotes`. */
    initialTab?: GreetingSettingsTab;
    /** Base path portal untuk sinkronisasi URL tab (mis. `/ga/greeting-settings`). */
    basePath?: string;
}

function emptyRule(): GreetingRuleInput {
    return {
        name: "",
        greeting: "",
        subGreeting: "",
        authorName: null,
        startTime: "08:00",
        endTime: "17:00",
        repeatWeekly: true,
        daysOfWeek: [1, 2, 3, 4, 5],
        specificDate: null,
        priority: 0,
        isActive: true,
    };
}

function toRuleInput(rule: GreetingRuleView): GreetingRuleInput {
    return {
        name: rule.name,
        greeting: rule.greeting,
        subGreeting: rule.subGreeting,
        authorName: rule.authorName ?? null,
        startTime: rule.startTime,
        endTime: rule.endTime,
        repeatWeekly: rule.repeatWeekly,
        daysOfWeek: [...rule.daysOfWeek],
        specificDate: rule.specificDate,
        priority: rule.priority,
        isActive: rule.isActive,
    };
}

function isValidGreetingRuleInput(raw: unknown): raw is GreetingRuleInput {
    if (!isPlainObject(raw)) return false;
    return (
        typeof raw.name === "string" &&
        typeof raw.greeting === "string" &&
        typeof raw.subGreeting === "string" &&
        (raw.authorName === undefined || raw.authorName === null || typeof raw.authorName === "string") &&
        typeof raw.startTime === "string" &&
        typeof raw.endTime === "string" &&
        typeof raw.repeatWeekly === "boolean" &&
        Array.isArray(raw.daysOfWeek) &&
        raw.daysOfWeek.every((d) => typeof d === "number" && Number.isInteger(d) && d >= 0 && d <= 6) &&
        (raw.specificDate === null || typeof raw.specificDate === "string") &&
        typeof raw.priority === "number" &&
        Number.isFinite(raw.priority) &&
        typeof raw.isActive === "boolean"
    );
}

export default function GreetingSettingsPanel({
    canManageEditor = false,
    initialTab = "rules",
    basePath,
}: GreetingSettingsPanelProps) {
    const router = useRouter();
    const toast = useToast();
    const confirm = useConfirm();
    const draftOwner = useEmployeeDraftOwner();

    const [activeTab, setActiveTab] = useState<GreetingSettingsTab>(initialTab);
    const [pendingQuotesCount, setPendingQuotesCount] = useState(0);

    const [rules, setRules] = useState<GreetingRuleView[]>([]);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);

    const [form, setForm] = useState<GreetingRuleInput | null>(null);
    const [editingId, setEditingId] = useState<string | null>(null);
    const [activeEditorRestored, setActiveEditorRestored] = useState(false);
    const [saving, setSaving] = useState(false);
    const [busyId, setBusyId] = useState<string | null>(null);

    const [editor, setEditor] = useState<EditorInfo | null>(null);
    const [options, setOptions] = useState<EditorCandidate[]>([]);
    const [selectedEditor, setSelectedEditor] = useState("");
    const [savingEditor, setSavingEditor] = useState(false);

    useEffect(() => {
        setActiveTab(initialTab);
    }, [initialTab]);

    const handleTabChange = useCallback(
        (nextTab: GreetingSettingsTab) => {
            setActiveTab(nextTab);
            if (basePath) {
                router.replace(nextTab === "quotes" ? `${basePath}?tab=quotes` : basePath, {
                    scroll: false,
                });
            }
        },
        [basePath, router]
    );

    const fetchRules = useCallback(async () => {
        setLoading(true);
        setLoadError(null);
        try {
            const res = await fetch("/api/ga/greeting-settings", { cache: "no-store" });
            if (!res.ok) {
                throw new Error(await getResponseErrorMessage(res, "Gagal memuat daftar sapaan."));
            }
            const json = await res.json();
            setRules(Array.isArray(json.data?.rules) ? (json.data.rules as GreetingRuleView[]) : []);
        } catch (err) {
            const message = err instanceof Error ? err.message : "Gagal memuat daftar sapaan.";
            setLoadError(message);
            reportClientError("GreetingSettingsPanel", "Gagal memuat daftar sapaan", err);
        } finally {
            setLoading(false);
        }
    }, []);

    const fetchPendingQuotesCount = useCallback(async () => {
        try {
            const res = await fetch("/api/ga/greeting-settings/quotes?status=PENDING&limit=5", {
                cache: "no-store",
            });
            if (!res.ok) return;
            const json = await res.json();
            const pending = Number(json.data?.counts?.PENDING ?? 0);
            if (Number.isFinite(pending)) {
                setPendingQuotesCount(pending);
            }
        } catch {
            // Non-fatal: badge akan ikut terbarui saat tab Quotes Karyawan dibuka.
        }
    }, []);

    const fetchEditor = useCallback(async () => {
        try {
            const res = await fetch("/api/ga/greeting-settings/editor", { cache: "no-store" });
            if (!res.ok) return;
            const json = await res.json();
            const nextEditor = (json.data?.editor ?? null) as EditorInfo | null;
            setEditor(nextEditor);
            setSelectedEditor(nextEditor?.employeeId ?? "");
            setOptions(Array.isArray(json.data?.options) ? (json.data.options as EditorCandidate[]) : []);
        } catch (err) {
            reportClientError("GreetingSettingsPanel", "Gagal memuat karyawan editor", err);
        }
    }, []);

    useEffect(() => {
        void fetchRules();
        void fetchPendingQuotesCount();
    }, [fetchPendingQuotesCount, fetchRules]);

    useEffect(() => {
        if (canManageEditor) void fetchEditor();
    }, [canManageEditor, fetchEditor]);

    const editingServerRule = useMemo(
        () => (editingId ? rules.find((r) => r.id === editingId) ?? null : null),
        [editingId, rules]
    );
    const editingBaseline = useMemo(
        () => (editingServerRule ? toRuleInput(editingServerRule) : undefined),
        [editingServerRule]
    );
    const defaultCreateRule = useMemo(() => emptyRule(), []);
    const activeRuleFormKey = form ? (editingId ? `greeting:edit:${editingId}` : "greeting:create") : null;

    const {
        restored: ruleDraftRestored,
        clearDraft: clearRuleDraft,
        discardDraft: discardRuleDraft,
    } = useEmployeeDraft<GreetingRuleInput>({
        formKey: activeRuleFormKey,
        value: form ?? defaultCreateRule,
        enabled: Boolean(form && (!editingId || editingServerRule)),
        baseline: editingId ? editingBaseline : undefined,
        hasBaseline: Boolean(editingId && editingServerRule),
        isDirty: (draft) =>
            editingId && editingBaseline
                ? !deepEqual(draft, editingBaseline)
                : !deepEqual(draft, defaultCreateRule),
        validate: isValidGreetingRuleInput,
        onRestore: (draft) => setForm({ ...draft, authorName: draft.authorName ?? null }),
    });

    // Pulihkan editor sapaan terakhir bila refresh saat modal formulir masih terbuka.
    useEffect(() => {
        if (loading || activeEditorRestored || !draftOwner) return;
        setActiveEditorRestored(true);
        const pointer = readEmployeeDraft<{ mode: "create" } | { mode: "edit"; ruleId: string }>(
            draftOwner,
            "greeting:active-editor",
            {
                validate: (raw): raw is { mode: "create" } | { mode: "edit"; ruleId: string } =>
                    isPlainObject(raw) &&
                    (raw.mode === "create" ||
                        (raw.mode === "edit" && typeof raw.ruleId === "string" && raw.ruleId.length > 0)),
            }
        );
        if (pointer.status !== "found") return;
        const activeEditor = pointer.data;
        if (activeEditor.mode === "create") {
            if (readEmployeeDraft(draftOwner, "greeting:create", { validate: isValidGreetingRuleInput }).status === "found") {
                setEditingId(null);
                setForm(emptyRule());
            } else {
                removeEmployeeDraft(draftOwner, "greeting:active-editor");
            }
            return;
        }
        const matched = rules.find((r) => r.id === activeEditor.ruleId);
        if (!matched) {
            removeEmployeeDraft(draftOwner, `greeting:edit:${activeEditor.ruleId}`);
            removeEmployeeDraft(draftOwner, "greeting:active-editor");
            return;
        }
        const editDraft = readEmployeeDraft(draftOwner, `greeting:edit:${matched.id}`, {
            validate: isValidGreetingRuleInput,
            expectedBaseline: toRuleInput(matched),
            hasExpectedBaseline: true,
        });
        if (editDraft.status === "found") {
            setEditingId(matched.id);
            setForm(toRuleInput(matched));
        } else {
            removeEmployeeDraft(draftOwner, "greeting:active-editor");
        }
    }, [loading, activeEditorRestored, draftOwner, rules]);

    useEffect(() => {
        if (!draftOwner || !activeEditorRestored) return;
        if (!form) {
            removeEmployeeDraft(draftOwner, "greeting:active-editor");
            return;
        }
        const isCurrentDirty =
            editingId && editingBaseline
                ? !deepEqual(form, editingBaseline)
                : !deepEqual(form, defaultCreateRule);
        if (isCurrentDirty) {
            writeEmployeeDraft(
                draftOwner,
                "greeting:active-editor",
                editingId ? { mode: "edit", ruleId: editingId } : { mode: "create" }
            );
        } else {
            removeEmployeeDraft(draftOwner, "greeting:active-editor");
        }
    }, [draftOwner, activeEditorRestored, form, editingId, editingBaseline, defaultCreateRule]);

    const startCreate = useCallback(() => {
        setEditingId(null);
        setForm(emptyRule());
    }, []);

    const startEdit = useCallback((rule: GreetingRuleView) => {
        setEditingId(rule.id);
        setForm(toRuleInput(rule));
    }, []);

    const closeForm = useCallback(() => {
        if (saving) return;
        setEditingId(null);
        setForm(null);
    }, [saving]);

    const updateForm = useCallback((patch: Partial<GreetingRuleInput>) => {
        setForm((prev) => (prev ? { ...prev, ...patch } : prev));
    }, []);

    const toggleDay = useCallback((day: number) => {
        setForm((prev) => {
            if (!prev) return prev;
            const days = prev.daysOfWeek.includes(day)
                ? prev.daysOfWeek.filter((value) => value !== day)
                : [...prev.daysOfWeek, day].sort((a, b) => a - b);
            return { ...prev, daysOfWeek: days };
        });
    }, []);

    const saveRule = useCallback(async () => {
        if (!form || saving) return;
        setSaving(true);
        try {
            const payload: GreetingRuleInput = {
                ...form,
                authorName: form.authorName?.trim() ? form.authorName.trim() : null,
                specificDate: form.repeatWeekly ? null : form.specificDate,
                daysOfWeek: form.repeatWeekly ? form.daysOfWeek : [],
            };
            const res = await fetch(
                editingId ? `/api/ga/greeting-settings/${editingId}` : "/api/ga/greeting-settings",
                {
                    method: editingId ? "PUT" : "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(payload),
                }
            );
            if (!res.ok) {
                throw new Error(await getResponseErrorMessage(res, "Gagal menyimpan sapaan."));
            }
            toast(editingId ? "Sapaan diperbarui." : "Sapaan ditambahkan.", "success");
            clearRuleDraft();
            removeEmployeeDraft(draftOwner, "greeting:active-editor");
            setEditingId(null);
            setForm(null);
            await fetchRules();
        } catch (err) {
            const message = err instanceof Error ? err.message : "Gagal menyimpan sapaan.";
            toast(message, "error");
            reportClientError("GreetingSettingsPanel", "Gagal menyimpan sapaan", err);
        } finally {
            setSaving(false);
        }
    }, [clearRuleDraft, draftOwner, editingId, fetchRules, form, saving, toast]);

    const handleFormSubmit = useCallback(
        (e: React.FormEvent) => {
            e.preventDefault();
            void saveRule();
        },
        [saveRule]
    );

    const requestToggleActive = useCallback(
        (rule: GreetingRuleView) => {
            if (busyId) return;
            const nextActive = !rule.isActive;
            confirm({
                title: nextActive ? "Aktifkan aturan sapaan?" : "Nonaktifkan aturan sapaan?",
                message: nextActive
                    ? `Sapaan "${rule.name}" akan kembali aktif sesuai jadwal (${formatGreetingWindow(rule.startTime, rule.endTime)}). Perubahan berlaku maksimal 60 detik.`
                    : `Sapaan "${rule.name}" tidak akan ditampilkan di beranda karyawan selama dinonaktifkan. Perubahan berlaku maksimal 60 detik.`,
                confirmLabel: nextActive ? "Aktifkan" : "Nonaktifkan",
                cancelLabel: "Batal",
                variant: nextActive ? "info" : "warning",
                onConfirm: async () => {
                    setBusyId(rule.id);
                    try {
                        const res = await fetch(`/api/ga/greeting-settings/${rule.id}`, {
                            method: "PUT",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ ...toRuleInput(rule), isActive: nextActive }),
                        });
                        if (!res.ok) {
                            throw new Error(
                                await getResponseErrorMessage(res, "Gagal mengubah status sapaan.")
                            );
                        }
                        toast(nextActive ? "Sapaan diaktifkan." : "Sapaan dinonaktifkan.", "success");
                        await fetchRules();
                    } catch (err) {
                        const message =
                            err instanceof Error ? err.message : "Gagal mengubah status sapaan.";
                        toast(message, "error");
                        reportClientError("GreetingSettingsPanel", "Gagal mengubah status sapaan", err);
                    } finally {
                        setBusyId(null);
                    }
                },
            });
        },
        [busyId, confirm, fetchRules, toast]
    );

    const requestDelete = useCallback(
        (rule: GreetingRuleView) => {
            confirm({
                title: "Hapus sapaan?",
                message: `Sapaan "${rule.name}" akan dihapus permanen. Tindakan ini tidak bisa dibatalkan.`,
                confirmLabel: "Hapus",
                cancelLabel: "Batal",
                variant: "danger",
                onConfirm: async () => {
                    try {
                        const res = await fetch(`/api/ga/greeting-settings/${rule.id}`, {
                            method: "DELETE",
                        });
                        if (!res.ok) {
                            throw new Error(
                                await getResponseErrorMessage(res, "Gagal menghapus sapaan.")
                            );
                        }
                        toast("Sapaan dihapus.", "success");
                        removeEmployeeDraft(draftOwner, `greeting:edit:${rule.id}`);
                        if (editingId === rule.id) {
                            clearRuleDraft();
                            removeEmployeeDraft(draftOwner, "greeting:active-editor");
                            setEditingId(null);
                            setForm(null);
                        }
                        await fetchRules();
                    } catch (err) {
                        const message =
                            err instanceof Error ? err.message : "Gagal menghapus sapaan.";
                        toast(message, "error");
                        reportClientError("GreetingSettingsPanel", "Gagal menghapus sapaan", err);
                    }
                },
            });
        },
        [clearRuleDraft, confirm, draftOwner, editingId, fetchRules, toast]
    );

    const requestSaveEditor = useCallback(
        (employeeId: string | null) => {
            if (savingEditor) return;
            const candidate = employeeId
                ? options.find((opt) => opt.employeeId === employeeId) ?? null
                : null;
            confirm({
                title: employeeId
                    ? "Simpan penunjukan karyawan editor?"
                    : "Kosongkan penunjukan karyawan editor?",
                message: employeeId
                    ? `${candidate ? `${candidate.name} (${candidate.employeeId})` : employeeId} akan mendapat akses mengelola Aturan Sapaan dan Kurasi Quotes dari portal karyawan.`
                    : `Akses edit sapaan untuk ${editor?.name ?? editor?.employeeId ?? "karyawan saat ini"} akan dicabut segera.`,
                confirmLabel: employeeId ? "Simpan Karyawan" : "Kosongkan",
                cancelLabel: "Batal",
                variant: employeeId ? "info" : "warning",
                onConfirm: async () => {
                    setSavingEditor(true);
                    try {
                        const res = await fetch("/api/ga/greeting-settings/editor", {
                            method: "PUT",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ employeeId }),
                        });
                        if (!res.ok) {
                            throw new Error(
                                await getResponseErrorMessage(
                                    res,
                                    "Gagal menyimpan karyawan editor."
                                )
                            );
                        }
                        const json = await res.json();
                        const nextEditor = (json.data?.editor ?? null) as EditorInfo | null;
                        setEditor(nextEditor);
                        setSelectedEditor(nextEditor?.employeeId ?? "");
                        toast(
                            employeeId
                                ? "Karyawan editor sapaan tersimpan."
                                : "Penunjukan karyawan editor dikosongkan.",
                            "success"
                        );
                    } catch (err) {
                        const message =
                            err instanceof Error
                                ? err.message
                                : "Gagal menyimpan karyawan editor.";
                        toast(message, "error");
                        reportClientError(
                            "GreetingSettingsPanel",
                            "Gagal menyimpan karyawan editor",
                            err
                        );
                    } finally {
                        setSavingEditor(false);
                    }
                },
            });
        },
        [confirm, editor, options, savingEditor, toast]
    );

    return (
        <div className="space-y-5">
            {/* ── Segmented Sub-Menu Tab Bar (seragam dengan modul WITS lainnya) ── */}
            <div
                role="tablist"
                aria-label="Sub menu Sapaan Beranda"
                className="bg-[var(--secondary)] p-1.5 rounded-xl border border-[var(--border)] flex items-center gap-1 overflow-x-auto no-scrollbar"
            >
                <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === "rules"}
                    onClick={() => handleTabChange("rules")}
                    className={`flex-1 inline-flex items-center justify-center gap-2 py-2 px-3 text-xs sm:text-sm font-semibold rounded-lg transition-all whitespace-nowrap ${
                        activeTab === "rules"
                            ? "bg-[var(--card)] text-[var(--text-primary)] shadow-sm border border-[var(--border)]"
                            : "text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--card)]/60"
                    }`}
                >
                    <MessageSquareText
                        className={`w-4 h-4 shrink-0 ${activeTab === "rules" ? "text-[var(--primary)]" : ""}`}
                        aria-hidden="true"
                    />
                    <span>Aturan Sapaan</span>
                </button>
                <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === "quotes"}
                    onClick={() => handleTabChange("quotes")}
                    className={`flex-1 inline-flex items-center justify-center gap-2 py-2 px-3 text-xs sm:text-sm font-semibold rounded-lg transition-all whitespace-nowrap ${
                        activeTab === "quotes"
                            ? "bg-[var(--card)] text-[var(--text-primary)] shadow-sm border border-[var(--border)]"
                            : "text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--card)]/60"
                    }`}
                >
                    <Quote
                        className={`w-4 h-4 shrink-0 ${activeTab === "quotes" ? "text-[var(--primary)]" : ""}`}
                        aria-hidden="true"
                    />
                    <span>Quotes Karyawan</span>
                    {pendingQuotesCount > 0 && (
                        <StatusBadge tone="warning" className="tabular-nums">
                            {pendingQuotesCount} menunggu
                        </StatusBadge>
                    )}
                </button>
            </div>

            {activeTab === "quotes" ? (
                <GreetingQuotesTab onPendingCountChange={setPendingQuotesCount} />
            ) : loading ? (
                <StateCard variant="loading" title="Memuat daftar aturan sapaan..." />
            ) : loadError ? (
                <StateCard
                    variant="error"
                    title="Gagal memuat daftar sapaan"
                    description={loadError}
                    action={
                        <button
                            type="button"
                            onClick={() => void fetchRules()}
                            className="btn btn-secondary btn-sm"
                        >
                            Coba Lagi
                        </button>
                    }
                />
            ) : (
                <div className="space-y-5">
                    <div className="rounded-xl border border-[var(--border)] bg-[color-mix(in_srgb,var(--secondary)_45%,transparent)] px-3.5 py-2.5 text-xs text-[var(--text-secondary)] leading-relaxed">
                        Aturan sapaan tampil sesuai jam, hari, atau tanggal tertentu ketika tidak ada{" "}
                        <strong className="text-[var(--text-primary)]">Quotes Karyawan</strong> yang
                        sedang aktif tayang pada waktu tersebut (prioritas: Quotes Karyawan aktif →
                        Aturan Sapaan → Sapaan Bawaan). Di antara aturan yang cocok, prioritas terbesar
                        menang. Perubahan berlaku maksimal 60 detik.
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-semibold text-[var(--text-primary)]">
                            {rules.length} aturan sapaan
                        </p>
                        <button type="button" onClick={startCreate} className="btn btn-primary btn-sm">
                            <Plus className="h-4 w-4" />
                            Tambah Sapaan
                        </button>
                    </div>

                    {rules.length === 0 ? (
                        <EmptyState
                            icon={MessageSquareText}
                            title="Belum ada aturan sapaan"
                            description="Beranda memakai Quotes Karyawan yang aktif tayang (bila ada), lalu sapaan bawaan. Tambahkan aturan sebagai sapaan cadangan kantor saat tidak ada quotes karyawan."
                            action={
                                <button
                                    type="button"
                                    onClick={startCreate}
                                    className="btn btn-primary btn-sm"
                                >
                                    <Plus className="h-4 w-4" />
                                    Tambah Sapaan
                                </button>
                            }
                        />
                    ) : (
                        <div className="space-y-3">
                            {rules.map((rule) => (
                                <article key={rule.id} className="card p-4">
                                    <div className="flex items-start justify-between gap-3">
                                        <div className="min-w-0">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <h2 className="text-sm font-bold text-[var(--text-primary)]">
                                                    {rule.name}
                                                </h2>
                                                <StatusBadge tone={rule.isActive ? "success" : "neutral"}>
                                                    {rule.isActive ? "Aktif" : "Nonaktif"}
                                                </StatusBadge>
                                            </div>
                                            <p className="mt-1 truncate text-sm font-semibold text-[var(--text-primary)]">
                                                {rule.greeting}
                                            </p>
                                            <p className="mt-0.5 line-clamp-2 text-xs text-[var(--text-secondary)]">
                                                {rule.subGreeting}
                                            </p>
                                            {rule.authorName && (
                                                <p className="mt-0.5 text-[11px] font-medium text-[var(--text-muted)]">
                                                    — {rule.authorName}
                                                </p>
                                            )}
                                        </div>
                                        <span className="shrink-0 rounded-lg bg-[var(--secondary)] border border-[var(--border)] px-2 py-1 text-[10px] font-bold text-[var(--text-secondary)] tabular-nums">
                                            P{rule.priority}
                                        </span>
                                    </div>

                                    <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[var(--text-muted)]">
                                        <span className="inline-flex items-center gap-1">
                                            <Clock className="h-3 w-3" />
                                            {formatGreetingWindow(rule.startTime, rule.endTime)}
                                        </span>
                                        <span className="inline-flex items-center gap-1">
                                            <CalendarDays className="h-3 w-3" />
                                            {rule.repeatWeekly
                                                ? formatGreetingDays(rule.daysOfWeek)
                                                : rule.specificDate ?? "Tanggal tidak diatur"}
                                        </span>
                                    </div>

                                    <div className="mt-3 pt-3 border-t border-[var(--border)]/60 flex flex-wrap justify-end gap-2">
                                        <button
                                            type="button"
                                            onClick={() => startEdit(rule)}
                                            className="btn btn-secondary btn-sm"
                                        >
                                            <Pencil className="h-3.5 w-3.5" />
                                            Ubah
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => requestToggleActive(rule)}
                                            disabled={busyId === rule.id}
                                            className="btn btn-secondary btn-sm"
                                        >
                                            {busyId === rule.id ? (
                                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                            ) : (
                                                <Power className="h-3.5 w-3.5" />
                                            )}
                                            {rule.isActive ? "Nonaktifkan" : "Aktifkan"}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => requestDelete(rule)}
                                            className="btn btn-sm border border-[var(--destructive-border)] bg-[var(--destructive-bg)]/50 text-[var(--destructive-text)] hover:bg-[var(--destructive-bg)]"
                                        >
                                            <Trash2 className="h-3.5 w-3.5" />
                                            Hapus
                                        </button>
                                    </div>
                                </article>
                            ))}
                        </div>
                    )}

                    {canManageEditor && (
                        <section className="card p-4 space-y-3">
                            <div>
                                <h2 className="text-sm font-bold text-[var(--text-primary)]">
                                    Karyawan yang boleh ikut mengedit
                                </h2>
                                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                                    Selain WIG001 dan WIG002, tunjuk satu karyawan internal aktif. Aksesnya
                                    mati sendiri bila karyawan dinonaktifkan.
                                </p>
                            </div>

                            {editor ? (
                                <div className="rounded-xl bg-[color-mix(in_srgb,var(--secondary)_60%,transparent)] border border-[var(--border)] px-3.5 py-2.5">
                                    <p className="text-sm font-semibold text-[var(--text-primary)]">
                                        {editor.name ?? editor.employeeId}{" "}
                                        <span className="font-mono text-xs text-[var(--text-muted)]">
                                            {editor.employeeId}
                                        </span>
                                    </p>
                                    {!editor.isActive && (
                                        <p className="mt-1 flex items-start gap-1.5 text-xs font-medium text-[var(--warning)]">
                                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                                            Karyawan nonaktif — akses edit sapaan mati sendiri. Tunjuk
                                            pengganti.
                                        </p>
                                    )}
                                </div>
                            ) : (
                                <p className="text-xs text-[var(--text-muted)]">
                                    Belum ada karyawan yang ditunjuk.
                                </p>
                            )}

                            <div className="form-group !mb-0">
                                <label className="form-label" htmlFor="greeting-editor">
                                    Pilih karyawan
                                </label>
                                <select
                                    id="greeting-editor"
                                    className="form-select"
                                    value={selectedEditor}
                                    onChange={(e) => setSelectedEditor(e.target.value)}
                                >
                                    <option value="">— Tidak ada —</option>
                                    {options.map((option) => (
                                        <option key={option.employeeId} value={option.employeeId}>
                                            {option.name} ({option.employeeId})
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div className="flex flex-wrap justify-end gap-2 pt-1">
                                {editor && (
                                    <button
                                        type="button"
                                        onClick={() => requestSaveEditor(null)}
                                        disabled={savingEditor}
                                        className="btn btn-secondary btn-sm"
                                    >
                                        Kosongkan
                                    </button>
                                )}
                                <button
                                    type="button"
                                    onClick={() => requestSaveEditor(selectedEditor || null)}
                                    disabled={
                                        savingEditor ||
                                        !selectedEditor ||
                                        selectedEditor === editor?.employeeId
                                    }
                                    className="btn btn-primary btn-sm"
                                >
                                    {savingEditor ? (
                                        <Loader2 className="h-4 w-4 animate-spin" />
                                    ) : (
                                        <UserCheck className="h-4 w-4" />
                                    )}
                                    Simpan Karyawan
                                </button>
                            </div>
                        </section>
                    )}
                </div>
            )}

            {/* ── Sheet / Modal Popup: Tambah & Ubah Sapaan (seragam dengan Quotes Karyawan) ── */}
            <ResponsiveSheet
                isOpen={Boolean(form)}
                onClose={closeForm}
                title={editingId ? "Ubah Aturan Sapaan" : "Tambah Aturan Sapaan"}
                description="Isi teks sapaan, nama pengirim bila perlu, jendela jam WIB, lalu pilih ulangan mingguan atau satu tanggal."
                size="lg"
                closeOnBackdrop={false}
                disableClose={saving}
                closeLabel="Tutup formulir sapaan"
                footer={
                    <div className="flex items-center justify-end gap-2">
                        <button
                            type="button"
                            onClick={closeForm}
                            disabled={saving}
                            className="btn btn-secondary min-h-[42px] px-4"
                        >
                            Batal
                        </button>
                        <button
                            type="submit"
                            form="greeting-rule-form"
                            disabled={saving}
                            className="btn btn-primary min-h-[42px] px-4 inline-flex items-center gap-1.5"
                        >
                            {saving ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                                <Save className="h-4 w-4" />
                            )}
                            {editingId ? "Simpan Perubahan" : "Simpan Sapaan"}
                        </button>
                    </div>
                }
            >
                {form && (
                    <form id="greeting-rule-form" onSubmit={handleFormSubmit} className="space-y-4">
                        <DraftNotice
                            compact
                            visible={ruleDraftRestored}
                            onDiscard={() => {
                                discardRuleDraft();
                                removeEmployeeDraft(draftOwner, "greeting:active-editor");
                                setForm(editingServerRule ? toRuleInput(editingServerRule) : emptyRule());
                            }}
                        />

                        {/* Pratinjau mini tampilan di beranda — seragam dengan GreetingQuotesTab */}
                        <div className="rounded-xl border border-[var(--border)] bg-[color-mix(in_srgb,var(--secondary)_40%,transparent)] p-3.5">
                            <p className="emp-eyebrow mb-2">Pratinjau di Beranda Karyawan</p>
                            <figure className="border-l-2 border-[var(--primary)] pl-3 py-0.5">
                                <blockquote className="text-[13px] font-semibold italic leading-snug text-[var(--text-primary)]">
                                    {form.greeting.trim() || "Teks sapaan akan tampil di sini."}
                                </blockquote>
                                <figcaption className="text-[11px] text-[var(--text-secondary)] mt-0.5 leading-relaxed">
                                    {form.subGreeting.trim() || "Teks pendukung akan tampil di sini."}
                                </figcaption>
                                {form.authorName?.trim() && (
                                    <p className="text-[11px] font-medium text-[var(--text-muted)] mt-1">
                                        — {form.authorName.trim()}
                                    </p>
                                )}
                            </figure>
                        </div>

                        <div className="form-group !mb-0">
                            <label className="form-label" htmlFor="greeting-rule-name">
                                Nama sapaan
                            </label>
                            <input
                                id="greeting-rule-name"
                                type="text"
                                className="form-input"
                                value={form.name}
                                maxLength={MAX_GREETING_NAME_LENGTH}
                                placeholder="Contoh: Sapaan Pagi, Sapaan Libur, Ulang Tahun Perusahaan"
                                onChange={(e) => updateForm({ name: e.target.value })}
                            />
                        </div>

                        <div className="form-group !mb-0">
                            <label className="form-label" htmlFor="greeting-rule-greeting">
                                Teks sapaan
                            </label>
                            <input
                                id="greeting-rule-greeting"
                                type="text"
                                className="form-input"
                                value={form.greeting}
                                maxLength={MAX_GREETING_LENGTH}
                                placeholder="Contoh: Selamat Pagi!"
                                onChange={(e) => updateForm({ greeting: e.target.value })}
                            />
                            <p className="mt-1 text-right text-[10px] text-[var(--text-muted)]">
                                {form.greeting.length}/{MAX_GREETING_LENGTH}
                            </p>
                        </div>

                        <div className="form-group !mb-0">
                            <label className="form-label" htmlFor="greeting-rule-sub">
                                Teks pendukung
                            </label>
                            <textarea
                                id="greeting-rule-sub"
                                className="form-input min-h-[72px] resize-y"
                                value={form.subGreeting}
                                maxLength={MAX_SUB_GREETING_LENGTH}
                                placeholder="Contoh: Awali hari dengan semangat dan senyuman."
                                onChange={(e) => updateForm({ subGreeting: e.target.value })}
                            />
                            <p className="mt-1 text-right text-[10px] text-[var(--text-muted)]">
                                {form.subGreeting.length}/{MAX_SUB_GREETING_LENGTH}
                            </p>
                        </div>

                        <div className="form-group !mb-0">
                            <label className="form-label" htmlFor="greeting-rule-author">
                                Nama pengirim / penulis (opsional)
                            </label>
                            <input
                                id="greeting-rule-author"
                                type="text"
                                className="form-input"
                                value={form.authorName ?? ""}
                                maxLength={MAX_GREETING_AUTHOR_LENGTH}
                                placeholder="Contoh: Daffa Fakhuddin (kosongkan bila tanpa atribusi nama)"
                                onChange={(e) => updateForm({ authorName: e.target.value || null })}
                            />
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                            <div className="form-group !mb-0">
                                <label className="form-label" htmlFor="greeting-rule-start">
                                    Jam mulai
                                </label>
                                <input
                                    id="greeting-rule-start"
                                    type="time"
                                    className="form-input"
                                    value={form.startTime}
                                    onChange={(e) => updateForm({ startTime: e.target.value })}
                                />
                            </div>
                            <div className="form-group !mb-0">
                                <label className="form-label" htmlFor="greeting-rule-end">
                                    Jam selesai
                                </label>
                                <input
                                    id="greeting-rule-end"
                                    type="time"
                                    className="form-input"
                                    value={form.endTime}
                                    onChange={(e) => updateForm({ endTime: e.target.value })}
                                />
                            </div>
                        </div>
                        <p className="-mt-2 text-[10px] text-[var(--text-muted)]">
                            Jam selesai lebih kecil dari jam mulai berarti jendela lintas hari, mis.
                            22.00–02.00.
                        </p>

                        <label className="flex items-start gap-2 text-sm text-[var(--text-primary)] cursor-pointer">
                            <input
                                type="checkbox"
                                className="mt-0.5"
                                checked={form.repeatWeekly}
                                onChange={(e) =>
                                    updateForm({
                                        repeatWeekly: e.target.checked,
                                        ...(e.target.checked && form.daysOfWeek.length === 0
                                            ? { daysOfWeek: [1, 2, 3, 4, 5] }
                                            : {}),
                                    })
                                }
                            />
                            <span>
                                Ulangi setiap minggu
                                <span className="block text-[11px] text-[var(--text-muted)]">
                                    Matikan untuk sapaan satu tanggal saja.
                                </span>
                            </span>
                        </label>

                        {form.repeatWeekly ? (
                            <div className="space-y-2">
                                <div className="flex flex-wrap items-center gap-2">
                                    <span className="text-xs font-semibold text-[var(--text-secondary)]">
                                        Hari
                                    </span>
                                    <button
                                        type="button"
                                        className="text-[11px] font-semibold text-[var(--accent-foreground)] underline"
                                        onClick={() => updateForm({ daysOfWeek: [0, 1, 2, 3, 4, 5, 6] })}
                                    >
                                        Semua hari
                                    </button>
                                    <button
                                        type="button"
                                        className="text-[11px] font-semibold text-[var(--accent-foreground)] underline"
                                        onClick={() => updateForm({ daysOfWeek: [1, 2, 3, 4, 5] })}
                                    >
                                        Hari kerja
                                    </button>
                                </div>
                                <div className="flex flex-wrap gap-1.5">
                                    {GREETING_DAYS.map((day) => {
                                        const checked = form.daysOfWeek.includes(day.value);
                                        return (
                                            <label
                                                key={day.value}
                                                className={`cursor-pointer rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors focus-within:ring-2 focus-within:ring-[var(--primary)] ${
                                                    checked
                                                        ? "border-[var(--primary)] bg-[var(--accent)] text-[var(--accent-foreground)]"
                                                        : "border-[var(--border)] bg-[var(--card)] text-[var(--text-secondary)] hover:bg-[var(--secondary)]"
                                                }`}
                                            >
                                                <input
                                                    type="checkbox"
                                                    className="sr-only"
                                                    checked={checked}
                                                    onChange={() => toggleDay(day.value)}
                                                />
                                                {day.short}
                                            </label>
                                        );
                                    })}
                                </div>
                            </div>
                        ) : (
                            <div className="form-group !mb-0">
                                <label className="form-label" htmlFor="greeting-rule-date">
                                    Tanggal
                                </label>
                                <input
                                    id="greeting-rule-date"
                                    type="date"
                                    className="form-input"
                                    value={form.specificDate ?? ""}
                                    onChange={(e) =>
                                        updateForm({ specificDate: e.target.value || null })
                                    }
                                />
                            </div>
                        )}

                        <div className="grid grid-cols-2 gap-3">
                            <div className="form-group !mb-0">
                                <label className="form-label" htmlFor="greeting-rule-priority">
                                    Prioritas
                                </label>
                                <input
                                    id="greeting-rule-priority"
                                    type="number"
                                    min={0}
                                    max={MAX_GREETING_PRIORITY}
                                    className="form-input"
                                    value={form.priority}
                                    onChange={(e) => updateForm({ priority: Number(e.target.value) })}
                                />
                                <p className="mt-1 text-[10px] text-[var(--text-muted)]">
                                    Angka lebih besar menang.
                                </p>
                            </div>
                            <label className="flex items-start gap-2 self-start pt-6 text-sm text-[var(--text-primary)] cursor-pointer">
                                <input
                                    type="checkbox"
                                    className="mt-0.5"
                                    checked={form.isActive}
                                    onChange={(e) => updateForm({ isActive: e.target.checked })}
                                />
                                Aktif
                            </label>
                        </div>
                    </form>
                )}
            </ResponsiveSheet>
        </div>
    );
}
