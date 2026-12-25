"use client";

import { useEffect, useState } from "react";
import { useOfficeUiTx } from "@/lib/area-tx/office-ui";

/** นับถอยหลังถึงวันหมดอายุ เป็น วัน ชั่วโมง นาที วินาที — เดินทุกวินาทีบนเครื่องผู้ใช้ */
export function Countdown({ until, serverNow, lang = "th" }: { until: number; serverNow: number; lang?: "th" | "en" }) {
  const tx = useOfficeUiTx();
  const label = lang === "en" ? ["days", "hours", "min", "sec"] : [tx.raw("k150"), tx.raw("k151"), tx.raw("k152"), tx.raw("k153")];
  // ตอนเรนเดอร์ครั้งแรกใช้เวลาของเซิร์ฟเวอร์ (ตรงกับ HTML ที่ส่งมา) แล้วค่อยเดินตามนาฬิกาเครื่อง
  const [left, setLeft] = useState(until - serverNow);
  useEffect(() => {
    const tick = () => setLeft(until - Date.now());
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [until]);

  if (left <= 0) return <p className="text-lg font-bold">{lang === "en" ? "Expired" : tx.raw("k154")}</p>;
  const s = Math.floor(left / 1000);
  const parts: [number, string][] = [
    [Math.floor(s / 86400), label[0]!],
    [Math.floor((s % 86400) / 3600), label[1]!],
    [Math.floor((s % 3600) / 60), label[2]!],
    [s % 60, label[3]!],
  ];
  return (
    <div className="flex gap-2" role="timer" aria-label={lang === "en" ? "Time left before expiry" : tx.raw("k155")}>
      {parts.map(([n, label]) => (
        <div key={label} className="min-w-[64px] rounded-(--radius) bg-white/10 px-3 py-2 text-center">
          <p className="text-2xl font-bold tabular-nums leading-none">{String(n).padStart(2, "0")}</p>
          <p className="mt-1 text-[11px] text-white/70">{label}</p>
        </div>
      ))}
    </div>
  );
}
