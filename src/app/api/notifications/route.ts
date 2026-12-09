import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth, unauthorizedResponse, forbiddenResponse, validateBody, serverErrorResponse } from "@/lib/middleware/apiGuard";
import { prisma } from "@/lib/prisma";
import { toUTCDateKey, toWIBDateString, wibDateTimeToDate, getWIBHoursMinutes } from "@/lib/timezone";
import { toDateString } from "@/lib/utils";
import { getReadKeys, markNotificationsRead } from "@/lib/services/notificationReadService";
import { PERMISSIONS } from "@/lib/permissions";
import { getLeaveTypeLabel } from "@/lib/constants/leaveLabels";

interface Notification {
    id: string;
    type: "leave" | "visit" | "overtime" | "absent" | "letter";
    title: string;
    message: string;
    href: string;
    time: string;
    isRead: boolean;
}

export async function GET(request: Request) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!session.permissions.includes(PERMISSIONS.HR_MANAGE)) return forbiddenResponse();

    try {
        const countOnly = new URL(request.url).searchParams.get("countOnly") === "1";
        const notifications: Notification[] = [];

        // 1) Pengajuan cuti tanpa atasan langsung (perlu persetujuan langsung HR WIG001)
        // 2) Cuti yang sudah diputuskan atasan tetapi belum ditandai "Diketahui HR"
        const [directHrPendingLeaves, managerDecidedInfoLeaves] = await Promise.all([
            prisma.leaveRequest.findMany({
                where: { status: "pending", assignedManagerId: null },
                orderBy: { createdAt: "desc" },
                take: 5,
                include: { employee: { select: { name: true } } },
            }),
            prisma.leaveRequest.findMany({
                where: {
                    assignedManagerId: { not: null },
                    status: { in: ["approved", "rejected"] },
                    hrAcknowledgedAt: null,
                },
                orderBy: { decidedAt: "desc" },
                take: 5,
                include: { employee: { select: { name: true } } },
            }),
        ]);

        for (const l of directHrPendingLeaves) {
            notifications.push({
                id: `leave-${l.id}`,
                type: "leave",
                title: "Pengajuan Cuti (Perlu Persetujuan HR)",
                message: `${l.employee.name} mengajukan ${getLeaveTypeLabel(l.type, "lower")}`,
                href: "/dashboard/leave",
                time: l.createdAt.toISOString(),
                isRead: false,
            });
        }

        for (const l of managerDecidedInfoLeaves) {
            const approver = l.decidedByNameSnapshot ?? "Atasan";
            const verb = l.status === "approved" ? "menyetujui" : "menolak";
            notifications.push({
                id: `leave-hr-info-${l.id}`,
                type: "leave",
                title: l.status === "approved" ? "Info Cuti Disetujui Atasan" : "Info Cuti Ditolak Atasan",
                message: `${approver} ${verb} ${getLeaveTypeLabel(l.type, "lower")} ${l.employee.name}`,
                href: "/dashboard/leave",
                time: (l.decidedAt ?? l.updatedAt ?? l.createdAt).toISOString(),
                isRead: false,
            });
        }

        // Pending visit reports — include employee in single query
        const pendingVisits = await prisma.visitReport.findMany({
            where: { status: "pending" },
            orderBy: { createdAt: "desc" },
            take: 5,
            include: { employee: { select: { name: true } } },
        });
        for (const v of pendingVisits) {
            notifications.push({
                id: `visit-${v.id}`,
                type: "visit",
                title: "Laporan Kunjungan",
                message: `${v.employee.name} → ${v.clientName}`,
                href: "/dashboard/visits",
                time: v.createdAt.toISOString(),
                isRead: false,
            });
        }

        // 1) Pengajuan lembur tanpa atasan langsung (perlu persetujuan langsung HR)
        // 2) Perintah lembur atau keputusan lembur atasan yang belum ditandai "Diketahui HR"
        const [directHrPendingOvertimes, managerInfoOvertimes] = await Promise.all([
            prisma.overtimeRequest.findMany({
                where: { status: "pending", assignedManagerId: null },
                orderBy: { createdAt: "desc" },
                take: 5,
                include: { employee: { select: { name: true } } },
            }),
            prisma.overtimeRequest.findMany({
                where: {
                    assignedManagerId: { not: null },
                    status: { in: ["approved", "rejected"] },
                    hrAcknowledgedAt: null,
                },
                orderBy: [{ decidedAt: "desc" }, { updatedAt: "desc" }],
                take: 5,
                include: { employee: { select: { name: true } } },
            }),
        ]);

        for (const o of directHrPendingOvertimes) {
            notifications.push({
                id: `overtime-${o.id}`,
                type: "overtime",
                title: "Pengajuan Lembur (Perlu Persetujuan HR)",
                message: `${o.employee.name} mengajukan lembur ${o.hours} jam (${toDateString(o.date)})`,
                href: "/dashboard/overtime",
                time: o.createdAt.toISOString(),
                isRead: false,
            });
        }

        for (const o of managerInfoOvertimes) {
            const actorLabel = o.decidedByNameSnapshot ?? o.createdByNameSnapshot ?? "Atasan";
            const effHours = o.approvedHours ?? o.hours;
            const isAssigned = o.source === "manager_assigned";
            const title = isAssigned
                ? "Info Perintah Lembur Atasan"
                : o.status === "approved"
                    ? "Info Lembur Disetujui Atasan"
                    : "Info Lembur Ditolak Atasan";
            const message = isAssigned
                ? `${actorLabel} menugaskan lembur ${effHours} jam ke ${o.employee.name} (${toDateString(o.date)})`
                : `${actorLabel} ${o.status === "approved" ? "menyetujui" : "menolak"} lembur ${o.employee.name} (${effHours} jam, ${toDateString(o.date)})`;
            notifications.push({
                id: `overtime-hr-info-${o.id}`,
                type: "overtime",
                title,
                message,
                href: "/dashboard/overtime",
                time: (o.decidedAt ?? o.updatedAt ?? o.createdAt).toISOString(),
                isRead: false,
            });
        }

        // Employees not yet present today (batas hari WIB eksplisit, kecualikan yang sudah mengajukan cuti/izin)
        const { hours: hour } = getWIBHoursMinutes();

        if (hour >= 9) {
            const todayWib = toWIBDateString();
            const todayStart = wibDateTimeToDate(todayWib, "00:00");
            const todayEnd = wibDateTimeToDate(todayWib, "23:59");
            const todayUtcKey = toUTCDateKey(todayWib);

            const [todayAttendance, activeTodayLeaves] = await Promise.all([
                prisma.attendanceRecord.findMany({
                    where: { date: { gte: todayStart, lt: todayEnd } },
                    select: { employeeId: true },
                }),
                prisma.leaveRequest.findMany({
                    where: {
                        status: { in: ["pending", "approved"] },
                        startDate: { lte: todayUtcKey },
                        endDate: { gte: todayUtcKey },
                    },
                    select: { employeeId: true },
                }),
            ]);

            const excusedIds = new Set<string>();
            for (const a of todayAttendance) excusedIds.add(a.employeeId);
            for (const l of activeTodayLeaves) excusedIds.add(l.employeeId);

            const absentEmployees = await prisma.employee.findMany({
                where: { isActive: true, employeeId: { notIn: Array.from(excusedIds) } },
                select: { employeeId: true, name: true },
                take: 5,
            });
            for (const emp of absentEmployees) {
                notifications.push({
                    id: `absent-${emp.employeeId}`,
                    type: "absent",
                    title: "Belum Hadir",
                    message: `${emp.name} belum melakukan presensi hari ini`,
                    href: "/dashboard/attendance",
                    time: new Date().toISOString(),
                    isRead: false,
                });
            }
        }

        // Pending letter requests — include employee in single query
        const pendingLetters = await prisma.letterRequest.findMany({
            where: { status: "PENDING" },
            orderBy: { createdAt: "desc" },
            take: 5,
            include: { employee: { select: { name: true } } },
        });
        for (const lr of pendingLetters) {
            notifications.push({
                id: `letter-${lr.id}`,
                type: "letter",
                title: "Permintaan Surat",
                message: `${lr.employee.name} mengajukan ${lr.type.replace(/_/g, " ")}`,
                href: "/dashboard/letter-requests",
                time: lr.createdAt.toISOString(),
                isRead: false,
            });
        }

        // Sort by time descending
        notifications.sort((a, b) => b.time.localeCompare(a.time));
        const result = notifications.slice(0, 15);

        const readKeys = await getReadKeys(session.userId, result.map((n) => n.id));
        const withRead = result.map((n) => ({ ...n, isRead: readKeys.has(n.id) }));
        const unread = withRead.filter((n) => !n.isRead).length;

        if (countOnly) {
            return NextResponse.json({ unread });
        }

        return NextResponse.json({
            notifications: withRead,
            total: result.length,
            unread,
        });
    } catch (err) {
        return serverErrorResponse("NotificationsGET", err);
    }
}

const markReadSchema = z.object({
    ids: z.array(z.string().trim().min(1).max(191)).max(200).optional(),
    all: z.boolean().optional(),
    allIds: z.array(z.string().trim().min(1).max(191)).max(200).optional(),
});

export async function PATCH(request: Request) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!session.permissions.includes(PERMISSIONS.HR_MANAGE)) return forbiddenResponse();

    try {
        const result = await validateBody(request, markReadSchema);
        if ("error" in result) return result.error;
        const ids = result.data.all ? (result.data.allIds ?? []) : (result.data.ids ?? []);
        const { marked } = await markNotificationsRead(session.userId, ids);
        return NextResponse.json({ success: true, marked });
    } catch (err) {
        return serverErrorResponse("NotificationsPATCH", err);
    }
}