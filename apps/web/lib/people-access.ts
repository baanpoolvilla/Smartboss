import "server-only";

import { mapSmartbossRoles, SYSTEM_ROLE_PERMISSIONS } from "@workforce/domain";

import { wfFetch } from "@/modules/hr/lib/api";

const TTL_MS = 5 * 60_000;
const known = new Map<string, { blocked: boolean; at: number }>();

/**
 * true = เปิดหน้า "พนักงาน" แล้วจะเจอแค่ "ไม่มีสิทธิ์" — ใช้ซ่อนปุ่มบนแถบล่างมือถือเท่านั้น ไม่ได้เปลี่ยนสิทธิ์ใคร
 * ถามระบบบุคคลเอง (บริษัทแก้สิทธิ์ของบทบาทได้) เฉพาะคนที่ค่าตั้งต้นของบทบาทไม่มีสิทธิ์ · ถามไม่ได้ = ไม่ซ่อน
 */
export async function peopleListBlocked(user: { id: string; roles: string[]; permissions: string[] }): Promise<boolean> {
  const byDefault = mapSmartbossRoles(user).some((role) => SYSTEM_ROLE_PERMISSIONS[role].includes("workforce.people.read"));
  if (byDefault) return false;
  const hit = known.get(user.id);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.blocked;
  try {
    const me = await Promise.race([
      wfFetch<{ permissions: string[] }>("/me"),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), 1500)),
    ]);
    const blocked = !me.permissions.includes("workforce.people.read");
    if (known.size > 5000) known.clear();
    known.set(user.id, { blocked, at: Date.now() });
    return blocked;
  } catch {
    return false;
  }
}
