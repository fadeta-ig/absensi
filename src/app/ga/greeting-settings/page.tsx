import { redirect } from "next/navigation";
import { MessageSquareText } from "lucide-react";
import { getActiveSession } from "@/lib/auth";
import GreetingSettingsPanel from "@/components/greeting/GreetingSettingsPanel";
import { isWig002Session } from "@/lib/services/greetingSettingsService";

/**
 * /ga/greeting-settings — pengaturan teks sapaan beranda employee & kurasi
 * quotes karyawan. Hanya WIG002 dengan ga.manage; WIG001 memakai /dashboard
 * dan karyawan editor terpilih memakai /employee.
 */
export default async function GaGreetingSettingsPage({
    searchParams,
}: {
    searchParams: Promise<{ tab?: string }>;
}) {
    const session = await getActiveSession();
    if (!session) redirect("/");
    if (!isWig002Session(session)) redirect("/ga");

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
                    Kelola aturan sapaan beranda karyawan, kurasi quotes kiriman dari Stressmeter,
                    dan tunjuk satu karyawan yang boleh ikut mengedit.
                </p>
            </div>
            <GreetingSettingsPanel
                canManageEditor
                initialTab={initialTab}
                basePath="/ga/greeting-settings"
            />
        </div>
    );
}
