/**
 * ใครเขียนคีย์ "ตั้งค่าของบริษัท" ได้ — กติกาเดียวกับที่หน้าตั้งค่าใช้ซ่อนปุ่ม (settings/page.tsx, permissions.ts)
 * แต่บังคับที่เซิร์ฟเวอร์: เดิมพนักงานคนไหนก็ยิง PUT ตั้งตัวเองเป็นเจ้าของบริษัทได้ (TOR แถว 31)
 *
 * คีย์ที่ไม่อยู่ในนี้ = ทุกคนในบริษัทเขียนได้ตามเดิม (ฟีด ประชุม โปรเจกต์ แท็ก หมวดงาน วันหยุดประจำของตัวเอง ฯลฯ)
 */
type Rule =
  /** เซิร์ฟเวอร์เขียนเองเท่านั้น ไม่มีหน้าจอไหนส่งมา */
  | { kind: "server" }
  | { kind: "owner" }
  /** เจ้าของ หรือคนที่เจ้าของมอบสิทธิ์หัวข้อนี้ (settings-access) */
  | { kind: "section"; section: string; headsToo?: boolean };

const OWNER: Rule = { kind: "owner" };

export const STORE_WRITE_RULES: Readonly<Record<string, Rule>> = {
  "employee-profiles": { kind: "server" },
  "reminder-sent-log": { kind: "server" },
  employees: OWNER,
  departments: OWNER,
  "settings-access": OWNER,
  "reminder-settings": OWNER,
  "report-penalty-settings": OWNER,
  "report-penalty-enabled-since": OWNER,
  "report-penalty-grace-days": OWNER,
  "report-early-submit-days": OWNER,
  stickers: { kind: "section", section: "stickers" },
  "penalty-settings": { kind: "section", section: "stickers" }, // บันทึกพร้อมสติกเกอร์ในหน้าเดียวกัน
  "task-review-settings": { kind: "section", section: "taskReview" },
  "issue-desk-config": { kind: "section", section: "issueDesk" },
  "leave-types": { kind: "section", section: "leaveTypes" },
  // หัวหน้าแผนกตั้งจำนวนรูปต่อโพสต์ได้จากแท็บ "ห้อง Report"
  "attachment-settings": { kind: "section", section: "attachments", headsToo: true },
};

export interface StoreWriter {
  isOwner: boolean;
  isDepartmentHead: boolean;
  sections: readonly string[];
}

export function mayWriteStore(key: string, who: StoreWriter): boolean {
  const rule = Object.prototype.hasOwnProperty.call(STORE_WRITE_RULES, key) ? STORE_WRITE_RULES[key] : undefined;
  if (!rule) return true;
  if (rule.kind === "server") return false;
  if (who.isOwner) return true;
  if (rule.kind === "owner") return false;
  return who.sections.includes(rule.section) || (rule.headsToo === true && who.isDepartmentHead);
}
