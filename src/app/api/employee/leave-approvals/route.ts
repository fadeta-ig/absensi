import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse, forbiddenResponse, validateBody } from "@/lib/middleware/apiGuard";
import { PERMISSIONS } from "@/lib/permissions";
import {
    getManagerLeaveRequests,
    getManagerPendingLeaveBreakdown,
    updateLeaveRequest,
    updateLeaveRequestsBulk,
    type LeaveDecisionAuthContext,
} from "@/lib/services/leaveService";
import { leaveUpdateSchema } from "@/lib/validations/validationSchemas";
import { actorFromSession, logAction } from "@/lib/services/auditService";
import { notifyLeaveDecided } from "@/lib/services/leaveNotify";
import { formatLeavePeriodShort, LEAVE_NO_STORE_HEADERS, mapLeaveRouteError } from "@/lib/services/leaveRouteHelpers";
import { prisma } from "@/lib/prisma";
import logger from "@/lib/logger";

export async function GET(request: NextRequest) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!session.employeeId || !session.permissions.includes(PERMISSIONS.EMPLOYEE_SELF)) {
        return forbiddenResponse();
    }

    try {
        const countOnly = request.nextUrl?.searchParams.get("countOnly") === "1";
        if (countOnly) {
            const [breakdown, totalAssigned] = await Promise.all([
                getManagerPendingLeaveBreakdown(session.employeeId),
                prisma.leaveRequest.count({
                    where: {
                        assignedManagerId: session.employeeId,
                        employeeId: { not: session.employeeId },
                    },
                }),
            ]);
            const hasAccess = session.hasSubordinates || totalAssigned > 0;
            return NextResponse.json(
                {
                    hasAccess,
                    hasSubordinates: session.hasSubordinates,
                    pendingCount: breakdown.pendingCount,
                    pendingByEmployeeId: breakdown.pendingByEmployeeId,
                    totalAssigned,
                },
                { headers: LEAVE_NO_STORE_HEADERS },
            );
        }

        const targetEmployeeId = request.nextUrl?.searchParams.get("employeeId")?.trim() || undefined;
        const leaves = await getManagerLeaveRequests(session.employeeId, targetEmployeeId);
        const pendingCount = leaves.filter(
            (item) => (typeof item.canDecide === "boolean" ? item.canDecide : item.status === "pending"),
        ).length;
        const hasAccess = session.hasSubordinates || leaves.length > 0;

        return NextResponse.json(
            { leaves, hasAccess, hasSubordinates: session.hasSubordinates, pendingCount },
            { headers: LEAVE_NO_STORE_HEADERS },
        );
    } catch (err) {
        return mapLeaveRouteError("EmployeeLeaveApprovalsGET", err);
    }
}

export async function PUT(request: NextRequest) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!session.employeeId || !session.permissions.includes(PERMISSIONS.EMPLOYEE_SELF)) {
        return forbiddenResponse();
    }

    try {
        const result = await validateBody(request, leaveUpdateSchema);
        if ("error" in result) return result.error;

        if (result.data.action === "acknowledge") {
            return forbiddenResponse();
        }

        const actor = actorFromSession(session);
        const authContext: LeaveDecisionAuthContext = {
            mode: "manager",
            employeeId: session.employeeId,
            userId: session.userId,
            displayName: session.name,
        };

        if (Array.isArray(result.data.ids) && result.data.ids.length > 0) {
            const bulkStatus = result.data.status as "approved" | "rejected";
            const outcome = await updateLeaveRequestsBulk(
                result.data.ids,
                bulkStatus,
                actor,
                authContext,
                result.data.decisionNote ?? undefined,
            );

            logger.info("Manager bulk decided subordinate leave requests", {
                managerEmployeeId: session.employeeId,
                status: bulkStatus,
                succeededCount: outcome.succeededIds.length,
                failedCount: outcome.failed.length,
            });

            await Promise.allSettled(
                outcome.succeededIds.map((itemId) =>
                    logAction(
                        `MANAGER_LEAVE_${bulkStatus.toUpperCase()}`,
                        "LEAVE_REQUEST",
                        actor,
                        itemId,
                        {
                            status: bulkStatus,
                            bulk: true,
                            managerEmployeeId: session.employeeId,
                            decisionNote: result.data.decisionNote ?? null,
                        },
                    ).catch((e) => logger.error("Gagal mencatat audit log", { error: e })),
                ),
            );

            if (outcome.updated.length > 0) {
                const uniqueEmpIds = Array.from(new Set(outcome.updated.map((u) => u.employeeId)));
                const empRows = await prisma.employee
                    .findMany({
                        where: { employeeId: { in: uniqueEmpIds } },
                        select: { employeeId: true, name: true },
                    })
                    .catch(() => [] as Array<{ employeeId: string; name: string }>);
                const empNameMap = new Map(empRows.map((e) => [e.employeeId, e.name]));

                await Promise.allSettled(
                    outcome.updated.map((item) =>
                        notifyLeaveDecided({
                            leaveId: item.id,
                            employeeId: item.employeeId,
                            employeeName: empNameMap.get(item.employeeId) ?? item.employeeId,
                            type: item.type,
                            periodLabel: formatLeavePeriodShort(item.startDate, item.endDate),
                            status: bulkStatus,
                            decidedByName: session.name,
                            decisionNote: result.data.decisionNote ?? null,
                            hadAssignedManager: true,
                        }),
                    ),
                );
            }

            return NextResponse.json(outcome);
        }

        // Whitelist ketat field yang boleh diubah atasan (cegah mutasi `reason` atau `attachment` karyawan).
        const { id, status, startDate, endDate, decisionNote } = result.data as {
            id: string;
            status?: "pending" | "approved" | "rejected";
            startDate?: string;
            endDate?: string;
            decisionNote?: string | null;
        };

        if (status !== "approved" && status !== "rejected") {
            return NextResponse.json(
                { error: "Pilih keputusan Setujui atau Tolak untuk pengajuan cuti ini." },
                { status: 400 },
            );
        }

        const managerUpdatePayload = {
            status,
            ...(startDate !== undefined && { startDate }),
            ...(endDate !== undefined && { endDate }),
            ...(decisionNote !== undefined && { decisionNote }),
        };

        const updated = await updateLeaveRequest(id, managerUpdatePayload, actor, authContext);
        if (!updated) {
            return NextResponse.json({ error: "Permohonan cuti tidak ditemukan." }, { status: 404 });
        }

        logger.info("Manager decided subordinate leave request", {
            leaveId: id,
            managerEmployeeId: session.employeeId,
            status,
        });

        await logAction(
            `MANAGER_LEAVE_${status.toUpperCase()}`,
            "LEAVE_REQUEST",
            actor,
            id,
            {
                status,
                startDate: updated.startDate,
                endDate: updated.endDate,
                managerEmployeeId: session.employeeId,
                decisionNote: decisionNote ?? null,
            },
        ).catch((e) => logger.error("Gagal mencatat audit log", { error: e }));

        const requester = await prisma.employee
            .findUnique({ where: { employeeId: updated.employeeId }, select: { name: true } })
            .catch(() => null);

        await notifyLeaveDecided({
            leaveId: updated.id,
            employeeId: updated.employeeId,
            employeeName: requester?.name ?? updated.employeeId,
            type: updated.type,
            periodLabel: formatLeavePeriodShort(updated.startDate, updated.endDate),
            status,
            decidedByName: session.name,
            decisionNote: decisionNote ?? null,
            hadAssignedManager: true,
        }).catch(() => undefined);

        return NextResponse.json(updated);
    } catch (err: unknown) {
        return mapLeaveRouteError("EmployeeLeaveApprovalsPUT", err);
    }
}
