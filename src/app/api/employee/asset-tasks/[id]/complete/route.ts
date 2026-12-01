import { NextRequest, NextResponse } from "next/server";
import {
    forbiddenResponse,
    parseFormData,
    requireAuth,
    serverErrorResponse,
    unauthorizedResponse,
} from "@/lib/middleware/apiGuard";
import { PERMISSIONS } from "@/lib/permissions";
import { DEFAULT_UPLOAD_LIMITS_MB, getUploadLimit } from "@/lib/services/appSettingsService";
import {
    TASK_SUBMISSION_ALLOWED_MIME,
    TASK_SUBMISSION_MAX_FILES,
} from "@/lib/services/meetingTaskService";
import {
    AssetTicketError,
    completeDelegatedTicketByEmployee,
    notifyTicketCompleted,
} from "@/lib/services/assetTicketService";

export async function POST(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const session = await requireAuth();
        if (!session) return unauthorizedResponse();
        if (!session.employeeId || !session.permissions.includes(PERMISSIONS.EMPLOYEE_SELF)) {
            return forbiddenResponse();
        }

        const { id: ticketId } = await params;

        const contentLength = Number(request.headers.get("content-length") ?? "0");
        if (Number.isFinite(contentLength) && contentLength > 0) {
            const limitMb = await getUploadLimit("upload.taskSubmission.maxMb").catch(
                () => DEFAULT_UPLOAD_LIMITS_MB["upload.taskSubmission.maxMb"]
            );
            const maxBytes = Math.floor(limitMb * 1024 * 1024) * TASK_SUBMISSION_MAX_FILES + 2 * 1024 * 1024;
            if (contentLength > maxBytes) {
                return NextResponse.json(
                    { error: `Total lampiran melebihi batas (${TASK_SUBMISSION_MAX_FILES} file @ ${limitMb} MB).` },
                    { status: 413 }
                );
            }
        }

        const parsedForm = await parseFormData(request, "EmployeeAssetTaskCompletePOST");
        if ("error" in parsedForm) return parsedForm.error;

        const form = parsedForm.data;
        const rawNote = form.get("note");
        const note = typeof rawNote === "string" ? rawNote.trim() : "";
        if (note.length < 5) {
            return NextResponse.json(
                { error: "Catatan penyelesaian wajib diisi minimal 5 karakter." },
                { status: 400 }
            );
        }

        const files: Array<{ buffer: Buffer; originalName: string; mimeType: string; size: number }> = [];
        for (const [key, value] of form.entries()) {
            if (key !== "files" && key !== "file") continue;
            if (!(value instanceof File) || value.size === 0) continue;
            if (!(TASK_SUBMISSION_ALLOWED_MIME as readonly string[]).includes(value.type)) {
                return NextResponse.json(
                    { error: "Format file tidak didukung. Gunakan JPG, PNG, WEBP, atau PDF." },
                    { status: 400 }
                );
            }
            files.push({
                buffer: Buffer.from(await value.arrayBuffer()),
                originalName: value.name || "lampiran",
                mimeType: value.type,
                size: value.size,
            });
        }

        const completed = await completeDelegatedTicketByEmployee(session, ticketId, { note, files });

        void notifyTicketCompleted({
            ticketId: completed.ticketId,
            ticketCode: completed.ticketCode,
            title: completed.title,
            requesterEmployeeId: completed.requesterEmployeeId,
            completerEmployeeId: session.employeeId,
            completerName: session.name || session.username,
        });

        return NextResponse.json({ success: true, data: completed });
    } catch (err) {
        if (err instanceof AssetTicketError) {
            return NextResponse.json({ error: err.message }, { status: err.statusCode });
        }
        return serverErrorResponse("EmployeeAssetTaskCompletePOST", err);
    }
}
