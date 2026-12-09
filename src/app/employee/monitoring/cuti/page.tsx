"use client";

import { useEffect, useState } from "react";
import { Activity } from "lucide-react";
import PageHeader from "@/components/ui/PageHeader";
import { MonitoringNavTabs } from "@/components/monitoring/MonitoringNavTabs";
import { ManagerLeaveApprovalList } from "@/components/monitoring/ManagerLeaveApprovalList";

export default function MonitoringLeaveApprovalsPage() {
    const [pendingCount, setPendingCount] = useState(0);
    const [pendingOvertimeCount, setPendingOvertimeCount] = useState(0);

    useEffect(() => {
        let cancelled = false;
        fetch("/api/employee/overtime-approvals?countOnly=1", { credentials: "same-origin", cache: "no-store" })
            .then((res) => (res.ok ? res.json() : null))
            .then((json: unknown) => {
                if (cancelled || !json || typeof json !== "object") return;
                const data = json as { pendingCount?: number };
                setPendingOvertimeCount(typeof data.pendingCount === "number" ? data.pendingCount : 0);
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
                subtitle="Pantau anggota tim, putuskan pengajuan cuti, dan kelola perintah lembur bawahan langsung Anda."
                icon={Activity}
            />

            <MonitoringNavTabs
                pendingLeaveCount={pendingCount}
                pendingOvertimeCount={pendingOvertimeCount}
            />

            <ManagerLeaveApprovalList
                mode="queue"
                onPendingCountChange={setPendingCount}
            />
        </div>
    );
}
