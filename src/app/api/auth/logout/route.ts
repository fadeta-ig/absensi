import { NextResponse } from "next/server";
import { destroySession, getActiveSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import logger from "@/lib/logger";

export async function POST() {
    try {
        const session = await getActiveSession();
        if (session?.userId) {
            await prisma.$transaction([
                prisma.userAccount.update({
                    where: { id: session.userId },
                    data: { sessionVersion: { increment: 1 } },
                }),
                prisma.passkeyChallenge.deleteMany({
                    where: { userId: session.userId },
                }),
            ]);
        }
    } catch (error) {
        logger.warn("Failed to revoke session server-side during logout", { error });
    } finally {
        await destroySession();
    }

    return NextResponse.json(
        { success: true },
        { headers: { "Cache-Control": "private, no-store" } }
    );
}
