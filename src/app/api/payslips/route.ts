import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse, forbiddenResponse, serverErrorResponse, validateBody } from "@/lib/middleware/apiGuard";
import { payslipCreateSchema } from "@/lib/validations/validationSchemas";
import { getPayslips, createPayslip, deletePayslip } from "@/lib/services/payslipService";
import { actorFromSession, logAction } from "@/lib/services/auditService";
import { canManageHr } from "@/lib/permissions";
import logger from "@/lib/logger";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

export async function GET() {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();

    try {
        if (canManageHr(session)) {
            const payslips = await getPayslips();
            return NextResponse.json(payslips, { headers: NO_STORE_HEADERS });
        }

        if (!session.employeeId) return forbiddenResponse();
        const payslips = await getPayslips(session.employeeId);
        return NextResponse.json(payslips, { headers: NO_STORE_HEADERS });
    } catch (err) {
        return serverErrorResponse("PayslipsGET", err);
    }
}

export async function POST(request: NextRequest) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!canManageHr(session)) return forbiddenResponse();

    try {
        const result = await validateBody(request, payslipCreateSchema);
        if ("error" in result) return result.error;
        const body = result.data;

        const payslip = await createPayslip({
            ...body,
            issuedDate: new Date().toISOString(),
        });

        await logAction("CREATE", "PAYSLIP", actorFromSession(session), payslip.id, {
            period: body.period,
            periodStart: payslip.periodStart,
            periodEnd: payslip.periodEnd,
            workingDays: payslip.workingDays,
            targetEmployee: payslip.employeeId,
        });
        logger.info("Payslip issued", { targetEmployee: payslip.employeeId, issuedBy: session.username });
        return NextResponse.json(payslip, { status: 201 });
    } catch (err) {
        if ((err as { code?: string })?.code === "P2002") {
            return NextResponse.json(
                { error: "Slip gaji untuk karyawan dan periode ini sudah diterbitkan." },
                { status: 409 }
            );
        }
        return serverErrorResponse("PayslipsPOST", err);
    }
}

export async function DELETE(request: NextRequest) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!canManageHr(session)) return forbiddenResponse();

    try {
        const { searchParams } = new URL(request.url);
        const id = searchParams.get("id");
        if (!id) {
            return NextResponse.json({ error: "ID payslip diperlukan." }, { status: 400 });
        }

        const deleted = await deletePayslip(id);
        if (!deleted) {
            return NextResponse.json({ error: "Slip gaji tidak ditemukan." }, { status: 404 });
        }

        await logAction("DELETE", "PAYSLIP", actorFromSession(session), id);
        logger.info("Payslip deleted", { id, deletedBy: session.username });
        return NextResponse.json({ success: true, message: "Slip gaji berhasil dihapus." });
    } catch (err) {
        return serverErrorResponse("PayslipsDELETE", err);
    }
}
