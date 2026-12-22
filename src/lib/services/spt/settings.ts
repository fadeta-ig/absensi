import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { logAction, type AuditActor } from "@/lib/services/auditService";
import { toWIBDateString } from "@/lib/timezone";
import {
    DEFAULT_SPT_COMPANY_SETTINGS,
    SptError,
    formatSptLetterNumber,
    type SptAllowanceTierDto,
    type SptCompanyCode,
    type SptCompanyProfileConfig,
    type SptCompanySettingsMap,
    type SptSequenceStatusDto,
} from "@/lib/services/spt/types";
import type { SptTierInput, UpdateSptSettingsInput } from "@/lib/validations/sptSchemas";

const SPT_COMPANY_SETTINGS_KEY = "spt.companySettings";
const SETTINGS_CACHE_TTL_MS = 60_000;

let companySettingsCache: { value: SptCompanySettingsMap; expiresAt: number } | null = null;
let defaultTiersSeeded = false;

function isTestRuntime(): boolean {
    return process.env.NODE_ENV === "test";
}

function cloneCompanySettings(settings: SptCompanySettingsMap): SptCompanySettingsMap {
    return {
        WIG: { ...settings.WIG, defaultParafRoles: [...settings.WIG.defaultParafRoles] },
        MKI: { ...settings.MKI, defaultParafRoles: [...settings.MKI.defaultParafRoles] },
    };
}

export function invalidateSptSettingsCache(): void {
    companySettingsCache = null;
}

interface DefaultTierSeed {
    name: string;
    shortLabel: string;
    incentiveAmount: number;
    mealBreakfast: number;
    mealLunch: number;
    mealDinner: number;
    sortOrder: number;
    matchPosition: (positionName: string) => boolean;
}

const DEFAULT_SPT_TIERS: DefaultTierSeed[] = [
    {
        name: "Direksi / CEO",
        shortLabel: "Direksi",
        incentiveAmount: 350_000,
        mealBreakfast: 100_000,
        mealLunch: 100_000,
        mealDinner: 100_000,
        sortOrder: 1,
        matchPosition: (p) => /\b(chief executive|ceo|direktur|director)\b/i.test(p),
    },
    {
        name: "General Manager",
        shortLabel: "General Manager",
        incentiveAmount: 275_000,
        mealBreakfast: 75_000,
        mealLunch: 75_000,
        mealDinner: 75_000,
        sortOrder: 2,
        matchPosition: (p) => /^general manager$/i.test(p.trim()),
    },
    {
        name: "Deputy General Manager",
        shortLabel: "Deputy General Manager",
        incentiveAmount: 200_000,
        mealBreakfast: 50_000,
        mealLunch: 50_000,
        mealDinner: 50_000,
        sortOrder: 3,
        matchPosition: (p) => /\bdeputy\b/i.test(p),
    },
    {
        name: "Manager",
        shortLabel: "Manager",
        incentiveAmount: 175_000,
        mealBreakfast: 45_000,
        mealLunch: 45_000,
        mealDinner: 45_000,
        sortOrder: 4,
        matchPosition: (p) => /\bmanager\b/i.test(p) && !/\bgeneral manager\b/i.test(p),
    },
    {
        name: "Supervisor",
        shortLabel: "Supervisor",
        incentiveAmount: 140_000,
        mealBreakfast: 40_000,
        mealLunch: 40_000,
        mealDinner: 40_000,
        sortOrder: 5,
        matchPosition: (p) => /\b(supervisor|spv|brand owner)\b/i.test(p),
    },
    {
        name: "Foreman / Leader",
        shortLabel: "Foreman",
        incentiveAmount: 100_000,
        mealBreakfast: 35_000,
        mealLunch: 35_000,
        mealDinner: 35_000,
        sortOrder: 6,
        matchPosition: (p) => /\b(foreman|chief of|leader|koordinator)\b/i.test(p),
    },
    {
        name: "Staff / Pelaksana",
        shortLabel: "Staff",
        incentiveAmount: 75_000,
        mealBreakfast: 30_000,
        mealLunch: 30_000,
        mealDinner: 30_000,
        sortOrder: 7,
        matchPosition: () => true,
    },
];

function mergeProfile(
    fallback: SptCompanyProfileConfig,
    raw: Partial<SptCompanyProfileConfig> | undefined
): SptCompanyProfileConfig {
    if (!raw || typeof raw !== "object") return { ...fallback, defaultParafRoles: [...fallback.defaultParafRoles] };
    const parafRoles = Array.isArray(raw.defaultParafRoles)
        ? raw.defaultParafRoles.filter((v): v is string => typeof v === "string" && v.trim().length > 0)
        : [...fallback.defaultParafRoles];
    return {
        companyCode: fallback.companyCode,
        companyName: typeof raw.companyName === "string" && raw.companyName.trim() ? raw.companyName.trim() : fallback.companyName,
        companyNameSentence:
            typeof raw.companyNameSentence === "string" && raw.companyNameSentence.trim()
                ? raw.companyNameSentence.trim()
                : fallback.companyNameSentence,
        addressLine1: typeof raw.addressLine1 === "string" && raw.addressLine1.trim() ? raw.addressLine1.trim() : fallback.addressLine1,
        addressLine2: typeof raw.addressLine2 === "string" ? raw.addressLine2.trim() : fallback.addressLine2,
        phone: typeof raw.phone === "string" ? raw.phone.trim() : fallback.phone,
        logoPath: typeof raw.logoPath === "string" && raw.logoPath.trim() ? raw.logoPath.trim() : fallback.logoPath,
        defaultCity: typeof raw.defaultCity === "string" && raw.defaultCity.trim() ? raw.defaultCity.trim() : fallback.defaultCity,
        defaultSignerEmployeeId:
            raw.defaultSignerEmployeeId === null
                ? null
                : typeof raw.defaultSignerEmployeeId === "string" && raw.defaultSignerEmployeeId.trim()
                  ? raw.defaultSignerEmployeeId.trim()
                  : fallback.defaultSignerEmployeeId,
        defaultSignerNameFull:
            typeof raw.defaultSignerNameFull === "string" && raw.defaultSignerNameFull.trim()
                ? raw.defaultSignerNameFull.trim()
                : fallback.defaultSignerNameFull,
        defaultSignerNameSignature:
            typeof raw.defaultSignerNameSignature === "string" && raw.defaultSignerNameSignature.trim()
                ? raw.defaultSignerNameSignature.trim()
                : fallback.defaultSignerNameSignature,
        defaultSignerNip:
            typeof raw.defaultSignerNip === "string" && raw.defaultSignerNip.trim()
                ? raw.defaultSignerNip.trim()
                : fallback.defaultSignerNip,
        defaultSignerPosition:
            typeof raw.defaultSignerPosition === "string" && raw.defaultSignerPosition.trim()
                ? raw.defaultSignerPosition.trim()
                : fallback.defaultSignerPosition,
        defaultParafRoles: parafRoles,
    };
}

export async function getSptCompanySettings(): Promise<SptCompanySettingsMap> {
    if (!isTestRuntime() && companySettingsCache && Date.now() < companySettingsCache.expiresAt) {
        return cloneCompanySettings(companySettingsCache.value);
    }

    const row = await prisma.appSetting.findUnique({ where: { key: SPT_COMPANY_SETTINGS_KEY } });
    let resolved: SptCompanySettingsMap;
    if (!row?.value) {
        resolved = {
            WIG: mergeProfile(DEFAULT_SPT_COMPANY_SETTINGS.WIG, undefined),
            MKI: mergeProfile(DEFAULT_SPT_COMPANY_SETTINGS.MKI, undefined),
        };
    } else {
        try {
            const parsed = JSON.parse(row.value) as Partial<Record<SptCompanyCode, Partial<SptCompanyProfileConfig>>>;
            resolved = {
                WIG: mergeProfile(DEFAULT_SPT_COMPANY_SETTINGS.WIG, parsed.WIG),
                MKI: mergeProfile(DEFAULT_SPT_COMPANY_SETTINGS.MKI, parsed.MKI),
            };
        } catch {
            resolved = {
                WIG: mergeProfile(DEFAULT_SPT_COMPANY_SETTINGS.WIG, undefined),
                MKI: mergeProfile(DEFAULT_SPT_COMPANY_SETTINGS.MKI, undefined),
            };
        }
    }

    if (!isTestRuntime()) {
        companySettingsCache = {
            value: cloneCompanySettings(resolved),
            expiresAt: Date.now() + SETTINGS_CACHE_TTL_MS,
        };
    }
    return resolved;
}

export async function getSptSequenceStatuses(year?: number): Promise<SptSequenceStatusDto[]> {
    const todayWib = toWIBDateString(new Date());
    const targetYear = year ?? Number(todayWib.slice(0, 4));
    const sampleDate = `${targetYear}-${todayWib.slice(5, 7)}-${todayWib.slice(8, 10)}`;

    const rows = await prisma.sptSequence.findMany({
        where: { year: targetYear },
    });
    const byCompany = new Map(rows.map((r) => [r.companyCode, r.lastValue]));

    return (["WIG", "MKI"] as const).map((companyCode) => {
        const lastValue = byCompany.get(companyCode) ?? 0;
        return {
            companyCode,
            year: targetYear,
            lastValue,
            nextPreview: formatSptLetterNumber(lastValue + 1, companyCode, sampleDate),
        };
    });
}

export async function updateSptSettings(
    input: UpdateSptSettingsInput,
    actor: AuditActor
): Promise<{ companySettings: SptCompanySettingsMap; sequences: SptSequenceStatusDto[] }> {
    const current = await getSptCompanySettings();
    let updatedSettings = current;

    if (input.companySettings) {
        updatedSettings = {
            WIG: input.companySettings.WIG ? mergeProfile(current.WIG, input.companySettings.WIG) : current.WIG,
            MKI: input.companySettings.MKI ? mergeProfile(current.MKI, input.companySettings.MKI) : current.MKI,
        };
        await prisma.appSetting.upsert({
            where: { key: SPT_COMPANY_SETTINGS_KEY },
            create: {
                key: SPT_COMPANY_SETTINGS_KEY,
                value: JSON.stringify(updatedSettings),
            },
            update: {
                value: JSON.stringify(updatedSettings),
            },
        });
        invalidateSptSettingsCache();
    }

    if (input.sequenceUpdate) {
        const { companyCode, year, lastValue } = input.sequenceUpdate;
        await prisma.sptSequence.upsert({
            where: { companyCode_year: { companyCode, year } },
            create: { companyCode, year, lastValue },
            update: { lastValue },
        });
    }

    await logAction("UPDATE_SPT_SETTINGS", "SPT_SETTINGS", actor, undefined, {
        updatedCompanySettings: Boolean(input.companySettings),
        sequenceUpdate: input.sequenceUpdate ?? null,
    }).catch(() => undefined);

    const sequences = await getSptSequenceStatuses(input.sequenceUpdate?.year);
    return { companySettings: updatedSettings, sequences };
}

/**
 * Pastikan master golongan tarif SPT terisi otomatis saat pertama kali dipakai (idempoten & non-destruktif).
 */
export async function ensureDefaultSptTiers(): Promise<void> {
    if (!isTestRuntime() && defaultTiersSeeded) return;
    const existingCount = await prisma.sptAllowanceTier.count();
    if (existingCount > 0) {
        if (!isTestRuntime()) defaultTiersSeeded = true;
        return;
    }

    const positions = await prisma.position.findMany({
        where: { isActive: true },
        select: { id: true, name: true },
    });

    await prisma.$transaction(async (tx) => {
        const recheck = await tx.sptAllowanceTier.count();
        if (recheck > 0) return;

        const createdTiers: Array<{ id: string; seed: DefaultTierSeed }> = [];
        for (const seed of DEFAULT_SPT_TIERS) {
            const tier = await tx.sptAllowanceTier.create({
                data: {
                    name: seed.name,
                    shortLabel: seed.shortLabel,
                    incentiveAmount: seed.incentiveAmount,
                    mealBreakfast: seed.mealBreakfast,
                    mealLunch: seed.mealLunch,
                    mealDinner: seed.mealDinner,
                    sortOrder: seed.sortOrder,
                    isActive: true,
                },
            });
            createdTiers.push({ id: tier.id, seed });
        }

        const mappingData: Array<{ positionId: string; tierId: string }> = [];
        for (const pos of positions) {
            const matched = createdTiers.find((t) => t.seed.matchPosition(pos.name));
            if (matched) {
                mappingData.push({ positionId: pos.id, tierId: matched.id });
            }
        }
        if (mappingData.length > 0) {
            await tx.sptPositionTierMapping.createMany({
                data: mappingData,
                skipDuplicates: true,
            });
        }
    });
    if (!isTestRuntime()) defaultTiersSeeded = true;
}

function toTierDto(row: {
    id: string;
    name: string;
    shortLabel: string;
    incentiveAmount: number;
    mealBreakfast: number;
    mealLunch: number;
    mealDinner: number;
    sortOrder: number;
    isActive: boolean;
    positionMappings: Array<{ position: { id: string; name: string } }>;
}): SptAllowanceTierDto {
    const positions = row.positionMappings
        .map((m) => ({ id: m.position.id, name: m.position.name }))
        .sort((a, b) => a.name.localeCompare(b.name));
    return {
        id: row.id,
        name: row.name,
        shortLabel: row.shortLabel,
        incentiveAmount: row.incentiveAmount,
        mealBreakfast: row.mealBreakfast,
        mealLunch: row.mealLunch,
        mealDinner: row.mealDinner,
        dailyTotal: row.incentiveAmount + row.mealBreakfast + row.mealLunch + row.mealDinner,
        sortOrder: row.sortOrder,
        isActive: row.isActive,
        positionIds: positions.map((p) => p.id),
        positions,
    };
}

export async function listSptTiers(options?: { skipEnsure?: boolean }): Promise<SptAllowanceTierDto[]> {
    if (!options?.skipEnsure) {
        await ensureDefaultSptTiers();
    }
    const rows = await prisma.sptAllowanceTier.findMany({
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
        include: {
            positionMappings: {
                include: { position: { select: { id: true, name: true } } },
            },
        },
    });
    return rows.map(toTierDto);
}

export async function createSptTier(input: SptTierInput, actor: AuditActor): Promise<SptAllowanceTierDto> {
    const dup = await prisma.sptAllowanceTier.findUnique({ where: { name: input.name } });
    if (dup) throw new SptError(`Golongan tarif "${input.name}" sudah ada.`, 409);

    const uniquePositionIds = [...new Set(input.positionIds ?? [])];

    let created;
    try {
        created = await prisma.$transaction(async (tx) => {
            const tier = await tx.sptAllowanceTier.create({
                data: {
                    name: input.name,
                    shortLabel: input.shortLabel,
                    incentiveAmount: input.incentiveAmount,
                    mealBreakfast: input.mealBreakfast,
                    mealLunch: input.mealLunch,
                    mealDinner: input.mealDinner,
                    sortOrder: input.sortOrder ?? 0,
                    isActive: input.isActive ?? true,
                },
            });
            if (uniquePositionIds.length > 0) {
                await tx.sptPositionTierMapping.deleteMany({
                    where: { positionId: { in: uniquePositionIds } },
                });
                await tx.sptPositionTierMapping.createMany({
                    data: uniquePositionIds.map((positionId) => ({ positionId, tierId: tier.id })),
                });
            }
            return tx.sptAllowanceTier.findUniqueOrThrow({
                where: { id: tier.id },
                include: {
                    positionMappings: { include: { position: { select: { id: true, name: true } } } },
                },
            });
        });
    } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
            throw new SptError(`Golongan tarif "${input.name}" sudah ada.`, 409, "DUPLICATE_TIER_NAME");
        }
        throw err;
    }

    await logAction("CREATE_SPT_TIER", "SPT_TIER", actor, created.id, {
        name: created.name,
        positionCount: uniquePositionIds.length,
    }).catch(() => undefined);

    return toTierDto(created);
}

export async function updateSptTier(
    tierId: string,
    input: SptTierInput,
    actor: AuditActor
): Promise<SptAllowanceTierDto> {
    const existing = await prisma.sptAllowanceTier.findUnique({ where: { id: tierId } });
    if (!existing) throw new SptError("Golongan tarif tidak ditemukan.", 404);

    if (input.name !== existing.name) {
        const dup = await prisma.sptAllowanceTier.findUnique({ where: { name: input.name } });
        if (dup) throw new SptError(`Golongan tarif "${input.name}" sudah digunakan.`, 409);
    }

    const uniquePositionIds = [...new Set(input.positionIds ?? [])];

    let updated;
    try {
        updated = await prisma.$transaction(async (tx) => {
            await tx.sptAllowanceTier.update({
                where: { id: tierId },
                data: {
                    name: input.name,
                    shortLabel: input.shortLabel,
                    incentiveAmount: input.incentiveAmount,
                    mealBreakfast: input.mealBreakfast,
                    mealLunch: input.mealLunch,
                    mealDinner: input.mealDinner,
                    sortOrder: input.sortOrder ?? existing.sortOrder,
                    isActive: input.isActive ?? existing.isActive,
                },
            });
            // Ganti mapping jabatan milik tier ini (dan pindahkan jabatan terpilih dari tier lain jika ada)
            await tx.sptPositionTierMapping.deleteMany({ where: { tierId } });
            if (uniquePositionIds.length > 0) {
                await tx.sptPositionTierMapping.deleteMany({
                    where: { positionId: { in: uniquePositionIds } },
                });
                await tx.sptPositionTierMapping.createMany({
                    data: uniquePositionIds.map((positionId) => ({ positionId, tierId })),
                });
            }
            return tx.sptAllowanceTier.findUniqueOrThrow({
                where: { id: tierId },
                include: {
                    positionMappings: { include: { position: { select: { id: true, name: true } } } },
                },
            });
        });
    } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
            throw new SptError(`Golongan tarif "${input.name}" sudah digunakan.`, 409, "DUPLICATE_TIER_NAME");
        }
        throw err;
    }

    await logAction("UPDATE_SPT_TIER", "SPT_TIER", actor, tierId, {
        name: updated.name,
        positionCount: uniquePositionIds.length,
    }).catch(() => undefined);

    return toTierDto(updated);
}

export async function deleteSptTier(tierId: string, actor: AuditActor): Promise<void> {
    const existing = await prisma.sptAllowanceTier.findUnique({ where: { id: tierId } });
    if (!existing) throw new SptError("Golongan tarif tidak ditemukan.", 404);

    try {
        await prisma.sptAllowanceTier.delete({ where: { id: tierId } });
    } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2025") {
            throw new SptError("Golongan tarif tidak ditemukan.", 404);
        }
        throw err;
    }
    await logAction("DELETE_SPT_TIER", "SPT_TIER", actor, tierId, {
        name: existing.name,
    }).catch(() => undefined);
}
