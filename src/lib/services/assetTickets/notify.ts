import { prisma } from "@/lib/prisma";
import { PERMISSIONS } from "@/lib/permissions";
import { collectUserIdsForEmployees, sendAppointmentPush } from "@/lib/services/appointmentNotify";
import { getTicketStatusLabelDomain } from "@/lib/services/assets/labels";

/**
 * Mengambil seluruh userId akun operator GA murni (punya `ga.manage`, tanpa `hr.manage`),
 * mis. akun `WIG002`, untuk menerima WebPush tiket aset.
 */
export async function collectGaOperatorUserIds(): Promise<string[]> {
    const users = await prisma.userAccount
        .findMany({
            where: {
                isActive: true,
                roles: {
                    some: {
                        role: {
                            permissions: {
                                some: { permission: { code: PERMISSIONS.GA_MANAGE } },
                            },
                        },
                    },
                },
                NOT: {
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
            },
            select: { id: true },
        })
        .catch(() => [] as Array<{ id: string }>);

    return users.map((u) => u.id);
}

export async function notifyGaNewTicket(ticket: {
    id: string;
    ticketCode: string;
    title: string;
    requesterName: string;
}): Promise<void> {
    const gaUserIds = await collectGaOperatorUserIds();
    await sendAppointmentPush(gaUserIds, {
        title: `Tiket Aset Baru: ${ticket.ticketCode}`,
        body: `${ticket.requesterName} mengajukan "${ticket.title}"`,
        tag: `asset-ticket-new-${ticket.id}`,
        url: "/ga/tickets",
    });
}

export async function notifyEmployeeDelegated(params: {
    assigneeEmployeeId: string;
    ticketId: string;
    ticketCode: string;
    title: string;
    taskId: string;
    dueDateLabel: string;
}): Promise<void> {
    const userIds = await collectUserIdsForEmployees([params.assigneeEmployeeId]);
    await sendAppointmentPush(userIds, {
        title: `Delegasi Tiket Aset: ${params.ticketCode}`,
        body: `Admin GA menugaskan "${params.title}" (tenggat ${params.dueDateLabel}).`,
        tag: `asset-ticket-delegate-${params.taskId}`,
        url: `/employee/asset-tasks?ticketId=${encodeURIComponent(params.ticketId)}`,
    });
}

export async function notifyEmployeeDelegationCancelled(params: {
    assigneeEmployeeId: string;
    ticketCode: string;
    title: string;
    reason: string;
}): Promise<void> {
    const userIds = await collectUserIdsForEmployees([params.assigneeEmployeeId]);
    await sendAppointmentPush(userIds, {
        title: `Delegasi Tiket Dibatalkan: ${params.ticketCode}`,
        body: `"${params.title}" — ${params.reason}`,
        tag: `asset-ticket-cancel-${params.ticketCode}`,
        url: "/employee/my-tasks",
    });
}

export async function notifyEmployeeDeadlineExtended(params: {
    assigneeEmployeeId: string;
    ticketId: string;
    ticketCode: string;
    title: string;
    nextDueDate: string;
}): Promise<void> {
    const userIds = await collectUserIdsForEmployees([params.assigneeEmployeeId]);
    await sendAppointmentPush(userIds, {
        title: `Tenggat Diperpanjang: ${params.ticketCode}`,
        body: `Tenggat "${params.title}" diperpanjang ke ${params.nextDueDate}.`,
        tag: `asset-ticket-extend-${params.ticketId}-${params.nextDueDate}`,
        url: `/employee/asset-tasks?ticketId=${encodeURIComponent(params.ticketId)}`,
    });
}

export async function notifyTicketCompleted(params: {
    ticketId: string;
    ticketCode: string;
    title: string;
    requesterEmployeeId: string | null;
    completerEmployeeId: string | null;
    completerName: string;
}): Promise<void> {
    const gaUserIds = await collectGaOperatorUserIds();
    await sendAppointmentPush(gaUserIds, {
        title: `Tiket Selesai: ${params.ticketCode}`,
        body: `${params.completerName} menyelesaikan "${params.title}".`,
        tag: `asset-ticket-done-ga-${params.ticketId}`,
        url: "/ga/tickets",
    });

    if (params.requesterEmployeeId && params.requesterEmployeeId !== params.completerEmployeeId) {
        const requesterUserIds = await collectUserIdsForEmployees([params.requesterEmployeeId]);
        await sendAppointmentPush(requesterUserIds, {
            title: `Tiket Aset Selesai: ${params.ticketCode}`,
            body: `"${params.title}" telah selesai ditangani.`,
            tag: `asset-ticket-done-req-${params.ticketId}`,
            url: `/employee/assets?tab=tickets&ticketId=${encodeURIComponent(params.ticketId)}`,
        });
    }
}

export async function notifyRequesterStatusUpdated(params: {
    ticketId: string;
    ticketCode: string;
    title: string;
    requesterEmployeeId: string | null;
    status: string;
}): Promise<void> {
    if (!params.requesterEmployeeId) return;
    const requesterUserIds = await collectUserIdsForEmployees([params.requesterEmployeeId]);
    const label = getTicketStatusLabelDomain(params.status);
    await sendAppointmentPush(requesterUserIds, {
        title: `Pembaruan Tiket: ${params.ticketCode}`,
        body: `Status "${params.title}" diperbarui menjadi ${label}.`,
        tag: `asset-ticket-status-${params.ticketId}-${params.status}`,
        url: `/employee/assets?tab=tickets&ticketId=${encodeURIComponent(params.ticketId)}`,
    });
}
