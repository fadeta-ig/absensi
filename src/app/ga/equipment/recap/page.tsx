import { Suspense } from "react";
import { redirect } from "next/navigation";
import { Loader2 } from "lucide-react";
import { getActiveSession } from "@/lib/auth";
import { PERMISSIONS } from "@/lib/permissions";
import { isEquipmentMasterAdmin } from "@/lib/services/equipmentAuth";
import EquipmentRecapClient from "./EquipmentRecapClient";

/**
 * /ga/equipment/recap — Rekap Inspeksi Peralatan (WIG002 & Top Viewer).
 */
export default async function EquipmentRecapPage() {
    const session = await getActiveSession();
    if (!session) redirect("/");
    if (!session.permissions.includes(PERMISSIONS.GA_MANAGE)) redirect("/");

    const canManageEquipment = isEquipmentMasterAdmin(session);

    return (
        <Suspense
            fallback={
                <div className="flex items-center justify-center min-h-[50vh]">
                    <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
                </div>
            }
        >
            <EquipmentRecapClient canManageEquipment={canManageEquipment} />
        </Suspense>
    );
}
