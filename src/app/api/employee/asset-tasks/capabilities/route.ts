import { NextResponse } from "next/server";
import {
    forbiddenResponse,
    requireAuth,
    serverErrorResponse,
    unauthorizedResponse,
} from "@/lib/middleware/apiGuard";
import { PERMISSIONS } from "@/lib/permissions";
import { getEmployeeAssetTaskCapabilities } from "@/lib/services/assetTicketService";

/**
 * GET /api/employee/asset-tasks/capabilities
 * Cek ringan apakah karyawan pernah/sedang menerima delegasi tiket aset dari WIG002
 * untuk gating otomatis menu "Penanganan Aset" di sidebar & AllMenusSheet.
 */
export async function GET() {
    try {
        const session = await requireAuth();
        if (!session) return unauthorizedResponse();
        if (!session.employeeId || !session.permissions.includes(PERMISSIONS.EMPLOYEE_SELF)) {
            return forbiddenResponse();
        }

        const data = await getEmployeeAssetTaskCapabilities(session.employeeId);
        return NextResponse.json(
            { success: true, data },
            { headers: { "Cache-Control": "private, no-store" } }
        );
    } catch (err) {
        return serverErrorResponse("EmployeeAssetTasksCapabilitiesGET", err);
    }
}
