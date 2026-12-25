import "server-only";

import { callData } from "@/lib/data-api/call";
import type { FirstScreen } from "@/modules/report_task/lib/first-screen-types";

/** ปิดเป็นค่าเริ่มต้น: เปิดด้วย env FEED_FIRST_SCREEN=1 เท่านั้น */
export const firstScreenEnabled = () => process.env.FEED_FIRST_SCREEN === "1";

/**
 * จอแรกของหน้ารายงาน — ลิงก์ ?topic= อย่างเดียว หรือลิงก์เปล่า (โพสต์/ตัวกรอง/แท็บอื่นใช้โครงรอเดิม)
 * ห้องจาก URL ต้องผ่านกติกาเดียวกับหน้าจอ · พังตรงไหน = null (โครงรอเดิม)
 */
export async function firstScreenFor(params: Record<string, string | string[] | undefined>, lastRoom?: string): Promise<FirstScreen | null> {
  if (!firstScreenEnabled()) return null;
  const keys = Object.keys(params).length;
  const topicId = params.topic;
  const bare = keys === 0;
  if (!bare && (keys !== 1 || typeof topicId !== "string" || !topicId)) return null;
  if (bare && lastRoom === "-") return null; // ค้างอยู่ที่มุมมองรวม
  try {
    return await callData("reportFirstScreen", bare ? (lastRoom ?? "") : (topicId as string), bare);
  } catch (error) {
    console.warn("[first-screen]", error);
    return null;
  }
}
