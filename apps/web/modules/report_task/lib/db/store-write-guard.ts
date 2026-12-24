import "server-only";
import { isDeepStrictEqual } from "node:util";
import { isSuperAdmin, type OrgSession } from "@smartboss/auth";

import { STORE_WRITE_RULES, mayWriteStore } from "@/modules/report_task/lib/store-write-policy";
import { listDepartmentsWithOverlay } from "./departments";
import { directoryOwnerIds } from "./employee-directory";
import { readStore } from "./org-store";

/** ok = เขียนได้ · same = ไม่มีสิทธิ์ แต่ค่าที่ส่งมาเท่าของเดิม (หน้าจอส่งกลับเอง) ตอบสำเร็จโดยไม่เขียน · denied = ปฏิเสธ */
export type StoreWriteCheck = { result: "ok" } | { result: "same"; version: number } | { result: "denied" };

export async function checkStoreWrite(session: OrgSession, key: string, data: unknown): Promise<StoreWriteCheck> {
  if (!Object.prototype.hasOwnProperty.call(STORE_WRITE_RULES, key)) return { result: "ok" };
  const { orgId, userId } = session;

  const owners = await directoryOwnerIds(orgId);
  const isOwner = isSuperAdmin(session) || owners.has(userId);
  // เจ้าของไม่ต้องอ่านต่อ
  const [grants, departments] = isOwner
    ? [null, []]
    : await Promise.all([readStore<Record<string, unknown>>(orgId, "settings-access"), listDepartmentsWithOverlay(orgId)]);
  const mine = grants?.data?.[userId];
  if (
    mayWriteStore(key, {
      isOwner,
      isDepartmentHead: departments.some((d) => d.headId === userId),
      sections: Array.isArray(mine) ? mine.filter((s): s is string => typeof s === "string") : [],
    })
  ) {
    return { result: "ok" };
  }

  // หน้าจอของคนทั่วไปส่งรายชื่อที่เพิ่งโหลดกลับมาเองได้ — ไม่มีอะไรเปลี่ยนก็ไม่ต้องขึ้นเตือน
  if (key === "employees") {
    const same =
      Array.isArray(data) && data.every((u) => !!u && typeof u === "object" && (u.isOwner === true) === owners.has(String(u.id)));
    return same ? { result: "same", version: 1 } : { result: "denied" };
  }
  if (key === "departments") {
    const headOf = new Map(departments.map((d) => [d.id, d.headId]));
    const same =
      Array.isArray(data) &&
      data.every((d) => !!d && typeof d === "object" && (!headOf.has(d.id) || (d.headId ?? "") === headOf.get(d.id)));
    return same ? { result: "same", version: 1 } : { result: "denied" };
  }
  const current = await readStore<unknown>(orgId, key);
  return isDeepStrictEqual(current.data, data) ? { result: "same", version: current.version } : { result: "denied" };
}
