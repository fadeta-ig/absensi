import { redirect } from "next/navigation";
import { MessageSquareText } from "lucide-react";
import { getActiveSession } from "@/lib/auth";
import GreetingSettingsPanel from "@/components/greeting/GreetingSettingsPanel";
import { isWig001Session } from "@/lib/services/greetingSettingsService";

/**
 * /dashboard/greeting-settings — pengelolaan aturan sapaan & kurasi quotes
 * kiriman karyawan khusus untuk WIG001 (Super Admin HR). Penunjukan karyawan
 * editor tetap khusus WIG002 di portal GA.
 */
export default async function DashboardGreetingSettingsPage({
    searchParams,
}: {
    searchParams: Promise<{ tab?: string }>;
}) {
    const session = await getActiveSession();
    if (!session) redirect("/");
    if (!isWig001Session(session)) redirect("/dashboard");

    const { tab } = await searchParams;
    const initialTab = tab === "quotes" ? "quotes" : "rules";

    return (
        <div className="space-y-6">
            <div className="border-b border-[var(--border)] pb-5">
                <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)] flex items-center gap-2">
                    <MessageSquareText className="w-6 h-6 shrink-0 text-[var(--accent-foreground)]" aria-hidden="true" />
                    Sapaan Beranda
                </h1>
                <p className="text-sm text-[var(--text-secondary)] mt-1">
                    Kelola aturan sapaan beranda karyawan serta kurasi quotes kiriman karyawan dari Stressmeter
                    untuk slot Pagi, Siang, Sore, dan Malam.
                </p>
            </div>
            <GreetingSettingsPanel
                initialTab={initialTab}
                basePath="/dashboard/greeting-settings"
            />
        </div>
    );
}
