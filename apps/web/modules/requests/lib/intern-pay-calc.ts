/** ค่าแรงเด็กฝึกงาน — ส่วนคำนวณล้วน (ใช้ได้ทั้งเซิร์ฟเวอร์และหน้าจอ) */

export interface InternDay {
  /** YYYY-MM-DD */
  date: string;
  /** บาท/วัน ของวันนั้น */
  rate: number;
}

/** วันที่มาทำงานซึ่งยังไม่อยู่ในใบจ่ายใบไหน (ใบที่ยกเลิกไม่นับ) ถึงวันที่ `upTo` */
export function unpaidDays(attended: InternDay[], paidDates: ReadonlySet<string>, upTo: string): InternDay[] {
  return attended.filter((d) => d.date <= upTo && !paidDates.has(d.date)).sort((a, b) => a.date.localeCompare(b.date));
}

export const sumDays = (days: InternDay[]): number => days.reduce((s, d) => s + Math.round(d.rate * 100), 0) / 100;
