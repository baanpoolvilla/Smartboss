import type { PendingGroup, PendingItem } from "../data/types";

/** ค่าในช่องเลือกที่แปลว่า "ไม่ระบุ" (รายการที่ไม่มีคน/ไม่มีแผนก) */
export const NONE = "none";

export interface PendingFilter {
  type: string;
  person: string;
  dept: string;
}

export const personKey = (i: PendingItem): string => i.personId ?? (i.employmentId ? `e:${i.employmentId}` : NONE);
export const deptKey = (i: PendingItem): string => i.departmentId ?? NONE;

export const isFiltering = (f: PendingFilter): boolean => !!(f.type || f.person || f.dept);

/** กรองคิว · หัวข้อที่โหลดไม่สำเร็จแสดงเสมอ (ไม่งั้นคนอนุมัติเข้าใจว่าไม่มีเรื่องค้าง) */
export function filterPending(groups: PendingGroup[], f: PendingFilter): PendingGroup[] {
  return groups.flatMap((g) => {
    if (g.failed) return [g];
    if (f.type && g.key !== f.type) return [];
    const items = g.items.filter((i) => (!f.person || personKey(i) === f.person) && (!f.dept || deptKey(i) === f.dept));
    return items.length ? [{ ...g, items }] : [];
  });
}

/** ตัวเลือกคน/แผนกจากรายการที่ค้างจริง — ค่าว่าง = ไม่ระบุ อยู่ท้ายรายการ */
export function filterOptions(groups: PendingGroup[], noneLabel: string) {
  const people = new Map<string, Set<string>>();
  const depts = new Map<string, string>();
  for (const item of groups.flatMap((g) => g.items)) {
    const p = personKey(item);
    const d = deptKey(item);
    const names = people.get(p) ?? new Set(p !== NONE && item.personName ? [item.personName] : []);
    people.set(p, names.add(p === NONE ? noneLabel : item.who));
    depts.set(d, d === NONE ? noneLabel : (item.department ?? noneLabel));
  }
  const sorted = (m: Map<string, string>) =>
    [...m].map(([value, label]) => ({ value, label })).sort((a, b) => Number(a.value === NONE) - Number(b.value === NONE) || a.label.localeCompare(b.label, "th"));
  // ชื่อบัญชีขึ้นก่อน ชื่อในทะเบียนที่ต่างกันอยู่ในวงเล็บ (หาเจอด้วยชื่อที่เห็นบนรายการ)
  const labels = new Map([...people].map(([key, names]) => {
    const [first, ...rest] = [...names];
    return [key, rest.length ? `${first} (${rest.join(", ")})` : first!];
  }));
  return { people: sorted(labels), depts: sorted(depts) };
}

/** จำนวนรายการทั้งหมด — null = มีหัวข้อที่โหลดไม่สำเร็จ จึงบอกตัวเลขแน่นอนไม่ได้ */
export function pendingTotal(groups: PendingGroup[]): number | null {
  return groups.some((g) => g.failed) ? null : groups.reduce((n, g) => n + g.items.length, 0);
}
