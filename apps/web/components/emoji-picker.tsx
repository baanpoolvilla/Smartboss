"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { MoreHorizontal, Search } from "lucide-react";
import { cn } from "@smartboss/ui/cn";
import { useCommonTx } from "@/lib/area-tx/common";

/**
 * ตัวเลือกอิโมจิกลางของทั้งแอป — ชุดมาตรฐาน Unicode ครบทุกหมวด ค้นหาได้ทั้งคำไทยและอังกฤษ
 * (เดิมแต่ละโมดูลมีรายการสั้น ๆ ของตัวเอง 6–20 ตัว ไม่เหมือนกันสักที่)
 *
 * เป็นแค่ "เนื้อหา" — ผู้ใช้เอาไปวางใน Popover/กล่องลอยของตัวเอง และจัดการเปิด/ปิดเอง
 * ข้อมูลมาจาก lib/emoji-data.json (สร้างด้วย scripts/gen-emoji-data.mjs) โหลดเมื่อเปิดครั้งแรกเท่านั้น
 */

type EmojiRow = [emoji: string, keywords: string];
type EmojiData = Record<string, EmojiRow[]>;

/** หมวดตามลำดับของ Unicode — id ตรงกับ group ของ emojibase */
const CATEGORIES: { id: string; icon: string; label: string }[] = [
  { id: "0", icon: "😀", label: "หน้ายิ้มและอารมณ์" },
  { id: "1", icon: "👋", label: "คนและร่างกาย" },
  { id: "3", icon: "🐶", label: "สัตว์และธรรมชาติ" },
  { id: "4", icon: "🍔", label: "อาหารและเครื่องดื่ม" },
  { id: "5", icon: "✈️", label: "การเดินทางและสถานที่" },
  { id: "6", icon: "⚽", label: "กิจกรรม" },
  { id: "7", icon: "💡", label: "สิ่งของ" },
  { id: "8", icon: "❤️", label: "สัญลักษณ์" },
  { id: "9", icon: "🏳️", label: "ธง" },
];

const COLS = 8;
const RECENT_KEY_BASE = "sb_emoji_recent_v1";
/**
 * "ใช้ล่าสุด" จำแยกรายบัญชี (ไม่ใช่รายเครื่อง) — เครื่องกลางที่หลายคนผลัดกันใช้ต้องไม่เห็นอีโมจิของคนอื่นขึ้นหน้าแถว
 * Shell ตั้งค่าเจ้าของตอนล็อกอินอยู่ (setEmojiRecentOwner) · ยังไม่รู้ว่าใคร = ใช้ key กลางแบบเดิม
 */
let recentOwner: string | null = null;
/**
 * จำบนเซิร์ฟเวอร์ด้วย (ผู้ใช้ 6/12/2569 "FB/LINE ยังจำได้") — เครื่องไหนก็เห็นชุดเดียวกัน และไม่หายเมื่อเบราว์เซอร์
 * ล้างข้อมูล (LINE / โหมดส่วนตัว / ตั้งล้างตอนปิด) · ในเครื่องยังเก็บไว้ด้วยให้เปิดตัวเลือกได้ทันทีไม่ต้องรอเน็ต
 */
let synced: string | null = null;
export function setEmojiRecentOwner(userId: string | null): void {
  recentOwner = userId;
  if (!userId || synced === userId || typeof window === "undefined") return;
  synced = userId;
  void fetch("/api/me/emoji-recent", { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : null))
    .then((d: { emojis?: unknown } | null) => {
      if (recentOwner !== userId || !d || !Array.isArray(d.emojis)) return;
      const server = d.emojis.filter((e): e is string => typeof e === "string");
      const local = readRecent();
      // ของบนเซิร์ฟเวอร์มาก่อน (ใช้จากเครื่องอื่นล่าสุด) แล้วต่อด้วยที่เครื่องนี้มีแต่เซิร์ฟเวอร์ยังไม่มี
      const merged = Array.from(new Set([...server, ...local])).slice(0, RECENT_MAX);
      writeLocal(merged);
      if (merged.some((e, i) => server[i] !== e) || merged.length !== server.length) saveServerSoon(merged);
    })
    .catch(() => {});
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let pendingSave: string[] | null = null;
function flushServer(): void {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  const emojis = pendingSave;
  pendingSave = null;
  if (!emojis || !recentOwner) return;
  void fetch("/api/me/emoji-recent", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ emojis }),
    keepalive: true,
  }).catch(() => {});
}
/** รวบกดหลายตัวติดกันเป็นครั้งเดียว · ปิดแท็บ/สลับแอประหว่างรอก็ยังส่ง (keepalive) */
function saveServerSoon(emojis: string[]): void {
  pendingSave = emojis;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(flushServer, 1500);
}
if (typeof window !== "undefined") {
  window.addEventListener("pagehide", flushServer);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushServer();
  });
}
function recentKey(): string {
  return recentOwner ? `${RECENT_KEY_BASE}:${recentOwner}` : RECENT_KEY_BASE;
}
const RECENT_MAX = 24;
const SEARCH_MAX = 120;

let cache: EmojiData | null = null;
let loading: Promise<EmojiData> | null = null;
function loadEmojiData(): Promise<EmojiData> {
  if (cache) return Promise.resolve(cache);
  loading ??= import("@/lib/emoji-data.json").then((m) => {
    cache = m.default as unknown as EmojiData;
    return cache;
  });
  return loading;
}

/** สำรองในหน่วยความจำ — เครื่องที่ localStorage ใช้ไม่ได้ยังจำได้ตลอดที่เปิดหน้าอยู่ */
let memory: string[] = [];
function readRecent(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = JSON.parse(localStorage.getItem(recentKey()) ?? "null");
    if (Array.isArray(raw)) return raw.filter((e): e is string => typeof e === "string").slice(0, RECENT_MAX);
  } catch {
    // ตกไปใช้ในหน่วยความจำ
  }
  return memory;
}

function writeLocal(list: string[]): void {
  try {
    localStorage.setItem(recentKey(), JSON.stringify(list));
  } catch {
    // localStorage ใช้ไม่ได้ (โหมดส่วนตัว ฯลฯ) — ยังมีของบนเซิร์ฟเวอร์
  }
  memory = list;
}

function pushRecent(emoji: string): void {
  const next = [emoji, ...readRecent().filter((e) => e !== emoji)].slice(0, RECENT_MAX);
  writeLocal(next);
  saveServerSoon(next);
}

export function EmojiPicker({
  onPick,
  exclude,
  autoFocusSearch = true,
  className,
}: {
  onPick: (emoji: string) => void;
  /** อิโมจิที่ไม่ให้เลือกจากที่นี่ (เช่น สติกเกอร์มีคะแนน ซึ่งมีแถวของตัวเอง) */
  exclude?: readonly string[];
  /** โฟกัสช่องค้นหาทันทีที่เปิด (พิมพ์หาได้เลย) — ปิดบนจอสัมผัสเองอยู่แล้ว ไม่ให้คีย์บอร์ดเด้ง */
  autoFocusSearch?: boolean;
  className?: string;
}) {
  const tx = useCommonTx();
  const [data, setData] = useState<EmojiData | null>(cache);
  const [query, setQuery] = useState("");
  // ตัวเลือกนี้ถูกสร้างตอนผู้ใช้กดเปิดเท่านั้น (ฝั่งเบราว์เซอร์) — อ่าน "ใช้ล่าสุด" ได้ตั้งแต่ค่าเริ่มต้น
  const [recent] = useState<string[]>(readRecent);
  const [category, setCategory] = useState<string>(() => (recent.length > 0 ? "recent" : "0"));
  const searchRef = useRef<HTMLInputElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    void loadEmojiData().then((d) => alive && setData(d));
    if (autoFocusSearch && !window.matchMedia("(pointer: coarse)").matches) searchRef.current?.focus();
    return () => {
      alive = false;
    };
  }, [autoFocusSearch]);

  const q = query.trim().toLowerCase();
  const all = useMemo<string[]>(() => {
    if (!data) return category === "recent" ? recent : [];
    if (q) {
      const hits: string[] = [];
      for (const c of CATEGORIES) {
        for (const [emoji, words] of data[c.id] ?? []) {
          if (words.includes(q) || emoji === query.trim()) hits.push(emoji);
          if (hits.length >= SEARCH_MAX) return hits;
        }
      }
      return hits;
    }
    if (category === "recent") return recent;
    return (data[category] ?? []).map(([emoji]) => emoji);
  }, [data, q, query, category, recent]);
  const shown = useMemo(() => (exclude?.length ? all.filter((e) => !exclude.includes(e)) : all), [all, exclude]);

  const pick = (emoji: string) => {
    pushRecent(emoji);
    onPick(emoji);
  };

  const heading = q ? tx("k78", { p0: String(query.trim()) }) : category === "recent" ? tx.raw("k79") : CATEGORIES.find((c) => c.id === category)?.label;

  /** ลูกศรเลื่อนในตาราง · ขึ้นจากแถวบนสุด = กลับไปช่องค้นหา */
  const onGridKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: COLS, ArrowUp: -COLS }[e.key];
    if (step === undefined) return;
    const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>("button[data-emoji]"));
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (i < 0) return;
    e.preventDefault();
    if (i + step < 0) {
      searchRef.current?.focus();
      return;
    }
    buttons[Math.min(buttons.length - 1, i + step)]?.focus();
  };

  return (
    <div className={cn("flex w-[22rem] max-w-full flex-col gap-1.5", className)}>
      <label className="flex items-center gap-2 rounded-lg border border-(--line) bg-(--bg-soft) px-2.5 py-1.5 focus-within:border-(--brand-green,var(--line))">
        <Search className="h-3.5 w-3.5 shrink-0 text-(--ink-soft)" />
        <input
          ref={searchRef}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              gridRef.current?.querySelector<HTMLButtonElement>("button[data-emoji]")?.focus();
            } else if (e.key === "Enter" && shown[0]) {
              e.preventDefault();
              pick(shown[0]);
            }
          }}
          placeholder={tx.raw("k80")}
          aria-label={tx.raw("k81")}
          // 16px บนจอสัมผัส — เล็กกว่านี้ iPhone ซูมหน้าเข้าเองตอนแตะ
          className="min-w-0 flex-1 bg-transparent text-sm text-(--ink) outline-none placeholder:text-(--ink-soft) [@media(pointer:coarse)]:text-base"
        />
      </label>

      {!q && (
        <div role="tablist" aria-label={tx.raw("k82")} className="flex items-center justify-between gap-0.5">
          {[{ id: "recent", icon: "🕘", label: tx.raw("k79") }, ...CATEGORIES].map((c) => (
            <button
              key={c.id}
              type="button"
              role="tab"
              aria-selected={category === c.id}
              aria-label={tx.label(c.label)}
              title={tx.label(c.label)}
              // ไม่ดึงโฟกัส/เคอร์เซอร์ออกจากช่องที่กำลังพิมพ์อยู่
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setCategory(c.id);
                gridRef.current?.scrollTo({ top: 0 });
              }}
              className={cn(
                "flex h-8 min-w-0 flex-1 items-center justify-center rounded-md text-lg leading-none transition-colors",
                category === c.id ? "bg-(--bg-soft) shadow-[inset_0_-2px_0_var(--ink)]" : "opacity-60 hover:bg-(--bg-soft) hover:opacity-100"
              )}
            >
              {c.icon}
            </button>
          ))}
        </div>
      )}

      <p className="px-0.5 text-[11px] font-medium text-(--ink-soft)">{heading}</p>

      <div
        ref={gridRef}
        role="grid"
        aria-label={tx.raw("k83")}
        onKeyDown={onGridKeyDown}
        className="grid h-56 content-start gap-0.5 overflow-y-auto overscroll-contain"
        style={{ gridTemplateColumns: `repeat(${COLS}, minmax(0, 1fr))` }}
      >
        {shown.map((emoji) => (
          <button
            key={emoji}
            type="button"
            data-emoji
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => pick(emoji)}
            aria-label={tx("k84", { p0: String(emoji) })}
            className="flex aspect-square items-center justify-center rounded-lg text-2xl leading-none hover:bg-(--bg-soft) focus-visible:bg-(--bg-soft) focus-visible:outline-none"
          >
            {emoji}
          </button>
        ))}
        {shown.length === 0 && (
          <p className="col-span-full px-1 py-6 text-center text-xs text-(--ink-soft)">
            {!data ? tx.raw("k85") : q ? tx("k86", { p0: String(query.trim()) }) : tx.raw("k87")}
          </p>
        )}
      </div>

      <p className="hidden px-0.5 text-[11px] text-(--ink-soft) [@media(hover:hover)]:block">{tx.raw("k88")}</p>
    </div>
  );
}

/**
 * แถวกดรีแอคชัน — อิโมจิด่วนจำนวนเท่าเดิม ตามด้วยปุ่ม "…" ที่กางตัวเลือกชุดเต็มในที่เดิม
 * (แบบ LINE/Facebook: ไม่เปลืองที่ตอนพัก แต่เลือกได้ทุกตัวเมื่อต้องการ)
 */
export function ReactionPicker({
  quick,
  isActive,
  onPick,
  exclude,
  className,
  buttonClassName,
  activeClassName,
  promoteRecent = 3,
}: {
  quick: readonly string[];
  /**
   * อีโมจิที่ใช้ล่าสุดกี่ตัวดันขึ้นหน้าแถวด่วนเสมอ (แม้ไม่อยู่ในรายการ `quick` — เช่น 🆗 ที่เลือกจากชุดเต็ม)
   * แถวยาวเท่าเดิม ตัวท้ายถูกดันออก · เดิมแถวเรียงแค่ "ใช้บ่อย" จากรายการตั้งต้น ตัวที่เพิ่งใช้จากชุดเต็มไม่เคยขึ้น
   * ("ปกติอิโมจิล่าสุดมันจะขึ้นไปอยู่ด้านบน แต่ ok ที่เพิ่งใช้ไม่ไป") · 0 = ปิด
   */
  promoteRecent?: number;
  /** อิโมจินี้ถูกกดอยู่แล้ว (เน้นพื้นหลัง) */
  isActive?: (emoji: string) => boolean;
  onPick: (emoji: string) => void;
  exclude?: readonly string[];
  /** คลาสของแถวอิโมจิด่วน */
  className?: string;
  buttonClassName?: string;
  activeClassName?: string;
}) {
  const tx = useCommonTx();
  const [open, setOpen] = useState(false);
  // อ่านครั้งเดียวตอนเปิดแถว — กดแล้วแถวไม่ขยับใต้นิ้ว (ครั้งหน้าที่เปิดค่อยเห็นลำดับใหม่)
  const [recent] = useState<string[]>(readRecent);
  const row = useMemo(() => {
    if (promoteRecent <= 0) return quick;
    const skip = new Set(exclude ?? []);
    const front = recent.filter((e) => !skip.has(e)).slice(0, promoteRecent);
    return Array.from(new Set([...front, ...quick])).slice(0, quick.length);
  }, [quick, recent, exclude, promoteRecent]);
  const pick = (emoji: string) => {
    pushRecent(emoji);
    onPick(emoji);
  };
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <div className={cn("flex flex-row flex-wrap items-center gap-0.5", className)}>
        {row.map((emoji) => (
          <button
            key={emoji}
            type="button"
            onClick={() => pick(emoji)}
            aria-label={tx("k89", { p0: String(emoji) })}
            className={cn(
              "flex h-10 w-10 items-center justify-center rounded-md text-2xl leading-none transition-transform hover:scale-110 hover:bg-(--bg-soft)",
              buttonClassName,
              isActive?.(emoji) && (activeClassName ?? "bg-(--accent)")
            )}
          >
            {emoji}
          </button>
        ))}
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-label={open ? tx.raw("k90") : tx.raw("k91")}
          title={open ? tx.raw("k92") : tx.raw("k93")}
          className={cn(
            "flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-(--ink-soft) hover:bg-(--bg-soft)",
            open && "bg-(--bg-soft) text-(--ink)"
          )}
        >
          <MoreHorizontal className="h-4 w-4" />
        </button>
      </div>
      {/* EmojiPicker บันทึก "ใช้ล่าสุด" เองแล้ว — ส่ง onPick ตรง ไม่ผ่าน pick (ไม่งั้นนับซ้ำสองรอบ) */}
      {open && <EmojiPicker onPick={onPick} exclude={exclude} className="border-t border-(--line) pt-1.5" />}
    </div>
  );
}

/**
 * หน้าตาป้ายรีแอคชันใต้ข้อความ/โพสต์ — แบบเดียวกับแชททุกโมดูล: ป้ายมนลอย ไม่มีกรอบแข็ง ใช้เงานุ่ม ๆ
 * (สีพื้น/ตัวอักษร/เส้นขอบของ "ฉันกดแล้ว" กับ "ยังไม่กด" ให้แต่ละโมดูลใส่เองตามพื้นหลังของตัวเอง:
 * แชทป้ายขาวลอยบนพื้นเทา ใช้ขอบขาวหนา · รายงานป้ายอยู่บนการ์ดขาว ต้องมีพื้นเทาอ่อน + เส้นขอบ ไม่งั้นกลืนหาย)
 */
export const REACTION_CHIP_CLASS =
  "flex h-8 items-center gap-1 rounded-full px-2 text-[13px] font-semibold shadow-[0_1px_4px_rgba(0,0,0,0.15)] transition-transform active:scale-95";
