// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AttendanceCorrectionTab } from "@/app/dashboard/attendance/components/AttendanceCorrectionTab";
import { exportToExcel, exportToPdfTable } from "@/lib/export";

vi.mock("@/components/Toast", () => ({ useToast: () => vi.fn() }));
vi.mock("@/components/ConfirmModal", () => ({ useConfirm: () => vi.fn() }));
vi.mock("@/lib/export", () => ({ exportToExcel: vi.fn(), exportToPdfTable: vi.fn() }));
vi.mock("@/hooks/useTablePagination", () => ({
    useTablePagination: () => ({
        currentPage: 1,
        pageSize: 10,
        setPage: vi.fn(),
        setPageSize: vi.fn(),
    }),
}));

const correction = {
    id: "corr-1",
    employeeId: "ID-001",
    targetDate: "2026-09-27",
    proposedClockIn: "2026-09-27T16:00:00.000Z",
    proposedClockOut: "2026-09-28T00:00:00.000Z",
    reason: "Lupa clock-out",
    attachmentUrl: null,
    status: "PENDING" as const,
    assignedManagerId: null,
    createdAt: "2026-09-28T01:00:00.000Z",
};

const props = {
    corrections: [correction],
    loading: false,
    error: "",
    processingIds: new Set<string>(),
    getEmpInfo: () => ({ name: "Budi", department: "IT", division: "Tech" }),
};

describe("AttendanceCorrectionTab", () => {
    beforeEach(() => vi.resetAllMocks());
    afterEach(() => cleanup());

    it("renders proposed times in WIB and locks the row while its PATCH is in flight", async () => {
        const handleCorrectionAction = vi.fn(async () => {
            await new Promise((resolve) => setTimeout(resolve, 50));
            return true;
        });
        const { rerender } = render(
            <AttendanceCorrectionTab {...props} handleCorrectionAction={handleCorrectionAction} />
        );

        expect(screen.getByText(/23[.:]00 WIB/)).toBeInTheDocument();

        const approve = screen.getByTitle("Terima Langsung");
        await userEvent.click(approve);
        await waitFor(() => expect(handleCorrectionAction).toHaveBeenCalledTimes(1));

        rerender(
            <AttendanceCorrectionTab
                {...props}
                processingIds={new Set(["corr-1"])}
                handleCorrectionAction={handleCorrectionAction}
            />
        );
        expect(screen.getByTitle("Terima Langsung")).toBeDisabled();
    });

    it("exports selected attendance corrections to PDF and Excel via BulkActionBar", async () => {
        const user = userEvent.setup();
        render(
            <AttendanceCorrectionTab
                {...props}
                exportDateWib="2026-09-28"
                handleCorrectionAction={vi.fn(async () => true)}
            />
        );

        const selectAllHeaderButton = screen.getByTitle("Pilih halaman ini");
        const table = selectAllHeaderButton.closest("table");
        const firstBodyRowCheckbox = table?.querySelector("tbody tr button");
        expect(firstBodyRowCheckbox).toBeTruthy();
        await user.click(firstBodyRowCheckbox as HTMLElement);

        const pdfButton = screen.getByRole("button", { name: /Ekspor PDF \(1\)/ });
        const excelButton = screen.getByRole("button", { name: /Ekspor Excel \(1\)/ });
        expect(pdfButton).toBeInTheDocument();
        expect(excelButton).toBeInTheDocument();

        await user.click(pdfButton);
        await waitFor(() => expect(exportToPdfTable).toHaveBeenCalledTimes(1));
        expect(exportToPdfTable).toHaveBeenCalledWith(
            [expect.arrayContaining(["ID-001", "Budi", "IT", "2026-09-27", "Lupa clock-out", "Menunggu"])],
            ["NIP", "Nama", "Departemen", "Target Tanggal", "Jam Usulan (WIB)", "Diajukan (WIB)", "Alasan", "Status"],
            "Daftar Pengajuan Koreksi Presensi",
            "Laporan_Koreksi_Presensi_Terpilih_2026-09-28",
            "Data Terpilih: 1 pengajuan koreksi",
            expect.objectContaining({ orientation: "l" })
        );

        await user.click(excelButton);
        await waitFor(() => expect(exportToExcel).toHaveBeenCalledTimes(1));
        expect(exportToExcel).toHaveBeenCalledWith(
            [expect.objectContaining({ employeeId: "ID-001", name: "Budi", targetDate: "2026-09-27", status: "Menunggu" })],
            expect.any(Array),
            "Koreksi_Presensi_Terpilih_2026-09-28",
            "Koreksi Presensi"
        );
    });
});
