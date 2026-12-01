import { prisma } from "../prisma";
import logger from "@/lib/logger";
import { logAction, type AuditActor } from "./auditService";
import { AssetDomainError } from "./assets/types";
import { parseOptionalDateToUTC } from "./assets/access";

interface SimCardInput {
    phoneNumber: string;
    provider: string;
    expiredDate?: string | Date | null;
    assignedToId?: string | null;
    notes?: string | null;
}

function getPrismaCode(err: unknown): string | null {
    if (err !== null && typeof err === "object" && "code" in err && typeof (err as { code: unknown }).code === "string") {
        return (err as { code: string }).code;
    }
    return null;
}

function resolveExpiredDate(input: string | Date | null | undefined): Date | null {
    if (input === null || input === undefined) return null;
    if (input instanceof Date) {
        if (Number.isNaN(input.getTime())) {
            throw new AssetDomainError("Tanggal masa berlaku kartu SIM tidak valid.", 400);
        }
        return input;
    }
    return parseOptionalDateToUTC(input, "Tanggal masa berlaku kartu SIM");
}

export async function getSimCards() {
    return prisma.simCard.findMany({
        include: { assignedTo: { select: { name: true, departmentRel: { select: { name: true } } } } },
        orderBy: { createdAt: "desc" },
    });
}

export async function getSimCardById(id: string) {
    return prisma.simCard.findUnique({
        where: { id },
        include: { assignedTo: { select: { name: true } } },
    });
}

export async function createSimCard(data: SimCardInput, performedBy?: AuditActor) {
    const expiredDate = resolveExpiredDate(data.expiredDate);
    const assignedToId = data.assignedToId?.trim() || null;

    if (assignedToId) {
        const emp = await prisma.employee.findUnique({
            where: { employeeId: assignedToId },
            select: { employeeId: true },
        });
        if (!emp) {
            throw new AssetDomainError("Data karyawan pemegang kartu SIM tidak ditemukan.", 400);
        }
    }

    try {
        const created = await prisma.simCard.create({
            data: {
                phoneNumber: data.phoneNumber.trim(),
                provider: data.provider.trim(),
                expiredDate,
                assignedToId,
                assignedAt: assignedToId ? new Date() : null,
                notes: data.notes?.trim() || null,
            },
        });

        if (performedBy) {
            await logAction(
                "CREATE_SIM_CARD",
                "SIM_CARD",
                performedBy,
                created.phoneNumber,
                { id: created.id, provider: created.provider, assignedToId }
            ).catch(e => logger.error("Gagal mencatat audit log", { error: e }));
        }

        return created;
    } catch (err) {
        const code = getPrismaCode(err);
        if (code === "P2002") {
            throw new AssetDomainError("Nomor kartu SIM tersebut sudah terdaftar. Periksa kembali nomor telepon.", 400);
        }
        if (code === "P2003") {
            throw new AssetDomainError("Data karyawan pemegang kartu SIM tidak valid.", 400);
        }
        throw err;
    }
}

export async function updateSimCard(id: string, data: Partial<SimCardInput>, performedBy?: AuditActor) {
    const existing = await prisma.simCard.findUnique({ where: { id } });
    if (!existing) return null;

    const nextExpiredDate = data.expiredDate !== undefined
        ? resolveExpiredDate(data.expiredDate)
        : undefined;
    const nextAssignedToId = data.assignedToId !== undefined
        ? (data.assignedToId?.trim() || null)
        : undefined;

    if (nextAssignedToId) {
        const emp = await prisma.employee.findUnique({
            where: { employeeId: nextAssignedToId },
            select: { employeeId: true },
        });
        if (!emp) {
            throw new AssetDomainError("Data karyawan pemegang kartu SIM tidak ditemukan.", 400);
        }
    }

    let assignedAt = existing.assignedAt;
    if (nextAssignedToId !== undefined && nextAssignedToId !== existing.assignedToId) {
        assignedAt = nextAssignedToId ? new Date() : null;
    }

    try {
        const updated = await prisma.simCard.update({
            where: { id },
            data: {
                ...(data.phoneNumber !== undefined && { phoneNumber: data.phoneNumber.trim() }),
                ...(data.provider !== undefined && { provider: data.provider.trim() }),
                ...(nextExpiredDate !== undefined && { expiredDate: nextExpiredDate }),
                ...(nextAssignedToId !== undefined && { assignedToId: nextAssignedToId }),
                ...(data.notes !== undefined && { notes: data.notes?.trim() || null }),
                assignedAt,
            },
        });

        if (performedBy) {
            await logAction(
                "UPDATE_SIM_CARD",
                "SIM_CARD",
                performedBy,
                updated.phoneNumber,
                { id: updated.id, provider: updated.provider, assignedToId: updated.assignedToId }
            ).catch(e => logger.error("Gagal mencatat audit log", { error: e }));
        }

        return updated;
    } catch (err) {
        const code = getPrismaCode(err);
        if (code === "P2002") {
            throw new AssetDomainError("Nomor kartu SIM tersebut sudah dipakai oleh data lain.", 400);
        }
        if (code === "P2003") {
            throw new AssetDomainError("Data karyawan pemegang kartu SIM tidak valid.", 400);
        }
        throw err;
    }
}

export async function deleteSimCard(id: string, performedBy?: AuditActor) {
    const existing = await prisma.simCard.findUnique({ where: { id }, select: { id: true, phoneNumber: true } });
    if (!existing) return false;

    try {
        await prisma.simCard.delete({ where: { id } });
    } catch (err) {
        if (getPrismaCode(err) === "P2025") return false;
        throw err;
    }

    if (performedBy) {
        await logAction(
            "DELETE_SIM_CARD",
            "SIM_CARD",
            performedBy,
            existing.phoneNumber,
            { id: existing.id }
        ).catch(e => logger.error("Gagal mencatat audit log", { error: e }));
    }

    return true;
}
