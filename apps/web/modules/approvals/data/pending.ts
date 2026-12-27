import "server-only";
import { canViewAll, hasPermission, hasRole, isSuperAdmin, type OrgSession } from "@smartboss/auth";
import { prisma } from "@smartboss/database";

import { loadScorePeriodConfig } from "@/lib/score-period-config";
import { penaltyRequestOpen } from "@/modules/report_task/lib/penalty-request-window";
import { buildScoreQueue } from "@/lib/score-request-views";
import { approverIds } from "@/modules/ads/data/bot";
import { loadAgentSettings } from "@/modules/ads/data/agent-settings";
import { effectiveStatus } from "@/modules/ads/data/proposal-view";
import { assessmentsFromDb } from "@/modules/hr/data/checkin-review";
import { wfFetch, type AttendanceCorrection, type Employment, type Me } from "@/modules/hr/lib/api";
import { inLeaveScope, leaveScope } from "@/modules/hr/lib/leave-scope";
import { HR_PERMS } from "@/modules/hr/permissions";
import { isDueBoss } from "@/modules/maintenance/data/due-boss";
import { canSeeWorkOrder, workOrderAccess } from "@/modules/maintenance/data/work-order-access";
import { listPileups } from "@/modules/maintenance/data/pm-rounds";
import { pmReviewCtx } from "@/modules/maintenance/data/work-order-review";
import { workOrderOwnerId } from "@/modules/maintenance/data/work-orders";
import { canDecideDueRequest, poDueAccess } from "@/modules/maintenance/lib/due-request-access";
import { canReviewOrder } from "@/modules/maintenance/lib/work-order-review";
import { MAINT_PERMS } from "@/modules/maintenance/permissions";
import { listPenaltyRequests } from "@/modules/report_task/lib/db/report-penalty-requests";
import { listDepartmentsWithOverlay } from "@/modules/report_task/lib/db/departments";
import { withWorkforceTenant } from "@/modules/report_task/lib/db/workforce-calendar";
import { directoryOwnerIds } from "@/modules/report_task/lib/db/employee-directory";
import { readStore } from "@/modules/report_task/lib/db/org-store";
import { readTasksCached } from "@/modules/report_task/lib/db/task-cache";
import { isAwaitingReview, isOthersPersonalTask } from "@/modules/report_task/lib/personal-task";
import { poDueRequestOf, poResponsibleId } from "@/modules/report_task/lib/po-board";
import type { Project } from "@/modules/report_task/types";
import { canDecide, needsOtAmount } from "@/modules/requests/lib/data";
import { maskRequest, payPrivacy } from "@/modules/requests/lib/pay-privacy";
import { loadRequests, withRequestsTenant } from "@/modules/requests/lib/db";
import { kindMeta } from "@/modules/requests/lib/types";
import { REQ_PERMS } from "@/modules/requests/permissions";
import { salaryAccess } from "@/modules/salary/lib/access";
import { withSalaryTenant } from "@/modules/salary/lib/db";
import { attachPeople } from "./people";
import { canReviewTaskHere } from "./task-rules";
import type { PendingGroup, PendingItem } from "./types";

/**
 * รวมทุกเรื่องที่ "คนที่ถามอยู่" อนุมัติได้ตอนนี้ (TOR แถว 42, 43)
 * แต่ละหัวข้อใช้กติกาสิทธิ์ตัวเดียวกับปุ่มอนุมัติเดิม · ปุ่มเรียก action เดิมซึ่งตรวจสิทธิ์ซ้ำเองอีกชั้น
 * หัวข้อไหนโหลดพลาด = บอกว่าโหลดไม่สำเร็จ ไม่ซ่อน (ไม่งั้นคนอนุมัติเข้าใจว่าไม่มีเรื่องค้าง)
 */
interface Ctx {
  s: OrgSession;
  names: () => Promise<Map<string, string>>;
}
interface Source {
  key: string;
  label: string;
  /** โมดูลที่บริษัทต้องเปิด */
  module?: string;
  load: (ctx: Ctx) => Promise<PendingItem[]>;
}

const day = (d: Date | string) => new Intl.DateTimeFormat("th-TH", { timeZone: "Asia/Bangkok", day: "numeric", month: "short" }).format(new Date(d));
const iso = (d: Date | string) => new Date(d).toISOString();
const nameIn = async (ctx: Ctx, id: string | null | undefined) => (id ? ((await ctx.names()).get(id) ?? "พนักงาน") : "พนักงาน");

/* ───────── บุคคล ───────── */

interface LeaveRow {
  id: string;
  employment_id: string;
  subject: string | null;
  starts_on: string;
  ends_on: string;
  reason: string | null;
  display_label: string | null;
  type_name: string;
  full_name: string;
  sent_at: Date;
}

/** API ฝั่งบุคคลตอบ 403 = คนนี้ไม่มีสิทธิ์เรื่องนี้ (ไม่ใช่โหลดพลาด) */
const notMine = (error: unknown): PendingItem[] => {
  if ((error as { status?: number } | null)?.status === 403) return [];
  throw error;
};

async function leave(ctx: Ctx): Promise<PendingItem[]> {
  if (!hasPermission(ctx.s, HR_PERMS.leaveApprove)) return [];
  // อ่านจากฐานข้อมูลแบบเดียวกับการ์ดหน้าแรก (lib/onboarding/next-step.ts) — API รายการลาต้องมีสิทธิ์จัดการการลา ซึ่งหัวหน้าแผนกอาจไม่มี
  const [rows, scope] = await Promise.all([
    withWorkforceTenant(ctx.s.orgId, (tx) => tx.$queryRaw<LeaveRow[]>`
      SELECT lr.id::text AS id, lr.employment_id::text AS employment_id, p.subject,
             to_char(lr.starts_on, 'YYYY-MM-DD') AS starts_on, to_char(lr.ends_on, 'YYYY-MM-DD') AS ends_on,
             lr.reason, lr.display_label, t.name AS type_name,
             concat_ws(' ', pe.first_name, pe.last_name) AS full_name,
             coalesce(lr.submitted_at, lr.created_at) AS sent_at
        FROM workforce.leave_requests lr
        JOIN workforce.employments e ON e.id = lr.employment_id
        JOIN workforce.people pe ON pe.id = e.person_id
        JOIN workforce.leave_types t ON t.id = lr.leave_type_id
        LEFT JOIN workforce.principals p ON p.person_id = e.person_id
       WHERE lr.status = 'SUBMITTED'`),
    leaveScope(ctx.s),
  ]);
  const seen = new Set<string>();
  return rows
    .filter((r) => r.subject !== ctx.s.userId && inLeaveScope(scope, r.employment_id) && !seen.has(r.id) && !!seen.add(r.id))
    .map((r) => ({
      id: r.id,
      title: r.display_label || r.type_name,
      who: r.full_name,
      personId: r.subject ?? undefined,
      employmentId: r.employment_id,
      detail: [r.starts_on === r.ends_on ? day(r.starts_on) : `${day(r.starts_on)} – ${day(r.ends_on)}`, r.reason].filter(Boolean).join(" · "),
      at: iso(r.sent_at),
      href: `/hr?tab=calendar&leave=${r.id}`,
      action: { kind: "leave" as const, approve: "none" as const, reject: "optional" as const },
    }));
}

async function corrections(ctx: Ctx): Promise<PendingItem[]> {
  if (!hasPermission(ctx.s, HR_PERMS.employeeManage)) return [];
  const [{ items }, me] = await Promise.all([wfFetch<{ items: AttendanceCorrection[] }>("/attendance-correction-requests"), wfFetch<Me>("/me")]);
  return items
    // คนยื่นและคนที่กดขั้นแรกแล้ว กดซ้ำไม่ได้ (ต้องสองคนไม่ซ้ำกัน) — ไม่ใช่เรื่องที่รอคนนี้
    .filter((c) => c.status === "PENDING" && (c as { requested_by?: string }).requested_by !== me.principal_id && c.first_approved_by_name !== me.display_name)
    .map((c) => ({
      id: c.id,
      title: c.approval_stage === "AWAITING_SECOND_APPROVAL" ? "ขอแก้เวลา (รอคนที่ 2)" : "ขอแก้เวลา",
      who: c.full_name,
      employmentId: c.employment_id,
      detail: `${day(c.work_date)} · ${c.reason}`,
      at: iso(c.created_at),
      href: "/hr?tab=corrections",
      action: { kind: "correction" as const, approve: "required" as const, reject: "required" as const },
    }));
}

/** OT จากเวลาสแกน — ต้องเลือกจำนวนชั่วโมง จึงมีแค่ลิงก์ · กติกาคัดรายการเดียวกับแท็บ OT รออนุมัติ */
async function overtime(ctx: Ctx): Promise<PendingItem[]> {
  if (!hasPermission(ctx.s, HR_PERMS.employeeManage) || !(hasPermission(ctx.s, REQ_PERMS.approve) || hasPermission(ctx.s, REQ_PERMS.approveCeo))) return [];
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
  const from = new Date(Date.parse(`${today}T00:00:00Z`) - 45 * 86_400_000).toISOString().slice(0, 10);
  const [results, requests, people, me] = await Promise.all([
    wfFetch<{ items: { employment_id: string; work_date: string; ot_candidate_minutes: number }[] }>(`/attendance-results?from=${from}&to=${today}`),
    wfFetch<{ items: { employment_id: string; work_date: string; status: string }[] }>(`/overtime-requests?from=${from}&to=${today}`),
    wfFetch<{ items: Employment[] }>("/employments"),
    wfFetch<Me>("/me"),
  ]);
  const decided = new Set(requests.items.filter((r) => r.status === "FINAL_APPROVED" || r.status === "REJECTED").map((r) => `${r.employment_id}|${r.work_date}`));
  const names = new Map(people.items.map((e) => [e.id, e.full_name]));
  return results.items
    .filter((r) => r.ot_candidate_minutes > 0 && r.work_date < today && r.employment_id !== me.employment_id && !decided.has(`${r.employment_id}|${r.work_date}`))
    .map((r) => ({
      id: `${r.employment_id}|${r.work_date}`,
      title: "OT จากเวลาสแกน",
      who: names.get(r.employment_id) ?? "ไม่ทราบชื่อ",
      employmentId: r.employment_id,
      detail: `${day(r.work_date)} · ตรวจพบ ${Math.floor(r.ot_candidate_minutes / 60)} ชม. ${r.ot_candidate_minutes % 60} นาที`,
      at: iso(r.work_date),
      href: "/hr?tab=overtime",
    }));
}

async function score(ctx: Ctx): Promise<PendingItem[]> {
  const { pending } = await buildScoreQueue(ctx.s);
  if (!pending.length) return [];
  // ตัวจัดคิวเดิมส่งวันที่เป็นข้อความแล้ว — อ่านเวลายื่นจริงจากคำขอเพื่อเรียงลำดับ
  const { listScoreRequests } = await import("@/lib/score-request-store");
  const stored = await listScoreRequests(ctx.s.orgId);
  const at = new Map(stored.map((r) => [r.id, r.createdAt]));
  const userOf = new Map(stored.map((r) => [r.id, r.userId]));
  return pending.map((r) => ({
    id: r.id,
    title: `ขอแก้คะแนน: ${r.title}`,
    who: r.userName,
    personId: userOf.get(r.id),
    detail: [`คืน ${Math.abs(r.points)} คะแนน`, r.reason, r.open ? r.deadlineText : "เลยเวลาตัดรอบแล้ว"].filter(Boolean).join(" · "),
    at: iso(at.get(r.id) ?? new Date()),
    href: "/hr/penalty-requests",
    action: r.open ? { kind: "score", approve: "optional", reject: "required" } : undefined,
  }));
}

async function penalty(ctx: Ctx): Promise<PendingItem[]> {
  if (!hasRole(ctx.s, "CEO") && !isSuperAdmin(ctx.s)) return [];
  const [all, period] = await Promise.all([listPenaltyRequests(ctx.s.orgId), loadScorePeriodConfig(ctx.s.orgId)]);
  return Promise.all(
    all
      // เลยวันตัดรอบแล้วอนุมัติไม่ได้ ไม่ต้องค้างในรายการรอ
      .filter((r) => r.status === "pending" && penaltyRequestOpen(r.day, period))
      .map(async (r) => ({
        id: r.id,
        title: r.type === "retroactive" ? "ขอส่งรายงานย้อนหลัง" : "ขอยกเลิกการหักคะแนนรายงาน",
        who: await nameIn(ctx, r.userId),
        personId: r.userId,
        detail: `${day(r.day)} · ${r.reason}`,
        at: iso(r.createdAt),
        href: "/hr/penalty-requests",
      })),
  );
}

/* ───────── เบิกจ่าย ───────── */

const approverOf = (s: OrgSession) => ({ canApprove: hasPermission(s, REQ_PERMS.approve), canApproveCeo: hasPermission(s, REQ_PERMS.approveCeo) });

async function requests(ctx: Ctx): Promise<PendingItem[]> {
  const v = approverOf(ctx.s);
  if (!hasPermission(ctx.s, REQ_PERMS.access) || !(v.canApprove || v.canApproveCeo)) return [];
  const viewer = { ...v, userId: ctx.s.userId } as Parameters<typeof canDecide>[1];
  const rows = await withRequestsTenant(ctx.s.orgId, (tx) => loadRequests(tx, ctx.s.orgId, { status: "pending" }, 500));
  const privacy = await payPrivacy(ctx.s);
  return rows.flatMap((raw) => {
    // ยอด OT พนักงานประจำบอกเงินเดือนได้ — เห็นได้เฉพาะคนที่หน้าเบิกจ่ายให้เห็น
    const r = maskRequest(privacy, raw);
    const decidable = canDecide(raw, viewer);
    // ใบ OT ที่ยังไม่มียอด: ต้องใส่ยอดที่หน้าใบก่อน — แสดงให้คนอนุมัติเห็น แต่กดจากหน้านี้ไม่ได้
    const waitsAmount = needsOtAmount(raw) && r.createdBy !== ctx.s.userId && r.beneficiaryUserId !== ctx.s.userId && (r.approverLevel === "ceo" ? v.canApproveCeo : true);
    if (!decidable && !waitsAmount) return [];
    return [
      {
        id: r.id,
        title: `${kindMeta(r.kind).short} ${r.code} · ${r.title}`,
        who: r.beneficiaryName,
        personId: r.beneficiaryUserId ?? undefined,
        detail: waitsAmount ? "ยังไม่มียอด — ใส่ยอดที่หน้าใบก่อน" : r.createdByName !== r.beneficiaryName ? `ยื่นโดย ${r.createdByName}` : undefined,
        amount: r.payHidden ? undefined : r.netAmount,
        at: iso(r.createdAt),
        href: `/requests/${r.id}`,
        action: decidable ? { kind: "request" as const, approve: "optional" as const, reject: "required" as const, version: r.updatedAt } : undefined,
      },
    ];
  });
}

async function pettyTopups(ctx: Ctx): Promise<PendingItem[]> {
  if (!hasPermission(ctx.s, REQ_PERMS.access) || !hasPermission(ctx.s, REQ_PERMS.pettyTopup)) return [];
  const ceo = approverOf(ctx.s).canApproveCeo;
  const rows = await withRequestsTenant(ctx.s.orgId, (tx) => tx.moneyPettyTopup.findMany({ where: { orgId: ctx.s.orgId, status: "pending" }, orderBy: { createdAt: "asc" } }));
  return rows
    .filter((t) => t.holderUserId !== ctx.s.userId && t.requestedByUserId !== ctx.s.userId && (!t.needsCeo || ceo))
    .map((t) => ({ id: t.id, title: "ขอเติมเงินสดย่อย", who: t.holderName, personId: t.holderUserId, detail: t.note || undefined, amount: Number(t.amount), at: iso(t.createdAt), href: "/requests/petty-cash" }));
}

async function pettySpends(ctx: Ctx): Promise<PendingItem[]> {
  const v = approverOf(ctx.s);
  if (!hasPermission(ctx.s, REQ_PERMS.access) || !(v.canApprove || v.canApproveCeo)) return [];
  const rows = await withRequestsTenant(ctx.s.orgId, (tx) =>
    tx.moneyPettyCashEntry.findMany({ where: { orgId: ctx.s.orgId, voidedAt: null, reviewStatus: "pending" }, orderBy: { createdAt: "asc" } }),
  );
  let others = rows.filter((e) => e.holderUserId !== ctx.s.userId && e.byUserId !== ctx.s.userId);
  if (!v.canApproveCeo && others.length) {
    // รายการของ HR ต้องให้ CEO ตรวจ
    const { usersWithPermission } = await import("@/modules/maintenance/data/notify");
    const [hr, ceo] = await Promise.all([usersWithPermission(ctx.s.orgId, REQ_PERMS.approve), usersWithPermission(ctx.s.orgId, REQ_PERMS.approveCeo)]);
    others = others.filter((e) => !hr.includes(e.holderUserId) || ceo.includes(e.holderUserId));
  }
  return others.map((e) => ({
    id: e.id,
    title: `ตรวจเงินสดย่อยที่ซื้อของเอง · ${e.note}`,
    who: e.holderName,
    personId: e.holderUserId,
    amount: Math.abs(Number(e.delta)),
    at: iso(e.createdAt),
    href: "/requests/petty-cash",
    action: { kind: "petty_spend", approve: "optional", reject: "required" },
  }));
}

/* ───────── แจ้งซ่อม / สั่งซื้อ ───────── */

async function woReview(ctx: Ctx): Promise<PendingItem[]> {
  const rows = await prisma.workOrder.findMany({ where: { orgId: ctx.s.orgId, status: "completed", reviewState: "pending" } });
  if (!rows.length) return [];
  const access = await workOrderAccess(ctx.s);
  const out: PendingItem[] = [];
  for (const wo of rows) {
    if (!canSeeWorkOrder(access, wo)) continue;
    if (!canReviewOrder(wo, ctx.s.userId, canViewAll(ctx.s), (await pmReviewCtx(ctx.s.orgId, wo))?.owner)) continue;
    out.push({
      id: wo.id,
      title: `ตรวจงาน ${wo.code ?? ""} ${wo.title}`,
      who: await nameIn(ctx, wo.assignedTo),
      personId: wo.assignedTo ?? undefined,
      at: iso(wo.completedAt ?? wo.createdAt),
      href: `/maintenance/work-orders/${wo.id}`,
      // ไม่ผ่านต้องใส่เหตุผลและกำหนดส่งใหม่ — ทำที่หน้าใบ
      action: { kind: "wo_review", approve: "none", reject: null },
    });
  }
  return out;
}

async function woRequests(ctx: Ctx, kind: null | "expense"): Promise<PendingItem[]> {
  const boss = hasRole(ctx.s, "CEO") || isSuperAdmin(ctx.s);
  if (kind === "expense" && !boss) return [];
  const rows = await prisma.workOrderDueRequest.findMany({ where: { orgId: ctx.s.orgId, kind, status: "pending" }, orderBy: { createdAt: "asc" } });
  if (!rows.length) return [];
  const orders = new Map(
    (await prisma.workOrder.findMany({ where: { orgId: ctx.s.orgId, id: { in: rows.map((r) => r.workOrderId) } } })).map((w) => [w.id, w]),
  );
  const access = kind === null ? await workOrderAccess(ctx.s) : null;
  const viewAll = kind === null && (await isDueBoss(ctx.s));
  const out: PendingItem[] = [];
  for (const r of rows) {
    const wo = orders.get(r.workOrderId);
    if (!wo) continue;
    if (kind === "expense") {
      if (r.requestedBy === ctx.s.userId) continue;
    } else if (!canSeeWorkOrder(access!, wo) || !canDecideDueRequest({ userId: ctx.s.userId, viewAll }, { createdBy: await workOrderOwnerId(ctx.s.orgId, wo) }, r.requestedBy)) {
      continue;
    }
    // ใบกลุ่มต้องเลือกว่าเลื่อนให้ใคร — ทำที่หน้าใบ
    const group = kind === null && wo.groupMemberIds.length > 0;
    out.push({
      id: r.id,
      title: `${kind === "expense" ? "ขอเลื่อนบันทึกค่าใช้จ่าย" : "ขอเลื่อนกำหนดส่ง"} ${wo.code ?? ""} ${wo.title}`,
      who: await nameIn(ctx, r.requestedBy),
      personId: r.requestedBy,
      detail: `ขอเป็น ${day(r.newDate)}${r.reason ? ` · ${r.reason}` : ""}`,
      at: iso(r.createdAt),
      href: `/maintenance/work-orders/${wo.id}`,
      action: group ? undefined : { kind: kind === "expense" ? "wo_expense" : "wo_due", approve: "optional", reject: "required" },
    });
  }
  return out;
}

/** อนุมัติ PR ต้องเลือกคนไปซื้อที่หน้าใบ — มีแค่ลิงก์ */
async function purchase(ctx: Ctx): Promise<PendingItem[]> {
  if (!hasPermission(ctx.s, MAINT_PERMS.poApprove)) return [];
  const rows = await prisma.purchaseOrder.findMany({ where: { orgId: ctx.s.orgId, status: "pending" }, orderBy: { createdAt: "asc" } });
  return Promise.all(
    rows.map(async (po) => ({
      id: po.id,
      title: `${po.isEmergencyPurchase ? "PR ฉุกเฉิน" : "PR"} ${po.code} ${po.title}`,
      who: await nameIn(ctx, po.createdBy),
      personId: po.createdBy ?? undefined,
      amount: Number(po.totalPrice),
      at: iso(po.createdAt),
      href: `/maintenance/purchase-orders/${po.id}`,
    })),
  );
}

async function poDue(ctx: Ctx): Promise<PendingItem[]> {
  const rows = await prisma.purchaseOrder.findMany({ where: { orgId: ctx.s.orgId, status: { in: ["pending", "approved", "ordered"] } } });
  const me = { userId: ctx.s.userId, viewAll: canViewAll(ctx.s), approver: hasPermission(ctx.s, MAINT_PERMS.poApprove) };
  const out: PendingItem[] = [];
  for (const po of rows) {
    const req = poDueRequestOf(po.dueRequest);
    if (!req || req.stage !== po.status) continue;
    if (!poDueAccess(me, { createdBy: po.createdBy, memberIds: [po.poAssignedTo, po.receiverAssignedTo, poResponsibleId(po as Parameters<typeof poResponsibleId>[0])] }).canDecide(req.by)) continue;
    out.push({
      id: po.id,
      title: `ขอเลื่อนกำหนด ${po.code} ${po.title}`,
      who: await nameIn(ctx, req.by),
      personId: req.by,
      detail: `ขอเป็น ${day(req.date)}${req.reason ? ` · ${req.reason}` : ""}`,
      at: iso(req.at || po.createdAt),
      href: `/maintenance/purchase-orders/${po.id}`,
      action: { kind: "po_due", approve: "optional", reject: "required", version: req.at },
    });
  }
  return out;
}

/* ───────── เงินเดือน / งาน ───────── */

async function salary(ctx: Ctx): Promise<PendingItem[]> {
  if (!(await salaryAccess(ctx.s)).canApprove) return [];
  const rows = await withSalaryTenant(ctx.s.orgId, (tx) => tx.salaryRun.findMany({ where: { orgId: ctx.s.orgId, status: "submitted" } }));
  return Promise.all(
    rows.map(async (r) => ({
      id: r.id,
      title: `เงินเดือนงวด ${r.period}`,
      who: await nameIn(ctx, r.submittedBy),
      personId: r.submittedBy ?? undefined,
      at: iso(r.submittedAt ?? r.startsOn),
      href: `/salary/runs/${r.id}`,
    })),
  );
}

/** งานในบอร์ดงานอนุมัติจากหน้าจอของงานเท่านั้น (store ฝั่งเบราว์เซอร์) — มีแค่ลิงก์ */
async function taskDue(ctx: Ctx): Promise<PendingItem[]> {
  const { tasks } = await readTasksCached(ctx.s.orgId);
  const waiting = tasks.filter((t) => t.dueDateRequests?.some((r) => r.status === "pending"));
  if (!waiting.length) return [];
  const [owners, { data: projects }] = await Promise.all([directoryOwnerIds(ctx.s.orgId), readStore<Project[]>(ctx.s.orgId, "projects")]);
  const boss = isSuperAdmin(ctx.s) || owners.has(ctx.s.userId);
  const lead = new Map((projects ?? []).map((p) => [p.id, p.ownerId]));
  const out: PendingItem[] = [];
  for (const t of waiting) {
    // กติกาเดียวกับ canDecideTaskDueRequest
    // งานส่วนตัวของคนอื่น แม้ Boss ก็ไม่เห็นชื่อ
    if (isOthersPersonalTask(t, ctx.s.userId)) continue;
    if (!(boss || t.assignedById === ctx.s.userId || (t.project && lead.get(t.project.projectId) === ctx.s.userId))) continue;
    for (const r of t.dueDateRequests ?? []) {
      if (r.status !== "pending" || r.requestedBy === ctx.s.userId) continue;
      // งานกลุ่ม: บอกว่าอนุมัติแล้วเลื่อนให้ใคร (ค่าตั้งต้นเดียวกับ decideDueDateRequest)
      const targets = t.taskMode === "group" ? (r.forUserIds?.length ? r.forUserIds : [r.requestedBy]) : [];
      const forNames = (await Promise.all(targets.map((id) => nameIn(ctx, id)))).join(", ");
      out.push({
        id: `${t.id}:${r.id}`,
        taskDue: { taskId: t.id, requestId: r.id, previousDate: r.previousDate, newDate: r.newDate, ...(r.reason ? { reason: r.reason } : {}), ...(forNames ? { forNames } : {}) },
        title: `ขอเลื่อนกำหนดส่งงาน ${t.title}`,
        who: await nameIn(ctx, r.requestedBy),
        personId: r.requestedBy,
        detail: `ขอเป็น ${day(r.newDate)}${r.reason ? ` · ${r.reason}` : ""}`,
        at: iso(r.requestedAt),
        href: `/report-task/tasks?task=${encodeURIComponent(t.id)}`,
      });
    }
  }
  return out;
}

async function taskReview(ctx: Ctx): Promise<PendingItem[]> {
  const { tasks } = await readTasksCached(ctx.s.orgId);
  const waiting = tasks.filter((t) => isAwaitingReview(t));
  if (!waiting.length) return [];
  const [owners, departments, { data: settings }] = await Promise.all([
    directoryOwnerIds(ctx.s.orgId),
    listDepartmentsWithOverlay(ctx.s.orgId),
    readStore<{ headsCanReview: boolean; extraReviewerIds: string[] }>(ctx.s.orgId, "task-review-settings"),
  ]);
  const facts = {
    userId: ctx.s.userId,
    superAdmin: isSuperAdmin(ctx.s),
    owner: isSuperAdmin(ctx.s) || owners.has(ctx.s.userId),
    departments,
    settings: { headsCanReview: settings?.headsCanReview ?? true, extraReviewerIds: settings?.extraReviewerIds ?? [] },
  };
  return Promise.all(
    waiting
      .filter((t) => canReviewTaskHere(t, facts))
      .map(async (t) => ({
        id: t.id,
        title: `ตรวจงาน ${t.title}`,
        who: await nameIn(ctx, t.assigneeIds?.[0]),
        personId: t.assigneeIds?.[0],
        at: iso(t.completedAt ?? t.createdAt),
        href: `/report-task/tasks?task=${encodeURIComponent(t.id)}`,
      })),
  );
}

/* ───────── อื่น ๆ (มีแค่ลิงก์) ───────── */

async function checkin(ctx: Ctx): Promise<PendingItem[]> {
  if (!hasPermission(ctx.s, HR_PERMS.employeeManage)) return [];
  const [a, b] = await Promise.all([assessmentsFromDb(ctx.s.orgId, "ACCEPTED_WITH_WARNING", true), assessmentsFromDb(ctx.s.orgId, "PENDING_REVIEW", true)]);
  const rows = [...a.items, ...b.items];
  if (!rows.length) return [];
  const people = new Map(
    (
      await withWorkforceTenant(ctx.s.orgId, (tx) => tx.$queryRaw<{ id: string; full_name: string }[]>`
        SELECT e.id::text AS id, concat_ws(' ', pe.first_name, pe.last_name) AS full_name
          FROM workforce.employments e JOIN workforce.people pe ON pe.id = e.person_id`)
    ).map((r) => [r.id, r.full_name]),
  );
  return rows.map((r) => ({ id: r.id, title: "ลงเวลาผิดปกติ รอตรวจ", who: people.get(r.employment_id) ?? "พนักงาน", employmentId: r.employment_id, at: iso(r.created_at), href: "/hr/checkin-review" }));
}

async function pileups(ctx: Ctx): Promise<PendingItem[]> {
  if (!canViewAll(ctx.s)) return [];
  return (await listPileups(ctx.s.orgId)).map((p) => ({
    id: p.pmId,
    title: `PM ค้างหลายรอบ: ${p.title}`,
    who: p.propertyName,
    detail: `ค้าง ${p.rounds.length} รอบ`,
    at: iso(p.rounds[0]?.dueDate ?? new Date()),
    href: "/maintenance/pm/rounds",
  }));
}

async function ads(ctx: Ctx): Promise<PendingItem[]> {
  const rows = await prisma.adsChangeProposal.findMany({ where: { orgId: ctx.s.orgId, status: "pending" }, orderBy: { createdAt: "asc" } });
  const open = rows.filter((r) => effectiveStatus(r) === "pending");
  // ถามรายชื่อผู้อนุมัติเมื่อมีคำขอค้างจริงเท่านั้น (ตัวถามจะสร้างกลุ่มให้ถ้ายังไม่มี)
  if (!open.length || !(await approverIds(ctx.s.orgId)).includes(ctx.s.userId)) return [];
  const { selfApprove } = await loadAgentSettings(ctx.s.orgId);
  return Promise.all(
    open
      .filter((r) => selfApprove || r.requestedBy !== ctx.s.userId)
      .map(async (r) => ({
        id: r.id,
        title: `คำขอแก้โฆษณา ${r.code}${r.campaignName ? ` · ${r.campaignName}` : ""}`,
        who: r.requestedBy ? await nameIn(ctx, r.requestedBy) : "AI เสนอ",
        personId: r.requestedBy ?? undefined,
        at: iso(r.createdAt),
        href: "/ads/proposals",
      })),
  );
}

const SOURCES: Source[] = [
  { key: "requests", label: "เบิกจ่าย & OT", module: "hr", load: requests },
  { key: "petty_topup", label: "เติมเงินสดย่อย", module: "hr", load: pettyTopups },
  { key: "petty_spend", label: "ตรวจเงินสดย่อย", module: "hr", load: pettySpends },
  { key: "leave", label: "ใบลา", module: "hr", load: leave },
  { key: "overtime", label: "OT จากเวลาสแกน", module: "hr", load: (c) => overtime(c).catch(notMine) },
  { key: "correction", label: "ขอแก้เวลาเข้างาน", module: "hr", load: (c) => corrections(c).catch(notMine) },
  { key: "score", label: "ขอแก้คะแนน", load: score },
  { key: "penalty", label: "คำร้องคะแนนรายงาน", module: "report_task", load: penalty },
  { key: "purchase", label: "ใบขอซื้อ", module: "maintenance", load: purchase },
  { key: "po_due", label: "เลื่อนกำหนดสั่งซื้อ", module: "maintenance", load: poDue },
  { key: "wo_review", label: "ตรวจใบแจ้งซ่อม", module: "maintenance", load: woReview },
  { key: "wo_due", label: "เลื่อนกำหนดใบแจ้งซ่อม", module: "maintenance", load: (c) => woRequests(c, null) },
  { key: "wo_expense", label: "เลื่อนบันทึกค่าใช้จ่าย", module: "maintenance", load: (c) => woRequests(c, "expense") },
  { key: "task_due", label: "เลื่อนกำหนดส่งงาน", module: "report_task", load: taskDue },
  { key: "task_review", label: "งานรอคุณตรวจ", module: "report_task", load: taskReview },
  { key: "salary", label: "เงินเดือน", load: salary },
  { key: "checkin", label: "ลงเวลาผิดปกติ", module: "hr", load: checkin },
  { key: "pm_pileup", label: "PM ค้างหลายรอบ", module: "maintenance", load: pileups },
  { key: "ads", label: "คำขอแก้โฆษณา", module: "ads", load: ads },
];

export async function listPendingApprovals(s: OrgSession): Promise<PendingGroup[]> {
  const enabled = new Set(
    (await prisma.orgModule.findMany({ where: { orgId: s.orgId, isEnabled: true }, select: { module: { select: { code: true } } } })).map((m) => m.module.code),
  );
  let names: Promise<Map<string, string>> | undefined;
  const ctx: Ctx = {
    s,
    names: () => (names ??= prisma.user.findMany({ where: { orgId: s.orgId }, select: { id: true, name: true } }).then((u) => new Map(u.map((x) => [x.id, x.name])))),
  };
  const groups = await Promise.all(
    SOURCES.filter((x) => !x.module || enabled.has(x.module)).map(async (x): Promise<PendingGroup> => {
      try {
        const items = await x.load(ctx);
        return { key: x.key, label: x.label, items: items.sort((a, b) => a.at.localeCompare(b.at)) };
      } catch (error) {
        console.error(`[approvals] ${x.key}`, error instanceof Error ? error.message : error);
        return { key: x.key, label: x.label, items: [], failed: true };
      }
    }),
  );
  return attachPeople(s, groups.filter((g) => g.failed || g.items.length > 0));
}
