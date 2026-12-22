import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth, unauthorizedResponse, forbiddenResponse, validateBody, serverErrorResponse } from "@/lib/middleware/apiGuard";
import { MeetingTaskError, verifyTaskSubmission } from "@/lib/services/meetingTaskService";
import { isWig002 } from "@/lib/services/appointmentService";
import { meetingTaskSubmissionVerifySchema } from "@/lib/validations/validationSchemas";
import { sendAppointmentPush, collectMeetingTaskUserIds, collectUserIdsForEmployees } from "@/lib/services/appointmentNotify";
import { CAPA_INTERNAL_ENABLED } from "@/lib/constants/capaFeature";
import { getCapaQualityHeadIds } from "@/lib/services/capa/settings";
import { CAPA_INTERNAL_TASK_SOURCE } from "@/lib/services/capa/types";

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ submissionId: string }> }) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!session.employeeId && !isWig002(session)) return forbiddenResponse();
    try {
        const { submissionId } = await params;
        const result = await validateBody(request, meetingTaskSubmissionVerifySchema);
        if ("error" in result) return result.error;
        const task = await verifyTaskSubmission(
            session,
            submissionId,
            { decision: result.data.decision, note: result.data.note ?? null, resubmitDue: result.data.resubmitDue ?? null },
            { userId: session.userId, username: session.username }
        );
        const userIds = await collectMeetingTaskUserIds(task.id).catch(() => [] as string[]);
        const approved = result.data.decision === "TERIMA";
        await sendAppointmentPush(userIds, {
            title: approved ? "Task Disetujui Verifikator" : "Task Diminta Revisi",
            body: `${task.title} — ${approved ? "sudah diverifikasi" : "perlu diperbaiki, lihat catatan revisi"}`,
            tag: `meeting-task-${task.id}-verdict`,
            url: `/employee/my-tasks/${task.id}`,
        });
        if (CAPA_INTERNAL_ENABLED && approved && task.sourceType === CAPA_INTERNAL_TASK_SOURCE && task.sourceId) {
            const capaDoc = await prisma.capaDocument
                .findUnique({
                    where: { id: task.sourceId },
                    select: { id: true, status: true, capaCode: true, purpose: true },
                })
                .catch(() => null);
            if (capaDoc?.status === "AWAITING_QA_FINAL") {
                const qhIds = await getCapaQualityHeadIds().catch(() => [] as string[]);
                const qhUsers = await collectUserIdsForEmployees(qhIds).catch(() => [] as string[]);
                await sendAppointmentPush(qhUsers, {
                    title: `Verifikasi Akhir CAPA (${capaDoc.capaCode ?? capaDoc.purpose})`,
                    body: "Seluruh temuan CAPA telah selesai diverifikasi Auditor. Menunggu tanda tangan Kepala Bagian Quality.",
                    tag: `capa-${capaDoc.id}-final-verify`,
                    url: `/employee/capa/${capaDoc.id}`,
                });
            }
        }
        return NextResponse.json({ success: true, data: task });
    } catch (err) {
        if (err instanceof MeetingTaskError) return NextResponse.json({ error: err.message }, { status: err.statusCode });
        return serverErrorResponse("MyTaskVerifyPATCH", err);
    }
}
