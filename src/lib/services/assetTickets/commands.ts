import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { SessionPayload } from "@/lib/auth";
import logger from "@/lib/logger";
import { isValidCalendarDate, toWIBDateString } from "@/lib/timezone";
import { isCompanyOwnedAsset, isGaOperator } from "@/lib/services/assets/access";
import { actorFromSession, logAction } from "@/lib/services/auditService";
import {
    ASSIGNEE_OPEN_STATUSES,
    MeetingTaskError,
    extendTaskDeadline,
    meetingTaskDueDateTimeToDate,
    submitTaskWork,
    type TaskWorkFile,
} from "@/lib/services/meetingTaskService";
import {
    ASSET_TICKET_TASK_SOURCE,
    AssetTicketError,
    type GaTicketDto,
} from "./types";
import type {
    EmployeeCreateTicketInput,
    GaCreateInternalTicketInput,
    GaDelegateTicketInput,
    GaExtendTicketDeadlineInput,
    GaUpdateTicketInput,
} from "./schemas";
import { listTicketsForGa } from "./queries";

type TxClient = Prisma.TransactionClient;

const MAX_CODE_RETRIES = 5;

function isPrismaUniqueError(err: unknown): boolean {
    return typeof err === "object" && err !== null && "code" in err && (err as { code?: string }).code === "P2002";
}

function buildTaskTitle(ticketCode: string, title: string): string {
    return `[${ticketCode}] ${title}`.slice(0, 200);
}

function buildTaskDetail(description: string, delegationNote?: string | null): string {
    const parts = [description.trim()];
    if (delegationNote && delegationNote.trim()) {
        parts.push(`Instruksi Admin GA:\n${delegationNote.trim()}`);
    }
    return parts.join("\n\n").slice(0, 5000);
}

async function generateNextTicketCodeTx(tx: TxClient, now: Date): Promise<string> {
    const ymd = toWIBDateString(now).replace(/-/g, "");
    const prefix = `TKT-${ymd}-`;
    const existing = await tx.assetTicket.findMany({
        where: { ticketCode: { startsWith: prefix } },
        select: { ticketCode: true },
    });
    let maxSeq = 0;
    for (const row of existing) {
        const suffix = row.ticketCode.slice(prefix.length);
        if (/^\d+$/.test(suffix)) {
            const parsed = Number.parseInt(suffix, 10);
            if (parsed > maxSeq) maxSeq = parsed;
        }
    }
    return `${prefix}${String(maxSeq + 1).padStart(3, "0")}`;
}

async function cancelOpenTaskTx(
    tx: TxClient,
    taskId: string,
    reason: string,
    actorUsername: string
): Promise<string | null> {
    const task = await tx.meetingTask.findUnique({
        where: { id: taskId },
        select: {
            id: true,
            isCancelled: true,
            assignees: {
                where: { status: { in: ASSIGNEE_OPEN_STATUSES } },
                select: { employeeId: true },
            },
        },
    });
    if (!task || task.isCancelled || task.assignees.length === 0) return null;

    const prevAssigneeId = task.assignees[0]?.employeeId ?? null;
    await tx.meetingTask.update({
        where: { id: taskId },
        data: {
            isCancelled: true,
            cancelReason: reason,
            cancelledAt: new Date(),
        },
    });
    await tx.meetingTaskAssignee.updateMany({
        where: { taskId, status: { in: ASSIGNEE_OPEN_STATUSES } },
        data: { status: "DIBATALKAN" },
    });
    const revCount = await tx.meetingTaskRevision.count({ where: { taskId } });
    await tx.meetingTaskRevision.create({
        data: {
            taskId,
            revisionNumber: revCount + 1,
            changeReason: `Task dibatalkan: ${reason}`,
            changedBy: actorUsername,
            previousData: {},
        },
    });
    return prevAssigneeId;
}

async function assertActiveEmployeeOrThrow(employeeId: string): Promise<{ employeeId: string; name: string }> {
    const emp = await prisma.employee.findUnique({
        where: { employeeId },
        select: { employeeId: true, name: true, isActive: true },
    });
    if (!emp || !emp.isActive) {
        throw new AssetTicketError("Karyawan penerima delegasi harus karyawan internal yang aktif.", 422);
    }
    return { employeeId: emp.employeeId, name: emp.name };
}

function validateDeadlineOrThrow(dueDate: string, dueTime: string): Date {
    if (!isValidCalendarDate(dueDate)) {
        throw new AssetTicketError("Tanggal tenggat tidak valid. Gunakan format YYYY-MM-DD.", 400);
    }
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(dueTime)) {
        throw new AssetTicketError("Jam tenggat wajib berformat HH:mm WIB.", 400);
    }
    return meetingTaskDueDateTimeToDate(dueDate, dueTime);
}

/**
 * Karyawan mengajukan tiket permintaan aset baru atau laporan kerusakan dari `/employee/assets`.
 */
export async function createEmployeeTicket(
    session: SessionPayload,
    input: EmployeeCreateTicketInput
): Promise<{
    id: string;
    ticketCode: string;
    title: string;
    type: string;
    status: string;
    requesterName: string;
}> {
    if (!session.employeeId) {
        throw new AssetTicketError("Hanya karyawan internal yang dapat mengajukan tiket aset.", 403);
    }

    const employee = await prisma.employee.findUnique({
        where: { employeeId: session.employeeId },
        select: { employeeId: true, name: true, isActive: true },
    });
    if (!employee || !employee.isActive) {
        throw new AssetTicketError("Akun karyawan tidak aktif.", 403);
    }

    let resolvedAssetId: string | null = null;
    if (input.type === "DAMAGE_REPORT" && input.assetId) {
        const asset = await prisma.asset.findUnique({
            where: { id: input.assetId },
            select: { id: true, assignedToId: true, status: true, holderType: true },
        });
        if (!asset || isCompanyOwnedAsset(asset)) {
            throw new AssetTicketError("Aset yang dilaporkan tidak ditemukan.", 404);
        }
        if (asset.assignedToId !== session.employeeId) {
            throw new AssetTicketError("Anda hanya dapat melaporkan kerusakan aset yang sedang Anda gunakan.", 403);
        }
        resolvedAssetId = asset.id;
    }

    const now = new Date();
    let created: { id: string; ticketCode: string; title: string; type: string; status: string } | null = null;
    for (let attempt = 0; attempt < MAX_CODE_RETRIES; attempt++) {
        try {
            created = await prisma.$transaction(async (tx) => {
                const ticketCode = await generateNextTicketCodeTx(tx, now);
                return tx.assetTicket.create({
                    data: {
                        ticketCode,
                        employeeId: session.employeeId,
                        createdByUserId: session.userId,
                        type: input.type,
                        assetId: resolvedAssetId,
                        title: input.title.trim(),
                        description: input.description.trim(),
                    },
                    select: { id: true, ticketCode: true, title: true, type: true, status: true },
                });
            });
            break;
        } catch (err) {
            if (isPrismaUniqueError(err) && attempt < MAX_CODE_RETRIES - 1) continue;
            throw err;
        }
    }

    if (!created) {
        throw new AssetTicketError("Gagal membuat kode tiket unik. Silakan coba lagi.", 409);
    }

    await logAction(
        `CREATE_TICKET_${input.type}`,
        "ASSET_TICKET",
        actorFromSession(session),
        created.ticketCode,
        { title: created.title, assetId: resolvedAssetId }
    ).catch((e) => logger.error("Gagal mencatat audit log tiket employee", { error: e }));

    return { ...created, requesterName: employee.name };
}

/**
 * WIG002 membuat tiket/tugas internal GA (`GA_TASK`, mis. SIM kedaluwarsa, aset rusak temuan GA)
 * dengan opsi langsung mendelegasikannya ke 1 karyawan aktif dalam satu transaksi atomik.
 */
export async function createInternalGaTicket(
    session: SessionPayload,
    input: GaCreateInternalTicketInput
): Promise<{
    ticket: GaTicketDto;
    delegatedTaskId: string | null;
    delegatedToEmployeeId: string | null;
    dueDateLabel: string | null;
}> {
    if (!isGaOperator(session)) {
        throw new AssetTicketError("Hanya Admin GA yang dapat membuat tiket internal.", 403);
    }

    const willDelegate = Boolean(input.delegateToEmployeeId?.trim());

    let resolvedAssetId: string | null = null;
    if (input.assetId?.trim()) {
        const asset = await prisma.asset.findUnique({
            where: { id: input.assetId.trim() },
            select: { id: true, status: true, holderType: true },
        });
        if (!asset) {
            throw new AssetTicketError("Aset yang dipilih tidak ditemukan.", 404);
        }
        if (willDelegate && isCompanyOwnedAsset(asset)) {
            throw new AssetTicketError("Aset berstatus Milik Perusahaan tidak dapat didelegasikan ke karyawan.", 403);
        }
        resolvedAssetId = asset.id;
    }

    let resolvedSimCardId: string | null = null;
    if (input.simCardId?.trim()) {
        const sim = await prisma.simCard.findUnique({
            where: { id: input.simCardId.trim() },
            select: { id: true },
        });
        if (!sim) {
            throw new AssetTicketError("Kartu SIM yang dipilih tidak ditemukan.", 404);
        }
        resolvedSimCardId = sim.id;
    }

    let delegateEmp: { employeeId: string; name: string } | null = null;
    let dueAt: Date | null = null;
    if (willDelegate) {
        delegateEmp = await assertActiveEmployeeOrThrow(input.delegateToEmployeeId!.trim());
        dueAt = validateDeadlineOrThrow(input.dueDate ?? "", input.dueTime ?? "");
    }

    const now = new Date();
    const delegationNote = input.delegationNote?.trim() || null;

    let createdIds: { ticketId: string; ticketCode: string; taskId: string | null } | null = null;
    for (let attempt = 0; attempt < MAX_CODE_RETRIES; attempt++) {
        try {
            createdIds = await prisma.$transaction(async (tx) => {
                const ticketCode = await generateNextTicketCodeTx(tx, now);
                const ticket = await tx.assetTicket.create({
                    data: {
                        ticketCode,
                        employeeId: null,
                        createdByUserId: session.userId,
                        type: "GA_TASK",
                        assetId: resolvedAssetId,
                        simCardId: resolvedSimCardId,
                        title: input.title.trim(),
                        description: input.description.trim(),
                        status: willDelegate ? "IN_PROGRESS" : "PENDING",
                        delegatedToEmployeeId: delegateEmp?.employeeId ?? null,
                        delegatedAt: willDelegate ? now : null,
                        delegationNote: willDelegate ? delegationNote : null,
                    },
                    select: { id: true, ticketCode: true },
                });

                let taskId: string | null = null;
                if (willDelegate && delegateEmp && dueAt) {
                    const task = await tx.meetingTask.create({
                        data: {
                            appointmentId: null,
                            sourceType: ASSET_TICKET_TASK_SOURCE,
                            sourceId: ticket.id,
                            title: buildTaskTitle(ticket.ticketCode, input.title),
                            detail: buildTaskDetail(input.description, delegationNote),
                            assignerEmployeeId: null,
                            createdByUserId: session.userId,
                            assignees: {
                                create: [{ employeeId: delegateEmp.employeeId, status: "OPEN" }],
                            },
                            deadlineHistory: {
                                create: { sequence: 1, deadlineDate: dueAt, createdBy: session.username },
                            },
                            revisions: {
                                create: {
                                    revisionNumber: 1,
                                    changeReason: `Tiket internal GA didelegasikan kepada ${delegateEmp.name}.`,
                                    changedBy: session.username,
                                    previousData: {},
                                },
                            },
                        },
                        select: { id: true },
                    });
                    taskId = task.id;
                    await tx.assetTicket.update({
                        where: { id: ticket.id },
                        data: { activeTaskId: task.id },
                    });
                }

                return { ticketId: ticket.id, ticketCode: ticket.ticketCode, taskId };
            });
            break;
        } catch (err) {
            if (isPrismaUniqueError(err) && attempt < MAX_CODE_RETRIES - 1) continue;
            throw err;
        }
    }

    if (!createdIds) {
        throw new AssetTicketError("Gagal membuat kode tiket unik. Silakan coba lagi.", 409);
    }

    await logAction(
        willDelegate ? "CREATE_AND_DELEGATE_GA_TICKET" : "CREATE_GA_INTERNAL_TICKET",
        "ASSET_TICKET",
        actorFromSession(session),
        createdIds.ticketCode,
        {
            title: input.title.trim(),
            assetId: resolvedAssetId,
            simCardId: resolvedSimCardId,
            delegatedTo: delegateEmp?.employeeId ?? null,
            taskId: createdIds.taskId,
        }
    ).catch((e) => logger.error("Gagal mencatat audit log tiket internal GA", { error: e }));

    const all = await listTicketsForGa();
    const ticket = all.find((t) => t.id === createdIds!.ticketId);
    if (!ticket) {
        throw new AssetTicketError("Tiket baru tidak ditemukan setelah disimpan.", 500);
    }

    return {
        ticket,
        delegatedTaskId: createdIds.taskId,
        delegatedToEmployeeId: delegateEmp?.employeeId ?? null,
        dueDateLabel: input.dueDate && input.dueTime ? `${input.dueDate} ${input.dueTime} WIB` : null,
    };
}

/**
 * WIG002 mendelegasikan atau memindahkan delegasi (re-delegasi) sebuah tiket ke 1 karyawan aktif.
 */
export async function delegateTicketToEmployee(
    session: SessionPayload,
    ticketId: string,
    input: GaDelegateTicketInput
): Promise<{
    ticket: GaTicketDto;
    taskId: string;
    previousAssigneeEmployeeId: string | null;
    dueDateLabel: string;
}> {
    if (!isGaOperator(session)) {
        throw new AssetTicketError("Hanya Admin GA yang dapat mendelegasikan tiket.", 403);
    }

    const existing = await prisma.assetTicket.findUnique({
        where: { id: ticketId },
        select: {
            id: true,
            ticketCode: true,
            title: true,
            description: true,
            status: true,
            activeTaskId: true,
            asset: { select: { status: true, holderType: true } },
        },
    });
    if (!existing) {
        throw new AssetTicketError("Tiket tidak ditemukan.", 404);
    }
    if (existing.asset && isCompanyOwnedAsset(existing.asset)) {
        throw new AssetTicketError("Tiket yang terhubung ke aset Milik Perusahaan tidak dapat didelegasikan ke karyawan.", 403);
    }

    const targetEmp = await assertActiveEmployeeOrThrow(input.assigneeEmployeeId.trim());
    const dueAt = validateDeadlineOrThrow(input.dueDate, input.dueTime);
    const delegationNote = input.delegationNote?.trim() || null;
    const now = new Date();

    const { newTaskId, previousAssigneeEmployeeId } = await prisma.$transaction(async (tx) => {
        let prevEmpId: string | null = null;
        if (existing.activeTaskId) {
            prevEmpId = await cancelOpenTaskTx(
                tx,
                existing.activeTaskId,
                `Delegasi dipindahkan oleh Admin GA kepada ${targetEmp.name}.`,
                session.username
            );
        }

        const createdTask = await tx.meetingTask.create({
            data: {
                appointmentId: null,
                sourceType: ASSET_TICKET_TASK_SOURCE,
                sourceId: existing.id,
                title: buildTaskTitle(existing.ticketCode, existing.title),
                detail: buildTaskDetail(existing.description, delegationNote),
                assignerEmployeeId: null,
                createdByUserId: session.userId,
                assignees: {
                    create: [{ employeeId: targetEmp.employeeId, status: "OPEN" }],
                },
                deadlineHistory: {
                    create: { sequence: 1, deadlineDate: dueAt, createdBy: session.username },
                },
                revisions: {
                    create: {
                        revisionNumber: 1,
                        changeReason: prevEmpId
                            ? `Tiket didelegasikan ulang kepada ${targetEmp.name}.`
                            : `Tiket didelegasikan kepada ${targetEmp.name}.`,
                        changedBy: session.username,
                        previousData: {},
                    },
                },
            },
            select: { id: true },
        });

        await tx.assetTicket.update({
            where: { id: existing.id },
            data: {
                status: "IN_PROGRESS",
                delegatedToEmployeeId: targetEmp.employeeId,
                delegatedAt: now,
                delegationNote,
                activeTaskId: createdTask.id,
                resolvedAt: null,
                resolvedByUserId: null,
            },
        });

        return {
            newTaskId: createdTask.id,
            previousAssigneeEmployeeId: prevEmpId && prevEmpId !== targetEmp.employeeId ? prevEmpId : null,
        };
    });

    await logAction(
        "DELEGATE_ASSET_TICKET",
        "ASSET_TICKET",
        actorFromSession(session),
        existing.ticketCode,
        {
            assigneeEmployeeId: targetEmp.employeeId,
            assigneeName: targetEmp.name,
            dueDate: input.dueDate,
            dueTime: input.dueTime,
            taskId: newTaskId,
            previousAssigneeEmployeeId,
        }
    ).catch((e) => logger.error("Gagal mencatat audit log delegasi tiket", { error: e }));

    const all = await listTicketsForGa();
    const ticket = all.find((t) => t.id === existing.id);
    if (!ticket) {
        throw new AssetTicketError("Tiket tidak ditemukan setelah delegasi.", 500);
    }

    return {
        ticket,
        taskId: newTaskId,
        previousAssigneeEmployeeId,
        dueDateLabel: `${input.dueDate} ${input.dueTime} WIB`,
    };
}

/**
 * WIG002 menindaklanjuti tiket secara langsung (selesaikan tanpa delegasi, tolak, setujui,
 * ambil alih dari penerima, atau buka ulang tiket selesai).
 */
export async function updateTicketByGa(
    session: SessionPayload,
    input: GaUpdateTicketInput
): Promise<{
    ticket: GaTicketDto;
    cancelledAssigneeEmployeeId: string | null;
    cancelReason: string | null;
}> {
    if (!isGaOperator(session)) {
        throw new AssetTicketError("Hanya Admin GA yang dapat memperbarui status tiket.", 403);
    }

    const existing = await prisma.assetTicket.findUnique({
        where: { id: input.id },
        select: {
            id: true,
            ticketCode: true,
            title: true,
            status: true,
            activeTaskId: true,
            employeeId: true,
        },
    });
    if (!existing) {
        throw new AssetTicketError("Tiket tidak ditemukan.", 404);
    }

    const shouldCancelOpenTask =
        Boolean(input.takeOver) ||
        input.status === "RESOLVED" ||
        input.status === "REJECTED" ||
        input.status === "APPROVED" ||
        input.status === "PENDING";

    const cancelReason =
        input.status === "REJECTED"
            ? "Tiket ditolak oleh Admin GA."
            : input.status === "RESOLVED"
              ? "Tiket diselesaikan langsung oleh Admin GA."
              : input.status === "APPROVED"
                ? "Tiket disetujui langsung oleh Admin GA."
                : "Tiket diambil alih kembali oleh Admin GA.";

    const now = new Date();
    const cancelledAssigneeEmployeeId = await prisma.$transaction(async (tx) => {
        let prevEmpId: string | null = null;
        if (shouldCancelOpenTask && existing.activeTaskId) {
            prevEmpId = await cancelOpenTaskTx(tx, existing.activeTaskId, cancelReason, session.username);
        }

        const isClosing = input.status === "RESOLVED";
        const clearDelegation = Boolean(input.takeOver) || Boolean(prevEmpId) || input.status === "PENDING";

        await tx.assetTicket.update({
            where: { id: existing.id },
            data: {
                status: input.status,
                ...(input.gaResponse !== undefined ? { gaResponse: input.gaResponse || null } : {}),
                ...(clearDelegation
                    ? {
                          activeTaskId: null,
                          ...(input.takeOver || input.status === "PENDING"
                              ? { delegatedToEmployeeId: null, delegatedAt: null, delegationNote: null }
                              : {}),
                      }
                    : {}),
                ...(isClosing
                    ? { resolvedByUserId: session.userId, resolvedAt: now }
                    : input.status === "PENDING" || input.status === "IN_PROGRESS"
                      ? { resolvedByUserId: null, resolvedAt: null }
                      : {}),
            },
        });

        return prevEmpId;
    });

    await logAction(
        `UPDATE_TICKET_${input.status}`,
        "ASSET_TICKET",
        actorFromSession(session),
        existing.ticketCode,
        {
            newStatus: input.status,
            response: input.gaResponse,
            takeOver: Boolean(input.takeOver),
            cancelledAssigneeEmployeeId,
        }
    ).catch((e) => logger.error("Gagal mencatat audit log update tiket", { error: e }));

    const all = await listTicketsForGa();
    const ticket = all.find((t) => t.id === existing.id);
    if (!ticket) {
        throw new AssetTicketError("Tiket tidak ditemukan setelah diperbarui.", 500);
    }

    return {
        ticket,
        cancelledAssigneeEmployeeId,
        cancelReason: cancelledAssigneeEmployeeId ? cancelReason : null,
    };
}

/**
 * WIG002 memperpanjang tenggat waktu task delegasi aktif pada sebuah tiket.
 */
export async function extendTicketTaskDeadline(
    session: SessionPayload,
    ticketId: string,
    input: GaExtendTicketDeadlineInput
): Promise<{
    ticket: GaTicketDto;
    assigneeEmployeeId: string | null;
    nextDueDate: string;
}> {
    if (!isGaOperator(session)) {
        throw new AssetTicketError("Hanya Admin GA yang dapat memperpanjang tenggat tiket.", 403);
    }

    const existing = await prisma.assetTicket.findUnique({
        where: { id: ticketId },
        select: { id: true, ticketCode: true, activeTaskId: true, delegatedToEmployeeId: true },
    });
    if (!existing) {
        throw new AssetTicketError("Tiket tidak ditemukan.", 404);
    }
    if (!existing.activeTaskId) {
        throw new AssetTicketError("Tiket ini belum memiliki tugas delegasi yang aktif.", 409);
    }

    try {
        const updatedTask = await extendTaskDeadline(
            session,
            existing.activeTaskId,
            { proposedDate: input.proposedDate, reason: input.reason },
            { userId: session.userId, username: session.username }
        );
        const all = await listTicketsForGa();
        const ticket = all.find((t) => t.id === existing.id);
        if (!ticket) {
            throw new AssetTicketError("Tiket tidak ditemukan setelah perpanjangan tenggat.", 500);
        }
        return {
            ticket,
            assigneeEmployeeId: existing.delegatedToEmployeeId,
            nextDueDate: updatedTask.activeDeadline?.date ?? input.proposedDate,
        };
    } catch (err) {
        if (err instanceof MeetingTaskError) {
            throw new AssetTicketError(err.message, err.statusCode);
        }
        throw err;
    }
}

/**
 * WIG002 menghapus tiket beserta membatalkan task delegasi aktif di `My Task` secara atomik.
 */
export async function deleteTicketByGa(
    session: SessionPayload,
    ticketId: string
): Promise<{
    ticketCode: string;
    title: string;
    cancelledAssigneeEmployeeId: string | null;
}> {
    if (!isGaOperator(session)) {
        throw new AssetTicketError("Hanya Admin GA yang dapat menghapus tiket.", 403);
    }

    const existing = await prisma.assetTicket.findUnique({
        where: { id: ticketId },
        select: { id: true, ticketCode: true, title: true, activeTaskId: true },
    });
    if (!existing) {
        throw new AssetTicketError("Tiket tidak ditemukan.", 404);
    }

    const cancelledAssigneeEmployeeId = await prisma.$transaction(async (tx) => {
        let prevEmpId: string | null = null;
        const linkedTasks = await tx.meetingTask.findMany({
            where: { sourceType: ASSET_TICKET_TASK_SOURCE, sourceId: existing.id, isCancelled: false },
            select: { id: true },
        });
        for (const t of linkedTasks) {
            const cancelled = await cancelOpenTaskTx(
                tx,
                t.id,
                "Tiket dihapus oleh Admin GA.",
                session.username
            );
            if (cancelled) prevEmpId = cancelled;
        }
        await tx.assetTicket.delete({ where: { id: existing.id } });
        return prevEmpId;
    });

    await logAction(
        "DELETE_ASSET_TICKET",
        "ASSET_TICKET",
        actorFromSession(session),
        existing.ticketCode,
        { title: existing.title, cancelledAssigneeEmployeeId }
    ).catch((e) => logger.error("Gagal mencatat audit log hapus tiket", { error: e }));

    return {
        ticketCode: existing.ticketCode,
        title: existing.title,
        cancelledAssigneeEmployeeId,
    };
}

/**
 * Penerima delegasi menyelesaikan tugas tiket dari modul `/employee/asset-tasks`.
 * Menyalurkan langsung ke `submitTaskWork()` agar 100% sinkron dengan `/employee/my-tasks/[id]`.
 */
export async function completeDelegatedTicketByEmployee(
    session: SessionPayload,
    ticketId: string,
    input: { note: string; files: TaskWorkFile[] }
): Promise<{
    ticketId: string;
    ticketCode: string;
    title: string;
    requesterEmployeeId: string | null;
    taskId: string;
}> {
    if (!session.employeeId) {
        throw new AssetTicketError("Hanya karyawan internal yang dapat menyelesaikan tugas delegasi.", 403);
    }

    const ticket = await prisma.assetTicket.findUnique({
        where: { id: ticketId },
        select: {
            id: true,
            ticketCode: true,
            title: true,
            employeeId: true,
            delegatedToEmployeeId: true,
            activeTaskId: true,
        },
    });
    if (!ticket) {
        throw new AssetTicketError("Tiket tidak ditemukan.", 404);
    }
    if (!ticket.activeTaskId || ticket.delegatedToEmployeeId !== session.employeeId) {
        throw new AssetTicketError("Tiket ini tidak sedang didelegasikan kepada Anda.", 403);
    }

    try {
        await submitTaskWork(
            session,
            ticket.activeTaskId,
            { note: input.note, files: input.files },
            { userId: session.userId, username: session.username }
        );
    } catch (err) {
        if (err instanceof MeetingTaskError) {
            throw new AssetTicketError(err.message, err.statusCode);
        }
        throw err;
    }

    return {
        ticketId: ticket.id,
        ticketCode: ticket.ticketCode,
        title: ticket.title,
        requesterEmployeeId: ticket.employeeId,
        taskId: ticket.activeTaskId,
    };
}
