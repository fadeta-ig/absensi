import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse, serverErrorResponse, validateBody } from "@/lib/middleware/apiGuard";
import { prisma } from "@/lib/prisma";
import { buildEmployeeLeaveBalance, countWorkingDaysAcrossRanges } from "@/lib/services/leaveBalanceService";
import { toDateString } from "@/lib/utils";
import { z } from "zod";

/**
 * Schema validasi untuk update profil mandiri karyawan.
 * Hanya phone — foto avatar dikelola HR (WIG001) via PUT /api/employees/[id]/avatar.
 * Strict: pengiriman field lain (mis. avatarUrl) ditolak 400.
 */
const profileUpdateSchema = z
    .object({
        phone: z.string().min(6, "Nomor HP minimal 6 digit").max(20, "Nomor HP terlalu panjang").optional(),
    })
    .strict();

export type ProfileUpdateBody = z.infer<typeof profileUpdateSchema>;

export async function GET() {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!session.employeeId) {
        return NextResponse.json({ error: "Akun ini tidak terhubung dengan data karyawan." }, { status: 403 });
    }

    try {
        const [employee, pendingAnnualRows] = await Promise.all([
            prisma.employee.findUnique({
                where: { employeeId: session.employeeId },
                select: {
                    id: true,
                    employeeId: true,
                    name: true,
                    email: true,
                    phone: true,
                    gender: true,
                    joinDate: true,
                    isActive: true,
                    avatarUrl: true,
                    totalLeave: true,
                    usedLeave: true,
                    departmentRel: { select: { name: true } },
                    divisionRel:   { select: { name: true } },
                    positionRel:   { select: { name: true } },
                    shift:         { select: { name: true } },
                    manager:       { select: { name: true, employeeId: true } },
                },
            }),
            prisma.leaveRequest.findMany({
                where: {
                    employeeId: session.employeeId,
                    type: "annual",
                    status: "pending",
                },
                select: {
                    startDate: true,
                    endDate: true,
                    workingDays: true,
                },
            }),
        ]);

        if (!employee) {
            return NextResponse.json({ error: "Data profil tidak ditemukan" }, { status: 404 });
        }

        const pendingAnnualDays = await countWorkingDaysAcrossRanges(
            employee.employeeId,
            (pendingAnnualRows ?? []).map((item) => ({
                startDate: item.startDate instanceof Date ? item.startDate.toISOString().split("T")[0] : toDateString(item.startDate),
                endDate: item.endDate instanceof Date ? item.endDate.toISOString().split("T")[0] : toDateString(item.endDate),
                workingDays: item.workingDays ?? null,
            })),
        );
        const leaveBalance = buildEmployeeLeaveBalance(employee.totalLeave, employee.usedLeave, pendingAnnualDays);

        return NextResponse.json(
            {
                id:           employee.id,
                employeeId:   employee.employeeId,
                name:         employee.name,
                email:        employee.email,
                phone:        employee.phone,
                gender:       employee.gender,
                joinDate:     employee.joinDate.toISOString(),
                isActive:     employee.isActive,
                avatarUrl:    employee.avatarUrl ?? null,
                role:         session.primaryRole,
                roles:        session.roles,
                totalLeave:   employee.totalLeave,
                usedLeave:    employee.usedLeave,
                leaveBalance,
                department:   employee.departmentRel?.name ?? "-",
                division:     employee.divisionRel?.name ?? "-",
                position:     employee.positionRel?.name ?? "-",
                shift:        employee.shift?.name ?? null,
                managerName:  employee.manager?.name ?? null,
                managerId:    employee.manager?.employeeId ?? null,
            },
            { headers: { "Cache-Control": "private, no-store" } },
        );
    } catch (err) {
        return serverErrorResponse("ProfileGET", err);
    }
}

export async function PUT(request: NextRequest) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!session.employeeId) {
        return NextResponse.json({ error: "Akun ini tidak terhubung dengan data karyawan." }, { status: 403 });
    }

    try {
        const result = await validateBody(request, profileUpdateSchema);
        if ("error" in result) return result.error;

        const { phone } = result.data;

        // Guard: Karyawan hanya bisa update data dirinya sendiri (phone saja).
        const updated = await prisma.employee.update({
            where: { employeeId: session.employeeId },
            data: {
                ...(phone !== undefined && { phone }),
            },
            select: {
                employeeId: true,
                phone: true,
                avatarUrl: true,
            },
        });

        return NextResponse.json({
            success: true,
            message: "Profil berhasil diperbarui",
            data: updated,
        });
    } catch (err) {
        return serverErrorResponse("ProfilePUT", err);
    }
}