import "server-only";
import { hasPermission, type OrgSession } from "@smartboss/auth";
import { prisma } from "@smartboss/database";

import { REPORT_TASK_CODE } from "@/modules/report_task/constants";
import { REPORT_TASK_PERMS } from "@/modules/report_task/permissions";
import { tokensOf, withAiLock } from "@/modules/report_task/lib/boss-brief/ai-budget";
import { canSearchCompanyFiles, searchCompanyFiles } from "@/modules/report_task/lib/boss-brief/company-file-search";
import { EMBEDDING_PRICE, embeddingCostUsd, semanticSearch, toDoc } from "@/modules/report_task/lib/boss-brief/semantic";
import { addUsage, effectiveCap, readBriefSettings, readUsage } from "@/modules/report_task/lib/boss-brief/server";
import { THB_PER_USD } from "@/modules/report_task/lib/boss-brief/types";
import { listDirectory } from "@/modules/report_task/lib/db/employee-directory";
import { readStoreCached } from "@/modules/report_task/lib/db/store-cached-read";
import { listAccessibleTopicIds } from "@/modules/report_task/lib/room-access-server";
import type { ReportPost, ReportTopic } from "@/modules/report_task/store/report-feed-store";
import { blend, meaningSearchOn, reportText } from "../lib/meaning-rules";

/**
 * ผลค้นตามความหมายใต้ผลค้นชื่อไฟล์ (TOR แถว 50, 51, 111, 112)
 * สิทธิ์ตรวจสดทุกครั้งที่ค้น · ดัชนีให้แค่รหัสผู้สมัคร ตัวที่ผู้ถามไม่เห็นตอนนี้ถูกทิ้งเสมอ
 * ใช้เพดานเงิน AI เดียวกับผู้ช่วย · ไม่มีคีย์/เกินเพดาน/ช้า/ล้ม = ไม่มีส่วนนี้ (ผลค้นปกติไม่ถูกกระทบ)
 */
export interface MeaningResults {
  files: { name: string; link: string; excerpt: string }[];
  reports: { link: string; room: string; person: string; date: string; excerpt: string }[];
}
const NONE: MeaningResults = { files: [], reports: [] };

const MAX_POSTS = 1500;
const MAX_NEW_POSTS = 200;
const REPORT_RESULTS = 5;
const TIMEOUT_MS = 8_000;
const FILE_WAIT_MS = 1_500;
const MAX_QUERY = 200;
/** สะสมยอดเล็ก ๆ ไว้จดรวม — จดทุกครั้งที่ค้นจะดันประวัติการใช้ AI (เก็บ 200 รายการ) ออกหมด */
const FLUSH_THB = 0.01;
const pendingThb = new Map<string, number>();

/** ห้องรายงานที่เห็นได้ตอนนี้ — กติกาเดียวกับหน้ารายงาน (รวมข้อ "คนงานรายวันเห็นเฉพาะห้องที่ใส่ชื่อ/แผนกไว้") */
async function visibleRooms(session: OrgSession, topics: ReportTopic[]): Promise<Map<string, string>> {
  const { orgId, userId } = session;
  const [ids, people] = await Promise.all([listAccessibleTopicIds(orgId, userId), listDirectory(orgId)]);
  const me = people.find((u) => u.id === userId);
  const named = (t: ReportTopic) => {
    // listAccessibleTopicIds ยังไม่มีกติกาคนงาน จึงกรองเพิ่มที่นี่ (ดู canSeeReportTopic ใน lib/permissions.ts)
    if (!me?.isWorker || me.isOwner) return true;
    const v = t.visibility;
    if (!v) return false;
    if (v.userIds?.length) return v.userIds.includes(userId);
    return (!!me.departmentId && !!v.departmentIds?.includes(me.departmentId)) || !!v.extraUserIds?.includes(userId);
  };
  return new Map(topics.filter((t) => ids.has(t.id) && named(t)).map((t) => [t.id, t.name]));
}

async function reports(session: OrgSession, query: string, leftThb: number): Promise<{ rows: MeaningResults["reports"]; costThb: number }> {
  const none = { rows: [], costThb: 0 };
  const { orgId } = session;
  if (!hasPermission(session, REPORT_TASK_PERMS.reportView) || leftThb <= 0) return none;
  if (!(await prisma.orgModule.count({ where: { orgId, isEnabled: true, module: { code: REPORT_TASK_CODE } } }))) return none;

  const { data } = await readStoreCached<{ topics?: ReportTopic[]; posts?: ReportPost[] }>(orgId, "report-feed");
  const rooms = await visibleRooms(session, data?.topics ?? []);
  const posts = (data?.posts ?? [])
    .filter((p) => rooms.has(p.topicId))
    .sort((x, y) => y.createdAt.localeCompare(x.createdAt))
    .slice(0, MAX_POSTS);
  if (!posts.length) return none;

  const docs = posts.map((p) => toDoc(p.id, reportText(p)));
  // จำนวนที่ทำเวกเตอร์เพิ่มได้ด้วยเงินที่เหลือ คิดกรณีแพงสุด (โพสต์ละ 2,000 ตัวอักษร)
  const perDoc = ((tokensOf(2000) * EMBEDDING_PRICE.input) / 1_000_000) * THB_PER_USD;
  const index = Math.max(0, Math.min(MAX_NEW_POSTS, Math.floor(leftThb / perDoc) - 1));
  const { hits, tokens } = await semanticSearch(orgId, query, docs, REPORT_RESULTS * 4, { index, perRequest: 100 });

  const byId = new Map(posts.map((p) => [p.id, p]));
  const names = new Map(
    (await prisma.user.findMany({ where: { orgId, id: { in: [...new Set(posts.map((p) => p.authorId))] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]),
  );
  return {
    rows: blend(query, docs, hits, REPORT_RESULTS).map((id) => {
      const p = byId.get(id)!;
      return {
        link: `/chat-report/report-feed?topic=${encodeURIComponent(p.topicId)}&post=${encodeURIComponent(p.id)}`,
        room: rooms.get(p.topicId) ?? "",
        person: names.get(p.authorId) ?? "",
        date: p.createdAt,
        excerpt: reportText(p).slice(0, 200),
      };
    }),
    costThb: embeddingCostUsd(tokens) * THB_PER_USD,
  };
}

async function record(orgId: string, month: string, thb: number): Promise<void> {
  const total = (pendingThb.get(orgId) ?? 0) + thb;
  if (total < FLUSH_THB) {
    pendingThb.set(orgId, total);
    return;
  }
  pendingThb.delete(orgId);
  await addUsage(orgId, month, total, "ask", "text-embedding-3-small");
}

async function run(session: OrgSession, query: string, expired: () => boolean): Promise<MeaningResults> {
  const { orgId } = session;
  return withAiLock(orgId, async () => {
    // รอคิว AI ของบริษัทจนหมดเวลาแล้ว — ไม่มีใครรอผล อย่าเสียเงิน
    if (expired()) return NONE;
    const month = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Bangkok" }).format(new Date()).slice(0, 7);
    const settings = await readBriefSettings(orgId);
    // บริษัทที่ปิดผู้ช่วย AI ไว้ = ไม่ส่งรายงาน/ไฟล์ของบริษัทไปให้ AI จากการค้นด้วย (กติกาเดียวกับ assistant.ts)
    if (settings.assistantEnabled === false) return NONE;
    const [{ cap }, usage] = await Promise.all([effectiveCap(orgId, settings), readUsage(orgId, month)]);
    let left = cap - usage.thb - (pendingThb.get(orgId) ?? 0);
    if (left <= 0) return NONE;

    const out: MeaningResults = { files: [], reports: [] };
    let spent = 0;
    try {
      if (await canSearchCompanyFiles(orgId)) {
        const found = await searchCompanyFiles(orgId, query, { leftThb: left, waitMs: FILE_WAIT_MS });
        spent += found.costThb;
        left -= found.costThb;
        out.files = found.rows.map((r) => ({ name: r.file, link: r.link, excerpt: r.excerpt.slice(0, 200) }));
      }
    } catch (error) {
      console.warn("[search] ค้นไฟล์ตามความหมายไม่ได้:", error instanceof Error ? error.message : error);
    }
    try {
      const found = await reports(session, query, left);
      spent += found.costThb;
      out.reports = found.rows;
    } catch (error) {
      console.warn("[search] ค้นรายงานตามความหมายไม่ได้:", error instanceof Error ? error.message : error);
    }
    if (spent > 0) await record(orgId, month, spent);
    return out;
  });
}

export async function meaningSearch(session: OrgSession, rawQuery: string, timeoutMs = TIMEOUT_MS): Promise<MeaningResults> {
  const query = rawQuery.trim().slice(0, MAX_QUERY);
  if (!meaningSearchOn() || query.length < 2) return NONE;
  let expired = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<MeaningResults>((resolve) => {
    timer = setTimeout(() => {
      expired = true;
      resolve(NONE);
    }, timeoutMs);
  });
  // หมดเวลาแล้วงานที่เริ่มไปแล้วทำต่อจนจบ เพื่อจดยอดเงินและเก็บเวกเตอร์ไว้ใช้รอบหน้า
  const work = run(session, query, () => expired).catch((error: unknown) => {
    console.warn("[search] ค้นตามความหมายไม่ได้:", error instanceof Error ? error.message : error);
    return NONE;
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}
