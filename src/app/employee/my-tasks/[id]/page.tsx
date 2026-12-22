"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, FileText, ListChecks, ShieldCheck, UploadCloud } from "lucide-react";
import { getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import EmptyState from "@/components/ui/EmptyState";
import FeedbackMessage from "@/components/ui/FeedbackMessage";
import DraftNotice from "@/components/ui/DraftNotice";
import PageHeader from "@/components/ui/PageHeader";
import StateCard from "@/components/ui/StateCard";
import StatusBadge, { type StatusTone } from "@/components/ui/StatusBadge";
import SectionCard from "@/components/ui/SectionCard";
import { stripGelar } from "@/lib/utils/formatters";
import { formatWIBDateTime } from "@/lib/timezone";
import { useConfirm } from "@/components/ConfirmModal";
import { meetingTaskStatusLabel } from "@/components/appointments/AppointmentBadges";
import { useEmployeeDraft } from "@/hooks/useEmployeeDraft";
import { useEmployeeDraftOwner } from "@/components/employee/EmployeeDraftContext";
import { deepEqual, formatReattachHint, isPlainObject, removeEmployeeDraft } from "@/lib/formPersistence";
import { CAPA_CATEGORY_LABELS, type WorkTaskCapaContext } from "@/lib/services/capa/types";

interface Assignee {
    employeeId: string;
    name: string;
    status: string;
    isOverdue: boolean;
    stickyOverdue: boolean;
    rejectionReason?: string | null;
}
interface Submission {
    id: string;
    employeeId: string;
    note: string | null;
    attemptNo: number;
    verdict: string;
    resubmitDueAt: string | null;
    verifyNote: string | null;
    createdAt: string;
    attachments: Array<{ id: string; mimeType: string; size: number }>;
}
interface WorkTask {
    id: string;
    appointmentId: string | null;
    sourceType: string;
    sourceId?: string | null;
    title: string;
    detail: string | null;
    isCancelled: boolean;
    cancelReason: string | null;
    assigner: { employeeId: string; name: string | null };
    appointment: { id: string; title: string; startAt: string; endAt: string; status: string; room: { name: string } | null } | null;
    assetTicket?: {
        ticketId: string;
        ticketCode: string;
        type: string;
        ticketStatus: string;
        delegationNote: string | null;
        requester: { employeeId: string; name: string; department: string | null } | null;
        asset: { id: string; assetCode: string; name: string; serialNumber: string | null; kondisi: string; status: string; categoryName: string } | null;
        simCard: { id: string; phoneNumber: string; provider: string; expiredDate: string | null } | null;
    } | null;
    capaContext?: WorkTaskCapaContext | null;
    activeDeadline: { date: string; deadlineAt: string; sequence: number } | null;
    extensionsCount: number;
    assignees: Assignee[];
    submissions: Submission[];
    allDone: boolean;
    anyOverdue: boolean;
}

const VERDICT_LABEL: Record<string, string> = { PENDING: "Menunggu Verifikasi", DITERIMA: "Diterima", DIREVISI: "Perlu Revisi", DITOLAK: "Ditolak" };
const VERDICT_TONE: Record<string, StatusTone> = { PENDING: "progress", DITERIMA: "success", DIREVISI: "warning", DITOLAK: "danger" };

export default function MyTaskDetailPage() {
    const params = useParams<{ id: string }>();
    const router = useRouter();
    const confirm = useConfirm();
    const draftOwner = useEmployeeDraftOwner();
    const [task, setTask] = useState<WorkTask | null>(null);
    const [myEmployeeId, setMyEmployeeId] = useState<string | null>(null);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [success, setSuccess] = useState("");
    const [note, setNote] = useState("");
    const [files, setFiles] = useState<File[]>([]);
    const [pendingFileNames, setPendingFileNames] = useState<string[]>([]);
    const [revNote, setRevNote] = useState<Record<string, string>>({});
    const [revDue, setRevDue] = useState<Record<string, string>>({});
    const [extendDate, setExtendDate] = useState("");
    const [extendReason, setExtendReason] = useState("");
    const [cancelReason, setCancelReason] = useState("");
    const [editTitle, setEditTitle] = useState("");
    const [editDetail, setEditDetail] = useState("");
    const [editDue, setEditDue] = useState("");
    const [rejectReason, setRejectReason] = useState("");
    const [memberOptions, setMemberOptions] = useState<Array<{ employeeId: string; name: string }>>([]);
    const [editAssigneeIds, setEditAssigneeIds] = useState<string[]>([]);
    // Peran meeting task ini (penyelenggara/pimpinan/PIC) — boleh kelola selain pemberi.
    const [meetingManagerIds, setMeetingManagerIds] = useState<string[]>([]);

    const load = useCallback(async () => {
        setLoading(true);
        setError("");
        try {
            const [meRes, res] = await Promise.all([
                fetch("/api/auth/me", { credentials: "same-origin" }),
                fetch(`/api/my-tasks/${params.id}`, { credentials: "same-origin" }),
            ]);
            if (meRes.ok) {
                const me = await meRes.json();
                setMyEmployeeId(me.employeeId ?? null);
            }
            if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Gagal memuat detail tugas. Periksa koneksi Anda, lalu coba lagi."));
            const json = await res.json();
            setTask(json.data);
            setEditTitle(json.data.title ?? "");
            setEditDetail(json.data.detail ?? "");
            setEditAssigneeIds((json.data.assignees ?? []).map((a: Assignee) => a.employeeId));
            // Opsi ubah penerima: peserta internal meeting (Appointments) atau
            // seluruh karyawan aktif (Operasional).
            try {
                if (json.data.sourceType === "OPERASIONAL") {
                    const recRes = await fetch("/api/my-tasks/recipients", { credentials: "same-origin" });
                    if (recRes.ok) {
                        const recJson = await recRes.json();
                        const recs = (recJson.data ?? []) as Array<{ employeeId: string; name: string }>;
                        setMemberOptions(recs.map((r) => ({ employeeId: r.employeeId, name: r.name })));
                    }
                } else if (json.data.appointmentId) {
                    const apptRes = await fetch(`/api/appointments/${json.data.appointmentId}`, { credentials: "same-origin" });
                    if (apptRes.ok) {
                        const apptJson = await apptRes.json();
                        const parts = (apptJson.data?.participants ?? []) as Array<{ employeeId: string | null; employee?: { name: string | null } | null }>;
                        setMemberOptions(parts.filter((p) => p.employeeId).map((p) => ({ employeeId: p.employeeId as string, name: p.employee?.name ?? (p.employeeId as string) })));
                        const roles = [apptJson.data?.requesterEmployeeId, apptJson.data?.leaderEmployeeId, apptJson.data?.notulisEmployeeId].filter((v): v is string => typeof v === "string" && v.length > 0);
                        setMeetingManagerIds([...new Set(roles)]);
                    }
                }
            } catch { /* daftar penerima tetap dapat memakai penerima saat ini */ }
        } catch (err) {
            reportClientError("MyTaskDetailPage", "Gagal memuat detail tugas", err);
            setError(err instanceof Error ? err.message : "Gagal memuat detail tugas. Periksa koneksi Anda, lalu coba lagi.");
        } finally {
            setLoading(false);
        }
    }, [params.id]);

    useEffect(() => { void load(); }, [load]);

    const mine = task && myEmployeeId ? task.assignees.find((a) => a.employeeId === myEmployeeId) ?? null : null;
    const isAssetTicket = task?.sourceType === "ASSET_TICKET";
    const isCapaInternal = task?.sourceType === "CAPA_INTERNAL";
    const iAmAssigner = Boolean(task && myEmployeeId && task.assigner.employeeId && task.assigner.employeeId === myEmployeeId);
    // Kelola task: pemberi ATAU salah satu dari tiga peran meeting (penyelenggara/pimpinan/PIC).
    // Tugas Tiket Aset GA dikelola oleh Admin GA melalui /ga/tickets; tugas CAPA dikelola lewat halaman Dokumen CAPA.
    const isMeetingManager = Boolean(myEmployeeId && meetingManagerIds.includes(myEmployeeId));
    const isOperational = task?.sourceType === "OPERASIONAL";
    // Tugas terkunci permanen bila seluruh penerima sudah final
    // (SELESAI terverifikasi / DIBATALKAN / DITOLAK): kelola ditutup.
    const isFullyFinal = task
        ? task.allDone || (task.assignees.length > 0 && task.assignees.every((a) => a.status === "SELESAI" || a.status === "DIBATALKAN" || a.status === "DITOLAK"))
        : false;
    const meetingFinished = task ? isOperational || isAssetTicket || isCapaInternal || !task.appointment || task.appointment.status === "COMPLETED" || new Date(task.appointment.endAt).getTime() <= Date.now() : false;
    const canSubmit = Boolean(task && !task.isCancelled && meetingFinished && mine && (mine.status === "OPEN" || mine.status === "BELUM_DIKERJAKAN"));
    const canRespond = Boolean(task && !task.isCancelled && mine?.status === "MENUNGGU_PERSETUJUAN");
    const canManageTask = Boolean(task && !isAssetTicket && !isCapaInternal && (iAmAssigner || isMeetingManager) && !task.isCancelled && !isFullyFinal);
    const pendingSubmissionIds = useMemo(
        () => (task ? task.submissions.filter((s) => s.verdict === "PENDING").map((s) => s.id) : []),
        [task]
    );
    const canVerifyAny = Boolean(task && iAmAssigner && !task.isCancelled && pendingSubmissionIds.length > 0);
    const serverEditBaseline = useMemo(
        () =>
            task
                ? {
                      title: task.title,
                      detail: task.detail ?? "",
                      assigneeIds: [...task.assignees.map((a) => a.employeeId)].sort(),
                  }
                : undefined,
        [task]
    );

    const {
        restored: rejectDraftRestored,
        clearDraft: clearRejectDraft,
        discardDraft: discardRejectDraft,
    } = useEmployeeDraft<{ rejectReason: string }>({
        formKey: `my-tasks:${params.id}:reject`,
        value: { rejectReason },
        enabled: canRespond,
        isDirty: (draft) => draft.rejectReason.trim().length > 0,
        validate: (raw): raw is { rejectReason: string } =>
            isPlainObject(raw) && typeof raw.rejectReason === "string",
        onRestore: (draft) => setRejectReason(draft.rejectReason),
    });

    const {
        restored: submitDraftRestored,
        clearDraft: clearSubmitDraft,
        discardDraft: discardSubmitDraft,
    } = useEmployeeDraft<{ note: string; hadFileNames: string[] }>({
        formKey: `my-tasks:${params.id}:submit`,
        value: {
            note,
            hadFileNames: files.length > 0 ? files.map((f) => f.name) : pendingFileNames,
        },
        enabled: canSubmit,
        isDirty: (draft) => draft.note.trim().length > 0 || draft.hadFileNames.length > 0,
        validate: (raw): raw is { note: string; hadFileNames: string[] } =>
            isPlainObject(raw) &&
            typeof raw.note === "string" &&
            Array.isArray(raw.hadFileNames) &&
            raw.hadFileNames.every((n) => typeof n === "string"),
        onRestore: (draft) => {
            setNote(draft.note);
            setPendingFileNames(draft.hadFileNames);
        },
    });

    const {
        restored: verifyDraftRestored,
        clearDraft: clearVerifyDraft,
        discardDraft: discardVerifyDraft,
    } = useEmployeeDraft<{ revNote: Record<string, string>; revDue: Record<string, string> }>({
        formKey: `my-tasks:${params.id}:verify`,
        value: { revNote, revDue },
        enabled: canVerifyAny,
        isDirty: (draft) =>
            Object.values(draft.revNote).some((v) => v.trim().length > 0) ||
            Object.values(draft.revDue).some((v) => v.trim().length > 0),
        validate: (raw): raw is { revNote: Record<string, string>; revDue: Record<string, string> } =>
            isPlainObject(raw) &&
            isPlainObject(raw.revNote) &&
            isPlainObject(raw.revDue) &&
            Object.values(raw.revNote).every((v) => typeof v === "string") &&
            Object.values(raw.revDue).every((v) => typeof v === "string"),
        onRestore: (draft) => {
            const pendingSet = new Set(pendingSubmissionIds);
            const nextNote: Record<string, string> = {};
            const nextDue: Record<string, string> = {};
            for (const [k, v] of Object.entries(draft.revNote)) {
                if (pendingSet.has(k) && v) nextNote[k] = v;
            }
            for (const [k, v] of Object.entries(draft.revDue)) {
                if (pendingSet.has(k) && v) nextDue[k] = v;
            }
            if (Object.keys(nextNote).length > 0) setRevNote(nextNote);
            if (Object.keys(nextDue).length > 0) setRevDue(nextDue);
        },
    });

    const {
        restored: manageEditDraftRestored,
        clearDraft: clearManageEditDraft,
        discardDraft: discardManageEditDraft,
    } = useEmployeeDraft<{
        editTitle: string;
        editDetail: string;
        editDue: string;
        editAssigneeIds: string[];
    }>({
        formKey: `my-tasks:${params.id}:manage-edit`,
        value: { editTitle, editDetail, editDue, editAssigneeIds },
        enabled: canManageTask,
        baseline: serverEditBaseline,
        hasBaseline: Boolean(task),
        isDirty: (draft) =>
            serverEditBaseline
                ? !deepEqual(
                      {
                          title: draft.editTitle,
                          detail: draft.editDetail,
                          assigneeIds: [...draft.editAssigneeIds].sort(),
                      },
                      serverEditBaseline
                  ) || draft.editDue.length > 0
                : false,
        validate: (raw): raw is {
            editTitle: string;
            editDetail: string;
            editDue: string;
            editAssigneeIds: string[];
        } =>
            isPlainObject(raw) &&
            typeof raw.editTitle === "string" &&
            typeof raw.editDetail === "string" &&
            typeof raw.editDue === "string" &&
            Array.isArray(raw.editAssigneeIds) &&
            raw.editAssigneeIds.every((id) => typeof id === "string"),
        onRestore: (draft) => {
            setEditTitle(draft.editTitle);
            setEditDetail(draft.editDetail);
            setEditDue(draft.editDue);
            setEditAssigneeIds(draft.editAssigneeIds);
        },
    });

    const {
        restored: manageActionsDraftRestored,
        clearDraft: clearManageActionsDraft,
        discardDraft: discardManageActionsDraft,
    } = useEmployeeDraft<{ extendDate: string; extendReason: string; cancelReason: string }>({
        formKey: `my-tasks:${params.id}:manage-actions`,
        value: { extendDate, extendReason, cancelReason },
        enabled: canManageTask,
        isDirty: (draft) =>
            draft.extendDate.length > 0 ||
            draft.extendReason.trim().length > 0 ||
            draft.cancelReason.trim().length > 0,
        validate: (raw): raw is { extendDate: string; extendReason: string; cancelReason: string } =>
            isPlainObject(raw) &&
            typeof raw.extendDate === "string" &&
            typeof raw.extendReason === "string" &&
            typeof raw.cancelReason === "string",
        onRestore: (draft) => {
            setExtendDate(draft.extendDate);
            setExtendReason(draft.extendReason);
            setCancelReason(draft.cancelReason);
        },
    });

    // Bersihkan draf sub-form yang tidak lagi relevan dengan status tugas saat ini.
    useEffect(() => {
        if (!draftOwner || !task) return;
        if (!canRespond) removeEmployeeDraft(draftOwner, `my-tasks:${params.id}:reject`);
        if (!canSubmit) removeEmployeeDraft(draftOwner, `my-tasks:${params.id}:submit`);
        if (!canVerifyAny) removeEmployeeDraft(draftOwner, `my-tasks:${params.id}:verify`);
        if (!canManageTask) {
            removeEmployeeDraft(draftOwner, `my-tasks:${params.id}:manage-edit`);
            removeEmployeeDraft(draftOwner, `my-tasks:${params.id}:manage-actions`);
        }
    }, [draftOwner, task, params.id, canRespond, canSubmit, canVerifyAny, canManageTask]);

    const nameOf = (employeeId: string) => {
        const a = task?.assignees.find((x) => x.employeeId === employeeId);
        return a ? stripGelar(a.name) : employeeId;
    };

    async function handleRespond(decision: "TERIMA" | "TOLAK") {
        if (!task) return;
        if (decision === "TOLAK" && rejectReason.trim().length < 5) { setError("Alasan penolakan wajib diisi minimal 5 karakter."); return; }
        setBusy(true); setError(""); setSuccess("");
        try {
            const res = await fetch(`/api/my-tasks/${task.id}`, {
                method: "PATCH", credentials: "same-origin", headers: { "Content-Type": "application/json" },
                body: JSON.stringify(decision === "TERIMA" ? { action: "accept" } : { action: "reject", reason: rejectReason.trim() }),
            });
            if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Gagal menyimpan persetujuan tugas."));
            clearRejectDraft();
            setRejectReason("");
            setSuccess(decision === "TERIMA" ? "Tugas diterima. Kerjakan dan kumpulkan hasilnya sebelum deadline." : "Tugas ditolak. Pemberi tugas sudah menerima pemberitahuan.");
            await load();
        } catch (err) {
            setError(err instanceof Error ? err.message : "Gagal menyimpan persetujuan tugas.");
        } finally { setBusy(false); }
    }

    async function executeSubmit() {
        if (!task) return;
        setBusy(true); setError(""); setSuccess("");
        try {
            const form = new FormData();
            if (note.trim()) form.set("note", note.trim());
            for (const f of files.slice(0, 5)) form.append("files", f);
            const res = await fetch(`/api/my-tasks/${task.id}/submissions`, { method: "POST", credentials: "same-origin", body: form });
            if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Gagal mengirim hasil. Periksa isian atau lampiran Anda, lalu coba lagi."));
            clearSubmitDraft();
            setNote(""); setFiles([]); setPendingFileNames([]);
            setSuccess(
                isAssetTicket
                    ? "Tugas dan tiket aset berhasil diselesaikan. Admin GA telah menerima pemberitahuan."
                    : "Hasil terkirim. Menunggu verifikasi dari pemberi tugas."
            );
            await load();
        } catch (err) {
            setError(err instanceof Error ? err.message : "Gagal mengirim hasil. Periksa isian atau lampiran Anda, lalu coba lagi.");
        } finally { setBusy(false); }
    }

    async function handleSubmit() {
        if (!task) return;
        if (isAssetTicket) {
            if (note.trim().length < 5) {
                setError("Catatan penyelesaian wajib diisi minimal 5 karakter.");
                return;
            }
            if (files.length > 5) {
                setError("Lampiran maksimal 5 file (JPG, PNG, WEBP, atau PDF).");
                return;
            }
            confirm({
                title: "Selesaikan tugas tiket aset ini?",
                message: "Tugas ini dan tiket aset terkait akan langsung berstatus Selesai setelah dikirim.",
                confirmLabel: "Ya, Selesaikan",
                cancelLabel: "Batal",
                variant: "info",
                onConfirm: () => { void executeSubmit(); },
            });
            return;
        }
        if (isCapaInternal) {
            if (note.trim().length < 5) {
                setError("Catatan hasil perbaikan CAPA wajib diisi minimal 5 karakter.");
                return;
            }
            if (files.length > 5) {
                setError("Lampiran maksimal 5 file (JPG, PNG, WEBP, atau PDF).");
                return;
            }
            await executeSubmit();
            return;
        }
        if (files.length < 1 || files.length > 5) { setError("Lampirkan 1–5 file hasil pekerjaan (JPG, PNG, WEBP, atau PDF)."); return; }
        await executeSubmit();
    }

    function confirmTerima(submissionId: string) {
        confirm({
            title: "Terima hasil pekerjaan?",
            message: "Hasil yang diterima akan dinyatakan selesai dan tidak dapat diubah lagi.",
            confirmLabel: "Ya, Terima",
            variant: "info",
            onConfirm: () => { void handleVerify(submissionId, "TERIMA"); },
        });
    }

    async function handleVerify(submissionId: string, decision: "TERIMA" | "REVISI") {
        if (decision === "REVISI") {
            if ((revNote[submissionId] ?? "").trim().length < 5) { setError("Catatan revisi wajib diisi minimal 5 karakter."); return; }
            if (!revDue[submissionId]) { setError("Tanggal batas pengumpulan ulang wajib diisi."); return; }
        }
        setBusy(true); setError(""); setSuccess("");
        try {
            const res = await fetch(`/api/my-tasks/submissions/${submissionId}/verify`, {
                method: "PATCH", credentials: "same-origin", headers: { "Content-Type": "application/json" },
                body: JSON.stringify(decision === "TERIMA" ? { decision } : { decision, note: revNote[submissionId].trim(), resubmitDue: revDue[submissionId] }),
            });
            if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Gagal menyimpan verifikasi. Periksa isian Anda, lalu coba lagi."));
            setRevNote((prev) => {
                const next = { ...prev };
                delete next[submissionId];
                return next;
            });
            setRevDue((prev) => {
                const next = { ...prev };
                delete next[submissionId];
                return next;
            });
            if (pendingSubmissionIds.length <= 1) clearVerifyDraft();
            setSuccess(decision === "TERIMA" ? "Hasil pekerjaan diterima. Tugas penerima dinyatakan selesai." : "Revisi berhasil dikirim. Penerima dapat mengumpulkan ulang hasil pekerjaannya.");
            await load();
        } catch (err) {
            setError(err instanceof Error ? err.message : "Gagal menyimpan verifikasi. Periksa isian Anda, lalu coba lagi.");
        } finally { setBusy(false); }
    }

    async function handleManage(action: "extend" | "cancel" | "edit") {
        if (!task) return;
        let body: Record<string, unknown> = { action };
        if (action === "extend") {
            if (!extendDate) { setError("Tanggal deadline baru wajib diisi."); return; }
            if (extendReason.trim().length < 5) { setError("Alasan perpanjangan wajib diisi minimal 5 karakter."); return; }
            body = { action, proposedDate: extendDate, reason: extendReason.trim() };
        } else if (action === "cancel") {
            if (cancelReason.trim().length < 5) { setError("Alasan pembatalan wajib diisi minimal 5 karakter."); return; }
            body = { action, reason: cancelReason.trim() };
        } else {
            if (!editTitle.trim()) { setError("Judul tugas wajib diisi."); return; }
            if (editAssigneeIds.length === 0) { setError("Pilih minimal satu penerima tugas."); return; }
            const currentIds = task.assignees.map((a) => a.employeeId);
            body = {
                action, title: editTitle.trim(), detail: editDetail.trim() || null, ...(editDue ? { dueDate: editDue } : {}),
                addAssigneeIds: editAssigneeIds.filter((id) => !currentIds.includes(id)),
                removeAssigneeIds: currentIds.filter((id) => !editAssigneeIds.includes(id)),
            };
        }
        setBusy(true); setError(""); setSuccess("");
        try {
            const res = await fetch(`/api/my-tasks/${task.id}`, {
                method: "PATCH", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
            });
            if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Gagal menyimpan perubahan. Periksa isian Anda, lalu coba lagi."));
            if (action === "edit") {
                clearManageEditDraft();
                setEditDue("");
            } else if (action === "extend") {
                setExtendDate("");
                setExtendReason("");
                if (!cancelReason.trim()) clearManageActionsDraft();
            } else {
                clearManageActionsDraft();
                clearManageEditDraft();
                clearSubmitDraft();
                clearRejectDraft();
                clearVerifyDraft();
                setExtendDate(""); setExtendReason(""); setCancelReason(""); setEditDue("");
            }
            setSuccess(action === "extend" ? "Deadline tugas berhasil diperpanjang." : action === "cancel" ? "Tugas berhasil dibatalkan." : "Tugas berhasil diperbarui.");
            await load();
        } catch (err) {
            setError(err instanceof Error ? err.message : "Gagal menyimpan perubahan. Periksa isian Anda, lalu coba lagi.");
        } finally { setBusy(false); }
    }

    if (loading) return <StateCard variant="loading" title="Memuat detail tugas…" />;
    if (!task) return <StateCard variant="error" description={error || "Tugas tidak ditemukan."} />;

    return (
        <div className="space-y-5">
            <div className="flex items-start gap-2">
                <button
                    type="button"
                    onClick={() => router.push("/employee/my-tasks")}
                    className="flex min-h-10 min-w-10 shrink-0 items-center justify-center rounded-xl text-[var(--text-secondary)] transition-colors hover:bg-[var(--secondary)] active:scale-[0.99]"
                    aria-label="Kembali ke Tugas Saya"
                >
                    <ArrowLeft className="w-5 h-5" />
                </button>
                <PageHeader
                    className="min-w-0 flex-1"
                    title={task.title}
                    subtitle={
                        isOperational
                            ? "Sumber: Operasional · Tugas di luar meeting"
                            : isAssetTicket
                              ? `Sumber: Tiket Aset GA${task.assetTicket ? ` · ${task.assetTicket.ticketCode}` : ""}`
                              : isCapaInternal
                                ? `Sumber: CAPA Internal${task.capaContext?.capaCode ? ` · ${task.capaContext.capaCode}` : ""}`
                                : `Sumber: E-Meeting · ${task.appointment?.title ?? ""}`
                    }
                    icon={ListChecks}
                />
            </div>

            {error && <FeedbackMessage variant="error">{error}</FeedbackMessage>}
            {success && <FeedbackMessage variant="success">{success}</FeedbackMessage>}
            {task.isCancelled && <FeedbackMessage variant="warning">Tugas dibatalkan{task.cancelReason ? `: ${task.cancelReason}` : "."} Anda tidak bisa lagi mengumpulkan atau memverifikasi hasil.</FeedbackMessage>}

            <section className="emp-surface p-4 space-y-2" aria-label="Informasi tugas">
                <dl className="space-y-1.5 text-xs">
                    {isOperational ? (
                        <div className="flex gap-2"><dt className="text-[var(--text-muted)] w-24 shrink-0">Sumber</dt><dd className="text-[var(--text-secondary)]">Operasional — tugas di luar meeting</dd></div>
                    ) : isAssetTicket ? (
                        <div className="flex gap-2">
                            <dt className="text-[var(--text-muted)] w-24 shrink-0">Sumber</dt>
                            <dd className="text-[var(--text-secondary)]">
                                Tiket Aset GA{" "}
                                <Link
                                    className="text-[var(--primary)] font-semibold hover:underline"
                                    href={
                                        task.assetTicket?.ticketId
                                            ? `/employee/asset-tasks?ticketId=${encodeURIComponent(task.assetTicket.ticketId)}`
                                            : "/employee/asset-tasks"
                                    }
                                >
                                    {task.assetTicket ? `(${task.assetTicket.ticketCode} — Lihat di Penanganan Aset)` : "(Lihat di Penanganan Aset)"}
                                </Link>
                            </dd>
                        </div>
                    ) : isCapaInternal ? (
                        <div className="flex gap-2">
                            <dt className="text-[var(--text-muted)] w-24 shrink-0">Sumber</dt>
                            <dd className="text-[var(--text-secondary)]">
                                <span className="inline-flex items-center gap-1 font-semibold text-[var(--primary)]">
                                    <ShieldCheck className="w-3.5 h-3.5" /> CAPA Internal
                                </span>{" "}
                                {task.capaContext && (
                                    <Link
                                        className="text-[var(--primary)] font-semibold hover:underline"
                                        href={`/employee/capa/${task.capaContext.capaId}`}
                                    >
                                        ({task.capaContext.capaCode ?? "Dokumen CAPA"} — Lihat Dokumen CAPA)
                                    </Link>
                                )}
                            </dd>
                        </div>
                    ) : task.appointment && task.appointmentId ? (
                        <div className="flex gap-2"><dt className="text-[var(--text-muted)] w-24 shrink-0">Meeting asal</dt><dd><Link className="text-[var(--primary)] font-semibold hover:underline" href={`/employee/appointments/detail/${task.appointmentId}`}>{task.appointment.title}</Link> · {formatWIBDateTime(new Date(task.appointment.startAt), { day: "numeric", month: "short", year: "numeric" })}{task.appointment.room ? ` · ${task.appointment.room.name}` : ""}</dd></div>
                    ) : null}
                    {isAssetTicket && task.assetTicket?.requester && (
                        <div className="flex gap-2">
                            <dt className="text-[var(--text-muted)] w-24 shrink-0">Pelapor</dt>
                            <dd className="text-[var(--text-secondary)]">
                                {stripGelar(task.assetTicket.requester.name)} ({task.assetTicket.requester.employeeId}
                                {task.assetTicket.requester.department ? ` · ${task.assetTicket.requester.department}` : ""})
                            </dd>
                        </div>
                    )}
                    {isAssetTicket && task.assetTicket?.asset && (
                        <div className="flex gap-2">
                            <dt className="text-[var(--text-muted)] w-24 shrink-0">Aset terkait</dt>
                            <dd className="text-[var(--text-secondary)]">
                                <span className="font-semibold text-[var(--text-primary)]">{task.assetTicket.asset.name}</span>{" "}
                                <span className="font-mono">({task.assetTicket.asset.assetCode})</span>
                                {task.assetTicket.asset.serialNumber ? ` · S/N ${task.assetTicket.asset.serialNumber}` : ""}
                            </dd>
                        </div>
                    )}
                    {isAssetTicket && task.assetTicket?.simCard && (
                        <div className="flex gap-2">
                            <dt className="text-[var(--text-muted)] w-24 shrink-0">Kartu SIM</dt>
                            <dd className="text-[var(--text-secondary)]">
                                <span className="font-mono font-semibold text-[var(--text-primary)]">{task.assetTicket.simCard.phoneNumber}</span>{" "}
                                ({task.assetTicket.simCard.provider})
                            </dd>
                        </div>
                    )}
                    <div className="flex gap-2"><dt className="text-[var(--text-muted)] w-24 shrink-0">Pemberi tugas</dt><dd className="text-[var(--text-secondary)]">{task.assigner.name ? stripGelar(task.assigner.name) : task.assigner.employeeId}</dd></div>
                    <div className="flex gap-2"><dt className="text-[var(--text-muted)] w-24 shrink-0">Deadline</dt><dd className={`font-semibold ${mine?.isOverdue ? "text-[var(--destructive-text)]" : "text-[var(--text-secondary)]"}`}>{task.activeDeadline ? formatWIBDateTime(new Date(task.activeDeadline.deadlineAt), { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "-"}{task.extensionsCount > 0 ? ` (diperpanjang ${task.extensionsCount}x)` : ""}</dd></div>
                    {mine && <div className="flex gap-2"><dt className="text-[var(--text-muted)] w-24 shrink-0">Status Anda</dt><dd className="text-[var(--text-secondary)]">{meetingTaskStatusLabel(mine.status)}{mine.stickyOverdue && mine.status === "SELESAI" ? " · Overdue (Done)" : ""}</dd></div>}
                </dl>
                {isCapaInternal && task.capaContext && (
                    <div className="rounded-xl border border-[var(--border)] bg-[color-mix(in_srgb,var(--primary)_5%,transparent)] p-3 space-y-1.5 text-xs border-t">
                        <p className="font-bold text-[var(--primary)]">
                            Rincian CAPA · Temuan {task.capaContext.itemNo} ({CAPA_CATEGORY_LABELS[task.capaContext.category]})
                        </p>
                        <p className="text-[var(--text-secondary)]"><strong>Persyaratan:</strong> {task.capaContext.requirement}</p>
                        <p className="text-[var(--text-secondary)]"><strong>Temuan:</strong> {task.capaContext.finding}</p>
                        {task.capaContext.rootCauseAnalysis && <p className="text-[var(--text-secondary)]"><strong>Akar Penyebab:</strong> {task.capaContext.rootCauseAnalysis}</p>}
                        {task.capaContext.correctiveAction && <p className="text-[var(--text-secondary)]"><strong>Tindakan Perbaikan:</strong> {task.capaContext.correctiveAction}</p>}
                        {task.capaContext.preventiveAction && <p className="text-[var(--text-secondary)]"><strong>Tindakan Pencegahan:</strong> {task.capaContext.preventiveAction}</p>}
                    </div>
                )}
                {task.detail && !(isCapaInternal && task.capaContext) && (
                    <p className="text-[13px] text-[var(--text-secondary)] whitespace-pre-wrap border-t border-[var(--border)] pt-2">{task.detail}</p>
                )}
                <div className="border-t border-[var(--border)] pt-2">
                    <p className="emp-eyebrow mb-1.5">Penerima tugas</p>
                    <ul className="space-y-1 text-xs text-[var(--text-secondary)]">
                        {task.assignees.map((a) => <li key={a.employeeId} className="flex justify-between gap-2"><span>{stripGelar(a.name)}{a.employeeId === myEmployeeId ? " (Anda)" : ""}{a.status === "DITOLAK" && a.rejectionReason ? <span className="block text-[11px] text-[var(--text-muted)]">Alasan: {a.rejectionReason}</span> : null}</span><span>{meetingTaskStatusLabel(a.status)}</span></li>)}
                    </ul>
                </div>
            </section>

            {mine?.status === "MENUNGGU_PERSETUJUAN" && !task.isCancelled && (
                <SectionCard title="Persetujuan Tugas" icon={CheckCircle2} ariaLabel="Persetujuan tugas" bodyClassName="space-y-3">
                    <DraftNotice
                        compact
                        visible={rejectDraftRestored && rejectReason.trim().length > 0}
                        onDiscard={() => {
                            discardRejectDraft();
                            setRejectReason("");
                        }}
                    />
                    <p className="text-xs text-[var(--text-secondary)]">Tugas ini menunggu persetujuan Anda. Terima tugas untuk mulai mengerjakan sebelum deadline.</p>
                    <button type="button" disabled={busy} onClick={() => confirm({ title: "Terima tugas ini?", message: "Setelah diterima, Anda perlu mengumpulkan hasil sebelum deadline.", confirmLabel: "Ya, Terima Tugas", variant: "info", onConfirm: () => { void handleRespond("TERIMA"); } })} className="btn btn-primary w-full min-h-11 text-sm">Terima Tugas</button>
                    <input value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} maxLength={1000} placeholder="Alasan penolakan (wajib, min. 5 karakter)" className="form-input" aria-label="Alasan penolakan tugas" />
                    <button type="button" disabled={busy} onClick={() => void handleRespond("TOLAK")} className="btn btn-secondary w-full min-h-10 text-sm text-[var(--destructive-text)]">Tolak Tugas</button>
                </SectionCard>
            )}

            {mine && !task.isCancelled && (
                <SectionCard title="Pengumpulan Hasil" icon={UploadCloud} ariaLabel="Pengumpulan hasil" bodyClassName="space-y-3">
                    {canSubmit ? (
                        <>
                            <DraftNotice
                                compact
                                visible={submitDraftRestored}
                                attachmentHint={files.length === 0 ? formatReattachHint(pendingFileNames) : null}
                                onDiscard={() => {
                                    discardSubmitDraft();
                                    setNote("");
                                    setFiles([]);
                                    setPendingFileNames([]);
                                }}
                            />
                            <p className="text-xs text-[var(--text-muted)]">
                                {isAssetTicket
                                    ? "Tuliskan catatan hasil penanganan (wajib, min. 5 karakter) dan lampirkan bukti foto atau PDF bila ada (opsional, maks. 5 file). Mengirim laporan akan langsung menyelesaikan tugas dan tiket aset."
                                    : isCapaInternal
                                      ? "Tuliskan catatan hasil perbaikan CAPA (wajib, min. 5 karakter) dan lampirkan bukti pendukung bila perlu (opsional, maks. 5 file JPG/PNG/WEBP/PDF) untuk diverifikasi Auditor."
                                      : "Lampirkan 1–5 file hasil pekerjaan (JPG, PNG, WEBP, atau PDF), lalu kumpulkan untuk diverifikasi pemberi tugas."}
                            </p>
                            <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} rows={3} placeholder={isAssetTicket ? "Catatan hasil penanganan (wajib, min. 5 karakter)" : isCapaInternal ? "Catatan hasil perbaikan CAPA (wajib, min. 5 karakter)" : "Catatan hasil pekerjaan (opsional)"} className="form-textarea" aria-label="Catatan hasil pekerjaan" />
                            <input type="file" multiple accept=".jpg,.jpeg,.png,.webp,.pdf" onChange={(e) => { setPendingFileNames([]); setFiles(Array.from(e.target.files ?? []).slice(0, 5)); }} className="form-input" aria-label="Pilih lampiran hasil pekerjaan" />
                            {files.length > 0 && <p className="text-xs text-[var(--text-muted)]">{files.length} file dipilih: {files.map((f) => f.name).join(", ")}</p>}
                            <button type="button" disabled={busy} onClick={() => void handleSubmit()} className="btn btn-primary w-full min-h-11 text-sm">{busy ? "Mengirim…" : isAssetTicket ? "Selesaikan Tugas" : "Kumpulkan Hasil"}</button>
                        </>
                    ) : mine.status === "MENUNGGU_PERSETUJUAN" ? (
                        <p className="text-xs text-[var(--text-secondary)]">Terima dulu tugas ini di bagian Persetujuan Tugas, lalu kumpulkan hasilnya di sini.</p>
                    ) : mine.status === "DITOLAK" ? (
                        <p className="text-xs text-[var(--text-secondary)]">Anda menolak tugas ini{mine.rejectionReason ? `: ${mine.rejectionReason}` : "."} Anda tidak bisa lagi mengumpulkan hasil.</p>
                    ) : mine.status === "ON_PROGRESS" ? (
                        <p className="text-xs text-[var(--text-secondary)]">Hasil terkirim. Menunggu verifikasi dari pemberi tugas.</p>
                    ) : mine.status === "SELESAI" ? (
                        <p className="text-xs text-[var(--text-secondary)] flex items-center gap-1.5">
                            <CheckCircle2 className="w-4 h-4 text-[var(--success)]" />{" "}
                            {isAssetTicket
                                ? "Tugas dan tiket aset terkait sudah selesai."
                                : "Tugas Anda sudah selesai dan terverifikasi."}
                        </p>
                    ) : !meetingFinished ? (
                        <p className="text-xs text-[var(--text-secondary)]">Anda bisa mengumpulkan hasil setelah meeting selesai.</p>
                    ) : (
                        <p className="text-xs text-[var(--text-secondary)]">Status tugas Anda belum memungkinkan pengumpulan hasil.</p>
                    )}
                </SectionCard>
            )}

            <SectionCard title="Riwayat Pengumpulan" icon={FileText} ariaLabel="Riwayat pengumpulan" bodyClassName="space-y-3">
                {task.submissions.length === 0 ? (
                    <EmptyState icon={FileText} title="Belum ada hasil yang dikumpulkan." className="p-4" />
                ) : task.submissions.map((s) => (
                    <article key={s.id} className="emp-surface p-3 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                            <p className="text-xs font-semibold text-[var(--text-primary)]">{nameOf(s.employeeId)} · Pengumpulan ke-{s.attemptNo}</p>
                            <StatusBadge
                                tone={VERDICT_TONE[s.verdict] ?? "danger"}
                                className="shrink-0"
                            >
                                {VERDICT_LABEL[s.verdict] ?? s.verdict}
                            </StatusBadge>
                        </div>
                        <p className="text-[11px] text-[var(--text-muted)]">{formatWIBDateTime(new Date(s.createdAt), { day: "numeric", month: "short", year: "numeric" })}</p>
                        {s.note && <p className="text-xs text-[var(--text-secondary)] whitespace-pre-wrap">{s.note}</p>}
                        {s.verifyNote && <p className="text-xs text-[var(--text-secondary)]">Catatan verifikator: {s.verifyNote}</p>}
                        {s.resubmitDueAt && s.verdict === "DIREVISI" && <p className="text-xs font-semibold text-[var(--destructive-text)]">Batas kumpul ulang: {formatWIBDateTime(new Date(s.resubmitDueAt), { day: "numeric", month: "short", year: "numeric" })}</p>}
                        {s.attachments.length > 0 && (
                            <ul className="space-y-1">
                                {s.attachments.map((a, i) => (
                                    <li key={a.id}><a className="text-xs text-[var(--primary)] font-semibold hover:underline" href={`/api/my-tasks/submissions/attachments/${a.id}`} target="_blank" rel="noreferrer">Lampiran {i + 1} ({Math.max(1, Math.round(a.size / 1024))} KB)</a></li>
                                ))}
                            </ul>
                        )}
                        {iAmAssigner && s.verdict === "PENDING" && !task.isCancelled && (
                            <div className="border-t border-[var(--border)] pt-2 space-y-2">
                                <DraftNotice
                                    compact
                                    visible={verifyDraftRestored && Boolean((revNote[s.id] ?? "").trim() || (revDue[s.id] ?? "").trim())}
                                    onDiscard={() => {
                                        discardVerifyDraft();
                                        setRevNote({});
                                        setRevDue({});
                                    }}
                                />
                                <div className="flex gap-1.5">
                                    <button type="button" disabled={busy} onClick={() => confirmTerima(s.id)} className="btn btn-primary btn-sm flex-1 min-h-10">Terima Hasil</button>
                                </div>
                                <textarea value={revNote[s.id] ?? ""} onChange={(e) => setRevNote((p) => ({ ...p, [s.id]: e.target.value }))} rows={2} maxLength={2000} placeholder="Catatan revisi (wajib, min. 5 karakter)" className="form-textarea" aria-label="Catatan revisi" />
                                <label className="block text-xs text-[var(--text-secondary)]">Batas kumpul ulang
                                    <input type="date" value={revDue[s.id] ?? ""} onChange={(e) => setRevDue((p) => ({ ...p, [s.id]: e.target.value }))} className="form-input mt-1" aria-label="Batas kumpul ulang" />
                                </label>
                                <button type="button" disabled={busy} onClick={() => void handleVerify(s.id, "REVISI")} className="btn btn-secondary btn-sm w-full min-h-10">Minta Revisi</button>
                            </div>
                        )}
                    </article>
                ))}
            </SectionCard>

            {iAmAssigner && isFullyFinal && !task.isCancelled && !success && (
                <FeedbackMessage variant="success">Tugas selesai. Semua penerima sudah tuntas, sehingga pengelolaan tugas ditutup.</FeedbackMessage>
            )}

            {canManageTask && (
                <section className="emp-surface p-4 space-y-4" aria-label="Kelola tugas">
                    <h2 className="text-sm font-bold text-[var(--text-primary)]">Kelola Tugas</h2>
                    <DraftNotice
                        compact
                        visible={manageEditDraftRestored || manageActionsDraftRestored}
                        onDiscard={() => {
                            discardManageEditDraft();
                            discardManageActionsDraft();
                            setExtendDate("");
                            setExtendReason("");
                            setCancelReason("");
                            setEditTitle(task.title ?? "");
                            setEditDetail(task.detail ?? "");
                            setEditDue("");
                            setEditAssigneeIds(task.assignees.map((a) => a.employeeId));
                        }}
                    />
                    <div className="space-y-2">
                        <p className="text-xs font-semibold text-[var(--text-secondary)]">Perpanjang deadline</p>
                        <div className="grid grid-cols-1 gap-2">
                            <input type="date" value={extendDate} onChange={(e) => setExtendDate(e.target.value)} className="form-input" aria-label="Tanggal deadline baru" />
                            <input value={extendReason} onChange={(e) => setExtendReason(e.target.value)} maxLength={1000} placeholder="Alasan perpanjangan (min. 5 karakter)" className="form-input" aria-label="Alasan perpanjangan" />
                        </div>
                        <button type="button" disabled={busy} onClick={() => void handleManage("extend")} className="btn btn-secondary btn-sm w-full min-h-10">Perpanjang Deadline</button>
                        <p className="text-[11px] text-[var(--text-muted)]">{isOperational ? "Perpanjangan mengikuti batas kesempatan deadline yang berlaku (awal + 1 perpanjangan)." : "Perpanjangan mengikuti batas kesempatan deadline yang berlaku untuk tugas dari meeting."}</p>
                    </div>
                    <div className="space-y-2 border-t border-[var(--border)] pt-3">
                        <p className="text-xs font-semibold text-[var(--text-secondary)]">Ubah tugas</p>
                        <input value={editTitle} onChange={(e) => setEditTitle(e.target.value)} maxLength={200} className="form-input" aria-label="Judul tugas" />
                        <textarea value={editDetail} onChange={(e) => setEditDetail(e.target.value)} rows={3} maxLength={5000} className="form-textarea" aria-label="Detail tugas" placeholder="Detail tugas (opsional)" />
                        <label className="block text-xs text-[var(--text-secondary)]">Ubah deadline (kosongkan jika tidak berubah)
                            <input type="date" value={editDue} onChange={(e) => setEditDue(e.target.value)} className="form-input mt-1" aria-label="Deadline dari ubah tugas" />
                        </label>
                        {memberOptions.length > 0 && (
                            <fieldset className="space-y-1">
                                <legend className="text-xs text-[var(--text-secondary)]">Penerima tugas</legend>
                                {memberOptions.map((m) => (
                                    <label key={m.employeeId} className="flex items-center gap-2 text-xs text-[var(--text-secondary)] min-h-9">
                                        <input type="checkbox" checked={editAssigneeIds.includes(m.employeeId)} onChange={(e) => setEditAssigneeIds((prev) => e.target.checked ? [...prev, m.employeeId] : prev.filter((id) => id !== m.employeeId))} />
                                        {stripGelar(m.name)}
                                    </label>
                                ))}
                            </fieldset>
                        )}
                        <button type="button" disabled={busy} onClick={() => void handleManage("edit")} className="btn btn-secondary btn-sm w-full min-h-10">Simpan Perubahan</button>
                    </div>
                    <div className="space-y-2 border-t border-[var(--border)] pt-3">
                        <p className="text-xs font-semibold text-[var(--text-secondary)]">Batalkan tugas</p>
                        <input value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} maxLength={1000} placeholder="Alasan pembatalan (min. 5 karakter)" className="form-input" aria-label="Alasan pembatalan" />
                        <button type="button" disabled={busy} onClick={() => {
                            if (cancelReason.trim().length < 5) { setError("Alasan pembatalan wajib diisi minimal 5 karakter."); return; }
                            confirm({ title: "Batalkan tugas ini?", message: "Tugas yang dibatalkan tidak dapat dikumpulkan atau diverifikasi lagi.", confirmLabel: "Ya, Batalkan Tugas", variant: "danger", onConfirm: () => { void handleManage("cancel"); } });
                        }} className="btn btn-secondary btn-sm w-full min-h-10 text-[var(--destructive-text)]">Batalkan Tugas</button>
                    </div>
                </section>
            )}
        </div>
    );
}
