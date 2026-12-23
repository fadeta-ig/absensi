import { beforeEach, describe, expect, it, vi } from "vitest";
import { isoBase64URL, isoUint8Array } from "@simplewebauthn/server/helpers";

vi.mock("@/lib/prisma", () => ({
    prisma: {
        userAccount: { findUnique: vi.fn() },
        passkeyCredential: {
            findMany: vi.fn(),
            findUnique: vi.fn(),
            create: vi.fn(),
            delete: vi.fn(),
            deleteMany: vi.fn(),
            update: vi.fn(),
        },
        passkeyChallenge: {
            create: vi.fn(),
            deleteMany: vi.fn(),
            findFirst: vi.fn(),
            delete: vi.fn(),
            count: vi.fn(),
        },
        auditLog: { create: vi.fn() },
    },
}));

vi.mock("@simplewebauthn/server", () => ({
    generateRegistrationOptions: vi.fn(async () => ({ challenge: "server-challenge" })),
    generateAuthenticationOptions: vi.fn(async () => ({ challenge: "server-challenge" })),
    verifyRegistrationResponse: vi.fn(),
    verifyAuthenticationResponse: vi.fn(),
    isoBase64URL: {
        fromBuffer: vi.fn((b: Uint8Array) => `b64:${b.length}`),
        toBuffer: vi.fn((s: string) => new Uint8Array([s.length])),
    },
    isoUint8Array: {
        fromUTF8String: vi.fn((s: string) => new TextEncoder().encode(s)),
    },
}));

vi.mock("@/lib/env", () => ({
    env: {
        JWT_SECRET: "test-jwt-secret-at-least-sixteen",
        PII_ENCRYPTION_KEY: "test-pii-key-that-is-stable-and-long-enough",
    },
}));

import { prisma } from "@/lib/prisma";
import {
    MAX_ACTIVE_CHALLENGES_PER_IP,
    PasskeyError,
    getAuthenticationOptions,
    getRegistrationOptions,
    listCredentials,
    revokeAllForUser,
    revokeCredential,
    verifyAuthentication,
    verifyRegistration,
} from "@/lib/services/passkeyService";
import {
    generateAuthenticationOptions,
    generateRegistrationOptions,
    verifyAuthenticationResponse,
    verifyRegistrationResponse,
} from "@simplewebauthn/server";

const mocked = vi.mocked(prisma, true);

function empSession(over: Record<string, unknown> = {}) {
    return {
        userId: "u-1",
        username: "ID-001",
        name: "Pegawai",
        employeeId: "ID-001",
        ...over,
    } as never;
}

function encodeClientData(challenge: string): string {
    return isoBase64URL.fromBuffer(
        isoUint8Array.fromUTF8String(JSON.stringify({ type: "webauthn.get", challenge }))
    );
}

const actor = { userId: "u-1", username: "ID-001" };

beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(generateRegistrationOptions).mockResolvedValue({ challenge: "server-challenge" } as never);
    vi.mocked(generateAuthenticationOptions).mockResolvedValue({ challenge: "server-challenge" } as never);
    mocked.auditLog.create.mockResolvedValue({} as never);
    mocked.passkeyChallenge.deleteMany.mockResolvedValue({ count: 0 } as never);
});

describe("PasskeyError", () => {
    it("membawa statusCode", () => {
        expect(new PasskeyError("x", 422).statusCode).toBe(422);
    });
});

describe("getRegistrationOptions", () => {
    it("tanpa userId ditolak 401", async () => {
        await expect(getRegistrationOptions(empSession({ userId: null }))).rejects.toMatchObject({ statusCode: 401 });
    });

    it("mewajibkan userVerification: required saat registrasi (BUG-03)", async () => {
        mocked.passkeyCredential.findMany.mockResolvedValue([] as never);
        mocked.passkeyChallenge.create.mockResolvedValue({} as never);

        await getRegistrationOptions(empSession());

        expect(generateRegistrationOptions).toHaveBeenCalledWith(
            expect.objectContaining({
                authenticatorSelection: expect.objectContaining({
                    residentKey: "required",
                    userVerification: "required",
                }),
            })
        );
    });
});

describe("verifyRegistration", () => {
    it("tanpa clientDataJSON challenge = 400", async () => {
        await expect(
            verifyRegistration(empSession(), { id: "x", rawId: "x", type: "public-key", response: {} } as never, null, actor)
        ).rejects.toMatchObject({ statusCode: 400 });
        expect(mocked.passkeyChallenge.deleteMany).not.toHaveBeenCalled();
    });

    it("challenge tak ada / sudah terpakai (deleteMany.count === 0) = 400 anti-replay (BUG-02)", async () => {
        mocked.passkeyChallenge.deleteMany.mockResolvedValue({ count: 0 } as never);
        await expect(
            verifyRegistration(
                empSession(),
                { id: "x", rawId: "x", type: "public-key", response: { clientDataJSON: encodeClientData("ch-replay") } } as never,
                null,
                actor
            )
        ).rejects.toMatchObject({ statusCode: 400 });
        expect(verifyRegistrationResponse).not.toHaveBeenCalled();
    });

    it("perangkat duplikat = 409 dan wajib requireUserVerification: true (BUG-03)", async () => {
        mocked.passkeyChallenge.deleteMany.mockResolvedValue({ count: 1 } as never);
        vi.mocked(verifyRegistrationResponse).mockResolvedValue({
            verified: true,
            registrationInfo: {
                credential: { id: "cred-1", publicKey: new Uint8Array([1]), counter: 0 },
                credentialDeviceType: "singleDevice",
                credentialBackedUp: false,
            },
        } as never);
        mocked.passkeyCredential.findUnique.mockResolvedValue({ id: "old" } as never);

        await expect(
            verifyRegistration(
                empSession(),
                { id: "x", rawId: "x", type: "public-key", response: { clientDataJSON: encodeClientData("ch-reg-1") } } as never,
                null,
                actor
            )
        ).rejects.toMatchObject({ statusCode: 409 });

        expect(verifyRegistrationResponse).toHaveBeenCalledWith(
            expect.objectContaining({
                expectedChallenge: "ch-reg-1",
                requireUserVerification: true,
            })
        );
    });

    it("race condition P2002 saat create kredensial dipetakan ke 409 (BUG-02)", async () => {
        mocked.passkeyChallenge.deleteMany.mockResolvedValue({ count: 1 } as never);
        vi.mocked(verifyRegistrationResponse).mockResolvedValue({
            verified: true,
            registrationInfo: {
                credential: { id: "cred-race", publicKey: new Uint8Array([1]), counter: 0 },
                credentialDeviceType: "singleDevice",
                credentialBackedUp: false,
            },
        } as never);
        mocked.passkeyCredential.findUnique.mockResolvedValue(null);
        mocked.passkeyCredential.create.mockRejectedValue({ code: "P2002" });

        await expect(
            verifyRegistration(
                empSession(),
                { id: "x", rawId: "x", type: "public-key", response: { clientDataJSON: encodeClientData("ch-race") } } as never,
                null,
                actor
            )
        ).rejects.toMatchObject({ statusCode: 409 });
    });
});

describe("listCredentials & revoke", () => {
    it("tanpa userId ditolak 401", async () => {
        await expect(listCredentials(empSession({ userId: null }))).rejects.toMatchObject({ statusCode: 401 });
        await expect(revokeCredential(empSession({ userId: null }), "c1", actor)).rejects.toMatchObject({ statusCode: 401 });
    });
    it("revoke milik orang lain = 404", async () => {
        mocked.passkeyCredential.findUnique.mockResolvedValue({ id: "c1", userId: "u-2", label: null } as never);
        await expect(revokeCredential(empSession(), "c1", actor)).rejects.toMatchObject({ statusCode: 404 });
    });
    it("revokeAllForUser mengembalikan count", async () => {
        mocked.passkeyCredential.deleteMany.mockResolvedValue({ count: 2 } as never);
        await expect(revokeAllForUser("u-1")).resolves.toBe(2);
    });
});

describe("getAuthenticationOptions anti-enumerasi & UV required", () => {
    it("user tak ada tetap kembalikan opsi dengan userVerification: required (tanpa challenge tersimpan)", async () => {
        mocked.userAccount.findUnique.mockResolvedValue(null);
        const out = await getAuthenticationOptions("ID-XXX", null);
        expect(out.hasPasskey).toBe(false);
        expect(mocked.passkeyChallenge.create).not.toHaveBeenCalled();
        expect(generateAuthenticationOptions).toHaveBeenCalledWith(
            expect.objectContaining({ userVerification: "required" })
        );
    });

    it("user tanpa passkey sama perlakuannya", async () => {
        mocked.userAccount.findUnique.mockResolvedValue({ id: "u-9", isActive: true, passkeyCredentials: [] } as never);
        const out = await getAuthenticationOptions("ID-009", null);
        expect(out.hasPasskey).toBe(false);
    });

    it("tanpa username: opsi discoverable + tantangan anonim + userVerification: required", async () => {
        mocked.passkeyChallenge.deleteMany.mockResolvedValue({ count: 0 } as never);
        mocked.passkeyChallenge.count.mockResolvedValue(0 as never);
        mocked.passkeyChallenge.create.mockResolvedValue({} as never);
        const out = await getAuthenticationOptions(null, "1.2.3.4");
        expect(out.hasPasskey).toBe(true);
        expect(mocked.passkeyChallenge.create).toHaveBeenCalledWith(
            expect.objectContaining({ data: expect.objectContaining({ userId: null }) })
        );
        expect(generateAuthenticationOptions).toHaveBeenCalledWith(
            expect.objectContaining({ userVerification: "required" })
        );
        expect(mocked.userAccount.findUnique).not.toHaveBeenCalled();
    });

    it("user dengan passkey tetap mengembalikan opsi tanpa allowCredentials agar anti-enumerasi (BUG-13)", async () => {
        mocked.userAccount.findUnique.mockResolvedValue({
            id: "u-1",
            isActive: true,
            passkeyCredentials: [{ credentialId: "cred-1" }, { credentialId: "cred-2" }],
        } as never);
        mocked.passkeyChallenge.create.mockResolvedValue({} as never);

        const out = await getAuthenticationOptions("ID-001", null);
        expect(out.hasPasskey).toBe(true);
        expect(mocked.passkeyChallenge.create).toHaveBeenCalledWith(
            expect.objectContaining({ data: expect.objectContaining({ userId: "u-1" }) })
        );
        const callArg = vi.mocked(generateAuthenticationOptions).mock.calls[0]?.[0];
        expect(callArg).toBeDefined();
        expect(callArg).not.toHaveProperty("allowCredentials");
        expect(callArg).toMatchObject({ userVerification: "required" });
    });

    it("spam challenge per IP dibatasi pada MAX_ACTIVE_CHALLENGES_PER_IP (BUG-06)", async () => {
        mocked.passkeyChallenge.deleteMany.mockResolvedValue({ count: 0 } as never);
        mocked.passkeyChallenge.count.mockResolvedValue(MAX_ACTIVE_CHALLENGES_PER_IP as never);
        await expect(getAuthenticationOptions(null, "9.9.9.9")).rejects.toMatchObject({ statusCode: 429 });
    });
});

describe("verifyAuthentication", () => {
    it("tanpa clientDataJSON valid = 401 generik", async () => {
        await expect(verifyAuthentication("ID-XXX", { id: "cred-1", response: {} } as never)).rejects.toMatchObject({ statusCode: 401 });
    });

    it("user tak dikenal = 401 generik", async () => {
        mocked.userAccount.findUnique.mockResolvedValue(null);
        await expect(
            verifyAuthentication("ID-XXX", { id: "cred-1", response: { clientDataJSON: encodeClientData("ch-1") } } as never)
        ).rejects.toMatchObject({ statusCode: 401 });
    });

    it("tanpa username: kredensial tak dikenal = 401", async () => {
        mocked.passkeyCredential.findUnique.mockResolvedValue(null);
        await expect(
            verifyAuthentication(null, { id: "cred-x", response: { clientDataJSON: encodeClientData("ch-1") } } as never)
        ).rejects.toMatchObject({ statusCode: 401 });
    });

    it("tanpa username: userHandle konflik ditolak", async () => {
        mocked.passkeyCredential.findUnique.mockResolvedValue({
            credentialId: "cred-1",
            publicKey: "cA",
            counter: 1,
            transports: null,
            userId: "u-1",
            user: { id: "u-1", isActive: true },
        } as never);
        await expect(
            verifyAuthentication(null, {
                id: "cred-1",
                response: { clientDataJSON: encodeClientData("ch-1"), userHandle: "dS0y" },
            } as never)
        ).rejects.toMatchObject({ statusCode: 401 });
    });

    it("tanpa username: userHandle non-string ditolak 401 tanpa 500", async () => {
        mocked.passkeyCredential.findUnique.mockResolvedValue({
            credentialId: "cred-1",
            publicKey: "cA",
            counter: 1,
            transports: null,
            userId: "u-1",
            user: { id: "u-1", isActive: true },
        } as never);
        await expect(
            verifyAuthentication(null, {
                id: "cred-1",
                response: { clientDataJSON: encodeClientData("ch-1"), userHandle: 12345 },
            } as never)
        ).rejects.toMatchObject({ statusCode: 401 });
    });

    it("tanpa username: mengonsumsi challenge spesifik dari clientDataJSON secara atomik (BUG-01 & BUG-02)", async () => {
        const handle = isoBase64URL.fromBuffer(isoUint8Array.fromUTF8String("u-1"));
        mocked.passkeyCredential.findUnique.mockResolvedValue({
            credentialId: "cred-1",
            publicKey: "cA",
            counter: 1,
            transports: null,
            userId: "u-1",
            user: { id: "u-1", isActive: true },
        } as never);
        mocked.passkeyChallenge.deleteMany.mockResolvedValue({ count: 1 } as never);
        vi.mocked(verifyAuthenticationResponse).mockResolvedValue({
            verified: true,
            authenticationInfo: { newCounter: 2 },
        } as never);
        mocked.passkeyCredential.update.mockResolvedValue({} as never);

        const out = await verifyAuthentication(null, {
            id: "cred-1",
            response: { clientDataJSON: encodeClientData("challenge-user-A"), userHandle: handle },
        } as never);

        expect(out.userId).toBe("u-1");
        expect(mocked.passkeyChallenge.findFirst).not.toHaveBeenCalled();
        expect(mocked.passkeyChallenge.deleteMany).toHaveBeenCalledWith({
            where: expect.objectContaining({
                challenge: "challenge-user-A",
                type: "AUTHENTICATION",
                OR: [{ userId: "u-1" }, { userId: null }],
            }),
        });
        expect(verifyAuthenticationResponse).toHaveBeenCalledWith(
            expect.objectContaining({
                expectedChallenge: "challenge-user-A",
                requireUserVerification: true,
            })
        );
    });

    it("replay paralel gagal 401 ketika deleteMany mengembalikan count 0 (BUG-02)", async () => {
        mocked.userAccount.findUnique.mockResolvedValue({
            id: "u-1",
            isActive: true,
            passkeyCredentials: [{ credentialId: "cred-1", publicKey: "cA", counter: 5, transports: "internal" }],
        } as never);
        mocked.passkeyChallenge.deleteMany.mockResolvedValue({ count: 0 } as never);

        await expect(
            verifyAuthentication("ID-001", {
                id: "cred-1",
                response: { clientDataJSON: encodeClientData("already-consumed") },
            } as never)
        ).rejects.toMatchObject({ statusCode: 401 });
        expect(verifyAuthenticationResponse).not.toHaveBeenCalled();
    });

    it("mode username: sukses memperbarui counter + lastUsedAt dengan requireUserVerification: true", async () => {
        mocked.userAccount.findUnique.mockResolvedValue({
            id: "u-1",
            isActive: true,
            passkeyCredentials: [{ credentialId: "cred-1", publicKey: "cA", counter: 5, transports: "internal" }],
        } as never);
        mocked.passkeyChallenge.deleteMany.mockResolvedValue({ count: 1 } as never);
        vi.mocked(verifyAuthenticationResponse).mockResolvedValue({
            verified: true,
            authenticationInfo: { newCounter: 6 },
        } as never);
        mocked.passkeyCredential.update.mockResolvedValue({} as never);

        const out = await verifyAuthentication("ID-001", {
            id: "cred-1",
            response: { clientDataJSON: encodeClientData("ch-user-1") },
        } as never);

        expect(out.userId).toBe("u-1");
        expect(mocked.passkeyChallenge.deleteMany).toHaveBeenCalledWith({
            where: expect.objectContaining({
                challenge: "ch-user-1",
                type: "AUTHENTICATION",
                userId: "u-1",
            }),
        });
        expect(verifyAuthenticationResponse).toHaveBeenCalledWith(
            expect.objectContaining({
                expectedChallenge: "ch-user-1",
                requireUserVerification: true,
            })
        );
        expect(mocked.passkeyCredential.update).toHaveBeenCalledWith(
            expect.objectContaining({ where: { credentialId: "cred-1" } })
        );
    });
});
