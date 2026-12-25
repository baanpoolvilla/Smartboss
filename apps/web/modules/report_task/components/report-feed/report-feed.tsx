"use client";

import { useDismissKeyboardOnDrag } from "@/lib/dismiss-keyboard-on-drag";
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ReportCard } from "@/modules/report_task/components/report-feed/report-card";
import { DaySeparator } from "@/modules/report_task/components/report-feed/report-day-separator";
import { NewMessagesDivider } from "@/modules/report_task/components/report-feed/report-new-divider";
import { useIdentityStore } from "@/modules/report_task/store/identity-store";
import { reportDayLabel } from "@/modules/report_task/components/report-feed/report-day-label";
import type { ReportPost, ReportTopic } from "@/modules/report_task/store/report-feed-store";
import { answeredAfter, unreadSnapshot, type UnreadSnapshot } from "@/modules/report_task/lib/report-unread";
import { useOpenAtUnread } from "@/modules/report_task/lib/use-open-at-unread";
import { useScrollToLinked } from "@/modules/report_task/lib/use-scroll-to-linked";
import { groupByDay } from "@/modules/report_task/lib/format";
import { LightPostRow, useFeedBodies } from "@/modules/report_task/components/shared/feed-window-sync";
import { ArrowDown, ArrowUp, MessageSquareText, MessagesSquare } from "lucide-react";
import { useReportFeedTx } from "@/lib/area-tx/report-feed";

const NEAR_BOTTOM_PX = 120;

/**
 * เรนเดอร์ทีละชุดแทนการกางทั้งห้องรวดเดียว — เริ่มที่ชุดล่าสุด แล้วต่อชุดเก่า
 * ให้เองตอนเลื่อนขึ้นใกล้ยอด (แบบฟีดโซเชียล) ไม่มีปุ่มให้กด
 *
 * ที่มา: ห้องรวมหลังย้ายข้อมูล (สรุปงาน-รวมห้องรายงาน 2026-09-23) มีโพสต์
 * 230+ อันในห้องเดียว จากเดิมห้องละ 20-78 อัน การ์ดแต่ละใบไม่ได้แค่วาด — มัน
 * คิดรอบส่ง/ตรงเวลา-สาย/แท็ก/ความคิดเห็น ของตัวเองทุกใบ พอคูณ 230 ใบตอนเปิด
 * ห้อง หน้าเลยค้างไปครู่หนึ่ง ("เปิดมาหน้า daily แล้วมันค้างไปแปปนึง")
 */
const PAGE_SIZE = 25;
/** เลื่อนขึ้นใกล้ยอดแค่ไหนถึงต่อชุดถัดไป — เผื่อไว้พอให้ต่อทันก่อนถึงยอดจริง */
const LOAD_OLDER_PX = 400;

/** Scrollable post timeline for the active topic — Teams-style: chronological,
 * oldest at the top and new posts pushed in at the bottom (never reordered by
 * reply activity — a post you're actively replying to must stay put, not jump
 * to the top and yank everyone's scroll position around). Jumps to the newest
 * post on topic switch or when already at the bottom, otherwise surfaces a
 * "jump to latest" affordance instead of forcing the scroll position. */
export function ReportFeed({
  topic,
  topicPosts,
  highlightPostId,
  highlightReplyId,
  onOpenTask,
  topicOf,
  onJumpToTopic,
}: {
  topic: ReportTopic;
  topicPosts: ReportPost[];
  highlightPostId: string | null;
  highlightReplyId?: string | null;
  onOpenTask?: (taskId: string) => void;
  /** ห้องรวม (Daily-report/Weekly-report/Monthly-report — ดู
   * mergedReportRoomFrequency) เท่านั้นที่ส่งมา: โพสต์ในฟีดมาจากหลายห้องปนกัน
   * แต่ละการ์ดจึงต้องได้ "ห้องต้นทางของตัวเอง" ไม่ใช่ห้องที่เปิดอยู่ — ตรรกะ
   * รอบส่ง/ตรงเวลา/สาย/จำนวนรูปขั้นต่ำ ทั้งหมดอ่านจาก topic ที่ส่งเข้า
   * ReportCard ถ้าใช้ห้องรวม (ซึ่งไม่มีรอบของตัวเอง) ตัดสินแทนห้องต้นทาง
   * ป้ายพวกนั้นจะผิดหมด ห้องปกติไม่ส่ง prop นี้ = พฤติกรรมเดิมเป๊ะ */
  topicOf?: (post: ReportPost) => ReportTopic | undefined;
  /** คู่กับ topicOf — ทำให้การ์ดของโพสต์ที่มาจากห้องอื่นมีป้ายชื่อห้องต้นทาง กดแล้วเด้งไปห้องนั้นจริง */
  onJumpToTopic?: (topicId: string) => void;
}) {
  const tx = useReportFeedTx();
  const scrollRef = useRef<HTMLDivElement>(null);
  // เลื่อนฟีดแล้วคีย์บอร์ดหุบลง (แบบ Discord) — เหมือนห้องแชท/ความคิดเห็นในงาน
  const dismissKeyboard = useDismissKeyboardOnDrag();
  const [showJumpToLatest, setShowJumpToLatest] = useState(false);
  const viewingAsUserId = useIdentityStore((s) => s.viewingAsUserId);

  // "ข้อความใหม่" divider position, frozen per room. Opening a room marks it
  // read (page.tsx effect) which clears unreadFor almost immediately, so we
  // capture the id of the first still-unread post on the very first render for
  // this room — captured during render, before that read-clearing effect runs
  // — and keep the line there until the room changes. null = nothing was
  // unread when you arrived, so no line shows.
  //
  // เก็บเป็น state แล้วปรับระหว่างเรนเดอร์ (แพตเทิร์น "state ที่รีเซ็ตเมื่อ prop
  // เปลี่ยน" ของ React) แทน ref — ได้จังหวะเดียวกันเป๊ะ แต่ค่าถูกอ่านได้อย่าง
  // ปลอดภัยระหว่างเรนเดอร์ ซึ่งจำเป็นเพราะตัวคำนวณหน้าต่างด้านล่างต้องใช้ค่านี้
  // ห้องรวมดูเฉพาะโพสต์ของห้องนี้เอง — เปิดห้องรวมไม่ได้นับว่าอ่านห้องต้นทาง ของค้างเก่าจะพาย้อนไปไกลทุกครั้ง
  const snapshot = () => unreadSnapshot(topicPosts.filter((p) => p.topicId === topic.id), viewingAsUserId);
  // "ตอบกลับใหม่ในโพสต์เก่า" — คอมเมนต์ที่คนอื่นตอบในโพสต์ (มักอยู่ไกลขึ้นไปข้างบน และเธรดพับไว้)
  // ไม่มีอะไรบอกเลย ต้องไล่ดูเวลาเอาเอง จดไว้ตอนเปิดห้องเหมือนเส้น "ข้อความใหม่" (เปิดห้องแล้ว
  // unreadFor ถูกล้างเกือบทันที) + คอมเมนต์ที่ไม่อยู่ในชุดที่เห็นตอนเปิดห้อง = เข้ามาระหว่างเปิดค้างไว้
  const unreadReplyIds = () =>
    topicPosts.flatMap((p) =>
      p.replies.filter((r) => r.authorId !== viewingAsUserId && (r.unreadFor ?? []).includes(viewingAsUserId)).map((r) => r.id)
    );
  const allReplyIds = () => new Set(topicPosts.flatMap((p) => p.replies.map((r) => r.id)));
  const [divider, setDivider] = useState<{
    topicId: string;
    unread: UnreadSnapshot;
    /** เปิดจากลิงก์/แจ้งเตือน — ไปที่โพสต์นั้นแทน */
    linked: boolean;
    unreadReplies: string[];
    knownReplies: Set<string>;
  }>(() => ({
    topicId: topic.id,
    unread: snapshot(),
    linked: !!highlightPostId,
    unreadReplies: unreadReplyIds(),
    knownReplies: allReplyIds(),
  }));
  let replySnapshot = divider;
  if (divider.topicId !== topic.id) {
    const next = { topicId: topic.id, unread: snapshot(), linked: !!highlightPostId, unreadReplies: unreadReplyIds(), knownReplies: allReplyIds() };
    replySnapshot = next;
    // ใช้ค่าใหม่ในเรนเดอร์นี้เลย ไม่รอรอบถัดไป กันเส้นวางผิดที่ชั่วขณะ
    setDivider(next);
  }
  const { unread, linked } = replySnapshot;
  // NEW มีที่เดียวในห้อง
  const marker = unread.first && !answeredAfter(topicPosts, unread.first, viewingAsUserId) ? unread.first : null;
  // เธรดที่มีคำตอบใหม่กางให้เลย อ่านไล่ลงมาต่อเนื่องได้ (ไกลเกินหน้าต่างไม่กาง ใช้ปุ่มข้างบน)
  const firstAt = unread.first ? unread.targets.indexOf(unread.first) : -1;
  const reading = firstAt < 0 ? [] : unread.targets.slice(firstAt);
  const readingPosts = new Set(reading.map((t) => t.postId));
  const openThreads = new Set(reading.filter((t) => topicPosts.find((p) => p.id === t.postId)?.replies.some((r) => unread.unreadIds.has(r.id))).map((t) => t.postId));
  // คอมเมนต์ที่กดไปดูแล้วจากปุ่มนี้ (id ของคนละห้องไม่ชนกัน ไม่ต้องล้างตอนเปลี่ยนห้อง)
  const [visitedReplies, setVisitedReplies] = useState<Set<string>>(() => new Set());
  const [replyJump, setReplyJump] = useState<{ postId: string; replyId: string } | null>(null);
  const snapshotUnread = new Set(replySnapshot.unreadReplies);
  // เรียงโพสต์เก่า → ใหม่ (ลำดับของ topicPosts) — โพสต์ละ 1 จุด ชี้คอมเมนต์ใหม่อันแรกของโพสต์นั้น
  const newReplyTargets = topicPosts.flatMap((p) => {
    const fresh = p.replies.filter(
      (r) =>
        r.authorId !== viewingAsUserId &&
        !visitedReplies.has(r.id) &&
        // เปิดมาที่จุดแรกแล้ว เลื่อนลงไปเจอเอง ไม่ต้องมีปุ่มเตือนซ้ำ
        ((snapshotUnread.has(r.id) && (linked || !readingPosts.has(p.id))) || !replySnapshot.knownReplies.has(r.id))
    );
    return fresh.length > 0 ? [{ postId: p.id, replyIds: fresh.map((r) => r.id) }] : [];
  });
  function jumpToNextNewReply() {
    const target = newReplyTargets[0];
    if (!target) return;
    setVisitedReplies((prev) => new Set([...prev, ...target.replyIds]));
    setReplyJump({ postId: target.postId, replyId: target.replyIds[0]! });
  }

  // จำนวนโพสต์ "ล่าสุด" ที่กางอยู่ตอนนี้ — เริ่มชุดเดียว แล้วโตทีละชุดเมื่อเลื่อนขึ้น
  // รีเซ็ตตอนสลับห้องด้วยการปรับ state ระหว่างเรนเดอร์ (แพตเทิร์นที่ React แนะนำ
  // สำหรับ "state ที่ต้องรีเซ็ตเมื่อ prop เปลี่ยน") ไม่ใช้ effect เพราะ effect จะ
  // วาดชุดเก่าของห้องก่อนหน้าทิ้งไปหนึ่งเฟรมก่อนรีเซ็ต
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [countedTopicId, setCountedTopicId] = useState(topic.id);
  const [countedLength, setCountedLength] = useState(topicPosts.length);
  // FEED_WINDOW: เลื่อนถึงยอดแล้วรอเนื้อหาชุดเก่ากว่า · ห้องที่เนื้อหาชุดแรกมาครบแล้ว
  const [olderWanted, setOlderWanted] = useState(false);
  const [openedFor, setOpenedFor] = useState<string | null>(null);

  if (countedTopicId !== topic.id) {
    setOlderWanted(false);
    setCountedTopicId(topic.id);
    setCountedLength(topicPosts.length);
    setVisibleCount(PAGE_SIZE);
  } else if (topicPosts.length !== countedLength) {
    // โพสต์ใหม่เข้ามาระหว่างเปิดห้องค้างไว้ — หน้าต่างนับจาก "ท้ายลิสต์" ถ้าไม่
    // ขยายตาม ขอบบนจะเลื่อนตามไปด้วย แล้วโพสต์เก่าสุดที่กำลังอ่านค้างอยู่จะหลุด
    // หายไปจากจอกลางคัน
    if (topicPosts.length > countedLength) setVisibleCount((c) => c + (topicPosts.length - countedLength));
    setCountedLength(topicPosts.length);
  }

  // ต้องกางให้ถึง 2 จุดนี้เสมอ ไม่งั้นฟีเจอร์เดิมพัง:
  //  - โพสต์ที่ลิงก์ชี้มาตรง ๆ (ปุ่ม "คัดลอกลิงก์"/แจ้งเตือน) ไม่งั้นกดแล้วไม่เจอ
  //  - เส้น "ข้อความใหม่" ไม่งั้นห้องที่ค้างอ่านไว้เยอะ ๆ จะไม่เห็นเส้นเลย
  // ขยาย visibleCount จริง ๆ ไม่ใช่แค่คำนวณชั่วคราว เพราะ highlightPostId ถูก
  // ล้างทิ้งหลัง 2.5 วิ (ดู page.tsx) ถ้าเป็นค่าชั่วคราว หน้าต่างจะหดกลับแล้ว
  // โพสต์ที่เพิ่งกระโดดไปหาก็หายวับไปต่อหน้า
  const reachOf = (postId: string | null | undefined) => {
    if (!postId) return 0;
    const i = topicPosts.findIndex((p) => p.id === postId);
    return i >= 0 ? topicPosts.length - i : 0;
  };
  const mustReach = Math.max(reachOf(highlightPostId), reachOf(unread.first?.postId), reachOf(replyJump?.postId));
  if (mustReach > visibleCount) setVisibleCount(mustReach);

  const shownCount = Math.min(topicPosts.length, visibleCount);
  const olderCount = topicPosts.length - shownCount;
  const visiblePosts = olderCount > 0 ? topicPosts.slice(olderCount) : topicPosts;
  // FEED_WINDOW: เนื้อหาโหลดเฉพาะชุดที่กาง (+ ชุดเก่ากว่าเมื่อเลื่อนถึงยอด) · ปิดสวิตช์ = ไม่มีโพสต์ย่อ ไม่ทำอะไร
  const nextOlder = topicPosts.slice(Math.max(0, olderCount - PAGE_SIZE), olderCount);
  const nextOlderReady = !nextOlder.some((p) => p.light);
  useFeedBodies(olderWanted ? [...visiblePosts, ...nextOlder] : visiblePosts);
  const bodiesReady = !visiblePosts.some((p) => p.light);
  if (bodiesReady && openedFor !== topic.id) setOpenedFor(topic.id);
  // ยังไม่เคยได้เนื้อหาชุดแรกของห้องนี้ — โชว์โครงรอเฉย ๆ แทนรายการจริง การ์ดสูงไม่เท่าโครง ถ้าสลับทีละใบจอจะกระโดด (CLS)
  const opening = !bodiesReady && openedFor !== topic.id;
  const openKey = opening ? `${topic.id}:loading` : topic.id;

  // ต่อชุดเก่าแล้วเนื้อหาด้านบนงอกขึ้นมา ถ้าไม่ทำอะไรหน้าจะกระโดด — จำ "ระยะ
  // ห่างจากก้นฟีด" ไว้ก่อนต่อ แล้วเลื่อนกลับมาที่ระยะเดิมหลังวาดเสร็จ สายตา
  // จึงค้างอยู่ที่โพสต์เดิมเป๊ะ
  const anchorFromBottomRef = useRef<number | null>(null);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    const anchor = anchorFromBottomRef.current;
    if (!el || anchor == null) return;
    el.scrollTop = el.scrollHeight - anchor;
    anchorFromBottomRef.current = null;
  }, [visibleCount]);

  // เนื้อหาชุดแรกมาถึงแล้วค่อยจัดตำแหน่งอีกรอบ (ความสูงเปลี่ยน)
  useOpenAtUnread(scrollRef, openKey, linked);
  // เปิดมาไม่ใช่ล่างสุด → มีปุ่มลงไปล่าสุดให้ (เลื่อนถึงล่างแล้วหายเอง)
  useEffect(() => {
    const el = scrollRef.current;
    setShowJumpToLatest(!!el && el.scrollHeight - el.scrollTop - el.clientHeight >= NEAR_BOTTOM_PX);
  }, [openKey]);

  const prevCount = useRef(topicPosts.length);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const grew = topicPosts.length > prevCount.current;
    prevCount.current = topicPosts.length;
    if (!grew) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_PX;
    if (nearBottom) {
      el.scrollTop = el.scrollHeight;
    } else {
      setShowJumpToLatest(true);
    }
  }, [topicPosts.length]);
  // เปิดจากแจ้งเตือน/ลิงก์ — โพสต์อาจยังไม่ sync มา ต้องรอ (อยู่หลัง effect ข้างบน ไม่ให้โดนดึงลงล่างทับ)
  useScrollToLinked(scrollRef, topic.id, highlightPostId, highlightReplyId);

  function handleScroll() {
    const el = scrollRef.current;
    if (!el || opening) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_PX;
    if (nearBottom) setShowJumpToLatest(false);
    // ใกล้ยอดแล้วและยังมีของเก่าเหลือ → ต่อชุดถัดไปให้เอง (anchorFromBottomRef
    // ทำให้จอไม่กระโดด ดู useLayoutEffect ข้างบน) กันยิงซ้ำด้วย anchor ที่ยัง
    // ไม่ถูกเคลียร์ ระหว่างที่ชุดก่อนหน้ายังวาดไม่เสร็จ
    if (el.scrollTop < LOAD_OLDER_PX && olderCount > 0 && anchorFromBottomRef.current == null) {
      if (!nextOlderReady) {
        setOlderWanted(true); // เนื้อหามาแล้ว effect ด้านล่างต่อให้เอง
        return;
      }
      setOlderWanted(false);
      anchorFromBottomRef.current = el.scrollHeight - el.scrollTop;
      setVisibleCount((n) => n + PAGE_SIZE);
    }
  }

  useEffect(() => {
    if (olderWanted && nextOlderReady) handleScroll();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- ต่อชุดเก่าครั้งเดียวตอนเนื้อหามาครบ
  }, [olderWanted, nextOlderReady]);

  function jumpToLatest() {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    setShowJumpToLatest(false);
  }

  return (
    <div className="relative flex-1 flex flex-col min-h-0">
      {/* Round 3: back to a tinted ground behind white post cards — asked for
          explicitly ("กรอบของใครของมันแยกให้ชัดเจน...แบบ thread") after the
          flat single-surface pass (see git history) still read as one
          undifferentiated column. A bordered card needs something to
          contrast against, which flattening this to plain white specifically
          removed. */}
      <div ref={scrollRef} onScroll={handleScroll} {...dismissKeyboard} className="flex-1 overflow-y-auto bg-[var(--bg-soft)] py-3 scroll-pt-4 [--sticky-top:-0.75rem]">
        {topicPosts.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center gap-3 text-center px-6">
            <div
              className="h-14 w-14 rounded-full flex items-center justify-center"
              style={{ backgroundColor: `color-mix(in srgb, ${topic.color} 14%, var(--mix-paper, white))` }}
            >
              <MessageSquareText className="h-6 w-6" style={{ color: topic.color }} />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-semibold">{tx.raw("k240")}</p>
              <p className="text-xs text-[var(--ink-soft)]">{tx.raw("k241")}</p>
            </div>
          </div>
        ) : opening ? (
          <div key="opening" className="space-y-3 px-2 sm:px-3">
            {[0, 1, 2, 3, 4].map((i) => (
              <LightPostRow key={i} />
            ))}
          </div>
        ) : (
          // Not capped in here — the reading-width constraint now lives one
          // level up, in page.tsx, wrapping the whole room column (header +
          // tabs + this feed + the composer) as a single centered unit
          // instead of just this post list on its own. That's the fix for
          // why a max-width tried at this level specifically got reverted
          // twice before: capping only the feed left the header still
          // full-width above it, plus no mx-auto meant the leftover space
          // sat one-sided instead of split evenly ("แสดงให้เต็มกรอบสิ").
          // space-y-6 between day groups, space-y-3 between the cards inside
          // one — each post is now its own bordered card (see ReportCard),
          // so the gap between them has to be real whitespace, not just a
          // border each card leans on.
          <div key="list" className="space-y-6 px-2 sm:px-3">
            {olderCount > 0 && (
              // ตัวบอกว่ายังมีของเก่าอยู่ข้างบน — เลื่อนขึ้นต่ออีกนิดแล้วมันต่อให้เอง
              <p className="py-2 text-center text-xs text-[var(--ink-soft)]">{tx.raw("k242")}{olderCount}{tx.raw("k243")}</p>
            )}
            {groupByDay(visiblePosts, (p) => p.createdAt, tx.en).map((group) => (
              <div key={group.key} className="space-y-3">
                <DaySeparator label={reportDayLabel(group.label, tx.en)} />
                {group.items.map((p) => {
                  const postTopic = topicOf?.(p) ?? topic;
                  const fromAnotherRoom = postTopic.id !== topic.id;
                  return (
                    <Fragment key={p.id}>
                      {marker?.postId === p.id && marker.replyId === null && (
                        <div data-unread-marker>
                          <NewMessagesDivider />
                        </div>
                      )}
                      {p.light ? <LightPostRow /> : <ReportCard
                        post={p}
                        priorityImages={visiblePosts.indexOf(p) >= visiblePosts.length - 2}
                        topic={postTopic}
                        highlighted={p.id === highlightPostId}
                        // ปุ่ม "ตอบกลับใหม่ในโพสต์เก่า" — กางเธรด เลื่อนไปหาคอมเมนต์ แล้วกะพริบ (กลไกเดียวกับลิงก์ ?reply=)
                        highlightReplyId={replyJump && replyJump.postId === p.id ? replyJump.replyId : highlightReplyId}
                        onOpenTask={onOpenTask}
                        newBeforeReplyId={marker?.postId === p.id ? marker.replyId : null}
                        openReplies={openThreads.has(p.id)}
                        topicBadge={
                          fromAnotherRoom && onJumpToTopic
                            ? { label: postTopic.name, onClick: () => onJumpToTopic(postTopic.id) }
                            : undefined
                        }
                      />}
                    </Fragment>
                  );
                })}
              </div>
            ))}
          </div>
        )}
      </div>

      {newReplyTargets.length > 0 && (
        <button
          type="button"
          onClick={jumpToNextNewReply}
          // แดงอ่อน (เดิมเขียวเข้ม) — แจ้งเตือนในหน้ารายงานเป็นสีแดงชุดเดียวกันหมด (ผู้ใช้ขอ 20/10/2569)
          className="absolute top-3 left-1/2 z-10 -translate-x-1/2 flex max-w-[calc(100%-1.5rem)] cursor-pointer items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-semibold text-red-700 shadow-[0_4px_14px_rgba(220,38,38,0.18)] transition-all hover:scale-[1.03] hover:bg-red-100 active:scale-95"
          title={tx.raw("k244")}
        >
          <MessagesSquare className="h-4 w-4 shrink-0" />
          <span className="truncate">{tx.raw("k245")}</span>
          <span className="shrink-0 rounded-full bg-[#dc2626] px-1.5 text-white tabular-nums">{newReplyTargets.length}</span>
          <ArrowUp className="h-3.5 w-3.5 shrink-0" />
        </button>
      )}

      {showJumpToLatest && (
        <button
          onClick={jumpToLatest}
          className="absolute bottom-4 left-1/2 -translate-x-1/2 flex items-center gap-1.5 rounded-full bg-[var(--ink)] text-white text-xs font-medium px-3 py-1.5 shadow-lg hover:opacity-90"
        >
          <ArrowDown className="h-3.5 w-3.5" />{tx.raw("k246")}</button>
      )}
    </div>
  );
}
