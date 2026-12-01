import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import logger from "@/lib/logger";
import { forbiddenResponse, requireAuth, unauthorizedResponse, serverErrorResponse, validateBody } from "@/lib/middleware/apiGuard";
import { canManageGa, canManageHr } from "@/lib/permissions";
import { actorFromSession, logAction } from "@/lib/services/auditService";
import { z } from "zod";

const ticketUpdateSchema = z.object({
    id: z.string().trim().min(1, "ID tiket wajib diisi.").max(191),
    status: z.enum(["PENDING", "IN_PROGRESS", "APPROVED", "REJECTED", "RESOLVED"]),
    gaResponse: z.string().trim().max(2000, "Tanggapan GA maksimal 2000 karakter.").optional(),
});

export async function GET() {
    try {
        const session = await requireAuth();
        if (!session) return unauthorizedResponse();
        if (!canManageGa(session) && !canManageHr(session)) return forbiddenResponse();

        const tickets = await prisma.assetTicket.findMany({
            orderBy: [{ status: "asc" }, { createdAt: "desc" }],
            include: {
                employee: { select: { name: true, employeeId: true } },
                asset: { select: { name: true, assetCode: true, serialNumber: true } },
            },
        });

        return NextResponse.json(tickets);
    } catch (err) {
        return serverErrorResponse("GATicketGET", err);
    }
}

export async function PUT(request: NextRequest) {
    try {
        const session = await requireAuth();
        if (!session) return unauthorizedResponse();
        if (!canManageGa(session) && !canManageHr(session)) return forbiddenResponse();

        const result = await validateBody(request, ticketUpdateSchema);
        if ("error" in result) return result.error;

        const { id, status, gaResponse } = result.data;

        const existing = await prisma.assetTicket.findUnique({
            where: { id },
            select: { id: true },
        });
        if (!existing) {
            return NextResponse.json({ error: "Tiket tidak ditemukan." }, { status: 404 });
        }

        const ticket = await prisma.assetTicket.update({
            where: { id },
            data: {
                status,
                ...(gaResponse !== undefined && { gaResponse: gaResponse || null }),
            },
        });

        await logAction(
            `UPDATE_TICKET_${status}`,
            "ASSET_TICKET",
            actorFromSession(session),
            ticket.ticketCode,
            { newStatus: status, response: ticket.gaResponse }
        ).catch(e => logger.error("Gagal mencatat audit log", { error: e }));

        return NextResponse.json(ticket);
    } catch (err) {
        return serverErrorResponse("GATicketPUT", err);
    }
}
