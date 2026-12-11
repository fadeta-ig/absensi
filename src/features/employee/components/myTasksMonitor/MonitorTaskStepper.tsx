"use client";

import { Check, X } from "lucide-react";
import type { MonitorTaskProgressStep } from "@/lib/services/workTaskMonitorTimeline";

/**
 * Stepper progres horizontal 4 tahap untuk kartu & sheet Pantau Tugas.
 * Mengikuti desain kanonik /employee/assets berbasis 100% CSS tokens WITS.
 */
export default function MonitorTaskStepper({
    steps,
}: {
    steps: MonitorTaskProgressStep[];
}) {
    if (!steps || steps.length === 0) return null;

    return (
        <div
            className="flex items-start gap-1 pt-2.5 border-t border-[var(--border)]"
            aria-label="Tahapan progres tugas"
        >
            {steps.map((step, idx) => {
                const isLast = idx === steps.length - 1;
                const nextStep = steps[idx + 1];
                const connectorDone =
                    step.state === "done" &&
                    (nextStep?.state === "done" || nextStep?.state === "active");

                const circleClass =
                    step.state === "done"
                        ? "bg-[var(--success)] text-white"
                        : step.state === "failed"
                            ? "bg-[var(--destructive)] text-white"
                            : step.state === "active"
                                ? "bg-[var(--primary)] text-white ring-4 ring-[var(--accent)]"
                                : "bg-[var(--secondary)] text-[var(--text-muted)] border border-[var(--border)]";

                const labelClass =
                    step.state === "done"
                        ? "text-[var(--success)]"
                        : step.state === "failed"
                            ? "text-[var(--destructive-text)]"
                            : step.state === "active"
                                ? "text-[var(--primary)] font-bold"
                                : "text-[var(--text-muted)]";

                return (
                    <div key={step.key} className="flex items-start flex-1 min-w-0">
                        <div className="flex flex-col items-center gap-1 flex-1 min-w-0">
                            <span
                                className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 transition-all ${circleClass}`}
                                aria-current={step.state === "active" ? "step" : undefined}
                            >
                                {step.state === "done" ? (
                                    <Check className="w-3 h-3" aria-hidden="true" />
                                ) : step.state === "failed" ? (
                                    <X className="w-3 h-3" aria-hidden="true" />
                                ) : (
                                    <span className="text-[10px] font-bold tabular-nums">{idx + 1}</span>
                                )}
                            </span>
                            <span
                                className={`text-[10px] font-semibold text-center leading-tight px-0.5 break-words ${labelClass}`}
                            >
                                {step.label}
                            </span>
                        </div>
                        {!isLast && (
                            <div
                                className={`h-0.5 flex-1 mx-1 mt-3 rounded-full ${
                                    connectorDone
                                        ? "bg-[var(--success)]"
                                        : step.state === "failed"
                                            ? "bg-[var(--destructive-border)]"
                                            : "bg-[var(--border)]"
                                }`}
                                aria-hidden="true"
                            />
                        )}
                    </div>
                );
            })}
        </div>
    );
}
