import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse, forbiddenResponse, validateBody, serverErrorResponse } from "@/lib/middleware/apiGuard";
import { canManageGa } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { z } from "zod";

const categoryUpdateSchema = z.object({
    name: z.string().trim().min(1, "Nama kategori wajib diisi.").optional(),
    prefix: z
        .string()
        .trim()
        .min(1, "Kode awalan wajib diisi.")
        .max(5, "Kode awalan maksimal 5 huruf.")
        .regex(/^[A-Za-z]+$/, "Kode awalan hanya boleh berisi huruf A sampai Z.")
        .optional(),
});

export async function PUT(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!canManageGa(session)) return forbiddenResponse();

    try {
        const { id } = await params;
        const result = await validateBody(request, categoryUpdateSchema);
        if ("error" in result) return result.error;

        const normalizedName = result.data.name?.trim();
        const normalizedPrefix = result.data.prefix?.trim().toUpperCase();

        const existingCat = await prisma.assetCategory.findUnique({ where: { id } });
        if (!existingCat) {
            return NextResponse.json({ error: "Kategori tidak ditemukan." }, { status: 404 });
        }

        if (normalizedName || normalizedPrefix) {
            const conflict = await prisma.assetCategory.findFirst({
                where: {
                    id: { not: id },
                    OR: [
                        ...(normalizedName ? [{ name: normalizedName }] : []),
                        ...(normalizedPrefix ? [{ prefix: normalizedPrefix }] : []),
                    ],
                },
            });

            if (conflict) {
                return NextResponse.json(
                    { error: "Kategori dengan nama atau kode awalan tersebut sudah terdaftar. Gunakan nama dan kode awalan lain." },
                    { status: 400 }
                );
            }
        }

        const category = await prisma.assetCategory.update({
            where: { id },
            data: {
                ...(normalizedName && { name: normalizedName }),
                ...(normalizedPrefix && { prefix: normalizedPrefix }),
            },
        });

        return NextResponse.json(category);
    } catch (err: unknown) {
        return serverErrorResponse("CategoriesPUT", err);
    }
}

export async function DELETE(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!canManageGa(session)) return forbiddenResponse();

    try {
        const { id } = await params;

        const existingCat = await prisma.assetCategory.findUnique({
            where: { id },
            include: { _count: { select: { assets: true } } },
        });

        if (!existingCat) {
            return NextResponse.json({ error: "Kategori tidak ditemukan." }, { status: 404 });
        }

        if (existingCat._count.assets > 0) {
            return NextResponse.json(
                { error: `Kategori ini masih dipakai oleh ${existingCat._count.assets} aset. Pindahkan aset ke kategori lain terlebih dahulu.` },
                { status: 400 }
            );
        }

        await prisma.assetCategory.delete({
            where: { id },
        });

        return NextResponse.json({ success: true, message: "Kategori berhasil dihapus." });
    } catch (err: unknown) {
        return serverErrorResponse("CategoriesDELETE", err);
    }
}
