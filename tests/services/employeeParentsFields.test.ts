import { describe, expect, it, vi } from "vitest";
import { readFile } from "fs/promises";
import path from "path";
import * as XLSX from "xlsx";

vi.mock("@/lib/env", () => ({
    env: {
        DATABASE_URL: "mysql://user:pass@localhost:3306/test",
        JWT_SECRET: "test-jwt-secret-at-least-sixteen",
        PII_ENCRYPTION_KEY: "test-pii-key-that-is-stable-and-long-enough",
    },
}));

import { employeeCreateSchema, employeeUpdateSchema } from "@/lib/validations/validationSchemas";
import { applyEmployeePrivateData, serializeEmployeePrivateData } from "@/lib/services/employeePrivateService";
import { parseExcel } from "@/lib/services/bulk-import/parser";
import { TEMPLATE_HEADERS } from "@/lib/services/bulk-import/types";

describe("Employee motherName & fatherName (optional, encrypted, synced)", () => {
    const baseCreatePayload = {
        employeeId: "ID-26129999",
        name: "Budi Uji",
        email: "budi.uji@example.invalid",
        phone: "081234567890",
        departmentId: "dept-1",
        positionId: "pos-1",
        joinDate: "2026-12-01",
    };

    it("memvalidasi motherName & fatherName sebagai opsional di create & update schema", () => {
        // Kosong / tidak dikirim -> valid
        const minimal = employeeCreateSchema.safeParse(baseCreatePayload);
        expect(minimal.success).toBe(true);

        // String kosong / spasi -> lolos validasi ("" -> null, "   " -> "" lalu encryptPii("") menyimpan null)
        const emptyStrings = employeeCreateSchema.safeParse({
            ...baseCreatePayload,
            motherName: "   ",
            fatherName: "",
        });
        expect(emptyStrings.success).toBe(true);
        if (emptyStrings.success) {
            expect(emptyStrings.data.motherName).toBe("");
            expect(emptyStrings.data.fatherName).toBeNull();
        }

        // Terisi -> trim & valid
        const filled = employeeUpdateSchema.safeParse({
            id: "emp-db-1",
            motherName: "  Siti Aminah  ",
            fatherName: "  Budi Santoso  ",
        });
        expect(filled.success).toBe(true);
        if (filled.success) {
            expect(filled.data.motherName).toBe("Siti Aminah");
            expect(filled.data.fatherName).toBe("Budi Santoso");
        }

        // Melebihi 191 karakter -> ditolak
        const tooLong = employeeUpdateSchema.safeParse({
            id: "emp-db-1",
            motherName: "A".repeat(192),
        });
        expect(tooLong.success).toBe(false);
    });

    it("mengenkripsi motherName & fatherName di applyEmployeePrivateData dan mendekripsinya di serializer", async () => {
        const upsert = vi.fn().mockResolvedValue({});
        const tx = {
            employeePrivateProfile: { upsert },
        } as unknown as Parameters<typeof applyEmployeePrivateData>[0];

        await applyEmployeePrivateData(
            tx,
            "ID-26129999",
            { motherName: "Siti Aminah", fatherName: "Budi Santoso" },
            { userId: "hr-1", identifier: "WIG001", name: "HR", role: "HR_ADMIN", type: "USER" }
        );

        expect(upsert).toHaveBeenCalledTimes(1);
        const callArg = upsert.mock.calls[0][0] as {
            update: { motherName?: string | null; fatherName?: string | null };
        };
        expect(callArg.update.motherName).toMatch(/^enc:v1:/);
        expect(callArg.update.motherName).not.toContain("Siti Aminah");
        expect(callArg.update.fatherName).toMatch(/^enc:v1:/);
        expect(callArg.update.fatherName).not.toContain("Budi Santoso");

        const serialized = serializeEmployeePrivateData({
            privateProfile: {
                id: "p1",
                employeeId: "ID-26129999",
                birthPlace: "Sleman",
                birthDate: null,
                motherName: callArg.update.motherName ?? null,
                fatherName: callArg.update.fatherName ?? null,
                maritalStatus: null,
                bloodType: null,
                religion: null,
                lastEducation: null,
                notes: null,
                createdAt: new Date(),
                updatedAt: new Date(),
            },
            identity: null,
            addresses: [],
            emergencyContacts: [],
            bankAccounts: [],
            taxProfile: null,
        } as unknown as Parameters<typeof serializeEmployeePrivateData>[0]);

        expect(serialized.motherName).toBe("Siti Aminah");
        expect(serialized.fatherName).toBe("Budi Santoso");
    });

    it("mem-parse kolom Nama Ibu Kandung & Nama Ayah Kandung termasuk alias dan [HAPUS] di bulk import", () => {
        const wb = XLSX.utils.book_new();
        const sheet = XLSX.utils.aoa_to_sheet([
            ["NIP", "Nama Karyawan", "Nama Ibu Kandung", "Nama Ayah Kandung"],
            ["ID-26120001", "Ani", "Ibu Ani", "Ayah Ani"],
            ["ID-26120002", "Budi", "[HAPUS]", ""],
        ]);
        XLSX.utils.book_append_sheet(wb, sheet, "Data Karyawan");
        const buf = XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;

        const rows = parseExcel(buf);
        expect(rows).toHaveLength(2);
        expect(rows[0].motherName).toBe("Ibu Ani");
        expect(rows[0].fatherName).toBe("Ayah Ani");
        expect(rows[1].motherName).toBeNull();
        expect(rows[1].fatherName).toBeUndefined();
    });

    it("menjaga sinkronisasi Template_Import_Karyawan_V2.xlsx dengan TEMPLATE_HEADERS", async () => {
        expect(TEMPLATE_HEADERS).toContain("Nama Ibu Kandung");
        expect(TEMPLATE_HEADERS).toContain("Nama Ayah Kandung");

        const fileBuf = await readFile(path.join(process.cwd(), "public", "templates", "Template_Import_Karyawan_V2.xlsx"));
        const wb = XLSX.read(fileBuf, { type: "buffer" });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: "" });
        const headerRow = (matrix[2] ?? []).map((cell) => String(cell).trim());
        expect(headerRow).toContain("Nama Ibu Kandung");
        expect(headerRow).toContain("Nama Ayah Kandung");
    });
});
