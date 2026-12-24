"use client";

import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { addDays, todayIn } from "../lib/periods";
import { useAdsUiTx } from "@/lib/area-tx/ads-ui";

/**
 * ตัวเลือกร่วมทุกหน้า (spec §7): เลือกบัญชี · ช่วงเวลา · ช่วงเปรียบเทียบ
 * เก็บสถานะใน query string (?customer_id=&from=&to=&compare=) เพื่อแชร์ลิงก์ได้
 */
export function FilterBar({
  accounts,
  customerId,
  from,
  to,
  compare,
  showPeriod = true,
}: {
  accounts: { customerId: string; name: string | null }[];
  customerId: string | null;
  from: string;
  to: string;
  /** "previous" | "none" | "YYYY-MM-DD,YYYY-MM-DD" */
  compare: string;
  showPeriod?: boolean;
}) {
  const tx = useAdsUiTx();
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [cFrom, cTo] = compare.includes(",") ? compare.split(",") : ["", ""];
  const [custom, setCustom] = useState({ from, to, mode: compare.includes(",") ? "custom" : compare, cFrom, cTo });
  // ช่วงใน URL เปลี่ยน (กดปุ่มลัด / ย้อนกลับ) → ช่องวันที่ต้องตามไปด้วย
  const urlKey = `${from}|${to}|${compare}`;
  const [seenKey, setSeenKey] = useState(urlKey);
  if (seenKey !== urlKey) {
    setSeenKey(urlKey);
    setCustom({ from, to, mode: compare.includes(",") ? "custom" : compare, cFrom, cTo });
  }
  // หน้านี้ render ฝั่ง server ใช้เวลาหลายวินาที — ไม่มีสถานะรอแล้วดูเหมือนปุ่มกดไม่ได้
  const [pending, startTransition] = useTransition();
  const [clicked, setClicked] = useState<string | null>(null);

  const go = (patch: Record<string, string | null>, source: string) => {
    const next = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v == null || v === "") next.delete(k);
      else next.set(k, v);
    }
    next.delete("report");
    setClicked(source);
    startTransition(() => router.push(`${pathname}?${next.toString()}`));
  };

  const yesterday = addDays(todayIn(), -1);
  const lastN = (n: number) => ({ from: addDays(yesterday, -(n - 1)), to: yesterday });
  const today = todayIn();
  const monthStart = `${today.slice(0, 8)}01`;
  const prevMonthEnd = addDays(monthStart, -1);
  const presets = [
    { label: tx.raw("k83"), ...lastN(7) },
    { label: tx.raw("k84"), ...lastN(14) },
    { label: tx.raw("k85"), ...lastN(30) },
    { label: tx.raw("k86"), from: monthStart, to: yesterday < monthStart ? monthStart : yesterday },
    { label: tx.raw("k87"), from: `${prevMonthEnd.slice(0, 8)}01`, to: prevMonthEnd },
  ];

  const ctl = "h-9 rounded-(--radius) border border-(--line) bg-(--bg) px-2 text-sm text-(--ink)";

  return (
    <div className="flex flex-col gap-2 rounded-(--radius-lg) border border-(--line) bg-(--bg) p-3 shadow-(--shadow-card)">
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2 text-sm">
          <span className="text-(--ink-soft)">{tx.raw("k72")}</span>
          <select
            className={`${ctl} max-w-[260px]`}
            value={customerId ?? ""}
            disabled={pending}
            onChange={(e) => go({ customer_id: e.target.value }, "account")}
          >
            {accounts.map((a) => (
              <option key={a.customerId} value={a.customerId}>
                {a.name ?? a.customerId} ({a.customerId})
              </option>
            ))}
          </select>
        </label>
        {showPeriod &&
          presets.map((p) => (
            <button
              key={p.label}
              type="button"
              disabled={pending}
              onClick={() => go({ from: p.from, to: p.to }, p.label)}
              className={`inline-flex h-9 items-center gap-1.5 rounded-(--radius) border px-3 text-sm disabled:cursor-wait ${
                p.from === from && p.to === to
                  ? "border-[#1A73E8] bg-[#EEF4FE] font-medium text-[#1A73E8]"
                  : "border-(--line) text-(--ink)"
              }`}
            >
              {pending && clicked === p.label && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {p.label}
            </button>
          ))}
        {pending && (
          <span role="status" className="inline-flex items-center gap-1.5 text-xs text-(--ink-soft)">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />{tx.raw("k88")}</span>
        )}
      </div>
      {showPeriod && (
        <form
          className="flex flex-wrap items-center gap-2 text-sm"
          onSubmit={(e) => {
            e.preventDefault();
            go({
              from: custom.from,
              to: custom.to,
              compare: custom.mode === "custom" ? `${custom.cFrom},${custom.cTo}` : custom.mode,
            }, "custom");
          }}
        >
          <span className="text-(--ink-soft)">{tx.raw("k89")}</span>
          <input type="date" className={ctl} value={custom.from} max={custom.to} onChange={(e) => setCustom({ ...custom, from: e.target.value })} />
          <span>–</span>
          <input type="date" className={ctl} value={custom.to} min={custom.from} onChange={(e) => setCustom({ ...custom, to: e.target.value })} />
          <span className="ml-2 text-(--ink-soft)">{tx.raw("k90")}</span>
          <select className={ctl} value={custom.mode} onChange={(e) => setCustom({ ...custom, mode: e.target.value })}>
            <option value="previous">{tx.raw("k91")}</option>
            <option value="custom">{tx.raw("k92")}</option>
            <option value="none">{tx.raw("k93")}</option>
          </select>
          {custom.mode === "custom" && (
            <>
              <input type="date" className={ctl} value={custom.cFrom} onChange={(e) => setCustom({ ...custom, cFrom: e.target.value })} required />
              <span>–</span>
              <input type="date" className={ctl} value={custom.cTo} onChange={(e) => setCustom({ ...custom, cTo: e.target.value })} required />
            </>
          )}
          <button type="submit" disabled={pending} className="inline-flex h-9 items-center gap-1.5 rounded-(--radius) bg-[#1A73E8] px-4 text-sm font-medium text-white disabled:cursor-wait disabled:opacity-70">
            {pending && clicked === "custom" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}{tx.raw("k94")}</button>
        </form>
      )}
    </div>
  );
}
