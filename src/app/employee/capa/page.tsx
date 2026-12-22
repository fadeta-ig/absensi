import { redirect } from "next/navigation";

export default function EmployeeCapaRedirectPage() {
    redirect("/employee/my-tasks?view=capa");
}
