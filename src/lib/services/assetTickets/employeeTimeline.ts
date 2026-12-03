import type { SessionPayload } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { formatWIBDateTime, toWIBDateString } from "@/lib/timezone";
import { stripGelar } from "@/lib/utils/formatters";
import { isAssigneeOverdue } from "@/lib/services/meetingTaskService";
import { ASSET_TICKET_TASK_SOURCE } from "./types";

export type EmployeeTicketStepState = "done" | "active" | "todo" | "failed";

export interface EmployeeTicketProgressStep {
    key: string;
    label: string;
    state: EmployeeTicketStepState;
}

export type EmployeeTicketTimelineKind =
    | "CREATED"
    | "IN_PROGRESS"
    | "DELEGATED"
    | "DEADLINE_EXTENDED"
    | "TAKEOVER"
    | "TASK_COMPLETED"
    | "APPROVED"
    | "RESOLVED"
    | "REJECTED";

export interface EmployeeTicketTimelineEvent {
    id: string;
    kind: EmployeeTicketTimelineKind;
    tone: "neutral" | "info" | "warning" | "success" | "danger";
    title: string;
    detail: string | null;
    actorLabel: string | null;
    timestamp: string;
    meta?: {
        assigneeName?: string | null;
        deadlineLabel?: string | null;
        attachmentsCount?: number;
    };
}

export interface EmployeeAssetItemDto {
    id: string;
    assetCode: string;
    name: string;
    serialNumber: string | null;
    imei: string | null;
    manufacturer: string | null;
    modelName: string | null;
    kondisi: string;
    status: string;
    assignedAt: string | null;
    warrantyExpiry: string | null;
    keterangan: string | null;
    categoryRel: { name: string; prefix: string };
}

export interface EmployeeSimCardItemDto {
    id: string;
    phoneNumber: string;
    provider: string;
    expiredDate: string | null;
    assignedAt: string | null;
    notes: string | null;
}

export interface EmployeeTicketWithTimelineDto {
    id: string;
    ticketCode: string;
    type: "NEW_REQUEST" | "DAMAGE_REPORT" | "GA_TASK";
    assetId: string | null;
    asset: {
        id: string;
        name: string;
        assetCode: string;
        kondisi: string;
    } | null;
    simCard: {
        id: string;
        phoneNumber: string;
        provider: string;
    } | null;
    title: string;
    description: string;
    status: "PENDING" | "IN_PROGRESS" | "APPROVED" | "REJECTED" | "RESOLVED";
    gaResponse: string | null;
    delegatedTo: {
        name: string;
        department: string | null;
        position: string | null;
    } | null;
    delegatedAt: string | null;
    delegationNote: string | null;
    resolvedAt: string | null;
    resolvedByName: string | null;
    activeTaskSummary: {
        assigneeName: string | null;
        assigneeStatus: string | null;
        deadlineDate: string | null;
        deadlineAt: string | null;
        extensionsCount: number;
        isOverdue: boolean;
        completedAt: string | null;
        completionNote: string | null;
        attachmentsCount: number;
    } | null;
    createdAt: string;
    updatedAt: string;
    progressSteps: EmployeeTicketProgressStep[];
    currentProgressHeadline: string;
    timeline: EmployeeTicketTimelineEvent[];
}

export interface EmployeeAssetsResponseDto {
    assets: EmployeeAssetItemDto[];
    simCards: EmployeeSimCardItemDto[];
    tickets: EmployeeTicketWithTimelineDto[];
}

interface RawAuditLogEntry {
    id: string;
    action: string;
    entityId: string | null;
    details: string | null;
    actorName: string | null;
    createdAt: Date;
}

interface RawLinkedTask {
    id: string;
    sourceId: string | null;
    isCancelled: boolean;
    cancelReason: string | null;
    createdAt: Date;
    assignees: Array<{
        employeeId: string;
        status: string;
        completedAt: Date | null;
        employee: { name: string } | null;
    }>;
    deadlineHistory: Array<{
        sequence: number;
        deadlineDate: Date;
    }>;
    revisions: Array<{
        id: string;
        revisionNumber: number;
        changeReason: string;
        changedBy: string;
        createdAt: Date;
    }>;
    submissions: Array<{
        id: string;
        employeeId: string;
        note: string | null;
        attemptNo: number;
        verdict: string;
        createdAt: Date;
        attachments: Array<{ id: string }>;
    }>;
}

interface RawEmployeeTicket {
    id: string;
    ticketCode: string;
    type: "NEW_REQUEST" | "DAMAGE_REPORT" | "GA_TASK";
    assetId: string | null;
    title: string;
    description: string;
    status: "PENDING" | "IN_PROGRESS" | "APPROVED" | "REJECTED" | "RESOLVED";
    gaResponse: string | null;
    delegatedToEmployeeId: string | null;
    delegatedAt: Date | null;
    delegationNote: string | null;
    activeTaskId: string | null;
    resolvedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
    employee: { name: string } | null;
    asset: { id: string; name: string; assetCode: string; kondisi: string } | null;
    simCard: { id: string; phoneNumber: string; provider: string } | null;
    delegatedTo: {
        name: string;
        departmentRel: { name: string } | null;
        positionRel: { name: string } | null;
    } | null;
    resolvedBy: { username: string; displayName: string } | null;
}

function formatWibDateOnlyLabel(dateStr: string): string {
    const clean = dateStr.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return clean;
    try {
        return formatWIBDateTime(new Date(`${clean}T00:00:00+07:00`), {
            day: "numeric",
            month: "short",
            year: "numeric",
        });
    } catch {
        return clean;
    }
}

function formatWibDeadlineLabel(date: Date): string {
    try {
        return `${formatWIBDateTime(date, {
            day: "numeric",
            month: "short",
            year: "numeric",
            hour: "2-digit",
            minute: "2-digit",
        })} WIB`;
    } catch {
        return date.toISOString();
    }
}

function normalizeActorLabel(raw: string | null | undefined, fallback = "Admin GA"): string {
    const cleaned = raw?.trim();
    if (!cleaned) return fallback;
    if (/^WIG00[12]$/i.test(cleaned)) return "Admin GA";
    return stripGelar(cleaned) || fallback;
}

function parseJsonObject(raw: string | null): Record<string, unknown> | null {
    if (!raw) return null;
    try {
        const parsed: unknown = JSON.parse(raw);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            return parsed as Record<string, unknown>;
        }
        return null;
    } catch {
        return null;
    }
}

/** Derives canonical progress steps for employee ticket cards & detail sheet. */
export function deriveEmployeeTicketSteps(
    status: "PENDING" | "IN_PROGRESS" | "APPROVED" | "REJECTED" | "RESOLVED",
    hasDelegation: boolean
): EmployeeTicketProgressStep[] {
    if (status === "REJECTED") {
        return [
            { key: "created", label: "Diajukan", state: "done" },
            { key: "review", label: "Ditinjau GA", state: "done" },
            { key: "rejected", label: "Ditolak", state: "failed" },
        ];
    }

    const handleLabel = hasDelegation ? "Ditangani Petugas" : "Proses GA";

    if (status === "PENDING") {
        return [
            { key: "created", label: "Diajukan", state: "done" },
            { key: "review", label: "Menunggu GA", state: "active" },
            { key: "handling", label: handleLabel, state: "todo" },
            { key: "done", label: "Selesai", state: "todo" },
        ];
    }

    if (status === "IN_PROGRESS") {
        return [
            { key: "created", label: "Diajukan", state: "done" },
            { key: "review", label: "Ditinjau GA", state: "done" },
            { key: "handling", label: handleLabel, state: "active" },
            { key: "done", label: "Selesai", state: "todo" },
        ];
    }

    return [
        { key: "created", label: "Diajukan", state: "done" },
        { key: "review", label: "Ditinjau GA", state: "done" },
        { key: "handling", label: handleLabel, state: "done" },
        {
            key: "done",
            label: status === "APPROVED" ? "Disetujui" : "Selesai",
            state: "done",
        },
    ];
}

/** Builds a clean, strictly chronological, human-readable timeline for one employee ticket. */
export function buildEmployeeTicketTimeline(
    ticket: RawEmployeeTicket,
    auditLogs: ReadonlyArray<RawAuditLogEntry>,
    linkedTasks: ReadonlyArray<RawLinkedTask>,
    now: Date = new Date()
): {
    timeline: EmployeeTicketTimelineEvent[];
    activeTaskSummary: EmployeeTicketWithTimelineDto["activeTaskSummary"];
    currentProgressHeadline: string;
} {
    const events: Array<EmployeeTicketTimelineEvent & { sortOrder: number }> = [];
    const requesterName = ticket.employee?.name ? stripGelar(ticket.employee.name) : "Anda";

    // 1. Creation event (always first)
    const createdTitle =
        ticket.type === "DAMAGE_REPORT"
            ? "Laporan kerusakan dikirim"
            : ticket.type === "NEW_REQUEST"
                ? "Permintaan aset baru diajukan"
                : "Tiket penanganan dibuat oleh Admin GA";
    const createdDetail = ticket.asset
        ? `Aset: ${ticket.asset.name} (${ticket.asset.assetCode})`
        : ticket.simCard
            ? `Kartu SIM: ${ticket.simCard.phoneNumber} (${ticket.simCard.provider})`
            : null;

    events.push({
        id: `created-${ticket.id}`,
        kind: "CREATED",
        tone: "info",
        title: createdTitle,
        detail: createdDetail,
        actorLabel: requesterName,
        timestamp: ticket.createdAt.toISOString(),
        sortOrder: 0,
    });

    const sortedAudit = [...auditLogs].sort(
        (a, b) => a.createdAt.getTime() - b.createdAt.getTime()
    );

    let hasDelegatedEvent = false;
    let hasInProgressEvent = false;
    let hasApprovedEvent = false;
    let hasRejectedEvent = false;
    let hasResolvedEvent = false;

    const latestDelegateAudit = [...sortedAudit]
        .reverse()
        .find((l) => l.action === "DELEGATE_ASSET_TICKET" || l.action === "CREATE_AND_DELEGATE_GA_TICKET");

    for (const log of sortedAudit) {
        const parsed = parseJsonObject(log.details);
        const actor = normalizeActorLabel(log.actorName, "Admin GA");

        if (log.action === "DELEGATE_ASSET_TICKET" || log.action === "CREATE_AND_DELEGATE_GA_TICKET") {
            hasDelegatedEvent = true;
            const rawAssignee =
                typeof parsed?.assigneeName === "string" ? stripGelar(parsed.assigneeName) : null;
            const prevAssignee =
                typeof parsed?.previousAssigneeEmployeeId === "string" &&
                parsed.previousAssigneeEmployeeId.trim().length > 0;
            const dueDate = typeof parsed?.dueDate === "string" ? parsed.dueDate : null;
            const dueTime = typeof parsed?.dueTime === "string" ? parsed.dueTime : null;
            const deadlineLabel = dueDate
                ? `${formatWibDateOnlyLabel(dueDate)}${dueTime ? `, ${dueTime.replace(":", ".")} WIB` : ""}`
                : null;

            const detailParts: string[] = [];
            if (deadlineLabel) detailParts.push(`Target selesai: ${deadlineLabel}`);
            if (latestDelegateAudit?.id === log.id && ticket.delegationNote?.trim()) {
                detailParts.push(`Instruksi GA: ${ticket.delegationNote.trim()}`);
            }

            events.push({
                id: `audit-${log.id}`,
                kind: "DELEGATED",
                tone: "info",
                title: rawAssignee
                    ? prevAssignee
                        ? `Penanganan dialihkan ke ${rawAssignee}`
                        : `Ditugaskan ke ${rawAssignee}`
                    : "Didelegasikan ke petugas penanganan",
                detail: detailParts.length > 0 ? detailParts.join(" · ") : null,
                actorLabel: actor,
                timestamp: log.createdAt.toISOString(),
                meta: { assigneeName: rawAssignee, deadlineLabel },
                sortOrder: 10,
            });
            continue;
        }

        if (log.action === "UPDATE_TICKET_IN_PROGRESS") {
            hasInProgressEvent = true;
            const takeOver = Boolean(parsed?.takeOver);
            const response = typeof parsed?.response === "string" ? parsed.response.trim() : "";
            events.push({
                id: `audit-${log.id}`,
                kind: takeOver ? "TAKEOVER" : "IN_PROGRESS",
                tone: takeOver ? "warning" : "info",
                title: takeOver
                    ? "Penanganan diambil alih langsung oleh Admin GA"
                    : "Tiket mulai diproses oleh Admin GA",
                detail: response || null,
                actorLabel: actor,
                timestamp: log.createdAt.toISOString(),
                sortOrder: 20,
            });
            continue;
        }

        if (log.action === "UPDATE_TICKET_APPROVED") {
            hasApprovedEvent = true;
            const response = typeof parsed?.response === "string" ? parsed.response.trim() : "";
            events.push({
                id: `audit-${log.id}`,
                kind: "APPROVED",
                tone: "success",
                title: "Permintaan disetujui oleh Admin GA",
                detail: response || null,
                actorLabel: actor,
                timestamp: log.createdAt.toISOString(),
                sortOrder: 40,
            });
            continue;
        }

        if (log.action === "UPDATE_TICKET_RESOLVED") {
            hasResolvedEvent = true;
            const response = typeof parsed?.response === "string" ? parsed.response.trim() : "";
            events.push({
                id: `audit-${log.id}`,
                kind: "RESOLVED",
                tone: "success",
                title: "Tiket diselesaikan oleh Admin GA",
                detail: response || null,
                actorLabel: actor,
                timestamp: log.createdAt.toISOString(),
                sortOrder: 50,
            });
            continue;
        }

        if (log.action === "UPDATE_TICKET_REJECTED") {
            hasRejectedEvent = true;
            const response = typeof parsed?.response === "string" ? parsed.response.trim() : "";
            events.push({
                id: `audit-${log.id}`,
                kind: "REJECTED",
                tone: "danger",
                title: "Tiket ditolak oleh Admin GA",
                detail: response || null,
                actorLabel: actor,
                timestamp: log.createdAt.toISOString(),
                sortOrder: 50,
            });
        }
    }

    // 2. Linked task events: deadline extensions & completion submissions
    let hasTaskCompletedEvent = false;
    for (const task of linkedTasks) {
        const assigneeName = task.assignees[0]?.employee?.name
            ? stripGelar(task.assignees[0].employee.name)
            : "Petugas Penanganan";

        for (const rev of task.revisions) {
            const match = /^Deadline diperpanjang ke (\d{4}-\d{2}-\d{2}):\s*(.*)$/i.exec(
                rev.changeReason.trim()
            );
            if (!match) continue;
            const nextDateLabel = formatWibDateOnlyLabel(match[1]);
            const reason = match[2]?.trim();
            events.push({
                id: `rev-${rev.id}`,
                kind: "DEADLINE_EXTENDED",
                tone: "warning",
                title: `Target selesai diperpanjang ke ${nextDateLabel}`,
                detail: reason ? `Alasan: ${reason}` : null,
                actorLabel: normalizeActorLabel(rev.changedBy, "Admin GA"),
                timestamp: rev.createdAt.toISOString(),
                meta: { deadlineLabel: nextDateLabel },
                sortOrder: 25,
            });
        }

        for (const sub of task.submissions) {
            hasTaskCompletedEvent = true;
            const attachmentsCount = sub.attachments.length;
            events.push({
                id: `sub-${sub.id}`,
                kind: "TASK_COMPLETED",
                tone: "success",
                title: `Penanganan diselesaikan oleh ${assigneeName}`,
                detail: sub.note?.trim() || "Penanganan selesai dilaporkan oleh petugas.",
                actorLabel: assigneeName,
                timestamp: sub.createdAt.toISOString(),
                meta: {
                    assigneeName,
                    attachmentsCount,
                },
                sortOrder: 45,
            });
        }
    }

    // 3. Fallback synthesis when legacy tickets lack audit log rows
    if (ticket.delegatedAt && !hasDelegatedEvent) {
        const delegateName = ticket.delegatedTo?.name ? stripGelar(ticket.delegatedTo.name) : null;
        events.push({
            id: `fallback-delegated-${ticket.id}`,
            kind: "DELEGATED",
            tone: "info",
            title: delegateName
                ? `Ditugaskan ke ${delegateName}`
                : "Didelegasikan ke petugas penanganan",
            detail: ticket.delegationNote?.trim() ? `Instruksi GA: ${ticket.delegationNote.trim()}` : null,
            actorLabel: "Admin GA",
            timestamp: ticket.delegatedAt.toISOString(),
            meta: { assigneeName: delegateName },
            sortOrder: 10,
        });
    }

    if (ticket.status === "IN_PROGRESS" && !hasInProgressEvent && !hasDelegatedEvent && !ticket.delegatedAt) {
        events.push({
            id: `fallback-inprogress-${ticket.id}`,
            kind: "IN_PROGRESS",
            tone: "info",
            title: "Tiket sedang diproses oleh Admin GA",
            detail: ticket.gaResponse?.trim() || null,
            actorLabel: "Admin GA",
            timestamp: ticket.updatedAt.toISOString(),
            sortOrder: 20,
        });
    }

    if (ticket.status === "APPROVED" && !hasApprovedEvent) {
        events.push({
            id: `fallback-approved-${ticket.id}`,
            kind: "APPROVED",
            tone: "success",
            title: "Permintaan disetujui oleh Admin GA",
            detail: ticket.gaResponse?.trim() || null,
            actorLabel: normalizeActorLabel(ticket.resolvedBy?.displayName, "Admin GA"),
            timestamp: (ticket.resolvedAt ?? ticket.updatedAt).toISOString(),
            sortOrder: 40,
        });
    }

    if (ticket.status === "REJECTED" && !hasRejectedEvent) {
        events.push({
            id: `fallback-rejected-${ticket.id}`,
            kind: "REJECTED",
            tone: "danger",
            title: "Tiket ditolak oleh Admin GA",
            detail: ticket.gaResponse?.trim() || null,
            actorLabel: normalizeActorLabel(ticket.resolvedBy?.displayName, "Admin GA"),
            timestamp: (ticket.resolvedAt ?? ticket.updatedAt).toISOString(),
            sortOrder: 50,
        });
    }

    if (ticket.status === "RESOLVED" && !hasResolvedEvent && !hasTaskCompletedEvent) {
        events.push({
            id: `fallback-resolved-${ticket.id}`,
            kind: "RESOLVED",
            tone: "success",
            title: "Tiket telah diselesaikan",
            detail: ticket.gaResponse?.trim() || null,
            actorLabel: normalizeActorLabel(ticket.resolvedBy?.displayName, "Admin GA"),
            timestamp: (ticket.resolvedAt ?? ticket.updatedAt).toISOString(),
            sortOrder: 50,
        });
    }

    // Sort chronologically (tie-break by logical stage sortOrder)
    events.sort((a, b) => {
        const diff = new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime();
        if (diff !== 0) return diff;
        return a.sortOrder - b.sortOrder;
    });

    const timeline: EmployeeTicketTimelineEvent[] = events.map((ev) => ({
        id: ev.id,
        kind: ev.kind,
        tone: ev.tone,
        title: ev.title,
        detail: ev.detail,
        actorLabel: ev.actorLabel,
        timestamp: ev.timestamp,
        ...(ev.meta ? { meta: ev.meta } : {}),
    }));

    // Build active task summary
    const activeTask =
        (ticket.activeTaskId
            ? linkedTasks.find((t) => t.id === ticket.activeTaskId)
            : null) ??
        linkedTasks.find((t) => !t.isCancelled) ??
        null;

    let activeTaskSummary: EmployeeTicketWithTimelineDto["activeTaskSummary"] = null;
    if (activeTask) {
        const primaryAssignee = activeTask.assignees[0] ?? null;
        const latestDeadline =
            activeTask.deadlineHistory[activeTask.deadlineHistory.length - 1] ?? null;
        const latestSubmission =
            activeTask.submissions[activeTask.submissions.length - 1] ?? null;
        const assigneeStatus = primaryAssignee?.status ?? null;
        const overdue =
            !activeTask.isCancelled &&
            Boolean(latestDeadline) &&
            Boolean(assigneeStatus) &&
            isAssigneeOverdue(latestDeadline!.deadlineDate, assigneeStatus!, now);

        activeTaskSummary = {
            assigneeName: primaryAssignee?.employee?.name
                ? stripGelar(primaryAssignee.employee.name)
                : null,
            assigneeStatus,
            deadlineDate: latestDeadline ? toWIBDateString(latestDeadline.deadlineDate) : null,
            deadlineAt: latestDeadline ? latestDeadline.deadlineDate.toISOString() : null,
            extensionsCount: Math.max(0, activeTask.deadlineHistory.length - 1),
            isOverdue: overdue,
            completedAt: primaryAssignee?.completedAt
                ? primaryAssignee.completedAt.toISOString()
                : null,
            completionNote: latestSubmission?.note?.trim() || null,
            attachmentsCount: latestSubmission?.attachments.length ?? 0,
        };
    }

    // Build concise human-readable current progress headline
    let currentProgressHeadline = "";
    if (ticket.status === "PENDING") {
        currentProgressHeadline = "Menunggu tinjauan Admin GA.";
    } else if (ticket.status === "IN_PROGRESS") {
        const handlerName =
            activeTaskSummary?.assigneeName ??
            (ticket.delegatedTo?.name ? stripGelar(ticket.delegatedTo.name) : null);
        if (handlerName) {
            const deadlineStr = activeTaskSummary?.deadlineAt
                ? ` · Target selesai ${formatWibDeadlineLabel(new Date(activeTaskSummary.deadlineAt))}`
                : "";
            currentProgressHeadline = `Sedang ditangani oleh ${handlerName}${deadlineStr}.`;
        } else {
            currentProgressHeadline = "Sedang diproses langsung oleh Admin GA.";
        }
    } else if (ticket.status === "APPROVED") {
        currentProgressHeadline = "Permintaan telah disetujui oleh Admin GA.";
    } else if (ticket.status === "RESOLVED") {
        const resolver =
            activeTaskSummary?.completedAt && activeTaskSummary.assigneeName
                ? activeTaskSummary.assigneeName
                : normalizeActorLabel(ticket.resolvedBy?.displayName, "Admin GA");
        currentProgressHeadline = `Penanganan telah selesai oleh ${resolver}.`;
    } else {
        currentProgressHeadline = "Pengajuan tiket tidak dapat disetujui oleh Admin GA.";
    }

    return { timeline, activeTaskSummary, currentProgressHeadline };
}

/**
 * Mengambil seluruh inventaris aset, kartu SIM, dan tiket milik karyawan beserta
 * timeline progres kronologis yang detail (read-only).
 */
export async function listEmployeeAssetsWithTimelines(
    session: SessionPayload,
    now: Date = new Date()
): Promise<EmployeeAssetsResponseDto> {
    if (!session.employeeId) {
        return { assets: [], simCards: [], tickets: [] };
    }

    const [assetsRaw, simCardsRaw, ticketsRaw] = await Promise.all([
        prisma.asset.findMany({
            where: {
                assignedToId: session.employeeId,
                status: { not: "COMPANY_OWNED" },
                holderType: { not: "COMPANY_OWNED" },
            },
            orderBy: [{ assignedAt: "desc" }, { name: "asc" }],
            select: {
                id: true,
                assetCode: true,
                name: true,
                serialNumber: true,
                imei: true,
                manufacturer: true,
                modelName: true,
                kondisi: true,
                status: true,
                assignedAt: true,
                warrantyExpiry: true,
                keterangan: true,
                categoryRel: { select: { name: true, prefix: true } },
            },
        }),
        prisma.simCard.findMany({
            where: { assignedToId: session.employeeId },
            orderBy: [{ assignedAt: "desc" }, { phoneNumber: "asc" }],
            select: {
                id: true,
                phoneNumber: true,
                provider: true,
                expiredDate: true,
                assignedAt: true,
                notes: true,
            },
        }),
        prisma.assetTicket.findMany({
            where: { employeeId: session.employeeId },
            orderBy: { createdAt: "desc" },
            select: {
                id: true,
                ticketCode: true,
                type: true,
                assetId: true,
                title: true,
                description: true,
                status: true,
                gaResponse: true,
                delegatedToEmployeeId: true,
                delegatedAt: true,
                delegationNote: true,
                activeTaskId: true,
                resolvedAt: true,
                createdAt: true,
                updatedAt: true,
                employee: { select: { name: true } },
                asset: { select: { id: true, name: true, assetCode: true, kondisi: true } },
                simCard: { select: { id: true, phoneNumber: true, provider: true } },
                delegatedTo: {
                    select: {
                        name: true,
                        departmentRel: { select: { name: true } },
                        positionRel: { select: { name: true } },
                    },
                },
                resolvedBy: { select: { username: true, displayName: true } },
            },
        }),
    ]);

    const ticketIds = ticketsRaw.map((t) => t.id);
    const ticketCodes = ticketsRaw.map((t) => t.ticketCode);

    const [auditLogs, linkedTasks] =
        ticketIds.length > 0
            ? await Promise.all([
                  prisma.auditLog.findMany({
                      where: {
                          entity: "ASSET_TICKET",
                          entityId: { in: ticketCodes },
                      },
                      orderBy: { createdAt: "asc" },
                      select: {
                          id: true,
                          action: true,
                          entityId: true,
                          details: true,
                          actorName: true,
                          createdAt: true,
                      },
                  }),
                  prisma.meetingTask.findMany({
                      where: {
                          sourceType: ASSET_TICKET_TASK_SOURCE,
                          sourceId: { in: ticketIds },
                      },
                      orderBy: { createdAt: "asc" },
                      select: {
                          id: true,
                          sourceId: true,
                          isCancelled: true,
                          cancelReason: true,
                          createdAt: true,
                          assignees: {
                              orderBy: { createdAt: "asc" },
                              select: {
                                  employeeId: true,
                                  status: true,
                                  completedAt: true,
                                  employee: { select: { name: true } },
                              },
                          },
                          deadlineHistory: {
                              orderBy: { sequence: "asc" },
                              select: { sequence: true, deadlineDate: true },
                          },
                          revisions: {
                              orderBy: { createdAt: "asc" },
                              select: {
                                  id: true,
                                  revisionNumber: true,
                                  changeReason: true,
                                  changedBy: true,
                                  createdAt: true,
                              },
                          },
                          submissions: {
                              orderBy: { attemptNo: "asc" },
                              select: {
                                  id: true,
                                  employeeId: true,
                                  note: true,
                                  attemptNo: true,
                                  verdict: true,
                                  createdAt: true,
                                  attachments: { select: { id: true } },
                              },
                          },
                      },
                  }),
              ])
            : [[], []];

    const auditByCode = new Map<string, RawAuditLogEntry[]>();
    for (const log of auditLogs) {
        if (!log.entityId) continue;
        const list = auditByCode.get(log.entityId) ?? [];
        list.push(log);
        auditByCode.set(log.entityId, list);
    }

    const tasksByTicketId = new Map<string, RawLinkedTask[]>();
    for (const task of linkedTasks) {
        if (!task.sourceId) continue;
        const list = tasksByTicketId.get(task.sourceId) ?? [];
        list.push(task);
        tasksByTicketId.set(task.sourceId, list);
    }

    const assets: EmployeeAssetItemDto[] = assetsRaw.map((a) => ({
        id: a.id,
        assetCode: a.assetCode,
        name: a.name,
        serialNumber: a.serialNumber,
        imei: a.imei,
        manufacturer: a.manufacturer,
        modelName: a.modelName,
        kondisi: a.kondisi,
        status: a.status,
        assignedAt: a.assignedAt ? a.assignedAt.toISOString() : null,
        warrantyExpiry: a.warrantyExpiry ? a.warrantyExpiry.toISOString() : null,
        keterangan: a.keterangan,
        categoryRel: a.categoryRel,
    }));

    const simCards: EmployeeSimCardItemDto[] = simCardsRaw.map((s) => ({
        id: s.id,
        phoneNumber: s.phoneNumber,
        provider: s.provider,
        expiredDate: s.expiredDate ? s.expiredDate.toISOString() : null,
        assignedAt: s.assignedAt ? s.assignedAt.toISOString() : null,
        notes: s.notes,
    }));

    const tickets: EmployeeTicketWithTimelineDto[] = ticketsRaw.map((t) => {
        const ticketAudits = auditByCode.get(t.ticketCode) ?? [];
        const ticketTasks = tasksByTicketId.get(t.id) ?? [];
        const { timeline, activeTaskSummary, currentProgressHeadline } =
            buildEmployeeTicketTimeline(t, ticketAudits, ticketTasks, now);
        const hasDelegation = Boolean(t.delegatedToEmployeeId || t.delegatedAt || ticketTasks.length > 0);

        return {
            id: t.id,
            ticketCode: t.ticketCode,
            type: t.type,
            assetId: t.assetId,
            asset: t.asset,
            simCard: t.simCard,
            title: t.title,
            description: t.description,
            status: t.status,
            gaResponse: t.gaResponse,
            delegatedTo: t.delegatedTo
                ? {
                      name: stripGelar(t.delegatedTo.name),
                      department: t.delegatedTo.departmentRel?.name ?? null,
                      position: t.delegatedTo.positionRel?.name ?? null,
                  }
                : null,
            delegatedAt: t.delegatedAt ? t.delegatedAt.toISOString() : null,
            delegationNote: t.delegationNote,
            resolvedAt: t.resolvedAt ? t.resolvedAt.toISOString() : null,
            resolvedByName: t.resolvedBy
                ? normalizeActorLabel(t.resolvedBy.displayName, "Admin GA")
                : null,
            activeTaskSummary,
            createdAt: t.createdAt.toISOString(),
            updatedAt: t.updatedAt.toISOString(),
            progressSteps: deriveEmployeeTicketSteps(t.status, hasDelegation),
            currentProgressHeadline,
            timeline,
        };
    });

    return { assets, simCards, tickets };
}
