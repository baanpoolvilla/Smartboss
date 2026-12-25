import { LruMap } from "@/lib/lru-map";
import { partBody, partCount, splitFeed, wholeBody, type FeedParts } from "@/modules/report_task/lib/feed-parts";
import { removeMeetingCards, syncMeetingCards } from "@/modules/chat/data/task-cards";
import { resetRemindersForMovedMeetings } from "@/modules/report_task/lib/server/meeting-reminder-reset";
import type { NextRequest } from "next/server";
import { requireOrg } from "@smartboss/auth";

import {
  saveDirectoryProfiles,
  type DirectoryUser,
} from "@/modules/report_task/lib/db/employee-directory";
import {
  saveDepartmentOverlay,
} from "@/modules/report_task/lib/db/departments";
import {
  isValidStoreKey,
  readStore,
  readStoreVersion,
  removeNotificationsFor,
  writeOwnNotifications,
  writeStore,
} from "@/modules/report_task/lib/db/org-store";
import { recordReportStickerEvents, refundDeletedReportRoundEvents } from "@/modules/report_task/lib/db/report-feed-performance";
import { reviewNewReports } from "@/modules/report_task/lib/boss-brief/instant-review";
import { findReportFormatViolations } from "@/modules/report_task/lib/report-format-guard";
import { hasLightPost, isMassPostDelete } from "@/modules/report_task/lib/report-feed-write-guard";
import type { Department } from "@/modules/report_task/types";
import { checkStoreWrite } from "@/modules/report_task/lib/db/store-write-guard";
import { DELTA_KEYS, deltasSince, rememberSnapshot, snapshotAt } from "@/modules/report_task/lib/db/store-delta-log";
import { forgetProjectRooms } from "@/modules/chat/data/project-room";
import { applyDelta, type StoreDelta } from "@/modules/report_task/lib/store-delta";
import {
  DEPARTMENTS_KEY,
  DIRECTORY_KEY,
  LEAVE_TYPE_CATALOG_KEY,
  NOTIFICATIONS_KEY,
  WORKFORCE_KEYS,
  isFixedVersionKey,
  readStorePayload,
} from "@/modules/report_task/lib/db/store-read";

/**
 * ที่เก็บสถานะที่แชร์กันทั้งทีมของโมดูลรายงานและงาน (ลา ประชุม วันหยุด ฟีดรายงาน
 * แจ้งเตือน บันทึกกิจกรรม พนักงาน แผนก ...) — เขียนทั้งก้อนต่อคีย์
 *
 * ต่างจากต้นฉบับของ workspace ตรงที่:
 *   1. เก็บลง Postgres (report_task.stores) ไม่ใช่ไฟล์ JSON ใน data/
 *      — ไฟล์ใช้กับหลายบริษัทไม่ได้ และ serverless เขียนดิสก์ไม่ได้
 *   2. **แยกตามบริษัท** ทุกคำขอผูกกับ orgId จาก session ไม่ใช่จากสิ่งที่ client ส่งมา
 *      ⇒ บริษัทหนึ่งอ่าน/เขียนข้อมูลของอีกบริษัทไม่ได้แม้จะเดา key ถูก
 *
 * `key` ตรวจกับ whitelist (store-registry.ts) ไม่ได้เอาไปต่อเป็น path
 * สัญญากับฝั่ง client เหมือนเดิมทุกอย่าง — UI และ store ไม่ต้องแก้
 */
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 8 * 1024 * 1024;

function notFound() {
  return Response.json({ error: "ไม่รู้จัก store นี้" }, { status: 404 });
}

/**
 * ฟีดรายงาน — เขียนทั้งก้อนเหมือนคีย์ทั่วไป แต่ต้องอ่านก้อนเก่าไว้ก่อนทับ
 * เพื่อ diff หา sticker reaction ที่เพิ่งติดใหม่ (recordReportStickerEvents)
 * แล้วส่งเข้าระบบคะแนนผลงานกลาง (core.performance_events) — ขนานกับที่
 * writeTasks ของ Kanban ทำกับ task.reactions อยู่แล้ว
 */
const REPORT_FEED_KEY = "report-feed";
const MEETINGS_KEY = "meetings";

/**
 * ตอบ poll ที่ไม่มีอะไรใหม่ — ไม่มี body มีแต่เลข version
 *
 * ทุกแท็บที่เปิดค้างไว้ poll ทุกคีย์ทุก 4 วินาที (ServerStoreSync) เดิมได้ข้อมูล
 * ทั้งก้อนกลับไปทุกครั้งแล้วค่อยทิ้งถ้า version เท่าเดิม — ฟีดรายงานหลาย MB ต้อง
 * อ่าน/แปลง JSON/บีบอัดซ้ำ ๆ และคีย์ลา/วันหยุด/OT/รายชื่อ (version คงที่ 1)
 * ยังไปคิวรีฐานข้อมูล HR ใหม่ทุกรอบทั้งที่ client ทิ้งผลทุกครั้ง
 * ⇒ CPU ของ next-server เต็มทั้งสองคอร์ เว็บค้าง/502 (2026-10-01)
 */
function unchanged(version: number | string) {
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store", "X-Data-Version": String(version) } });
}

export async function GET(request: NextRequest, context: { params: Promise<{ key: string }> }) {
  const { key } = await context.params;
  if (!isValidStoreKey(key)) return notFound();

  const session = await requireOrg();

  // client ส่ง version ที่ถืออยู่มา (เฉพาะตอน poll) — คีย์ที่ version คงที่ 1 ตอบได้เลย
  // (poll ไม่เคยเอาผลของคีย์พวกนี้ไปใช้อยู่แล้ว เพราะ version ไม่เคยเปลี่ยน)
  const known = request.headers.get("x-known-version");
  if (known !== null) {
    if (isFixedVersionKey(key)) {
      if (known === "1") return unchanged(1);
    } else {
      const current = await readStoreVersion(session.orgId, key);
      if (String(current) === known) return unchanged(current);
      // เครื่องรับ "เฉพาะส่วนที่เปลี่ยน" ได้ และเรามี delta ต่อกันครบตั้งแต่เวอร์ชันที่มันถือ — ส่งแค่นั้น
      if (request.headers.get("x-delta-ok") === "1" && /^\d+$/.test(known)) {
        const deltas = deltasSince(session.orgId, key, Number(known), current);
        if (deltas) {
          return Response.json(
            { deltas },
            { headers: { "Cache-Control": "no-store", "X-Data-Version": String(current), "X-Delta": "1" } }
          );
        }
      }
    }
  }

  // ฟีดรายงานทั้งก้อน: เลขรุ่นยังเท่าเดิม = ส่งข้อความชุดเดิมที่แปลงไว้แล้ว (ไม่ต้องอ่าน+แปลง 4 MB ใหม่)
  if (key === REPORT_FEED_KEY) {
    const current = await readStoreVersion(session.orgId, key);
    const hit = feedBody.get(session.orgId);
    if (hit && hit.version === current) return feedResponse(request, hit.parts, current);
    // เพิ่งมีคนบันทึกผ่านโปรเซสนี้: ข้อมูลรุ่นล่าสุดอยู่ในหน่วยความจำแล้ว (store-delta-log.ts) — ไม่ต้องดึงก้อนหลาย MB
    // จากฐานข้อมูลมาแปลงและ copy ซ้ำ (TOR แถว 159) · อ่านอย่างเดียว ห้ามแก้ก้อนนี้
    const parts = splitFeed(snapshotAt(session.orgId, key, current));
    if (parts) {
      if (!hit || current >= hit.version) feedBody.set(session.orgId, { version: current, parts });
      return feedResponse(request, parts, current);
    }
  }

  const { payload, version } = await readStorePayload(session.orgId, session.userId, key);
  if (DELTA_KEYS.has(key)) rememberSnapshot(session.orgId, key, version, payload);
  if (key === REPORT_FEED_KEY) {
    const parts = splitFeed(payload);
    if (!parts) return jsonBody(JSON.stringify(payload), version);
    const cur = feedBody.get(session.orgId);
    if (!cur || version >= cur.version) feedBody.set(session.orgId, { version, parts });
    return feedResponse(request, parts, version);
  }
  return Response.json(payload, { headers: { "Cache-Control": "no-store", "X-Data-Version": String(version) } });
}

/**
 * ฟีดรายงานทั้งก้อนที่แปลงเป็นข้อความแล้ว จำไว้บริษัทละชุดตามเลขรุ่น (โปรเซสเดียว ดู store-delta-log.ts)
 *
 * prod 18/11/2569: ฟีด 4.3 MB โหลดเต็มก้อน 185 ครั้ง/วัน แต่ละครั้งตัวเว็บใช้ ~46 ms อ่าน + ~90 ms แปลงส่งออก
 * ระหว่างนั้นรับคำขออื่นไม่ได้ ⇒ คนอื่นกดเปลี่ยนหน้าต้องรอ · ตอนนี้ถามแค่เลขรุ่น (แถวเดียว) ถ้าไม่มีใครแก้ ส่งชุดเดิมเลย
 * เนื้อหาที่ส่งเหมือนเดิม (JSON.stringify แบบเดียวกับ Response.json) · ชุดที่มาจากหน่วยความจำ ลำดับชื่อช่องในข้อความอาจต่างจากที่อ่านจาก jsonb
 * มีคนแก้ฟีด เลขรุ่นขยับ → รอบหน้าอ่านใหม่เอง
 */
const gFeed = globalThis as unknown as { __feedBody?: Map<string, { version: number; parts: FeedParts }> };
const feedBody = (gFeed.__feedBody ??= new LruMap(300));

function jsonBody(body: string, version: number, extra?: Record<string, string>) {
  return new Response(body, {
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Data-Version": String(version), ...extra },
  });
}

/** ?part=0 = ชุดแรก + บอกจำนวนชุด · ?part=N&v=รุ่น = ชุดถัดไป (รุ่นเปลี่ยนไปแล้ว = 409 ให้โหลดใหม่) · ไม่ส่ง part = ทั้งก้อนแบบเดิม */
function feedResponse(request: NextRequest, parts: FeedParts, version: number) {
  const query = new URL(request.url).searchParams;
  const part = query.get("part");
  if (part === null || !/^\d{1,6}$/.test(part)) return jsonBody(wholeBody(parts), version);
  const index = Number(part);
  if (index > 0 && query.get("v") !== String(version)) {
    return Response.json({ error: "version changed" }, { status: 409, headers: { "Cache-Control": "no-store" } });
  }
  const body = partBody(parts, index);
  if (body === null) return notFound();
  return jsonBody(body, version, { "X-Parts": String(partCount(parts)) });
}

async function put(request: NextRequest, key: string) {
  if (!isValidStoreKey(key)) return notFound();
  const session = await requireOrg();

  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) {
    return Response.json({ error: "ข้อมูลใหญ่เกินไป" }, { status: 413 });
  }

  let body: { data?: unknown; expectedVersion?: unknown; patch?: unknown; baseVersion?: unknown } | null;
  try {
    body = JSON.parse(raw);
  } catch {
    body = null;
  }
  // ส่งมาแค่ส่วนที่เปลี่ยนจากเวอร์ชันที่เครื่องถือ (lib/store-delta.ts) — ประกอบเป็นก้อนเต็มที่นี่ แล้วเขียนทางเดิมทุกอย่าง
  // ใช้ได้เฉพาะเมื่อเซิร์ฟเวอร์ยังอยู่เวอร์ชันนั้นพอดี (ไม่งั้นตอบ 409 ให้เครื่องรวมของใหม่ก่อน เหมือนส่งเต็ม)
  let patchedBefore: { data: unknown; version: number } | null = null;
  if (body && typeof body === "object" && "patch" in body && DELTA_KEYS.has(key)) {
    const baseVersion = typeof body.baseVersion === "number" ? body.baseVersion : null;
    if (baseVersion == null) return Response.json({ error: "ต้องส่งข้อมูลทั้งก้อน" }, { status: 422 });
    let baseData = snapshotAt(session.orgId, key, baseVersion);
    if (baseData === undefined) {
      const current = await readStore<unknown>(session.orgId, key);
      if (current.version !== baseVersion) {
        return Response.json(
          { error: "ข้อมูลถูกแก้ไขโดยผู้ใช้อื่นแล้ว กรุณาโหลดใหม่", currentVersion: current.version },
          { status: 409 }
        );
      }
      baseData = current.data;
      rememberSnapshot(session.orgId, key, current.version, current.data);
    }
    try {
      body = { data: applyDelta(baseData, body.patch as StoreDelta), expectedVersion: baseVersion };
    } catch {
      return Response.json({ error: "ต้องส่งข้อมูลทั้งก้อน" }, { status: 422 });
    }
    patchedBefore = { data: baseData, version: baseVersion };
  }
  if (!body || typeof body !== "object" || !("data" in body)) {
    return Response.json({ error: "รูปแบบข้อมูลไม่ถูกต้อง" }, { status: 400 });
  }

  if (key === LEAVE_TYPE_CATALOG_KEY) {
    return Response.json(
      { error: "ประเภทลาตั้งค่าที่โมดูลบุคคล (/hr/settings) — ปฏิทินนี้แสดงผลอย่างเดียว" },
      { status: 409 }
    );
  }

  if (WORKFORCE_KEYS.has(key)) {
    /*
     * ไม่รับเขียน — ถ้ารับแล้วเก็บไว้ ข้อมูลจะไม่ถูกอ่านกลับ (GET อ่านจาก workforce)
     * กลายเป็นเงียบ ๆ หาย ผู้ใช้เข้าใจว่าบันทึกแล้ว ตอบ 409 พร้อมบอกว่าให้ไปทำที่ไหน
     * ดีกว่าปล่อยให้เข้าใจผิด
     */
    return Response.json(
      {
        error:
          key === "leaves"
            ? "การลาต้องยื่นที่โมดูลบุคคล (/hr) เพื่อให้ผ่านสายอนุมัติและตรงกับที่ใช้คิดเงินเดือน"
            : "วันหยุดตั้งค่าที่โมดูลบุคคล (/hr) — ปฏิทินนี้แสดงผลอย่างเดียว",
      },
      { status: 409 }
    );
  }

  // คีย์ตั้งค่าของบริษัท: เฉพาะเจ้าของ/คนที่ได้รับมอบสิทธิ์ (store-write-policy.ts) — เดิมกันแค่ซ่อนปุ่มที่หน้าจอ
  const allowed = await checkStoreWrite(session, key, body.data);
  if (allowed.result === "same") return Response.json({ ok: true, version: allowed.version });
  if (allowed.result === "denied") {
    return Response.json({ error: "คุณไม่มีสิทธิ์แก้การตั้งค่านี้", code: "store_forbidden" }, { status: 403 });
  }

  if (key === DIRECTORY_KEY) {
    // เก็บเฉพาะตัวย่อ — ชื่อ/อีเมล/แผนก/ตำแหน่งแก้ที่ /admin เท่านั้น
    await saveDirectoryProfiles(
      session.orgId,
      (body.data ?? []) as DirectoryUser[],
      session.userId
    );
    return Response.json({ ok: true, version: 1 });
  }

  if (key === DEPARTMENTS_KEY) {
    // เก็บเฉพาะสี/หัวหน้าแผนก — ชื่อ/การสร้าง/การลบแผนกแก้ที่ /admin/departments เท่านั้น
    await saveDepartmentOverlay(
      session.orgId,
      (body.data ?? []) as Department[],
      session.userId
    );
    return Response.json({ ok: true, version: 1 });
  }

  // เครื่องถือแค่แจ้งเตือนของตัวเอง — รวมกับของคนอื่นที่เซิร์ฟเวอร์ (ดู writeOwnNotifications)
  if (key === NOTIFICATIONS_KEY) {
    const merged = await writeOwnNotifications(
      session.orgId,
      session.userId,
      body.data,
      typeof body.expectedVersion === "number" ? body.expectedVersion : null
    );
    if (!merged.ok) {
      return Response.json(
        { error: "ข้อมูลถูกแก้ไขโดยผู้ใช้อื่นแล้ว กรุณาโหลดใหม่", currentVersion: merged.currentVersion },
        { status: 409 }
      );
    }
    return Response.json({ ok: true, version: merged.version });
  }

  const expectedVersion = typeof body.expectedVersion === "number" ? body.expectedVersion : null;

  // ต้องอ่านก้อนเก่าไว้ก่อนเขียนทับ — หลังเขียนแล้วก้อนเก่าหายไปเลย ไม่มีทาง
  // ย้อนกลับมา diff ว่า reaction ไหนเพิ่งติดใหม่ หรือรอบส่งไหนถูกลบไป (เฉพาะคีย์ report-feed)
  const before =
    key !== REPORT_FEED_KEY
      ? null
      : (patchedBefore as { data: { posts?: unknown[]; topics?: unknown[] } | null; version: number } | null) ??
        (await readStore<{ posts?: unknown[]; topics?: unknown[] }>(session.orgId, key));
  if (key === REPORT_FEED_KEY && before) {
    // โพสต์ย่อ หรือโพสต์หายยกชุด = เครื่องถือฟีดไม่ครบ · ตอบ 400 ให้เครื่องโหลดของเซิร์ฟเวอร์กลับ (409/422 เครื่องจะส่งซ้ำ)
    if (hasLightPost(body.data) || (expectedVersion === before.version && isMassPostDelete(before.data, body.data))) {
      console.warn("[report-feed] refused unsafe write", { orgId: session.orgId, userId: session.userId });
      return Response.json({ error: "ข้อมูลฟีดรายงานที่ส่งมาไม่ครบ จึงไม่บันทึก", code: "feed_unsafe" }, { status: 400 });
    }
    // ไม่บอกรุ่น = เครื่องโหลดฟีดไม่สำเร็จ ห้ามทับทั้งก้อน · 409 ให้ไปดึงของจริงมารวมก่อน
    if (!expectedVersion && before.version > 0) {
      return Response.json({ error: "ข้อมูลถูกแก้ไขโดยผู้ใช้อื่นแล้ว กรุณาโหลดใหม่", currentVersion: before.version }, { status: 409 });
    }
  }
  // รีพอตที่ขาดหัวข้อของรอบ (รอบที่ตั้ง "รูปแบบรายงาน") — ตรวจซ้ำที่นี่ ไม่ใช่แค่หน้าจอ (lib/report-format-guard.ts)
  if (key === REPORT_FEED_KEY) {
    const violations = findReportFormatViolations(before?.data ?? null, body.data as { posts?: unknown; topics?: unknown } | null);
    if (violations.length > 0) {
      const v = violations[0]!;
      return Response.json(
        { error: `รีพอต "${v.title.slice(0, 60)}" ยังไม่ครบตามรูปแบบของรอบ — ${v.problem}`, code: "report_format", violations },
        { status: 400 }
      );
    }
  }
  // ประชุมที่ถูกลบในรอบนี้ — ต้องรู้ก้อนเก่าเพื่อลบแจ้งเตือนของประชุมนั้นจากกระดิ่งทุกคน
  const meetingsBefore = key === MEETINGS_KEY ? await readStore<{ id?: unknown }[]>(session.orgId, key) : null;
  const projectsBefore = key === "projects" ? await readStore<{ id?: unknown }[]>(session.orgId, key) : null;

  const result = await writeStore(
    session.orgId,
    key,
    body.data,
    expectedVersion,
    session.userId
  );

  if (!result.ok) {
    return Response.json(
      { error: "ข้อมูลถูกแก้ไขโดยผู้ใช้อื่นแล้ว กรุณาโหลดใหม่", currentVersion: result.currentVersion },
      { status: 409 }
    );
  }

  // โปรเจกต์/หัวข้อเปลี่ยน → ลืมแคชห้องแชทของโปรเจกต์ (สิทธิ์จัดการห้อง + ห้องไหนอยู่หัวข้อไหน) ให้ผลทันที
  if (key === "projects" || key === "project-groups") forgetProjectRooms(session.orgId);

  if (meetingsBefore && Array.isArray(meetingsBefore.data) && Array.isArray(body.data)) {
    const kept = new Set((body.data as { id?: unknown }[]).map((m) => m?.id));
    const removed = meetingsBefore.data.map((m) => m?.id).filter((id): id is string => typeof id === "string" && !kept.has(id));
    await removeNotificationsFor(session.orgId, { meetingIds: removed });
    await removeMeetingCards(session.orgId, removed);
    await syncMeetingCards(session.orgId, meetingsBefore.data, body.data as unknown[]);
    await resetRemindersForMovedMeetings(session.orgId, meetingsBefore.data, body.data as unknown[]);
  }
  // ลบโปรเจกต์ → ลบแจ้งเตือนที่ชี้ไปหน้าโปรเจกต์นั้น (กฎ "ลบแล้วแจ้งเตือนหายด้วย")
  if (projectsBefore && Array.isArray(projectsBefore.data) && Array.isArray(body.data)) {
    const kept = new Set((body.data as { id?: unknown }[]).map((x) => x?.id));
    const removed = projectsBefore.data.map((x) => x?.id).filter((id): id is string => typeof id === "string" && !kept.has(id));
    if (removed.length) await removeNotificationsFor(session.orgId, { projectIds: removed });
  }

  if (key === REPORT_FEED_KEY) {
    // ไม่รอผล — AI ช้าหรือล่มต้องไม่กระทบการส่งรายงาน
    void reviewNewReports(session.orgId, before?.data as Parameters<typeof reviewNewReports>[1], body.data as Parameters<typeof reviewNewReports>[2]).catch((err) =>
      console.error("[ai-instant] review failed", err instanceof Error ? err.message : err),
    );
    await recordReportStickerEvents(
      session.orgId,
      before?.data as Parameters<typeof recordReportStickerEvents>[1],
      body.data as Parameters<typeof recordReportStickerEvents>[2],
      session.userId
    );
    await refundDeletedReportRoundEvents(
      session.orgId,
      before?.data as Parameters<typeof refundDeletedReportRoundEvents>[1],
      body.data as Parameters<typeof refundDeletedReportRoundEvents>[2]
    );
  }

  return Response.json({ ok: true, version: result.version });
}

export async function PUT(request: NextRequest, context: { params: Promise<{ key: string }> }) {
  const { key } = await context.params;
  return put(request, key);
}

// TaskSync ตอนปิดแท็บใช้ fetch(keepalive) ซึ่งส่งได้แต่ POST — เก็บ alias ไว้
export async function POST(request: NextRequest, context: { params: Promise<{ key: string }> }) {
  const { key } = await context.params;
  return put(request, key);
}
