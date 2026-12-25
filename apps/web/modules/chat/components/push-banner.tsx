"use client";

import { useEffect, useState } from "react";
import { BellRing, Download, X } from "lucide-react";
import { toast } from "sonner";

import { enablePush, onInstallAvailable, promptInstall, pushSupport, refreshPushSubscription, type PushSupport } from "@/lib/push-client";
import { useChatTx } from "@/lib/area-tx/chat";

const DISMISS_KEY = "chat-push-banner-dismissed";

/**
 * แถบชวนเปิดแจ้งเตือนเด้ง (Web Push) ใต้รายการแชท — ขึ้นเฉพาะตอนที่ยังไม่ได้เปิด
 * และผู้ใช้ยังไม่ได้กดซ่อน iPhone ที่ยังไม่ได้ "เพิ่มลงหน้าจอหลัก" จะเห็นวิธีทำแทนปุ่ม
 */
export function PushBanner() {
  const tx = useChatTx();
  const [support, setSupport] = useState<PushSupport | null>(null);
  const [dismissed, setDismissed] = useState(true);
  const [busy, setBusy] = useState(false);
  const [canInstall, setCanInstall] = useState(false);

  // Android/Chrome: ติดตั้ง SmartBoss ลงเครื่องได้ → เปิดจากไอคอนเต็มจอเหมือนแอป
  useEffect(() => onInstallAvailable(setCanInstall), []);

  useEffect(() => {
    // อ่านสถานะจาก API ของเบราว์เซอร์ได้หลังโหลดหน้าเท่านั้น (ฝั่งเซิร์ฟเวอร์ไม่มี) — ตั้งค่าในนี้ตั้งใจ
    const s = pushSupport();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSupport(s);
    try {
      setDismissed(localStorage.getItem(DISMISS_KEY) === "1");
    } catch {
      setDismissed(false);
    }
    if (s === "granted") void refreshPushSubscription();
  }, []);

  const installRow = canInstall && (
    <div className="mx-3 my-2 flex shrink-0 items-center gap-3 rounded-xl border border-(--line) px-3 py-2">
      <Download className="h-5 w-5 shrink-0 text-(--chat-accent-strong)" />
      <p className="min-w-0 flex-1 text-[12.5px] leading-snug text-(--ink)">
        <b>{tx.raw("k218")}</b>
        <span className="block text-(--ink-soft)">{tx.raw("k424")}</span>
      </p>
      <button
        type="button"
        onClick={() => void promptInstall()}
        className="shrink-0 rounded-full bg-(--chat-accent) px-3 py-1 text-[12px] font-semibold text-white"
      >{tx.raw("k425")}</button>
    </div>
  );

  if (!support || dismissed || support === "granted" || support === "unsupported") return installRow || null;

  const dismiss = () => {
    setDismissed(true);
    try {
      localStorage.setItem(DISMISS_KEY, "1");
    } catch {
      // เปิดแบบส่วนตัว — ซ่อนแค่รอบนี้
    }
  };

  return (
    <>
    {installRow}
    <div className="mx-3 my-2 flex shrink-0 items-start gap-3 rounded-xl bg-(--chat-accent-soft) px-3 py-2.5">
      <BellRing className="mt-0.5 h-5 w-5 shrink-0 text-(--chat-accent-strong)" />
      <div className="min-w-0 flex-1 text-[12.5px] leading-snug text-(--ink)">
        {support === "ios-needs-install" ? (
          <>
            <b>{tx.raw("k426")}</b>
            <p className="text-(--ink-soft)">{tx.raw("k427")}</p>
          </>
        ) : support === "denied" ? (
          <>
            <b>{tx.raw("k428")}</b>
            <p className="text-(--ink-soft)">{tx.raw("k429")}</p>
          </>
        ) : (
          <>
            <b>{tx.raw("k430")}</b>
            <p className="text-(--ink-soft)">{tx.raw("k431")}</p>
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                const r = await enablePush().catch((err: unknown) => ({
                  ok: false,
                  reason: tx("k184", { p0: String((err as Error)?.message ?? String(err)) }),
                }));
                setBusy(false);
                setSupport(pushSupport());
                if (r.ok) toast.success(tx.raw("k185"));
                else toast.error(r.reason ?? tx.raw("k186"));
              }}
              className="mt-1.5 rounded-full bg-(--chat-accent) px-3 py-1 text-[12px] font-semibold text-white disabled:opacity-60"
            >
              {busy ? tx.raw("k187") : tx.raw("k432")}
            </button>
          </>
        )}
      </div>
      <button type="button" onClick={dismiss} className="rounded-full p-1 text-(--ink-soft) hover:bg-black/5" aria-label={tx.raw("k433")}>
        <X className="h-4 w-4" />
      </button>
    </div>
    </>
  );
}
