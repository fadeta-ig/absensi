import { prisma } from "@/lib/prisma";
import { PERMISSIONS } from "@/lib/permissions";
import { collectUserIdsForEmployees, sendAppointmentPush } from "@/lib/services/appointmentNotify";
import { getLeaveTypeLabel } from "@/lib/constants/leaveLabels";
import { stripGelar } from "@/lib/utils/formatters";

/**
 * Mengambil seluruh userId akun aktif dengan permission `hr.manage` (mis. `WIG001`)
 * untuk menerima notifikasi WebPush terkait pengajuan cuti atau informasi keputusan atasan.
 */
export async function collectHrManagerUserIds(): Promise<string[]> {
    if (typeof prisma.userAccount?.findMany !== "function") {
        return [];
    }
    const users = await prisma.userAccount
        .findMany({
            where: {
                isActive: true,
                roles: {
                    some: {
                        role: {
                            permissions: {
                                some: { permission: { code: PERMISSIONS.HR_MANAGE } },
                            },
                        },
                    },
                },
            },
            select: { id: true },
        })
        .catch(() => [] as Array<{ id: string }>);

    return users.map((u) => u.id);
}

/**
 * Notifikasi WebPush setelah karyawan mengajukan cuti/izin (dipanggil AFTER commit, best-effort):
 * - Bila punya atasan langsung (`assignedManagerId`), kirim ke atasan langsung tersebut.
 * - Bila tanpa atasan (`assignedManagerId == null`), kirim langsung ke Admin HR (`WIG001`).
 */
export async function notifyLeaveSubmitted(params: {
    leaveId: string;
    employeeName: string;
    type: string;
    periodLabel: string;
    assignedManagerId: string | null;
    batchCount?: number;
}): Promise<void> {
    const typeLabel = getLeaveTypeLabel(params.type, "lower");
    const requesterName = stripGelar(params.employeeName) || params.employeeName;
    const countSuffix = params.batchCount && params.batchCount > 1
        ? ` (${params.batchCount} hari)`
        : "";

    if (params.assignedManagerId) {
        const managerUserIds = await collectUserIdsForEmployees([params.assignedManagerId]);
        await sendAppointmentPush(managerUserIds, {
            title: "Persetujuan Cuti Tim",
            body: `${requesterName} mengajukan ${typeLabel} pada ${params.periodLabel}${countSuffix}.`,
            tag: `leave-approval-${params.leaveId}`,
            url: "/employee/monitoring/cuti",
        });
        return;
    }

    const hrUserIds = await collectHrManagerUserIds();
    await sendAppointmentPush(hrUserIds, {
        title: "Pengajuan Cuti Baru",
        body: `${requesterName} mengajukan ${typeLabel} pada ${params.periodLabel}${countSuffix}.`,
        tag: `leave-hr-new-${params.leaveId}`,
        url: "/dashboard/leave",
    });
}

/**
 * Notifikasi WebPush setelah cuti diputuskan (disetujui atau ditolak):
 * - Selalu kirim hasil keputusan ke karyawan pengaju.
 * - Bila diputuskan oleh atasan langsung (`hadAssignedManager = true`), kirim info ke HR (mengetahui).
 */
export async function notifyLeaveDecided(params: {
    leaveId: string;
    employeeId: string;
    employeeName: string;
    type: string;
    periodLabel: string;
    status: "approved" | "rejected";
    decidedByName: string;
    decisionNote?: string | null;
    hadAssignedManager: boolean;
}): Promise<void> {
    const typeLabel = getLeaveTypeLabel(params.type, "lower");
    const requesterName = stripGelar(params.employeeName) || params.employeeName;
    const approverName = stripGelar(params.decidedByName) || params.decidedByName;
    const statusVerb = params.status === "approved" ? "disetujui" : "ditolak";
    const noteSuffix = params.status === "rejected" && params.decisionNote
        ? ` Catatan: ${params.decisionNote}`
        : "";

    const requesterUserIds = await collectUserIdsForEmployees([params.employeeId]);
    await sendAppointmentPush(requesterUserIds, {
        title: params.status === "approved" ? "Pengajuan Cuti Disetujui" : "Pengajuan Cuti Ditolak",
        body: `Pengajuan ${typeLabel} (${params.periodLabel}) ${statusVerb} oleh ${approverName}.${noteSuffix}`,
        tag: `leave-decided-${params.leaveId}-${params.status}`,
        url: "/employee/leave",
    });

    if (params.hadAssignedManager) {
        const hrUserIds = await collectHrManagerUserIds();
        const hrVerb = params.status === "approved" ? "menyetujui" : "menolak";
        await sendAppointmentPush(hrUserIds, {
            title: params.status === "approved" ? "Info Cuti Disetujui Atasan" : "Info Cuti Ditolak Atasan",
            body: `${approverName} ${hrVerb} ${typeLabel} ${requesterName} (${params.periodLabel}).`,
            tag: `leave-hr-info-${params.leaveId}-${params.status}`,
            url: "/dashboard/leave",
        });
    }
}
