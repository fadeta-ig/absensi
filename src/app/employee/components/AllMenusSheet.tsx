"use client";

import { useCallback, useMemo } from "react";
import { useRouter } from "next/navigation";
import { ChevronRight, LogOut, SlidersHorizontal } from "lucide-react";
import { useEmployeeLogout } from "@/hooks/useEmployeeLogout";
import ResponsiveSheet from "@/components/ui/ResponsiveSheet";
import {
    EMPLOYEE_MENU_CATEGORIES,
    getVisibleEmployeeMenus,
    type EmployeeMenuCapabilities,
} from "@/lib/constants/employeeQuickActions";
import { EMPLOYEE_MENU_ICONS } from "./employeeMenuIcons";

interface AllMenusSheetProps extends EmployeeMenuCapabilities {
    isOpen: boolean;
    onClose: () => void;
    /** Jumlah pengajuan cuti bawahan langsung yang masih menunggu keputusan. */
    pendingLeaveApprovalCount?: number;
    /** Opsional: buka panel kustomisasi Menu Cepat beranda langsung dari AllMenusSheet. */
    onCustomizeQuickActions?: () => void;
}

export default function AllMenusSheet({
    isOpen,
    onClose,
    hasSubordinates = false,
    canReviewCleaning = true,
    canTopViewCleaning = true,
    canUseEquipment = true,
    canExecuteEquipment,
    canReviewEquipment,
    canTopViewEquipment,
    canApproveEquipment,
    canManageEquipmentSettings,
    canMonitorMeeting,
    canEditGreeting = false,
    canAccessAssetTasks = null,
    canApproveLeave = false,
    pendingLeaveApprovalCount = 0,
    onCustomizeQuickActions,
}: AllMenusSheetProps) {
    const router = useRouter();
    const { logout } = useEmployeeLogout();

    const handleNavigate = useCallback(
        (href: string) => {
            onClose();
            router.push(href);
        },
        [onClose, router],
    );

    const handleLogout = useCallback(async () => {
        onClose();
        await logout();
    }, [logout, onClose]);

    const categories = useMemo(() => {
        const visible = getVisibleEmployeeMenus({
            hasSubordinates,
            canReviewCleaning,
            canTopViewCleaning,
            canUseEquipment,
            canExecuteEquipment,
            canReviewEquipment,
            canTopViewEquipment,
            canApproveEquipment,
            canManageEquipmentSettings,
            canMonitorMeeting,
            canEditGreeting,
            canAccessAssetTasks,
            canApproveLeave,
        });

        return EMPLOYEE_MENU_CATEGORIES.map((title) => ({
            title,
            items: visible.filter((item) => item.category === title),
        })).filter((group) => group.items.length > 0);
    }, [
        hasSubordinates,
        canReviewCleaning,
        canTopViewCleaning,
        canUseEquipment,
        canExecuteEquipment,
        canReviewEquipment,
        canTopViewEquipment,
        canApproveEquipment,
        canManageEquipmentSettings,
        canMonitorMeeting,
        canEditGreeting,
        canAccessAssetTasks,
        canApproveLeave,
    ]);

    if (!isOpen) return null;

    return (
        <ResponsiveSheet
            isOpen={isOpen}
            onClose={onClose}
            title="Menu & Layanan WITS"
            description="Daftar lengkap seluruh fitur portal karyawan"
            closeLabel="Tutup menu"
            bodyClassName="space-y-5"
        >
            {onCustomizeQuickActions && (
                <button
                    type="button"
                    onClick={() => {
                        onClose();
                        onCustomizeQuickActions();
                    }}
                    className="w-full flex items-center gap-3.5 p-3 rounded-2xl border border-[color-mix(in_srgb,var(--primary)_25%,transparent)] bg-[var(--accent)] hover:bg-[color-mix(in_srgb,var(--primary)_12%,transparent)] active:scale-[0.99] text-left transition-colors group"
                >
                    <div className="w-10 h-10 rounded-xl bg-[color-mix(in_srgb,var(--primary)_14%,transparent)] text-[var(--primary)] flex items-center justify-center shrink-0">
                        <SlidersHorizontal className="w-5 h-5 stroke-[1.8]" />
                    </div>
                    <div className="flex-1 min-w-0">
                        <p className="text-[13px] font-bold text-[var(--primary)] leading-snug truncate">
                            Atur Menu Cepat Beranda
                        </p>
                        <p className="text-[11px] text-[var(--text-secondary)] truncate mt-0.5">
                            Pilih hingga 7 pintasan favorit untuk tampil di beranda
                        </p>
                    </div>
                    <ChevronRight className="w-4 h-4 text-[var(--primary)] group-hover:translate-x-0.5 transition-transform shrink-0" />
                </button>
            )}

            {categories.map((cat) => (
                <div key={cat.title} className="space-y-2.5">
                    <h3 className="emp-eyebrow pl-1">{cat.title}</h3>
                    <div className="grid grid-cols-1 gap-2">
                        {cat.items.map((item) => {
                            const Icon = EMPLOYEE_MENU_ICONS[item.id];
                            const badge =
                                item.id === "monitoring" && pendingLeaveApprovalCount > 0
                                    ? pendingLeaveApprovalCount
                                    : undefined;

                            return (
                                <button
                                    key={item.id}
                                    onClick={() => handleNavigate(item.href)}
                                    className="emp-row-hover w-full flex items-center gap-3.5 p-3 rounded-2xl border border-transparent hover:border-[var(--border)] active:scale-[0.99] text-left group"
                                >
                                    <div
                                        className={`w-10 h-10 rounded-xl ${item.bg} flex items-center justify-center shrink-0`}
                                    >
                                        <Icon className={`w-5 h-5 ${item.color} stroke-[1.8]`} />
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <div className="flex items-center gap-2">
                                            <p className="text-[13px] font-semibold text-[var(--text-primary)] group-hover:text-[var(--primary)] transition-colors leading-snug truncate">
                                                {item.fullLabel}
                                            </p>
                                            {typeof badge === "number" && badge > 0 && (
                                                <span className="px-1.5 py-0.5 rounded-full bg-amber-500 text-white text-[10px] font-bold tabular-nums shrink-0">
                                                    {badge}
                                                </span>
                                            )}
                                        </div>
                                        <p className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
                                            {item.description}
                                        </p>
                                    </div>
                                    <ChevronRight className="w-4 h-4 text-[var(--text-muted)] group-hover:text-[var(--primary)] group-hover:translate-x-0.5 transition-all shrink-0" />
                                </button>
                            );
                        })}
                    </div>
                </div>
            ))}

            {/* Sesi Logout */}
            <div className="pt-2 pb-4">
                <button
                    onClick={handleLogout}
                    className="w-full flex items-center justify-center gap-2.5 py-3 rounded-xl bg-[var(--destructive-bg)] text-[var(--destructive-text)] border border-[var(--destructive-border)] text-sm font-semibold hover:opacity-90 transition-opacity active:scale-[0.99]"
                >
                    <LogOut className="w-4 h-4 stroke-[2]" />
                    <span>Keluar dari Akun</span>
                </button>
            </div>
        </ResponsiveSheet>
    );
}
