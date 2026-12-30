import "server-only";
import type { OrgSession } from "@smartboss/auth";
import { prisma } from "@smartboss/database";

import { errorCause, type ErrorCause } from "@/lib/error-scrub";
import { readStore } from "@/modules/report_task/lib/db/org-store";
import { migrateIssueStoreSlice } from "@/modules/report_task/lib/issue-migration";
import { HELP_ANSWERS } from "../answers";
import { pageLabel } from "./page-label";
import { isCompanyHelper, selfHelpAiEnabled, selfHelpEnabled } from "../config";

export interface HelpProblem {
  id: string;
  /** ชื่อหน้าที่คนรู้จัก เช่น "ซ่อมบำรุง › ใบสั่งซื้อ" */
  where: string;
  page: string;
  cause: ErrorCause;
  ref: string | null;
  count: number;
  at: string;
  /** ส่งเรื่องนี้ไปแล้วและยังไม่ปิด */
  ticketId: string | null;
  /** เฉพาะมุมมองทั้งบริษัท: ใครเจอ และกี่คน */
  who: string | null;
  people: number;
}

/** ข้อผิดพลาดล่าสุดของ "ตัวเอง" เท่านั้น — ไม่ส่งข้อความ error หรือ stack ออกไปหน้าเว็บ */
async function mine(session: OrgSession, params: Record<string, string | undefined> = {}) {
  if (!selfHelpEnabled()) return { redirect: "/issue-reports" };
  const helper = isCompanyHelper(session.roles);
  const company = helper && params.scope === "company";
  const rows = await prisma.errorLog.findMany({
    where: { orgId: session.orgId, ...(company ? { userId: { not: null } } : { userId: session.userId }), lastAt: { gte: new Date(Date.now() - 7 * 86_400_000) } },
    orderBy: { lastAt: "desc" },
    take: company ? 300 : 50,
    select: { id: true, page: true, name: true, message: true, ref: true, count: true, lastAt: true, userId: true },
  });
  const { data } = await readStore<unknown>(session.orgId, "issue-reports");
  const open = migrateIssueStoreSlice(data).tickets.filter((t) => t.reporterId === session.userId && !["resolved", "rejected", "duplicate"].includes(t.status));
  // เรื่องเดียวกัน (หน้าเดียว สาเหตุเดียว) รวมเป็นแถวเดียว — บันทึกแยกแถวทุกชั่วโมง
  const merged = new Map<string, HelpProblem>();
  const seenBy = new Map<string, Set<string>>();
  const names = company
    ? new Map((await prisma.user.findMany({ where: { orgId: session.orgId, id: { in: [...new Set(rows.flatMap((r) => (r.userId ? [r.userId] : [])))] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]))
    : new Map<string, string>();
  for (const r of rows) {
    const cause = errorCause(r.name, r.message);
    const key = `${r.page}|${cause}`;
    const seen = merged.get(key);
    if (r.userId) (seenBy.get(key) ?? seenBy.set(key, new Set()).get(key)!).add(r.userId);
    if (seen) {
      seen.people = seenBy.get(key)?.size ?? 1;
      seen.count += r.count;
      continue;
    }
    const ticket = open.find((t) => t.context.pageUrl === r.page && (t.title.startsWith(HELP_ANSWERS[cause].what[0]) || (!!r.ref && t.description.includes(r.ref))));
    merged.set(key, { id: r.id, where: pageLabel(r.page), page: r.page, cause, ref: r.ref, count: r.count, at: r.lastAt.toISOString(), ticketId: ticket?.id ?? null, who: company && r.userId ? (names.get(r.userId) ?? null) : null, people: 1 });
  }
  const problems = [...merged.values()].slice(0, 10);
  return { problems, ai: selfHelpAiEnabled(), userId: session.userId, helper, company };
}

export const helpLoaders = { "help.mine": mine };
