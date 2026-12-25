import { TriangleAlert } from "lucide-react";
import { cutoffDayOf, daysUntilCutoff, scorePeriodLabel, scorePeriodOf, shiftPeriodMonth, type ScorePeriodConfig } from "@/lib/score-period";
import { useMoreUiTx } from "@/lib/area-tx/more-ui";

const THAI_MONTH_FULL = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];

const EN_MONTH_FULL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function monthName(month: string, en: boolean): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return en ? `${EN_MONTH_FULL[m - 1]} ${y}` : `${THAI_MONTH_FULL[m - 1]} ${y + 543}`;
}

/**
 * ⚠ แจ้งวันตัดรอบเกรด (score-period.ts) — ขึ้นบนหน้าคะแนน กดแล้วกางอ่านกติกา
 * ใช้ <details> ล้วน ไม่ต้องมี JS ฝั่ง client
 */
/** "26 พ.ย. 2569 00:00 น." ตามเวลาไทย */
export function thaiDateTime(at: Date, en = false): string {
  if (en) return at.toLocaleString("en-GB", { timeZone: "Asia/Bangkok", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  return `${at.toLocaleDateString("th-TH", { timeZone: "Asia/Bangkok", day: "numeric", month: "short", year: "numeric" })} ${at.toLocaleTimeString("th-TH", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit" })} น.`;
}

export function ScorePeriodNotice({
  period,
  readyAt,
  now = new Date(),
}: {
  period: ScorePeriodConfig;
  /** เกรดรอบปัจจุบันพร้อมใช้ (นิ่ง คิดเงินเดือนได้) — loadScorePeriodReadyAt */
  readyAt?: Date;
  now?: Date;
}) {
  const tx = useMoreUiTx();
  const current = scorePeriodOf(period, now);
  const next = shiftPeriodMonth(current, 1);
  const left = daysUntilCutoff(period, now);
  const cutoff = cutoffDayOf(period, current);
  // เปลี่ยนเฉพาะเดือนนี้ (HR ตั้ง) ต่างจาก "เดือนนี้ไม่มีวันนั้น เลยใช้วันสุดท้าย"
  const changed = period.overrides[current] !== undefined && cutoff !== period.cutoffDay;
  const clamped = !changed && cutoff !== period.cutoffDay;

  return (
    <details className="group rounded-(--radius) border border-(--tone-warn)/40 bg-(--tone-warn)/8 px-3 py-2 text-sm">
      <summary className="flex cursor-pointer list-none items-start gap-2 text-(--ink) [&::-webkit-details-marker]:hidden">
        <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-(--tone-warn)" aria-hidden />
        <span className="min-w-0 flex-1">
          <b>{tx.raw("k26")}{cutoff}{" "}
            {changed ? tx.raw("k27") : clamped ? tx.raw("k28") : tx.raw("k29")}
          </b>
          {" · "}
          {left === 0 ? tx.raw("k30") : tx("k31", { p0: String(left) })}
          <span className="block text-xs text-(--ink-soft)">{tx.raw("k32")}{monthName(current, tx.en)}: {scorePeriodLabel(period, current, tx.en)}{tx.raw("k33")}</span>
          {readyAt && (
            <span className="block text-xs text-(--ink-soft)">{tx.raw("k34")}{thaiDateTime(readyAt, tx.en)}</span>
          )}
        </span>
      </summary>
      <ul className="mt-2 list-disc space-y-1 pl-9 text-xs leading-relaxed text-(--ink-soft)">
        <li>{tx.raw("k35")}{monthName(current, tx.en)} ={" "}
          {scorePeriodLabel(period, current, tx.en)}
        </li>
        <li>{tx.raw("k36")}{monthName(next, tx.en)}: {scorePeriodLabel(period, next, tx.en)})
        </li>
        <li>{tx.raw("k37")}</li>
        <li>{tx.raw("k38")}</li>
        <li>{tx.raw("k39")}{readyAt ? tx("k40", { p0: String(thaiDateTime(readyAt, tx.en)) }) : ""}
        </li>
        <li>{tx.raw("k41")}</li>
        <li>{tx.raw("k42")}{period.cutoffDay}{tx.raw("k43")}</li>
      </ul>
    </details>
  );
}
