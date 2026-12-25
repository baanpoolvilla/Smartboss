import "server-only";

import { callData } from "@/lib/data-api/call";
import type { FirstScreen } from "@/modules/report_task/lib/first-screen-types";

/** ปิดเป็นค่าเริ่มต้น: เปิดด้วย env FEED_FIRST_SCREEN=1 เท่านั้น */
export const firstScreenEnabled = () => process.env.FEED_FIRST_SCREEN === "1";

/**
 * จอแรกของหน้ารายงาน — เฉพาะลิงก์ที่มี ?topic= อย่างเดียว (โพสต์/ตัวกรอง/แท็บอื่นใช้โครงรอเดิม)
 * ห้องจาก URL ต้องผ่านกติกาเดียวกับหน้าจอ · พังตรงไหน = null (โครงรอเดิม)
 */
export async function firstScreenFor(params: Record<string, string | string[] | undefined>): Promise<FirstScreen | null> {
  if (!firstScreenEnabled()) return null;
  const topicId = params.topic;
  if (typeof topicId !== "string" || !topicId || Object.keys(params).length !== 1) return null;
  try {
    return await callData("reportFirstScreen", topicId);
  } catch (error) {
    console.warn("[first-screen]", error);
    return null;
  }
}
