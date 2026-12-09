import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse, forbiddenResponse, validateBody } from "@/lib/middleware/apiGuard";
import {
    getLeaveRequests,
    getEmployeeLeaveBalance,
    createLeaveRequest,
    createLeaveRequestsBatch,
    updateLeaveRequest,
    updateLeaveRequestsBulk,
    acknowledgeLeaveRequestsByHr,
    deleteLeaveRequest,
    hasEmployeeAttendanceOnDate,
    resolveLeaveAttachmentLimitBytes,
    type LeaveDecisionAuthContext,
} from "@/lib/services/leaveService";
import { toWIBDateString } from "@/lib/timezone";
import { leaveDeleteSchema, leaveRequestSchema, leaveUpdateSchema } from "@/lib/validations/validationSchemas";
import { prisma } from "@/lib/prisma";
import { actorFromSession, logAction } from "@/lib/services/auditService";
import logger from "@/lib/logger";
import { validateLeaveDateRange } from "@/lib/services/leaveDateRange";
import { canManageHr } from "@/lib/permissions";
import { resolveActiveAssignedManager } from "@/lib/services/leaveRoutingService";
import { notifyLeaveDecided, notifyLeaveSubmitted } from "@/lib/services/leaveNotify";
import { formatLeavePeriodShort, LEAVE_NO_STORE_HEADERS, mapLeaveRouteError } from "@/lib/services/leaveRouteHelpers";

export async function GET(request: NextRequest) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();

    try {
        const withBalance = request?.nextUrl?.searchParams.get("withBalance") === "1";
        if (withBalance) {
            if (!session.employeeId) return forbiddenResponse();
            const todayWib = toWIBDateString();
            const [leaves, limitBytes, directManager, hasAttendanceToday] = await Promise.all([
                getLeaveRequests(session.employeeId),
                typeof resolveLeaveAttachmentLimitBytes === "function"
                    ? resolveLeaveAttachmentLimitBytes()
                    : Promise.resolve(2 * 1024 * 1024),
                resolveActiveAssignedManager(prisma, session.employeeId).catch(() => null),
                typeof hasEmployeeAttendanceOnDate === "function"
                    ? hasEmployeeAttendanceOnDate(session.employeeId, todayWib).catch(() => false)
                    : Promise.resolve(false),
            ]);
            // Pakai ulang leaveBalance yang sudah dihitung getLeaveRequests bila tersedia (bebas hitung ulang).
            const balance = leaves[0]?.leaveBalance ?? await getEmployeeLeaveBalance(session.employeeId, leaves);
            const maxAttachmentMb = Number((limitBytes / (1024 * 1024)).toFixed(1));
            return NextResponse.json(
                { leaves, balance, maxAttachmentMb, directManager, hasAttendanceToday, todayWib },
                { headers: LEAVE_NO_STORE_HEADERS },
            );
        }

        if (canManageHr(session) || session.role === "hr") {
            const leaves = await getLeaveRequests();
            return NextResponse.json(leaves, { headers: LEAVE_NO_STORE_HEADERS });
        }
        if (!session.employeeId) return forbiddenResponse();

        const leaves = await getLeaveRequests(session.employeeId);
        return NextResponse.json(leaves, { headers: LEAVE_NO_STORE_HEADERS });
    } catch (err) {
        return mapLeaveRouteError("LeaveGET", err);
    }
}

export async function POST(request: NextRequest) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!session.employeeId) return forbiddenResponse();

    try {
        const result = await validateBody(request, leaveRequestSchema);
        if ("error" in result) return result.error;
        const body = result.data;

        // Mode tanggal lepas (discrete batch): 1 tanggal = 1 LeaveRequest single-day, 1 bukti dipakai bersama
        if (Array.isArray(body.dates) && body.dates.length > 0) {
            if (body.type === "maternity" || body.type === "paternity") {
                return NextResponse.json(
                    { error: "Cuti Melahirkan dan Cuti Ayah harus menggunakan rentang tanggal mulai dan selesai." },
                    { status: 400 }
                );
            }

            const createdLeaves = await createLeaveRequestsBatch({
                employeeId: session.employeeId,
                type: body.type,
                dates: body.dates,
                reason: body.reason,
                status: "pending",
                attachment: body.attachment ?? null,
                anchorDate: body.anchorDate ?? null,
            });

            logger.info("Leave request batch created", {
                employeeId: session.employeeId,
                count: createdLeaves.length,
                type: body.type,
            });

            const actor = actorFromSession(session);
            await Promise.allSettled(
                createdLeaves.map((item) =>
                    logAction(
                        "CREATE_LEAVE",
                        "LEAVE_REQUEST",
                        actor,
                        item.id,
                        { type: item.type, startDate: item.startDate, endDate: item.endDate, batchSize: createdLeaves.length }
                    ).catch((e) => logger.error("Gagal mencatat audit log", { error: e }))
                )
            );

            if (createdLeaves.length > 0) {
                const first = createdLeaves[0];
                const last = createdLeaves[createdLeaves.length - 1];
                void notifyLeaveSubmitted({
                    leaveId: first.id,
                    employeeName: session.name ?? session.username,
                    type: body.type,
                    periodLabel: formatLeavePeriodShort(first.startDate, last.endDate),
                    assignedManagerId: first.assignedManagerId ?? null,
                    batchCount: createdLeaves.length,
                }).catch(() => undefined);
            }

            return NextResponse.json({ created: createdLeaves, count: createdLeaves.length }, { status: 201 });
        }

        const startDate = body.startDate!;
        const endDate = body.endDate!;

        // Custom Validation Rule: Maternity & Paternity Leave (inclusive calendar days)
        if (body.type === "maternity" || body.type === "paternity") {
            const rangeCheck = validateLeaveDateRange(startDate, endDate);
            if (!rangeCheck.success) {
                return NextResponse.json({ error: rangeCheck.message }, { status: 400 });
            }

            const employeeData = await prisma.employee.findUnique({
                where: { employeeId: session.employeeId },
                select: { gender: true },
            });

            if (body.type === "maternity") {
                if (employeeData?.gender !== "Perempuan") {
                    return NextResponse.json({ error: "Cuti Melahirkan hanya berlaku untuk karyawan perempuan." }, { status: 400 });
                }
                if (rangeCheck.calendarDays < 90) {
                    return NextResponse.json({ error: "Cuti Melahirkan minimal 90 hari kalender." }, { status: 400 });
                }
            } else {
                if (employeeData?.gender !== "Laki-Laki") {
                    return NextResponse.json({ error: "Cuti Ayah hanya berlaku untuk karyawan laki-laki." }, { status: 400 });
                }
                if (rangeCheck.calendarDays > 3) {
                    return NextResponse.json({ error: "Cuti Ayah (mendampingi istri melahirkan) maksimal 3 hari kalender." }, { status: 400 });
                }
            }
        }

        // Saldo annual divalidasi satu kali di service memakai roster efektif
        // per tanggal. Jangan hitung ulang memakai employee.shiftId saat ini.
        const leave = await createLeaveRequest({
            type: body.type,
            startDate,
            endDate,
            reason: body.reason,
            attachment: body.attachment ?? undefined,
            employeeId: session.employeeId,
            status: "pending",
            createdAt: new Date().toISOString(),
        });

        logger.info("Leave request created", { employeeId: session.employeeId, leaveId: leave.id });

        // Audit Trail Injection
        await logAction(
            "CREATE_LEAVE",
            "LEAVE_REQUEST",
            actorFromSession(session),
            leave.id,
            { type: body.type, startDate, endDate, assignedManagerId: leave.assignedManagerId ?? null }
        ).catch(e => logger.error("Gagal mencatat audit log", { error: e }));

        void notifyLeaveSubmitted({
            leaveId: leave.id,
            employeeName: session.name ?? session.username,
            type: body.type,
            periodLabel: formatLeavePeriodShort(startDate, endDate),
            assignedManagerId: leave.assignedManagerId ?? null,
        }).catch(() => undefined);

        return NextResponse.json(leave, { status: 201 });
    } catch (err) {
        return mapLeaveRouteError("LeavePOST", err);
    }
}

export async function PUT(request: NextRequest) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!canManageHr(session) && session.role !== "hr") return forbiddenResponse();

    try {
        const result = await validateBody(request, leaveUpdateSchema);
        if ("error" in result) return result.error;

        const actor = actorFromSession(session);
        const hrAuthContext: LeaveDecisionAuthContext = {
            mode: "hr",
            userId: session.userId,
            displayName: session.name ?? session.username,
        };

        // Mode HR Mengetahui: tandai cuti yang sudah diputuskan atasan sebagai diketahui HR
        if (result.data.action === "acknowledge") {
            const targetIds = Array.isArray(result.data.ids) && result.data.ids.length > 0
                ? result.data.ids
                : result.data.id
                    ? [result.data.id]
                    : [];
            const outcome = await acknowledgeLeaveRequestsByHr(targetIds, actor);

            logger.info("HR acknowledged leave requests", {
                acknowledgedBy: session.username,
                acknowledgedCount: outcome.acknowledgedCount,
            });

            if (outcome.acknowledgedCount > 0 && outcome.ids.length > 0) {
                await Promise.allSettled(
                    outcome.ids.map((itemId) =>
                        logAction(
                            "ACKNOWLEDGE_LEAVE_HR",
                            "LEAVE_REQUEST",
                            actor,
                            itemId,
                            { acknowledgedBy: session.username },
                        ).catch((e) => logger.error("Gagal mencatat audit log", { error: e })),
                    ),
                );
            }

            return NextResponse.json(outcome);
        }

        if (Array.isArray(result.data.ids) && result.data.ids.length > 0) {
            const bulkStatus = result.data.status as "approved" | "rejected";
            const outcome = await updateLeaveRequestsBulk(
                result.data.ids,
                bulkStatus,
                actor,
                hrAuthContext,
                result.data.decisionNote ?? undefined,
            );

            logger.info("Leave requests bulk updated", {
                updatedBy: session.username,
                status: bulkStatus,
                succeededCount: outcome.succeededIds.length,
                failedCount: outcome.failed.length,
            });

            await Promise.allSettled(
                outcome.succeededIds.map((itemId) =>
                    logAction(
                        `UPDATE_LEAVE_${bulkStatus.toUpperCase()}`,
                        "LEAVE_REQUEST",
                        actor,
                        itemId,
                        { status: bulkStatus, bulk: true, decisionNote: result.data.decisionNote ?? null }
                    ).catch((e) => logger.error("Gagal mencatat audit log", { error: e }))
                )
            );

            if (outcome.updated.length > 0) {
                await Promise.allSettled(
                    outcome.updated.map((item) =>
                        notifyLeaveDecided({
                            leaveId: item.id,
                            employeeId: item.employeeId,
                            employeeName: item.employeeId,
                            type: item.type,
                            periodLabel: formatLeavePeriodShort(item.startDate, item.endDate),
                            status: bulkStatus,
                            decidedByName: session.name ?? "Admin HR",
                            decisionNote: result.data.decisionNote ?? null,
                            hadAssignedManager: false,
                        }),
                    ),
                );
            }

            return NextResponse.json(outcome);
        }

        const { id, action: _omitAction, ...data } = result.data as { id: string; action?: string } & Record<string, unknown>;
        void _omitAction;

        const updated = await updateLeaveRequest(id, data, actor, hrAuthContext);
        if (!updated) {
            return NextResponse.json({ error: "Permohonan cuti tidak ditemukan." }, { status: 404 });
        }

        logger.info("Leave request updated", { leaveId: id, updatedBy: session.username, status: data.status });

        // Audit Trail Injection
        await logAction(
            `UPDATE_LEAVE_${typeof data.status === 'string' ? data.status.toUpperCase() : 'UNKNOWN'}`,
            "LEAVE_REQUEST",
            actor,
            id,
            data
        ).catch(e => logger.error("Gagal mencatat audit log", { error: e }));

        if (data.status === "approved" || data.status === "rejected") {
            void notifyLeaveDecided({
                leaveId: updated.id,
                employeeId: updated.employeeId,
                employeeName: updated.employeeId,
                type: updated.type,
                periodLabel: formatLeavePeriodShort(updated.startDate, updated.endDate),
                status: data.status,
                decidedByName: session.name ?? "Admin HR",
                decisionNote: typeof data.decisionNote === "string" ? data.decisionNote : null,
                hadAssignedManager: false,
            }).catch(() => undefined);
        }

        return NextResponse.json(updated);
    } catch (err: unknown) {
        return mapLeaveRouteError("LeavePUT", err);
    }
}

export async function DELETE(request: NextRequest) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!canManageHr(session)) return forbiddenResponse();

    try {
        const queryId = request.nextUrl?.searchParams.get("id");
        const result = queryId !== null
            ? await validateBody(request, leaveDeleteSchema, { id: queryId })
            : await validateBody(request, leaveDeleteSchema);
        if ("error" in result) return result.error;

        const actor = actorFromSession(session);
        const deletedResult = await deleteLeaveRequest(result.data.id, actor);
        if (!deletedResult) {
            return NextResponse.json({ error: "Permohonan cuti tidak ditemukan." }, { status: 404 });
        }

        logger.info("Leave request hard deleted", {
            leaveId: deletedResult.deleted.id,
            employeeId: deletedResult.deleted.employeeId,
            type: deletedResult.deleted.type,
            status: deletedResult.deleted.status,
            restoredAnnualDays: deletedResult.restoredAnnualDays,
            deletedBy: session.username,
        });

        await logAction(
            "DELETE_LEAVE",
            "LEAVE_REQUEST",
            actor,
            deletedResult.deleted.id,
            {
                employeeId: deletedResult.deleted.employeeId,
                type: deletedResult.deleted.type,
                status: deletedResult.deleted.status,
                startDate: deletedResult.deleted.startDate,
                endDate: deletedResult.deleted.endDate,
                reason: deletedResult.deleted.reason,
                restoredAnnualDays: deletedResult.restoredAnnualDays,
                employeeQuotaAfter: deletedResult.employeeQuota,
            }
        ).catch((e) => logger.error("Gagal mencatat audit log", { error: e }));

        return NextResponse.json(deletedResult);
    } catch (err: unknown) {
        return mapLeaveRouteError("LeaveDELETE", err);
    }
}
