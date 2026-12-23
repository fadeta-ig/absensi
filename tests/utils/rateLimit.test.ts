import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
    checkLoginRateLimit,
    checkScopedRateLimit,
    clearRateLimitStore,
    getClientIp,
    resetLoginAccountRateLimit,
} from "@/lib/middleware/rateLimit";

describe("rateLimit IP extraction & bucket isolation (BUG-05, BUG-06, BUG-07)", () => {
    const originalTrustCf = process.env.TRUST_CF_CONNECTING_IP;

    beforeEach(() => {
        clearRateLimitStore();
        delete process.env.TRUST_CF_CONNECTING_IP;
    });

    afterEach(() => {
        clearRateLimitStore();
        if (originalTrustCf === undefined) {
            delete process.env.TRUST_CF_CONNECTING_IP;
        } else {
            process.env.TRUST_CF_CONNECTING_IP = originalTrustCf;
        }
    });

    it("ignores spoofed CF-Connecting-IP by default and prefers X-Real-IP (BUG-07)", () => {
        const headers = new Headers({
            "cf-connecting-ip": "1.2.3.4",
            "x-forwarded-for": "9.9.9.9, 203.0.113.10",
            "x-real-ip": "203.0.113.10",
        });

        expect(getClientIp(headers)).toBe("203.0.113.10");
    });

    it("uses CF-Connecting-IP only when TRUST_CF_CONNECTING_IP=true (BUG-07)", () => {
        process.env.TRUST_CF_CONNECTING_IP = "true";
        const headers = new Headers({
            "cf-connecting-ip": "198.51.100.7",
            "x-real-ip": "203.0.113.10",
        });

        expect(getClientIp(headers)).toBe("198.51.100.7");
    });

    it("falls back to rightmost X-Forwarded-For hop when X-Real-IP is absent (BUG-07)", () => {
        const headers = new Headers({
            "x-forwarded-for": "1.1.1.1, 2.2.2.2, 203.0.113.42",
        });

        expect(getClientIp(headers)).toBe("203.0.113.42");
    });

    it("isolates per-account lockout by client IP so attackers cannot DoS another user's account (BUG-05)", () => {
        const attackerHeaders = new Headers({ "x-real-ip": "198.51.100.1" });
        const victimHeaders = new Headers({ "x-real-ip": "203.0.113.99" });

        for (let i = 0; i < 5; i++) {
            expect(checkLoginRateLimit(attackerHeaders, "WIG001")).toBeNull();
        }
        const blockedAttacker = checkLoginRateLimit(attackerHeaders, "WIG001");
        expect(blockedAttacker?.status).toBe(429);

        // Korban dari IP berbeda tetap bisa login ke WIG001
        expect(checkLoginRateLimit(victimHeaders, "WIG001")).toBeNull();
    });

    it("resets (ip, account) bucket on successful login (BUG-05)", () => {
        const headers = new Headers({ "x-real-ip": "203.0.113.55" });
        for (let i = 0; i < 5; i++) {
            expect(checkLoginRateLimit(headers, "EMP001")).toBeNull();
        }
        expect(checkLoginRateLimit(headers, "EMP001")?.status).toBe(429);

        resetLoginAccountRateLimit(headers, "EMP001");
        expect(checkLoginRateLimit(headers, "EMP001")).toBeNull();
    });

    it("keeps scoped passkey options bucket separate from password login bucket (BUG-05)", () => {
        const headers = new Headers({ "x-real-ip": "203.0.113.77" });
        for (let i = 0; i < 15; i++) {
            expect(checkScopedRateLimit(headers, "passkey-auth-options-acct", "EMP001", 15, 60_000)).toBeNull();
        }
        expect(checkScopedRateLimit(headers, "passkey-auth-options-acct", "EMP001", 15, 60_000)?.status).toBe(429);

        // Login password untuk EMP001 dari IP yang sama tetap punya jatah penuh 5 percobaan
        expect(checkLoginRateLimit(headers, "EMP001")).toBeNull();
    });

    it("allows up to 60 distinct logins per minute from one office NAT IP (BUG-06)", () => {
        const officeNat = new Headers({ "x-real-ip": "103.10.10.1" });
        for (let i = 1; i <= 60; i++) {
            expect(checkLoginRateLimit(officeNat, `EMP${i}`)).toBeNull();
        }
        expect(checkLoginRateLimit(officeNat, "EMP61")?.status).toBe(429);
    });
});
