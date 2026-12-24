"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Check, ChevronRight } from "lucide-react";
import type { TourPack } from "@/lib/onboarding/guides";
import { markTourAction } from "@/lib/onboarding/tour-progress-actions";
import { TOUR_EVENT, readTour, startGuidedTour } from "./tour-client";
import { useShellTx } from "@/lib/area-tx/shell";

export const TOUR_FINISHED = "sb-tour-finished";

/**
 * บทสอนสั้น ๆ: คนใหม่เข้าครั้งแรกเห็นรายการเรื่อง กดเรียนทีละเรื่อง จบแล้วกลับมาเลือกต่อหรือปิด (กดข้ามได้)
 * บัญชีเดิมไม่ถูกบังคับ เปิดเองได้จากปุ่มสอนการใช้งาน (ผู้ใช้ 14/12/2569 "แค่บทสอนพอ ให้ง่าย ไม่จุกจิก")
 */
export function TourWelcome({ force, name, packs, done }: { force: boolean; name: string; packs: Pick<TourPack, "id" | "name" | "desc">[]; done: string[] }) {
  const tx = useShellTx();
  const pathname = usePathname();
  const [open, setOpen] = useState(force);
  const [learned, setLearned] = useState(done);
  /** เริ่มบทจากหน้าต่างนี้ — จบแล้วเปิดรายการให้เลือกต่อ (เริ่มจากปุ่มบนแถบบนไม่ต้องเด้ง) */
  const fromHere = useRef(false);
  const greeted = useRef(false);

  // มีบทสอนกำลังเดินอยู่ (เช่น "วันแรกของคุณ" พามาหน้าแรก) = ไม่เด้งทักทายซ้อนทับ และถือว่าทักทายแล้ว
  useEffect(() => {
    const check = () => {
      if (!readTour()) return;
      setOpen(false);
      if (force && !greeted.current) {
        greeted.current = true;
        void markTourAction("");
      }
    };
    check();
    window.addEventListener(TOUR_EVENT, check);
    return () => window.removeEventListener(TOUR_EVENT, check);
  }, [force]);

  useEffect(() => {
    const onDone = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      if (!id.startsWith("packs:")) return;
      setLearned((old) => [...new Set([...old, ...id.slice(6).split(",").map((k) => `pack:${k}`)])]);
      if (fromHere.current) setOpen(true);
    };
    window.addEventListener(TOUR_FINISHED, onDone);
    return () => window.removeEventListener(TOUR_FINISHED, onDone);
  }, []);

  // ขึ้นเฉพาะหน้าแรก — เปิดจากลิงก์แจ้งเตือน/LINE ไปหน้าอื่นไม่โดนขวาง
  if (!open || pathname !== "/" || packs.length === 0) return null;

  const close = () => {
    fromHere.current = false;
    setOpen(false);
    void markTourAction("");
  };

  return (
    <div className="fixed inset-0 z-[150] flex items-end justify-center bg-black/50 p-3 sm:items-center" role="dialog" aria-modal="true" aria-label={tx.raw("k135")}>
      <div className="flex max-h-[90dvh] w-full max-w-md flex-col gap-3 overflow-y-auto rounded-2xl border border-(--line) bg-(--bg) p-5 text-(--ink) shadow-2xl">
        <h2 className="text-lg font-bold">{tx.raw("k136")}{name}</h2>
        <p className="text-sm text-(--ink-soft)">{tx.raw("k137")}</p>
        <div className="flex flex-col gap-2">
          {packs.map((p) => {
            const ok = learned.includes(`pack:${p.id}`);
            return (
              <button
                key={p.id}
                type="button"
                data-testid={`tour-lesson-${p.id}`}
                onClick={() => {
                  fromHere.current = true;
                  setOpen(false);
                  void markTourAction("");
                  startGuidedTour(`packs:${p.id}`, { returnTo: "/" });
                }}
                className="flex min-h-12 items-center gap-3 rounded-(--radius) border border-(--line) px-3 py-2 text-left hover:bg-(--bg-soft)"
              >
                <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${ok ? "border-emerald-600 bg-emerald-600 text-white" : "border-(--line)"}`}>{ok && <Check className="h-3.5 w-3.5" />}</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold">{p.name}</span>
                  <span className="block text-xs text-(--ink-soft)">{p.desc}</span>
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-(--ink-soft)" aria-hidden="true" />
              </button>
            );
          })}
        </div>
        <button type="button" data-testid="tour-welcome-skip" onClick={close} className="min-h-11 text-sm text-(--ink-soft) underline">{tx.raw("k31")}</button>
      </div>
    </div>
  );
}
