import { CircleCheck, Hourglass } from "lucide-react";
import { hasPassed, scorePeriodLabel, type ScorePeriodConfig } from "@/lib/score-period";
import { thaiDateTime } from "@/components/score-period-notice";
import { useMoreUiTx } from "@/lib/area-tx/more-ui";

const THAI_MONTH_FULL = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];

/**
 * เกรดของรอบที่กำลังดูพร้อมเอาไปคำนวณเงินเดือนหรือยัง — สำหรับหน้าที่ HR ใช้ (แท็บคะแนน ค่าคอม ภาพรวมผลงาน)
 * `readyAt` จาก loadScorePeriodReadyAt (กะที่เลิกช้าที่สุดของบริษัท)
 */
export function ScorePeriodStatus({
  period,
  month,
  readyAt,
}: {
  period: ScorePeriodConfig;
  month: string;
  readyAt: Date;
}) {
  const tx = useMoreUiTx();
  const [y, m] = month.split("-").map(Number) as [number, number];
  const name = tx.en ? new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }) : `${THAI_MONTH_FULL[m - 1]} ${y + 543}`;
  const ready = hasPassed(readyAt);
  return ready ? (
    <div className="flex items-start gap-2 rounded-(--radius) border border-(--tone-ok)/35 bg-(--tone-ok)/10 px-3 py-2 text-sm text-(--ink)">
      <CircleCheck className="mt-0.5 h-4 w-4 shrink-0 text-(--tone-ok)" aria-hidden />
      <span className="min-w-0">
        <b>{tx.raw("k44")}{name}{tx.raw("k45")}</b>
        <span className="block text-xs text-(--ink-soft)">
          {scorePeriodLabel(period, month, tx.en)}{tx.raw("k46")}{thaiDateTime(readyAt, tx.en)}{tx.raw("k47")}</span>
      </span>
    </div>
  ) : (
    <div className="flex items-start gap-2 rounded-(--radius) border border-(--tone-warn)/35 bg-(--tone-warn)/10 px-3 py-2 text-sm text-(--ink)">
      <Hourglass className="mt-0.5 h-4 w-4 shrink-0 text-(--tone-warn)" aria-hidden />
      <span className="min-w-0">
        <b>{tx.raw("k44")}{name}{tx.raw("k48")}</b>
        <span className="block text-xs text-(--ink-soft)">
          {scorePeriodLabel(period, month, tx.en)}{tx.raw("k49")}{thaiDateTime(readyAt, tx.en)}{tx.raw("k50")}</span>
      </span>
    </div>
  );
}
