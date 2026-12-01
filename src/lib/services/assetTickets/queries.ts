import { prisma } from "@/lib/prisma";
import { toWIBDateString } from "@/lib/timezone";
import { isCompanyOwnedAsset } from "@/lib/services/assets/access";
import { MAX_DEADLINE_SEQUENCES, isAssigneeOverdue } from "@/lib/services/meetingTaskService";
import {
    ASSET_TICKET_TASK_SOURCE,
    AssetTicketError,
    type AssetTicketRecipientOption,
    type AssetTicketTaskSummaryDto,
    type EmployeeAssetTaskDto,
    type GaTicketDto,
    type SanitizedAssetForDelegateDto,
    type SanitizedSimCardForDelegateDto,
    type WorkTaskAssetTicketContext,
} from "./types";

const gaTicketSelect = {
    id: true,
    ticketCode: true,
    employeeId: true,
    type: true,
    assetId: true,
    simCardId: true,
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
    employee: {
        select: {
            employeeId: true,
            name: true,
            departmentRel: { select: { name: true } },
        },
    },
    createdBy: {
        select: {
            id: true,
            username: true,
            displayName: true,
        },
    },
    asset: {
        select: {
            id: true,
            name: true,
            assetCode: true,
            serialNumber: true,
            status: true,
            kondisi: true,
            holderType: true,
        },
    },
    simCard: {
        select: {
            id: true,
            phoneNumber: true,
            provider: true,
            expiredDate: true,
        },
    },
    delegatedTo: {
        select: {
            employeeId: true,
            name: true,
            departmentRel: { select: { name: true } },
            positionRel: { select: { name: true } },
        },
    },
    resolvedBy: {
        select: {
            id: true,
            username: true,
            displayName: true,
        },
    },
    activeTask: {
        select: {
            id: true,
            title: true,
            isCancelled: true,
            cancelReason: true,
            assignees: {
                orderBy: { createdAt: "asc" as const },
                select: {
                    employeeId: true,
                    status: true,
                    completedAt: true,
                    employee: { select: { name: true } },
                },
            },
            deadlineHistory: {
                orderBy: { sequence: "asc" as const },
                select: {
                    sequence: true,
                    deadlineDate: true,
                },
            },
            submissions: {
                orderBy: { attemptNo: "asc" as const },
                select: {
                    id: true,
                    employeeId: true,
                    note: true,
                    attemptNo: true,
                    verdict: true,
                    createdAt: true,
                    attachments: {
                        orderBy: { createdAt: "asc" as const },
                        select: {
                            id: true,
                            mimeType: true,
                            size: true,
                            createdAt: true,
                        },
                    },
                },
            },
        },
    },
} as const;

function mapActiveTaskSummary(
    task: {
        id: string;
        title: string;
        isCancelled: boolean;
        cancelReason: string | null;
        assignees: Array<{
            employeeId: string;
            status: string;
            completedAt: Date | null;
            employee: { name: string } | null;
        }>;
        deadlineHistory: Array<{ sequence: number; deadlineDate: Date }>;
        submissions: Array<{
            id: string;
            employeeId: string;
            note: string | null;
            attemptNo: number;
            verdict: string;
            createdAt: Date;
            attachments: Array<{
                id: string;
                mimeType: string;
                size: number;
                createdAt: Date;
            }>;
        }>;
    } | null,
    now: Date
): AssetTicketTaskSummaryDto | null {
    if (!task) return null;
    const primaryAssignee = task.assignees[0] ?? null;
    const latestDeadline = task.deadlineHistory[task.deadlineHistory.length - 1] ?? null;
    const extensionsCount = Math.max(0, task.deadlineHistory.length - 1);
    const assigneeStatus = primaryAssignee?.status ?? null;
    const overdue =
        !task.isCancelled &&
        Boolean(latestDeadline) &&
        Boolean(assigneeStatus) &&
        isAssigneeOverdue(latestDeadline!.deadlineDate, assigneeStatus!, now);

    return {
        id: task.id,
        title: task.title,
        isCancelled: task.isCancelled,
        cancelReason: task.cancelReason,
        assigneeEmployeeId: primaryAssignee?.employeeId ?? null,
        assigneeName: primaryAssignee?.employee?.name ?? primaryAssignee?.employeeId ?? null,
        assigneeStatus,
        completedAt: primaryAssignee?.completedAt ? primaryAssignee.completedAt.toISOString() : null,
        deadlineDate: latestDeadline ? toWIBDateString(latestDeadline.deadlineDate) : null,
        deadlineAt: latestDeadline ? latestDeadline.deadlineDate.toISOString() : null,
        extensionsCount,
        canExtendDeadline:
            !task.isCancelled &&
            assigneeStatus !== "SELESAI" &&
            assigneeStatus !== "DIBATALKAN" &&
            (latestDeadline?.sequence ?? 1) < MAX_DEADLINE_SEQUENCES,
        isOverdue: overdue,
        submissions: task.submissions.map((s) => ({
            id: s.id,
            employeeId: s.employeeId,
            note: s.note,
            attemptNo: s.attemptNo,
            verdict: s.verdict,
            createdAt: s.createdAt.toISOString(),
            attachments: s.attachments.map((a) => ({
                id: a.id,
                mimeType: a.mimeType,
                size: a.size,
                createdAt: a.createdAt.toISOString(),
            })),
        })),
    };
}

/**
 * Daftar lengkap seluruh tiket untuk dasbor WIG002 (/ga/tickets).
 */
export async function listTicketsForGa(): Promise<GaTicketDto[]> {
    const rows = await prisma.assetTicket.findMany({
        orderBy: [{ status: "asc" }, { createdAt: "desc" }],
        select: gaTicketSelect,
    });
    const now = new Date();
    return rows.map((row) => ({
        id: row.id,
        ticketCode: row.ticketCode,
        employeeId: row.employeeId,
        employee: row.employee
            ? {
                  employeeId: row.employee.employeeId,
                  name: row.employee.name,
                  department: row.employee.departmentRel?.name ?? null,
              }
            : null,
        createdBy: row.createdBy,
        type: row.type,
        assetId: row.assetId,
        asset: row.asset,
        simCardId: row.simCardId,
        simCard: row.simCard
            ? {
                  id: row.simCard.id,
                  phoneNumber: row.simCard.phoneNumber,
                  provider: row.simCard.provider,
                  expiredDate: row.simCard.expiredDate ? row.simCard.expiredDate.toISOString() : null,
              }
            : null,
        title: row.title,
        description: row.description,
        status: row.status,
        gaResponse: row.gaResponse,
        delegatedToEmployeeId: row.delegatedToEmployeeId,
        delegatedTo: row.delegatedTo
            ? {
                  employeeId: row.delegatedTo.employeeId,
                  name: row.delegatedTo.name,
                  department: row.delegatedTo.departmentRel?.name ?? null,
                  position: row.delegatedTo.positionRel?.name ?? null,
              }
            : null,
        delegatedAt: row.delegatedAt ? row.delegatedAt.toISOString() : null,
        delegationNote: row.delegationNote,
        activeTaskId: row.activeTaskId,
        activeTask: mapActiveTaskSummary(row.activeTask, now),
        resolvedBy: row.resolvedBy,
        resolvedAt: row.resolvedAt ? row.resolvedAt.toISOString() : null,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
    }));
}

/** Hitung cepat tiket berstatus PENDING untuk badge sidebar /ga. */
export async function countPendingTicketsForGa(): Promise<number> {
    return prisma.assetTicket.count({ where: { status: "PENDING" } });
}

/** Daftar seluruh karyawan aktif yang dapat dipilih WIG002 sebagai penerima delegasi. */
export async function listActiveTicketRecipients(): Promise<AssetTicketRecipientOption[]> {
    const rows = await prisma.employee.findMany({
        where: { isActive: true },
        orderBy: { name: "asc" },
        select: {
            employeeId: true,
            name: true,
            departmentRel: { select: { name: true } },
            divisionRel: { select: { name: true } },
            positionRel: { select: { name: true } },
        },
    });
    return rows.map((r) => ({
        employeeId: r.employeeId,
        name: r.name,
        department: r.departmentRel?.name ?? "-",
        division: r.divisionRel?.name ?? "-",
        position: r.positionRel?.name ?? "-",
    }));
}

/**
 * Mengecek apakah karyawan internal memiliki akses ke modul /employee/asset-tasks
 * (otomatis terbuka bila pernah/sedang menerima delegasi tiket aset dari WIG002).
 */
export async function getEmployeeAssetTaskCapabilities(
    employeeId: string
): Promise<{ hasAccess: boolean; openCount: number }> {
    const [anyAssignee, openCount] = await Promise.all([
        prisma.meetingTaskAssignee.findFirst({
            where: {
                employeeId,
                task: { sourceType: ASSET_TICKET_TASK_SOURCE },
            },
            select: { id: true },
        }),
        prisma.meetingTaskAssignee.count({
            where: {
                employeeId,
                status: { in: ["OPEN", "BELUM_DIKERJAKAN", "ON_PROGRESS"] },
                task: { sourceType: ASSET_TICKET_TASK_SOURCE, isCancelled: false },
            },
        }),
    ]);

    return {
        hasAccess: Boolean(anyAssignee),
        openCount,
    };
}

function sanitizeAssetForDelegate(
    asset: {
        id: string;
        assetCode: string;
        name: string;
        serialNumber: string | null;
        manufacturer: string | null;
        modelName: string | null;
        kondisi: string;
        status: string;
        holderType: string;
        keterangan: string | null;
        categoryRel: { name: string; prefix: string };
        maintenances?: Array<{ id: string; startDate: Date; notes: string | null; status: string }>;
        inspections?: Array<{ id: string; inspectedAt: Date; kondisiSaat: string; notes: string | null }>;
    } | null
): SanitizedAssetForDelegateDto | null {
    if (!asset || isCompanyOwnedAsset(asset)) return null;
    return {
        id: asset.id,
        assetCode: asset.assetCode,
        name: asset.name,
        serialNumber: asset.serialNumber,
        manufacturer: asset.manufacturer,
        modelName: asset.modelName,
        kondisi: asset.kondisi,
        status: asset.status,
        categoryName: asset.categoryRel.name,
        categoryPrefix: asset.categoryRel.prefix,
        keterangan: asset.keterangan,
        ...(asset.maintenances
            ? {
                  recentMaintenances: asset.maintenances.map((m) => ({
                      id: m.id,
                      startDate: m.startDate.toISOString(),
                      notes: m.notes,
                      status: m.status,
                  })),
              }
            : {}),
        ...(asset.inspections
            ? {
                  recentInspections: asset.inspections.map((i) => ({
                      id: i.id,
                      inspectedAt: i.inspectedAt.toISOString(),
                      kondisi: i.kondisiSaat,
                      notes: i.notes,
                  })),
              }
            : {}),
    };
}

function sanitizeSimCardForDelegate(
    sim: {
        id: string;
        phoneNumber: string;
        provider: string;
        expiredDate: Date | null;
        notes: string | null;
        assignedTo: { name: string } | null;
    } | null
): SanitizedSimCardForDelegateDto | null {
    if (!sim) return null;
    return {
        id: sim.id,
        phoneNumber: sim.phoneNumber,
        provider: sim.provider,
        expiredDate: sim.expiredDate ? sim.expiredDate.toISOString() : null,
        notes: sim.notes,
        assignedToName: sim.assignedTo?.name ?? null,
    };
}

/**
 * Daftar tiket aset yang didelegasikan kepada karyawan yang sedang login.
 * Membaca dari `MeetingTaskAssignee (sourceType = ASSET_TICKET)` agar riwayat
 * termasuk tiket yang pernah selesai maupun yang dibatalkan/dialihkan tetap akurat.
 */
export async function listDelegatedTicketsForEmployee(employeeId: string): Promise<EmployeeAssetTaskDto[]> {
    const assignments = await prisma.meetingTaskAssignee.findMany({
        where: {
            employeeId,
            task: { sourceType: ASSET_TICKET_TASK_SOURCE },
        },
        orderBy: { createdAt: "desc" },
        take: 200,
        select: {
            status: true,
            completedAt: true,
            task: {
                select: {
                    id: true,
                    sourceId: true,
                    title: true,
                    detail: true,
                    isCancelled: true,
                    cancelReason: true,
                    createdAt: true,
                    deadlineHistory: {
                        orderBy: { sequence: "asc" as const },
                        select: { sequence: true, deadlineDate: true },
                    },
                    submissions: {
                        where: { employeeId },
                        orderBy: { attemptNo: "asc" as const },
                        select: {
                            id: true,
                            employeeId: true,
                            note: true,
                            attemptNo: true,
                            verdict: true,
                            createdAt: true,
                            attachments: {
                                orderBy: { createdAt: "asc" as const },
                                select: { id: true, mimeType: true, size: true, createdAt: true },
                            },
                        },
                    },
                },
            },
        },
    });

    if (assignments.length === 0) return [];

    const ticketIds = [
        ...new Set(assignments.map((a) => a.task.sourceId).filter((v): v is string => Boolean(v))),
    ];
    const tickets =
        ticketIds.length > 0
            ? await prisma.assetTicket.findMany({
                  where: { id: { in: ticketIds } },
                  select: {
                      id: true,
                      ticketCode: true,
                      type: true,
                      title: true,
                      description: true,
                      status: true,
                      gaResponse: true,
                      delegationNote: true,
                      delegatedAt: true,
                      createdAt: true,
                      resolvedAt: true,
                      employee: {
                          select: {
                              employeeId: true,
                              name: true,
                              departmentRel: { select: { name: true } },
                          },
                      },
                      asset: {
                          select: {
                              id: true,
                              assetCode: true,
                              name: true,
                              serialNumber: true,
                              manufacturer: true,
                              modelName: true,
                              kondisi: true,
                              status: true,
                              holderType: true,
                              keterangan: true,
                              categoryRel: { select: { name: true, prefix: true } },
                          },
                      },
                      simCard: {
                          select: {
                              id: true,
                              phoneNumber: true,
                              provider: true,
                              expiredDate: true,
                              notes: true,
                              assignedTo: { select: { name: true } },
                          },
                      },
                  },
              })
            : [];

    const ticketMap = new Map(tickets.map((t) => [t.id, t]));
    const now = new Date();

    const result: EmployeeAssetTaskDto[] = [];
    for (const row of assignments) {
        const ticket = row.task.sourceId ? ticketMap.get(row.task.sourceId) ?? null : null;
        if (!ticket) {
            // Tiket sudah dihapus oleh WIG002: tampilkan sebagai arsip dibatalkan saja bila masih tersisa
            continue;
        }
        const latestDeadline = row.task.deadlineHistory[row.task.deadlineHistory.length - 1] ?? null;
        const overdue =
            !row.task.isCancelled &&
            Boolean(latestDeadline) &&
            isAssigneeOverdue(latestDeadline!.deadlineDate, row.status, now);

        result.push({
            ticketId: ticket.id,
            ticketCode: ticket.ticketCode,
            type: ticket.type,
            title: ticket.title,
            description: ticket.description,
            ticketStatus: ticket.status,
            gaResponse: ticket.gaResponse,
            delegationNote: ticket.delegationNote,
            delegatedAt: ticket.delegatedAt ? ticket.delegatedAt.toISOString() : null,
            createdAt: ticket.createdAt.toISOString(),
            resolvedAt: ticket.resolvedAt ? ticket.resolvedAt.toISOString() : null,
            requester: ticket.employee
                ? {
                      employeeId: ticket.employee.employeeId,
                      name: ticket.employee.name,
                      department: ticket.employee.departmentRel?.name ?? null,
                  }
                : null,
            asset: sanitizeAssetForDelegate(ticket.asset),
            simCard: sanitizeSimCardForDelegate(ticket.simCard),
            taskId: row.task.id,
            taskStatus: row.status,
            taskCancelled: row.task.isCancelled,
            cancelReason: row.task.cancelReason,
            deadlineDate: latestDeadline ? toWIBDateString(latestDeadline.deadlineDate) : null,
            deadlineAt: latestDeadline ? latestDeadline.deadlineDate.toISOString() : null,
            isOverdue: overdue,
            completedAt: row.completedAt ? row.completedAt.toISOString() : null,
            submissions: row.task.submissions.map((s) => ({
                id: s.id,
                employeeId: s.employeeId,
                note: s.note,
                attemptNo: s.attemptNo,
                verdict: s.verdict,
                createdAt: s.createdAt.toISOString(),
                attachments: s.attachments.map((a) => ({
                    id: a.id,
                    mimeType: a.mimeType,
                    size: a.size,
                    createdAt: a.createdAt.toISOString(),
                })),
            })),
        });
    }

    // Urutkan tugas terbuka di atas, diikuti terbaru
    return result.sort((a, b) => {
        const aOpen = !a.taskCancelled && (a.taskStatus === "OPEN" || a.taskStatus === "BELUM_DIKERJAKAN") ? 0 : 1;
        const bOpen = !b.taskCancelled && (b.taskStatus === "OPEN" || b.taskStatus === "BELUM_DIKERJAKAN") ? 0 : 1;
        if (aOpen !== bOpen) return aOpen - bOpen;
        return b.createdAt.localeCompare(a.createdAt);
    });
}

/**
 * Detail satu tiket delegasi untuk penerima — dilengkapi 3 riwayat servis & inspeksi terakhir
 * (tanpa biaya/vendor/COMPANY_OWNED).
 */
export async function getDelegatedTicketDetailForEmployee(
    employeeId: string,
    ticketId: string
): Promise<EmployeeAssetTaskDto> {
    const assignment = await prisma.meetingTaskAssignee.findFirst({
        where: {
            employeeId,
            task: { sourceType: ASSET_TICKET_TASK_SOURCE, sourceId: ticketId },
        },
        orderBy: { createdAt: "desc" },
        select: {
            status: true,
            completedAt: true,
            task: {
                select: {
                    id: true,
                    isCancelled: true,
                    cancelReason: true,
                    deadlineHistory: {
                        orderBy: { sequence: "asc" as const },
                        select: { sequence: true, deadlineDate: true },
                    },
                    submissions: {
                        where: { employeeId },
                        orderBy: { attemptNo: "asc" as const },
                        select: {
                            id: true,
                            employeeId: true,
                            note: true,
                            attemptNo: true,
                            verdict: true,
                            createdAt: true,
                            attachments: {
                                orderBy: { createdAt: "asc" as const },
                                select: { id: true, mimeType: true, size: true, createdAt: true },
                            },
                        },
                    },
                },
            },
        },
    });

    if (!assignment) {
        throw new AssetTicketError("Tiket ini tidak didelegasikan kepada Anda.", 403);
    }

    const ticket = await prisma.assetTicket.findUnique({
        where: { id: ticketId },
        select: {
            id: true,
            ticketCode: true,
            type: true,
            title: true,
            description: true,
            status: true,
            gaResponse: true,
            delegationNote: true,
            delegatedAt: true,
            createdAt: true,
            resolvedAt: true,
            employee: {
                select: {
                    employeeId: true,
                    name: true,
                    departmentRel: { select: { name: true } },
                },
            },
            asset: {
                select: {
                    id: true,
                    assetCode: true,
                    name: true,
                    serialNumber: true,
                    manufacturer: true,
                    modelName: true,
                    kondisi: true,
                    status: true,
                    holderType: true,
                    keterangan: true,
                    categoryRel: { select: { name: true, prefix: true } },
                    maintenances: {
                        orderBy: { startDate: "desc" },
                        take: 3,
                        select: { id: true, startDate: true, notes: true, status: true },
                    },
                    inspections: {
                        orderBy: { inspectedAt: "desc" },
                        take: 3,
                        select: { id: true, inspectedAt: true, kondisiSaat: true, notes: true },
                    },
                },
            },
            simCard: {
                select: {
                    id: true,
                    phoneNumber: true,
                    provider: true,
                    expiredDate: true,
                    notes: true,
                    assignedTo: { select: { name: true } },
                },
            },
        },
    });

    if (!ticket) {
        throw new AssetTicketError("Tiket tidak ditemukan.", 404);
    }

    const latestDeadline = assignment.task.deadlineHistory[assignment.task.deadlineHistory.length - 1] ?? null;
    const now = new Date();
    const overdue =
        !assignment.task.isCancelled &&
        Boolean(latestDeadline) &&
        isAssigneeOverdue(latestDeadline!.deadlineDate, assignment.status, now);

    return {
        ticketId: ticket.id,
        ticketCode: ticket.ticketCode,
        type: ticket.type,
        title: ticket.title,
        description: ticket.description,
        ticketStatus: ticket.status,
        gaResponse: ticket.gaResponse,
        delegationNote: ticket.delegationNote,
        delegatedAt: ticket.delegatedAt ? ticket.delegatedAt.toISOString() : null,
        createdAt: ticket.createdAt.toISOString(),
        resolvedAt: ticket.resolvedAt ? ticket.resolvedAt.toISOString() : null,
        requester: ticket.employee
            ? {
                  employeeId: ticket.employee.employeeId,
                  name: ticket.employee.name,
                  department: ticket.employee.departmentRel?.name ?? null,
              }
            : null,
        asset: sanitizeAssetForDelegate(ticket.asset),
        simCard: sanitizeSimCardForDelegate(ticket.simCard),
        taskId: assignment.task.id,
        taskStatus: assignment.status,
        taskCancelled: assignment.task.isCancelled,
        cancelReason: assignment.task.cancelReason,
        deadlineDate: latestDeadline ? toWIBDateString(latestDeadline.deadlineDate) : null,
        deadlineAt: latestDeadline ? latestDeadline.deadlineDate.toISOString() : null,
        isOverdue: overdue,
        completedAt: assignment.completedAt ? assignment.completedAt.toISOString() : null,
        submissions: assignment.task.submissions.map((s) => ({
            id: s.id,
            employeeId: s.employeeId,
            note: s.note,
            attemptNo: s.attemptNo,
            verdict: s.verdict,
            createdAt: s.createdAt.toISOString(),
            attachments: s.attachments.map((a) => ({
                id: a.id,
                mimeType: a.mimeType,
                size: a.size,
                createdAt: a.createdAt.toISOString(),
            })),
        })),
    };
}

/**
 * Konteks ringkas tiket aset untuk disematkan pada DTO `My Task` (`/api/my-tasks/[id]`).
 */
export async function getSanitizedAssetTicketContextForTask(
    ticketId: string | null | undefined
): Promise<WorkTaskAssetTicketContext | null> {
    if (!ticketId) return null;
    const ticket = await prisma.assetTicket.findUnique({
        where: { id: ticketId },
        select: {
            id: true,
            ticketCode: true,
            type: true,
            status: true,
            delegationNote: true,
            employee: {
                select: {
                    employeeId: true,
                    name: true,
                    departmentRel: { select: { name: true } },
                },
            },
            asset: {
                select: {
                    id: true,
                    assetCode: true,
                    name: true,
                    serialNumber: true,
                    manufacturer: true,
                    modelName: true,
                    kondisi: true,
                    status: true,
                    holderType: true,
                    keterangan: true,
                    categoryRel: { select: { name: true, prefix: true } },
                },
            },
            simCard: {
                select: {
                    id: true,
                    phoneNumber: true,
                    provider: true,
                    expiredDate: true,
                    notes: true,
                    assignedTo: { select: { name: true } },
                },
            },
        },
    });
    if (!ticket) return null;
    return {
        ticketId: ticket.id,
        ticketCode: ticket.ticketCode,
        type: ticket.type,
        ticketStatus: ticket.status,
        delegationNote: ticket.delegationNote,
        requester: ticket.employee
            ? {
                  employeeId: ticket.employee.employeeId,
                  name: ticket.employee.name,
                  department: ticket.employee.departmentRel?.name ?? null,
              }
            : null,
        asset: sanitizeAssetForDelegate(ticket.asset),
        simCard: sanitizeSimCardForDelegate(ticket.simCard),
    };
}
