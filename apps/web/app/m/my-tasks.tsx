"use client";

import { useCallback, useEffect, useState } from "react";
import type { MiniTask } from "@/app/api/m/tasks/route";
import { mFetch, shortDay } from "./m-fetch";
import { LoadState, plainButton, Screen, type OpenPage } from "./ui";

/** งานของฉันที่ยังไม่เสร็จ — อ่านที่นี่ ปิดงาน/ส่งงานเปิดหน้างานเต็ม */
export function MyTasks({ openPage }: { openPage: OpenPage }) {
  const [data, setData] = useState<{ canView: boolean; items: MiniTask[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await mFetch("/api/m/tasks"));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- ดึงข้อมูลจากเซิร์ฟเวอร์ตอนเปิดหน้า
    void load();
  }, [load]);

  return (
    <Screen title={`งานของฉัน${data?.items.length ? ` (${data.items.length})` : ""}`}>
      <LoadState error={error} loading={!data} onRetry={() => void load()} />
      {data && !data.canView && <p className="text-sm text-(--ink-soft)">บัญชีนี้ยังไม่มีสิทธิ์ดูงาน</p>}
      {data?.canView && data.items.length === 0 && <p className="text-sm text-(--ink-soft)">ไม่มีงานค้าง</p>}
      {data && data.items.length > 0 && (
        <ul className="divide-y divide-(--line) rounded-(--radius) border border-(--line)">
          {data.items.map((t) => {
            const open = openId === t.id;
            const ticked = t.checklist.filter((c) => c.done).length;
            return (
              <li key={t.id}>
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => setOpenId(open ? null : t.id)}
                  className="flex min-h-14 w-full items-start justify-between gap-3 p-3 text-left"
                >
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold break-words">{t.title}</span>
                    <span className="block text-xs text-(--ink-soft)">
                      {[t.status, t.from, t.checklist.length > 0 ? `ทำแล้ว ${ticked}/${t.checklist.length} ข้อ` : ""].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  <span className={`shrink-0 text-right text-xs tabular-nums ${t.overdue ? "font-semibold text-(--danger)" : "text-(--ink-soft)"}`}>
                    {t.due ? shortDay(t.due) : "ไม่มีกำหนด"}
                    {t.overdue && <span className="block">เลยกำหนด</span>}
                    {!t.overdue && t.dueTime && <span className="block">{t.dueTime} น.</span>}
                  </span>
                </button>
                {open && (
                  <div className="flex flex-col gap-3 px-3 pb-3 text-sm">
                    {t.code && <p className="text-xs text-(--ink-soft)">{t.code}</p>}
                    {t.detail && <p className="break-words whitespace-pre-line">{t.detail}</p>}
                    {t.checklist.length > 0 && (
                      <ul className="flex flex-col gap-1">
                        {t.checklist.map((c, i) => (
                          <li key={i} className={c.done ? "text-(--ink-soft) line-through" : ""}>
                            {c.done ? "✓" : "○"} {c.text}
                          </li>
                        ))}
                      </ul>
                    )}
                    <button type="button" onClick={() => openPage(t.link)} className={plainButton}>
                      เปิดงานนี้
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Screen>
  );
}
