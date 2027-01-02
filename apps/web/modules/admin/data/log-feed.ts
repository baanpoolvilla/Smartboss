import "server-only";
import { AUDIT_ACTION_LABELS, type OrgSession } from "@smartboss/auth";
import { prisma } from "@smartboss/database";

import { logSections, taskViewer } from "@/modules/admin/data/log-access";
import { loadChangeLog } from "@/modules/hr/lib/change-log";
import { CHANGE_CATEGORIES } from "@/modules/hr/lib/change-log-text";
import { parseHrLogParams } from "@/modules/hr/lib/change-log-params";
import { ENTITY_LABELS, type ActivityEntity } from "@/modules/maintenance/data/activity";
import { userNameMap } from "@/modules/maintenance/data/users";
import { listDirectory } from "@/modules/report_task/lib/db/employee-directory";
import { readStore } from "@/modules/report_task/lib/db/org-store";
import type { ActivityItem } from "@/modules/report_task/types";
import { filterRows, visibleTaskEntries, type LogRow, type LogSectionKey } from "@/modules/admin/lib/log-feed";

export const LOG_PAGE_SIZE = 50;
export const EXPORT_MAX = 5000;
const FETCH_MAX = 5000;

type Params = Record<string, string | undefined>;

export interface LogQuery {
  fromYmd: string;
  toYmd: string;
  from: Date;
  to: Date;
  actor: string;
  type: string;
  target: string;
  q: string;
  includeCheckins: boolean;
  page: number;
}

export function parseLogQuery(params: Params): LogQuery {
  const base = parseHrLogParams(params);
  const page = Number(params.page);
  return {
    fromYmd: base.fromYmd,
    toYmd: base.toYmd,
    from: base.from,
    to: base.to,
    actor: base.actor,
    type: params.type?.trim() ?? "",
    target: base.target,
    q: base.q,
    includeCheckins: params.checkins === "1",
    page: Number.isInteger(page) && page > 0 ? page : 1,
  };
}

export interface LogResult {
  rows: LogRow[];
  total: number;
  pages: number;
  actors: string[];
  types: { value: string; label: string }[];
  targets: string[];
  failed: string[];
  /** ช่วงวันที่มีข้อมูลเกินที่ดึงมาได้ — ให้เลือกช่วงสั้นลง */
  truncated: boolean;
}

const EMPTY: LogResult = { rows: [], total: 0, pages: 1, actors: [], types: [], targets: [], failed: [], truncated: false };

const byName = (a: string, b: string) => a.localeCompare(b, "th");
const uniq = (list: (string | null | undefined)[]) => [...new Set(list.filter((x): x is string => !!x))].sort(byName);

const MAINT_HREF: Record<string, (id: string) => string> = {
  work_order: (id) => `/maintenance/work-orders/${id}`,
  purchase_order: (id) => `/maintenance/purchase-orders/${id}`,
  return: (id) => `/maintenance/purchase-orders/${id}`,
  property: (id) => `/maintenance/properties/${id}`,
  asset: (id) => `/maintenance/assets/${id}`,
  contractor: (id) => `/maintenance/contractors/${id}`,
  pm: () => "/maintenance/pm",
};

const show = (v: unknown) => (v === null || v === undefined || v === "" ? "-" : typeof v === "object" ? JSON.stringify(v) : String(v));

/** detail ของแจ้งซ่อม → รายการ "ช่อง: เดิม → ใหม่" */
function maintenanceChanges(detail: unknown) {
  if (!detail || typeof detail !== "object") return [];
  return Object.entries(detail as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .map(([label, v]) =>
      v && typeof v === "object" && !Array.isArray(v) && "from" in v && "to" in v
        ? { label, before: show((v as { from: unknown }).from), after: show((v as { to: unknown }).to) }
        : { label, before: null, after: show(v) },
    );
}

/** แถวทั้งหมดในช่วงวันที่ของโมดูลที่อ่านจากตารางอื่นนอกจากความปลอดภัย */
async function collect(session: OrgSession, section: Exclude<LogSectionKey, "security">, p: LogQuery): Promise<{ rows: LogRow[]; failed: string[]; truncated: boolean }> {
  const orgId = session.orgId;

  if (section === "hr") {
    const { entries, failed } = await loadChangeLog(orgId, { from: p.from, to: p.to, includeCheckins: p.includeCheckins });
    const rows = entries.map((e) => ({
      id: e.id,
      at: e.at,
      who: e.actor,
      type: e.category,
      tag: CHANGE_CATEGORIES[e.category],
      text: e.text,
      detail: null,
      target: e.target?.name ?? null,
      code: e.target?.code ?? null,
      changes: e.details,
      reason: e.reason,
      device: e.device,
    }));
    return { rows, failed, truncated: false };
  }

  if (section === "maintenance") {
    const found = await prisma.maintenanceActivity.findMany({ where: { orgId, createdAt: { gte: p.from, lt: p.to } }, orderBy: { createdAt: "desc" }, take: FETCH_MAX + 1 });
    const names = await userNameMap(orgId, found.map((r) => r.userId));
    const rows = found.slice(0, FETCH_MAX).map((r) => ({
      id: r.id,
      at: r.createdAt.toISOString(),
      who: (r.userId && names[r.userId]) || r.actorLabel || "ระบบ",
      type: r.entity,
      tag: ENTITY_LABELS[r.entity as ActivityEntity] ?? r.entity,
      text: r.summary,
      code: r.entityCode,
      detail: null,
      changes: maintenanceChanges(r.detail),
      href: r.entityId && r.action !== "delete" ? (MAINT_HREF[r.entity]?.(r.entityId) ?? null) : null,
    }));
    return { rows, failed: [], truncated: found.length > FETCH_MAX };
  }

  const viewer = await taskViewer(session);
  if (!viewer) return { rows: [], failed: [], truncated: false };
  const [store, people] = await Promise.all([readStore<ActivityItem[]>(orgId, "activity-log"), listDirectory(orgId)]);
  const byId = new Map(people.map((x) => [x.id, x]));
  const rows = visibleTaskEntries(store.data ?? [], viewer, (id) => byId.get(id)?.departmentId)
    .filter((e) => Date.parse(e.createdAt) >= p.from.getTime() && Date.parse(e.createdAt) < p.to.getTime())
    .map((e) => ({
      id: e.id,
      at: e.createdAt,
      who: e.userId === "system" ? "ระบบ" : (byId.get(e.userId)?.name ?? "-"),
      type: e.action,
      tag: e.action,
      text: e.target,
      detail: e.detail ?? null,
    }))
    .sort((a, b) => b.at.localeCompare(a.at));
  return { rows, failed: [], truncated: false };
}

const actionLabel = (code: string) => AUDIT_ACTION_LABELS[code] ?? code;

/** เข้าระบบ & สิทธิ์ — กรองและแบ่งหน้าที่ฐานข้อมูล (ตารางนี้โตเร็วที่สุด) */
async function securityLog(orgId: string, p: LogQuery, skip: number, take: number): Promise<LogResult> {
  // audit_logs ไม่มี org_id → กรองผ่าน user ที่สังกัดบริษัทนี้ (+ actorOrgId ของบัญชีที่ลบแล้ว)
  const users = await prisma.user.findMany({ where: { orgId }, select: { id: true, name: true } });
  const nameById = new Map(users.map((u) => [u.id, u.name]));
  const base = { OR: [{ userId: { in: users.map((u) => u.id) } }, { actorOrgId: orgId }], createdAt: { gte: p.from, lt: p.to } };
  const and: object[] = [];
  if (p.actor) {
    and.push({
      OR: [
        { userId: { in: users.filter((u) => u.name === p.actor).map((u) => u.id) } },
        { userId: null, actorName: p.actor },
        // "ระบบ" = รายการที่ไม่มีคนทำ
        ...(p.actor === "ระบบ" ? [{ userId: null, actorName: null }] : []),
      ],
    });
  }
  if (p.type) and.push({ action: p.type });
  const q = p.q.trim().toLowerCase();
  if (q) {
    const codes = Object.entries(AUDIT_ACTION_LABELS).filter(([code, label]) => label.toLowerCase().includes(q) || code.toLowerCase().includes(q)).map(([code]) => code);
    and.push({
      OR: [
        { action: { in: codes } },
        { userId: { in: users.filter((u) => u.name.toLowerCase().includes(q)).map((u) => u.id) } },
        { actorName: { contains: q, mode: "insensitive" as const } },
        { ip: { contains: q } },
      ],
    });
  }
  const where = { ...base, ...(and.length ? { AND: and } : {}) };
  const who = (userId: string | null, actorName: string | null) => (userId ? (nameById.get(userId) ?? "-") : (actorName ?? "ระบบ"));
  const [found, total, actions, actors] = await Promise.all([
    prisma.auditLog.findMany({ where, orderBy: { createdAt: "desc" }, skip, take }),
    prisma.auditLog.count({ where }),
    // groupBy ให้ฐานข้อมูลรวมให้ — distinct ของ Prisma ดึงทุกแถวมารวมในเว็บ
    prisma.auditLog.groupBy({ by: ["action"], where: base }),
    prisma.auditLog.groupBy({ by: ["userId", "actorName"], where: base }),
  ]);
  return {
    ...EMPTY,
    rows: found.map((l) => ({ id: l.id, at: l.createdAt.toISOString(), who: who(l.userId, l.actorName), type: l.action, tag: null, text: actionLabel(l.action), detail: l.ip })),
    total,
    pages: Math.max(1, Math.ceil(total / LOG_PAGE_SIZE)),
    actors: uniq(actors.map((a) => who(a.userId, a.actorName))).filter((n) => n !== "-"),
    types: actions.map((a) => ({ value: a.action, label: actionLabel(a.action) })).sort((a, b) => byName(a.label, b.label)),
  };
}

async function run(session: OrgSession, section: LogSectionKey, p: LogQuery, skip: number, take: number): Promise<LogResult> {
  // ตรวจสิทธิ์ทุกครั้ง — ฟังก์ชันนี้เรียกผ่าน API กลางได้ด้วย
  if (!(await logSections(session)).includes(section)) return EMPTY;
  if (section === "security") return securityLog(session.orgId, p, skip, take);
  const { rows, failed, truncated } = await collect(session, section, p);
  const hit = filterRows(rows, p);
  return {
    rows: hit.slice(skip, skip + take),
    total: hit.length,
    pages: Math.max(1, Math.ceil(hit.length / LOG_PAGE_SIZE)),
    actors: uniq(rows.map((r) => r.who)),
    types: [...new Map(rows.map((r) => [r.type, r.tag ?? r.type])).entries()].map(([value, label]) => ({ value, label })).sort((a, b) => byName(a.label, b.label)),
    targets: uniq(rows.map((r) => ("target" in r ? (r.target as string | null) : null))),
    failed,
    truncated,
  };
}

export async function logPage(session: OrgSession, params: Params): Promise<LogResult> {
  const p = parseLogQuery(params);
  return run(session, params.section as LogSectionKey, p, (p.page - 1) * LOG_PAGE_SIZE, LOG_PAGE_SIZE);
}

/** หน้ารวม: 10 รายการล่าสุดของแต่ละโมดูล */
export async function logFeed(session: OrgSession, params: Params): Promise<LogResult> {
  return run(session, params.section as LogSectionKey, { ...parseLogQuery(params), actor: "", type: "", target: "" }, 0, 10);
}

export async function logExport(session: OrgSession, params: Params): Promise<LogResult> {
  return run(session, params.section as LogSectionKey, parseLogQuery(params), 0, EXPORT_MAX);
}
