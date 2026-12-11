// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ReportsPage from "@/app/dashboard/reports/page";

const clientMocks = vi.hoisted(() => ({
    reportClientError: vi.fn(),
    getResponseErrorMessage: vi.fn(async (_response: Response, fallback: string) => fallback),
    exportToExcel: vi.fn(),
    exportToPdfMatrix: vi.fn(),
}));

vi.mock("@/lib/clientErrors", () => ({
    reportClientError: clientMocks.reportClientError,
    getResponseErrorMessage: clientMocks.getResponseErrorMessage,
}));
vi.mock("@/lib/export", () => ({
    exportToExcel: clientMocks.exportToExcel,
    exportToPdfMatrix: clientMocks.exportToPdfMatrix,
}));

function response(data: unknown): Response {
    return {
        ok: true,
        status: 200,
        json: vi.fn(async () => data),
        clone() { return this; },
    } as unknown as Response;
}

describe("ReportsPage", () => {
    beforeEach(() => {
        vi.resetAllMocks();
    });

    afterEach(() => {
        cleanup();
        vi.unstubAllGlobals();
    });

    it("renders notes and off-day reason after both clock lines in a matrix preview", async () => {
        vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
            const url = String(input);
            if (url === "/api/master/divisions" || url === "/api/master/departments" || url === "/api/employees?status=all") {
                return response([]);
            }
            if (url.startsWith("/api/export?")) {
                return response({
                    sheetName: "Rekap Presensi",
                    period: "2026-09-28",
                    totalRecords: 1,
                    headers: ["Nama Karyawan", "09-28"],
                    data: [{
                        "Nama Karyawan": "Budi",
                        "09-28": "23:00\n07:00\nCatatan: Tugas inventaris\nAlasan libur: Piket akhir pekan",
                    }],
                });
            }
            throw new Error(`Unexpected fetch ${url}`);
        }));
        const user = userEvent.setup();
        render(<ReportsPage />);

        await user.click(screen.getByRole("button", { name: "Preview" }));

        const note = await screen.findByText("Catatan: Tugas inventaris");
        const dateCell = note.closest("td");
        expect(dateCell).not.toBeNull();
        expect(within(dateCell!).getByText("23:00")).toBeInTheDocument();
        expect(within(dateCell!).getByText("07:00")).toBeInTheDocument();
        expect(within(dateCell!).getByText("Alasan libur: Piket akhir pekan")).toBeInTheDocument();
    });

    it("integrates master data and filters active, inactive, and all employees in preview queries", async () => {
        const exportUrls: string[] = [];
        vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
            const url = String(input);
            if (url === "/api/master/divisions") {
                return response([
                    { id: "div-1", name: "Operasional", isActive: true },
                    { id: "div-old", name: "Logistik Lama", isActive: false },
                ]);
            }
            if (url === "/api/master/departments") {
                return response([
                    { id: "dept-1", name: "Produksi", divisionId: "div-1", isActive: true },
                ]);
            }
            if (url === "/api/employees?status=all") {
                return response([
                    { employeeId: "EMP001", name: "Budi Aktif", departmentId: "dept-1", divisionId: null, isActive: true },
                    { employeeId: "EMP002", name: "Sari Nonaktif", departmentId: "dept-1", divisionId: "div-1", isActive: false },
                ]);
            }
            if (url.startsWith("/api/export?")) {
                exportUrls.push(url);
                return response({
                    sheetName: "Rekap Presensi",
                    period: "2026-12-01",
                    totalRecords: 1,
                    headers: ["Nama Karyawan", "12-01"],
                    data: [{ "Nama Karyawan": "Sari Nonaktif", "12-01": "08:00\n17:00" }],
                });
            }
            throw new Error(`Unexpected fetch ${url}`);
        }));

        const user = userEvent.setup();
        render(<ReportsPage />);

        const statusSelect = await screen.findByLabelText("Status Karyawan");
        const divisionSelect = screen.getByLabelText("Divisi (Opsional)");
        const employeeSelect = screen.getByLabelText("Karyawan (Opsional)");

        // Master data nonaktif tertanda jelas dan status bawaan adalah aktif
        expect(within(divisionSelect).getByRole("option", { name: "Logistik Lama (Nonaktif)" })).toBeInTheDocument();
        expect(within(employeeSelect).getByRole("option", { name: "Budi Aktif" })).toBeInTheDocument();
        expect(within(employeeSelect).queryByRole("option", { name: /Sari Nonaktif/ })).not.toBeInTheDocument();

        // Filter divisi tetap menemukan Budi Aktif meski divisionId=null (fallback via departemen)
        await user.selectOptions(divisionSelect, "div-1");
        expect(within(employeeSelect).getByRole("option", { name: "Budi Aktif" })).toBeInTheDocument();

        // Preview default mengirim status=active
        await user.click(screen.getByRole("button", { name: "Preview" }));
        expect(exportUrls.at(-1)).toContain("status=active");
        expect(exportUrls.at(-1)).toContain("divisionId=div-1");

        // Pindah ke Nonaktif: dropdown menampilkan karyawan nonaktif & query mengirim status=inactive
        await user.selectOptions(statusSelect, "inactive");
        expect(within(employeeSelect).getByRole("option", { name: "Sari Nonaktif (Nonaktif)" })).toBeInTheDocument();
        expect(within(employeeSelect).queryByRole("option", { name: "Budi Aktif" })).not.toBeInTheDocument();
        await user.selectOptions(employeeSelect, "EMP002");
        await user.click(screen.getByRole("button", { name: "Preview" }));
        expect(exportUrls.at(-1)).toContain("status=inactive");
        expect(exportUrls.at(-1)).toContain("employeeId=EMP002");

        // Pindah ke Semua: menampilkan aktif + nonaktif & mereset employeeId sebelumnya
        await user.selectOptions(statusSelect, "all");
        expect(within(employeeSelect).getByRole("option", { name: "Budi Aktif" })).toBeInTheDocument();
        expect(within(employeeSelect).getByRole("option", { name: "Sari Nonaktif (Nonaktif)" })).toBeInTheDocument();
        await user.click(screen.getByRole("button", { name: "Preview" }));
        expect(exportUrls.at(-1)).toContain("status=all");
        expect(exportUrls.at(-1)).not.toContain("employeeId=");
    });
});
