import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse, forbiddenResponse, validateBody } from "@/lib/middleware/apiGuard";
import { PERMISSIONS } from "@/lib/permissions";
import {
    createManagerAssignedOvertimes,
    getManagerOvertimeRequests,
    getManagerPendingOvertimeBreakdown,
    updateOvertimeRequest,
    updateOvertimeRequestsBulk,
    type OvertimeDecisionAuthContext,
} from "@/lib/services/overtimeService";
import { getActiveDirectSubordinates } from "@/lib/services/overtimeRoutingService";
import { managerOvertimeCreateSchema, overtimeUpdateSchema } from "@/lib/validations/validationSchemas";
import { actorFromSession, logAction } from "@/lib/services/auditService";
import { notifyOvertimeAssignedByManager, notifyOvertimeDecided } from "@/lib/services/overtimeNotify";
import {
    formatOvertimeDateShort,
    mapOvertimeRouteError,
    OVERTIME_NO_STORE_HEADERS,
} from "@/lib/services/overtimeRouteHelpers";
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
                getManagerPendingOvertimeBreakdown(session.employeeId),
                prisma.overtimeRequest.count({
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
                { headers: OVERTIME_NO_STORE_HEADERS },
            );
        }

        const targetEmployeeId = request.nextUrl?.searchParams.get("employeeId")?.trim() || undefined;
        const [overtimes, subordinates] = await Promise.all([
            getManagerOvertimeRequests(session.employeeId, targetEmployeeId),
            getActiveDirectSubordinates(prisma, session.employeeId),
        ]);
        const pendingCount = overtimes.filter(
            (item) => (typeof item.canDecide === "boolean" ? item.canDecide : item.status === "pending"),
        ).length;
        const hasAccess = session.hasSubordinates || subordinates.length > 0 || overtimes.length > 0;

        return NextResponse.json(
            {
                overtimes,
                subordinates,
                hasAccess,
                hasSubordinates: session.hasSubordinates || subordinates.length > 0,
                pendingCount,
            },
            { headers: OVERTIME_NO_STORE_HEADERS },
        );
    } catch (err) {
        return mapOvertimeRouteError("EmployeeOvertimeApprovalsGET", err);
    }
}

/**
 * Flow Default — Atasan membuat Perintah Lembur untuk 1 atau banyak bawahan langsung.
 * Langsung berstatus `approved` dan masuk antrean "Diketahui HR".
 */
export async function POST(request: NextRequest) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!session.employeeId || !session.permissions.includes(PERMISSIONS.EMPLOYEE_SELF)) {
        return forbiddenResponse();
    }

    try {
        const result = await validateBody(request, managerOvertimeCreateSchema);
        if ("error" in result) return result.error;

        const actor = actorFromSession(session);
        const outcome = await createManagerAssignedOvertimes(
            {
                managerEmployeeId: session.employeeId,
                employeeIds: result.data.employeeIds,
                date: result.data.date,
                startTime: result.data.startTime,
                endTime: result.data.endTime,
                reason: result.data.reason,
                isHoliday: result.data.isHoliday ?? false,
            },
            actor,
        );

        logger.info("Manager created assigned overtime batch", {
            managerEmployeeId: session.employeeId,
            count: outcome.count,
            date: result.data.date,
        });

        await Promise.allSettled(
            outcome.created.map((item) =>
                logAction(
                    "MANAGER_ASSIGN_OVERTIME",
                    "OVERTIME_REQUEST",
                    actor,
                    item.id,
                    {
                        targetEmployee: item.employeeId,
                        date: item.date,
                        startTime: item.startTime,
                        endTime: item.endTime,
                        hours: item.hours,
                        isHoliday: item.isHoliday,
                        batchSize: outcome.count,
                    },
                ).catch((e) => logger.error("Gagal mencatat audit log", { error: e })),
            ),
        );

        if (outcome.created.length > 0) {
            const first = outcome.created[0];
            void notifyOvertimeAssignedByManager({
                items: outcome.created.map((item) => ({
                    id: item.id,
                    employeeId: item.employeeId,
                    employeeName: item.employee?.name ?? item.employeeId,
                })),
                managerName: session.name ?? session.username,
                dateLabel: formatOvertimeDateShort(first.date),
                hours: first.hours,
            }).catch(() => undefined);
        }

        return NextResponse.json(outcome, { status: 201, headers: OVERTIME_NO_STORE_HEADERS });
    } catch (err) {
        return mapOvertimeRouteError("EmployeeOvertimeApprovalsPOST", err);
    }
}

/**
 * Flow 2 — Atasan memutuskan (Setujui / Tolak) pengajuan lembur mandiri bawahan langsung (single atau bulk).
 */
export async function PUT(request: NextRequest) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!session.employeeId || !session.permissions.includes(PERMISSIONS.EMPLOYEE_SELF)) {
        return forbiddenResponse();
    }

    try {
        const result = await validateBody(request, overtimeUpdateSchema);
        if ("error" in result) return result.error;

        if (result.data.action === "acknowledge") {
            return forbiddenResponse();
        }

        const actor = actorFromSession(session);
        const authContext: OvertimeDecisionAuthContext = {
            mode: "manager",
            employeeId: session.employeeId,
            userId: session.userId,
            displayName: session.name ?? session.username,
        };

        if (Array.isArray(result.data.ids) && result.data.ids.length > 0) {
            const bulkStatus = result.data.status as "approved" | "rejected";
            const outcome = await updateOvertimeRequestsBulk(
                result.data.ids,
                bulkStatus,
                actor,
                authContext,
                result.data.decisionNote ?? undefined,
            );

            logger.info("Manager bulk decided subordinate overtime requests", {
                managerEmployeeId: session.employeeId,
                status: bulkStatus,
                succeededCount: outcome.succeededIds.length,
                failedCount: outcome.failed.length,
            });

            await Promise.allSettled(
                outcome.succeededIds.map((itemId) =>
                    logAction(
                        `MANAGER_OVERTIME_${bulkStatus.toUpperCase()}`,
                        "OVERTIME",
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
                await Promise.allSettled(
                    outcome.updated.map((item) =>
                        notifyOvertimeDecided({
                            overtimeId: item.id,
                            employeeId: item.employeeId,
                            employeeName: item.employee?.name ?? item.employeeId,
                            dateLabel: formatOvertimeDateShort(item.date),
                            hours: item.approvedHours ?? item.hours,
                            status: bulkStatus,
                            decidedByName: session.name ?? session.username,
                            decisionNote: result.data.decisionNote ?? null,
                            hadAssignedManager: true,
                        }),
                    ),
                );
            }

            return NextResponse.json(outcome, { headers: OVERTIME_NO_STORE_HEADERS });
        }

        // Whitelist ketat field yang boleh diubah atasan saat memutuskan pengajuan bawahan
        const { id, status, approvedHours, isHoliday, decisionNote } = result.data;

        if (!id) {
            return NextResponse.json({ error: "ID pengajuan lembur harus diisi." }, { status: 400 });
        }
        if (status !== "approved" && status !== "rejected") {
            return NextResponse.json(
                { error: "Pilih keputusan Setujui atau Tolak untuk pengajuan lembur ini." },
                { status: 400 },
            );
        }

        const updated = await updateOvertimeRequest(
            id,
            {
                status,
                ...(approvedHours !== undefined && { approvedHours }),
                ...(isHoliday !== undefined && { isHoliday }),
                ...(decisionNote !== undefined && { decisionNote }),
            },
            actor,
            authContext,
        );

        if (!updated) {
            return NextResponse.json({ error: "Pengajuan lembur tidak ditemukan." }, { status: 404 });
        }

        logger.info("Manager decided subordinate overtime request", {
            overtimeId: id,
            managerEmployeeId: session.employeeId,
            status,
        });

        await logAction(
            `MANAGER_OVERTIME_${status.toUpperCase()}`,
            "OVERTIME",
            actor,
            id,
            {
                targetEmployee: updated.employeeId,
                status,
                hours: updated.approvedHours ?? updated.hours,
                managerEmployeeId: session.employeeId,
                decisionNote: decisionNote ?? null,
            },
        ).catch((e) => logger.error("Gagal mencatat audit log", { error: e }));

        void notifyOvertimeDecided({
            overtimeId: updated.id,
            employeeId: updated.employeeId,
            employeeName: updated.employee?.name ?? updated.employeeId,
            dateLabel: formatOvertimeDateShort(updated.date),
            hours: updated.approvedHours ?? updated.hours,
            status,
            decidedByName: session.name ?? session.username,
            decisionNote: decisionNote ?? null,
            hadAssignedManager: true,
        }).catch(() => undefined);

        return NextResponse.json(updated, { headers: OVERTIME_NO_STORE_HEADERS });
    } catch (err) {
        return mapOvertimeRouteError("EmployeeOvertimeApprovalsPUT", err);
    }
}
