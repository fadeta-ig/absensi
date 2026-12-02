import { redirect } from "next/navigation";
import { getActiveSession } from "@/lib/auth";
import { PERMISSIONS } from "@/lib/permissions";
import InspectionHubClient from "@/features/ga/components/inspections/InspectionHubClient";

/**
 * /ga/inspections — Pusat Ringkasan Inspeksi (Ruangan vs Peralatan vs Akun Outsource).
 */
export default async function GaInspectionsHubPage() {
    const session = await getActiveSession();
    if (!session) redirect("/");
    if (!session.permissions.includes(PERMISSIONS.GA_MANAGE)) redirect("/");

    return <InspectionHubClient />;
}
