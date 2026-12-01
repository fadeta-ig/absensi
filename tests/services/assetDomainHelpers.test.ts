import { describe, expect, it } from "vitest";
import {
    canAccessAssetRecord,
    canReadGaAssets,
    isGaOperator,
    parseOptionalDateToUTC,
    sanitizeSafeHttpUrl,
    sanitizeSpreadsheetCell,
} from "@/lib/services/assets/access";
import { extractMaxAssetNumber } from "@/lib/services/assets/commands";
import { toAsset, type AssetRowRaw } from "@/lib/services/assets/mappers";
import { AssetDomainError } from "@/lib/services/assets/types";

describe("WIG002 asset domain helpers - RBAC, sanitasi, penomoran, dan mapper", () => {
    const wig002Principal = {
        roles: ["GA_ADMIN"],
        permissions: ["ga.manage", "employee.self", "asset.read"],
    };
    const wig001SuperAdmin = {
        roles: ["SUPER_ADMIN"],
        permissions: ["user.manage", "hr.manage", "ga.manage", "employee.self", "asset.read"],
    };
    const hrAdmin = {
        roles: ["HR_ADMIN"],
        permissions: ["hr.manage", "employee.self", "asset.read"],
    };
    const employeeUser = {
        roles: ["EMPLOYEE_USER"],
        permissions: ["employee.self"],
    };

    it("memisahkan operator GA murni (WIG002) dari HR/SUPER_ADMIN (WIG001) untuk mutasi & COMPANY_OWNED", () => {
        expect(isGaOperator(wig002Principal)).toBe(true);
        expect(isGaOperator(wig001SuperAdmin)).toBe(false);
        expect(isGaOperator(hrAdmin)).toBe(false);
        expect(isGaOperator(employeeUser)).toBe(false);

        expect(canReadGaAssets(wig002Principal)).toBe(true);
        expect(canReadGaAssets(wig001SuperAdmin)).toBe(true);
        expect(canReadGaAssets(hrAdmin)).toBe(true);
        expect(canReadGaAssets(employeeUser)).toBe(false);

        const companyOwned = { status: "COMPANY_OWNED", holderType: "COMPANY_OWNED" };
        const companyInMaint = { status: "MAINTENANCE", holderType: "COMPANY_OWNED" };
        const normalAsset = { status: "AVAILABLE", holderType: "GA_POOL" };

        expect(canAccessAssetRecord(wig002Principal, companyOwned)).toBe(true);
        expect(canAccessAssetRecord(wig002Principal, companyInMaint)).toBe(true);
        expect(canAccessAssetRecord(wig001SuperAdmin, companyOwned)).toBe(false);
        expect(canAccessAssetRecord(wig001SuperAdmin, companyInMaint)).toBe(false);
        expect(canAccessAssetRecord(hrAdmin, companyOwned)).toBe(false);
        expect(canAccessAssetRecord(hrAdmin, normalAsset)).toBe(true);
        expect(canAccessAssetRecord(employeeUser, normalAsset)).toBe(false);
    });

    it("memblokir XSS javascript:/data: pada URL dan Formula Injection pada spreadsheet", () => {
        expect(sanitizeSafeHttpUrl("https://contoh.com/nota.pdf")).toBe("https://contoh.com/nota.pdf");
        expect(sanitizeSafeHttpUrl("   ")).toBeNull();
        expect(() => sanitizeSafeHttpUrl("javascript:alert(1)")).toThrow(AssetDomainError);
        expect(() => sanitizeSafeHttpUrl("data:text/html,abc")).toThrow(AssetDomainError);

        expect(sanitizeSpreadsheetCell("=SUM(A1:A2)")).toBe("'=SUM(A1:A2)");
        expect(sanitizeSpreadsheetCell("+628123456789")).toBe("'+628123456789");
        expect(sanitizeSpreadsheetCell("-100")).toBe("'-100");
        expect(sanitizeSpreadsheetCell("@cmd")).toBe("'@cmd");
        expect(sanitizeSpreadsheetCell("MacBook Pro")).toBe("MacBook Pro");
    });

    it("memvalidasi tanggal kalender nyata pada parseOptionalDateToUTC", () => {
        const d = parseOptionalDateToUTC("2026-12-01", "Tanggal pembelian");
        expect(d?.toISOString()).toBe("2026-12-01T00:00:00.000Z");
        expect(parseOptionalDateToUTC("", "Tanggal pembelian")).toBeNull();
        expect(() => parseOptionalDateToUTC("2026-02-31", "Tanggal pembelian")).toThrow(AssetDomainError);
        expect(() => parseOptionalDateToUTC("bukan-tanggal", "Tanggal pembelian")).toThrow(AssetDomainError);
    });

    it("menghitung nomor urut kode aset secara numerik ketat dan mengabaikan suffix non-digit", () => {
        expect(
            extractMaxAssetNumber(
                [
                    { assetCode: "LP-002" },
                    { assetCode: "LP-010" },
                    { assetCode: "LP-009" },
                    { assetCode: "LP-2025-001" },
                    { assetCode: "LP-10A" },
                    { assetCode: "HP-999" },
                ],
                "LP"
            )
        ).toBe(10);

        expect(
            extractMaxAssetNumber([{ assetCode: "T1234-001" }, { assetCode: "T1234-009" }], "T1234")
        ).toBe(9);
    });

    it("mempertahankan purchasePrice = 0 pada mapper toAsset tanpa mengubahnya menjadi null", () => {
        const now = new Date("2026-12-01T00:00:00.000Z");
        const baseRow = {
            id: "asset-1",
            assetCode: "LP-001",
            name: "Laptop Hibah",
            categoryId: "cat-1",
            kondisi: "BAIK",
            status: "AVAILABLE",
            holderType: "GA_POOL",
            assignedToName: null,
            assignedToId: null,
            assignedAt: null,
            keterangan: null,
            serialNumber: null,
            imei: null,
            manufacturer: null,
            modelName: null,
            purchaseDate: null,
            purchasePrice: 0,
            warrantyExpiry: null,
            createdAt: now,
            updatedAt: now,
        } as unknown as AssetRowRaw;

        expect(toAsset(baseRow).purchasePrice).toBe(0);
        expect(toAsset({ ...baseRow, purchasePrice: null } as unknown as AssetRowRaw).purchasePrice).toBeNull();
    });
});
