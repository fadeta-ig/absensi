import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse, forbiddenResponse, validateBody } from "@/lib/middleware/apiGuard";
import {
    getOvertimeRequests,
    getOvertimeRequestById,
    createOvertimeRequest,
    updateOvertimeRequest,
    updateOvertimeRequestsBulk,
    acknowledgeOvertimeRequestsByHr,
    deleteOvertimeRequest,
    type OvertimeDecisionAuthContext,
} from "@/lib/services/overtimeService";
import {
    overtimeCreateSchema,
    overtimeDeleteSchema,
    overtimeUpdateSchema,
} from "@/lib/validations/validationSchemas";
import { canManageHr, PERMISSIONS } from "@/lib/permissions";
import { resolveActiveAssignedManager } from "@/lib/services/overtimeRoutingService";
import { notifyOvertimeDecided, notifyOvertimeSubmitted } from "@/lib/services/overtimeNotify";
import {
    formatOvertimeDateShort,
    mapOvertimeRouteError,
    OVERTIME_NO_STORE_HEADERS,
} from "@/lib/services/overtimeRouteHelpers";
import { actorFromSession, logAction } from "@/lib/services/auditService";
import { prisma } from "@/lib/prisma";
import logger from "@/lib/logger";

export async function GET(request: NextRequest) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();

    try {
        const withContext = request?.nextUrl?.searchParams.get("withContext") === "1";
        if (withContext) {
            if (!session.employeeId || !session.permissions.includes(PERMISSIONS.EMPLOYEE_SELF)) {
                return forbiddenResponse();
            }
            const [overtimes, directManager] = await Promise.all([
                getOvertimeRequests(session.employeeId),
                resolveActiveAssignedManager(prisma, session.employeeId).catch(() => null),
            ]);
            return NextResponse.json(
                { overtimes, directManager },
                { headers: OVERTIME_NO_STORE_HEADERS },
            );
        }

        if (canManageHr(session) || session.role === "hr") {
            const overtime = await getOvertimeRequests(undefined, { includeWageBasis: true });
            return NextResponse.json(overtime, { headers: OVERTIME_NO_STORE_HEADERS });
        }

        if (!session.employeeId) return forbiddenResponse();

        const overtime = await getOvertimeRequests(session.employeeId);
        return NextResponse.json(overtime, { headers: OVERTIME_NO_STORE_HEADERS });
    } catch (err) {
        return mapOvertimeRouteError("OvertimeGET", err);
    }
}

export async function POST(request: NextRequest) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!session.employeeId || !session.permissions.includes(PERMISSIONS.EMPLOYEE_SELF)) {
        return forbiddenResponse();
    }

    try {
        const result = await validateBody(request, overtimeCreateSchema);
        if ("error" in result) return result.error;
        const { date, startTime, endTime, reason, isHoliday } = result.data;

        const actor = actorFromSession(session);
        const overtime = await createOvertimeRequest(
            {
                employeeId: session.employeeId,
                date,
                startTime,
                endTime,
                reason,
                isHoliday: isHoliday ?? false,
            },
            actor,
        );

        logger.info("Overtime request created", {
            employeeId: session.employeeId,
            overtimeId: overtime.id,
            assignedManagerId: overtime.assignedManagerId ?? null,
        });

        await logAction(
            "CREATE_OVERTIME",
            "OVERTIME_REQUEST",
            actor,
            overtime.id,
            {
                date: overtime.date,
                startTime: overtime.startTime,
                endTime: overtime.endTime,
                hours: overtime.hours,
                assignedManagerId: overtime.assignedManagerId ?? null,
            },
        ).catch((e) => logger.error("Gagal mencatat audit log", { error: e }));

        void notifyOvertimeSubmitted({
            overtimeId: overtime.id,
            employeeName: session.name ?? session.username,
            dateLabel: formatOvertimeDateShort(overtime.date),
            hours: overtime.hours,
            assignedManagerId: overtime.assignedManagerId ?? null,
        }).catch(() => undefined);

        return NextResponse.json(overtime, { status: 201, headers: OVERTIME_NO_STORE_HEADERS });
    } catch (err) {
        return mapOvertimeRouteError("OvertimePOST", err);
    }
}

export async function PUT(request: NextRequest) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();

    try {
        const result = await validateBody(request, overtimeUpdateSchema);
        if ("error" in result) return result.error;

        const isHr = canManageHr(session) || session.role === "hr";
        const actor = actorFromSession(session);

        // Mode HR Mengetahui: tandai lembur yang sudah dibuat/diputuskan atasan sebagai diketahui HR
        if (result.data.action === "acknowledge") {
            if (!isHr) return forbiddenResponse();
            const targetIds = Array.isArray(result.data.ids) && result.data.ids.length > 0
                ? result.data.ids
                : result.data.id
                    ? [result.data.id]
                    : [];
            const outcome = await acknowledgeOvertimeRequestsByHr(targetIds, actor);

            logger.info("HR acknowledged overtime requests", {
                acknowledgedBy: session.username,
                acknowledgedCount: outcome.acknowledgedCount,
            });

            if (outcome.acknowledgedCount > 0 && outcome.ids.length > 0) {
                await Promise.allSettled(
                    outcome.ids.map((itemId) =>
                        logAction(
                            "ACKNOWLEDGE_OVERTIME_HR",
                            "OVERTIME",
                            actor,
                            itemId,
                            { acknowledgedBy: session.username },
                        ).catch((e) => logger.error("Gagal mencatat audit log", { error: e })),
                    ),
                );
            }

            return NextResponse.json(outcome, { headers: OVERTIME_NO_STORE_HEADERS });
        }

        // Mode aksi massal HR (hanya untuk pengajuan tanpa atasan / fallback HR)
        if (Array.isArray(result.data.ids) && result.data.ids.length > 0) {
            if (!isHr) return forbiddenResponse();
            const bulkStatus = result.data.status as "approved" | "rejected";
            const hrAuthContext: OvertimeDecisionAuthContext = {
                mode: "hr",
                userId: session.userId,
                displayName: session.name ?? session.username,
            };

            const outcome = await updateOvertimeRequestsBulk(
                result.data.ids,
                bulkStatus,
                actor,
                hrAuthContext,
                result.data.decisionNote ?? undefined,
            );

            logger.info("Overtime requests bulk updated by HR", {
                updatedBy: session.username,
                status: bulkStatus,
                succeededCount: outcome.succeededIds.length,
                failedCount: outcome.failed.length,
            });

            await Promise.allSettled(
                outcome.succeededIds.map((itemId) =>
                    logAction(
                        bulkStatus === "approved" ? "APPROVE" : "REJECT",
                        "OVERTIME",
                        actor,
                        itemId,
                        {
                            status: bulkStatus,
                            bulk: true,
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
                            decidedByName: session.name ?? "Admin HR",
                            decisionNote: result.data.decisionNote ?? null,
                            hadAssignedManager: false,
                        }),
                    ),
                );
            }

            return NextResponse.json(outcome, { headers: OVERTIME_NO_STORE_HEADERS });
        }

        // Mode single record update / decision
        const {
            id,
            status,
            date,
            startTime,
            endTime,
            reason,
            approvedHours,
            isHoliday,
            decisionNote,
        } = result.data;

        if (!id) {
            return NextResponse.json({ error: "ID pengajuan lembur harus diisi." }, { status: 400 });
        }

        const existing = await getOvertimeRequestById(id);
        if (!existing) {
            return NextResponse.json({ error: "Pengajuan lembur tidak ditemukan." }, { status: 404 });
        }

        const isDecisionFieldsPresent =
            status !== undefined || approvedHours !== undefined || decisionNote !== undefined;

        if (isDecisionFieldsPresent && !isHr) {
            return forbiddenResponse();
        }

        const useEmployeeSelfMode =
            !isDecisionFieldsPresent &&
            Boolean(session.employeeId) &&
            existing.employeeId === session.employeeId &&
            (!isHr || existing.assignedManagerId !== null);

        if (!useEmployeeSelfMode && !isHr) {
            return forbiddenResponse();
        }

        const authContext: OvertimeDecisionAuthContext = useEmployeeSelfMode
            ? {
                mode: "employee",
                employeeId: session.employeeId,
                userId: session.userId,
                displayName: session.name ?? session.username,
            }
            : {
                mode: "hr",
                userId: session.userId,
                displayName: session.name ?? session.username,
            };

        const updated = await updateOvertimeRequest(
            id,
            {
                ...(status !== undefined && { status }),
                ...(date !== undefined && { date }),
                ...(startTime !== undefined && { startTime }),
                ...(endTime !== undefined && { endTime }),
                ...(reason !== undefined && { reason }),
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

        if (authContext.mode === "hr" && (status === "approved" || status === "rejected")) {
            await logAction(
                status === "approved" ? "APPROVE" : "REJECT",
                "OVERTIME",
                actor,
                id,
                {
                    targetEmployee: existing.employeeId,
                    hours: updated.approvedHours ?? updated.hours,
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
                decidedByName: session.name ?? "Admin HR",
                decisionNote: decisionNote ?? null,
                hadAssignedManager: false,
            }).catch(() => undefined);
        }

        logger.info("Overtime request updated", { overtimeId: id, updatedBy: session.username, mode: authContext.mode });
        return NextResponse.json(updated, { headers: OVERTIME_NO_STORE_HEADERS });
    } catch (err) {
        return mapOvertimeRouteError("OvertimePUT", err);
    }
}

export async function DELETE(request: NextRequest) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();

    try {
        const queryId = request.nextUrl?.searchParams.get("id");
        const result = queryId !== null
            ? await validateBody(request, overtimeDeleteSchema, { id: queryId })
            : await validateBody(request, overtimeDeleteSchema);
        if ("error" in result) return result.error;

        const isHr = canManageHr(session) || session.role === "hr";
        if (!isHr && !session.employeeId) {
            return forbiddenResponse();
        }

        const authContext: OvertimeDecisionAuthContext = isHr
            ? {
                mode: "hr",
                userId: session.userId,
                displayName: session.name ?? session.username,
            }
            : {
                mode: "employee",
                employeeId: session.employeeId,
                userId: session.userId,
                displayName: session.name ?? session.username,
            };

        const deletedResult = await deleteOvertimeRequest(result.data.id, authContext);
        if (!deletedResult) {
            return NextResponse.json({ error: "Pengajuan lembur tidak ditemukan." }, { status: 404 });
        }

        await logAction("DELETE", "OVERTIME", actorFromSession(session), result.data.id, {
            targetEmployee: deletedResult.deleted.employeeId,
            source: deletedResult.deleted.source ?? "employee_request",
            status: deletedResult.deleted.status,
        }).catch((e) => logger.error("Gagal mencatat audit log", { error: e }));

        logger.info("Overtime request deleted", {
            overtimeId: result.data.id,
            deletedBy: session.username,
            mode: authContext.mode,
        });
        return NextResponse.json(
            { success: true, message: "Pengajuan lembur berhasil dihapus." },
            { headers: OVERTIME_NO_STORE_HEADERS },
        );
    } catch (err) {
        return mapOvertimeRouteError("OvertimeDELETE", err);
    }
}
