import type { ReportPost } from "@/modules/report_task/store/report-feed-store";

/** โพสต์ที่มีบรรทัดเกินนี้ย่อไว้ก่อน ("ดูเพิ่มเติม") */
export const LONG_POST_BULLET_THRESHOLD = 8;

/** ตัดตามจำนวนบรรทัดรวม ไม่ใช่จำนวนหัวข้อ — การ์ดโพสต์กับจอแรกของเซิร์ฟเวอร์ใช้ตัวเดียวกัน */
export function clampSections(sections: ReportPost["sections"], max: number = LONG_POST_BULLET_THRESHOLD): ReportPost["sections"] {
  let remaining = max;
  const result: ReportPost["sections"] = [];
  for (const s of sections) {
    if (remaining <= 0) break;
    if (s.bullets.length <= remaining) {
      result.push(s);
      remaining -= s.bullets.length;
    } else {
      result.push({ ...s, bullets: s.bullets.slice(0, remaining) });
      remaining = 0;
    }
  }
  return result;
}
