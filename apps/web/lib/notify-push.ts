import "server-only";

import { randomUUID } from "node:crypto";

import { publishToUsers } from "@/lib/realtime/server";
import { queuedWebPush } from "@/lib/queue";

/**
 * ประกาศแจ้งเตือนใหม่ของ "ทุกโมดูล" ให้ผู้รับรู้ทันที — ใช้คู่กับการบันทึกลงกระดิ่งเสมอ
 * (กระดิ่งยังเป็นที่เก็บหลัก ตัวนี้แค่ทำให้เด้ง/มีเสียง)
 *
 *  - กำลังดูเว็บอยู่ → ส่งทางท่อสด ({ type: "notify.new" }) หน้าเว็บเล่นเสียง + เด้งกล่อง +
 *    รีเฟรชกระดิ่ง (components/shell/system-notify.tsx)
 *  - เครื่องอื่นของคนเดียวกันที่ไม่ได้ดูหน้าจอ (ปิดเว็บ/ย่อ/ล็อกจอ) → Web Push พร้อมเสียงของเครื่อง
 *    (ตัดสินรายเครื่องใน sendWebPush — ดูในคอมอยู่ มือถือก็ยังเด้ง)
 *
 * ไม่ throw — แจ้งเตือนเด้งพลาดต้องไม่ทำให้งานหลัก (บันทึกใบงาน/อนุมัติลา ฯลฯ) พลาดตาม
 */
export async function announceNotification(
  orgId: string,
  userIds: string[],
  input: { title: string; body?: string | null; url?: string | null; tag?: string }
): Promise<void> {
  const ids = Array.from(new Set(userIds.filter(Boolean)));
  if (ids.length === 0) return;
  try {
    const url = input.url ?? "/notifications";
    // รหัสเดียวกันทั้งสองทาง — เพิ่งย่อแอป หน้าเว็บกับ Web Push เด้งพร้อมกันได้ เครื่องจะทับเป็นอันเดียว
    const tag = input.tag ?? `n-${randomUUID()}`;
    publishToUsers(ids, { type: "notify.new", title: input.title, body: input.body ?? "", url, tag });
    await queuedWebPush({ orgId, userIds: ids, payload: { title: input.title, body: input.body ?? undefined, url, tag } });
  } catch (err) {
    console.error("[notify-push] announce failed", err);
  }
}
