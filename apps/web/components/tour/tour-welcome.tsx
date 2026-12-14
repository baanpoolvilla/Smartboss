"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Check } from "lucide-react";
import type { TourPack } from "@/lib/onboarding/guides";
import { markTourAction } from "@/lib/onboarding/tour-progress-actions";
import { startGuidedTour } from "./tour-client";

export const TOUR_FINISHED = "sb-tour-finished";

/**
 * คนใหม่เข้าครั้งแรก: ทักทายแล้วพาเรียนพื้นฐาน (กดข้ามได้) · จบพื้นฐานแล้วถามว่าอยากรู้เรื่องของแผนกไหนต่อ
 * (ผู้ใช้ 14/12/2569) — บัญชีเดิมไม่ถูกบังคับ กดเรียนเองได้จากปุ่มสอนการใช้งาน
 */
export function TourWelcome({ force, name, department, packs }: { force: boolean; name: string; department: string | null; packs: Pick<TourPack, "id" | "name" | "desc">[] }) {
  const pathname = usePathname();
  const [welcome, setWelcome] = useState(force);
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);

  useEffect(() => {
    const onDone = (e: Event) => {
      if ((e as CustomEvent<string>).detail === "basics" && packs.length > 0) {
        setPicked([]);
        setPicking(true);
      }
    };
    window.addEventListener(TOUR_FINISHED, onDone);
    return () => window.removeEventListener(TOUR_FINISHED, onDone);
  }, [packs.length]);

  // ขึ้นเฉพาะหน้าแรก — เปิดจากลิงก์แจ้งเตือน/LINE ไปหน้าอื่นไม่โดนขวาง
  const showWelcome = welcome && pathname === "/";
  if (!showWelcome && !picking) return null;

  const close = () => {
    setWelcome(false);
    void markTourAction("");
  };
  const primary = "min-h-12 rounded-(--radius) bg-(--brand-navy) px-5 text-base font-semibold text-white disabled:opacity-50";
  const quiet = "min-h-11 text-sm text-(--ink-soft) underline";

  return (
    <div className="fixed inset-0 z-[150] flex items-end justify-center bg-black/50 p-3 sm:items-center" role="dialog" aria-modal="true" aria-label={picking ? "เลือกเรื่องที่อยากรู้" : "เริ่มใช้งาน"}>
      <div className="flex max-h-[90dvh] w-full max-w-md flex-col gap-3 overflow-y-auto rounded-2xl border border-(--line) bg-(--bg) p-5 text-(--ink) shadow-2xl">
        {picking ? (
          <>
            <h2 className="text-lg font-bold">เก่งมาก จบพื้นฐานแล้ว</h2>
            <p className="text-sm text-(--ink-soft)">อยากรู้เรื่องไหนต่อ เลือกได้หลายเรื่อง{department ? ` · แผนกของคุณ: ${department}` : ""}</p>
            <div className="flex flex-col gap-2">
              {packs.map((p) => {
                const on = picked.includes(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setPicked(on ? picked.filter((x) => x !== p.id) : [...picked, p.id])}
                    className={`flex min-h-12 items-center gap-3 rounded-(--radius) border px-3 py-2 text-left ${on ? "border-(--brand-navy) bg-(--bg-soft)" : "border-(--line)"}`}
                  >
                    <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border ${on ? "border-(--brand-navy) bg-(--brand-navy) text-white" : "border-(--line)"}`}>{on && <Check className="h-3.5 w-3.5" />}</span>
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold">{p.name}</span>
                      <span className="block text-xs text-(--ink-soft)">{p.desc}</span>
                    </span>
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              data-testid="tour-pick-start"
              disabled={picked.length === 0}
              onClick={() => {
                setPicking(false);
                startGuidedTour(`packs:${picked.join(",")}`, { returnTo: "/" });
              }}
              className={primary}
            >
              เรียนเรื่องที่เลือก
            </button>
            <button type="button" data-testid="tour-pick-later" onClick={() => setPicking(false)} className={quiet}>
              ไว้ทีหลัง
            </button>
          </>
        ) : (
          <>
            <h2 className="text-center text-xl font-bold">สวัสดีครับ {name}</h2>
            <p className="text-center text-sm text-(--ink-soft)">มาลองใช้ด้วยกัน เรื่องที่ทุกคนต้องใช้ ประมาณ 3 นาที ระบบจะชี้ให้ทีละจุดบนหน้าจริง</p>
            <button
              type="button"
              data-testid="tour-welcome-start"
              onClick={() => {
                close();
                startGuidedTour("basics", { returnTo: "/" });
              }}
              className={primary}
            >
              เริ่มเลย
            </button>
            <button type="button" data-testid="tour-welcome-skip" onClick={close} className={quiet}>
              ข้ามไปก่อน
            </button>
          </>
        )}
      </div>
    </div>
  );
}
