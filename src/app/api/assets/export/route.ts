import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse, forbiddenResponse, serverErrorResponse } from "@/lib/middleware/apiGuard";
import {
    canReadGaAssets,
    formatCategoryBadgeName,
    getAssetKondisiLabel,
    getAssets,
    getAssetStatusLabel,
    getHolderDisplayName,
    isGaOperator,
    sanitizeSpreadsheetCell,
    VALID_ASSET_CONDITIONS,
    VALID_ASSET_STATUSES,
} from "@/lib/services/assetService";
import { formatDisplayDate } from "@/lib/utils";
import { toWIBDateString } from "@/lib/timezone";
import ExcelJS from "exceljs";

export async function GET(request: NextRequest) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!canReadGaAssets(session)) return forbiddenResponse();

    try {
        const { searchParams } = new URL(request.url);
        const category = searchParams.get("category") ?? undefined;
        const excludeCategory = searchParams.get("excludeCategory") ?? undefined;
        const rawStatus = searchParams.get("status");
        const rawKondisi = searchParams.get("kondisi");
        const search = searchParams.get("search") ?? undefined;

        if (rawStatus && rawStatus !== "ALL" && !(VALID_ASSET_STATUSES as readonly string[]).includes(rawStatus)) {
            return NextResponse.json({ error: "Filter status aset tidak valid." }, { status: 400 });
        }
        if (rawKondisi && rawKondisi !== "ALL" && !(VALID_ASSET_CONDITIONS as readonly string[]).includes(rawKondisi)) {
            return NextResponse.json({ error: "Filter kondisi aset tidak valid." }, { status: 400 });
        }

        const status = rawStatus && rawStatus !== "ALL" ? rawStatus : undefined;
        const kondisi = rawKondisi && rawKondisi !== "ALL" ? rawKondisi : undefined;

        const includeCompanyOwned = isGaOperator(session);
        const result = await getAssets({
            includeCompanyOwned,
            category,
            excludeCategory,
            status,
            kondisi,
            search,
            limit: 5000,
        });

        const assets = result.data;
        const isTruncated = result.total > assets.length;

        const workbook = new ExcelJS.Workbook();
        workbook.creator = "WITS";
        workbook.created = new Date();

        const worksheet = workbook.addWorksheet("Data Aset", {
            views: [{ showGridLines: false }],
        });

        worksheet.mergeCells("A1:K1");
        const titleCell = worksheet.getCell("A1");
        titleCell.value = "LAPORAN DATA INVENTARIS ASET WITS";
        titleCell.font = { name: "Arial", size: 16, bold: true, color: { argb: "FFFFFFFF" } };
        titleCell.fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: "FF1E293B" },
        };
        titleCell.alignment = { vertical: "middle", horizontal: "center" };

        worksheet.mergeCells("A2:K2");
        const subtitleCell = worksheet.getCell("A2");
        subtitleCell.value = isTruncated
            ? `Tanggal Cetak: ${formatDisplayDate(new Date())} | Menampilkan ${assets.length} dari ${result.total} aset (batas ekspor 5.000 baris)`
            : `Tanggal Cetak: ${formatDisplayDate(new Date())} | Total Aset: ${assets.length}`;
        subtitleCell.font = { name: "Arial", size: 10, italic: true };
        subtitleCell.alignment = { vertical: "middle", horizontal: "center" };

        worksheet.addRow([]);

        const headers = [
            "No",
            "Kode Aset",
            "Nama Aset",
            "Kategori",
            "Merek",
            "Nomor Seri (S/N)",
            "Kondisi",
            "Status",
            "Lokasi / Pemegang",
            "Tanggal Beli",
            "Harga Beli (Rp)",
        ];
        const headerRow = worksheet.addRow(headers);

        headerRow.eachCell((cell) => {
            cell.font = { name: "Arial", size: 11, bold: true, color: { argb: "FFFFFFFF" } };
            cell.fill = {
                type: "pattern",
                pattern: "solid",
                fgColor: { argb: "FF475569" },
            };
            cell.alignment = { vertical: "middle", horizontal: "center" };
            cell.border = {
                top: { style: "thin", color: { argb: "FFCBD5E1" } },
                left: { style: "thin", color: { argb: "FFCBD5E1" } },
                bottom: { style: "thin", color: { argb: "FFCBD5E1" } },
                right: { style: "thin", color: { argb: "FFCBD5E1" } },
            };
        });

        assets.forEach((a, index) => {
            const holderName = getHolderDisplayName(
                a.holderType,
                a.assignedEmployee?.name,
                a.assignedToName,
                { detailedPool: true }
            );
            const dept = a.assignedEmployee?.department && a.assignedEmployee.department !== "-"
                ? ` (${a.assignedEmployee.department})`
                : "";

            const row = worksheet.addRow([
                index + 1,
                sanitizeSpreadsheetCell(a.assetCode),
                sanitizeSpreadsheetCell(a.name),
                sanitizeSpreadsheetCell(a.category?.name ? formatCategoryBadgeName(a.category.name) : "-"),
                sanitizeSpreadsheetCell(a.manufacturer || "-"),
                sanitizeSpreadsheetCell(a.serialNumber || "-"),
                getAssetKondisiLabel(a.kondisi),
                getAssetStatusLabel(a.status),
                sanitizeSpreadsheetCell(`${holderName}${dept}`),
                a.purchaseDate ? formatDisplayDate(a.purchaseDate) : "-",
                a.purchasePrice !== null && a.purchasePrice !== undefined ? a.purchasePrice : "-",
            ]);

            row.eachCell((cell, colNumber) => {
                cell.font = { name: "Arial", size: 10 };
                cell.border = {
                    top: { style: "thin", color: { argb: "FFCBD5E1" } },
                    left: { style: "thin", color: { argb: "FFCBD5E1" } },
                    bottom: { style: "thin", color: { argb: "FFCBD5E1" } },
                    right: { style: "thin", color: { argb: "FFCBD5E1" } },
                };

                if ([1, 10].includes(colNumber)) {
                    cell.alignment = { vertical: "middle", horizontal: "center" };
                } else if (colNumber === 11) {
                    if (typeof cell.value === "number") {
                        cell.alignment = { vertical: "middle", horizontal: "right" };
                        cell.numFmt = '"Rp"#,##0';
                    } else {
                        cell.alignment = { vertical: "middle", horizontal: "center" };
                    }
                } else {
                    cell.alignment = { vertical: "middle", horizontal: "left", wrapText: true };
                }

                if (index % 2 === 1) {
                    cell.fill = {
                        type: "pattern",
                        pattern: "solid",
                        fgColor: { argb: "FFF8FAFC" },
                    };
                }
            });
        });

        worksheet.columns = [
            { width: 5 },
            { width: 15 },
            { width: 30 },
            { width: 16 },
            { width: 16 },
            { width: 22 },
            { width: 15 },
            { width: 18 },
            { width: 36 },
            { width: 16 },
            { width: 20 },
        ];

        const buffer = await workbook.xlsx.writeBuffer();
        const response = new NextResponse(buffer);
        response.headers.set("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        response.headers.set("Content-Disposition", `attachment; filename="Data_Aset_WITS_${toWIBDateString()}.xlsx"`);
        response.headers.set("Cache-Control", "private, no-store");
        response.headers.set("X-Content-Type-Options", "nosniff");

        return response;
    } catch (err) {
        return serverErrorResponse("AssetsExportGET", err);
    }
}
