"use client";

import { useEffect, type RefObject } from "react";

/** รอโพสต์/ความคิดเห็นที่ลิงก์ชี้ไปได้นานสุดเท่านี้ (ฟีดก้อนใหญ่ prod เคยโหลด 8 วิขึ้นไป) */
const WAIT_MS = 30_000;
/** เจอแล้ว จัดตำแหน่งต่ออีกเท่านี้ — รูปข้างบนโหลดทีหลังดันโพสต์หนีได้ */
const SETTLE_MS = 4000;
const TICK_MS = 150;

/**
 * เปิดห้องจากแจ้งเตือน/ลิงก์ (?post= &reply=) → เลื่อนไปหาเป้าหมาย
 *
 * ฟีดโชว์ชุดที่จำไว้ในเครื่องก่อน โพสต์ที่เพิ่งถูกแจ้งเตือนมักยังไม่อยู่ในนั้น ต้องรอ sync
 * (เดิมเลื่อนครั้งเดียวตอนเปิด หาไม่เจอ = ค้างอยู่โพสต์เก่าสุด กดแจ้งเตือนครั้งที่สองถึงตรง)
 * ระหว่างรออยู่ล่างสุด (ของใหม่) · ผู้ใช้เลื่อน/แตะเอง = เลิกทันที ไม่ดึงจอกลับ
 */
export function useScrollToLinked(
  scrollRef: RefObject<HTMLDivElement | null>,
  roomId: string,
  postId: string | null,
  replyId: string | null | undefined
) {
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !postId) return;
    let deadline = Date.now() + WAIT_MS;
    let found = false;
    const tick = () => {
      if (Date.now() > deadline) return stop();
      const post = document.getElementById(`report-post-${postId}`);
      const reply = replyId ? document.getElementById(`report-reply-${replyId}`) : null;
      const target = reply ?? post;
      if (!target || !el.contains(target)) {
        if (!found) el.scrollTop = el.scrollHeight;
        return;
      }
      // นับเวลาจัดตำแหน่งจากตอนที่เจอเป้าหมายจริง (ลิงก์ความคิดเห็น = ตอนความคิดเห็นโผล่)
      if (!found && (!replyId || reply)) {
        found = true;
        deadline = Date.now() + SETTLE_MS;
      }
      const box = target.getBoundingClientRect();
      const top = box.top - el.getBoundingClientRect().top + el.scrollTop;
      // กลางจอ · ยาวกว่าจอ = เห็นหัวโพสต์ก่อน
      const wanted = top - Math.max(16, (el.clientHeight - box.height) / 2);
      const clamped = Math.max(0, Math.min(wanted, el.scrollHeight - el.clientHeight));
      if (Math.abs(el.scrollTop - clamped) > 4) el.scrollTop = clamped;
    };
    const events = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
    const timer = setInterval(tick, TICK_MS);
    function stop() {
      clearInterval(timer);
      for (const e of events) window.removeEventListener(e, stop);
    }
    for (const e of events) window.addEventListener(e, stop, { passive: true });
    tick();
    return stop;
  }, [scrollRef, roomId, postId, replyId]);
}
