import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse, forbiddenResponse, validateBody, serverErrorResponse } from "@/lib/middleware/apiGuard";
import { canManageGa, canManageHr, canReadAssets } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { z } from "zod";

const categorySchema = z.object({
    name: z.string().trim().min(1, "Nama kategori wajib diisi."),
    prefix: z
        .string()
        .trim()
        .min(1, "Kode awalan wajib diisi.")
        .max(5, "Kode awalan maksimal 5 huruf.")
        .regex(/^[A-Za-z]+$/, "Kode awalan hanya boleh berisi huruf A sampai Z."),
});

export async function GET() {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!canManageGa(session) && !canManageHr(session) && !canReadAssets(session)) return forbiddenResponse();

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
    if (!canManageGa(session)) return forbiddenResponse();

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

        return NextResponse.json(category, { status: 201 });
    } catch (err) {
        return serverErrorResponse("CategoriesPOST", err);
    }
}
