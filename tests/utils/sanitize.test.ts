import { describe, expect, it } from "vitest";
import { z } from "zod";
import { sanitizeObject } from "@/lib/middleware/sanitize";

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-jwt-secret-at-least-sixteen";
import { validateBody } from "@/lib/middleware/apiGuard";

describe("sanitizeObject & validateBody password/WebAuthn exemptions (BUG-09)", () => {
    it("preserves angle brackets and leading/trailing spaces in password fields while sanitizing regular strings", () => {
        const sanitized = sanitizeObject({
            username: "  <b>WIG001</b>  ",
            password: "  Abc<123>Def!  ",
            currentPassword: " <OldPass1!> ",
            newPassword: " <NewPass2@> ",
            confirmPassword: " <NewPass2@> ",
            nested: {
                note: "<script>x</script> halo ",
                password: " <Nested3#> ",
            },
        });

        expect(sanitized.username).toBe("WIG001");
        expect(sanitized.password).toBe("  Abc<123>Def!  ");
        expect(sanitized.currentPassword).toBe(" <OldPass1!> ");
        expect(sanitized.newPassword).toBe(" <NewPass2@> ");
        expect(sanitized.confirmPassword).toBe(" <NewPass2@> ");
        expect(sanitized.nested.note).toBe("x halo");
        expect(sanitized.nested.password).toBe(" <Nested3#> ");
    });

    it("preserves opaque WebAuthn response object when skipSanitizeKeys includes response", async () => {
        const schema = z.object({
            label: z.string().nullable().optional(),
            response: z.object({
                id: z.string(),
                response: z.object({
                    clientDataJSON: z.string(),
                }),
            }),
        });

        const req = new Request("http://localhost:3000/api/auth/passkeys/register-verify", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
                label: " <b>HP Kerja</b> ",
                response: {
                    id: " raw-id-exact ",
                    response: {
                        clientDataJSON: " eyJjaGFsbGVuZ2UiOiJ0ZXN0In0 ",
                    },
                },
            }),
        });

        const parsed = await validateBody(req, schema, undefined, { skipSanitizeKeys: ["response"] });
        expect("data" in parsed).toBe(true);
        if ("data" in parsed) {
            expect(parsed.data.label).toBe("HP Kerja");
            expect(parsed.data.response.id).toBe(" raw-id-exact ");
            expect(parsed.data.response.response.clientDataJSON).toBe(" eyJjaGFsbGVuZ2UiOiJ0ZXN0In0 ");
        }
    });
});
