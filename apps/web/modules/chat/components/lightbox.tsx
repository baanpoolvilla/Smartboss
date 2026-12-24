"use client";

import { PlayableVideo } from "@/components/file-preview/media-view";
import { useEffect, useRef, useState } from "react";
import { BookImage, ChevronLeft, ChevronRight, Download, Loader2, Minus, MoreHorizontal, Pencil, Play, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { THUMB_STRIP_EXPAND_MS, THUMB_STRIP_PILL, THUMB_STRIP_ROW } from "@/lib/lightbox-strip";
import { saveToPhotosOnClick } from "@/lib/save-to-photos";
import { fileForEditing, openAnnotator } from "@/lib/annotate/annotate";
import type { ChatAttachment } from "../types";
import { daysUntilExpiry } from "../lib/retention";
import { useBackToClose } from "@/lib/back-to-close";
import { useBlackSystemBars } from "@/lib/black-system-bars";
import { ChatAvatar } from "./chat-avatar";
import { slideStyle, useSwipePager } from "@/lib/swipe-pager";
import { MAX_ZOOM, MIN_ZOOM, useImageZoom } from "@/lib/use-image-zoom";
import { useChatTx } from "@/lib/area-tx/chat";

/** รูปในหน้าดูเต็มจอ — messageId มีเมื่อเปิดจากแชท (ใช้ตอนบันทึกลงอัลบั้ม) */
export type LightboxItem = ChatAttachment & { messageId?: string };

export interface LightboxInfo {
  name: string;
  avatarUrl?: string | null;
  colorKey: string;
  /** เวลาที่แสดง (จัดรูปแบบมาแล้ว) */
  when: string;
  text?: string | null;
}

/** ลิงก์ดาวน์โหลดไฟล์ด้วยชื่อเดิม (/api/files รองรับ ?download=<ชื่อไฟล์>) */
export function downloadUrl(a: Pick<ChatAttachment, "url" | "name">): string {
  return `${a.url}${a.url.includes("?") ? "&" : "?"}download=${encodeURIComponent(a.name)}`;
}

/** ดูรูป/วิดีโอเต็มจอ — ปัดซ้าย/ขวา (หรือปุ่มลูกศร) ดูรูปอื่นในชุดเดียวกัน, Esc ปิด */
export function Lightbox({
  items,
  index,
  onClose,
  onSaveToAlbum,
  onEditImage,
  infoFor,
  onTop = false,
}: {
  items: LightboxItem[];
  index: number;
  onClose: () => void;
  /** ไม่ส่ง = ไม่มีปุ่มบันทึกลงอัลบั้ม (เช่น ดูรูปที่อยู่ในอัลบั้มอยู่แล้ว) */
  onSaveToAlbum?: (item: LightboxItem) => void;
  /** วางเหนือหน้าต่างป๊อปอัปอื่น (เปิดจากในป๊อปอัป เช่น รูปในใบงานซ่อม) — ปกติอยู่ใต้ป๊อปอัปของแชท (เลือกอัลบั้ม) */
  onTop?: boolean;
  /** ข้อมูลใต้รูปแบบ Discord — ใครส่ง เมื่อไร และข้อความที่ส่งมาด้วย (ไม่ส่ง/คืน null = ไม่แสดง) */
  infoFor?: (item: LightboxItem) => LightboxInfo | null;
  /** ดินสอ: วาด/เขียนบนรูปนี้ แล้วส่งไฟล์ใหม่ให้ผู้เรียกแนบเข้าช่องพิมพ์ (รูปเดิมไม่เปลี่ยน) */
  onEditImage?: (file: File) => void;
}) {
  const tx = useChatTx();
  const [i, setI] = useState(index);
  useBackToClose(true, onClose);
  const item = items[i];
  const info = item && infoFor ? infoFor(item) : null;
  useBlackSystemBars();
  // กรอบนอกสุด — ระบบปัดใช้จางพื้นดำตอนลากเพื่อปิด (callback ref เป็น state ส่งเข้า hook ได้)
  const [rootEl, setRootEl] = useState<HTMLDivElement | null>(null);
  // มือถือ: แตะรูป = ซ่อน/โชว์ปุ่ม แบบแอปรูป/Discord (ปิดด้วย ✕, ปุ่มย้อนกลับ หรือปัดขึ้น/ลง)
  const [chromeHidden, setChromeHidden] = useState(false);
  // ปัดซ้าย/ขวา — รูปเลื่อนตามนิ้ว/เมาส์ รูปข้าง ๆ โหลดรอไว้ (ดู lib/swipe-pager.ts)
  // ซูม: ล้อเมาส์ · ดับเบิลคลิก/แตะสองครั้ง · ถ่างสองนิ้ว · ปุ่ม +/- (คอม) — เหมือนตัวดูรูปของรายงาน
  const zoom = useImageZoom();
  const {
    viewportRef,
    onPointerDown: swipeDown,
    onPointerMove: swipeMove,
    onPointerUp: swipeUp,
    onClickCapture: swipeClickCapture,
    onWheel: swipeWheel,
    trackRef,
    trackStyle,
    slides,
    go,
  } = useSwipePager({ count: items.length, index: i, onIndexChange: setI, enabled: !zoom.zoomed, onSwipeDismiss: onClose, dismissBackdrop: rootEl });
  // เปลี่ยนรูป = กลับ 1x (ปรับ state ระหว่าง render ตามแนวทางของ React สำหรับการรีเซ็ตเมื่อค่าเปลี่ยน)
  const [zoomIndex, setZoomIndex] = useState(i);
  if (zoomIndex !== i) {
    setZoomIndex(i);
    zoom.reset();
  }
  // รูปย่อของรูปที่เปิดอยู่เลื่อนมาอยู่ในแถบเสมอ (ชุดที่รูปเยอะจนแถบเลื่อนได้)
  const activeThumbRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    activeThumbRef.current?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [i]);
  const [editing, setEditing] = useState(false);
  /** มือถือ: เมนู "⋯" มุมขวาบน (รวมปุ่มที่บนคอมเรียงเต็มแถว) */
  const [moreOpen, setMoreOpen] = useState(false);
  async function editImage() {
    if (!item || !onEditImage) return;
    setEditing(true);
    try {
      const edited = await openAnnotator(await fileForEditing(item.url, item.name));
      if (!edited) return;
      onClose();
      onEditImage(edited);
      toast.success(tx.raw("k311"));
    } catch (err) {
      toast.error(err instanceof Error ? tx.label(err.message) : tx.raw("k224"));
    } finally {
      setEditing(false);
    }
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowLeft") go(-1);
      if (e.key === "ArrowRight") go(1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, onClose]);
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  if (!item) return null;

  return (
    <div
      ref={setRootEl}
      data-chrome-hidden={chromeHidden || undefined}
      className={`group fixed inset-0 ${onTop ? "z-[110]" : "z-[80]"} flex flex-col bg-black text-white`}
      role="dialog"
      aria-modal="true"
      aria-label={tx.raw("k312")}
    >
      {/* หน้าตาเดียวกันทุกตัวดูรูป (แชท/ซ่อมบำรุง = ไฟล์นี้, รายงาน/งาน = report-image-lightbox.tsx):
          ซ้ายบน = ใครส่ง เมื่อไร · ขวาบน = ปุ่ม (✕ ขวาสุด) · ล่างกลาง = ลำดับ + รูปย่อ — ทุกอย่างลอยทับรูป
          บนพื้นเข้มมีเส้นขอบ อ่านออกทั้งบนรูปสว่าง/มืด · มือถือแตะรูปเพื่อซ่อน/โชว์ทั้งหมด */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-start gap-2 px-3 pt-[max(0.75rem,env(safe-area-inset-top))] [&>*]:pointer-events-auto group-data-[chrome-hidden]:[&>*]:pointer-events-none transition-opacity duration-200 group-data-[dismissing]:opacity-0 group-data-[chrome-hidden]:opacity-0 group-data-[chrome-hidden]:pointer-events-none"
      >
        {(info || item.expiresAt) && (
          <div className="flex min-w-0 max-w-[26rem] shrink items-center gap-2.5 rounded-2xl bg-black/65 py-1.5 pl-1.5 pr-3.5 ring-1 ring-white/25 backdrop-blur-sm">
            {info && <ChatAvatar name={info.name} src={info.avatarUrl} colorKey={info.colorKey} className="h-8 w-8 shrink-0" />}
            <div className="min-w-0 leading-tight">
              {info && (
                <p className="truncate text-sm font-semibold">
                  {info.name} <span className="text-xs font-normal text-white/65">{info.when}</span>
                </p>
              )}
              {info?.text && <p className="truncate text-xs text-white/85">{info.text}</p>}
              {item.expiresAt && (
                <p className="truncate text-[11px] text-white/60">
                  {daysUntilExpiry(item.expiresAt) === 0 ? tx.raw("k313") : tx("k314", { p0: String(daysUntilExpiry(item.expiresAt)) })}
                </p>
              )}
            </div>
          </div>
        )}
        <span className="ml-auto" />
        {/* กลุ่มปุ่มไม่หด — จอแคบให้ป้ายชื่อทางซ้ายเป็นฝ่ายตัดข้อความ (…) แทน ปุ่มกับป้ายจึงไม่ทับกัน */}
        {/* คอม: ปุ่มเรียงเต็มแถว · มือถือ: ดินสอ · "⋯" · ✕ แบบ Discord (ซูมด้วยการถ่างนิ้ว) */}
        <div className="hidden shrink-0 items-center gap-2 sm:flex">
          {item.kind === "image" && (
            <div className="flex items-center gap-0.5 rounded-full bg-black/65 p-0.5 ring-1 ring-white/25 backdrop-blur-sm">
              <button type="button" onClick={() => zoom.zoomBy(-0.75)} disabled={zoom.scale <= MIN_ZOOM} className="flex h-9 w-9 items-center justify-center rounded-full text-white hover:bg-white/20 disabled:opacity-30 disabled:hover:bg-transparent" aria-label={tx.raw("k315")}>
                <Minus className="h-4 w-4" />
              </button>
              <button type="button" onClick={zoom.reset} title={tx.raw("k316")} className="w-11 select-none text-center text-xs tabular-nums text-white/80">
                {Math.round(zoom.scale * 100)}%
              </button>
              <button type="button" onClick={() => zoom.zoomBy(0.75)} disabled={zoom.scale >= MAX_ZOOM} className="flex h-9 w-9 items-center justify-center rounded-full text-white hover:bg-white/20 disabled:opacity-30 disabled:hover:bg-transparent" aria-label={tx.raw("k317")}>
                <Plus className="h-4 w-4" />
              </button>
            </div>
          )}
          {onSaveToAlbum && (
            <button type="button" onClick={() => onSaveToAlbum(item)} className="flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-2xl bg-black/65 px-2.5 text-sm text-white ring-1 ring-white/25 backdrop-blur-sm hover:bg-black/75 disabled:opacity-50" title={tx.raw("k318")} aria-label={tx.raw("k319")}>
              <BookImage className="h-5 w-5" />
            </button>
          )}
          <a href={downloadUrl(item)} onClick={saveToPhotosOnClick(item)} className="flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-2xl bg-black/65 px-2.5 text-sm text-white ring-1 ring-white/25 backdrop-blur-sm hover:bg-black/75 disabled:opacity-50" aria-label={tx.raw("k320")} title={tx.raw("k320")}>
            <Download className="h-5 w-5" />
          </a>
        </div>
        {/* ดินสอแสดงตลอดทั้งคอมและมือถือ — แก้รูปง่าย ๆ เป็นงานที่ใช้บ่อย ไม่ซ่อนใน "⋯" */}
        {onEditImage && item.kind === "image" && (
          <button type="button" onClick={() => void editImage()} disabled={editing} className="flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-2xl bg-black/65 px-2.5 text-sm text-white ring-1 ring-white/25 backdrop-blur-sm hover:bg-black/75 disabled:opacity-50" title={tx.raw("k321")} aria-label={tx.raw("k322")}>
            {editing ? <Loader2 className="h-5 w-5 animate-spin" /> : <Pencil className="h-5 w-5" />}
          </button>
        )}
        <div className="relative shrink-0 sm:hidden">
          <button type="button" onClick={() => setMoreOpen((v) => !v)} className="flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-2xl bg-black/65 px-2.5 text-sm text-white ring-1 ring-white/25 backdrop-blur-sm hover:bg-black/75 disabled:opacity-50" aria-label={tx.raw("k323")} aria-expanded={moreOpen}>
            <MoreHorizontal className="h-6 w-6" />
          </button>
          {moreOpen && (
            <div role="menu" className="absolute right-0 top-full z-20 mt-2 w-60 overflow-hidden rounded-2xl bg-neutral-900/95 py-1 text-white shadow-xl ring-1 ring-white/15 backdrop-blur">
              {onSaveToAlbum && (
                <button
                  type="button"
                  role="menuitem"
                  className="flex w-full items-center gap-3 px-4 py-3 text-left text-[15px] active:bg-white/10 disabled:opacity-50"
                  onClick={() => {
                    setMoreOpen(false);
                    onSaveToAlbum(item);
                  }}
                >
                  <BookImage className="h-5 w-5 shrink-0" />{tx.raw("k324")}</button>
              )}
              <a role="menuitem" href={downloadUrl(item)} className="flex w-full items-center gap-3 px-4 py-3 text-left text-[15px] active:bg-white/10 disabled:opacity-50" onClick={(e) => {
                  setMoreOpen(false);
                  saveToPhotosOnClick(item)(e);
                }}>
                <Download className="h-5 w-5 shrink-0" />{tx.raw("k325")}</a>
            </div>
          )}
        </div>
        <button type="button" onClick={onClose} className="flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-2xl bg-black/65 px-2.5 text-sm text-white ring-1 ring-white/25 backdrop-blur-sm hover:bg-black/75 disabled:opacity-50" aria-label={tx.raw("k287")}>
          <X className="h-6 w-6" />
        </button>
      </div>

      {/* ล่างกลาง: ลำดับ + รูปย่อ กดข้ามไปรูปไหนก็ได้ (เดิมมีแค่ตัวเลข 2 / 5 ที่มุมบน) */}
      {items.length > 1 && (
        <div
          className={`absolute bottom-[max(1rem,env(safe-area-inset-bottom))] left-1/2 z-10 flex max-w-[92vw] -translate-x-1/2 items-center gap-2.5 rounded-2xl bg-black/65 px-2.5 py-1 ring-1 ring-white/25 backdrop-blur-sm transition-opacity duration-200 group-data-[dismissing]:opacity-0 group-data-[chrome-hidden]:opacity-0 group-data-[chrome-hidden]:pointer-events-none ${THUMB_STRIP_PILL}`}
          onClick={(e) => e.stopPropagation()}
          onMouseEnter={() => setTimeout(() => activeThumbRef.current?.scrollIntoView({ block: "nearest", inline: "center" }), THUMB_STRIP_EXPAND_MS)}
        >
          <span className="shrink-0 text-xs tabular-nums text-white">
            {i + 1} / {items.length}
          </span>
          <div className={`flex max-w-[70vw] items-center gap-1.5 overflow-x-auto px-0.5 py-1 [scrollbar-width:none] sm:max-w-[60vw] ${THUMB_STRIP_ROW}`}>
            {items.map((it, k) => (
              <button
                key={`${it.url}-${k}`}
                ref={k === i ? activeThumbRef : undefined}
                type="button"
                onClick={() => setI(k)}
                className={`relative h-11 w-11 shrink-0 overflow-hidden rounded-md bg-white/10 transition-opacity ${k === i ? "ring-2 ring-white" : "opacity-50 hover:opacity-80"}`}
                aria-label={tx("k326", { p0: String(k + 1) })}
              >
                {it.kind === "video" && !it.thumbUrl ? (
                  <Play className="absolute inset-0 m-auto h-4 w-4 text-white" fill="currentColor" />
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={it.thumbUrl ?? it.url} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                )}
              </button>
            ))}
          </div>
        </div>
      )}

      <div
        ref={viewportRef}
        onPointerDown={swipeDown}
        onPointerMove={swipeMove}
        onPointerUp={swipeUp}
        onPointerCancel={swipeUp}
        onClickCapture={swipeClickCapture}
        onWheel={swipeWheel}
        className="relative min-h-0 flex-1 select-none overflow-hidden"
        style={{ touchAction: "none", cursor: items.length > 1 && !zoom.zoomed ? "grab" : undefined }}
      >
        <div ref={trackRef} className="absolute inset-0" style={trackStyle}>
          {slides.map((sl) => {
            const it = items[sl.index]!;
            return (
              <div
                key={sl.key}
                className="absolute inset-0 flex items-center justify-center"
                style={slideStyle(sl.rel)}
                onClick={(e) => {
                  // จอสัมผัส: แตะตรงไหนก็ได้ = ซ่อน/โชว์ปุ่ม · เมาส์: คลิกพื้นนอกรูป = ปิด (แบบ Discord บนเว็บ)
                  if (window.matchMedia("(pointer: coarse)").matches) setChromeHidden((v) => !v);
                  else if (e.target === e.currentTarget) onClose();
                }}
              >
                {it.kind === "video" ? (
                  sl.rel === 0 ? (
                    <PlayableVideo url={it.url} className="max-h-full max-w-full" onClick={(e) => e.stopPropagation()} />
                  ) : it.thumbUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={it.thumbUrl} alt="" draggable={false} decoding="async" className="max-h-full max-w-full object-contain opacity-80" />
                  ) : (
                    <div className="h-40 w-64 max-w-full rounded-xl bg-white/10" />
                  )
                ) : (
                  // <img> ตัวเดิมตามสไลด์ — เลื่อนเข้ากลางแล้วไม่ต้องโหลด/วาดใหม่
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={it.url}
                    alt={it.name}
                    draggable={false}
                    decoding="async"
                    // ซูม/ลากเลื่อนเฉพาะรูปที่เปิดอยู่ — รูปข้าง ๆ เป็นแค่ตัวรอ
                    {...(sl.rel === 0 ? zoom.imageProps : {})}
                    className={`max-h-full max-w-full select-none object-contain [@media(pointer:coarse)]:h-full [@media(pointer:coarse)]:w-full ${
                      sl.rel === 0 && zoom.zoomed ? (zoom.panning ? "cursor-grabbing" : "cursor-zoom-out") : ""
                    }`}
                    style={{
                      ...(sl.rel === 0 ? zoom.imageProps.style : {}),
                      ...(it.thumbUrl ? { backgroundImage: `url(${it.thumbUrl})`, backgroundSize: "contain", backgroundRepeat: "no-repeat", backgroundPosition: "center" } : {}),
                    }}
                  />
                )}
              </div>
            );
          })}
        </div>
        {i > 0 && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              go(-1);
            }}
            className="absolute left-2 top-1/2 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/65 text-white ring-1 ring-white/25 backdrop-blur-sm hover:bg-black/75 sm:flex transition-opacity duration-200 group-data-[dismissing]:opacity-0 group-data-[chrome-hidden]:opacity-0 group-data-[chrome-hidden]:pointer-events-none"
            aria-label={tx.raw("k327")}
          >
            <ChevronLeft className="h-6 w-6" />
          </button>
        )}
        {i < items.length - 1 && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              go(1);
            }}
            className="absolute right-2 top-1/2 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/65 text-white ring-1 ring-white/25 backdrop-blur-sm hover:bg-black/75 sm:flex transition-opacity duration-200 group-data-[dismissing]:opacity-0 group-data-[chrome-hidden]:opacity-0 group-data-[chrome-hidden]:pointer-events-none"
            aria-label={tx.raw("k328")}
          >
            <ChevronRight className="h-6 w-6" />
          </button>
        )}
      </div>
    </div>
  );
}
