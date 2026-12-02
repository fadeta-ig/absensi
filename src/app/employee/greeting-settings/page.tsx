import { redirect } from "next/navigation";
import { MessageSquareText } from "lucide-react";
import { getActiveSession } from "@/lib/auth";
import PageHeader from "@/components/ui/PageHeader";
import GreetingSettingsPanel from "@/components/greeting/GreetingSettingsPanel";
import { canManageGreeting } from "@/lib/services/greetingSettingsService";

/**
 * /employee/greeting-settings — editor teks sapaan & kurasi quotes karyawan
 * untuk karyawan yang ditunjuk WIG002. Karyawan lain diarahkan kembali ke beranda.
 */
export default async function EmployeeGreetingSettingsPage({
    searchParams,
}: {
    searchParams: Promise<{ tab?: string }>;
}) {
    const session = await getActiveSession();
    if (!session?.employeeId) redirect("/");

    const allowed = await canManageGreeting(session);
    if (!allowed) redirect("/employee");

    const { tab } = await searchParams;
    const initialTab = tab === "quotes" ? "quotes" : "rules";

    return (
        <div className="space-y-4">
            <PageHeader
                icon={MessageSquareText}
                title="Sapaan Beranda"
                subtitle="Atur aturan sapaan beranda serta kurasi quotes kiriman karyawan dari Stressmeter untuk slot Pagi, Siang, Sore, dan Malam. Perubahan berlaku maksimal 60 detik."
            />
            <GreetingSettingsPanel
                initialTab={initialTab}
                basePath="/employee/greeting-settings"
            />
        </div>
    );
}
