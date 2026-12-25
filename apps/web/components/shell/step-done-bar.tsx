"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Check, X } from "lucide-react";
import type { StepAfter } from "@/lib/onboarding/next-step";
import { useMoreUiTx } from "@/lib/area-tx/more-ui";
import { translateData } from "@/lib/onboarding/translate";
import { useOnboardingTranslate } from "@/lib/onboarding/use-translate";

const KEY = "sb-step-now";
const EVERY_MS = 4_000;
const GIVE_UP_MS = 20 * 60_000;
/** หน้าที่บอกขั้นต่อไปอยู่แล้ว ไม่ต้องมีแถบซ้ำ */
const HAS_LIST = ["/", "/start"];
const HAS_OWN = ["/start/workplace"];

const read = () => {
  try {
    return sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
};
const write = (id: string | null) => {
  try {
    if (id) sessionStorage.setItem(KEY, id);
    else sessionStorage.removeItem(KEY);
  } catch {
    // โหมดส่วนตัว — ไม่มีแถบ ใช้การ์ดบนหน้าหลักตามปกติ
  }
};

/**
 * "เสร็จแล้ว ไปขั้นต่อไป" (ผู้ใช้ 23/12/2569) — กดปุ่มจากการ์ด/รายการเริ่มต้นใช้งานไปทำข้อไหน จำข้อนั้นไว้
 * พอเสร็จจริงตามข้อมูล แถบขึ้นบนหน้าที่ทำอยู่ กดไปข้อถัดไปได้เลย ไม่ต้องกลับหน้าหลัก
 * ปุ่มที่เริ่มข้อมี data-step-go ซึ่งมีเฉพาะบริษัทที่สมัครเอง · บริษัทอื่นไม่มีการเรียกเซิร์ฟเวอร์เลย
 */
export function StepDoneBar() {
  const tx = useMoreUiTx();
  const pathname = usePathname();
  const tr = useOnboardingTranslate();
  const [after, setAfter] = useState<StepAfter | null>(null);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const id = (e.target as Element | null)?.closest?.("[data-step-go]")?.getAttribute("data-step-go");
      if (!id) return;
      write(id);
      setAfter(null);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  useEffect(() => {
    if (HAS_LIST.includes(pathname)) {
      write(null);
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setAfter(null);
      return;
    }
    if (HAS_OWN.includes(pathname) || !read()) return;
    let stopped = false;
    let busy = false;
    // ข้อถัดไปอาจอยู่หน้าเดิม (ชวนทีม → ชวน Boss) — จำเฉพาะข้อที่ขึ้นแถบไปแล้ว ไม่หยุดเช็กทั้งหน้า
    let shownFor: string | null = null;
    let began = Date.now();
    const check = async () => {
      const from = read();
      if (stopped || busy || !from || from === shownFor || document.visibilityState !== "visible") return;
      if (Date.now() - began > GIVE_UP_MS) return;
      // หน้าต่างยังเปิดอยู่ = ยังทำไม่จบ ไม่ขึ้นแถบทับปุ่มในหน้าต่าง
      if (document.querySelector('[role="dialog"]')) return;
      // ตัวนำสอนยังชี้จุดที่ควรทำในหน้านี้อยู่ (เช่น ส่งลิงก์ที่เพิ่งสร้าง)
      if (document.querySelector("[data-coach-root]")) return;
      busy = true;
      try {
        const r = await fetch(`/api/onboarding/next?from=${encodeURIComponent(from)}`, { cache: "no-store" });
        if (!r.ok) return;
        const d = (await r.json()) as StepAfter;
        if (!stopped && d.done && read() === from) {
          setAfter(d);
          shownFor = from;
          began = Date.now();
        }
      } catch {
        // เน็ตหลุด — ลองใหม่รอบหน้า
      } finally {
        busy = false;
      }
    };
    const timer = window.setInterval(() => void check(), EVERY_MS);
    const first = window.setTimeout(() => void check(), 1_000);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      window.clearTimeout(first);
    };
  }, [pathname]);

  const shown = !!after?.done && !HAS_LIST.includes(pathname) && !HAS_OWN.includes(pathname);
  // แถบลอยอยู่ล่างจอ — เว้นที่ท้ายหน้าให้เลื่อนปุ่มสุดท้ายขึ้นมาพ้นแถบได้
  useEffect(() => {
    if (!shown) return;
    const root = document.documentElement;
    root.style.scrollPaddingBottom = "220px";
    return () => {
      root.style.scrollPaddingBottom = "";
    };
  }, [shown]);

  if (!shown || !after || !tr) return null;
  // ชื่องาน (ข้อ task) เป็นข้อความของผู้ใช้ ไม่แปล
  const next = after.next && translateData(after.next, tr, after.next.id.startsWith("task|") ? ["title"] : []);
  const message = after.message && tr(after.message);
  const close = () => {
    write(null);
    setAfter(null);
  };
  return (
    <>
    <div aria-hidden className="h-36" />
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(80px+env(safe-area-inset-bottom,0px))] z-[62] flex justify-center px-3 lg:bottom-6">
      <section role="status" data-testid="step-done" className="pointer-events-auto w-full max-w-md rounded-(--radius-lg) border border-(--brand-navy) bg-(--bg) p-3 shadow-[0_12px_32px_-8px_rgba(17,17,17,0.28)]">
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-emerald-600 text-white">
            <Check className="h-4 w-4" strokeWidth={3} aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <p className="m-0 text-sm text-(--ink-soft)">{message}{next ? ` · ${next.label}` : ""}</p>
            <p className="m-0 text-base font-semibold break-words text-(--ink)" data-testid="step-done-next">
              {next ? next.title : tx.raw("k100")}
            </p>
          </div>
          <button type="button" onClick={close} aria-label={tx.raw("k94")} className="-mt-1 -mr-1 grid h-10 w-10 shrink-0 cursor-pointer place-items-center rounded-full text-(--ink-soft) hover:bg-(--bg-soft)">
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>
        <Link
          href={next?.href ?? "/"}
          data-step-go={next?.id}
          onClick={next ? undefined : close}
          data-testid="step-done-go"
          className="mt-2 flex min-h-11 items-center justify-center rounded-(--radius) bg-(--brand-navy) px-5 text-sm font-semibold text-white hover:brightness-110"
        >
          {next ? next.text : tx.raw("k101")}
        </Link>
      </section>
    </div>
    </>
  );
}
