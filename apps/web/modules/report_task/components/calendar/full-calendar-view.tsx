"use client";

import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { flushSync } from "react-dom";
import FullCalendar from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/daygrid";
import timeGridPlugin from "@fullcalendar/timegrid";
import listPlugin from "@fullcalendar/list";
import interactionPlugin from "@fullcalendar/interaction";
import enGbLocale from "@fullcalendar/core/locales/en-gb";
import thLocale from "@fullcalendar/core/locales/th";
import { enGB as enDateFns, th as thDateFns } from "date-fns/locale";
import type { DateClickArg } from "@fullcalendar/interaction";
import type { Calendar as FcCalendar, DateSelectArg, DatesSetArg, EventClickArg, EventContentArg, EventDropArg, EventInput, DayCellMountArg, DayCellContentArg } from "@fullcalendar/core";
import { Button } from "@/modules/report_task/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/modules/report_task/components/ui/popover";
import { Calendar } from "@/modules/report_task/components/ui/calendar";
import { ChevronLeft, ChevronRight, ChevronDown, CalendarDays, MousePointerClick, CalendarOff, Check } from "lucide-react";
import { cn } from "@/modules/report_task/lib/utils";
import { useLeaveTypeStore } from "@/modules/report_task/store/leave-type-store";
import { leaveIconOf, leaveTypePresetFor } from "@/modules/report_task/lib/leave-icons";
import type { CalendarEvent, CalendarEventType } from "@/modules/report_task/types";
import { useEventColorStore } from "@/modules/report_task/store/event-color-store";
import { now, todayIso, localDateStr } from "@/modules/report_task/lib/now";
import { buildDayIndex, monthGridRange } from "./day-index";
import { useCalendarTx } from "@/lib/area-tx/calendar";

export type ViewKey = "dayGridMonth" | "timeGridWeek" | "timeGridDay" | "listMonth";

const viewOptions: { key: ViewKey; label: string }[] = [
  { key: "dayGridMonth", label: "เดือน" },
  { key: "timeGridWeek", label: "สัปดาห์" },
  { key: "timeGridDay", label: "วัน" },
  { key: "listMonth", label: "กำหนดการ" },
];

// Thai text + Gregorian year (2026 not 2569), matching the rest of the app.
const thGregorianLocale = { ...thLocale, code: "th-u-ca-gregory" };
// Holiday data spans 2026–2036, so bound the month picker to that range.
const PICKER_START = new Date(2026, 0, 1);
const PICKER_END = new Date(2036, 11, 31);

const INITIAL_DATE = now();
const initialTitle = (en: boolean) => INITIAL_DATE.toLocaleDateString(en ? "en-GB" : "th-TH-u-ca-gregory", { month: "long", year: "numeric" });

const FC_PLUGINS = [dayGridPlugin, timeGridPlugin, listPlugin, interactionPlugin];
const EVENT_TIME_FORMAT = { hour: "2-digit", minute: "2-digit", hour12: false } as const;

/** ทำงานหนักหลังจอวาดเฟรมถัดไปแล้ว — ปุ่มตอบสนองก่อน ตารางค่อยวาดตาม (TOR: แตะแล้วจอตอบใน 200ms) */
function afterPaint(fn: () => void) {
  requestAnimationFrame(() => setTimeout(fn, 0));
}

/** ปุ่มสลับมุมมอง — ถือสถานะ "เพิ่งกด" ไว้เอง กดแล้ววาดใหม่แค่ปุ่ม ไม่ลากตารางทั้งอันไปด้วย */
function ViewSwitcher({ view, onChange }: { view: ViewKey; onChange: (v: ViewKey, done: () => void) => void }) {
  const tx = useCalendarTx();
  const [pressed, setPressed] = useState<ViewKey | null>(null);
  const shown = pressed ?? view;
  return (
    <div className="flex items-center gap-1 ml-auto bg-[var(--bg-soft)] rounded-lg p-1">
      {viewOptions.map((opt, i) => (
        <button
          key={opt.key}
          data-tour={i === 0 ? "calendar-view-month" : i === 1 ? "calendar-view-week" : undefined}
          onClick={() => {
            setPressed(opt.key);
            // กดรัว: ล้างเฉพาะเมื่อยังเป็นปุ่มเดิม ไม่งั้นสีเด้งกลับไปปุ่มก่อนหน้าแวบหนึ่ง
            onChange(opt.key, () => setPressed((p) => (p === opt.key ? null : p)));
          }}
          className={cn(
            "px-3 py-1.5 text-xs font-semibold rounded-md transition-colors",
            shown === opt.key
              ? "bg-[var(--chart-blue)] text-white shadow-sm"
              : "text-[var(--ink-soft)] hover:text-[var(--ink)] hover:bg-white/60"
          )}
        >
          {tx.label(opt.label)}
        </button>
      ))}
    </div>
  );
}

/** Imperative handle so a parent (e.g. the mobile filter sheet's "วันที่"
 * quick-jump list) can navigate the calendar from outside — the view/date
 * are otherwise fully internal state with no prop to control them. */
export interface FullCalendarViewHandle {
  jumpToDate: (date: Date, view?: ViewKey) => void;
}

interface FullCalendarViewProps {
  events: CalendarEvent[];
  onSelectEvent: (event: CalendarEvent, anchorRect: DOMRect) => void;
  onViewDateChange?: (date: Date) => void;
  /** The exact visible range of whichever view is active (month/week/day/list) — for widgets that should track it, like the sidebars. */
  onRangeChange?: (r: { start: Date; end: Date; viewType: ViewKey }) => void;
  /** The *rendered grid* range — wider than `onRangeChange`'s exact month for
   *  a month view, since the grid still draws the leading/trailing days from
   *  adjacent months to fill out full weeks (e.g. Jun 28–30 in a July grid).
   *  Anything computed to populate cells the grid actually draws (like
   *  expanding a recurring rule) needs this range, not the exact-month one —
   *  using the exact month silently drops events that land on those
   *  boundary days even though the cell is right there on screen. */
  onActiveRangeChange?: (r: { start: Date; end: Date }) => void;
  onDateClick?: (date: string) => void;
  /** Return false to snap the card back — reschedule wasn't allowed. */
  onEventDrop?: (e: { id: string; type: CalendarEventType; start: string; end: string; allDay: boolean }) => boolean | void;
  onSelectRange?: (r: { start: string; end: string }) => void;
  onCreate?: () => void;
  /** To-do chips render their own checkbox inline instead of opening the
   *  usual click-through preview — this fires straight from the checkbox. */
  onToggleTodo?: (id: string) => void;
  /** Clicking a to-do chip's title (not its checkbox) opens it for editing. */
  onEditTodo?: (id: string) => void;
  addHint?: string;
  /** แถบด้านซ้ายของตาราง (≥lg) — รายชื่อ "คนในองค์กร" อยู่ในการ์ดเดียวกับปฏิทินแบบปฏิทินทีมของ
   *  HR: หัว (เลื่อนเดือน) กับท้าย (คำแนะนำ) ยาวเต็มการ์ดคลุมทั้งแถบนี้และตาราง */
  rail?: ReactNode;
}

/** ช่องว่างใต้ปฏิทินถึงขอบล่างของจอ — ใช้ค่าเดียวกับแถบรายชื่อ (calendar-rail.tsx) ให้ขอบล่างเสมอกัน */
export const BOTTOM_GAP = 8;

// Local (not UTC) — arg.date from FullCalendar's moreLinkClick is midnight
// in the calendar's own timezone, so reading it back via toISOString()
// would roll the date a day off for non-zero UTC offsets.
function localYmd(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** ความกว้างจอตอน mount — ตารางนี้วาดฝั่งเบราว์เซอร์เท่านั้น (อยู่หลัง TaskDataGate) จึงอ่านได้เลย */
const viewportWidth = () => (typeof window === "undefined" ? 1920 : window.innerWidth);
/** จำนวนจุดต่อวันบนมือถือ ตามความกว้างคอลัมน์ (ที่มาของตัวเลขอยู่ใน computeLayout) */
const dotCapFor = (width: number) => Math.max(3, Math.min(8, Math.floor((width / 7 - 20) / 7)));

export const FullCalendarView = forwardRef<FullCalendarViewHandle, FullCalendarViewProps>(function FullCalendarView({
  events,
  onSelectEvent,
  onViewDateChange,
  onRangeChange,
  onActiveRangeChange,
  onDateClick,
  onEventDrop,
  onSelectRange,
  onCreate,
  onToggleTodo,
  onEditTodo,
  addHint = "คลิกวันเพื่อเพิ่มรายการ",
  rail,
}, ref) {
  const tx = useCalendarTx();
  const calendarRef = useRef<FullCalendar | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const hintRef = useRef<HTMLParagraphElement | null>(null);
  const [view, setView] = useState<ViewKey>("dayGridMonth");
  const [title, setTitle] = useState(() => initialTitle(tx.en));
  const [currentDate, setCurrentDate] = useState<Date>(() => new Date(INITIAL_DATE.getFullYear(), INITIAL_DATE.getMonth(), 1));
  // How many week-rows the month grid is actually showing right now — 5 or 6
  // depending on the month (fixedWeekCount stays false) — feeds the equal
  // row-height CSS var below: expandRows alone only grows a *short* row to
  // fill leftover space, it doesn't shrink a *busy* row back down to match,
  // so a quiet week rendered visibly shorter than one with events even with
  // expandRows on ("อยากให้มันเท่ากันทุกตารางเลย").
  const [monthRowCount, setMonthRowCount] = useState(() => monthGridRange(INITIAL_DATE).weeks);
  const [pickerOpen, setPickerOpen] = useState(false);

  // Fills whatever room is actually below the calendar's own position instead
  // of a flat 720px — on a typical desktop window that flat value pushed the
  // grid's bottom rows below the fold, forcing a scroll just to see this
  // month at all. Still a *fixed* number once computed (not "auto"), for the
  // same reason as before: a 5-row vs 6-row month can't be allowed to change
  // the page's height and bounce the scroll position on navigation — this
  // just recomputes that fixed number from the real layout instead of
  // guessing one constant that never matches every screen size.
  const [calendarHeight, setCalendarHeight] = useState(720);
  // <640px only — a 7-column month grid leaves each day cell too narrow for
  // a real event pill (icon + text) to read as anything but "•t…"; every
  // mobile calendar app (Google/Apple included) solves this the same way —
  // dots only in the month grid, tap a day to see what's actually on it
  // (already wired up here via onDateClick's day-summary popup). Desktop
  // keeps the full pill unchanged.
  //
  // อ่านขนาดจอตั้งแต่รอบแรก — เดิมเริ่มเป็น false มือถือจึงวาดแถบแบบจอใหญ่ครบทุกรายการก่อน
  // แล้วทิ้งมาวาดเป็นจุดใหม่ทั้งตาราง ตอนกดเข้าปฏิทิน (TOR แถว 157)
  const [isNarrowViewport, setIsNarrowViewport] = useState(() => viewportWidth() < 640);
  // ~1024-1536px (a laptop window, not phone-narrow and not a full-width
  // monitor) — the desktop pill layout stayed identical across this whole
  // range even though CalendarRail's fixed 256px sidebar eats a much bigger
  // share of a 1280-1450px window than a 1920px one, squeezing each day
  // column enough that a plain name ("Kanitha-Aui") already truncates to
  // "Kanitha-Aui…" ("ข้อมูลมันหาย...ต้องเห็นหมดสิ"). Lowering dayMaxEvents by
  // one at this tier gives each still-shown chip more of the cell's width
  // instead of cramming the same count into less room — the rest already
  // collapse into the existing "+N" link either way.
  const [isLaptopViewport, setIsLaptopViewport] = useState(() => viewportWidth() >= 1024 && viewportWidth() < 1536);
  // A day cell is (viewport width) ÷ 7, so its usable width scales with the
  // phone continuously, not in steps — a flat dot cap fit fine on a 440px
  // phone but touched the cell's own edge on a 390px one ("พอเป็น 16 มันได้
  // แต่พอ 12 จุดมันเลย"). Asked to scale with the screen instead of jumping
  // between two fixed numbers ("ใหญ่ก็ได้เพิ่ม น้อยก็ลดลงตามสเกล") — computed
  // from the actual column width below (see setDotCap).
  const [dotCap, setDotCap] = useState(() => dotCapFor(viewportWidth()));
  // ≥1024px (lg) only — CalendarRail (the "คนในองค์กร" card) shows up at the
  // exact same breakpoint. This card's *own* outer height gets pinned to
  // match it there (see cardHeight below) so the two cards start and end on
  // the same Y, dashboard-style, instead of the calendar's card shrink-
  // wrapping to its grid and ending well short of the rail's height.
  const [isDesktop, setIsDesktop] = useState(() => viewportWidth() >= 1024);
  const [cardHeight, setCardHeight] = useState<number>();
  // Passing FullCalendar's height as the string "100%" (to fill the
  // lg:flex-1 wrapper below) turned out to skip its liquid/expandRows row-
  // equalization — rows fell back to sizing by their own content instead,
  // so a busy week's rows stretched tall while a quiet week's stayed short
  // ("มันปรับตามงานในช่องมันก็จะดันอีกช่องบีบให้เล็ก") instead of every week
  // getting an equal share of the card. expandRows only reliably equalizes
  // when height is an actual pixel number.
  //
  // The first fix here measured the wrapper's own *rendered* height via
  // ResizeObserver and fed that back in as the number — which sounds right,
  // but is circular: a busy month needing more room to fit dayMaxEvents'
  // worth of chips grows the wrapper, the observer picks that up, feeds a
  // taller number back to FullCalendar, which settles taller still — so the
  // whole card visibly grew and shrank between a quiet and a busy month
  // ("ตารางมันหดเข้าออกเวลามีงานเยอะ...อยากให้คงที่ไว้ตลอด") even though
  // cardHeight above is supposed to be fixed. Computed here instead, purely
  // from cardHeight minus the toolbar/hint rows' own measured heights — both
  // recomputed only on window resize (same as cardHeight), never in response
  // to the grid's own content, so nothing the calendar renders can feed back
  // into how tall it's told to be.
  const [gridHeight, setGridHeight] = useState<number>();
  // The month grid isn't only week-rows: FullCalendar draws a weekday header
  // row (อาทิตย์…เสาร์) above them, inside the same box it was handed. The row
  // height below used to be (total height ÷ row count) with that header
  // unaccounted for, so the rows always added up to *more* than the space
  // available — the grid overflowed its own fixed height, which is what put
  // an internal scroller in there and cut the last week-row off the bottom.
  // Measured from the DOM rather than hard-coded, since the header's height
  // follows its font/padding and would silently drift out of sync with a
  // constant. It only changes with the stylesheet, never with event content,
  // so this can't feed the grid's own size back into itself.
  const [headerHeight, setHeaderHeight] = useState(0);
  function measureHeader() {
    const h = wrapperRef.current?.querySelector(".fc-col-header")?.getBoundingClientRect().height;
    if (h) setHeaderHeight((prev) => (Math.abs(prev - h) > 0.5 ? h : prev));
  }
  useEffect(() => {
    function computeLayout() {
      const top = wrapperRef.current?.getBoundingClientRect().top ?? 0;
      // Below lg (1024px) the app shell's own bottom tab bar is `fixed
      // inset-x-0 bottom-0 h-[68px]` (see shell.tsx's ModuleBottomNav) —
      // outside normal flow, so it doesn't show up in any bounding-rect
      // measurement here. The page reserves room for it via `pb-[68px]` on
      // the content wrapper instead, which this calc didn't know about:
      // sizing the calendar to the *full* remaining viewport left that 68px
      // of padding hanging past the bottom of the screen, forcing a scroll
      // to reach the last row(s). Subtract it explicitly on the same
      // breakpoint the shell uses.
      const bottomNavHeight = window.innerWidth < 1024 ? 68 : 0;
      // Was a 520px floor — on a genuinely short phone (e.g. a 667px-tall
      // iPhone SE/8, vs. a 956px-tall iPhone 16) the real available space
      // after the header/toolbar/bottom-nav is well under that, so the
      // floor forced the calendar taller than the viewport could actually
      // hold, pushing it into a page scroll instead of fitting the screen —
      // exactly the "some sizes fine, some don't fit" inconsistency this was
      // supposed to avoid. Dropped to a much lower safety net that only
      // kicks in for extreme cases, so it actually follows real device
      // height instead of overriding it past a point.
      // 24px left the calendar's own bottom edge flush against the browser/
      // taskbar edge with no breathing room — same "ไม่ติดพื้นล่าง...เว้นไว้
      // สักนิด" feedback as the rail's own bottom margin got, so it gets the
      // same 32px here too. · ต่อมาขอให้ปฏิทินเต็มจอ ("แสดงให้เต็มตามที่ลูกศรชี้") จึงเหลือ 8px
      // (BOTTOM_GAP) — ยังไม่ชิดขอบล่างสนิท แต่ไม่เสียพื้นที่ไปทั้งแถบ
      setCalendarHeight(Math.max(360, Math.round(window.innerHeight - top - BOTTOM_GAP - bottomNavHeight)));
      setIsNarrowViewport(window.innerWidth < 640);
      setIsLaptopViewport(window.innerWidth >= 1024 && window.innerWidth < 1536);
      // 7 equal-width day columns; each dot (6px) plus its gap (1px) is
      // ~7px of pitch, and ~20px of a column's width is spoken for by the
      // cell's own side padding plus room for the "+N" badge when it has to
      // appear. Calibrated against two real devices (iPhone 12 Pro 390px →
      // 5 dots fits without touching the border; 16 Pro Max 440px → 6 dots
      // does) rather than picked arbitrarily — floor((390/7 - 20) / 7) = 5,
      // floor((440/7 - 20) / 7) = 6. Clamped so it can't collapse to
      // nothing on a tiny screen or run away on a wide one.
      setDotCap(dotCapFor(window.innerWidth));

      const desktop = window.innerWidth >= 1024;
      setIsDesktop(desktop);
      if (desktop) {
        // Same top-based formula and 32px bottom margin CalendarRail uses
        // for its own box — matching the exact same math (not just "close")
        // is what actually guarantees the two cards land on the same
        // bottom edge instead of merely being similar heights.
        const cardTop = cardRef.current?.getBoundingClientRect().top ?? 0;
        const desktopCardHeight = Math.max(360, Math.round(window.innerHeight - cardTop - BOTTOM_GAP));
        setCardHeight(desktopCardHeight);
        // The grid gets what's left of the card *after everything else in it*
        // — and "everything else" is more than the two rows' own boxes: the
        // card's own padding and border, plus the margins between the rows,
        // which getBoundingClientRect() doesn't include. Leaving those out
        // (the previous version subtracted only the two rects) told
        // FullCalendar it had ~40px more room than the card actually has, so
        // the grid overflowed and the wrapper's overflow-hidden shaved the
        // bottom off the last week-row.
        const outer = (el: HTMLElement | null, ...props: ("marginTop" | "marginBottom")[]) => {
          if (!el) return 0;
          const cs = getComputedStyle(el);
          return el.getBoundingClientRect().height + props.reduce((n, k) => n + (parseFloat(cs[k]) || 0), 0);
        };
        const cardChrome = (() => {
          const el = cardRef.current;
          if (!el) return 0;
          const cs = getComputedStyle(el);
          return ["paddingTop", "paddingBottom", "borderTopWidth", "borderBottomWidth"].reduce(
            (n, k) => n + (parseFloat(cs[k as "paddingTop"]) || 0),
            0
          );
        })();
        const toolbarHeight = outer(toolbarRef.current, "marginBottom");
        const hintHeight = outer(hintRef.current, "marginTop");
        setGridHeight(Math.max(240, Math.floor(desktopCardHeight - cardChrome - toolbarHeight - hintHeight)));
      }
    }
    // Re-fit FullCalendar's own column/row widths to the current container.
    // FullCalendar measures its container ONCE during mount and locks the 7
    // column widths to that measurement; if the container was briefly wider
    // at that instant (flex siblings not settled yet) or is resized later —
    // e.g. a narrow desktop side panel — it never re-fits on its own, so the
    // table keeps the stale (too-wide) width and the last column (เสาร์)
    // gets clipped by the grid's overflow:hidden with no scrollbar to reveal
    // it (looked "ค้าง"/frozen with a column hanging off). updateSize()
    // forces the re-fit; it only touches the inner table, never the
    // wrapper's own box, so observing the wrapper below can't loop.
    const refit = () => calendarRef.current?.getApi().updateSize();
    computeLayout();
    // One frame later the calendar has actually rendered, so the header row
    // is measurable (it isn't on the first synchronous pass).
    const raf = requestAnimationFrame(() => {
      computeLayout();
      measureHeader();
      refit();
    });
    function onResize() {
      computeLayout();
      measureHeader();
      refit();
    }
    window.addEventListener("resize", onResize);
    // A window 'resize' never fires when only the calendar's own container
    // changes width (a side panel dragged narrower, a sibling collapsing) —
    // watch the wrapper directly so those re-fit the columns too.
    let ro: ResizeObserver | undefined;
    if (typeof ResizeObserver !== "undefined" && wrapperRef.current) {
      ro = new ResizeObserver(() => refit());
      ro.observe(wrapperRef.current);
    }
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
      ro?.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const colors = useEventColorStore((s) => s.colors);
  const leaveTypes = useLeaveTypeStore((s) => s.types);
  const leaveIconById = useMemo(
    () => Object.fromEntries(leaveTypes.map((t) => [t.id, t.icon])) as Record<string, string>,
    [leaveTypes]
  );

  // Keyboard shortcuts (Notion/Google style): C create · T today · ←/→ navigate
  // · 1/2/3/4 switch views. Ignored while typing in a field.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable)) return;
      const api = calendarRef.current?.getApi();
      switch (e.key.toLowerCase()) {
        case "t": preserveScroll(() => api?.today()); break;
        case "arrowleft": preserveScroll(() => api?.prev()); break;
        case "arrowright": preserveScroll(() => api?.next()); break;
        case "1": changeView("dayGridMonth"); break;
        case "2": changeView("timeGridWeek"); break;
        case "3": changeView("timeGridDay"); break;
        case "4": changeView("listMonth"); break;
        case "c": e.preventDefault(); onCreate?.(); break;
        default: return;
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fcEvents: EventInput[] = useMemo(
    () =>
      events
        // Month view shows a holiday right in front of the day number itself
        // (see renderDayCellContent — a small dot on a narrow/mobile column,
        // the short title in italic once there's room) instead of as one
        // more event in the cell body — keeping it in here too would show it
        // twice. Week/day/list views have no per-cell day number to attach
        // it to, so it stays a normal (unstyled, italic-text) event there —
        // see renderEventContent. Narrow month view drops every event, not
        // just holidays — renderDayCellContent renders the whole day's
        // items itself as one flex-wrap row of dots directly under the
        // number (matching the maintenance module's PM calendar reference
        // design), instead of FullCalendar's own one-event-per-row stack —
        // keeping them in fcEvents too would render each one twice.
        .filter((e) => !(view === "dayGridMonth" && (e.type === "holiday" || isNarrowViewport)))
        .map((e) => {
        const color = e.colorHint ?? colors[e.type];
        const off = e.type === "leave" || e.type === "dayoff" || e.type === "ot";
        return {
          id: e.id,
          title: e.title,
          start: e.start,
          end: e.end,
          allDay: e.allDay,
          // Pale chip in the event's own color, colored text + a left accent
          // bar. Past events use the exact same color, just faded — via the
          // .ebw-event-muted opacity rule below — instead of switching to an
          // unrelated gray, so what it was is still legible even once past.
          backgroundColor: `${color}26`,
          borderColor: color,
          textColor: color,
          // Computed per-event in calendar-view.tsx (creator/department-head
          // check) — someone else's task/meeting isn't draggable at all,
          // rather than letting the drag happen and rejecting it after drop.
          editable: !!e.editable,
          classNames: [
            ...(e.type === "holiday" ? ["ebw-event-holiday"] : []),
            ...(e.muted ? ["ebw-event-muted"] : []),
            // Desktop month view — pale colored chip + its own leading dot
            // (drawn in renderEventContent), matching the maintenance
            // module's PM calendar reference design (pale `${color}1a`
            // fill), plus the dot PM's own rows don't have. Narrow view is
            // unaffected — it never reaches fcEvents for month view at all
            // (see the filter above). Class name kept as-is even though the
            // chip's no longer "plain" — just the wider row-separation
            // margin now (see theme.css).
            ...(view === "dayGridMonth" && !isNarrowViewport ? ["ebw-event-plain"] : []),
          ],
          // offRank — งานขึ้นก่อนวันหยุด/ลาในช่องวันเดียวกัน (ดู eventOrder)
          extendedProps: { offRank: off ? 1 : 0, type: e.type, color, isTask: e.type === "task", muted: !!e.muted, mine: e.mine, leaveType: e.leaveType, done: !!e.done },
        };
      }),
    [events, colors, view, isNarrowViewport]
  );

  // Read title + current month straight from the datesSet arg — reliable even on
  // first mount (the ref may not be assigned yet at that point).
  function handleDatesSet(arg: DatesSetArg) {
    setTitle(arg.view.title);
    setCurrentDate((prev) => (prev.getTime() === arg.view.currentStart.getTime() ? prev : arg.view.currentStart));
    onViewDateChange?.(arg.view.currentStart);
    onRangeChange?.({ start: arg.view.currentStart, end: arg.view.currentEnd, viewType: arg.view.type as ViewKey });
    onActiveRangeChange?.({ start: arg.view.activeStart, end: arg.view.activeEnd });
    if (arg.view.type === "dayGridMonth") {
      const days = Math.round((arg.view.activeEnd.getTime() - arg.view.activeStart.getTime()) / 86400000);
      setMonthRowCount(days / 7);
    }
    // Switching views tears down and rebuilds the header row — re-measure so
    // the row height stays right after a week→month round trip.
    requestAnimationFrame(measureHeader);
  }

  // Navigating months makes the grid re-render across several async frames,
  // which bumps the page scroll to the top. Hold the reader's position by
  // re-asserting scrollY for a short window until the layout settles.
  function preserveScroll(fn: () => void) {
    if (typeof window === "undefined") return fn();
    const y = window.scrollY;
    fn();
    let frames = 12;
    const tick = () => {
      if (Math.abs(window.scrollY - y) > 1) window.scrollTo({ top: y });
      if (frames-- > 0) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  function jumpToDate(date: Date) {
    preserveScroll(() => calendarRef.current?.getApi().gotoDate(date));
    setPickerOpen(false);
  }

  // เปลี่ยนมุมมอง + props ที่ขึ้นกับมุมมองในรอบวาดเดียว — เดิมตารางวาดมุมมองใหม่ด้วย props ของมุมมองเก่าก่อนหนึ่งรอบ
  // (กลับมา "เดือน" บนมือถือ = วาดแถบรายการทุกอันแล้วทิ้ง) · ห้ามเรียกจากใน effect (flushSync)
  function changeView(v: ViewKey) {
    preserveScroll(() => {
      // getApi() คืนตัว Calendar จริง ซึ่งมี batchRendering แต่ชนิด CalendarApi ไม่ประกาศไว้
      const api = calendarRef.current?.getApi() as FcCalendar | undefined;
      if (!api) return;
      api.batchRendering(() => {
        flushSync(() => setView(v));
        api.changeView(v);
      });
    });
  }

  useImperativeHandle(ref, () => ({
    jumpToDate: (date, view) => {
      // ผู้เรียกมีทั้ง effect (ลิงก์จากแจ้งเตือน) — เลื่อนออกไปหนึ่ง microtask ให้พ้นก่อน
      queueMicrotask(() => {
        if (view) changeView(view);
        jumpToDate(date);
      });
    },
  }));

  function handleEventClick(arg: EventClickArg) {
    // A to-do chip has its own checkbox (see renderEventContent, which stops
    // propagation on it) — a click that reaches here is the title/body, so
    // it opens the edit dialog instead of the usual read-only preview card.
    // Someone else's to-do (visible in "all" scope) is read-only — nothing
    // to open.
    if (arg.event.extendedProps.type === "todo") {
      if (arg.event.extendedProps.mine !== false) onEditTodo?.(arg.event.id);
      return;
    }
    const found = events.find((e) => e.id === arg.event.id);
    if (found) onSelectEvent(found, arg.el.getBoundingClientRect());
  }

  function handleDateClick(arg: DateClickArg) {
    onDateClick?.(arg.dateStr.slice(0, 10));
  }

  // ดัชนีรายวัน + ฟังก์ชันตัวเดิมเมื่อข้อมูลไม่เปลี่ยน — FullCalendar วาดทุกช่องใหม่เมื่อได้ฟังก์ชันตัวใหม่
  // ⚠ dayIndex ต้องอยู่ใน deps ของ renderDayCellContent เสมอ ไม่งั้นจุดบนมือถือค้างของเก่า
  const dayIndex = useMemo(() => buildDayIndex(events), [events]);

  /** Month view only — replaces the plain day-number cell with, if a holiday
   *  falls on this date, a marker right BEFORE the number (asked for
   *  explicitly: "ให้แสดงไว้หน้าวันที่" — in front of the date, not after) —
   *  a small dot on a narrow/mobile column (no room for text there without
   *  overflowing into neighboring cells — that was the previous bug), the
   *  short title in italic once there's actually space for it. Both kept
   *  deliberately faint/neutral rather than the holiday category color —
   *  "ไม่ต้องเด่น ให้ดูรู้พอ" (subtle, just enough to notice), not competing
   *  with the date number or real events. Keeps the `fc-daygrid-day-number`
   *  class on the number itself so every existing today/weekend/other-month
   *  CSS rule (theme.css) still applies unchanged. */
  const renderDayCellContent = useCallback((arg: DayCellContentArg) => {
    const ymd = localYmd(arg.date);
    const holiday = dayIndex.holidayOn(ymd);
    // Several titles carry a parenthetical official long-form after the
    // everyday name (e.g. "วันแม่แห่งชาติ (วันเฉลิมพระชนมพรรษา...)") — that
    // full string never fits legibly next to a date number no matter how far
    // it's shrunk, so show just the short name here and keep the full title
    // as a native hover tooltip for anyone who wants it.
    // CSS truncate alone left a long name (e.g. "วันอาสาฬหบูชา") spilling
    // past its own day cell into the next one on an ordinary desktop week —
    // seven month columns just don't leave enough width for it to ever
    // shrink to. Hard-capping the character count here guarantees it never
    // happens regardless of how narrow a given layout's columns turn out,
    // on top of (not instead of) the CSS truncate below.
    const rawShortTitle = holiday?.title.split(" (")[0];
    const shortTitle =
      rawShortTitle && rawShortTitle.length > 8 ? `${rawShortTitle.slice(0, 8)}…` : rawShortTitle;

    const numberRow = (
      // Right-aligned always, on every day — a holiday used to sit
      // left-anchored while every other day centered (so the number visibly
      // jumped sideways cell to cell depending on whether that day happened
      // to be a holiday). Anchoring to the end edge instead — the common
      // calendar-app convention (Google/Apple both put the date number top-
      // right of its cell) — gives every day the same fixed position
      // regardless of what else is in the row: a holiday's flex-1 italic
      // title already fills the leftover space and pushes the number to the
      // end on its own, and a plain day with nothing else in the row is
      // pushed there by justify-end, so both land in the exact same spot.
      <div className="flex items-baseline justify-end gap-1 min-w-0 w-full overflow-hidden">
        {holiday &&
          (isNarrowViewport ? (
            <span
              title={holiday.title}
              className="h-[5px] w-[5px] rounded-full shrink-0 bg-[var(--ink-soft)]"
            />
          ) : (
            // Flex items default to min-width:auto (their content's own
            // width), which blocks truncate from ever kicking in — min-w-0 +
            // flex-1 forces it to actually shrink to the ellipsis instead of
            // spilling out of the cell.
            <span
              title={holiday.title}
              className="italic text-[10px] font-normal truncate min-w-0 flex-1 text-[var(--ink-soft)]"
            >
              {shortTitle}
            </span>
          ))}
        {/* ป้าย "วันนี้" — คอมเท่านั้น (มือถือช่องแคบ ใช้กรอบ + วงกลมใน theme.css พอ) · วันหยุดมีชื่อวันหยุดอยู่แล้วไม่ใส่ซ้อน */}
        {arg.isToday && view === "dayGridMonth" && !holiday && !isNarrowViewport && (
          <span className="ebw-today-label shrink-0 self-center">{tx.raw("k169")}</span>
        )}
        <a className="fc-daygrid-day-number shrink-0">{arg.dayNumberText}</a>
      </div>
    );

    // Narrow month view only — every one of the day's items (dropped from
    // fcEvents for this exact case, see its own comment) as one flex-wrap
    // row of small dots directly under the number, capped with an inline
    // "+N" once there's more than fit. Matches the maintenance module's PM
    // calendar mobile layout (apps/web/modules/maintenance/components/
    // pm-calendar.tsx) instead of FullCalendar's own one-event-per-row
    // stack, which is what actually made a multi-day item's dot land off
    // the day's own column in the first place (list-item mode didn't fully
    // fix that) — a manually laid-out row sidesteps the whole class of
    // "which day column does this segment belong to" bug entirely.
    if (isNarrowViewport && view === "dayGridMonth") {
      // Just dots, always — text rows (tried per an earlier reference photo)
      // read as messy/hard-to-read clutter at real phone width once actually
      // deployed ("ให้แสดงแค่จุดๆพอ" — just dots is enough). No count
      // threshold anymore, dots for every day that has anything.
      const DOT_CAP = dotCap;
      const items = dayIndex.itemsOn(ymd);
      // One fewer dot than the cap whenever the "+N" badge has to show —
      // 6 dots plus the badge crammed the row right up against the cell's
      // own border on real phones ("มันล้นอะ"), even with overflow:hidden
      // clipping the true overflow: nothing spilled into the next day, but
      // the badge sat flush on the edge, reading as pushed/overlapping.
      // Dropping to 5 dots when a badge is needed frees up exactly the
      // width the badge needs, so the whole row sits with room to spare
      // instead of touching the border.
      const hasOverflow = items.length > DOT_CAP;
      const visibleDots = hasOverflow ? DOT_CAP - 1 : DOT_CAP;
      return (
        <div className="flex flex-col items-center w-full">
          {numberRow}
          {items.length > 0 && (
            // Today's number is plain-text-styled now, same box model as
            // every other day (see that CSS rule's own history) — no more
            // per-day margin compensation needed here at all. Centered, not
            // pinned to the same right edge as the date number above — tried
            // that, but a single dot alone in the corner read as "leaning"
            // off to the side rather than sitting under its date ("เหมือน
            // เอียงๆไปขวา"). Centered grows outward symmetrically from the
            // middle instead as more dots are added, which reads balanced
            // whether there's one dot or four.
            <div className="flex max-w-full flex-nowrap items-center justify-center gap-px overflow-hidden px-0.5 pb-0.5">
              {items.slice(0, visibleDots).map((e) => (
                <span
                  key={e.id}
                  title={e.title}
                  className={cn("h-1.5 w-1.5 rounded-full shrink-0", e.done && "opacity-50")}
                  style={{ backgroundColor: e.colorHint ?? colors[e.type] }}
                />
              ))}
              {hasOverflow && (
                // Right after the dots, same row, instead of pinned to the
                // cell's corner — asked to sit right where the dots end
                // ("เอามาไว้ตรงที่วงได้ไหม") rather than jump to the
                // bottom-right. Small enough (text-[7px]) that it still
                // fits the row without wrapping or getting clipped by the
                // square cell's overflow:hidden.
                <span className="shrink-0 rounded-full px-[3px] text-[7px] font-extrabold leading-[1.35] text-white bg-[var(--ink)]">
                  +{items.length - visibleDots}
                </span>
              )}
            </div>
          )}
        </div>
      );
    }

    return numberRow;
  }, [dayIndex, isNarrowViewport, view, dotCap, colors]);

  /** Tags today's cell so the product tour has a stable, always-findable spot to spotlight before demoing a drag-select — everything else about a day cell's identity shifts with the calendar page/view. */
  function handleDayCellDidMount(arg: DayCellMountArg) {
    if (localDateStr(arg.date) === todayIso()) arg.el.setAttribute("data-tour", "calendar-today-cell");
  }

  function handleSelectRange(arg: DateSelectArg) {
    const start = arg.startStr.slice(0, 10);
    const end = arg.endStr.slice(0, 10); // exclusive
    const days = Math.round((new Date(end).getTime() - new Date(start).getTime()) / 86400000);
    // Only treat multi-day drags as a range summary; single day = create (dateClick).
    if (days > 1) onSelectRange?.({ start, end });
    arg.view.calendar.unselect();
  }

  function handleEventDrop(arg: EventDropArg) {
    // editable:false already stops most of these before they start, but a
    // false return here (e.g. a permission edge case) snaps the card back to
    // where it was instead of leaving a visual position the data doesn't
    // actually have — the drag looked like it had "stuck" until refresh.
    const ok = onEventDrop?.({
      id: arg.event.id,
      type: arg.event.extendedProps.type as CalendarEventType,
      start: arg.event.startStr,
      end: arg.event.endStr || arg.event.startStr,
      allDay: arg.event.allDay,
    });
    if (ok === false) arg.revert();
  }

  const renderEventContent = useCallback((arg: EventContentArg) => {
    const type = arg.event.extendedProps.type as CalendarEventType;
    const color = (arg.event.extendedProps.color as string) ?? colors[type];
    const leaveType = arg.event.extendedProps.leaveType as string | undefined;
    const mine = arg.event.extendedProps.mine as boolean | undefined;

    // Narrow month view never reaches this function at all — every one of
    // its events is dropped from fcEvents (see that filter's own comment)
    // in favor of renderDayCellContent drawing the whole day's dots itself
    // in one flex-wrap row, PM-calendar-style. This function only ever
    // renders the wide pill (or narrow week/day, which still gets it too —
    // those views run tall, not narrow, so there's real room for it there).
    if (type === "todo") {
      const done = !!arg.event.extendedProps.done;
      // Someone else's to-do (only reachable in "all" scope) is read-only —
      // no checkbox interaction, no pointer cursor, no click-to-edit.
      const mine = arg.event.extendedProps.mine !== false;
      return (
        <div className={cn("flex items-center gap-1.5 px-2 py-[3px] overflow-hidden leading-tight", mine && "cursor-pointer", done && "opacity-60")}>
          <span
            role="checkbox"
            aria-checked={done}
            aria-label={done ? tx.raw("k216") : tx.raw("k217")}
            // Filled round dot, same size AND same plain-fill styling as
            // every other type's leading dot (h-1.5 w-1.5, no border) — at
            // 6px a same-color border added around the fill just blurred the
            // edge into a soft halo, reading as a bigger/fuzzier dot next to
            // the other types' crisp ones even though the box itself was the
            // same size. Still fully clickable to toggle done.
            className={cn("flex h-1.5 w-1.5 shrink-0 items-center justify-center rounded-full", mine && "cursor-pointer")}
            style={{ backgroundColor: color }}
            onClick={(e) => {
              // Stops the click from also reaching FullCalendar's own
              // eventClick handler (which would otherwise open the edit
              // dialog right on top of the toggle) — see handleEventClick.
              if (!mine) return;
              e.stopPropagation();
              handlers.current?.onToggleTodo?.(arg.event.id);
            }}
          >
            {done && <Check className="h-1 w-1 text-white" strokeWidth={4} />}
          </span>
          <span className={cn("truncate text-[11px] font-medium", done && "line-through")} style={{ color }}>
            {arg.event.title}
          </span>
        </div>
      );
    }
    // Holidays sit right under the date number as plain italic text — no
    // chip background/icon/dot — reading as a label on the date itself
    // (Google-Calendar style) rather than one more colored event pill
    // competing with tasks/meetings/leave.
    if (type === "holiday") {
      return (
        <div className="px-2 py-[1px] overflow-hidden leading-tight">
          <span className="truncate text-[11px] italic font-medium" style={{ color }}>
            {arg.event.title}
          </span>
        </div>
      );
    }
    // Leaves show a descriptive icon; everything else keeps a plain, always-
    // solid color dot — the previous filled-vs-hollow-ring "mine vs theirs"
    // distinction read as a half-empty/broken circle rather than a
    // deliberate signal (same "วงกลมไม่เต็ม อยากได้แบบเต็มๆ" feedback as the
    // narrow-view dot above). Past events fade via the .ebw-event-muted CSS
    // opacity rule (same color, just paler) instead.
    // leaveType is the real HR leave-type name (e.g. "ลาป่วย"), not the old
    // leave-type-store's own id ("sick") — leaveIconById is keyed by that
    // store's id and so never actually matched an HR-sourced leave's name;
    // leaveTypePresetFor keys by the same real names calendar-view.tsx's
    // filter chips use, so the two now show the same icon.
    const Icon =
      type === "dayoff"
          ? CalendarOff
          : type === "leave" && leaveType
            ? leaveIconOf(leaveTypePresetFor(leaveType)?.icon ?? leaveIconById[leaveType])
            : null;
    // A leave/dayoff/OT title is composed as "ชื่อคน - ประเภท" (calendar-
    // view.tsx) — at the laptop tier a month-view column is narrow enough
    // that the " - ประเภท" half is exactly what pushes the whole thing into
    // an unreadable "Kanitha-P'ใ…" ellipsis, when the icon/color already say
    // the category and the day-summary popup (a click away) already has the
    // full text. Dropping just that half — not the whole title — keeps the
    // one thing a glance actually needs (whose day this chip belongs to)
    // legible instead of cut off mid-name. Month view only (week/day run
    // tall, not narrow, so there's real room there); the full title still
    // shows on hover via the native `title` tooltip.
    const displayTitle =
      isLaptopViewport && view === "dayGridMonth" && arg.event.title.includes(" - ")
        ? arg.event.title.split(" - ")[0]!
        : arg.event.title;
    return (
      <div className="flex items-center gap-1.5 px-2 py-[3px] overflow-hidden leading-tight" title={displayTitle !== arg.event.title ? arg.event.title : undefined}>
        {Icon ? (
          <Icon className="h-3 w-3 shrink-0" style={{ color }} />
        ) : (
          <span className="h-1.5 w-1.5 rounded-full shrink-0" style={{ backgroundColor: color }} />
        )}
        {!arg.event.allDay && (
          <span className="text-[10px] font-semibold tabular-nums opacity-75 shrink-0" style={{ color }}>{arg.timeText.replace(":", ".")}</span>
        )}
        <span className="truncate text-[11px] font-medium" style={{ color }}>{displayTitle}</span>
      </div>
    );
  }, [colors, leaveIconById, isLaptopViewport, view, tx]);

  // ── Month grid sizing ────────────────────────────────────────────────
  // One number drives the whole month view, recomputed only from the window
  // size (never from what's *in* the cells), so the grid is the same size on
  // a quiet month and a busy one, and shrinks/grows as one piece when the
  // window is resized.
  const monthGridHeight = isDesktop ? (gridHeight ?? calendarHeight) : calendarHeight;
  // …split evenly across however many week-rows this month actually has, after
  // the weekday header takes its cut. The 64px floor is a safety net for a
  // freak-small window; below that the rows would be unreadable anyway.
  // The -1 per row (and -2 overall) is slack for the table's own row borders,
  // which aren't part of any measurement above: without it the rows add up to
  // a couple of pixels *more* than the box, and "a couple of pixels more" is
  // all it takes for the scroller to come back.
  const monthRowHeight = Math.max(64, Math.floor((monthGridHeight - headerHeight - 2) / monthRowCount) - 1);
  // The fixed-row treatment is a month-view thing. Week/day/list keep their own
  // native sizing — the CSS var used to be set for those too, which pinned the
  // week view's all-day strip to a full month-row's height.
  const usesFixedRows = view === "dayGridMonth" && !isNarrowViewport;
  // Two chips then "+N รายการ", always — asked for explicitly, and it's the
  // right call: a cap that silently drops to one on a shorter window means the
  // same day reads differently depending on the window size, which is the
  // inconsistency all of this is trying to get rid of.
  //
  // At default sizing two chips + the link need ~100px under the date number,
  // and a 6-row month on a laptop gives a row about 90. Rather than cut to one
  // chip, the row gets a dense treatment below that threshold: tighter chip
  // padding/margins, a slightly smaller date number and "+N" link. Two chips
  // still fit, they're just a touch more compact — the same trade every
  // calendar app makes on a short window.
  // Was < 104 — that budget matched the chips' own nominal box model but not
  // quite what actually renders (line-height/font-metric rounding across
  // browsers), so a row landing just above 104 could still clip or crowd the
  // "+N รายการ" link against the row below instead of clearing it
  // ("มันทับกันแปลกๆ...ไม่ทับหรือไม่ย่อไม่หด"). Widening the band a row or two
  // earlier costs nothing extra visually (dense only trims spacing, not text
  // size) but guarantees the two chips + link always have real room to
  // spare rather than landing exactly on the edge.
  //
  // ⚠ ตอนนี้ใช้ dense เสมอบนเดือนแบบจอใหญ่ — ให้ช่องวันโชว์ได้หลายรายการเหมือนปฏิทินทีม
  // (/hr) แทนการล็อก 2 อันแล้วที่เหลือเป็นช่องว่าง ("อยากให้มีพื้นที่ดูเยอะๆ เหมือนของ HR")
  const monthRowsAreDense = usesFixedRows;
  // จำนวน chip ต่อวัน = เท่าที่ความสูงแถวรับได้ (คิดจากขนาด dense ใน theme.css):
  // เลขวัน ~24px · "+N รายการ" ~20px · ช่องหายใจท้ายช่อง ~6px · chip ละ ~24px
  // (เดิมคิด chip ละ 19px แต่ที่วาดจริงสูง ~23.5px ⇒ ได้เกินไป 1 อัน แล้วป้าย "+N รายการ" โดนตัดครึ่ง
  // "เพิ่มเติมมันโดนกินไปครึ่งนึง" — ปัดขึ้นเผื่อฟอนต์แต่ละเบราว์เซอร์)
  // คิดจากความสูงแถวอย่างเดียว (ไม่ใช่จากของในช่อง) ⇒ ทุกวันในเดือนได้จำนวนเท่ากัน ไม่หดไม่ขยาย
  const monthChipCap = Math.max(1, Math.floor((monthRowHeight - 24 - 20 - 6) / 24));

  // FullCalendar measures each day-row's own height once (on mount, and
  // whenever the earlier resize/ResizeObserver effect calls updateSize()) and
  // caches it to absolutely-position the "+N รายการ" link and each event
  // harness — but --ebw-row-height and .ebw-dense are plain CSS applied to a
  // *wrapper* div outside FullCalendar's own props, so swapping months (a
  // 5-row month vs. a 6-row one, which changes monthRowHeight/denseness with
  // no window or wrapper resize at all) never told FullCalendar to
  // re-measure. Its cached, now-stale row height kept placing the more-link
  // at the *previous* month's row height, which is what actually read as
  // "ทับกันแปลกๆ" — a link floating away from its own chips or crowding the
  // week below — independent of how much padding/threshold tuning happened
  // above. Re-fit any time the row metrics we hand it actually change.
  useEffect(() => {
    const raf = requestAnimationFrame(() => calendarRef.current?.getApi().updateSize());
    return () => cancelAnimationFrame(raf);
  }, [monthRowHeight, monthRowsAreDense, usesFixedRows]);

  // FullCalendar วาดใหม่ทั้งตารางเมื่อได้ฟังก์ชันตัวใหม่ และหน้าแม่วาดซ้ำหลังเลื่อนเดือน (การ์ดด้านล่าง) —
  // จึงให้ props ทุกตัวคงที่ แล้วสร้าง element ใหม่เฉพาะเมื่อค่าที่ตารางใช้จริงเปลี่ยน
  // ตัวจัดการเหตุการณ์อ่านของล่าสุดผ่าน ref
  const latestHandlers = {
    eventClick: handleEventClick,
    dateClick: handleDateClick,
    eventDrop: handleEventDrop,
    select: handleSelectRange,
    datesSet: handleDatesSet,
    onDateClick,
    onToggleTodo,
  };
  const handlers = useRef(latestHandlers);
  useLayoutEffect(() => {
    handlers.current = latestHandlers;
  });
  const [fcHandlers] = useState(() => ({
    eventClick: (a: EventClickArg) => handlers.current.eventClick(a),
    dateClick: (a: DateClickArg) => handlers.current.dateClick(a),
    eventDrop: (a: EventDropArg) => handlers.current.eventDrop(a),
    select: (a: DateSelectArg) => handlers.current.select(a),
    datesSet: (a: DatesSetArg) => handlers.current.datesSet(a),
    dayCellDidMount: handleDayCellDidMount,
    moreLinkClick: (a: { date: Date }) => handlers.current.onDateClick?.(localYmd(a.date)),
  }));

  const calendarElement = useMemo(
    () => (
    <FullCalendar
      ref={calendarRef}
      plugins={FC_PLUGINS}
      initialView="dayGridMonth"
      headerToolbar={false}
      locale={tx.en ? enGbLocale : thGregorianLocale}
      // Fixed height (computed above from the actual viewport) on wide
      // screens so busy vs empty months stay the same size and the page
      // can't bounce the scroll on navigation. Narrow month view: "auto"
      // without expandRows — compact rows sized to their real content,
      // short enough on a normal month to need no scroll anyway, without
      // artificially inflating light rows to fill the screen. Desktop
      // (≥1024px) uses gridHeight — the wrapper's own measured pixel
      // height — instead of calendarHeight.
      height={isNarrowViewport && view === "dayGridMonth" ? "auto" : monthGridHeight}
      expandRows={!(isNarrowViewport && view === "dayGridMonth")}
      // Show exactly 5 or 6 rows depending on the actual month, not
      // always padded to 6 — combined with expandRows + the fixed total
      // height above, a 5-row month gets taller rows and a 6-row month
      // gets narrower ones, instead of every month eating a wasted 6th row.
      fixedWeekCount={false}
      events={fcEvents}
      // งานก่อน วันหยุด/ลาไว้ท้าย — ช่องที่ล้นจนเหลือ "+N รายการ" จะได้ซ่อนวันหยุด ไม่ใช่งาน
      eventOrder="offRank,start,-duration,allDay,title"
      eventClick={fcHandlers.eventClick}
      dateClick={fcHandlers.dateClick}
      eventDrop={fcHandlers.eventDrop}
      selectable
      select={fcHandlers.select}
      dayCellDidMount={fcHandlers.dayCellDidMount}
      dayCellContent={renderDayCellContent}
      editable
      eventDurationEditable={false}
      // "auto" (the default) renders a multi-day event as one continuous
      // bar spanning across day columns — fine for the wide pill view,
      // but a dot has no meaningful "spanning" shape: centered inside
      // that wide bar, it lands at the visual midpoint between the start
      // and end day instead of sitting in either day's column, reading
      // as randomly crooked/off-grid. "list-item" gives every day its
      // own independent segment instead (no cross-column bar), which is
      // what a plain per-day dot needs — narrow month view only, since
      // the wide pill view's spanning bar is the whole point there.
      // "auto" defaults to "list-item" (dot only, no pale pill) for any
      // event with a specific time and "block" (pale pill) for all-day
      // ones — so on desktop a timed meeting/task lost its pill while an
      // all-day to-do kept it, the exact inconsistency this screens for.
      // Force "block" everywhere on desktop month so every type gets the
      // same pale-chip treatment.
      eventDisplay={view === "dayGridMonth" ? (isNarrowViewport ? "list-item" : "block") : "auto"}
      eventContent={renderEventContent}
      // Month view: a fixed cap per day, then "+N รายการ" — the cap
      // doesn't change with *row height* (a short row goes dense instead,
      // see monthRowsAreDense), so a day reads the same way regardless of
      // row height, rather than `true`'s auto-fit (which let a taller
      // 5-week month's rows show 3-4 events on one day and 2 on another).
      // Tried removing this cap entirely to show every event inline — one
      // test day with a dozen+ entries ballooned that row far past the
      // others, so it's back. Week/day/list keep auto-fit — those don't
      // stack multiple events per cell the same way, so a fixed cap
      // doesn't apply there.
      //
      // It DOES change with column *width* (isLaptopViewport, ~1024-
      // 1536px): the pale-pill "block" display desktop/laptop both use
      // takes real horizontal room per chip, and CalendarRail's fixed
      // 256px sidebar leaves a laptop window's 7 columns meaningfully
      // narrower than a full-width monitor's — same cap of 2 there
      // squeezed every name down to a couple characters before "…"
      // ("Kanitha-Aui..." — ข้อมูลมันหาย). One fewer chip shown gives the
      // rest more of the column's width; the dropped one still reaches
      // the same "+N" popup as always.
      // จอใหญ่: ตามความสูงแถว (monthChipCap) — เดิมล็อก 2 (laptop 1) ทั้งที่ช่องยังว่างอีกครึ่ง
      // chip แบบ block กว้างเต็มช่องเสมอ จำนวนไม่ได้ทำให้ชื่อสั้นลง
      dayMaxEvents={view === "dayGridMonth" ? (isNarrowViewport ? 3 : monthChipCap) : true}
      eventTimeFormat={EVENT_TIME_FORMAT}
      // "+N more" opens the same day popup as clicking the date itself
      // instead of FullCalendar's own bare popover — one consistent
      // summary UI per day, not two different-looking ones.
      moreLinkClick={fcHandlers.moreLinkClick}
      // "+N รายการ" everywhere now — matches the maintenance module's PM
      // calendar reference exactly (asked for explicitly, pointing at
      // /maintenance/pm's own "+15 รายการ" overflow badge) instead of
      // spelling it out as "อีก N รายการ" on wide screens.
      moreLinkText={(n) => tx("k220", { p0: String(n) })}
      firstDay={0}
      initialDate={todayIso()}
      datesSet={fcHandlers.datesSet}
    />
    ),
    [fcEvents, view, isNarrowViewport, monthGridHeight, monthChipCap, renderDayCellContent, renderEventContent, tx, fcHandlers]
  );

  return (
    <div
      ref={cardRef}
      className="rounded-xl border border-[var(--line)] bg-white p-3 sm:p-4 lg:flex lg:flex-col"
      style={isDesktop ? { height: cardHeight } : undefined}
    >
      <div ref={toolbarRef} className="flex flex-wrap items-center gap-3 pb-3 mb-3 lg:pb-2 lg:mb-2 lg:shrink-0 border-b border-[var(--line)]">
        <div className="flex items-center gap-1">
          <Button
            variant="outline"
            size="icon-sm"
            onClick={() => afterPaint(() => preserveScroll(() => calendarRef.current?.getApi().prev()))}
            aria-label={tx.raw("k218")}
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Button
            variant="outline"
            size="icon-sm"
            onClick={() => afterPaint(() => preserveScroll(() => calendarRef.current?.getApi().next()))}
            aria-label={tx.raw("k219")}
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
          <Button variant="outline" size="sm" onClick={() => afterPaint(() => preserveScroll(() => calendarRef.current?.getApi().today()))}>{tx.raw("k169")}</Button>
        </div>

        {/* Month title + a calendar icon after it to jump to any month/year */}
        <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
          <PopoverTrigger
            render={
              <button className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-base font-semibold hover:bg-[var(--bg-soft)] transition-colors">
                <span>{title}</span>
                <CalendarDays className="h-4 w-4 text-[var(--ink-soft)]" />
                <ChevronDown className="h-3.5 w-3.5 text-[var(--ink-soft)]" />
              </button>
            }
          />
          <PopoverContent align="start" className="w-auto p-0">
            <Calendar
              mode="single"
              locale={tx.en ? enDateFns : thDateFns}
              weekStartsOn={0}
              captionLayout="dropdown"
              startMonth={PICKER_START}
              endMonth={PICKER_END}
              defaultMonth={currentDate}
              selected={currentDate}
              onSelect={(d) => {
                if (!d) return;
                setPickerOpen(false);
                afterPaint(() => jumpToDate(d));
              }}
            />
          </PopoverContent>
        </Popover>

        <ViewSwitcher view={view} onChange={(v, done) => afterPaint(() => { changeView(v); done(); })} />
      </div>

      {/* lg:overflow-hidden — a hard backstop: if a genuinely tiny window
          ever left too little room for dayMaxEvents' worth of chips to fit
          a row's fair share, this clips rather than letting the grid grow
          past gridHeight, so "stays exactly the same size" holds even in
          that edge case. Tried letting month view grow unbounded and show
          every event with no cap — one day with a dozen+ test entries made
          that row balloon far past the others, so back to capped + equal
          rows + "+N รายการ". */}
      <div className="lg:flex lg:flex-1 lg:min-h-0">
      {rail && (
        // สูงเท่าตาราง (gridHeight) — ยาวกว่านั้นเลื่อนในตัวเอง ไม่ดันการ์ดให้สูงขึ้น
        <aside
          className="hidden lg:block lg:w-52 xl:w-56 2xl:w-60 shrink-0 overflow-y-auto border-r border-[var(--line)] pr-3 mr-3"
          style={isDesktop && gridHeight ? { height: gridHeight } : undefined}
        >
          {rail}
        </aside>
      )}
      <div
        className={cn("ebw-calendar lg:flex-1 lg:min-w-0 lg:min-h-0 lg:overflow-hidden", monthRowsAreDense && "ebw-dense")}
        ref={wrapperRef}
        style={usesFixedRows ? ({ "--ebw-row-height": `${monthRowHeight}px` } as CSSProperties) : undefined}
      >
        {calendarElement}
      </div>
      </div>

      {/* Keyboard-shortcut hints are dead weight on a touch device with no
          keyboard — wrapped across several lines on a narrow phone, this was
          most of what read as "wasted space" below the grid itself (asked
          for explicitly: "เอาแค่ที่กรอบให้พอ...มันเปลืองมาก"). Desktop keeps
          the full line unchanged. */}
      <p ref={hintRef} className="hidden sm:flex items-center gap-1.5 text-xs text-[var(--ink-soft)] mt-3 pt-3 lg:mt-2 lg:pt-2 lg:shrink-0 border-t border-[var(--line)]">
        <MousePointerClick className="h-3.5 w-3.5" />
        {tx.label(addHint)}{tx.raw("k221")}<kbd className="rounded border border-[var(--line)] bg-[var(--bg-soft)] px-1">C</kbd>{tx.raw("k222")}{" "}
        <kbd className="rounded border border-[var(--line)] bg-[var(--bg-soft)] px-1">T</kbd>{tx.raw("k223")}{" "}
        <kbd className="rounded border border-[var(--line)] bg-[var(--bg-soft)] px-1">←→</kbd>{tx.raw("k224")}{" "}
        <kbd className="rounded border border-[var(--line)] bg-[var(--bg-soft)] px-1">1–4</kbd>{tx.raw("k225")}</p>
      <p className="flex sm:hidden items-center gap-1.5 text-[11px] text-[var(--ink-soft)] mt-2 pt-2 border-t border-[var(--line)]">
        <MousePointerClick className="h-3 w-3 shrink-0" />
        {tx.label(addHint)}
      </p>
    </div>
  );
});
