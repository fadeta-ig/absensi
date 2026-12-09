import { collectHrManagerUserIds } from "@/lib/services/leaveNotify";
import { collectUserIdsForEmployees, sendAppointmentPush } from "@/lib/services/appointmentNotify";
import { stripGelar } from "@/lib/utils/formatters";

/**
 * Notifikasi WebPush setelah atasan membuat perintah lembur (Flow Default — langsung approved):
 * - Kirim ke setiap bawahan yang ditugaskan (mengarahkan ke `/employee/overtime`).
 * - Kirim ringkasan ke Admin HR (`hr.manage`) agar masuk alur "HR Mengetahui" (`/dashboard/overtime`).
 */
export async function notifyOvertimeAssignedByManager(params: {
    items: Array<{ id: string; employeeId: string; employeeName: string }>;
    managerName: string;
    dateLabel: string;
    hours: number;
}): Promise<void> {
    if (params.items.length === 0) return;

    const mgrName = stripGelar(params.managerName) || params.managerName;

    await Promise.allSettled(
        params.items.map(async (item) => {
            const empUserIds = await collectUserIdsForEmployees([item.employeeId]);
            await sendAppointmentPush(empUserIds, {
                title: "Perintah Lembur Baru",
                body: `${mgrName} menugaskan lembur ${params.hours} jam pada ${params.dateLabel}.`,
                tag: `overtime-assigned-${item.id}`,
                url: "/employee/overtime",
            });
        }),
    );

    const hrUserIds = await collectHrManagerUserIds();
    const firstName = stripGelar(params.items[0].employeeName) || params.items[0].employeeName;
    const targetSummary = params.items.length === 1
        ? firstName
        : `${firstName} dan ${params.items.length - 1} karyawan lainnya`;

    await sendAppointmentPush(hrUserIds, {
        title: "Info Perintah Lembur Atasan",
        body: `${mgrName} membuat perintah lembur untuk ${targetSummary} (${params.hours} jam, ${params.dateLabel}).`,
        tag: `overtime-hr-info-${params.items[0].id}`,
        url: "/dashboard/overtime",
    });
}

/**
 * Notifikasi WebPush setelah karyawan mengajukan lembur mandiri (dipanggil AFTER commit, best-effort):
 * - Bila punya atasan langsung (`assignedManagerId`), kirim ke atasan langsung (`/employee/monitoring/lembur`).
 * - Bila tanpa atasan (`assignedManagerId == null`), kirim langsung ke Admin HR (`/dashboard/overtime`).
 */
export async function notifyOvertimeSubmitted(params: {
    overtimeId: string;
    employeeName: string;
    dateLabel: string;
    hours: number;
    assignedManagerId: string | null;
}): Promise<void> {
    const requesterName = stripGelar(params.employeeName) || params.employeeName;

    if (params.assignedManagerId) {
        const managerUserIds = await collectUserIdsForEmployees([params.assignedManagerId]);
        await sendAppointmentPush(managerUserIds, {
            title: "Persetujuan Lembur Tim",
            body: `${requesterName} mengajukan lembur ${params.hours} jam pada ${params.dateLabel}.`,
            tag: `overtime-approval-${params.overtimeId}`,
            url: "/employee/monitoring/lembur",
        });
        return;
    }

    const hrUserIds = await collectHrManagerUserIds();
    await sendAppointmentPush(hrUserIds, {
        title: "Pengajuan Lembur Baru",
        body: `${requesterName} mengajukan lembur ${params.hours} jam pada ${params.dateLabel}.`,
        tag: `overtime-hr-new-${params.overtimeId}`,
        url: "/dashboard/overtime",
    });
}

/**
 * Notifikasi WebPush setelah pengajuan lembur diputuskan (disetujui atau ditolak):
 * - Selalu kirim hasil keputusan ke karyawan pengaju (`/employee/overtime`).
 * - Bila diputuskan oleh atasan langsung (`hadAssignedManager = true`), kirim info ke HR (`/dashboard/overtime`).
 */
export async function notifyOvertimeDecided(params: {
    overtimeId: string;
    employeeId: string;
    employeeName: string;
    dateLabel: string;
    hours: number;
    status: "approved" | "rejected";
    decidedByName: string;
    decisionNote?: string | null;
    hadAssignedManager: boolean;
}): Promise<void> {
    const requesterName = stripGelar(params.employeeName) || params.employeeName;
    const approverName = stripGelar(params.decidedByName) || params.decidedByName;
    const statusVerb = params.status === "approved" ? "disetujui" : "ditolak";
    const noteSuffix = params.status === "rejected" && params.decisionNote
        ? ` Catatan: ${params.decisionNote}`
        : "";

    const requesterUserIds = await collectUserIdsForEmployees([params.employeeId]);
    await sendAppointmentPush(requesterUserIds, {
        title: params.status === "approved" ? "Pengajuan Lembur Disetujui" : "Pengajuan Lembur Ditolak",
        body: `Pengajuan lembur ${params.hours} jam (${params.dateLabel}) ${statusVerb} oleh ${approverName}.${noteSuffix}`,
        tag: `overtime-decided-${params.overtimeId}-${params.status}`,
        url: "/employee/overtime",
    });

    if (params.hadAssignedManager) {
        const hrUserIds = await collectHrManagerUserIds();
        const hrVerb = params.status === "approved" ? "menyetujui" : "menolak";
        await sendAppointmentPush(hrUserIds, {
            title: params.status === "approved" ? "Info Lembur Disetujui Atasan" : "Info Lembur Ditolak Atasan",
            body: `${approverName} ${hrVerb} lembur ${requesterName} (${params.hours} jam, ${params.dateLabel}).`,
            tag: `overtime-hr-info-${params.overtimeId}-${params.status}`,
            url: "/dashboard/overtime",
        });
    }
}
