import type { SessionPayload } from "@/lib/auth";
import { PERMISSIONS } from "@/lib/permissions";
import { addCalendarDays, isValidCalendarDate } from "@/lib/timezone";

export type SptCompanyCode = "WIG" | "MKI";
export type SptStatusValue = "DRAFT" | "ISSUED" | "COMPLETED" | "CANCELLED";

export class SptError extends Error {
    constructor(
        message: string,
        public statusCode: number = 400,
        public code?: string
    ) {
        super(message);
        this.name = "SptError";
    }
}

/**
 * Guard RBAC ketat: modul Surat Perintah Tugas hanya dapat diakses oleh `WIG001` + `hr.manage`.
 */
export function isSptManager(session: SessionPayload | null | undefined): boolean {
    return Boolean(
        session &&
        session.username === "WIG001" &&
        session.permissions.includes(PERMISSIONS.HR_MANAGE)
    );
}

export interface SptCompanyProfileConfig {
    companyCode: SptCompanyCode;
    companyName: string;
    companyNameSentence: string;
    addressLine1: string;
    addressLine2: string;
    phone: string;
    logoPath: string;
    defaultCity: string;
    defaultSignerEmployeeId: string | null;
    defaultSignerNameFull: string;
    defaultSignerNameSignature: string;
    defaultSignerNip: string;
    defaultSignerPosition: string;
    defaultParafRoles: string[];
}

export type SptCompanySettingsMap = Record<SptCompanyCode, SptCompanyProfileConfig>;

export const DEFAULT_SPT_PARAF_ROLES: readonly string[] = [
    "General Manager",
    "Supervisor Finance, Accounting, Investment & Tax",
    "Human Resources",
];

export const DEFAULT_SPT_COMPANY_SETTINGS: SptCompanySettingsMap = {
    WIG: {
        companyCode: "WIG",
        companyName: "PT WIJAYA INOVASI GEMILANG",
        companyNameSentence: "PT. Wijaya Inovasi Gemilang",
        addressLine1: "Jl. Prawiro Sudiyono No. 105 RT 003/RW 023, Jongke Tengah, Kel. Sendangadi",
        addressLine2: "Kec. Mlati, Kab. Sleman, Provinsi Daerah Istimewa Yogyakarta",
        phone: "+ 62822 – 5770 – 0117",
        logoPath: "/assets/logo_wig.png",
        defaultCity: "Sleman",
        defaultSignerEmployeeId: "ID-20100001",
        defaultSignerNameFull: "Apt. Jose Amadeus Abdi Aditya Laras Puspita, S.Farm",
        defaultSignerNameSignature: "apt. Jose Amadeus A. A. L. P., S. Farm",
        defaultSignerNip: "20100001",
        defaultSignerPosition: "Chief Executive Officer",
        defaultParafRoles: [...DEFAULT_SPT_PARAF_ROLES],
    },
    MKI: {
        companyCode: "MKI",
        companyName: "PT MAHAKARYA KOSMETIKA INDONESIA",
        companyNameSentence: "PT. Mahakarya Kosmetika Indonesia",
        addressLine1: "Jl. Prawiro Sudiyono No. 105 RT 003/RW 023, Jongke Tengah, Kel. Sendangadi",
        addressLine2: "Kec. Mlati, Kab. Sleman, Provinsi Daerah Istimewa Yogyakarta",
        phone: "+ 62822 – 5770 – 0117",
        logoPath: "/assets/logo_mki.png",
        defaultCity: "Sleman",
        defaultSignerEmployeeId: "ID-20100001",
        defaultSignerNameFull: "Apt. Jose Amadeus Abdi Aditya Laras Puspita, S.Farm",
        defaultSignerNameSignature: "apt. Jose Amadeus A. A. L. P., S. Farm",
        defaultSignerNip: "20100001",
        defaultSignerPosition: "Chief Executive Officer",
        defaultParafRoles: [...DEFAULT_SPT_PARAF_ROLES],
    },
};

export const SPT_STATUS_META: Record<
    SptStatusValue,
    { label: string; tone: "neutral" | "info" | "success" | "danger" }
> = {
    DRAFT: { label: "Draf", tone: "neutral" },
    ISSUED: { label: "Terbit", tone: "info" },
    COMPLETED: { label: "Selesai", tone: "success" },
    CANCELLED: { label: "Dibatalkan", tone: "danger" },
};

const ROMAN_MONTHS = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"] as const;
const INDONESIAN_MONTHS = [
    "Januari",
    "Februari",
    "Maret",
    "April",
    "Mei",
    "Juni",
    "Juli",
    "Agustus",
    "September",
    "Oktober",
    "November",
    "Desember",
] as const;

export function toRomanMonth(month1To12: number): string {
    if (month1To12 < 1 || month1To12 > 12) return "I";
    return ROMAN_MONTHS[month1To12 - 1];
}

/** Format nomor resmi SPT: `<SEQ2>/SPT/HR/<WIG|MKI>/<ROMAWI>/<TAHUN>` (contoh: `22/SPT/HR/WIG/XII/2026`). */
export function formatSptLetterNumber(
    sequenceNumber: number,
    companyCode: SptCompanyCode,
    issueDateWib: string
): string {
    const seqStr = String(sequenceNumber).padStart(2, "0");
    const [yearStr, monthStr] = issueDateWib.split("-");
    const year = Number(yearStr) || new Date().getUTCFullYear();
    const month = Number(monthStr) || 1;
    return `${seqStr}/SPT/HR/${companyCode}/${toRomanMonth(month)}/${year}`;
}

/** Hapus prefix `ID-` pada employeeId agar tampilan NIP pada surat rapi (contoh: `ID-20100001` → `20100001`). */
export function formatSptNip(employeeId: string | null | undefined): string {
    if (!employeeId) return "";
    return employeeId.replace(/^ID-/i, "").trim();
}

export function buildDefaultConsideringText(companyNameSentence: string): string {
    return `Bahwa dalam rangka pelaksanaan kegiatan lingkup ${companyNameSentence}, dengan ini menugaskan kepada nama tersebut dalam Surat Perintah Tugas ini untuk melakukan kegiatan tersebut.`;
}

/** Format tanggal panjang Indonesia: `2026-12-04` → `04 Desember 2026` (atau tanpa zero-pad jika `padDay = false`). */
export function formatSptDateLong(wibDate: string, padDay = true): string {
    if (!wibDate || !/^\d{4}-\d{2}-\d{2}$/.test(wibDate)) return wibDate || "-";
    const [yearStr, monthStr, dayStr] = wibDate.split("-");
    const monthIdx = Number(monthStr) - 1;
    const monthName = INDONESIAN_MONTHS[monthIdx] ?? monthStr;
    const day = padDay ? dayStr.padStart(2, "0") : String(Number(dayStr));
    return `${day} ${monthName} ${yearStr}`;
}

/** Format rentang tanggal untuk teks "Untuk:": `16 s.d 18 Desember 2026` / `30 Desember 2026 s.d 02 Januari 2027`. */
export function formatSptDateRange(startDateWib: string, endDateWib: string): string {
    if (!startDateWib) return "-";
    if (!endDateWib || startDateWib === endDateWib) {
        return formatSptDateLong(startDateWib, true);
    }
    const [sy, sm, sd] = startDateWib.split("-");
    const [ey, em, ed] = endDateWib.split("-");
    const sMonth = INDONESIAN_MONTHS[Number(sm) - 1] ?? sm;
    const eMonth = INDONESIAN_MONTHS[Number(em) - 1] ?? em;

    if (sy === ey && sm === em) {
        return `${sd} s.d ${ed} ${eMonth} ${ey}`;
    }
    if (sy === ey) {
        return `${sd} ${sMonth} s.d ${ed} ${eMonth} ${ey}`;
    }
    return `${sd} ${sMonth} ${sy} s.d ${ed} ${eMonth} ${ey}`;
}

export function buildDefaultPurposeDisplayText(
    purpose: string,
    startDateWib: string,
    endDateWib: string
): string {
    const clean = purpose.trim();
    const prefix = /^dalam rangka\b/i.test(clean) ? clean : `Dalam rangka ${clean}`;
    return `${prefix} Pada tanggal ${formatSptDateRange(startDateWib, endDateWib)}`;
}

export function buildDefaultAttachmentTitle(destination: string): string {
    const dest = destination.trim();
    return dest
        ? `Biaya Insentif & Uang Makan Perjalanan Dinas Tujuan ${dest}`
        : "Biaya Insentif & Uang Makan Perjalanan Dinas";
}

/** Kembalikan daftar tanggal kalender inklusif `[startDateWib .. endDateWib]` (maks 60 hari). */
export function enumerateCalendarDates(startDateWib: string, endDateWib: string, maxDays = 60): string[] {
    if (!isValidCalendarDate(startDateWib) || !isValidCalendarDate(endDateWib) || startDateWib > endDateWib) {
        return [];
    }
    const dates: string[] = [];
    let cursor = startDateWib;
    while (cursor <= endDateWib && dates.length < maxDays) {
        dates.push(cursor);
        cursor = addCalendarDays(cursor, 1);
    }
    return dates;
}

/** Format rupiah gaya surat fisik: `Rp. 275.000` (atau `-` jika 0 dan `dashZero = true`). */
export function formatRupiahSpt(amount: number, dashZero = false): string {
    if (dashZero && (!amount || amount <= 0)) return "-";
    const formatted = Math.round(amount)
        .toString()
        .replace(/\B(?=(\d{3})+(?!\d))/g, ".");
    return `Rp. ${formatted}`;
}

export interface SptAllowanceTierDto {
    id: string;
    name: string;
    shortLabel: string;
    incentiveAmount: number;
    mealBreakfast: number;
    mealLunch: number;
    mealDinner: number;
    dailyTotal: number;
    sortOrder: number;
    isActive: boolean;
    positionIds: string[];
    positions: Array<{ id: string; name: string }>;
}

export interface SptDailyCostDto {
    id: string;
    assigneeId: string;
    employeeId: string;
    costDateWib: string;
    incentive: number;
    mealBreakfast: number;
    mealLunch: number;
    mealDinner: number;
    rowTotal: number;
}

export interface SptAssigneeDto {
    id: string;
    sortOrder: number;
    employeeId: string;
    displayName: string;
    shortName: string;
    positionName: string;
    componentRoleLabel: string;
    tierId: string | null;
    tierNameSnapshot: string | null;
    subtotal: number;
}

export interface SptColumnTotalsDto {
    incentive: number;
    mealBreakfast: number;
    mealLunch: number;
    mealDinner: number;
    grandTotal: number;
}

export interface SptDocumentListItemDto {
    id: string;
    companyCode: SptCompanyCode;
    sequenceNumber: number | null;
    letterNumber: string | null;
    isManualNumber: boolean;
    status: SptStatusValue;
    issueCity: string;
    issueDateWib: string;
    purpose: string;
    destination: string;
    startDateWib: string;
    endDateWib: string;
    includeCostAttachment: boolean;
    grandTotal: number;
    assigneeCount: number;
    assigneeNames: string[];
    hasSignedScan: boolean;
    signedScanFileName: string | null;
    createdAt: string;
    updatedAt: string;
}

export interface SptDocumentDetailDto {
    id: string;
    companyCode: SptCompanyCode;
    companyProfile: SptCompanyProfileConfig;
    sequenceNumber: number | null;
    letterNumber: string | null;
    isManualNumber: boolean;
    status: SptStatusValue;
    issueCity: string;
    issueDateWib: string;
    consideringText: string;
    purpose: string;
    destination: string;
    startDateWib: string;
    endDateWib: string;
    purposeDisplayText: string;
    signerEmployeeId: string | null;
    signerNameFull: string;
    signerNameSignature: string;
    signerNip: string;
    signerPosition: string;
    showParafBox: boolean;
    parafRoles: string[];
    includeCostAttachment: boolean;
    attachmentTitle: string;
    grandTotal: number;
    columnTotals: SptColumnTotalsDto;
    hasSignedScan: boolean;
    signedScanFileName: string | null;
    signedScanMimeType: string | null;
    signedScanUploadedAt: string | null;
    issuedAt: string | null;
    completedAt: string | null;
    cancelledAt: string | null;
    cancelReason: string | null;
    notes: string | null;
    createdAt: string;
    updatedAt: string;
    assignees: SptAssigneeDto[];
    dailyCosts: SptDailyCostDto[];
}

export interface SptBootstrapEmployeeOption {
    employeeId: string;
    name: string;
    shortName: string;
    nipDisplay: string;
    positionId: string;
    positionName: string;
    departmentName: string;
    mappedTierId: string | null;
}

export interface SptSequenceStatusDto {
    companyCode: SptCompanyCode;
    year: number;
    lastValue: number;
    nextPreview: string;
}

export interface SptBootstrapDto {
    todayWib: string;
    employees: SptBootstrapEmployeeOption[];
    positions: Array<{ id: string; name: string; mappedTierId: string | null }>;
    tiers: SptAllowanceTierDto[];
    companySettings: SptCompanySettingsMap;
    sequences: SptSequenceStatusDto[];
}
