/**
 * ใครตรวจงานได้ — ฝั่งเซิร์ฟเวอร์ของ canReviewTaskRecord (report_task/lib/permissions.ts)
 * ตัวเดิมอ่านแผนก/เจ้าของจาก store ฝั่งเบราว์เซอร์ จึงเรียกจากเซิร์ฟเวอร์ไม่ได้ · แก้กติกาที่นั่นต้องแก้ที่นี่ด้วย
 */
export interface ReviewFacts {
  userId: string;
  superAdmin: boolean;
  owner: boolean;
  settings: { headsCanReview: boolean; extraReviewerIds: string[] };
  departments: { id: string; headId?: string | null }[];
}

export function canReviewTaskHere(task: { departmentIds?: (string | undefined)[]; assignedById?: string; assigneeIds?: string[] }, f: ReviewFacts): boolean {
  const assignees = task.assigneeIds ?? [];
  if (f.settings.extraReviewerIds.includes(f.userId) || f.superAdmin) return true;
  if (task.assignedById === f.userId && !assignees.includes(f.userId)) return true;
  const depts = new Set((task.departmentIds ?? []).filter(Boolean));
  if (f.settings.headsCanReview && f.departments.some((d) => d.headId === f.userId && depts.has(d.id))) return true;
  if (!f.owner) return false;
  if (task.assignedById === f.userId) return true;
  const someoneElse =
    (!!task.assignedById && !assignees.includes(task.assignedById)) ||
    f.settings.extraReviewerIds.length > 0 ||
    (f.settings.headsCanReview && f.departments.some((d) => depts.has(d.id) && !!d.headId));
  return !someoneElse;
}
