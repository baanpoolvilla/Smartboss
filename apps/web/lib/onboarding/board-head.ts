import "server-only";
import { prisma } from "@smartboss/database";
import { readStore, writeStore } from "@/modules/report_task/lib/db/org-store";

/**
 * หัวหน้าแผนกของบอร์ดงาน — ที่เก็บคนละที่กับ core.department_heads (ดู modules/admin/data/departments.ts)
 * บอร์ดงานใช้ค่านี้ตัดสินว่าใครเห็น/ตรวจงานของแผนก และมีได้แผนกละคน
 * บริษัทที่สมัครเองตั้งทั้งสองที่พร้อมกันตอนยืนยันรายชื่อ · บริษัทอื่นไม่ผ่านไฟล์นี้
 */
const KEY = "department-overlay"; // ตรงกับ modules/report_task/lib/db/departments.ts
type Overlay = Record<string, { color?: string; headId?: string }>;

/** แผนก → หัวหน้าที่ยังใช้งานอยู่ */
export async function boardHeads(orgId: string): Promise<Map<string, { id: string; name: string }>> {
  const { data } = await readStore<Overlay>(orgId, KEY);
  const pairs = Object.entries(data ?? {}).flatMap(([dept, v]) => (v?.headId ? [[dept, v.headId] as const] : []));
  if (pairs.length === 0) return new Map();
  const users = new Map((await prisma.user.findMany({ where: { orgId, isActive: true, id: { in: pairs.map(([, id]) => id) } }, select: { id: true, name: true } })).map((u) => [u.id, u]));
  return new Map(pairs.flatMap(([dept, id]) => (users.has(id) ? [[dept, users.get(id)!] as const] : [])));
}

/** ตั้ง/ถอดคนเดียวในแผนกเดียว ค่าอื่นของแผนกไม่แตะ · false = แผนกนี้มีหัวหน้าคนอื่นอยู่แล้ว ไม่ทับให้ */
export async function setBoardHead(orgId: string, userId: string, departmentId: string, on: boolean, by: string): Promise<boolean> {
  for (let i = 0; i < 5; i++) {
    const { data, version } = await readStore<Overlay>(orgId, KEY);
    const { headId, ...rest } = data?.[departmentId] ?? {};
    if (!on && headId !== userId) return true;
    if (on) {
      if (headId === userId) return true;
      if (headId && (await prisma.user.count({ where: { orgId, id: headId, isActive: true } })) > 0) return false;
    }
    const next = { ...(data ?? {}), [departmentId]: on ? { ...rest, headId: userId } : rest };
    if ((await writeStore(orgId, KEY, next, version, by)).ok) return true;
  }
  throw new Error("department-overlay: write conflict");
}
