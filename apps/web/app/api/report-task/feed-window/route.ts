import type { NextRequest } from "next/server";
import { requireOrg } from "@smartboss/auth";

import { PUT as putStore } from "@/app/api/report-task/store/[key]/route";
import { readStore, readStoreVersion } from "@/modules/report_task/lib/db/org-store";
import { deltasSince, rememberSnapshot, snapshotAt } from "@/modules/report_task/lib/db/store-delta-log";
import { feedIndex, lightDeltas } from "@/modules/report_task/lib/feed-index";
import { applyFeedWrite, feedPostsByIds, FeedWriteError, feedWindow } from "@/modules/report_task/lib/feed-window";
import { diffSlice } from "@/modules/report_task/lib/store-delta";

/**
 * ฟีดรายงานแบบถือไม่ครบ (TOR แถว 153) — ดูกติกาใน modules/report_task/lib/feed-window.ts
 * ปิดเป็นค่าเริ่มต้น: เปิดด้วย env FEED_WINDOW=1 เท่านั้น ยังไม่ใส่ในหน้าตั้งค่า
 *
 *   GET  ?index=1                 ห้อง/อัลบั้มครบ + ทุกโพสต์แบบย่อ (feed-index.ts) — หน้าจอเริ่มจากตรงนี้
 *   GET  ?since=รุ่น               ส่วนที่เปลี่ยนหลังรุ่นนั้น · 204 = ไม่มี · { reset } = ขาดช่วง ให้ขอ index ใหม่
 *   GET  ?topic=&before=&limit=   โพสต์ล่าสุดทีละชุด
 *   GET  ?ids=a,b                 โพสต์ตาม id
 *   PUT  { lists, set }           เฉพาะสิ่งที่เปลี่ยน — บันทึกผ่านเส้นทางเดิม (/store/report-feed)
 *                                 การตรวจรูปแบบ คะแนนสติกเกอร์ และแจ้งเครื่องอื่น จึงเหมือนเดิมทุกอย่าง
 */
export const dynamic = "force-dynamic";

const KEY = "report-feed";
const MAX_BODY_BYTES = 8 * 1024 * 1024;
const TRIES = 5;
const enabled = () => process.env.FEED_WINDOW === "1";
const reply = (body: unknown, status = 200, version?: number) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store", ...(version === undefined ? {} : { "X-Data-Version": String(version) }) } });
/** code แยกจาก 404 ระหว่าง deploy — เครื่องที่เปิดค้างจะย้ายไปบันทึกทางเดิม (feed-sync.ts) */
const off = () => reply({ code: "feed_off", error: "ไม่ได้เปิดใช้" }, 404);
/** ส่งซ้ำก็ไม่ผ่าน = 400/413 แบบทางเดิม (เครื่องแจ้งแล้วโหลดใหม่) · 409 เฉพาะชนกัน ให้ลองใหม่ */
const refuse = (code: string, error: string, status = 400) => reply({ code, error }, status);

/** ฟีดปัจจุบัน — ห้ามแก้ค่าที่ได้ (ใช้ชุดที่จำไว้ร่วมกัน) */
async function current(orgId: string): Promise<{ data: unknown; version: number }> {
  const version = await readStoreVersion(orgId, KEY);
  const held = snapshotAt(orgId, KEY, version);
  if (held !== undefined) return { data: held, version };
  const read = await readStore<unknown>(orgId, KEY);
  rememberSnapshot(orgId, KEY, read.version, read.data);
  return read;
}

export async function GET(request: NextRequest) {
  if (!enabled()) return off();
  // ทุกคนในบริษัทอ่านได้เท่ากับ /store/report-feed เดิม — ใครเห็นห้องไหนหน้าจอเป็นคนกรอง (โพสต์ที่แท็กเราจากห้องอื่นต้องเห็น)
  const { orgId, userId } = await requireOrg();
  const q = new URL(request.url).searchParams;
  try {
    const since = q.get("since");
    if (since !== null) {
      const now = await readStoreVersion(orgId, KEY);
      if (since === String(now)) return new Response(null, { status: 204, headers: { "Cache-Control": "no-store", "X-Data-Version": String(now) } });
      const deltas = /^\d+$/.test(since) ? deltasSince(orgId, KEY, Number(since), now) : null;
      return reply(deltas ? { deltas: lightDeltas(deltas, userId) } : { reset: true }, 200, now);
    }
    const { data, version } = await current(orgId);
    if (q.get("index") !== null) return reply(data === null ? { empty: true } : { feed: feedIndex(data, userId) }, 200, version);
    const ids = q.get("ids");
    if (ids !== null) return reply(feedPostsByIds(data, ids.split(",").filter(Boolean).slice(0, 500)), 200, version);
    return reply(feedWindow(data, { topicId: q.get("topic") || undefined, before: q.get("before") || undefined, limit: Number(q.get("limit")) || undefined }), 200, version);
  } catch (error) {
    if (error instanceof FeedWriteError) return reply({ error: error.message }, 400);
    throw error;
  }
}

export async function PUT(request: NextRequest) {
  if (!enabled()) return off();
  const { orgId } = await requireOrg();
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return refuse("feed_too_large", "ข้อมูลใหญ่เกินไป แบ่งส่งทีละส่วน", 413);
  let write: unknown = null;
  try {
    write = JSON.parse(raw);
  } catch {
    // applyFeedWrite ตอบว่ารูปแบบไม่ถูกต้อง
  }

  for (let i = 0; i < TRIES; i++) {
    const { data, version } = await current(orgId);
    let result;
    try {
      result = applyFeedWrite(data, write);
    } catch (error) {
      if (error instanceof FeedWriteError) return refuse("feed_write_refused", error.message);
      throw error;
    }
    const { next, changed, skipped } = result;
    // changed: false = รุ่นนี้เป็นของคนอื่น เครื่องต้องดึงส่วนต่าง ห้ามถือว่าเป็นรุ่นที่ตัวเองเพิ่งบันทึก
    if (!changed) return reply({ ok: true, version, changed, skipped });

    // ส่งต่อเป็น "ส่วนที่เปลี่ยนจากรุ่นนี้" — มีคนบันทึกแทรกจะได้ 409 แล้วคำนวณใหม่จากของล่าสุด
    const patch = diffSlice(data, next);
    if (!patch) return refuse("feed_write_refused", "ฟีดเดิมรูปแบบไม่ถูกต้อง");
    const inner = new Request(new URL(`/api/report-task/store/${KEY}`, request.url), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ patch, baseVersion: version }),
    });
    const res = await putStore(inner as NextRequest, { params: Promise.resolve({ key: KEY }) });
    if (res.status === 409) continue;
    if (!res.ok) return res;
    const saved = (await res.json()) as { version: number };
    return reply({ ok: true, version: saved.version, changed, skipped });
  }
  return refuse("feed_busy", "มีคนบันทึกพร้อมกันหลายคน ลองใหม่อีกครั้ง", 409);
}
