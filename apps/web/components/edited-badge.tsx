import { cn } from "@smartboss/ui/cn";
import { useMoreUiTx } from "@/lib/area-tx/more-ui";

/**
 * ป้าย "แก้ไขแล้ว · เวลา" กลางของทั้งระบบ (แชท · โน้ต · ความเห็นในงาน/โปรเจกต์ · ความเห็นใบแจ้งซ่อม/ใบสั่งซื้อ)
 * ผู้ใช้ 6/12/2569: ไม่ต้องมีประวัติ เหลือแค่ป้าย "แก้ไขแล้ว · เวลา" ข้อความเดิมไม่แสดงให้ใครเห็น (แบบ LINE)
 * ข้อความเดิมยังเก็บในฐานข้อมูล (editHistory) แต่ไม่ส่งออกไปหน้าจอ
 */
export interface EditRecord {
  /** เวลาที่แก้ (ISO) */
  at: string;
  /** ข้อความก่อนแก้ครั้งนั้น */
  body: string | null;
}

const OPTIONS: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" };
const WHEN = new Intl.DateTimeFormat("th-TH", OPTIONS);
const WHEN_EN = new Intl.DateTimeFormat("en-GB", OPTIONS);
/** "6 ธ.ค. 10:12" — เวลาไทยเสมอ (ไม่ขึ้นกับเขตเวลาเครื่อง) */
export function formatEditWhen(iso: string, en = false): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : (en ? WHEN_EN : WHEN).format(d);
}

/** ป้าย "แก้ไขแล้ว · 6 ธ.ค. 11:52" ใต้ข้อความ — แค่บอกว่าแก้เมื่อไร ไม่มีประวัติให้กดดู
 *  short = แค่ "แก้ไขแล้ว" (ฟองแชท — "ขึ้นแก้ไขพอ ไม่ต้องเอาเวลา ในแชทมันดูรกและยาวเกินไป") เวลายังดูได้ตอนชี้เมาส์ */
export function EditedBadge({ editedAt, className, short = false }: { editedAt: string; className?: string; short?: boolean }) {
  const tx = useMoreUiTx();
  const when = formatEditWhen(editedAt, tx.en);
  if (short) return <span className={cn("whitespace-nowrap", className)} title={when ? tx("k51", { p0: String(when) }) : undefined}>{tx.raw("k52")}</span>;
  return <span className={cn("whitespace-nowrap", className)}>{tx.raw("k52")}{when ? ` · ${when}` : ""}</span>;
}
