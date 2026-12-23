import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth, unauthorizedResponse, forbiddenResponse, validateBody, serverErrorResponse } from "@/lib/middleware/apiGuard";
import { prisma } from "@/lib/prisma";
import { getLeaveTypeLabel } from "@/lib/constants/leaveLabels";
import { getLetterTypeLabel } from "@/lib/constants/letterLabels";
import { toWIBDateString, wibDateTimeToDate } from "@/lib/timezone";
import { stripGelar } from "@/lib/utils/formatters";
import { getReadKeys, markNotificationsRead } from "@/lib/services/notificationReadService";
import { isNewsVisibleToEmployee } from "@/lib/services/newsService";
import { getTicketStatusLabelDomain } from "@/lib/services/assets/labels";
import { CAPA_INTERNAL_ENABLED } from "@/lib/constants/capaFeature";
import { getCapaQaOfficerIds, getCapaQualityHeadIds } from "@/lib/services/capa/settings";

// ─── Types ────────────────────────────────────────────────────────────────────

interface EmployeeNotification {
    id: string;
    type: "leave" | "overtime" | "correction" | "news" | "letter" | "appointment" | "task" | "asset_ticket" | "capa";
    title: string;
    message: string;
    href: string;
    time: string;
    isRead: boolean;
}

// ─── GET: Notifikasi personal karyawan ───────────────────────────────────────

export async function GET(request: Request) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!session.employeeId) return forbiddenResponse();

    try {
        const { employeeId } = session;
        const url = new URL(request.url);
        const countOnly = url.searchParams.get("countOnly") === "1";
        const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
        const notifications: EmployeeNotification[] = [];
        const sevenDaysAgo = new Date();
        sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);

        // Fetch semua data secara paralel
        const [leaves, managerPendingLeaves, overtimes, managerPendingOvertimes, corrections, appointmentInvites, appointmentOwnCancelled, appointmentFollowedCancelled, appointmentDeclined] = await Promise.all([
            // Pengajuan cuti milik sendiri yang baru diperbarui statusnya (bukan pending)
            prisma.leaveRequest.findMany({
                where: {
                    employeeId,
                    status: { in: ["approved", "rejected"] },
                    OR: [{ updatedAt: { gte: thirtyDaysAgo } }, { updatedAt: null }],
                },
                orderBy: { updatedAt: "desc" },
                take: 5,
                select: {
                    id: true,
                    status: true,
                    type: true,
                    createdAt: true,
                    updatedAt: true,
                    decidedAt: true,
                    decidedByNameSnapshot: true,
                    startDate: true,
                },
            }),
            // Pengajuan cuti bawahan langsung yang menunggu persetujuan atasan ini
            prisma.leaveRequest.findMany({
                where: {
                    assignedManagerId: employeeId,
                    employeeId: { not: employeeId },
                    status: "pending",
                },
                orderBy: { createdAt: "desc" },
                take: 5,
                select: {
                    id: true,
                    type: true,
                    startDate: true,
                    createdAt: true,
                    employee: { select: { id: true, name: true } },
                },
            }),
            // Perintah lembur atau keputusan pengajuan lembur milik sendiri (30 hari terakhir)
            prisma.overtimeRequest.findMany({
                where: {
                    employeeId,
                    status: { in: ["approved", "rejected"] },
                    OR: [
                        { decidedAt: { gte: thirtyDaysAgo } },
                        { updatedAt: { gte: thirtyDaysAgo } },
                        { updatedAt: null },
                    ],
                },
                orderBy: [{ decidedAt: "desc" }, { updatedAt: "desc" }],
                take: 5,
                select: {
                    id: true,
                    source: true,
                    status: true,
                    hours: true,
                    approvedHours: true,
                    createdAt: true,
                    updatedAt: true,
                    decidedAt: true,
                    decidedByNameSnapshot: true,
                    createdByNameSnapshot: true,
                    date: true,
                },
            }),
            // Pengajuan lembur bawahan langsung yang menunggu persetujuan atasan ini
            prisma.overtimeRequest.findMany({
                where: {
                    assignedManagerId: employeeId,
                    employeeId: { not: employeeId },
                    status: "pending",
                },
                orderBy: { createdAt: "desc" },
                take: 5,
                select: {
                    id: true,
                    hours: true,
                    date: true,
                    createdAt: true,
                    employee: { select: { id: true, name: true } },
                },
            }),
            // Koreksi presensi yang sudah diresolved
            prisma.attendanceCorrection.findMany({
                where: {
                    employeeId,
                    status: { in: ["APPROVED", "REJECTED"] },
                    updatedAt: { gte: thirtyDaysAgo },
                },
                orderBy: { updatedAt: "desc" },
                take: 5,
                select: { id: true, status: true, targetDate: true, updatedAt: true },
            }),
            // Undangan appointment yang belum dijawab (tanpa pandang waktu mulai)
            prisma.meetingAppointment.findMany({
                where: {
                    status: "SCHEDULED",
                    participants: { some: { employeeId, inviteStatus: "PENDING" } },
                },
                orderBy: { startAt: "asc" },
                take: 5,
                select: { id: true, title: true, startAt: true, createdAt: true, room: { select: { name: true } } },
            }),
            // Rapat milik sendiri yang dibatalkan (7 hari terakhir)
            prisma.meetingAppointment.findMany({
                where: {
                    requesterEmployeeId: employeeId,
                    status: "CANCELLED",
                    updatedAt: { gte: sevenDaysAgo },
                },
                orderBy: { updatedAt: "desc" },
                take: 5,
                select: { id: true, title: true, status: true, startAt: true, updatedAt: true, room: { select: { name: true } } },
            }),
            // Rapat yang diikuti (bukan pembuat) — dibatalkan 7 hari terakhir
            prisma.meetingAppointment.findMany({
                where: {
                    status: "CANCELLED",
                    updatedAt: { gte: sevenDaysAgo },
                    participants: { some: { employeeId } },
                    NOT: { requesterEmployeeId: employeeId },
                },
                orderBy: { updatedAt: "desc" },
                take: 5,
                select: { id: true, title: true, status: true, startAt: true, updatedAt: true, room: { select: { name: true } } },
            }),
            // Penolakan peserta atas appointment milik sendiri (7 hari terakhir)
            prisma.meetingAppointment.findMany({
                where: {
                    requesterEmployeeId: employeeId,
                    status: "SCHEDULED",
                    participants: { some: { inviteStatus: "DECLINED", inviteRespondedAt: { gte: sevenDaysAgo } } },
                },
                orderBy: { updatedAt: "desc" },
                take: 5,
                select: {
                    id: true,
                    title: true,
                    startAt: true,
                    updatedAt: true,
                    participants: {
                        where: { inviteStatus: "DECLINED", inviteRespondedAt: { gte: sevenDaysAgo } },
                        select: { employeeId: true, guestName: true, inviteNote: true, employee: { select: { name: true } } },
                        take: 3,
                    },
                },
            }),
        ]);

        // Berita terbaru (3 hari terakhir) — difilter agar berita khusus/private hanya muncul untuk penerima yang dituju
        const threeDaysAgo = new Date();
        threeDaysAgo.setDate(threeDaysAgo.getDate() - 3);
        const recentNewsCandidates = await prisma.newsItem.findMany({
            where: { createdAt: { gte: threeDaysAgo } },
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            take: 15,
            select: { id: true, title: true, category: true, createdAt: true, audience: true, targetEmployeeIds: true },
        });
        const recentNews = recentNewsCandidates
            .filter((n) => isNewsVisibleToEmployee(n, session.employeeId))
            .slice(0, 3);

        // ── Build notification items ──────────────────────────────────────────

        for (const leave of leaves) {
            const typeLabel = getLeaveTypeLabel(leave.type, "lower");
            const decidedAt = leave.decidedAt ?? leave.updatedAt ?? leave.createdAt;
            const approverLabel = leave.decidedByNameSnapshot ? stripGelar(leave.decidedByNameSnapshot) : "HR";
            const dateStr = new Date(leave.startDate).toLocaleDateString("id-ID", { timeZone: "Asia/Jakarta", day: "numeric", month: "short" });
            notifications.push({
                id:      `leave-${leave.id}`,
                type:    "leave",
                title:   leave.status === "approved" ? "Pengajuan Cuti Disetujui" : "Pengajuan Cuti Ditolak",
                message: `Pengajuan ${typeLabel} mulai ${dateStr} ${leave.status === "approved" ? `disetujui oleh ${approverLabel}` : `ditolak oleh ${approverLabel}`}`,
                href:    "/employee/leave",
                time:    decidedAt.toISOString(),
                isRead:  false,
            });
        }

        for (const pendingSub of managerPendingLeaves) {
            const typeLabel = getLeaveTypeLabel(pendingSub.type, "lower");
            const dateStr = new Date(pendingSub.startDate).toLocaleDateString("id-ID", { timeZone: "Asia/Jakarta", day: "numeric", month: "short" });
            notifications.push({
                id:      `leave-approval-${pendingSub.id}`,
                type:    "leave",
                title:   "Persetujuan Cuti Tim",
                message: `${stripGelar(pendingSub.employee.name)} mengajukan ${typeLabel} mulai ${dateStr}`,
                href:    pendingSub.employee?.id
                    ? `/employee/monitoring/${pendingSub.employee.id}?tab=leaves`
                    : "/employee/monitoring/cuti",
                time:    pendingSub.createdAt.toISOString(),
                isRead:  false,
            });
        }

        for (const overtime of overtimes) {
            const eventTime = overtime.decidedAt ?? overtime.updatedAt ?? overtime.createdAt;
            const dateStr = new Date(overtime.date).toLocaleDateString("id-ID", { timeZone: "Asia/Jakarta", day: "numeric", month: "short" });
            const effHours = overtime.approvedHours ?? overtime.hours;
            const actorRaw = overtime.decidedByNameSnapshot ?? overtime.createdByNameSnapshot;
            const actorLabel = actorRaw ? stripGelar(actorRaw) : "HR";

            if (overtime.source === "manager_assigned") {
                notifications.push({
                    id: `overtime-assigned-${overtime.id}`,
                    type: "overtime",
                    title: "Perintah Lembur Baru",
                    message: `${actorLabel} menugaskan lembur ${effHours} jam pada ${dateStr}`,
                    href: "/employee/overtime",
                    time: eventTime.toISOString(),
                    isRead: false,
                });
            } else {
                notifications.push({
                    id: `overtime-${overtime.id}`,
                    type: "overtime",
                    title: overtime.status === "approved" ? "Lembur Disetujui" : "Lembur Ditolak",
                    message: `Pengajuan lembur ${effHours} jam pada ${dateStr} ${overtime.status === "approved" ? `disetujui oleh ${actorLabel}` : `ditolak oleh ${actorLabel}`}`,
                    href: "/employee/overtime",
                    time: eventTime.toISOString(),
                    isRead: false,
                });
            }
        }

        for (const pendingOt of managerPendingOvertimes) {
            const dateStr = new Date(pendingOt.date).toLocaleDateString("id-ID", { timeZone: "Asia/Jakarta", day: "numeric", month: "short" });
            notifications.push({
                id: `overtime-approval-${pendingOt.id}`,
                type: "overtime",
                title: "Persetujuan Lembur Tim",
                message: `${stripGelar(pendingOt.employee.name)} mengajukan lembur ${pendingOt.hours} jam pada ${dateStr}`,
                href: "/employee/monitoring/lembur",
                time: pendingOt.createdAt.toISOString(),
                isRead: false,
            });
        }

        for (const corr of corrections) {
            notifications.push({
                id:      `correction-${corr.id}`,
                type:    "correction",
                title:   corr.status === "APPROVED" ? "Koreksi Presensi Disetujui" : "Koreksi Presensi Ditolak",
                message: `Koreksi tanggal ${new Date(corr.targetDate).toLocaleDateString("id-ID", { timeZone: "Asia/Jakarta", day: "numeric", month: "short" })} ${corr.status === "APPROVED" ? "telah disetujui" : "ditolak oleh HR"}`,
                href:    "/employee/attendance/correction",
                time:    corr.updatedAt.toISOString(),
                isRead:  false,
            });
        }

        for (const news of recentNews) {
            notifications.push({
                id:      `news-${news.id}`,
                type:    "news",
                title:   news.audience === "SELECTED" ? "Berita Khusus Anda" : "Berita Baru",
                message: news.title,
                href:    `/employee/news?id=${encodeURIComponent(news.id)}`,
                time:    news.createdAt.toISOString(),
                isRead:  false,
            });
        }

        // Surat keterangan yang sudah diproses (bukan PENDING)
        const recentLetters = await prisma.letterRequest.findMany({
            where: {
                employeeId,
                status: { in: ["PROCESSING", "READY", "REJECTED"] },
                updatedAt: { gte: thirtyDaysAgo },
            },
            orderBy: { updatedAt: "desc" },
            take: 3,
            select: { id: true, type: true, status: true, updatedAt: true },
        });
        for (const letter of recentLetters) {
            const typeLabel = getLetterTypeLabel(letter.type);
            const statusLabel = letter.status === "READY" ? "siap diambil" : letter.status === "REJECTED" ? "ditolak oleh HR" : "sedang diproses HR";
            notifications.push({
                id:      `letter-${letter.id}`,
                type:    "letter",
                title:   "Surat Keterangan",
                message: `Permohonan ${typeLabel} ${statusLabel}`,
                href:    "/employee/documents",
                time:    letter.updatedAt.toISOString(),
                isRead:  false,
            });
        }

        for (const invite of appointmentInvites) {
            notifications.push({
                id:      `appointment-invite-${invite.id}`,
                type:    "appointment",
                title:   "Undangan Meeting",
                message: `${invite.title} — ${invite.room?.name ?? "Meeting Daring"}, ${new Date(invite.startAt).toLocaleDateString("id-ID", { timeZone: "Asia/Jakarta", day: "numeric", month: "short" })}`,
                href:    `/employee/appointments/detail/${invite.id}`,
                time:    invite.createdAt.toISOString(),
                isRead:  false,
            });
        }

        // Meeting yang berlangsung hari ini (jadwal WIB hari ini, saya terlibat).
        // Undangan PENDING hari ini sudah tampil sebagai invite di atas — jangan gandakan.
        const invitedIds = new Set(appointmentInvites.map((i) => i.id));
        const todayWib = toWIBDateString(new Date());
        const todaysMeetings = await prisma.meetingAppointment.findMany({
            where: {
                status: "SCHEDULED",
                startAt: { gte: wibDateTimeToDate(todayWib, "00:00"), lte: wibDateTimeToDate(todayWib, "23:59") },
                OR: [
                    { requesterEmployeeId: employeeId },
                    { participants: { some: { employeeId } } },
                ],
            },
            orderBy: { startAt: "asc" },
            take: 3,
            select: {
                id: true,
                title: true,
                startAt: true,
                requester: { select: { name: true } },
                room: { select: { name: true } },
            },
        });
        for (const appt of todaysMeetings) {
            if (invitedIds.has(appt.id)) continue;
            const time = new Date(appt.startAt).toLocaleTimeString("id-ID", { timeZone: "Asia/Jakarta", hour: "2-digit", minute: "2-digit" }).replace(":", ".");
            const organizer = appt.requester?.name ? stripGelar(appt.requester.name) : "Penyelenggara";
            notifications.push({
                id:      `appointment-today-${appt.id}`,
                type:    "appointment",
                title:   "Meeting Hari Ini",
                message: `${time} — ${appt.title} oleh ${organizer}${appt.room ? ` @ ${appt.room.name}` : ""}`,
                href:    `/employee/appointments/detail/${appt.id}`,
                time:    new Date(appt.startAt).toISOString(),
                isRead:  false,
            });
        }

        for (const appt of appointmentFollowedCancelled) {
            notifications.push({
                id:      `appointment-follow-${appt.id}`,
                type:    "appointment",
                title:   "Meeting Dibatalkan",
                message: `${appt.title} — ${appt.room?.name ?? "Meeting Daring"}, ${new Date(appt.startAt).toLocaleDateString("id-ID", { timeZone: "Asia/Jakarta", day: "numeric", month: "short" })}`,
                href:    `/employee/appointments/detail/${appt.id}`,
                time:    appt.updatedAt.toISOString(),
                isRead:  false,
            });
        }

        for (const appt of appointmentDeclined) {
            const names = appt.participants.map((p) => p.employee?.name ?? p.employeeId ?? p.guestName ?? "Peserta").join(", ");
            const firstNote = appt.participants.find((p) => p.inviteNote)?.inviteNote;
            notifications.push({
                id:      `appointment-declined-${appt.id}`,
                type:    "appointment",
                title:   "Peserta Menolak Undangan Meeting",
                message: `${names} menolak "${appt.title}"${firstNote ? ` — ${firstNote}` : ""}`,
                href:    `/employee/appointments/detail/${appt.id}`,
                time:    appt.updatedAt.toISOString(),
                isRead:  false,
            });
        }

        for (const appt of appointmentOwnCancelled) {
            notifications.push({
                id:      `appointment-${appt.id}`,
                type:    "appointment",
                title:   "Meeting Anda Dibatalkan",
                message: `${appt.title} — ${appt.room?.name ?? "Meeting Daring"}, ${new Date(appt.startAt).toLocaleDateString("id-ID", { timeZone: "Asia/Jakarta", day: "numeric", month: "short" })}`,
                href:    `/employee/appointments/detail/${appt.id}`,
                time:    appt.updatedAt.toISOString(),
                isRead:  false,
            });
        }

        // Task meeting: milik sendiri yang mendekati deadline (3 hari) atau overdue.
        // Query ringan khusus bell (bukan DTO penuh) + batas 10 baris.
        const threeDaysAhead = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
        const dueSoonRows = await prisma.meetingTaskAssignee.findMany({
            where: {
                employeeId,
                status: { in: ["OPEN", "BELUM_DIKERJAKAN", "ON_PROGRESS", "MENUNGGU_PERSETUJUAN"] },
                task: {
                    isCancelled: false,
                    deadlineHistory: { some: { deadlineDate: { lte: threeDaysAhead } } },
                },
            },
            orderBy: { createdAt: "desc" },
            take: 10,
            select: {
                status: true,
                task: {
                    select: {
                        id: true,
                        title: true,
                        deadlineHistory: { orderBy: { sequence: "desc" }, take: 1, select: { deadlineDate: true } },
                    },
                },
            },
        });
        let taskNotifCount = 0;
        for (const row of dueSoonRows) {
            if (taskNotifCount >= 3) break;
            const due = row.task.deadlineHistory[0]?.deadlineDate;
            if (!due) continue;
            const dueTime = new Date(due).getTime();
            const isOverdue = Date.now() > dueTime;
            if (dueTime > threeDaysAhead.getTime() && !isOverdue) continue;
            const dueLabel = new Date(due).toLocaleDateString("id-ID", { timeZone: "Asia/Jakarta", day: "numeric", month: "short" });
            notifications.push({
                id:      `meeting-task-${row.task.id}`,
                type:    "task",
                title:   isOverdue ? "Task Overdue" : "Task Mendekati Deadline",
                message: `${row.task.title} — deadline ${dueLabel}`,
                href:    `/employee/my-tasks/${row.task.id}`,
                time:    new Date(due).toISOString(),
                isRead:  false,
            });
            taskNotifCount++;
        }

        // Submission task yang menunggu verifikasi saya (pemberi)
        const pendingVerify = await prisma.meetingTaskSubmission.findMany({
            where: { verdict: "PENDING", task: { assignerEmployeeId: employeeId, isCancelled: false } },
            orderBy: { createdAt: "desc" },
            take: 3,
            select: {
                id: true,
                createdAt: true,
                employee: { select: { name: true } },
                task: { select: { id: true, title: true } },
            },
        });
        for (const sub of pendingVerify) {
            notifications.push({
                id:      `meeting-task-verify-${sub.id}`,
                type:    "task",
                title:   "Hasil Task Perlu Verifikasi",
                message: `${sub.employee?.name ?? "Penerima"} mengumpulkan "${sub.task.title}"`,
                href:    `/employee/my-tasks/${sub.task.id}`,
                time:    sub.createdAt.toISOString(),
                isRead:  false,
            });
        }

        // Task baru dari meeting yang baru selesai (7 hari, deadline masih jauh agar tak dobel dengan blok dueSoon)
        const freshTasks = await prisma.meetingTaskAssignee.findMany({
            where: {
                employeeId,
                status: { in: ["OPEN", "BELUM_DIKERJAKAN", "ON_PROGRESS"] },
                task: {
                    isCancelled: false,
                    appointment: { status: "COMPLETED", updatedAt: { gte: sevenDaysAgo } },
                },
            },
            orderBy: { createdAt: "desc" },
            take: 5,
            select: {
                task: {
                    select: {
                        id: true,
                        title: true,
                        createdAt: true,
                        deadlineHistory: { orderBy: { sequence: "desc" }, take: 1, select: { deadlineDate: true } },
                    },
                },
            },
        });
        for (const row of freshTasks.slice(0, 3)) {
            const due = row.task.deadlineHistory[0]?.deadlineDate;
            if (!due) continue;
            if (new Date(due).getTime() <= threeDaysAhead.getTime()) continue;
            notifications.push({
                id:      `meeting-task-new-${row.task.id}`,
                type:    "task",
                title:   "Task Baru dari Meeting Selesai",
                message: `${row.task.title} — deadline ${new Date(due).toLocaleDateString("id-ID", { timeZone: "Asia/Jakarta", day: "numeric", month: "short" })}`,
                href:    `/employee/my-tasks/${row.task.id}`,
                time:    row.task.createdAt.toISOString(),
                isRead:  false,
            });
        }

        // Delegasi tiket aset GA aktif untuk karyawan penerima (menghindari duplikat dengan dueSoon)
        const dueSoonTaskIds = new Set(dueSoonRows.map((r) => r.task.id));
        const [delegatedAssetTasks, updatedOwnTickets] = await Promise.all([
            prisma.meetingTaskAssignee.findMany({
                where: {
                    employeeId,
                    status: { in: ["OPEN", "BELUM_DIKERJAKAN"] },
                    task: {
                        sourceType: "ASSET_TICKET",
                        isCancelled: false,
                    },
                },
                orderBy: { createdAt: "desc" },
                take: 5,
                select: {
                    task: {
                        select: {
                            id: true,
                            sourceId: true,
                            title: true,
                            createdAt: true,
                            deadlineHistory: { orderBy: { sequence: "desc" }, take: 1, select: { deadlineDate: true } },
                        },
                    },
                },
            }),
            prisma.assetTicket.findMany({
                where: {
                    employeeId,
                    status: { in: ["IN_PROGRESS", "APPROVED", "REJECTED", "RESOLVED"] },
                    updatedAt: { gte: thirtyDaysAgo },
                },
                orderBy: { updatedAt: "desc" },
                take: 5,
                select: {
                    id: true,
                    ticketCode: true,
                    title: true,
                    status: true,
                    updatedAt: true,
                },
            }),
        ]);

        for (const row of delegatedAssetTasks) {
            if (dueSoonTaskIds.has(row.task.id)) continue;
            const due = row.task.deadlineHistory[0]?.deadlineDate;
            const dueText = due
                ? ` — tenggat ${new Date(due).toLocaleDateString("id-ID", { timeZone: "Asia/Jakarta", day: "numeric", month: "short" })}`
                : "";
            notifications.push({
                id: `asset-task-delegated-${row.task.id}`,
                type: "asset_ticket",
                title: "Delegasi Tiket Aset GA",
                message: `${row.task.title}${dueText}`,
                href: row.task.sourceId
                    ? `/employee/asset-tasks?ticketId=${encodeURIComponent(row.task.sourceId)}`
                    : `/employee/my-tasks/${row.task.id}`,
                time: row.task.createdAt.toISOString(),
                isRead: false,
            });
        }

        for (const ticket of updatedOwnTickets) {
            const statusLabel = getTicketStatusLabelDomain(ticket.status);
            notifications.push({
                id: `asset-ticket-status-${ticket.id}-${ticket.status}`,
                type: "asset_ticket",
                title: `Tiket Aset ${statusLabel}`,
                message: `${ticket.ticketCode}: ${ticket.title}`,
                href: "/employee/assets",
                time: ticket.updatedAt.toISOString(),
                isRead: false,
            });
        }

        // Notifikasi CAPA Internal yang membutuhkan aksi / pantauan karyawan terkait
        // (Dinonaktifkan selama CAPA_INTERNAL_ENABLED === false — lihat docs/specs/CAPA_INTERNAL_STATUS.md)
        if (CAPA_INTERNAL_ENABLED) try {
            const [qaOfficerIds, qualityHeadIds] = await Promise.all([
                getCapaQaOfficerIds().catch(() => [] as string[]),
                getCapaQualityHeadIds().catch(() => [] as string[]),
            ]);
            const isQaOfficer = qaOfficerIds.includes(employeeId);
            const isQualityHead = qualityHeadIds.includes(employeeId);

            const capaActionWhere: Array<Record<string, unknown>> = [
                { status: "RETURNED_TO_MAKER", makerEmployeeId: employeeId },
                { status: { in: ["AWAITING_MATRIX", "MATRIX_REVISION"] }, auditeeEmployeeId: employeeId },
                { status: "MATRIX_UNDER_REVIEW", auditorEmployeeId: employeeId },
                {
                    status: { in: ["AWAITING_MATRIX", "MATRIX_UNDER_REVIEW", "MATRIX_REVISION", "IN_PROGRESS"] },
                    dueDateWib: { lt: todayWib },
                    OR: [{ auditorEmployeeId: employeeId }, { auditeeEmployeeId: employeeId }],
                },
            ];
            if (isQaOfficer) {
                capaActionWhere.push({ status: "PENDING_QA_RELEASE" });
                capaActionWhere.push({
                    status: { in: ["AWAITING_MATRIX", "MATRIX_UNDER_REVIEW", "MATRIX_REVISION", "IN_PROGRESS"] },
                    dueDateWib: { lt: todayWib },
                });
            }
            if (isQualityHead) {
                capaActionWhere.push({ status: "AWAITING_QA_FINAL" });
            }

            const capaRows = await prisma.capaDocument.findMany({
                where: { kind: "INTERNAL", OR: capaActionWhere },
                orderBy: { updatedAt: "desc" },
                take: 10,
                select: {
                    id: true,
                    capaCode: true,
                    purpose: true,
                    status: true,
                    dueDateWib: true,
                    updatedAt: true,
                },
            });

            for (const c of capaRows) {
                const label = c.capaCode ? `${c.capaCode} — ${c.purpose}` : c.purpose;
                const isOverdue = Boolean(c.dueDateWib && todayWib > c.dueDateWib && !["PENDING_QA_RELEASE", "RETURNED_TO_MAKER", "AWAITING_QA_FINAL"].includes(c.status));
                let title = "CAPA Internal";
                if (isOverdue) {
                    title = "CAPA Melewati Batas Waktu";
                } else if (c.status === "PENDING_QA_RELEASE") {
                    title = "Pengajuan CAPA Menunggu QA";
                } else if (c.status === "RETURNED_TO_MAKER") {
                    title = "Pengajuan CAPA Perlu Diperbaiki";
                } else if (c.status === "AWAITING_MATRIX") {
                    title = "Lengkapi Matriks CAPA";
                } else if (c.status === "MATRIX_REVISION") {
                    title = "Revisi Matriks CAPA";
                } else if (c.status === "MATRIX_UNDER_REVIEW") {
                    title = "Tinjau Matriks CAPA";
                } else if (c.status === "AWAITING_QA_FINAL") {
                    title = "Pengesahan Akhir CAPA";
                }
                let dueLabel = c.dueDateWib ?? "";
                if (c.dueDateWib && /^\d{4}-\d{2}-\d{2}$/.test(c.dueDateWib)) {
                    const [y, m, d] = c.dueDateWib.split("-").map(Number);
                    dueLabel = new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("id-ID", {
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                        timeZone: "UTC",
                    });
                }
                notifications.push({
                    id: `capa-${c.id}-${c.status}${isOverdue ? "-overdue" : ""}`,
                    type: "capa",
                    title,
                    message: dueLabel ? `${label} (batas ${dueLabel})` : label,
                    href: `/employee/capa/${c.id}`,
                    time: c.updatedAt.toISOString(),
                    isRead: false,
                });
            }
        } catch {
            // Abaikan error CAPA agar notifikasi inti tetap tampil
        }

        // Sort by time descending
        notifications.sort((a, b) => b.time.localeCompare(a.time));
        const result = notifications.slice(0, 20);

        const readKeys = await getReadKeys(session.userId, result.map((n) => n.id));
        const withRead = result.map((n) => ({ ...n, isRead: readKeys.has(n.id) }));
        const unread = withRead.filter((n) => !n.isRead).length;

        if (countOnly) {
            return NextResponse.json({ unread });
        }

        return NextResponse.json({
            notifications: withRead,
            total:  result.length,
            unread,
        });
    } catch (err) {
        return serverErrorResponse("EmployeeNotificationsGET", err);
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
    if (!session.employeeId) return forbiddenResponse();

    try {
        const result = await validateBody(request, markReadSchema);
        if ("error" in result) return result.error;
        const ids = result.data.all ? (result.data.allIds ?? []) : (result.data.ids ?? []);
        const { marked } = await markNotificationsRead(session.userId, ids);
        return NextResponse.json({ success: true, marked });
    } catch (err) {
        return serverErrorResponse("EmployeeNotificationsPATCH", err);
    }
}