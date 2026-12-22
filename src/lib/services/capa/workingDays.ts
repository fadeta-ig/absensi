import { addCalendarDays, isValidCalendarDate, toUTCDateKey, wibDateTimeToDate } from "@/lib/timezone";
import { getGlobalHolidays } from "@/lib/services/holidayService";
import { CAPA_WORKING_DAYS_LIMIT } from "@/lib/services/capa/types";
import logger from "@/lib/logger";

const DOC_CODE_SEGMENT_PATTERN = /^[A-Za-z0-9_-]{1,20}$/;

/**
 * Format kode dokumen CAPA wajib:
 *   `<COMPANY>/<DEPT>/<CAT>/<YYYYMMDD>/<SEQ5+>`
 * contoh: `MKI/QA/R/20261215/00001`.
 * Sequence global memakai BIGINT tanpa reset harian/tahunan dan tetap
 * aman saat melewati 99999 (`100000`, dst).
 */
export function formatCapaCode(params: {
    companyCode: string;
    docDepartmentCode: string;
    docCategoryCode: string;
    docDateWib: string;
    sequenceNumber: bigint | number | string;
}): string {
    const company = params.companyCode.trim().toUpperCase();
    const dept = params.docDepartmentCode.trim().toUpperCase();
    const cat = params.docCategoryCode.trim().toUpperCase();

    if (!DOC_CODE_SEGMENT_PATTERN.test(company) || !DOC_CODE_SEGMENT_PATTERN.test(dept) || !DOC_CODE_SEGMENT_PATTERN.test(cat)) {
        throw new RangeError("Segmen kode dokumen CAPA tidak valid.");
    }
    if (!isValidCalendarDate(params.docDateWib)) {
        throw new RangeError(`Tanggal dokumen CAPA tidak valid: ${params.docDateWib}`);
    }

    const seq = typeof params.sequenceNumber === "bigint"
        ? params.sequenceNumber
        : BigInt(params.sequenceNumber);
    if (seq <= BigInt(0)) {
        throw new RangeError("Nomor urut sequence CAPA harus positif.");
    }

    const ymd = params.docDateWib.replace(/-/g, "");
    const seqStr = seq.toString().padStart(5, "0");
    return `${company}/${dept}/${cat}/${ymd}/${seqStr}`;
}

/**
 * Hari kerja CAPA Internal = Senin s/d Sabtu (0 = Minggu tidak dihitung),
 * dikecualikan tanggal libur nasional / cuti bersama Indonesia.
 */
export function isCapaWorkingDay(dateWib: string, holidaySet: ReadonlySet<string>): boolean {
    const utcDay = toUTCDateKey(dateWib).getUTCDay();
    if (utcDay === 0) return false;
    return !holidaySet.has(dateWib);
}

/**
 * Tambahkan N hari kerja ke depan sejak `startDateWib` (tidak menghitung hari ke-0).
 * Contoh: dirilis Senin 15 Des, +30 HK mendarat pada hari kerja ke-30 setelah tanggal rilis.
 */
export function addCapaWorkingDays(
    startDateWib: string,
    workingDays: number,
    holidaySet: ReadonlySet<string>
): string {
    if (!isValidCalendarDate(startDateWib)) {
        throw new RangeError(`Tanggal awal tidak valid: ${startDateWib}`);
    }
    if (!Number.isSafeInteger(workingDays) || workingDays < 0 || workingDays > 3660) {
        throw new RangeError(`Jumlah hari kerja tidak valid: ${workingDays}`);
    }

    let cursor = startDateWib;
    let remaining = workingDays;
    let guard = 0;
    while (remaining > 0) {
        guard += 1;
        if (guard > 15000) {
            throw new RangeError("Batas iterasi kalender hari kerja CAPA terlampaui.");
        }
        cursor = addCalendarDays(cursor, 1);
        if (isCapaWorkingDay(cursor, holidaySet)) {
            remaining -= 1;
        }
    }
    return cursor;
}

/**
 * Hitung sisa hari kerja menuju `dueDateWib` dari `todayWib`:
 * - positif: jumlah hari kerja tersisa di (todayWib, dueDateWib]
 * - 0: jatuh tempo tepat hari ini
 * - negatif: jumlah hari kerja keterlambatan di (dueDateWib, todayWib]
 */
export function countRemainingCapaWorkingDays(
    todayWib: string,
    dueDateWib: string,
    holidaySet: ReadonlySet<string>
): number {
    if (!isValidCalendarDate(todayWib) || !isValidCalendarDate(dueDateWib)) {
        throw new RangeError("Format tanggal WIB tidak valid untuk menghitung sisa hari kerja.");
    }
    if (todayWib === dueDateWib) return 0;

    if (todayWib < dueDateWib) {
        let count = 0;
        let cursor = todayWib;
        let guard = 0;
        while (cursor < dueDateWib) {
            guard += 1;
            if (guard > 15000) break;
            cursor = addCalendarDays(cursor, 1);
            if (isCapaWorkingDay(cursor, holidaySet)) {
                count += 1;
            }
        }
        return count;
    }

    let overdueCount = 0;
    let cursor = dueDateWib;
    let guard = 0;
    while (cursor < todayWib) {
        guard += 1;
        if (guard > 15000) break;
        cursor = addCalendarDays(cursor, 1);
        if (isCapaWorkingDay(cursor, holidaySet)) {
            overdueCount += 1;
        }
    }
    return -overdueCount;
}

/** Dokumen dianggap melewati batas 30 HK apabila tanggal WIB hari ini sudah melewati `dueDateWib`. */
export function isCapaPastDueDate(todayWib: string, dueDateWib: string | null | undefined): boolean {
    if (!dueDateWib || !isValidCalendarDate(dueDateWib) || !isValidCalendarDate(todayWib)) {
        return false;
    }
    return todayWib > dueDateWib;
}

/** Muat gabungan libur nasional & cuti bersama Indonesia untuk rentang tahun. */
export async function loadCapaHolidaySetForRange(startYear: number, endYear: number): Promise<Set<string>> {
    const dates = new Set<string>();
    const minYear = Math.min(startYear, endYear);
    const maxYear = Math.max(startYear, endYear);
    for (let y = minYear; y <= maxYear; y++) {
        try {
            const res = await getGlobalHolidays(y);
            for (const h of res.data) {
                if (isValidCalendarDate(h.date)) dates.add(h.date);
            }
        } catch (err) {
            logger.warn("CAPA holiday fetch fallback", { year: y, err: err instanceof Error ? err.message : String(err) });
        }
    }
    return dates;
}

/** Hitung tanggal jatuh tempo resmi 30 Hari Kerja sejak tanggal rilis WIB (23:59:59 WIB). */
export async function computeCapa30HkDue(
    releasedDateWib: string,
    days: number = CAPA_WORKING_DAYS_LIMIT
): Promise<{ dueDateWib: string; dueAt: Date }> {
    const year = Number(releasedDateWib.slice(0, 4));
    const holidays = await loadCapaHolidaySetForRange(year, year + 1);
    const dueDateWib = addCapaWorkingDays(releasedDateWib, days, holidays);
    const dueAt = wibDateTimeToDate(dueDateWib, "23:59:59");
    return { dueDateWib, dueAt };
}
