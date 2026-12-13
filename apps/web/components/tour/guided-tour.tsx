"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { HelpCircle, X } from "lucide-react";
import { tourName, tourSteps, type GuideRole, type TourTarget } from "@/lib/onboarding/guides";
import { TOUR_EVENT, readTour, writeTour, type TourState } from "./tour-client";

/**
 * ทัวร์สอนใช้งานบนหน้าจริง (13/12/2569)
 * - กรอบไฮไลต์ชี้จุดบนหน้าจริงทีละจุด + กล่องคำอธิบาย (ถัดไป / ย้อนกลับ / ปิด) · หน้าเว็บยังกดได้ตามปกติ
 * - จุดถัดไปอยู่อีกหน้า → พาไปเอง · ผู้ใช้กดไปหน้าอื่นเอง → ทัวร์หยุดรอ (ทำต่อ/ปิด)
 * - หาจุดไม่เจอ (ไม่มีข้อมูล / ไม่มีสิทธิ์) → ขึ้นคำอธิบายกลางจอแทน ทัวร์ไม่ค้าง
 * - มีหน้าต่าง (dialog) เปิดอยู่ → ย่อเหลือแถบเล็ก ไม่บังหน้าต่าง
 * - ปุ่ม "สอนการใช้หน้านี้" ที่มุมจอ ขึ้นเฉพาะหน้าที่มีคู่มือ
 */

interface FlatPoint {
  path: string;
  step: number;
  target?: TourTarget;
  title: string;
  body: string;
}

function pathOnly(href: string) {
  return href.split("?")[0]!.split("#")[0]!;
}

function flatten(id: string): FlatPoint[] {
  const out: FlatPoint[] = [];
  tourSteps(id).forEach((s, step) => {
    const path = pathOnly(s.href);
    if (s.points?.length) for (const p of s.points) out.push({ path, step, target: p.target, title: p.title, body: p.body });
    else out.push({ path, step, title: s.title, body: s.why });
  });
  return out;
}

const norm = (t: string | null | undefined) => (t ?? "").replace(/\s+/g, " ").trim();

function isVisible(el: Element) {
  if (el.closest("[data-tour-root]")) return false;
  const r = el.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return false;
  const cs = getComputedStyle(el);
  return cs.visibility !== "hidden" && cs.display !== "none" && cs.opacity !== "0";
}

function findTarget(t: TourTarget): Element | null {
  if ("css" in t) {
    return Array.from(document.querySelectorAll(t.css)).find(isVisible) ?? null;
  }
  if ("h" in t) {
    const h = Array.from(document.querySelectorAll("h1,h2,h3,h4")).find((e) => isVisible(e) && norm(e.textContent).startsWith(t.h));
    if (!h) return null;
    // ชี้ทั้งการ์ดที่หัวข้ออยู่ (กรอบมีเส้นขอบ) — การ์ดสูงเกินจอ = ชี้แค่หัวข้อ
    let c: Element | null = h.parentElement;
    for (let n = 0; c && n < 5; n++, c = c.parentElement) {
      if (c === document.body || c.tagName === "MAIN") break;
      if (parseFloat(getComputedStyle(c).borderTopWidth) > 0) {
        return c.getBoundingClientRect().height <= window.innerHeight * 0.85 ? c : h;
      }
    }
    return h;
  }
  const hits = Array.from(document.querySelectorAll("button,a,[role='button'],[role='tab'],summary")).filter((e) => {
    if (!isVisible(e)) return false;
    const label = `${norm(e.textContent)} ${e.getAttribute("aria-label") ?? ""} ${e.getAttribute("title") ?? ""}`;
    return label.includes(t.btn);
  });
  // หลายอันตรง → เอาอันที่ข้อความสั้นสุด (ตรงที่สุด)
  hits.sort((a, b) => norm(a.textContent).length - norm(b.textContent).length);
  return hits[0] ?? null;
}

function dialogOpen() {
  return Array.from(document.querySelectorAll("[role='dialog'],[role='alertdialog'],dialog[open]")).some((d) => isVisible(d));
}

type Status = "idle" | "searching" | "found" | "missing" | "blocked";

const MANAGE_TOURS = ["start", "module:hr", "module:report_task", "module:maintenance", "module:chat", "departments", "invite", "try", "owner"];

export function GuidedTour({ role, canManage, only }: { role: GuideRole | null; canManage: boolean; /** รับเฉพาะทัวร์ที่ id ขึ้นต้นแบบนี้ (หน้าสมัคร) */ only?: string }) {
  const router = useRouter();
  const pathname = usePathname() ?? "/";
  const [tour, setTour] = useState<TourState | null>(null);
  const [nonce, setNonce] = useState(0);
  const [paused, setPaused] = useState(false);
  const [status, setStatus] = useState<Status>("idle");
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [modal, setModal] = useState(false);
  const [vw, setVw] = useState(1024);
  const [vh, setVh] = useState(768);
  const elRef = useRef<Element | null>(null);
  /** ทัวร์สั่งเปลี่ยนหน้าเอง (ไม่ใช่ผู้ใช้กดไปเอง) — from = หน้าก่อนเปลี่ยน */
  const navRef = useRef<{ from: string } | null>(null);
  /** การเปลี่ยนจุดมาจากปุ่มทัวร์ (ให้พาไปหน้าได้) — ตอนเปิดเว็บใหม่แล้วทัวร์ค้างอยู่ จะหยุดรอแทนการพาไปเอง */
  const moveRef = useRef(false);
  /** เพิ่งมาถึงหน้าของจุดนี้เมื่อไร — ถูกเด้งออกทันที (ไม่มีสิทธิ์) ≠ ผู้ใช้กดไปเอง */
  const arrivedRef = useRef(0);

  const flat = useMemo(() => (tour ? flatten(tour.id) : []), [tour?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const point = tour ? flat[tour.i] : undefined;

  const go = useCallback((s: TourState | null) => {
    moveRef.current = !!s;
    writeTour(s);
    setTour(s);
    setNonce((n) => n + 1);
  }, []);

  const finish = useCallback(() => {
    const back = tour?.returnTo;
    go(null);
    setStatus("idle");
    setPaused(false);
    if (back && pathOnly(back) !== window.location.pathname) router.push(back);
    else router.refresh();
  }, [go, router, tour?.returnTo]);

  // โหลดทัวร์ที่ค้างไว้ + ฟังคำสั่งเริ่มทัวร์จากปุ่ม "สอนฉัน"
  useEffect(() => {
    // หน้าสมัครรับเฉพาะทัวร์สมัคร · ในระบบไม่รับทัวร์สมัครที่ค้างมา
    const mine = (s: TourState | null) => (!s ? null : only ? (s.id.startsWith(only) ? s : null) : s.id.startsWith("signup-") ? null : s);
    setTour(mine(readTour()));
    const onSync = (e: Event) => setTour(mine((e as CustomEvent<TourState | null>).detail));
    const onStart = (e: Event) => {
      const d = (e as CustomEvent<{ id: string; step: number; returnTo?: string }>).detail;
      if (only && !d.id.startsWith(only)) return;
      const pts = flatten(d.id);
      if (!pts.length) return;
      const i = Math.max(0, pts.findIndex((p) => p.step >= d.step));
      setPaused(false);
      go({ id: d.id, i, returnTo: d.returnTo ?? window.location.pathname + window.location.search });
    };
    const onSize = () => {
      setVw(window.innerWidth);
      setVh(window.innerHeight);
    };
    onSize();
    window.addEventListener(TOUR_EVENT, onSync);
    window.addEventListener(`${TOUR_EVENT}:start`, onStart);
    window.addEventListener("resize", onSize);
    return () => {
      window.removeEventListener(TOUR_EVENT, onSync);
      window.removeEventListener(`${TOUR_EVENT}:start`, onStart);
      window.removeEventListener("resize", onSize);
    };
  }, [go, only]);

  // เปิดครั้งแรก: หน้าเริ่มต้นใช้งาน (คนตั้งค่าบริษัท) / วันแรกของคุณ (ทุกคน) → เริ่มทัวร์ให้เอง 1 ครั้งต่อเครื่อง
  useEffect(() => {
    if (tour) return;
    const auto = pathname === "/start" && canManage ? "start" : pathname === "/welcome" && role ? `role:${role}` : null;
    if (!auto) return;
    const key = `sb-tour-seen:${pathname}`;
    try {
      if (localStorage.getItem(key)) return;
    } catch {
      return;
    }
    const t = setTimeout(() => {
      try {
        localStorage.setItem(key, "1");
      } catch {
        /* เขียนไม่ได้ = เปิดเองทุกครั้ง ปิดได้ */
      }
      go({ id: auto, i: 0, returnTo: pathname });
    }, 600);
    return () => clearTimeout(t);
  }, [pathname, tour, canManage, role, go]);

  // จุดเปลี่ยน (กดถัดไป/ย้อนกลับ/เริ่ม) → ถ้าอยู่อีกหน้า พาไป
  useEffect(() => {
    if (!tour) return;
    if (!point) {
      finish();
      return;
    }
    if (!moveRef.current) return;
    moveRef.current = false;
    setPaused(false);
    if (window.location.pathname === point.path) return;
    navRef.current = { from: window.location.pathname };
    setStatus("searching");
    router.push(point.path);
    // หน้าเดิมเปลี่ยนลิงก์ทับ (เช่น หน้าต่างปิดแล้ว replace URL) → ลองพาไปใหม่ ไม่ได้ภายใน ~20 วิ = ข้ามขั้นนี้ได้
    const target = point.path;
    let tries = 0;
    let timer = 0;
    const check = () => {
      if (!navRef.current || window.location.pathname === target) return;
      if (++tries < 4) {
        router.push(target);
        timer = window.setTimeout(check, 5000);
      } else {
        navRef.current = null;
        setStatus("blocked");
      }
    };
    timer = window.setTimeout(check, 5000);
    return () => clearTimeout(timer);
  }, [nonce]); // eslint-disable-line react-hooks/exhaustive-deps

  // หน้าเปลี่ยน: มาถึงหน้าที่ต้องไป / โดนเด้งไปหน้าอื่น (ไม่มีสิทธิ์) / ผู้ใช้กดไปเอง (หยุดรอ)
  useEffect(() => {
    if (!tour || !point) return;
    if (pathname === point.path) {
      if (navRef.current) arrivedRef.current = Date.now();
      navRef.current = null;
      setPaused(false);
      return;
    }
    if (arrivedRef.current && Date.now() - arrivedRef.current < 4000) {
      arrivedRef.current = 0;
      setStatus("blocked");
      return;
    }
    if (navRef.current) {
      if (pathname !== navRef.current.from) {
        navRef.current = null;
        setStatus("blocked");
      }
      return;
    }
    if (status !== "blocked") setPaused(true);
  }, [pathname, tour?.id, tour?.i, nonce]); // eslint-disable-line react-hooks/exhaustive-deps

  // หาจุดที่ต้องชี้บนหน้านี้
  useEffect(() => {
    elRef.current = null;
    setRect(null);
    if (!tour || !point || paused || pathname !== point.path) return;
    if (!point.target) {
      setStatus("missing");
      return;
    }
    setStatus("searching");
    const target = point.target;
    const started = Date.now();
    let timer = 0;
    const tick = () => {
      const el = findTarget(target);
      if (el) {
        elRef.current = el;
        el.scrollIntoView({ block: "center", behavior: "smooth" });
        setStatus("found");
        return;
      }
      if (Date.now() - started > 6000) {
        setStatus("missing");
        return;
      }
      timer = window.setTimeout(tick, 250);
    };
    timer = window.setTimeout(tick, 150);
    return () => clearTimeout(timer);
  }, [tour?.id, tour?.i, pathname, paused, nonce]); // eslint-disable-line react-hooks/exhaustive-deps

  // ตามตำแหน่งจุดตอนเลื่อนจอ/หน้าเปลี่ยนขนาด + ดูว่ามีหน้าต่างเปิดอยู่ไหม
  useEffect(() => {
    if (!tour) return;
    let raf = 0;
    const update = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        setModal(dialogOpen());
        const el = elRef.current;
        if (!el) return;
        if (!el.isConnected || !isVisible(el)) {
          // หน้ารีเรนเดอร์ใหม่ → หาใหม่
          const again = point?.target ? findTarget(point.target) : null;
          elRef.current = again;
          if (!again) {
            setRect(null);
            return;
          }
        }
        const r = elRef.current!.getBoundingClientRect();
        setRect((old) => (old && old.top === r.top && old.left === r.left && old.width === r.width && old.height === r.height ? old : r));
      });
    };
    update();
    const iv = window.setInterval(update, 200);
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    return () => {
      clearInterval(iv);
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
    };
  }, [tour?.id, tour?.i, status]); // eslint-disable-line react-hooks/exhaustive-deps

  // ปุ่ม "สอนการใช้หน้านี้" — ทัวร์แรกที่มีขั้นอยู่หน้านี้ (คนตั้งค่าบริษัท: ทัวร์ตั้งค่าก่อน แล้วค่อยคู่มือบทบาท)
  const helpFor = useMemo(() => {
    if (pathname === "/") return null;
    const ids = [...(canManage ? MANAGE_TOURS : []), ...(role ? [`role:${role}`] : [])];
    for (const id of ids) {
      const step = tourSteps(id).findIndex((s) => pathOnly(s.href) === pathname && (s.points?.length ?? 0) > 0);
      if (step >= 0) return { id, step };
    }
    return null;
  }, [pathname, canManage, role]);

  const startHere = () => {
    if (!helpFor) return;
    const pts = flatten(helpFor.id);
    const i = Math.max(0, pts.findIndex((p) => p.step >= helpFor.step));
    setPaused(false);
    go({ id: helpFor.id, i, returnTo: pathname });
  };

  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  const shield = { onPointerDown: stop, onMouseDown: stop, onTouchStart: stop };

  const helpButton = helpFor && (
    <button
      type="button"
      data-testid="tour-help"
      onClick={startHere}
      aria-label="สอนการใช้หน้านี้"
      className="fixed bottom-[calc(150px+env(safe-area-inset-bottom))] right-4 z-[45] inline-flex h-11 items-center gap-1.5 rounded-full border border-(--line) bg-(--bg) px-3 text-sm font-semibold text-(--brand-navy) shadow-[0_4px_14px_rgba(15,23,42,0.15)] hover:bg-(--bg-soft) lg:bottom-[92px] lg:right-6"
    >
      <HelpCircle className="h-5 w-5" />
      <span className="hidden sm:inline">สอนการใช้หน้านี้</span>
    </button>
  );

  if (!tour || !point) return helpButton || null;

  const name = tourName(tour.id);
  const total = flat.length;
  // เปิดหน้านี้ไม่ได้ → ข้ามทุกจุดของหน้านี้ทีเดียว
  const nextIndex = status === "blocked" ? flat.findIndex((p, k) => k > tour.i && p.path !== point.path) : tour.i + 1;
  const last = nextIndex < 0 || nextIndex >= total;
  const next = () => (last ? finish() : go({ ...tour, i: nextIndex }));
  const back = () => tour.i > 0 && go({ ...tour, i: tour.i - 1 });

  if (paused) {
    return (
      <>
        {helpButton}
        <div data-tour-root {...shield} className="fixed inset-x-3 bottom-[calc(84px+env(safe-area-inset-bottom))] z-[200] mx-auto flex max-w-md items-center gap-2 rounded-2xl border border-(--line) bg-(--bg) p-3 shadow-2xl lg:bottom-6" data-testid="tour-paused">
          <span className="min-w-0 flex-1 text-sm text-(--ink)">
            ทัวร์ &quot;{name}&quot; หยุดไว้ <span className="text-(--ink-soft)">(ขั้นที่ {tour.i + 1} จาก {total})</span>
          </span>
          <button type="button" data-testid="tour-resume" onClick={() => go({ ...tour })} className="rounded-(--radius) bg-(--brand-navy) px-3 py-1.5 text-sm font-semibold text-white">
            ทำต่อ
          </button>
          <button type="button" data-testid="tour-close" onClick={finish} className="rounded-(--radius) px-2 py-1.5 text-sm text-(--ink-soft) hover:bg-(--bg-soft)">
            ปิด
          </button>
        </div>
      </>
    );
  }

  if (status === "searching" || status === "idle") {
    return (
      <>
        {helpButton}
        <div data-tour-root className="pointer-events-none fixed inset-x-0 bottom-[calc(84px+env(safe-area-inset-bottom))] z-[200] flex justify-center lg:bottom-6">
          <span className="rounded-full bg-(--ink) px-4 py-2 text-sm text-(--bg) shadow-lg">กำลังพาไปจุดถัดไป…</span>
        </div>
      </>
    );
  }

  const header = (
    <div className="flex items-center gap-2">
      <span className="min-w-0 flex-1 truncate text-xs font-semibold text-(--ink-soft)" data-testid="tour-count">
        {name} · ขั้นที่ {tour.i + 1} จาก {total}
      </span>
      <button type="button" aria-label="ปิดทัวร์" data-testid="tour-close" onClick={finish} className="-m-1 rounded-full p-1 text-(--ink-soft) hover:bg-(--bg-soft)">
        <X className="h-4 w-4" />
      </button>
    </div>
  );
  const buttons = (
    <div className="flex items-center justify-between gap-2">
      <button type="button" onClick={back} disabled={tour.i === 0} data-testid="tour-back" className="rounded-(--radius) border border-(--line) px-3 py-1.5 text-sm font-semibold text-(--ink) disabled:opacity-40">
        ย้อนกลับ
      </button>
      <button type="button" onClick={next} data-testid="tour-next" className="rounded-(--radius) bg-(--brand-navy) px-4 py-1.5 text-sm font-semibold text-white">
        {last ? "เสร็จแล้ว" : "ถัดไป"}
      </button>
    </div>
  );

  // มีหน้าต่างเปิดอยู่ (เช่น กดเพิ่ม…) → ย่อเป็นแถบเล็ก ไม่บัง
  if (modal) {
    return (
      <>
      {helpButton}
      <div data-tour-root {...shield} className="fixed inset-x-3 top-[max(8px,env(safe-area-inset-top))] z-[200] mx-auto flex max-w-md items-center gap-2 rounded-2xl border border-(--line) bg-(--bg) p-2.5 shadow-2xl" data-testid="tour-mini">
        <span className="min-w-0 flex-1 text-xs text-(--ink)">
          <b>{point.title}</b> · <span className="line-clamp-2 inline">{point.body}</span>
        </span>
        <button type="button" onClick={next} className="rounded-(--radius) bg-(--brand-navy) px-3 py-1 text-xs font-semibold text-white">
          {last ? "เสร็จแล้ว" : "ถัดไป"}
        </button>
        <button type="button" aria-label="ปิดทัวร์" onClick={finish} className="rounded-full p-1 text-(--ink-soft)">
          <X className="h-4 w-4" />
        </button>
      </div>
      </>
    );
  }

  const note =
    status === "blocked"
      ? "บัญชีของคุณเปิดหน้านี้ไม่ได้ ขั้นนี้ต้องให้คนที่มีสิทธิ์ทำ (เช่น Boss หรือฝ่ายบุคคล) กดถัดไปเพื่อข้าม"
      : status === "missing" && point.target
        ? "ยังไม่เห็นจุดนี้บนจอ (อาจยังไม่มีข้อมูล หรือต้องเลื่อนหน้า) อ่านคำอธิบายแล้วกดถัดไปได้"
        : null;

  const body = (
    <div className="flex flex-col gap-2">
      {header}
      <p className="m-0 text-base font-semibold text-(--ink)" data-testid="tour-title">
        {point.title}
      </p>
      <p className="m-0 text-sm leading-relaxed text-(--ink)">{point.body}</p>
      {note && <p className="m-0 rounded-(--radius) bg-(--bg-soft) px-2.5 py-1.5 text-xs text-(--ink-soft)">{note}</p>}
      <div className="h-1 overflow-hidden rounded-full bg-(--bg-soft)">
        <div className="h-full rounded-full bg-(--brand-navy)" style={{ width: `${((tour.i + 1) / total) * 100}%` }} />
      </div>
      {buttons}
    </div>
  );

  const card = "rounded-2xl border border-(--line) bg-(--bg) p-4 shadow-2xl";
  const spot = status === "found" && rect;
  const mobile = vw < 640;
  const W = Math.min(340, vw - 24);

  let calloutStyle: React.CSSProperties;
  if (mobile || !spot) {
    calloutStyle = mobile
      ? { left: 12, right: 12, bottom: "calc(12px + env(safe-area-inset-bottom))" }
      : { left: "50%", top: "50%", transform: "translate(-50%,-50%)", width: Math.min(420, vw - 24) };
  } else {
    const left = Math.min(Math.max(12, rect.left), vw - W - 12);
    const below = rect.bottom + 14;
    const sideTop = Math.min(Math.max(12, rect.top), vh - 260);
    // ข้างขวา/ซ้ายก่อน (ไม่บังช่องถัดไปของฟอร์ม) · ไม่มีที่ค่อยล่าง/บน
    if (rect.right + 18 + W + 12 <= vw) calloutStyle = { left: rect.right + 18, top: sideTop, width: W };
    else if (rect.left - 18 - W >= 12) calloutStyle = { left: rect.left - 18 - W, top: sideTop, width: W };
    else if (below + 230 < vh) calloutStyle = { left, top: below, width: W };
    else if (rect.top - 14 > 230) calloutStyle = { left, bottom: vh - rect.top + 14, width: W };
    else calloutStyle = { right: 24, bottom: 24, width: W };
  }

  return (
    <>
      {helpButton}
      <div data-tour-root>
        {spot ? (
          <div
            aria-hidden
            data-testid="tour-spot"
            className="pointer-events-none fixed z-[200] rounded-xl transition-all duration-200"
            style={{
              top: rect.top - 6,
              left: rect.left - 6,
              width: rect.width + 12,
              height: rect.height + 12,
              boxShadow: "0 0 0 3px var(--brand-navy), 0 0 0 9999px rgba(15,23,42,0.5)",
            }}
          />
        ) : (
          <div aria-hidden className="pointer-events-none fixed inset-0 z-[200] bg-[rgba(15,23,42,0.35)]" />
        )}
        <div {...shield} className={`fixed z-[201] ${card}`} style={calloutStyle} data-testid="tour-callout" role="region" aria-live="polite" aria-label="ทัวร์สอนใช้งาน">
          {body}
        </div>
      </div>
    </>
  );
}
