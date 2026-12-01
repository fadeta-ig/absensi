import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse, forbiddenResponse, validateBody, serverErrorResponse } from "@/lib/middleware/apiGuard";
import { isGaOperator } from "@/lib/services/assetService";
import { prisma } from "@/lib/prisma";
import logger from "@/lib/logger";
import { actorFromSession, logAction } from "@/lib/services/auditService";
import { z } from "zod";

const categoryUpdateSchema = z.object({
    name: z.string().trim().min(1, "Nama kategori wajib diisi.").max(191, "Nama kategori maksimal 191 karakter.").optional(),
    prefix: z
        .string()
        .trim()
        .min(1, "Kode awalan wajib diisi.")
        .max(5, "Kode awalan maksimal 5 karakter.")
        .regex(/^[A-Za-z0-9]+$/, "Kode awalan hanya boleh berisi huruf dan angka.")
        .optional(),
});

function getPrismaCode(err: unknown): string | null {
    if (err !== null && typeof err === "object" && "code" in err && typeof (err as { code: unknown }).code === "string") {
        return (err as { code: string }).code;
    }
    return null;
}

export async function PUT(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!isGaOperator(session)) return forbiddenResponse();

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

        await logAction(
            "UPDATE_ASSET_CATEGORY",
            "ASSET_CATEGORY",
            actorFromSession(session),
            category.id,
            { name: category.name, prefix: category.prefix }
        ).catch(e => logger.error("Gagal mencatat audit log", { error: e }));

        return NextResponse.json(category);
    } catch (err: unknown) {
        const code = getPrismaCode(err);
        if (code === "P2002") {
            return NextResponse.json(
                { error: "Kategori dengan nama atau kode awalan tersebut sudah terdaftar. Gunakan nama dan kode awalan lain." },
                { status: 400 }
            );
        }
        if (code === "P2025") {
            return NextResponse.json({ error: "Kategori tidak ditemukan." }, { status: 404 });
        }
        return serverErrorResponse("CategoriesPUT", err);
    }
}

export async function DELETE(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!isGaOperator(session)) return forbiddenResponse();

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

        await logAction(
            "DELETE_ASSET_CATEGORY",
            "ASSET_CATEGORY",
            actorFromSession(session),
            existingCat.id,
            { name: existingCat.name, prefix: existingCat.prefix }
        ).catch(e => logger.error("Gagal mencatat audit log", { error: e }));

        return NextResponse.json({ success: true, message: "Kategori berhasil dihapus." });
    } catch (err: unknown) {
        const code = getPrismaCode(err);
        if (code === "P2003") {
            return NextResponse.json(
                { error: "Kategori ini masih terhubung dengan aset aktif. Pindahkan aset terlebih dahulu." },
                { status: 400 }
            );
        }
        if (code === "P2025") {
            return NextResponse.json({ error: "Kategori tidak ditemukan." }, { status: 404 });
        }
        return serverErrorResponse("CategoriesDELETE", err);
    }
}
