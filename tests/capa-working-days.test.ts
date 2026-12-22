import { describe, it, expect } from "vitest";
import {
    addCapaWorkingDays,
    countRemainingCapaWorkingDays,
    formatCapaCode,
    isCapaPastDueDate,
    isCapaWorkingDay,
} from "@/lib/services/capa/workingDays";

describe("CAPA workingDays & kode dokumen BIGINT", () => {
    it("formatCapaCode memakai format MKI/QA/R/YYYYMMDD/00001 dan tetap valid melewati 99999", () => {
        expect(
            formatCapaCode({
                companyCode: "mki",
                docDepartmentCode: "qa",
                docCategoryCode: "r",
                docDateWib: "2026-12-15",
                sequenceNumber: BigInt(1),
            })
        ).toBe("MKI/QA/R/20261215/00001");

        // Ganti hari dan ganti tahun tetap melanjutkan nomor global tanpa reset
        expect(
            formatCapaCode({
                companyCode: "MKI",
                docDepartmentCode: "QA",
                docCategoryCode: "R",
                docDateWib: "2026-12-31",
                sequenceNumber: BigInt(42),
            })
        ).toBe("MKI/QA/R/20261231/00042");
        expect(
            formatCapaCode({
                companyCode: "MKI",
                docDepartmentCode: "QA",
                docCategoryCode: "R",
                docDateWib: "2027-01-02",
                sequenceNumber: BigInt(43),
            })
        ).toBe("MKI/QA/R/20270102/00043");

        // Melewati 99999 dan nilai BIGINT besar tetap tanpa overflow/pemotongan
        expect(
            formatCapaCode({
                companyCode: "MKI",
                docDepartmentCode: "QA",
                docCategoryCode: "R",
                docDateWib: "2027-05-01",
                sequenceNumber: BigInt(100000),
            })
        ).toBe("MKI/QA/R/20270501/100000");

        expect(
            formatCapaCode({
                companyCode: "WIG",
                docDepartmentCode: "QA",
                docCategoryCode: "R",
                docDateWib: "2030-01-15",
                sequenceNumber: BigInt("9007199254740999"),
            })
        ).toBe("WIG/QA/R/20300115/9007199254740999");

        expect(() =>
            formatCapaCode({
                companyCode: "MKI",
                docDepartmentCode: "QA",
                docCategoryCode: "R",
                docDateWib: "2026-12-15",
                sequenceNumber: BigInt(0),
            })
        ).toThrow();
    });

    it("isCapaWorkingDay mengecualikan hari Minggu & libur nasional, namun menghitung Sabtu sebagai hari kerja", () => {
        const holidays = new Set(["2026-12-25", "2027-01-01"]);
        // 2026-12-19 = Sabtu
        expect(isCapaWorkingDay("2026-12-19", holidays)).toBe(true);
        // 2026-12-20 = Minggu
        expect(isCapaWorkingDay("2026-12-20", holidays)).toBe(false);
        // 2026-12-25 = Jumat (Libur Natal)
        expect(isCapaWorkingDay("2026-12-25", holidays)).toBe(false);
    });

    it("addCapaWorkingDays menghitung tepat 30 Hari Kerja melewati libur akhir tahun & pergantian tahun", () => {
        const holidays = new Set(["2026-12-25", "2026-12-26", "2027-01-01"]);
        // Mulai Selasa 15 Des 2026:
        // Des 16..31 = 16 hr - (2 Minggu + 25,26 libur) = 12 HK
        // Jan 01..22 = 22 hr - (3 Minggu + 1 libur) = 18 HK => total tepat 30 HK pada 22 Jan 2027
        const due = addCapaWorkingDays("2026-12-15", 30, holidays);
        expect(due).toBe("2027-01-22");
        expect(countRemainingCapaWorkingDays("2026-12-15", due, holidays)).toBe(30);
    });

    it("countRemainingCapaWorkingDays dan isCapaPastDueDate mendeteksi H-7, H-3, H-1, H-0, dan overdue dengan akurat", () => {
        const holidays = new Set<string>(["2026-12-25"]);
        const due = "2026-12-26"; // Sabtu

        expect(countRemainingCapaWorkingDays("2026-12-26", due, holidays)).toBe(0);
        expect(countRemainingCapaWorkingDays("2026-12-24", due, holidays)).toBe(1); // 25 libur -> hanya 26 HK
        expect(countRemainingCapaWorkingDays("2026-12-21", due, holidays)).toBe(4); // 22,23,24,26

        expect(isCapaPastDueDate("2026-12-26", due)).toBe(false);
        // Minggu 27 Des: secara kalender sudah melewati batas, meski belum ada hari kerja baru
        expect(isCapaPastDueDate("2026-12-27", due)).toBe(true);
        expect(countRemainingCapaWorkingDays("2026-12-28", due, holidays)).toBe(-1); // Senin 28 = +1 HK terlambat
    });
});
