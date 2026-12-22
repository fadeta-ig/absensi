import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
    requireAuth: vi.fn(),
    unauthorizedResponse: vi.fn(() => new Response(JSON.stringify({ error: "unauth" }), { status: 401 })),
    forbiddenResponse: vi.fn(() => new Response(JSON.stringify({ error: "forbidden" }), { status: 403 })),
    serverErrorResponse: vi.fn(() => new Response(JSON.stringify({ error: "server" }), { status: 500 })),
    validateBody: vi.fn(),
    capaServiceSpy: vi.fn(),
    capaSettingsSpy: vi.fn(),
}));

vi.mock("@/lib/middleware/apiGuard", () => ({
    requireAuth: mocks.requireAuth,
    unauthorizedResponse: mocks.unauthorizedResponse,
    forbiddenResponse: mocks.forbiddenResponse,
    serverErrorResponse: mocks.serverErrorResponse,
    validateBody: mocks.validateBody,
}));

vi.mock("@/lib/services/capa/service", () => ({
    getCapaCapabilities: mocks.capaServiceSpy,
    listCapaDocuments: mocks.capaServiceSpy,
    createCapaInternal: mocks.capaServiceSpy,
    getCapaDocumentById: mocks.capaServiceSpy,
    qaReviewCapaRequest: mocks.capaServiceSpy,
    resubmitCapaRequest: mocks.capaServiceSpy,
    submitCapaMatrix: mocks.capaServiceSpy,
    auditorReviewCapaMatrix: mocks.capaServiceSpy,
    qualityHeadFinalVerify: mocks.capaServiceSpy,
    reissueOverdueCapa: mocks.capaServiceSpy,
    cancelCapaDocument: mocks.capaServiceSpy,
}));

vi.mock("@/lib/services/capa/settings", () => ({
    isCapaSettingsAdmin: vi.fn(() => true),
    getCapaSettings: mocks.capaSettingsSpy,
    updateCapaSettings: mocks.capaSettingsSpy,
}));

import { CAPA_INTERNAL_ENABLED } from "@/lib/constants/capaFeature";
import { GET as capabilitiesGET } from "@/app/api/capa/capabilities/route";
import { GET as capaListGET, POST as capaCreatePOST } from "@/app/api/capa/route";
import { GET as capaSettingsGET, PATCH as capaSettingsPATCH } from "@/app/api/capa/settings/route";
import { GET as capaDetailGET } from "@/app/api/capa/[id]/route";
import { POST as qaReviewPOST } from "@/app/api/capa/[id]/qa-review/route";
import { PATCH as resubmitPATCH } from "@/app/api/capa/[id]/resubmit/route";
import { POST as matrixPOST } from "@/app/api/capa/[id]/matrix/route";
import { POST as auditorReviewPOST } from "@/app/api/capa/[id]/auditor-review/route";
import { POST as finalVerifyPOST } from "@/app/api/capa/[id]/final-verify/route";
import { POST as reissuePOST } from "@/app/api/capa/[id]/reissue/route";
import { POST as cancelPOST } from "@/app/api/capa/[id]/cancel/route";

const AUTH_SESSION = {
    userId: "u-1",
    username: "WIG001",
    employeeId: "ID-001",
    name: "Admin HR",
    permissions: ["employee.self", "hr.manage"],
};

describe("CAPA Internal Coming Soon Feature Lock (CAPA_INTERNAL_ENABLED = false)", () => {
    beforeEach(() => {
        vi.resetAllMocks();
        mocks.requireAuth.mockResolvedValue(AUTH_SESSION);
    });

    it("keeps CAPA_INTERNAL_ENABLED locked to false by default", () => {
        expect(CAPA_INTERNAL_ENABLED).toBe(false);
    });

    it("returns 401 when unauthenticated before checking the feature lock", async () => {
        mocks.requireAuth.mockResolvedValue(null);
        const res = await capaListGET(new NextRequest("http://localhost/api/capa"));
        expect(res.status).toBe(401);
        expect(mocks.capaServiceSpy).not.toHaveBeenCalled();
    });

    it("returns enabled=false with zero counts from /api/capa/capabilities without querying services", async () => {
        const res = await capabilitiesGET();
        expect(res.status).toBe(200);
        const json = await res.json();
        expect(json).toEqual({
            success: true,
            data: {
                enabled: false,
                isQaOfficer: false,
                isQualityHead: false,
                isSettingsAdmin: false,
                canViewAll: false,
                counts: {
                    myAction: 0,
                    pendingQaRelease: 0,
                    awaitingMatrix: 0,
                    matrixUnderReview: 0,
                    awaitingQaFinal: 0,
                    overdue: 0,
                },
            },
        });
        expect(mocks.capaServiceSpy).not.toHaveBeenCalled();
    });

    it("blocks all other /api/capa/** routes with 503 CAPA_COMING_SOON without invoking services", async () => {
        const params = Promise.resolve({ id: "capa-123" });
        const responses = await Promise.all([
            capaListGET(new NextRequest("http://localhost/api/capa")),
            capaCreatePOST(new NextRequest("http://localhost/api/capa", { method: "POST" })),
            capaSettingsGET(new NextRequest("http://localhost/api/capa/settings")),
            capaSettingsPATCH(new NextRequest("http://localhost/api/capa/settings", { method: "PATCH" })),
            capaDetailGET(new NextRequest("http://localhost/api/capa/capa-123"), { params }),
            qaReviewPOST(new NextRequest("http://localhost/api/capa/capa-123/qa-review", { method: "POST" }), { params }),
            resubmitPATCH(new NextRequest("http://localhost/api/capa/capa-123/resubmit", { method: "PATCH" }), { params }),
            matrixPOST(new NextRequest("http://localhost/api/capa/capa-123/matrix", { method: "POST" }), { params }),
            auditorReviewPOST(new NextRequest("http://localhost/api/capa/capa-123/auditor-review", { method: "POST" }), { params }),
            finalVerifyPOST(new NextRequest("http://localhost/api/capa/capa-123/final-verify", { method: "POST" }), { params }),
            reissuePOST(new NextRequest("http://localhost/api/capa/capa-123/reissue", { method: "POST" }), { params }),
            cancelPOST(new NextRequest("http://localhost/api/capa/capa-123/cancel", { method: "POST" }), { params }),
        ]);

        for (const res of responses) {
            expect(res.status).toBe(503);
            const body = await res.json();
            expect(body.code).toBe("CAPA_COMING_SOON");
            expect(body.comingSoon).toBe(true);
        }
        expect(mocks.capaServiceSpy).not.toHaveBeenCalled();
        expect(mocks.capaSettingsSpy).not.toHaveBeenCalled();
        expect(mocks.validateBody).not.toHaveBeenCalled();
    });
});
