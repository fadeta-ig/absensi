"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, ListChecks, Plus, UploadCloud } from "lucide-react";
import { getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import EmptyState from "@/components/ui/EmptyState";
import FeedbackMessage from "@/components/ui/FeedbackMessage";
import ListSkeleton from "@/components/ui/ListSkeleton";
import PageHeader from "@/components/ui/PageHeader";
import StatusBadge, { type StatusTone } from "@/components/ui/StatusBadge";
import { stripGelar } from "@/lib/utils/formatters";
import { formatWIBDateTime } from "@/lib/timezone";
import { meetingTaskStatusLabel } from "@/components/appointments/AppointmentBadges";

const MY_TASK_TONE: Record<string, StatusTone> = {
    OPEN: "neutral",
    BELUM_DIKERJAKAN: "neutral",
    ON_PROGRESS: "progress",
    SELESAI: "success",
    DIBATALKAN: "neutral",
    MENUNGGU_PERSETUJUAN: "warning",
    DITOLAK: "danger",
};

interface MyTaskAssignee {
    employeeId: string;
    name: string;
    status: string;
    isOverdue: boolean;
    stickyOverdue?: boolean;
    deadlineTicketsLeft?: number;
}

interface MyTask {
    id: string;
    appointmentId: string | null;
    sourceType?: string;
    sourceId?: string | null;
    title: string;
    detail: string | null;
    isCancelled: boolean;
    assigner: { employeeId: string; name: string | null };
    appointment: { id: string; title: string; startAt: string; status: string; room: { name: string } | null } | null;
    activeDeadline: { date: string; deadlineAt: string; sequence: number } | null;
    extensionsCount: number;
    assignees: MyTaskAssignee[];
    allDone: boolean;
    anyOverdue: boolean;
    submissions?: Array<{ id: string; employeeId: string; verdict: string; attemptNo: number; createdAt: string }>;
}

type Filter = "open" | "overdue" | "done" | "verify" | "all";

export default function EmployeeMyTasksPage() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const highlight = searchParams.get("highlight");
    const [tasks, setTasks] = useState<MyTask[]>([]);
    const [myEmployeeId, setMyEmployeeId] = useState<string | null>(null);
    const [filter, setFilter] = useState<Filter>("open");
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    const load = useCallback(async (f: Filter) => {
        setLoading(true);
        setError("");
        try {
            const params = new URLSearchParams();
            if (f === "overdue") params.set("overdue", "1");
            if (f === "done") params.set("status", "SELESAI");
            const qs = params.toString();
            const endpoint = f === "verify" ? "/api/my-tasks/verifications" : `/api/my-tasks${qs ? `?${qs}` : ""}`;
            const [meRes, res] = await Promise.all([
                fetch("/api/auth/me", { credentials: "same-origin" }),
                fetch(endpoint, { credentials: "same-origin" }),
            ]);
            let currentEmpId: string | null = null;
            if (meRes.ok) {
                const me = await meRes.json();
                currentEmpId = me.employeeId ?? null;
                setMyEmployeeId(currentEmpId);
            }
            if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Gagal memuat tugas. Periksa koneksi Anda, lalu coba lagi."));
            const json = await res.json();
            let list: MyTask[] = json.data ?? [];
            if (f === "open") {
                list = list.filter((t) =>
                    !t.isCancelled &&
                    t.assignees.some((a) =>
                        currentEmpId !== null &&
                        a.employeeId === currentEmpId &&
                        (a.status === "OPEN" || a.status === "BELUM_DIKERJAKAN" || a.status === "ON_PROGRESS" || a.status === "MENUNGGU_PERSETUJUAN")
                    )
                );
            }
            setTasks(list);
        } catch (err) {
            reportClientError("EmployeeMyTasksPage", "Gagal memuat tugas", err);
            setError(err instanceof Error ? err.message : "Gagal memuat tugas. Periksa koneksi Anda, lalu coba lagi.");
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        void load(filter);
    }, [load, filter]);

    useEffect(() => {
        if (!highlight || loading) return;
        if (!/^[A-Za-z0-9-]{1,120}$/.test(highlight)) return;
        const el = document.getElementById(`task-${highlight}`);
        el?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, [highlight, loading, tasks]);

    useEffect(() => {
        if (loading) return;
        const timer = setInterval(() => { void load(filter); }, 300000);
        const onVisible = () => { if (document.visibilityState === "visible") void load(filter); };
        document.addEventListener("visibilitychange", onVisible);
        return () => {
            clearInterval(timer);
            document.removeEventListener("visibilitychange", onVisible);
        };
    }, [load, filter, loading]);

    const filters: Array<{ key: Filter; label: string }> = [
        { key: "open", label: "Perlu Tindakan" },
        { key: "overdue", label: "Overdue" },
        { key: "done", label: "Selesai" },
        { key: "verify", label: "Perlu Verifikasi" },
        { key: "all", label: "Semua" },
    ];

    return (
        <div className="space-y-5">
            <div className="flex items-start gap-2">
                <button
                    type="button"
                    onClick={() => router.push("/employee")}
                    className="flex min-h-10 min-w-10 shrink-0 items-center justify-center rounded-xl text-[var(--text-secondary)] transition-colors hover:bg-[var(--secondary)] active:scale-[0.99]"
                    aria-label="Kembali ke beranda"
                >
                    <ArrowLeft className="w-5 h-5" />
                </button>
                <PageHeader
                    className="min-w-0 flex-1"
                    title="Tugas Saya"
                    subtitle="Semua tugas untuk Anda, dari berbagai sumber"
                    icon={ListChecks}
                    action={
                        <Link href="/employee/my-tasks/create" className="btn btn-primary btn-sm min-h-10" aria-label="Tambah tugas baru">
                            <Plus className="w-4 h-4" /> Tambah Task
                        </Link>
                    }
                />
            </div>

            <div className="flex gap-1.5 flex-wrap" role="tablist" aria-label="Filter tugas" onKeyDown={(e) => {
                if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
                e.preventDefault();
                const order = ["open", "overdue", "done", "verify", "all"] as const;
                const idx = order.indexOf(filter);
                const next = e.key === "ArrowRight" ? (idx + 1) % order.length : (idx - 1 + order.length) % order.length;
                setFilter(order[next]);
            }}>
                {filters.map((f) => (
                    <button
                        key={f.key}
                        type="button"
                        role="tab"
                        id={`tab-task-${f.key}`}
                        aria-selected={filter === f.key}
                        aria-controls="panel-tasks"
                        tabIndex={filter === f.key ? 0 : -1}
                        onClick={() => setFilter(f.key)}
                        className={`px-3 py-1.5 rounded-full border text-xs font-semibold min-h-9 transition-colors active:scale-[0.99] ${
                            filter === f.key
                                ? "border-[var(--primary)] bg-[color-mix(in_srgb,var(--primary)_10%,transparent)] text-[var(--primary)]"
                                : "border-[var(--border)] bg-[var(--card)] text-[var(--text-secondary)] hover:border-[color-mix(in_srgb,var(--primary)_40%,transparent)] hover:bg-[var(--secondary)]"
                        }`}
                    >
                        {f.label}
                    </button>
                ))}
            </div>

            {error && <FeedbackMessage variant="error">{error}</FeedbackMessage>}

            {loading ? (
                <ListSkeleton label="Memuat tugas" />
            ) : tasks.length === 0 ? (
                <div role="tabpanel" id="panel-tasks" aria-labelledby={`tab-task-${filter}`}>
                    <EmptyState
                        icon={ListChecks}
                        title="Belum ada tugas di sini"
                        description="Tugas baru untuk Anda akan muncul di halaman ini. Anda juga bisa memberi tugas lewat Tambah Tugas."
                        action={<Link href="/employee/my-tasks/create" className="btn btn-primary btn-sm min-h-10">Tambah Tugas</Link>}
                    />
                </div>
            ) : (
                <div className="space-y-2.5" role="tabpanel" id="panel-tasks" aria-labelledby={`tab-task-${filter}`}>
                    {tasks.map((task) => {
                        const mine = myEmployeeId ? task.assignees.find((a) => a.employeeId === myEmployeeId && a.status !== "DIBATALKAN") ?? null : null;
                        const isOperational = task.sourceType === "OPERASIONAL";
                        const isAssetTicket = task.sourceType === "ASSET_TICKET";
                        // Pengerjaan task meeting dibuka setelah meeting selesai
                        // (stored COMPLETED); task non-meeting (Operasional, Tiket Aset GA) langsung berjalan.
                        const meetingFinished = !task.appointmentId || task.appointment?.status === "COMPLETED";
                        const canSubmit = !task.isCancelled && meetingFinished && mine && (mine.status === "OPEN" || mine.status === "BELUM_DIKERJAKAN");
                        const pendingCount = (task.submissions ?? []).filter((s) => s.verdict === "PENDING").length;
                        return (
                            <article
                                key={task.id}
                                id={`task-${task.id}`}
                                className={`emp-surface p-4 ${highlight === task.id ? "ring-2 ring-[var(--primary)]" : ""}`}
                            >
                                <div className="flex items-start justify-between gap-2">
                                    <p className="text-sm font-semibold text-[var(--text-primary)]">{task.title}</p>
                                    {task.isCancelled ? (
                                        <StatusBadge tone="danger" className="shrink-0">Dibatalkan</StatusBadge>
                                    ) : filter === "verify" ? (
                                        <StatusBadge tone="progress" className="shrink-0">Menunggu Verifikasi ({pendingCount})</StatusBadge>
                                    ) : mine?.status === "SELESAI" ? (
                                        <StatusBadge tone="success" className="shrink-0">{mine?.stickyOverdue ? "Overdue (Done)" : "Selesai"}</StatusBadge>
                                    ) : mine?.isOverdue ? (
                                        <StatusBadge tone="danger" className="shrink-0" title="Overdue untuk Anda">
                                            Overdue{(task.activeDeadline?.sequence ?? 1) > 1 ? " · Kesempatan ke-2" : ""}
                                        </StatusBadge>
                                    ) : (
                                        <StatusBadge tone={mine ? (MY_TASK_TONE[mine.status] ?? "neutral") : "info"} className="shrink-0" title={task.anyOverdue ? "Ada penerima lain yang overdue" : undefined}>{mine ? meetingTaskStatusLabel(mine.status) : "Berjalan"}</StatusBadge>
                                    )}
                                </div>
                                {task.detail && <p className="text-xs text-[var(--text-secondary)] mt-1 whitespace-pre-wrap">{task.detail}</p>}
                                <dl className="mt-2 space-y-1 text-xs">
                                    <div className="flex gap-1.5">
                                        <dt className="text-[var(--text-muted)] w-20 shrink-0">Sumber</dt>
                                        <dd className="text-[var(--text-secondary)]">
                                            {isOperational ? (
                                                <><span className="font-semibold">Operasional</span> · Tugas di luar meeting</>
                                            ) : isAssetTicket ? (
                                                <>
                                                    <span className="font-semibold">Tiket Aset GA</span> ·{" "}
                                                    <Link
                                                        href={
                                                            task.sourceId
                                                                ? `/employee/asset-tasks?ticketId=${encodeURIComponent(task.sourceId)}`
                                                                : "/employee/asset-tasks"
                                                        }
                                                        className="text-[var(--primary)] font-semibold hover:underline"
                                                    >
                                                        Buka Penanganan Aset
                                                    </Link>
                                                </>
                                            ) : task.appointment ? (
                                                <>
                                                    <span className="font-semibold">E-Meeting</span> ·{" "}
                                                    <Link href={`/employee/appointments/detail/${task.appointmentId}`} className="text-[var(--primary)] font-semibold hover:underline">
                                                        {task.appointment.title}
                                                    </Link>{" "}
                                                    · {formatWIBDateTime(new Date(task.appointment.startAt), { day: "numeric", month: "short" })}
                                                    {task.appointment.room ? ` · ${task.appointment.room.name}` : ""}
                                                </>
                                            ) : (
                                                <span className="font-semibold">E-Meeting</span>
                                            )}
                                        </dd>
                                    </div>
                                    <div className="flex gap-1.5">
                                        <dt className="text-[var(--text-muted)] w-20 shrink-0">Dari</dt>
                                        <dd className="text-[var(--text-secondary)]">{task.assigner.name ? stripGelar(task.assigner.name) : task.assigner.employeeId}</dd>
                                    </div>
                                    <div className="flex gap-1.5">
                                        <dt className="text-[var(--text-muted)] w-20 shrink-0">Deadline</dt>
                                        <dd className={`font-semibold ${mine?.isOverdue ? "text-[var(--destructive-text)]" : "text-[var(--text-secondary)]"}`}>
                                            {task.activeDeadline ? formatWIBDateTime(new Date(task.activeDeadline.deadlineAt), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "-"}
                                            {task.extensionsCount > 0 ? ` (diperpanjang ${task.extensionsCount}x)` : ""}
                                        </dd>
                                    </div>
                                    {task.assignees.length > 1 && (
                                        <div className="flex gap-1.5">
                                            <dt className="text-[var(--text-muted)] w-20 shrink-0">Penerima</dt>
                                            <dd className="text-[var(--text-secondary)]">
                                                {task.assignees.map((a) => `${stripGelar(a.name)}${a.employeeId === myEmployeeId ? " (Anda)" : ""} (${meetingTaskStatusLabel(a.status)})`).join(", ")}
                                            </dd>
                                        </div>
                                    )}
                                </dl>
                                <div className="flex gap-1.5 mt-2.5">
                                    {!isOperational && task.appointmentId && (
                                        <Link
                                            href={`/employee/appointments/detail/${task.appointmentId}/history?highlight=${encodeURIComponent(`task-created-${task.id}`)}`}
                                            className="btn btn-secondary btn-sm min-h-10"
                                            aria-label={`Lihat riwayat ${task.title}`}
                                        >
                                            Riwayat
                                        </Link>
                                    )}
                                    {filter === "verify" ? (
                                        <Link
                                            href={`/employee/my-tasks/${task.id}`}
                                            className="btn btn-primary btn-sm min-h-10 flex-1"
                                            aria-label={`Tinjau pengumpulan ${task.title}`}
                                        >
                                            <CheckCircle2 className="w-3.5 h-3.5" />
                                            Tinjau & Verifikasi
                                        </Link>
                                    ) : mine?.status === "MENUNGGU_PERSETUJUAN" ? (
                                        <Link
                                            href={`/employee/my-tasks/${task.id}`}
                                            className="btn btn-primary btn-sm min-h-10 flex-1"
                                            aria-label={`Tinjau dan setujui ${task.title}`}
                                        >
                                            <CheckCircle2 className="w-3.5 h-3.5" />
                                            Tinjau & Setujui
                                        </Link>
                                    ) : canSubmit ? (
                                        <Link
                                            href={`/employee/my-tasks/${task.id}`}
                                            className="btn btn-primary btn-sm min-h-10 flex-1"
                                            aria-label={`${isAssetTicket ? "Selesaikan" : "Kumpulkan hasil"} ${task.title}`}
                                        >
                                            {isAssetTicket ? <CheckCircle2 className="w-3.5 h-3.5" /> : <UploadCloud className="w-3.5 h-3.5" />}
                                            {isAssetTicket ? "Selesaikan Tugas" : "Kumpulkan Hasil"}
                                        </Link>
                                    ) : (
                                        <Link
                                            href={`/employee/my-tasks/${task.id}`}
                                            className="btn btn-secondary btn-sm min-h-10 flex-1"
                                            aria-label={`Buka detail tugas ${task.title}`}
                                        >
                                            Lihat Detail
                                        </Link>
                                    )}
                                </div>
                            </article>
                        );
                    })}
                </div>
            )}
        </div>
    );
}
