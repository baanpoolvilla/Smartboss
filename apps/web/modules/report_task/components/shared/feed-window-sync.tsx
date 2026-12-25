"use client";

import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { labelNow } from "@/lib/area-tx/core";

import { realtimeStatus, subscribeRealtime } from "@/lib/realtime-client";
import { registerSyncProbe } from "@/lib/unsaved-work";
import { FeedSync, type FeedSlice, type FeedSyncIo } from "@/modules/report_task/lib/feed-sync";
import { FEED_LISTS } from "@/modules/report_task/lib/feed-window";
import { isServerSyncHeld } from "@/modules/report_task/lib/sync-pause";
import { handOverStore } from "./server-store-sync";
import { normalizeReportFeedSlice, useReportFeedStore, type ReportPost } from "@/modules/report_task/store/report-feed-store";

/**
 * ฟีดรายงานแบบโหลดเนื้อหาเฉพาะโพสต์ที่เลื่อนไปถึง (TOR แถว 153) — ใช้แทน ServerStoreSync ของ report-feed เมื่อ FEED_WINDOW=1
 * กติกาการรวม/บันทึกอยู่ใน lib/feed-sync.ts · ไฟล์นี้ต่อกับ store, realtime และหน้าจอเท่านั้น
 */

const URL_BASE = "/api/report-task/feed-window";
const FULL_URL = "/api/report-task/store/report-feed";
const POLL_MS = 4000;
const REALTIME_FALLBACK_MS = 60_000;
const RETRY_LOAD_MS = 5000;

const io: Omit<FeedSyncIo, "switchedOff"> = {
  full: (init) => fetch(FULL_URL, { cache: "no-store", ...init }),
  request: (query, init) => fetch(`${URL_BASE}${query}`, { cache: "no-store", ...init }),
  read: () => useReportFeedStore.getState() as unknown as FeedSlice,
  write: (slice) => useReportFeedStore.setState({ ...(slice as unknown as Pick<ReturnType<typeof useReportFeedStore.getState>, "topics" | "posts" | "albums" | "pinnedLinks" | "submitterGroups">), loaded: true }),
  normalize: (raw) => normalizeReportFeedSlice(raw as Parameters<typeof normalizeReportFeedSlice>[0]) as unknown as FeedSlice,
  held: isServerSyncHeld,
  // ข้อความเดียวกับ ServerStoreSync
  tell(what, detail) {
    if (what === "load-failed") toast.error(labelNow("โหลดข้อมูลไม่สำเร็จ (report-feed) ลองรีเฟรชหน้า"), { id: "storesync-load-report-feed" });
    if (what === "save-retrying")
      toast.error(labelNow("ยังบันทึกไม่สำเร็จ — ระบบกำลังลองใหม่ให้อัตโนมัติ อย่าเพิ่งปิดหน้านี้"), { id: "storesync-retrying-report-feed", duration: 60_000 });
    if (what === "save-recovered") toast.success(labelNow("บันทึกเรียบร้อยแล้ว"), { id: "storesync-retrying-report-feed", duration: 3000 });
    if (what === "too-large")
      toast.error(labelNow("ข้อมูลใหญ่เกินกว่าที่บันทึกได้ — แจ้งผู้ดูแลระบบ (การเปลี่ยนแปลงล่าสุดไม่ถูกบันทึก)"), { id: "storesync-save-error-report-feed" });
    if (what === "rejected")
      toast.error(detail ? `${labelNow(detail)} ${labelNow("(ยังไม่ได้บันทึก)")}` : labelNow("บันทึกข้อมูลไม่สำเร็จ กำลังโหลดข้อมูลล่าสุดกลับมา"), {
        id: "storesync-save-error-report-feed",
        duration: detail ? 10_000 : undefined,
      });
  },
};

/** อยู่ข้ามการเปลี่ยนหน้าในแอป (กลับเข้ามาถามเฉพาะส่วนต่าง) · คนละบริษัท/คนละคน = คนละชุด */
let engine: { scope: string; sync: FeedSync } | null = null;
let active: FeedSync | null = null;

/** ตัวที่ mount อยู่ — เปลี่ยนไปใช้ตัวซิงก์แบบเดิม */
let switchToFallback: (() => void) | null = null;

function syncFor(scope: string): FeedSync {
  if (engine?.scope !== scope) {
    const sync: FeedSync = new FeedSync({
      ...io,
      switchedOff(version, slice) {
        const onScreen = active === sync;
        if (engine?.sync === sync) engine = null;
        handOverStore("report-feed", version, slice, onScreen);
        if (onScreen) switchToFallback?.();
      },
    });
    engine = { scope, sync };
  }
  return engine.sync;
}

/** ขอเนื้อหาของโพสต์ย่อที่กำลังจะแสดง — โพสต์เต็มไม่ทำอะไร (ปิดสวิตช์ = ไม่มีโพสต์ย่อ) */
export function useFeedBodies(posts: readonly ReportPost[]) {
  const ids = posts.filter((p) => p.light).map((p) => p.id).join(",");
  useEffect(() => {
    if (ids) active?.want(ids.split(","));
  }, [ids]);
}

/** แท็บที่ต้องใช้เนื้อหาทั้งห้อง (ไฟล์/อัลบั้ม/สรุป) — รอครบครั้งแรกแล้วค่อยแสดง โพสต์ที่มาทีหลังไม่ทำให้หน้าหายไป */
export function WholeRoom({ roomId, posts, children }: { roomId: string; posts: readonly ReportPost[]; children: ReactNode }) {
  useFeedBodies(posts);
  const complete = !posts.some((p) => p.light);
  const [readyFor, setReadyFor] = useState<string | null>(null);
  if (complete && readyFor !== roomId) setReadyFor(roomId);
  return complete || readyFor === roomId ? <>{children}</> : <div className="flex-1 animate-pulse bg-[var(--bg-soft)]" aria-busy="true" data-testid="feed-room-loading" />;
}

/** ที่ว่างของโพสต์ที่เนื้อหากำลังมา — ไม่ใส่ id ของโพสต์ ลิงก์ที่ชี้มาจะได้รอการ์ดจริง */
export function LightPostRow() {
  return <div className="h-28 animate-pulse rounded-xl border border-[var(--line)] bg-white" aria-busy="true" data-testid="feed-post-loading" />;
}

export function FeedWindowSync({ scope, fallback }: { scope: string; fallback: ReactNode }) {
  const [unsupported, setUnsupported] = useState(false);

  useEffect(() => {
    if (unsupported) return;
    let gone = false;
    let retry: ReturnType<typeof setTimeout> | null = null;
    const sync = syncFor(scope);
    active = sync;
    switchToFallback = () => setUnsupported(true);
    if (!sync.loaded) useReportFeedStore.setState({ loaded: false });

    const start = async () => {
      const result = await sync.attach();
      if (gone) return;
      if (result === "failed") retry = setTimeout(() => void start(), RETRY_LOAD_MS);
      if (result === "unsupported") {
        engine = null;
        setUnsupported(true);
      }
    };
    void start();

    const unprobe = registerSyncProbe("report-feed", () => sync.pending);
    const unsub = useReportFeedStore.subscribe((state, prev) => {
      if (!sync.applying && FEED_LISTS.some((k) => state[k] !== prev[k])) sync.touched();
    });

    const canPull = () => sync.loaded && !sync.pending && !isServerSyncHeld() && document.visibilityState !== "hidden";
    const pullOrWait = () => (canPull() ? void sync.pull() : sync.markBehind());
    const offRealtime = subscribeRealtime((event) => {
      if (event.type === "realtime.reconnected") return pullOrWait();
      if (event.type !== "store.changed" || event.key !== "report-feed") return;
      if (typeof event.version === "number" && sync.version !== null && event.version <= sync.version) return;
      pullOrWait();
    });
    const onVisible = () => {
      if (sync.missed && canPull()) void sync.pull();
    };
    document.addEventListener("visibilitychange", onVisible);
    const poll = setInterval(() => {
      if (!canPull()) return;
      const every = realtimeStatus() === "open" ? REALTIME_FALLBACK_MS : POLL_MS;
      if (sync.missed || Date.now() - sync.lastPull >= every) void sync.pull();
    }, POLL_MS);

    const onPageHide = () => {
      const body = sync.unloadBody();
      if (!body) return;
      try {
        void fetch(sync.off ? FULL_URL : URL_BASE, { method: "PUT", headers: { "Content-Type": "application/json" }, body, keepalive: true }).catch(() => undefined);
      } catch {
        /* ปิดหน้าอยู่ ทำได้เท่านี้ */
      }
    };
    window.addEventListener("pagehide", onPageHide);

    return () => {
      gone = true;
      if (retry) clearTimeout(retry);
      unprobe();
      unsub();
      offRealtime();
      document.removeEventListener("visibilitychange", onVisible);
      clearInterval(poll);
      window.removeEventListener("pagehide", onPageHide);
      sync.detach();
      if (active === sync) {
        active = null;
        switchToFallback = null;
      }
      // โพสต์ย่อห้ามค้างใน store ให้ตัวซิงก์แบบเดิมของหน้าอื่น (ปฏิทิน HR) เห็นว่าเป็นของจริง
      // ส่งมอบแล้ว = ใน store เป็นฟีดเต็ม ตัวแบบเดิมใช้ต่อได้เลย
      if (!sync.handedOver) useReportFeedStore.setState({ posts: [], loaded: false });
    };
  }, [scope, unsupported]);

  return unsupported ? <>{fallback}</> : null;
}
