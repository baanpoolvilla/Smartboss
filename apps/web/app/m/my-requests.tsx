"use client";

import { useCallback, useEffect, useState } from "react";
import { LeaveForm } from "./leave-form";
import { mFetch, shortDay } from "./m-fetch";
import { MoneyForm } from "./money-form";
import { LoadState, plainButton, Screen, type OpenPage } from "./ui";

interface RequestRow {
  id: string;
  code: string;
  kind: string;
  title: string;
  date: string;
  amount: number | null;
  status: string;
  tone: string;
  link: string;
}

const TONE: Record<string, string> = {
  warn: "text-(--tone-warn)",
  danger: "text-(--danger)",
  ok: "text-(--tone-ok)",
};

/** ยื่นวันหยุด/วันลา · ยื่นเบิกเงิน/OT · ดูสถานะคำขอเบิกจ่าย */
export function MyRequests({ openPage }: { openPage: OpenPage }) {
  const [data, setData] = useState<{ canLeave: boolean; canMoney: boolean; items: RequestRow[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [moneyOpen, setMoneyOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await mFetch("/api/m/requests"));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- ดึงข้อมูลจากเซิร์ฟเวอร์ตอนเปิดหน้า
    void load();
  }, [load]);

  if (leaveOpen) return <LeaveForm onClose={() => setLeaveOpen(false)} />;
  if (moneyOpen) {
    return (
      <MoneyForm
        openPage={openPage}
        onClose={() => {
          setMoneyOpen(false);
          void load();
        }}
      />
    );
  }

  return (
    <Screen title="คำขอ">
      <LoadState error={error} loading={!data} onRetry={() => void load()} />
      {data && (
        <div className="flex gap-2">
          {data.canLeave && (
            <button type="button" onClick={() => setLeaveOpen(true)} className={`${plainButton} h-12 flex-1`}>
              ลงวันหยุด / ลา
            </button>
          )}
          {data.canMoney && (
            <button type="button" onClick={() => setMoneyOpen(true)} className={`${plainButton} h-12 flex-1`}>
              เบิกเงิน / OT
            </button>
          )}
        </div>
      )}
      {data && !data.canLeave && <p className="text-sm text-(--ink-soft)">วันหยุดของคนงาน ผู้ดูแลเป็นคนลงให้</p>}
      {data?.canMoney && (
        <div>
          <h2 className="mb-2 text-sm font-semibold text-(--ink-soft)">คำขอเงินของฉัน</h2>
          {data.items.length === 0 ? (
            <p className="text-sm text-(--ink-soft)">ยังไม่มีคำขอ</p>
          ) : (
            <ul className="divide-y divide-(--line) rounded-(--radius) border border-(--line)">
              {data.items.map((r) => (
                <li key={r.id}>
                  <button type="button" onClick={() => openPage(r.link)} className="flex min-h-14 w-full items-start justify-between gap-3 p-3 text-left">
                    <span className="min-w-0">
                      <span className="block text-sm break-words">{r.title || r.kind}</span>
                      <span className="block text-xs text-(--ink-soft)">{`${r.kind} · ${shortDay(r.date)} · ${r.code}`}</span>
                    </span>
                    <span className="shrink-0 text-right">
                      {r.amount !== null && (
                        <span className="block text-sm tabular-nums">฿{r.amount.toLocaleString("th-TH", { maximumFractionDigits: 2 })}</span>
                      )}
                      <span className={`block text-xs ${TONE[r.tone] ?? "text-(--ink-soft)"}`}>{r.status}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Screen>
  );
}
