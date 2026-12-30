import type { Department, User } from "@/modules/report_task/types";
import { useDepartmentStore } from "@/modules/report_task/store/department-store";
import { useEmployeeStore } from "@/modules/report_task/store/employee-store";

// `departments`/`users` are live views over useDepartmentStore/useEmployeeStore
// (the real, owner-editable, server-synced org data — see
// components/shared/org-settings-panel.tsx), not static data. A Proxy
// forwards every array access (`.map`, `.find`, `.some`, `.length`, ...) to
// `.getState()` on each read, so every call site below (and every other file
// in the app that does `departments.map(...)` / `users.find(...)`) always
// sees current data with no refactor needed at any call site. The one thing
// this does NOT do is force a React re-render purely because the store
// changed elsewhere; components that need that (the org settings panel, the
// identity switcher) read the store's hook directly instead.
function liveArrayProxy<T>(getLive: () => T[]): T[] {
  return new Proxy([] as T[], {
    get: (_target, prop, receiver) => Reflect.get(getLive(), prop, receiver),
    // `map`/`filter`/`some`/`forEach`/etc. all call HasProperty on each index
    // before reading it (to skip holes in sparse arrays) — without this trap
    // that check falls through to the permanently-empty dummy target, so
    // every index reads as "missing" and those methods silently no-op.
    has: (_target, prop) => Reflect.has(getLive(), prop),
  });
}

/**
 * ใช้รายชื่อ/แผนกชุดที่ส่งมาแทน store ชั่วคราว — สำหรับเซิร์ฟเวอร์นับเลขบนไอคอนหน้าหลักด้วยสูตรเดียวกับหน้าจอ
 * (app/api/report-task/home-badge) โดยไม่ต้องเขียนสูตรสิทธิ์ซ้ำอีกชุด
 *
 * ปลอดภัยข้ามบริษัทเพราะ `fn` ต้องเป็นงาน sync ล้วน (ห้าม await) — ตั้งค่า → คำนวณ → คืนค่าเดิม จบในจังหวะเดียว
 * ไม่มีคำขออื่นแทรกได้ · ไม่ได้เรียก = ทุกอย่างอ่านจาก store เหมือนเดิม
 */
let override: { users: User[]; departments: Department[]; sessionOwnerId: string | null } | null = null;
export function withDirectory<T>(dir: { users: User[]; departments: Department[]; sessionOwnerId: string | null }, fn: () => T): T {
  const prev = override;
  override = dir;
  try {
    const out = fn();
    if (out instanceof Promise) throw new Error("withDirectory: fn ต้องเป็น sync");
    return out;
  } finally {
    override = prev;
  }
}

export const departments: Department[] = liveArrayProxy(() => override?.departments ?? useDepartmentStore.getState().departments);
export const users: User[] = liveArrayProxy(() => override?.users ?? useEmployeeStore.getState().employees);

/**
 * คนที่เลือกมอบหมายได้ — ไม่รวมคนงาน (ผู้ใช้ 30/12/2569 "คนงานแค่สแกนนิ้ว เลือกได้เฉพาะ OT")
 * ใช้กับตัวเลือกคนเท่านั้น การแสดงชื่อ/สิทธิ์/ห้องรีพอตยังใช้ `users` ตามเดิม
 * `keep` = คนที่ถูกเลือกไว้อยู่แล้ว ต้องยังเห็นเพื่อเอาออกได้และไม่หายเงียบ ๆ
 */
export function assignableUsers(keep: readonly string[] = []): User[] {
  return users.filter((u) => !u.isWorker || keep.includes(u.id));
}
export function getUser(id: string) {
  return users.find((u) => u.id === id);
}
/**
 * Name to show for a person id, even when they no longer resolve — e.g. an
 * account deactivated at /admin drops out of `users` immediately (see
 * employee-directory.ts's `isActive: true` filter) while old tasks/reports
 * still reference their id, so a plain `getUser(id)?.name ?? id` leaks the
 * raw database UUID into the UI. Every display site should call this
 * instead of inventing its own `?? id` fallback.
 */
export function displayName(id: string): string {
  return getUser(id)?.name ?? "พนักงานที่ปิดการใช้งานแล้ว";
}
export function getDepartment(id: string) {
  return departments.find((d) => d.id === id);
}
export function isDepartmentHead(userId: string) {
  return departments.some((d) => d.headId === userId);
}
/**
 * คนที่ล็อกอินอยู่เป็น "ผู้ดูแลระบบสูงสุด" (role SUPER_ADMIN — ตั้งจาก report-task-scaffold) ⇒ เห็นทุกอย่างเสมอ
 * บัญชีนี้อาจไม่อยู่ในรายชื่อพนักงานของบริษัทที่เปิดดูอยู่ (listDirectory) หรืออยู่แต่ช่อง "เจ้าของบริษัท" ถูกปิด
 * — เดิมบอร์ดงานไม่เห็นสักงาน ทั้งที่ใบงาน/สั่งซื้อเห็นครบ ("มันต้องเห็นหมดงานใบงานสั่งซื้อ")
 *
 * ADMIN/CEO ไม่ผ่านทางนี้ — ใช้ช่อง "เจ้าของบริษัท" ในรายชื่อพนักงานตามเดิม (ค่าเริ่มต้นตาม role ปิดรายคนได้)
 * เคยเอา ADMIN มารวมด้วย ทำให้ IT (ADMIN ที่ตั้งให้เห็นแค่งานตัวเอง) เห็นงานทุกคน
 */
let sessionOwnerIdValue: string | null = null;
function currentSessionOwner(): string | null {
  return override ? override.sessionOwnerId : sessionOwnerIdValue;
}
export function setSessionOwner(userId: string | null) {
  sessionOwnerIdValue = userId;
}
/** บัญชี "ผู้ดูแลระบบสูงสุด" (role SUPER_ADMIN) ที่ล็อกอินอยู่ — ไม่รวม CEO/ADMIN ที่ติ๊ก "เจ้าของบริษัท" */
export function isSessionSuperAdmin(userId: string) {
  const sessionOwnerId = currentSessionOwner();
  return sessionOwnerId !== null && userId === sessionOwnerId;
}
export function isOwner(userId: string) {
  const sessionOwnerId = currentSessionOwner();
  return (sessionOwnerId !== null && userId === sessionOwnerId) || getUser(userId)?.isOwner === true;
}
/** Anyone with manager-level UI access — a department head or the company-wide owner. */
export function canManage(userId: string) {
  return isDepartmentHead(userId) || isOwner(userId);
}
/** Departments this user heads — the "own only" boundary reused by every scoped view below. */
export function headedDepartmentIds(userId: string): Set<string> {
  return new Set(departments.filter((d) => d.headId === userId).map((d) => d.id));
}
/**
 * Departments a viewer has rights to see: the owner sees the whole company,
 * a department head sees only the department(s) they head, everyone else
 * sees none (dashboard/workload/activity-log gate this view to managers
 * anyway — the Task Board is the one surface where a regular staffer still
 * needs *something* pickable, so it layers its own self-only fallback on top
 * instead of relying on this returning something for them).
 */
export function scopedDepartments(userId: string): Department[] {
  if (isOwner(userId)) return [...departments];
  const headed = headedDepartmentIds(userId);
  return departments.filter((d) => headed.has(d.id));
}
/** Same scope as {@link scopedDepartments}, but the people inside it. */
export function scopedUsers(userId: string): User[] {
  if (isOwner(userId)) return [...users];
  const headed = headedDepartmentIds(userId);
  return users.filter((u) => headed.has(u.departmentId));
}
/**
 * ใครเห็น "สิ่งที่ต้องทำ" ของใคร — ของตัวเองเสมอ · เจ้าของบริษัทเห็นทุกคน · หัวหน้าเห็นคนในแผนกที่ดูแล
 * พนักงานทั่วไปเห็นแค่ของตัวเอง (กติกาเดียวกับงานบนปฏิทิน — เจ้าของงานตัดสิน 2026-10-07:
 * เดิมกด "ทั้งหมด" แล้วทุกคนเห็นสิ่งที่ต้องทำของทุกคน ทั้งที่เป็นรายการส่วนตัว)
 */
export function canSeeTodoOf(viewerId: string, ownerId: string): boolean {
  return viewerId === ownerId || scopedUsers(viewerId).some((u) => u.id === ownerId);
}
export function headOfDepartment(departmentId: string) {
  const dept = departments.find((d) => d.id === departmentId);
  return dept ? dept.headId : users[0]?.id;
}
/** Unique departments covered by a set of users — a task's departments follow its assignees. */
export function departmentIdsOf(userIds: string[]): string[] {
  const set = new Set<string>();
  for (const id of userIds) {
    const dep = users.find((u) => u.id === id)?.departmentId;
    if (dep) set.add(dep);
  }
  return [...set];
}
