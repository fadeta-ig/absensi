import { beforeEach, describe, expect, it, vi } from "vitest";
import {
    buildOvertimeExcelWorkbook,
    buildOvertimePdfDocument,
    buildOvertimePdfFilename,
    exportOvertimeRecords,
    formatOvertimeDayName,
    formatOvertimeHoursPlain,
    formatOvertimePdfRupiah,
    formatOvertimeShortDate,
    groupOvertimeByEmployee,
    makeUniqueExcelSheetName,
    type OvertimeExportItem,
} from "@/app/dashboard/overtime/exportOvertime";

const arisDecemberRecords: OvertimeExportItem[] = [
    {
        id: "ot-6",
        employeeId: "ID-24090023",
        source: "employee_request",
        assignedManagerId: "ID-26070100",
        assignedManager: { employeeId: "ID-26070100", name: "Dimas Bhranta" },
        employee: { name: "Aris Sudarisman, S.T.", department: "Operation and Maintenance", position: "Foreman Warehouse" },
        date: "2026-12-23",
        startTime: "15:00",
        endTime: "19:00",
        hours: 4,
        approvedHours: 4,
        isHoliday: true,
        overtimePay: 0,
        workDaySystem: 6,
        isShortestWorkday: false,
        monthlySalaryBasis: 0,
        reason: "Produksi Queen Yue, Agra Serum, DLLMR",
        status: "approved",
        hrAcknowledgedAt: "2026-12-28T01:06:42.520Z",
        createdAt: "2026-12-23T10:33:49.202Z",
    },
    {
        id: "ot-1",
        employeeId: "ID-24090023",
        source: "employee_request",
        assignedManagerId: "ID-26070100",
        assignedManager: { employeeId: "ID-26070100", name: "Dimas Bhranta" },
        employee: { name: "Aris Sudarisman, S.T.", department: "Operation and Maintenance", position: "Foreman Warehouse" },
        date: "2026-12-17",
        startTime: "16:00",
        endTime: "20:00",
        hours: 4,
        approvedHours: 4,
        isHoliday: false,
        overtimePay: 0,
        workDaySystem: 6,
        isShortestWorkday: false,
        monthlySalaryBasis: 0,
        reason: "Mixing Everyoung Lotion 1000 Pcs",
        status: "approved",
        hrAcknowledgedAt: "2026-12-28T01:06:56.107Z",
        createdAt: "2026-12-17T04:07:27.814Z",
    },
    {
        id: "ot-2",
        employeeId: "ID-24090023",
        source: "manager_assigned",
        assignedManagerId: "ID-26070100",
        assignedManager: { employeeId: "ID-26070100", name: "Dimas Bhranta" },
        employee: { name: "Aris Sudarisman, S.T.", department: "Operation and Maintenance", position: "Foreman Warehouse" },
        date: "2026-12-17",
        startTime: "16:00",
        endTime: "19:00",
        hours: 3,
        approvedHours: 3,
        isHoliday: false,
        overtimePay: 0,
        workDaySystem: 6,
        isShortestWorkday: false,
        monthlySalaryBasis: 0,
        reason: "Mixing Everyoung Lotion 1000 Pcs untuk Finishing",
        status: "approved",
        hrAcknowledgedAt: "2026-12-28T01:06:57.370Z",
        createdAt: "2026-12-17T04:14:20.239Z",
    },
    {
        id: "ot-3",
        employeeId: "ID-24090023",
        source: "employee_request",
        assignedManagerId: "ID-26070100",
        assignedManager: { employeeId: "ID-26070100", name: "Dimas Bhranta" },
        employee: { name: "Aris Sudarisman, S.T.", department: "Operation and Maintenance", position: "Foreman Warehouse" },
        date: "2026-12-18",
        startTime: "16:00",
        endTime: "20:00",
        hours: 4,
        approvedHours: 4,
        isHoliday: false,
        overtimePay: 0,
        workDaySystem: 6,
        isShortestWorkday: false,
        monthlySalaryBasis: 0,
        reason: "Mixing U-Tour Skincare Cream",
        status: "approved",
        hrAcknowledgedAt: "2026-12-23T07:44:55.428Z",
        createdAt: "2026-12-18T03:27:40.919Z",
    },
    {
        id: "ot-4",
        employeeId: "ID-24090023",
        source: "manager_assigned",
        assignedManagerId: "ID-26070100",
        assignedManager: { employeeId: "ID-26070100", name: "Dimas Bhranta" },
        employee: { name: "Aris Sudarisman, S.T.", department: "Operation and Maintenance", position: "Foreman Warehouse" },
        date: "2026-12-18",
        startTime: "16:00",
        endTime: "20:00",
        hours: 4,
        approvedHours: 4,
        isHoliday: false,
        overtimePay: 0,
        workDaySystem: 6,
        isShortestWorkday: false,
        monthlySalaryBasis: 0,
        reason: "Proses mixing Uthour",
        status: "approved",
        hrAcknowledgedAt: "2026-12-23T07:44:51.814Z",
        createdAt: "2026-12-18T03:46:39.585Z",
    },
    {
        id: "ot-5",
        employeeId: "ID-24090023",
        source: "employee_request",
        assignedManagerId: "ID-26070100",
        assignedManager: { employeeId: "ID-26070100", name: "Dimas Bhranta" },
        employee: { name: "Aris Sudarisman, S.T.", department: "Operation and Maintenance", position: "Foreman Warehouse" },
        date: "2026-12-22",
        startTime: "16:00",
        endTime: "20:00",
        hours: 4,
        approvedHours: 4,
        isHoliday: false,
        overtimePay: 0,
        workDaySystem: 6,
        isShortestWorkday: false,
        monthlySalaryBasis: 0,
        reason: "Mixing DLLMR body wash dan At-Taif cream",
        status: "approved",
        hrAcknowledgedAt: "2026-12-23T07:41:41.046Z",
        createdAt: "2026-12-22T02:47:26.659Z",
    },
];

const secondEmployeeRecord: OvertimeExportItem = {
    id: "ot-b1",
    employeeId: "ID-24010002",
    source: "employee_request",
    assignedManagerId: null,
    assignedManager: null,
    employee: { name: "Siti Rahma", department: "QA", position: "Staff QA" },
    date: "2026-12-20",
    startTime: "08:00",
    endTime: "11:30",
    hours: 3.5,
    approvedHours: 3.5,
    isHoliday: true,
    overtimePay: 0,
    workDaySystem: 5,
    isShortestWorkday: false,
    monthlySalaryBasis: 0,
    reason: "Audit stok akhir bulan",
    status: "pending",
    hrAcknowledgedAt: null,
    createdAt: "2026-12-20T01:00:00.000Z",
};

describe("exportOvertime (Per-Employee PDF & Matching Excel)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("formats dates, weekday names (timezone-safe), and hour numbers cleanly", () => {
        expect(formatOvertimeShortDate("2026-12-17")).toBe("17-Des");
        expect(formatOvertimeShortDate("2026-12-17", true)).toBe("17-Des-26");
        expect(formatOvertimeDayName("2026-12-17")).toBe("Kamis");
        expect(formatOvertimeDayName("2026-12-18")).toBe("Jum'at");
        expect(formatOvertimeDayName("2026-12-20")).toBe("Minggu");
        expect(formatOvertimeHoursPlain(23)).toBe("23");
        expect(formatOvertimeHoursPlain(3.5)).toBe("3.5");
    });

    it("sanitizes and deduplicates Excel worksheet names within 31 characters", () => {
        const used = new Set<string>();
        expect(makeUniqueExcelSheetName("Aris Sudarisman, S.T.", "ID-24090023", used)).toBe("Aris Sudarisman");
        // Duplikat nama dibedakan otomatis dengan 4 digit akhir NIP
        expect(makeUniqueExcelSheetName("Aris Sudarisman, S.T.", "ID-24090099", used)).toBe("Aris Sudarisman (0099)");
        // Karakter ilegal Excel dibersihkan & dipotong <= 31 char
        const weird = makeUniqueExcelSheetName("A/B\\C*D?E:F[G]H' Panjang Sekali Namanya", "ID-001", used);
        expect(weird.length).toBeLessThanOrEqual(31);
        expect(weird).not.toMatch(/[\\/*?:[\]']/);
    });

    it("groups overtime records by employee sorted alphabetically and rows sorted chronologically", () => {
        const groups = groupOvertimeByEmployee([...arisDecemberRecords, secondEmployeeRecord]);
        expect(groups).toHaveLength(2);
        expect(groups[0]).toMatchObject({
            employeeId: "ID-24090023",
            employeeName: "Aris Sudarisman, S.T.",
            position: "Foreman Warehouse",
            workDaySystem: 6,
            totalHours: 23,
        });
        expect(groups[0].records.map((r) => r.date)).toEqual([
            "2026-12-17",
            "2026-12-17",
            "2026-12-18",
            "2026-12-18",
            "2026-12-22",
            "2026-12-23",
        ]);
        expect(groups[1]).toMatchObject({
            employeeId: "ID-24010002",
            employeeName: "Siti Rahma",
            position: "Staff QA",
            workDaySystem: 5,
            totalHours: 3.5,
        });
    });

    it("builds a valid multi-page A4 landscape PDF (1 page per employee) with blank wage cells when salary = 0", async () => {
        const single = await buildOvertimePdfDocument(arisDecemberRecords, {
            startDate: "2026-12-01",
            endDate: "2026-12-31",
            exportDateWib: "2026-12-28",
        });
        expect(single.groups).toHaveLength(1);
        expect(single.filename).toBe("Laporan_Lembur_Aris_Sudarisman_2026-12-28");
        expect(single.doc.getNumberOfPages()).toBe(1);
        expect(Math.round(single.doc.internal.pageSize.getWidth())).toBe(297);
        expect(Math.round(single.doc.internal.pageSize.getHeight())).toBe(210);

        const multi = await buildOvertimePdfDocument([...arisDecemberRecords, secondEmployeeRecord], {
            onlySelected: true,
            exportDateWib: "2026-12-28",
        });
        expect(multi.groups).toHaveLength(2);
        expect(multi.filename).toBe("Laporan_Lembur_Per_Karyawan_Terpilih_2026-12-28");
        expect(multi.doc.getNumberOfPages()).toBe(2);

        const pdfBytes = Buffer.from(multi.doc.output("arraybuffer"));
        expect(pdfBytes.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    });

    it("builds clean filenames for single vs multiple employees", () => {
        const oneGroup = groupOvertimeByEmployee(arisDecemberRecords);
        expect(buildOvertimePdfFilename(oneGroup, { exportDateWib: "2026-12-28" })).toBe(
            "Laporan_Lembur_Aris_Sudarisman_2026-12-28",
        );
        expect(buildOvertimePdfFilename(oneGroup, { onlySelected: true, exportDateWib: "2026-12-28" })).toBe(
            "Laporan_Lembur_Aris_Sudarisman_Terpilih_2026-12-28",
        );
    });

    it("builds a PDF-matching ExcelJS workbook (1 worksheet per employee) with live PP 35/2021 formulas for manual editing", async () => {
        // Skips empty array cleanly
        await exportOvertimeRecords("excel", []);

        const mixedRecords: OvertimeExportItem[] = [
            // Karyawan 1: Aris Sudarisman (6 hari kerja, gaji 0 -> D6 kosong, formula E6/G..L siap aktif bila D6 diisi)
            ...arisDecemberRecords.slice(0, 2),
            // Karyawan 2: Siti Rahma (5 hari kerja, gaji Rp 5.190.000 -> header 1-8/9/10-dst, 10 jam libur = Rp 690.000)
            {
                ...secondEmployeeRecord,
                id: "ot-paid-5day",
                employeeId: "ID-NONOP-01",
                employee: { name: "Siti Rahma", position: "Staff QA" },
                date: "2026-12-20",
                hours: 10,
                approvedHours: 10,
                isHoliday: true,
                workDaySystem: 5,
                isShortestWorkday: false,
                monthlySalaryBasis: 5_190_000,
            },
            // Karyawan 3: Sudirman (6 hari kerja, gaji Rp 3.750.000 -> 3j hari kerja + 7j Sabtu terpendek + 11j Minggu)
            {
                ...arisDecemberRecords[1],
                id: "ot-paid-1",
                employeeId: "ID-SUDIRMAN",
                employee: { name: "Sudirman", position: "Foreman Produksi" },
                date: "2026-12-16",
                hours: 3,
                approvedHours: 3,
                isHoliday: false,
                workDaySystem: 6,
                isShortestWorkday: false,
                monthlySalaryBasis: 3_750_000,
            },
            {
                ...arisDecemberRecords[0],
                id: "ot-paid-2",
                employeeId: "ID-SUDIRMAN",
                employee: { name: "Sudirman", position: "Foreman Produksi" },
                date: "2026-12-19",
                hours: 7,
                approvedHours: 7,
                isHoliday: true,
                workDaySystem: 6,
                isShortestWorkday: true,
                monthlySalaryBasis: 3_750_000,
            },
            {
                ...arisDecemberRecords[0],
                id: "ot-paid-3",
                employeeId: "ID-SUDIRMAN",
                employee: { name: "Sudirman", position: "Foreman Produksi" },
                date: "2026-12-20",
                hours: 11,
                approvedHours: 11,
                isHoliday: true,
                workDaySystem: 6,
                isShortestWorkday: false,
                monthlySalaryBasis: 3_750_000,
            },
        ];

        const { workbook, groups, filename } = await buildOvertimeExcelWorkbook(mixedRecords, {
            startDate: "2026-12-01",
            endDate: "2026-12-31",
            exportDateWib: "2026-12-28",
        });

        expect(filename).toBe("Laporan_Lembur_Per_Karyawan_2026-12-28");
        expect(groups).toHaveLength(3);
        expect(workbook.worksheets.map((ws) => ws.name)).toEqual([
            "Aris Sudarisman",
            "Siti Rahma",
            "Sudirman",
        ]);

        // Sheet 1: Aris (gaji 0 -> D6 null, E6 formula result "", header 6 hari: 1-7 / 8 / 9-dst)
        const wsAris = workbook.getWorksheet("Aris Sudarisman")!;
        expect(wsAris.getCell("A2").value).toBe("Nama :");
        expect(wsAris.getCell("B2").value).toBe("Aris Sudarisman, S.T. (ID-24090023)");
        expect(wsAris.getCell("I5").value).toBe("1-7");
        expect(wsAris.getCell("J5").value).toBe("8");
        expect(wsAris.getCell("K5").value).toBe("9-dst");
        expect(wsAris.getCell("D6").value).toBeNull();
        expect((wsAris.getCell("E6").value as { formula: string; result?: unknown }).formula).toBe(
            'IF(ISNUMBER(D6),IF(D6>0,D6/173,""),"")',
        );
        expect((wsAris.getCell("E6").value as { formula: string; result?: unknown }).result ?? "").toBe("");
        // Total baris Aris (row 8: 2 baris data di row 6..7)
        expect(wsAris.getCell("A8").value).toBe("TOTAL JAM LEMBUR");
        expect(wsAris.getCell("F8").value).toEqual({ formula: "SUM(F6:F7)", result: 8 });
        expect((wsAris.getCell("L8").value as { formula: string; result?: unknown }).formula).toBe(
            'IF($E$6="","",SUM(L6:L7))',
        );
        expect((wsAris.getCell("L8").value as { formula: string; result?: unknown }).result ?? "").toBe("");

        // Sheet 2: Siti Rahma (5 hari kerja -> header adaptif 1-8 / 9 / 10-dst, 10 jam = Rp 690.000)
        const wsSiti = workbook.getWorksheet("Siti Rahma")!;
        expect(wsSiti.getCell("I5").value).toBe("1-8");
        expect(wsSiti.getCell("J5").value).toBe("9");
        expect(wsSiti.getCell("K5").value).toBe("10-dst");
        expect(wsSiti.getCell("D6").value).toBe(5_190_000);
        expect(wsSiti.getCell("E6").value).toEqual({
            formula: 'IF(ISNUMBER(D6),IF(D6>0,D6/173,""),"")',
            result: 30_000,
        });
        expect((wsSiti.getCell("I6").value as { result: number }).result).toBe(480_000);
        expect((wsSiti.getCell("J6").value as { result: number }).result).toBe(90_000);
        expect((wsSiti.getCell("K6").value as { result: number }).result).toBe(120_000);
        expect((wsSiti.getCell("L7").value as { result: number }).result).toBe(690_000);

        // Sheet 3: Sudirman (6 hari kerja + hari kerja terpendek Sabtu + catatan kaki di row 10)
        const wsSudirman = workbook.getWorksheet("Sudirman")!;
        expect(wsSudirman.getCell("C7").value).toBe("Lembur Hari Libur*");
        expect((wsSudirman.getCell("L9").value as { result: number }).result).toBeCloseTo(1_116_329.48, 2);
        expect(String(wsSudirman.getCell("A10").value)).toContain("hari kerja terpendek");

        // Pastikan workbook dapat diserialisasi menjadi file .xlsx (ZIP PK header) yang valid
        const xlsxBuf = Buffer.from(await workbook.xlsx.writeBuffer());
        expect(xlsxBuf.subarray(0, 2).toString("ascii")).toBe("PK");

        // Verifikasi juga kesetaraan nilai PDF untuk data yang sama
        const pdfOut = await buildOvertimePdfDocument(mixedRecords, { exportDateWib: "2026-12-28" });
        expect(pdfOut.doc.getNumberOfPages()).toBe(3);
        expect(pdfOut.groups[2].totalPayExact).toBeCloseTo(1_116_329.48, 2);
        expect(formatOvertimePdfRupiah(3_750_000)).toMatch(/^Rp\s3\.750\.000,00$/);
    });
});
