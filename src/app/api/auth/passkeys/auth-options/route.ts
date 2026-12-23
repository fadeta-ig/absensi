import { NextRequest, NextResponse } from "next/server";
import { validateBody, serverErrorResponse } from "@/lib/middleware/apiGuard";
import { checkRateLimit, checkScopedRateLimit, getClientIp } from "@/lib/middleware/rateLimit";
import { getAuthenticationOptions, PasskeyError } from "@/lib/services/passkeyService";
import { passkeyAuthOptionsSchema } from "@/lib/validations/validationSchemas";

export async function POST(request: NextRequest) {
    try {
        const result = await validateBody(request, passkeyAuthOptionsSchema);
        if ("error" in result) return result.error;

        const username = result.data.username?.trim() || null;
        if (username) {
            const ipLimited = checkRateLimit(request.headers, "passkey-auth-options-ip", 60, 60_000);
            if (ipLimited) return ipLimited;
            const acctLimited = checkScopedRateLimit(request.headers, "passkey-auth-options-acct", username, 15, 60_000);
            if (acctLimited) return acctLimited;
        } else {
            const limited = checkRateLimit(request.headers, "passkey-anon-options", 60, 60_000);
            if (limited) return limited;
        }

        const { options } = await getAuthenticationOptions(username, username ? null : getClientIp(request.headers));
        return NextResponse.json({ success: true, data: options }, { headers: { "Cache-Control": "private, no-store" } });
    } catch (err) {
        if (err instanceof PasskeyError) {
            return NextResponse.json({ error: err.message }, { status: err.statusCode });
        }
        return serverErrorResponse("PasskeyAuthOptions", err);
    }
}
