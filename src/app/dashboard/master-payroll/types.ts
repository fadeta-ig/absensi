import type { AttendancePenaltyConfig, AttendancePenaltyEmployeeOverride } from "@/lib/payrollPenalty";

export type MasterPayrollTab = "components" | "employees" | "penalty";

export interface PayrollComponentItem {
    id: string;
    name: string;
    type: "earning" | "deduction" | string;
    defaultAmount: number;
    isActive: boolean;
    description: string | null;
}

export interface EmployeePayrollComponentItem {
    id?: string;
    componentId: string;
    amount: number;
    component: {
        id: string;
        name: string;
        type: "earning" | "deduction" | string;
        defaultAmount: number;
        isActive: boolean;
    };
}

export interface EmployeePayrollRow {
    id: string;
    employeeId: string;
    name: string;
    department: string;
    division: string;
    position: string;
    shiftName: string;
    basicSalary: number;
    payrollComponents: EmployeePayrollComponentItem[];
    penaltyOverride: AttendancePenaltyEmployeeOverride | null;
}

export type PenaltyConfigState = AttendancePenaltyConfig;
