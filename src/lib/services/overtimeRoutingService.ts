import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";
import {
    resolveActiveAssignedManager,
    resolveActiveAssignedManagerId,
    type ActiveDirectManager,
} from "@/lib/services/leaveRoutingService";

type PrismaLikeClient = Prisma.TransactionClient | typeof prisma;

export { resolveActiveAssignedManager, resolveActiveAssignedManagerId, type ActiveDirectManager };

export interface DirectSubordinateSummary {
    id: string;
    employeeId: string;
    name: string;
    department: string | null;
    position: string | null;
}

/**
 * Mengambil daftar bawahan langsung yang aktif (`employees.manager_id === managerEmployeeId`, non-self)
 * untuk form Perintah Lembur oleh atasan.
 */
export async function getActiveDirectSubordinates(
    client: PrismaLikeClient,
    managerEmployeeId: string,
): Promise<DirectSubordinateSummary[]> {
    if (!managerEmployeeId || typeof client.employee?.findMany !== "function") {
        return [];
    }

    const rows = await client.employee.findMany({
        where: {
            managerId: managerEmployeeId,
            isActive: true,
            employeeId: { not: managerEmployeeId },
        },
        select: {
            id: true,
            employeeId: true,
            name: true,
            departmentRel: { select: { name: true } },
            positionRel: { select: { name: true } },
        },
        orderBy: { name: "asc" },
    });

    return rows.map((row) => ({
        id: row.id,
        employeeId: row.employeeId,
        name: row.name,
        department: row.departmentRel?.name ?? null,
        position: row.positionRel?.name ?? null,
    }));
}

/**
 * Sinkronisasi real-time `OvertimeRequest.assignedManagerId` untuk semua pengajuan lembur `pending`
 * milik satu karyawan ketika HR mengubah kolom Atasan Langsung (`employees.manager_id`).
 * Data historis (`approved` / `rejected`) tidak diubah agar jejak audit tetap utuh.
 */
export async function syncPendingOvertimeAssignedManager(
    client: PrismaLikeClient,
    employeeId: string,
    nextManagerId: string | null,
): Promise<number> {
    const delegate = (client as unknown as {
        overtimeRequest?: {
            updateMany?: (args: {
                where: Record<string, unknown>;
                data: Record<string, unknown>;
            }) => Promise<{ count: number }>;
        };
    }).overtimeRequest;

    if (!employeeId || !delegate || typeof delegate.updateMany !== "function") {
        return 0;
    }

    const safeManagerId = nextManagerId && nextManagerId !== employeeId ? nextManagerId : null;
    const result = await delegate.updateMany({
        where: {
            employeeId,
            status: "pending",
        },
        data: {
            assignedManagerId: safeManagerId,
        },
    });
    return result?.count ?? 0;
}

/**
 * Mengalihkan seluruh pengajuan lembur `pending` yang sedang menunggu persetujuan seorang atasan
 * ketika atasan tersebut dinonaktifkan (atau dialihkan ke atasan pengganti / HR).
 */
export async function reassignPendingOvertimesFromManager(
    client: PrismaLikeClient,
    oldManagerId: string,
    nextManagerId: string | null,
): Promise<number> {
    const delegate = (client as unknown as {
        overtimeRequest?: {
            updateMany?: (args: {
                where: Record<string, unknown>;
                data: Record<string, unknown>;
            }) => Promise<{ count: number }>;
        };
    }).overtimeRequest;

    if (!oldManagerId || !delegate || typeof delegate.updateMany !== "function") {
        return 0;
    }

    const result = await delegate.updateMany({
        where: {
            assignedManagerId: oldManagerId,
            status: "pending",
            ...(nextManagerId ? { employeeId: { not: nextManagerId } } : {}),
        },
        data: {
            assignedManagerId: nextManagerId ?? null,
        },
    });
    return result?.count ?? 0;
}
