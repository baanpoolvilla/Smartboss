import { useDepartmentStore } from "@/modules/report_task/store/department-store";
import { useEmployeeStore } from "@/modules/report_task/store/employee-store";

/** รายชื่อพนักงานและแผนกจริงโหลดครบแล้ว — ก่อนหน้านั้น canManage() ยังเชื่อไม่ได้ */
export function useDirectoryReady(): boolean {
  const employeesLoaded = useEmployeeStore((s) => s.loaded);
  const departmentsLoaded = useDepartmentStore((s) => s.loaded);
  return employeesLoaded && departmentsLoaded;
}
