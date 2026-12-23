import { NextRequest, NextResponse } from "next/server";
import { sendPasswordEmail } from "@/lib/services/emailService";
import { requireAuth, unauthorizedResponse, forbiddenResponse, validateBody, serverErrorResponse } from "@/lib/middleware/apiGuard";
import { sendPasswordSchema } from "@/lib/validations/validationSchemas";
import bcrypt from "bcryptjs";
import { randomBytes } from "crypto";
import { prisma } from "@/lib/prisma";
import { canManageHr, hasAdminRole } from "@/lib/permissions";
import { actorFromSession, logAction } from "@/lib/services/auditService";

function generatePassword(): string {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
    const bytes = randomBytes(10);
    let password = "";
    for (let i = 0; i < 10; i++) {
        password += chars[bytes[i] % chars.length];
    }
    return password;
}

export async function POST(request: NextRequest) {
    try {
        const session = await requireAuth();
        if (!session) return unauthorizedResponse();
        if (!canManageHr(session)) return forbiddenResponse();

        const result = await validateBody(request, sendPasswordSchema);
        if ("error" in result) return result.error;

        const { employeeId } = result.data;

        const employee = await prisma.employee.findUnique({
            where: { employeeId },
            select: {
                id: true,
                employeeId: true,
                name: true,
                email: true,
                isActive: true,
                userAccount: {
                    select: {
                        id: true,
                        isActive: true,
                        roles: { select: { role: { select: { code: true } } } },
                    },
                },
            },
        });
        if (!employee) {
            return NextResponse.json(
                { error: "Data karyawan tidak ditemukan" },
                { status: 404 }
            );
        }

        if (!employee.isActive) {
            return NextResponse.json(
                { error: "Karyawan tidak aktif" },
                { status: 400 }
            );
        }

        const targetRoles = employee.userAccount?.roles.map(({ role }) => role.code) ?? [];
        if (hasAdminRole(targetRoles)) {
            return NextResponse.json(
                { error: "Reset password akun admin harus dilakukan melalui menu Manajemen User." },
                { status: 403 }
            );
        }

        if (!employee.userAccount?.isActive) {
            return NextResponse.json(
                { error: "Akun login karyawan tidak aktif atau belum tersedia" },
                { status: 400 }
            );
        }

        if (!employee.email) {
            return NextResponse.json(
                { error: "Karyawan tidak memiliki alamat email" },
                { status: 400 }
            );
        }

        const plainPassword = generatePassword();
        const hashedPassword = await bcrypt.hash(plainPassword, 12);

        const emailSent = await sendPasswordEmail(
            employee.email,
            employee.name,
            plainPassword,
            {
                employeeId: employee.employeeId,
                username: employee.employeeId,
            }
        );

        if (!emailSent) {
            return NextResponse.json(
                {
                    success: false,
                    emailSent: false,
                    error: "Email password gagal terkirim. Password lama karyawan tidak diubah — periksa konfigurasi SMTP.",
                },
                { status: 502 }
            );
        }

        // Reset HR = akun dianggap kompromi: update password, naikkan sessionVersion,
        // serta cabut passkey, challenge aktif, dan push subscription secara atomik.
        const targetUserId = employee.userAccount.id;
        await prisma.$transaction(async (tx) => {
            await tx.userAccount.update({
                where: { id: targetUserId },
                data: {
                    passwordHash: hashedPassword,
                    passwordChangedAt: new Date(),
                    sessionVersion: { increment: 1 },
                },
            });
            await tx.passkeyCredential.deleteMany({ where: { userId: targetUserId } });
            await tx.passkeyChallenge.deleteMany({ where: { userId: targetUserId } });
            await tx.pushSubscription.deleteMany({ where: { userId: targetUserId } });
        });

        await logAction("RESET_PASSWORD", "USER_ACCOUNT", actorFromSession(session), targetUserId, {
            username: employee.employeeId,
            emailSent: true,
        });

        return NextResponse.json({
            success: true,
            emailSent: true,
            message: `Password berhasil dikirim ke ${employee.email}`,
        });
    } catch (err) {
        return serverErrorResponse("SendPassword", err);
    }
}
