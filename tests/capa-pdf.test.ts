import { describe, it, expect } from "vitest";
import { buildCapaPdfDocument } from "@/lib/exportCapaPdf";
import type { CapaDocumentDto } from "@/lib/services/capa/types";

function sampleDto(itemCount = 2): CapaDocumentDto {
    const items = Array.from({ length: itemCount }, (_, i) => ({
        id: `item-${i + 1}`,
        itemNo: i + 1,
        finding: `SOP ke-${i + 1} belum diperbarui sesuai ketentuan audit internal dan keamanan kontainer ekspor.`,
        category: "MINOR" as const,
        requirement: `CPKB Bab ${i + 1} / ISO 9001 Klausul 10.2`,
        rootCauseAnalysis: "Belum dilakukan sosialisasi berkala kepada unit pelaksana.",
        correctiveAction: "Revisi dokumen SOP dan lakukan briefing tim terkait.",
        preventiveAction: "Jadwalkan review SOP otomatis setiap 6 bulan.",
        picEmployeeId: "WIG101",
        pic: { employeeId: "WIG101", name: "Feri Setiawan", department: "Export", position: "Staff" },
        dueDateWib: "2027-01-10",
        dueAt: "2027-01-10T16:59:59.000Z",
        status: "COMPLETED" as const,
        meetingTaskId: `mt-${i + 1}`,
        meetingTaskAssigneeStatus: "SELESAI",
        completedAt: "2027-01-05T10:00:00.000Z",
        verifiedByEmployeeId: "WIG010",
        submissions: [
            {
                id: `sub-${i + 1}`,
                attemptNo: 1,
                verdict: "DITERIMA",
                note: "Selesai diperbaiki.",
                createdAt: "2027-01-04T09:00:00.000Z",
                verifiedBy: "WIG010",
                verifiedAt: "2027-01-05T10:00:00.000Z",
                verifyNote: "Sesuai",
                attachments: [{ id: `att-${i + 1}`, mimeType: "application/pdf", size: 20480, createdAt: "2027-01-04T09:00:00.000Z" }],
            },
        ],
    }));

    return {
        id: "capa-pdf-1",
        kind: "INTERNAL",
        companyCode: "MKI",
        docDepartmentCode: "QA",
        docCategoryCode: "R",
        capaCode: "MKI/QA/R/20261215/00001",
        sequenceNumber: "1",
        formDocNumber: "MKI/QA/R/011",
        formRevision: "00",
        formEffectiveDate: "02/01/25",
        purpose: "Audit Internal CPKB & Ekspor",
        auditDateWib: "2026-12-15",
        status: "CLOSED",
        maker: { employeeId: "WIG010", name: "Dinda", department: "QA", position: "Auditor" },
        auditor: { employeeId: "WIG010", name: "Dinda", department: "QA", position: "Auditor" },
        auditee: { employeeId: "WIG101", name: "Feri Setiawan", department: "Export", position: "SPV" },
        knownBy: { employeeId: "WIG005", name: "Budi", department: "Operasional", position: "Manager" },
        releasedDateWib: "2026-12-15",
        dueDateWib: "2027-01-21",
        remainingWorkingDays: 5,
        isOverdue: false,
        itemCount,
        completedItemCount: itemCount,
        reissueCount: 0,
        createdAt: "2026-12-15T02:00:00.000Z",
        updatedAt: "2027-01-05T10:00:00.000Z",
        qaReleasedByEmployeeId: "WIG020",
        qaReleasedByName: "Sari QA",
        qaReleasedAt: "2026-12-15T03:00:00.000Z",
        qaReleaseNote: "OK",
        qaReturnNote: null,
        matrixSubmittedAt: "2026-12-16T04:00:00.000Z",
        matrixReviewedAt: "2026-12-17T04:00:00.000Z",
        matrixReviewNote: "Sesuai",
        auditorCompletedAt: "2027-01-05T10:00:00.000Z",
        finalVerifiedByEmployeeId: "WIG099",
        finalVerifiedByName: "Rina Kepala Quality",
        finalVerifiedAt: "2027-01-06T08:00:00.000Z",
        finalVerifyNote: "Dokumen lengkap.",
        finalSignaturePayload: null,
        reissueReason: null,
        reissuedFrom: null,
        reissuedChild: null,
        closedAt: "2027-01-06T08:00:00.000Z",
        cancelReason: null,
        items,
        histories: [],
        actions: {
            canResubmitRequest: false,
            canQaReview: false,
            canSubmitMatrix: false,
            canAuditorReviewMatrix: false,
            canQualityHeadFinalVerify: false,
            canReissue: false,
            canCancel: false,
            canExportPdf: true,
        },
    };
}

describe("exportCapaPdf (MKI & WIG)", () => {
    it("menghasilkan PDF A4 landscape >= 2 halaman untuk MKI dengan halaman verifikasi akhir Kepala Bagian Quality", () => {
        const pdf = buildCapaPdfDocument(sampleDto(2), { generatedAtIso: "2026-12-15T03:00:00.000Z" });
        expect(pdf.getNumberOfPages()).toBeGreaterThanOrEqual(2);
        const bytes = pdf.output("arraybuffer");
        expect(Buffer.from(bytes).subarray(0, 5).toString("ascii")).toBe("%PDF-");
    });

    it("menghasilkan PDF A4 landscape >= 2 halaman untuk kop WIG (WIG/QA/R/011)", () => {
        const dto = sampleDto(2);
        dto.companyCode = "WIG";
        dto.capaCode = "WIG/QA/R/20261215/00002";
        dto.formDocNumber = "WIG/QA/R/011";
        const pdf = buildCapaPdfDocument(dto, { generatedAtIso: "2026-12-15T03:00:00.000Z" });
        expect(pdf.getNumberOfPages()).toBeGreaterThanOrEqual(2);
        const bytes = pdf.output("arraybuffer");
        expect(Buffer.from(bytes).subarray(0, 5).toString("ascii")).toBe("%PDF-");
    });

    it("menambah halaman tabel otomatis bila temuan banyak sambil tetap menyediakan halaman tanda tangan akhir", () => {
        const pdf = buildCapaPdfDocument(sampleDto(15), { generatedAtIso: "2026-12-15T03:00:00.000Z" });
        expect(pdf.getNumberOfPages()).toBeGreaterThanOrEqual(3);
    });
});
