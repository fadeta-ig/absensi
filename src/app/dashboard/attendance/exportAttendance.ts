import { toWIBDateString } from "@/lib/timezone";
import {
    type AbsentEmployee,
    type AttendanceCorrection,
    type AttendanceRecord,
    calculateAttendanceDuration,
    formatWibDateTime,
    formatWibTime,
} from "./types";

export type AttendanceExportFormat = "excel" | "pdf";

export interface EmployeeLookupInfo {
    name: string;
    department: string;
    division: string;
}

export function formatAttendanceType(record: Pick<AttendanceRecord, "isOffDay" | "offDayReason">): string {
    if (!record.isOffDay) return "Normal";
    return record.offDayReason ? `Hari Libur (${record.offDayReason})` : "Hari Libur";
}

export function formatAttendanceVerification(
    record: Pick<AttendanceRecord, "clockInLocation" | "clockOutLocation">
): string {
    const loc =
        (typeof record.clockInLocation === "object" ? record.clockInLocation : null) ||
        (typeof record.clockOutLocation === "object" ? record.clockOutLocation : null);
    if (!loc) return "-";
    if (loc.isOfficeWifi) return `Wi-Fi Kantor (${loc.clientIp || "192.168.20.1"})`;
    if (loc.networkName) return loc.networkName;
    if (typeof loc.lat === "number" && typeof loc.lng === "number") {
        return `GPS (${loc.lat.toFixed(4)}, ${loc.lng.toFixed(4)})`;
    }
    return "-";
}

function correctionStatusLabel(status: AttendanceCorrection["status"]): string {
    if (status === "APPROVED") return "Disetujui";
    if (status === "REJECTED") return "Ditolak";
    return "Menunggu";
}

export async function exportAttendanceLogs(
    format: AttendanceExportFormat,
    records: AttendanceRecord[],
    options: {
        getEmpInfo: (id: string) => EmployeeLookupInfo;
        formatTime: (time?: string) => string;
        statusLabel: (status: string) => string;
        filename: string;
        title?: string;
        subtitle?: string;
    }
): Promise<void> {
    if (records.length === 0) return;

    const { getEmpInfo, formatTime, statusLabel, filename, title, subtitle } = options;

    if (format === "excel") {
        const { exportToExcel } = await import("@/lib/export");
        const data = records.map((r) => {
            const info = getEmpInfo(r.employeeId);
            return {
                employeeId: r.employeeId,
                name: info.name,
                department: info.department,
                division: info.division,
                date: r.shiftDate ?? r.date,
                clockIn: r.clockIn ? formatTime(r.clockIn) : "-",
                clockOut: r.clockOut ? formatTime(r.clockOut) : "-",
                duration: calculateAttendanceDuration(r.clockIn, r.clockOut) ?? "-",
                attendanceType: formatAttendanceType(r),
                verification: formatAttendanceVerification(r),
                status: statusLabel(r.status),
            };
        });

        exportToExcel(
            data,
            [
                { key: "employeeId", label: "NIP" },
                { key: "name", label: "Nama Karyawan" },
                { key: "department", label: "Departemen" },
                { key: "division", label: "Divisi" },
                { key: "date", label: "Tanggal" },
                { key: "clockIn", label: "Jam Masuk (WIB)" },
                { key: "clockOut", label: "Jam Pulang (WIB)" },
                { key: "duration", label: "Durasi" },
                { key: "attendanceType", label: "Tipe Kehadiran" },
                { key: "verification", label: "Verifikasi Jaringan" },
                { key: "status", label: "Status" },
            ],
            filename,
            "Presensi"
        );
        return;
    }

    const { exportToPdfTable } = await import("@/lib/export");
    const rows = records.map((r) => {
        const info = getEmpInfo(r.employeeId);
        return [
            r.employeeId,
            info.name,
            info.department,
            r.shiftDate ?? r.date,
            r.clockIn ? formatTime(r.clockIn) : "-",
            r.clockOut ? formatTime(r.clockOut) : "-",
            formatAttendanceType(r),
            formatAttendanceVerification(r),
            statusLabel(r.status),
        ];
    });

    exportToPdfTable(
        rows,
        ["NIP", "Nama", "Departemen", "Tanggal", "Masuk (WIB)", "Pulang (WIB)", "Tipe Kehadiran", "Verifikasi", "Status"],
        title ?? "Laporan Presensi Karyawan",
        filename,
        subtitle ?? `Total: ${records.length} catatan presensi`,
        {
            orientation: "l",
            columnStyles: {
                0: { cellWidth: 24 },
                3: { cellWidth: 22, halign: "center" },
                4: { cellWidth: 22, halign: "center" },
                5: { cellWidth: 22, halign: "center" },
                8: { cellWidth: 22, halign: "center" },
            },
        }
    );
}

export async function exportAbsentEmployees(
    format: AttendanceExportFormat,
    employees: AbsentEmployee[],
    options: {
        targetDate: string;
        onlySelected?: boolean;
    }
): Promise<void> {
    if (employees.length === 0) return;

    const { targetDate, onlySelected = false } = options;
    const suffix = onlySelected ? "_Terpilih" : "";
    const dateStamp = targetDate || toWIBDateString(new Date());

    if (format === "excel") {
        const { exportToExcel } = await import("@/lib/export");
        const data = employees.map((e) => ({
            employeeId: e.employeeId,
            name: e.name,
            department: e.department,
            division: e.division,
            position: e.position,
            phone: e.phone || "-",
            statusLabel: e.statusLabel,
            notes: e.notes || "-",
        }));

        exportToExcel(
            data,
            [
                { key: "employeeId", label: "NIP" },
                { key: "name", label: "Nama Karyawan" },
                { key: "department", label: "Departemen" },
                { key: "division", label: "Divisi" },
                { key: "position", label: "Jabatan" },
                { key: "phone", label: "No. HP" },
                { key: "statusLabel", label: "Status Ketidakhadiran" },
                { key: "notes", label: "Keterangan Tambahan" },
            ],
            `Karyawan_Belum_Hadir${suffix}_${dateStamp}`,
            "Belum Hadir"
        );
        return;
    }

    const { exportToPdfTable } = await import("@/lib/export");
    const rows = employees.map((e) => [
        e.employeeId,
        e.name,
        e.department,
        e.division,
        e.position || "-",
        e.phone || "-",
        e.statusLabel,
        e.notes || "-",
    ]);

    exportToPdfTable(
        rows,
        ["NIP", "Nama", "Departemen", "Divisi", "Jabatan", "No. HP", "Status", "Keterangan"],
        `Daftar Karyawan Belum Hadir (${dateStamp})`,
        `Laporan_Belum_Hadir${suffix}_${dateStamp}`,
        `Tanggal Evaluasi: ${dateStamp} • ${onlySelected ? "Data Terpilih" : "Total Belum Hadir"}: ${employees.length} Karyawan`,
        {
            orientation: "l",
            columnStyles: {
                0: { cellWidth: 24 },
                5: { cellWidth: 28 },
                6: { cellWidth: 32 },
            },
        }
    );
}

export async function exportAttendanceCorrections(
    format: AttendanceExportFormat,
    corrections: AttendanceCorrection[],
    options: {
        getEmpInfo: (id: string) => EmployeeLookupInfo;
        onlySelected?: boolean;
        exportDateWib?: string;
    }
): Promise<void> {
    if (corrections.length === 0) return;

    const { getEmpInfo, onlySelected = false, exportDateWib } = options;
    const dateStamp = exportDateWib || toWIBDateString(new Date());
    const suffix = onlySelected ? "_Terpilih" : "";

    if (format === "excel") {
        const { exportToExcel } = await import("@/lib/export");
        const data = corrections.map((c) => {
            const info = getEmpInfo(c.employeeId);
            return {
                employeeId: c.employeeId,
                name: info.name,
                department: info.department,
                targetDate: c.targetDate,
                proposedClock: `${formatWibTime(c.proposedClockIn)} - ${formatWibTime(c.proposedClockOut)}`,
                createdAt: formatWibDateTime(c.createdAt),
                reason: c.reason,
                status: correctionStatusLabel(c.status),
            };
        });

        exportToExcel(
            data,
            [
                { key: "employeeId", label: "NIP" },
                { key: "name", label: "Nama Karyawan" },
                { key: "department", label: "Departemen" },
                { key: "targetDate", label: "Target Tanggal" },
                { key: "proposedClock", label: "Jam Usulan (WIB)" },
                { key: "createdAt", label: "Diajukan (WIB)" },
                { key: "reason", label: "Alasan" },
                { key: "status", label: "Status" },
            ],
            `Koreksi_Presensi${suffix}_${dateStamp}`,
            "Koreksi Presensi"
        );
        return;
    }

    const { exportToPdfTable } = await import("@/lib/export");
    const rows = corrections.map((c) => {
        const info = getEmpInfo(c.employeeId);
        return [
            c.employeeId,
            info.name,
            info.department,
            c.targetDate,
            `${formatWibTime(c.proposedClockIn)} - ${formatWibTime(c.proposedClockOut)}`,
            formatWibDateTime(c.createdAt),
            c.reason,
            correctionStatusLabel(c.status),
        ];
    });

    exportToPdfTable(
        rows,
        ["NIP", "Nama", "Departemen", "Target Tanggal", "Jam Usulan (WIB)", "Diajukan (WIB)", "Alasan", "Status"],
        "Daftar Pengajuan Koreksi Presensi",
        `Laporan_Koreksi_Presensi${suffix}_${dateStamp}`,
        `${onlySelected ? "Data Terpilih" : "Total"}: ${corrections.length} pengajuan koreksi`,
        {
            orientation: "l",
            columnStyles: {
                0: { cellWidth: 24 },
                3: { cellWidth: 24, halign: "center" },
                4: { cellWidth: 38, halign: "center" },
                7: { cellWidth: 22, halign: "center" },
            },
        }
    );
}
