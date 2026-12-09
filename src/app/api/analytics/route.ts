import { NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse, forbiddenResponse, serverErrorResponse } from "@/lib/middleware/apiGuard";
import { prisma } from "@/lib/prisma";
import { addCalendarDays, toUTCDateKey, toWIBDateString, toWIBISOString } from "@/lib/timezone";
import { toDateString } from "@/lib/utils";
import { PERMISSIONS } from "@/lib/permissions";

export async function GET() {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!session.permissions.includes(PERMISSIONS.HR_MANAGE)) return forbiddenResponse();

    try {
        const now = new Date();
        const serverWibDate = toWIBDateString(now);
        const todayStart = toUTCDateKey(serverWibDate);
        const todayEnd = toUTCDateKey(addCalendarDays(serverWibDate, 1));

        // Get all data in parallel for performance
        const [employees, todayAttendance, allLeaves, allVisits, allOvertime, recentAttendance] = await Promise.all([
            prisma.employee.findMany({ where: { isActive: true }, select: { employeeId: true, name: true, departmentRel: { select: { name: true } } } }),
            prisma.attendanceRecord.findMany({ where: { date: { gte: todayStart, lt: todayEnd } } }),
            prisma.leaveRequest.findMany(),
            prisma.visitReport.findMany(),
            prisma.overtimeRequest.findMany(),
            prisma.attendanceRecord.findMany({ orderBy: { date: "desc" }, take: 500 }),
        ]);


        // Summary counts
        const presentToday = todayAttendance.filter((a) => a.status === "present" || a.status === "late").length;
        const lateToday = todayAttendance.filter((a) => a.status === "late").length;
        const pendingLeaves = allLeaves.filter((l) => l.status === "pending").length;
        const pendingLeavesForHr = allLeaves.filter((l) => l.status === "pending" && !l.assignedManagerId).length;
        const pendingLeavesForManager = allLeaves.filter((l) => l.status === "pending" && Boolean(l.assignedManagerId)).length;
        const unacknowledgedManagerLeaves = allLeaves.filter(
            (l) => Boolean(l.assignedManagerId) && (l.status === "approved" || l.status === "rejected") && !l.hrAcknowledgedAt,
        ).length;
        const pendingVisits = allVisits.filter((v) => v.status === "pending").length;
        const pendingOvertime = allOvertime.filter((o) => o.status === "pending").length;
        const pendingOvertimeForHr = allOvertime.filter((o) => o.status === "pending" && !o.assignedManagerId).length;
        const pendingOvertimeForManager = allOvertime.filter((o) => o.status === "pending" && Boolean(o.assignedManagerId)).length;
        const unacknowledgedManagerOvertime = allOvertime.filter(
            (o) => Boolean(o.assignedManagerId) && (o.status === "approved" || o.status === "rejected") && !o.hrAcknowledgedAt,
        ).length;

        // Weekly attendance (last 7 days)
        const weeklyAttendance: { date: string; present: number; late: number; absent: number }[] = [];
        for (let i = 6; i >= 0; i--) {
            const dateStr = addCalendarDays(serverWibDate, -i);
            const dayRecords = recentAttendance.filter((a) => toDateString(a.date) === dateStr);
            weeklyAttendance.push({
                date: dateStr,
                present: dayRecords.filter((a) => a.status === "present").length,
                late: dayRecords.filter((a) => a.status === "late").length,
                absent: Math.max(0, employees.length - dayRecords.filter((a) => a.status === "present" || a.status === "late").length),
            });
        }

        // Department stats
        const deptMap: Record<string, { total: number; presentToday: number }> = {};
        const todayIds = new Set(todayAttendance.filter((a) => a.status === "present" || a.status === "late").map((a) => a.employeeId));
        for (const emp of employees) {
            const deptName = emp.departmentRel?.name || "Unknown";
            if (!deptMap[deptName]) deptMap[deptName] = { total: 0, presentToday: 0 };
            deptMap[deptName].total++;
            if (todayIds.has(emp.employeeId)) deptMap[deptName].presentToday++;
        }
        const departmentStats = Object.entries(deptMap).map(([department, data]) => ({
            department,
            total: data.total,
            presentToday: data.presentToday,
        }));

        // Monthly overtime (last 30 days)
        const approvedOvertime = allOvertime.filter((o) => o.status === "approved");
        const otMap: Record<string, number> = {};
        for (const ot of approvedOvertime) {
            const key = toDateString(ot.date);
            otMap[key] = (otMap[key] || 0) + ot.hours;
        }
        const monthlyOvertime = Object.entries(otMap)
            .sort(([a], [b]) => a.localeCompare(b))
            .slice(-30)
            .map(([date, hours]) => ({ date, hours }));

        // Recent activity feed
        type Activity = { type: string; message: string; time: string };
        const activities: Activity[] = [];

        for (const l of allLeaves.slice(0, 5)) {
            const emp = employees.find((e) => e.employeeId === l.employeeId);
            activities.push({
                type: "leave",
                message: `${emp?.name || l.employeeId} mengajukan cuti (${l.status})`,
                time: toDateString(l.createdAt),
            });
        }
        for (const v of allVisits.slice(0, 5)) {
            const emp = employees.find((e) => e.employeeId === v.employeeId);
            activities.push({
                type: "visit",
                message: `${emp?.name || v.employeeId} kunjungan ke ${v.clientName} (${v.status})`,
                time: toDateString(v.createdAt),
            });
        }
        for (const o of allOvertime.slice(0, 5)) {
            const emp = employees.find((e) => e.employeeId === o.employeeId);
            activities.push({
                type: "overtime",
                message: `${emp?.name || o.employeeId} lembur ${o.hours}h (${o.status})`,
                time: toDateString(o.createdAt),
            });
        }

        activities.sort((a, b) => b.time.localeCompare(a.time));

        return NextResponse.json({
            serverWibNow: toWIBISOString(now),
            serverWibDate,
            summary: {
                totalEmployees: employees.length,
                activeToday: presentToday,
                lateToday,
                pendingLeaves,
                pendingLeavesForHr,
                pendingLeavesForManager,
                unacknowledgedManagerLeaves,
                pendingVisits,
                pendingOvertime,
                pendingOvertimeForHr,
                pendingOvertimeForManager,
                unacknowledgedManagerOvertime,
            },
            weeklyAttendance,
            departmentStats,
            monthlyOvertime,
            recentActivity: activities.slice(0, 10),
        }, { headers: { "Cache-Control": "no-store" } });
    } catch (err) {
        return serverErrorResponse("AnalyticsGET", err);
    }
}
