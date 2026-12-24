/** "17 ธ.ค. 10:00 น." จากเวลาเริ่มของประชุม ("2026-12-17T10:00:00" หรือ "2026-12-17" ถ้าทั้งวัน) — ใช้ในแจ้งเตือนและการ์ดแชท */
const MON = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const MON_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function meetingWhen(start: string | undefined, en = false): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}:\d{2}))?/.exec(start ?? "");
  if (!m) return "";
  if (en) return `${Number(m[3])} ${MON_EN[Number(m[2]) - 1]}${m[4] ? ` ${m[4]}` : ""}`;
  return `${Number(m[3])} ${MON[Number(m[2]) - 1]}${m[4] ? ` ${m[4]} น.` : ""}`;
}
