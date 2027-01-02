/** ประวัติการใช้งานในหลังบ้าน — รูปแบบแถวและตัวกรองเดียวกันทุกโมดูล (ส่วนที่ไม่แตะฐานข้อมูล) */

export type LogSectionKey = "security" | "hr" | "maintenance" | "tasks";

export const LOG_SECTIONS: Record<LogSectionKey, { th: string; en: string }> = {
  security: { th: "การเข้าระบบ & สิทธิ์", en: "Sign-ins & permissions" },
  hr: { th: "ระบบบุคคล", en: "HR" },
  maintenance: { th: "แจ้งซ่อมบำรุง", en: "Maintenance" },
  tasks: { th: "งาน / Task", en: "Tasks" },
};

export interface LogChange {
  label: string;
  before: string | null;
  after: string | null;
}

export interface LogRow {
  id: string;
  /** ISO */
  at: string;
  who: string;
  /** ค่าที่ใช้กรอง "ประเภท" */
  type: string;
  /** ป้ายหมวด (ไทย — แปลตอนแสดง) */
  tag: string | null;
  text: string;
  detail: string | null;
  /** พนักงานที่ข้อมูลถูกแก้ (ระบบบุคคล) */
  target?: string | null;
  changes?: LogChange[];
  reason?: string | null;
  device?: string | null;
  href?: string | null;
  /** เลขที่เอกสาร/รหัสพนักงาน — ค้นได้ แม้ข้อความไม่ได้เขียนไว้ */
  code?: string | null;
}

export interface LogFilter {
  actor: string;
  type: string;
  target: string;
  q: string;
}

export function filterRows(rows: LogRow[], f: LogFilter): LogRow[] {
  const q = f.q.trim().toLowerCase();
  return rows.filter(
    (r) =>
      (!f.actor || r.who === f.actor) &&
      (!f.type || r.type === f.type) &&
      (!f.target || r.target === f.target) &&
      (!q || [r.who, r.tag, r.text, r.detail, r.target, r.reason, r.code, ...(r.changes ?? []).flatMap((c) => [c.label, c.before, c.after])].some((s) => s?.toLowerCase().includes(q))),
  );
}

/** ช่องใน CSV — กันบรรทัดใหม่ และสูตร Excel ที่ขึ้นต้นด้วย = + - @ */
export function csvCell(v: string | null | undefined): string {
  const s = (v ?? "").replace(/\r?\n/g, " ");
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

export interface TaskEntry {
  userId: string;
  privateTo?: string[];
}

/**
 * ใครเห็นบรรทัดไหนของประวัติงาน — กติกาเดียวกับหน้าในโมดูลงาน (report-task/activity-log)
 * เจ้าของเห็นทั้งหมด · หัวหน้าแผนกเห็นเฉพาะคนในแผนกที่ตัวเองเป็นหัวหน้า ไม่เห็นรายการของระบบ
 * และไม่เห็นงานส่วนตัวที่ตัวเองไม่ได้อยู่ในงาน · คนอื่นไม่เห็นอะไรเลย
 */
export function visibleTaskEntries<T extends TaskEntry>(
  entries: T[],
  viewer: { id: string; isOwner: boolean; headedDeptIds: ReadonlySet<string> },
  departmentOf: (userId: string) => string | undefined,
): T[] {
  if (viewer.isOwner) return entries;
  return entries.filter((e) => {
    if (e.userId === "system") return false;
    if (e.privateTo && !e.privateTo.includes(viewer.id)) return false;
    const dept = departmentOf(e.userId);
    return !!dept && viewer.headedDeptIds.has(dept);
  });
}
