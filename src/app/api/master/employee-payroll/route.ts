import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
    requireAuth,
    unauthorizedResponse,
    forbiddenResponse,
    validateBody,
    serverErrorResponse,
} from "@/lib/middleware/apiGuard";
import { prisma } from "@/lib/prisma";
import { canManageHr } from "@/lib/permissions";
import { actorFromSession, logAction } from "@/lib/services/auditService";
import {
    employeePenaltyOverrideSchema,
    getAttendancePenaltyConfig,
    setEmployeePenaltyOverride,
} from "@/lib/services/payrollSettingsService";
import logger from "@/lib/logger";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

const updateEmployeePayrollSchema = z.object({
    employeeId: z.string().trim().min(1, "ID karyawan wajib diisi"),
    basicSalary: z.number().min(0, "Gaji pokok tidak boleh negatif").max(10_000_000_000, "Gaji pokok terlalu besar"),
    payrollComponents: z.array(
        z.object({
            componentId: z.string().min(1, "Komponen wajib dipilih"),
            amount: z.number().min(0, "Nominal tidak boleh negatif").max(10_000_000_000, "Nominal terlalu besar"),
        })
    ).default([]),
    penaltyOverride: employeePenaltyOverrideSchema.nullable().optional(),
});

export async function GET() {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!canManageHr(session)) return forbiddenResponse();

    try {
        const [employees, components, penaltyConfig] = await Promise.all([
            prisma.employee.findMany({
                where: { isActive: true },
                orderBy: { name: "asc" },
                select: {
                    id: true,
                    employeeId: true,
                    name: true,
                    basicSalary: true,
                    departmentRel: { select: { id: true, name: true } },
                    divisionRel: { select: { id: true, name: true } },
                    positionRel: { select: { id: true, name: true } },
                    shift: { select: { id: true, name: true } },
                    payrollComponents: {
                        select: {
                            id: true,
                            componentId: true,
                            amount: true,
                            component: {
                                select: {
                                    id: true,
                                    name: true,
                                    type: true,
                                    defaultAmount: true,
                                    isActive: true,
                                },
                            },
                        },
                    },
                },
            }),
            prisma.payrollComponent.findMany({
                orderBy: [{ type: "asc" }, { name: "asc" }],
            }),
            getAttendancePenaltyConfig(),
        ]);

        const serialized = employees.map((emp) => ({
            id: emp.id,
            employeeId: emp.employeeId,
            name: emp.name,
            department: emp.departmentRel?.name || "-",
            division: emp.divisionRel?.name || "-",
            position: emp.positionRel?.name || "-",
            shiftName: emp.shift?.name || "-",
            basicSalary: emp.basicSalary || 0,
            payrollComponents: emp.payrollComponents,
            penaltyOverride: penaltyConfig.employeeOverrides[emp.employeeId] ?? null,
        }));

        return NextResponse.json(
            { employees: serialized, components, penaltyConfig },
            { headers: NO_STORE_HEADERS }
        );
    } catch (err) {
        return serverErrorResponse("MasterEmployeePayrollGET", err);
    }
}

export async function PUT(request: NextRequest) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!canManageHr(session)) return forbiddenResponse();

    try {
        const result = await validateBody(request, updateEmployeePayrollSchema);
        if ("error" in result) return result.error;
        const { employeeId, basicSalary, payrollComponents, penaltyOverride } = result.data;

        const existingEmployee = await prisma.employee.findUnique({
            where: { employeeId },
            select: { id: true, employeeId: true, name: true, basicSalary: true },
        });
        if (!existingEmployee) {
            return NextResponse.json({ error: "Karyawan tidak ditemukan." }, { status: 404 });
        }

        // Deduplikasi componentId bila user menambahkan komponen sama dua kali (pakai entri terakhir)
        const dedupedMap = new Map<string, number>();
        for (const item of payrollComponents) {
            dedupedMap.set(item.componentId, Math.round(item.amount));
        }
        const uniqueComponentIds = Array.from(dedupedMap.keys());

        if (uniqueComponentIds.length > 0) {
            const foundComponents = await prisma.payrollComponent.findMany({
                where: { id: { in: uniqueComponentIds } },
                select: { id: true },
            });
            if (foundComponents.length !== uniqueComponentIds.length) {
                return NextResponse.json(
                    { error: "Terdapat komponen gaji yang tidak ditemukan di Master Payroll." },
                    { status: 400 }
                );
            }
        }

        const updatedEmployee = await prisma.$transaction(async (tx) => {
            return tx.employee.update({
                where: { employeeId },
                data: {
                    basicSalary: Math.round(basicSalary),
                    payrollComponents: {
                        deleteMany: {},
                        create: uniqueComponentIds.map((componentId) => ({
                            componentId,
                            amount: dedupedMap.get(componentId) ?? 0,
                        })),
                    },
                },
                select: {
                    id: true,
                    employeeId: true,
                    name: true,
                    basicSalary: true,
                    departmentRel: { select: { name: true } },
                    divisionRel: { select: { name: true } },
                    positionRel: { select: { name: true } },
                    shift: { select: { name: true } },
                    payrollComponents: {
                        select: {
                            id: true,
                            componentId: true,
                            amount: true,
                            component: {
                                select: {
                                    id: true,
                                    name: true,
                                    type: true,
                                    defaultAmount: true,
                                    isActive: true,
                                },
                            },
                        },
                    },
                },
            });
        });

        let updatedPenaltyConfig = await getAttendancePenaltyConfig();
        if (penaltyOverride !== undefined) {
            updatedPenaltyConfig = await setEmployeePenaltyOverride(
                employeeId,
                penaltyOverride,
                session.userId
            );
        }

        await logAction("UPDATE_EMPLOYEE_PAYROLL", "Employee", actorFromSession(session), updatedEmployee.id, {
            employeeId,
            previousBasicSalary: existingEmployee.basicSalary,
            newBasicSalary: updatedEmployee.basicSalary,
            componentCount: updatedEmployee.payrollComponents.length,
            hasPenaltyOverride: Boolean(updatedPenaltyConfig.employeeOverrides[employeeId]),
        });

        logger.info("Employee payroll updated from Master Payroll", {
            employeeId,
            componentCount: updatedEmployee.payrollComponents.length,
            updatedBy: session.username,
        });

        return NextResponse.json({
            id: updatedEmployee.id,
            employeeId: updatedEmployee.employeeId,
            name: updatedEmployee.name,
            department: updatedEmployee.departmentRel?.name || "-",
            division: updatedEmployee.divisionRel?.name || "-",
            position: updatedEmployee.positionRel?.name || "-",
            shiftName: updatedEmployee.shift?.name || "-",
            basicSalary: updatedEmployee.basicSalary,
            payrollComponents: updatedEmployee.payrollComponents,
            penaltyOverride: updatedPenaltyConfig.employeeOverrides[employeeId] ?? null,
        });
    } catch (err) {
        return serverErrorResponse("MasterEmployeePayrollPUT", err);
    }
}
