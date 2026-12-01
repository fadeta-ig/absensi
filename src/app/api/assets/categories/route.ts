import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse, forbiddenResponse, validateBody, serverErrorResponse } from "@/lib/middleware/apiGuard";
import { canReadGaAssets, isGaOperator } from "@/lib/services/assetService";
import { prisma } from "@/lib/prisma";
import logger from "@/lib/logger";
import { actorFromSession, logAction } from "@/lib/services/auditService";
import { z } from "zod";

const categorySchema = z.object({
    name: z.string().trim().min(1, "Nama kategori wajib diisi.").max(191, "Nama kategori maksimal 191 karakter."),
    prefix: z
        .string()
        .trim()
        .min(1, "Kode awalan wajib diisi.")
        .max(5, "Kode awalan maksimal 5 karakter.")
        .regex(/^[A-Za-z0-9]+$/, "Kode awalan hanya boleh berisi huruf dan angka."),
});

function getPrismaCode(err: unknown): string | null {
    if (err !== null && typeof err === "object" && "code" in err && typeof (err as { code: unknown }).code === "string") {
        return (err as { code: string }).code;
    }
    return null;
}

export async function GET() {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!canReadGaAssets(session)) return forbiddenResponse();

    try {
        const categories = await prisma.assetCategory.findMany({
            orderBy: { name: "asc" },
            include: { _count: { select: { assets: true } } },
        });
        return NextResponse.json(categories);
    } catch (err) {
        return serverErrorResponse("CategoriesGET", err);
    }
}

export async function POST(request: NextRequest) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!isGaOperator(session)) return forbiddenResponse();

    try {
        const result = await validateBody(request, categorySchema);
        if ("error" in result) return result.error;

        const normalizedName = result.data.name.trim();
        const normalizedPrefix = result.data.prefix.trim().toUpperCase();

        const existing = await prisma.assetCategory.findFirst({
            where: {
                OR: [
                    { name: normalizedName },
                    { prefix: normalizedPrefix },
                ],
            },
        });

        if (existing) {
            return NextResponse.json(
                { error: "Kategori dengan nama atau kode awalan tersebut sudah terdaftar. Gunakan nama dan kode awalan lain." },
                { status: 400 }
            );
        }

        const category = await prisma.assetCategory.create({
            data: { name: normalizedName, prefix: normalizedPrefix },
        });

        await logAction(
            "CREATE_ASSET_CATEGORY",
            "ASSET_CATEGORY",
            actorFromSession(session),
            category.id,
            { name: category.name, prefix: category.prefix }
        ).catch(e => logger.error("Gagal mencatat audit log", { error: e }));

        return NextResponse.json(category, { status: 201 });
    } catch (err) {
        if (getPrismaCode(err) === "P2002") {
            return NextResponse.json(
                { error: "Kategori dengan nama atau kode awalan tersebut sudah terdaftar. Gunakan nama dan kode awalan lain." },
                { status: 400 }
            );
        }
        return serverErrorResponse("CategoriesPOST", err);
    }
}
