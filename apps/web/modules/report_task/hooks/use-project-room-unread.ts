"use client";

import { useEffect, useState } from "react";

import { subscribeRealtime } from "@/lib/realtime-client";

/**
 * เลขยังไม่อ่านของห้องแชทโปรเจกต์/ห้องรวมของหัวข้อ (channelId → จำนวน) — หน้าโปรเจกต์โชว์ 💬 ตัวเลข (ผู้ใช้ 30/11/2569)
 * โหลดตอนเปิด · มีข้อความ/อ่านในแชท (ท่อสด) → โหลดใหม่หลังนิ่ง 1.5 วิ · กลับมาที่แท็บ → โหลดใหม่ · ทุก 60 วิ เผื่อท่อสดหลุด
 * ไม่มีสิทธิ์แชท/เน็ตหลุด = ว่าง (ไม่โชว์เลข) ไม่ error
 */
export function useProjectRoomUnread(): Record<string, number> {
  const [rooms, setRooms] = useState<Record<string, number>>({});
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const load = async () => {
      try {
        const res = await fetch("/api/chat/project-rooms", { cache: "no-store" });
        if (!res.ok) return;
        const body = (await res.json()) as { rooms?: Record<string, { unread?: number }> };
        if (!alive) return;
        const next: Record<string, number> = {};
        for (const [id, v] of Object.entries(body.rooms ?? {})) next[id] = Number(v?.unread ?? 0);
        setRooms(next);
      } catch {
        // เงียบ — แค่ไม่โชว์ตัวเลข
      }
    };
    const soon = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void load(), 1500);
    };
    void load();
    const off = subscribeRealtime((e) => {
      if (e.type === "realtime.reconnected" || e.type === "chat.message" || e.type === "chat.read" || e.type === "chat.channel") soon();
    });
    const onFocus = () => {
      if (document.visibilityState === "visible") soon();
    };
    document.addEventListener("visibilitychange", onFocus);
    const poll = setInterval(() => void load(), 60_000);
    return () => {
      alive = false;
      off();
      if (timer) clearTimeout(timer);
      clearInterval(poll);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, []);
  return rooms;
}
