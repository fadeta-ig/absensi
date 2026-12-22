import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
    requireAuth: vi.fn(),
    unauthorizedResponse: vi.fn(() => new Response(JSON.stringify({ error: "unauth" }), { status: 401 })),
    forbiddenResponse: vi.fn(() => new Response(JSON.stringify({ error: "forbidden" }), { status: 403 })),
    serverErrorResponse: vi.fn(() => new Response(JSON.stringify({ error: "server" }), { status: 500 })),
    validateBody: vi.fn(),
    parseFormData: vi.fn(),
    listSptDocuments: vi.fn(),
    getSptBootstrap: vi.fn(),
    getSptCompanySettings: vi.fn(),
    getSptSequenceStatuses: vi.fn(),
    listSptTiers: vi.fn(),
    getSptDocumentById: vi.fn(),
    duplicateSptDocument: vi.fn(),
    getSptSignedScanBinary: vi.fn(),
}));

vi.mock("@/lib/middleware/apiGuard", () => ({
    requireAuth: mocks.requireAuth,
    unauthorizedResponse: mocks.unauthorizedResponse,
    forbiddenResponse: mocks.forbiddenResponse,
    serverErrorResponse: mocks.serverErrorResponse,
    validateBody: mocks.validateBody,
    parseFormData: mocks.parseFormData,
}));

vi.mock("@/lib/services/spt/service", () => ({
    listSptDocuments: mocks.listSptDocuments,
    createSptDocument: vi.fn(),
    getSptBootstrap: mocks.getSptBootstrap,
    getSptDocumentById: mocks.getSptDocumentById,
    updateSptDocument: vi.fn(),
    deleteSptDraft: vi.fn(),
    duplicateSptDocument: mocks.duplicateSptDocument,
    getSptSignedScanBinary: mocks.getSptSignedScanBinary,
    uploadSptSignedScan: vi.fn(),
    removeSptSignedScan: vi.fn(),
}));

vi.mock("@/lib/services/spt/settings", () => ({
    getSptCompanySettings: mocks.getSptCompanySettings,
    getSptSequenceStatuses: mocks.getSptSequenceStatuses,
    updateSptSettings: vi.fn(),
    listSptTiers: mocks.listSptTiers,
    createSptTier: vi.fn(),
    updateSptTier: vi.fn(),
    deleteSptTier: vi.fn(),
}));

import { GET as listGET } from "@/app/api/surat-tugas/route";
import { GET as bootstrapGET } from "@/app/api/surat-tugas/bootstrap/route";
import { GET as settingsGET } from "@/app/api/surat-tugas/settings/route";
import { GET as tiersGET } from "@/app/api/surat-tugas/tiers/route";
import { GET as detailGET } from "@/app/api/surat-tugas/[id]/route";
import { POST as duplicatePOST } from "@/app/api/surat-tugas/[id]/duplicate/route";
import { GET as scanGET } from "@/app/api/surat-tugas/[id]/scan/route";

describe("Surat Perintah Tugas API — Exclusive WIG001 RBAC", () => {
    beforeEach(() => {
        vi.resetAllMocks();
        mocks.listSptDocuments.mockResolvedValue({ data: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 1 }, summary: {} });
        mocks.getSptBootstrap.mockResolvedValue({ todayWib: "2026-12-22", employees: [], positions: [], tiers: [], companySettings: {}, sequences: [] });
        mocks.getSptCompanySettings.mockResolvedValue({});
        mocks.getSptSequenceStatuses.mockResolvedValue([]);
        mocks.listSptTiers.mockResolvedValue([]);
    });

    it("returns 401 when unauthenticated", async () => {
        mocks.requireAuth.mockResolvedValue(null);
        const res = await listGET(new NextRequest("http://localhost/api/surat-tugas"));
        expect(res.status).toBe(401);
        expect(mocks.listSptDocuments).not.toHaveBeenCalled();
    });

    it("returns 403 for non-WIG001 users (other HR admin, GA WIG002, and regular employee)", async () => {
        const forbiddenSessions = [
            { userId: "u-hr2", username: "HR_STAFF", permissions: ["hr.manage"] },
            { userId: "u-ga", username: "WIG002", permissions: ["ga.manage"] },
            { userId: "u-emp", username: "ID-24050016", permissions: ["employee.self"] },
            { userId: "u-wig001-no-perm", username: "WIG001", permissions: ["employee.self"] },
        ];
        const params = Promise.resolve({ id: "spt-1" });

        for (const session of forbiddenSessions) {
            mocks.requireAuth.mockResolvedValue(session);
            const responses = await Promise.all([
                listGET(new NextRequest("http://localhost/api/surat-tugas")),
                bootstrapGET(),
                settingsGET(new NextRequest("http://localhost/api/surat-tugas/settings")),
                tiersGET(),
                detailGET(new NextRequest("http://localhost/api/surat-tugas/spt-1"), { params }),
                duplicatePOST(new NextRequest("http://localhost/api/surat-tugas/spt-1/duplicate", { method: "POST" }), { params }),
                scanGET(new NextRequest("http://localhost/api/surat-tugas/spt-1/scan"), { params }),
            ]);
            for (const res of responses) {
                expect(res.status).toBe(403);
            }
        }
        expect(mocks.listSptDocuments).not.toHaveBeenCalled();
        expect(mocks.getSptBootstrap).not.toHaveBeenCalled();
    });

    it("allows WIG001 with hr.manage permission to access SPT endpoints", async () => {
        mocks.requireAuth.mockResolvedValue({
            userId: "u-wig001",
            username: "WIG001",
            permissions: ["hr.manage", "user.manage"],
        });

        const [listRes, bootRes, setRes, tierRes] = await Promise.all([
            listGET(new NextRequest("http://localhost/api/surat-tugas")),
            bootstrapGET(),
            settingsGET(new NextRequest("http://localhost/api/surat-tugas/settings")),
            tiersGET(),
        ]);

        expect(listRes.status).toBe(200);
        expect(bootRes.status).toBe(200);
        expect(setRes.status).toBe(200);
        expect(tierRes.status).toBe(200);
    });
});
