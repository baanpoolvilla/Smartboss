"use client";

import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { useTaskStore } from "@/modules/report_task/store/task-store";
import type { Task } from "@/modules/report_task/types";
import { mergeThreeWay } from "./store-merge";
import { resolveDueRequestRaces } from "@/modules/report_task/lib/due-request-race";
import { getUser } from "@/modules/report_task/lib/directory";
import { useIdentityStore } from "@/modules/report_task/store/identity-store";
import { useNotificationStore } from "@/modules/report_task/store/notification-store";
import { realtimeStatus, subscribeRealtime } from "@/lib/realtime-client";

// Task collides often (everyone works the same board at once), so it polls
// tighter than ServerStoreSync's default 4s — matches report-feed's own
// tuning for a store people actually fight over.
const TASK_POLL_MS = 5000;
/** Realtime pipe connected = saves arrive as signals; the poll only backs that up. */
const REALTIME_FALLBACK_MS = 60_000;
/**
 * มีหน้ารายละเอียดงานเปิดอยู่ = มีคนกำลังคุยในความคิดเห็น — เช็กของใหม่ทุก 3 วิ (OPEN_SHEET_POLL_MS) แม้ช่องสดจะบอกว่าต่ออยู่
 * (8/11/2569: บน prod แจ้งเตือนเด้งแต่ความคิดเห็นไม่ขึ้นจนปิดแล้วเปิดใหม่ — ช่องสดเงียบ เหลือแต่รอบสำรอง 60 วิ)
 * เช็กแค่เลขเวอร์ชัน (ไม่กี่สิบไบต์) มีของใหม่ค่อยดึงทั้งชุด
 */
const OPEN_SHEET_POLL_MS = 3000;
let openTaskSheets = 0;

/**
 * งานที่ยังบันทึกไม่ผ่าน เก็บลงเครื่องไว้ด้วย (ผู้ใช้ 24/11/2569) — เดิมตัวลองส่งใหม่อยู่แค่ในหน่วยความจำ
 * ปิด/รีเฟรชหน้าตอนเซิร์ฟเวอร์ยังไม่ตอบ = งานที่เพิ่งแก้/สร้างหายเงียบ (2/11/2569 งาน "test" ไม่ลงฐานข้อมูล)
 *
 * เก็บเฉพาะงานที่ต่างจากที่เซิร์ฟเวอร์ยืนยันล่าสุด (changed + ตัวเดิมของมันเป็น base) และ id ที่ลบ — ไม่ใช่ทั้งก้อน
 * เปิดหน้าครั้งหน้า: รวมแบบ 3 ทาง (mergeThreeWay) กับของล่าสุดบนเซิร์ฟเวอร์แล้วบันทึกต่อ · กุญแจแยกบริษัท+คน
 * เก่ากว่า 7 วัน = ทิ้ง · localStorage ใช้ไม่ได้ (โหมดส่วนตัว/เต็ม) = ทำงานแบบเดิม
 */
const DRAFT_PREFIX = "sb.tasks.unsaved.v1:";
const DRAFT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
interface TaskDraft {
  savedAt: number;
  /** งานที่แก้/สร้าง (ตัวในเครื่อง) */
  changed: Task[];
  /** ตัวเดิมของงานที่แก้ ตามที่เซิร์ฟเวอร์ยืนยันล่าสุด — งานใหม่ไม่มีในนี้ */
  base: Task[];
  removedIds: string[];
}
function buildDraft(base: Task[] | null, mine: Task[]): TaskDraft | null {
  const baseById = new Map((base ?? []).map((t) => [t.id, t]));
  const mineIds = new Set(mine.map((t) => t.id));
  const changed: Task[] = [];
  const baseOfChanged: Task[] = [];
  for (const t of mine) {
    const b = baseById.get(t.id);
    if (b && JSON.stringify(b) === JSON.stringify(t)) continue;
    changed.push(t);
    if (b) baseOfChanged.push(b);
  }
  const removed = [...baseById.values()].filter((t) => !mineIds.has(t.id));
  if (changed.length === 0 && removed.length === 0) return null;
  return { savedAt: Date.now(), changed, base: [...baseOfChanged, ...removed], removedIds: removed.map((t) => t.id) };
}
function writeDraft(scope: string | undefined, draft: TaskDraft | null) {
  if (!scope) return;
  try {
    if (draft) localStorage.setItem(DRAFT_PREFIX + scope, JSON.stringify(draft));
    else localStorage.removeItem(DRAFT_PREFIX + scope);
  } catch {
    /* เต็ม/โหมดส่วนตัว — แค่ไม่ได้เก็บ */
  }
}
function readDraft(scope: string | undefined): TaskDraft | null {
  if (!scope) return null;
  try {
    const raw = localStorage.getItem(DRAFT_PREFIX + scope);
    if (!raw) return null;
    const d = JSON.parse(raw) as TaskDraft;
    if (!d || !Array.isArray(d.changed) || !Array.isArray(d.base) || !Array.isArray(d.removedIds)) return null;
    if (Date.now() - (d.savedAt || 0) > DRAFT_MAX_AGE_MS) {
      localStorage.removeItem(DRAFT_PREFIX + scope);
      return null;
    }
    return d;
  } catch {
    return null;
  }
}
/** ใส่ของที่ค้างไว้ทับของล่าสุดบนเซิร์ฟเวอร์ — งานที่คนอื่นไม่ได้แตะ ใช้ของเรา · คนอื่นแก้ด้วย รวมทีละช่องตาม mergeThreeWay */
export function applyTaskDraft(latest: Task[], draft: TaskDraft): Task[] {
  const changedById = new Map(draft.changed.map((t) => [t.id, t]));
  const baseById = new Map(draft.base.map((t) => [t.id, t]));
  const removed = new Set(draft.removedIds);
  const latestIds = new Set(latest.map((t) => t.id));
  // base = ของล่าสุด แต่งานที่เราแตะ ใช้ตัวเดิมตอนที่เราเห็น (งานใหม่ของเราไม่มีใน base = เพิ่มเข้าไป)
  const base = latest.map((t) => baseById.get(t.id) ?? t);
  for (const b of draft.base) if (!latestIds.has(b.id)) base.push(b);
  const mine = latest.filter((t) => !removed.has(t.id)).map((t) => changedById.get(t.id) ?? t);
  for (const c of draft.changed) if (!latestIds.has(c.id) && !baseById.has(c.id)) mine.push(c);
  return mergeThreeWay(base, mine, latest) as Task[];
}
export function markTaskSheetOpen(delta: 1 | -1) {
  openTaskSheets = Math.max(0, openTaskSheets + delta);
}

// Rollback switches (R10) — this rewrite touches Task's core save path in
// production use, so both new behaviors can be killed independently without
// reverting the whole change: flipping ENABLE_TASK_MERGE back to false
// restores the old "409 → toast → reload-over-your-edit" behavior, and
// ENABLE_TASK_POLL back to false stops the live poll (a conflicting save
// still merges correctly via the 409 path either way — this only controls
// whether *other people's* saves show up without you touching anything).
const ENABLE_TASK_MERGE = true;
const ENABLE_TASK_POLL = true;

/**
 * File/DB-backed persistence for tasks, on the same collaboration model as
 * `ServerStoreSync` (see that file's own doc comment): a light poll pulls in
 * teammates' saves so everyone converges without refreshing, and a 409 from
 * a race gets 3-way merged (per task id) and retried instead of popping a
 * warning and reloading over whatever the user was just editing.
 *
 * `TaskSync` used to be the one store on this whole "read the whole blob /
 * write the whole blob" model that didn't follow that shape — a conflict
 * reloaded and silently discarded the losing edit, and there was no poll at
 * all, so a teammate's change was invisible until a hard refresh. This is
 * that gap closed, kept as its own component (rather than folded into
 * `ServerStoreSync`) because Task's route also runs a server-side "sweep"
 * (overdue docking) and a separate reminder sweep that store has no
 * equivalent of.
 *
 * Uses fetch with keepalive (not sendBeacon) for the unload-time flush so we
 * can still read the response — sendBeacon can only fire-and-forget.
 */
export function TaskSync({ draftScope }: { draftScope?: string } = {}) {
  const loadedRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Snapshot waiting to be written — set the moment a change comes in, only
  // cleared once it's actually sent. A debounce timer that gets cleared
  // (component unmount, Fast Refresh) used to just drop this silently,
  // losing whatever was dragged/edited in the last 500ms; every exit path
  // below now flushes it instead.
  const pendingRef = useRef<Task[] | null>(null);
  // Server's last-known version for this collection (optimistic concurrency).
  const versionRef = useRef<number | null>(null);
  // บันทึกที่กำลังส่ง + ตัวนับเริ่ม/จบการบันทึก — กันรอบ poll เอาข้อมูลชุดที่ดึงมาก่อนบันทึกเสร็จ
  // มาทับของที่เพิ่งบันทึก ("ส่งข้อมูลแล้วเด้งหาย") ดู server-store-sync.tsx ตัวเดียวกัน
  const savingRef = useRef(0);
  const saveSeqRef = useRef(0);
  // The task list as the server last confirmed it — the common ancestor for
  // the 3-way merge on conflict (and for reconciling a poll). Kept in sync
  // on every load, reload, successful save, and poll.
  const baseRef = useRef<Task[] | null>(null);
  // True while we're writing server-originated tasks into the store (load,
  // reload, merge, poll). The subscribe listener below checks this so
  // pulling in a teammate's save doesn't get mistaken for a local edit and
  // echoed straight back — which would otherwise bounce identical no-op
  // PUTs between tabs on every poll.
  const applyingRemoteRef = useRef(false);
  // บันทึกไม่ผ่านเพราะเซิร์ฟเวอร์ไม่ตอบ (กำลัง deploy/รีสตาร์ท/เน็ตหลุด) — ลองใหม่เองจนกว่าจะผ่าน
  // เดิมโหลดข้อมูลเซิร์ฟเวอร์มาทับทันที ⇒ สิ่งที่เพิ่งกด (เช่น อนุมัติคำขอเลื่อนกำหนดส่ง) หายเงียบ ๆ
  // ("กดอนุมัติตอนจังหวะดีพอย กลับมาดูไม่เลื่อนให้ คำอนุมัติหาย" 18/10/2569)
  const retryDelayRef = useRef(0);

  useEffect(() => {
    let cancelled = false;

    /** เก็บของที่ยังไม่ได้บันทึกไว้ (สถานะล่าสุดในเครื่อง ซึ่งมีของที่เพิ่งกดอยู่) แล้วลองส่งใหม่แบบเว้นช่วง
     * ระหว่างนี้ pendingRef/timerRef ถูกตั้งไว้ ⇒ รอบ poll ไม่ดึงข้อมูลเซิร์ฟเวอร์มาทับ (ดู canPullNow) */
    function scheduleRetry() {
      if (cancelled) return;
      pendingRef.current = useTaskStore.getState().tasks;
      writeDraft(draftScope, buildDraft(baseRef.current, pendingRef.current));
      retryDelayRef.current = Math.min(retryDelayRef.current ? retryDelayRef.current * 2 : 2000, 30_000);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        flushPending();
      }, retryDelayRef.current);
      toast.warning("ยังบันทึกไม่สำเร็จ (เชื่อมต่อเซิร์ฟเวอร์ไม่ได้) — ระบบกำลังลองบันทึกใหม่ให้เอง ถ้าปิดหน้าไป จะบันทึกต่อให้ตอนเปิดครั้งหน้า", {
        id: "tasksync-retry",
        duration: Infinity,
      });
    }

    function applyRemoteTasks(tasks: Task[]) {
      applyingRemoteRef.current = true;
      try {
        useTaskStore.setState({ tasks });
      } finally {
        applyingRemoteRef.current = false;
      }
    }

    async function reloadFromServer() {
      try {
        const res = await fetch("/api/report-task/tasks", { cache: "no-store" });
        const tasks = (await res.json()) as Task[];
        versionRef.current = Number(res.headers.get("X-Data-Version")) || null;
        if (!cancelled && Array.isArray(tasks)) {
          applyRemoteTasks(tasks);
          baseRef.current = tasks;
        }
      } catch {
        // Offline or server down — keep showing what's already in memory.
      }
    }

    async function flush(snapshot: Task[] | null, isUnload = false) {
      if (!snapshot) return;
      // กำลังบันทึกอยู่ ⇒ ไม่ยิงซ้อน (ติ๊กรัว ๆ เคยทำให้ 2 คำขอชนกันเอง แล้ว merge เอาของเก่าทับของที่เพิ่งติ๊ก ⇒ งานเด้งไปมา)
      // เก็บชุดล่าสุดรอไว้ แล้วส่งต่อทันทีที่รอบนี้จบ
      if (!isUnload && savingRef.current > 0) {
        pendingRef.current = snapshot;
        return;
      }
      pendingRef.current = null;

      // On page unload we get a single keepalive shot and can't do the
      // fetch/merge/retry dance — send optimistically and let a surviving
      // tab (or the next load) reconcile. The server keeps a POST alias
      // specifically for this (see route.ts's own comment) — some browsers'
      // fetch(keepalive) only reliably delivers non-PUT bodies past a
      // certain size on unload. `keepalive` request bodies are also
      // hard-capped at ~64KB by Chromium, so this path stays off for every
      // normal in-page save.
      if (isUnload) {
        const body = JSON.stringify({ tasks: snapshot, expectedVersion: versionRef.current });
        // keepalive ส่งได้ไม่เกิน ~64KB (ทั้งบริษัทมักเกิน) — ส่งไม่ถึงแน่ ๆ ⇒ เก็บลงเครื่อง บันทึกต่อตอนเปิดครั้งหน้า
        // ก้อนเล็กส่งได้ ไม่ต้องเก็บ (เก็บไว้แล้วส่งถึงด้วย ครั้งหน้าอาจเอาของเก่าไปทับที่คนอื่นแก้ต่อ) · ส่งไม่ผ่าน = scheduleRetry เก็บให้
        if (body.length > 60_000) writeDraft(draftScope, buildDraft(baseRef.current, snapshot));
        try {
          const res = await fetch("/api/report-task/tasks", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body,
            keepalive: true,
          });
          // แค่สลับแท็บ/พับจอ (หน้ายังอยู่): ส่งไม่ผ่าน ⇒ อย่าทิ้ง กลับมาแล้วบันทึกต่อ (409 = ไปทาง merge ปกติ)
          if (!res.ok) scheduleRetry();
          else writeDraft(draftScope, null); // ส่งถึงแล้ว (หน้ายังอยู่) — ไม่มีอะไรค้าง
        } catch {
          scheduleRetry(); // หน้าปิดจริง = ไม่มีผล · หน้ายังอยู่ = ลองใหม่เมื่อกลับมา
        }
        return;
      }

      savingRef.current++;
      saveSeqRef.current++;
      try {
        await putWithMerge(snapshot);
      } finally {
        savingRef.current--;
        saveSeqRef.current++;
        if (pendingRef.current && !timerRef.current && !cancelled) flushPending();
      }
    }

    async function putWithMerge(snapshot: Task[]) {
      let mine = snapshot;
      // Bounded retry: in the split second between our merge and our retry
      // someone else could save again. A few passes converge; the cap keeps
      // a very hot board from spinning.
      for (let attempt = 0; attempt < 4; attempt++) {
        let res: Response;
        try {
          res = await fetch("/api/report-task/tasks", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ tasks: mine, expectedVersion: versionRef.current }),
          });
        } catch {
          // เน็ตหลุด/เซิร์ฟเวอร์รีสตาร์ท — เก็บไว้แล้วลองใหม่ (เดิมโหลดของเซิร์ฟเวอร์มาทับ ของที่เพิ่งกดหาย)
          scheduleRetry();
          return;
        }

        // Someone saved first. Pull their latest, merge our changes on top
        // per task id, reflect the merge in the UI, and retry — no popup,
        // nothing lost (unless the same task was deleted on one side while
        // edited on the other — see mergeThreeWay's own doc comment).
        if (res.status === 409 && !ENABLE_TASK_MERGE) {
          toast.error("มีคนอื่นแก้ไขงานพร้อมกัน กำลังโหลดข้อมูลล่าสุด — การเปลี่ยนแปลงล่าสุดของคุณอาจไม่ถูกบันทึก", { id: "tasksync-conflict" });
          await reloadFromServer();
          return;
        }
        if (res.status === 409) {
          let latest: Task[];
          let latestVersion: number | null;
          try {
            const latestRes = await fetch("/api/report-task/tasks", { cache: "no-store" });
            latest = (await latestRes.json()) as Task[];
            latestVersion = Number(latestRes.headers.get("X-Data-Version")) || null;
          } catch {
            await reloadFromServer();
            return;
          }
          // คำขอเลื่อนกำหนดส่งที่ถูกตัดสินชนกัน ⇒ ใครถึงเซิร์ฟเวอร์ก่อนได้ก่อน (due-request-race.ts)
          const { tasks: merged, lost } = resolveDueRequestRaces(
            baseRef.current,
            mine,
            latest,
            mergeThreeWay(baseRef.current, mine, latest) as Task[]
          );
          for (const l of lost) {
            const who = (l.winner.decidedBy && getUser(l.winner.decidedBy)?.name) || "มีคน";
            const verdict = l.winner.status === "approved" ? "อนุมัติ" : l.winner.status === "rejected" ? "ไม่อนุมัติ" : "ยกเลิก";
            toast.info(`คำขอเลื่อนกำหนดส่ง "${l.taskTitle}" — ${who} ${verdict}ไปก่อนแล้ว คำตัดสินของคุณไม่ถูกบันทึก`, { duration: 8000 });
            // คนขออาจได้ข้อความผลของเราไปแล้ว (ส่งตอนกด) — ส่งข้อความแก้ให้ชัดว่าผลจริงคืออะไร
            const me = useIdentityStore.getState().viewingAsUserId;
            useNotificationStore
              .getState()
              .notifyMany(
                [l.requestedBy],
                me,
                `แก้ไขผลคำขอเลื่อนกำหนดส่งงาน "${l.taskTitle}": ผลจริงคือ ${who} ${verdict} (ข้อความผลก่อนหน้านี้จาก ${getUser(me)?.name ?? "อีกคน"} ไม่มีผล)`,
                undefined,
                `/report-task/tasks?task=${l.taskId}`,
                undefined,
                "task_due_request",
                l.taskId
              );
          }
          // ระหว่างรอดึงของล่าสุด ผู้ใช้อาจติ๊กเพิ่มอีก (pendingRef) — ซ้อนของใหม่ทับผลรวม ไม่งั้นที่เพิ่งติ๊กถูกเขียนทับหาย
          const newer = pendingRef.current;
          const rebased = newer ? (mergeThreeWay(mine, newer, merged) as Task[]) : merged;
          if (!cancelled) applyRemoteTasks(rebased);
          versionRef.current = latestVersion;
          baseRef.current = latest; // what the server had when we merged
          mine = merged;
          if (newer) pendingRef.current = rebased;
          continue; // retry PUT with merged data + the latest version
        }

        // 5xx = เซิร์ฟเวอร์ยังไม่พร้อม (เช่น ช่วง deploy nginx ตอบ 502/503) ไม่ใช่ข้อมูลผิด ⇒ ลองใหม่ ไม่ทิ้ง
        if (res.status >= 500) {
          scheduleRetry();
          return;
        }

        if (!res.ok) {
          // Roll the UI back to what the server actually has instead of
          // leaving it stuck on an edit that never saved — a stray toast is
          // easy to miss, and the store would otherwise silently drift from
          // the persisted copy until the next unrelated reload. A fixed `id`
          // makes a repeated failure (e.g. sweep retrying every minute)
          // replace the existing toast instead of stacking a new one on top.
          toast.error("บันทึกข้อมูลไม่สำเร็จ กำลังโหลดข้อมูลล่าสุดกลับมา", { id: "tasksync-save-error" });
          await reloadFromServer();
          return;
        }

        // Success: bump version + base, and merge in the `code` the server
        // just assigned any newly-created task in this batch — this tab's
        // own state has no code for it yet (see task-repo.ts), so wait for
        // the next full reload would leave the task number blank a beat
        // longer than it needs to.
        const data = (await res.json().catch(() => null)) as { version?: number; codes?: Record<string, string> } | null;
        if (typeof data?.version === "number") versionRef.current = data.version;
        if (data?.codes) {
          const codes = data.codes;
          const current = useTaskStore.getState().tasks;
          let changed = false;
          const next = current.map((t) => {
            const code = codes[t.id];
            if (code && t.code !== code) {
              changed = true;
              return { ...t, code };
            }
            return t;
          });
          if (changed) {
            applyRemoteTasks(next);
            mine = next;
          }
        }
        baseRef.current = mine; // this snapshot is now the server truth
        // ของในเครื่องที่ค้างไว้ = บันทึกแล้ว · ยังมีของใหม่รอส่งอยู่ (pendingRef) ค่อยเก็บใหม่ถ้ารอบนั้นพลาด
        writeDraft(draftScope, null);
        if (retryDelayRef.current) {
          retryDelayRef.current = 0;
          toast.success("บันทึกสำเร็จแล้ว", { id: "tasksync-retry", duration: 3000 });
        }
        return;
      }

      // Merge kept losing the race every pass — vanishingly unlikely. Fall
      // back to a reload so the UI at least matches the server.
      await reloadFromServer();
    }

    function flushPending() {
      // ตัวจับเวลาที่เรียกมาถึงนี่ทำงานไปแล้ว — ล้าง id ด้วย ไม่งั้น canPullNow เห็น id ค้างเป็น
      // "ยังมีของรอบันทึก" ตลอดไป ⇒ หลังแก้อะไรครั้งเดียว ไม่ดึงของเพื่อน (ความคิดเห็นใหม่) อีกเลยจนรีเฟรช
      // (แบบเดียวกับ server-store-sync.tsx flushPending)
      timerRef.current = null;
      void flush(pendingRef.current);
    }

    // Triggers the server-side sweep (/api/report-task/tasks/sweep) and,
    // only if it actually changed something, reloads so this tab picks up
    // the applied flags/docks. The sweep computes and writes at most once
    // regardless of how many tabs/clients trigger it around the same time —
    // this is just a trigger, not the logic.
    async function runSweep() {
      try {
        const res = await fetch("/api/report-task/tasks/sweep", { method: "POST" });
        const data = (await res.json().catch(() => null)) as { changed?: boolean } | null;
        // มีของรอบันทึก/กำลังลองบันทึกใหม่อยู่ ⇒ อย่าดึงของเซิร์ฟเวอร์มาทับ (ของที่รอจะหาย) — จดไว้ ค่อยดึงตอนว่าง
        // บันทึกรอบถัดไปจะได้ 409 แล้ว merge กับผลของ sweep ตามปกติ
        if (data?.changed) {
          if (canPullNow()) await reloadFromServer();
          else signalRef.current = true;
        }
      } catch {
        // Offline or server down — next tick tries again.
      }
    }

    // Same trigger-only shape as runSweep, for the separate "ใกล้ถึงกำหนด"
    // reminder sweep (tasks/meetings/report cutoffs) — see
    // /api/report-task/reminders/sweep. Doesn't touch the task store, so no
    // reload needed either way.
    async function runReminderSweep() {
      try {
        await fetch("/api/report-task/reminders/sweep", { method: "POST" });
      } catch {
        // Offline or server down — next tick tries again.
      }
    }

    // Same trigger-only shape again, for the report-room penalty sweep (หัก
    // คะแนน HR เมื่อพลาด/ส่งช้ารายงาน — see /api/report-task/reports/sweep and
    // lib/report-penalty-sweep.ts). No-ops server-side until a company turns
    // the feature on at ตั้งค่า → ห้อง Report → หักคะแนน HR, so this is safe
    // to always trigger. Doesn't touch the task store either, no reload.
    async function runReportPenaltySweep() {
      try {
        await fetch("/api/report-task/reports/sweep", { method: "POST" });
      } catch {
        // Offline or server down — next tick tries again.
      }
    }

    fetch("/api/report-task/tasks", { cache: "no-store" })
      .then(async (r) => {
        versionRef.current = Number(r.headers.get("X-Data-Version")) || null;
        return r.json();
      })
      .then((tasks: Task[]) => {
        if (!cancelled && Array.isArray(tasks)) {
          applyRemoteTasks(tasks);
          baseRef.current = tasks;
          // ของที่บันทึกไม่ผ่านจากครั้งก่อน (ปิดหน้าไปตอนเซิร์ฟเวอร์ไม่ตอบ) — รวมกับของล่าสุดแล้วบันทึกต่อ
          const draft = readDraft(draftScope);
          if (draft) {
            const merged = applyTaskDraft(tasks, draft);
            if (JSON.stringify(merged) === JSON.stringify(tasks)) {
              writeDraft(draftScope, null); // ส่งตอนปิดหน้าไปถึงแล้ว — ไม่มีอะไรค้าง
            } else {
              applyRemoteTasks(merged);
              pendingRef.current = merged;
              toast.info("พบงานที่ยังบันทึกไม่สำเร็จจากครั้งก่อน — กำลังบันทึกให้", { id: "tasksync-draft", duration: 5000 });
            }
          }
        }
      })
      .catch(() => {
        toast.error("โหลดข้อมูลงานไม่สำเร็จ ลองรีเฟรชหน้า");
      })
      .finally(() => {
        loadedRef.current = true;
        if (!cancelled) {
          useTaskStore.setState({ loaded: true });
          if (pendingRef.current) flushPending(); // ของที่กู้มาจากเครื่อง
          void runSweep();
          void runReminderSweep();
          void runReportPenaltySweep();
        }
      });

    // Re-trigger periodically so a strict task gets docked (and any task gets
    // flagged as once-overdue) the moment its due date passes, even if
    // nobody touches the app in the meantime.
    //
    // Skipped while the tab is hidden. The sweep is a whole-org job, so N open
    // tabs were each waking the server every 60s to redo work that is
    // identical no matter who triggers it — on a 2-core box shared with the
    // workforce API that background chatter is not free, and a backgrounded
    // tab has nobody looking at the result anyway. A tab that comes back to
    // the foreground sweeps immediately (visibilitychange below), so nothing
    // is deferred longer than it takes someone to actually look.
    const sweepTimer = setInterval(() => {
      if (loadedRef.current && document.visibilityState === "visible") {
        void runSweep();
        void runReminderSweep();
        void runReportPenaltySweep();
      }
    }, 60_000);

    // A backgrounded tab skips the 60s sweepTimer above, but coming back to
    // the foreground shouldn't have to wait up to a minute to catch up — fire
    // once immediately on return instead.
    //
    // Also the real "about to be backgrounded" signal on iOS Safari (issue
    // E): switching apps there doesn't reliably fire `pagehide` or `unload`
    // before the page gets suspended — the app can be frozen or the tab's
    // process reclaimed with zero further JS execution, dropping whatever
    // was still sitting in `pendingRef` waiting on its 0ms debounce timer.
    // `visibilitychange` to "hidden", by contrast, is the one lifecycle
    // event iOS guarantees fires first — https://web.dev/articles/page-lifecycle-api
    // — so flush there too, using the same keepalive/no-retry path `pagehide`
    // already uses, rather than relying on `pagehide` alone.
    function onVisibilityChange() {
      if (!loadedRef.current) return;
      if (document.visibilityState === "visible") {
        void runSweep();
        void runReminderSweep();
        void runReportPenaltySweep();
        return;
      }
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      if (pendingRef.current) void flush(pendingRef.current, true);
    }
    document.addEventListener("visibilitychange", onVisibilityChange);

    // Pull in teammates' saves on a light poll so several people viewing the
    // same board converge on their own, instead of only finding out on the
    // next reload/save. Skip while the user has an unsaved edit in flight
    // (don't yank their work mid-type) or the tab is hidden.
    // Teammates' saves arrive as a realtime signal (task-repo.ts writeTasks
    // publishes { type: "store.changed", key: "tasks", version }) and this tab
    // pulls right away — the interval is only a safety net: every
    // TASK_POLL_MS while the pipe is down, once a minute while it's up.
    // Skip while an edit is in flight (don't overwrite it) or the tab is
    // hidden; a signal that lands then is remembered and pulled when safe.
    const signalRef = { current: false };
    let lastPull = Date.now();
    function canPullNow(): boolean {
      if (!loadedRef.current) return false;
      if (pendingRef.current || timerRef.current || savingRef.current > 0) return false; // edit in flight — don't overwrite it
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return false;
      return true;
    }
    async function pullTasks() {
      lastPull = Date.now();
      signalRef.current = false;
      const seqAtStart = saveSeqRef.current;
      try {
        // R1 — check the lightweight version-only endpoint first
        // (a few dozen bytes, no task rows touched) before paying for
        // a full GET of the company's whole task collection. Most
        // ticks find nothing changed, so this is the common case.
        const versionRes = await fetch("/api/report-task/tasks/version", { cache: "no-store" });
        const version = Number(versionRes.headers.get("X-Data-Version")) || null;
        if (version === versionRef.current) return; // nothing new
        if (pendingRef.current || timerRef.current) { signalRef.current = true; return; } // user started editing while we were checking
        const res = await fetch("/api/report-task/tasks", { cache: "no-store" });
        const tasks = (await res.json()) as Task[];
        if (cancelled || !Array.isArray(tasks)) return;
        // บันทึกเริ่ม/จบระหว่างรอ — ชุดนี้อาจเก่ากว่าที่เพิ่งบันทึก ทิ้งไป รอบหน้าค่อยดึงใหม่
        if (pendingRef.current || timerRef.current || savingRef.current > 0 || saveSeqRef.current !== seqAtStart) {
        signalRef.current = true;
        return;
      }
        versionRef.current = Number(res.headers.get("X-Data-Version")) || version;
        applyRemoteTasks(tasks);
        baseRef.current = tasks;
      } catch {
        signalRef.current = true; // transient — next tick tries again
      }
    }
    const offRealtime = subscribeRealtime((event) => {
      const relevant =
        event.type === "realtime.reconnected" ||
        (event.type === "store.changed" &&
          event.key === "tasks" &&
          !(typeof event.version === "number" && versionRef.current != null && event.version <= versionRef.current));
      if (!relevant) return;
      if (canPullNow()) void pullTasks();
      else signalRef.current = true;
    });
    function onVisibleForSignal() {
      // กลับมาที่แท็บ = เช็กของใหม่เลย (เดิมเช็กเฉพาะตอนมีสัญญาณค้าง — ช่องสดเงียบเลยไม่รู้ว่ามีของใหม่)
      if (document.visibilityState === "visible" && canPullNow()) void pullTasks();
    }
    document.addEventListener("visibilitychange", onVisibleForSignal);
    // ตัวจับเวลาเดินทุกวินาที (ไม่ดึงอะไรถ้ายังไม่ถึงรอบ) — เปิดหน้างานอยู่เช็กทุก 3 วิ · ช่องสดหลุดทุก 5 วิ · ช่องสดต่ออยู่ทุก 60 วิ
    // (เดิมเดินทุก 5 วิ รอบที่เหลื่อมกันทำให้ช้าได้ 10 วิ — วัดตอนจำลองช่องสดเงียบ 8/11/2569)
    const pollTimer = ENABLE_TASK_POLL
      ? setInterval(() => {
          if (!canPullNow()) return;
          const fallbackMs = openTaskSheets > 0 ? OPEN_SHEET_POLL_MS : realtimeStatus() === "open" ? REALTIME_FALLBACK_MS : TASK_POLL_MS;
          if (!signalRef.current && Date.now() - lastPull < fallbackMs) return;
          void pullTasks();
        }, 1000)
      : null;

    // Write-through: save after changes settle. Skips writes until the
    // initial load has completed so we never overwrite the server with
    // seed/empty state. Fires on the next tick (0ms), not a longer debounce
    // — every mutation left is a single discrete click (status dropdown,
    // ผ่าน/ไม่ผ่าน, checklist toggle, reaction, ...), so there's no real
    // burst to coalesce, only React's own state-update
    // batching within one click handler, which a 0ms setTimeout still
    // collapses into a single write. Skips writes until the initial load
    // has completed so we never overwrite the server with seed/empty state,
    // and skips remote-originated updates (`applyingRemoteRef`) so a poll or
    // merge never gets mistaken for a user edit and echoed straight back.
    const unsub = useTaskStore.subscribe((state, prev) => {
      if (!loadedRef.current || state.tasks === prev.tasks) return;
      if (applyingRemoteRef.current) return;
      if (timerRef.current) clearTimeout(timerRef.current);
      pendingRef.current = state.tasks;
      timerRef.current = setTimeout(flushPending, 0);
    });

    // Tab close / hard refresh — the component won't get a chance to unmount
    // cleanly, so catch it here too. `keepalive: true` lets this specific
    // request survive the page actually going away.
    function flushOnUnload() {
      void flush(pendingRef.current, true);
    }
    window.addEventListener("pagehide", flushOnUnload);

    return () => {
      cancelled = true;
      unsub();
      clearInterval(sweepTimer);
      if (pollTimer) clearInterval(pollTimer);
      offRealtime();
      document.removeEventListener("visibilitychange", onVisibleForSignal);
      if (timerRef.current) clearTimeout(timerRef.current);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", flushOnUnload);
      flushPending();
    };
    // draftScope (บริษัท:ผู้ใช้) คงที่ตลอด session — สลับบริษัทคือโหลดหน้าใหม่ทั้งหน้า ไม่ต้องตั้งตัวซิงก์ใหม่
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return null;
}
