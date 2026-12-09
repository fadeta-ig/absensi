import { NextRequest, NextResponse } from "next/server";
import {
    requireAuth,
    serverErrorResponse,
    unauthorizedResponse,
} from "@/lib/middleware/apiGuard";
import { canManageHr } from "@/lib/permissions";
import { getNewsById } from "@/lib/services/newsService";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" } as const;
const MAX_NEWS_ID_LENGTH = 100;

/**
 * GET /api/news/[id]
 *
 * Ambil detail 1 berita WITS News secara ringan (`findUnique`) untuk dibuka langsung
 * di dalam `NewsDetailSheet` (dari Kalender, Lonceng Notifikasi, atau tautan langsung)
 * tanpa menarik seluruh daftar berita.
 * Mengembalikan 404 bila berita tidak ada atau bersifat `SELECTED` bukan untuk viewer.
 */
export async function GET(
    _request: NextRequest,
    context: { params: Promise<{ id: string }> },
) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();

    try {
        const { id } = await context.params;
        const trimmedId = typeof id === "string" ? id.trim() : "";
        if (!trimmedId || trimmedId.length > MAX_NEWS_ID_LENGTH) {
            return NextResponse.json(
                { error: "ID berita tidak valid." },
                { status: 400, headers: NO_STORE_HEADERS },
            );
        }

        const isHr = canManageHr(session) || session.role === "hr";
        const item = await getNewsById(trimmedId, {
            includeAllForHr: isHr,
            viewerEmployeeId: session.employeeId,
        });

        if (!item) {
            return NextResponse.json(
                { error: "Berita tidak ditemukan atau sudah tidak tersedia." },
                { status: 404, headers: NO_STORE_HEADERS },
            );
        }

        return NextResponse.json(item, { headers: NO_STORE_HEADERS });
    } catch (err) {
        return serverErrorResponse("NewsByIdGET", err);
    }
}
