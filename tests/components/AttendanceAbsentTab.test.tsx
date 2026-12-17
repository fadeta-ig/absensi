// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AttendanceAbsentTab } from "@/app/dashboard/attendance/components/AttendanceAbsentTab";
import { exportToExcel, exportToPdfTable } from "@/lib/export";

vi.mock("@/components/Toast", () => ({ useToast: () => vi.fn() }));
vi.mock("@/lib/export", () => ({ exportToExcel: vi.fn(), exportToPdfTable: vi.fn() }));

const absentEmployees = [
    {
        employeeId: "ID-001",
        name: "Budi",
        department: "IT",
        division: "Tech",
        position: "Staff",
        phone: "0812345678",
        email: null,
        statusType: "unpresent" as const,
        statusLabel: "Belum Hadir",
        notes: "Shift: 08:00 - 17:00",
    },
    {
        employeeId: "ID-002",
        name: "Siti",
        department: "HR",
        division: "Ops",
        position: "Staff",
        phone: null,
        email: null,
        statusType: "on_leave" as const,
        statusLabel: "Cuti Tahunan",
        notes: "Liburan keluarga",
    },
    {
        employeeId: "ID-003",
        name: "Andi",
        department: "IT",
        division: "Tech",
        position: "Staff",
        phone: "0812345679",
        email: null,
        statusType: "pending_leave" as const,
        statusLabel: "Menunggu Persetujuan",
        notes: "Pengajuan Izin Sakit menunggu persetujuan HR: Demam",
    },
];

describe("AttendanceAbsentTab", () => {
    beforeEach(() => vi.resetAllMocks());
    afterEach(() => cleanup());

    it("keeps leave reasons readable without hover and counts one evaluation date", () => {
        render(
            <AttendanceAbsentTab
                targetDate="2026-09-28"
                onTargetDateChange={vi.fn()}
                maxDate="2026-09-28"
                absentEmployees={absentEmployees}
                departments={[]}
                divisions={[]}
            />
        );

        expect(screen.getByText("Liburan keluarga")).toBeInTheDocument();
        expect(screen.getByText("Belum Hadir")).toBeInTheDocument();
        expect(screen.getByText("Cuti Tahunan")).toBeInTheDocument();
        expect(screen.getAllByText("Menunggu Persetujuan")).toHaveLength(2); // kartu statistik + badge baris
        expect(screen.getByText(/Pengajuan Izin Sakit menunggu persetujuan HR/)).toBeInTheDocument();
        // WhatsApp nag hanya untuk yang benar-benar tanpa kabar (1 baris: Budi)
        expect(screen.getAllByTitle("Kirim pengingat WhatsApp")).toHaveLength(1);
        expect(screen.getByTitle("Ganti tanggal evaluasi")).toHaveAttribute("max", "2026-09-28");
        expect(screen.getByTitle("Kirim pengingat WhatsApp")).toBeInTheDocument();
    });

    it("exports only selected absent employees to PDF and Excel via BulkActionBar", async () => {
        const user = userEvent.setup();
        render(
            <AttendanceAbsentTab
                targetDate="2026-09-28"
                onTargetDateChange={vi.fn()}
                maxDate="2026-09-28"
                absentEmployees={absentEmployees}
                departments={[]}
                divisions={[]}
            />
        );

        const selectAllHeaderButton = screen.getByTitle("Pilih halaman ini");
        const table = selectAllHeaderButton.closest("table");
        const firstBodyRowCheckbox = table?.querySelector("tbody tr button");
        expect(firstBodyRowCheckbox).toBeTruthy();
        await user.click(firstBodyRowCheckbox as HTMLElement);

        const pdfButton = screen.getByRole("button", { name: /Ekspor PDF Terpilih \(1\)/ });
        const excelButton = screen.getByRole("button", { name: /Ekspor Excel Terpilih \(1\)/ });
        expect(pdfButton).toBeInTheDocument();
        expect(excelButton).toBeInTheDocument();

        await user.click(pdfButton);
        await waitFor(() => expect(exportToPdfTable).toHaveBeenCalledTimes(1));
        expect(exportToPdfTable).toHaveBeenCalledWith(
            [["ID-001", "Budi", "IT", "Tech", "Staff", "0812345678", "Belum Hadir", "Shift: 08:00 - 17:00"]],
            ["NIP", "Nama", "Departemen", "Divisi", "Jabatan", "No. HP", "Status", "Keterangan"],
            "Daftar Karyawan Belum Hadir (2026-09-28)",
            "Laporan_Belum_Hadir_Terpilih_2026-09-28",
            "Tanggal Evaluasi: 2026-09-28 • Data Terpilih: 1 Karyawan",
            expect.objectContaining({ orientation: "l" })
        );

        await user.click(excelButton);
        await waitFor(() => expect(exportToExcel).toHaveBeenCalledTimes(1));
        expect(exportToExcel).toHaveBeenCalledWith(
            [expect.objectContaining({ employeeId: "ID-001", name: "Budi", statusLabel: "Belum Hadir" })],
            expect.any(Array),
            "Karyawan_Belum_Hadir_Terpilih_2026-09-28",
            "Belum Hadir"
        );
    });
});
