/**
 * ข้อความวันที่ที่ฝั่งเซิร์ฟเวอร์ประกอบมาเป็นไทยแล้ว → อังกฤษตอนแสดงเท่านั้น (TOR แถว 95)
 * ใช้กับป้ายวันที่ล้วน ๆ ห้ามใช้กับข้อความที่ผู้ใช้พิมพ์ และห้ามเอาผลลัพธ์ไปเก็บหรือส่งต่อ
 */
const TH_MONTHS = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const EN_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DATE = new RegExp(`(\\d{1,2}) (${TH_MONTHS.map((m) => m.replace(/\./g, "\\.")).join("|")})(?: (\\d{2,4}))?`, "g");

export function enDateText(text: string, en: boolean): string {
  if (!en) return text;
  return text
    .replace(DATE, (_, d: string, month: string, year?: string) => {
      // ปีสี่หลักจาก th-TH เป็น พ.ศ.
      const y = year && Number(year) > 2400 ? String(Number(year) - 543) : year;
      return `${d} ${EN_MONTHS[TH_MONTHS.indexOf(month)]}${y ? ` ${y}` : ""}`;
    })
    .replace(/^ภายใน /, "by ")
    .replace(/(\d{1,2}:\d{2}) น\./g, "$1");
}

const TH_WEEKDAYS = ["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"];
const EN_WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "ทุกวัน · ก่อน 09:00 น." ของรอบส่งรายงาน (lib/server/my-work-overview.ts) → อังกฤษตอนแสดงเท่านั้น */
export function enRoundWhen(text: string, en: boolean): string {
  if (!en) return text;
  const [day = "", time] = text.split(" · ");
  const monthly = /^วันที่ (\d+) ของเดือน$/.exec(day);
  const days = monthly
    ? `Day ${monthly[1]} of the month`
    : day === "ทุกวัน"
      ? "Every day"
      : day.split(" ").map((d) => EN_WEEKDAYS[TH_WEEKDAYS.indexOf(d)] ?? d).join(" ");
  return time ? `${days} · ${time.replace(/^ก่อน /, "before ").replace(/ น\.$/, "")}` : days;
}
