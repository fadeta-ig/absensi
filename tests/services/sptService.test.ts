import { beforeEach, describe, expect, it, vi } from "vitest";

const mockPrisma = vi.hoisted(() => ({
    employee: { findMany: vi.fn() },
    appSetting: { findUnique: vi.fn() },
    sptSequence: { update: vi.fn(), findMany: vi.fn() },
    sptDocument: {
        findUnique: vi.fn(),
        findUniqueOrThrow: vi.fn(),
        findMany: vi.fn(),
        groupBy: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
    },
    sptAssignee: {
        createMany: vi.fn(),
        deleteMany: vi.fn(),
    },
    sptDailyCost: {
        createMany: vi.fn(),
        deleteMany: vi.fn(),
    },
    auditLog: { create: vi.fn() },
    $transaction: vi.fn(),
    $executeRaw: vi.fn(),
    $queryRaw: vi.fn(),
}));

const mockLogAction = vi.hoisted(() => vi.fn());

vi.mock("@/lib/prisma", () => ({ prisma: mockPrisma }));
vi.mock("@/lib/services/auditService", () => ({
    logAction: mockLogAction,
}));

import {
    buildDefaultPurposeDisplayText,
    enumerateCalendarDates,
    formatRupiahSpt,
    formatSptDateRange,
    formatSptLetterNumber,
    formatSptNip,
} from "@/lib/services/spt/types";
import {
    computeSptColumnTotals,
    createSptDocument,
    deleteSptDraft,
    listSptDocuments,
    updateSptDocument,
} from "@/lib/services/spt/service";

const ACTOR = { userId: "user-wig001", username: "WIG001" };

function buildSampleDetailRow(overrides: Record<string, unknown> = {}) {
    return {
        id: "spt-1",
        companyCode: "WIG",
        sequenceNumber: 23,
        letterNumber: "23/SPT/HR/WIG/XII/2026",
        isManualNumber: false,
        status: "ISSUED",
        issueCity: "Sleman",
        issueDateWib: "2026-12-04",
        consideringText: "Bahwa dalam rangka pelaksanaan kegiatan lingkup PT. Wijaya Inovasi Gemilang...",
        purpose: "Bertemu Vendor Mesin di Surabaya",
        destination: "Surabaya",
        startDateWib: "2026-12-16",
        endDateWib: "2026-12-18",
        purposeDisplayText: null,
        signerEmployeeId: "ID-20100001",
        signerNameFull: "Apt. Jose Amadeus Abdi Aditya Laras Puspita, S.Farm",
        signerNameSignature: "apt. Jose Amadeus A. A. L. P., S. Farm",
        signerNip: "20100001",
        signerPosition: "Chief Executive Officer",
        showParafBox: true,
        parafRolesJson: JSON.stringify(["General Manager", "Supervisor Finance, Accounting, Investment & Tax", "Human Resources"]),
        includeCostAttachment: true,
        attachmentTitle: null,
        grandTotal: 3_330_000,
        signedScanPath: null,
        signedScanFileName: null,
        signedScanMimeType: null,
        signedScanUploadedAt: null,
        issuedAt: new Date("2026-12-04T02:00:00.000Z"),
        completedAt: null,
        cancelledAt: null,
        cancelReason: null,
        notes: null,
        createdByUserId: "user-wig001",
        createdAt: new Date("2026-12-04T02:00:00.000Z"),
        updatedAt: new Date("2026-12-04T02:00:00.000Z"),
        assignees: [
            {
                id: "a-1",
                sptId: "spt-1",
                sortOrder: 0,
                employeeId: "ID-24050016",
                displayName: "Ir. Anang Siswanto, ST.,MT.,IPM., ASEAN ENG",
                shortName: "Anang Siswanto",
                positionName: "General Manager",
                componentRoleLabel: "General Manager",
                tierId: "t-gm",
                tierNameSnapshot: "General Manager",
                subtotal: 1_500_000,
                createdAt: new Date(),
            },
            {
                id: "a-2",
                sptId: "spt-1",
                sortOrder: 1,
                employeeId: "ID-26050096",
                displayName: "Feri, S.TP., M.MT., CSCA.",
                shortName: "Feri",
                positionName: "Deputy General Manager",
                componentRoleLabel: "Deputy General Manager",
                tierId: "t-dgm",
                tierNameSnapshot: "Deputy General Manager",
                subtotal: 1_050_000,
                createdAt: new Date(),
            },
            {
                id: "a-3",
                sptId: "spt-1",
                sortOrder: 2,
                employeeId: "ID-24010010",
                displayName: "Sutikno",
                shortName: "Sutikno",
                positionName: "Supervisor Operation & Maintenance",
                componentRoleLabel: "Supervisor",
                tierId: "t-spv",
                tierNameSnapshot: "Supervisor",
                subtotal: 780_000,
                createdAt: new Date(),
            },
        ],
        dailyCosts: ["2026-12-16", "2026-12-17", "2026-12-18"].flatMap((d, dIdx) => [
            { id: `c-${dIdx}-1`, sptId: "spt-1", assigneeId: "a-1", costDateWib: d, incentive: 275_000, mealBreakfast: 75_000, mealLunch: 75_000, mealDinner: 75_000, rowTotal: 500_000, assignee: { employeeId: "ID-24050016", sortOrder: 0 } },
            { id: `c-${dIdx}-2`, sptId: "spt-1", assigneeId: "a-2", costDateWib: d, incentive: 200_000, mealBreakfast: 50_000, mealLunch: 50_000, mealDinner: 50_000, rowTotal: 350_000, assignee: { employeeId: "ID-26050096", sortOrder: 1 } },
            { id: `c-${dIdx}-3`, sptId: "spt-1", assigneeId: "a-3", costDateWib: d, incentive: 140_000, mealBreakfast: 40_000, mealLunch: 40_000, mealDinner: 40_000, rowTotal: 260_000, assignee: { employeeId: "ID-24010010", sortOrder: 2 } },
        ]),
        ...overrides,
    };
}

describe("SPT Domain Helpers & Service", () => {
    beforeEach(() => {
        vi.resetAllMocks();
        mockLogAction.mockResolvedValue(undefined);
        mockPrisma.appSetting.findUnique.mockResolvedValue(null);
        mockPrisma.$transaction.mockImplementation(async (cb: (tx: typeof mockPrisma) => Promise<unknown>) => cb(mockPrisma));
        mockPrisma.$executeRaw.mockResolvedValue(1);
        mockPrisma.$queryRaw.mockResolvedValue([]);
    });

    it("formats letter numbers, Indonesian date ranges, NIP, and Rupiah cleanly", () => {
        expect(formatSptLetterNumber(22, "WIG", "2026-12-04")).toBe("22/SPT/HR/WIG/XII/2026");
        expect(formatSptLetterNumber(1, "MKI", "2027-01-15")).toBe("01/SPT/HR/MKI/I/2027");
        expect(formatSptNip("ID-20100001")).toBe("20100001");
        expect(formatSptDateRange("2026-12-16", "2026-12-18")).toBe("16 s.d 18 Desember 2026");
        expect(formatSptDateRange("2026-12-30", "2027-01-02")).toBe("30 Desember 2026 s.d 02 Januari 2027");
        expect(formatSptDateRange("2026-12-16", "2026-12-16")).toBe("16 Desember 2026");
        expect(buildDefaultPurposeDisplayText("Bertemu Vendor Mesin di Surabaya", "2026-12-16", "2026-12-18")).toBe(
            "Dalam rangka Bertemu Vendor Mesin di Surabaya Pada tanggal 16 s.d 18 Desember 2026"
        );
        expect(enumerateCalendarDates("2026-12-16", "2026-12-18")).toEqual(["2026-12-16", "2026-12-17", "2026-12-18"]);
        expect(formatRupiahSpt(275_000)).toBe("Rp. 275.000");
        expect(formatRupiahSpt(0, true)).toBe("-");
    });

    it("computes exact column totals without manual spreadsheet drift (3x165k = 495k per meal column, Grand Total 3.330.000)", () => {
        const sample = buildSampleDetailRow();
        const totals = computeSptColumnTotals(sample.dailyCosts);
        expect(totals).toEqual({
            incentive: 1_845_000,
            mealBreakfast: 495_000,
            mealLunch: 495_000,
            mealDinner: 495_000,
            grandTotal: 3_330_000,
        });
    });

    it("allocates sequential number atomically when publishing SPT immediately and persists server-computed grandTotal", async () => {
        mockPrisma.employee.findMany.mockResolvedValue([
            { employeeId: "ID-24050016" },
            { employeeId: "ID-20100001" },
        ]);
        mockPrisma.sptSequence.update.mockResolvedValue({ lastValue: 23 });
        mockPrisma.sptDocument.findUnique.mockResolvedValue(null);
        mockPrisma.sptDocument.create.mockResolvedValue({ id: "spt-1" });
        mockPrisma.sptAssignee.createMany.mockResolvedValue({ count: 1 });
        mockPrisma.sptDailyCost.createMany.mockResolvedValue({ count: 1 });
        mockPrisma.sptDocument.findUniqueOrThrow.mockResolvedValue(buildSampleDetailRow());

        const created = await createSptDocument(
            {
                companyCode: "WIG",
                isManualNumber: false,
                issueCity: "Sleman",
                issueDateWib: "2026-12-04",
                consideringText: "Bahwa dalam rangka pelaksanaan kegiatan lingkup PT. Wijaya Inovasi Gemilang...",
                purpose: "Bertemu Vendor Mesin di Surabaya",
                destination: "Surabaya",
                startDateWib: "2026-12-16",
                endDateWib: "2026-12-18",
                signerEmployeeId: "ID-20100001",
                signerNameFull: "Apt. Jose Amadeus Abdi Aditya Laras Puspita, S.Farm",
                signerNameSignature: "apt. Jose Amadeus A. A. L. P., S. Farm",
                signerNip: "20100001",
                signerPosition: "Chief Executive Officer",
                showParafBox: true,
                parafRoles: ["General Manager", "Human Resources"],
                includeCostAttachment: true,
                publishImmediately: true,
                assignees: [
                    {
                        employeeId: "ID-24050016",
                        displayName: "Ir. Anang Siswanto, ST.,MT.,IPM., ASEAN ENG",
                        shortName: "Anang Siswanto",
                        positionName: "General Manager",
                        componentRoleLabel: "General Manager",
                    },
                ],
                dailyCosts: [
                    { employeeId: "ID-24050016", costDateWib: "2026-12-16", incentive: 275_000, mealBreakfast: 75_000, mealLunch: 75_000, mealDinner: 75_000 },
                ],
            },
            ACTOR
        );

        expect(created.letterNumber).toBe("23/SPT/HR/WIG/XII/2026");
        expect(mockPrisma.sptAssignee.createMany).toHaveBeenCalledTimes(1);
        expect(mockPrisma.sptDailyCost.createMany).toHaveBeenCalledTimes(1);
        expect(mockPrisma.sptDocument.create).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({
                    sequenceNumber: 23,
                    letterNumber: "23/SPT/HR/WIG/XII/2026",
                    status: "ISSUED",
                    grandTotal: 500_000,
                }),
            })
        );
    });

    it("rejects duplicate manual letter numbers with 409 and protects issued documents from hard deletion", async () => {
        mockPrisma.employee.findMany.mockResolvedValue([{ employeeId: "ID-24050016" }]);
        mockPrisma.sptDocument.findUnique.mockResolvedValueOnce({ id: "existing-spt" });

        await expect(
            createSptDocument(
                {
                    companyCode: "WIG",
                    isManualNumber: true,
                    letterNumber: "22/SPT/HR/WIG/XII/2026",
                    issueCity: "Sleman",
                    issueDateWib: "2026-12-04",
                    consideringText: "Bahwa dalam rangka pelaksanaan kegiatan lingkup PT. Wijaya Inovasi Gemilang...",
                    purpose: "Bertemu Vendor",
                    destination: "Surabaya",
                    startDateWib: "2026-12-16",
                    endDateWib: "2026-12-18",
                    signerNameFull: "CEO",
                    signerNameSignature: "CEO",
                    signerNip: "20100001",
                    signerPosition: "Chief Executive Officer",
                    showParafBox: true,
                    parafRoles: ["General Manager"],
                    includeCostAttachment: false,
                    publishImmediately: true,
                    assignees: [
                        {
                            employeeId: "ID-24050016",
                            displayName: "Anang",
                            shortName: "Anang",
                            positionName: "General Manager",
                            componentRoleLabel: "General Manager",
                        },
                    ],
                    dailyCosts: [],
                },
                ACTOR
            )
        ).rejects.toMatchObject({ statusCode: 409, code: "DUPLICATE_LETTER_NUMBER" });

        // Issued documents cannot be deleted
        mockPrisma.sptDocument.findUnique.mockResolvedValueOnce({
            id: "spt-1",
            status: "ISSUED",
            letterNumber: "23/SPT/HR/WIG/XII/2026",
            signedScanPath: null,
        });
        await expect(deleteSptDraft("spt-1", ACTOR)).rejects.toMatchObject({ statusCode: 409 });

        // Cancelled documents cannot be edited further
        mockPrisma.sptDocument.findUnique.mockResolvedValueOnce(buildSampleDetailRow({ status: "CANCELLED" }));
        await expect(
            updateSptDocument("spt-1", { action: "SAVE", destination: "Jakarta" }, ACTOR)
        ).rejects.toMatchObject({ statusCode: 409 });

        // Already issued documents reject duplicate ISSUE action (409)
        mockPrisma.sptDocument.findUnique.mockResolvedValueOnce(buildSampleDetailRow({ status: "ISSUED" }));
        await expect(
            updateSptDocument("spt-1", { action: "ISSUE" }, ACTOR)
        ).rejects.toMatchObject({ statusCode: 409, code: "ALREADY_ISSUED" });

        // Already issued documents reject clearing letterNumber to empty string (400)
        mockPrisma.employee.findMany.mockResolvedValueOnce([{ employeeId: "ID-24050016" }, { employeeId: "ID-26050096" }, { employeeId: "ID-24010010" }, { employeeId: "ID-20100001" }]);
        mockPrisma.sptDocument.findUnique.mockResolvedValueOnce(buildSampleDetailRow({ status: "ISSUED", isManualNumber: true }));
        await expect(
            updateSptDocument("spt-1", { action: "SAVE", isManualNumber: true, letterNumber: "   " }, ACTOR)
        ).rejects.toMatchObject({ statusCode: 400 });
    });

    it("lists SPT documents using minimal select and derives total from groupBy without redundant count query", async () => {
        mockPrisma.sptDocument.findMany.mockResolvedValueOnce([
            {
                id: "spt-1",
                companyCode: "WIG",
                sequenceNumber: 23,
                letterNumber: "23/SPT/HR/WIG/XII/2026",
                isManualNumber: false,
                status: "ISSUED",
                issueCity: "Sleman",
                issueDateWib: "2026-12-04",
                purpose: "Bertemu Vendor",
                destination: "Surabaya",
                startDateWib: "2026-12-16",
                endDateWib: "2026-12-18",
                includeCostAttachment: true,
                grandTotal: 3_330_000,
                signedScanPath: null,
                signedScanFileName: null,
                createdAt: new Date("2026-12-04T02:00:00.000Z"),
                updatedAt: new Date("2026-12-04T02:00:00.000Z"),
                assignees: [{ displayName: "Ir. Anang", shortName: "Anang" }],
            },
        ]);
        mockPrisma.sptDocument.groupBy.mockResolvedValueOnce([
            { status: "ISSUED", _count: { _all: 3 }, _sum: { grandTotal: 5_000_000 } },
            { status: "DRAFT", _count: { _all: 2 }, _sum: { grandTotal: 1_000_000 } },
        ]);

        const res = await listSptDocuments({ page: 1, limit: 10 });
        expect(res.pagination.total).toBe(5);
        expect(res.summary).toEqual({
            total: 5,
            draft: 2,
            issued: 3,
            completed: 0,
            cancelled: 0,
            totalActiveBudget: 5_000_000,
        });
        expect(res.data).toHaveLength(1);
    });
});
