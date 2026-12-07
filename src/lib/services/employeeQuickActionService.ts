import { prisma } from "@/lib/prisma";
import {
    areQuickActionListsEqual,
    DEFAULT_QUICK_ACTION_IDS,
    isValidQuickActionId,
    parseStoredQuickActionIds,
    QUICK_ACTION_MAX_ITEMS,
    QUICK_ACTION_MIN_ITEMS,
    type EmployeeQuickActionId,
} from "@/lib/constants/employeeQuickActions";

export class QuickActionValidationError extends Error {
    readonly statusCode = 400;

    constructor(message: string) {
        super(message);
        this.name = "QuickActionValidationError";
    }
}

export interface EmployeeQuickActionsResult {
    items: EmployeeQuickActionId[];
    isCustom: boolean;
}

/**
 * Validasi ketat array ID menu cepat dari permintaan klien.
 * Menolak ID tak dikenal, array kosong, atau melebihi 7 item.
 */
export function validateQuickActionSelection(rawItems: string[]): EmployeeQuickActionId[] {
    const deduped: EmployeeQuickActionId[] = [];
    const seen = new Set<EmployeeQuickActionId>();

    for (const rawId of rawItems) {
        const trimmed = rawId.trim();
        if (!isValidQuickActionId(trimmed)) {
            throw new QuickActionValidationError(`Menu tidak dikenal: ${trimmed || "(kosong)"}.`);
        }
        if (seen.has(trimmed)) continue;
        seen.add(trimmed);
        deduped.push(trimmed);
    }

    if (deduped.length < QUICK_ACTION_MIN_ITEMS) {
        throw new QuickActionValidationError(
            `Pilih minimal ${QUICK_ACTION_MIN_ITEMS} menu cepat untuk beranda.`,
        );
    }
    if (deduped.length > QUICK_ACTION_MAX_ITEMS) {
        throw new QuickActionValidationError(
            `Maksimal ${QUICK_ACTION_MAX_ITEMS} menu cepat untuk beranda.`,
        );
    }

    return deduped;
}

/** Ambil susunan menu cepat beranda milik akun pengguna (fallback default sistem). */
export async function getEmployeeQuickActions(
    userId: string,
): Promise<EmployeeQuickActionsResult> {
    const account = await prisma.userAccount.findUnique({
        where: { id: userId },
        select: { homeQuickActions: true },
    });

    const parsed = parseStoredQuickActionIds(account?.homeQuickActions);
    if (!parsed) {
        return {
            items: [...DEFAULT_QUICK_ACTION_IDS],
            isCustom: false,
        };
    }

    const isCustom = !areQuickActionListsEqual(parsed, DEFAULT_QUICK_ACTION_IDS);
    return {
        items: parsed,
        isCustom,
    };
}

/** Simpan susunan menu cepat custom (otomatis kosongkan kolom bila sama dengan default). */
export async function saveEmployeeQuickActions(
    userId: string,
    rawItems: string[],
): Promise<EmployeeQuickActionsResult> {
    const validated = validateQuickActionSelection(rawItems);
    const isDefault = areQuickActionListsEqual(validated, DEFAULT_QUICK_ACTION_IDS);

    await prisma.userAccount.update({
        where: { id: userId },
        data: {
            homeQuickActions: isDefault ? null : JSON.stringify(validated),
        },
        select: { id: true },
    });

    return {
        items: validated,
        isCustom: !isDefault,
    };
}

/** Kembalikan menu cepat akun pengguna ke bawaan sistem. */
export async function resetEmployeeQuickActions(
    userId: string,
): Promise<EmployeeQuickActionsResult> {
    await prisma.userAccount.update({
        where: { id: userId },
        data: { homeQuickActions: null },
        select: { id: true },
    });

    return {
        items: [...DEFAULT_QUICK_ACTION_IDS],
        isCustom: false,
    };
}
