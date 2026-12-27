"use client";

import { useEffect, useRef } from "react";
import { batchRead, batchVersion } from "@/modules/report_task/lib/store-batch";
import { assembleFeed } from "@/modules/report_task/lib/feed-parts";
import { applyDelta, diffSlice, type StoreDelta } from "@/modules/report_task/lib/store-delta";
import { toast } from "sonner";
import type { StoreApi, UseBoundStore } from "zustand";
import type { StoreKey } from "@/modules/report_task/lib/db/store-registry";
import { isServerSyncHeld } from "@/modules/report_task/lib/sync-pause";
import { realtimeStatus, subscribeRealtime } from "@/lib/realtime-client";
import { registerSyncProbe } from "@/lib/unsaved-work";
import { mergeThreeWay } from "./store-merge";
import { useMoreUiTx } from "@/lib/area-tx/more-ui";

type AnyStore<T> = UseBoundStore<StoreApi<T>>;

/** Default for `pollMs` when a caller doesn't pass one — matches the old
 * always-4s behavior for anything not yet tuned. */
const DEFAULT_POLL_MS = 4000;

/** While the realtime pipe is connected, saves arrive as signals — the poll is
 * only a safety net for a missed one, so it backs off to this. */
const REALTIME_FALLBACK_MS = 60_000;

/** Same value per field by reference (one level deep) — a cheap "definitely
 * unchanged" check for immutable store slices before falling back to a full
 * serialized compare. */
function sameFields(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((v, i) => Object.is(v, b[i]));
  }
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => Object.is((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/**
 * ฟีดรายงานเป็นก้อนใหญ่หลาย MB — เดิมโหลดใหม่ทั้งก้อนทุกครั้งที่เข้าโมดูลรีพอร์ต/บอร์ดงาน
 * (prod 8/11/2569: p90 8 วิ สูงสุด 47 วิ และกิน CPU เซิร์ฟเวอร์จนโมดูลอื่นหน่วงไปด้วย)
 * ตอนออกจากโมดูลจำชุดที่เซิร์ฟเวอร์ยืนยันไว้ในหน่วยความจำของแท็บ กลับเข้ามาส่งเลขเวอร์ชันไปถาม —
 * ไม่มีใครแก้ = เซิร์ฟเวอร์ตอบ 204 ใช้ชุดเดิม · มีคนแก้ = โหลดใหม่ตามปกติ
 */
const CACHE_ON_REVISIT = new Set<string>(["report-feed"]);
const confirmedCache = new Map<string, { version: number; slice: unknown }>();
/** คีย์ที่ส่งขึ้น/ดึงลงเฉพาะส่วนที่เปลี่ยน (lib/store-delta.ts) แทนทั้งก้อน — ไม่ได้/ไม่ครบ = ทั้งก้อนแบบเดิม */
const DELTA_SYNC = new Set<string>(["report-feed"]);

/** ตัวซิงก์ฟีดแบบโหลดทีละช่วงส่งมอบงานให้ (สวิตช์ถูกปิด): รุ่นที่เซิร์ฟเวอร์ยืนยัน + ชุดของรุ่นนั้น */
const handovers = new Map<string, { version: number; slice: unknown }>();

/** `onScreen` = store ตอนนี้คือชุดนี้ (+ ที่เพิ่งแก้) — ตัวที่ mount ต่อใช้ได้ทันทีไม่ต้องโหลด การแก้ระหว่างนั้นจึงไม่ถูกทับ */
export function handOverStore(apiKey: string, version: number, slice: unknown, onScreen: boolean) {
  confirmedCache.set(apiKey, { version, slice });
  if (onScreen) handovers.set(apiKey, { version, slice });
}

function applyDeltas<S>(base: S, deltas: unknown): S {
  if (!Array.isArray(deltas)) throw new Error("delta: bad body");
  return (deltas as StoreDelta[]).reduce((acc, d) => applyDelta(acc, d), base);
}

/**
 * Generic server-backed replacement for zustand's `persist` + localStorage,
 * for state that's shared across teammates (not per-user view prefs — those
 * stay in localStorage). Loads `select(state)` from `/api/report-task/store/{apiKey}` on
 * mount, then debounce-writes it back after every change.
 *
 * Collaboration model (so several people can edit the same board at once):
 *   - a light poll pulls in other people's saves while you're just viewing, so
 *     everyone converges on the same state without anyone having to refresh;
 *   - if two saves race and the server returns 409, we DON'T pop a warning or
 *     drop the edit — we fetch their latest, 3-way merge our own changes on top
 *     (per item id, so different posts/topics never clobber each other), and
 *     retry. Everybody's edits survive and there's no interruption.
 */
export function ServerStoreSync<T, S>({
  apiKey,
  store,
  select,
  apply,
  /** How often (ms) each open tab checks whether a teammate saved, so other
   * people's edits show up on their own rather than only when you try to
   * save. Every mounted ServerStoreSync polls independently — with 20+ of
   * these live per session (see store-hydrator.tsx), the default is too
   * aggressive for a store nobody edits concurrently in practice (company
   * config, departments, ...); pass a longer interval for those, and keep
   * this short only where people actually collide (report-feed,
   * notifications). Pass `false` to skip polling entirely — a conflicting
   * save still merges correctly via the 409 path, this only controls
   * whether *other people's* saves show up without you touching anything.
   */
  pollMs = DEFAULT_POLL_MS,
}: {
  apiKey: StoreKey;
  store: AnyStore<T>;
  select: (state: T) => S;
  apply: (state: T, slice: S) => T;
  pollMs?: number | false;
}) {
  const tx = useMoreUiTx();
  const loadedRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingRef = useRef<S | null>(null);
  const versionRef = useRef<number | null>(null);
  /** เซิร์ฟเวอร์ตอบว่าคีย์นี้ยังไม่เคยมีใครบันทึก (version 0) — versionRef ยังเป็น null ตามเดิม (การบันทึกครั้งแรกใช้ค่านี้) */
  const neverSavedRef = useRef(false);
  // The slice as the server last confirmed it — the common ancestor for the
  // 3-way merge on conflict. Kept in sync on every load and every successful save.
  const baseRef = useRef<S | null>(null);
  // True while we're writing server-originated data into the store (load, poll,
  // merge). The subscribe listener checks this so pulling in a teammate's save
  // doesn't get mistaken for a local edit and echoed straight back — which
  // would otherwise bounce identical no-op writes between tabs every poll.
  const applyingRemoteRef = useRef(false);
  // บันทึกที่กำลังส่งอยู่ + ตัวนับที่ขยับทุกครั้งที่เริ่ม/จบการบันทึก — ให้รอบดึงข้อมูล (poll)
  // รู้ว่ามีการบันทึกเกิดขึ้นระหว่างที่มันรอคำตอบ แล้วทิ้งข้อมูลชุดนั้นไป
  // ("กดโพสแล้วหาย": poll ยิงก่อนโพสต์ถึงเซิร์ฟเวอร์ ได้ข้อมูลชุดที่ยังไม่มีโพสต์ใหม่
  // แต่คำตอบมาถึงหลังบันทึกเสร็จ เลยเอาชุดเก่ามาทับ — แล้วแก้อะไรต่อ ชุดเก่านั้นจะถูก
  // ส่งกลับขึ้นไปทับบนเซิร์ฟเวอร์ด้วย)
  const savingRef = useRef(0);
  const saveSeqRef = useRef(0);
  // มีการแก้ไขในเครื่องที่ยังไม่ถึงเซิร์ฟเวอร์ (แก้เพิ่มระหว่างกำลังบันทึก / บันทึกไม่สำเร็จรอลองใหม่)
  const dirtyRef = useRef(false);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const failuresRef = useRef(0);

  useEffect(() => {
    let cancelled = false;
    // ฟีดรายงานหลังถูกถอด: store เป็นของตัวซิงก์อื่นแล้ว (อาจเป็นโพสต์ย่อหรือ [] จาก feed-window-sync) —
    // ที่ยังค้างส่งใช้สำเนาตอนถอดนี้ ห้ามอ่านหรือเขียน store อีก
    let detached: { slice: S } | null = null;
    const local = () => (detached ? detached.slice : select(store.getState()));

    function applyRemoteState(mutator: (s: T) => T) {
      applyingRemoteRef.current = true;
      try {
        store.setState(mutator);
      } finally {
        applyingRemoteRef.current = false;
      }
    }

    // GET the current server slice + version. `slice` is null for a store the
    // company has never saved yet.
    // whole = ขอทั้งก้อนแบบเดิม (ทางสำรองเมื่อประกอบทีละชุดไม่สำเร็จ)
    async function fetchServer(known?: { version: number; slice: unknown }, whole = false): Promise<{ slice: S | null; version: number | null }> {
      const headers: Record<string, string> = {};
      if (known) {
        headers["X-Known-Version"] = String(known.version);
        if (DELTA_SYNC.has(apiKey) && known.slice != null) headers["X-Delta-Ok"] = "1";
      }
      const inParts = !whole && apiKey === "report-feed";
      const res = await fetch(`/api/report-task/store/${apiKey}${inParts ? "?part=0" : ""}`, { cache: "no-store", headers });
      // ไม่มีอะไรเปลี่ยนตั้งแต่ครั้งก่อนที่เปิด — ใช้ชุดที่เซิร์ฟเวอร์ยืนยันไว้ ไม่ต้องโหลดก้อนใหญ่ใหม่
      // บัญชีที่ไม่สังกัดบริษัท (ผู้ดูแลแพลตฟอร์ม) ถูกเซิร์ฟเวอร์พาไปหน้าแรก — ไม่มีข้อมูลให้โหลด ไม่ใช่ข้อผิดพลาด
      if (res.redirected && new URL(res.url).pathname === "/") return { slice: null, version: null };
      if (known && res.status === 204) return { slice: known.slice as S | null, version: known.version };
      const version = Number(res.headers.get("X-Data-Version")) || null;
      if (known && res.headers.get("X-Delta") === "1") {
        try {
          const body = (await res.json()) as { deltas?: unknown };
          return { slice: applyDeltas(known.slice as S, body.deltas), version };
        } catch {
          return fetchServer(); // ประกอบไม่ได้ — โหลดเต็ม
        }
      }
      const slice = (await res.json()) as S | null;
      const total = inParts ? Number(res.headers.get("X-Parts")) || 1 : 1;
      if (total > 1 && slice) {
        // ฟีดรายงานมาทีละชุด — ต้องครบทุกชุดของรุ่นเดียวกันก่อนใช้ (ถือไม่ครบแล้วบันทึก = ลบโพสต์ที่ขาด)
        try {
          const full = await assembleFeed(slice as { posts?: unknown[] }, total, async (i) => {
            const r = await fetch(`/api/report-task/store/${apiKey}?part=${i}&v=${version}`, { cache: "no-store" });
            if (r.status !== 200) throw new Error(String(r.status));
            return ((await r.json()) as { posts: unknown[] }).posts;
          });
          return { slice: full as S, version };
        } catch {
          return fetchServer(undefined, true);
        }
      }
      return { slice, version };
    }

    async function load() {
      try {
        // โหลดครั้งแรกรวมกับคีย์อื่นที่ mount พร้อมกันเป็นคำขอเดียว (lib/store-batch.ts) — ฟีดรายงาน
        // ก้อนใหญ่หลาย MB แยกไปของมันเอง ไม่ให้คีย์เล็ก ๆ ทั้งหมดต้องรอมัน · ทางนี้พลาด = อ่านแบบเดิม
        const batched = apiKey === "report-feed" ? null : await batchRead(apiKey);
        const { slice, version } = batched ? { slice: batched.slice as S | null, version: batched.version } : await fetchServer(confirmedCache.get(apiKey));
        versionRef.current = version;
        // A brand-new store has nothing saved server-side yet (slice is null) —
        // still run `apply` (with the store's own current slice as a no-op
        // merge) so callers that bake bookkeeping like `loaded: true` into
        // `apply` see it regardless of whether the server had data.
        if (!cancelled) {
          applyRemoteState((s) => apply(s, slice != null ? slice : select(s)));
          baseRef.current = select(store.getState()); // in sync with the server now
        }
      } catch {
        toast.error(tx("k8", { p0: String(apiKey) }));
      } finally {
        loadedRef.current = true;
      }
    }

    /*
     * การบันทึก — หลักการ: "ห้ามทิ้งสิ่งที่ผู้ใช้เพิ่งทำ" และ "ห้ามเขียนทับของคนอื่น"
     *
     * บั๊ก "ส่งรีพอตพร้อมกันแล้วบางคนโพสต์หาย" มาจากของเดิม 3 จุด:
     *  1. ส่ง *สำเนาที่ถ่ายไว้ตอนแก้ไข* ไม่ใช่ข้อมูลปัจจุบัน — ถ้าระหว่างกำลังบันทึกมีการแก้ไขในเครื่อง
     *     อีกครั้ง (แค่ระบบทำเครื่องหมาย "อ่านแล้ว" ก็นับ) สำเนานั้นถ่ายก่อนที่ของคนอื่นจะถูกรวมเข้ามา
     *     พอส่งขึ้นไปด้วยเลขเวอร์ชันล่าสุด เซิร์ฟเวอร์รับ → โพสต์ของคนอื่นหายสำหรับทุกคน
     *     (หรือถ้าชน 409 ตัวรวมจะมองว่า "ฉันลบโพสต์นั้น" เพราะ base มีแต่ของฉันไม่มี)
     *  2. แพ้การแย่งบันทึกครบ 4 รอบ → load() ทับ = ทิ้งโพสต์ที่เพิ่งกดส่ง เงียบ ๆ
     *  3. เน็ตสะดุดตอนส่ง → load() ทับทันที = โพสต์หาย
     *
     * ตอนนี้: บันทึกทีละรอบเดียว (ไม่ซ้อน) · ส่งข้อมูล *ปัจจุบันของ store* เสมอ · ตอนชน 409 รวมจาก
     * ข้อมูลปัจจุบัน (รวมที่แก้ระหว่างรอ) · ไม่สำเร็จ = เก็บไว้ในเครื่องแล้วลองใหม่เรื่อย ๆ ไม่ทิ้ง
     */
    const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

    /** true = เซิร์ฟเวอร์ตรงกับเครื่องแล้ว (หรือกู้ไม่ได้และโหลดของเซิร์ฟเวอร์กลับมาแล้ว) · false = ยังไม่ได้ ต้องลองใหม่ */
    async function putWithMerge(): Promise<boolean> {
      let mine = local();
      let forceFull = false; // เซิร์ฟเวอร์ประกอบส่วนที่เปลี่ยนไม่ได้ (422) — รอบนี้ส่งทั้งก้อน
      // ชนกันได้หลายรอบตอนหลายคนส่งพร้อมกัน (ทั้งก้อนใหญ่ ส่ง/ดึงใช้เวลา) — ให้โอกาสมากพอ + เว้นจังหวะสุ่ม
      // ไม่ให้ทุกเครื่องยิงซ้ำพร้อมกันอีก ครบแล้วยังไม่ได้ก็ "ลองใหม่ทีหลัง" ไม่ใช่ทิ้ง
      for (let attempt = 0; attempt < 8; attempt++) {
        let res: Response;
        const patch =
          !forceFull && DELTA_SYNC.has(apiKey) && versionRef.current != null && baseRef.current != null
            ? diffSlice(baseRef.current, mine)
            : null;
        try {
          res = await fetch(`/api/report-task/store/${apiKey}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(
              patch ? { patch, baseVersion: versionRef.current } : { data: mine, expectedVersion: versionRef.current }
            ),
          });
        } catch {
          return false; // เน็ตสะดุด — เก็บของในเครื่องไว้ ลองใหม่
        }

        if (patch && res.status === 422) {
          forceFull = true;
          attempt--; // ไม่นับเป็นการชน — ส่งทั้งก้อนทันที
          continue;
        }

        if (res.status === 409) {
          // มีคนบันทึกก่อน — ดึงของล่าสุด รวมสิ่งที่เครื่องนี้เปลี่ยนทับลงไป แล้วส่งใหม่
          let latest: { slice: S | null; version: number | null };
          try {
            latest = await fetchServer(
              DELTA_SYNC.has(apiKey) && versionRef.current != null && baseRef.current != null
                ? { version: versionRef.current, slice: baseRef.current }
                : undefined
            );
          } catch {
            return false;
          }
          // รวมจากข้อมูล "ปัจจุบัน" ของ store (ไม่ใช่ชุดที่ส่งไปเมื่อกี้) — สิ่งที่ผู้ใช้แก้เพิ่มระหว่างรอ
          // ต้องอยู่ครบ และของคนอื่นที่เพิ่งมาต้องไม่ถูกมองว่า "ฉันลบ"
          const current = local();
          const merged = mergeThreeWay(baseRef.current, current, latest.slice) as NonNullable<S>;
          if (detached) detached.slice = select(apply(store.getState(), merged));
          else applyRemoteState((s) => apply(s, merged));
          versionRef.current = latest.version;
          baseRef.current = latest.slice; // what the server had when we merged
          mine = local();
          await sleep(40 + Math.random() * 120 * (attempt + 1));
          continue; // retry PUT with merged data + the latest version
        }

        if (!res.ok) {
          // ทิ้งของในเครื่องเฉพาะเมื่อเซิร์ฟเวอร์ "ปฏิเสธข้อมูลนี้จริง" (ผิดรูป 400 / ใหญ่เกิน 413) ที่เหลือลองใหม่หมด:
          // เซิร์ฟเวอร์ล่ม/กำลังรีสตาร์ต (5xx) · ถูกจำกัดความถี่ · session ต่ออายุไม่ทัน (401) · และ 404 ซึ่งคีย์ที่
          // ถูกต้องเจอได้เฉพาะตอนกำลัง deploy (build ทับไฟล์ของตัวที่รันอยู่) — เดิมเคสพวกนี้ตกไป "โหลดของ
          // เซิร์ฟเวอร์กลับมาทับ" โพสต์ที่เพิ่งกดส่งระหว่าง deploy เลยหาย
          // ไม่มีสิทธิ์แก้การตั้งค่านี้ (store-write-policy.ts) — ส่งซ้ำก็ไม่ผ่าน กลับไปใช้ค่าของบริษัทเงียบ ๆ
          if (res.status === 403) {
            const denied = (await res.json().catch(() => null)) as { code?: string } | null;
            if (denied?.code !== "store_forbidden") return false;
            await load();
            return true;
          }
          if (res.status !== 400 && res.status !== 413) return false;
          // ปฏิเสธจริง — ส่งซ้ำก็ไม่ผ่าน ให้หน้าจอตรงกับเซิร์ฟเวอร์
          // รีพอตไม่ครบรูปแบบ (report-format-guard.ts) — บอกเหตุผลจากเซิร์ฟเวอร์ตรง ๆ
          const rejected = (await res.json().catch(() => null)) as { code?: string; error?: string } | null;
          toast.error(
            res.status === 413
              ? tx.raw("k9")
              : rejected?.code === "report_format" && rejected.error
                ? tx("k10", { p0: String(rejected.error) })
                : tx.raw("k4"),
            { id: `storesync-save-error-${apiKey}`, duration: rejected?.code === "report_format" ? 10_000 : undefined }
          );
          if (!detached) await load();
          return true;
        }

        const data = (await res.json().catch(() => null)) as { version?: number } | null;
        // 200 แต่ไม่ใช่คำตอบของ API นี้ (หน้า HTML ของ proxy ตอนเซิร์ฟเวอร์กำลังขึ้น ฯลฯ) = ยังไม่ได้บันทึก
        // ถ้านับว่าสำเร็จ รอบดึงข้อมูลถัดไปจะเอาของเซิร์ฟเวอร์มาทับสิ่งที่ผู้ใช้เพิ่งทำ
        if (typeof data?.version !== "number") return false;
        versionRef.current = data.version;
        baseRef.current = mine; // this snapshot is now the server truth
        return true;
      }
      return false; // แย่งไม่ทันทุกรอบ — ลองใหม่ทีหลัง ไม่ทิ้ง
    }

    /** บันทึกทีละรอบเดียว — มีการแก้ไขเข้ามาระหว่างบันทึก = วนส่งอีกรอบด้วยข้อมูลล่าสุด */
    async function runSave() {
      if (savingRef.current > 0) {
        dirtyRef.current = true;
        return;
      }
      if (retryTimerRef.current) {
        clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      savingRef.current++;
      saveSeqRef.current++;
      try {
        do {
          dirtyRef.current = false;
          const ok = await putWithMerge();
          if (!ok) {
            // ยังไม่ถึงเซิร์ฟเวอร์ — เก็บไว้ ลองใหม่ห่างขึ้นเรื่อย ๆ (2, 4, 8 … สูงสุด 30 วิ)
            dirtyRef.current = true;
            failuresRef.current++;
            const wait = Math.min(30_000, 2000 * 2 ** Math.min(failuresRef.current - 1, 4));
            if (failuresRef.current >= 2) {
              toast.error(tx.raw("k11"), {
                id: `storesync-retrying-${apiKey}`,
                duration: 60_000,
              });
            }
            retryTimerRef.current = setTimeout(() => {
              retryTimerRef.current = null;
              void runSave();
            }, wait);
            return;
          }
          if (failuresRef.current >= 2) {
            toast.success(tx.raw("k12"), { id: `storesync-retrying-${apiKey}`, duration: 3000 });
          }
          failuresRef.current = 0;
        } while (dirtyRef.current);
      } finally {
        savingRef.current--;
        saveSeqRef.current++;
      }
    }

    /** ตัวหน่วง 500ms ครบ / ออกจากหน้า (in-page) — เริ่มบันทึกข้อมูลปัจจุบัน */
    function flushPending() {
      const hadEdit = pendingRef.current != null || dirtyRef.current;
      pendingRef.current = null;
      // The debounce timer that scheduled this flush has now fired and is
      // spent — clear the id too, not just pendingRef. Left set, the poll
      // guard (`canPullNow`) reads this stale, already-consumed setTimeout id
      // as "an edit is still in flight" forever, permanently skipping every
      // future poll tick for the life of this mount.
      timerRef.current = null;
      if (!hadEdit) return;
      void runSave();
    }

    /** ปิดแท็บ/ออกจากหน้า — ยิงครั้งเดียวแบบ keepalive (รอผล/รวม/ลองใหม่ไม่ได้) ให้แท็บอื่นหรือการเปิดครั้งหน้ารวมให้
     * `keepalive` รับ body ได้ ~64KB ใน Chromium ก้อนใหญ่กว่านั้นเบราว์เซอร์จะไม่ส่ง — การบันทึกปกติจึงไม่ใช้ทางนี้ */
    /** ส่วนที่เปลี่ยนเล็กพอจะผ่าน keepalive (~64KB) ได้ ต่างจากทั้งก้อน */
    function unloadBody() {
      const mine = select(store.getState());
      const patch =
        DELTA_SYNC.has(apiKey) && versionRef.current != null && baseRef.current != null ? diffSlice(baseRef.current, mine) : null;
      return patch ? { patch, baseVersion: versionRef.current } : { data: mine, expectedVersion: versionRef.current };
    }

    function flushOnUnload() {
      if (pendingRef.current == null && !dirtyRef.current) return;
      pendingRef.current = null;
      try {
        void fetch(`/api/report-task/store/${apiKey}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(unloadBody()),
          keepalive: true,
        }).catch(() => undefined);
      } catch {
        /* best effort on the way out */
      }
    }

    const handover = handovers.get(apiKey);
    if (handover) {
      handovers.delete(apiKey);
      versionRef.current = handover.version;
      baseRef.current = handover.slice as S;
      loadedRef.current = true;
      const now = select(store.getState());
      if (JSON.stringify(now) !== JSON.stringify(handover.slice)) {
        pendingRef.current = now;
        timerRef.current = setTimeout(flushPending, 500);
      }
    } else void load();

    // ให้ส่วนอื่นของแอป (ตัวโหลดหน้าใหม่เมื่อมีเวอร์ชันใหม่) รู้ว่ายังมีของที่ไม่ถึงเซิร์ฟเวอร์ — ดู lib/unsaved-work.ts
    const unregisterProbe = registerSyncProbe(
      apiKey,
      () =>
        pendingRef.current != null ||
        timerRef.current != null ||
        savingRef.current > 0 ||
        dirtyRef.current ||
        retryTimerRef.current != null
    );

    const unsub = store.subscribe((state, prev) => {
      if (!loadedRef.current) return;
      if (applyingRemoteRef.current) return; // server-originated, not a user edit
      const next = select(state);
      const before = select(prev);
      // `select` typically returns a fresh object/array literal on every call,
      // so a reference compare to `select(prev)` is always unequal even when
      // nothing changed. Fast path first: every field the same reference (the
      // stores update immutably) = nothing changed, without serializing the
      // whole slice — the report feed is several MB and stringifying it twice
      // on the main thread on every store update was visible as UI lag.
      if (sameFields(next, before)) return;
      if (JSON.stringify(next) === JSON.stringify(before)) return;
      if (timerRef.current) clearTimeout(timerRef.current);
      pendingRef.current = next;
      timerRef.current = setTimeout(flushPending, 500);
    });

    // Pull in teammates' saves. Primary path is the realtime pipe: every save
    // on the server announces { type: "store.changed", key, version } to the
    // whole company (org-store.ts announceStoreChanged), so this tab fetches
    // the moment something changes — like Facebook/LINE, instead of every tab
    // asking "anything new?" every few seconds. The interval below is only a
    // safety net: full speed while the pipe is down, once a minute while it's
    // up (a missed event can't leave a tab stale for long).
    //
    // Skip while the user has an unsaved edit in flight (don't yank their
    // work) or the tab is hidden — a signal that lands then is remembered
    // (`signalRef`) and pulled as soon as it's safe. `pollMs: false` opts a
    // store out of the fallback poll; realtime signals still apply.
    const signalRef = { current: false };
    // รับช่วงมาไม่ได้โหลด — อาจมีคนบันทึกระหว่างเปลี่ยนตัว ให้รอบถัดไปดึงเลย
    if (handover) signalRef.current = true;
    let lastPull = Date.now();

    function canPullNow(): boolean {
      if (!loadedRef.current) return false;
      if (pendingRef.current || timerRef.current || savingRef.current > 0) return false;
      // ยังมีของในเครื่องที่ไม่ถึงเซิร์ฟเวอร์ (รอลองบันทึกใหม่) — ห้ามดึงของเซิร์ฟเวอร์มาทับ
      if (dirtyRef.current || retryTimerRef.current) return false;
      // Some edits are staged locally and haven't been written to the
      // store yet, so the two guards above can't see them — see
      // holdServerSync's own comment for why landing a poll on top of
      // one of those (an in-progress drag reorder) breaks it outright.
      if (isServerSyncHeld()) return false;
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return false;
      return true;
    }

    /** check = รอบเช็คเอง (ไม่ได้มีสัญญาณบอกว่าเปลี่ยน) — ถามเลข version รวมกับ store อื่นก่อน */
    async function pull(check = false) {
      lastPull = Date.now();
      signalRef.current = false;
      const held = versionRef.current ?? (neverSavedRef.current ? 0 : null);
      if (check && held != null) {
        const latest = await batchVersion(apiKey); // ไม่โยน error — ถามไม่ได้คืน null แล้วอ่านแบบเดิมต่อ
        if (cancelled || latest === held) return;
        if (!canPullNow()) {
          signalRef.current = true; // ระหว่างถามมีการแก้เกิดขึ้น — รอบหน้าค่อยดึง
          return;
        }
      }
      // จำค่าตั้งต้นหลังถามเสร็จ — ระหว่างรออาจมีรอบอื่นโหลดของใหม่ไปแล้ว ส่วนที่เปลี่ยนต้องประกอบบนชุดเดียวกับ version ที่ส่งไป
      const seqAtStart = saveSeqRef.current;
      const baseAtStart = baseRef.current;
      const deltaOk = DELTA_SYNC.has(apiKey) && versionRef.current != null && baseAtStart != null;
      try {
        // บอก version ที่ถืออยู่ — ไม่มีอะไรใหม่เซิร์ฟเวอร์ตอบ 204 ไม่มี body
        const res = await fetch(`/api/report-task/store/${apiKey}`, {
          cache: "no-store",
          headers:
            versionRef.current != null
              ? { "X-Known-Version": String(versionRef.current), ...(deltaOk ? { "X-Delta-Ok": "1" } : {}) }
              : undefined,
        });
        if (res.status === 204) return; // nothing new
        if (!res.ok) return;
        const version = Number(res.headers.get("X-Data-Version")) || null;
        neverSavedRef.current = res.headers.get("X-Data-Version") === "0";
        if (version === versionRef.current) return; // nothing new
        if (pendingRef.current || timerRef.current || dirtyRef.current || retryTimerRef.current) {
          signalRef.current = true; // user started editing meanwhile — try again after
          return;
        }
        // มีการบันทึกเริ่ม/จบระหว่างรอคำตอบ — ข้อมูลชุดนี้อาจเก่ากว่าที่เพิ่งบันทึก ทิ้งไป รอบหน้าค่อยดึงใหม่
        if (savingRef.current > 0 || saveSeqRef.current !== seqAtStart) {
          signalRef.current = true;
          return;
        }
        // เก่ากว่าที่เรารู้อยู่แล้ว (เลขเวอร์ชันเพิ่มขึ้นทุกครั้งที่บันทึก) — ไม่เอามาทับ
        if (version != null && versionRef.current != null && version < versionRef.current) return;
        let slice: S | null;
        if (res.headers.get("X-Delta") === "1") {
          // เฉพาะส่วนที่เปลี่ยนจากเวอร์ชันที่ถืออยู่ — ประกอบบนชุดที่เซิร์ฟเวอร์ยืนยันไว้ (base) ไม่ใช่ store
          try {
            slice = applyDeltas(baseAtStart as S, ((await res.json()) as { deltas?: unknown }).deltas);
          } catch {
            const full = await fetchServer();
            if (cancelled || full.version == null) return;
            if (savingRef.current > 0 || saveSeqRef.current !== seqAtStart || pendingRef.current || dirtyRef.current) {
              signalRef.current = true;
              return;
            }
            versionRef.current = full.version;
            if (full.slice != null) {
              applyRemoteState((s) => apply(s, full.slice as S));
              baseRef.current = select(store.getState());
            }
            return;
          }
        } else {
          slice = (await res.json()) as S | null;
        }
        if (cancelled) return;
        versionRef.current = version;
        if (slice != null) {
          applyRemoteState((s) => apply(s, slice));
          baseRef.current = select(store.getState());
        }
      } catch {
        signalRef.current = true; // transient — next tick will retry
      }
    }

    const offRealtime = subscribeRealtime((event) => {
      if (event.type === "realtime.reconnected") {
        // หลุดไปช่วงหนึ่ง อาจพลาดสัญญาณ — ดึงเช็คทันที
        if (canPullNow()) void pull(true);
        else signalRef.current = true;
        return;
      }
      if (event.type !== "store.changed" || event.key !== apiKey) return;
      const version = typeof event.version === "number" ? event.version : null;
      if (version != null && versionRef.current != null && version <= versionRef.current) return; // มีแล้ว (มักเป็นที่ตัวเองเพิ่งบันทึก)
      if (canPullNow()) void pull();
      else signalRef.current = true;
    });

    function onVisible() {
      if (document.visibilityState === "visible" && signalRef.current && canPullNow()) void pull(true);
    }
    document.addEventListener("visibilitychange", onVisible);

    const poll =
      pollMs === false
        ? setInterval(() => {
            if (signalRef.current && canPullNow()) void pull(true);
          }, DEFAULT_POLL_MS)
        : setInterval(() => {
            if (!canPullNow()) return;
            // ท่อสดต่ออยู่ = สัญญาณมาเองแล้ว เช็คสำรองนาทีละครั้งพอ (เว้นมีสัญญาณค้าง)
            const fallbackMs = realtimeStatus() === "open" ? Math.max(pollMs, REALTIME_FALLBACK_MS) : pollMs;
            if (!signalRef.current && Date.now() - lastPull < fallbackMs) return;
            void pull(true);
          }, Math.min(pollMs, DEFAULT_POLL_MS));

    window.addEventListener("pagehide", flushOnUnload);

    return () => {
      cancelled = true;
      if (apiKey === "report-feed") detached = { slice: select(store.getState()) };
      unregisterProbe();
      unsub();
      offRealtime();
      document.removeEventListener("visibilitychange", onVisible);
      clearInterval(poll);
      if (timerRef.current) clearTimeout(timerRef.current);
      if (retryTimerRef.current) {
        // คอมโพเนนต์ถูกถอด (เปลี่ยนหน้าในแอป) ระหว่างรอลองใหม่ — ลองส่งอีกครั้งตอนนี้เลย
        clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      window.removeEventListener("pagehide", flushOnUnload);
      // จำชุดที่เซิร์ฟเวอร์ยืนยันล่าสุด (ไม่ใช่ของที่ยังไม่ได้บันทึก) ไว้ใช้ตอนกลับเข้าโมดูลนี้อีก
      if (CACHE_ON_REVISIT.has(apiKey) && versionRef.current != null && baseRef.current != null) {
        confirmedCache.set(apiKey, { version: versionRef.current, slice: baseRef.current });
      }
      flushPending();
    };
    // apiKey/store/select/apply are expected to be stable identities from the
    // caller (module-scope store hooks, inline selectors defined per mount).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiKey, store]);

  return null;
}
