import { formatWIBDateTime } from "@/lib/timezone";
import { stripGelar } from "@/lib/utils/formatters";

export type MonitorTaskStepState = "done" | "active" | "todo" | "failed";

export interface MonitorTaskProgressStep {
    key: string;
    label: string;
    state: MonitorTaskStepState;
}

export type MonitorTaskTimelineKind =
    | "CREATED"
    | "ACCEPTED"
    | "DEADLINE_EXTENDED"
    | "SUBMITTED"
    | "REVISION_REQUESTED"
    | "VERIFIED_DONE";

export type MonitorTaskTimelineTone = "neutral" | "info" | "warning" | "success" | "danger";

export interface MonitorTaskTimelineEvent {
    id: string;
    kind: MonitorTaskTimelineKind;
    title: string;
    detail: string | null;
    actorLabel: string | null;
    timestamp: string;
    tone: MonitorTaskTimelineTone;
    meta?: {
        attemptNo?: number;
        /** Hanya jumlah lampiran (baca saja). Pemantau tidak pernah menerima path/URL unduhan. */
        attachmentsCount?: number;
        resubmitDueAt?: string | null;
        newDeadlineAt?: string | null;
        previousDeadlineAt?: string | null;
        sequence?: number;
    };
}

export type MonitorTaskWorkflowStage =
    | "AWAITING_ACCEPTANCE"
    | "IN_PROGRESS"
    | "NEEDS_REVISION"
    | "AWAITING_VERIFICATION"
    | "COMPLETED";

export interface MonitorTaskDeadlineRecord {
    sequence: number;
    deadlineDate: Date;
    reason?: string | null;
    createdBy?: string | null;
    createdAt?: Date | null;
}

export interface MonitorTaskSubmissionRecord {
    id?: string;
    attemptNo: number;
    verdict: string;
    note?: string | null;
    createdAt: Date;
    resubmitDueAt: Date | null;
    verifiedBy?: string | null;
    verifiedAt?: Date | null;
    verifyNote?: string | null;
    attachmentsCount?: number;
}

export interface MonitorTaskTimelineInput {
    taskId: string;
    sourceType: string;
    meetingTitle: string;
    createdAt?: Date | null;
    assignerEmployeeId: string;
    assignerName: string;
    assignee: {
        employeeId: string;
        name: string;
        status: string;
        acceptanceRespondedAt?: Date | null;
        completedAt?: Date | null;
    };
    deadlineHistory: MonitorTaskDeadlineRecord[];
    submissions: MonitorTaskSubmissionRecord[];
    assessment: {
        status: "Tepat Waktu" | "Overdue" | "Tunggakan";
        selisihHari: number | null;
        masihBerjalan: boolean;
        belumTuntas: boolean;
    };
    now: Date;
}

export interface MonitorTaskTimelineResult {
    workflowStage: MonitorTaskWorkflowStage;
    progressSteps: MonitorTaskProgressStep[];
    currentProgressHeadline: string;
    lastActivityAt: string;
    extensionsCount: number;
    revisionCount: number;
    submissionCount: number;
    activeDeadlineAt: string;
    initialDeadlineAt: string;
    resubmitDueAt: string | null;
    timeline: MonitorTaskTimelineEvent[];
}

function cleanName(raw: string | null | undefined, fallback: string): string {
    const stripped = stripGelar(raw);
    return stripped || raw?.trim() || fallback;
}

function resolveActorLabel(
    rawActor: string | null | undefined,
    assignerEmployeeId: string,
    assignerName: string
): string {
    const trimmed = rawActor?.trim();
    if (!trimmed || trimmed === assignerEmployeeId) {
        return cleanName(assignerName, assignerEmployeeId || "Pemberi Tugas");
    }
    if (trimmed.toUpperCase() === "WIG002") {
        return "Admin GA (WIG002)";
    }
    return trimmed;
}

function formatWibCompact(date: Date): string {
    const formatted = formatWIBDateTime(date, {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
    });
    return `${formatted} WIB`;
}

export function deriveMonitorTaskSteps(
    sourceType: string,
    workflowStage: MonitorTaskWorkflowStage
): MonitorTaskProgressStep[] {
    const isOperational = sourceType === "OPERASIONAL";

    if (isOperational && workflowStage === "AWAITING_ACCEPTANCE") {
        return [
            { key: "created", label: "Dibuat", state: "done" },
            { key: "approval", label: "Persetujuan", state: "active" },
            { key: "work", label: "Dikerjakan", state: "todo" },
            { key: "done", label: "Selesai", state: "todo" },
        ];
    }

    const firstStep: MonitorTaskProgressStep = isOperational
        ? { key: "accepted", label: "Disetujui", state: "done" }
        : { key: "created", label: "Dibuat", state: "done" };

    switch (workflowStage) {
        case "IN_PROGRESS":
            return [
                firstStep,
                { key: "work", label: "Dikerjakan", state: "active" },
                { key: "verify", label: "Verifikasi", state: "todo" },
                { key: "done", label: "Selesai", state: "todo" },
            ];
        case "NEEDS_REVISION":
            return [
                firstStep,
                { key: "work", label: "Revisi", state: "active" },
                { key: "verify", label: "Verifikasi", state: "todo" },
                { key: "done", label: "Selesai", state: "todo" },
            ];
        case "AWAITING_VERIFICATION":
            return [
                firstStep,
                { key: "work", label: "Dikerjakan", state: "done" },
                { key: "verify", label: "Verifikasi", state: "active" },
                { key: "done", label: "Selesai", state: "todo" },
            ];
        case "COMPLETED":
            return [
                firstStep,
                { key: "work", label: "Dikerjakan", state: "done" },
                { key: "verify", label: "Verifikasi", state: "done" },
                { key: "done", label: "Selesai", state: "done" },
            ];
        default:
            return [
                firstStep,
                { key: "work", label: "Dikerjakan", state: "active" },
                { key: "verify", label: "Verifikasi", state: "todo" },
                { key: "done", label: "Selesai", state: "todo" },
            ];
    }
}

interface WeightedEvent {
    orderWeight: number;
    event: MonitorTaskTimelineEvent;
}

/**
 * Menyusun tahapan progres, ringkasan 1 baris, dan timeline kronologis baca-saja
 * untuk satu tugas karyawan di modul Pantau Tugas.
 * Murni (tanpa I/O) dan aman terhadap data parsial maupun privasi lampiran.
 */
export function buildMonitorTaskTimeline(input: MonitorTaskTimelineInput): MonitorTaskTimelineResult {
    const sortedDeadlines = [...input.deadlineHistory].sort((a, b) => a.sequence - b.sequence);
    const sortedSubmissions = [...input.submissions].sort(
        (a, b) => a.attemptNo - b.attemptNo || a.createdAt.getTime() - b.createdAt.getTime()
    );

    const initialDeadlineRecord = sortedDeadlines[0];
    const activeDeadlineRecord = sortedDeadlines[sortedDeadlines.length - 1] ?? initialDeadlineRecord;
    const initialDeadline = initialDeadlineRecord?.deadlineDate ?? input.now;
    const activeDeadline = activeDeadlineRecord?.deadlineDate ?? initialDeadline;

    const latestSub = sortedSubmissions[sortedSubmissions.length - 1] ?? null;
    const extensionsCount = Math.max(0, sortedDeadlines.length - 1);
    const revisionCount = sortedSubmissions.filter((s) => s.verdict === "DIREVISI").length;
    const submissionCount = sortedSubmissions.length;

    let workflowStage: MonitorTaskWorkflowStage;
    if (input.assignee.status === "SELESAI" || latestSub?.verdict === "DITERIMA") {
        workflowStage = "COMPLETED";
    } else if (latestSub?.verdict === "PENDING") {
        workflowStage = "AWAITING_VERIFICATION";
    } else if (latestSub?.verdict === "DIREVISI") {
        workflowStage = "NEEDS_REVISION";
    } else if (input.sourceType === "OPERASIONAL" && input.assignee.status === "MENUNGGU_PERSETUJUAN") {
        workflowStage = "AWAITING_ACCEPTANCE";
    } else {
        workflowStage = "IN_PROGRESS";
    }

    const assignerLabel = cleanName(input.assignerName, input.assignerEmployeeId || "Pemberi Tugas");
    const assigneeLabel = cleanName(input.assignee.name, input.assignee.employeeId);

    const earliestKnownTime = Math.min(
        ...[
            input.createdAt?.getTime(),
            initialDeadlineRecord?.createdAt?.getTime(),
            input.assignee.acceptanceRespondedAt?.getTime(),
            sortedSubmissions[0]?.createdAt.getTime(),
            initialDeadline.getTime(),
        ].filter((t): t is number => typeof t === "number" && Number.isFinite(t))
    );
    const createdTimestamp = input.createdAt ?? initialDeadlineRecord?.createdAt ?? new Date(earliestKnownTime);

    const weighted: WeightedEvent[] = [];

    // 1. Tugas dibuat
    weighted.push({
        orderWeight: 10,
        event: {
            id: `${input.taskId}-created`,
            kind: "CREATED",
            title: input.sourceType === "OPERASIONAL" ? "Tugas operasional dibuat" : "Tugas dibuat dari E-Meeting",
            detail:
                input.sourceType === "APPOINTMENTS" && input.meetingTitle
                    ? `Meeting: ${input.meetingTitle}`
                    : null,
            actorLabel: assignerLabel,
            timestamp: createdTimestamp.toISOString(),
            tone: "neutral",
        },
    });

    // 2. Persetujuan penerima (khusus Operasional bila tercatat)
    if (input.sourceType === "OPERASIONAL" && input.assignee.acceptanceRespondedAt) {
        weighted.push({
            orderWeight: 20,
            event: {
                id: `${input.taskId}-accepted`,
                kind: "ACCEPTED",
                title: "Tugas disetujui penerima",
                detail: null,
                actorLabel: assigneeLabel,
                timestamp: input.assignee.acceptanceRespondedAt.toISOString(),
                tone: "info",
            },
        });
    }

    // 3. Perpanjangan tenggat (sequence > 1)
    for (let i = 1; i < sortedDeadlines.length; i += 1) {
        const entry = sortedDeadlines[i];
        const prev = sortedDeadlines[i - 1];
        const extTimestamp = entry.createdAt ?? entry.deadlineDate;
        weighted.push({
            orderWeight: 30 + i,
            event: {
                id: `${input.taskId}-ext-${entry.sequence}`,
                kind: "DEADLINE_EXTENDED",
                title: extensionsCount > 1 ? `Tenggat diperpanjang ke-${i}` : "Tenggat diperpanjang",
                detail: entry.reason?.trim() || null,
                actorLabel: resolveActorLabel(entry.createdBy, input.assignerEmployeeId, input.assignerName),
                timestamp: extTimestamp.toISOString(),
                tone: "warning",
                meta: {
                    sequence: entry.sequence,
                    previousDeadlineAt: prev?.deadlineDate.toISOString() ?? null,
                    newDeadlineAt: entry.deadlineDate.toISOString(),
                },
            },
        });
    }

    // 4. Riwayat pengumpulan, revisi, dan verifikasi penerima
    let hasVerifiedDoneEvent = false;
    for (const sub of sortedSubmissions) {
        const subKey = sub.id ?? `a${sub.attemptNo}`;
        const attachmentsCount = typeof sub.attachmentsCount === "number" && sub.attachmentsCount > 0
            ? sub.attachmentsCount
            : 0;

        weighted.push({
            orderWeight: 40 + sub.attemptNo * 2,
            event: {
                id: `${input.taskId}-sub-${subKey}`,
                kind: "SUBMITTED",
                title:
                    sub.attemptNo > 1
                        ? `Mengumpulkan ulang hasil (revisi ke-${sub.attemptNo - 1})`
                        : "Hasil kerja dikumpulkan",
                detail: sub.note?.trim() || null,
                actorLabel: assigneeLabel,
                timestamp: sub.createdAt.toISOString(),
                tone: "info",
                meta: {
                    attemptNo: sub.attemptNo,
                    ...(attachmentsCount > 0 ? { attachmentsCount } : {}),
                },
            },
        });

        if (sub.verdict === "DIREVISI") {
            const revTime = sub.verifiedAt ?? sub.createdAt;
            weighted.push({
                orderWeight: 41 + sub.attemptNo * 2,
                event: {
                    id: `${input.taskId}-rev-${subKey}`,
                    kind: "REVISION_REQUESTED",
                    title: `Diminta revisi (percobaan ke-${sub.attemptNo})`,
                    detail: sub.verifyNote?.trim() || null,
                    actorLabel: resolveActorLabel(sub.verifiedBy, input.assignerEmployeeId, input.assignerName),
                    timestamp: revTime.toISOString(),
                    tone: "danger",
                    meta: {
                        attemptNo: sub.attemptNo,
                        resubmitDueAt: sub.resubmitDueAt ? sub.resubmitDueAt.toISOString() : null,
                    },
                },
            });
        } else if (sub.verdict === "DITERIMA") {
            hasVerifiedDoneEvent = true;
            const doneTime = sub.verifiedAt ?? input.assignee.completedAt ?? sub.createdAt;
            weighted.push({
                orderWeight: 41 + sub.attemptNo * 2,
                event: {
                    id: `${input.taskId}-done-${subKey}`,
                    kind: "VERIFIED_DONE",
                    title: "Hasil kerja diverifikasi selesai",
                    detail: sub.verifyNote?.trim() || null,
                    actorLabel: resolveActorLabel(sub.verifiedBy, input.assignerEmployeeId, input.assignerName),
                    timestamp: doneTime.toISOString(),
                    tone: "success",
                    meta: {
                        attemptNo: sub.attemptNo,
                    },
                },
            });
        }
    }

    // Fallback data lama: status assignee SELESAI tanpa submission berverdict DITERIMA
    if (input.assignee.status === "SELESAI" && !hasVerifiedDoneEvent) {
        const doneTime = input.assignee.completedAt ?? input.now;
        weighted.push({
            orderWeight: 99,
            event: {
                id: `${input.taskId}-completed`,
                kind: "VERIFIED_DONE",
                title: "Tugas ditandai selesai",
                detail: null,
                actorLabel: assignerLabel,
                timestamp: doneTime.toISOString(),
                tone: "success",
            },
        });
    }

    weighted.sort((a, b) => {
        const diff = new Date(a.event.timestamp).getTime() - new Date(b.event.timestamp).getTime();
        if (diff !== 0) return diff;
        return a.orderWeight - b.orderWeight;
    });

    const timeline = weighted.map((item) => item.event);
    const lastActivityAt = timeline[timeline.length - 1]?.timestamp ?? createdTimestamp.toISOString();
    const progressSteps = deriveMonitorTaskSteps(input.sourceType, workflowStage);

    let currentProgressHeadline: string;
    switch (workflowStage) {
        case "AWAITING_ACCEPTANCE":
            currentProgressHeadline =
                input.assessment.status === "Overdue"
                    ? "Belum disetujui penerima · Melewati tenggat"
                    : "Menunggu persetujuan penerima sebelum dikerjakan";
            break;
        case "IN_PROGRESS":
            currentProgressHeadline =
                input.assessment.status === "Overdue"
                    ? "Belum dikumpulkan · Melewati tenggat"
                    : "Sedang dikerjakan oleh penerima";
            break;
        case "NEEDS_REVISION":
            if (latestSub?.resubmitDueAt) {
                currentProgressHeadline =
                    input.assessment.status === "Overdue"
                        ? `Revisi ke-${revisionCount} melewati tenggat (${formatWibCompact(latestSub.resubmitDueAt)})`
                        : `Perlu revisi ke-${revisionCount} · Tenggat ${formatWibCompact(latestSub.resubmitDueAt)}`;
            } else {
                currentProgressHeadline = `Menunggu perbaikan revisi ke-${revisionCount}`;
            }
            break;
        case "AWAITING_VERIFICATION":
            currentProgressHeadline = `Sudah dikumpulkan · Menunggu verifikasi ${assignerLabel}`;
            break;
        case "COMPLETED":
            if (input.assessment.status === "Overdue") {
                currentProgressHeadline =
                    input.assessment.selisihHari !== null && input.assessment.selisihHari < 0
                        ? `Selesai diverifikasi (terlambat H+${-input.assessment.selisihHari})`
                        : "Selesai diverifikasi (sempat melewati tenggat)";
            } else if (input.assessment.selisihHari !== null && input.assessment.selisihHari > 0) {
                currentProgressHeadline = `Selesai tepat waktu (H-${input.assessment.selisihHari} sebelum tenggat)`;
            } else if (input.assessment.selisihHari === 0) {
                currentProgressHeadline = "Selesai tepat waktu (Hari H tenggat)";
            } else {
                currentProgressHeadline = "Selesai diverifikasi tepat waktu";
            }
            break;
    }

    return {
        workflowStage,
        progressSteps,
        currentProgressHeadline,
        lastActivityAt,
        extensionsCount,
        revisionCount,
        submissionCount,
        activeDeadlineAt: activeDeadline.toISOString(),
        initialDeadlineAt: initialDeadline.toISOString(),
        resubmitDueAt:
            workflowStage === "NEEDS_REVISION" && latestSub?.resubmitDueAt
                ? latestSub.resubmitDueAt.toISOString()
                : null,
        timeline,
    };
}
