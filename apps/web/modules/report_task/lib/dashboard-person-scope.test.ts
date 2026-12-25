import { beforeEach, describe, expect, it } from "vitest";
import { forcedPersonId } from "@/modules/report_task/lib/dashboard-person-scope";
import { canManage } from "@/modules/report_task/lib/directory";
import { useDepartmentStore } from "@/modules/report_task/store/department-store";
import { useEmployeeStore } from "@/modules/report_task/store/employee-store";
import type { Department, User } from "@/modules/report_task/types";

const user = (id: string, isOwner = false) => ({ id, name: id, departmentId: "d1", isOwner }) as unknown as User;

/** รอบเดียวกับ effect ใน DashboardFilters — อ่านจาก store จริง */
function run(viewerId: string, personId: string) {
  const directoryReady = useEmployeeStore.getState().loaded && useDepartmentStore.getState().loaded;
  return forcedPersonId({ directoryReady, canPickPerson: canManage(viewerId), personId, viewerId }) ?? personId;
}

const loadEmployees = () => useEmployeeStore.getState().setEmployees([user("ceo", true), user("head"), user("staff")]);
const loadDepartments = () =>
  useDepartmentStore.getState().setDepartments([{ id: "d1", name: "หนึ่ง", headId: "head" }] as unknown as Department[]);

describe("เปิดหน้าภาพรวมตรง ๆ (รายชื่อยังไม่โหลด)", () => {
  beforeEach(() => {
    useEmployeeStore.setState({ employees: [], loaded: false });
    useDepartmentStore.setState({ departments: [], loaded: false });
  });

  it("ผู้บริหารยังเห็นทุกคนหลังโหลดเสร็จ", () => {
    let personId = run("ceo", "all");
    loadDepartments();
    personId = run("ceo", personId);
    loadEmployees();
    expect(run("ceo", personId)).toBe("all");
  });

  it("หัวหน้าแผนกไม่ถูกล็อกเป็นตัวเอง แม้แผนกมาช้ากว่ารายชื่อ", () => {
    loadEmployees();
    const personId = run("head", "all");
    loadDepartments();
    expect(run("head", personId)).toBe("all");
  });

  it("พนักงานทั่วไปถูกล็อกเป็นตัวเองเมื่อโหลดครบ", () => {
    loadEmployees();
    loadDepartments();
    expect(run("staff", "all")).toBe("staff");
  });

  it("ผู้บริหารเลือก 'ของฉัน' แล้วไม่ถูกเปลี่ยนกลับ", () => {
    loadEmployees();
    loadDepartments();
    expect(run("ceo", "ceo")).toBe("ceo");
  });
});
