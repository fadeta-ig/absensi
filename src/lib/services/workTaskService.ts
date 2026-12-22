/**
 * Modul My Task — lapisan generik di atas task yang lahir dari modul sumber.
 *
 * Tahap pertama hanya mendukung sumber APPOINTMENTS (E-Meeting). Penyimpanan
 * tetap memakai tabel meeting_task* yang sudah ada (lihat
 * .knowledge/concepts/my-task/FINAL-CONCEPT.md): baris data tidak berpindah,
 * hanya ditambah penanda sumber. Aturan sumber (kapan task boleh dibuat,
 * siapa pesertanya, dampak meeting dibatalkan) tetap ditegakkan oleh
 * meetingTaskService sebagai adapter Appointments; modul ini menyediakan
 * akses lintas-sumber untuk daftar, detail, dan monitoring My Task.
 */
import { prisma } from "@/lib/prisma";
import type { SessionPayload } from "@/lib/auth";
import {
    MeetingTaskError,
    getTasksForMeeting,
    getMyMeetingTasks,
    getTasksAwaitingMyVerification,
    getKinerjaPantau,
    isPrivileged,
    type MeetingTaskDto,
} from "@/lib/services/meetingTaskService";
import { getOperationalTaskDtoById, OPERATIONAL_TASK_SOURCE } from "@/lib/services/operationalTaskService";
import { getSanitizedAssetTicketContextForTask } from "@/lib/services/assetTickets/queries";
import { ASSET_TICKET_TASK_SOURCE, type WorkTaskAssetTicketContext } from "@/lib/services/assetTickets/types";
import { CAPA_INTERNAL_TASK_SOURCE, type WorkTaskCapaContext } from "@/lib/services/capa/types";
import { canAccessCapaAttachment, getSanitizedCapaContextForTask } from "@/lib/services/capa/service";

export { MeetingTaskError as WorkTaskError };
export type WorkTaskDto = MeetingTaskDto & {
    sourceType: string;
    sourceId: string;
    assetTicket?: WorkTaskAssetTicketContext | null;
    capaContext?: WorkTaskCapaContext | null;
};

export const WORK_TASK_SOURCE_APPOINTMENTS = "APPOINTMENTS" as const;
export const WORK_TASK_SOURCE_OPERATIONAL = OPERATIONAL_TASK_SOURCE;
export const WORK_TASK_SOURCE_ASSET_TICKET = ASSET_TICKET_TASK_SOURCE;
export const WORK_TASK_SOURCE_CAPA_INTERNAL = CAPA_INTERNAL_TASK_SOURCE;

/** Label sumber untuk UI. Sumber baru ditambahkan di sini lewat adapternya. */
export const WORK_TASK_SOURCE_LABELS: Record<string, string> = {
    APPOINTMENTS: "E-Meeting",
    OPERASIONAL: "Operasional",
    ASSET_TICKET: "Tiket Aset GA",
    CAPA_INTERNAL: "CAPA Internal",
};

export function getWorkTaskSourceLabel(sourceType: string | null | undefined): string {
    return WORK_TASK_SOURCE_LABELS[sourceType ?? ""] ?? "Task";
}

function withSource(
    dto: MeetingTaskDto,
    viewerEmployeeId?: string | null,
    assetTicket?: WorkTaskAssetTicketContext | null,
    capaContext?: WorkTaskCapaContext | null
): WorkTaskDto {
    // Definisi Tugas Saya: yang tampil adalah milik employee yang login.
    // Pada task multi-penerima, penerima hanya melihat submission miliknya;
    // pemberi tugas (untuk verifikasi) dan WIG002 melihat seluruhnya.
    const seesAllSubmissions = !viewerEmployeeId || (Boolean(dto.assigner?.employeeId) && dto.assigner.employeeId === viewerEmployeeId);
    return {
        ...dto,
        submissions: seesAllSubmissions ? dto.submissions : dto.submissions.filter((s) => s.employeeId === viewerEmployeeId),
        sourceType: dto.sourceType ?? WORK_TASK_SOURCE_APPOINTMENTS,
        sourceId: dto.sourceId ?? dto.appointmentId ?? dto.id,
        ...(assetTicket !== undefined ? { assetTicket } : {}),
        ...(capaContext !== undefined ? { capaContext } : {}),
    };
}

/** Daftar task yang ditugaskan kepada karyawan yang login (semua sumber). */
export async function getMyWorkTasks(
    session: SessionPayload,
    filters: { status?: string; overdue?: boolean; sourceType?: string }
): Promise<WorkTaskDto[]> {
    const tasks = await getMyMeetingTasks(session, filters);
    return tasks
        .map((t) => withSource(t, session.employeeId))
        .filter((t) => !filters.sourceType || t.sourceType === filters.sourceType);
}

/** Daftar task yang menunggu verifikasi karyawan yang login sebagai pemberi. */
export async function getWorkTasksAwaitingMyVerification(session: SessionPayload): Promise<WorkTaskDto[]> {
    const tasks = await getTasksAwaitingMyVerification(session);
    return tasks.map((t) => withSource(t, session.employeeId));
}

/**
 * Detail satu task untuk halaman ruang kerja Tugas Saya.
 *
 * Definisi Tugas Saya ditegakkan di sini: detail hanya boleh dibuka oleh
 * penerima task tersebut, pemberi task (untuk verifikasi/kelola), atau
 * WIG002. Peserta meeting yang bukan penerima task ini ditolak — data
 * tugas employee lain tidak boleh tercampur ke ruang kerja orang lain.
 */
export async function getWorkTaskById(session: SessionPayload, taskId: string): Promise<WorkTaskDto> {
    const row = await prisma.meetingTask.findUnique({
        where: { id: taskId },
        select: {
            id: true,
            appointmentId: true,
            sourceType: true,
            sourceId: true,
            assignerEmployeeId: true,
            assignees: { select: { employeeId: true } },
        },
    });
    if (!row) throw new MeetingTaskError("Task tidak ditemukan.", 404);

    const sourceType = row.sourceType ?? WORK_TASK_SOURCE_APPOINTMENTS;
    if (
        sourceType !== WORK_TASK_SOURCE_APPOINTMENTS &&
        sourceType !== WORK_TASK_SOURCE_OPERATIONAL &&
        sourceType !== WORK_TASK_SOURCE_ASSET_TICKET &&
        sourceType !== WORK_TASK_SOURCE_CAPA_INTERNAL
    ) {
        throw new MeetingTaskError("Sumber task ini belum didukung.", 400);
    }
    const isAssigner = Boolean(session.employeeId) && Boolean(row.assignerEmployeeId) && row.assignerEmployeeId === session.employeeId;
    const isAssignee = Boolean(session.employeeId) && row.assignees.some((a) => a.employeeId === session.employeeId);
    const hasCapaAccess =
        sourceType === WORK_TASK_SOURCE_CAPA_INTERNAL && row.sourceId
            ? await canAccessCapaAttachment(session, row.sourceId)
            : false;
    if (!isAssigner && !isAssignee && !hasCapaAccess && !(await isPrivileged(session))) {
        throw new MeetingTaskError("Tugas ini bukan milik Anda.", 403);
    }
    let task: MeetingTaskDto | null;
    let assetTicketContext: WorkTaskAssetTicketContext | null | undefined = undefined;
    let capaContext: WorkTaskCapaContext | null | undefined = undefined;
    if (
        sourceType === WORK_TASK_SOURCE_OPERATIONAL ||
        sourceType === WORK_TASK_SOURCE_ASSET_TICKET ||
        sourceType === WORK_TASK_SOURCE_CAPA_INTERNAL
    ) {
        task = await getOperationalTaskDtoById(taskId);
        if (sourceType === WORK_TASK_SOURCE_ASSET_TICKET) {
            assetTicketContext = await getSanitizedAssetTicketContextForTask(row.sourceId);
        } else if (sourceType === WORK_TASK_SOURCE_CAPA_INTERNAL) {
            capaContext = await getSanitizedCapaContextForTask(row.sourceId, taskId);
        }
    } else {
        if (!row.appointmentId) throw new MeetingTaskError("Task tidak ditemukan.", 404);
        const tasks = await getTasksForMeeting(session, row.appointmentId);
        task = tasks.find((t) => t.id === taskId) ?? null;
    }
    if (!task) throw new MeetingTaskError("Task tidak ditemukan.", 404);
    // Penerima multi-penerima hanya melihat submission miliknya sendiri,
    // kecuali ia juga pemberi tugas atau WIG002.
    const viewer = isAssigner || hasCapaAccess || (await isPrivileged(session)) ? null : session.employeeId;
    return withSource(task, viewer, assetTicketContext, capaContext);
}

/** Pantau Tugas: agregasi monitoring per sumber (E-Meeting & Operasional). */
export async function getWorkTaskMonitoring(
    session: SessionPayload,
    filters: { from?: string; to?: string; sourceType?: string; q?: string; division?: string; focus?: string; page?: number; limit?: number }
) {
    if (
        filters.sourceType &&
        filters.sourceType !== WORK_TASK_SOURCE_APPOINTMENTS &&
        filters.sourceType !== WORK_TASK_SOURCE_OPERATIONAL &&
        filters.sourceType !== WORK_TASK_SOURCE_CAPA_INTERNAL
    ) {
        const limit = Math.min(Math.max(filters.limit ?? 10, 1), 50);
        return {
            data: [],
            tunggakanLalu: [],
            period: { from: filters.from ?? "", to: filters.to ?? "" },
            total: 0,
            page: 1,
            limit,
            totalPages: 1,
            divisions: [] as string[],
            summary: {
                totalEmployees: 0,
                totalTasks: 0,
                tepat: 0,
                overdue: 0,
                tunggakan: 0,
                onProgress: 0,
                awaitingVerification: 0,
                avgKetepatan: null as number | null,
            },
            focusCounts: { all: 0, attention: 0, onProgress: 0, onTime: 0 },
        };
    }
    return getKinerjaPantau(session, filters);
}
