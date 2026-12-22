import { describe, expect, it } from "vitest";
import { buildSptPdfDocument } from "@/lib/exportSptPdf";
import {
    DEFAULT_SPT_COMPANY_SETTINGS,
    type SptDocumentDetailDto,
} from "@/lib/services/spt/types";

function makeSampleSpt(overrides: Partial<SptDocumentDetailDto> = {}): SptDocumentDetailDto {
    return {
        id: "spt-sample-1",
        companyCode: "WIG",
        companyProfile: DEFAULT_SPT_COMPANY_SETTINGS.WIG,
        sequenceNumber: 22,
        letterNumber: "22/SPT/HR/WIG/XII/2026",
        isManualNumber: false,
        status: "ISSUED",
        issueCity: "Sleman",
        issueDateWib: "2026-12-04",
        consideringText:
            "Bahwa dalam rangka pelaksanaan kegiatan lingkup PT. Wijaya Inovasi Gemilang, dengan ini menugaskan kepada nama tersebut dalam Surat Perintah Tugas ini untuk melakukan kegiatan tersebut.",
        purpose: "Bertemu Vendor Mesin di Surabaya",
        destination: "Surabaya",
        startDateWib: "2026-12-16",
        endDateWib: "2026-12-18",
        purposeDisplayText:
            "Dalam rangka Bertemu Vendor Mesin di Surabaya Pada tanggal 16 s.d 18 Desember 2026",
        signerEmployeeId: "ID-20100001",
        signerNameFull: "Apt. Jose Amadeus Abdi Aditya Laras Puspita, S.Farm",
        signerNameSignature: "apt. Jose Amadeus A. A. L. P., S. Farm",
        signerNip: "20100001",
        signerPosition: "Chief Executive Officer",
        showParafBox: true,
        parafRoles: [
            "General Manager",
            "Supervisor Finance, Accounting, Investment & Tax",
            "Human Resources",
        ],
        includeCostAttachment: true,
        attachmentTitle: "Biaya Insentif & Uang Makan Perjalanan Dinas Tujuan Surabaya",
        grandTotal: 3_330_000,
        columnTotals: {
            incentive: 1_845_000,
            mealBreakfast: 495_000,
            mealLunch: 495_000,
            mealDinner: 495_000,
            grandTotal: 3_330_000,
        },
        hasSignedScan: false,
        signedScanFileName: null,
        signedScanMimeType: null,
        signedScanUploadedAt: null,
        issuedAt: "2026-12-04T02:00:00.000Z",
        completedAt: null,
        cancelledAt: null,
        cancelReason: null,
        notes: null,
        createdAt: "2026-12-04T02:00:00.000Z",
        updatedAt: "2026-12-04T02:00:00.000Z",
        assignees: [
            {
                id: "a-1",
                sortOrder: 0,
                employeeId: "ID-24050016",
                displayName: "Ir. Anang Siswanto, ST.,MT.,IPM., ASEAN ENG",
                shortName: "Anang Siswanto",
                positionName: "General Manager",
                componentRoleLabel: "General Manager",
                tierId: "t-gm",
                tierNameSnapshot: "General Manager",
                subtotal: 1_500_000,
            },
            {
                id: "a-2",
                sortOrder: 1,
                employeeId: "ID-26050096",
                displayName: "Feri, S.TP., M.MT., CSCA.",
                shortName: "Feri",
                positionName: "Deputy General Manager",
                componentRoleLabel: "Deputy General Manager",
                tierId: "t-dgm",
                tierNameSnapshot: "Deputy General Manager",
                subtotal: 1_050_000,
            },
            {
                id: "a-3",
                sortOrder: 2,
                employeeId: "ID-24010010",
                displayName: "Sutikno",
                shortName: "Sutikno",
                positionName: "Supervisor Operation & Maintenance",
                componentRoleLabel: "Supervisor",
                tierId: "t-spv",
                tierNameSnapshot: "Supervisor",
                subtotal: 780_000,
            },
        ],
        dailyCosts: ["2026-12-16", "2026-12-17", "2026-12-18"].flatMap((d, idx) => [
            { id: `d-${idx}-1`, assigneeId: "a-1", employeeId: "ID-24050016", costDateWib: d, incentive: 275_000, mealBreakfast: 75_000, mealLunch: 75_000, mealDinner: 75_000, rowTotal: 500_000 },
            { id: `d-${idx}-2`, assigneeId: "a-2", employeeId: "ID-26050096", costDateWib: d, incentive: 200_000, mealBreakfast: 50_000, mealLunch: 50_000, mealDinner: 50_000, rowTotal: 350_000 },
            { id: `d-${idx}-3`, assigneeId: "a-3", employeeId: "ID-24010010", costDateWib: d, incentive: 140_000, mealBreakfast: 40_000, mealLunch: 40_000, mealDinner: 40_000, rowTotal: 260_000 },
        ]),
        ...overrides,
    };
}

describe("exportSptPdf — Surat Perintah Tugas PDF Generator", () => {
    it("generates a 2-page PDF when cost attachment is enabled (Page 1 SPT + Page 2 Lampiran Biaya)", () => {
        const pdf = buildSptPdfDocument(makeSampleSpt());
        expect(pdf.getNumberOfPages()).toBe(2);
        const bytes = Buffer.from(pdf.output("arraybuffer"));
        expect(bytes.subarray(0, 5).toString("ascii")).toBe("%PDF-");
        expect(bytes.length).toBeGreaterThan(2000);
    });

    it("generates a 1-page PDF when cost attachment is disabled", () => {
        const pdf = buildSptPdfDocument(
            makeSampleSpt({
                includeCostAttachment: false,
                dailyCosts: [],
                grandTotal: 0,
            })
        );
        expect(pdf.getNumberOfPages()).toBe(1);
    });

    it("supports MKI kop surat without error", () => {
        const pdf = buildSptPdfDocument(
            makeSampleSpt({
                companyCode: "MKI",
                companyProfile: DEFAULT_SPT_COMPANY_SETTINGS.MKI,
                letterNumber: "01/SPT/HR/MKI/XII/2026",
            })
        );
        expect(pdf.getNumberOfPages()).toBe(2);
    });
});
