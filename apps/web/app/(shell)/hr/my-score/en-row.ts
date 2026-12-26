/**
 * ปุ่ม "ขอแก้ไข"/สถานะคำขอใต้รายการที่โดนหัก — row-actions.ts ประกอบเป็นภาษาไทย แปลตอนแสดงที่นี่ (TOR แถว 95)
 * แปลเฉพาะประโยคที่ระบบแต่งเอง · ชื่อคน ชื่อห้อง โน้ต และเหตุผลที่คนพิมพ์คงเดิม · ค่าที่ส่งกลับเซิร์ฟเวอร์ไม่แตะ
 */
import { enDateText } from "@/lib/en-date-text";
import type { RowActionSpec } from "./score-row-action";

const WORDS: Record<string, string> = {
  "🔒 ปิดรอบแล้ว · อนุมัติไม่ทัน": "🔒 Period closed · too late to approve",
  "คะแนนรอบนี้ไม่เปลี่ยน": "Points for this period stay the same",
  "⏳ รอพิจารณา": "⏳ Waiting for review",
  "❌ ไม่อนุมัติ": "❌ Rejected",
  "ส่งย้อนหลังแล้ว": "Late report sent",
  "ระบบกำลังคืนคะแนนให้ ภายในไม่กี่นาที": "Your points will be returned within a few minutes",
  "🔒 ไม่ส่งภายในกำหนด": "🔒 Not sent in time",
  "อนุมัติให้ส่งย้อนหลัง": "Approved to send late",
  "ไปส่งย้อนหลัง": "Send late report",
  "ยังไม่ได้ส่ง": "Not sent yet",
  "ไปส่งรีพอต": "Send report",
  "ยื่นใหม่ได้": "You can request again",
  "⏳ ยื่นแก้เวลาแล้ว": "⏳ Time correction requested",
  "✅ อนุมัติแก้เวลาแล้ว": "✅ Time correction approved",
  "ระบบกำลังคิดคะแนนวันนั้นใหม่": "That day's score is being recalculated",
  "❌ คำขอแก้เวลาไม่อนุมัติ": "❌ Time correction rejected",
};

const CATEGORY: Record<string, string> = {
  "ส่งงานเลยกำหนด": "Task submitted late",
  "หักคะแนนโดยหัวหน้า": "Deducted by manager",
  "ไม่ส่งรายงาน": "Report not sent",
  "ส่งรายงานสาย": "Report sent late",
  "ใบงานเกินกำหนด": "Work order overdue",
  "ไม่ทำบำรุงรักษาตามรอบ": "Scheduled maintenance missed",
  "บันทึกค่าใช้จ่ายเลยกำหนด": "Expense recorded late",
  "งาน PR/PO เกินกำหนด": "PR/PO task overdue",
  "มาสาย": "Late",
  "ขาดงาน": "Absent",
};

const APPROVER: Record<string, string> = {
  "คนสั่งงาน": "Task assigner",
  "คนเปิดใบงาน": "Work order opener",
  "คนสร้างแผน PM": "PM plan creator",
  "คนเปิดใบสั่งซื้อ": "Purchase order opener",
};

const REASONS: Record<string, string> = {
  "รออะไหล่ / ของมาช้า": "Waiting for parts / late delivery",
  "ช่างภายนอกเลื่อนนัด": "Contractor rescheduled",
  "ลูกบ้าน / ลูกค้าไม่สะดวกให้เข้า": "Resident / customer could not give access",
  "ฝนตก / สภาพอากาศ": "Rain / weather",
  "ระบบขัดข้อง / ตั้งกำหนดผิด": "System fault / wrong due date",
  "อื่น ๆ": "Other",
};

const pick = (map: Record<string, string>, text: string) => (Object.hasOwn(map, text) ? map[text]! : text);

const RULES: [RegExp, (m: RegExpExecArray) => string][] = [
  [/^รอ HR \/ (.+) · ต้องอนุมัติถึง (.+)$/, (m) => `Waiting for HR / ${m[1]} · approve by ${enDateText(m[2]!, true)}`],
  [/^(.+) · ต้องอนุมัติถึง (.+)$/, (m) => `${m[1]} · approve by ${enDateText(m[2]!, true)}`],
  [/^ส่งได้ถึง (.+) · ส่งแล้วได้คืน (\d+(?:\.\d+)?) คะแนน$/, (m) => `Send by ${enDateText(m[1]!, true)} · ${m[2]} points returned once sent`],
  [/^ห้องปิดรับวันนี้ (.+) น\. ถ้าไม่ส่งจะเปลี่ยนเป็นไม่ส่งรายงาน$/, (m) => `The room closes today at ${m[1]}. If not sent it becomes “Report not sent”`],
  [/^ส่งได้ถึงสิ้นวันนี้ ถ้าไม่ส่งจะเปลี่ยนเป็นไม่ส่งรายงาน$/, () => "Send by the end of today, or it becomes “Report not sent”"],
];

function sentence(text: string): string {
  if (Object.hasOwn(WORDS, text)) return WORDS[text]!;
  for (const [re, to] of RULES) {
    const m = re.exec(text);
    if (m) return to(m);
  }
  return text;
}

/** "ขอได้ถึง 25 ต.ค. 23:59" → "by 25 Oct 23:59" (หน้าต่างคำขอตัดคำว่า "ขอได้" ออกจากข้อความไทย — อังกฤษไม่มีคำนั้นให้ตัด) */
const deadlineEn = (text: string) => enDateText(text.replace(/^ขอได้ถึง /, "by "), true);

/** ชื่อหมวดคะแนน (PERFORMANCE_CATEGORIES) เป็นอังกฤษ — ใช้ฝั่ง server */
export const enCategory = (label: string) => pick(CATEGORY, label);

export function enRowSpec(spec: RowActionSpec): RowActionSpec {
  const open = spec.open;
  return {
    ...spec,
    ...(spec.status
      ? {
          status: {
            ...spec.status,
            text: sentence(spec.status.text),
            // ใบที่ไม่อนุมัติ: บรรทัดรองคือเหตุผลที่คนตัดสินพิมพ์ — ไม่แปล (ยกเว้นประโยคของระบบ)
            ...(spec.status.sub !== undefined ? { sub: sentence(spec.status.sub) } : {}),
          },
        }
      : {}),
    ...(spec.link ? { link: { ...spec.link, label: sentence(spec.link.label) } } : {}),
    ...(spec.deadline ? { deadline: deadlineEn(spec.deadline) } : {}),
    ...(open?.kind === "score"
      ? {
          open: {
            ...open,
            // ป้ายบนปุ่มเลือกเหตุผล — ค่าที่ส่งกลับยังเป็นคำไทยเดิมใน reasonTags
            reasonLabels: Object.fromEntries(open.reasonTags.map((t) => [t, pick(REASONS, t)])),
            label: pick(CATEGORY, open.label),
            // หัวข้อ = โน้ตของรายการ (ข้อมูล) เว้นแต่ไม่มีโน้ตจึงเป็นชื่อหมวด
            title: open.title === open.label ? pick(CATEGORY, open.title) : open.title,
            approverText: open.approverText.replace(/^(.+) \(หรือ (.+)\)$/, (_, role: string, ceo: string) => `${pick(APPROVER, role)} (or ${ceo})`),
          },
        }
      : {}),
    ...(open?.kind === "report"
      ? {
          open: {
            ...open,
            categoryLabel: pick(CATEGORY, open.categoryLabel),
            item: { ...open.item, ...(open.item.retroDeadlineText ? { retroDeadlineText: enDateText(open.item.retroDeadlineText, true) } : {}) },
          },
        }
      : {}),
    ...(open?.kind === "attendance" ? { open: { ...open, label: open.label.replace(/^(มาสาย|ขาดงาน)(?= · )/, (w) => pick(CATEGORY, w)) } } : {}),
  };
}
