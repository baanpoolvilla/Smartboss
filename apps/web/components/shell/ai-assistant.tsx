"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { Send, Settings2, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { AiText } from "@/modules/report_task/components/report-feed/ai-text";
import { SOURCE_LABEL, type BriefQa } from "@/modules/report_task/lib/boss-brief/types";
import { useShellTx } from "@/lib/area-tx/shell";
import type { DraftView } from "@/modules/report_task/lib/boss-brief/draft-store";
import { AiDraftCard, AiThumbs } from "./ai-answer-extras";
import { useMoreUiTx } from "@/lib/area-tx/more-ui";

/**
 * น้อง SmartBoss — ผู้ช่วย AI ลอยมุมซ้ายล่างทุกหน้า เฉพาะ Boss (13/11/2569)
 * ผู้ใช้: "เอาไว้มุมซ้ายทุกหน้า กดไปก็คุยแชทกับ AI แต่เป็นข้อมูลแต่ละบริษัทเอง คำนวณได้ หาได้ พาไปได้ คิดแผนได้"
 * API ตอบ allowed=false (ไม่ใช่ Boss / แพ็กเกจไม่ถึง) = ไม่แสดงอะไรเลย
 * จอคอมฯ: กล่องแชทมุมซ้ายล่าง · มือถือ: เต็มจอ ปุ่มอยู่เหนือแถบเมนูล่าง
 */

const MASCOT = "/brand/smartboss-ai-128.png";
const MASCOT_ANIM = "/brand/smartboss-ai-anim.webp";
const SUGGEST = ["วันนี้มีอะไรที่ฉันต้องรู้บ้าง", "งานไหนเลยกำหนดแล้วบ้าง ของใคร", "เดือนนี้ค่าซ่อมรวมเท่าไร บ้านไหนมากสุด", "ช่วยวางแผนงานสัปดาห์หน้าจากงานที่ค้างอยู่"];
const baht = (n: number) => (n < 10 ? n.toFixed(2) : Math.round(n).toLocaleString("th-TH"));
/**
 * ลากย้ายปุ่มได้ (ผู้ใช้ 18/11/2569 "บนมือถือมาบังเวลาจะกดอะไร ทำให้ขยับได้") — ปล่อยแล้วชิดขอบซ้าย/ขวาที่ใกล้กว่า
 * แบบปุ่มลอยของมือถือ · จำตำแหน่งไว้ในเครื่องนี้ (localStorage) · ขยับเกิน 6px = ลาก ไม่ใช่กด
 */
const POS_KEY = "sb-ai-pos";
const HIDE_KEY = "sb-ai-hidden";
const TIP_KEY = "sb-ai-drag-tip";
type Pos = { side: "left" | "right"; bottom: number };
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));

type View = { allowed: boolean; messages: BriefQa[]; usage: { thb: number; capThb: number }; staff?: boolean; quota?: { used: number; max: number }; drafts?: DraftView[]; extras?: boolean };
type StreamEvent = { t: "delta" | "reset" | "done" | "error"; v?: string; messages?: BriefQa[]; drafts?: DraftView[] };
const STAFF_SUGGEST = ["งานของฉันที่เลยกำหนดมีอะไรบ้าง", "ใบงานของฉันที่ยังไม่เสร็จ", "ฉันลาหรือหยุดวันไหนไว้บ้าง"];

/** อ่านคำตอบแบบทีละบรรทัด JSON จากเซิร์ฟเวอร์ */
async function readEvents(res: Response, on: (e: StreamEvent) => void): Promise<void> {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = done ? "" : lines.pop()!;
    for (const line of lines) if (line.trim()) on(JSON.parse(line) as StreamEvent);
    if (done) return;
  }
}

export function AiAssistant() {
  const tr = useMoreUiTx();
  const tx = useShellTx();
  const [view, setView] = useState<View | null>(null);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [asking, setAsking] = useState<string | null>(null);
  const [partial, setPartial] = useState("");
  const [hover, setHover] = useState(false);
  const [greet, setGreet] = useState(false);
  const path = usePathname();
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ id: number; sx: number; sy: number; ox: number; oy: number; moved: boolean } | null>(null);
  const suppressClick = useRef(false);
  const [pos, setPos] = useState<Pos | null>(null);
  const [drag, setDrag] = useState<{ left: number; top: number } | null>(null);
  // ซ่อนน้อง (ผู้ใช้ 18/11/2569 "มีให้กดซ่อนได้ดีกว่าไหม") — เหลือแถบเล็กติดขอบจอ กดแล้วกลับมา · จำในเครื่องนี้
  const [tucked, setTucked] = useState(false);
  useEffect(() => {
    try {
      const v = JSON.parse(localStorage.getItem(POS_KEY) ?? "null") as Pos | null;
      if (v && (v.side === "left" || v.side === "right") && typeof v.bottom === "number") setPos(v);
      setTucked(localStorage.getItem(HIDE_KEY) === "1");
    } catch { /* ไม่มี/อ่านไม่ได้ = ตำแหน่งเดิม */ }
  }, []);
  const [tip, setTip] = useState(false);
  const setHidden = (v: boolean) => {
    setTucked(v);
    setHover(false);
    setGreet(false);
    setTip(false);
    try { if (v) localStorage.setItem(HIDE_KEY, "1"); else localStorage.removeItem(HIDE_KEY); } catch { /* ใช้ได้รอบนี้ */ }
  };

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/ai-assistant", { cache: "no-store" });
      if (r.ok) setView((await r.json()) as View);
    } catch {
      /* ออฟไลน์ — ไม่แสดงปุ่ม */
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  // ทักทายครั้งแรกของวัน (ฟองคำพูด 5 วิ) — จำในเครื่องว่าวันนี้ทักแล้ว
  // ก่อนหน้านั้น: บอกวิธีลาก/ซ่อน ครั้งเดียวต่อเครื่อง (ผู้ใช้ 18/11/2569 "ทำให้เค้ารู้ได้ยังไง") — ท่าลากมองไม่เห็นบนจอ
  useEffect(() => {
    if (!view?.allowed) return;
    let tipSeen = true;
    try { tipSeen = localStorage.getItem(TIP_KEY) === "1"; } catch { /* อ่านไม่ได้ = ไม่บอก */ }
    if (!tipSeen) {
      const t1 = setTimeout(() => setTip(true), 1500);
      const t2 = setTimeout(() => setTip(false), 9500);
      try {
        localStorage.setItem(TIP_KEY, "1");
        localStorage.setItem("sb-ai-greet", new Date().toDateString());
      } catch { /* ไม่เป็นไร */ }
      return () => { clearTimeout(t1); clearTimeout(t2); };
    }
    const today = new Date().toDateString();
    let seen = "";
    try { seen = localStorage.getItem("sb-ai-greet") ?? ""; } catch { /* โหมดส่วนตัว — ทักทุกครั้งก็ได้ */ }
    if (seen === today) return;
    const t1 = setTimeout(() => setGreet(true), 1500);
    const t2 = setTimeout(() => setGreet(false), 6500);
    try { localStorage.setItem("sb-ai-greet", today); } catch { /* ไม่เป็นไร */ }
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, [view?.allowed]);
  useEffect(() => {
    if (open) endRef.current?.scrollIntoView({ block: "end" });
  }, [open, view?.messages.length, asking, partial]);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", k);
    setTimeout(() => inputRef.current?.focus(), 50);
    return () => window.removeEventListener("keydown", k);
  }, [open]);

  if (!view?.allowed) return null;

  async function send(text: string) {
    const question = text.trim();
    if (!question || asking) return;
    setAsking(question);
    setQ("");
    setPartial("");
    try {
      const r = await fetch("/api/ai-assistant", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "ask", question, path, ...(view?.extras ? { stream: true } : {}) }) });
      if (!view?.extras) {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error ?? tx.raw("k20"));
        setView((v) => (v ? { ...v, messages: j.messages } : v));
        void load();
        return;
      }
      if (!r.ok || !r.body) {
        const j = await r.json().catch(() => ({}));
        throw new Error(j.error ?? tx.raw("k20"));
      }
      let finished = false;
      await readEvents(r, (e) => {
        if (e.t === "delta") setPartial((p) => p + (e.v ?? ""));
        else if (e.t === "reset") setPartial("");
        else if (e.t === "error") throw new Error(e.v ?? tx.raw("k20"));
        else {
          finished = true;
          setView((v) => (v ? { ...v, messages: e.messages ?? v.messages, drafts: e.drafts } : v));
        }
      });
      if (!finished) throw new Error(tx.raw("k20"));
      void load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : tx.raw("k20"));
      setQ(question);
    } finally {
      setAsking(null);
      setPartial("");
    }
  }
  async function clear() {
    await fetch("/api/ai-assistant", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "clear" }) });
    setView((v) => (v ? { ...v, messages: [], drafts: [] } : v));
  }
  const updateDraft = (d: DraftView) => setView((v) => (v ? { ...v, drafts: v.drafts?.map((x) => (x.id === d.id ? d : x)) } : v));
  const setRating = (at: string, rating: 1 | -1 | undefined) => setView((v) => (v ? { ...v, messages: v.messages.map((m) => (m.at === at ? { ...m, rating } : m)) } : v));
  // กดลิงก์บนมือถือ = ปิดแชทให้เห็นหน้าที่พาไป · จอคอมฯ เปิดค้างไว้คุยต่อได้
  const onNavigate = () => {
    if (window.matchMedia("(max-width: 1023px)").matches) setOpen(false);
  };

  const onPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    const r = wrapRef.current?.getBoundingClientRect();
    if (!r) return;
    dragRef.current = { id: e.pointerId, sx: e.clientX, sy: e.clientY, ox: r.left, oy: r.top, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const d = dragRef.current;
    const el = wrapRef.current;
    if (!d || d.id !== e.pointerId || !el) return;
    const dx = e.clientX - d.sx;
    const dy = e.clientY - d.sy;
    if (!d.moved && Math.hypot(dx, dy) < 6) return;
    if (!d.moved) { d.moved = true; setHover(false); setGreet(false); setTip(false); }
    setDrag({
      // ลากเลยขอบได้ครึ่งตัว — ปล่อยตรงนั้น = หดเข้าขอบ (ซ่อน)
      left: clamp(d.ox + dx, -el.offsetWidth / 2, window.innerWidth - el.offsetWidth / 2),
      top: clamp(d.oy + dy, 8, window.innerHeight - el.offsetHeight - 8),
    });
  };
  const onPointerEnd = (e: React.PointerEvent<HTMLButtonElement>) => {
    const d = dragRef.current;
    dragRef.current = null;
    if (!d || d.id !== e.pointerId || !d.moved) return;
    suppressClick.current = true;
    const r = wrapRef.current?.getBoundingClientRect();
    setDrag(null);
    if (!r) return;
    const next: Pos = {
      side: r.left + r.width / 2 < window.innerWidth / 2 ? "left" : "right",
      bottom: Math.round(clamp(window.innerHeight - r.bottom, 8, window.innerHeight - r.height - 8)),
    };
    setPos(next);
    try { localStorage.setItem(POS_KEY, JSON.stringify(next)); } catch { /* ไม่เป็นไร — ใช้ได้รอบนี้ */ }
    // ปล่อยตอนเลยขอบจอเกิน 1/4 ตัว = หดเข้าขอบ (แบบปุ่มลอยของมือถือ / หัวแชท Messenger) · ลากออกมา = กลับมาเต็มตัว
    setHidden(r.left < -r.width * 0.25 || r.right > window.innerWidth + r.width * 0.25);
  };
  // ระหว่างลาก = ตามนิ้ว · ปล่อยแล้ว = ชิดขอบที่ใกล้กว่า (ถ้าหมุนจอแล้วเตี้ยลง ไม่หลุดจอ)
  // หดอยู่ = โผล่ครึ่งตัวที่ขอบ จางลง แตะแล้วออกมา
  const side = pos?.side ?? "left";
  const right = side === "right" && !drag;
  const floatStyle: React.CSSProperties | undefined = drag
    ? { left: drag.left, top: drag.top, right: "auto", bottom: "auto" }
    : tucked
      ? {
          ...(pos ? { bottom: `min(${pos.bottom}px, calc(100dvh - 80px))` } : {}),
          left: side === "left" ? 0 : "auto",
          right: side === "right" ? 0 : "auto",
          // โผล่ครึ่งตัวที่ขอบจอ (ผู้ใช้ 18/11/2569 "ลากแล้วให้แสดงครึ่งเดียว")
          transform: side === "left" ? "translateX(-50%)" : "translateX(50%)",
        }
      : pos
        ? {
            bottom: `min(${pos.bottom}px, calc(100dvh - 80px))`,
            left: pos.side === "left" ? "max(12px, env(safe-area-inset-left))" : "auto",
            right: pos.side === "right" ? "max(12px, env(safe-area-inset-right))" : "auto",
          }
        : undefined;

  return (
    <>
      {!open && (
        <div
          ref={wrapRef}
          data-ai-float
          style={floatStyle}
          data-tucked={tucked ? "1" : undefined}
          className={`${drag || tucked ? "" : "sb-float "}fixed left-[max(12px,env(safe-area-inset-left))] z-[60] bottom-[calc(84px+env(safe-area-inset-bottom))] transition-[opacity] lg:bottom-[max(16px,env(safe-area-inset-bottom))]`}
        >
          {/* ฟองคำพูด: ทักครั้งแรกของวัน / ชี้เมาส์ — ปุ่มชิดขวา ฟองก็ชิดขวา ไม่ล้นจอ */}
          {(tip || greet || hover) && !drag && !tucked && (
            <div
              key={tip ? "tip" : greet ? "greet" : "hover"}
              className={`sb-bubble pointer-events-none absolute bottom-[46px] ${tip ? "w-[220px] whitespace-normal leading-snug" : "whitespace-nowrap"} rounded-2xl bg-white px-3 py-1.5 text-[12.5px] font-medium text-[var(--ink)] shadow-lg ring-1 ring-[var(--line)] lg:bottom-[64px] ${right ? "right-1 rounded-br-md" : "left-1 rounded-bl-md"}`}
            >
              {tip ? tx.raw("k21") : greet ? tx.raw("k22") : tx.raw("k23")}
            </div>
          )}
          <button
            type="button"
            onClick={() => {
              if (suppressClick.current) { suppressClick.current = false; return; }
              // หดอยู่ — แตะแรก = ออกมาเต็มตัวก่อน (ยังไม่เปิดแชท)
              if (tucked) { setHidden(false); return; }
              setGreet(false);
              setTip(false);
              setOpen(true);
            }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerEnd}
            onPointerCancel={onPointerEnd}
            onMouseEnter={() => setHover(true)}
            onMouseLeave={() => setHover(false)}
            aria-label={tucked ? tx.raw("k24") : tx.raw("k25")}
            data-testid="ai-assistant-open"
            className={`sb-mascot-btn relative grid h-10 w-10 touch-none select-none place-items-center rounded-full bg-white shadow-lg ring-1 ring-[var(--line)] transition-shadow hover:shadow-xl lg:h-[60px] lg:w-[60px] ${drag ? "cursor-grabbing shadow-2xl" : "cursor-pointer"} ${tip ? "animate-bounce" : ""}`}
          >
            {/* วงแสงกระเพื่อม = กดได้ (ซ่อนอยู่ไม่กระเพื่อม — ไม่เรียกร้องความสนใจ) */}
            {!tucked && <span aria-hidden="true" className="sb-ping pointer-events-none absolute inset-0 rounded-full bg-[var(--brand-green,#22c55e)]/35" />}
            <img src={MASCOT_ANIM} alt="" aria-hidden="true" width={52} height={52} draggable={false} className="sb-life pointer-events-none relative h-[34px] w-[34px] rounded-full lg:h-[52px] lg:w-[52px]" />
          </button>
        </div>
      )}

      {open && (
        <div
          role="dialog"
          aria-label={tx.raw("k26")}
          data-testid="ai-assistant"
          className="fixed inset-0 z-[70] flex flex-col bg-[var(--bg-soft)] pt-[env(safe-area-inset-top)] lg:inset-auto lg:bottom-4 lg:left-4 lg:h-[min(640px,calc(100vh-32px))] lg:w-[400px] lg:overflow-hidden lg:rounded-2xl lg:border lg:border-[var(--line)] lg:pt-0 lg:shadow-2xl"
        >
          <header className="flex items-center gap-2.5 border-b border-[var(--line)] bg-white px-3 py-2">
            <img src={MASCOT} alt="" aria-hidden="true" width={36} height={36} className="h-9 w-9 rounded-full" />
            <div className="min-w-0 flex-1">
              <b className="block text-[14px] leading-tight text-[var(--ink)]">{tx.raw("k27")}</b>
              <span className="block truncate text-[11.5px] text-[var(--ink-soft)]">{view.staff ? tr.raw("k80") : tx.raw("k28")}</span>
            </div>
            {view.messages.length > 0 && (
              <button type="button" onClick={clear} aria-label={tx.raw("k29")} title={tx.raw("k29")} className="rounded-full p-1.5 text-[var(--ink-soft)] hover:bg-[var(--bg-soft)] hover:text-[var(--ink)]">
                <Trash2 className="h-4 w-4" />
              </button>
            )}
            {!view.staff && (
              <Link href="/ai-settings" onClick={() => setOpen(false)} aria-label={tx.raw("k30")} title={tx.raw("k30")} className="rounded-full p-1.5 text-[var(--ink-soft)] hover:bg-[var(--bg-soft)] hover:text-[var(--ink)]">
                <Settings2 className="h-4 w-4" />
              </Link>
            )}
            <button type="button" onClick={() => setOpen(false)} aria-label={tx.raw("k31")} className="rounded-full p-1.5 text-[var(--ink-soft)] hover:bg-[var(--bg-soft)] hover:text-[var(--ink)]">
              <X className="h-5 w-5" />
            </button>
          </header>

          <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 py-3 text-[13.5px]">
            {view.messages.length === 0 && !asking && (
              <div className="flex flex-col items-center gap-2 py-4 text-center">
                <img src={MASCOT_ANIM} alt="" aria-hidden="true" width={110} height={110} className="h-[110px] w-[110px]" />
                <p className="text-[15px] font-semibold text-[var(--ink)]">{tx.raw("k32")}</p>
                <p className="max-w-[30ch] text-[12.5px] text-[var(--ink-soft)]">{view.staff ? tr.raw("k81") : tx.raw("k33")}</p>
                <div className="mt-1 flex w-full flex-col gap-1.5">
                  {(view.staff ? STAFF_SUGGEST : SUGGEST).map((s) => (
                    <button key={s} type="button" onClick={() => send(s)} className="rounded-xl border border-[var(--line)] bg-white px-3 py-2 text-left text-[13px] text-[var(--ink)] hover:border-[var(--brand-navy)]">
                      {tx.label(s)}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {view.messages.map((m) => (
              <div key={m.at} className="flex flex-col gap-1.5">
                <div className="flex justify-end">
                  <p className="max-w-[85%] whitespace-pre-line rounded-2xl rounded-br-md bg-[var(--brand-navy)] px-3 py-2 text-white">{m.q}</p>
                </div>
                <div className="flex items-start gap-2">
                  <img src={MASCOT} alt="" aria-hidden="true" width={28} height={28} className="mt-0.5 h-7 w-7 shrink-0 rounded-full bg-white ring-1 ring-[var(--line)]" />
                  <div className="min-w-0 max-w-[88%] rounded-2xl rounded-tl-md border border-[var(--line)] bg-white px-3 py-2">
                    <AiText text={m.a} onNavigate={onNavigate} />
                    {(m.sources?.length ?? 0) > 0 && (
                      <p className="mt-1.5 border-t border-[var(--line)] pt-1 text-[11px] text-[var(--ink-soft)]">{tx.raw("k34")}{m.sources!.map((x) => SOURCE_LABEL[x] ?? x).join(" · ")}</p>
                    )}
                  </div>
                </div>
                {view.drafts?.filter((d) => m.draftIds?.includes(d.id)).map((d) => <AiDraftCard key={d.id} draft={d} onChange={updateDraft} onNavigate={onNavigate} />)}
                {view.extras && <AiThumbs at={m.at} rating={m.rating} onChange={(v) => setRating(m.at, v)} />}
              </div>
            ))}
            {asking && (
              <div className="flex flex-col gap-1.5">
                <div className="flex justify-end">
                  <p className="max-w-[85%] whitespace-pre-line rounded-2xl rounded-br-md bg-[var(--brand-navy)] px-3 py-2 text-white opacity-80">{asking}</p>
                </div>
                {partial ? (
                  <div className="flex items-start gap-2" aria-live="polite">
                    <img src={MASCOT} alt="" aria-hidden="true" width={28} height={28} className="mt-0.5 h-7 w-7 shrink-0 rounded-full bg-white ring-1 ring-[var(--line)]" />
                    <div className="min-w-0 max-w-[88%] rounded-2xl rounded-tl-md border border-[var(--line)] bg-white px-3 py-2">
                      <AiText text={partial} onNavigate={onNavigate} />
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 text-[12.5px] text-[var(--ink-soft)]">
                    <img src={MASCOT_ANIM} alt="" aria-hidden="true" width={40} height={40} className="sb-think h-10 w-10 shrink-0" />{tx.raw("k35")}</div>
                )}
              </div>
            )}
            <div ref={endRef} />
          </div>

          <form
            className="flex items-end gap-2 border-t border-[var(--line)] bg-white px-3 py-2 pb-[max(8px,env(safe-area-inset-bottom))]"
            onSubmit={(e) => {
              e.preventDefault();
              void send(q);
            }}
          >
            <textarea
              ref={inputRef}
              id="ai-assistant-input"
              rows={1}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void send(q);
                }
              }}
              placeholder={tx.raw("k36")}
              className="max-h-28 min-h-[40px] min-w-0 flex-1 resize-none rounded-2xl border border-[var(--line)] bg-[var(--bg-soft)] px-3 py-2 text-sm outline-none focus:border-[var(--brand-navy)] [@media(pointer:coarse)]:text-base"
            />
            <button type="submit" disabled={!!asking || !q.trim()} aria-label={tx.raw("k37")} className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[var(--brand-navy)] text-white disabled:opacity-40">
              <Send className="h-4 w-4" />
            </button>
          </form>
          {view.staff ? (
            <p className="bg-white px-3 pb-1.5 text-[10.5px] text-[var(--ink-soft)]">{tr.raw("k82")}{view.quota?.used ?? 0}{tr.raw("k71")}{view.quota?.max ?? 0}{tr.raw("k83")}</p>
          ) : (
            <p className="bg-white px-3 pb-1.5 text-[10.5px] text-[var(--ink-soft)]">{tx.raw("k38")}{baht(view.usage.thb)} / ฿{view.usage.capThb.toLocaleString("th-TH")}{tx.raw("k39")}</p>
          )}
        </div>
      )}
    </>
  );
}
