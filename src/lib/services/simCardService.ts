import { prisma } from "../prisma";
import { AssetDomainError } from "./assets/types";

interface SimCardInput {
    phoneNumber: string;
    provider: string;
    expiredDate?: string | Date | null;
    assignedToId?: string | null;
    notes?: string | null;
}

function isUniqueConstraintError(err: unknown): boolean {
    return (
        err !== null &&
        typeof err === "object" &&
        "code" in err &&
        (err as { code: string }).code === "P2002"
    );
}

export async function getSimCards() {
    return prisma.simCard.findMany({
        include: { assignedTo: { select: { name: true, departmentRel: { select: { name: true } } } } },
        orderBy: { createdAt: "desc" }
    });
}

export async function getSimCardById(id: string) {
    return prisma.simCard.findUnique({
        where: { id },
        include: { assignedTo: { select: { name: true } } }
    });
}

export async function createSimCard(data: SimCardInput) {
    try {
        return await prisma.simCard.create({
            data: {
                phoneNumber: data.phoneNumber.trim(),
                provider: data.provider.trim(),
                expiredDate: data.expiredDate ? new Date(data.expiredDate) : null,
                assignedToId: data.assignedToId || null,
                assignedAt: data.assignedToId ? new Date() : null,
                notes: data.notes?.trim() || null,
            }
        });
    } catch (err) {
        if (isUniqueConstraintError(err)) {
            throw new AssetDomainError("Nomor kartu SIM tersebut sudah terdaftar. Periksa kembali nomor telepon.", 400);
        }
        throw err;
    }
}

export async function updateSimCard(id: string, data: Partial<SimCardInput>) {
    const existing = await prisma.simCard.findUnique({ where: { id } });
    if (!existing) return null;

    let assignedAt = existing.assignedAt;
    if (data.assignedToId !== undefined && data.assignedToId !== existing.assignedToId) {
        assignedAt = data.assignedToId ? new Date() : null;
    }

    try {
        return await prisma.simCard.update({
            where: { id },
            data: {
                ...(data.phoneNumber !== undefined && { phoneNumber: data.phoneNumber.trim() }),
                ...(data.provider !== undefined && { provider: data.provider.trim() }),
                ...(data.expiredDate !== undefined && { expiredDate: data.expiredDate ? new Date(data.expiredDate) : null }),
                ...(data.assignedToId !== undefined && { assignedToId: data.assignedToId || null }),
                ...(data.notes !== undefined && { notes: data.notes?.trim() || null }),
                assignedAt,
            }
        });
    } catch (err) {
        if (isUniqueConstraintError(err)) {
            throw new AssetDomainError("Nomor kartu SIM tersebut sudah dipakai oleh data lain.", 400);
        }
        throw err;
    }
}

export async function deleteSimCard(id: string) {
    const existing = await prisma.simCard.findUnique({ where: { id }, select: { id: true } });
    if (!existing) return false;
    await prisma.simCard.delete({ where: { id } });
    return true;
}
