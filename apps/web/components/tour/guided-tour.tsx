"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Check, HelpCircle, Loader2, X } from "lucide-react";
import { translateData } from "@/lib/onboarding/translate";
import { useOnboardingTranslate } from "@/lib/onboarding/use-translate";
import { hasWords, pageIsEnglish } from "@/lib/onboarding/match-en";
import { BASICS_STEPS, canOpen, tourName, tourSteps, type GuideRole, type TourPack, type TourTarget } from "@/lib/onboarding/guides";
import { markTourAction } from "@/lib/onboarding/tour-progress-actions";
import { TOUR_FINISHED } from "./tour-welcome";
import { TOUR_MENU_EVENT } from "./tour-button";
import { TOUR_EVENT, readTour, writeTour, type TourState } from "./tour-client";
import { useMoreUiTx } from "@/lib/area-tx/more-ui";

/**
 * ทัวร์สอนใช้งานบนหน้าจริง (13/12/2569 · ปรับให้ลื่น 14/12/2569)
 * - กรอบไฮไลต์ชี้จุดบนหน้าจริงทีละจุด + กล่องคำอธิบาย · หน้าเว็บยังกดได้ตามปกติ
 * - กล่องเดิมค้างอยู่จนเจอจุดถัดไป แล้วเลื่อนไปหา (ไม่หายแล้วโผล่ใหม่ทุกครั้งที่กดถัดไป)
 * - จุดที่ตั้ง `click` = ให้ผู้ใช้กดของจริง แล้วไปข้อต่อไปเอง
 * - จุดอยู่ในหน้าต่าง (dialog) = สอนในหน้าต่างนั้น · หน้าต่างอื่นเปิดอยู่ = ย่อเป็นแถบเล็ก
 * - จุดถัดไปอยู่อีกหน้า → พาไปเอง · ผู้ใช้กดไปหน้าอื่นเอง → ทัวร์หยุดรอ (ทำต่อ/ปิด)
 * - หาจุดไม่เจอ (ไม่มีข้อมูล / ไม่มีสิทธิ์) → ขึ้นคำอธิบายกลางจอ
 * - ปุ่มสอนอยู่บนแถบบน (tour-button.tsx) เปิดเป็นเมนูเลือกเรื่อง · ไม่มีปุ่มลอยในระบบแล้ว
 */

interface FlatPoint {
  path: string;
  /** ที่อยู่เต็ม (มี ?tab=) ใช้ตอนพาไป */
  href: string;
  step: number;
  target?: TourTarget;
  click?: boolean;
  optional?: boolean;
  title: string;
  body: string;
}

function pathOnly(href: string) {
  return href.split("?")[0]!.split("#")[0]!;
}

/** พื้นฐาน/บทเรียนแผนก ตัดขั้นที่บัญชีเปิดหน้าไม่ได้ออก (ไม่พาไปชนหน้าไม่มีสิทธิ์) */
function flatten(id: string, menus: string[]): FlatPoint[] {
  const out: FlatPoint[] = [];
  const filtered = id === "basics" || id.startsWith("packs:");
  tourSteps(id).forEach((s, step) => {
    const path = pathOnly(s.href);
    if (filtered && !canOpen(s.href, menus)) return;
    if (s.points?.length) for (const p of s.points) out.push({ path, href: s.href, step, target: p.target, click: p.click, optional: p.optional, title: p.title, body: p.body });
    else out.push({ path, href: s.href, step, title: s.title, body: s.why });
  });
  return out;
}

/** อยู่หน้าของจุดนี้แล้วหรือยัง (รวม ?tab=) */
function atPage(p: FlatPoint) {
  if (window.location.pathname !== p.path) return false;
  const q = p.href.split("?")[1];
  if (!q) return true;
  const now = new URLSearchParams(window.location.search);
  return [...new URLSearchParams(q)].every(([k, v]) => now.get(k) === v);
}

const norm = (t: string | null | undefined) => (t ?? "").replace(/\s+/g, " ").trim();

function isVisible(el: Element) {
  if (el.closest("[data-tour-root]")) return false;
  const r = el.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return false;
  const cs = getComputedStyle(el);
  return cs.visibility !== "hidden" && cs.display !== "none" && cs.opacity !== "0";
}

const DIALOG = "[role='dialog'],[role='alertdialog'],dialog[open]";

function findTarget(t: TourTarget): Element | null {
  if ("css" in t) {
    // "a || b" = ลองตามลำดับ (เช่น ปุ่มเฉพาะมือถือก่อน ไม่เห็นค่อยใช้ของจอใหญ่)
    for (const css of t.css.split(" || ")) {
      const el = Array.from(document.querySelectorAll(css)).find(isVisible);
      if (el) return el;
    }
    return null;
  }
  if ("h" in t) {
    const h = Array.from(document.querySelectorAll("h1,h2,h3,h4")).find((e) => isVisible(e) && (norm(e.textContent).startsWith(t.h) || (!!t.hEn && pageIsEnglish() && norm(e.textContent).startsWith(t.hEn))));
    if (!h) return null;
    // ชี้ทั้งการ์ดที่หัวข้ออยู่ (กรอบมีเส้นขอบ) — การ์ดสูงเกินจอ = ชี้แค่หัวข้อ
    let c: Element | null = h.parentElement;
    for (let n = 0; c && n < 5; n++, c = c.parentElement) {
      if (c === document.body || c.tagName === "MAIN") break;
      if (parseFloat(getComputedStyle(c).borderTopWidth) > 0) {
        return c.getBoundingClientRect().height <= window.innerHeight * 0.6 ? c : h;
      }
    }
    return h;
  }
  const hits = Array.from(document.querySelectorAll("button,a,[role='button'],[role='tab'],summary")).filter((e) => {
    if (!isVisible(e)) return false;
    const label = `${norm(e.textContent)} ${e.getAttribute("aria-label") ?? ""} ${e.getAttribute("title") ?? ""}`;
    return label.includes(t.btn) || (!!t.btnEn && pageIsEnglish() && hasWords(label, t.btnEn));
  });
  // หลายอันตรง → เอาอันที่ข้อความสั้นสุด (ตรงที่สุด)
  hits.sort((a, b) => norm(a.textContent).length - norm(b.textContent).length);
  return hits[0] ?? null;
}

interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
}
const boxOf = (el: Element): Box => {
  const r = el.getBoundingClientRect();
  return { top: r.top, left: r.left, width: r.width, height: r.height };
};
const sameBox = (a: Box | null, b: Box | null) => a === b || (!!a && !!b && a.top === b.top && a.left === b.left && a.width === b.width && a.height === b.height);

const GAP = 16;
const EDGE = 12;
type Side = "top" | "bottom" | "left" | "right";

/** ที่วางกล่องบนจอใหญ่: ใต้ → บน → ขวา → ซ้าย → มุมล่างขวา (ลำดับเดิมทุกครั้ง กล่องจะไม่สลับฝั่งไปมา) */
function place(r: Box, w: number, h: number, vw: number, vh: number): { left: number; top: number; side: Side | null } {
  const clampX = (x: number) => Math.min(Math.max(EDGE, x), vw - w - EDGE);
  const clampY = (y: number) => Math.min(Math.max(EDGE, y), Math.max(EDGE, vh - h - EDGE));
  const cx = r.left + r.width / 2 - w / 2;
  if (r.top + r.height + GAP + h <= vh - EDGE) return { left: clampX(cx), top: r.top + r.height + GAP, side: "top" };
  if (r.top - GAP - h >= EDGE) return { left: clampX(cx), top: r.top - GAP - h, side: "bottom" };
  if (r.left + r.width + GAP + w <= vw - EDGE) return { left: r.left + r.width + GAP, top: clampY(r.top), side: "left" };
  if (r.left - GAP - w >= EDGE) return { left: r.left - GAP - w, top: clampY(r.top), side: "right" };
  return { left: vw - w - 24, top: clampY(vh - h - 24), side: null };
}

const MANAGE_TOURS = ["start", "module:hr", "module:report_task", "module:maintenance", "module:chat", "departments", "invite", "try", "owner"];

type View = { i: number; mode: "found" | "center" | "blocked" };

export function GuidedTour({
  role,
  canManage,
  only,
  menus = [],
  packs = [],
  done = [],
  welcomed = false,
}: {
  role: GuideRole | null;
  canManage: boolean;
  /** รับเฉพาะทัวร์ที่ id ขึ้นต้นแบบนี้ (หน้าสมัคร) */
  only?: string;
  /** เมนูที่บัญชีเปิดได้ · บทเรียนแผนกที่เลือกได้ · เรื่องที่เรียนจบแล้ว — ไม่ส่ง = ไม่มีเมนูเลือกเรื่อง (หน้าสมัคร) */
  menus?: string[];
  packs?: Pick<TourPack, "id" | "name" | "desc">[];
  done?: string[];
  welcomed?: boolean;
}) {
  const tx = useMoreUiTx();
  const [menu, setMenu] = useState(false);
  const [learned, setLearned] = useState<string[]>(done);
  const menusRef = useRef(menus);
  menusRef.current = menus;
  const router = useRouter();
  const pathname = usePathname() ?? "/";
  const [tour, setTour] = useState<TourState | null>(null);
  const [nonce, setNonce] = useState(0);
  const [paused, setPaused] = useState(false);
  const [blocked, setBlocked] = useState(false);
  /** สิ่งที่กำลังแสดงอยู่ — ตามหลัง tour.i จนกว่าจะเจอจุดใหม่ กล่องจึงไม่กะพริบ */
  const [view, setView] = useState<View | null>(null);
  const [slow, setSlow] = useState(false);
  const [rect, setRect] = useState<Box | null>(null);
  const [dialog, setDialog] = useState<"none" | "mine" | "other">("none");
  const [glide, setGlide] = useState(false);
  const [vw, setVw] = useState(1024);
  const [vh, setVh] = useState(768);
  const [cardH, setCardH] = useState(220);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const elRef = useRef<Element | null>(null);
  /** ทัวร์สั่งเปลี่ยนหน้าเอง (ไม่ใช่ผู้ใช้กดไปเอง) — from = หน้าก่อนเปลี่ยน */
  const navRef = useRef<{ from: string } | null>(null);
  /** การเปลี่ยนจุดมาจากปุ่มทัวร์ (ให้พาไปหน้าได้) — ตอนเปิดเว็บใหม่แล้วทัวร์ค้างอยู่ จะหยุดรอแทนการพาไปเอง */
  const moveRef = useRef(false);
  /** เพิ่งมาถึงหน้าของจุดนี้เมื่อไร — ถูกเด้งออกทันที (ไม่มีสิทธิ์) ≠ ผู้ใช้กดไปเอง */
  const arrivedRef = useRef(0);
  /** ทิศที่ผู้ใช้กดล่าสุด (ถัดไป = 1 · ย้อนกลับ = -1) — จุด optional ที่หาไม่เจอข้ามต่อไปทางเดิม */
  const dirRef = useRef(1);

  const flat = useMemo(() => (tour ? flatten(tour.id, menusRef.current) : []), [tour?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const point = tour ? flat[tour.i] : undefined;
  // ข้อความบนกล่องตามภาษา · null = ภาษาอังกฤษยังโหลดคำแปลไม่เสร็จ
  const tr = useOnboardingTranslate();
  const text = useMemo(() => (tr ? translateData(flat, tr) : null), [flat, tr]);

  const go = useCallback((s: TourState | null) => {
    moveRef.current = !!s;
    // กดถัดไปเร็ว ๆ หลังเพิ่งมาถึงหน้า ไม่ใช่ "โดนเด้งออก" — ไม่งั้นข้ามบทเรียนของหน้าถัดไปทั้งหน้า
    arrivedRef.current = 0;
    writeTour(s);
    setTour(s);
    setBlocked(false);
    setNonce((n) => n + 1);
    if (!s) {
      setView(null);
      elRef.current = null;
      setRect(null);
    }
  }, []);

  const finish = useCallback(() => {
    const back = tour?.returnTo;
    go(null);
    setPaused(false);
    if (back && pathOnly(back) !== window.location.pathname) router.push(back);
    else router.refresh();
  }, [go, router, tour?.returnTo]);

  /** ปิดจากแถบ "หยุดไว้" = ผู้ใช้ไปหน้าอื่นเองแล้ว ปิดเฉย ๆ ไม่พากลับหน้าที่เริ่มทัวร์ */
  const dismiss = useCallback(() => {
    go(null);
    setPaused(false);
  }, [go]);

  // โหลดทัวร์ที่ค้างไว้ + ฟังคำสั่งเริ่มทัวร์จากปุ่ม "ดูวิธีทำ"
  useEffect(() => {
    // หน้าสมัครรับเฉพาะทัวร์สมัคร · ในระบบไม่รับทัวร์สมัครที่ค้างมา
    const mine = (s: TourState | null) => (!s ? null : only ? (s.id.startsWith(only) ? s : null) : s.id.startsWith("signup-") ? null : s);
    setTour(mine(readTour()));
    const onSync = (e: Event) => setTour(mine((e as CustomEvent<TourState | null>).detail));
    const onStart = (e: Event) => {
      const d = (e as CustomEvent<{ id: string; step: number; returnTo?: string }>).detail;
      if (only && !d.id.startsWith(only)) return;
      const pts = flatten(d.id, menusRef.current);
      if (!pts.length) return;
      const i = Math.max(0, pts.findIndex((p) => p.step >= d.step));
      setPaused(false);
      setView(null);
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
    // เรียนพื้นฐาน/ทักทายไปแล้ว = หน้า "วันแรกของคุณ" ไม่เปิดสอนเองซ้ำ
    const auto = pathname === "/start" && canManage ? "start" : pathname === "/welcome" && role && !welcomed ? `role:${role}` : null;
    if (!auto) return;
    const key = `sb-tour-seen:${pathname}`;
    try {
      if (localStorage.getItem(key)) return;
    } catch {
      return;
    }
    const t = setTimeout(() => {
      // หน้าที่บอกอยู่แล้วว่าต้องกดอะไรก่อน (บริษัทที่สมัครเอง) — กล่องสอนไม่ขึ้นเองมาบังปุ่ม เปิดจากปุ่มสอนได้
      if (document.querySelector("[data-tour-hold]")) return;
      try {
        localStorage.setItem(key, "1");
      } catch {
        /* เขียนไม่ได้ = เปิดเองทุกครั้ง ปิดได้ */
      }
      go({ id: auto, i: 0, returnTo: pathname });
    }, 600);
    return () => clearTimeout(t);
  }, [pathname, tour, canManage, role, welcomed, go]);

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
    if (atPage(point)) return;
    if (window.location.pathname === point.path) {
      router.push(point.href);
      return;
    }
    navRef.current = { from: window.location.pathname };
    elRef.current = null;
    setRect(null);
    router.push(point.href);
    // หน้าเดิมเปลี่ยนลิงก์ทับ (เช่น หน้าต่างปิดแล้ว replace URL) → ลองพาไปใหม่ ไม่ได้ภายใน ~45 วิ (เน็ตช้า) = ข้ามขั้นนี้ได้
    const target = point.path;
    const href = point.href;
    let tries = 0;
    let timer = 0;
    const check = () => {
      if (!navRef.current || window.location.pathname === target) return;
      if (++tries < 9) {
        router.push(href);
        timer = window.setTimeout(check, 5000);
      } else {
        navRef.current = null;
        setBlocked(true);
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
      setBlocked(true);
      return;
    }
    if (navRef.current) {
      if (pathname !== navRef.current.from) {
        navRef.current = null;
        setBlocked(true);
      }
      return;
    }
    if (!blocked) setPaused(true);
  }, [pathname, tour?.id, tour?.i, nonce]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (tour && blocked) {
      elRef.current = null;
      setRect(null);
      setView({ i: tour.i, mode: "blocked" });
    }
  }, [blocked, tour?.i]); // eslint-disable-line react-hooks/exhaustive-deps

  // หาจุดที่ต้องชี้บนหน้านี้ — เจอแล้วค่อยเปลี่ยนสิ่งที่แสดง
  useEffect(() => {
    if (!tour || !point || paused || blocked || pathname !== point.path) return;
    const i = tour.i;
    const show = (el: Element | null) => {
      elRef.current = el;
      if (el) {
        const r = el.getBoundingClientRect();
        if (r.top < 70 || r.bottom > window.innerHeight - 90) el.scrollIntoView({ block: "center", behavior: "smooth" });
        setRect(boxOf(el));
      } else setRect(null);
      setView({ i, mode: el ? "found" : "center" });
    };
    if (!point.target) {
      show(null);
      return;
    }
    const target = point.target;
    const started = Date.now();
    // หน้าที่เพิ่งเปลี่ยนมา ข้อมูลอาจยังโหลดไม่เสร็จ ให้เวลามากกว่าจุดในหน้าเดิม
    const limit = arrivedRef.current && started - arrivedRef.current < 4000 ? 6000 : 2500;
    let timer = 0;
    const tick = () => {
      const el = findTarget(target);
      if (el) return show(el);
      // จุด optional: รอนานกว่าจุดปกติก่อนข้าม (เครื่องช้า หน้าต่างอาจยังเปิดไม่เสร็จ) · มีหน้าต่างเปิดอยู่แล้วรอต่ออีก
      const wait = point.optional ? (Array.from(document.querySelectorAll(DIALOG)).some(isVisible) ? 10000 : 5000) : limit;
      if (Date.now() - started > wait) {
        if (point.optional) {
          // จุด optional ที่ติดกันอยู่ในหน้าต่างเดียวกัน — จุดแรกไม่เจอก็ข้ามทั้งชุดทีเดียว ไม่ให้รอทีละจุด
          let j = i + dirRef.current;
          while (flat[j]?.optional) j += dirRef.current;
          if (j >= 0 && j < flat.length) return go({ ...tour, i: j });
        }
        return show(null);
      }
      timer = window.setTimeout(tick, 100);
    };
    timer = window.setTimeout(tick, 60);
    return () => clearTimeout(timer);
  }, [tour?.id, tour?.i, pathname, paused, blocked, nonce]); // eslint-disable-line react-hooks/exhaustive-deps

  // รอนานค่อยบอกว่ากำลังไป (ปกติเจอเร็ว ไม่ต้องขึ้นอะไร)
  const busy = !!tour && !paused && view?.i !== tour.i;
  useEffect(() => {
    setSlow(false);
    if (!busy) return;
    const t = window.setTimeout(() => setSlow(true), 400);
    return () => clearTimeout(t);
  }, [busy, tour?.i]);

  // เลื่อนกรอบ/กล่องแบบนุ่มเฉพาะตอนเปลี่ยนจุด — ตอนเลื่อนจอให้เกาะติดทันที
  useEffect(() => {
    setGlide(true);
    const t = window.setTimeout(() => setGlide(false), 420);
    return () => clearTimeout(t);
  }, [view?.i]);

  // ตามตำแหน่งจุดทุกเฟรม + ดูว่ามีหน้าต่างเปิดอยู่ไหม
  useEffect(() => {
    if (!tour) return;
    let raf = 0;
    let n = 0;
    const loop = () => {
      let el = elRef.current;
      if (el && (!el.isConnected || !isVisible(el))) {
        // หน้ารีเรนเดอร์ใหม่ → หาใหม่
        const t = view ? flat[view.i]?.target : undefined;
        el = t ? findTarget(t) : null;
        elRef.current = el;
      }
      const next = el ? boxOf(el) : null;
      setRect((old) => (sameBox(old, next) ? old : next));
      if (n++ % 8 === 0) {
        const open = Array.from(document.querySelectorAll(DIALOG)).filter(isVisible);
        setDialog(!open.length ? "none" : el && open.some((d) => d.contains(el)) ? "mine" : "other");
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [tour?.id, view?.i, flat]); // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => {
    const h = cardRef.current?.offsetHeight;
    if (h && Math.abs(h - cardH) > 2) setCardH(h);
  });

  const total = flat.length;
  const shown = view ? text?.[view.i] : undefined;
  // เปิดหน้านี้ไม่ได้ → ข้ามทุกจุดของหน้านี้ทีเดียว
  const nextIndex = tour ? (view?.mode === "blocked" ? flat.findIndex((p, k) => k > tour.i && p.path !== point?.path) : tour.i + 1) : 0;
  const last = nextIndex < 0 || nextIndex >= total;
  const next = () => {
    if (!tour) return;
    dirRef.current = 1;
    if (!last) return go({ ...tour, i: nextIndex });
    const id = tour.id;
    if (id === "basics" || id.startsWith("packs:")) {
      // เรียนจบจริง (ไม่ใช่กดปิด) → จำไว้ แล้วบอกหน้าเลือกเรื่องต่อ
      const keys = id === "basics" ? [id] : id.slice(6).split(",").map((k) => `pack:${k}`);
      setLearned((old) => [...new Set([...old, ...keys])]);
      void markTourAction(id);
      window.dispatchEvent(new CustomEvent(TOUR_FINISHED, { detail: id }));
    }
    finish();
  };
  const back = () => {
    if (!tour || tour.i <= 0) return;
    dirRef.current = -1;
    go({ ...tour, i: tour.i - 1 });
  };
  const nextRef = useRef(next);
  nextRef.current = next;

  // จุดแบบ "กดของจริง" — ผู้ใช้กดแล้วไปข้อต่อไปเอง
  const clickPoint = !!shown?.click && view?.mode === "found";
  useEffect(() => {
    if (!clickPoint || busy) return;
    let done = false;
    let timer = 0;
    const onClick = (e: MouseEvent) => {
      const el = elRef.current;
      if (done || !el) return;
      // ดูจากตำแหน่งที่กดด้วย — บางที่ปุ่มจริงเป็นชั้นโปร่งใสวางทับกรอบที่ชี้ (เช่น ช่องวันในปฏิทิน)
      const r = el.getBoundingClientRect();
      const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      if (!el.contains(e.target as Node) && !inside) return;
      done = true;
      timer = window.setTimeout(() => nextRef.current(), 300);
    };
    // ฟัง pointerup ด้วย — บางที่เปิดหน้าต่างตั้งแต่ปล่อยนิ้ว (เช่น ปฏิทินที่ลากเลือกได้) จนไม่มี click ตามมา
    document.addEventListener("pointerup", onClick, true);
    document.addEventListener("click", onClick, true);
    return () => {
      document.removeEventListener("pointerup", onClick, true);
      document.removeEventListener("click", onClick, true);
      if (!done) clearTimeout(timer);
    };
  }, [clickPoint, busy, view?.i]);

  // ปุ่มสอนการใช้งาน: สอนหน้านี้ (ทัวร์แรกที่มีขั้นอยู่หน้านี้) + พื้นฐาน + เรื่องของแผนก
  const helpFor = useMemo(() => {
    if (pathname === "/") return null;
    const ids = [...(canManage ? MANAGE_TOURS : []), ...(role ? [`role:${role}`] : [])];
    for (const id of ids) {
      const step = tourSteps(id).findIndex((s) => pathOnly(s.href) === pathname && (s.points?.length ?? 0) > 0);
      if (step >= 0) return { id, step };
    }
    return null;
  }, [pathname, canManage, role]);
  const hasMenu = !only && menus.length > 0 && BASICS_STEPS.some((s) => canOpen(s.href, menus));
  useEffect(() => setMenu(false), [pathname]);
  useEffect(() => {
    const toggle = () => setMenu((m) => !m);
    window.addEventListener(TOUR_MENU_EVENT, toggle);
    return () => window.removeEventListener(TOUR_MENU_EVENT, toggle);
  }, []);

  const begin = (id: string, step = 0) => {
    const pts = flatten(id, menus);
    if (!pts.length) return;
    const i = Math.max(0, pts.findIndex((p) => p.step >= step));
    setMenu(false);
    setPaused(false);
    setView(null);
    go({ id, i, returnTo: pathname });
  };

  const row = (label: string, sub: string, key: string | null, onClick: () => void, testid: string) => (
    <button key={testid} type="button" data-testid={testid} onClick={onClick} className="flex min-h-12 w-full items-center gap-3 rounded-(--radius) px-3 py-2 text-left hover:bg-(--bg-soft)">
      <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${key && learned.includes(key) ? "border-emerald-600 bg-emerald-600 text-white" : "border-(--line)"}`}>
        {key && learned.includes(key) && <Check className="h-3.5 w-3.5" />}
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-(--ink)">{label}</span>
        <span className="block text-xs text-(--ink-soft)">{sub}</span>
      </span>
    </button>
  );

  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  const shield = { onPointerDown: stop, onMouseDown: stop, onTouchStart: stop };

  if (!tour || !point) {
    // หน้าสมัคร (ไม่มีแถบบนของระบบ) ยังเป็นปุ่มมุมจอ
    if (only) {
      return helpFor ? (
        <button
          type="button"
          data-testid="tour-help"
          onClick={() => begin(helpFor.id, helpFor.step)}
          aria-label={tx.raw("k105")}
          className="fixed bottom-6 right-4 z-[45] inline-flex h-11 items-center gap-1.5 rounded-full border border-(--line) bg-(--bg) px-3 text-sm font-semibold text-(--brand-navy) shadow-[0_4px_14px_rgba(15,23,42,0.15)] hover:bg-(--bg-soft)"
        >
          <HelpCircle className="h-5 w-5" />
          <span className="hidden sm:inline">{tx.raw("k105")}</span>
        </button>
      ) : null;
    }
    // ในระบบ: เมนูเปิดจากปุ่มบนแถบบน (tour-button.tsx)
    if (!menu || !hasMenu) return null;
    return (
      <>
        <button type="button" aria-label={tx.raw("k106")} onClick={() => setMenu(false)} className="fixed inset-0 z-[140] cursor-default" />
        <div className="fixed right-2 top-[calc(60px+env(safe-area-inset-top))] z-[141] max-h-[70dvh] w-[min(320px,calc(100vw-16px))] overflow-y-auto rounded-2xl border border-(--line) bg-(--bg) p-2 shadow-2xl lg:right-6" data-testid="tour-menu">
          <p className="px-3 py-1.5 text-xs font-semibold text-(--ink-soft)">{tx.raw("k107")}</p>
          {helpFor && row(tx.raw("k108"), tx.raw("k109"), null, () => begin(helpFor.id, helpFor.step), "tour-menu-page")}
          {packs.map((p) => row(p.name, p.desc, `pack:${p.id}`, () => begin(`packs:${p.id}`), `tour-menu-${p.id}`))}
        </div>
      </>
    );
  }

  const name = tr?.(tourName(tour.id)) ?? "";

  if (paused) {
    return (
      <div data-tour-root {...shield} className="fixed inset-x-3 bottom-[calc(84px+env(safe-area-inset-bottom))] z-[200] mx-auto flex max-w-md items-center gap-2 rounded-2xl border border-(--line) bg-(--bg) p-3 shadow-2xl lg:bottom-6" data-testid="tour-paused">
        <span className="min-w-0 flex-1 text-sm text-(--ink)">{tx.raw("k110")}{name}{tx.raw("k111")}<span className="text-(--ink-soft)">{tx.raw("k112")}{tour.i + 1}{tx.raw("k71")}{total})</span>
        </span>
        <button type="button" data-testid="tour-resume" onClick={() => go({ ...tour })} className="min-h-11 rounded-(--radius) bg-(--brand-navy) px-4 text-sm font-semibold text-white">{tx.raw("k74")}</button>
        <button type="button" data-testid="tour-close" onClick={dismiss} className="min-h-11 rounded-(--radius) px-3 text-sm text-(--ink-soft) hover:bg-(--bg-soft)">{tx.raw("k94")}</button>
      </div>
    );
  }

  // ยังไม่มีอะไรให้แสดง (เพิ่งเริ่ม)
  if (!view || !shown) {
    return (
      <div data-tour-root className="pointer-events-none fixed inset-x-0 bottom-[calc(84px+env(safe-area-inset-bottom))] z-[200] flex justify-center lg:bottom-6">
        <span className="inline-flex items-center gap-2 rounded-full bg-(--ink) px-4 py-2 text-sm text-(--bg) shadow-lg">
          <Loader2 className="h-4 w-4 animate-spin" />{tx.raw("k113")}</span>
      </div>
    );
  }

  // มีหน้าต่างอื่นเปิดอยู่ → ย่อเป็นแถบเล็ก ไม่บัง
  // กำลังหาจุดถัดไป (เช่น เพิ่งเปิดหน้าต่าง) ยังไม่หด — ไม่งั้นแถบเล็กกะพริบและกดถัดไปซ้ำจนข้ามข้อ
  if (dialog === "other" && !busy) {
    return (
      <div data-tour-root {...shield} className="fixed inset-x-3 top-[max(8px,env(safe-area-inset-top))] z-[200] mx-auto flex max-w-md items-center gap-2 rounded-2xl border border-(--line) bg-(--bg) p-2.5 shadow-2xl" data-testid="tour-mini">
        <span className="min-w-0 flex-1 text-xs text-(--ink)">
          <b>{shown.title}</b> · <span className="line-clamp-2 inline">{shown.body}</span>
        </span>
        <button type="button" onClick={next} className="rounded-(--radius) bg-(--brand-navy) px-3 py-2 text-xs font-semibold text-white">
          {last ? tx.raw("k114") : tx.raw("k115")}
        </button>
        <button type="button" aria-label={tx.raw("k116")} onClick={finish} className="rounded-full p-2 text-(--ink-soft)">
          <X className="h-4 w-4" />
        </button>
      </div>
    );
  }

  const spot = view.mode === "found" && rect;
  const mobile = vw < 640;
  const W = Math.min(360, vw - 24);

  let style: React.CSSProperties;
  let arrow: { side: Side; offset: number } | null = null;
  if (mobile) {
    // จอมือถือ: ติดล่าง ยกเว้นจุดอยู่ครึ่งล่างของจอ → ย้ายขึ้นบน ไม่บังจุดที่ชี้
    const low = !!spot && rect.top + rect.height / 2 > vh * 0.5;
    style = low ? { left: 12, right: 12, top: "calc(12px + env(safe-area-inset-top))" } : { left: 12, right: 12, bottom: "calc(12px + env(safe-area-inset-bottom))" };
  } else if (!spot) {
    style = { left: (vw - Math.min(420, vw - 24)) / 2, top: Math.max(EDGE, (vh - cardH) / 2), width: Math.min(420, vw - 24) };
  } else {
    const p = place(rect, W, cardH, vw, vh);
    style = { left: p.left, top: p.top, width: W };
    if (p.side) {
      const along = p.side === "top" || p.side === "bottom" ? rect.left + rect.width / 2 - p.left : rect.top + rect.height / 2 - p.top;
      const max = p.side === "top" || p.side === "bottom" ? W : cardH;
      arrow = { side: p.side, offset: Math.min(Math.max(22, along), max - 22) };
    }
  }
  const ease = "top .34s cubic-bezier(.22,1,.36,1), left .34s cubic-bezier(.22,1,.36,1), width .34s cubic-bezier(.22,1,.36,1), height .34s cubic-bezier(.22,1,.36,1)";
  const transition = glide ? ease : "none";
  const note = view.mode === "blocked" ? tx.raw("k117") : null;

  return (
    <div data-tour-root>
      {spot ? (
        <div
          aria-hidden
          data-testid="tour-spot"
          className="pointer-events-none fixed z-[200] rounded-xl"
          style={{
            top: rect.top - 6,
            left: rect.left - 6,
            width: rect.width + 12,
            height: rect.height + 12,
            transition,
            boxShadow: "0 0 0 3px #5b9dff, 0 0 0 7px rgba(91,157,255,0.28), 0 0 0 9999px rgba(5,10,20,0.55)",
          }}
        />
      ) : (
        <div aria-hidden className="pointer-events-none fixed inset-0 z-[200] bg-[rgba(5,10,20,0.45)]" />
      )}
      <div {...shield} ref={cardRef} className="fixed z-[201] rounded-2xl border border-(--line) bg-(--bg) p-4 shadow-2xl" style={{ ...style, transition }} data-testid="tour-callout" role="region" aria-live="polite" aria-label={tx.raw("k118")}>
        {arrow && (
          <span
            aria-hidden
            className="absolute h-3.5 w-3.5 rotate-45 bg-(--bg)"
            style={
              arrow.side === "top"
                ? { top: -8, left: arrow.offset - 7, borderTop: "1px solid var(--line)", borderLeft: "1px solid var(--line)" }
                : arrow.side === "bottom"
                  ? { bottom: -8, left: arrow.offset - 7, borderBottom: "1px solid var(--line)", borderRight: "1px solid var(--line)" }
                  : arrow.side === "left"
                    ? { left: -8, top: arrow.offset - 7, borderBottom: "1px solid var(--line)", borderLeft: "1px solid var(--line)" }
                    : { right: -8, top: arrow.offset - 7, borderTop: "1px solid var(--line)", borderRight: "1px solid var(--line)" }
            }
          />
        )}
        <div className="flex flex-col gap-2.5">
          <div className="flex items-center gap-2">
            <span className="min-w-0 flex-1 truncate text-xs font-semibold text-(--ink-soft)" data-testid="tour-count">
              {name}{tx.raw("k119")}{view.i + 1}{tx.raw("k71")}{total}
            </span>
            <button type="button" aria-label={tx.raw("k116")} data-testid="tour-close" onClick={finish} className="-m-2 rounded-full p-2 text-(--ink-soft) hover:bg-(--bg-soft)">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="h-1 overflow-hidden rounded-full bg-(--bg-soft)">
            <div className="h-full rounded-full bg-(--brand-navy) transition-[width] duration-300" style={{ width: `${((view.i + 1) / total) * 100}%` }} />
          </div>
          <p className="m-0 text-base font-semibold text-(--ink)" data-testid="tour-title">
            {shown.title}
          </p>
          <p className="m-0 text-sm leading-relaxed text-(--ink)">{shown.body}</p>
          {note && <p className="m-0 rounded-(--radius) bg-(--bg-soft) px-2.5 py-1.5 text-xs text-(--ink-soft)">{note}</p>}
          {clickPoint && <p className="m-0 rounded-(--radius) bg-(--bg-soft) px-2.5 py-2 text-sm font-semibold text-(--ink)">{tx.raw("k120")}</p>}
          <div className="flex items-center justify-between gap-2">
            <button type="button" onClick={back} disabled={tour.i === 0 || busy} data-testid="tour-back" className="min-h-11 rounded-(--radius) border border-(--line) px-4 text-sm font-semibold text-(--ink) disabled:opacity-40">{tx.raw("k121")}</button>
            {slow && <Loader2 className="h-4 w-4 animate-spin text-(--ink-soft)" aria-label={tx.raw("k122")} />}
            <button
              type="button"
              onClick={next}
              disabled={busy}
              data-testid="tour-next"
              className={
                clickPoint
                  ? "min-h-11 rounded-(--radius) px-4 text-sm font-semibold text-(--ink-soft) underline disabled:opacity-60"
                  : "min-h-11 rounded-(--radius) bg-(--brand-navy) px-5 text-sm font-semibold text-white disabled:opacity-60"
              }
            >
              {last ? tx.raw("k114") : clickPoint ? tx.raw("k123") : tx.raw("k115")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
