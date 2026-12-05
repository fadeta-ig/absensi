import { PrismaClient } from "@prisma/client";
import { countWorkingDaysForEmployee } from "../src/lib/services/shiftAssignmentService";
import { toWIBDateString } from "../src/lib/timezone";
import { toDateString } from "../src/lib/utils";

/**
 * Idempotent backfill script for Leave Balance SSoT:
 * 1. Populates `leave_requests.working_days` where NULL using the effective dated shift roster.
 * 2. Inserts a single `OPENING_BALANCE` baseline entry per employee in `leave_balance_ledgers`
 *    if none exists yet for the current WIB year.
 *
 * Strictly non-destructive: NEVER modifies `employees.total_leave` or `employees.used_leave`.
 */
export async function backfillLeaveBalanceLedger(client?: PrismaClient) {
    const ownsClient = !client;
    const prisma = client ?? new PrismaClient();
    const currentYear = Number(toWIBDateString(new Date()).slice(0, 4));

    try {
        // 1. Backfill LeaveRequest.workingDays where null
        const unbackfilledLeaves = await prisma.leaveRequest.findMany({
            where: { workingDays: null },
            select: { id: true, employeeId: true, type: true, startDate: true, endDate: true },
        });

        let updatedLeavesCount = 0;
        for (const leave of unbackfilledLeaves) {
            const startStr = toDateString(leave.startDate);
            const endStr = toDateString(leave.endDate);

            let days = 0;
            if (leave.type === "maternity" || leave.type === "paternity") {
                const startMs = Date.parse(`${startStr}T00:00:00.000Z`);
                const endMs = Date.parse(`${endStr}T00:00:00.000Z`);
                days = Number.isFinite(startMs) && Number.isFinite(endMs) && endMs >= startMs
                    ? Math.floor((endMs - startMs) / 86_400_000) + 1
                    : 1;
            } else {
                days = await countWorkingDaysForEmployee(prisma, leave.employeeId, startStr, endStr);
            }

            await prisma.leaveRequest.update({
                where: { id: leave.id },
                data: { workingDays: days },
            });
            updatedLeavesCount += 1;
        }

        // 2. Backfill OPENING_BALANCE ledger baseline per employee (idempotent)
        const employees = await prisma.employee.findMany({
            select: { employeeId: true, totalLeave: true, usedLeave: true },
        });

        const existingOpenings = await prisma.leaveBalanceLedger.findMany({
            where: { entryType: "OPENING_BALANCE", periodYear: currentYear },
            select: { employeeId: true },
        });
        const existingSet = new Set(existingOpenings.map((row) => row.employeeId));

        const ledgerToCreate = employees
            .filter((emp) => !existingSet.has(emp.employeeId))
            .map((emp) => ({
                employeeId: emp.employeeId,
                leaveRequestId: null,
                entryType: "OPENING_BALANCE" as const,
                periodYear: currentYear,
                entitlementBefore: emp.totalLeave,
                entitlementAfter: emp.totalLeave,
                usedBefore: emp.usedLeave,
                usedAfter: emp.usedLeave,
                deltaDays: Math.max(0, emp.totalLeave - emp.usedLeave),
                note: `Saldo awal baseline periode ${currentYear} (kuota ${emp.totalLeave} hari, terpakai ${emp.usedLeave} hari).`,
                actorUserId: null,
                actorIdentifier: "SYSTEM_BACKFILL",
            }));

        if (ledgerToCreate.length > 0) {
            await prisma.leaveBalanceLedger.createMany({ data: ledgerToCreate });
        }

        // 3. Backfill assignedManagerId for any pending leave requests whose employee has an active direct manager
        const pendingWithoutManager = await prisma.leaveRequest.findMany({
            where: { status: "pending", assignedManagerId: null },
            select: {
                id: true,
                employeeId: true,
                employee: {
                    select: {
                        managerId: true,
                        manager: { select: { employeeId: true, isActive: true } },
                    },
                },
            },
        });

        let syncedPendingManagers = 0;
        for (const pending of pendingWithoutManager) {
            const mgr = pending.employee?.manager;
            if (mgr && mgr.isActive && mgr.employeeId !== pending.employeeId) {
                await prisma.leaveRequest.update({
                    where: { id: pending.id },
                    data: { assignedManagerId: mgr.employeeId },
                });
                syncedPendingManagers += 1;
            }
        }

        console.log(
            `[backfillLeaveBalanceLedger] Done: workingDays backfilled=${updatedLeavesCount}, opening ledger rows inserted=${ledgerToCreate.length}, pending assignedManagerId synced=${syncedPendingManagers} (total employees=${employees.length}, year=${currentYear}).`,
        );

        return {
            updatedLeavesCount,
            insertedLedgerCount: ledgerToCreate.length,
            syncedPendingManagers,
            totalEmployees: employees.length,
            periodYear: currentYear,
        };
    } finally {
        if (ownsClient) {
            await prisma.$disconnect();
        }
    }
}

const isDirectExecution =
    typeof process !== "undefined" &&
    process.argv[1]?.replace(/\\/g, "/").endsWith("prisma/backfillLeaveBalanceLedger.ts");

if (isDirectExecution) {
    backfillLeaveBalanceLedger().catch((error) => {
        console.error("[backfillLeaveBalanceLedger] Failed:", error);
        process.exit(1);
    });
}
