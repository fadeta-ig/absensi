"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, ListChecks, Lock, Plus, ShieldCheck, UploadCloud } from "lucide-react";
import { getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import EmptyState from "@/components/ui/EmptyState";
import FeedbackMessage from "@/components/ui/FeedbackMessage";
import ListSkeleton from "@/components/ui/ListSkeleton";
import PageHeader from "@/components/ui/PageHeader";
import StatusBadge, { type StatusTone } from "@/components/ui/StatusBadge";
import CapaComingSoonCard from "@/features/employee/components/capa/CapaComingSoonCard";
import CapaWorkspaceSection from "@/features/employee/components/capa/CapaWorkspaceSection";
import { CAPA_COMING_SOON_BADGE, CAPA_INTERNAL_ENABLED } from "@/lib/constants/capaFeature";
import { stripGelar } from "@/lib/utils/formatters";
import { formatWIBDateTime } from "@/lib/timezone";
import { meetingTaskStatusLabel } from "@/components/appointments/AppointmentBadges";
import type { CapaCapabilitiesDto } from "@/lib/services/capa/types";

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
    const activeView: "tasks" | "capa" = searchParams.get("view") === "capa" ? "capa" : "tasks";
    const [tasks, setTasks] = useState<MyTask[]>([]);
    const [myEmployeeId, setMyEmployeeId] = useState<string | null>(null);
    const [filter, setFilter] = useState<Filter>("open");
    const [capaActionCount, setCapaActionCount] = useState(0);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    const handleCapaCapabilities = useCallback((cap: CapaCapabilitiesDto) => {
        setCapaActionCount(cap.counts?.myAction ?? 0);
    }, []);

    const switchView = useCallback((next: "tasks" | "capa") => {
        if (next === "capa" && !CAPA_INTERNAL_ENABLED) return;
        router.replace(next === "capa" ? "/employee/my-tasks?view=capa" : "/employee/my-tasks", { scroll: false });
    }, [router]);

    const load = useCallback(async (f: Filter, view: "tasks" | "capa") => {
        if (view === "capa") {
            setLoading(false);
            return;
        }
        setLoading(true);
        setError("");
        try {
            const params = new URLSearchParams();
            if (f === "overdue") params.set("overdue", "1");
            if (f === "done") params.set("status", "SELESAI");
            const qs = params.toString();
            const endpoint = f === "verify" ? "/api/my-tasks/verifications" : `/api/my-tasks${qs ? `?${qs}` : ""}`;
            const [meRes, res, capRes] = await Promise.all([
                fetch("/api/auth/me", { credentials: "same-origin" }),
                fetch(endpoint, { credentials: "same-origin" }),
                CAPA_INTERNAL_ENABLED
                    ? fetch("/api/capa/capabilities", { credentials: "same-origin" }).catch(() => null)
                    : Promise.resolve(null),
            ]);
            let currentEmpId: string | null = null;
            if (meRes.ok) {
                const me = await meRes.json();
                currentEmpId = me.employeeId ?? null;
                setMyEmployeeId(currentEmpId);
            }
            if (capRes?.ok) {
                const capJson = await capRes.json();
                const capData = capJson.data as CapaCapabilitiesDto | undefined;
                setCapaActionCount(capData?.counts?.myAction ?? 0);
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
        void load(filter, activeView);
    }, [load, filter, activeView]);

    useEffect(() => {
        if (activeView !== "tasks" || !highlight || loading) return;
        if (!/^[A-Za-z0-9-]{1,120}$/.test(highlight)) return;
        const el = document.getElementById(`task-${highlight}`);
        el?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, [activeView, highlight, loading, tasks]);

    useEffect(() => {
        if (activeView !== "tasks" || loading) return;
        const timer = setInterval(() => { void load(filter, activeView); }, 300000);
        const onVisible = () => { if (document.visibilityState === "visible") void load(filter, activeView); };
        document.addEventListener("visibilitychange", onVisible);
        return () => {
            clearInterval(timer);
            document.removeEventListener("visibilitychange", onVisible);
        };
    }, [load, filter, activeView, loading]);

    const filters: Array<{ key: Filter; label: string }> = [
        { key: "open", label: "Perlu Tindakan" },
        { key: "overdue", label: "Terlambat" },
        { key: "done", label: "Selesai" },
        { key: "verify", label: "Perlu Verifikasi" },
        { key: "all", label: "Semua" },
    ];

    const createHref =
        CAPA_INTERNAL_ENABLED && activeView === "capa"
            ? "/employee/my-tasks/create?category=capa-internal"
            : "/employee/my-tasks/create";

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
                    subtitle={CAPA_INTERNAL_ENABLED ? "Pusat tugas, tindak lanjut, dan CAPA Anda" : "Pusat tugas dan tindak lanjut Anda"}
                    icon={ListChecks}
                    action={
                        <Link href={createHref} className="btn btn-primary btn-sm min-h-10" aria-label="Tambah tugas baru">
                            <Plus className="w-4 h-4" /> Tambah Tugas
                        </Link>
                    }
                />
            </div>

            <div
                className="grid grid-cols-2 gap-2 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-1.5"
                role="tablist"
                aria-label="Kategori ruang kerja tugas"
            >
                <button
                    type="button"
                    role="tab"
                    aria-selected={activeView === "tasks"}
                    onClick={() => switchView("tasks")}
                    className={`flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs sm:text-sm font-semibold min-h-10 transition-colors ${
                        activeView === "tasks"
                            ? "bg-[var(--primary)] text-white shadow-sm"
                            : "text-[var(--text-secondary)] hover:bg-[var(--secondary)]"
                    }`}
                >
                    <ListChecks className="w-4 h-4 shrink-0" />
                    <span>Daftar Tugas</span>
                </button>
                <button
                    type="button"
                    role="tab"
                    aria-selected={CAPA_INTERNAL_ENABLED && activeView === "capa"}
                    disabled={!CAPA_INTERNAL_ENABLED}
                    aria-disabled={!CAPA_INTERNAL_ENABLED}
                    title={CAPA_INTERNAL_ENABLED ? undefined : "CAPA Internal segera hadir dan masih dikunci sementara"}
                    onClick={() => switchView("capa")}
                    className={`flex items-center justify-center gap-1.5 sm:gap-2 rounded-xl px-3 py-2 text-xs sm:text-sm font-semibold min-h-10 transition-colors ${
                        !CAPA_INTERNAL_ENABLED
                            ? "text-[var(--text-muted)] bg-[var(--secondary)]/60 opacity-70 cursor-not-allowed"
                            : activeView === "capa"
                              ? "bg-[var(--primary)] text-white shadow-sm"
                              : "text-[var(--text-secondary)] hover:bg-[var(--secondary)]"
                    }`}
                >
                    {CAPA_INTERNAL_ENABLED ? (
                        <ShieldCheck className="w-4 h-4 shrink-0" />
                    ) : (
                        <Lock className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span>CAPA Internal</span>
                    {!CAPA_INTERNAL_ENABLED ? (
                        <span className="rounded-full px-1.5 py-0.5 text-[10px] font-semibold bg-[var(--card)] border border-[var(--border)] text-[var(--text-muted)]">
                            {CAPA_COMING_SOON_BADGE}
                        </span>
                    ) : capaActionCount > 0 ? (
                        <span
                            className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                                activeView === "capa"
                                    ? "bg-white/20 text-white"
                                    : "bg-[color-mix(in_srgb,var(--primary)_14%,transparent)] text-[var(--primary)]"
                            }`}
                        >
                            {capaActionCount}
                        </span>
                    ) : null}
                </button>
            </div>

            {activeView === "capa" ? (
                CAPA_INTERNAL_ENABLED ? (
                    <CapaWorkspaceSection onCapabilitiesLoaded={handleCapaCapabilities} />
                ) : (
                    <CapaComingSoonCard onBack={() => switchView("tasks")} />
                )
            ) : (
                <>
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
                        const isCapaInternal = task.sourceType === "CAPA_INTERNAL";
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
                                            ) : isCapaInternal ? (
                                                <>
                                                    <span className="font-semibold">CAPA Internal</span> ·{" "}
                                                    {task.sourceId ? (
                                                        <Link href={`/employee/capa/${task.sourceId}`} className="text-[var(--primary)] font-semibold hover:underline">
                                                            Lihat Dokumen CAPA
                                                        </Link>
                                                    ) : (
                                                        "Tindakan perbaikan audit internal"
                                                    )}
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
                </>
            )}
        </div>
    );
}
