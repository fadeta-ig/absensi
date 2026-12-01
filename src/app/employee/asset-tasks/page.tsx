import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getActiveSession } from "@/lib/auth";
import { PERMISSIONS } from "@/lib/permissions";
import { getEmployeeAssetTaskCapabilities } from "@/lib/services/assetTicketService";
import AssetTasksClient from "./AssetTasksClient";

/**
 * /employee/asset-tasks — Modul Penanganan Aset untuk karyawan yang pernah/sedang
 * menerima delegasi tiket aset dari WIG002. Karyawan tanpa riwayat delegasi
 * diarahkan kembali ke beranda di sisi server.
 */
export default async function EmployeeAssetTasksPage() {
    const session = await getActiveSession();
    if (!session) redirect("/");
    if (!session.employeeId || !session.permissions.includes(PERMISSIONS.EMPLOYEE_SELF)) {
        redirect("/employee");
    }

    const caps = await getEmployeeAssetTaskCapabilities(session.employeeId);
    if (!caps.hasAccess) {
        redirect("/employee");
    }

    return (
        <Suspense
            fallback={
                <div className="py-12 text-center text-sm text-[var(--text-secondary)]">
                    Memuat halaman penanganan aset...
                </div>
            }
        >
            <AssetTasksClient />
        </Suspense>
    );
}
