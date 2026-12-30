import { NextRequest, NextResponse } from "next/server";
import {
    requireAuth,
    unauthorizedResponse,
    forbiddenResponse,
    validateBody,
    serverErrorResponse,
} from "@/lib/middleware/apiGuard";
import { canManageHr } from "@/lib/permissions";
import { actorFromSession, logAction } from "@/lib/services/auditService";
import {
    attendancePenaltyConfigSchema,
    getAttendancePenaltyConfig,
    saveAttendancePenaltyConfig,
} from "@/lib/services/payrollSettingsService";
import logger from "@/lib/logger";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

export async function GET() {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!canManageHr(session)) return forbiddenResponse();

    try {
        const config = await getAttendancePenaltyConfig();
        return NextResponse.json(config, { headers: NO_STORE_HEADERS });
    } catch (err) {
        return serverErrorResponse("MasterPayrollSettingsGET", err);
    }
}

export async function PUT(request: NextRequest) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!canManageHr(session)) return forbiddenResponse();

    try {
        const result = await validateBody(request, attendancePenaltyConfigSchema);
        if ("error" in result) return result.error;

        const saved = await saveAttendancePenaltyConfig(result.data, session.userId);
        await logAction("UPDATE_PAYROLL_PENALTY_SETTINGS", "AppSetting", actorFromSession(session), "payroll.attendance_penalty", {
            mode: saved.mode,
            fixedAmountPerDay: saved.fixedAmountPerDay,
            excludeNationalHolidays: saved.excludeNationalHolidays,
            exemptLeaveTypes: saved.exemptLeaveTypes,
            componentName: saved.componentName,
            overrideCount: Object.keys(saved.employeeOverrides).length,
        });

        logger.info("Payroll attendance penalty settings updated", {
            mode: saved.mode,
            fixedAmountPerDay: saved.fixedAmountPerDay,
            updatedBy: session.username,
        });

        return NextResponse.json(saved, { headers: NO_STORE_HEADERS });
    } catch (err) {
        return serverErrorResponse("MasterPayrollSettingsPUT", err);
    }
}
