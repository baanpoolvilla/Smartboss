"use client";

import { useCallback, useEffect, useState } from "react";
import { bangkokToday, mFetch, shortDay } from "./m-fetch";
import { LoadState, plainButton, Screen, type OpenPage } from "./ui";
import { useOfficeUiTx } from "@/lib/area-tx/office-ui";

interface Notice {
  id: string;
  title: string;
  body: string;
  createdAt: string;
  read: boolean;
  link: string | null;
}

/** "14:05" ถ้าเป็นวันนี้ ไม่งั้น "24 ธ.ค." (เวลาไทย) */
function when(iso: string, en: boolean): string {
  const local = new Date(new Date(iso).getTime() + 7 * 3600_000).toISOString();
  return local.slice(0, 10) === bangkokToday() ? local.slice(11, 16) : shortDay(local.slice(0, 10), en);
}

export function MyNotices({ openPage }: { openPage: OpenPage }) {
  const tx = useOfficeUiTx();
  const [data, setData] = useState<{ items: Notice[]; unread: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await mFetch("/api/m/notifications"));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- ดึงข้อมูลจากเซิร์ฟเวอร์ตอนเปิดหน้า
    void load();
  }, [load]);

  async function open(n: Notice) {
    // บันทึกว่าอ่านแล้วให้เสร็จก่อนเปลี่ยนหน้า ไม่งั้นคำขอถูกตัดกลางทาง · บันทึกไม่ได้ก็ยังเปิดได้
    if (!n.read) {
      await mFetch("/api/m/notifications", { id: n.id })
        .then(() => setData((d) => d && { unread: Math.max(0, d.unread - 1), items: d.items.map((x) => (x.id === n.id ? { ...x, read: true } : x)) }))
        .catch(() => undefined);
    }
    if (n.link) openPage(n.link);
  }

  async function readAll() {
    setBusy(true);
    try {
      await mFetch("/api/m/notifications", { all: true });
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen
      title={tx("k459", { p0: String(data?.unread ? ` (${data.unread})` : "") })}
      action={
        data && data.unread > 0 ? (
          <button type="button" disabled={busy} onClick={() => void readAll()} className={plainButton}>{tx.raw("k460")}</button>
        ) : null
      }
    >
      <LoadState error={error} loading={!data} onRetry={() => void load()} />
      {data && data.items.length === 0 && <p className="text-sm text-(--ink-soft)">{tx.raw("k461")}</p>}
      {data && data.items.length > 0 && (
        <ul className="divide-y divide-(--line) rounded-(--radius) border border-(--line)">
          {data.items.map((n) => (
            <li key={n.id}>
              <button type="button" onClick={() => void open(n)} className="flex min-h-14 w-full items-start gap-3 p-3 text-left">
                <span aria-hidden className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.read ? "" : "bg-(--danger)"}`} />
                <span className="min-w-0 flex-1">
                  <span className={`block text-sm break-words ${n.read ? "" : "font-semibold"}`}>
                    {!n.read && <span className="sr-only">{tx.raw("k462")}</span>}
                    {n.title}
                  </span>
                  {n.body && <span className="line-clamp-2 text-xs break-words text-(--ink-soft)">{n.body}</span>}
                </span>
                <span className="shrink-0 text-xs text-(--ink-soft) tabular-nums">{when(n.createdAt, tx.en)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Screen>
  );
}
