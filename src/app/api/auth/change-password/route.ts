import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse, validateBody, serverErrorResponse } from "@/lib/middleware/apiGuard";
import { checkRateLimit, checkScopedRateLimit } from "@/lib/middleware/rateLimit";
import { changePasswordSchema } from "@/lib/validations/validationSchemas";
import { sendPasswordChangedEmail } from "@/lib/services/emailService";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import logger from "@/lib/logger";

export async function POST(request: NextRequest) {
    try {
        const session = await requireAuth();
        if (!session) return unauthorizedResponse();

        const ipLimited = checkRateLimit(request.headers, "change-password:ip", 30, 60_000);
        if (ipLimited) return ipLimited;
        const userLimited = checkScopedRateLimit(request.headers, "change-password", session.userId, 5, 60_000);
        if (userLimited) return userLimited;

        const result = await validateBody(request, changePasswordSchema);
        if ("error" in result) return result.error;

        const { currentPassword, newPassword } = result.data;

        const user = await prisma.userAccount.findUnique({
            where: { id: session.userId },
            select: { id: true, passwordHash: true, email: true, displayName: true },
        });
        if (!user) {
            return NextResponse.json(
                { error: "Akun pengguna tidak ditemukan" },
                { status: 404 }
            );
        }

        const isValid = await bcrypt.compare(currentPassword, user.passwordHash);
        if (!isValid) {
            return NextResponse.json(
                { error: "Password saat ini salah" },
                { status: 401 }
            );
        }

        const hashedPassword = await bcrypt.hash(newPassword, 12);
        const changedAt = new Date();
        // Ganti password = putus seluruh sesi, passkey, challenge aktif, dan push subscription secara atomik.
        await prisma.$transaction(async (tx) => {
            await tx.userAccount.update({
                where: { id: user.id },
                data: {
                    passwordHash: hashedPassword,
                    passwordChangedAt: changedAt,
                    sessionVersion: { increment: 1 },
                },
            });
            await tx.passkeyCredential.deleteMany({ where: { userId: user.id } });
            await tx.passkeyChallenge.deleteMany({ where: { userId: user.id } });
            await tx.pushSubscription.deleteMany({ where: { userId: user.id } });
        });

        // Dispatch background email notification
        sendPasswordChangedEmail(user.email, user.displayName, changedAt).catch((error) => {
            logger.warn("Password changed notification email failed", {
                userId: user.id,
                email: user.email,
                error,
            });
        });

        const response = NextResponse.json(
            {
                success: true,
                message: "Kata sandi diperbarui. Seluruh sesi dan passkey perangkat sebelumnya dicabut otomatis demi keamanan.",
            },
            { headers: { "Cache-Control": "private, no-store" } }
        );
        response.cookies.delete("session");
        return response;
    } catch (err) {
        return serverErrorResponse("ChangePassword", err);
    }
}
