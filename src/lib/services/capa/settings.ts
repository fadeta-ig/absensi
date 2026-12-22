import { prisma } from "@/lib/prisma";
import type { SessionPayload } from "@/lib/auth";
import { PERMISSIONS, SYSTEM_ROLES } from "@/lib/permissions";
import { CapaError, type CapaEmployeeRoleInfo, type CapaSettingsDto } from "@/lib/services/capa/types";

export const CAPA_QA_OFFICERS_KEY = "capa.qaOfficers" as const;
export const CAPA_QUALITY_HEADS_KEY = "capa.qualityHeads" as const;
export const MAX_CAPA_QA_OFFICERS = 20 as const;
export const MAX_CAPA_QUALITY_HEADS = 10 as const;

const CACHE_TTL_MS = 60_000;

let qaOfficersCache: { value: string[]; expiresAt: number } | null = null;
let qualityHeadsCache: { value: string[]; expiresAt: number } | null = null;

export function invalidateCapaSettingsCache(): void {
    qaOfficersCache = null;
    qualityHeadsCache = null;
}

export function isWig001Session(session: Pick<SessionPayload, "username" | "permissions"> | null | undefined): boolean {
    return Boolean(session && session.username === "WIG001" && session.permissions.includes(PERMISSIONS.HR_MANAGE));
}

export function isWig002Session(session: Pick<SessionPayload, "username" | "permissions"> | null | undefined): boolean {
    return Boolean(session && session.username === "WIG002" && session.permissions.includes(PERMISSIONS.GA_MANAGE));
}

export function isSuperAdminSession(session: Pick<SessionPayload, "roles"> | null | undefined): boolean {
    return Boolean(session && Array.isArray(session.roles) && session.roles.includes(SYSTEM_ROLES.SUPER_ADMIN));
}

/** WIG001, WIG002, atau SUPER_ADMIN berwenang mengatur daftar Tim QA/APJ & Kepala Bagian Quality. */
export function isCapaSettingsAdmin(session: SessionPayload | null | undefined): boolean {
    return isWig001Session(session) || isWig002Session(session) || isSuperAdminSession(session);
}

function parseEmployeeIdList(raw: string | null | undefined): string[] {
    if (!raw) return [];
    try {
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return [
            ...new Set(
                parsed
                    .map((v) => (typeof v === "string" ? v.trim() : ""))
                    .filter((v) => v.length > 0 && v.length <= 100)
            ),
        ];
    } catch {
        return [];
    }
}

async function readSettingEmployeeIds(
    key: typeof CAPA_QA_OFFICERS_KEY | typeof CAPA_QUALITY_HEADS_KEY,
    cache: { value: string[]; expiresAt: number } | null,
    setCache: (entry: { value: string[]; expiresAt: number }) => void
): Promise<string[]> {
    if (cache && Date.now() <= cache.expiresAt) return [...cache.value];
    try {
        const row = await prisma.appSetting.findUnique({ where: { key } });
        const ids = parseEmployeeIdList(row?.value);
        setCache({ value: ids, expiresAt: Date.now() + CACHE_TTL_MS });
        return [...ids];
    } catch {
        setCache({ value: [], expiresAt: Date.now() + CACHE_TTL_MS });
        return [];
    }
}

export async function getCapaQaOfficerIds(): Promise<string[]> {
    return readSettingEmployeeIds(CAPA_QA_OFFICERS_KEY, qaOfficersCache, (entry) => {
        qaOfficersCache = entry;
    });
}

export async function getCapaQualityHeadIds(): Promise<string[]> {
    return readSettingEmployeeIds(CAPA_QUALITY_HEADS_KEY, qualityHeadsCache, (entry) => {
        qualityHeadsCache = entry;
    });
}

export async function isCapaQaOfficer(session: SessionPayload | null | undefined): Promise<boolean> {
    if (!session) return false;
    if (isWig002Session(session) || isWig001Session(session) || isSuperAdminSession(session)) return true;
    if (!session.employeeId) return false;
    const ids = await getCapaQaOfficerIds();
    return ids.includes(session.employeeId);
}

export async function isCapaQualityHead(session: SessionPayload | null | undefined): Promise<boolean> {
    if (!session || !session.employeeId) return false;
    const ids = await getCapaQualityHeadIds();
    return ids.includes(session.employeeId);
}

async function resolveEmployeeRoleInfos(ids: string[]): Promise<CapaEmployeeRoleInfo[]> {
    if (ids.length === 0) return [];
    const rows = await prisma.employee.findMany({
        where: { employeeId: { in: ids } },
        select: {
            employeeId: true,
            name: true,
            isActive: true,
            departmentRel: { select: { name: true } },
            positionRel: { select: { name: true } },
        },
    });
    const byId = new Map(rows.map((r) => [r.employeeId, r]));
    return ids.map((id) => {
        const emp = byId.get(id);
        if (!emp) {
            return { employeeId: id, name: null, isActive: false, department: "-", position: "-" };
        }
        return {
            employeeId: emp.employeeId,
            name: emp.name,
            isActive: emp.isActive,
            department: emp.departmentRel?.name ?? "-",
            position: emp.positionRel?.name ?? "-",
        };
    });
}

async function assertActiveInternalEmployees(rawIds: string[], label: string, max: number): Promise<string[]> {
    const ids = [...new Set(rawIds.map((v) => v.trim()).filter(Boolean))];
    if (ids.length > max) {
        throw new CapaError(`Maksimal ${max} karyawan untuk daftar ${label}.`, 409);
    }
    for (const id of ids) {
        if (id.length > 100) throw new CapaError(`ID karyawan ${label} terlalu panjang.`, 400);
    }
    if (ids.length === 0) return [];

    const rows = await prisma.employee.findMany({
        where: { employeeId: { in: ids } },
        select: {
            employeeId: true,
            isActive: true,
            userAccount: { select: { id: true, isActive: true } },
        },
    });
    const valid = new Set(
        rows
            .filter((r) => r.isActive && r.userAccount && r.userAccount.isActive)
            .map((r) => r.employeeId)
    );
    const invalid = ids.filter((id) => !valid.has(id));
    if (invalid.length > 0) {
        throw new CapaError(
            `Karyawan ${label} (${invalid.join(", ")}) tidak ditemukan, tidak aktif, atau bukan karyawan internal.`,
            422
        );
    }
    return ids;
}

export async function getCapaSettings(session: SessionPayload): Promise<CapaSettingsDto> {
    if (!session.employeeId && !isCapaSettingsAdmin(session)) {
        throw new CapaError("Akses pengaturan CAPA ditolak.", 403);
    }
    const [qaIds, qhIds] = await Promise.all([getCapaQaOfficerIds(), getCapaQualityHeadIds()]);
    const [qaOfficers, qualityHeads] = await Promise.all([
        resolveEmployeeRoleInfos(qaIds),
        resolveEmployeeRoleInfos(qhIds),
    ]);
    return { qaOfficers, qualityHeads };
}

export async function updateCapaSettings(
    session: SessionPayload,
    input: { qaOfficerEmployeeIds?: string[]; qualityHeadEmployeeIds?: string[] },
    actorUserId?: string | null
): Promise<CapaSettingsDto> {
    if (!isCapaSettingsAdmin(session)) {
        throw new CapaError("Hanya WIG001, WIG002, atau Super Admin yang dapat mengubah pengaturan peran CAPA.", 403);
    }

    if (input.qaOfficerEmployeeIds !== undefined) {
        const validated = await assertActiveInternalEmployees(input.qaOfficerEmployeeIds, "Tim QA/APJ", MAX_CAPA_QA_OFFICERS);
        await prisma.appSetting.upsert({
            where: { key: CAPA_QA_OFFICERS_KEY },
            update: { value: JSON.stringify(validated), updatedByUserId: actorUserId ?? null },
            create: { key: CAPA_QA_OFFICERS_KEY, value: JSON.stringify(validated), updatedByUserId: actorUserId ?? null },
        });
    }

    if (input.qualityHeadEmployeeIds !== undefined) {
        const validated = await assertActiveInternalEmployees(
            input.qualityHeadEmployeeIds,
            "Kepala Bagian Quality",
            MAX_CAPA_QUALITY_HEADS
        );
        await prisma.appSetting.upsert({
            where: { key: CAPA_QUALITY_HEADS_KEY },
            update: { value: JSON.stringify(validated), updatedByUserId: actorUserId ?? null },
            create: { key: CAPA_QUALITY_HEADS_KEY, value: JSON.stringify(validated), updatedByUserId: actorUserId ?? null },
        });
    }

    invalidateCapaSettingsCache();
    return getCapaSettings(session);
}
