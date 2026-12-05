import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";

type PrismaLikeClient = Prisma.TransactionClient | typeof prisma;

export interface ActiveDirectManager {
    employeeId: string;
    name: string;
}

/**
 * Mengambil atasan langsung aktif (`employees.manager_id`) milik karyawan.
 * Mengembalikan `null` jika karyawan belum memiliki atasan langsung, menunjuk diri sendiri,
 * atau atasan langsungnya berstatus nonaktif (sehingga fallback persetujuan langsung ke HR).
 */
export async function resolveActiveAssignedManager(
    client: PrismaLikeClient,
    employeeId: string,
): Promise<ActiveDirectManager | null> {
    if (!employeeId || typeof client.employee?.findUnique !== "function") {
        return null;
    }

    const row = await client.employee.findUnique({
        where: { employeeId },
        select: {
            managerId: true,
            manager: {
                select: {
                    employeeId: true,
                    name: true,
                    isActive: true,
                },
            },
        },
    });

    const mgr = (row as {
        managerId?: string | null;
        manager?: { employeeId: string; name: string; isActive: boolean } | null;
    } | null)?.manager;

    if (!mgr || !mgr.isActive || mgr.employeeId === employeeId) {
        return null;
    }

    return {
        employeeId: mgr.employeeId,
        name: mgr.name,
    };
}

export async function resolveActiveAssignedManagerId(
    client: PrismaLikeClient,
    employeeId: string,
): Promise<string | null> {
    const manager = await resolveActiveAssignedManager(client, employeeId);
    return manager?.employeeId ?? null;
}

/**
 * Sinkronisasi real-time `LeaveRequest.assignedManagerId` untuk semua pengajuan berstatus `pending`
 * milik satu karyawan ketika HR mengubah kolom Atasan Langsung (`employees.manager_id`).
 * Data historis (`approved` / `rejected`) tidak diubah agar jejak audit tetap utuh.
 */
export async function syncPendingLeaveAssignedManager(
    client: PrismaLikeClient,
    employeeId: string,
    nextManagerId: string | null,
): Promise<number> {
    const delegate = (client as unknown as {
        leaveRequest?: {
            updateMany?: (args: {
                where: Record<string, unknown>;
                data: Record<string, unknown>;
            }) => Promise<{ count: number }>;
        };
    }).leaveRequest;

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
 * Mengalihkan seluruh pengajuan cuti `pending` yang sedang menunggu persetujuan seorang atasan
 * ketika atasan tersebut dinonaktifkan (atau dialihkan ke atasan pengganti / HR).
 */
export async function reassignPendingLeavesFromManager(
    client: PrismaLikeClient,
    oldManagerId: string,
    nextManagerId: string | null,
): Promise<number> {
    const delegate = (client as unknown as {
        leaveRequest?: {
            updateMany?: (args: {
                where: Record<string, unknown>;
                data: Record<string, unknown>;
            }) => Promise<{ count: number }>;
        };
    }).leaveRequest;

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
