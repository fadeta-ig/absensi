import { timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import logger from "@/lib/logger";
import { logAction, SYSTEM_ACTOR } from "@/lib/services/auditService";
import { currentLeavePeriodYear } from "@/lib/services/leaveBalanceService";

function isValidBearerToken(header: string | null, secret: string): boolean {
    if (!header) return false;
    const expected = Buffer.from(`Bearer ${secret}`, "utf8");
    const received = Buffer.from(header, "utf8");
    if (expected.length !== received.length) return false;
    return timingSafeEqual(expected, received);
}

/**
 * Endpoint for cron job to reset usedLeave to 0 every year (e.g., January 1st).
 * Must be called with a valid CRON_SECRET authorization header.
 */
export async function GET(req: Request) {
    const authHeader = req.headers.get("authorization");
    const cronSecret = process.env.CRON_SECRET;

    if (!cronSecret) {
        logger.error("[Cron] CRON_SECRET not configured.");
        return NextResponse.json({ error: "Configuration Error" }, { status: 500 });
    }

    if (!isValidBearerToken(authHeader, cronSecret)) {
        logger.warn("[Cron] Unauthorized reset-leave attempt.", {
            userAgent: req.headers.get("user-agent") ?? "unknown",
        });
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    try {
        const periodYear = currentLeavePeriodYear();
        const result = await prisma.$transaction(async (tx) => {
            const employeesToReset = await tx.employee.findMany({
                where: { isActive: true, usedLeave: { not: 0 } },
                select: { employeeId: true, totalLeave: true, usedLeave: true },
            });

            if (employeesToReset.length === 0) {
                return { updatedCount: 0, ledgerCount: 0 };
            }

            const ledgerRows = employeesToReset.map((emp) => ({
                employeeId: emp.employeeId,
                leaveRequestId: null,
                entryType: "ANNUAL_RESET" as const,
                periodYear,
                entitlementBefore: emp.totalLeave,
                entitlementAfter: emp.totalLeave,
                usedBefore: emp.usedLeave,
                usedAfter: 0,
                deltaDays: emp.usedLeave,
                note: `Reset tahunan otomatis periode ${periodYear} (terpakai ${emp.usedLeave} hari direset menjadi 0).`,
                actorUserId: null,
                actorIdentifier: SYSTEM_ACTOR.identifier,
            }));

            await tx.leaveBalanceLedger.createMany({ data: ledgerRows });

            const updated = await tx.employee.updateMany({
                where: { isActive: true, usedLeave: { not: 0 } },
                data: { usedLeave: 0 },
            });

            return { updatedCount: updated.count, ledgerCount: ledgerRows.length };
        });

        logger.info("[Cron] Successfully reset leave balance for active employees", result);

        // Audit log for this automated action
        await logAction("RESET_LEAVE_BALANCE", "Employee", SYSTEM_ACTOR, undefined, {
            updatedCount: result.updatedCount,
            ledgerCount: result.ledgerCount,
            periodYear,
        });

        return NextResponse.json({
            success: true,
            message: "Leave balances reset successfully",
            updatedCount: result.updatedCount,
            ledgerCount: result.ledgerCount,
        });
    } catch (error) {
        logger.error("[Cron] Failed to reset leave balances", { error });
        return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
    }
}
