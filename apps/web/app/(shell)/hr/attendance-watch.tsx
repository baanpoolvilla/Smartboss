"use client";

import { startTransition, useEffect } from "react";
import { useRouter } from "next/navigation";

import { busy } from "@/components/shell/live-refresh";

const EVERY_MS = 10_000;
/** ช่วงเช้าที่สแกนต่อกันเรื่อย ๆ จะได้ไม่สร้างหน้าใหม่ทุก 10 วินาที — ของที่มาระหว่างนี้รวมไปในรอบถัดไป */
const MIN_GAP_MS = 30_000;

/** ดึงหน้าใหม่เฉพาะตอนข้อมูลลงเวลาเปลี่ยนจริง — หน้าไม่ได้อยู่บนจอ หรือกำลังพิมพ์อยู่ = ไม่ถาม */
export function AttendanceWatch() {
  const router = useRouter();
  useEffect(() => {
    let seen: string | null = null;
    let asking = false;
    let loadedAt = 0;
    const check = async () => {
      if (asking || busy()) return;
      asking = true;
      try {
        const res = await fetch("/api/hr/attendance-version", { cache: "no-store", redirect: "manual" });
        const { v } = res.ok ? ((await res.json()) as { v?: string }) : {};
        if (typeof v !== "string") return;
        if (seen !== null && seen !== v) {
          if (Date.now() - loadedAt < MIN_GAP_MS) return; // ยังไม่จำ v ใหม่ รอบหน้าจะเห็นว่าเปลี่ยนอีก
          loadedAt = Date.now();
          startTransition(() => router.refresh());
        }
        seen = v;
      } catch {
        // เน็ตหลุดชั่วคราว — รอบหน้าลองใหม่ หน้าเดิมยังรีเฟรชทุก 60 วินาทีอยู่
      } finally {
        asking = false;
      }
    };
    void check();
    const timer = setInterval(() => void check(), EVERY_MS);
    return () => clearInterval(timer);
  }, [router]);
  return null;
}
