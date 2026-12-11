import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse, forbiddenResponse, serverErrorResponse } from "@/lib/middleware/apiGuard";
import { prisma } from "@/lib/prisma";
import * as XLSX from "xlsx";
import { toDateDisplay, toTimeString } from "@/lib/utils";
import { isValidCalendarDate } from "@/lib/timezone";
import { canManageHr } from "@/lib/permissions";
import { getLeaveStatusLabel, getLeaveTypeLabel } from "@/lib/constants/leaveLabels";

interface ExportRow {
    [key: string]: string | number | null | undefined;
}

type EmployeeStatusFilter = "active" | "inactive" | "all";
const VALID_EMPLOYEE_STATUSES = new Set<EmployeeStatusFilter>(["active", "inactive", "all"]);
const VALID_REPORT_TYPES = new Set(["attendance", "visits", "overtime", "leave"]);

// Date/time helpers now imported from @/lib/utils (toDateDisplay, toTimeString)
// Alias for backward compatibility within this file
const toDateStr = toDateDisplay;



export async function GET(request: NextRequest) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!canManageHr(session) && session.role !== "hr") return forbiddenResponse();

    try {
        const { searchParams } = new URL(request.url);
        const type = searchParams.get("type");
        const startDateStr = searchParams.get("startDate");
        const endDateStr = searchParams.get("endDate");
        const divisionId = searchParams.get("divisionId") || undefined;
        const departmentId = searchParams.get("departmentId") || undefined;
        const employeeId = searchParams.get("employeeId") || undefined;
        const statusParam = searchParams.get("status") || "active";
        const isGrouped = searchParams.get("grouped") === "true";
        const mode = searchParams.get("mode"); // matrix
        const format = searchParams.get("format") || "excel";

        if (!type || !startDateStr || !endDateStr) {
            return NextResponse.json({ error: "Parameter tipe data, tanggal mulai, dan selesai harus diisi." }, { status: 400 });
        }

        if (!VALID_REPORT_TYPES.has(type)) {
            return NextResponse.json({ error: "Tipe laporan tidak valid. Gunakan: attendance, visits, overtime, atau leave." }, { status: 400 });
        }

        if (!VALID_EMPLOYEE_STATUSES.has(statusParam as EmployeeStatusFilter)) {
            return NextResponse.json({ error: "Filter status karyawan tidak valid. Gunakan: active, inactive, atau all." }, { status: 400 });
        }
        const employeeStatus = statusParam as EmployeeStatusFilter;

        if (!isValidCalendarDate(startDateStr) || !isValidCalendarDate(endDateStr)) {
            return NextResponse.json({ error: "Format tanggal tidak valid. Gunakan format YYYY-MM-DD." }, { status: 400 });
        }
        if (startDateStr > endDateStr) {
            return NextResponse.json({ error: "Tanggal mulai tidak boleh lebih besar dari tanggal selesai." }, { status: 400 });
        }

        // Explicit WIB offset (+07:00) ensures consistent boundaries regardless of server timezone
        const startDate = new Date(`${startDateStr}T00:00:00+07:00`);
        const endDate = new Date(`${endDateStr}T23:59:59.999+07:00`);
        const dateRange = { gte: startDate, lte: endDate };

        // Buat list tanggal untuk matrix (max 31 hari) berbasis kalender murni
        // Menghindari bug pergeseran tanggal akibat toISOString() pada waktu lokal
        const [sY, sM, sD] = startDateStr.split("-").map(Number);
        const [eY, eM, eD] = endDateStr.split("-").map(Number);
        const currCalendar = new Date(Date.UTC(sY, sM - 1, sD, 12, 0, 0));
        const endCalendar = new Date(Date.UTC(eY, eM - 1, eD, 12, 0, 0));

        const dateList: string[] = [];
        while (currCalendar <= endCalendar && dateList.length <= 31) {
            const y = currCalendar.getUTCFullYear();
            const m = String(currCalendar.getUTCMonth() + 1).padStart(2, "0");
            const d = String(currCalendar.getUTCDate()).padStart(2, "0");
            dateList.push(`${y}-${m}-${d}`);
            currCalendar.setUTCDate(currCalendar.getUTCDate() + 1);
        }

        const employees = await prisma.employee.findMany({
            where: {
                ...(employeeStatus === "all" ? {} : { isActive: employeeStatus === "active" }),
                ...(divisionId
                    ? {
                        OR: [
                            { divisionId },
                            { divisionId: null, departmentRel: { divisionId } },
                        ],
                    }
                    : {}),
                ...(departmentId ? { departmentId } : {}),
                ...(employeeId ? { employeeId } : {})
            },
            select: { employeeId: true, name: true, departmentRel: { select: { name: true } }, positionRel: { select: { name: true } } },
            orderBy: { name: "asc" }
        });
        const empMap = new Map(employees.map((e) => [e.employeeId, e]));
        const validEmpIds = employees.map(e => e.employeeId);

        if (validEmpIds.length === 0) {
            return NextResponse.json({ error: "Tidak ditemukan data untuk periode ini." }, { status: 404 });
        }

        let rows: ExportRow[] = [];
        let sheetName = "";
        let finalHeaders: string[] = [];

        if (type === "attendance") {
            const records = await prisma.attendanceRecord.findMany({
                where: { date: dateRange, employeeId: { in: validEmpIds } },
                orderBy: { date: "asc" },
            });
            sheetName = "Laporan Presensi";

            if (mode === "matrix") {
                finalHeaders = ["Nama Karyawan", "ID Karyawan", "Departemen"];
                const colKeys = dateList.map((d) => ({ date: d, colKey: d.split("-").slice(1).join("-") }));
                for (const { colKey } of colKeys) finalHeaders.push(colKey); // MM-DD
                finalHeaders.push("Hadir", "Lambat", "Alpa");

                // Pre-indeks O(R) per karyawan & tanggal agar matriks ratusan karyawan tetap instan (tanpa O(E*R*D)).
                const byEmployee = new Map<string, { byDate: Map<string, (typeof records)[number]>; hadir: number; lambat: number; alpa: number }>();
                for (const r of records) {
                    let bucket = byEmployee.get(r.employeeId);
                    if (!bucket) {
                        bucket = { byDate: new Map(), hadir: 0, lambat: 0, alpa: 0 };
                        byEmployee.set(r.employeeId, bucket);
                    }
                    const dateKey = toDateStr(r.date);
                    if (!bucket.byDate.has(dateKey)) {
                        bucket.byDate.set(dateKey, r);
                    }
                    if (r.status === "present" || r.status === "late") bucket.hadir += 1;
                    if (r.status === "late") bucket.lambat += 1;
                    if (r.status === "absent") bucket.alpa += 1;
                }

                // Horizontal Matrix: Employees as Rows, Dates as Columns
                rows = employees.map((emp) => {
                    const bucket = byEmployee.get(emp.employeeId);
                    const row: ExportRow = {
                        "Nama Karyawan": emp.name,
                        "ID Karyawan": emp.employeeId,
                        "Departemen": emp.departmentRel?.name || "-",
                    };

                    // Fill days from dateList
                    for (const { date, colKey } of colKeys) {
                        const record = bucket?.byDate.get(date);

                        if (record) {
                            // Use time format (HH:MM) for clock-in/out display
                            const clockIn = record.clockIn ? toTimeString(record.clockIn) : "-";
                            const clockOut = record.clockOut ? toTimeString(record.clockOut) : "-";
                            const details = [
                                record.notes ? `Catatan: ${record.notes}` : null,
                                record.isOffDay && record.offDayReason ? `Alasan libur: ${record.offDayReason}` : null,
                            ].filter((value): value is string => Boolean(value));
                            row[colKey] = [clockIn, clockOut, ...details].join("\n");
                        } else {
                            row[colKey] = "-\n-";
                        }
                    }

                    // Add Summary
                    row["Hadir"] = bucket?.hadir ?? 0;
                    row["Lambat"] = bucket?.lambat ?? 0;
                    row["Alpa"] = bucket?.alpa ?? 0;

                    return row;
                });
                sheetName = `Rekap_Presensi_${startDateStr}_${endDateStr}`;
            } else if (isGrouped) {
                finalHeaders = ["Nama", "ID Karyawan", "Departemen", "Tanggal", "Jam Masuk (WIB)", "Jam Pulang (WIB)", "Status", "Catatan"];
                // Group by employee
                const groupedMap = new Map<string, typeof records>();
                records.forEach((r) => {
                    const group = groupedMap.get(r.employeeId) || [];
                    group.push(r);
                    groupedMap.set(r.employeeId, group);
                });

                // Convert to rows with headers and summaries
                const sortedEmpIds = Array.from(groupedMap.keys()).sort((a, b) => {
                    const nameA = empMap.get(a)?.name || "";
                    const nameB = empMap.get(b)?.name || "";
                    return nameA.localeCompare(nameB);
                });

                const finalRows: ExportRow[] = [];
                sortedEmpIds.forEach((empId) => {
                    const emp = empMap.get(empId);
                    const empRecords = groupedMap.get(empId)!;

                    // Header for Employee
                    finalRows.push({
                        "Nama": emp?.name || "-",
                        "ID Karyawan": `KARYAWAN: ${empId}`,
                        "Departemen": emp?.departmentRel?.name || "-", "Tanggal": "", "Jam Masuk (WIB)": "", "Jam Pulang (WIB)": "", "Status": "", "Catatan": ""
                    });

                    let totalPresent = 0;
                    let totalLate = 0;

                    empRecords.forEach((r) => {
                        if (r.status === "present" || r.status === "late") totalPresent++;
                        if (r.status === "late") totalLate++;

                        finalRows.push({
                            "Nama": emp?.name || "-",
                            "ID Karyawan": r.employeeId,
                            "Departemen": emp?.departmentRel?.name || "-",
                            "Tanggal": toDateStr(r.date),
                            "Jam Masuk (WIB)": r.clockIn ? toTimeString(r.clockIn) : "-",
                            "Jam Pulang (WIB)": r.clockOut ? toTimeString(r.clockOut) : "-",
                            "Status": r.status === "present" ? "Hadir" : r.status === "late" ? "Terlambat" : r.status === "absent" ? "Alpa" : "Cuti/Sakit",
                            "Catatan": [r.notes, r.isOffDay && r.offDayReason ? `Libur: ${r.offDayReason}` : null].filter(Boolean).join(" | ") || "-",
                        });
                    });

                    // Summary for Employee
                    finalRows.push({
                        "ID Karyawan": "RINGKASAN:",
                        "Nama": `Total: ${empRecords.length} Hari`,
                        "Departemen": `Hadir: ${totalPresent}`,
                        "Tanggal": `Terlambat: ${totalLate}`,
                        "Jam Masuk (WIB)": "", "Jam Pulang (WIB)": "", "Status": "", "Catatan": ""
                    });
                    finalRows.push({}); // Empty row separator
                });
                rows = finalRows;
            } else {
                finalHeaders = ["Nama", "ID Karyawan", "Departemen", "Tanggal", "Jam Masuk (WIB)", "Jam Pulang (WIB)", "Status", "Catatan"];
                rows = records.map((r) => {
                    const emp = empMap.get(r.employeeId);
                    return {
                        "Nama": emp?.name || "-",
                        "ID Karyawan": r.employeeId,
                        "Departemen": emp?.departmentRel?.name || "-",
                        "Tanggal": toDateStr(r.date),
                        "Jam Masuk (WIB)": r.clockIn ? toTimeString(r.clockIn) : "-",
                        "Jam Pulang (WIB)": r.clockOut ? toTimeString(r.clockOut) : "-",
                        "Status": r.status === "present" ? "Hadir" : r.status === "late" ? "Terlambat" : r.status === "absent" ? "Tidak Hadir" : "Cuti",
                        "Catatan": [r.notes, r.isOffDay && r.offDayReason ? `Libur: ${r.offDayReason}` : null].filter(Boolean).join(" | ") || "-",
                    };
                });
            }
        } else if (type === "visits") {
            finalHeaders = ["Nama", "ID Karyawan", "Departemen", "Tanggal", "Jam Mulai", "Jam Selesai", "Nama Klien", "Alamat", "Tujuan", "Hasil", "Status"];
            const records = await prisma.visitReport.findMany({
                where: { date: dateRange, employeeId: { in: validEmpIds } },
                orderBy: { date: "asc" },
            });
            sheetName = "Laporan Kunjungan";
            rows = records.map((r) => {
                const emp = empMap.get(r.employeeId);
                
                let statusLabel = r.status === "draft" ? "Draft" : r.status === "clocked_in" ? "Clock In" : "Clock Out";
                if (r.status === "clocked_out") {
                    statusLabel = r.hrChecked ? "Selesai (Sudah Dicek)" : "Selesai (Belum Dicek)";
                }

                return {
                    "Nama": emp?.name || "-",
                    "ID Karyawan": r.employeeId,
                    "Departemen": emp?.departmentRel?.name || "-",
                    "Tanggal": toDateStr(r.date),
                    "Jam Mulai": r.clockInTime ? toTimeString(r.clockInTime) : "-",
                    "Jam Selesai": r.clockOutTime ? toTimeString(r.clockOutTime) : "-",
                    "Nama Klien": r.clientName,
                    "Alamat": r.clientAddress,
                    "Tujuan": r.purpose,
                    "Hasil": r.result || "-",
                    "Status": statusLabel,
                };
            });
        } else if (type === "overtime") {
            finalHeaders = ["Nama", "ID Karyawan", "Departemen", "Tanggal", "Jam Mulai", "Jam Selesai", "Durasi (Jam)", "Hari Libur", "Alasan", "Status"];
            const records = await prisma.overtimeRequest.findMany({
                where: { date: dateRange, employeeId: { in: validEmpIds } },
                orderBy: { date: "asc" },
            });
            sheetName = "Laporan Lembur";
            rows = records.map((r) => {
                const emp = empMap.get(r.employeeId);
                return {
                    "Nama": emp?.name || "-",
                    "ID Karyawan": r.employeeId,
                    "Departemen": emp?.departmentRel?.name || "-",
                    "Tanggal": toDateStr(r.date),
                    "Jam Mulai": toTimeString(r.startTime),
                    "Jam Selesai": toTimeString(r.endTime),
                    "Durasi (Jam)": r.hours,
                    "Hari Libur": r.isHoliday ? "Ya" : "Tidak",
                    "Alasan": r.reason,
                    "Status": r.status === "approved" ? "Disetujui" : r.status === "rejected" ? "Ditolak" : "Menunggu",
                };
            });
        } else if (type === "leave") {
            finalHeaders = ["Nama", "ID Karyawan", "Departemen", "Tipe Cuti", "Tanggal Mulai", "Tanggal Selesai", "Durasi (Hari)", "Alasan", "Status"];
            const records = await prisma.leaveRequest.findMany({
                where: {
                    startDate: { lte: endDate },
                    endDate: { gte: startDate },
                    employeeId: { in: validEmpIds }
                },
                orderBy: { startDate: "asc" },
            });
            sheetName = "Laporan Cuti";

            const typeMap = (t: string) => getLeaveTypeLabel(t, "short");
            const statusMap = (s: string) => getLeaveStatusLabel(s);

            rows = records.map((r) => {
                const emp = empMap.get(r.employeeId);
                const start = r.startDate instanceof Date ? r.startDate : new Date(r.startDate);
                const end = r.endDate instanceof Date ? r.endDate : new Date(r.endDate);
                const calendarDays = Math.max(0, Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)) + 1);
                const duration = typeof r.workingDays === "number" && r.workingDays >= 0 ? r.workingDays : calendarDays;
                return {
                    "Nama": emp?.name || "-",
                    "ID Karyawan": r.employeeId,
                    "Departemen": emp?.departmentRel?.name || "-",
                    "Tipe Cuti": typeMap(r.type),
                    "Tanggal Mulai": toDateStr(r.startDate),
                    "Tanggal Selesai": toDateStr(r.endDate),
                    "Durasi (Hari)": duration,
                    "Alasan": r.reason,
                    "Status": statusMap(r.status),
                };
            });
        } else {
            return NextResponse.json({ error: "Tipe laporan tidak valid. Gunakan: attendance, visits, overtime, atau leave." }, { status: 400 });
        }

        if (rows.length === 0) {
            return NextResponse.json({ error: "Tidak ditemukan data untuk periode ini." }, { status: 404 });
        }

        if (format === "preview" || format === "json") {
            return NextResponse.json({
                sheetName,
                period: `${startDateStr} s/d ${endDateStr}`,
                totalRecords: rows.length,
                data: rows,
                headers: finalHeaders
            });
        }

        if (format === "excel") {
            const wb = XLSX.utils.book_new();
            const ws = XLSX.utils.json_to_sheet(rows, { header: finalHeaders });

            // Professional column widths logic
            ws["!cols"] = finalHeaders.map(h => {
                if (h === "Nama" || h === "Nama Karyawan") return { wch: 25 };
                if (h === "Departemen") return { wch: 18 };
                if (h === "No") return { wch: 5 };
                if (h === "ID Karyawan") return { wch: 15 };
                if (/^\d{2}-\d{2}$/.test(h) || !isNaN(Number(h))) return { wch: 8 };
                return { wch: 12 };
            });

            XLSX.utils.book_append_sheet(wb, ws, "Laporan");
            const excelBuffer = XLSX.write(wb, { bookType: "xlsx", type: "buffer" });

            return new NextResponse(excelBuffer, {
                headers: {
                    "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    "Content-Disposition": `attachment; filename="${sheetName}.xlsx"`,
                },
            });
        } else {
            return NextResponse.json({ error: "Format yang didukung hanya excel atau json/preview." }, { status: 400 });
        }
    } catch (err) {
        return serverErrorResponse("ExportGET", err);
    }
}
