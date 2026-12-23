// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const mocks = vi.hoisted(() => ({
    startAuthentication: vi.fn(),
    cancelCeremony: vi.fn(),
}));

vi.mock("@simplewebauthn/browser", () => ({
    startAuthentication: mocks.startAuthentication,
    WebAuthnAbortService: {
        cancelCeremony: mocks.cancelCeremony,
    },
}));

import PasskeyLoginButton from "@/components/PasskeyLoginButton";

describe("PasskeyLoginButton gating & conditional ceremony abort (BUG-06, BUG-18)", () => {
    const originalFetch = globalThis.fetch;
    const originalPKC = globalThis.PublicKeyCredential;

    beforeEach(() => {
        vi.clearAllMocks();
        globalThis.PublicKeyCredential = {
            isUserVerifyingPlatformAuthenticatorAvailable: vi.fn(async () => true),
            isConditionalMediationAvailable: vi.fn(async () => true),
        } as unknown as typeof PublicKeyCredential;
    });

    afterEach(() => {
        cleanup();
        globalThis.fetch = originalFetch;
        globalThis.PublicKeyCredential = originalPKC;
    });

    it("does not fire auth-options while allowAutofill is false (behind QualityPolicyModal) (BUG-06)", async () => {
        const fetchMock = vi.fn();
        globalThis.fetch = fetchMock as unknown as typeof fetch;

        render(
            <PasskeyLoginButton
                username=""
                disabled={true}
                allowAutofill={false}
                onError={vi.fn()}
                onSuccess={vi.fn()}
            />
        );

        await waitFor(() => {
            expect(screen.getByRole("button", { name: /Sidik Jari/i })).toBeTruthy();
        });
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("cancels active conditional ceremony via WebAuthnAbortService before manual passkey click (BUG-18)", async () => {
        const callOrder: string[] = [];
        mocks.cancelCeremony.mockImplementation(() => {
            callOrder.push("cancelCeremony");
        });
        mocks.startAuthentication.mockImplementation(async (args: { useBrowserAutofill?: boolean }) => {
            if (args.useBrowserAutofill) {
                callOrder.push("startConditional");
                return new Promise(() => undefined);
            }
            callOrder.push("startManual");
            throw Object.assign(new Error("cancelled"), { name: "NotAllowedError" });
        });

        globalThis.fetch = vi.fn(async () =>
            new Response(JSON.stringify({ success: true, data: { challenge: "ch-1" } }), {
                status: 200,
                headers: { "content-type": "application/json" },
            })
        ) as unknown as typeof fetch;

        render(
            <PasskeyLoginButton
                username="WIG001"
                disabled={false}
                allowAutofill={true}
                onError={vi.fn()}
                onSuccess={vi.fn()}
            />
        );

        await waitFor(() => {
            expect(callOrder).toContain("startConditional");
        });

        fireEvent.click(screen.getByRole("button", { name: /Sidik Jari/i }));

        await waitFor(() => {
            expect(callOrder).toEqual(["startConditional", "cancelCeremony", "startManual"]);
        });
    });

    it("renders desktop cross-device passkey button when platform authenticator is unavailable and omits rememberMe (BUG-23)", async () => {
        globalThis.PublicKeyCredential = {
            isUserVerifyingPlatformAuthenticatorAvailable: vi.fn(async () => false),
            isConditionalMediationAvailable: vi.fn(async () => false),
        } as unknown as typeof PublicKeyCredential;

        mocks.startAuthentication.mockResolvedValue({
            id: "cred-1",
            rawId: "cred-1",
            type: "public-key",
            response: { clientDataJSON: "abc" },
        });

        const fetchCalls: Array<{ url: string; body: Record<string, unknown> }> = [];
        globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
            const url = String(input);
            const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
            fetchCalls.push({ url, body });
            if (url.includes("auth-options")) {
                return new Response(JSON.stringify({ success: true, data: { challenge: "ch-2" } }), {
                    status: 200,
                    headers: { "content-type": "application/json" },
                });
            }
            return new Response(
                JSON.stringify({
                    success: true,
                    landingPath: "/employee",
                    roles: ["EMPLOYEE_USER"],
                    permissions: ["employee.self"],
                    employeeId: "EMP001",
                }),
                { status: 200, headers: { "content-type": "application/json" } }
            );
        }) as unknown as typeof fetch;

        const onSuccess = vi.fn();
        render(
            <PasskeyLoginButton
                username="EMP001"
                disabled={false}
                allowAutofill={true}
                onError={vi.fn()}
                onSuccess={onSuccess}
            />
        );

        const button = await screen.findByRole("button", { name: /Masuk dengan Passkey \/ Sidik Jari/i });
        fireEvent.click(button);

        await waitFor(() => {
            expect(onSuccess).toHaveBeenCalledWith({
                landingPath: "/employee",
                roles: ["EMPLOYEE_USER"],
                permissions: ["employee.self"],
                employeeId: "EMP001",
            });
        });

        const verifyCall = fetchCalls.find((c) => c.url.includes("auth-verify"));
        expect(verifyCall?.body).not.toHaveProperty("rememberMe");
        expect(globalThis.PublicKeyCredential.isConditionalMediationAvailable).toHaveBeenCalledTimes(1);
    });
});
