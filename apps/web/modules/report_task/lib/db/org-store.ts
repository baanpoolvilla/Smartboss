import "server-only";
import { LruMap } from "@/lib/lru-map";
import { dropDuplicateNotifications } from "@/modules/report_task/lib/notification-dedupe";
import { prisma } from "@smartboss/database";
import { announceNotification } from "@/lib/notify-push";
import { postMeetingCard, postTaskCard } from "@/modules/chat/data/task-cards";
import { postTaskDueRequestCard, postTaskReviewCard } from "@/modules/chat/data/approval-cards";
import { loadNotificationPrefs } from "@/lib/notification-prefs";
import { isTopicOn, topicForReportNotification } from "@/modules/notifications/prefs";
import { publishToOrg, publishToUsers } from "@/lib/realtime/server";

import { fileForStoreKey, type StoreKey } from "./store-registry";
import { fastWriteStore } from "./store-fast-write";
import { removedItems } from "../removed-items";
import { logDeletions } from "./deletion-audit";
import { forgetDeltas, recordWrite, snapshotAt } from "./store-delta-log";
import { absorbedIdSet, groupAttachmentNotifications } from "./attachment-notif-group";
import { groupTaskCommentNotifications } from "./comment-notif-group";

/**
 * ที่เก็บข้อมูลของโมดูลรายงานและงาน — Postgres แยกตามบริษัท
 *
 * มาแทน json-store.ts / tasks-repo.ts ของต้นทาง ที่เขียนลงไฟล์ JSON ใน data/
 * ซึ่งใช้กับระบบหลายบริษัทไม่ได้ (ทุกบริษัทจะเห็นไฟล์เดียวกัน) และเขียนไม่ได้
 * บน serverless
 *
 * สัญญากับฝั่ง client ไม่เปลี่ยนเลย — ยังเป็น "อ่านทั้งก้อน / เขียนทั้งก้อน"
 * พร้อม version สำหรับกันสองแท็บเขียนทับกัน จึงไม่ต้องแก้ UI หรือ store ใด ๆ
 */

/** คีย์ที่อนุญาต = whitelist เดิมของต้นทาง + tasks ที่มี route แยก */
export function isValidStoreKey(key: string): boolean {
  return key === "tasks" || fileForStoreKey(key) !== null;
}

export type { StoreKey };

export interface StoreRead<T> {
  /** null = บริษัทนี้ยังไม่เคยบันทึกคีย์นี้ */
  data: T | null;
  version: number;
}

export async function readStore<T>(orgId: string, key: string): Promise<StoreRead<T>> {
  if (BIG_READ_KEYS.has(key)) return readBigStore<T>(orgId, key);
  const row = await prisma.reportTaskStore.findUnique({
    where: { orgId_key: { orgId, key } },
    select: { data: true, version: true },
  });
  return row ? { data: row.data as T, version: row.version } : { data: null, version: 0 };
}

/**
 * หลายคีย์เล็กของบริษัทเดียวในคิวรีเดียว — คืนเฉพาะคีย์ที่มีแถว (ก้อนใหญ่ใช้ readStore ซึ่งจำไว้ในหน่วยความจำ)
 */
export async function readStores(orgId: string, keys: string[]): Promise<Map<string, unknown>> {
  const rows = await prisma.reportTaskStore.findMany({ where: { orgId, key: { in: keys } }, select: { key: true, data: true } });
  return new Map(rows.map((r) => [r.key, r.data]));
}

/** เหมือน readStore ของหลายคีย์ในคิวรีเดียว — คีย์ที่ไม่มีแถว = { data: null, version: 0 } · ก้อนใหญ่ (isBigStoreKey) ให้ใช้ readStore */
export async function readStoresVersioned(orgId: string, keys: string[]): Promise<Map<string, StoreRead<unknown>>> {
  const rows = await prisma.reportTaskStore.findMany({ where: { orgId, key: { in: keys } }, select: { key: true, data: true, version: true } });
  const found = new Map(rows.map((r) => [r.key, { data: r.data as unknown, version: r.version }]));
  return new Map(keys.map((key) => [key, found.get(key) ?? { data: null, version: 0 }]));
}

export function isBigStoreKey(key: string): boolean {
  return BIG_READ_KEYS.has(key);
}

/**
 * คีย์ก้อนใหญ่ (หลายร้อย KB – หลาย MB) — จำก้อนล่าสุดไว้ในโปรเซส ถามฐานข้อมูลแค่ version + updated_at
 *
 * prod 20/11/2569 (หลัง 81ab6c9 แล้ว): คิวรีช้า ≥300ms วันละ ~4,800 ครั้ง ตัวที่เยอะสุดคือ ReportTaskStore.findUnique
 * ทั้งที่ CPU/RAM ว่าง (load 0.07) — ต้นทุนคือดึงก้อน 1–3 MB จาก Postgres แล้วแปลง JSON ในโปรเซสเว็บทุกครั้ง
 * (ตัวเตือน ตัวหักคะแนน การเขียนแจ้งเตือนที่ต้องอ่านก้อนเดิมก่อน ฯลฯ ~120 จุดที่เรียก readStore)
 *
 * ผลลัพธ์เหมือนเดิมทุกอย่าง: คืน "สำเนา" ทุกครั้ง (ผู้เรียกแก้ไขของที่ได้ไปได้เหมือนเดิม ไม่กระทบชุดที่จำไว้)
 * ตรงกับฐานข้อมูลเสมอ: ทุกการเขียนขยับ version, เทียบ updated_at ด้วยกันกรณีล้างคีย์แล้วนับใหม่
 * และโปรเซสอื่นเขียนก็เห็นจาก version ที่เปลี่ยน · ปิดได้ด้วย BIG_STORE_CACHE=0
 */
const BIG_READ_KEYS =
  process.env.BIG_STORE_CACHE === "0" ? new Set<string>() : new Set<string>(["report-feed", "notifications", "activity-log", "reminder-sent-log"]);

type BigEntry = { version: number; stamp: number; data: unknown; json?: string };
const gBig = globalThis as unknown as { __bigStoreRead?: Map<string, BigEntry> };
const bigStoreRead = (gBig.__bigStoreRead ??= new LruMap<string, BigEntry>(800)); // 4 คีย์ × 200 บริษัท

const stampOf = (d: unknown): number => (d instanceof Date ? d.getTime() : 0);

/** กำลังดึงก้อนอยู่ (ต่อบริษัท+คีย์+รุ่น) — บันทึกครั้งเดียวแล้วทุกแท็บดึงพร้อมกัน ให้ดึง+แปลงหลาย MB รอบเดียว · เอาออกทันทีที่เสร็จ */
type BigRow = { data: unknown; version: number; updatedAt: Date } | null;
const gBigLoading = globalThis as unknown as { __bigStoreLoading?: Map<string, Promise<BigRow>> };
const bigLoading = (gBigLoading.__bigStoreLoading ??= new Map<string, Promise<BigRow>>());

function loadBigRow(orgId: string, key: string, id: string, pendingId: string): Promise<BigRow> {
  let pending = bigLoading.get(pendingId);
  if (!pending) {
    pending = Promise.resolve(
      prisma.reportTaskStore.findUnique({
        where: { orgId_key: { orgId, key } },
        select: { data: true, version: true, updatedAt: true },
      }),
    )
      .then((row) => {
        if (!row) bigStoreRead.delete(id);
        else {
          const cur = bigStoreRead.get(id);
          if (!cur || row.version >= cur.version) bigStoreRead.set(id, { version: row.version, stamp: stampOf(row.updatedAt), data: row.data });
        }
        return row;
      })
      .finally(() => bigLoading.delete(pendingId));
    bigLoading.set(pendingId, pending);
  }
  return pending;
}

/**
 * สำเนาของก้อนที่จำไว้ สร้างจากข้อความ JSON (แบบเดียวกับ task-cache.ts) — เร็วกว่า structuredClone ราว 2 เท่า
 * prod 26/12/2569: ระหว่างทำสำเนาเซิร์ฟเวอร์รับคำขออื่นไม่ได้ (CPU profile) · ค่าเท่ากันเพราะมาจาก jsonb
 */
const copyOf = (entry: { data: unknown; json?: string }): unknown => JSON.parse((entry.json ??= JSON.stringify(entry.data)));

async function readBigStore<T>(orgId: string, key: string): Promise<StoreRead<T>> {
  const id = `${orgId}:${key}`;
  const head = await prisma.reportTaskStore.findUnique({
    where: { orgId_key: { orgId, key } },
    select: { version: true, updatedAt: true },
  });
  if (!head) {
    bigStoreRead.delete(id);
    return { data: null, version: 0 };
  }
  const hit = bigStoreRead.get(id);
  if (hit && hit.version === head.version && hit.stamp === stampOf(head.updatedAt)) {
    return { data: copyOf(hit) as T, version: hit.version };
  }
  const row = await loadBigRow(orgId, key, id, `${id}:${head.version}:${stampOf(head.updatedAt)}`);
  if (!row) return { data: null, version: 0 };
  // ทุกคนได้สำเนาของตัวเอง — ชุดต้นฉบับอยู่ในที่จำไว้
  const cur = bigStoreRead.get(id);
  return { data: copyOf(cur && cur.data === row.data ? cur : { data: row.data }) as T, version: row.version };
}

/** เลข version ของหลายคีย์ในคิวรีเดียว — คีย์ที่ไม่มีแถว = 0 (เท่ากับ readStoreVersion) */
export async function readStoreVersions(orgId: string, keys: string[]): Promise<Map<string, number>> {
  const rows = await prisma.reportTaskStore.findMany({ where: { orgId, key: { in: keys } }, select: { key: true, version: true } });
  const found = new Map(rows.map((r) => [r.key, r.version]));
  return new Map(keys.map((key) => [key, found.get(key) ?? 0]));
}

/** แค่เลข version ของคีย์ (0 = ยังไม่เคยบันทึก) — ให้ poll เช็คว่ามีอะไรใหม่ไหม
 * โดยไม่ต้องดึง data ทั้งก้อน (ฟีดรายงานใหญ่หลาย MB) */
export async function readStoreVersion(orgId: string, key: string): Promise<number> {
  const row = await prisma.reportTaskStore.findUnique({
    where: { orgId_key: { orgId, key } },
    select: { version: true },
  });
  return row?.version ?? 0;
}

export type StoreWrite =
  | { ok: true; version: number }
  | { ok: false; conflict: true; currentVersion: number };

/**
 * เขียนทั้งก้อน พร้อมตรวจ optimistic concurrency
 *
 * expectedVersion = null → เขียนทับโดยไม่ตรวจ (ใช้ตอน client ยังไม่เคยอ่าน)
 * ไม่ตรงกับที่เก็บอยู่ → คืน conflict ให้ client โหลดใหม่ (ตอบ 409)
 *
 * ใช้ updateMany ที่มี version ในเงื่อนไข ทำให้การตรวจกับการเขียนเป็นก้าวเดียว
 * ถ้าแยกเป็น read-then-write สองคำขอที่มาพร้อมกันจะผ่านการตรวจทั้งคู่แล้วทับกัน
 */
/** แถวที่ "เพิ่งเพิ่ม" (id ไม่อยู่ในก้อนเดิม) และซ้ำกับของที่มีอยู่ หรือซ้ำกันเอง — ตัดทิ้ง · แถวเดิมไม่แตะ */
function dropFreshDuplicates(beforeData: unknown, afterData: unknown): unknown {
  if (!Array.isArray(afterData)) return afterData;
  const before = Array.isArray(beforeData) ? (beforeData as { id?: unknown }[]) : [];
  const known = new Set(before.map((n) => n?.id));
  const after = afterData as { id?: unknown }[];
  const fresh = after.filter((n) => !known.has(n?.id));
  if (fresh.length === 0) return afterData;
  const kept = new Set(dropDuplicateNotifications(fresh as Parameters<typeof dropDuplicateNotifications>[0], before as Parameters<typeof dropDuplicateNotifications>[1]));
  return after.filter((n) => known.has(n?.id) || kept.has(n as never));
}

export async function writeStore(
  orgId: string,
  key: string,
  data: unknown,
  expectedVersion: number | null,
  updatedBy?: string
): Promise<StoreWrite> {
  // แจ้งเตือนของงาน/รายงาน: เทียบก้อนเก่ากับก้อนใหม่ แล้วเด้ง/มีเสียงให้ผู้รับทันที — ทำที่นี่ที่เดียว
  // เพราะมีหลายทางที่บันทึกคีย์นี้ (หน้าเว็บ PUT, ตัวเตือนใกล้ถึงกำหนด, สรุปงาน, คำขอแก้คะแนน ฯลฯ)
  if (key === NOTIFICATIONS_KEY) {
    const before = await readStore<unknown>(orgId, key);
    // กันเบิ้ลทุกทางที่เขียนคีย์นี้ (หน้าเว็บ ตัวเตือน ตัวหักคะแนน คำขอ ฯลฯ) — แถวใหม่ที่ซ้ำกับของเดิม/กันเอง ตัดทิ้ง
    // (ผู้ใช้ 19/10/2569 "ทั้งระบบนะ กันไว้ก่อนเลย" · กติกาใน notification-dedupe.ts)
    const pruned = dropFreshDuplicates(before.data, pruneNotifications(data));
    const result = await writeStoreRaw(orgId, key, pruned, expectedVersion, updatedBy);
    if (result.ok) {
      announceNewNotifications(orgId, before.data, pruned);
      // แจ้งเตือนเป็นของรายคน — บอกเฉพาะคนที่ของตัวเองเปลี่ยน ไม่ปลุกทั้งบริษัท
      try {
        const changed = changedNotificationOwners(before.data, pruned);
        if (changed.length > 0) publishToUsers(changed, { type: "store.changed", key, version: result.version });
      } catch {
        // ท่อสดพลาดต้องไม่ทำให้การบันทึกพลาดตาม
      }
    }
    return result;
  }
  // ก้อนเก่าต้องหยิบก่อนเขียน — ใช้หาว่ารอบนี้มีอะไรถูกลบ (TOR แถว 144)
  const prior = await priorForDeletionLog(orgId, key, expectedVersion);
  const result = await writeStoreRaw(orgId, key, data, expectedVersion, updatedBy);
  if (result.ok) {
    recordWrite(orgId, key, result.version, data); // ให้เครื่องอื่นดึงเฉพาะส่วนที่เปลี่ยน (store-delta-log.ts)
    announceStoreChanged(orgId, key, result.version);
    if (prior) await logStoreChange(orgId, key, prior.data, data, updatedBy);
  }
  return result;
}

/**
 * คีย์ที่เป็นข้อมูลที่คนสร้างเอง — ลบอะไรข้างในต้องมีประวัติ
 * ไม่รวมของที่ระบบหมุนเอง (แจ้งเตือน ประวัติกิจกรรม กันส่งซ้ำ โควตา AI สำเนาจากระบบบุคคล) ไม่งั้นประวัติท่วม
 */
const DELETION_LOG_KEYS = new Set<string>([
  "report-feed",
  "projects",
  "project-groups",
  "project-topics",
  "project-templates",
  "meetings",
  "todos",
  "people-groups",
  "stickers",
  "report-tags",
  "issue-reports",
  "leave-types",
  "settings-access",
]);

async function priorForDeletionLog(orgId: string, key: string, expectedVersion: number | null): Promise<{ data: unknown } | null> {
  if (!DELETION_LOG_KEYS.has(key)) return null;
  try {
    const known = expectedVersion ? snapshotAt(orgId, key, expectedVersion) : undefined;
    return known !== undefined ? { data: known } : { data: (await readStore<unknown>(orgId, key)).data };
  } catch (err) {
    console.error("[audit] อ่านก้อนเดิมเพื่อจดประวัติการลบไม่ได้", key, err);
    return null;
  }
}

async function logStoreChange(orgId: string, key: string, before: unknown, after: unknown, userId: string | undefined) {
  try {
    // สิทธิ์เข้าหน้าตั้งค่า: เก็บก่อน-หลังของคนที่เปลี่ยน (ไม่ใช่อาร์เรย์ของรายการ)
    if (key === "settings-access") await logDeletions(orgId, userId, `store:${key}`, changedAccess(before, after), "SETTINGS_ACCESS_CHANGED");
    else await logDeletions(orgId, userId, `store:${key}`, removedItems(before, after, key));
  } catch (err) {
    console.error("[audit] หาประวัติการลบไม่สำเร็จ", key, err);
  }
}

function changedAccess(before: unknown, after: unknown) {
  const map = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
  const a = map(before);
  const b = map(after);
  return [...new Set([...Object.keys(a), ...Object.keys(b)])]
    .filter((userId) => JSON.stringify(a[userId]) !== JSON.stringify(b[userId]))
    .map((userId) => ({ in: "settings-access", id: userId, before: a[userId] ?? null, after: b[userId] ?? null }));
}

/**
 * บอกทุกแท็บในบริษัททันทีว่าคีย์นี้เปลี่ยนเป็นรุ่นไหน (ผ่านท่อสด /api/realtime) —
 * ส่งแค่ชื่อคีย์กับเลขรุ่น ไม่มีข้อมูล แท็บที่ถือรุ่นเก่ากว่าค่อยดึงเอง (ServerStoreSync)
 * แทนการให้ทุกแท็บถามซ้ำทุก 4 วินาที — ส่งไม่ถึงก็ไม่เป็นไร poll สำรองยังเก็บตกให้
 */
function announceStoreChanged(orgId: string, key: string, version: number) {
  try {
    publishToOrg(orgId, { type: "store.changed", key, version });
  } catch {
    // ท่อสดพลาดต้องไม่ทำให้การบันทึกพลาดตาม
  }
}

const NOTIFICATIONS_KEY = "notifications";

/** เก็บแจ้งเตือนไว้กี่วัน / กี่รายการต่อคน — ก่อนหน้านี้ไม่เคยลบเลย ก้อนโตถึง 1.6 MB */
const NOTIFICATION_RETENTION_DAYS = 60;
/**
 * แถวที่ "อ่านแล้ว" เก็บสั้นกว่า (ผู้ใช้ 19/11/2569) — ก้อนแจ้งเตือนเขียนใหม่ทั้งก้อนทุกครั้งที่มีคนกดอ่าน
 * prod 19/11: 3,882 แถว 2.1 MB อ่านแล้ว 89% ⇒ ฐานข้อมูลสะดุด ~0.5–1 วิ ทุกครั้ง ทุกคนรอคิว
 * ยังไม่อ่านเก็บ 60 วันเหมือนเดิม (ตัวเลขแดง/ป้ายบนการ์ดไม่เปลี่ยน)
 */
const NOTIFICATION_READ_RETENTION_DAYS = 30;
const NOTIFICATION_MAX_PER_USER = 300;

interface OwnedNotification {
  id?: unknown;
  userId?: unknown;
  createdAt?: unknown;
  read?: unknown;
}

/** ตัดแจ้งเตือนเก่าเกินกำหนด (อ่านแล้ว 30 วัน · ยังไม่อ่าน 60 วัน) + เกินโควตาต่อคน (เก็บรายการใหม่สุด) — ของที่ไม่ใช่อาร์เรย์คืนเดิม */
export function pruneNotifications(data: unknown, now: number = Date.now()): unknown {
  if (!Array.isArray(data)) return data;
  const cutoff = now - NOTIFICATION_RETENTION_DAYS * 86_400_000;
  const readCutoff = now - NOTIFICATION_READ_RETENTION_DAYS * 86_400_000;
  const sorted = [...(data as OwnedNotification[])].sort((a, b) =>
    String(b?.createdAt ?? "").localeCompare(String(a?.createdAt ?? ""))
  );
  const perUser = new Map<string, number>();
  return sorted.filter((n) => {
    const t = Date.parse(String(n?.createdAt ?? ""));
    if (Number.isFinite(t) && t < cutoff) return false;
    if (Number.isFinite(t) && t < readCutoff && n?.read === true) return false;
    const owner = String(n?.userId ?? "");
    const count = (perUser.get(owner) ?? 0) + 1;
    perUser.set(owner, count);
    return count <= NOTIFICATION_MAX_PER_USER;
  });
}

/** userId ที่แจ้งเตือนของตัวเองเพิ่ม/หาย/เปลี่ยนสถานะอ่าน ระหว่างก้อนเก่ากับใหม่ */
function changedNotificationOwners(beforeData: unknown, afterData: unknown): string[] {
  const sig = (data: unknown) => {
    const m = new Map<string, string>();
    for (const n of Array.isArray(data) ? (data as OwnedNotification[]) : []) {
      if (typeof n?.id === "string") m.set(n.id, `${String(n.userId)}|${n.read === true}`);
    }
    return m;
  };
  const a = sig(beforeData);
  const b = sig(afterData);
  const owners = new Set<string>();
  for (const [id, v] of a) if (b.get(id) !== v) owners.add(v.split("|")[0]!);
  for (const [id, v] of b) if (a.get(id) !== v) owners.add(v.split("|")[0]!);
  return [...owners].filter((u) => u && u !== "undefined");
}

/**
 * บันทึกแจ้งเตือนจากเครื่องของผู้ใช้คนหนึ่ง — เครื่องถือแค่ของตัวเอง (GET ส่งให้เฉพาะ
 * ของเจ้าของ) จึงเขียนทับทั้งก้อนตรง ๆ ไม่ได้ ไม่งั้นของคนอื่นหายหมด รวมให้ที่นี่:
 *   - ของตัวเอง: ใช้ตามที่เครื่องส่งมา (อ่านแล้ว/ลบ/ใหม่)
 *   - ของคนอื่นที่เครื่องเพิ่งสร้าง (มอบหมายงาน แท็ก ตอบกลับ ...): เพิ่มเข้าไป
 *   - ของคนอื่นที่มีอยู่แล้ว: คงไว้ แก้จากเครื่องคนอื่นไม่ได้
 * เครื่องที่ถือรุ่นล่าสุด (expectedVersion ตรง) = ของตัวเองใช้ตามที่ส่งมาทั้งหมด รวมการลบ
 * เครื่องที่ถือรุ่นเก่ากว่า (มีแจ้งเตือนใหม่เข้ามาหลังเครื่องนั้นโหลด หรือเปิดอีกเครื่อง) =
 * ไม่ลบอะไรเลย แค่เพิ่ม/อัปเดต และ "อ่านแล้ว" ไม่ย้อนกลับ — กันแจ้งเตือนที่เครื่องยังไม่เคย
 * เห็นหายไปเพราะเครื่องนั้นส่งรายการเก่ากลับมา ไม่ตอบ 409 ให้เครื่อง (รวมรายคนแล้วไม่มีทาง
 * ทับของคนอื่น) อ่าน-รวม-เขียนพร้อมตรวจรุ่นเอง ชนกันก็ลองใหม่
 */
export async function writeOwnNotifications(
  orgId: string,
  userId: string,
  incoming: unknown,
  expectedVersion: number | null
): Promise<StoreWrite> {
  const sent = (Array.isArray(incoming) ? (incoming as OwnedNotification[]) : []).filter(
    (n) => n && typeof n.id === "string" && typeof n.userId === "string"
  );
  const sentMine = sent.filter((n) => n.userId === userId);
  let last: StoreWrite = { ok: false, conflict: true, currentVersion: 0 };
  for (let attempt = 0; attempt < 5; attempt++) {
    const current = await readStore<OwnedNotification[]>(orgId, NOTIFICATIONS_KEY);
    const stored = Array.isArray(current.data) ? current.data : [];
    const storedIds = new Set(stored.map((n) => n?.id));
    const storedMine = stored.filter((n) => n?.userId === userId);

    let myItems: OwnedNotification[];
    if (expectedVersion !== null && expectedVersion === current.version) {
      myItems = sentMine;
    } else {
      const storedById = new Map(storedMine.map((n) => [n.id, n]));
      const sentIds = new Set(sentMine.map((n) => n.id));
      myItems = [
        ...sentMine.map((n) => {
          const prev = storedById.get(n.id);
          return prev?.read === true && n.read !== true ? { ...n, read: true } : n;
        }),
        ...storedMine.filter((n) => !sentIds.has(n.id)),
      ];
    }

    // แนบไฟล์ทีละไฟล์ในงานเดิม = รวมเป็นแถวเดียว (attachment-notif-group.ts) — แจ้งเตือนแบบอื่นผ่านเหมือนเดิม
    const absorbed = absorbedIdSet(stored);
    // ของคนอื่นที่เครื่องนี้เพิ่งสร้าง — ตัดตัวที่ซ้ำกับที่มีอยู่แล้ว (สองเครื่อง/ติ๊กซ้ำสร้างแจ้งเตือนเดิมสองรอบ ดู notification-dedupe.ts)
    const freshOthers = dropDuplicateNotifications(
      sent.filter((n) => n.userId !== userId && !storedIds.has(n.id) && !absorbed.has(n.id as string)),
      stored as Parameters<typeof dropDuplicateNotifications>[1]
    );
    const byFile = groupAttachmentNotifications(freshOthers, stored.filter((n) => n?.userId !== userId));
    // คอมเมนต์ข้อความในงานเดิมที่ยังไม่อ่าน = รวมเป็นแถวเดียวแบบเฟซบุ๊ก (comment-notif-group.ts) ไม่เด้งซ้ำ
    const grouped = groupTaskCommentNotifications(byFile.incoming, byFile.stored);
    const merged = [
      ...(absorbed.size > 0 ? myItems.filter((n) => !absorbed.has(n.id as string)) : myItems),
      ...grouped.incoming,
      ...grouped.stored,
    ];
    last = await writeStore(orgId, NOTIFICATIONS_KEY, merged, current.version || null, userId);
    if (last.ok) return last;
  }
  return last;
}

/**
 * ลบแจ้งเตือนของ "ทุกคน" ที่พูดถึงงาน/ประชุมที่ถูกลบไปแล้ว — เครื่องของคนลบล้างได้แค่กระดิ่งของตัวเอง
 * (writeOwnNotifications ไม่ให้แตะของคนอื่น) เดิมผู้รับคนอื่นยังเห็น "ประชุม … เริ่มในอีก 1 วัน" ของประชุมที่ลบแล้ว
 * (ผู้ใช้ 30/10/2569 "เวลาลบหรือยกเลิกอะไรแล้วแจ้งเตือนนั้นต้องหายไปด้วย") · ไม่ throw — การลบสำเร็จไปแล้ว
 */
export async function removeNotificationsFor(orgId: string, ref: { taskIds?: string[]; meetingIds?: string[]; projectIds?: string[] }): Promise<void> {
  const taskIds = new Set(ref.taskIds ?? []);
  const meetingIds = new Set(ref.meetingIds ?? []);
  // ลบโปรเจกต์ → แจ้งเตือนที่ลิงก์ไปหน้าโปรเจกต์นั้น ("เพิ่มคุณเข้าโปรเจกต์" ฯลฯ) ลบตาม (13/11/2569) · งานยังอยู่ แจ้งเตือนงานไม่แตะ
  const projectIds = new Set(ref.projectIds ?? []);
  if (taskIds.size === 0 && meetingIds.size === 0 && projectIds.size === 0) return;
  const linkIds = (link: string, param: string) =>
    [...link.matchAll(new RegExp(`[?&]${param}=([^&#]+)`, "g"))].map((m) => decodeURIComponent(m[1]!));
  const matches = (n: StoredNotification) => {
    if (typeof n?.taskId === "string" && taskIds.has(n.taskId)) return true;
    if (typeof n?.meetingId === "string" && meetingIds.has(n.meetingId)) return true;
    if (typeof n?.link !== "string") return false;
    // ลิงก์งานมีทั้ง task= (ตัวเตือนใกล้ถึงกำหนด) และ highlight= (แจ้งเตือนงานรุ่นเก่า) — เหมือน removeTaskNotifications ฝั่งเครื่อง
    const projectInLink = /^\/report-task\/projects\/([^/?#]+)/.exec(n.link)?.[1];
    return (
      [...linkIds(n.link, "task"), ...linkIds(n.link, "highlight")].some((id) => taskIds.has(id)) ||
      linkIds(n.link, "meeting").some((id) => meetingIds.has(id)) ||
      (!!projectInLink && projectIds.has(decodeURIComponent(projectInLink)))
    );
  };
  try {
    for (let attempt = 0; attempt < 5; attempt++) {
      const current = await readStore<StoredNotification[]>(orgId, NOTIFICATIONS_KEY);
      if (!Array.isArray(current.data)) return;
      const kept = current.data.filter((n) => !matches(n));
      if (kept.length === current.data.length) return;
      const res = await writeStore(orgId, NOTIFICATIONS_KEY, kept, current.version || null);
      if (res.ok) return;
    }
  } catch (err) {
    console.error("[org-store] removeNotificationsFor failed", err);
  }
}

/** แจ้งเตือนเฉพาะของผู้ใช้คนนี้ — ให้ GET ส่งไปที่เครื่อง (ของคนอื่นไม่ออกจากเซิร์ฟเวอร์) */
export function ownNotifications(data: unknown, userId: string): unknown {
  return Array.isArray(data) ? (data as OwnedNotification[]).filter((n) => n?.userId === userId) : data;
}

interface StoredNotification {
  id?: unknown;
  userId?: unknown;
  byUserId?: unknown;
  message?: unknown;
  read?: unknown;
  link?: unknown;
  kind?: unknown;
  topicName?: unknown;
  grouped?: unknown;
  quiet?: unknown;
  taskId?: unknown;
  meetingId?: unknown;
}

/** แถวที่เพิ่งเพิ่มในรอบนี้ → เด้งถึงผู้รับ */
function announceNewNotifications(orgId: string, beforeData: unknown, afterData: unknown) {
  if (!Array.isArray(afterData)) return;
  const known = new Set(
    (Array.isArray(beforeData) ? (beforeData as StoredNotification[]) : []).map((n) => n?.id).filter((id) => typeof id === "string")
  );
  const fresh = (afterData as StoredNotification[])
    .filter(
      (n) =>
        n &&
        typeof n.id === "string" &&
        !known.has(n.id) &&
        typeof n.userId === "string" &&
        // ตัวเองทำถึงตัวเอง = ไม่ต้องเด้ง (ตัวเตือนอัตโนมัติ byUserId = "system" ยังเด้งตามปกติ)
        n.userId !== n.byUserId &&
        n.read !== true &&
        // "room_post" = สรุปทุกโพสต์ให้เจ้าของดูภาพรวม ไม่ใช่เรื่องถึงตัว — อยู่ในกระดิ่งแต่ไม่เด้ง
        n.kind !== "room_post" &&
        // แนบไฟล์ต่อในงานเดิม (รวมเข้าแถวเดิมแล้ว) — อันแรกเด้งไปแล้ว ไม่เด้งซ้ำทุกไฟล์
        n.grouped !== true &&
        // แถวเงียบ (งานชุดแรกตอนสร้างโปรเจกต์) — อยู่ในกระดิ่ง นับเลขแดง แต่ไม่เด้ง ไม่ส่งมือถือ
        n.quiet !== true
    )
    // กันก้อนแปลก ๆ (เช่น เครื่องเก่าบันทึกทับ) ยิงเป็นร้อย — ของจริงต่อครั้งมีไม่กี่แถว
    .slice(0, 100);
  if (fresh.length === 0) return;
  // เชิญเข้าประชุม → การ์ดนัดประชุมในแชทส่วนตัวคนเชิญ ↔ คนถูกเชิญ
  for (const n of fresh) {
    if (typeof n.byUserId !== "string" || n.byUserId === "system" || typeof n.link !== "string") continue;
    if (typeof n.message !== "string" || !/แท็กคุณในประชุม "/.test(n.message)) continue;
    const meetingId = /[?&]meeting=([^&#]+)/.exec(n.link)?.[1];
    if (meetingId) void postMeetingCard(orgId, { inviterId: n.byUserId, inviteeId: n.userId as string, meetingId: decodeURIComponent(meetingId) });
  }
  // มอบหมายงานโดยคน (ไม่ใช่รอบอัตโนมัติ "system" / ข้ามรอบงานทำซ้ำ) → การ์ดงานในแชทส่วนตัวคนมอบหมาย ↔ ผู้รับ
  // (ผู้ใช้ 30/10/2569 — เปิดงานจากที่ไหนก็ได้ ให้เจ้าตัวรู้ในแชท · ไม่ขึ้นกับการตั้งค่าแจ้งเตือน เพราะเป็นข้อความแชทไม่ใช่การเด้ง)
  // ขอเลื่อนกำหนดส่งงาน → การ์ดในห้อง "คำขออนุมัติ" ของคนที่ได้แจ้งเตือนนี้ (คนอนุมัติ — ผู้ใช้ 18/11/2569)
  // คนได้แจ้งเตือน = คนมอบหมาย / ผู้ดูแลโปรเจกต์ / Boss เฉพาะงานที่ไม่มีคนอื่นอนุมัติ (requestDueDateChange) — Boss ไม่ได้ของคนอื่น
  for (const n of fresh) {
    if (n.kind !== "task_due_request" || typeof n.taskId !== "string" || typeof n.byUserId !== "string" || n.byUserId === "system") continue;
    if (typeof n.message !== "string" || !n.message.includes("ขอเลื่อนกำหนดส่งงาน")) continue;
    void postTaskDueRequestCard(orgId, { taskId: n.taskId, requesterId: n.byUserId, approverId: n.userId as string });
  }
  // งานส่งแล้วรอตรวจ → การ์ดในห้อง "คำขออนุมัติ" ของคนที่ได้แจ้งเตือนนี้ (ผู้ตรวจ — notifyReviewReady เลือก · ผู้ใช้ 19/11/2569)
  for (const n of fresh) {
    if (n.kind || typeof n.taskId !== "string" || typeof n.byUserId !== "string" || n.byUserId === "system") continue;
    if (typeof n.message !== "string" || !/ส่งงาน "[\s\S]*" แล้ว รอคุณตรวจ/.test(n.message)) continue;
    void postTaskReviewCard(orgId, { taskId: n.taskId, submitterId: n.byUserId, reviewerId: n.userId as string });
  }
  for (const n of fresh) {
    if (n.kind !== "task_assigned" || typeof n.taskId !== "string" || typeof n.byUserId !== "string" || n.byUserId === "system") continue;
    const message = typeof n.message === "string" ? n.message : "";
    const title = /มอบหมายงาน "(.*)" ให้คุณ/.exec(message)?.[1];
    if (!title) continue;
    // งานในโปรเจกต์ (แจ้งเตือนต่อท้าย "(โปรเจกต์ …)") ไม่ลงแชท — ผู้ใช้ 13/11/2569 · postTaskCard เช็คจากตัวงานซ้ำอีกชั้น
    if (/ให้คุณ \(โปรเจกต์ /.test(message)) continue;
    void postTaskCard(orgId, {
      assignerId: n.byUserId,
      assigneeId: n.userId as string,
      taskId: n.taskId,
      title,
      link: typeof n.link === "string" && n.link.startsWith("/") ? n.link : `/report-task/tasks?task=${encodeURIComponent(n.taskId)}`,
    });
  }
  void (async () => {
    // ผู้รับปิดหัวข้อนั้นไว้ (หน้าตั้งค่าแจ้งเตือน) = ไม่เด้ง ไม่ส่งมือถือ — แถวยังอยู่ในกระดิ่ง (ซ่อนฝั่งจอ)
    const prefs = await loadNotificationPrefs(orgId, fresh.map((n) => n.userId as string));
    for (const n of fresh) {
      const message = typeof n.message === "string" ? n.message : "มีแจ้งเตือนใหม่";
      const userPrefs = prefs.get(n.userId as string);
      const topic = topicForReportNotification({ message, kind: typeof n.kind === "string" ? n.kind : null });
      if (userPrefs && !isTopicOn(userPrefs, topic)) continue;
      void announceNotification(orgId, [n.userId as string], {
        title: typeof n.topicName === "string" && n.topicName ? n.topicName : "SmartBoss",
        body: message.slice(0, 160),
        url: typeof n.link === "string" && n.link.startsWith("/") ? n.link : "/notifications",
        tag: `rn-${n.id as string}`,
      });
    }
  })();
}

async function writeStoreRaw(
  orgId: string,
  key: string,
  data: unknown,
  expectedVersion: number | null,
  updatedBy?: string
): Promise<StoreWrite> {
  const value = data as never;

  // ก้อนใหญ่เขียนผ่าน pg ตรง ๆ (store-fast-write.ts) — Prisma ใช้ CPU หลายวินาทีต่อครั้ง · ใช้ไม่ได้ = ทางเดิมข้างล่าง
  const fast = await fastWriteStore(orgId, key, data, expectedVersion, updatedBy ?? null);
  if (fast) {
    if (fast.version != null) return { ok: true, version: fast.version };
    return { ok: false, conflict: true, currentVersion: await readStoreVersion(orgId, key) };
  }

  if (expectedVersion === null || expectedVersion === 0) {
    // ยังไม่มีแถว หรือผู้เรียกยอมให้ทับ — upsert ได้เลย
    const row = await prisma.reportTaskStore.upsert({
      where: { orgId_key: { orgId, key } },
      create: { orgId, key, data: value, version: 1, updatedBy: updatedBy ?? null },
      update: { data: value, version: { increment: 1 }, updatedBy: updatedBy ?? null },
      select: { version: true },
    });
    return { ok: true, version: row.version };
  }

  const updated = await prisma.reportTaskStore.updateMany({
    where: { orgId, key, version: expectedVersion },
    data: { data: value, version: { increment: 1 }, updatedBy: updatedBy ?? null },
  });

  if (updated.count === 0) {
    return { ok: false, conflict: true, currentVersion: await readStoreVersion(orgId, key) };
  }
  return { ok: true, version: expectedVersion + 1 };
}

/** ล้างคีย์นี้ของบริษัท (ปุ่ม "รีเซ็ตข้อมูล" ในหน้าตั้งค่า) */
export async function clearStore(orgId: string, key: string, userId?: string): Promise<void> {
  const { count } = await prisma.reportTaskStore.deleteMany({ where: { orgId, key } });
  if (count > 0) await logDeletions(orgId, userId, `store:${key}`, [{ in: "store", id: key }]);
  forgetDeltas(orgId, key);
  bigStoreRead.delete(`${orgId}:${key}`);
}

/**
 * สร้างแถวใหม่แบบ atomic จริง — สำหรับตอนที่ "ใครมาก่อนชนะ" สำคัญจริงแม้แถว
 * ยังไม่เคยมีมาก่อนเลย (เช่น ตัวนับที่หลายคำขอแย่งจองพร้อมกันตั้งแต่ครั้งแรก)
 *
 * ⚠ `writeStore(orgId, key, data, null)` **ไม่ใช่ CAS ตอนแถวยังไม่มี** — เป็น
 * upsert เฉยๆ (ตั้งใจไว้สำหรับเคสปกติ: client คนเดียวเขียนครั้งแรกหลังยังไม่
 * เคยอ่านมาก่อน) ถ้าหลายคำขอแข่งกันตอนยังไม่มีแถวเลย (`readStore` คืน
 * `version: 0` ให้ทุกคนเหมือนกัน) จะไม่มีใครถูกปฏิเสธเลยสักคำขอ — upsert
 * ทับกันไปเรื่อยๆ เงียบๆ ไม่ throw ไม่ conflict เจอจริงตอนเขียนเทสต์
 * concurrency ของ AI Insight quota (fix-list ข้อ 2): 25 reservation พร้อมกัน
 * ผ่านหมดทั้ง 25 ทั้งที่โควตามีแค่ 10
 *
 * ฟังก์ชันนี้ใช้ unique constraint ของ `(orgId, key)` เป็นตัวตัดสินแทน —
 * `create()` ตรงๆ ชนกันจริงจะได้ P2002 (unique violation) จาก Postgres เอง
 * ไม่ใช่แค่เทียบ version ในแอป
 */
export async function createStoreIfAbsent(
  orgId: string,
  key: string,
  data: unknown,
  updatedBy?: string
): Promise<StoreWrite> {
  try {
    const row = await prisma.reportTaskStore.create({
      data: { orgId, key, data: data as never, version: 1, updatedBy: updatedBy ?? null },
      select: { version: true },
    });
    return { ok: true, version: row.version };
  } catch (err) {
    if (err && typeof err === "object" && "code" in err && err.code === "P2002") {
      // อีกคำขอสร้างแถวนี้ไปแล้วก่อนเรา — ให้ผู้เรียกอ่านใหม่แล้วลองทางที่
      // ถูกสำหรับแถวที่มีอยู่แล้ว (writeStore ด้วย version จริง)
      return { ok: false, conflict: true, currentVersion: await readStoreVersion(orgId, key) };
    }
    throw err;
  }
}
