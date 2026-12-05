"use client";

import { useState } from "react";
import { Activity } from "lucide-react";
import PageHeader from "@/components/ui/PageHeader";
import { MonitoringNavTabs } from "@/components/monitoring/MonitoringNavTabs";
import { ManagerLeaveApprovalList } from "@/components/monitoring/ManagerLeaveApprovalList";

export default function MonitoringLeaveApprovalsPage() {
    const [pendingCount, setPendingCount] = useState(0);

    return (
        <div className="space-y-5 animate-[fadeIn_0.5s_ease]">
            <PageHeader
                title="Monitoring Tim"
                subtitle="Pantau anggota tim dan putuskan pengajuan cuti bawahan langsung Anda."
                icon={Activity}
            />

            <MonitoringNavTabs pendingLeaveCount={pendingCount} />

            <ManagerLeaveApprovalList
                mode="queue"
                onPendingCountChange={setPendingCount}
            />
        </div>
    );
}
