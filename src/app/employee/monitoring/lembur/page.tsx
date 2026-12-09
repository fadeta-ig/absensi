"use client";

import { useEffect, useState } from "react";
import { Activity } from "lucide-react";
import PageHeader from "@/components/ui/PageHeader";
import { MonitoringNavTabs } from "@/components/monitoring/MonitoringNavTabs";
import { ManagerOvertimePanel } from "@/components/monitoring/ManagerOvertimePanel";

export default function MonitoringOvertimePage() {
    const [pendingLeaveCount, setPendingLeaveCount] = useState(0);
    const [pendingOvertimeCount, setPendingOvertimeCount] = useState(0);

    useEffect(() => {
        let cancelled = false;
        fetch("/api/employee/leave-approvals?countOnly=1", { credentials: "same-origin", cache: "no-store" })
            .then((res) => (res.ok ? res.json() : null))
            .then((json: unknown) => {
                if (cancelled || !json || typeof json !== "object") return;
                const data = json as { pendingCount?: number };
                setPendingLeaveCount(typeof data.pendingCount === "number" ? data.pendingCount : 0);
            })
            .catch(() => undefined);
        return () => {
            cancelled = true;
        };
    }, []);

    return (
        <div className="space-y-5 animate-[fadeIn_0.5s_ease]">
            <PageHeader
                title="Monitoring Tim"
                subtitle="Buat perintah lembur untuk bawahan langsung atau tinjau pengajuan lembur tim Anda."
                icon={Activity}
            />

            <MonitoringNavTabs
                pendingLeaveCount={pendingLeaveCount}
                pendingOvertimeCount={pendingOvertimeCount}
            />

            <ManagerOvertimePanel onPendingCountChange={setPendingOvertimeCount} />
        </div>
    );
}
