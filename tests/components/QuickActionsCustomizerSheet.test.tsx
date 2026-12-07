// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import QuickActionsCustomizerSheet from "@/app/employee/components/QuickActionsCustomizerSheet";
import { DEFAULT_QUICK_ACTION_IDS } from "@/lib/constants/employeeQuickActions";

afterEach(() => cleanup());

describe("QuickActionsCustomizerSheet", () => {
    it("enforces max 7 limit, respects capability gates, supports add/remove/reorder, and saves new order", async () => {
        const onSave = vi.fn(async () => undefined);
        const onClose = vi.fn();
        const user = userEvent.setup();

        render(
            <QuickActionsCustomizerSheet
                isOpen={true}
                onClose={onClose}
                currentIds={DEFAULT_QUICK_ACTION_IDS}
                capabilities={{
                    hasSubordinates: false,
                    canApproveLeave: false,
                    canAccessAssetTasks: false,
                    canMonitorMeeting: false,
                    canEditGreeting: false,
                    canReviewCleaning: false,
                    canTopViewCleaning: false,
                    canUseEquipment: false,
                }}
                saving={false}
                onSave={onSave}
            />,
        );

        const dialog = screen.getByRole("dialog");
        expect(within(dialog).getByText("Atur Menu Cepat")).toBeInTheDocument();
        expect(within(dialog).getByText("7/7")).toBeInTheDocument();

        // Gated module without permission is hidden from catalog
        expect(within(dialog).queryByText("Monitoring Tim")).not.toBeInTheDocument();

        // Focus an item first, then tap an 8th menu while at 7/7 -> limit notice must still surface clearly
        await user.click(within(dialog).getByRole("button", { name: "Ubah urutan Cuti" }));
        expect(within(dialog).getByText("Posisi Cuti (#1)")).toBeInTheDocument();
        await user.click(within(dialog).getByRole("button", { name: /Jadwal Saya/i }));
        expect(
            within(dialog).getByText(
                "Maksimal 7 menu cepat. Hapus salah satu dulu untuk mengganti.",
            ),
        ).toBeInTheDocument();

        // Remove "Dokumen" from preview, then add "Jadwal Saya"
        await user.click(within(dialog).getByRole("button", { name: "Hapus Dokumen dari menu cepat" }));
        expect(within(dialog).getByText("6/7")).toBeInTheDocument();

        await user.click(within(dialog).getByRole("button", { name: /Jadwal Saya/i }));
        expect(within(dialog).getByText("7/7")).toBeInTheDocument();

        // Focus "Jadwal" in preview and move left once
        await user.click(within(dialog).getByRole("button", { name: "Ubah urutan Jadwal" }));
        expect(within(dialog).getByText("Posisi Jadwal (#7)")).toBeInTheDocument();
        await user.click(within(dialog).getByRole("button", { name: "Geser ke kiri" }));
        expect(within(dialog).getByText("Posisi Jadwal (#6)")).toBeInTheDocument();

        // Save invokes onSave with exact reordered list
        const saveBtn = within(dialog).getByRole("button", { name: /Simpan Susunan/i });
        expect(saveBtn).toBeEnabled();
        await user.click(saveBtn);

        expect(onSave).toHaveBeenCalledTimes(1);
        expect(onSave).toHaveBeenCalledWith([
            "leave",
            "payslip",
            "overtime",
            "visits",
            "appointments",
            "schedule",
            "my-tasks",
        ]);
    });

    it("shows Reset button for custom selection and restores system defaults", async () => {
        const onSave = vi.fn(async () => undefined);
        const user = userEvent.setup();

        render(
            <QuickActionsCustomizerSheet
                isOpen={true}
                onClose={vi.fn()}
                currentIds={["todos", "leave"]}
                capabilities={{ hasSubordinates: true, canApproveLeave: true }}
                saving={false}
                onSave={onSave}
            />,
        );

        const dialog = screen.getByRole("dialog");
        expect(within(dialog).getByText("Monitoring Tim")).toBeInTheDocument();
        // Fail-closed: omitted equipment capabilities must NOT leak Inspeksi Alat
        expect(within(dialog).queryByText("Inspeksi Alat")).not.toBeInTheDocument();
        expect(within(dialog).getByText("2/7")).toBeInTheDocument();

        await user.click(within(dialog).getByRole("button", { name: /Reset/i }));
        expect(within(dialog).getByText("7/7")).toBeInTheDocument();

        await user.click(within(dialog).getByRole("button", { name: /Simpan Susunan/i }));
        expect(onSave).toHaveBeenCalledWith([...DEFAULT_QUICK_ACTION_IDS]);
    });
});
