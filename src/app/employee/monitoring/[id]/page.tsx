import { getActiveSession } from "@/lib/auth";
import { redirect, notFound } from "next/navigation";
import { getEmployee360Data } from "@/lib/services/analyticsService";
import { getVisibleEmployees } from "@/lib/services/employeeService";
import { Employee360View } from "@/components/Employee360View";
import { prisma } from "@/lib/prisma";
import { AlertCircle } from "lucide-react";

export default async function Employee360ViewPage({
    params,
    searchParams,
}: {
    params: Promise<{ id: string }>;
    searchParams: Promise<{ tab?: string }>;
}) {
    const [{ id }, query] = await Promise.all([params, searchParams]);
    const session = await getActiveSession();
    if (!session) redirect("/");
    if (!session.employeeId) redirect("/");

    // RBAC check terlebih dahulu sebelum menjalankan query berat 360 View
    // agar akses tidak sah tidak memicu beban DB atau enumerasi UUID karyawan.
    const visibleEmployees = await getVisibleEmployees(session);
    const isAllowed = visibleEmployees.some((e) => e.id === id);

    if (!isAllowed) {
        return (
            <div>
                <div className="emp-surface p-8 text-center">
                    <AlertCircle className="w-10 h-10 text-[var(--destructive-text)] opacity-70 mx-auto mb-3" />
                    <h1 className="text-xl font-extrabold tracking-tight text-[var(--text-primary)]">Akses monitoring tidak tersedia</h1>
                    <p className="text-xs text-[var(--text-muted)] mt-2">
                        Profil ini tidak termasuk dalam daftar anggota tim yang dapat Anda monitor.
                    </p>
                </div>
            </div>
        );
    }

    const data = await getEmployee360Data(id);
    if (!data) notFound();

    const isSelf = data.employee.employeeId === session.employeeId;
    const isDirectManager = !isSelf && data.employee.managerId === session.employeeId;
    const [pendingAssignedCount, totalAssignedCount] = !isSelf
        ? await Promise.all([
              prisma.leaveRequest.count({
                  where: {
                      employeeId: data.employee.employeeId,
                      assignedManagerId: session.employeeId,
                      status: "pending",
                  },
              }),
              isDirectManager
                  ? Promise.resolve(1)
                  : prisma.leaveRequest.count({
                        where: {
                            employeeId: data.employee.employeeId,
                            assignedManagerId: session.employeeId,
                        },
                    }),
          ])
        : [0, 0];

    const enableManagerLeaveApproval = !isSelf && (isDirectManager || totalAssignedCount > 0);

    return (
        <div>
            <Employee360View
                {...data}
                backLink="/employee/monitoring"
                compact={true}
                initialTab={query?.tab}
                enableManagerLeaveApproval={enableManagerLeaveApproval}
                pendingLeaveApprovalCount={pendingAssignedCount}
            />
        </div>
    );
}
