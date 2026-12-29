import Link from "next/link";
import { usePayUiTx } from "@/lib/area-tx/pay-ui";

/**
 * แท็บของเมนู "จ่ายเงิน" — เรื่องเงินทั้งหมดอยู่ที่นี่ที่เดียว (ผู้ใช้ 19/10/2569: "แยกคิดเงินเป็นอีกหน้า ตั้งค่าไม่เอาไว้หน้าตาราง มันงง")
 * ตั้งค่าแรงเห็นเฉพาะคนที่มีสิทธิ์ตั้งค่าแรง (HR/CEO)
 */
export function PayTabs({
  active,
  month,
  date,
  canSetPay,
  canSeeOt = false,
  place,
}: {
  active: "day" | "month" | "ot" | "settings" | "log";
  month: string;
  date?: string;
  canSetPay: boolean;
  canSeeOt?: boolean;
  /** สถานที่ที่กำลังดู — สลับ รายวัน/ทั้งเดือน แล้วยังดูที่เดิม */
  place?: string;
}) {
  const tx = usePayUiTx();
  const tab = (on: boolean) => `rounded-full px-3 py-1.5 text-sm font-semibold whitespace-nowrap ${on ? "bg-(--ink) text-(--bg)" : "border border-(--line) hover:bg-(--bg-soft)"}`;
  return (
    <nav className="flex flex-wrap items-center gap-2" aria-label={tx.raw("k222")}>
      <Link href={`/daily-workers/pay${date ? `?date=${date}${place ? `&place=${place}` : ""}` : place ? `?place=${place}` : ""}`} className={tab(active === "day")}>{tx.raw("k223")}</Link>
      <Link href={`/daily-workers/pay?month=${month}${place ? `&place=${place}` : ""}`} className={tab(active === "month")}>{tx.raw("k224")}</Link>
      {canSeeOt && (
        <Link href="/daily-workers/pay/ot" className={tab(active === "ot")}>{tx.raw("k225")}</Link>
      )}
      {canSetPay && (
        <Link href="/daily-workers/pay/settings" className={tab(active === "settings")}>{tx.raw("k226")}</Link>
      )}
      <Link href={`/daily-workers/pay/log?month=${month}`} className={tab(active === "log")}>{tx.raw("k227")}</Link>
    </nav>
  );
}
