"use client";

import { useReportFeedTx } from "@/lib/area-tx/report-feed";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { TopicSidebar, TopicLogo, ALL_TOPICS_ID, PENDING_ID, MENTIONS_ID } from "@/modules/report_task/components/report-feed/topic-sidebar";
import { ReportComposer } from "@/modules/report_task/components/report-feed/report-composer";
import { RetroSubmitBanner } from "@/modules/report_task/components/report-feed/retro-submit-banner";
import { mergedReportRoomFrequency, topicReportFrequency } from "@/modules/report_task/lib/report-frequency";
import { ReportFeed } from "@/modules/report_task/components/report-feed/report-feed";
import { OpenchatFeed } from "@/modules/report_task/components/report-feed/openchat-feed";
import { ReportAllPostsFeed } from "@/modules/report_task/components/report-feed/report-all-posts-feed";
import { WholeRoom } from "@/modules/report_task/components/shared/feed-window-sync";
import { ReportViewSwitcher } from "@/modules/report_task/components/report-feed/report-view-switcher";
import { ReportComplianceBar } from "@/modules/report_task/components/report-feed/report-header";
import { ReportTopicPanels, collectFiles, collectLinks, filesCutoffMs, fileFilterForLegacyTab } from "@/modules/report_task/components/report-feed/report-topic-panels";
import { PostFilterBar, PostFilterButton, ActiveFilterChips, filterPosts, emptyPostFilters, postFiltersActiveCount, type PostFilters } from "@/modules/report_task/components/report-feed/post-filter-bar";
import { useSetAppBarLeading } from "@/modules/report_task/components/shared/app-bar-leading";
import { BossBriefCard, NotesTab, RoomSettingsSheet, TaskDetailSheet, usePreloadLazyParts } from "@/modules/report_task/components/report-feed/lazy-parts";
import { Button, buttonVariants } from "@/modules/report_task/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/modules/report_task/components/ui/popover";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/modules/report_task/components/ui/dialog";
import { Sheet, SheetContent, SheetFooter, SheetHeader, SheetTitle } from "@/modules/report_task/components/ui/sheet";
import { useReportFeedStore, isOpenchatTopic, type ReportPost, type ReportTopic } from "@/modules/report_task/store/report-feed-store";
import { useReportTagStore } from "@/modules/report_task/store/report-tag-store";
import { useIdentityStore } from "@/modules/report_task/store/identity-store";
import { useEmployeeStore } from "@/modules/report_task/store/employee-store";
import { useDepartmentStore } from "@/modules/report_task/store/department-store";
import { users } from "@/modules/report_task/lib/directory";
import { cn } from "@/modules/report_task/lib/utils";
import { canEditReportTopic, canManageReportTopics, canSeeReportTopic } from "@/modules/report_task/lib/permissions";
import { useSettingsAccessStore } from "@/modules/report_task/store/settings-access-store";
import { topicModeOf } from "@/modules/report_task/lib/report-topic-membership";
import { RoomAccessPanel } from "@/modules/report_task/components/report-feed/room-access-panel";
import { currentCutoff, cutoffsOnDay } from "@/modules/report_task/lib/report-cutoff";
import { roundsForUserOnDay, attributePostToRound, effectiveRoundsOf, attributionRounds } from "@/modules/report_task/lib/submission-rounds";
import { localDateStr } from "@/modules/report_task/lib/now";
import { pendingToday, todayStatusEntries, type TodayStatusEntry } from "@/modules/report_task/lib/report-feed-compliance";
import { useReportComplianceExemptions } from "@/modules/report_task/hooks/use-report-compliance-exemptions";
import { postMentionsUser } from "@/modules/report_task/lib/report-feed-mentions";
import { safeLocalStorage } from "@/modules/report_task/lib/safe-storage";
import { lateToastDismissKey, isLateToastDismissed, dismissLateToast } from "@/modules/report_task/lib/late-toast-dismiss";
import { toast } from "sonner";
import { ArrowLeft, AtSign, BarChart3, Check, CheckCircle2, ChevronDown, ChevronRight, Clock, FolderHeart, FolderOpen, Hash, Lock, MessageSquareText, NotebookPen, Pin, Search, Settings, TriangleAlert, Users, X } from "lucide-react";
import { Avatar, AvatarFallback } from "@/modules/report_task/components/ui/avatar";
import { overlayHistoryState, pushUrlAfterOverlays } from "@/lib/back-to-close";
import { useFeedUiTx } from "@/lib/area-tx/feed-ui";
import { labelIn } from "@/lib/area-tx/labels";

// Beyond this many pinned posts, the rest move into the "+N เพิ่มเติม"
// popover instead of forcing the bar to scroll horizontally.
const PIN_CHIP_LIMIT = 3;

/** Per-viewer, desktop-only "did they collapse the topic sidebar" flag —
 * localStorage, not a server-synced store field (see topicSidebarCollapsed's
 * own comment in ReportFeedPageInner). */
const TOPIC_SIDEBAR_COLLAPSED_KEY = "report_task.topicSidebarCollapsed";
/** ห้องที่เปิดล่าสุด — กดเมนู "รายงาน" (ลิงก์ไม่มี ?topic=) แล้วกลับมาห้องเดิม ไม่เด้งไปห้องแรกของรายการ */
const LAST_TOPIC_KEY = "report_task.lastTopicId";

function scrollToPost(postId: string) {
  document.getElementById(`report-post-${postId}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
}

function pinnedChip(p: ReportPost, onUnpin: (id: string) => void, en: boolean) {
  return (
    <span
      key={p.id}
      className="group/pin shrink-0 flex items-center gap-1 text-xs font-medium text-[var(--brand-green-dark)] bg-[var(--accent)] rounded-full pl-2 pr-1 py-0.5"
    >
      <button onClick={() => scrollToPost(p.id)} className="max-w-[200px] truncate hover:underline">
        {p.title}
      </button>
      <button
        onClick={() => onUnpin(p.id)}
        aria-label={`${labelIn("เลิกปักหมุด", en)} ${p.title}`}
        title={labelIn("เลิกปักหมุด", en)}
        className="shrink-0 h-3.5 w-3.5 rounded-full flex items-center justify-center text-[var(--brand-green-dark)]/60 hover:text-[var(--brand-green-dark)] hover:bg-white/60"
      >
        <X className="h-2.5 w-2.5" />
      </button>
    </span>
  );
}

/**
 * Three tabs, not five. "ไฟล์" used to mean recent photos and "รูปภาพ" used
 * to mean albums, which is backwards from what either word suggests, and
 * "ลิงก์" was a third pile of the same kind of thing — everything a room
 * accumulates now lives under one "ไฟล์" tab with an explicit filter row
 * (see FileFilter in report-topic-panels.tsx) that says what each pile is.
 */
type TopicTab = "posts" | "files" | "stats" | "notes" | "albums";
const topicTabs: { id: TopicTab; label: string; icon: typeof MessageSquareText }[] = [
  // ลำดับเดียวกับข้อมูลห้องแชท (โน้ต · อัลบั้ม · ไฟล์) — โน้ตกับอัลบั้มติดกันถัดจากโพสต์ (ผู้ใช้ 10/11/2569
  // "album note ควรอยู่ใกล้กันแบบของ chat ... ให้อยู่ติดกันเลยจะได้สะดวก") · เดิม โพสต์ · ไฟล์ · สรุป · โน้ต · อัลบั้ม
  { id: "posts", label: "โพสต์", icon: MessageSquareText },
  // สมุดโน้ตของห้อง (แบบแท็บ Notes ใน Teams) — notes-tab.tsx
  { id: "notes", label: "โน้ต", icon: NotebookPen },
  // อัลบั้มแยกเป็นแท็บติดกับโน้ต — เดิมเป็นตัวกรองในแท็บไฟล์ ต้องกดสองชั้น (ผู้ใช้ขอ 26/10/2569)
  { id: "albums", label: "อัลบั้ม", icon: FolderHeart },
  { id: "files", label: "ไฟล์", icon: FolderOpen },
  { id: "stats", label: "สรุป", icon: BarChart3 },
];

/**
 * This page renders on the client only — deliberately, and it's worth
 * spelling out why, because it's the opposite of what the rest of the app does.
 *
 * Everything on this page comes from zustand stores that are filled in from
 * `/api/report-task/store/*` after mount (see ServerStoreSync). The server has
 * none of that: it renders the stores' built-in seed data — the "ประกาศทั่วไป"
 * placeholder room, zero posts — which the real data replaces a few hundred
 * milliseconds later. So the server-rendered HTML was never anything a viewer
 * was meant to see; it was a placeholder that had to be thrown away.
 *
 * Two things came out of that. The visible one: the page flashed a room that
 * isn't the room you asked for before settling. The subtle one: React hydrates
 * by re-rendering the same tree in the browser and comparing, and any text on
 * this page that resolves differently there — anything read off the clock,
 * anything derived from an id restored out of localStorage — makes the two
 * copies disagree. React then reports a hydration mismatch (minified error
 * #418), throws the server's HTML away and re-renders the whole tree. That
 * fired on nearly every load of this page in production, and left an error in
 * the console that looked alarming while the page itself worked fine.
 *
 * Gating on `mounted` makes the server and the first browser render produce
 * the exact same thing — the skeleton below — so there is nothing to disagree
 * about, and the real UI renders once, in the browser, with the real data
 * already on its way. It removes the whole class of problem rather than the
 * one instance of it, which is the right trade here precisely because the
 * server render had no value to lose: no SEO (the page is behind a login), no
 * meaningful first paint (it showed the wrong room). A page whose server
 * output is real content should never do this.
 *
 * The Suspense boundary stays: useSearchParams() (the "copy link"
 * ?topic=&post= deep link) requires one around anything that calls it, or
 * `next build` fails to prerender this route at all.
 */
export default function ReportFeedPage() {
  const [mounted, setMounted] = useState(false);
  // รอให้ข้อมูลห้องโหลดจาก server เสร็จก่อน (loaded) ค่อยแสดงหน้าจริง — ไม่งั้น
  // จะแว้บ "ค่าเริ่มต้น" (ห้อง ทั่วไป/ประกาศทั่วไป ที่ seed มากับ store) ให้เห็น
  // แป๊บนึงก่อนข้อมูลจริงมา แล้วค่อยเด้งเปลี่ยน (ดูเหมือนโหลดไม่ครบ)
  const feedLoaded = useReportFeedStore((s) => s.loaded);
  // Fire-once mount flag, not state derived from props/other state — the
  // exact "sync with an external fact (are we in the browser yet)" case this
  // lint rule is meant to allow, not the cascading-render pattern it's
  // guarding against. See the mismatch explanation above.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setMounted(true), []);

  if (!mounted || !feedLoaded) return <ReportFeedSkeleton />;

  return (
    <Suspense fallback={null}>
      <ReportFeedPageInner />
    </Suspense>
  );
}

/** Placeholder with the same bones as the real layout (header, topic rail,
 *  room panel) so the switch to real content doesn't jump the page around. */
function ReportFeedSkeleton() {
  const tx = useReportFeedTx();
  return (
    <div className="flex flex-col h-full">
      <div className="flex flex-col lg:flex-row flex-1 min-h-0">
        {/* Matches the real layout's now-flat panels (no border/rounded/
            white-card) — this skeleton is what actually renders for the
            first moment of every page load, so leaving the old bordered-card
            look here would flash the "gรอบซ้อนกัน" look right back on every
            visit even after the real content underneath was already fixed. */}
        <div className="hidden lg:block w-[280px] shrink-0 animate-pulse border-r border-[var(--line)] bg-[color-mix(in_srgb,var(--bg-soft)_55%,var(--mix-paper,white))]" aria-hidden />
        {/* ข้อความบอกสถานะขึ้นตั้งแต่ HTML ชุดแรก ไม่ต้องรอฟีดครบ (LCP — TOR แถว 156) */}
        <output className="flex flex-1 flex-col items-center justify-center gap-3 bg-white px-6 text-center">
          {/* วงหมุน + น้อง SmartBoss + โครงโพสต์ — ข้อความลอย ๆ บนจอว่างถูกเข้าใจว่าเว็บล่ม (25 ธ.ค.) */}
          <span className="relative grid h-24 w-24 place-items-center" aria-hidden>
            <span className="absolute inset-0 rounded-full border-4 border-[var(--line)] border-t-[#2f8f3a] motion-safe:animate-spin" />
            <img src="/brand/smartboss-ai-anim.webp" alt="" width={72} height={72} className="h-[72px] w-[72px] rounded-full" />
          </span>
          <p className="text-base font-semibold">{tx.raw("k574")}</p>
          <p className="max-w-xs text-sm text-[var(--ink-soft)]">{tx.raw("k575")}</p>
          <span className="mt-3 flex w-full max-w-sm flex-col gap-3 motion-safe:animate-pulse" aria-hidden>
            {[0, 1, 2].map((i) => (
              <span key={i} className="flex items-start gap-3 text-left">
                <span className="h-9 w-9 shrink-0 rounded-full bg-[var(--line)]" />
                <span className="flex flex-1 flex-col gap-2 pt-1">
                  <span className="h-3 w-1/3 rounded-full bg-[var(--line)]" />
                  <span className="h-3 w-full rounded-full bg-[var(--line)]" />
                  <span className="h-3 w-2/3 rounded-full bg-[var(--line)]" />
                </span>
              </span>
            ))}
          </span>
        </output>
      </div>
    </div>
  );
}

function ReportFeedPageInner() {
  const tx = useFeedUiTx();
  const topics = useReportFeedStore((s) => s.topics);
  const posts = useReportFeedStore((s) => s.posts);
  const submitterGroups = useReportFeedStore((s) => s.submitterGroups);
  const reportTags = useReportTagStore((s) => s.tags);
  const togglePin = useReportFeedStore((s) => s.togglePin);
  const markTopicRead = useReportFeedStore((s) => s.markTopicRead);
  const viewingAsUserId = useIdentityStore((s) => s.viewingAsUserId);
  // subscribe ข้อมูลพนักงาน/แผนกด้วย — canSeeReportTopic (ในตัวกรอง visibleTopics)
  // อ่านสองก้อนนี้ผ่าน directory ถ้าไม่ subscribe ไว้ พอมันโหลดมาทีหลัง
  // ตัวกรองจะไม่คำนวณใหม่ → ห้องที่ผูกแผนกหายค้างจนกว่าจะรีเฟรช (race)
  const employees = useEmployeeStore((s) => s.employees);
  const departments = useDepartmentStore((s) => s.departments);
  const settingsGrants = useSettingsAccessStore((s) => s.grants);
  // Whoever can create/delete rooms company-wide (owner, or explicitly
  // delegated the "reportTopics" section — same narrow, owner-level trust
  // circle canManageReportTopics already gates that with) also needs to be
  // able to FIND every room to administer it — a room scoped to "เฉพาะบุคคล"/
  // "เฉพาะผู้จัดการ" that excludes this viewer personally was invisible in
  // their own sidebar even though they could still edit/delete it via the
  // copy-targets list or a direct link, with no way to get there
  // ("ให้มันแสดงให้หน่อย เดี๋ยวผมจะลบเอง — มันรก").
  const canManageTopics = canManageReportTopics(viewingAsUserId, settingsGrants);
  // Rooms can be scoped to a department or to managers only — filter once
  // here and hand the same list to the sidebar, so the two never disagree
  // about which rooms exist for this viewer.
  const visibleTopics = useMemo(() => {
    // Archived (Phase 6) is documented to "drop out of the sidebar tree" —
    // true for everyone except a room manager, who still needs to find an
    // archived room in order to un-archive it (its own "..." menu, reached
    // via room-settings-sheet). Everyone else only ever saw it as a dimmed,
    // still-clickable duplicate with no working way to open it.
    const bySelfVisibility = topics.filter(
      (t) => (canManageTopics || !t.archived) && (canManageTopics || canSeeReportTopic(t.visibility, viewingAsUserId))
    );
    // A pure category (isCategory) never has visibility rules of its own —
    // it's just an organizing header, so it always passes the filter above
    // even when every one of its children got filtered out individually
    // (each scoped to a different department/person). Left in as-is, that
    // reads as a dead header with nothing under it and no way to expand it
    // ("มีตัวหัวข้อไม่มีลูก") — drop a category here once it has no visible
    // children left, same way it'd never have been shown with zero children
    // to begin with. A non-category parent (still directly postable on its
    // own) is untouched even if all its children happen to be hidden.
    //
    // A room manager (canManageTopics) is the exception — a dead, childless
    // category is exactly the kind of thing they need to FIND in order to
    // clean it up (delete it, or give it a child again), so hiding it from
    // them defeats the point of letting them see every room in the first
    // place. Everyone else still never sees a header with nothing under it.
    return bySelfVisibility.filter((t) => canManageTopics || !t.isCategory || bySelfVisibility.some((c) => c.parentId === t.id));
  }, [topics, viewingAsUserId, employees, departments, canManageTopics]);
  const searchParams = useSearchParams();
  // A pasted "copy link" (?topic=&post=) opens straight to the right room +
  // post — read once as the initial state, kept in sync afterward by the
  // effect below for the one case that assumption missed: a notification (or
  // any other in-app Link) pointing at a *different* topic/post/reply while
  // this exact page is already mounted. Next's client-side navigation
  // updates the URL without remounting this component, so without that
  // effect nothing here ever noticed the new target and clicking a
  // notification just sat on whatever room was already open
  // ("กดแจ้งเตือน...ไม่เห็นเด้งไปอยู่หน้าเดิม" — happened to work for whoever
  // wasn't already on this page, since a real navigation *into* it mounts
  // fresh and reads the URL correctly; nothing to do with permissions).
  const [selectedId, setSelectedId] = useState(() => searchParams.get("topic") ?? (safeLocalStorage.getItem(LAST_TOPIC_KEY) as string | null) ?? "");
  // จำห้อง/รายงานล่าสุดที่เปิดอยู่ก่อนสลับไป "มุมมองรวม" (ทั้งหมด/รอส่ง/กล่าวถึง)
  // เพื่อให้มีปุ่ม "ย้อนกลับ" พากลับไปห้องเดิมได้ — state ไม่ใช่ ref เพราะค่านี้
  // ขับผลของการ render โดยตรง (backRoomName ด้านล่าง) การอ่าน ref.current ตอน
  // render ไม่ปลอดภัย (react-hooks/refs) เท่าไหร่ค่าที่ผูกกับ UI ควรเป็น state
  const [lastRoomId, setLastRoomId] = useState("");
  // ผู้ใช้กดเลือกห้องเอง (selectView) — ให้ effect เขียน ?topic= ดันประวัติแทนการแทนที่
  const switchedByUserRef = useRef(false);
  // A dashboard chart (e.g. "อัตราการส่งรายงานแยกตามแผนก") can deep-link
  // straight into a room's "สถิติ" tab with `?tab=stats`, same pattern as
  // `?post=`/`?reply=` — falls back to "posts" for anything else/missing.
  const [activeTab, setActiveTab] = useState<TopicTab>(() => {
    const tab = searchParams.get("tab");
    // "album"/"links" are filters inside "ไฟล์" now, not tabs — an existing
    // deep link naming one still lands on the right view (see
    // initialFileFilter below), it just opens the tab that now contains it.
    if (tab === "album" || tab === "albums") return "albums";
    if (tab === "links") return "files";
    return tab === "files" || tab === "stats" || tab === "notes" ? tab : "posts";
  });
  const [initialFileFilter] = useState(() => fileFilterForLegacyTab(searchParams.get("tab")) ?? undefined);
  const [highlightPostId, setHighlightPostId] = useState<string | null>(() => searchParams.get("post"));
  // A "copy link" on a specific comment (not just the post) adds &reply= —
  // same deep-link idea as Teams' parentMessageId, scoped down to one reply.
  const [highlightReplyId, setHighlightReplyId] = useState<string | null>(() => searchParams.get("reply"));
  // กดโพสต์จากแท็บสรุป (ประวัติสติกเกอร์) — นับครั้งเพื่อให้เลื่อนหาโพสต์ใหม่หลังฟีดโพสต์ขึ้นมาแล้ว แม้เป็นโพสต์เดิมที่ไฮไลต์อยู่
  const [postJumpNonce, setPostJumpNonce] = useState(0);
  // Re-derives the three deep-link params from the URL whenever it actually
  // changes — the fix for the stale-initializer gap noted above. A plain
  // room switch via the sidebar (selectView) is a no-op here: the
  // activeId-writing effect further down keeps `?topic=` equal to whatever's
  // already selected, so this only ever *changes* anything when something
  // outside this component's own state updates (an in-app Link navigating
  // here with new params). The equality checks keep it from fighting that
  // effect or looping.
  useEffect(() => {
    const topic = searchParams.get("topic");
    if (topic && topic !== selectedId) setSelectedId(topic);
    const post = searchParams.get("post");
    if (post !== highlightPostId) setHighlightPostId(post);
    const reply = searchParams.get("reply");
    if (reply !== highlightReplyId) setHighlightReplyId(reply);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);
  const [membersDialogOpen, setMembersDialogOpen] = useState(false);
  // Below `lg`, the topic tree moves into a full-screen Sheet instead of a
  // squeezed inline block with its own internal scroll (3.5.5) — the desktop
  // sidebar (TopicSidebar, still rendered as-is at `lg:`) is unaffected.
  // มือถือ: เข้าหน้ารายงานจากเมนู (ไม่ได้มาจากลิงก์ห้อง/โพสต์) = เปิดรายการห้องเต็มจอก่อนแบบ Discord
  // ให้เลือกห้อง · มาจากลิงก์แจ้งเตือน/คัดลอกลิงก์ = เข้าห้องนั้นตรง ๆ เหมือนเดิม
  const [mobileTopicsOpen, setMobileTopicsOpen] = useState(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia("(max-width: 1023px)").matches &&
      !searchParams.get("topic") &&
      !searchParams.get("post")
  );
  // Desktop-only: collapse the topic sidebar down to just a floating "»" edge
  // affix, freeing width for the feed. Per-viewer, not shared team state —
  // localStorage, not the server-synced store — and safe to read straight in
  // the initializer here (no SSR/hydration mismatch risk, see this file's own
  // doc comment on `mounted`: nothing below this point ever renders before
  // the browser has mounted).
  const [topicSidebarCollapsed, setTopicSidebarCollapsed] = useState(() => safeLocalStorage.getItem(TOPIC_SIDEBAR_COLLAPSED_KEY) === "1");
  function setSidebarCollapsed(collapsed: boolean) {
    setTopicSidebarCollapsed(collapsed);
    if (collapsed) safeLocalStorage.setItem(TOPIC_SIDEBAR_COLLAPSED_KEY, "1");
    else safeLocalStorage.removeItem(TOPIC_SIDEBAR_COLLAPSED_KEY);
  }
  // ☰ itself lives in the shared AppBar's top-left corner now, not in its own
  // row down here — asked for explicitly ("อยากให้สามขีดไปซ้ายบน...แค่นั้น
  // เองเฉพาะหน้านี้"), scoped to this one page via app-bar-leading.tsx rather
  // than adding a menu icon to every page in the module. Memoized so the
  // registration effect only re-fires if the click handler identity ever
  // changes (it won't — setMobileTopicsOpen is a stable setState function).
  // (moved below, after activeTopic is known — see activeViewLabel)
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  // The ⚙ (Phase 6) opens settings right here now instead of navigating the
  // whole page away to /settings and losing which room/tab you were on (G1).
  const [roomSettingsOpen, setRoomSettingsOpen] = useState(false);
  const [roomSettingsUsed, setRoomSettingsUsed] = useState(false);
  if (roomSettingsOpen && !roomSettingsUsed) setRoomSettingsUsed(true);
  usePreloadLazyParts();
  // "เปิดเป็นงาน" (report-card.tsx) opens the Task Board's own detail sheet
  // right here in place, same local-state pattern as calendar-view.tsx —
  // no navigation away from whatever room/post the viewer was reading.
  const [openTaskId, setOpenTaskId] = useState<string | null>(null);
  // หน้าต่างที่โหลดทีหลัง (lazy-parts) — ใส่เข้าหน้าเมื่อเปิดครั้งแรก แล้วค้างไว้ให้ปิดแบบมีจังหวะเหมือนเดิม
  const [taskSheetUsed, setTaskSheetUsed] = useState(false);
  if (openTaskId && !taskSheetUsed) setTaskSheetUsed(true);
  // Which header pill (H1) was clicked, if any — overrides the main panel
  // with TodayStatusPanel below regardless of what's selected in the
  // sidebar tree. Cleared by selectView() so any real navigation drops it.
  const [todayStatusFilter, setTodayStatusFilter] = useState<"posted" | "late" | "missing" | null>(null);
  const router = useRouter();
  const pathname = usePathname();
  // Filter bar (1.3) — read once from the URL same as the deep-link params
  // above, then kept in sync both ways via the effect below.
  const [filters, setFilters] = useState<PostFilters>(() => ({
    authorIds: new Set((searchParams.get("author") ?? "").split(",").filter(Boolean)),
    departmentIds: new Set((searchParams.get("department") ?? "").split(",").filter(Boolean)),
    tagIds: new Set((searchParams.get("tag") ?? "").split(",").filter(Boolean)),
    lateOnly: searchParams.get("late") === "1",
    unreadOnly: searchParams.get("unread") === "1",
    hasImageOnly: searchParams.get("image") === "1",
    savedOnly: searchParams.get("saved") === "1",
  }));
  useEffect(() => {
    const params = new URLSearchParams(searchParams.toString());
    const set = (key: string, value: string | null) => {
      if (value) params.set(key, value);
      else params.delete(key);
    };
    set("author", filters.authorIds.size > 0 ? [...filters.authorIds].join(",") : null);
    set("department", filters.departmentIds.size > 0 ? [...filters.departmentIds].join(",") : null);
    set("tag", filters.tagIds.size > 0 ? [...filters.tagIds].join(",") : null);
    set("late", filters.lateOnly ? "1" : null);
    set("unread", filters.unreadOnly ? "1" : null);
    set("image", filters.hasImageOnly ? "1" : null);
    set("saved", filters.savedOnly ? "1" : null);
    // history.replaceState ไม่ใช่ router.replace — ตรงนี้แค่ "จำค่าไว้ใน URL"
    // ให้รีเฟรช/แชร์ลิงก์แล้วตัวกรองยังอยู่ ไม่ได้ต้องการนำทางไปไหน แต่
    // router.replace ของ App Router ถือเป็นการนำทางจริง มันเลยรีเรนเดอร์ทั้ง
    // route ทุกครั้งที่ติ๊กช่องเดียว หน้าค้างไปแวบหนึ่งทุกคลิก ("เวลาติ๊กตัวกรอง
    // แล้วค้างไปแป๊บนึง") — เปลี่ยน URL ตรง ๆ แบบนี้ไม่มีค่าใช้จ่ายอะไรเลย
    window.history.replaceState(overlayHistoryState(), "", `${pathname}?${params.toString()}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters]);

  // Only a pure category (isCategory — "ห้องใหม่แยกอิสระ") is an organizing
  // folder with nothing of its own to show, not selectable by clicking its
  // sidebar row (see topic-sidebar.tsx's canOpenDirectly). A topic that
  // simply has sub-topics but isn't itself a category (e.g. an auto-created
  // "daily-report" holding "weekly-report"/"monthly-report") is a normal
  // postable room — landing on it should render its own feed, not redirect
  // past it. Used to treat "has children" alone as reason enough to bounce
  // past a topic, which silently redirected clicks on exactly those rooms to
  // their first child instead of opening them ("กดเปิดไม่ได้").
  const isParentId = (id: string) => {
    const topic = visibleTopics.find((t) => t.id === id);
    // A category topic counts as a parent even with zero children yet — it's
    // never itself a room, so landing here (a stale link, or before its
    // first sub-topic exists) should fall through the same way an
    // empty-of-selectable-content parent already does, not render as if it
    // were a normal feed.
    return topic?.isCategory ?? false;
  };

  // Falls back to the first (non-folder) topic once the persisted store
  // rehydrates (topics start empty on the very first client render) —
  // computed during render rather than synced via an effect, since it's
  // pure derived state. ALL_TOPICS_ID is a sentinel, not a real topic — pass
  // it through as-is rather than falling back, same as any real,
  // currently-selected topic.
  const activeId = (() => {
    if (selectedId === ALL_TOPICS_ID || selectedId === PENDING_ID || selectedId === MENTIONS_ID) return selectedId;
    if (selectedId && visibleTopics.some((t) => t.id === selectedId) && !isParentId(selectedId)) {
      return selectedId;
    }
    /*
     * ลิงก์แจ้งเตือน "แท็กคุณ" ของห้องที่ตัวเองไม่ได้อยู่ (IS-0004: แท็กพี่อุ้ยในห้องแจ้งเช็คเอาท์ ได้แจ้งเตือน
     * แต่กดแล้วไม่ขึ้น เพราะเปิดห้องนั้นไม่ได้ เด้งไปห้องแรกเฉย ๆ) ⇒ พาไป "กล่าวถึงฉัน" ซึ่งโชว์โพสต์ที่แท็กเรา
     * ได้แม้ไม่ได้อยู่ในห้อง (ดู mentionPosts) — เห็นเฉพาะโพสต์นั้น ไม่ได้เปิดทั้งห้อง
     */
    if (selectedId && highlightPostId && !visibleTopics.some((t) => t.id === selectedId)) {
      const linked = posts.find((p) => p.id === highlightPostId && p.topicId === selectedId);
      const room = topics.find((t) => t.id === selectedId);
      if (linked && room && postMentionsUser(linked, viewingAsUserId, room)) return MENTIONS_ID;
    }
    if (selectedId && isParentId(selectedId)) {
      const firstChild = visibleTopics.find((t) => t.parentId === selectedId);
      if (firstChild) return firstChild.id;
    }
    return visibleTopics.find((t) => !isParentId(t.id))?.id ?? visibleTopics[0]?.id ?? "";
  })();

  // Clicking a room in the sidebar only ever updated `selectedId` in memory
  // — the URL's `?topic=` never followed along, so an F5 re-read it as
  // empty and fell back to the first room in the list instead of staying
  // put ("มันจะเด้งไปหน้านี้ก่อน"). Mirrors the filter-sync effect above,
  // keyed off the resolved `activeId` rather than raw `selectedId` so a
  // stale/parent id gets written back as whatever room it actually
  // resolved to. Skipped while topics haven't hydrated yet (activeId ""),
  // so a deep link's `?topic=` isn't wiped out before it's had a chance to
  // resolve against the real topic list.
  useEffect(() => {
    if (!activeId) return;
    const params = new URLSearchParams(searchParams.toString());
    const prevTopic = params.get("topic");
    params.set("topic", activeId);
    const url = `${pathname}?${params.toString()}`;
    // จำห้องที่เปิดไว้ใน URL ด้วย history API ตรง ๆ ไม่ใช่ router — ไม่ควรจ่ายค่า
    // รีเรนเดอร์ทั้ง route ทุกครั้งที่สลับห้อง · ผู้ใช้กดเปลี่ยนห้องเอง = push (ปุ่มย้อนกลับของ
    // มือถือพากลับห้องก่อนหน้า แทนที่จะเด้งออกไปเมนูของโมดูลเลย) · แก้ id ที่ใช้ไม่ได้/เติม
    // ห้องแรกให้เอง = replace
    const userSwitch = switchedByUserRef.current;
    switchedByUserRef.current = false;
    if (userSwitch && prevTopic && prevTopic !== activeId) pushUrlAfterOverlays(url);
    else window.history.replaceState(overlayHistoryState(), "", url);
    safeLocalStorage.setItem(LAST_TOPIC_KEY, activeId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId]);

  const showAllPosts = activeId === ALL_TOPICS_ID;
  const showPending = activeId === PENDING_ID;
  const showMentions = activeId === MENTIONS_ID;
  const activeTopic = useMemo(() => visibleTopics.find((t) => t.id === activeId), [visibleTopics, activeId]);
  // ชื่อห้องล่าสุด (สำหรับปุ่มย้อนกลับ) — โชว์เฉพาะถ้าห้องนั้นยังมองเห็นได้อยู่
  const backRoomName = visibleTopics.find((t) => t.id === lastRoomId)?.name;

  // The AppBar's left slot doubles as a Discord-style channel header: it
  // always names the room/view that's open right now (# room-name, or the
  // special "โพสต์ทั้งหมด / รอฉันส่ง / กล่าวถึงฉัน" views), so the top menu
  // bar matches the highlighted row in the sidebar no matter where you are.
  // The ☰ trigger (mobile only) keeps its top-left spot to the left of it.
  const activeViewLabel = showAllPosts
    ? tx.raw("k1")
    : showPending
      ? tx.raw("k2")
      : showMentions
        ? tx.raw("k3")
        : activeTopic?.name ?? "";
  const exemptions = useReportComplianceExemptions();
  // "ที่ฉันต้องส่ง" — same pendingToday() the sidebar badge counts, filtered
  // down to just this viewer, for the actual room list underneath the badge.
  // Phase 1.1: pendingToday now returns one entry per still-pending *round*,
  // not per room (a 2-round room shows up twice if both are still owed) —
  // grouped back down to one row per room here, since that's what this list
  // actually shows ("ห้องที่คุณยังไม่ได้โพสต์รายงานวันนี้"), with each
  // room's still-pending round names collected for the subtitle.
  const myPending = useMemo(() => {
    if (!showPending) return [];
    const mine = pendingToday(visibleTopics, posts, exemptions).filter((e) => e.userId === viewingAsUserId);
    const byTopic = new Map<string, { topicId: string; topicName: string; topicColor: string; roundLabels: string[] }>();
    for (const e of mine) {
      const g = byTopic.get(e.topicId) ?? { topicId: e.topicId, topicName: e.topicName, topicColor: e.topicColor, roundLabels: [] };
      g.roundLabels.push(e.roundLabel);
      byTopic.set(e.topicId, g);
    }
    return [...byTopic.values()];
  }, [showPending, visibleTopics, posts, exemptions, viewingAsUserId]);
  // "ที่กล่าวถึงฉัน" — every post anywhere this viewer is @mentioned, fed
  // into the same ReportAllPostsFeed the merged view already uses.
  /*
   * โพสต์ที่แท็กเรา **รวมห้องที่เราไม่ได้อยู่** — คนโพสต์ตั้งใจแท็กให้เห็น (แจ้งเตือนก็ส่งไปแล้ว) เดิมกรองเฉพาะห้อง
   * ที่เห็นได้ เลยได้แจ้งเตือนแต่หาโพสต์ไม่เจอ ("มีการแจ้งเตือนไป แต่ไม่ขึ้นหน้าระบบ") · ห้องที่มองไม่เห็นนับเฉพาะ
   * แท็กตัวบุคคลตรง ๆ (แท็กแผนก/@ทุกคน ยังยึดตามคนที่เห็นห้อง — postMentionsUser กับ topic ของห้องนั้น)
   * เห็นแค่โพสต์ที่แท็ก ไม่เห็นโพสต์อื่นในห้อง
   */
  const mentionPostsAll = useMemo(() => {
    const visibleTopicIds = new Set(visibleTopics.map((t) => t.id));
    const topicById = new Map(topics.map((t) => [t.id, t]));
    return posts.filter((p) => {
      if (p.authorId === viewingAsUserId) return false;
      const room = topicById.get(p.topicId);
      if (!room || room.archived) return false;
      return visibleTopicIds.has(p.topicId)
        ? postMentionsUser(p, viewingAsUserId)
        : postMentionsUser(p, viewingAsUserId, room);
    });
  }, [visibleTopics, topics, posts, viewingAsUserId]);
  const mentionPosts = useMemo(() => (showMentions ? mentionPostsAll : []), [showMentions, mentionPostsAll]);
  // ห้องของโพสต์ที่แท็กเราแต่เราไม่ได้อยู่ — ส่งให้ฟีด "กล่าวถึงฉัน" ใช้แสดงชื่อห้องบนการ์ด (ไม่ได้เปิดห้องให้)
  const mentionTopics = useMemo(() => {
    const ids = new Set(visibleTopics.map((t) => t.id));
    const extra = topics.filter((t) => !ids.has(t.id) && mentionPostsAll.some((p) => p.topicId === t.id));
    return extra.length > 0 ? [...visibleTopics, ...extra] : visibleTopics;
  }, [visibleTopics, topics, mentionPostsAll]);
  // กดชื่อห้องบนการ์ด: ห้องที่ไม่ได้อยู่เปิดไม่ได้ — บอกตรง ๆ แทนการเด้งไปห้องแรกเงียบ ๆ
  const jumpFromMention = (topicId: string) => {
    if (visibleTopics.some((t) => t.id === topicId)) selectView(topicId);
    else toast.info(tx.raw("k4"));
  };
  // Badge counts for the "มุมมอง" switcher (ReportViewSwitcher) — same
  // formulas the old sidebar "ภาพรวม" block used, computed here now that the
  // switcher lives at page level instead of inside TopicSidebar.
  const viewPendingCount = useMemo(
    () => pendingToday(visibleTopics, posts, exemptions).filter((e) => e.userId === viewingAsUserId).length,
    [visibleTopics, posts, exemptions, viewingAsUserId]
  );
  const viewMentionCount = useMemo(
    () => mentionPostsAll.filter((p) => p.unreadFor.includes(viewingAsUserId)).length,
    [mentionPostsAll, viewingAsUserId]
  );
  // ทุกรอบของฉันเองที่ "ปิดรอบไปแล้ว" (ไม่ใช่แค่ยังไม่ส่ง — pendingToday เอง
  // ไม่แยกว่ายังทันเวลาหรือสายไปแล้ว) คำนวณแบบไม่ผูกกับแท็บที่เปิดอยู่
  // ("มี showPending gate") ต่างจาก myPending ด้านบน เพราะต้องรู้ทันทีที่
  // เข้าหน้านี้ ไม่ใช่แค่ตอนสลับไปดูมุมมอง "ที่ฉันต้องส่ง" เท่านั้น
  const myLatePendingToday = useMemo(() => {
    const nowMinutes = new Date().getHours() * 60 + new Date().getMinutes();
    return pendingToday(visibleTopics, posts, exemptions)
      .filter((e) => e.userId === viewingAsUserId)
      .filter((e) => {
        const [h, m] = e.roundTime.split(":").map(Number) as [number, number];
        return nowMinutes > h * 60 + m;
      });
  }, [visibleTopics, posts, exemptions, viewingAsUserId]);
  // A plain string key of *which* (topic, round) pairs are late — not the
  // array itself. myLatePendingToday is rebuilt (new array reference) on
  // every store sync, including the ~4s background poll picking up some
  // unrelated teammate's post in a totally different room — with the array
  // itself as the effect's dependency below, that unrelated poll re-fired
  // this exact toast every few seconds even though nothing about the
  // viewer's own overdue rounds had changed at all ("ทำไมมันขึ้นมารัวๆ...
  // การดึงข้อมูลทุกๆ 4 วิ"). Keying on the sorted topicId:roundId pairs
  // instead means the effect only re-runs when the actual *set* of late
  // rounds for this viewer changes.
  const myLatePendingKey = myLatePendingToday
    .map((e) => `${e.topicId}:${e.roundId}`)
    .sort()
    .join(",");
  // แจ้งเตือน "ยังไม่ได้ส่งรอบนี้" ทันทีที่เข้าหน้ารายงาน แทนที่จะรอให้กด
  // ขยายกล่องเขียนโพสต์ในห้องนั้นก่อนถึงจะเห็น ("อยากให้กดหน้ารายงานมาแล้ว
  // แจ้งเตือนแบบนี้แทน") — ย้ายมาจาก report-composer.tsx เดิม (ดูคอมเมนต์ที่
  // นั่น) กดตรงตัวแจ้งเตือนแล้วพาไปห้องนั้นเลย ("พอกดที่เตือนให้นำไปยังห้อง
  // ที่ส่งเลย") ผ่าน selectView ตัวเดียวกับที่แถบสลับห้องใช้ ยิงครั้งเดียวตอน
  // mount/รายการเปลี่ยน ไม่ผูกกับห้องที่เปิดอยู่ตอนนั้น
  useEffect(() => {
    // มาจากลิงก์ส่งย้อนหลัง (?retro=) — เตือนรอบวันนี้จะบังช่องส่งและคำว่า "ส่งย้อนหลัง = สาย" ทำให้เข้าใจผิด
    if (searchParams.get("retro")) return;
    const today = localDateStr(new Date());
    for (const entry of myLatePendingToday) {
      const key = lateToastDismissKey(entry.topicId, today, entry.roundId);
      if (isLateToastDismissed(key)) continue;
      let dontShowAgain = false;
      toast.custom(
        (id) => (
          <div
            role="button"
            tabIndex={0}
            onClick={() => {
              selectView(entry.topicId);
              toast.dismiss(id);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                selectView(entry.topicId);
                toast.dismiss(id);
              }
            }}
            className="relative w-[22rem] max-w-[calc(100vw-2rem)] cursor-pointer rounded-xl border border-[var(--line)] bg-white p-3.5 pr-8 shadow-lg hover:border-[var(--brand-green)]/40"
          >
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toast.dismiss(id);
              }}
              aria-label={tx.raw("k5")}
              className="absolute right-2 top-2 flex h-5 w-5 items-center justify-center rounded-full text-[var(--ink-soft)] transition-colors hover:bg-[var(--bg-soft)] hover:text-[var(--ink)]"
            >
              <X className="h-3 w-3" />
            </button>
            <div className="flex items-start gap-2.5">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-600">
                <TriangleAlert className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[var(--ink)]">{tx.raw("k6")}</p>
                <p className="mt-0.5 text-xs leading-relaxed text-[var(--ink-soft)]">{tx.raw("k7")}{entry.topicName}{tx.raw("k8")}{entry.roundLabel}{tx.raw("k9")}{entry.roundTime}
                  <br />{tx.raw("k10")}<b className="font-semibold text-[var(--chart-red)]">{tx.raw("k11")}</b>{tx.raw("k12")}</p>
              </div>
            </div>
            <label
              className="mt-2 flex cursor-pointer items-center gap-1.5 pl-[42px] text-xs text-[var(--ink-soft)]"
              onClick={(e) => e.stopPropagation()}
            >
              <input type="checkbox" className="h-3.5 w-3.5" onChange={(e) => { dontShowAgain = e.target.checked; }} />{tx.raw("k13")}</label>
          </div>
        ),
        {
          duration: 6000,
          onDismiss: () => { if (dontShowAgain) dismissLateToast(key); },
          onAutoClose: () => { if (dontShowAgain) dismissLateToast(key); },
        }
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myLatePendingKey]);
  // "กลับไป # ห้อง" + ReportViewSwitcher, built once and handed to whichever
  // panel is on screen (ReportAllPostsFeed/PendingTopicsPanel's headerRight)
  // so they render on that panel's own title row instead of a dedicated row
  // above it (see that prop's own comment for why).
  const viewSwitcherHeader = (
    <>
      {backRoomName && (
        <button
          type="button"
          onClick={() => selectView(lastRoomId)}
          className="inline-flex items-center gap-1 rounded-lg px-1.5 py-1 text-xs font-medium text-[var(--ink-soft)] transition-colors hover:bg-[var(--bg-soft)] hover:text-[var(--ink)]"
          title={tx("k14", { p0: String(backRoomName) })}
        >
          <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
          <span className="hidden md:inline max-w-[120px] truncate">{backRoomName}</span>
        </button>
      )}
      <ReportViewSwitcher activeId={activeId} onSelect={selectView} pendingCount={viewPendingCount} mentionCount={viewMentionCount} />
    </>
  );
  // Header pills (H1) — who's behind "ส่งแล้ววันนี้/ส่งช้า/ยังไม่ส่ง", not
  // just the count. Only computed once a pill's actually been clicked.
  const todayStatus = useMemo(
    () => (todayStatusFilter && activeTopic ? todayStatusEntries([activeTopic], posts, exemptions) : []),
    [todayStatusFilter, activeTopic, posts, exemptions]
  );
  // ห้องรวม "Daily-report / Weekly-report / Monthly-report" (สรุปงาน-รวมห้อง
  // รายงาน 2026-09-22) — ห้องจริงธรรมดาที่ผู้ใช้สร้างเองใต้หมวด Report ไม่มี
  // อะไรพิเศษในข้อมูล ยกเว้นว่าเปิดแล้วจะ "ดึง" โพสต์ของห้องแผนกทุกห้องที่เป็น
  // ประเภทเดียวกันมารวมเรียงตามเวลาโพสต์ด้วย ("ของ daily ก็ไปดึงมาทุกไดเร็กทอรี
  // และเรียงตามเวลาโพส") ห้องแผนกต้นทางไม่ถูกแตะเลย — ไม่ย้าย ไม่ลบ ไม่แก้ เป็น
  // การอ่านมารวมแสดงผลล้วน ๆ โพสต์ใหม่ที่เขียนในห้องรวมก็ลงห้องรวมนี้ตามปกติ
  const mergeFrequency = activeTopic ? mergedReportRoomFrequency(activeTopic) : null;
  const mergeSourceTopics = useMemo(
    () =>
      mergeFrequency && activeTopic
        ? visibleTopics.filter((t) => t.id !== activeTopic.id && topicReportFrequency(t) === mergeFrequency)
        : [],
    [mergeFrequency, activeTopic, visibleTopics]
  );
  // การ์ดแต่ละใบต้องได้ "ห้องต้นทางของตัวเอง" ไม่ใช่ห้องรวมที่เปิดอยู่ ไม่งั้น
  // ป้ายรอบ/ตรงเวลา/สาย จะถูกตัดสินด้วยรอบของห้องรวม (ซึ่งไม่มีรอบ) — ดู
  // ReportFeed's topicOf
  const mergeTopicById = useMemo(() => {
    const map = new Map<string, ReportTopic>();
    if (activeTopic) map.set(activeTopic.id, activeTopic);
    for (const t of mergeSourceTopics) map.set(t.id, t);
    return map;
  }, [activeTopic, mergeSourceTopics]);
  const mergeSourceIds = useMemo(() => new Set(mergeSourceTopics.map((t) => t.id)), [mergeSourceTopics]);
  const topicPosts = posts
    .filter((p) => p.topicId === activeId || mergeSourceIds.has(p.topicId))
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  const pinnedPosts = topicPosts.filter((p) => p.pinned);
  const topicOfPost = (p: ReportPost) => (mergeFrequency ? mergeTopicById.get(p.topicId) : activeTopic);
  // Filter bar (1.3) only narrows the main feed — tab counts/pinned strip
  // above still reflect the room's real totals, not "what's visible right now".
  const filteredTopicPosts = activeTopic
    ? filterPosts(topicPosts, filters, { topicOf: topicOfPost, viewingAsUserId, submitterGroups, exemptions })
    : topicPosts;

  // R5 — a count per tab, so it's obvious there's something to look at
  // before clicking in blind. Same source data each tab's own panel already
  // computes (report-topic-panels.tsx) — recomputed lightly here rather than
  // lifting that panel's whole state up just for a badge number. Plain
  // (not useMemo'd): `topicPosts` above is a fresh array every render
  // anyway, so memoizing against it wouldn't skip any work.
  const allAlbums = useReportFeedStore((s) => s.albums);
  const allPinnedLinks = useReportFeedStore((s) => s.pinnedLinks);
  // "ไฟล์" is one tab over four kinds of thing now, so its badge counts all
  // of them — the per-kind numbers still show, on the filter row inside.
  const tabCounts: Partial<Record<TopicTab, number>> = activeTopic
    ? {
        posts: topicPosts.length,
        files:
          collectFiles(topicPosts).filter((f) => new Date(f.createdAt).getTime() >= filesCutoffMs(activeTopic.filesRetentionDays)).length +
          collectLinks(topicPosts).length +
          allPinnedLinks.filter((l) => l.topicId === activeTopic.id).length,
        albums: allAlbums.filter((a) => a.topicId === activeTopic.id).length,
      }
    : {};

  // Opening a room marks its posts read, same as any chat app — a parent
  // (organizing-folder) topic has no posts of its own to mark either way,
  // so this is harmless to run unconditionally on whatever's selected.
  //
  // `posts` is in the dependency list too — without it, this only fired once
  // at the moment you switched into the room, so a new post/reply (or an
  // @mention) landing while you were already sitting there stayed unread
  // forever, showing a red badge on the very room you had open on screen
  // ("เปิดห้องนั้นไว้แล้วมันยังขึ้น 1 แดงอยู่"). markTopicRead itself already
  // no-ops (returns the same state reference) when there's nothing left to
  // clear, so re-running it on every post-list change is harmless — no extra
  // renders, no loop.
  useEffect(() => {
    if (!activeId || showAllPosts || showPending || showMentions) return;
    markTopicRead(activeId, viewingAsUserId);
  }, [activeId, showAllPosts, showPending, showMentions, viewingAsUserId, markTopicRead, posts]);

  // ที่กล่าวถึงฉัน spans posts across many rooms, so opening it clears
  // exactly those posts' unread flag (markPostsRead) instead of a whole
  // room's worth (markTopicRead) — the mention badge (topic-sidebar.tsx)
  // only ever counted the unread ones to begin with.
  const markPostsRead = useReportFeedStore((s) => s.markPostsRead);
  useEffect(() => {
    if (!showMentions || mentionPosts.length === 0) return;
    markPostsRead(mentionPosts.map((p) => p.id), viewingAsUserId);
  }, [showMentions, mentionPosts, viewingAsUserId, markPostsRead]);

  // FEED_WINDOW: การ์ดของโพสต์ที่ลิงก์ชี้มายังไม่ถูกวาดจนกว่าเนื้อหาจะมา · ปิดสวิตช์ = false เสมอ
  const highlightLoading = !!highlightPostId && posts.some((p) => p.id === highlightPostId && p.light);
  useEffect(() => {
    if (!highlightPostId) return;
    // When a reply is also targeted, ReportCard's own jumpToQuote effect
    // re-centers on that exact reply — this scroll is just the fallback for
    // a post-only link, so it stays out of the way instead of fighting it.
    if (!highlightReplyId) {
      const el = document.getElementById(`report-post-${highlightPostId}`);
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    // ไม่จางเองแล้ว — เดิมหายไปใน 2.5 วิ กดมาจากแจ้งเตือนยังไม่ทันรู้ว่าเข้ามาดูโพสต์ไหน
    // ("อยากให้ขึ้นสีค้างไว้จนกว่าจะเปลี่ยนหน้า") ค้างจนกว่าจะเปลี่ยนห้อง/ออกจากหน้า/กดแจ้งเตือนอื่น
  }, [highlightPostId, highlightReplyId, activeId, postJumpNonce, highlightLoading]);

  // เปลี่ยนห้องแล้ว ไฮไลต์ของห้องเดิมไม่มีความหมาย — ล้าง (จำห้องตอนที่ไฮไลต์ถูกตั้ง ไม่ใช่ทุกครั้งที่ห้องโหลด)
  const highlightRoomRef = useRef<{ post: string; room: string | null } | null>(null);
  useEffect(() => {
    if (!highlightPostId) {
      highlightRoomRef.current = null;
      return;
    }
    const cur = highlightRoomRef.current;
    if (!cur || cur.post !== highlightPostId || cur.room === null) {
      highlightRoomRef.current = { post: highlightPostId, room: activeId ?? null };
      return;
    }
    if (activeId && activeId !== cur.room) {
      highlightRoomRef.current = null;
      setHighlightPostId(null);
      setHighlightReplyId(null);
    }
  }, [highlightPostId, activeId]);

  const requirementParts = useMemo(() => {
    if (!activeTopic) return [];
    const today = localDateStr(new Date());
    // Today's effective rounds — merges legacy cutoffs and real
    // submissionRounds into one shape either way (see cutoffsOnDay's own
    // doc comment). No more room-level minImages default: a room with no
    // round in force today has nothing required, full stop.
    const rounds = cutoffsOnDay(activeTopic, today);
    if (rounds.length === 0) return [];
    const active = currentCutoff(rounds);
    const requiredOf = (c: { minImages?: number }) => c.minImages ?? 0;

    // Per-round status for the viewer specifically — red/เหลือง/เขียว so
    // "เวลาส่ง" answers "did *I* already cover this" at a glance instead of
    // just stating the room's schedule as a flat fact ("อยากให้ผู้ใช้ทราบ").
    // Only meaningful for a round this viewer is actually a submitter of —
    // an owner just checking the room, or a teammate this round doesn't
    // name, gets "neutral" (no color) instead of a status that isn't theirs
    // to have.
    const myRoundIds = new Set(roundsForUserOnDay(activeTopic, viewingAsUserId, today, submitterGroups).map((r) => r.id));
    // คนทั่วไปเห็นเฉพาะรอบที่ตัวเองต้องส่ง — รอบของคนอื่นไม่ใช่เรื่องที่เขาต้อง
    // รู้ และยิ่งห้องรวมทุกแผนกมีหลายรอบ รายการยิ่งยาวจนหาของตัวเองไม่เจอ
    // ("ให้เห็นแค่รอบส่งของตัวเองพอสิ") ส่วนคนที่ดูแลห้อง/ดูแลระบบยังเห็นครบ
    // เพราะต้องใช้ตรวจว่าทั้งห้องตั้งไว้ถูกไหม
    const canSeeEveryRound = canEditReportTopic(activeTopic.visibility, viewingAsUserId) || canManageTopics;
    const visibleRounds = canSeeEveryRound ? rounds : rounds.filter((c) => myRoundIds.has(c.id));
    if (visibleRounds.length === 0) return [];
    const allRoundsToday = attributionRounds(
      roundsForUserOnDay(activeTopic, viewingAsUserId, today, submitterGroups),
      effectiveRoundsOf(activeTopic)
    );
    const myPostsToday = posts.filter(
      (p) => p.topicId === activeTopic.id && p.authorId === viewingAsUserId && !p.excludeFromSubmission && localDateStr(new Date(p.createdAt)) === today
    );
    const myPostedRoundIds = new Set(
      myPostsToday
        .map((p) => attributePostToRound(p, allRoundsToday, myPostsToday)?.id)
        .filter((id): id is string => !!id)
    );
    const nowMinutes = new Date().getHours() * 60 + new Date().getMinutes();
    type RoundStatus = "done" | "late" | "pending" | "neutral";
    function statusOf(c: { id: string; time: string }): RoundStatus {
      if (!myRoundIds.has(c.id)) return "neutral";
      if (myPostedRoundIds.has(c.id)) return "done";
      const [h, m] = c.time.split(":").map(Number) as [number, number];
      return nowMinutes > h * 60 + m ? "late" : "pending";
    }
    // Worse wins when two rounds collapse into one summary line below —
    // "late" trumps "pending" trumps "done", so the merged line never
    // undersells an actually-missed round as merely pending.
    const STATUS_RANK: Record<RoundStatus, number> = { late: 3, pending: 2, done: 1, neutral: 0 };
    function worseStatus(a: RoundStatus, b: RoundStatus): RoundStatus {
      return STATUS_RANK[a] >= STATUS_RANK[b] ? a : b;
    }

    // Two rounds with the same photo requirement and no real (non-placeholder)
    // labels read naturally as one deadline window ("กำหนดส่ง 13:00–14:00
    // น."), which is what §7's own example assumes — but that's an accurate
    // simplification only for exactly this common shape. More rounds,
    // differing requirements, or rounds someone actually named stay spelled
    // out individually below instead, since collapsing those into a range
    // would misstate what's actually required.
    const allSameRequirement = visibleRounds.every((c) => requiredOf(c) === requiredOf(visibleRounds[0]!));
    const anyRealLabel = visibleRounds.some((c) => c.label.trim().length > 2);
    if (visibleRounds.length === 2 && allSameRequirement && !anyRealLabel) {
      const [a, b] = visibleRounds;
      const required = requiredOf(a!);
      return [
        {
          text: tx("k15", { p0: String(a!.time), p1: String(b!.time), p2: String(required > 0 ? tx("k16", { p0: String(required) }) : "") }),
          active: !!active,
          status: worseStatus(statusOf(a!), statusOf(b!)),
        },
      ];
    }
    // Per-round overrides can make some rounds require a different photo
    // count — spell each one out, and mark whichever round "now" falls into
    // so posting-right-now context is obvious without doing clock math.
    // "กำหนดส่ง" is NOT repeated per round here (it's said once, in the JSX
    // render below) — rounds with no requirement of their own (like this
    // room's first one) otherwise produced "กำหนดส่ง 13:00 น. · กำหนดส่ง
    // 14:00 น. · แนบอย่างน้อย 1 รูป", repeating the same word for no reason
    // ("ไม่สวยเลย").
    return visibleRounds.map((c) => {
      const required = requiredOf(c);
      // A round label of a couple characters or less ("t", "00") is almost
      // always leftover placeholder text from setting the round up, not a
      // real name like "รอบเช้า" — showing it as a stray fragment right
      // before the actual time read as clutter, not useful context
      // ("มันเยอะไปมันรก"). Real, longer labels still show.
      const label = c.label.trim().length > 2 ? c.label.trim() : null;
      return {
        text: tx("k17", { p0: String(label ? `${label} ` : ""), p1: String(c.time), p2: String(required > 0 ? tx("k16", { p0: String(required) }) : "") }),
        active: active?.id === c.id,
        status: statusOf(c),
      };
    });
  }, [activeTopic, viewingAsUserId, posts, submitterGroups, canManageTopics]);

  // Who can actually see this room, from the same rule the sidebar and store
  // use to gate visibility — a real list, not a placeholder count.
  const topicMembers = useMemo(() => {
    if (!activeTopic) return [];
    // ห้องรวม (Daily-report ฯลฯ) มีโพสต์จากคนของห้องแผนกอื่นไหลเข้ามาด้วย —
    // ตัวเลือก "ผู้โพสต์"/"แผนก" ในตัวกรองจึงต้องครอบคลุมคนของห้องต้นทาง
    // ทุกห้องด้วย ไม่งั้นกรองหาคนที่เห็นโพสต์อยู่ตรงหน้าไม่เจอ
    const rooms = [activeTopic, ...mergeSourceTopics];
    return users.filter((u) => rooms.some((t) => canSeeReportTopic(t.visibility, u.id)));
  }, [activeTopic, mergeSourceTopics]);

  // Managing membership (add/remove) opens the shared RoomMembersDialog —
  // only for the two modes where membership is a plain list of people
  // (department-scoped rooms take extraUserIds on top of the department;
  // person-scoped rooms take userIds directly). Whoever can edit the room's
  // settings can also manage this list — same gate as the settings gear
  // icon below.
  const topicMode = activeTopic ? topicModeOf(activeTopic.visibility) : "open";
  const canManageMembers = !!activeTopic && (topicMode === "department" || topicMode === "person") && canEditReportTopic(activeTopic.visibility, viewingAsUserId);

  // Any real navigation (sidebar click, "jump to topic" from a merged view)
  // drops whatever header-pill filter was active — otherwise picking a room
  // out of "ยังไม่ส่ง"'s list would still show the pill panel underneath it.
  function selectView(id: string) {
    switchedByUserRef.current = id !== activeId;
    const isSentinel = id === ALL_TOPICS_ID || id === PENDING_ID || id === MENTIONS_ID;
    const curIsRoom = selectedId && selectedId !== ALL_TOPICS_ID && selectedId !== PENDING_ID && selectedId !== MENTIONS_ID;
    // กำลังจะเข้ามุมมองรวม และตอนนี้อยู่ในห้องจริง → จำห้องนั้นไว้ให้ปุ่มย้อนกลับ
    if (isSentinel && curIsRoom) setLastRoomId(selectedId);
    setTodayStatusFilter(null);
    setSelectedId(id);
    setActiveTab("posts");
  }

  // Opens the full settings sheet for a topic straight from its sidebar row
  // menu — switches the active room to it first (the sheet reads `activeTopic`,
  // not an id of its own) then opens the same sheet the ⚙ icon uses.
  /** ปุ่มจำนวนสมาชิก: แก้ห้องได้ = เปิดตั้งค่าห้อง (เปิดมาที่แท็บใครเห็นห้องเสมอ) · แก้ไม่ได้ = ตารางดูอย่างเดียว */
  function openMembers() {
    if (activeTopic && canEditReportTopic(activeTopic.visibility, viewingAsUserId)) setRoomSettingsOpen(true);
    else setMembersDialogOpen(true);
  }

  function openTopicSettings(id: string) {
    selectView(id);
    setRoomSettingsOpen(true);
  }

  // ─── แถบบนแบบ Discord ("อยากได้หน้ารายงานเป็นแบบนี้เลย ให้มันดูง่ายและไม่รก") ───
  // มือถือ: [← รายการห้อง (เลขแดง = แท็กถึงเรา)] [# ชื่อห้อง › / สมาชิก N คน] [🔍 ค้นหา/กรอง]
  //  - กดชื่อห้อง = แผ่นข้อมูลห้อง (แท็บ โพสต์/ไฟล์/สรุป, เวลาส่ง, สมาชิก, ตั้งค่า, มุมมอง)
  //    แทนแถวหัวห้อง + แถวแท็บที่เคยกินพื้นที่บนจอมือถือ
  //  - ตัวกรองย้ายไปอยู่ที่ไอคอนแว่นขยาย
  // คอม: ชื่อห้องอย่างเดียวเหมือนเดิม (หัวห้อง/แท็บยังอยู่ในแผงห้อง)
  const [roomInfoOpen, setRoomInfoOpen] = useState(false);
  const inRoom = !!activeTopic && !showAllPosts && !showPending && !showMentions && !todayStatusFilter;
  const activeFilterCount = postFiltersActiveCount(filters);
  // ปุ่ม "เวลาส่ง" (ย้ายมาจากแถวแท็บเดิม ไม่แก้เนื้อใน)
  const submitTimesControl = activeTopic ? (
    <>
                  {requirementParts.length > 0 && (() => {
                    // Trigger itself picks up the worst status too, not just
                    // the popover contents — worth knowing "am I covered"
                    // before even opening it. late > pending > done, and
                    // stays the default neutral gray if every round here is
                    // "neutral" (nothing this viewer personally owes today).
                    const anyLate = requirementParts.some((r) => r.status === "late");
                    const anyPending = !anyLate && requirementParts.some((r) => r.status === "pending");
                    const allDone = !anyLate && !anyPending && requirementParts.some((r) => r.status === "done");
                    return (
                      <div className="shrink-0 my-1.5">
                        <Popover>
                          <PopoverTrigger
                            render={
                              <button
                                className={cn(
                                  "flex items-center gap-1 rounded-full border bg-white px-2 py-1 text-[11px] font-medium hover:bg-[var(--bg-soft)]",
                                  anyLate
                                    ? "border-red-200 text-[var(--chart-red)]"
                                    : anyPending
                                      ? "border-amber-200 text-amber-700"
                                      : allDone
                                        ? "border-[var(--brand-green)]/30 text-[var(--brand-green-dark)]"
                                        : "border-[var(--line)] text-[var(--ink-soft)]"
                                )}
                              >
                                <Clock className="h-3 w-3" />
                                <span className="@max-[720px]/roomhead:hidden">{tx.raw("k18")}</span>
                                <ChevronDown className="h-3 w-3" />
                              </button>
                            }
                          />
                          <PopoverContent align="start" className="w-72 p-3">
                            {/* One row per round instead of one run-on
                                inline line — asked for explicitly
                                ("แก้ให้อ่านได้ง่ายเวลากดไปดู") after the old
                                "เวลาส่ง Weekly-report 09:22 น. · Daily-report
                                09:27 น." wrapped text read as one indistinct
                                blob. The colored dot + status word next to
                                each round is this viewer's own coverage for
                                it today (red = missed, amber = still open,
                                green = already sent) — blank for a round
                                they aren't actually a submitter of, so it
                                never claims a status that isn't theirs to
                                have. */}
                            <p className="flex items-center gap-1.5 text-xs font-semibold text-[var(--ink)] mb-2">
                              <Clock className="h-3.5 w-3.5 text-[var(--ink-soft)]" />{tx.raw("k19")}</p>
                            <div className="space-y-1.5">
                              {requirementParts.map((r, i) => {
                                const dotColor =
                                  r.status === "late"
                                    ? "bg-[var(--chart-red)]"
                                    : r.status === "pending"
                                      ? "bg-amber-400"
                                      : r.status === "done"
                                        ? "bg-[var(--brand-green)]"
                                        : "bg-[var(--ink-faint)]";
                                const statusLabel =
                                  r.status === "late" ? tx.raw("k20") : r.status === "pending" ? tx.raw("k21") : r.status === "done" ? tx.raw("k22") : null;
                                const statusTextColor =
                                  r.status === "late" ? "text-[var(--chart-red)]" : r.status === "pending" ? "text-amber-600" : "text-[var(--brand-green-dark)]";
                                return (
                                  <div key={i} className="flex items-center gap-2">
                                    <span className={cn("h-2 w-2 rounded-full shrink-0", dotColor)} aria-hidden />
                                    <span className={cn("text-xs flex-1 min-w-0", r.active ? "font-medium text-[var(--ink)]" : "text-[var(--ink-soft)]")}>
                                      {r.text}
                                    </span>
                                    {statusLabel && <span className={cn("text-[10px] font-medium shrink-0", statusTextColor)}>{statusLabel}</span>}
                                  </div>
                                );
                              })}
                            </div>
                          </PopoverContent>
                        </Popover>
                      </div>
                    );
                  })()}
    </>
  ) : null;
  // ไม่ memo — มีค่าที่ใช้หลายสิบตัว พลาด dependency ตัวเดียวแถบบนจะค้างค่าเก่า
  // (useSetAppBarLeading แค่ส่งต่อให้ AppBar วาดใหม่ หน้าไม่ได้ re-render ตาม ไม่วนลูป)
  const topicSwitcherLeading = (
      <div className="flex min-w-0 flex-1 items-center gap-0.5">
        <button
          type="button"
          onClick={() => setMobileTopicsOpen(true)}
          aria-label={tx.raw("k23")}
          className="relative shrink-0 rounded-full p-2 text-[var(--ink)] transition-colors hover:bg-[var(--bg-soft)] lg:hidden"
        >
          <ArrowLeft className="h-5 w-5" />
          {viewMentionCount > 0 && (
            <span className="absolute right-0 top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[var(--chart-red)] px-1 text-[10px] font-bold text-white ring-2 ring-white">
              {viewMentionCount > 99 ? "99+" : viewMentionCount}
            </span>
          )}
        </button>
        {activeViewLabel && (
          <button
            type="button"
            onClick={() => inRoom && setRoomInfoOpen(true)}
            disabled={!inRoom}
            className="flex min-w-0 flex-1 flex-col items-start rounded-lg px-1 py-0.5 text-left disabled:cursor-default lg:pointer-events-none lg:max-w-[240px] lg:flex-initial"
          >
            <span className="flex min-w-0 max-w-full items-center gap-1 text-[var(--ink)]">
              <Hash className="h-4 w-4 shrink-0 text-[var(--ink-soft)]" />
              <span className="truncate text-[16px] font-semibold lg:text-[15px]">{activeViewLabel}</span>
              {inRoom && <ChevronRight className="h-4 w-4 shrink-0 text-[var(--ink-soft)] lg:hidden" />}
            </span>
            {inRoom && <span className="text-xs leading-tight text-[var(--ink-soft)] lg:hidden">{tx.raw("k24")}{topicMembers.length}{tx.raw("k25")}</span>}
          </button>
        )}
        {inRoom && (
          <button
            type="button"
            onClick={() => {
              setActiveTab("posts");
              setMobileFilterOpen(true);
            }}
            aria-label={tx.raw("k26")}
            className="relative shrink-0 rounded-full p-2 text-[var(--ink)] transition-colors hover:bg-[var(--bg-soft)] lg:hidden"
          >
            <Search className="h-5 w-5" />
            {activeFilterCount > 0 && <span className="absolute right-1 top-1 h-2.5 w-2.5 rounded-full bg-[var(--brand-green)] ring-2 ring-white" aria-hidden />}
          </button>
        )}
        {/* คอม: หัวห้องทั้งแถวอยู่บนแถบบนแถวเดียว (แบบ Discord) — แท็บ · สมาชิก · ส่งแล้ว ·
            เวลาส่ง · มุมมอง · กรอง · ⚙ แทนหัวห้องสองแถวที่เคยซ้อนอยู่ใต้แถบบน */}
        {inRoom && activeTopic && (
          // @container/roomhead: จอแคบ (ย่อหน้าต่าง) ป้ายข้อความในแถวนี้ย่อเหลือไอคอน (@max-[720px]/roomhead) และถ้ายังไม่พอ
          // ให้แถวเลื่อนข้างได้ แทนที่จะล้นไปทับปุ่ม 🐛/🔔/ออกจากระบบทางขวา ("มันซ้อนกันมั่วซั่วเลยแบบย่อขนาดจอ" 19/10/2569)
          <div className="@container/roomhead hidden min-w-0 flex-1 items-center gap-2 overflow-x-auto [scrollbar-width:none] lg:flex [&::-webkit-scrollbar]:hidden">
            <span className="h-5 w-px shrink-0 bg-[var(--line)]" aria-hidden />
            <div role="tablist" aria-label={tx.raw("k27")} className="flex shrink-0 items-center gap-0.5">
              {topicTabs.map((t) => {
                const Icon = t.icon;
                const active = activeTab === t.id;
                const count = tabCounts[t.id];
                return (
                  <button
                    key={t.id}
                    role="tab"
                    aria-selected={active}
                    onClick={() => setActiveTab(t.id)}
                    title={tx.label(t.label)}
                    className={cn(
                      "flex h-8 items-center gap-1.5 rounded-md px-2 text-[13px] font-medium transition-colors",
                      active ? "bg-[#dde3eb] text-[var(--ink)]" : "text-[var(--ink-soft)] hover:bg-[#e9edf2] hover:text-[var(--ink)]"
                    )}
                  >
                    <Icon className="h-4 w-4" />
                    <span className="hidden xl:inline">{tx.label(t.label)}</span>
                    {count != null && count > 0 && <span className="tabular-nums text-[11px] text-[var(--ink-soft)]">{count > 99 ? "99+" : count}</span>}
                  </button>
                );
              })}
            </div>
            <div className="min-w-0 flex-1" />
            <button
              type="button"
              data-tour="member-count"
              onClick={() => openMembers()}
              className="flex h-8 shrink-0 items-center gap-1 rounded-md px-2 text-xs tabular-nums text-[var(--ink-soft)] transition-colors hover:bg-[#e9edf2] hover:text-[var(--ink)]"
              title={canManageMembers ? tx.raw("k28") : tx.raw("k29")}
            >
              {activeTopic.visibility?.managerOnly && <Lock className="h-3.5 w-3.5" />}
              <Users className="h-3.5 w-3.5" />
              {topicMembers.length}
            </button>
            <div className="flex shrink-0 items-center">
              <ReportComplianceBar
                variant="mini"
                visibleTopics={[activeTopic]}
                onJumpToPost={(topicId, postId) => {
                  selectView(topicId);
                  setHighlightPostId(postId);
                }}
                onShowTodayStatus={setTodayStatusFilter}
              />
            </div>
            {submitTimesControl}
            <div className="shrink-0">
              <ReportViewSwitcher activeId={activeId} onSelect={selectView} pendingCount={viewPendingCount} mentionCount={viewMentionCount} />
            </div>
            {activeTab === "posts" && (
              <div className="shrink-0">
                <PostFilterButton filters={filters} onChange={setFilters} authorOptions={topicMembers.map((m) => m.id)} tagOptions={reportTags} />
              </div>
            )}
            {canEditReportTopic(activeTopic.visibility, viewingAsUserId) && (
              <button
                onClick={() => setRoomSettingsOpen(true)}
                aria-label={tx.raw("k30")}
                title={tx.raw("k30")}
                className={cn(buttonVariants({ variant: "ghost", size: "icon" }), "h-8 w-8 shrink-0")}
              >
                <Settings className="h-4 w-4 text-[var(--ink-soft)]" />
              </button>
            )}
            <span className="h-5 w-px shrink-0 bg-[var(--line)]" aria-hidden />
          </div>
        )}
      </div>
  );
  useSetAppBarLeading(topicSwitcherLeading);

  return (
    // No more top banner above the columns (used to be a full-width
    // PageHeader row with the room name + these same pills) — the sidebar
    // and room panel now start right under the page's own top bar, and the
    // pills moved into the sidebar header (headerExtra below), which is the
    // one thing that's always on screen no matter which room is open.
    <div className="flex flex-col h-full">
      {/* Below `lg`, "☰ หัวข้อ" opens the topic tree as a full-screen Sheet
          instead of squeezing it into a fixed h-64 block above the feed with
          its own internal scroll (3.5.5) — the `lg:flex` sidebar right below
          is completely untouched at desktop widths.

          The row that used to sit here (room name + chevron, opening this
          same sheet) was pure duplication once the ☰ trigger moved up into
          the shared AppBar (see topicSwitcherLeading above) — the room name
          right below it in the room panel's own header already says the same
          thing ("เอาออกแล้วขยับขึ้น"). Removed outright; only the Sheet
          itself still needs to be mounted somewhere, with no visual row of
          its own now that its one trigger lives in the AppBar. */}
      {/* modal={false} + เว้นแถบเมนูล่าง (68px ของ Shell) — แถบ "แชท / รายงาน / เพิ่มเติม" ยังเห็นและกดได้
          ระหว่างเลือกห้อง แบบ Discord: กดแท็บอื่น = ไปหน้านั้นเลย, กด "รายงาน" = ปิดรายการกลับเข้าห้องเดิม */}
      <Sheet open={mobileTopicsOpen} onOpenChange={setMobileTopicsOpen} modal={false}>
        {/* เต็มจอแบบรายการห้องของ Discord — เดิมกว้าง 85% เหลือหน้าห้องมัว ๆ ข้างหลัง */}
        <SheetContent
          side="left"
          overlayClassName="hidden"
          className="p-0 data-[side=left]:top-0 data-[side=left]:bottom-[68px]! data-[side=left]:h-auto data-[side=left]:w-full data-[side=left]:sm:max-w-none data-[side=left]:border-r-0 data-[side=left]:shadow-none flex flex-col"
        >
          <SheetHeader className="px-4 py-3 border-b border-[var(--line)]/60">
            <SheetTitle>{tx.raw("k31")}</SheetTitle>
          </SheetHeader>
          <div className="flex-1 min-h-0">
            <TopicSidebar
              topics={visibleTopics}
              activeId={activeId}
              fillHeight
              onSelect={(id) => {
                selectView(id);
                setMobileTopicsOpen(false);
              }}
              onOpenSettings={(id) => {
                openTopicSettings(id);
                setMobileTopicsOpen(false);
              }}
            />
          </div>
        </SheetContent>
      </Sheet>

      {/* items-stretch at every width — lg:items-start previously let the
          sidebar and the room panel each auto-size to their own content
          instead of matching the row's height, so a room list long enough
          would grow the whole page instead of scrolling inside its own
          `lg:h-full` + overflow-y-auto (both panels already opt into that,
          it just had nothing to resolve against without a stretched parent). */}
      <div className="relative flex flex-col lg:flex-row items-stretch flex-1 min-h-0 lg:min-h-[420px]">
        {topicSidebarCollapsed ? (
          // Icon-only affix at rest, pinned to the feed's own left edge —
          // the labeled pill this used to always be read as too wide sitting
          // there permanently ("แบบนี้มันลก"). The label still exists (never
          // a bare arrow with no accessible name — same reasoning as the
          // collapse pill's own "« ย่อ"), it just only expands into view on
          // hover, same discoverability as a tooltip. `title`/`aria-label`
          // keep the name available for keyboard/assistive tech regardless
          // of hover, and this whole affix is `lg:`-only to begin with
          // (desktop, where hover exists) so there's no touch-device gap.
          <button
            type="button"
            onClick={() => setSidebarCollapsed(false)}
            title={tx.raw("k32")}
            aria-label={tx.raw("k32")}
            className="group absolute left-0 top-1/2 z-10 hidden -translate-y-1/2 items-center gap-1.5 overflow-hidden rounded-r-[22px] border border-l-0 border-[var(--line)] bg-white py-2 pl-2.5 pr-2.5 text-sm font-bold text-[var(--brand-green-dark)] shadow-[2px_0_8px_rgba(0,0,0,0.08)] transition-all duration-200 hover:bg-[var(--accent)] hover:pr-3.5 lg:flex"
          >
            <ChevronRight className="h-4 w-4 shrink-0" />
            <span className="max-w-0 overflow-hidden whitespace-nowrap opacity-0 transition-all duration-200 group-hover:max-w-[56px] group-hover:opacity-100">{tx.raw("k33")}</span>
          </button>
        ) : (
          <div className="hidden lg:flex lg:shrink-0 lg:border-r lg:border-[var(--line)]">
            <TopicSidebar
              topics={visibleTopics}
              activeId={activeId}
              onSelect={selectView}
              onOpenSettings={openTopicSettings}
              onCollapse={() => setSidebarCollapsed(true)}
            />
          </div>
        )}

        {/* This panel used to be rounded-2xl + border, matching the topic
            sidebar's own box (see topic-sidebar.tsx) — two adjacent bordered
            white cards, each then holding more cards inside (individual
            posts already have their own border+shadow, report-card.tsx),
            read as stacked framing before any actual content was on screen
            ("กรอบซ้อนกันหลายชั้น"). Dropping the border/radius here leaves
            background contrast to do the separating: white panel next to
            the sidebar's tinted one, then the feed's own soft-gray scroll
            area (report-feed.tsx) under white post cards — one visual tier
            per level instead of every level drawing its own line. */}
        <div className="w-full flex-1 min-w-0 flex flex-col min-h-0 lg:h-full">
          {/* "มุมมอง" switcher (ทุกห้องรวมกัน) — ย้ายมาจากบล็อก "ภาพรวม" เดิม
              ในแถบซ้าย (topic-sidebar) มาไว้เป็น dropdown มุมขวาบนแทน. เดิมมี
              แถวของตัวเองเหนือ ReportAllPostsFeed/PendingTopicsPanel เสมอ กิน
              พื้นที่ไปบรรทัดนึงเยอะเกินไปไม่ว่าจอขนาดไหน ("มุมมองกินพื้นที่ไป
              บรรทัดนึงมันกินเยอะเกินไปเอาจับมาอยู่ด้วยเลย") — ตอนนี้ส่งเป็น
              headerRight ให้ทั้งสองคอมโพเนนต์ไปแสดงในแถวหัวข้อของมันเองแทน
              (ในโหมดห้องปกติ ตัวสลับมุมมองยังอยู่แถวเดียวกับปุ่ม "กรอง" เหมือนเดิม). */}
          {(showAllPosts || showPending || showMentions) && todayStatusFilter && (
            <div className="mb-2 flex items-center justify-between gap-2 px-1">
              <span />
              <ReportViewSwitcher
                activeId={activeId}
                onSelect={selectView}
                pendingCount={viewPendingCount}
                mentionCount={viewMentionCount}
              />
            </div>
          )}
          {/* NOT capping this to a reading-width max-width. Tried it — twice
              before this, plus once more in this same "final polish" round
              with mx-auto actually centering it correctly this time — and
              every single time, seeing it rendered got the same answer:
              full width ("แสดงให้เต็มขอบทั้งหมดสิ" / "แสดงให้เต็มกรอบสิ").
              This is a real, repeated preference at this point, not a
              one-off — treat any future "should this read like a Notion doc
              column" instinct as already answered: no. Full width, always. */}
          <div className="flex w-full flex-1 flex-col min-h-0">
          {todayStatusFilter ? (
            <div className="flex-1 min-h-0 bg-white overflow-hidden flex flex-col">
              <TodayStatusPanel
                status={todayStatusFilter}
                entries={todayStatus.filter((e) => e.status === todayStatusFilter)}
                onJumpToTopic={selectView}
                onClose={() => setTodayStatusFilter(null)}
              />
            </div>
          ) : showAllPosts ? (
            <div className="flex-1 min-h-0 bg-white overflow-hidden flex flex-col">
              <ReportAllPostsFeed
                topics={visibleTopics}
                posts={posts}
                onJumpToTopic={selectView}
                onOpenTask={setOpenTaskId}
                headerRight={viewSwitcherHeader}
              />
            </div>
          ) : showPending ? (
            <div className="flex-1 min-h-0 bg-white overflow-hidden flex flex-col">
              <PendingTopicsPanel entries={myPending} onJumpToTopic={selectView} headerRight={viewSwitcherHeader} />
            </div>
          ) : showMentions ? (
            <div className="flex-1 min-h-0 bg-white overflow-hidden flex flex-col">
              <ReportAllPostsFeed
                topics={mentionTopics}
                posts={mentionPosts}
                title={tx.raw("k3")}
                description={tx.raw("k34")}
                icon={AtSign}
                emptyTitle={tx.raw("k35")}
                emptyDescription={tx.raw("k36")}
                onJumpToTopic={jumpFromMention}
                onOpenTask={setOpenTaskId}
                showFilters={false}
                headerRight={viewSwitcherHeader}
              />
            </div>
          ) : activeTopic ? (
            <div className="flex-1 min-h-0 bg-white overflow-hidden flex flex-col">
              <div className="shrink-0">
                {/* หัวห้องทั้งแถวย้ายขึ้นไปอยู่บนแถบบน (topicSwitcherLeading) แบบแถบเดียวของ Discord
                    เหลือไว้ตรงนี้แค่หน้าต่างที่ปุ่มบนแถบนั้นเปิด */}
                {/* ปุ่มจำนวนสมาชิก — คนแก้ห้องได้ไปแท็บ "ใครเห็นห้อง" ในตั้งค่าห้อง (openMembers) · คนอื่นเห็นตารางเดียวกันแบบดูอย่างเดียว
                    (10/11/2569 เดิมเป็นรายชื่ออีกแบบที่บอกแค่ชื่อ ไม่บอกว่าใครทำอะไรได้) */}
                <Dialog open={membersDialogOpen} onOpenChange={setMembersDialogOpen}>
                  <DialogContent className="p-0 gap-0 sm:max-w-xl w-full max-h-[85vh] flex flex-col overflow-hidden">
                    <DialogHeader className="px-5 py-3.5 border-b border-[var(--line)]">
                      <DialogTitle className="truncate">{tx.raw("k37")}{activeTopic.name}&quot;</DialogTitle>
                    </DialogHeader>
                    <div className="flex-1 overflow-y-auto px-5 py-4" data-testid="room-access-view">
                      <RoomAccessPanel topic={activeTopic} apply={() => {}} staged viewingAsUserId={viewingAsUserId} hideTitle readOnly />
                    </div>
                  </DialogContent>
                </Dialog>
                {roomSettingsUsed && <RoomSettingsSheet open={roomSettingsOpen} onOpenChange={setRoomSettingsOpen} topic={activeTopic} />}


                {/* มือถือ: แท็บย้ายเข้าแผ่นข้อมูลห้องแล้ว — อยู่ที่ไฟล์/สรุป ต้องรู้ตัวและกลับได้ในแตะเดียว */}
                {activeTab !== "posts" && (
                  <div className="flex items-center justify-between gap-2 border-b border-[var(--line)] px-4 py-2 lg:hidden">
                    <span className="flex items-center gap-1.5 text-sm font-semibold">
                      {(() => {
                        const t = topicTabs.find((x) => x.id === activeTab);
                        const Icon = t?.icon ?? MessageSquareText;
                        return (
                          <>
                            <Icon className="h-4 w-4 text-[var(--ink-soft)]" />
                            {tx.label(t?.label)}
                          </>
                        );
                      })()}
                    </span>
                    <button type="button" onClick={() => setActiveTab("posts")} className="text-sm font-medium text-[var(--brand-green-dark)]">{tx.raw("k38")}</button>
                  </div>
                )}
                {/* Active-filter chips — only when something's actually
                    filtered, right under the tab row, desktop only (mobile's
                    "ตัวกรอง (N)" button + the sheet's own "ล้างตัวกรอง"
                    already cover this there). Quick way to drop one filter
                    without reopening the popover. */}
                {activeTab === "posts" && postFiltersActiveCount(filters) > 0 && (
                  <div className="hidden lg:flex px-5 pt-2">
                    <ActiveFilterChips filters={filters} onChange={setFilters} authorOptions={topicMembers.map((m) => m.id)} />
                  </div>
                )}

                {/* Same bottom-sheet shell ReportAllPostsFeed's own mobile
                    filter uses (labeled header + "ล้างตัวกรอง", a footer
                    confirm button showing the live result count) — this one
                    used to just drop PostFilterBar's compact chip row in
                    bare, which read as a different, rougher pattern than
                    that page's ("ให้เหมือนหน้าอื่นๆสิ"). */}
                <Sheet open={mobileFilterOpen} onOpenChange={setMobileFilterOpen}>
                  <SheetContent side="bottom" className="max-h-[85vh] overflow-y-auto rounded-t-2xl lg:hidden">
                    {/* No "ล้างตัวกรอง" up here next to the ✕ close button —
                        the two sat close enough together that people read
                        the X itself as the clear-filter action
                        ("คนเข้าใจผิดคิดว่าล้างตัวกรองให้กดกากบาท"). The chip
                        row below already ends with its own "ล้างตัวกรอง (N)"
                        button, so this was a redundant second copy anyway. */}
                    <SheetHeader className="pb-2 pr-11">
                      <SheetTitle>{tx.raw("k39")}</SheetTitle>
                    </SheetHeader>
                    <div className="px-4 pb-4">
                      <p className="mb-2 px-0.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--ink-faint)]">{tx.raw("k40")}</p>
                      <PostFilterBar
                        filters={filters}
                        onChange={setFilters}
                        authorOptions={topicMembers.map((m) => m.id)}
                        tagOptions={reportTags}
                        size="lg"
                      />
                    </div>
                    <SheetFooter>
                      <Button
                        className="h-[46px] w-full bg-[var(--brand-green)] hover:bg-[var(--brand-green-dark)] text-[var(--ink)] hover:text-white"
                        onClick={() => setMobileFilterOpen(false)}
                      >{tx.raw("k41")}{filteredTopicPosts.length}{tx.raw("k42")}</Button>
                    </SheetFooter>
                  </SheetContent>
                </Sheet>

                {/* มือถือ: กดชื่อห้องบนแถบบน → ข้อมูลห้องทั้งหมดรวมที่นี่ (แบบกดชื่อห้องใน Discord)
                    แทนแถวหัวห้อง/แถวแท็บที่เคยอยู่เหนือโพสต์ตลอดเวลา */}
                <Sheet open={roomInfoOpen} onOpenChange={setRoomInfoOpen}>
                  <SheetContent side="bottom" className="max-h-[85vh] overflow-y-auto rounded-t-2xl lg:hidden">
                    <SheetHeader className="pb-1 pr-11">
                      <div className="flex items-center gap-3">
                        <TopicLogo topic={activeTopic} size="h-10 w-10" />
                        <div className="min-w-0">
                          <SheetTitle className="truncate text-lg">{activeTopic.name}</SheetTitle>
                          {activeTopic.description && <p className="text-sm text-[var(--ink-soft)]">{activeTopic.description}</p>}
                        </div>
                      </div>
                    </SheetHeader>
                    <div className="flex flex-col gap-5 px-4 pb-6">
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setRoomInfoOpen(false);
                            openMembers();
                          }}
                          className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-[var(--line)] py-3 text-sm font-medium"
                        >
                          {activeTopic.visibility?.managerOnly && <Lock className="h-4 w-4" />}
                          <Users className="h-4 w-4" />{tx.raw("k24")}{topicMembers.length}{tx.raw("k25")}</button>
                        {canEditReportTopic(activeTopic.visibility, viewingAsUserId) && (
                          <button
                            type="button"
                            onClick={() => {
                              setRoomInfoOpen(false);
                              setRoomSettingsOpen(true);
                            }}
                            className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-[var(--line)] py-3 text-sm font-medium"
                          >
                            <Settings className="h-4 w-4" />{tx.raw("k30")}</button>
                        )}
                      </div>

                      <div className="flex flex-col gap-1">
                        <p className="px-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--ink-faint)]">{tx.raw("k43")}</p>
                        {topicTabs.map((t) => {
                          const Icon = t.icon;
                          const count = tabCounts[t.id];
                          return (
                            <button
                              key={t.id}
                              type="button"
                              onClick={() => {
                                setActiveTab(t.id);
                                setRoomInfoOpen(false);
                              }}
                              className={cn(
                                "flex items-center gap-3 rounded-xl px-3 py-3 text-left text-[15px] font-medium",
                                activeTab === t.id ? "bg-[#dde3eb]" : "active:bg-[var(--bg-soft)]"
                              )}
                            >
                              <Icon className="h-5 w-5 text-[var(--ink-soft)]" />
                              <span className="flex-1">{tx.label(t.label)}</span>
                              {count != null && count > 0 && <span className="text-sm tabular-nums text-[var(--ink-soft)]">{count > 99 ? "99+" : count}</span>}
                            </button>
                          );
                        })}
                      </div>

                      {requirementParts.length > 0 && (
                        <div className="flex flex-col gap-2">
                          <p className="flex items-center gap-1.5 px-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--ink-faint)]">
                            <Clock className="h-3.5 w-3.5" />{tx.raw("k19")}</p>
                          <div className="flex flex-col gap-2 rounded-xl border border-[var(--line)] px-3 py-3">
                            {requirementParts.map((r, i) => (
                              <div key={i} className="flex items-center gap-2">
                                <span
                                  className={cn(
                                    "h-2 w-2 shrink-0 rounded-full",
                                    r.status === "late"
                                      ? "bg-[var(--chart-red)]"
                                      : r.status === "pending"
                                        ? "bg-amber-400"
                                        : r.status === "done"
                                          ? "bg-[var(--brand-green)]"
                                          : "bg-[var(--ink-faint)]"
                                  )}
                                  aria-hidden
                                />
                                <span className={cn("min-w-0 flex-1 text-sm", r.active ? "font-medium" : "text-[var(--ink-soft)]")}>{r.text}</span>
                                {r.status !== "neutral" && (
                                  <span
                                    className={cn(
                                      "shrink-0 text-xs font-medium",
                                      r.status === "late" ? "text-[var(--chart-red)]" : r.status === "pending" ? "text-amber-600" : "text-[var(--brand-green-dark)]"
                                    )}
                                  >
                                    {r.status === "late" ? tx.raw("k44") : r.status === "pending" ? tx.raw("k21") : tx.raw("k22")}
                                  </span>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-2">
                        <p className="px-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--ink-faint)]">{tx.raw("k45")}</p>
                        <ReportViewSwitcher
                          activeId={activeId}
                          onSelect={(id) => {
                            setRoomInfoOpen(false);
                            selectView(id);
                          }}
                          pendingCount={viewPendingCount}
                          mentionCount={viewMentionCount}
                        />
                      </div>
                    </div>
                  </SheetContent>
                </Sheet>

                {/* Pinned posts only. The "รอบส่งวันนี้" chips that used to
                    share this strip moved up into the room's identity row as a
                    single chip showing the round in force right now — every
                    round spelled out, always on screen, was reference material
                    holding a whole band of height hostage: you need it when
                    you're about to post, not on every scroll past someone
                    else's report. Pinned posts stay here because they are
                    content, not settings — and they're rare, so this row is
                    usually not rendered at all. */}
                {activeTab === "posts" && pinnedPosts.length > 0 && (
                  <div className="mx-5 mt-2 flex w-fit max-w-full items-center gap-2.5 flex-wrap rounded-lg border border-[var(--line)] bg-[var(--bg-soft)]/60 px-3 py-1.5">
                    {pinnedPosts.length > 0 && (
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <Pin className="h-3 w-3 shrink-0 text-[var(--brand-green-dark)]" />
                        {pinnedPosts.slice(0, PIN_CHIP_LIMIT).map((p) => pinnedChip(p, togglePin, tx.en))}
                        {pinnedPosts.length > PIN_CHIP_LIMIT && (
                          <Popover>
                            <PopoverTrigger
                              render={
                                <button
                                  className="shrink-0 text-xs font-medium text-[var(--ink-soft)] hover:text-[var(--ink)] rounded-full border border-[var(--line)] px-2 py-0.5 hover:bg-[var(--bg-soft)] transition-colors"
                                  title={tx.raw("k46")}
                                >
                                  +{pinnedPosts.length - PIN_CHIP_LIMIT}{tx.raw("k47")}</button>
                              }
                            />
                            <PopoverContent align="start" className="w-auto max-w-xs p-2">
                              <div className="flex flex-col gap-1">
                                {pinnedPosts.slice(PIN_CHIP_LIMIT).map((p) => pinnedChip(p, togglePin, tx.en))}
                              </div>
                            </PopoverContent>
                          </Popover>
                        )}
                      </div>
                    )}
                  </div>
                )}

              </div>

              {activeTab === "posts" ? (
                <>
                  {filteredTopicPosts.length === 0 && topicPosts.length > 0 ? (
                    <div className="flex-1 flex flex-col items-center justify-center gap-2 text-center px-6 bg-[var(--bg-soft)]">
                      <p className="text-sm font-semibold">{tx.raw("k48")}</p>
                      <Button variant="outline" size="sm" onClick={() => setFilters(emptyPostFilters)}>{tx.raw("k49")}</Button>
                    </div>
                  ) : isOpenchatTopic(activeTopic) ? (
                    /* Openchat rooms carry their own composer built into the
                       flat message stream (Discord's single bottom bar) —
                       ReportComposer's title/sections/images form doesn't
                       apply here at all, so it's skipped entirely, not just
                       hidden. */
                    <OpenchatFeed topic={activeTopic} topicPosts={filteredTopicPosts} onOpenTask={setOpenTaskId} highlightPostId={highlightPostId} highlightReplyId={highlightReplyId} />
                  ) : (
                    <>
                      <ReportFeed
                        topic={activeTopic}
                        topicPosts={filteredTopicPosts}
                        highlightPostId={highlightPostId}
                        highlightReplyId={highlightReplyId}
                        onOpenTask={setOpenTaskId}
                        topicOf={mergeFrequency ? topicOfPost : undefined}
                        onJumpToTopic={mergeFrequency ? selectView : undefined}
                      />
                      {/* Keyed by room id: right after a refresh the real
                          topic list hasn't loaded from the server yet, so
                          `activeTopic` briefly resolves to a fallback room
                          before snapping to the real deep-linked one once
                          data arrives. Without a key here, React treats
                          that as the same composer instance and only ever
                          updates its `topic` prop — so the draft-recovery
                          logic below (report-composer.tsx's lazy useState
                          reading sessionStorage) only ever ran once, for
                          whichever room was active at that first, wrong
                          moment, and never re-ran for the real room ("พิม
                          ข้อความไว้ในโพสก่อนรีเฟรช...พอรีเฟรชข้อความหาย").
                          The key forces a fresh mount — and a fresh read —
                          whenever the resolved room id actually changes,
                          including this fallback-to-real handoff. */}
                      <RetroSubmitBanner topic={activeTopic} />
                      <ReportComposer key={activeTopic.id} topic={activeTopic} />
                    </>
                  )}
                </>
              ) : activeTab === "notes" ? (
                <NotesTab key={activeTopic.id} topic={activeTopic} />
              ) : (
                <WholeRoom roomId={activeTopic.id} posts={topicPosts}>
                <ReportTopicPanels
                  key={activeTab}
                  tab={activeTab}
                  topic={activeTopic}
                  topicPosts={topicPosts}
                  initialFileFilter={initialFileFilter}
                  statsTop={
                    // สรุปให้ Boss อยู่ในแท็บสรุป ไม่ใช่หัวฟีด (12/11/2569 "ไม่เอาหัวแบบนี้ เดี๋ยวงง") — null ถ้าไม่ใช่ CEO / ห้องไม่ได้ตั้งหัวข้อบังคับ
                    <BossBriefCard
                      key={activeTopic.id}
                      topic={activeTopic}
                      onJumpToPost={(postId) => {
                        setActiveTab("posts");
                        setHighlightReplyId(null);
                        setHighlightPostId(postId);
                        setPostJumpNonce((n) => n + 1);
                      }}
                    />
                  }
                  onOpenPost={(postId) => {
                    setActiveTab("posts");
                    setHighlightReplyId(null);
                    setHighlightPostId(postId);
                    setPostJumpNonce((n) => n + 1);
                  }}
                />
                </WholeRoom>
              )}
            </div>
          ) : (
            <div className="flex-1 bg-white flex flex-col items-center justify-center gap-2 text-[var(--ink-soft)]">
              <MessageSquareText className="h-8 w-8" />
              <p className="text-sm">{tx.raw("k50")}</p>
            </div>
          )}
          </div>
        </div>
      </div>

      {taskSheetUsed && <TaskDetailSheet taskId={openTaskId} onOpenChange={(open) => !open && setOpenTaskId(null)} />}
    </div>
  );
}

/** "ที่ฉันต้องส่ง" — a plain room list instead of a post feed (there's
 * nothing posted yet by definition), one row per room this viewer still owes
 * a report to today, jumping straight into it on click. */
function PendingTopicsPanel({
  entries,
  onJumpToTopic,
  headerRight,
}: {
  entries: { topicId: string; topicName: string; topicColor: string; roundLabels: string[] }[];
  onJumpToTopic: (topicId: string) => void;
  /** Same idea as ReportAllPostsFeed's own headerRight — the "มุมมอง" switcher
   * + back button share this one title row instead of a separate line above it. */
  headerRight?: React.ReactNode;
}) {
  const tx = useFeedUiTx();
  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="shrink-0 px-3 sm:px-5 pt-3.5 pb-2.5 flex items-center gap-2 border-b border-[var(--line)]/60">
        <span className="shrink-0 flex h-8 w-8 items-center justify-center rounded-full bg-amber-50 text-[var(--chart-amber)]">
          <Clock className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] sm:text-[16px] font-semibold leading-tight truncate">{tx.raw("k2")}</h2>
          <p className="hidden sm:block text-xs text-[var(--ink-soft)] leading-tight truncate">{tx.raw("k51")}</p>
        </div>
        {headerRight && <div className="shrink-0 flex items-center gap-1">{headerRight}</div>}
      </div>
      {entries.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 text-center px-6 bg-[var(--bg-soft)]">
          <div className="h-14 w-14 rounded-full bg-[var(--accent)] flex items-center justify-center">
            <Check className="h-6 w-6 text-[var(--brand-green-dark)]" />
          </div>
          <div className="space-y-1">
            <p className="text-sm font-semibold">{tx.raw("k52")}</p>
            <p className="text-xs text-[var(--ink-soft)]">{tx.raw("k53")}</p>
          </div>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto bg-[var(--bg-soft)] p-5 space-y-2">
          {entries.map((e) => (
            <button
              key={e.topicId}
              onClick={() => onJumpToTopic(e.topicId)}
              className="w-full flex items-center gap-3 rounded-xl border border-[var(--line)] bg-white px-4 py-3 text-left hover:border-[var(--brand-green)]/40 hover:bg-[var(--bg-soft)] transition-colors"
            >
              <span
                className="shrink-0 flex h-8 w-8 items-center justify-center rounded-full"
                style={{ backgroundColor: `color-mix(in srgb, ${e.topicColor} 16%, var(--mix-paper, white))`, color: e.topicColor }}
              >
                <Hash className="h-3.5 w-3.5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium truncate">{e.topicName}</p>
                <p className="text-xs text-[var(--ink-soft)] truncate">
                  {/* 1 รอบ (ห้องเก่า/ห้องรอบเดียว) → ข้อความเดิมเป๊ะ. 2+ รอบ → บอกว่ารอบไหนบ้าง แทนคำว่า "ยังไม่ได้ส่งวันนี้" เฉยๆ ที่จะกำกวมว่านับกี่รอบ */}
                  {e.roundLabels.length > 1 ? tx("k54", { p0: String(e.roundLabels.join(", ")) }) : tx.raw("k55")}
                </p>
              </div>
              <span className="shrink-0 text-xs font-medium text-[var(--brand-green-dark)]">{tx.raw("k56")}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const todayStatusMeta = {
  posted: { title: "ส่งแล้ววันนี้", icon: CheckCircle2, iconColor: "var(--brand-green-dark)", iconBg: "bg-[var(--accent)]", empty: "ยังไม่มีใครส่งวันนี้" },
  late: { title: "ส่งช้าวันนี้", icon: Clock, iconColor: "var(--chart-amber)", iconBg: "bg-amber-50", empty: "วันนี้ยังไม่มีใครส่งช้า" },
  missing: { title: "ยังไม่ส่งวันนี้", icon: TriangleAlert, iconColor: "var(--chart-red)", iconBg: "bg-red-50", empty: "ส่งครบทุกคนแล้ววันนี้" },
} as const;

/** Where the header's "ส่งแล้ววันนี้/ส่งช้า/ยังไม่ส่ง" pills (H1) actually
 * link to — the people behind that number, grouped by room, instead of
 * dumping the viewer into the unrelated merged feed. */
function TodayStatusPanel({
  status,
  entries,
  onJumpToTopic,
  onClose,
}: {
  status: "posted" | "late" | "missing";
  entries: TodayStatusEntry[];
  onJumpToTopic: (topicId: string) => void;
  /** This panel replaces the room panel entirely (it's a cross-room view, not
   * "in" any one topic), but nothing in the sidebar changes to show it —
   * without this, the only way out was clicking a sidebar row and hoping
   * it'd stick, which read as broken navigation ("กดเข้าไปแล้วไม่มีให้กด
   * ย้อนกลับ"). */
  onClose: () => void;
}) {
  const tx = useFeedUiTx();
  const meta = todayStatusMeta[status];
  const Icon = meta.icon;
  const byTopic = useMemo(() => {
    const groups = new Map<string, { topicName: string; topicColor: string; rows: TodayStatusEntry[] }>();
    for (const e of entries) {
      const g = groups.get(e.topicId) ?? { topicName: e.topicName, topicColor: e.topicColor, rows: [] };
      g.rows.push(e);
      groups.set(e.topicId, g);
    }
    return [...groups.entries()];
  }, [entries]);
  const uniquePeopleCount = useMemo(() => new Set(entries.map((e) => e.userId)).size, [entries]);

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className={cn("shrink-0 px-3 pt-3.5 pb-2.5 flex items-center gap-2.5 border-b border-[var(--line)]/60")}>
        <button
          onClick={onClose}
          aria-label={tx.raw("k57")}
          title={tx.raw("k57")}
          className="shrink-0 h-8 w-8 flex items-center justify-center rounded-full text-[var(--ink-soft)] hover:bg-[var(--bg-soft)] hover:text-[var(--ink)] transition-colors"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
        <span className={cn("shrink-0 flex h-8 w-8 items-center justify-center rounded-full", meta.iconBg)} style={{ color: meta.iconColor }}>
          <Icon className="h-4 w-4" />
        </span>
        <div>
          <h2 className="text-[16px] font-semibold leading-tight">{tx.label(meta.title)}</h2>
          <p className="text-xs text-[var(--ink-soft)] leading-tight">
            {/* Phase 1.1: entries.length is per (person, round) — a room with
                2 rounds counts the same person twice. Say "รายการ" (items),
                not "คน" (people), whenever that's not the same number, so
                "4 รายการ" for 2 people × 2 rounds doesn't read as 4 people. */}
            {uniquePeopleCount === entries.length ? tx("k58", { p0: String(entries.length) }) : tx("k59", { p0: String(entries.length), p1: String(uniquePeopleCount) })}{tx.raw("k60")}</p>
        </div>
      </div>
      {entries.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 text-center px-6 bg-[var(--bg-soft)]">
          <div className={cn("h-14 w-14 rounded-full flex items-center justify-center", meta.iconBg)} style={{ color: meta.iconColor }}>
            <Icon className="h-6 w-6" />
          </div>
          <p className="text-sm font-semibold">{tx.label(meta.empty)}</p>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto bg-[var(--bg-soft)] p-5 space-y-4">
          {byTopic.map(([topicId, group]) => (
            <div key={topicId} className="rounded-xl border border-[var(--line)] bg-white overflow-hidden">
              <button
                onClick={() => onJumpToTopic(topicId)}
                className="w-full flex items-center gap-2 px-4 py-2.5 text-left border-b border-[var(--line)] bg-[var(--bg-soft)] hover:bg-[var(--accent)] transition-colors"
              >
                <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: group.topicColor }} aria-hidden />
                <span className="flex-1 text-xs font-semibold truncate">{group.topicName}</span>
                <span className="shrink-0 text-[11px] font-medium text-[var(--brand-green-dark)]">{tx.raw("k56")}</span>
              </button>
              <div className="divide-y divide-[var(--line)]">
                {group.rows.map((r) => (
                  // Phase 1.1: one row per (person, round) — a 2-round room
                  // can list the same person twice (e.g. missing both), so
                  // the key needs roundId too, and the round label is what
                  // actually tells those two rows apart.
                  <div key={`${r.userId}-${r.roundId}`} className="flex items-center gap-2.5 px-4 py-2">
                    <Avatar className="h-6 w-6 shrink-0">
                      <AvatarFallback className="text-[10px] bg-[var(--accent)] text-[var(--brand-green-dark)]">{r.userAvatar}</AvatarFallback>
                    </Avatar>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium truncate">{r.userName}</p>
                      {/* roundTime alongside roundLabel — two rounds named
                          the same generic "รอบส่ง" (the placeholder text no
                          one bothered to rename) would otherwise render as
                          two identical-looking rows for the same person, and
                          read as a duplicate/bug instead of two real rounds. */}
                      <p className="text-[11px] text-[var(--ink-soft)] truncate">{r.roundLabel} · {r.roundTime}</p>
                    </div>
                    <span className="text-xs text-[var(--ink-soft)] shrink-0">{r.departmentName}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
