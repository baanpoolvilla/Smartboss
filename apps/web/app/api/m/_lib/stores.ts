/**
 * ให้ Mini App ใช้กติกาของหน้าเว็บ "ตัวเดียวกัน" — กติกาปิดงาน/ส่งรายงานอยู่ใน zustand store ฝั่งหน้าจอ
 * ที่นี่เรียก action ของ store นั้นบนเซิร์ฟเวอร์ แล้วบันทึกผ่าน route เดียวกับที่หน้าเว็บใช้ (PUT)
 *
 * ⚠ store เป็นของกลางทั้งโปรเซส: ฟังก์ชันในนี้ต้อง sync ล้วน (ใส่ข้อมูลบริษัท → สั่ง → คืนค่าเดิม จบในจังหวะเดียว)
 * ห้ามมี await ข้างใน ไม่งั้นข้อมูลข้ามบริษัทได้
 */
import "server-only";
import type { NextRequest } from "next/server";
import { isSuperAdmin, type OrgSession } from "@smartboss/auth";

import { listDepartmentsWithOverlay } from "@/modules/report_task/lib/db/departments";
import { listDirectory } from "@/modules/report_task/lib/db/employee-directory";
import { readStore } from "@/modules/report_task/lib/db/org-store";
import { withDirectory } from "@/modules/report_task/lib/directory";
import type { StoreDelta } from "@/modules/report_task/lib/store-delta";
import { PUT as putStore } from "@/app/api/report-task/store/[key]/route";
import { useActivityLogStore } from "@/modules/report_task/store/activity-log-store";
import { useIdentityStore } from "@/modules/report_task/store/identity-store";
import { useNotificationStore, type AppNotification } from "@/modules/report_task/store/notification-store";
import type { ActivityItem } from "@/modules/report_task/types";

export type Directory = Parameters<typeof withDirectory>[0];

export async function loadDirectory(session: OrgSession): Promise<Directory> {
  const [users, departments] = await Promise.all([listDirectory(session.orgId), listDepartmentsWithOverlay(session.orgId)]);
  // เหมือน report-task/layout.tsx: ผู้ดูแลระบบสูงสุดนับเป็นเจ้าของ
  return { users, departments, sessionOwnerId: isSuperAdmin(session) ? session.userId : null };
}

type AnyStore = { getState: () => object; setState: (s: never) => void };

/**
 * ใส่ข้อมูลเข้า store → เรียก action → เก็บผล → คืนค่า store เดิมเสมอ (แม้ action จะ throw)
 * คืนแจ้งเตือนและบันทึกกิจกรรมที่ action สร้าง ให้ผู้เรียกบันทึกหลังงานหลักบันทึกผ่านแล้ว
 */
export function runInStores<T>(
  dir: Directory,
  userId: string,
  seed: [AnyStore, object][],
  fn: () => T,
): { result: T; notifications: AppNotification[]; activity: ActivityItem[] } {
  const all: [AnyStore, object][] = [
    ...seed,
    [useNotificationStore, { notifications: [] }],
    [useActivityLogStore, { entries: [] }],
    [useIdentityStore, { viewingAsUserId: userId }],
  ];
  const before = all.map(([store]) => store.getState());
  try {
    return withDirectory(dir, () => {
      for (const [store, data] of all) store.setState(data as never);
      const result = fn();
      return {
        result,
        notifications: useNotificationStore.getState().notifications,
        activity: useActivityLogStore.getState().entries,
      };
    });
  } finally {
    all.forEach(([store], i) => store.setState(before[i] as never));
  }
}

/** PUT /api/report-task/store/{key} — ทางเดียวกับหน้าเว็บ (ตรวจรูปแบบรายงาน แจ้งเตือนสด คะแนน AI ฯลฯ อยู่ในนั้น) */
export function saveStore(key: string, data: unknown, expectedVersion: number | null): Promise<Response> {
  return sendStore(key, { data, expectedVersion });
}

/** ส่งเฉพาะส่วนที่เปลี่ยน (lib/store-delta.ts) — ทางเดียวกับที่เว็บใช้กับฟีดรายงานก้อนใหญ่ */
export function saveStorePatch(key: string, patch: StoreDelta, baseVersion: number): Promise<Response> {
  return sendStore(key, { patch, baseVersion });
}

function sendStore(key: string, body: object): Promise<Response> {
  const request = new Request("http://mini.local/api/report-task/store", { method: "PUT", body: JSON.stringify(body) });
  return putStore(request as NextRequest, { params: Promise.resolve({ key }) });
}

/** แจ้งเตือน (ต่อท้ายของเดิม) + บันทึกกิจกรรม — เรียกหลังงาน/โพสต์บันทึกผ่านแล้วเท่านั้น */
export async function saveSideEffects(orgId: string, notifications: AppNotification[], activity: ActivityItem[]): Promise<void> {
  try {
    if (notifications.length) await saveStore("notifications", notifications, null);
    if (activity.length) {
      for (let attempt = 0; attempt < 4; attempt++) {
        const current = await readStore<ActivityItem[]>(orgId, "activity-log");
        const merged = [...activity, ...(current.data ?? [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 1000);
        if ((await saveStore("activity-log", merged, current.version || null)).status !== 409) break;
      }
    }
  } catch (error) {
    // ของหลักบันทึกแล้ว — แจ้งเตือน/ประวัติพลาดต้องไม่บอกผู้ใช้ว่าไม่สำเร็จ (จะกดซ้ำ)
    console.error("[m] side effects failed", error);
  }
}
