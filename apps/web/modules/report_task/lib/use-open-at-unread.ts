"use client";

import { useLayoutEffect, type RefObject } from "react";

const TOP_GAP = 60;
const SETTLE_MS = 4000;

/**
 * เปิดห้องมาที่จุด NEW เลย (ไม่มี = ล่างสุด) แบบ LINE
 * รูป/เธรดที่โหลดทีหลังดันตำแหน่งได้ จึงจัดให้ใหม่จนกว่าผู้ใช้จะเลื่อน/แตะเอง หรือครบ 4 วินาที
 */
export function useOpenAtUnread(scrollRef: RefObject<HTMLDivElement | null>, roomId: string, skip: boolean) {
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || skip) return;
    const place = () => {
      const marker = el.querySelector<HTMLElement>("[data-unread-marker]");
      el.scrollTop = marker
        ? Math.max(0, el.scrollTop + marker.getBoundingClientRect().top - el.getBoundingClientRect().top - TOP_GAP)
        : el.scrollHeight;
    };
    place();
    const ro = new ResizeObserver(place);
    for (const child of el.children) ro.observe(child);
    const events = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
    const stop = () => {
      ro.disconnect();
      clearTimeout(timer);
      for (const e of events) window.removeEventListener(e, stop);
    };
    const timer = setTimeout(stop, SETTLE_MS);
    for (const e of events) window.addEventListener(e, stop, { passive: true });
    return stop;
    // เฉพาะตอนเปิดห้อง
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId]);
}
