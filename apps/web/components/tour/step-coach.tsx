"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { COACH_PATHS, JOIN_CUES, SIGNUP_CUES, cuesFor, type Cue } from "@/lib/onboarding/coach-cues";
import { useMoreUiTx } from "@/lib/area-tx/more-ui";
import { translateData } from "@/lib/onboarding/translate";
import { useOnboardingTranslate } from "@/lib/onboarding/use-translate";
import { hasWords, pageIsEnglish } from "@/lib/onboarding/match-en";

const OFF = "sb-coach-off";
export const COACH_ON = "sb-coach-on";
const DIALOG = "[role='dialog'],[role='alertdialog']";
const store = (k: "localStorage" | "sessionStorage", key: string) => {
  try {
    return window[k].getItem(key);
  } catch {
    return null;
  }
};

const seen = (el: Element) => {
  const r = el.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0 || el.closest("[data-coach-root]")) return false;
  const cs = getComputedStyle(el);
  return cs.visibility !== "hidden" && cs.opacity !== "0";
};
const words = (el: Element) => (el.textContent ?? "").replace(/\s+/g, " ").replace(/▼$/, "").trim();
function matches(label: string, at: Exclude<Cue["at"], string>) {
  const en = at.btnEn && pageIsEnglish() ? at.btnEn : null;
  if (at.exact) return label === at.btn || label === en;
  return label.includes(at.btn) || (!!en && hasWords(label, en));
}
function locate(at: Cue["at"]): HTMLElement | null {
  if (typeof at === "string") return Array.from(document.querySelectorAll<HTMLElement>(at)).find(seen) ?? null;
  const hits = Array.from(document.querySelectorAll<HTMLElement>("button,[role='button'],[role='combobox']")).filter((e) => seen(e) && matches(words(e), at));
  // หน้าต่างเปิดอยู่ = เอาปุ่มในหน้าต่างก่อน
  return hits.find((e) => e.closest(DIALOG)) ?? hits[0] ?? null;
}
function finished(c: Cue, el: HTMLElement, acked: Set<string>, scope: string) {
  if (acked.has(scope + c.id)) return true;
  if (c.until && document.querySelector(c.until)) return true;
  if (c.has && document.querySelector<HTMLInputElement>(c.has)?.value) return true;
  if (!c.filled) return false;
  const f = el as HTMLInputElement;
  if (document.activeElement === el || f.value.trim() === "" || !f.validity.valid) return false;
  // กรอกเสร็จครั้งหนึ่งแล้ว กลับไปแตะแก้ก็ไม่ชี้ซ้ำ
  acked.add(scope + c.id);
  return true;
}

interface Spot {
  cue: Cue;
  scope: string;
  n: number;
  total: number;
  top: number;
  left: number;
  width: number;
  height: number;
}

/** ตัวนำสอนบนหน้าจริง: กรอบชี้จุดที่ต้องทำ + กล่องข้อความสั้น · หน้าเว็บกดได้ตามปกติ ทำแล้วเลื่อนไปจุดต่อไปเอง */
export function StepCoach({ only }: { only?: "signup" | "join" }) {
  const tx = useMoreUiTx();
  const pathname = usePathname() ?? "/";
  const tr = useOnboardingTranslate();
  const ready = !!tr;
  const [spot, setSpot] = useState<Spot | null>(null);
  const [on, setOn] = useState(0);
  const acked = useRef(new Set<string>());
  const closed = useRef(new Set<string>());
  const boxRef = useRef<HTMLDivElement>(null);
  const [boxH, setBoxH] = useState(120);

  useEffect(() => {
    const again = () => {
      closed.current.clear();
      acked.current.clear();
      setOn((v) => v + 1);
    };
    window.addEventListener(COACH_ON, again);
    return () => window.removeEventListener(COACH_ON, again);
  }, []);

  useEffect(() => {
    // อ่านข้อที่กำลังทำทุกรอบ — ข้อถัดไปอาจอยู่หน้าเดิม
    const cuesNow = () => (only === "signup" ? SIGNUP_CUES : only === "join" ? JOIN_CUES : cuesFor(pathname, store("sessionStorage", "sb-step-now")?.split("|")[0] ?? null));
    let cues = cuesNow();
    let target: HTMLElement | null = null;
    let last = "";
    let timer = 0;
    const began = Date.now();
    const hide = () => {
      target = null;
      last = "";
      setSpot(null);
    };
    const tick = () => {
      if (store("localStorage", OFF)) return hide();
      cues = cuesNow();
      if (!cues.length) return hide();
      // หน้าหลัก/รายการของบริษัทที่ไม่ได้สมัครเองไม่มีป้ายข้อ — เลิกมองหา
      if ((pathname === "/" || pathname === "/start") && !document.querySelector("[data-step-go]") && Date.now() - began > 8_000) {
        window.clearInterval(timer);
        return hide();
      }
      const scope = `${window.location.pathname}${window.location.search}#`;
      if (closed.current.has(scope) || document.querySelector("[data-tour-root],[data-testid='step-done']")) return hide();
      const dialogs = Array.from(document.querySelectorAll(DIALOG)).filter(seen);
      for (const [i, cue] of cues.entries()) {
        const el = locate(cue.at);
        if (!el || finished(cue, el, acked.current, scope)) continue;
        if (dialogs.length && !dialogs.some((d) => d.contains(el))) return hide();
        const r = el.getBoundingClientRect();
        if (scope + cue.id !== last) {
          last = scope + cue.id;
          if (r.top < 80 || r.bottom > window.innerHeight - 200) el.scrollIntoView({ block: "center", behavior: "smooth" });
        }
        target = el;
        const next: Spot = { cue, scope, n: i + 1, total: cues.length, top: r.top, left: r.left, width: r.width, height: r.height };
        setSpot((p) => (p && p.cue === cue && p.scope === scope && p.top === next.top && p.left === next.left && p.width === next.width && p.height === next.height ? p : next));
        return;
      }
      hide();
    };
    const onClick = (e: MouseEvent) => {
      if (!target?.contains(e.target as Node)) return;
      const cue = cues.find((c) => last.endsWith(`#${c.id}`));
      if (cue?.once) acked.current.add(last);
    };
    // ภาษาอังกฤษรอคำแปลโหลดก่อน กล่องจะได้ไม่วาบเป็นไทย
    if (ready && (only || COACH_PATHS.includes(pathname))) {
      timer = window.setInterval(tick, 120);
      document.addEventListener("click", onClick, true);
      window.addEventListener("scroll", tick, true);
    }
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("scroll", tick, true);
      setSpot(null);
    };
  }, [pathname, only, on, ready]);

  useEffect(() => {
    if (boxRef.current) setBoxH(boxRef.current.offsetHeight);
  }, [spot?.cue]);

  if (!spot || !tr) return null;
  const cue = translateData(spot.cue, tr);
  const vw = document.documentElement.clientWidth;
  const vh = window.innerHeight;
  const W = Math.min(320, vw - 24);
  const under = spot.top + spot.height + 16;
  const over = spot.top - 16 - boxH;
  // เหนือจุดก่อน — ข้างบนคือช่องที่ทำไปแล้ว ข้างล่างคือช่องที่ต้องแตะต่อ
  const below = over < 8 || (!!cue.under && under + boxH <= vh - 8);
  const top = Math.max(8, Math.min(below ? under : over, vh - boxH - 8));
  const left = Math.max(12, Math.min(spot.left + spot.width / 2 - W / 2, vw - W - 12));
  const tip = Math.max(18, Math.min(spot.left + spot.width / 2 - left, W - 18));
  const attached = below ? top === under : top === over;
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  const close = (forever: boolean) => {
    closed.current.add(spot.scope);
    if (forever) {
      try {
        localStorage.setItem(OFF, "1");
      } catch {
        // โหมดส่วนตัว — ปิดเฉพาะหน้านี้
      }
    }
    setSpot(null);
  };
  return (
    <div data-coach-root>
      <div
        aria-hidden
        className="pointer-events-none fixed z-[195] rounded-xl"
        style={{ top: spot.top - 6, left: spot.left - 6, width: spot.width + 12, height: spot.height + 12, boxShadow: "0 0 0 3px #5b9dff, 0 0 0 7px rgba(91,157,255,0.3), 0 0 0 9999px rgba(5,10,20,0.45)" }}
      />
      <div
        ref={boxRef}
        role="status"
        data-testid="coach"
        data-cue={cue.id}
        onPointerDown={stop}
        onMouseDown={stop}
        onTouchStart={stop}
        className="pointer-events-auto fixed z-[196] rounded-(--radius-lg) bg-(--bg) p-3 text-(--ink) shadow-2xl"
        style={{ top, left, width: W }}
      >
        {attached && <span aria-hidden className="absolute h-3 w-3 rotate-45 bg-(--bg)" style={{ left: tip - 6, ...(below ? { top: -6 } : { bottom: -6 }) }} />}
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <p className="m-0 text-base font-semibold">{cue.title}</p>
            {cue.body && <p className="m-0 mt-0.5 text-sm text-(--ink-soft)">{cue.body}</p>}
          </div>
          <button type="button" aria-label={tx.raw("k124")} data-testid="coach-close" onClick={() => close(false)} className="-mt-1.5 -mr-1.5 grid h-10 w-10 shrink-0 cursor-pointer place-items-center rounded-full text-(--ink-soft) hover:bg-(--bg-soft)">
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>
        <div className="mt-2 flex items-center justify-between gap-2">
          <button type="button" data-testid="coach-off" onClick={() => close(true)} className="min-h-10 cursor-pointer text-sm text-(--ink-soft) hover:underline">{tx.raw("k125")}</button>
          {cue.ok ? (
            <button
              type="button"
              data-testid="coach-ok"
              onClick={() => acked.current.add(spot.scope + cue.id)}
              className="min-h-10 cursor-pointer rounded-(--radius) bg-(--brand-navy) px-4 text-sm font-semibold text-white hover:brightness-110"
            >
              {cue.ok}
            </button>
          ) : cue.filled ? (
            // กดแล้วออกจากช่อง (blur) — กรอกถูกต้องแล้วตัวชี้เลื่อนไปเอง
            <button
              type="button"
              data-testid="coach-next"
              onClick={() => (document.activeElement as HTMLElement | null)?.blur()}
              className="min-h-10 cursor-pointer rounded-(--radius) bg-(--brand-navy) px-4 text-sm font-semibold text-white hover:brightness-110"
            >{tx.raw("k126")}</button>
          ) : (
            spot.total > 1 && <span className="text-sm text-(--ink-soft)">{spot.n} / {spot.total}</span>
          )}
        </div>
      </div>
    </div>
  );
}

/** เปิดตัวนำสอนกลับมา (หน้าเริ่มต้นใช้งาน) */
export function CoachOnButton() {
  const tx = useMoreUiTx();
  return (
    <button
      type="button"
      data-testid="coach-on"
      onClick={() => {
        try {
          localStorage.removeItem(OFF);
        } catch {
          // โหมดส่วนตัว
        }
        window.dispatchEvent(new Event(COACH_ON));
      }}
      className="cursor-pointer text-(--brand-navy) underline"
    >{tx.raw("k127")}</button>
  );
}
