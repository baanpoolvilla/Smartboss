"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Maximize, Minus, Plus } from "lucide-react";
import { useCommonTx } from "@/lib/area-tx/common";

/**
 * กรอบซูมของหน้าดูไฟล์ — หน้าเอกสาร / แบบแปลน / รูป
 * ปุ่ม − / + / พอดีจอ · มือถือใช้สองนิ้วถ่างหุบ · คอมใช้ Ctrl + ล้อเมาส์ (หรือถ่างบนทัชแพด)
 * ขยายแล้วเลื่อนดูได้ทุกทิศ จุดที่นิ้ว/เมาส์ชี้อยู่คงที่ระหว่างซูม
 */
const MIN = 0.5;
const MAX = 5;
const clamp = (z: number) => Math.min(MAX, Math.max(MIN, z));

export function Zoomable({
  baseWidth,
  children,
  testId,
}: {
  /** ความกว้างที่ 100% (px) — ถ้ากว้างกว่าจอจะย่อให้พอดีจอ */
  baseWidth: number;
  children: React.ReactNode;
  testId?: string;
}) {
  const tx = useCommonTx();
  const scroller = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(baseWidth);
  const [z, setZ] = useState(1);
  const zRef = useRef(1);
  const anchor = useRef<{ x: number; y: number; fx: number; fy: number } | null>(null);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const measure = () => setFit(Math.max(200, Math.min(baseWidth, el.clientWidth - 16)));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [baseWidth]);

  /** ซูมโดยให้จุด (cx, cy) บนจอค้างอยู่ที่เดิม */
  const zoomAt = useCallback((next: number, cx?: number, cy?: number) => {
    const el = scroller.current;
    const nz = clamp(next);
    if (!el || nz === zRef.current) return;
    const r = el.getBoundingClientRect();
    const x = cx ?? r.left + r.width / 2;
    const y = cy ?? r.top + r.height / 2;
    anchor.current = {
      x: x - r.left,
      y: y - r.top,
      fx: (el.scrollLeft + x - r.left) / zRef.current,
      fy: (el.scrollTop + y - r.top) / zRef.current,
    };
    zRef.current = nz;
    setZ(nz);
  }, []);

  useLayoutEffect(() => {
    const el = scroller.current;
    const a = anchor.current;
    if (!el || !a) return;
    el.scrollLeft = a.fx * z - a.x;
    el.scrollTop = a.fy * z - a.y;
    anchor.current = null;
  }, [z]);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      zoomAt(zRef.current * Math.exp(-e.deltaY / 300), e.clientX, e.clientY);
    };
    // สองนิ้ว: คำนวณจากระยะห่างนิ้ว
    let start: { d: number; z: number } | null = null;
    const dist = (t: TouchList) => Math.hypot(t[0]!.clientX - t[1]!.clientX, t[0]!.clientY - t[1]!.clientY);
    const onStart = (e: TouchEvent) => {
      if (e.touches.length === 2) start = { d: dist(e.touches), z: zRef.current };
    };
    const onMove = (e: TouchEvent) => {
      if (!start || e.touches.length !== 2) return;
      e.preventDefault();
      const cx = (e.touches[0]!.clientX + e.touches[1]!.clientX) / 2;
      const cy = (e.touches[0]!.clientY + e.touches[1]!.clientY) / 2;
      zoomAt(start.z * (dist(e.touches) / start.d), cx, cy);
    };
    const onEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) start = null;
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("touchstart", onStart, { passive: true });
    el.addEventListener("touchmove", onMove, { passive: false });
    el.addEventListener("touchend", onEnd);
    el.addEventListener("touchcancel", onEnd);
    return () => {
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("touchstart", onStart);
      el.removeEventListener("touchmove", onMove);
      el.removeEventListener("touchend", onEnd);
      el.removeEventListener("touchcancel", onEnd);
    };
  }, [zoomAt]);

  const btn = "inline-flex h-9 min-w-9 items-center justify-center rounded-full px-2 text-sm font-semibold text-white hover:bg-white/15";
  return (
    <div className="relative h-full">
      <div ref={scroller} className="h-full overflow-auto" style={{ touchAction: "pan-x pan-y" }} data-testid={testId}>
        <div className="mx-auto px-2 pb-20 pt-2" style={{ width: fit * z + 16 }} data-zoom={z.toFixed(2)}>
          {children}
        </div>
      </div>
      <div className="absolute bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-1/2 flex -translate-x-1/2 items-center gap-0.5 rounded-full bg-black/70 p-1 shadow-lg backdrop-blur">
        <button type="button" className={btn} onClick={() => zoomAt(zRef.current / 1.25)} aria-label={tx.raw("k143")} data-testid="zoom-out">
          <Minus className="h-4 w-4" />
        </button>
        <span className="w-12 text-center text-xs tabular-nums text-white" data-testid="zoom-level">{Math.round(z * 100)}%</span>
        <button type="button" className={btn} onClick={() => zoomAt(zRef.current * 1.25)} aria-label={tx.raw("k144")} data-testid="zoom-in">
          <Plus className="h-4 w-4" />
        </button>
        <button type="button" className={btn} onClick={() => zoomAt(1)} aria-label={tx.raw("k51")} title={tx.raw("k51")}>
          <Maximize className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
