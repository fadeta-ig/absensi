import { AccessPrincipal, canManageGa, canManageHr, canReadAssets } from "@/lib/permissions";
import { toUTCDateKey } from "@/lib/timezone";
import { AssetDomainError } from "./types";

/**
 * Operator GA murni (misal WIG002 / GA_ADMIN): memiliki `ga.manage` tanpa `hr.manage`.
 * Akun HR / SUPER_ADMIN (WIG001) membawa `hr.manage` sehingga tidak melihat aset `COMPANY_OWNED`
 * dan tidak melakukan mutasi aset GA dari portal HR.
 */
export function isGaOperator(principal: AccessPrincipal): boolean {
    return canManageGa(principal) && !canManageHr(principal);
}

/**
 * Hak baca data aset untuk GA, HR, maupun peran khusus pemilik izin `asset.read`.
 */
export function canReadGaAssets(principal: AccessPrincipal): boolean {
    return canReadAssets(principal) || canManageGa(principal) || canManageHr(principal);
}

/**
 * Mengecek apakah aset termasuk rahasia milik perusahaan yang disembunyikan dari HR/non-GA.
 */
export function isCompanyOwnedAsset(asset: {
    status?: string | null;
    holderType?: string | null;
}): boolean {
    return asset.status === "COMPANY_OWNED" || asset.holderType === "COMPANY_OWNED";
}

/**
 * Memastikan principal boleh mengakses detail/riwayat/dokumen suatu aset.
 */
export function canAccessAssetRecord(
    principal: AccessPrincipal,
    asset: { status?: string | null; holderType?: string | null }
): boolean {
    if (!canReadGaAssets(principal)) return false;
    if (!isGaOperator(principal) && isCompanyOwnedAsset(asset)) return false;
    return true;
}

/**
 * Validasi URL tautan eksternal agar hanya menerima protokol http/https (mencegah XSS javascript:/data:).
 */
export function sanitizeSafeHttpUrl(raw: string | null | undefined, fieldLabel = "Tautan"): string | null {
    if (raw === null || raw === undefined) return null;
    const trimmed = raw.trim();
    if (!trimmed) return null;

    try {
        const parsed = new URL(trimmed);
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
            throw new AssetDomainError(`${fieldLabel} harus diawali dengan http:// atau https://.`, 400);
        }
        return parsed.toString();
    } catch (error) {
        if (error instanceof AssetDomainError) throw error;
        throw new AssetDomainError(`Format ${fieldLabel.toLowerCase()} tidak valid. Gunakan tautan lengkap http:// atau https://.`, 400);
    }
}

/**
 * Mencegah Excel/CSV Formula Injection (sel diawali =, +, -, @, tab, atau CR).
 */
export function sanitizeSpreadsheetCell(value: string | number | null | undefined): string {
    const str = String(value ?? "");
    if (/^[=+\-@\t\r]/.test(str)) {
        return `'${str}`;
    }
    return str;
}

const YYYY_MM_DD_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Mem-parse tanggal opsional dari payload API ke Date UTC yang valid.
 * - `YYYY-MM-DD` divalidasi kalender nyata lalu diubah ke UTC midnight via `toUTCDateKey()`.
 * - ISO datetime penuh divalidasi agar bukan `Invalid Date`.
 */
export function parseOptionalDateToUTC(
    raw: string | null | undefined,
    fieldLabel: string
): Date | null {
    if (raw === null || raw === undefined) return null;
    const trimmed = raw.trim();
    if (!trimmed) return null;

    const match = YYYY_MM_DD_RE.exec(trimmed);
    if (match) {
        const year = Number(match[1]);
        const month = Number(match[2]);
        const day = Number(match[3]);
        const candidate = new Date(Date.UTC(year, month - 1, day));
        if (
            candidate.getUTCFullYear() !== year ||
            candidate.getUTCMonth() !== month - 1 ||
            candidate.getUTCDate() !== day
        ) {
            throw new AssetDomainError(`${fieldLabel} tidak valid. Periksa kembali tanggal yang dimasukkan.`, 400);
        }
        return toUTCDateKey(trimmed);
    }

    const parsed = new Date(trimmed);
    if (Number.isNaN(parsed.getTime())) {
        throw new AssetDomainError(`${fieldLabel} tidak valid. Gunakan format tanggal YYYY-MM-DD.`, 400);
    }
    return parsed;
}
