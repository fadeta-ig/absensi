"use client";

import { AlertCircle } from "lucide-react";
import StatusBadge from "@/components/ui/StatusBadge";
import { StepperTimeline } from "@/components/ui/StepperTimeline";
import { buildLetterStepperSteps } from "@/lib/constants/letterLabels";
import type { LetterRequestDTO } from "@/lib/services/letterRequestService";
import { formatDisplayDate } from "@/lib/utils";
import { getLetterStatusUi, getLetterTypeUi } from "./letterUiConfig";

export interface LetterRequestCardProps {
    request: LetterRequestDTO;
}

export default function LetterRequestCard({ request }: LetterRequestCardProps) {
    const typeUi = getLetterTypeUi(request.type);
    const statusUi = getLetterStatusUi(request.status);
    const TypeIcon = typeUi.icon;
    const StatusIcon = statusUi.icon;

    return (
        <article className="emp-surface p-4 space-y-3">
            <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-[var(--secondary)] text-[var(--primary)] flex items-center justify-center shrink-0">
                        <TypeIcon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                        <p className="text-sm font-bold text-[var(--text-primary)] leading-snug truncate">
                            {typeUi.label}
                        </p>
                        <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                            Diajukan {formatDisplayDate(request.createdAt)}
                        </p>
                    </div>
                </div>

                <StatusBadge
                    tone={statusUi.tone}
                    icon={StatusIcon}
                    className="shrink-0"
                >
                    {statusUi.label}
                </StatusBadge>
            </div>

            <p className="text-xs text-[var(--text-secondary)] leading-relaxed break-words">
                {request.purpose}
            </p>

            {request.notes && (
                <div className="flex items-start gap-2 rounded-xl border border-[var(--border)] bg-[var(--secondary)]/50 px-3 py-2">
                    <AlertCircle className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0 mt-0.5" />
                    <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                        <span className="font-semibold text-[var(--text-primary)]">
                            Catatan HR:{" "}
                        </span>
                        {request.notes}
                    </p>
                </div>
            )}

            <StepperTimeline steps={buildLetterStepperSteps(request.status)} />
        </article>
    );
}
