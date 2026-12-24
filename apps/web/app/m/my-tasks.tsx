"use client";

import { useCallback, useEffect, useState } from "react";
import { MyReports } from "./my-reports";
import type { MiniTask } from "@/app/api/m/tasks/route";
import { mFetch, shortDay } from "./m-fetch";
import { bigButton, LoadState, navyButton, Screen, type OpenPage } from "./ui";

/** รายงานที่ต้องส่งวันนี้ + งานของฉันที่ยังไม่เสร็จ (เริ่ม ติ๊ก ปิดได้ที่นี่ · แนบงาน/ความคิดเห็น/ใบงานซ่อมเปิดหน้าเว็บ) */
export function MyTasks({ openPage }: { openPage: OpenPage }) {
  const [data, setData] = useState<{ canView: boolean; items: MiniTask[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [actError, setActError] = useState<string | null>(null);
  /** งานที่กด "เสร็จแล้ว" ครั้งแรก — ต้องกดยืนยันอีกที */
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);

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

  async function act(t: MiniTask, action: "start" | "tick" | "part" | "done", extra: { itemId?: string; done?: boolean } = {}) {
    setBusy(true);
    setActError(null);
    setSent(null);
    try {
      const res = await mFetch<{ status: string }>("/api/m/tasks/act", { taskId: t.id, action, ...extra });
      if (res.status === "done") setSent(`ปิดงาน "${t.title}" แล้ว`);
      await load();
    } catch (e) {
      setActError((e as Error).message);
      await load();
    } finally {
      setBusy(false);
      setConfirmId(null);
    }
  }

  return (
    <Screen title={`งานของฉัน${data?.items.length ? ` (${data.items.length})` : ""}`}>
      <MyReports openPage={openPage} />
      <LoadState error={error} loading={!data} onRetry={() => void load()} />
      {sent && <p role="status" className="text-sm text-(--tone-ok)">{sent}</p>}
      {actError && <p role="alert" className="text-sm text-(--danger)">{actError}</p>}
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
                    {t.act?.start && (
                      <button type="button" disabled={busy} onClick={() => void act(t, "start")} className={bigButton}>
                        เริ่มทำงานนี้
                      </button>
                    )}
                    {t.checklist.length > 0 && (
                      <ul className="flex flex-col gap-2">
                        {t.checklist.map((c) => (
                          <li key={c.id}>
                            <button
                              type="button"
                              role="checkbox"
                              aria-checked={c.done}
                              disabled={busy || !c.canTick}
                              onClick={() => void act(t, "tick", { itemId: c.id, done: !c.done })}
                              className="flex min-h-12 w-full items-center gap-3 rounded-(--radius) border border-(--line) px-3 py-2 text-left disabled:opacity-60"
                            >
                              <span aria-hidden className="text-xl">{c.done ? "☑" : "☐"}</span>
                              <span className={`min-w-0 break-words ${c.done ? "text-(--ink-soft) line-through" : ""}`}>{c.text}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                    {t.act && t.act.part !== null && (
                      <button type="button" disabled={busy} onClick={() => void act(t, "part", { done: !t.act!.part })} className={bigButton}>
                        {t.act.part ? "ยกเลิก: ส่วนของฉันยังไม่เสร็จ" : "ส่วนของฉันเสร็จแล้ว"}
                      </button>
                    )}
                    {t.act?.close &&
                      (t.act.close.ok ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => (confirmId === t.id ? void act(t, "done") : setConfirmId(t.id))}
                          className={navyButton}
                        >
                          {busy ? "กำลังบันทึก…" : confirmId === t.id ? "กดอีกครั้งเพื่อยืนยันว่าเสร็จ" : "งานเสร็จแล้ว"}
                        </button>
                      ) : (
                        <p className="text-xs text-(--ink-soft)">{t.act.close.reason}</p>
                      ))}
                    <button type="button" onClick={() => openPage(t.link)} className={bigButton}>
                      {t.act ? "แนบงาน / ความคิดเห็น (เปิดหน้าเว็บ)" : "เปิดงานนี้"}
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
