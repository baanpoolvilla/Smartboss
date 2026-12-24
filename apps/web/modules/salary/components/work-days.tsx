import type { LineInfo } from "../lib/run";
import { usePayUiTx } from "@/lib/area-tx/pay-ui";

/**
 * สรุปวันทำงานของงวด (ผู้ใช้ขอ 27/10/2569 "ดูในเงินเดือนว่าทำไปกี่วัน หยุดกี่วัน มาทำ OT กี่วัน")
 * ตัวเลขเก็บไว้ในบรรทัดตอนคำนวณรอบ — รอบเก่าไม่มี offDays/OT: วันลาเดิมรวม Day-Off อยู่แล้ว จึงแสดงเป็น "ลา/หยุด" ก้อนเดียว
 */
export function workDayParts(info: Partial<LineInfo> | undefined, en = false) {
  const i = info ?? {};
  const days = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(1)}`;
  const hours = (m: number) => {
    const h = m / 60;
    return `${Number.isInteger(h) ? h : h.toFixed(1)} ${en ? "hrs" : "ชม."}`;
  };
  const day = (n: number | string) => (en ? `${n} day${String(n) === "1" ? "" : "s"}` : `${n} วัน`);
  const leave = Math.max(0, (i.leaveDays ?? 0) - (i.offDays ?? 0));
  const parts: { label: string; value: string; tone?: "warn" | "bad" | "ot" }[] = [{ label: "มาทำงาน", value: day(i.workedDays ?? 0) }];
  if (i.offDays === undefined) {
    parts.push({ label: "ลา/หยุด", value: day(days(i.leaveDays ?? 0)) });
  } else {
    parts.push({ label: "หยุด", value: day(days(i.offDays)) });
    // แยกประเภทลา (ผู้ใช้ 10/11/2569) — ไม่มีวันลา หรือรอบเก่าไม่มีข้อมูลแยก = "ลา" ก้อนเดียวเหมือนเดิม
    const byType = Object.entries(i.leaveByType ?? {}).filter(([, d]) => d > 0);
    if (byType.length > 0) for (const [name, d] of byType.sort((a, b) => b[1] - a[1])) parts.push({ label: name, value: day(days(d)) });
    else parts.push({ label: "ลา", value: day(days(leave)) });
  }
  if (i.absentDays !== undefined) parts.push({ label: "ขาด", value: day(i.absentDays), tone: i.absentDays > 0 ? "bad" : undefined });
  parts.push({ label: "สาย", value: en ? `${i.lateCount ?? 0}×` : `${i.lateCount ?? 0} ครั้ง`, tone: (i.lateCount ?? 0) > 0 ? "warn" : undefined });
  if (i.otDays !== undefined) parts.push({ label: "OT", value: i.otDays ? `${day(i.otDays)} · ${hours(i.otMinutes ?? 0)}` : day(0), tone: i.otDays ? "ot" : undefined });
  return parts;
}

const TONE = { warn: "text-amber-700", bad: "text-red-700", ot: "text-violet-700 dark:text-violet-300" } as const;

/** ช่องสถิติบนสลิป */
export function WorkDaysTiles({ info }: { info: Partial<LineInfo> | undefined }) {
  const tx = usePayUiTx();
  return (
    <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
      {workDayParts(info, tx.en).map((p) => (
        <div key={p.label} className="rounded-(--radius) bg-(--bg-soft) px-2 py-1.5 text-center">
          <div className="text-[11px] text-(--ink-soft)">{tx.label(p.label)}</div>
          <div className={`text-sm font-semibold tabular-nums ${p.tone ? TONE[p.tone] : ""}`}>{p.value}</div>
        </div>
      ))}
    </div>
  );
}

/** บรรทัดเดียวใต้ชื่อในตารางรอบเงินเดือน */
export function WorkDaysLine({ info }: { info: Partial<LineInfo> | undefined }) {
  const tx = usePayUiTx();
  return (
    <div className="mt-0.5 flex flex-wrap gap-x-2 text-xs tabular-nums text-(--ink-soft)">
      {workDayParts(info, tx.en).map((p) => (
        <span key={p.label} className={p.tone ? TONE[p.tone] : undefined}>
          {tx.label(p.label)} {p.value}
        </span>
      ))}
    </div>
  );
}
