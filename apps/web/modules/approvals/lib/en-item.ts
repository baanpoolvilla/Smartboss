/**
 * หัวข้อ/รายละเอียดของรายการรออนุมัติ (data/pending.ts) → อังกฤษตอนแสดงเท่านั้น (TOR แถว 95)
 * จับเฉพาะส่วนที่ระบบประกอบเองตรงหัว/ท้ายข้อความ — ชื่องาน เหตุผล และชื่อคนที่ผู้ใช้พิมพ์คงเดิม
 */
import { enDateText } from "@/lib/en-date-text";

/** ยาวกว่าอยู่ก่อน เมื่อขึ้นต้นเหมือนกัน */
const TITLES: [string, string][] = [
  ["ขอแก้เวลา (รอคนที่ 2)", "Time correction (waiting for second approver)"],
  ["ขอแก้เวลา", "Time correction"],
  ["OT จากเวลาสแกน", "OT from scan times"],
  ["ขอแก้คะแนน: ", "Score correction: "],
  ["ขอส่งรายงานย้อนหลัง", "Late report submission"],
  ["ขอยกเลิกการหักคะแนนรายงาน", "Cancel a report point deduction"],
  ["ขอเติมเงินสดย่อย", "Petty cash top-up"],
  ["ตรวจเงินสดย่อยที่ซื้อของเอง · ", "Check petty cash self-purchase · "],
  ["ตรวจงาน ", "Check work: "],
  ["ขอเลื่อนบันทึกค่าใช้จ่าย ", "Postpone recording the cost: "],
  ["ขอเลื่อนกำหนดส่งงาน ", "New task due date: "],
  ["ขอเลื่อนกำหนดส่ง ", "New due date: "],
  ["ขอเลื่อนกำหนด ", "New due date: "],
  ["PR ฉุกเฉิน ", "Urgent PR "],
  ["เงินเดือนงวด ", "Payroll "],
  ["ลงเวลาผิดปกติ รอตรวจ", "Unusual clock-in to check"],
  ["PM ค้างหลายรอบ: ", "PM rounds overdue: "],
  ["คำขอแก้โฆษณา ", "Ad change request "],
];

const DAY = "\\d{1,2} (?:ม\\.ค\\.|ก\\.พ\\.|มี\\.ค\\.|เม\\.ย\\.|พ\\.ค\\.|มิ\\.ย\\.|ก\\.ค\\.|ส\\.ค\\.|ก\\.ย\\.|ต\\.ค\\.|พ\\.ย\\.|ธ\\.ค\\.)";
const LEADING_DATE = new RegExp(`^(ขอเป็น )?(${DAY}(?: – ${DAY})?)(?= · |$)`);

export function enApprovalTitle(title: string, en: boolean): string {
  if (!en) return title;
  const hit = TITLES.find(([th]) => title.startsWith(th));
  return hit ? hit[1] + title.slice(hit[0].length) : title;
}

export function enApprovalDetail(detail: string, en: boolean): string {
  if (!en) return detail;
  return detail
    .replace(LEADING_DATE, (_, ask: string | undefined, days: string) => `${ask ? "New date: " : ""}${enDateText(days, true)}`)
    .replace(/ · ตรวจพบ (\d+) ชม\. (\d+) นาที$/, " · $1 h $2 min found")
    .replace(/^คืน (\d+(?:\.\d+)?) คะแนน(?= · |$)/, "Return $1 points")
    .replace(/ · เลยเวลาตัดรอบแล้ว$/, " · past the cut-off")
    .replace(/ · ภายใน (\d{1,2} \S+ \d{1,2}:\d{2})$/, (_, when: string) => ` · by ${enDateText(when, true)}`)
    .replace(/^ค้าง (\d+) รอบ$/, "$1 rounds overdue")
    .replace(/^ยื่นโดย /, "Filed by ")
    .replace(/^ยังไม่มียอด — ใส่ยอดที่หน้าใบก่อน$/, "No amount yet — enter it on the request page first");
}
