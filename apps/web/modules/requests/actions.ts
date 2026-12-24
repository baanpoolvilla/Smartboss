"use server";

import { createHash, randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { requireOrg, hasPermission, type OrgSession } from "@smartboss/auth";
import { prisma } from "@smartboss/database";
import { Prisma } from "@prisma/client";

import { putFile } from "@/lib/storage";
import { nextRequestCode } from "@/lib/document-code";
import { OT_KEY, updateStoreList } from "@/modules/daily_worker/lib/data";
import { insertAudit as insertDwAudit, logDw } from "@/modules/daily_worker/lib/db";
import { parseDayHours, type OtEntry } from "@/modules/daily_worker/lib/types";
import { REQ_PERMS, VENDOR_PERMS } from "./permissions";
import {
  approverLevelFor,
  canDecide,
  canSee,
  isUnlinkedPerson,
  borrowOwedOf,
  unlinkedBorrowLeft,
  UNLINKABLE_KINDS,
  eligibleApprovers,
  employmentOf,
  monthlySalaryOn,
  workerCameOn,
  workerOtOn,
  workerRateOn,
  workerCompanyOtPercent,
  type Viewer,
} from "./lib/data";
import { dateOnly, insertEvent, loadRequests, pettyBalances, readSettings, withRequestsTenant, withRequestsTenantAfter, ymd, type RequestView, type Tx } from "./lib/db";
import { clearActionNotifications, notifyApprovers, notifyClear, notifyPayers, notifyPettySpendReviewers, notifyPettyTopupApprovers, notifyPettyTopupResult, notifyResult } from "./lib/notify";
import { reviewNewRequest } from "./lib/ai-review";
import { usersWithPermission } from "@/modules/maintenance/data/notify";
import { readReceipt } from "./lib/receipt-ai";
import { accountLabel, mustUseCompanyAccount, parseCompanyAccounts, slipFromMatches } from "./lib/company-accounts";
import { advanceRound, canAdvance, parseAdvanceRules, ruleText, WEEKDAY_NAMES } from "./lib/advance-rules";
import { clearingMatches, cleanNoReceipt, evaluateLimit, LIMIT_KINDS, parseSpendLimits, weekStartOf, type NoReceipt, type RequestLine, type SpendLimitRule } from "./lib/spend-rules";
import { isPettyHolder } from "./lib/holders";
import { assertNoOtClash, findOtClash } from "./lib/ot-clash";
import { PAYROLL_METHOD_BLOCKED, canSeePay, payPrivacy, payrollHandoffBlock, usesSalaryModule } from "./lib/pay-privacy";
import {
  KIND_META,
  METHOD_LABEL,
  addDays,
  advanceCap,
  bangkokToday,
  baht,
  borneBreakdown,
  contractorBreakdown,
  hoursText,
  minutesBetween,
  normalizeDate,
  otCalc,
  multText,
  parseWorkerOtPercent,
  workerRateLabel,
  PETTY_CATEGORIES,
  pettyTax,
  receiptFlags,
  round2,
  routeText,
  similarSlip,
  thaiDate,
  SIMILAR_SLIP_PREFIX,
  type Attachment,
  type AttachmentRole,
  type BeneficiaryKind,
  type OtBaseKind,
  type PaymentMethod,
  type RequestKind,
  type RequestSettings,
  activeOtRates,
} from "./lib/types";

import { ceoTitle } from "@/lib/ceo-title";
import { ceoText } from "@/lib/ceo-title-shared";
type Result<T = object> = ({ ok: true } & T) | { ok?: false; error: string };

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const MAX_FILE = 12 * 1024 * 1024;

function fail(error: unknown): { error: string } {
  console.error("[requests]", error);
  return { error: error instanceof Error ? error.message : "ทำไม่สำเร็จ" };
}

async function nameOf(userId: string): Promise<string> {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
  return u?.name ?? "";
}

async function viewerOf(session: OrgSession): Promise<Viewer> {
  return {
    userId: session.userId,
    canApprove: hasPermission(session, REQ_PERMS.approve),
    canApproveCeo: hasPermission(session, REQ_PERMS.approveCeo),
    canPay: hasPermission(session, REQ_PERMS.pay),
    isPettyHolder: await isPettyHolder(session.orgId, session.userId),
    canViewAll: hasPermission(session, REQ_PERMS.viewAll),
    canFileOthers: hasPermission(session, REQ_PERMS.fileOthers),
  };
}

async function guard() {
  const session = await requireOrg();
  if (!hasPermission(session, REQ_PERMS.access)) throw new Error("ไม่มีสิทธิ์ใช้งานเบิกจ่าย & OT");
  return session;
}

async function loadOne(tx: Tx, orgId: string, id: string): Promise<RequestView | null> {
  const [r] = await loadRequests(tx, orgId, { id }, 1);
  return r ?? null;
}

/** ผู้ได้เงินที่ควรได้แจ้งเตือน — คนงานเปิดหน้าโมดูลนี้ไม่ได้ (เห็นยอดที่หน้าคนงานแทน) · ช่างภายนอกไม่มีบัญชี */
const staffOnly = (r: Pick<RequestView, "beneficiaryKind" | "beneficiaryUserId">) => (r.beneficiaryKind === "staff" ? r.beneficiaryUserId : null);

const brief = (r: Pick<RequestView, "id" | "code" | "kind" | "title" | "netAmount" | "beneficiaryName">) => ({
  id: r.id,
  code: r.code,
  kind: r.kind,
  title: r.title,
  netAmount: r.netAmount,
  beneficiaryName: r.beneficiaryName,
});

/** ใครอนุมัติใบนี้ ตามจริง — ใบสองขั้นบอกทั้ง HR และ CEO */
const approvedByText = (r: Pick<RequestView, "firstDecidedByName" | "decidedByName">) =>
  r.firstDecidedByName ? `อนุมัติโดย ${r.firstDecidedByName} (HR) → ${r.decidedByName ?? "—"} (CEO)` : `อนุมัติโดย ${r.decidedByName ?? "—"}`;

function refresh(id?: string) {
  revalidatePath("/requests");
  if (id) revalidatePath(`/requests/${id}`);
}

/* ═════════════════════════ ไฟล์แนบ ═════════════════════════ */

const EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
  "application/pdf": "pdf",
};

/** ใช้ sha256 ไหนไปแล้วในใบไหน (ทั้งบริษัท) — กันเอาใบเสร็จ/สลิปเดิมมาเบิกซ้ำ */
async function usedHashes(tx: Tx, orgId: string, hashes: string[], exceptRequestId?: string): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (hashes.length === 0) return out;
  const rows = await tx.$queryRawUnsafe<{ code: string; sha: string }[]>(
    `SELECT r.code, a->>'sha256' AS sha
       FROM requests.requests r, jsonb_array_elements(r.attachments) a
      WHERE r.org_id = $1 AND r.status NOT IN ('rejected', 'cancelled') AND a->>'sha256' = ANY($2::text[])
        AND ($3::text IS NULL OR r.id <> $3::text)
     UNION ALL
     SELECT r.code, s->>'sha256' AS sha
       FROM requests.payments p JOIN requests.requests r ON r.id = p.request_id, jsonb_array_elements(p.slips) s
      WHERE p.org_id = $1 AND p.voided_at IS NULL AND s->>'sha256' = ANY($2::text[])`,
    orgId,
    hashes,
    exceptRequestId ?? null,
  );
  for (const row of rows) if (!out.has(row.sha)) out.set(row.sha, row.code);
  return out;
}

export interface UploadedFile extends Attachment {
  duplicateOf: string | null;
}

/**
 * อัปโหลดไฟล์แนบ (รูป/PDF) — คำนวณลายนิ้วมือไฟล์ (sha256) เช็คว่าเคยใช้เบิกแล้วไหม
 * ใบเสร็จที่เป็นรูป: ให้ AI อ่านยอด/วันที่/ร้าน มาช่วยกรอกและช่วยเตือน
 */
export async function uploadFilesAction(formData: FormData): Promise<Result<{ files: UploadedFile[] }>> {
  try {
    const session = await guard();
    const role = String(formData.get("role") ?? "evidence") as AttachmentRole;
    if (!["evidence", "receipt", "slip", "clearing"].includes(role)) return { error: "ชนิดไฟล์ไม่ถูกต้อง" };
    const files = formData.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
    if (files.length === 0) return { error: "ยังไม่ได้เลือกไฟล์" };
    if (files.length > 10) return { error: "ครั้งละไม่เกิน 10 ไฟล์" };
    const byName = await nameOf(session.userId);
    const prepared: { file: File; buf: Buffer; mime: string; sha: string }[] = [];
    for (const file of files) {
      const mime = file.type || "application/octet-stream";
      if (!EXT[mime]) return { error: `${file.name}: รับเฉพาะรูป (JPG/PNG/WEBP/HEIC) หรือ PDF` };
      if (file.size > MAX_FILE) return { error: `${file.name}: ไฟล์ใหญ่เกิน 12MB — ลองย่อไฟล์ PDF หรือถ่ายรูปใหม่` };
      const buf = Buffer.from(await file.arrayBuffer());
      prepared.push({ file, buf, mime, sha: createHash("sha256").update(buf).digest("hex") });
    }
    const used = await withRequestsTenant(session.orgId, (tx) => usedHashes(tx, session.orgId, prepared.map((p) => p.sha)));
    const out: UploadedFile[] = [];
    for (const p of prepared) {
      const url = await putFile(`${session.orgId}/requests/${session.userId}`, p.file, { ext: EXT[p.mime] });
      // ใบเสร็จ + สลิปโอน ให้ระบบอ่านยอด/วันที่/เลขอ้างอิง มาช่วยเทียบ (หลักฐานรูปงานไม่ต้องอ่าน)
      const ai = role === "receipt" || role === "clearing" || role === "slip" ? await readReceipt(p.buf, p.mime) : null;
      out.push({
        url,
        name: p.file.name.slice(0, 120),
        mime: p.mime,
        size: p.file.size,
        sha256: p.sha,
        role,
        by: byName,
        at: new Date().toISOString(),
        ai,
        duplicateOf: used.get(p.sha) ?? null,
      });
    }
    return { ok: true, files: out };
  } catch (error) {
    return fail(error);
  }
}

/** ไฟล์ที่ส่งมากับฟอร์ม — รับเฉพาะ URL ของบริษัทนี้ที่อัปโหลดผ่าน uploadFilesAction (ไม่เชื่อค่าอื่นจากหน้าเว็บ) */
function cleanAttachments(orgId: string, list: unknown, roles: AttachmentRole[]): Attachment[] {
  if (!Array.isArray(list)) return [];
  const prefix = `/api/files/${orgId}/requests/`;
  return list
    .filter((a): a is Attachment => !!a && typeof a === "object" && typeof (a as Attachment).url === "string")
    .filter((a) => a.url.startsWith(prefix) && roles.includes(a.role) && /^[a-f0-9]{64}$/.test(a.sha256))
    .slice(0, 20)
    .map((a) => ({
      url: a.url,
      name: String(a.name ?? "").slice(0, 120),
      mime: String(a.mime ?? ""),
      size: Number(a.size) || 0,
      sha256: a.sha256,
      role: a.role,
      by: String(a.by ?? "").slice(0, 80),
      at: String(a.at ?? new Date().toISOString()),
      ai: a.ai ?? null,
    }));
}

/* ═════════════════════════ ดูตัวเลขก่อนส่ง ═════════════════════════ */

export interface PreviewInput {
  kind: RequestKind;
  beneficiaryUserId: string | null;
  workDate: string;
  otStart?: string;
  otEnd?: string;
  otRateId?: string;
  amount?: number;
  /** กำลังแก้ใบนี้ — ไม่นับใบตัวเองเป็น OT ทับเวลา/ยอดเบิกล่วงหน้าที่ใช้ไปแล้ว */
  exceptRequestId?: string;
  /** หมวด (เบิกค่าใช้จ่าย/เบิกไปซื้อของ) — ดูวงเงินรายคน */
  category?: string | null;
  /** ช่าง/ร้าน: จ่ายไปเต็มแล้ว บริษัทออกภาษีให้ — ต้องให้ CEO อนุมัติ */
  whtBorne?: boolean;
  /** คนที่ยังไม่มีในระบบ (พิมพ์ชื่อไว้ก่อน) — เบิกค่าใช้จ่าย/เบิกไปซื้อของ/เบิกล่วงหน้า */
  pendingName?: string;
  pendingKind?: "worker" | "staff";
  /** OT คนงาน: อัตราที่เลือกในใบ (% · 150 = ×1.5) — ไม่ส่ง = ใช้ที่ตั้งไว้ของคนงาน */
  workerOtPercent?: number | null;
}

export interface Preview {
  beneficiaryKind: BeneficiaryKind | null;
  beneficiaryName: string | null;
  employmentId: string | null;
  /** OT */
  minutes: number | null;
  baseKind: OtBaseKind | null;
  base: number | null;
  /** OT คนงาน: ชั่วโมงทำงานปกติต่อวันที่ใช้หาร */
  dayHours?: number | null;
  percent: number | null;
  rateLabel: string | null;
  amount: number | null;
  formula: string | null;
  /** ทำไมคิดเองไม่ได้ (ไม่มีเงินเดือนในระบบ) — ให้กรอกเอง */
  needsManual: string | null;
  /** เบิกล่วงหน้า */
  cap: number | null;
  capUsed: number;
  /** รอบที่นับเพดาน เช่น "รอบ 16–30 พ.ย. 2569" */
  capLabel: string | null;
  /** เบิกไปแล้วกี่ครั้งในรอบ · จำกัดกี่ครั้ง (null = ไม่จำกัด) */
  countUsed: number;
  countMax: number | null;
  /** ปัญหาที่ส่งไม่ได้ / ข้อเตือน */
  blocks: string[];
  warns: string[];
  approverLevel: "hr" | "ceo" | null;
  /** ยอดเกินเกณฑ์ — HR แล้วต่อ CEO */
  needCeo: boolean;
  approverNames: string[];
  ceoNames: string[];
  /** ยอด OT พนักงานประจำถูกซ่อนจากคนกรอก (บอกเงินเดือนได้ — lib/pay-privacy.ts) */
  payHidden: boolean;
  /** วงเงินรายคน — null = คนนี้ไม่มีวงเงินของใบแบบนี้ */
  limit: { name: string; perRequest: number; perWeek: number; used: number; left: number; auto: boolean; reason: string | null } | null;
}

async function beneficiaryOf(orgId: string, userId: string | null) {
  if (!userId) return null;
  const u = await prisma.user.findFirst({
    where: { orgId, id: userId, isActive: true },
    select: { id: true, name: true, email: true, roles: { select: { role: { select: { code: true } } } } },
  });
  if (!u) return null;
  const isWorker = u.roles.some((r) => r.role.code === "WORKER");
  return { userId: u.id, name: u.name, email: u.email, kind: (isWorker ? "worker" : "staff") as BeneficiaryKind };
}

/** เบิกล่วงหน้าในรอบนั้นของคนนี้ที่ยังมีผล (รออนุมัติ/อนุมัติ/จ่ายแล้ว) — รอบ = เดือน หรือครึ่งเดือน ตามตั้งค่า */
async function advanceUsed(tx: Tx, orgId: string, userId: string, round: { from: string; to: string }, exceptId?: string): Promise<{ sum: number; count: number }> {
  const from = dateOnly(round.from);
  const to = dateOnly(addDays(round.to, 1));
  const rows = await tx.moneyRequest.findMany({
    where: { orgId, kind: "advance", beneficiaryUserId: userId, status: { in: ["pending", "approved", "paid"] }, workDate: { gte: from, lt: to }, ...(exceptId ? { id: { not: exceptId } } : {}) },
    select: { netAmount: true },
  });
  return { sum: round2(rows.reduce((s, r) => s + Number(r.netAmount), 0)), count: rows.length };
}

async function computePreview(session: OrgSession, input: PreviewInput, settings: RequestSettings): Promise<Preview> {
  const ceo = await ceoTitle();
  const orgId = session.orgId;
  const p: Preview = {
    beneficiaryKind: null,
    beneficiaryName: null,
    employmentId: null,
    minutes: null,
    baseKind: null,
    base: null,
    percent: null,
    rateLabel: null,
    amount: null,
    formula: null,
    needsManual: null,
    cap: null,
    capUsed: 0,
    capLabel: null,
    countUsed: 0,
    countMax: null,
    blocks: [],
    warns: [],
    approverLevel: null,
    needCeo: false,
    approverNames: [],
    ceoNames: [],
    payHidden: false,
    limit: null,
  };
  const today = bangkokToday();
  const date = normalizeDate(input.workDate) || today;
  const who = await beneficiaryOf(orgId, input.beneficiaryUserId);
  if (who) {
    p.beneficiaryKind = who.kind;
    p.beneficiaryName = who.name;
    p.employmentId = await employmentOf(orgId, who.userId, who.email);
  }
  const selfOnly = input.kind === "ot" || input.kind === "advance";
  if (who && selfOnly && who.userId === session.userId) p.blocks.push(input.kind === "ot" ? "ลง OT ให้ตัวเองไม่ได้ — ให้แอดมินเป็นคนลง" : "ขอเบิกล่วงหน้าให้ตัวเองไม่ได้ — ให้ผู้ดูแลบ้านหรือ HR เป็นคนขอ");
  if (who && (input.kind === "expense" || input.kind === "cash_advance") && who.userId === session.userId && hasPermission(session, REQ_PERMS.approveCeo)) {
    p.blocks.push(`${ceo} ไม่ต้องยื่นเบิกของตัวเอง`);
  }

  if (input.kind === "ot" && who) {
    if (date > today) p.blocks.push("ลง OT ล่วงหน้าไม่ได้ — ลงหลังทำงานเสร็จแล้ว");
    const start = input.otStart ?? "";
    const end = input.otEnd ?? "";
    if (TIME_RE.test(start) && TIME_RE.test(end)) {
      const minutes = minutesBetween(start, end);
      p.minutes = minutes;
      if (minutes > 16 * 60) p.blocks.push("OT ยาวเกิน 16 ชั่วโมง — ตรวจเวลาอีกครั้ง");
      if (who.kind === "worker") {
        if (!p.employmentId) p.blocks.push("คนงานคนนี้ยังไม่ผูกกับทะเบียนพนักงาน — แจ้ง HR ก่อน");
        else {
          const existing = await workerOtOn(orgId, p.employmentId, date);
          if (existing) p.blocks.push(`มี OT วันนี้ในหน้าคนงานแล้ว (${existing.start}–${existing.end} โดย ${existing.byName}) — ไม่ต้องลงซ้ำ`);
          // ไม่ได้ลงเวลาเข้างาน = ไม่มีหลักฐานว่ามาทำ (บัญชีค่าแรงก็จ่าย OT เฉพาะวันที่มา) — ผู้ใช้ 30/10/2569
          else if (!(await workerCameOn(orgId, p.employmentId, date))) {
            p.blocks.push(`${who.name} ไม่ได้ลงเวลาเข้างานวันที่ ${thaiDate(date)} — ไม่มีหลักฐานว่ามาทำงาน ให้ผู้ดูแลกด "แก้เวลา" ใส่เวลาเข้า-ออกของวันนั้นที่หน้าคนงานรายวันก่อน แล้วค่อยลง OT`);
          }
          const rate = await workerRateOn(orgId, p.employmentId, date);
          const chosen = parseWorkerOtPercent(input.workerOtPercent);
          const pct = chosen ?? rate.otPercent;
          p.percent = pct;
          p.rateLabel = workerRateLabel(pct, chosen !== null && chosen !== rate.otPercent);
          if (rate.wage) {
            const c = otCalc("daily", rate.wage, pct, minutes, settings.otRoundBaht, true, rate.dayHours);
            Object.assign(p, { baseKind: "daily", base: rate.wage, dayHours: rate.dayHours, amount: c.amount, formula: c.formula });
          } else {
            p.warns.push("ยังไม่ได้ตั้งค่าแรงของคนงานคนนี้ — ชั่วโมง OT เข้าบัญชีได้ ค่าเงินจะคิดเมื่อ HR ตั้งค่าแรง");
            p.baseKind = "daily";
            p.amount = 0;
          }
        }
      } else {
        const rates = activeOtRates(settings);
        const rate = rates.find((r) => r.id === input.otRateId) ?? rates[0]!;
        p.percent = rate.percent;
        p.rateLabel = rate.label;
        const salary = p.employmentId ? await monthlySalaryOn(orgId, p.employmentId, date) : null;
        if (salary) {
          const c = otCalc("monthly", salary, rate.percent, minutes, settings.otRoundBaht, settings.otRateMode !== "flat");
          Object.assign(p, { baseKind: "monthly", base: salary, amount: c.amount, formula: c.formula });
        } else {
          p.baseKind = "manual";
          // พนักงาน: ไม่ให้คนยื่นกรอกเงิน — HR ใส่ยอดในใบตอนตรวจ (ผู้ใช้ 8/11/2569) · คนงานรายวันพิมพ์ยอดเองได้ (otAmount, ผู้ใช้ 16/12/2569)
          p.needsManual = p.employmentId ? "ยังไม่มีเงินเดือนในระบบบุคคล — HR จะใส่ค่า OT ตอนตรวจ" : "คนนี้ยังไม่อยู่ในทะเบียนพนักงาน — HR จะใส่ค่า OT ตอนตรวจ";
          p.amount = 0;
        }
      }
      // OT ใบอื่นของคนเดียวกันวันเดียวกัน เวลาทับกัน
      const clash = await withRequestsTenant(orgId, (tx) => findOtClash(tx, orgId, { userId: who.userId, date, start, end, exceptId: input.exceptRequestId }));
      if (clash) p.blocks.push(clash.text);
    }
  }

  if (input.kind === "advance" && who) {
    // กติกาเบิกล่วงหน้าของบริษัท (lib/advance-rules.ts): ใครเบิกได้ · เพดานแยกคนงาน/พนักงาน · รอบ · จำนวนครั้ง
    const rules = settings.advanceRules;
    const group = who.kind === "worker" ? "worker" : "staff";
    if (!canAdvance(rules, group)) p.blocks.push(rules.who === "worker" ? "บริษัทตั้งให้เบิกล่วงหน้าได้เฉพาะคนงานรายวัน" : "บริษัทตั้งให้เบิกล่วงหน้าได้เฉพาะพนักงานรายเดือน");
    const rule = rules[group];
    let daily: number | null = null;
    if (p.employmentId) {
      if (who.kind === "worker") daily = (await workerRateOn(orgId, p.employmentId, date)).wage;
      else {
        const s = await monthlySalaryOn(orgId, p.employmentId, date);
        daily = s ? round2(s / 30) : null;
      }
    }
    p.cap = advanceCap(rule.mode, rule.value, daily);
    if (rule.mode === "days" && p.cap === null) p.warns.push("ยังไม่มีค่าแรง/เงินเดือนในระบบ — คิดเพดานแบบจำนวนวันไม่ได้");
    const round = advanceRound(date, rule.period, rules);
    p.capLabel = round.label;
    const used = await withRequestsTenant(orgId, (tx) => advanceUsed(tx, orgId, who.userId, round, input.exceptRequestId));
    p.capUsed = used.sum;
    p.countUsed = used.count;
    p.countMax = rule.maxCount;
    if (rule.maxCount !== null && used.count >= rule.maxCount) p.blocks.push(`${round.label} เบิกได้ไม่เกิน ${rule.maxCount} ครั้ง — เบิกไปแล้ว ${used.count} ครั้ง`);
    const amt = Number(input.amount) || 0;
    if (p.cap !== null && p.capUsed + amt > p.cap + 0.005) {
      p.blocks.push(`เกินเพดานเบิกล่วงหน้า${round.label} ${baht(p.cap)} (ใช้ไปแล้ว ${baht(p.capUsed)} เหลือ ${baht(Math.max(0, p.cap - p.capUsed))})`);
    }
  }

  // คนที่ยังไม่มีในระบบ: ยังไม่นับเพดาน/วงเงิน (ไม่รู้ว่าเป็นใคร) · เบิกล่วงหน้าต้องให้ CEO อนุมัติ
  const pending = !who && (UNLINKABLE_KINDS as readonly string[]).includes(input.kind) && !!input.pendingName?.trim() && settings.unlinkedAllowed;
  if (pending) {
    p.beneficiaryName = input.pendingName!.trim();
    p.beneficiaryKind = input.pendingKind === "worker" ? "worker" : "staff";
    if (input.kind === "advance" && !canAdvance(settings.advanceRules, p.beneficiaryKind)) p.blocks.push(settings.advanceRules.who === "worker" ? "บริษัทตั้งให้เบิกล่วงหน้าได้เฉพาะคนงานรายวัน" : "บริษัทตั้งให้เบิกล่วงหน้าได้เฉพาะพนักงานรายเดือน");
    p.warns.push(input.kind === "advance" ? `ยังไม่มีในระบบ — ยังไม่นับเพดาน และไม่หักคืนอัตโนมัติจนกว่าจะผูกชื่อ (HR กด “หักคืนแล้ว” เองได้) · ใบนี้ต้องให้ ${ceo} อนุมัติ` : "ยังไม่มีในระบบ — ผูกชื่อในใบได้ทีหลัง เมื่อเพิ่มคนนี้เข้าระบบแล้ว");
  }
  if (who || input.kind === "contractor" || pending) {
    const amt = input.kind === "ot" ? (p.amount ?? (Number(input.amount) || 0)) : Number(input.amount) || 0;
    const route = (input.kind === "contractor" && input.whtBorne && settings.whtBorneAllowed) || (pending && input.kind === "advance") ? { level: "ceo" as const, needCeo: false } : await approverLevelFor(orgId, input.kind, session.userId, who?.userId ?? null, amt, settings.approvalRoutes);
    p.approverLevel = route.level;
    p.needCeo = route.needCeo;
    const ids = await eligibleApprovers(orgId, p.approverLevel, session.userId, who?.userId ?? null);
    const users = ids.length ? await prisma.user.findMany({ where: { orgId, id: { in: ids } }, select: { name: true } }) : [];
    p.approverNames = users.map((u) => u.name);
    if (route.needCeo) {
      const ceoIds = await eligibleApprovers(orgId, "ceo", session.userId, who?.userId ?? null);
      const ceos = ceoIds.length ? await prisma.user.findMany({ where: { orgId, id: { in: ceoIds } }, select: { name: true } }) : [];
      p.ceoNames = ceos.map((u) => u.name);
      if (ceoIds.length === 0) p.blocks.push(`ยอดเกินเกณฑ์ต้องให้ ${ceo} อนุมัติต่อ แต่ไม่มี ${ceo} ที่อนุมัติใบนี้ได้`);
    }
    if (ids.length === 0) p.blocks.push(p.approverLevel === "ceo" ? `ไม่มี ${ceo} ที่อนุมัติใบนี้ได้ (คนยื่น/ผู้ได้เงินอนุมัติเองไม่ได้)` : "ไม่มี HR ที่อนุมัติใบนี้ได้ — ตั้งสิทธิ์ที่ /admin/roles");
    const lim = await limitCheck(orgId, settings, { kind: input.kind, category: input.category ?? null, amount: amt, beneficiaryUserId: who?.userId ?? null, level: route.level, needCeo: route.needCeo, exceptRequestId: input.exceptRequestId });
    if (lim?.shown) p.limit = { name: lim.shown.rule.name, perRequest: lim.shown.rule.perRequest, perWeek: lim.shown.rule.perWeek, used: lim.shown.used, left: lim.shown.left, auto: !!lim.rule && amt > 0, reason: lim.reason };
  }
  return p;
}

/**
 * วงเงินรายคน (lib/spend-rules.ts) — ใบนี้ผ่านเองไหม · ไม่มีวงเงินของคนนี้ = null (แบบเดิม)
 * ไม่ผ่านเองเสมอ: ใบที่ต้องผ่าน CEO (ยอดเกินเกณฑ์ / ใบของ HR) · คนนี้ค้างส่งใบเสร็จเงินที่เบิกไปซื้อของเกินกำหนด
 * ยอดสัปดาห์นี้ = ใบของคนนี้ที่ยังมีผล (รออนุมัติ/อนุมัติ/จ่ายแล้ว) ที่ยื่นตั้งแต่วันจันทร์ ตามประเภท/หมวดของวงเงินนั้น
 */
async function limitCheck(
  orgId: string,
  settings: RequestSettings,
  c: { kind: RequestKind; category: string | null; amount: number; beneficiaryUserId: string | null; level: "hr" | "ceo"; needCeo: boolean; exceptRequestId?: string },
) {
  if (!(LIMIT_KINDS as readonly string[]).includes(c.kind) || settings.spendLimits.length === 0 || !c.beneficiaryUserId) return null;
  const today = bangkokToday();
  const weekFrom = new Date(`${weekStartOf(today)}T00:00:00+07:00`);
  const [rows, overdue] = await withRequestsTenant(orgId, (tx) =>
    Promise.all([
      tx.moneyRequest.findMany({
        where: { orgId, beneficiaryUserId: c.beneficiaryUserId, kind: { in: [...LIMIT_KINDS] }, status: { in: ["pending", "approved", "paid"] }, createdAt: { gte: weekFrom }, ...(c.exceptRequestId ? { id: { not: c.exceptRequestId } } : {}) },
        select: { kind: true, category: true, netAmount: true },
      }),
      tx.moneyRequest.findFirst({ where: { orgId, beneficiaryUserId: c.beneficiaryUserId, kind: "cash_advance", status: "paid", clearStatus: null, clearDueDate: { lt: dateOnly(today) } }, select: { code: true } }),
    ]),
  );
  const blockedBecause = c.level === "ceo" || c.needCeo ? "ใบนี้ต้องผ่าน CEO — ไม่ใช้วงเงิน" : overdue ? `ค้างส่งใบเสร็จ ${overdue.code} เกินกำหนด — ส่งก่อนถึงจะใช้วงเงินได้` : null;
  return evaluateLimit(settings.spendLimits, {
    kind: c.kind,
    category: c.category,
    amount: c.amount,
    beneficiaryUserId: c.beneficiaryUserId,
    blockedBecause,
    usedThisWeek: (rule: SpendLimitRule) =>
      rows.filter((r) => (rule.kinds as readonly string[]).includes(r.kind) && (rule.categories.length === 0 || (r.category !== null && rule.categories.includes(r.category)))).reduce((sum, r) => sum + Number(r.netAmount), 0),
  });
}

export async function previewRequestAction(input: PreviewInput): Promise<Result<{ preview: Preview }>> {
  try {
    const session = await guard();
    const settings = await withRequestsTenant(session.orgId, (tx) => readSettings(tx, session.orgId));
    const preview = await computePreview(session, input, settings);
    // OT พนักงานประจำที่คิดจากเงินเดือน: คนกรอก (แอดมิน) เห็นชั่วโมงและ % แต่ไม่เห็นบาท/สูตรเงินเดือน
    if (input.kind === "ot" && preview.beneficiaryKind === "staff" && preview.baseKind === "monthly") {
      const privacy = await payPrivacy(session);
      if (!privacy.canSeeAll && input.beneficiaryUserId !== session.userId) {
        Object.assign(preview, { amount: null, base: null, formula: null, payHidden: true });
      }
    }
    return { ok: true, preview };
  } catch (error) {
    return fail(error);
  }
}

/* ═════════════════════════ ยื่นคำขอ ═════════════════════════ */

export interface CreateInput {
  kind: RequestKind;
  beneficiaryUserId: string | null;
  vendorId?: string | null;
  vendorName?: string;
  title: string;
  detail: string;
  workDate: string;
  otStart?: string;
  otEnd?: string;
  otRateId?: string;
  /** OT ที่คิดจากเงินเดือนไม่ได้ / ยอดเบิก */
  amount?: number;
  lines?: { item: string; amount: number; propertyId?: string | null }[];
  propertyId?: string | null;
  workOrderId?: string | null;
  vatOn?: boolean;
  whtPercent?: number;
  attachments: Attachment[];
  /** หมวดค่าใช้จ่าย (เบิกค่าใช้จ่าย/เบิกไปซื้อของ) — ใช้กับวงเงินรายคน */
  category?: string | null;
  /** ร้านไม่มีบิล: ใบรับรองแทนใบเสร็จ (เบิกค่าใช้จ่าย) */
  noReceipt?: unknown;
  /** OT คนงานคนเดียว: คนลงรู้ค่า OT แล้วพิมพ์ยอดเอง (ไม่บังคับ) — HR แก้ได้และยังต้องอนุมัติ */
  otAmount?: number | null;
  /** ช่าง/ร้าน: จ่ายไปเต็มแล้ว ไม่ได้หัก — บริษัทออกภาษีให้ (บริษัทเปิดในตั้งค่า · CEO อนุมัติ) */
  whtBorne?: boolean;
  /** คนที่ยังไม่มีในระบบ (พิมพ์ชื่อไว้ก่อน ผูกทีหลัง) — บริษัทเปิดในตั้งค่า */
  pendingName?: string;
  pendingKind?: "worker" | "staff";
  /** OT คนงาน: อัตราที่เลือกในใบ (% · 150 = ×1.5) — ไม่ส่ง = ใช้ที่ตั้งไว้ของคนงาน */
  workerOtPercent?: number | null;
}

/** ข้อมูลของใบที่ผ่านการตรวจแล้ว — ใช้ทั้งตอนยื่นและตอนแก้ไข (กติกาเดียวกันทุกข้อ) */
interface Prepared {
  fields: {
    title: string;
    detail: string;
    beneficiaryUserId: string | null;
    beneficiaryName: string;
    beneficiaryKind: BeneficiaryKind;
    employmentId: string | null;
    vendorId: string | null;
    propertyId: string | null;
    propertyName: string | null;
    workOrderId: string | null;
    workOrderCode: string | null;
    workDate: Date;
    otStart: string | null;
    otEnd: string | null;
    otMinutes: number | null;
    otPercent: number | null;
    otRateLabel: string | null;
    otBase: number | null;
    otDayHours?: number | null;
    otBaseKind: string | null;
    amount: number;
    vatPercent: number;
    vatAmount: number;
    whtPercent: number;
    whtAmount: number;
    whtBorne: boolean;
    netAmount: number;
    lines: RequestLine[] | null;
    attachments: Attachment[];
    approverLevel: "hr" | "ceo";
    needCeo: boolean;
    category: string | null;
    noReceipt: NoReceipt | null;
  };
  workDate: string;
}

/**
 * advanceDate: วันที่เดิมของใบเบิกล่วงหน้าที่กำลังแก้ — เบิกล่วงหน้าไม่รับวันที่จากหน้าเว็บ
 * (ใบใหม่ = วันนี้เสมอ · แก้ไข = วันที่เดิม) กันย้อนวันไปเดือนก่อนเพื่อหลบเพดานของเดือนนี้
 */
/** ป้ายของใบที่คนลงพิมพ์ค่า OT เอง — หน้าแก้ไขใช้ดูว่าต้องเติมยอดกลับเข้าช่อง */
const FILER_OT_LABEL = "ผู้ยื่นกรอกยอดเอง";

/** ค่า OT ที่คนลงพิมพ์มา: null = ไม่ได้พิมพ์ · ใช้ได้เฉพาะคนงานรายวัน (ยอด OT พนักงานบอกเงินเดือนได้) */
function filerOtAmount(input: CreateInput, kind: BeneficiaryKind | null): { error: string } | number | null {
  if (input.kind !== "ot" || input.otAmount == null) return null;
  if (kind !== "worker") return { error: "ใส่ค่า OT เองได้เฉพาะคนงานรายวัน — พนักงานให้ HR ใส่" };
  const v = round2(Number(input.otAmount));
  if (!Number.isFinite(v) || v <= 0 || v > 100_000) return { error: "ใส่ค่า OT เป็นตัวเลข 1 – 100,000 บาท หรือปิดช่องนี้ให้ HR ใส่" };
  return v;
}

async function prepareRequest(session: OrgSession, input: CreateInput, exceptRequestId?: string, advanceDate?: string): Promise<{ error: string } | Prepared> {
  const orgId = session.orgId;
  const kind = input.kind;
  if (!KIND_META[kind]) return { error: "ประเภทคำขอไม่ถูกต้อง" };
  const fileOthers = hasPermission(session, REQ_PERMS.fileOthers);
  if ((kind === "ot" || kind === "advance" || kind === "contractor") && !fileOthers) return { error: "ไม่มีสิทธิ์ลงรายการนี้ให้คนอื่น" };
  // คนที่ยังไม่มีในระบบ: พิมพ์ชื่อไว้ก่อน (ต้องมีสิทธิ์ยื่นแทนคนอื่น · บริษัทเปิดในตั้งค่า — ตรวจด้านล่าง)
  const pendingName = (UNLINKABLE_KINDS as readonly string[]).includes(kind) && !input.beneficiaryUserId ? String(input.pendingName ?? "").trim().slice(0, 120) : "";
  if (pendingName && !fileOthers) return { error: "ไม่มีสิทธิ์ยื่นแทนคนอื่น" };
  const pendingKind: BeneficiaryKind = input.pendingKind === "worker" ? "worker" : "staff";
  if (kind === "ot" && input.workerOtPercent != null && parseWorkerOtPercent(input.workerOtPercent) === null) return { error: "อัตรา OT ใส่ได้ตั้งแต่ ×1 ถึง ×5" };
  const beneficiaryUserId = kind === "contractor" || pendingName ? null : (input.beneficiaryUserId || session.userId);
  if (beneficiaryUserId && beneficiaryUserId !== session.userId && !fileOthers) return { error: "ยื่นเบิกได้เฉพาะของตัวเอง" };

  const title = input.title.trim().slice(0, 160);
  if (!title) return { error: kind === "ot" ? "ใส่ว่าทำอะไร" : "ใส่รายการที่ขอเบิก" };
  const detail = input.detail.trim().slice(0, 2000);
  const today = bangkokToday();
  const workDate = kind === "advance" ? (advanceDate ?? today) : normalizeDate(input.workDate);
  if (!workDate) return { error: "วันที่ไม่ถูกต้อง" };
  if (workDate > today) return { error: "เลือกวันที่ในอนาคตไม่ได้" };
  if (kind === "ot" && (!TIME_RE.test(input.otStart ?? "") || !TIME_RE.test(input.otEnd ?? ""))) return { error: "ใส่เวลาเริ่ม-ถึง" };

  const settings = await withRequestsTenant(orgId, (tx) => readSettings(tx, orgId));
  if (pendingName && !settings.unlinkedAllowed) return { error: "บริษัทยังไม่เปิดให้ยื่นให้คนที่ยังไม่มีในระบบ (ตั้งค่า OT & เบิกจ่าย)" };
  const preview = await computePreview(
    session,
    { kind, beneficiaryUserId, workDate, otStart: input.otStart, otEnd: input.otEnd, otRateId: input.otRateId, amount: input.amount, exceptRequestId, pendingName, pendingKind: pendingKind === "worker" ? "worker" : "staff", workerOtPercent: input.workerOtPercent },
    settings,
  );
  if (preview.blocks.length > 0) return { error: preview.blocks[0]! };
  if (kind !== "contractor" && !preview.beneficiaryKind) return { error: "ไม่พบคนที่ได้เงิน" };

  // ไฟล์แนบ
  const allowed: AttachmentRole[] = kind === "ot" || kind === "contractor" ? ["evidence", "receipt"] : kind === "expense" ? ["receipt", "evidence"] : ["evidence", "receipt"];
  const attachments = cleanAttachments(orgId, input.attachments, allowed);
  if (kind === "contractor" && attachments.length === 0) return { error: "แนบใบเสนอราคา/ใบแจ้งหนี้/รูปงาน อย่างน้อย 1 ไฟล์" };
  const receipts = attachments.filter((a) => a.role === "receipt");
  const wantsNoReceipt = kind === "expense" && receipts.length === 0 && !!input.noReceipt;
  if (kind === "expense" && receipts.length === 0 && !wantsNoReceipt) return { error: "แนบใบเสร็จอย่างน้อย 1 ใบ" };
  if (wantsNoReceipt && !attachments.some((a) => a.role === "evidence")) return { error: "ไม่มีบิล: แนบรูปของที่ซื้อ หรือรูปหน้าร้าน อย่างน้อย 1 รูป" };

  const filerAmount = filerOtAmount(input, preview.beneficiaryKind);
  if (filerAmount !== null && typeof filerAmount === "object") return filerAmount;

  // ยอดเงิน
  let amount = 0;
  let vat = { vatPercent: 0, vat: 0, whtPercent: 0, wht: 0, net: 0 };
  let lines: RequestLine[] | null = null;
  let vendor: { id: string | null; name: string } | null = null;
  let whtBorne = false;
  if (kind === "ot") {
    // ไม่มีเงินเดือนในระบบ = ยื่นแบบไม่มียอด รอ HR ใส่ตอนตรวจ (ผู้ใช้ 8/11/2569) — ยกเว้นคนงานที่คนลงพิมพ์ค่า OT มาเอง
    amount = filerAmount ?? (preview.baseKind === "manual" ? 0 : (preview.amount ?? 0));
  } else if (kind === "contractor") {
    if (input.vendorId) {
      const v = await withRequestsTenant(orgId, (tx) => tx.moneyVendor.findFirst({ where: { orgId, id: input.vendorId!, active: true } }));
      if (!v) return { error: "ไม่พบช่าง/ร้านนี้ในทะเบียน" };
      vendor = { id: v.id, name: v.name };
    } else {
      const name = (input.vendorName ?? "").trim().slice(0, 120);
      if (!name) return { error: "เลือกหรือพิมพ์ชื่อช่าง/ร้าน" };
      vendor = { id: null, name };
    }
    const base = round2(Number(input.amount));
    if (!Number.isFinite(base) || base <= 0) return { error: "กรอกค่าจ้าง (ก่อน VAT)" };
    const whtPercent = Number(input.whtPercent ?? 0);
    if (!Number.isFinite(whtPercent) || whtPercent < 0 || whtPercent > 15) return { error: "% หัก ณ ที่จ่ายไม่ถูกต้อง" };
    if (input.whtBorne && whtPercent > 0) {
      // จ่ายร้านไปเต็มแล้ว: บริษัทออกภาษีให้ (คิดแบบบวกเพิ่ม 3/97) — เฉพาะบริษัทที่เปิดในตั้งค่า
      if (!settings.whtBorneAllowed) return { error: "บริษัทยังไม่เปิดให้ลงใบที่จ่ายไปเต็มแล้ว (ตั้งค่า OT & เบิกจ่าย)" };
      const g = borneBreakdown(base, input.vatOn ? settings.vatPercent : 0, whtPercent);
      whtBorne = true;
      amount = g.income;
      vat = { vatPercent: g.vatPercent, vat: g.vat, whtPercent: g.whtPercent, wht: g.tax, net: g.paid };
    } else {
      const b = contractorBreakdown(base, input.vatOn ? settings.vatPercent : 0, whtPercent);
      amount = b.base;
      vat = { vatPercent: b.vatPercent, vat: b.vat, whtPercent: b.whtPercent, wht: b.wht, net: b.net };
    }
  } else {
    const rawLines = (input.lines ?? [])
      .map((l) => ({ item: String(l.item ?? "").trim().slice(0, 120), amount: round2(Number(l.amount)), propertyId: typeof l.propertyId === "string" && l.propertyId ? l.propertyId : null }))
      .filter((l) => l.item && Number.isFinite(l.amount) && l.amount > 0)
      .slice(0, 30);
    // บ้านต่อรายการ (ซื้อของให้หลายบ้านในใบเดียว) — รับเฉพาะบ้านของบริษัทนี้ · ไม่เลือก = ใช้บ้านของใบ
    const lineProps = [...new Set(rawLines.map((l) => l.propertyId).filter((x): x is string => !!x))];
    const propNames = new Map(lineProps.length ? (await prisma.property.findMany({ where: { orgId, id: { in: lineProps } }, select: { id: true, name: true } })).map((x) => [x.id, x.name]) : []);
    const cleanLines: RequestLine[] = rawLines.map((l) => (l.propertyId && propNames.has(l.propertyId) ? { item: l.item, amount: l.amount, propertyId: l.propertyId, propertyName: propNames.get(l.propertyId)! } : { item: l.item, amount: l.amount }));
    amount = cleanLines.length > 0 ? round2(cleanLines.reduce((s, l) => s + l.amount, 0)) : round2(Number(input.amount));
    if (cleanLines.length > 0) lines = cleanLines;
    if (!Number.isFinite(amount) || amount <= 0) return { error: "กรอกจำนวนเงิน" };
    if (amount > 1_000_000) return { error: "จำนวนเงินสูงเกินไป ตรวจอีกครั้ง" };
  }
  const net = kind === "contractor" ? vat.net : amount;
  let noReceipt: NoReceipt | null = null;
  if (wantsNoReceipt) {
    const nr = cleanNoReceipt(input.noReceipt, { max: settings.noReceiptMax, signedName: await nameOf(session.userId), today, expectTotal: net });
    if ("error" in nr) return nr;
    noReceipt = nr.value;
  }
  const category = (kind === "expense" || kind === "cash_advance") && typeof input.category === "string" && (PETTY_CATEGORIES as readonly string[]).includes(input.category) ? input.category : null;

  // ใบเสร็จ: วันที่ในอนาคต / ไฟล์ซ้ำกับใบอื่น (เช็คซ้ำฝั่งเซิร์ฟเวอร์ ไม่เชื่อธงจากหน้าเว็บ · ไม่นับใบตัวเอง)
  const used = await withRequestsTenant(orgId, (tx) => usedHashes(tx, orgId, attachments.map((a) => a.sha256), exceptRequestId));
  for (const a of attachments) {
    const flags = receiptFlags(a, { claimDate: workDate, today, maxAgeDays: settings.receiptMaxAgeDays, duplicateOf: used.get(a.sha256) ?? null });
    const block = flags.find((f) => f.level === "block");
    if (block) return { error: `${a.name}: ${block.text}` };
  }

  // บ้าน / ใบงาน
  let property: { id: string; name: string } | null = null;
  let workOrder: { id: string; code: string; propertyId: string } | null = null;
  if (input.workOrderId) {
    workOrder = await prisma.workOrder.findFirst({ where: { orgId, id: input.workOrderId }, select: { id: true, code: true, propertyId: true } });
    if (!workOrder) return { error: "ไม่พบใบงานที่เลือก" };
  }
  const propertyId = input.propertyId || workOrder?.propertyId || null;
  if (propertyId) {
    property = await prisma.property.findFirst({ where: { orgId, id: propertyId }, select: { id: true, name: true } });
  }

  // เส้นทางคิดจากยอดจริงที่จะบันทึก (ไม่ใช้ของ preview ที่คิดจากยอดตอนพิมพ์)
  // ช่างภายนอก: เทียบเกณฑ์ CEO กับยอดตามบิลร้าน (ค่าจ้าง + VAT ก่อนหัก ณ ที่จ่าย) — ผู้ใช้ 30/10/2569 "ตามยอดจริงก่อนหักลบ"
  const routeAmount = kind === "contractor" ? round2(amount + vat.vat) : net;
  // บริษัทออกภาษีให้ = CEO อนุมัติเท่านั้น (เสียเงินเพิ่ม · กันกลายเป็นทางจ่ายเงินสดเรื่อย ๆ)
  const { level, needCeo } = whtBorne || (pendingName && kind === "advance") ? { level: "ceo" as const, needCeo: false } : await approverLevelFor(orgId, kind, session.userId, beneficiaryUserId, routeAmount, settings.approvalRoutes);
  const isOt = kind === "ot";
  return {
    workDate,
    fields: {
      title,
      detail,
      beneficiaryUserId,
      beneficiaryName: kind === "contractor" ? vendor!.name : preview.beneficiaryName!,
      beneficiaryKind: kind === "contractor" ? "vendor" : preview.beneficiaryKind!,
      employmentId: preview.employmentId,
      vendorId: vendor?.id ?? null,
      propertyId: property?.id ?? null,
      propertyName: property?.name ?? null,
      workOrderId: workOrder?.id ?? null,
      workOrderCode: workOrder?.code ?? null,
      workDate: dateOnly(workDate),
      otStart: isOt ? input.otStart! : null,
      otEnd: isOt ? input.otEnd! : null,
      otMinutes: isOt ? preview.minutes : null,
      // คนลงพิมพ์ค่า OT เอง = โหมด manual เท่านั้น ไม่งั้นตอนอนุมัติบัญชีค่าแรงจะคิดสูตรชั่วโมงแทนยอดในใบ
      otPercent: isOt && filerAmount === null ? preview.percent : null,
      otRateLabel: isOt ? (filerAmount === null ? preview.rateLabel : FILER_OT_LABEL) : null,
      otBase: isOt && filerAmount === null ? preview.base : null,
      otDayHours: isOt && filerAmount === null ? (preview.dayHours ?? null) : null,
      otBaseKind: isOt ? (filerAmount === null ? preview.baseKind : "manual") : null,
      amount,
      vatPercent: vat.vatPercent,
      vatAmount: vat.vat,
      whtPercent: vat.whtPercent,
      whtAmount: vat.wht,
      whtBorne,
      netAmount: net,
      lines,
      attachments,
      approverLevel: level,
      needCeo,
      category,
      noReceipt,
    },
  };
}

export async function createRequestAction(input: CreateInput): Promise<Result<{ id: string; code: string }>> {
  try {
    const session = await guard();
    const orgId = session.orgId;
    const kind = input.kind;
    const prep = await prepareRequest(session, input);
    if ("error" in prep) return prep;
    const f = prep.fields;
    const byName = await nameOf(session.userId);
    // วงเงินรายคน: อยู่ในวงเงิน = ผ่านเองตอนยื่น ไม่ต้องรอใครกด (ลอก Ramp/Brex) · ไม่มีวงเงิน/เกิน = แบบเดิม
    const settings = await withRequestsTenant(orgId, (tx) => readSettings(tx, orgId));
    const lim = await limitCheck(orgId, settings, { kind, category: f.category, amount: f.netAmount, beneficiaryUserId: f.beneficiaryUserId, level: f.approverLevel, needCeo: f.needCeo });
    const autoRule = lim?.rule ?? null;
    const created = await withRequestsTenantAfter(
      orgId,
      (tx) => nextRequestCode(tx, orgId),
      async (tx, code) => {
        if (kind === "ot") await assertNoOtClash(tx, orgId, f);
        const { lines, attachments, noReceipt, ...rest } = f;
        const row = await tx.moneyRequest.create({
          data: {
            orgId,
            code,
            kind,
            ...rest,
            ...(lines ? { lines } : {}),
            attachments: attachments as unknown as object,
            ...(noReceipt ? { noReceipt: noReceipt as unknown as object } : {}),
            createdBy: session.userId,
            createdByName: byName,
            ...(autoRule ? { status: "approved", limitRuleId: autoRule.id, decidedByName: `อนุมัติอัตโนมัติ · วงเงิน “${autoRule.name}”`, decidedAt: new Date() } : {}),
          },
        });
        const summary =
          kind === "ot"
            ? `ลง OT ให้ ${f.beneficiaryName} ${thai(prep.workDate)} ${f.otStart}–${f.otEnd} (${hoursText(f.otMinutes ?? 0)}) ${awaitingAmountLabel(kind, f) ? "· รอ HR ใส่ยอด" : baht(f.netAmount)}${f.otRateLabel === FILER_OT_LABEL ? ` · ${FILER_OT_LABEL}` : ""}`
            : `ยื่น${KIND_META[kind].label} ${baht(f.netAmount)} ให้ ${f.beneficiaryName}${!f.beneficiaryUserId && kind !== "contractor" ? " (ยังไม่มีในระบบ — รอผูกชื่อ)" : ""}${f.whtBorne ? ` · จ่ายร้านไปแล้ว บริษัทออกภาษีให้ ${baht(f.whtAmount)}` : ""}`;
        await insertEvent(tx, orgId, { requestId: row.id, byUserId: session.userId, byName, action: "create", summary });
        if (autoRule && lim?.shown) {
          await insertEvent(tx, orgId, { requestId: row.id, byUserId: session.userId, byName: "ระบบ", action: "approve", summary: `ผ่านอัตโนมัติ · อยู่ในวงเงิน “${autoRule.name}” (ครั้งละไม่เกิน ${baht(autoRule.perRequest)} · สัปดาห์นี้ใช้แล้ว ${baht(lim.shown.used)} จาก ${baht(autoRule.perWeek)})` });
        }
        return { id: row.id, code: row.code };
      },
    );
    // ไม่รอผล — ปิดสวิตช์ตรวจคำขอทันทีอยู่ = ไม่ทำอะไร
    void reviewNewRequest(orgId, [created], kind, prep.workDate, f, session.userId);
    const createdBrief = { id: created.id, code: created.code, kind, title: f.title, netAmount: f.netAmount, beneficiaryName: f.beneficiaryName };
    if (autoRule) {
      void notifyPayers(orgId, createdBrief, [f.beneficiaryUserId ?? "", session.userId]);
      refresh();
      return { ok: true, ...created };
    }
    void notifyApprovers(orgId, createdBrief, f.approverLevel, [session.userId, f.beneficiaryUserId ?? ""], awaitingAmountLabel(kind, f));
    refresh();
    return { ok: true, ...created };
  } catch (error) {
    return fail(error);
  }
}

/** หัวแจ้งเตือน "OT รอใส่ยอด" — ใบ OT ที่ยื่นแบบไม่มียอด ให้ HR ใส่เงินตอนตรวจ */
function awaitingAmountLabel(kind: RequestKind, f: { beneficiaryUserId: string | null; otBaseKind: string | null; netAmount: number }): string | undefined {
  if (kind !== "ot" || f.netAmount > 0) return undefined;
  if (!f.beneficiaryUserId) return "OT รอใส่ยอด (ยังไม่มีในระบบ)";
  if (f.otBaseKind === "manual") return "OT รอใส่ยอด (ยังไม่มีเงินเดือนในระบบ)";
  return undefined;
}

/** OT หลายคนในงานเดียว — ครั้งละไม่เกินเท่านี้ */
const OT_GROUP_MAX = 30;

/**
 * ลง OT ให้หลายคนที่ทำงานเดียวกัน (ผู้ใช้ 6/11/2569 "งานนั้นมีคนทำหลายคน") — ออกเป็นใบละคนเหมือนยื่นทีละใบ
 * แต่ละคนคิดเงินจากเงินเดือน/ค่าแรงของตัวเอง ไม่หารกัน · HR ตัดสินทีละใบตามเดิม
 * ตรวจครบทุกคนก่อน ติดคนเดียว = ไม่สร้างสักใบ (บอกชื่อคนที่ติด ให้เอาออกแล้วส่งใหม่)
 * คนที่ต้องกรอกค่า OT เอง (ไม่มีเงินเดือนในระบบ) ลงรวมไม่ได้ — ยอดกรอกเองเป็นของคนเดียว
 * ยื่นทีละคน (createRequestAction) ไม่เปลี่ยนอะไร
 */
export async function createOtGroupAction(
  input: CreateInput,
  beneficiaryUserIds: string[],
  pendingNames: string[] = [],
  /** ค่าแรงต่อวันที่กรอกไว้ให้ชื่อที่ยังไม่มีในระบบ — มี = คิดยอดประมาณไว้ก่อน (ผูกชื่อแล้วคิดใหม่จากค่าแรงจริง) */
  pendingWages: Record<string, number> = {},
  /** ชื่อที่พิมพ์ไว้ที่เป็นพนักงานรายเดือน (ไม่มี = คนงานรายวัน แบบเดิม) — 2/12/2569 */
  pendingKinds: Record<string, "staff"> = {},
): Promise<Result<{ ids: string[]; codes: string[] }>> {
  try {
    const session = await guard();
    const orgId = session.orgId;
    if (input.kind !== "ot") return { error: "ลงหลายคนได้เฉพาะ OT" };
    const ids = [...new Set((beneficiaryUserIds ?? []).map((x) => String(x ?? "").trim()).filter(Boolean))];
    const names = [...new Set((pendingNames ?? []).map((x) => String(x ?? "").trim().slice(0, 120)).filter(Boolean))];
    const total = ids.length + names.length;
    if (total === 0) return { error: "เลือกคนที่ทำ OT" };
    if (total > OT_GROUP_MAX) return { error: `ลงพร้อมกันได้ครั้งละไม่เกิน ${OT_GROUP_MAX} คน` };
    if (input.otAmount != null && total > 1) return { error: "ใส่ค่า OT เองได้เมื่อลงทีละคน — ลงหลายคนให้ HR ใส่" };

    const preps: Prepared[] = [];
    for (const id of ids) {
      const prep = await prepareRequest(session, { ...input, kind: "ot", beneficiaryUserId: id });
      if ("error" in prep) return { error: `${await nameOf(id)}: ${prep.error}` };
      preps.push(prep);
    }
    const companyPct = names.length > 0 ? await workerCompanyOtPercent(orgId) : 0;
    const chosenPct = parseWorkerOtPercent(input.workerOtPercent);
    for (const name of names) {
      const isStaff = pendingKinds?.[name] === "staff";
      const wage = isStaff ? NaN : Number(pendingWages?.[name]);
      const prep = await prepareUnlinkedOt(session, input, name, Number.isFinite(wage) && wage > 0 && wage <= 100_000 ? round2(wage) : null, chosenPct ?? companyPct, isStaff ? "staff" : "worker", !isStaff && chosenPct !== null);
      if ("error" in prep) return { error: `${name}: ${prep.error}` };
      preps.push(prep);
    }

    const byName = await nameOf(session.userId);
    const groupNote = total > 1 ? ` · ลงพร้อมกัน ${total} คน` : "";
    const created = await withRequestsTenantAfter(
      orgId,
      async (tx) => {
        const codes: string[] = [];
        for (let i = 0; i < preps.length; i++) codes.push(await nextRequestCode(tx, orgId));
        return codes;
      },
      async (tx, codes) => {
        const out: { id: string; code: string }[] = [];
        for (let i = 0; i < preps.length; i++) {
          const prep = preps[i]!;
          const f = prep.fields;
          await assertNoOtClash(tx, orgId, f);
          const { lines, attachments, noReceipt, ...rest } = f;
          const row = await tx.moneyRequest.create({
            data: {
              orgId,
              code: codes[i]!,
              kind: "ot",
              ...rest,
              ...(lines ? { lines } : {}),
              attachments: attachments as unknown as object,
              ...(noReceipt ? { noReceipt: noReceipt as unknown as object } : {}),
              createdBy: session.userId,
              createdByName: byName,
            },
          });
          const summary = f.beneficiaryUserId
            ? `ลง OT ให้ ${f.beneficiaryName} ${thai(prep.workDate)} ${f.otStart}–${f.otEnd} (${hoursText(f.otMinutes ?? 0)}) ${awaitingAmountLabel("ot", f) ? "· รอ HR ใส่ยอด" : baht(f.netAmount)}${groupNote}`
            : `ลง OT ให้ ${f.beneficiaryName} (${f.beneficiaryKind === "staff" ? "พนักงานยังไม่มีในระบบ — จ่ายนอกรอบเงินเดือน" : "ยังไม่มีในระบบ — รอผูกชื่อ"}) ${thai(prep.workDate)} ${f.otStart}–${f.otEnd} (${hoursText(f.otMinutes ?? 0)})${f.otRateLabel === FILER_OT_LABEL ? ` · ${FILER_OT_LABEL} ${baht(f.netAmount)}` : f.netAmount > 0 ? ` ยอดประมาณ ${baht(f.netAmount)} จากค่าแรงที่กรอก ${baht(f.otBase ?? 0)}/วัน` : ""}${groupNote}`;
          await insertEvent(tx, orgId, { requestId: row.id, byUserId: session.userId, byName, action: "create", summary });
          out.push({ id: row.id, code: row.code });
        }
        return out;
      },
    );
    void reviewNewRequest(orgId, created, "ot", preps[0]!.workDate, preps[0]!.fields, session.userId);
    created.forEach((c, i) => {
      const f = preps[i]!.fields;
      // ไม่มียอด = HR ต้องใส่เงินในใบ → แจ้ง HR ว่า "รอใส่ยอด"
      void notifyApprovers(orgId, { id: c.id, code: c.code, kind: "ot", title: f.title, netAmount: f.netAmount, beneficiaryName: f.beneficiaryName }, f.approverLevel, [session.userId, f.beneficiaryUserId ?? ""], awaitingAmountLabel("ot", f));
    });
    refresh();
    return { ok: true, ids: created.map((c) => c.id), codes: created.map((c) => c.code) };
  } catch (error) {
    return fail(error);
  }
}

/**
 * OT ของคนงานที่ยังไม่มีในระบบ (ผู้ใช้ 6/11/2569 "อยากกรอกชื่อไปก่อน ยังไม่ได้เอาเข้าระบบ")
 * เก็บวัน เวลา งาน ไว้ก่อน · ยังไม่คิดเงิน ยังอนุมัติไม่ได้ · ผูกกับคนงานจริงทีหลังที่ linkOtWorkerAction
 * แล้วตรวจ/คิดเงินเหมือนลงปกติทุกข้อ (ลงเวลาเข้างาน เวลาทับ ค่าแรง)
 */
async function prepareUnlinkedOt(
  session: OrgSession,
  input: CreateInput,
  name: string,
  wage: number | null,
  companyPct: number,
  /** พนักงานรายเดือนที่ยังไม่มีในระบบ: HR ใส่ยอดเอง จ่ายเงินสด/โอนแยก ไม่เข้ารอบเงินเดือน (2/12/2569) */
  personKind: "worker" | "staff" = "worker",
  /** อัตรา OT เลือกในใบ (ไม่ใช่ % กลางของบริษัท) */
  pctChosen = false,
): Promise<{ error: string } | Prepared> {
  const orgId = session.orgId;
  if (!hasPermission(session, REQ_PERMS.fileOthers)) return { error: "ไม่มีสิทธิ์ลงรายการนี้ให้คนอื่น" };
  if (!name) return { error: personKind === "staff" ? "พิมพ์ชื่อพนักงาน" : "พิมพ์ชื่อคนงาน" };
  const title = input.title.trim().slice(0, 160);
  if (!title) return { error: "ใส่ว่าทำอะไร" };
  const detail = input.detail.trim().slice(0, 2000);
  const today = bangkokToday();
  const workDate = normalizeDate(input.workDate);
  if (!workDate) return { error: "วันที่ไม่ถูกต้อง" };
  if (workDate > today) return { error: "ลง OT ล่วงหน้าไม่ได้ — ลงหลังทำงานเสร็จแล้ว" };
  const start = input.otStart ?? "";
  const end = input.otEnd ?? "";
  if (!TIME_RE.test(start) || !TIME_RE.test(end)) return { error: "ใส่เวลาเริ่ม-ถึง" };
  const minutes = minutesBetween(start, end);
  if (minutes > 16 * 60) return { error: "OT ยาวเกิน 16 ชั่วโมง — ตรวจเวลาอีกครั้ง" };

  const attachments = cleanAttachments(orgId, input.attachments, ["evidence", "receipt"]);
  const used = await withRequestsTenant(orgId, (tx) => usedHashes(tx, orgId, attachments.map((a) => a.sha256)));
  const dup = attachments.find((a) => used.has(a.sha256));
  if (dup) return { error: `${dup.name}: ไฟล์นี้เคยใช้เบิกแล้วใน ${used.get(dup.sha256)}` };

  let workOrder: { id: string; code: string; propertyId: string } | null = null;
  if (input.workOrderId) {
    workOrder = await prisma.workOrder.findFirst({ where: { orgId, id: input.workOrderId }, select: { id: true, code: true, propertyId: true } });
    if (!workOrder) return { error: "ไม่พบใบงานที่เลือก" };
  }
  const propertyId = input.propertyId || workOrder?.propertyId || null;
  const property = propertyId ? await prisma.property.findFirst({ where: { orgId, id: propertyId }, select: { id: true, name: true } }) : null;
  // กรอกค่าแรงไว้ = คิดยอดประมาณให้เห็นก่อน (ผู้ใช้ 6/11/2569 "อยากให้ขึ้นว่า OT ใครเท่านี้ ๆ") · ผูกชื่อแล้วคิดใหม่จากค่าแรงจริงของคนนั้น
  const settings = await withRequestsTenant(orgId, (tx) => readSettings(tx, orgId));
  const filerAmount = filerOtAmount(input, personKind);
  if (filerAmount !== null && typeof filerAmount === "object") return filerAmount;
  const est = wage && filerAmount === null ? otCalc("daily", wage, companyPct, minutes, settings.otRoundBaht) : null;
  const route = await approverLevelFor(orgId, "ot", session.userId, null, filerAmount ?? est?.amount ?? 0, settings.approvalRoutes);

  return {
    workDate,
    fields: {
      title,
      detail,
      beneficiaryUserId: null,
      beneficiaryName: name,
      beneficiaryKind: personKind,
      employmentId: null,
      vendorId: null,
      propertyId: property?.id ?? null,
      propertyName: property?.name ?? null,
      workOrderId: workOrder?.id ?? null,
      workOrderCode: workOrder?.code ?? null,
      workDate: dateOnly(workDate),
      otStart: start,
      otEnd: end,
      otMinutes: minutes,
      // เลือกอัตราไว้ในใบ = เก็บแม้ยังไม่มีค่าแรง (HR คิดยอด/ผูกชื่อทีหลังต้องได้อัตรานี้)
      otPercent: filerAmount === null && (est || pctChosen) ? companyPct : null,
      otRateLabel: filerAmount !== null ? FILER_OT_LABEL : pctChosen ? `${est ? "ยอดประมาณ · " : ""}${workerRateLabel(companyPct, true)}` : est ? `ยอดประมาณ · % OT คนงานของบริษัท (${companyPct}%)` : null,
      otBase: est ? wage : null,
      otBaseKind: filerAmount !== null ? "manual" : est ? "daily" : null,
      amount: filerAmount ?? est?.amount ?? 0,
      vatPercent: 0,
      vatAmount: 0,
      whtPercent: 0,
      whtAmount: 0,
      whtBorne: false,
      netAmount: filerAmount ?? est?.amount ?? 0,
      lines: null,
      attachments,
      approverLevel: route.level,
      needCeo: route.needCeo,
      category: null,
      noReceipt: null,
    },
  };
}

/**
 * ผูกใบ OT "รอผูกชื่อ" กับคนงานที่เพิ่มเข้าระบบแล้ว — ตรวจใหม่ทุกข้อเหมือนตอนลง (ลงเวลาเข้างาน เวลาทับ ลง OT ซ้ำในหน้าคนงาน)
 * ผ่านแล้วคิดค่า OT จากค่าแรงของคนงาน แล้วเข้าคิวอนุมัติตามปกติ · ทำได้: คนที่ลงใบนี้ หรือ HR/CEO
 */
/**
 * ผูกใบเบิก (เบิกค่าใช้จ่าย/เบิกไปซื้อของ/เบิกล่วงหน้า) ที่พิมพ์ชื่อไว้ก่อน กับคนในระบบ (ผู้ใช้ 22/11/2569 ทาง ข)
 * ผูกได้ทุกสถานะ (รออนุมัติ / อนุมัติ / จ่ายแล้ว) — ยอดเดิมไม่เปลี่ยน
 * จ่ายไปแล้ว: เบิกล่วงหน้าคนงาน = ลงบัญชีค่าแรง (หักจากค่าแรงเอง) · พนักงาน = ตั้งยอดรอหักเงินเดือน
 *   เบิกไปซื้อของที่ตรวจแล้วขาดคืน: เหมือนกัน · ชนิดที่พิมพ์ไว้ผิด (คนงาน↔พนักงาน) แก้ตามคนจริง
 * เบิกล่วงหน้า: เกินเพดาน/จำนวนครั้งของรอบ = ผูกได้ แต่จดในประวัติให้เห็น (ใบอนุมัติ/จ่ายไปแล้ว)
 */
export async function linkPersonAction(input: { id: string; userId: string }): Promise<Result> {
  try {
    const session = await guard();
    const orgId = session.orgId;
    const viewer = await viewerOf(session);
    const r = await withRequestsTenant(orgId, (tx) => loadOne(tx, orgId, input.id));
    if (!r || !canSee(r, viewer)) return { error: "ไม่พบคำขอ" };
    if (!isUnlinkedPerson(r)) return { error: "ใบนี้ผูกชื่อแล้ว หรือไม่ได้รอผูกชื่อ" };
    if (r.createdBy !== session.userId && !(viewer.canApprove || viewer.canApproveCeo || viewer.canPay)) return { error: "ผูกชื่อได้เฉพาะคนที่ลงใบนี้ หรือ HR" };
    if (!input.userId || input.userId === r.createdBy) return { error: "เลือกคน (ผูกกับคนที่ลงใบเองไม่ได้)" };
    const settings = await withRequestsTenant(orgId, (tx) => readSettings(tx, orgId));
    const preview = await computePreview(session, { kind: r.kind, beneficiaryUserId: input.userId, workDate: r.workDate, amount: r.netAmount, exceptRequestId: r.id }, settings);
    if (!preview.beneficiaryKind || !preview.beneficiaryName) return { error: "ไม่พบคนนี้ในระบบ" };
    const kindNow = preview.beneficiaryKind;
    const capNote = r.kind === "advance" ? preview.blocks.find((b) => b.startsWith("เกินเพดาน") || b.includes("เบิกได้ไม่เกิน") || b.startsWith("บริษัทตั้งให้เบิกล่วงหน้าได้เฉพาะ")) : undefined;
    const byName = await nameOf(session.userId);
    const ceo = await ceoTitle(orgId);
    const saved = await withRequestsTenant(orgId, async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`req-pay:${r.id}`}))`;
      const fresh = await loadOne(tx, orgId, r.id);
      if (!fresh || !isUnlinkedPerson(fresh)) return false;
      // ยอดที่ต้องหักคืนจากคนนี้ (จ่ายไปแล้ว): เบิกล่วงหน้า = ที่จ่าย · เบิกไปซื้อของที่ตรวจแล้ว = ที่ขาดคืน
      // ลบส่วนที่ HR กด "หักคืนแล้ว" ไปก่อนผูกชื่อ — ไม่หักซ้ำในบัญชีค่าแรง/งวดเงินเดือน (2/12/2569)
      const owed = Math.max(0, round2(borrowOwedOf(fresh) - fresh.repaidTotal));
      let dwPaymentId: string | null = null;
      let deductAmount: number | undefined;
      const notDeducted = !fresh.deductedAt;
      if (owed > 0.005 && kindNow === "worker" && preview.employmentId && !fresh.dwPaymentId) {
        const dw = await tx.dailyWorkerPayment.create({
          data: { orgId, employmentId: preview.employmentId, payDate: dateOnly(bangkokToday()), amount: owed, kind: "advance", note: `${fresh.code} ${fresh.kind === "advance" ? "เบิกล่วงหน้า" : "เบิกไปก่อนแล้วไม่ได้คืน"} (ผูกชื่อทีหลัง): ${fresh.title}`.slice(0, 200), byUserId: session.userId, byName },
        });
        dwPaymentId = dw.id;
        await insertDwAudit(tx, orgId, { byUserId: session.userId, byName, action: "payment", employmentIds: [preview.employmentId], workDate: bangkokToday(), summary: `เบิกล่วงหน้า ${baht(owed, false)} บาท จากคำขอ ${fresh.code} (ผูกชื่อทีหลัง · ${ceoText(approvedByText(fresh), ceo)})` });
        if (notDeducted && fresh.deductAmount > 0) deductAmount = 0; // ตอนพิมพ์ชื่อเลือกเป็นพนักงาน แต่คนจริงเป็นคนงาน = หักจากค่าแรงแทน
      } else if (owed > 0.005 && kindNow === "staff" && notDeducted && fresh.deductAmount < owed - 0.005) {
        deductAmount = owed; // ตอนพิมพ์ชื่อเลือกเป็นคนงาน แต่คนจริงเป็นพนักงาน = รอหักเงินเดือน
      }
      await tx.moneyRequest.update({
        where: { id: fresh.id },
        data: {
          beneficiaryUserId: input.userId,
          beneficiaryName: preview.beneficiaryName!,
          beneficiaryKind: kindNow,
          employmentId: preview.employmentId,
          ...(dwPaymentId ? { dwPaymentId } : {}),
          ...(deductAmount !== undefined ? { deductAmount } : {}),
        },
      });
      const parts = [`ผูกชื่อ "${fresh.beneficiaryName}" กับ ${preview.beneficiaryName} (${kindNow === "worker" ? "คนงานรายวัน" : "พนักงาน"})`];
      if (dwPaymentId) parts.push(`ลงบัญชีค่าแรง หักคืน ${baht(owed)}`);
      else if (deductAmount) parts.push(`รอหักเงินเดือน ${baht(deductAmount)}`);
      if (capNote) parts.push(`หมายเหตุ: ${capNote}`);
      await insertEvent(tx, orgId, { requestId: fresh.id, byUserId: session.userId, byName, action: "edit", summary: parts.join(" · ") });
      return true;
    });
    if (!saved) return { error: "มีคนผูกชื่อใบนี้ไปก่อนแล้ว — รีเฟรช" };
    refresh(r.id);
    return { ok: true };
  } catch (error) {
    return fail(error);
  }
}

export async function linkOtWorkerAction(input: { id: string; userId: string }): Promise<Result> {
  try {
    const session = await guard();
    const orgId = session.orgId;
    const viewer = await viewerOf(session);
    const r = await withRequestsTenant(orgId, (tx) => loadOne(tx, orgId, input.id));
    if (!r || !canSee(r, viewer)) return { error: "ไม่พบคำขอ" };
    if (!(r.kind === "ot" && r.status === "pending" && !r.beneficiaryUserId)) return { error: "ใบนี้ผูกชื่อแล้ว หรือไม่ได้รอผูกชื่อ" };
    if (r.createdBy !== session.userId && !(viewer.canApprove || viewer.canApproveCeo)) return { error: "ผูกชื่อได้เฉพาะคนที่ลงใบนี้ หรือ HR" };
    if (!r.otStart || !r.otEnd) return { error: "ข้อมูลเวลา OT ไม่ครบ" };
    if (!input.userId || input.userId === r.createdBy) return { error: "เลือกคนงาน (ผูกกับคนที่ลงใบเองไม่ได้)" };
    const settings = await withRequestsTenant(orgId, (tx) => readSettings(tx, orgId));
    const preview = await computePreview(
      session,
      // อัตราที่เลือกไว้ในใบตอนพิมพ์ชื่อ (×2 ฯลฯ) — ผูกแล้วยังใช้อัตรานั้น
      { kind: "ot", beneficiaryUserId: input.userId, workDate: r.workDate, otStart: r.otStart, otEnd: r.otEnd, exceptRequestId: r.id, workerOtPercent: (r.otRateLabel ?? "").includes("เลือกในใบ") ? r.otPercent : null },
      settings,
    );
    if (preview.beneficiaryKind !== "worker") return { error: "เลือกได้เฉพาะคนงานรายวัน" };
    // ข้อ "ลงให้ตัวเองไม่ได้" ใน preview คิดจากคนที่กดผูก — ที่นี่ใช้คนลงใบ (เช็กข้างบนแล้ว) จึงข้ามข้อนั้น
    const blocks = preview.blocks.filter((b) => !b.startsWith("ลง OT ให้ตัวเองไม่ได้"));
    if (blocks.length > 0) return { error: blocks[0]! };
    const amount = preview.amount ?? 0;
    const { level, needCeo } = await approverLevelFor(orgId, "ot", r.createdBy, input.userId, amount, settings.approvalRoutes);
    const byName = await nameOf(session.userId);
    const saved = await withRequestsTenant(orgId, async (tx) => {
      await assertNoOtClash(tx, orgId, { beneficiaryUserId: input.userId, beneficiaryName: preview.beneficiaryName!, workDate: dateOnly(r.workDate), otStart: r.otStart, otEnd: r.otEnd }, r.id);
      const res = await tx.moneyRequest.updateMany({
        where: { orgId, id: r.id, status: "pending", beneficiaryUserId: null },
        data: {
          beneficiaryUserId: input.userId,
          beneficiaryName: preview.beneficiaryName!,
          beneficiaryKind: "worker",
          employmentId: preview.employmentId,
          otMinutes: preview.minutes,
          otPercent: preview.percent,
          otRateLabel: preview.rateLabel,
          otBase: preview.base,
          otDayHours: preview.dayHours ?? null,
          otBaseKind: preview.baseKind,
          amount,
          netAmount: amount,
          approverLevel: level,
          needCeo,
        },
      });
      if (res.count === 0) return false;
      await insertEvent(tx, orgId, { requestId: r.id, byUserId: session.userId, byName, action: "edit", summary: `ผูกชื่อ "${r.beneficiaryName}" กับคนงาน ${preview.beneficiaryName} · ค่า OT ${baht(amount)}${r.netAmount > 0 && Math.abs(r.netAmount - amount) > 0.005 ? ` (ยอดประมาณเดิม ${baht(r.netAmount)} → คิดใหม่จากค่าแรงจริง ${amount > r.netAmount ? "+" : "−"}${baht(Math.abs(round2(amount - r.netAmount)))})` : ""}` });
      return true;
    });
    if (!saved) return { error: "มีคนผูกชื่อใบนี้ไปก่อนแล้ว — รีเฟรช" };
    void notifyApprovers(orgId, { id: r.id, code: r.code, kind: "ot", title: r.title, netAmount: amount, beneficiaryName: preview.beneficiaryName! }, level, [r.createdBy, input.userId]);
    refresh(r.id);
    return { ok: true };
  } catch (error) {
    return fail(error);
  }
}

/**
 * HR ใส่เงินค่า OT ให้ใบ OT ของคนงานที่ยังไม่มีในระบบ (ผู้ใช้ 6/11/2569 "ตอนกรอกใส่แค่เวลา ให้ HR ไปใส่ค่าใช้จ่าย เลือกว่าจ่ายตามอะไร")
 * daily = ค่าแรงต่อวัน ÷ 8 × % OT คนงานของบริษัท × ชม. · manual = กรอกยอดเอง · แก้ได้จนกว่าจะอนุมัติ
 * ใส่แล้วใบอนุมัติได้ (ไม่ผูกชื่อ = จ่ายตรงจากใบ) · เฉพาะคนที่อนุมัติ OT ได้ (HR/CEO)
 */
export async function setUnlinkedOtAmountAction(input: { id: string; mode: "daily" | "manual"; value: number; note?: string; percent?: number | null; dayHours?: number | null }): Promise<Result> {
  const ceo = await ceoTitle();
  try {
    const session = await guard();
    const orgId = session.orgId;
    const viewer = await viewerOf(session);
    if (!(viewer.canApprove || viewer.canApproveCeo)) return { error: `ใส่ยอด OT ได้เฉพาะ HR / ${ceo}` };
    const r = await withRequestsTenant(orgId, (tx) => loadOne(tx, orgId, input.id));
    if (!r || !canSee(r, viewer)) return { error: "ไม่พบคำขอ" };
    // ชื่อที่ยังไม่มีในระบบ หรือพนักงานที่ยังไม่มีเงินเดือนในระบบ (ยื่นแบบไม่มียอด — ผู้ใช้ 8/11/2569)
    const unlinked = !r.beneficiaryUserId;
    if (!(r.kind === "ot" && r.status === "pending" && !r.firstDecidedAt && (unlinked || r.otBaseKind === "manual"))) return { error: "ใบนี้ไม่ได้รอใส่ยอด (ผูกชื่อแล้ว หรือตัดสินไปแล้ว)" };
    if (r.beneficiaryUserId === session.userId) return { error: "ใส่ยอด OT ของตัวเองไม่ได้ — ให้ HR คนอื่นใส่" };
    if (unlinked && r.createdBy === session.userId) return { error: "ใส่ยอดใบที่ตัวเองลงไม่ได้ — ให้ HR คนอื่นใส่" };
    if (!unlinked && !canSeePay(await payPrivacy(session), r)) return { error: `ยอด OT พนักงานประจำใส่ได้เฉพาะ ${ceo} / ผู้ดูแลเงินเดือน` };
    if (!unlinked && input.mode !== "manual") return { error: "ใส่ยอด OT" };
    const value = round2(Number(input.value));
    if (!Number.isFinite(value) || value <= 0 || value > 100_000) return { error: input.mode === "daily" ? "ใส่ค่าแรงต่อวัน" : "ใส่ยอด OT" };
    const minutes = r.otMinutes ?? 0;
    if (minutes <= 0) return { error: "ข้อมูลเวลา OT ไม่ครบ" };
    const note = String(input.note ?? "").trim().slice(0, 200);
    if (input.mode === "daily" && r.beneficiaryKind !== "worker") return { error: "คิดจากค่าแรงรายวันได้เฉพาะคนงาน — พนักงานกรอกยอดเอง" };
    // อัตรา: ที่ HR เลือกตอนนี้ → ที่เลือกไว้ในใบ → % กลางของบริษัท · กรอกยอดเองยังจำอัตราในใบไว้ (ผูกชื่อทีหลังคิดใหม่ด้วยอัตรานั้น)
    const picked = parseWorkerOtPercent(input.percent ?? NaN);
    if (input.mode === "daily" && input.percent != null && picked === null) return { error: "อัตรา OT ใส่ได้ตั้งแต่ ×1 ถึง ×5" };
    const inForm = unlinked && (r.otRateLabel ?? "").includes("เลือกในใบ") ? r.otPercent : null;
    const companyPct = input.mode === "daily" ? await workerCompanyOtPercent(orgId) : 0;
    const hours = input.dayHours == null ? (r.otDayHours ?? 8) : parseDayHours(input.dayHours);
    if (hours === null) return { error: "ชั่วโมงต่อวันต้องอยู่ระหว่าง 1–24" };
    const pct = input.mode === "daily" ? (picked ?? inForm ?? companyPct) : null;
    const chosenNow = pct !== null && (inForm !== null || Math.abs(pct - companyPct) > 0.001);
    const settings = await withRequestsTenant(orgId, (tx) => readSettings(tx, orgId));
    const amount = input.mode === "daily" ? otCalc("daily", value, pct!, minutes, settings.otRoundBaht, true, hours).amount : value;
    const route = await approverLevelFor(orgId, "ot", r.createdBy, r.beneficiaryUserId, amount, settings.approvalRoutes);
    const byName = await nameOf(session.userId);
    const saved = await withRequestsTenant(orgId, async (tx) => {
      const res = await tx.moneyRequest.updateMany({
        where: { orgId, id: r.id, status: "pending", beneficiaryUserId: r.beneficiaryUserId, firstDecidedAt: null },
        data: {
          amount,
          netAmount: amount,
          // พนักงานในระบบ: คงอัตรา OT ที่ยื่นไว้ (รอบเงินเดือนโชว์ × %) · HR กรอกแค่ยอด
          ...(unlinked
            ? {
                otBase: input.mode === "daily" ? value : null,
                otDayHours: input.mode === "daily" ? hours : null,
                otBaseKind: input.mode === "daily" ? "daily" : "manual",
                otPercent: pct ?? inForm,
                otRateLabel: input.mode === "daily"
                  ? `HR ใส่ค่าแรง · ${chosenNow ? workerRateLabel(pct!, true) : `% OT คนงานของบริษัท (${pct}%)`}`
                  : `HR กรอกยอดเอง${note ? ` · ${note}` : ""}${inForm !== null ? ` · ${workerRateLabel(inForm, true)}` : ""}`,
              }
            : { otRateLabel: `${(r.otRateLabel ?? "").split(" · HR กรอกยอดเอง")[0]} · HR กรอกยอดเอง${note ? ` · ${note}` : ""}`.replace(/^ · /, "") }),
          approverLevel: route.level,
          needCeo: route.needCeo,
        },
      });
      if (res.count === 0) return false;
      const what = input.mode === "daily" ? `ค่าแรง ${baht(value)}/วัน ÷ ${hours} ชม. × ${multText(pct!).slice(1)} เท่า × ${hoursText(minutes)}` : `กรอกยอดเอง${note ? ` (${note})` : ""}`;
      await insertEvent(tx, orgId, { requestId: r.id, byUserId: session.userId, byName, action: "edit", summary: `${r.netAmount > 0 ? "แก้" : "ใส่"}ยอด OT: ${what} → ${baht(amount)}${r.netAmount > 0 ? ` (เดิม ${baht(r.netAmount)})` : ""}` });
      return true;
    });
    if (!saved) return { error: "ใบนี้เพิ่งเปลี่ยน — รีเฟรช" };
    if (route.level === "ceo" || route.needCeo) {
      void notifyApprovers(orgId, { id: r.id, code: r.code, kind: "ot", title: r.title, netAmount: amount, beneficiaryName: r.beneficiaryName }, route.level, [session.userId, r.createdBy, r.beneficiaryUserId ?? ""]);
    }
    refresh(r.id);
    return { ok: true };
  } catch (error) {
    return fail(error);
  }
}

/**
 * HR เลือกวิธีคิดค่า OT ของคนงานที่มีในระบบ (ผู้ใช้ 6/11/2569): "system" = คิดจากค่าแรงในระบบ (ปกติ) · "manual" = กรอกยอดเอง (เหมาจ่าย)
 * อนุมัติแล้วยอดที่กรอกไปอยู่ในบัญชีค่าแรงแทนสูตรชั่วโมง (OtEntry.amount) · พนักงานประจำไม่มีตัวเลือกนี้ · แก้ได้จนกว่าจะอนุมัติ
 */
export async function setWorkerOtAmountAction(input: { id: string; mode: "system" | "manual"; value?: number; note?: string; percent?: number | null; dayHours?: number | null }): Promise<Result> {
  const ceo = await ceoTitle();
  try {
    const session = await guard();
    const orgId = session.orgId;
    const viewer = await viewerOf(session);
    if (!(viewer.canApprove || viewer.canApproveCeo)) return { error: `เปลี่ยนยอด OT ได้เฉพาะ HR / ${ceo}` };
    const r = await withRequestsTenant(orgId, (tx) => loadOne(tx, orgId, input.id));
    if (!r || !canSee(r, viewer)) return { error: "ไม่พบคำขอ" };
    if (!(r.kind === "ot" && r.status === "pending" && !r.firstDecidedAt && r.beneficiaryKind === "worker" && r.beneficiaryUserId && r.employmentId)) return { error: "ใบนี้เปลี่ยนยอดไม่ได้ (ไม่ใช่ OT คนงานที่รออนุมัติ)" };
    if (r.createdBy === session.userId || r.beneficiaryUserId === session.userId) return { error: "เปลี่ยนยอดใบที่ตัวเองลง/ของตัวเองไม่ได้" };
    const minutes = r.otMinutes ?? 0;
    if (minutes <= 0) return { error: "ข้อมูลเวลา OT ไม่ครบ" };
    const note = String(input.note ?? "").trim().slice(0, 200);
    const settings = await withRequestsTenant(orgId, (tx) => readSettings(tx, orgId));
    let data: { amount: number; netAmount: number; otBase: number | null; otDayHours: number | null; otBaseKind: string; otPercent: number | null; otRateLabel: string };
    if (input.mode === "manual") {
      const v = round2(Number(input.value));
      if (!Number.isFinite(v) || v <= 0 || v > 100_000) return { error: "ใส่ยอด OT" };
      data = { amount: v, netAmount: v, otBase: null, otDayHours: null, otBaseKind: "manual", otPercent: null, otRateLabel: `HR กรอกยอดเอง${note ? ` · ${note}` : ""}` };
    } else {
      // HR ปรับอัตรา (×1.5 / ×2 / ...) ได้ตอนตรวจ (2/12/2569) — ไม่ส่ง = อัตราที่ตั้งไว้ของคนงาน
      const rate = await workerRateOn(orgId, r.employmentId, r.workDate);
      const chosen = input.percent === undefined || input.percent === null ? null : parseWorkerOtPercent(input.percent);
      if (input.percent !== undefined && input.percent !== null && chosen === null) return { error: "อัตรา OT ต้องอยู่ระหว่าง ×1 ถึง ×5" };
      const pct = chosen ?? rate.otPercent;
      const hours = input.dayHours == null ? rate.dayHours : parseDayHours(input.dayHours);
      if (hours === null) return { error: "ชั่วโมงต่อวันต้องอยู่ระหว่าง 1–24" };
      const c = rate.wage ? otCalc("daily", rate.wage, pct, minutes, settings.otRoundBaht, true, hours) : null;
      data = { amount: c?.amount ?? 0, netAmount: c?.amount ?? 0, otBase: rate.wage, otDayHours: rate.wage ? hours : null, otBaseKind: "daily", otPercent: pct, otRateLabel: workerRateLabel(pct, chosen !== null && chosen !== rate.otPercent) };
    }
    const route = await approverLevelFor(orgId, "ot", r.createdBy, r.beneficiaryUserId, data.netAmount, settings.approvalRoutes);
    const byName = await nameOf(session.userId);
    const saved = await withRequestsTenant(orgId, async (tx) => {
      const res = await tx.moneyRequest.updateMany({
        where: { orgId, id: r.id, status: "pending", firstDecidedAt: null },
        data: { ...data, approverLevel: route.level, needCeo: route.needCeo },
      });
      if (res.count === 0) return false;
      const what = input.mode === "manual" ? `กรอกยอดเอง${note ? ` (${note})` : ""}` : `คิดจากค่าแรงในระบบ ÷ ${data.otDayHours ?? 8} ชม. ${multText(data.otPercent ?? 150)}`;
      await insertEvent(tx, orgId, { requestId: r.id, byUserId: session.userId, byName, action: "edit", summary: `เปลี่ยนค่า OT เป็น${what}: ${baht(r.netAmount)} → ${baht(data.netAmount)}` });
      return true;
    });
    if (!saved) return { error: "ใบนี้เพิ่งเปลี่ยน — รีเฟรช" };
    if (route.level === "ceo" || route.needCeo) {
      void notifyApprovers(orgId, { id: r.id, code: r.code, kind: "ot", title: r.title, netAmount: data.netAmount, beneficiaryName: r.beneficiaryName }, route.level, [session.userId, r.createdBy, r.beneficiaryUserId]);
    }
    refresh(r.id);
    return { ok: true };
  } catch (error) {
    return fail(error);
  }
}

/**
 * แก้ไขใบที่ยังรออนุมัติ — เฉพาะคนยื่น และยังไม่มีใครตัดสิน (รวมถึงขั้นแรกของ HR ในใบสองขั้น)
 * ตรวจใหม่ทุกข้อเหมือนตอนยื่น (ไม่นับใบตัวเองเป็นของซ้ำ) · เส้นทางอนุมัติคิดใหม่จากยอดใหม่
 * ใบที่อนุมัติแล้วแก้ไม่ได้ (ผู้ใช้ตกลง 21/10/2569) — จ่ายน้อยกว่าทำตอนบันทึกจ่าย มากกว่าต้องยื่นใหม่
 */
export async function updateRequestAction(id: string, input: CreateInput): Promise<Result<{ id: string }>> {
  const ceo = await ceoTitle();
  try {
    const session = await guard();
    const orgId = session.orgId;
    const old = await withRequestsTenant(orgId, (tx) => loadOne(tx, orgId, id));
    if (!old) return { error: "ไม่พบคำขอ" };
    if (old.createdBy !== session.userId) return { error: "แก้ได้เฉพาะคนที่ยื่นใบนี้" };
    if (old.status !== "pending" || old.firstDecidedAt) return { error: "ใบนี้มีคนตัดสินแล้ว แก้ไม่ได้ — ยกเลิกแล้วยื่นใหม่" };
    if (input.kind !== old.kind) return { error: "เปลี่ยนประเภทของใบไม่ได้ — ยกเลิกแล้วยื่นใหม่" };
    const prep = await prepareRequest(session, input, id, old.kind === "advance" ? old.workDate : undefined);
    if ("error" in prep) return prep;
    const f = prep.fields;
    // OT ที่ HR ใส่ยอดไว้แล้ว (ไม่มีเงินเดือนในระบบ) — คนยื่นแก้ข้อความ/ไฟล์ ยอดเดิมคงไว้ · เปลี่ยนคน/วัน/เวลา = HR ใส่ใหม่
    if (
      old.kind === "ot" && input.otAmount == null && f.otBaseKind === "manual" && old.otBaseKind === "manual" && old.netAmount > 0 &&
      old.beneficiaryUserId === f.beneficiaryUserId && old.workDate === prep.workDate && old.otStart === f.otStart && old.otEnd === f.otEnd
    ) {
      const settings = await withRequestsTenant(orgId, (tx) => readSettings(tx, orgId));
      const route = await approverLevelFor(orgId, "ot", old.createdBy, f.beneficiaryUserId, old.netAmount, settings.approvalRoutes);
      Object.assign(f, { amount: old.amount, netAmount: old.netAmount, otRateLabel: old.otRateLabel, approverLevel: route.level, needCeo: route.needCeo });
    }

    // สรุปว่าแก้อะไร ให้ผู้อนุมัติเห็นในประวัติ
    const changes: string[] = [];
    if (Math.abs(old.netAmount - f.netAmount) > 0.005) changes.push(`ยอด ${baht(old.netAmount)} → ${baht(f.netAmount)}`);
    if (old.title !== f.title) changes.push(`รายการ "${old.title}" → "${f.title}"`);
    if (old.beneficiaryName !== f.beneficiaryName) changes.push(`ของ ${old.beneficiaryName} → ${f.beneficiaryName}`);
    if (old.kind === "ot" && old.beneficiaryKind === "worker" && f.beneficiaryKind === "worker" && f.otPercent && old.otPercent && Math.abs(old.otPercent - f.otPercent) > 0.001) changes.push(`อัตรา OT ${multText(old.otPercent)} → ${multText(f.otPercent)}`);
    if (old.workDate !== prep.workDate) changes.push(`วันที่ ${thai(old.workDate)} → ${thai(prep.workDate)}`);
    if (old.otStart !== f.otStart || old.otEnd !== f.otEnd) changes.push(`เวลา ${old.otStart ?? "—"}–${old.otEnd ?? "—"} → ${f.otStart ?? "—"}–${f.otEnd ?? "—"}`);
    const oldFiles = new Set(old.attachments.map((a) => a.sha256));
    const newFiles = new Set(f.attachments.map((a) => a.sha256));
    const added = [...newFiles].filter((x) => !oldFiles.has(x)).length;
    const removed = [...oldFiles].filter((x) => !newFiles.has(x)).length;
    if (added) changes.push(`แนบไฟล์เพิ่ม ${added}`);
    if (removed) changes.push(`เอาไฟล์ออก ${removed}`);
    if (old.detail !== f.detail) changes.push("แก้รายละเอียด");
    if (old.whtBorne !== f.whtBorne) changes.push(f.whtBorne ? `จ่ายร้านไปแล้ว บริษัทออกภาษีให้ ${baht(f.whtAmount)}` : "ไม่ใช่ใบที่บริษัทออกภาษีให้แล้ว");
    if ((old.propertyId ?? null) !== f.propertyId || (old.workOrderId ?? null) !== f.workOrderId) changes.push("แก้บ้าน/ใบงาน");
    if (old.approverLevel !== f.approverLevel || old.needCeo !== f.needCeo) {
      changes.push(f.needCeo ? `ยอดเกินเกณฑ์ ต้องผ่าน ${ceo} ด้วย` : f.approverLevel === "ceo" ? `ผู้อนุมัติเปลี่ยนเป็น ${ceo}` : "ผู้อนุมัติเปลี่ยนเป็น HR");
    }
    if (changes.length === 0) return { ok: true, id };

    const byName = await nameOf(session.userId);
    const saved = await withRequestsTenant(orgId, async (tx) => {
      if (old.kind === "ot") await assertNoOtClash(tx, orgId, f, id);
      const { lines, attachments, noReceipt, ...rest } = f;
      // แก้ได้เฉพาะตอนยังไม่มีใครตัดสิน — กันกดแก้พร้อมกับที่ HR กำลังอนุมัติ
      const res = await tx.moneyRequest.updateMany({
        where: { orgId, id, status: "pending", firstDecidedAt: null },
        data: { ...rest, lines: lines ?? [], attachments: attachments as unknown as object, noReceipt: noReceipt ? (noReceipt as unknown as object) : Prisma.DbNull },
      });
      if (res.count === 0) return false;
      await insertEvent(tx, orgId, { requestId: id, byUserId: session.userId, byName, action: "edit", summary: `แก้ไข: ${changes.join(" · ")}` });
      return true;
    });
    if (!saved) return { error: "มีคนตัดสินใบนี้ไปก่อนแล้ว — แก้ไม่ได้" };

    // แจ้งเตือนเดิม (ยอดเก่า) หายไป แจ้งใหม่ด้วยยอดใหม่ — ผู้อนุมัติอาจเปลี่ยนตามยอด
    await clearActionNotifications(orgId, id, ["req_pending"]);
    void notifyApprovers(orgId, { id, code: old.code, kind: old.kind, title: f.title, netAmount: f.netAmount, beneficiaryName: f.beneficiaryName }, f.approverLevel, [session.userId, f.beneficiaryUserId ?? ""], "แก้ไขแล้ว รออนุมัติ");
    refresh(id);
    return { ok: true, id };
  } catch (error) {
    return fail(error);
  }
}

const thai = (d: string) => {
  const [y, m, day] = d.split("-").map(Number) as [number, number, number];
  return `${day}/${m}/${y + 543}`;
};

/* ═════════════════════════ อนุมัติ / ไม่อนุมัติ / ยกเลิก ═════════════════════════ */

export async function decideRequestAction(input: { id: string; outcome: "approve" | "reject"; note: string; version?: string }): Promise<Result> {
  const ceo = await ceoTitle();
  try {
    const session = await guard();
    const orgId = session.orgId;
    const viewer = await viewerOf(session);
    const note = input.note.trim().slice(0, 500);
    if (input.outcome === "reject" && !note) return { error: "ไม่อนุมัติต้องใส่เหตุผล" };
    const byName = await nameOf(session.userId);
    const r = await withRequestsTenant(orgId, (tx) => loadOne(tx, orgId, input.id));
    if (!r) return { error: "ไม่พบคำขอ" };
    if (!canDecide(r, viewer)) return { error: r.status !== "pending" ? "ใบนี้ตัดสินไปแล้ว" : `คุณอนุมัติใบนี้ไม่ได้ (ใบของตัวเอง หรือต้องเป็น ${ceo})` };
    // คนยื่นเพิ่งแก้ใบระหว่างที่เปิดดูอยู่ — ไม่ให้อนุมัติยอดเก่าที่เห็นบนจอ
    if (input.version && input.version !== r.updatedAt) return { error: "ใบนี้เพิ่งถูกแก้ไข — โหลดหน้าใหม่เพื่อดูยอดล่าสุดก่อนตัดสิน" };

    // ใบยอดเกินเกณฑ์: HR อนุมัติขั้นแรก → ส่งต่อ CEO (ยังไม่มีผล) · CEO กดเองตั้งแต่ขั้นแรก = จบทีเดียว
    if (input.outcome === "approve" && r.approverLevel === "hr" && r.needCeo && !viewer.canApproveCeo) {
      const moved = await withRequestsTenant(orgId, async (tx) => {
  const ceo = await ceoTitle();
        const res = await tx.moneyRequest.updateMany({
          where: { orgId, id: r.id, status: "pending", approverLevel: "hr" },
          data: { approverLevel: "ceo", firstDecidedBy: session.userId, firstDecidedByName: byName, firstDecidedAt: new Date(), firstDecisionNote: note || null },
        });
        if (res.count === 0) return false;
        await insertEvent(tx, orgId, { requestId: r.id, byUserId: session.userId, byName, action: "approve", summary: `HR อนุมัติขั้นแรก → ส่งต่อ ${ceo} (ยอดเกินเกณฑ์)${note ? ` · ${note}` : ""}` });
        return true;
      });
      if (!moved) return { error: "มีคนตัดสินใบนี้ไปก่อนแล้ว — รีเฟรช" };
      await clearActionNotifications(orgId, r.id, ["req_pending"]);
      void notifyApprovers(orgId, brief(r), "ceo", [r.createdBy, r.beneficiaryUserId ?? "", session.userId]);
      void notifyResult(orgId, brief(r), [r.createdBy, staffOnly(r)], `HR ผ่านแล้ว รอ ${ceo}`);
      refresh(r.id);
      return { ok: true };
    }

    // OT ของคนงาน: อนุมัติ = ลงชั่วโมง OT ในโมดูลคนงาน (ยอดเงินคิดที่บัญชีค่าแรงตามกติกาเดิม)
    let dwOtEntryId: string | null = null;
    // OT คนงานที่ยังไม่ผูกชื่อ (ไม่มีบัญชีค่าแรง) อนุมัติแล้วเป็น "รอจ่าย" ให้ HR จ่ายเงินสด/โอนเอง — ไม่เข้าบัญชีค่าแรง
    const workerOt = input.outcome === "approve" && r.kind === "ot" && r.beneficiaryKind === "worker" && !!r.beneficiaryUserId;
    if (workerOt) {
      if (!r.employmentId || !r.otStart || !r.otEnd || !r.otMinutes) return { error: "ข้อมูล OT ของคนงานไม่ครบ" };
      const existing = await workerOtOn(orgId, r.employmentId, r.workDate);
      if (existing) return { error: `มี OT วันนี้ในหน้าคนงานแล้ว (${existing.start}–${existing.end} โดย ${existing.byName}) — ไม่อนุมัติใบนี้เพื่อกันจ่ายซ้ำ` };
      // ตรวจซ้ำตอนอนุมัติ (ใบที่ยื่นไว้ก่อนมีกติกานี้ / ลงเวลาถูกยกเลิกทีหลัง) — อนุมัติไปแล้วบัญชีค่าแรงจะได้ 0 แต่ใบขึ้นว่าจ่ายแล้ว
      if (!(await workerCameOn(orgId, r.employmentId, r.workDate))) {
        return { error: `${r.beneficiaryName} ไม่ได้ลงเวลาเข้างานวันที่ ${thaiDate(r.workDate)} — ให้ผู้ดูแลกด "แก้เวลา" ใส่เวลาเข้า-ออกของวันนั้นที่หน้าคนงานรายวันก่อน แล้วค่อยอนุมัติ (หรือไม่อนุมัติพร้อมเหตุผล)` };
      }
      // อัตราที่เลือกในใบต่างจากที่ตั้งไว้ของคนงาน (×2 วันหยุด ฯลฯ) → บัญชีค่าแรงใช้ยอดในใบ ไม่คิดสูตรใหม่ด้วยอัตราปกติ (2/12/2569)
      const own = r.otBaseKind === "daily" && r.otPercent !== null && r.netAmount > 0 ? await workerRateOn(orgId, r.employmentId, r.workDate) : null;
      const customPct = own !== null && Math.abs((r.otPercent ?? 0) - own.otPercent) > 0.001;
      // ชั่วโมงต่อวันในใบต่างจากที่ตั้งไว้ (HR แก้ในใบ) — ใช้ยอดในใบเหมือนกัน
      const customHours = own !== null && Math.abs((r.otDayHours ?? 8) - own.dayHours) > 0.001;
      const customRate = customPct || customHours;
      dwOtEntryId = randomUUID();
      const entry: OtEntry = {
        id: dwOtEntryId,
        employmentId: r.employmentId,
        date: r.workDate,
        start: r.otStart,
        end: r.otEnd,
        minutes: r.otMinutes,
        note: `${r.code} ${r.title}`.slice(0, 200),
        byUserId: session.userId,
        byName,
        at: new Date().toISOString(),
        // HR กรอกยอดเองในใบ → บัญชีค่าแรงใช้ยอดนี้แทนสูตรชั่วโมง
        ...(r.otBaseKind === "manual" ? { amount: r.netAmount, amountByName: byName } : {}),
        // ยังไม่ตั้งค่าแรง (ยอด 0) แต่เลือกอัตราไว้ในใบ → จำอัตราไว้ ตั้งค่าแรงเมื่อไรบัญชีคิดด้วยอัตรานี้
        ...(r.otBaseKind === "daily" && r.netAmount <= 0 && r.otPercent && (r.otRateLabel ?? "").includes("เลือกในใบ") ? { percent: r.otPercent } : {}),
        ...(customRate ? { amount: r.netAmount, amountByName: byName, amountNote: [customPct ? `อัตรา ${multText(r.otPercent!)} ที่เลือกในใบ OT` : "", customHours ? `หาร ${r.otDayHours ?? 8} ชม./วัน ตามใบ OT` : ""].filter(Boolean).join(" · ") } : {}),
      };
      let clash = false;
      await updateStoreList<OtEntry>(orgId, OT_KEY, session.userId, (list) => {
        if (list.some((o) => o.employmentId === entry.employmentId && o.date === entry.date)) {
          clash = true;
          return list;
        }
        return [...list, entry];
      });
      if (clash) return { error: "มีคนเพิ่งลง OT วันนี้ให้คนงานคนนี้ในหน้าคนงาน — รีเฟรชแล้วตรวจอีกครั้ง" };
    }

    // ชั่วโมง OT ลงบัญชีคนงานไปก่อนแล้ว — ใบเปลี่ยนสถานะไม่สำเร็จ (มีคนกดไม่อนุมัติ/ยกเลิกพร้อมกัน หรือ error) ต้องถอนออก
    // ไม่งั้นคนงานได้ค่า OT ของใบที่ไม่ได้อนุมัติ
    const undoWorkerOt = async () => {
      if (!dwOtEntryId) return;
      await updateStoreList<OtEntry>(orgId, OT_KEY, session.userId, (list) => list.filter((o) => o.id !== dwOtEntryId)).catch((error: unknown) =>
        console.error("[requests] undo worker OT failed", dwOtEntryId, error),
      );
    };
    let changed: boolean;
    try {
      changed = await withRequestsTenant(orgId, async (tx) => {
        const res = await tx.moneyRequest.updateMany({
          where: { orgId, id: r.id, status: "pending" },
          data: {
            status: input.outcome === "reject" ? "rejected" : workerOt ? "paid" : "approved",
            decidedBy: session.userId,
            decidedByName: byName,
            decidedAt: new Date(),
            decisionNote: note || null,
            ...(dwOtEntryId ? { dwOtEntryId } : {}),
          },
        });
        if (res.count === 0) return false;
        if (workerOt && r.netAmount > 0) {
          await tx.moneyRequestPayment.create({
            data: { orgId, requestId: r.id, amount: r.netAmount, method: "worker_ledger", paidOn: dateOnly(r.workDate), note: "เข้าบัญชีค่าแรงคนงาน", byUserId: session.userId, byName },
          });
        }
        await insertEvent(tx, orgId, {
          requestId: r.id,
          byUserId: session.userId,
          byName,
          action: input.outcome === "reject" ? "reject" : "approve",
          summary: input.outcome === "reject" ? `ไม่อนุมัติ · ${note}` : `อนุมัติ${workerOt ? " · ลง OT ในบัญชีคนงานแล้ว" : ""}${note ? ` · ${note}` : ""}`,
        });
        return true;
      });
    } catch (error) {
      await undoWorkerOt();
      throw error;
    }
    if (!changed) {
      await undoWorkerOt();
      return { error: "มีคนตัดสินใบนี้ไปก่อนแล้ว — รีเฟรช" };
    }
    if (workerOt && r.employmentId) {
      await logDw(orgId, {
        byUserId: session.userId,
        byName,
        action: "ot",
        employmentIds: [r.employmentId],
        workDate: r.workDate,
        summary: `OT จากคำขอ ${r.code} ${r.otStart}–${r.otEnd} (${hoursText(r.otMinutes ?? 0)}) · อนุมัติโดย ${byName}`,
      });
    }

    await clearActionNotifications(orgId, r.id, ["req_pending"]);
    const b = brief(r);
    const people = [r.createdBy, staffOnly(r)];
    if (input.outcome === "reject") void notifyResult(orgId, b, people, "ไม่อนุมัติ", note);
    else {
      void notifyResult(orgId, b, people, workerOt ? "อนุมัติ OT แล้ว (เข้าบัญชีค่าแรงคนงาน)" : "อนุมัติแล้ว");
      if (!workerOt) void notifyPayers(orgId, b, [r.beneficiaryUserId ?? "", session.userId]);
    }
    refresh(r.id);
    return { ok: true };
  } catch (error) {
    return fail(error);
  }
}

export async function cancelRequestAction(input: { id: string; reason: string }): Promise<Result> {
  const ceo = await ceoTitle();
  try {
    const session = await guard();
    const orgId = session.orgId;
    const viewer = await viewerOf(session);
    const reason = input.reason.trim().slice(0, 300);
    if (!reason) return { error: "ใส่เหตุผลที่ยกเลิก" };
    const byName = await nameOf(session.userId);
    const r = await withRequestsTenant(orgId, (tx) => loadOne(tx, orgId, input.id));
    if (!r || !canSee(r, viewer)) return { error: "ไม่พบคำขอ" };
    const manager = viewer.canApprove || viewer.canApproveCeo || viewer.canPay;
    if (r.status === "rejected" || r.status === "cancelled") return { error: "ใบนี้จบไปแล้ว" };
    if (r.status === "pending" && r.createdBy !== session.userId && !manager) return { error: "ยกเลิกได้เฉพาะคนยื่น หรือ HR" };
    if (r.status !== "pending" && !manager) return { error: `ใบที่อนุมัติแล้ว ยกเลิกได้เฉพาะ HR/${ceo}` };
    const workerLedger = r.kind === "ot" && r.beneficiaryKind === "worker" && !!r.beneficiaryUserId && r.status === "paid";
    const realPaid = r.payments.some((p) => !p.voided && p.method !== "worker_ledger");
    if (realPaid) return { error: "ใบนี้จ่ายเงินไปแล้ว — ยกเลิกการจ่ายก่อน แล้วค่อยยกเลิกใบ" };

    // เปลี่ยนสถานะก่อน (เฉพาะถ้ายังเป็นสถานะที่เห็นบนจอ) แล้วค่อยถอน OT ออกจากบัญชีคนงาน — กันยกเลิกชนกับอนุมัติ/จ่ายเงินพร้อมกัน
    const cancelled = await withRequestsTenant(orgId, async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`req-pay:${r.id}`}))`;
      const fresh = await loadOne(tx, orgId, r.id);
      if (!fresh || fresh.status !== r.status || Math.abs(fresh.paidTotal - r.paidTotal) > 0.005) return false;
      const res = await tx.moneyRequest.updateMany({ where: { orgId, id: r.id, status: r.status }, data: { status: "cancelled", cancelledByName: byName, cancelledAt: new Date(), cancelReason: reason } });
      if (res.count === 0) return false;
      for (const p of r.payments.filter((x) => !x.voided && x.method === "worker_ledger")) {
        await tx.moneyRequestPayment.update({ where: { id: p.id }, data: { voidedAt: new Date(), voidedByName: byName, voidReason: `ยกเลิกใบ: ${reason}` } });
      }
      await insertEvent(tx, orgId, { requestId: r.id, byUserId: session.userId, byName, action: "cancel", summary: `ยกเลิก · ${reason}` });
      return true;
    });
    if (!cancelled) return { error: "ใบนี้เพิ่งเปลี่ยน — รีเฟรชแล้วตรวจอีกครั้ง" };
    if (workerLedger && r.dwOtEntryId && r.employmentId) {
      await updateStoreList<OtEntry>(orgId, OT_KEY, session.userId, (list) => list.filter((o) => o.id !== r.dwOtEntryId));
      await logDw(orgId, { byUserId: session.userId, byName, action: "ot_delete", employmentIds: [r.employmentId], workDate: r.workDate, summary: `ยกเลิก OT จากคำขอ ${r.code} · ${reason}` });
    }
    await clearActionNotifications(orgId, r.id, ["req_pending", "req_to_pay", "req_clear"]);
    if (r.createdBy !== session.userId) void notifyResult(orgId, brief(r), [r.createdBy, staffOnly(r)], "ยกเลิกแล้ว", reason);
    refresh(r.id);
    return { ok: true };
  } catch (error) {
    return fail(error);
  }
}

/* ═════════════════════════ จ่ายเงิน ═════════════════════════ */

export interface PayInput {
  id: string;
  amount: number;
  method: PaymentMethod;
  paidOn: string;
  pettyHolderId?: string | null;
  payrollPeriod?: string | null;
  note: string;
  slips: Attachment[];
  /** จ่ายน้อยกว่ายอดแล้วปิดใบเลย (ไม่จ่ายส่วนที่เหลือ) */
  closeShort?: boolean;
  /** HR ยืนยันแล้วว่าสลิปที่คล้ายใบก่อนเป็นคนละรายการ */
  confirmSimilar?: boolean;
  /** โอนจากบัญชีบริษัทบัญชีไหน (id ใน settings.companyAccounts) */
  companyAccountId?: string | null;
}

export async function recordPaymentAction(input: PayInput): Promise<Result> {
  try {
    const session = await guard();
    const orgId = session.orgId;
    const viewer = await viewerOf(session);
    const byName = await nameOf(session.userId);
    const r = await withRequestsTenant(orgId, (tx) => loadOne(tx, orgId, input.id));
    if (!r) return { error: "ไม่พบคำขอ" };
    if (r.status !== "approved") return { error: r.status === "pending" ? "ใบนี้ยังไม่อนุมัติ" : "ใบนี้จ่ายครบ/จบไปแล้ว" };
    if (r.kind === "ot" && r.beneficiaryKind === "worker" && r.beneficiaryUserId) return { error: "OT ของคนงานจ่ายผ่านบัญชีค่าแรง" };
    if (r.beneficiaryUserId === session.userId) return { error: "บันทึกจ่ายเงินให้ตัวเองไม่ได้ — ให้ HR อีกคนหรือคนถือเงินสดย่อยเป็นคนจ่าย" };
    const method = input.method;
    if (!METHOD_LABEL[method] || method === "worker_ledger") return { error: "วิธีจ่ายไม่ถูกต้อง" };
    const pettyHolderId = method === "petty_cash" ? input.pettyHolderId || session.userId : null;
    const allowed = viewer.canPay || (method === "petty_cash" && viewer.isPettyHolder && pettyHolderId === session.userId);
    if (!allowed) return { error: "ไม่มีสิทธิ์บันทึกจ่ายเงิน (คนถือเงินสดย่อยจ่ายได้จากเงินสดย่อยของตัวเอง)" };
    if (pettyHolderId && !(await isPettyHolder(orgId, pettyHolderId))) return { error: "คนนี้ไม่ได้ถือเงินสดย่อยแล้ว" };
    if (method === "payroll" && r.beneficiaryKind !== "staff") return { error: "รวมกับเงินเดือนได้เฉพาะพนักงานประจำ" };
    if (method === "payroll" && !r.beneficiaryUserId) return { error: "ยังไม่ได้ผูกชื่อกับคนในระบบ — จ่ายเป็นเงินสด/โอน หรือผูกชื่อก่อน" };
    if (method === "payroll" && r.kind === "advance") return { error: "เบิกล่วงหน้าต้องจ่ายเป็นเงินจริง (หักคืนทีหลังในเงินเดือน)" };
    if (method === "payroll" && (await usesSalaryModule(orgId))) return { error: PAYROLL_METHOD_BLOCKED };
    const paidOn = normalizeDate(input.paidOn);
    if (!paidOn || paidOn > bangkokToday()) return { error: "วันที่จ่ายไม่ถูกต้อง" };
    const amount = round2(Number(input.amount));
    const outstanding = round2(r.netAmount - r.paidTotal);
    if (!Number.isFinite(amount) || amount <= 0) return { error: "กรอกจำนวนเงินที่จ่าย" };
    if (amount > outstanding + 0.005) return { error: `จ่ายเกินยอดค้าง (${baht(outstanding)})` };
    const note = input.note.trim().slice(0, 300);
    const short = amount < outstanding - 0.005;
    if (short && !note) return { error: "จ่ายน้อยกว่ายอดที่อนุมัติ — ใส่เหตุผล" };
    const slips = cleanAttachments(orgId, input.slips, ["slip"]);
    const settings = await withRequestsTenant(orgId, (tx) => readSettings(tx, orgId));
    // จ่ายเงินสดให้พนักงานที่มีบัญชี: บริษัทเปิด "ให้ผู้รับกดยืนยัน" = ไม่ต้องถ่ายรูป (ผู้ใช้ 22/11/2569) — คนงาน/ช่างภายนอกยังต้องแนบรูป
    const confirmByReceiver = cashConfirmAllowed(settings, method, r);
    // ช่องทางการเงิน (แนว PEAK): หัก ณ ที่จ่าย + บริษัทเปิดสวิตช์ = โอนจากบัญชีบริษัทเท่านั้น · บริษัทตั้งบัญชีไว้ = โอนต้องเลือกบัญชีทุกครั้ง
    const needCompanyAccount = mustUseCompanyAccount(settings, r.whtAmount, r.whtBorne);
    if (needCompanyAccount && method !== "transfer") return { error: `ใบนี้หัก ณ ที่จ่าย ${baht(r.whtAmount)} — ต้องโอนจากบัญชีบริษัท (จ่ายเงินสด/เงินสดย่อยไม่ได้ เพราะเอาไปหักภาษีไม่ได้ชัด)` };
    const companyAccount = method === "transfer" && input.companyAccountId ? (settings.companyAccounts.find((a) => a.id === input.companyAccountId) ?? null) : null;
    if (method === "transfer" && input.companyAccountId && !companyAccount) return { error: "ไม่พบบัญชีบริษัทที่เลือก — รีเฟรชหน้า" };
    if (method === "transfer" && settings.companyAccounts.length > 0 && !companyAccount) return { error: "เลือกว่าโอนจากบัญชีบริษัทบัญชีไหน" };
    // ผู้โอนในสลิปไม่ตรงกับบัญชีที่เลือก — บันทึกไว้ในประวัติให้บัญชีเห็น (ไม่บล็อก: AI อ่านพลาดได้ · หน้าเว็บเตือนก่อนกดแล้ว)
    const slipMismatch = companyAccount ? slips.some((x) => slipFromMatches(x.ai, companyAccount) === false) : false;
    if (method !== "payroll" && slips.length === 0 && !confirmByReceiver) return { error: method === "transfer" ? "แนบสลิปโอน" : "แนบรูปหลักฐานรับเงิน (เช่นรูปเซ็นรับเงินสด)" };
    const payrollPeriod = method === "payroll" ? (input.payrollPeriod && /^\d{4}-\d{2}$/.test(input.payrollPeriod) ? input.payrollPeriod : paidOn.slice(0, 7)) : null;
    const holderName = pettyHolderId ? await nameOf(pettyHolderId) : "";

    const result = await withRequestsTenant(orgId, async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`req-pay:${r.id}`}))`;
      const fresh = await loadOne(tx, orgId, r.id);
      if (!fresh || fresh.status !== "approved" || Math.abs(fresh.paidTotal - r.paidTotal) > 0.005) return "raced" as const;
      const used = await usedHashes(tx, orgId, slips.map((s) => s.sha256));
      const dup = slips.find((s) => used.has(s.sha256));
      if (dup) return `dup:${used.get(dup.sha256)}` as const;
      // เลขอ้างอิงสลิปเดียวกัน (ถ่ายใหม่/แคปใหม่ ไฟล์ไม่ซ้ำ แต่เป็นรายการโอนเดิม) — ใช้ซ้ำไม่ได้
      const refs = slips.map((x) => x.ai?.receiptNo?.replace(/\s+/g, "")).filter((x): x is string => !!x && x.length >= 6);
      if (refs.length > 0) {
        const rows = await tx.$queryRawUnsafe<{ code: string }[]>(
          `SELECT r.code FROM requests.payments p JOIN requests.requests r ON r.id = p.request_id, jsonb_array_elements(p.slips) s
            WHERE p.org_id = $1 AND p.voided_at IS NULL AND regexp_replace(s->'ai'->>'receiptNo', '[[:space:]]+', '', 'g') = ANY($2::text[]) LIMIT 1`,
          orgId,
          refs,
        );
        if (rows[0]) return `dup:${rows[0].code} (เลขอ้างอิงเดียวกัน)` as const;
      }
      // เลขอ้างอิงใกล้เคียง (AI อ่านพลาด 1–3 ตัว) + ยอดและวันเดียวกัน → ถาม HR ก่อน ไม่บล็อกตาย (เลขธนาคารที่เรียงติดกันก็ต่างกันน้อยได้)
      if (!input.confirmSimilar) {
        const reads = slips.map((x) => x.ai).filter((x): x is NonNullable<typeof x> => !!x?.receiptNo && x.amount !== null && !!x.date);
        if (reads.length > 0) {
          const old = await tx.$queryRawUnsafe<{ code: string; ai: Attachment["ai"] }[]>(
            `SELECT r.code, s->'ai' AS ai FROM requests.payments p JOIN requests.requests r ON r.id = p.request_id, jsonb_array_elements(p.slips) s
              WHERE p.org_id = $1 AND p.voided_at IS NULL AND s->'ai'->>'date' = ANY($2::text[])`,
            orgId,
            reads.map((x) => x.date!),
          );
          const hit = old.find((o) => reads.some((n) => similarSlip(n, o.ai)));
          if (hit) return `similar:${hit.code}` as const;
        }
      }
      if (method === "petty_cash") {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`petty:${orgId}:${pettyHolderId}`}))`;
        const bal = (await pettyBalances(tx, orgId)).get(pettyHolderId!) ?? 0;
        if (bal + 0.005 < amount) return `petty:${bal}` as const;
      }
      const pay = await tx.moneyRequestPayment.create({
        data: { orgId, requestId: r.id, amount, method, paidOn: dateOnly(paidOn), pettyHolderId, payrollPeriod, slips: slips as unknown as object, note, byUserId: session.userId, byName, ...(companyAccount ? { companyAccountId: companyAccount.id, companyAccountLabel: accountLabel(companyAccount) } : {}) },
      });
      if (method === "petty_cash") {
        await tx.moneyPettyCashEntry.create({
          data: { orgId, holderUserId: pettyHolderId!, holderName: holderName || byName, kind: "spend", delta: -amount, requestId: r.id, paymentId: pay.id, note: `${r.code} ${r.title}`.slice(0, 200), byUserId: session.userId, byName },
        });
      }
      let dwPaymentId: string | null = null;
      if (r.kind === "advance" && r.beneficiaryKind === "worker" && r.employmentId) {
        // เบิกล่วงหน้าของคนงาน = รายการ "เบิกล่วงหน้า" ในบัญชีค่าแรง — ยอดติดลบ หักจากค่าแรงวันถัดไปเอง
        const dw = await tx.dailyWorkerPayment.create({
          data: { orgId, employmentId: r.employmentId, payDate: dateOnly(paidOn), amount, kind: "advance", note: `${r.code} เบิกล่วงหน้า: ${r.title}`.slice(0, 200), byUserId: session.userId, byName },
        });
        dwPaymentId = dw.id;
        await insertDwAudit(tx, orgId, { byUserId: session.userId, byName, action: "payment", employmentIds: [r.employmentId], workDate: paidOn, summary: `เบิกล่วงหน้า ${baht(amount, false)} บาท จากคำขอ ${r.code} (${ceoText(approvedByText(r), await ceoTitle(orgId))})` });
      }
      const paidTotal = round2(r.paidTotal + amount);
      const full = paidTotal >= r.netAmount - 0.005 || (short && input.closeShort === true);
      await tx.moneyRequest.update({
        where: { id: r.id },
        data: {
          ...(full ? { status: "paid" } : {}),
          ...(short && input.closeShort ? { netAmount: paidTotal } : {}),
          ...(dwPaymentId ? { dwPaymentId } : {}),
          // ยังไม่ผูกชื่อ = ยังไม่ตั้งยอดรอหักเงินเดือน (ไม่รู้ว่าหักใคร) — ผูกชื่อแล้วตั้งให้ที่ linkPersonAction
          ...(r.kind === "advance" && r.beneficiaryKind === "staff" && r.beneficiaryUserId ? { deductAmount: round2(r.deductAmount + amount) } : {}),
          ...(r.kind === "cash_advance" && !r.clearDueDate ? { clearDueDate: dateOnly(addDays(paidOn, settings.clearDueDays)) } : {}),
        },
      });
      await insertEvent(tx, orgId, {
        requestId: r.id,
        byUserId: session.userId,
        byName,
        action: "pay",
        summary: `จ่าย ${baht(amount)} (${METHOD_LABEL[method]}${method === "petty_cash" && holderName ? ` ของ ${holderName}` : ""}${payrollPeriod ? ` งวด ${payrollPeriod}` : ""})${companyAccount ? ` จาก ${accountLabel(companyAccount)}` : ""}${slipMismatch ? " · ⚠ ชื่อ/เลขบัญชีผู้โอนในสลิปไม่ตรงกับบัญชีที่เลือก" : ""}${slips.length === 0 && confirmByReceiver ? " · ไม่มีรูป รอผู้รับกดยืนยันรับเงิน" : ""}${short ? ` · ${input.closeShort ? "ปิดยอดไม่จ่ายส่วนที่เหลือ" : "จ่ายบางส่วน"}: ${note}` : note ? ` · ${note}` : ""}`,
      });
      return full ? ("full" as const) : ("partial" as const);
    });
    if (result === "raced") return { error: "มีคนเพิ่งบันทึกจ่ายใบนี้ — รีเฟรชดูยอดล่าสุด" };
    if (typeof result === "string" && result.startsWith("dup:")) return { error: `สลิปนี้เคยใช้แล้วใน ${result.slice(4)}` };
    if (typeof result === "string" && result.startsWith("similar:")) {
      return { error: `${SIMILAR_SLIP_PREFIX}${result.slice(8)}|สลิปนี้คล้ายกับสลิปที่ใช้จ่ายใน ${result.slice(8)} (ยอดและวันเดียวกัน เลขอ้างอิงต่างกันนิดเดียว) — ถ้าแน่ใจว่าเป็นคนละรายการ กดยืนยัน` };
    }
    if (typeof result === "string" && result.startsWith("petty:")) return { error: `เงินสดย่อยเหลือ ${baht(Number(result.slice(6)))} ไม่พอจ่าย — เติมเงินก่อน` };

    if (result === "full") {
      await clearActionNotifications(orgId, r.id, ["req_to_pay"]);
      if (r.kind === "expense" || r.kind === "contractor") await linkMaintenanceExpense(orgId, r, session.userId, r.kind === "contractor" ? round2(r.amount + r.vatAmount) : r.netAmount);
    }
    if (r.kind === "cash_advance" && result === "full") {
      // แจ้งอันเดียว — บอกทั้งว่าได้เงินแล้ว และต้องส่งใบเสร็จ + เงินทอนเมื่อไหร่
      void notifyClear(orgId, brief(r), [staffOnly(r)], `จ่ายแล้ว ${baht(amount)}${slips.length === 0 ? " · กด “ได้รับเงินแล้ว”" : ""} · ส่งใบเสร็จ + เงินทอนภายใน ${settings.clearDueDays} วัน`);
    } else if (method !== "payroll") {
      void notifyResult(orgId, brief(r), [staffOnly(r)], "จ่ายเงินแล้ว", `${baht(amount)} · ${METHOD_LABEL[method]} — กด "ได้รับเงินแล้ว" ในใบ`);
    }
    // ใบช่างภายนอก: ไม่มีผู้รับในระบบ — แจ้งคนที่ลงใบให้รู้ว่าจ่ายร้านแล้ว
    if (r.beneficiaryKind === "vendor" && r.createdBy !== session.userId) void notifyResult(orgId, brief(r), [r.createdBy], "จ่ายร้านแล้ว", `${baht(amount)} · ${METHOD_LABEL[method]}`);
    refresh(r.id);
    return { ok: true };
  } catch (error) {
    return fail(error);
  }
}

/** ค่าใช้จ่ายที่ผูกใบงาน → ลงค่าใช้จ่ายของใบงานให้เอง (หน้าค่าใช้จ่ายงานซ่อมยอดตรง ไม่ต้องกรอกซ้ำ) */
async function linkMaintenanceExpense(orgId: string, r: RequestView, userId: string, amount: number) {
  if (!r.workOrderId || r.maintenanceExpenseId || amount <= 0) return;
  try {
    const receipt = r.attachments.find((a) => a.role === "receipt") ?? r.attachments[0];
    const exp = await prisma.expense.create({
      data: {
        orgId,
        workOrderId: r.workOrderId,
        propertyId: r.propertyId,
        amount,
        description: `${r.code} ${KIND_META[r.kind].short}: ${r.title}`.slice(0, 300),
        category: "เบิกจ่าย",
        receiptUrl: receipt?.url ?? null,
        expenseDate: dateOnly(r.workDate),
        createdBy: userId,
      },
    });
    await withRequestsTenant(orgId, (tx) => tx.moneyRequest.update({ where: { id: r.id }, data: { maintenanceExpenseId: exp.id } }));
  } catch (error) {
    console.error("[requests] link maintenance expense failed", error);
  }
}

export async function voidPaymentAction(input: { paymentId: string; reason: string }): Promise<Result> {
  try {
    const session = await guard();
    const orgId = session.orgId;
    const viewer = await viewerOf(session);
    const reason = input.reason.trim().slice(0, 300);
    if (!reason) return { error: "ใส่เหตุผลที่ยกเลิกการจ่าย" };
    const byName = await nameOf(session.userId);
    const res = await withRequestsTenant(orgId, async (tx) => {
      const p = await tx.moneyRequestPayment.findFirst({ where: { orgId, id: input.paymentId, voidedAt: null } });
      if (!p) return "missing" as const;
      if (p.method === "worker_ledger") return "ledger" as const;
      const own = p.byUserId === session.userId && ymd(p.createdAt) === new Date().toISOString().slice(0, 10);
      if (!viewer.canPay && !own) return "denied" as const;
      const r = await loadOne(tx, orgId, p.requestId);
      if (!r) return "missing" as const;
      if (r.kind === "advance" && r.beneficiaryKind === "staff" && r.deductedAt) return "deducted" as const;
      if (r.kind === "cash_advance" && r.clearStatus) return "cleared" as const;
      if (r.repaidTotal > 0) return "repaid" as const;
      const now = new Date();
      await tx.moneyRequestPayment.update({ where: { id: p.id }, data: { voidedAt: now, voidedByName: byName, voidReason: reason } });
      await tx.moneyPettyCashEntry.updateMany({ where: { orgId, paymentId: p.id, voidedAt: null }, data: { voidedAt: now, voidedByName: byName, voidReason: `ยกเลิกการจ่าย ${r.code}: ${reason}` } });
      const amount = Number(p.amount);
      if (r.dwPaymentId) {
        await tx.dailyWorkerPayment.updateMany({ where: { orgId, id: r.dwPaymentId, voidedAt: null }, data: { voidedAt: now, voidedByName: byName, voidReason: `ยกเลิกการจ่ายคำขอ ${r.code}: ${reason}`.slice(0, 200) } });
        if (r.employmentId) await insertDwAudit(tx, orgId, { byUserId: session.userId, byName, action: "payment_void", employmentIds: [r.employmentId], workDate: ymd(p.paidOn), summary: `ยกเลิกเบิกล่วงหน้าจากคำขอ ${r.code} · ${reason}` });
      }
      await tx.moneyRequest.update({
        where: { id: r.id },
        data: {
          status: "approved",
          ...(r.dwPaymentId ? { dwPaymentId: null } : {}),
          ...(r.kind === "advance" && r.beneficiaryKind === "staff" ? { deductAmount: Math.max(0, round2(r.deductAmount - amount)) } : {}),
        },
      });
      await insertEvent(tx, orgId, { requestId: r.id, byUserId: session.userId, byName, action: "pay_void", summary: `ยกเลิกการจ่าย ${baht(amount)} · ${reason}` });
      return r;
    });
    if (res === "missing") return { error: "ไม่พบรายการจ่าย" };
    if (res === "ledger") return { error: "OT คนงานยกเลิกที่ตัวใบ (ปุ่มยกเลิกคำขอ)" };
    if (res === "denied") return { error: "ยกเลิกได้เฉพาะ HR หรือคนบันทึกเองภายในวันนั้น" };
    if (res === "deducted") return { error: "หักเงินเดือนไปแล้ว — ยกเลิกการจ่ายไม่ได้" };
    if (res === "cleared") return { error: "ส่งใบเสร็จแล้ว — ยกเลิกการจ่ายไม่ได้" };
    if (res === "repaid") return { error: "มีการหักคืนแล้ว — ยกเลิกรายการหักคืนก่อน" };
    // คนรับเคยได้แจ้ง "จ่ายแล้ว" — ต้องรู้ว่าถูกยกเลิก · ใบกลับไปรอจ่าย HR ต้องรู้ด้วย
    void notifyResult(orgId, brief(res), [staffOnly(res), res.beneficiaryKind === "vendor" ? res.createdBy : null], "ยกเลิกการจ่าย", reason);
    void notifyPayers(orgId, brief(res), [res.beneficiaryUserId ?? "", session.userId]);
    if (res.maintenanceExpenseId) {
      await prisma.expense.deleteMany({ where: { orgId, id: res.maintenanceExpenseId } }).catch(() => null);
      await withRequestsTenant(orgId, (tx) => tx.moneyRequest.update({ where: { id: res.id }, data: { maintenanceExpenseId: null } }));
    }
    refresh(res.id);
    return { ok: true };
  } catch (error) {
    return fail(error);
  }
}

/** จ่ายเงินสดแบบไม่ต้องถ่ายรูปได้ไหม — บริษัทเปิดสวิตช์ + จ่ายเงินสด/เงินสดย่อย + ผู้รับเป็นพนักงานที่มีบัญชี (กดยืนยันในมือถือได้) */
function cashConfirmAllowed(settings: RequestSettings, method: PaymentMethod, r: Pick<RequestView, "beneficiaryKind" | "beneficiaryUserId">): boolean {
  return settings.cashConfirmMode && (method === "cash" || method === "petty_cash") && r.beneficiaryKind === "staff" && !!r.beneficiaryUserId;
}

/**
 * จ่ายหลายใบพร้อมกัน (ผู้ใช้ 22/11/2569 "HR กดเยอะมาก") — เงินสด/เงินสดย่อย ไม่ต้องถ่ายรูป ผู้รับกดยืนยันเอง
 * approve = ใบที่ยังรออนุมัติระดับ HR (ไม่ต้องผ่าน CEO) ที่คนนี้อนุมัติได้ อนุมัติก่อนแล้วจ่ายต่อในครั้งเดียว
 * ใช้ decideRequestAction + recordPaymentAction ตัวเดิมทีละใบ — กติกาทุกข้อเหมือนกดทีละใบ (ใบไหนติด ใบอื่นยังทำต่อ)
 */
export async function payManyAction(input: { ids: string[]; method: "cash" | "petty_cash"; pettyHolderId?: string | null; approve?: boolean }): Promise<Result<{ done: string[]; failed: { code: string; error: string }[] }>> {
  try {
    const session = await guard();
    const orgId = session.orgId;
    if (input.method !== "cash" && input.method !== "petty_cash") return { error: "จ่ายพร้อมกันได้เฉพาะเงินสด / เงินสดย่อย" };
    const ids = [...new Set(input.ids)].slice(0, 50);
    if (ids.length === 0) return { error: "ยังไม่ได้เลือกใบ" };
    const settings = await withRequestsTenant(orgId, (tx) => readSettings(tx, orgId));
    if (!settings.cashConfirmMode) return { error: "ต้องเปิด “จ่ายเงินสด ไม่ต้องถ่ายรูป” ในตั้งค่าก่อน ถึงจะจ่ายหลายใบพร้อมกันได้" };
    const viewer = await viewerOf(session);
    const done: string[] = [];
    const failed: { code: string; error: string }[] = [];
    const today = bangkokToday();
    for (const id of ids) {
      let r = await withRequestsTenant(orgId, (tx) => loadOne(tx, orgId, id));
      if (!r) continue;
      if (!cashConfirmAllowed(settings, input.method, r)) {
        failed.push({ code: r.code, error: "ผู้รับไม่ใช่พนักงานที่มีบัญชี — ต้องจ่ายทีละใบพร้อมแนบรูป" });
        continue;
      }
      if (r.status === "pending") {
        if (!input.approve || r.approverLevel !== "hr" || r.needCeo || !canDecide(r, viewer)) {
          failed.push({ code: r.code, error: r.needCeo || r.approverLevel === "ceo" ? "ต้องผ่าน CEO ก่อน" : "คุณอนุมัติใบนี้ไม่ได้" });
          continue;
        }
        const d = await decideRequestAction({ id, outcome: "approve", note: "อนุมัติพร้อมจ่าย (จ่ายหลายใบ)", version: r.updatedAt });
        if (!d.ok) {
          failed.push({ code: r.code, error: d.error });
          continue;
        }
        r = await withRequestsTenant(orgId, (tx) => loadOne(tx, orgId, id));
        if (!r) continue;
      }
      const outstanding = round2(r.netAmount - r.paidTotal);
      const res = await recordPaymentAction({ id, amount: outstanding, method: input.method, paidOn: today, pettyHolderId: input.pettyHolderId ?? null, note: "", slips: [] });
      if (res.ok) done.push(r.code);
      else failed.push({ code: r.code, error: res.error });
    }
    refresh();
    revalidatePath("/requests/petty-cash");
    return { ok: true, done, failed };
  } catch (error) {
    return fail(error);
  }
}

export async function confirmReceivedAction(input: { id: string }): Promise<Result> {
  try {
    const session = await guard();
    const orgId = session.orgId;
    const byName = await nameOf(session.userId);
    const ok = await withRequestsTenant(orgId, async (tx) => {
      const r = await loadOne(tx, orgId, input.id);
      if (!r || r.beneficiaryUserId !== session.userId || r.paidTotal <= 0 || r.receivedAt) return false;
      await tx.moneyRequest.update({ where: { id: r.id }, data: { receivedAt: new Date() } });
      await insertEvent(tx, orgId, { requestId: r.id, byUserId: session.userId, byName, action: "receive", summary: `ยืนยันได้รับเงินแล้ว ${baht(r.paidTotal)}` });
      return true;
    });
    if (!ok) return { error: "ยืนยันไม่ได้ (ไม่ใช่ใบของคุณ หรือยังไม่ได้จ่าย)" };
    refresh(input.id);
    return { ok: true };
  } catch (error) {
    return fail(error);
  }
}

/* ═════════════════════════ เคลียร์เงินที่เบิกไปก่อน ═════════════════════════ */

export async function submitClearingAction(input: { id: string; spent: number; returned: number; note: string; receipts: Attachment[]; noReceipt?: unknown }): Promise<Result<{ autoClosed?: boolean; waitingChange?: boolean }>> {
  try {
    const session = await guard();
    const orgId = session.orgId;
    const byName = await nameOf(session.userId);
    const spent = round2(Number(input.spent));
    const returned = round2(Number(input.returned) || 0);
    if (!Number.isFinite(spent) || spent < 0 || !Number.isFinite(returned) || returned < 0) return { error: "จำนวนเงินไม่ถูกต้อง" };
    const files = cleanAttachments(orgId, input.receipts, ["clearing", "evidence"]);
    const receipts = files.filter((a) => a.role === "clearing");
    const settings = await withRequestsTenant(orgId, (tx) => readSettings(tx, orgId));
    // ร้านไม่มีบิล: ใบรับรองแทนใบเสร็จ + รูปของ (บริษัทเปิดในตั้งค่า) — ยอดใบรับรอง + ใบเสร็จที่มี = ที่ใช้จริง
    let noReceipt: NoReceipt | null = null;
    if (input.noReceipt) {
      const read = round2(receipts.reduce((s, a) => s + (a.ai?.amount ?? 0), 0));
      const nr = cleanNoReceipt(input.noReceipt, { max: settings.noReceiptMax, signedName: byName, today: bangkokToday(), expectTotal: receipts.length ? undefined : spent });
      if ("error" in nr) return nr;
      noReceipt = nr.value;
      if (!files.some((a) => a.role === "evidence")) return { error: "ไม่มีบิล: แนบรูปของที่ซื้อ หรือรูปหน้าร้าน อย่างน้อย 1 รูป" };
      if (receipts.length && Math.abs(round2(read + noReceipt.total) - spent) > 1) return { error: `ใบเสร็จ ${baht(read)} + ใบรับรอง ${baht(noReceipt.total)} ไม่ตรงกับที่ใช้จริง ${baht(spent)}` };
    }
    if (spent > 0 && receipts.length === 0 && !noReceipt) return { error: "แนบใบเสร็จของที่ซื้อ" };
    const r = await withRequestsTenant(orgId, (tx) => loadOne(tx, orgId, input.id));
    if (!r || r.kind !== "cash_advance") return { error: "ไม่พบคำขอ" };
    if (r.beneficiaryUserId !== session.userId && r.createdBy !== session.userId) return { error: "ส่งใบเสร็จได้เฉพาะคนที่เบิก" };
    if (r.status !== "paid" || r.clearStatus) return { error: r.clearStatus ? "ส่งใบเสร็จไปแล้ว" : "ยังไม่ได้รับเงิน" };
    if (spent + returned > r.paidTotal + 0.005 && returned > 0) return { error: `ใช้จริง + เงินทอนเกินยอดที่ได้ไป ${baht(r.paidTotal)}` };
    const used = await withRequestsTenant(orgId, (tx) => usedHashes(tx, orgId, files.map((a) => a.sha256), r.id));
    const dup = files.find((a) => used.has(a.sha256));
    if (dup) return { error: `${dup.name}: ไฟล์นี้เคยใช้แล้วใน ${used.get(dup.sha256)}` };
    await withRequestsTenant(orgId, async (tx) => {
      await tx.moneyRequest.update({
        where: { id: r.id },
        data: {
          clearStatus: "submitted",
          clearSpent: spent,
          clearReturned: returned,
          clearNote: input.note.trim().slice(0, 500) || null,
          attachments: [...r.attachments, ...files] as unknown as object,
          ...(noReceipt ? { clearNoReceipt: noReceipt as unknown as object } : {}),
        },
      });
      await insertEvent(tx, orgId, {
        requestId: r.id,
        byUserId: session.userId,
        byName,
        action: "clear_submit",
        summary: `ส่งใบเสร็จ · ใช้จริง ${baht(spent)} · คืนเงินทอน ${baht(returned)} · ใบเสร็จ ${receipts.length} ใบ${noReceipt ? ` · ไม่มีบิล: ใบรับรองแทนใบเสร็จ ${baht(noReceipt.total)} (${noReceipt.seller})` : ""}`,
      });
    });
    // ยอดตรง (บริษัทเปิด "ปิดใบเอง"): ไม่มีเงินทอน = ปิดทันที · มีเงินทอน = รอคนถือเงินที่จ่ายใบนี้กด "ได้รับเงินทอน"
    const fresh = await withRequestsTenant(orgId, (tx) => loadOne(tx, orgId, r.id));
    if (fresh && settings.autoCloseClear && clearingAutoOk(fresh)) {
      if (returned <= 0.005) {
        await confirmClearingCore(orgId, fresh, { userId: session.userId, name: "ระบบ" }, null, "ปิดเอง · ยอดตรงกับใบเสร็จ");
        refresh(r.id);
        return { ok: true, autoClosed: true };
      }
      const holder = changeHolderOf(fresh);
      void notifyClear(orgId, brief(r), holder ? [holder] : [], `คืนเงินทอน ${baht(returned)} — ยอดตรง กด “ได้รับเงินทอน” แล้วใบปิดเอง`);
      refresh(r.id);
      return { ok: true, waitingChange: true };
    }
    const payers = await prisma.user.findMany({ where: { orgId, isActive: true, roles: { some: { role: { permissions: { some: { permission: { code: REQ_PERMS.pay } } } } } } }, select: { id: true } });
    void notifyClear(orgId, brief(r), payers.map((p) => p.id).filter((id) => id !== session.userId), "ส่งใบเสร็จ + เงินทอนแล้ว รอตรวจ");
    refresh(r.id);
    return { ok: true };
  } catch (error) {
    return fail(error);
  }
}

/** ใบที่ส่งเคลียร์แล้ว "ยอดตรง" (lib/spend-rules.ts clearingMatches) */
function clearingAutoOk(r: RequestView): boolean {
  if (r.clearStatus !== "submitted" || r.clearSpent === null) return false;
  const receipts = r.attachments.filter((a) => a.role === "clearing");
  return clearingMatches({ paid: r.paidTotal, spent: r.clearSpent, returned: r.clearReturned ?? 0, receiptAmounts: receipts.map((a) => a.ai?.amount), noReceiptTotal: r.clearNoReceipt?.total ?? null });
}

/** คนที่ควรรับเงินทอน = คนถือเงินสดย่อยที่จ่ายใบนี้ (จ่ายจากเงินสดย่อย) — จ่ายเงินสดธรรมดา/โอน = null (HR ตรวจตามเดิม) */
function changeHolderOf(r: RequestView): string | null {
  const pay = r.payments.find((p) => !p.voided && p.method === "petty_cash" && p.pettyHolderId);
  return pay?.pettyHolderId ?? null;
}

/**
 * HR ตรวจเคลียร์ — ใช้จริงมากกว่าที่ให้ไป = บริษัทค้างจ่ายเพิ่ม (ใบกลับไปรอจ่ายส่วนต่าง)
 * ใช้จริง + เงินทอน น้อยกว่าที่ให้ไป = ส่วนที่ขาดต้องหักคืน (พนักงาน: งวดเงินเดือน · คนงาน: บัญชีค่าแรง)
 * ยอดตรง + จ่ายจากเงินสดย่อย: คนถือเงินที่จ่ายใบนี้กด "ได้รับเงินทอน" ได้เอง (ไม่ต้องมีสิทธิ์จ่าย) — ทอนเข้าเงินในมือของเขา
 */
export async function confirmClearingAction(input: { id: string; returnedTo: string | null; note: string }): Promise<Result> {
  try {
    const session = await guard();
    const orgId = session.orgId;
    const viewer = await viewerOf(session);
    const byName = await nameOf(session.userId);
    const r = await withRequestsTenant(orgId, (tx) => loadOne(tx, orgId, input.id));
    if (!r || r.kind !== "cash_advance" || r.clearStatus !== "submitted") return { error: "ใบนี้ยังไม่ได้ส่งใบเสร็จ" };
    if (r.beneficiaryUserId === session.userId) return { error: "ตรวจใบของตัวเองไม่ได้" };
    const settings = await withRequestsTenant(orgId, (tx) => readSettings(tx, orgId));
    const holderReceives = settings.autoCloseClear && clearingAutoOk(r) && changeHolderOf(r) === session.userId;
    if (!viewer.canPay && !holderReceives) return { error: "ตรวจใบเสร็จได้เฉพาะ HR" };
    const returnedTo = holderReceives ? session.userId : input.returnedTo;
    const returned = r.clearReturned ?? 0;
    if (returned > 0 && returnedTo) {
      const holder = await prisma.user.findFirst({ where: { orgId, id: returnedTo, isActive: true }, select: { id: true } });
      if (!holder) return { error: "ไม่พบคนรับเงินทอน" };
    }
    await confirmClearingCore(orgId, r, { userId: session.userId, name: byName }, returnedTo, holderReceives ? `${input.note.trim() ? `${input.note.trim()} · ` : ""}ยอดตรง คนถือเงินรับทอนแล้ว` : input.note);
    refresh(r.id);
    return { ok: true };
  } catch (error) {
    return fail(error);
  }
}

async function confirmClearingCore(orgId: string, r: RequestView, by: { userId: string; name: string }, returnedTo: string | null, note: string) {
  const spent = r.clearSpent ?? 0;
  const returned = r.clearReturned ?? 0;
  const shortage = round2(r.paidTotal - spent - returned);
  const owedMore = round2(spent - r.paidTotal);
  const returnHolderName = returned > 0 && returnedTo ? await nameOf(returnedTo) : "";
  await withRequestsTenant(orgId, async (tx) => {
    if (returned > 0 && returnedTo) {
      await tx.moneyPettyCashEntry.create({ data: { orgId, holderUserId: returnedTo, holderName: returnHolderName, kind: "return", delta: returned, requestId: r.id, note: `เงินทอนจาก ${r.code}`, byUserId: by.userId, byName: by.name } });
    }
    let dwPaymentId: string | null = null;
    if (shortage > 0.005 && r.beneficiaryKind === "worker" && r.employmentId) {
      const dw = await tx.dailyWorkerPayment.create({
        data: { orgId, employmentId: r.employmentId, payDate: dateOnly(bangkokToday()), amount: shortage, kind: "advance", note: `${r.code} เบิกไปก่อนแล้วไม่ได้คืน ${baht(shortage, false)} บาท`.slice(0, 200), byUserId: by.userId, byName: by.name },
      });
      dwPaymentId = dw.id;
      await insertDwAudit(tx, orgId, { byUserId: by.userId, byName: by.name, action: "payment", employmentIds: [r.employmentId], workDate: bangkokToday(), summary: `หักคืนเงินเบิกไปก่อนที่ไม่ได้คืน ${baht(shortage, false)} บาท (${r.code})` });
    }
    await tx.moneyRequest.update({
      where: { id: r.id },
      data: {
        clearStatus: "cleared",
        clearedAt: new Date(),
        clearedByName: by.name,
        ...(owedMore > 0.005 ? { netAmount: spent, status: "approved" } : {}),
        ...(shortage > 0.005 && r.beneficiaryKind !== "worker" && r.beneficiaryUserId ? { deductAmount: shortage } : {}),
        ...(dwPaymentId ? { dwPaymentId } : {}),
      },
    });
    const parts = [`ตรวจใบเสร็จแล้ว · ใช้จริง ${baht(spent)}`];
    if (returned > 0) parts.push(`รับเงินทอน ${baht(returned)}${returnedTo ? ` เข้าเงินสดย่อย${returnHolderName ? ` ของ ${returnHolderName}` : ""}` : ""}`);
    if (owedMore > 0.005) parts.push(`บริษัทค้างจ่ายเพิ่ม ${baht(owedMore)}`);
    if (shortage > 0.005) parts.push(r.beneficiaryKind === "worker" ? `ขาดคืน ${baht(shortage)} หักจากค่าแรง` : `ขาดคืน ${baht(shortage)} รอหักเงินเดือน`);
    if (note.trim()) parts.push(note.trim().slice(0, 200));
    await insertEvent(tx, orgId, { requestId: r.id, byUserId: by.userId, byName: by.name, action: "clear_confirm", summary: parts.join(" · ") });
  });
  await clearActionNotifications(orgId, r.id, ["req_clear"]);
  if (spent > 0) await linkMaintenanceExpense(orgId, r, by.userId, spent);
  if (owedMore > 0.005) void notifyPayers(orgId, { ...brief(r), netAmount: owedMore }, [r.beneficiaryUserId ?? "", by.userId]);
  void notifyResult(orgId, brief(r), [staffOnly(r)], "ตรวจใบเสร็จแล้ว", shortage > 0.005 ? `ขาดคืน ${baht(shortage)} — หักคืนทีหลัง` : owedMore > 0.005 ? `บริษัทจ่ายเพิ่ม ${baht(owedMore)}` : undefined);
}

/* ═════════════════════════ ส่งเข้าเงินเดือน ═════════════════════════ */

/** OT พนักงานที่อนุมัติแล้ว → จ่ายรวมเงินเดือนงวดนี้ · ยอดที่ต้องหัก → หักในงวดนี้แล้ว */
export async function markPayrollAction(input: { period: string; payIds: string[]; deductIds: string[] }): Promise<Result<{ done: number }>> {
  try {
    const session = await guard();
    const orgId = session.orgId;
    if (!hasPermission(session, REQ_PERMS.pay)) return { error: "เฉพาะ HR" };
    // ใช้โมดูลเงินเดือนแล้ว / ไม่ใช่ผู้ดูแลเงินเดือน — ห้ามทำที่นี่ (lib/pay-privacy.ts payrollHandoffBlock)
    const block = await payrollHandoffBlock(session);
    if (block) return { error: block };
    if (!/^\d{4}-\d{2}$/.test(input.period)) return { error: "งวดไม่ถูกต้อง" };
    const byName = await nameOf(session.userId);
    const today = bangkokToday();
    let done = 0;
    const told: { r: RequestView; title: string; body: string }[] = [];
    await withRequestsTenant(orgId, async (tx) => {
      // กดซ้ำพร้อมกัน: ครั้งที่สองรอครั้งแรกจบแล้วอ่านใหม่ ไม่จ่ายซ้ำ
      for (const id of [...new Set(input.payIds.slice(0, 500))].sort()) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`req-pay:${id}`}))`;
      const pays = await loadRequests(tx, orgId, { id: { in: input.payIds.slice(0, 500) }, status: "approved", beneficiaryKind: "staff", beneficiaryUserId: { not: null } }, 500);
      for (const r of pays) {
        if (r.beneficiaryUserId === session.userId) continue;
        const amount = round2(r.netAmount - r.paidTotal);
        if (amount <= 0) continue;
        await tx.moneyRequestPayment.create({ data: { orgId, requestId: r.id, amount, method: "payroll", paidOn: dateOnly(today), payrollPeriod: input.period, note: `รวมเงินเดือนงวด ${input.period}`, byUserId: session.userId, byName } });
        await tx.moneyRequest.update({ where: { id: r.id }, data: { status: "paid" } });
        await insertEvent(tx, orgId, { requestId: r.id, byUserId: session.userId, byName, action: "pay", summary: `จ่ายรวมเงินเดือนงวด ${input.period} ${baht(amount)}` });
        told.push({ r, title: "รวมในเงินเดือนแล้ว", body: `งวด ${input.period} · ${baht(amount)}` });
        done++;
      }
      const deducts = await tx.moneyRequest.findMany({ where: { orgId, id: { in: input.deductIds.slice(0, 500) }, deductedAt: null, deductAmount: { gt: 0 } } });
      for (const r of deducts) {
        if (r.beneficiaryUserId === session.userId) continue;
        await tx.moneyRequest.update({ where: { id: r.id }, data: { deductedAt: new Date(), deductedByName: byName, deductedPeriod: input.period } });
        await insertEvent(tx, orgId, { requestId: r.id, byUserId: session.userId, byName, action: "deduct", summary: `หักเงินเดือนงวด ${input.period} ${baht(Number(r.deductAmount))}` });
        const view = (await loadRequests(tx, orgId, { id: r.id }, 1))[0];
        if (view) told.push({ r: view, title: "หักจากเงินเดือนแล้ว", body: `งวด ${input.period} · ${baht(Number(r.deductAmount))}` });
        done++;
      }
    });
    for (const t of told) void notifyResult(orgId, brief(t.r), [staffOnly(t.r)], t.title, t.body);
    for (const id of input.payIds) await clearActionNotifications(orgId, id, ["req_to_pay"]);
    revalidatePath("/requests/payroll");
    refresh();
    return { ok: true, done };
  } catch (error) {
    return fail(error);
  }
}

/* ═════════════════════════ ช่าง/ร้านภายนอก ═════════════════════════ */

export interface VendorInput {
  id?: string | null;
  name: string;
  kind: "person" | "company";
  taxId: string;
  phone: string;
  address: string;
  bankName: string;
  bankAccount: string;
  accountName: string;
  whtPercent: number;
  vatRegistered: boolean;
  note: string;
  active?: boolean;
}

export async function saveVendorAction(input: VendorInput): Promise<Result<{ id: string }>> {
  try {
    const session = await guard();
    const orgId = session.orgId;
    if (!VENDOR_PERMS.some((p) => hasPermission(session, p)) && !(await isPettyHolder(orgId, session.userId))) return { error: "ไม่มีสิทธิ์แก้ทะเบียนช่างภายนอก" };
    const name = input.name.trim().slice(0, 120);
    if (!name) return { error: "ใส่ชื่อช่าง/ร้าน" };
    const taxId = input.taxId.replace(/\D/g, "");
    if (taxId && taxId.length !== 13) return { error: "เลขผู้เสียภาษีต้องมี 13 หลัก" };
    const wht = Number(input.whtPercent);
    if (!Number.isFinite(wht) || wht < 0 || wht > 15) return { error: "% หัก ณ ที่จ่ายไม่ถูกต้อง" };
    const byName = await nameOf(session.userId);
    const data = {
      name,
      kind: input.kind === "company" ? "company" : "person",
      taxId,
      phone: input.phone.trim().slice(0, 40),
      address: input.address.trim().slice(0, 300),
      bankName: input.bankName.trim().slice(0, 60),
      bankAccount: input.bankAccount.replace(/[^\d-]/g, "").slice(0, 30),
      accountName: input.accountName.trim().slice(0, 120),
      whtPercent: wht,
      vatRegistered: !!input.vatRegistered,
      note: input.note.trim().slice(0, 500),
      ...(input.active === undefined ? {} : { active: !!input.active }),
    };
    const id = await withRequestsTenant(orgId, async (tx) => {
      if (input.id) {
        const v = await tx.moneyVendor.findFirst({ where: { orgId, id: input.id } });
        if (!v) throw new Error("ไม่พบช่าง/ร้านนี้");
        await tx.moneyVendor.update({ where: { id: v.id }, data });
        await insertEvent(tx, orgId, { byUserId: session.userId, byName, action: "vendor", summary: `แก้ข้อมูลช่าง/ร้าน ${name}` });
        return v.id;
      }
      const v = await tx.moneyVendor.create({ data: { orgId, ...data, createdBy: session.userId } });
      await insertEvent(tx, orgId, { byUserId: session.userId, byName, action: "vendor", summary: `เพิ่มช่าง/ร้าน ${name}` });
      return v.id;
    });
    revalidatePath("/requests/vendors");
    return { ok: true, id };
  } catch (error) {
    return fail(error);
  }
}

/* ═════════════════════════ เงินสดย่อย ═════════════════════════ */

export async function addPettyEntryAction(input: { holderUserId: string; kind: "top_up" | "adjust"; amount: number; note: string; attachments: Attachment[] }): Promise<Result> {
  const ceo = await ceoTitle();
  try {
    const session = await guard();
    const orgId = session.orgId;
    const holder = await pettyHolder(orgId, input.holderUserId);
    if (!holder) return { error: "คนนี้ไม่ได้ถือเงินสดย่อย" };
    const canTopUp = hasPermission(session, REQ_PERMS.pettyTopup);
    if (holder.id !== session.userId && !hasPermission(session, REQ_PERMS.pettyAdjust) && !(input.kind === "top_up" && canTopUp))
      return { error: "ลงได้เฉพาะเงินสดย่อยของตัวเอง (หรือ HR)" };
    // เติมเงิน: เฉพาะ HR/CEO และเติมให้ตัวเองตรง ๆ ไม่ได้ (ผู้ใช้ 30/10/2569) — ของตัวเองต้อง "ขอเติมเงิน" ให้อีกคนอนุมัติ
    if (input.kind === "top_up" && !canTopUp) return { error: `เติมเงินได้เฉพาะ HR หรือ ${ceo} — ผู้ถือกด “ขอเติมเงิน” แทน` };
    if (input.kind === "top_up" && holder.id === session.userId) return { error: "เติมเงินให้ตัวเองไม่ได้ — กด “ขอเติมเงิน” ให้อีกคนอนุมัติ" };
    const amount = round2(Number(input.amount));
    if (!Number.isFinite(amount) || amount === 0) return { error: "กรอกจำนวนเงิน" };
    if (input.kind === "top_up" && amount < 0) return { error: "เติมเงินต้องเป็นยอดบวก" };
    const note = input.note.trim().slice(0, 300);
    if (input.kind === "adjust" && !note) return { error: "ปรับยอดต้องใส่เหตุผล (เช่น นับเงินจริงได้ไม่ตรง)" };
    const attachments = cleanAttachments(orgId, input.attachments, ["slip", "evidence"]);
    if (input.kind === "top_up" && attachments.length === 0) return { error: "แนบหลักฐานการเติมเงิน (สลิปโอน/รูปเงินสด)" };
    const byName = await nameOf(session.userId);
    await withRequestsTenant(orgId, async (tx) => {
      await tx.moneyPettyCashEntry.create({ data: { orgId, holderUserId: holder.id, holderName: holder.name, kind: input.kind, delta: amount, note, attachments: attachments as unknown as object, byUserId: session.userId, byName } });
      await insertEvent(tx, orgId, { byUserId: session.userId, byName, action: "petty", summary: `${input.kind === "top_up" ? "เติมเงินสดย่อย" : "ปรับยอดเงินสดย่อย"} ${holder.name} ${baht(amount)}${note ? ` · ${note}` : ""}` });
    });
    revalidatePath("/requests/petty-cash");
    return { ok: true };
  } catch (error) {
    return fail(error);
  }
}

/**
 * รับเงินเข้าเงินสดย่อย (ผู้ใช้ 22/11/2569) — ขายของเก่า แขกจ่ายค่าเสียหาย ฯลฯ คนถือเงินลงของตัวเอง
 * แยกจาก "ปรับยอด" (นับเงินไม่ตรง) — รายงานจะได้รู้ว่าเงินมาจากไหน · ยกเลิกได้แบบรายการทั่วไป
 */
export async function addPettyIncomeAction(input: { amount: number; source: string; note: string; attachments: Attachment[] }): Promise<Result> {
  try {
    const session = await guard();
    const orgId = session.orgId;
    const holder = await pettyHolder(orgId, session.userId);
    if (!holder) return { error: "คุณไม่ได้ถือเงินสดย่อย" };
    const amount = round2(Number(input.amount));
    if (!Number.isFinite(amount) || amount <= 0) return { error: "กรอกจำนวนเงินที่รับเข้า" };
    if (amount > 1_000_000) return { error: "จำนวนเงินสูงเกินไป ตรวจอีกครั้ง" };
    const source = input.source.trim().slice(0, 80);
    if (!source) return { error: "เลือกว่าเงินมาจากไหน" };
    const note = input.note.trim().slice(0, 200);
    const attachments = cleanAttachments(orgId, input.attachments, ["evidence", "slip", "receipt"]);
    const byName = holder.name;
    await withRequestsTenant(orgId, async (tx) => {
      await tx.moneyPettyCashEntry.create({ data: { orgId, holderUserId: holder.id, holderName: holder.name, kind: "income", delta: amount, category: source, note: `${source}${note ? ` · ${note}` : ""}`, attachments: attachments as unknown as object, byUserId: session.userId, byName } });
      await insertEvent(tx, orgId, { byUserId: session.userId, byName, action: "petty", summary: `รับเงินเข้าเงินสดย่อย ${holder.name} ${baht(amount)} · ${source}${note ? ` · ${note}` : ""}` });
    });
    revalidatePath("/requests/petty-cash");
    return { ok: true };
  } catch (error) {
    return fail(error);
  }
}

export async function voidPettyEntryAction(input: { id: string; reason: string }): Promise<Result> {
  try {
    const session = await guard();
    const orgId = session.orgId;
    const reason = input.reason.trim().slice(0, 300);
    if (!reason) return { error: "ใส่เหตุผล" };
    const byName = await nameOf(session.userId);
    const res = await withRequestsTenant(orgId, async (tx) => {
      const e = await tx.moneyPettyCashEntry.findFirst({ where: { orgId, id: input.id, voidedAt: null } });
      if (!e) return "missing";
      if (e.paymentId || e.requestId) return "linked";
      if (!hasPermission(session, REQ_PERMS.pettyAdjust) && e.byUserId !== session.userId) return "denied";
      // ตรวจแล้ว (ผ่าน/ไม่ผ่าน) ผู้ถือลบเองไม่ได้ — ไม่งั้นลบรายการที่ไม่ผ่านทิ้ง เงินขาดหายไปเฉย ๆ · HR กด "ได้เงินคืนแล้ว" แทน
      if (e.reviewStatus && e.reviewStatus !== "pending" && !hasPermission(session, REQ_PERMS.pettyAdjust)) return "reviewed";
      await tx.moneyPettyCashEntry.update({ where: { id: e.id }, data: { voidedAt: new Date(), voidedByName: byName, voidReason: reason } });
      await insertEvent(tx, orgId, { byUserId: session.userId, byName, action: "petty", summary: `ยกเลิกรายการเงินสดย่อย ${e.holderName} ${baht(Number(e.delta))} · ${reason}` });
      return "ok";
    });
    if (res === "missing") return { error: "ไม่พบรายการ" };
    if (res === "linked") return { error: "รายการนี้มาจากการจ่ายคำขอ — ยกเลิกที่ตัวการจ่ายในใบคำขอ" };
    if (res === "denied") return { error: "ยกเลิกได้เฉพาะคนลงเอง หรือ HR" };
    if (res === "reviewed") return { error: "รายการนี้ตรวจแล้ว — ให้ HR เป็นคนยกเลิก" };
    // ยกเลิกรายการที่รอตรวจ — แจ้งเตือนให้ตรวจหายไปด้วย
    await clearActionNotifications(orgId, input.id, ["petty_topup"]);
    revalidatePath("/requests/petty-cash");
    return { ok: true };
  } catch (error) {
    return fail(error);
  }
}

/**
 * เงินสดย่อย: ขอเติม / อนุมัติ / จ่ายค่าของ (ผู้ใช้ 30/10/2569)
 *   - ผู้ถือขอเติมเงินของตัวเอง → HR หรือ CEO อนุมัติ · ไม่มีใครอนุมัติของตัวเอง · ผู้ถือเป็น HR ⇒ CEO อนุมัติเท่านั้น
 *   - อนุมัติต้องแนบสลิปโอน/รูปเงินสดที่เห็นชัด ถึงจะเพิ่มยอด (สร้างรายการ top_up)
 *   - จ่ายค่าของ: ผู้ถือจดเองได้เลย แต่ต้องกรอกครบ — ค่าอะไร + หมวด + ใบเสร็จ · เกินเงินในมือไม่ได้
 */
async function pettyHolder(orgId: string, userId: string) {
  if (!(await isPettyHolder(orgId, userId))) return null;
  return prisma.user.findFirst({ where: { orgId, id: userId, isActive: true }, select: { id: true, name: true } });
}

/** ผู้ถือคนนี้เป็น HR (อนุมัติระดับ HR ได้ แต่ไม่ใช่ CEO) ⇒ คำขอเติมของเขาต้อง CEO อนุมัติ */
async function holderIsHr(orgId: string, userId: string): Promise<boolean> {
  const [hr, ceo] = await Promise.all([usersWithPermission(orgId, REQ_PERMS.approve), usersWithPermission(orgId, REQ_PERMS.approveCeo)]);
  return hr.includes(userId) && !ceo.includes(userId);
}

/**
 * ใช้ไปเท่าไหร่ตั้งแต่เติมครั้งก่อน (เงินสดย่อยแบบวงเงินคงที่ — ผู้ใช้ 22/11/2569 "จ่าย 4,500 เติมคืน 4,500")
 * = ยอดที่ออกจากมือสุทธิหลังรายการเติมล่าสุด (จ่าย − เงินทอนคืน − รับเงินเข้า ± ปรับยอด) · แยกหมวดให้คนอนุมัติเห็น
 */
async function pettySpentSince(tx: Tx, orgId: string, holderUserId: string) {
  const lastTopUp = await tx.moneyPettyCashEntry.findFirst({ where: { orgId, holderUserId, kind: "top_up", voidedAt: null }, orderBy: { createdAt: "desc" }, select: { createdAt: true } });
  const rows = await tx.moneyPettyCashEntry.findMany({
    where: { orgId, holderUserId, voidedAt: null, kind: { not: "top_up" }, ...(lastTopUp ? { createdAt: { gt: lastTopUp.createdAt } } : {}) },
    select: { kind: true, delta: true, category: true, requestId: true },
  });
  const groups = new Map<string, { label: string; count: number; amount: number }>();
  let net = 0;
  for (const e of rows) {
    const d = Number(e.delta);
    net += d;
    const label = e.kind === "spend" ? (e.category ?? (e.requestId ? "จ่ายใบเบิก" : "อื่น ๆ")) : e.kind === "return" ? "เงินทอนคืน" : e.kind === "income" ? "รับเงินเข้า" : "ปรับยอด";
    const g = groups.get(label) ?? { label, count: 0, amount: 0 };
    g.count += 1;
    g.amount = round2(g.amount - d);
    groups.set(label, g);
  }
  return { since: lastTopUp?.createdAt ?? null, spent: round2(-net), breakdown: [...groups.values()].sort((a, b) => b.amount - a.amount), count: rows.length };
}

/** ยอดที่ควรขอเติม (ใช้ไปตั้งแต่เติมครั้งก่อน) + เงินในมือตามระบบ — หน้า "ขอเติมเงิน" ใช้เติมให้อัตโนมัติ */
export async function pettyTopupSuggestionAction(): Promise<Result<{ spent: number; balance: number; since: string | null; count: number; breakdown: { label: string; count: number; amount: number }[] }>> {
  try {
    const session = await guard();
    const orgId = session.orgId;
    if (!(await pettyHolder(orgId, session.userId))) return { error: "คุณไม่ได้ถือเงินสดย่อย" };
    const res = await withRequestsTenant(orgId, async (tx) => {
      const s = await pettySpentSince(tx, orgId, session.userId);
      const balance = (await pettyBalances(tx, orgId)).get(session.userId) ?? 0;
      return { ...s, balance };
    });
    return { ok: true, spent: res.spent, balance: round2(res.balance), since: res.since ? res.since.toISOString() : null, count: res.count, breakdown: res.breakdown };
  } catch (error) {
    return fail(error);
  }
}

export async function requestPettyTopupAction(input: { amount: number; note: string; counted?: number | null }): Promise<Result> {
  try {
    const session = await guard();
    const orgId = session.orgId;
    const holder = await pettyHolder(orgId, session.userId);
    if (!holder) return { error: "คุณไม่ได้ถือเงินสดย่อย" };
    const amount = round2(Number(input.amount));
    if (!Number.isFinite(amount) || amount <= 0) return { error: "กรอกจำนวนเงินที่ขอเติม" };
    const counted = input.counted === null || input.counted === undefined || (input.counted as unknown) === "" ? null : round2(Number(input.counted));
    if (counted !== null && (!Number.isFinite(counted) || counted < 0)) return { error: "ยอดที่นับได้ไม่ถูกต้อง" };
    let note = input.note.trim().slice(0, 300);
    if (!note && counted === null) return { error: "บอกเหตุผลที่ขอเติม (เช่น เงินในมือใกล้หมด)" };
    const needsCeo = await holderIsHr(orgId, holder.id);
    const created = await withRequestsTenant(orgId, async (tx) => {
      const dup = await tx.moneyPettyTopup.findFirst({ where: { orgId, holderUserId: holder.id, status: "pending" }, select: { id: true } });
      if (dup) return null;
      const used = await pettySpentSince(tx, orgId, holder.id);
      const balance = round2((await pettyBalances(tx, orgId)).get(holder.id) ?? 0);
      if (!note) note = `เติมเท่าที่ใช้ไป ${used.count} รายการ`;
      const t = await tx.moneyPettyTopup.create({
        data: {
          orgId, holderUserId: holder.id, holderName: holder.name, amount, note, requestedByUserId: session.userId, requestedByName: holder.name, needsCeo,
          spentSince: used.spent, balanceAtRequest: balance, breakdown: used.breakdown as unknown as object, ...(counted !== null ? { counted } : {}),
        },
      });
      const diff = counted === null ? 0 : round2(counted - balance);
      await insertEvent(tx, orgId, { byUserId: session.userId, byName: holder.name, action: "petty", summary: `ขอเติมเงินสดย่อย ${holder.name} ${baht(amount)} · ใช้ไปตั้งแต่เติมครั้งก่อน ${baht(used.spent)}${counted !== null ? ` · นับเงินได้ ${baht(counted)} (ระบบ ${baht(balance)}${Math.abs(diff) > 0.005 ? ` ${diff < 0 ? "ขาด" : "เกิน"} ${baht(Math.abs(diff))}` : " ตรง"})` : ""} · ${note}` });
      return t;
    });
    if (!created) return { error: "มีคำขอเติมเงินที่รออนุมัติอยู่แล้ว — รอผล หรือยกเลิกอันเดิมก่อน" };
    void notifyPettyTopupApprovers(orgId, { id: created.id, holderUserId: holder.id, holderName: holder.name, amount, note, needsCeo });
    revalidatePath("/requests/petty-cash");
    return { ok: true };
  } catch (error) {
    return fail(error);
  }
}

export async function decidePettyTopupAction(input: { id: string; outcome: "approve" | "reject"; method: "transfer" | "cash"; note: string; attachments: Attachment[] }): Promise<Result> {
  const ceo = await ceoTitle();
  try {
    const session = await guard();
    const orgId = session.orgId;
    const viewer = await viewerOf(session);
    if (!hasPermission(session, REQ_PERMS.pettyTopup)) return { error: `อนุมัติได้เฉพาะ HR หรือ ${ceo}` };
    const note = input.note.trim().slice(0, 300);
    if (input.outcome === "reject" && !note) return { error: "ใส่เหตุผลที่ไม่อนุมัติ" };
    if (input.outcome === "approve" && !["transfer", "cash"].includes(input.method)) return { error: "เลือกว่าให้เงินแบบโอนหรือเงินสด" };
    const attachments = cleanAttachments(orgId, input.attachments, ["slip", "evidence"]);
    if (input.outcome === "approve" && attachments.length === 0) return { error: input.method === "cash" ? "แนบรูปเงินสดที่ให้ (เห็นจำนวนชัด)" : "แนบสลิปโอนเงิน" };
    const byName = await nameOf(session.userId);
    const res = await withRequestsTenant(orgId, async (tx) => {
  const ceo = await ceoTitle();
      const t = await tx.moneyPettyTopup.findFirst({ where: { orgId, id: input.id, status: "pending" } });
      if (!t) return { error: "ไม่พบคำขอ หรือมีคนตัดสินไปแล้ว" } as const;
      if (t.holderUserId === session.userId || t.requestedByUserId === session.userId) return { error: "อนุมัติคำขอของตัวเองไม่ได้" } as const;
      if (t.needsCeo && !viewer.canApproveCeo) return { error: `คำขอของ HR ต้องให้ ${ceo} อนุมัติ` } as const;
      let entryId: string | null = null;
      if (input.outcome === "approve") {
        const how = input.method === "cash" ? "ให้เงินสด" : "โอนเงิน";
        // นับเงินจริงตอนขอได้ไม่ตรงกับระบบ — บันทึกส่วนต่างแยกเป็น "ปรับยอด" ก่อนเติม (ไม่ปนกับยอดที่ใช้จริง)
        if (t.counted !== null && t.balanceAtRequest !== null) {
          const diff = round2(Number(t.counted) - Number(t.balanceAtRequest));
          if (Math.abs(diff) > 0.005) {
            await tx.moneyPettyCashEntry.create({
              data: { orgId, holderUserId: t.holderUserId, holderName: t.holderName, kind: "adjust", delta: diff, note: `นับเงินจริงตอนขอเติม ได้ ${baht(Number(t.counted))} ระบบ ${baht(Number(t.balanceAtRequest))} — ${diff < 0 ? "เงินขาด" : "เงินเกิน"} ${baht(Math.abs(diff))}`, byUserId: session.userId, byName },
            });
          }
        }
        const e = await tx.moneyPettyCashEntry.create({
          data: { orgId, holderUserId: t.holderUserId, holderName: t.holderName, kind: "top_up", delta: t.amount, note: `อนุมัติคำขอเติม · ${how}${note ? ` · ${note}` : ""}`, attachments: attachments as unknown as object, byUserId: session.userId, byName },
        });
        entryId = e.id;
      }
      await tx.moneyPettyTopup.update({
        where: { id: t.id },
        data: { status: input.outcome === "approve" ? "approved" : "rejected", decidedByUserId: session.userId, decidedByName: byName, decidedAt: new Date(), decisionNote: note || null, entryId },
      });
      await insertEvent(tx, orgId, { byUserId: session.userId, byName, action: "petty", summary: `${input.outcome === "approve" ? "อนุมัติ" : "ไม่อนุมัติ"}คำขอเติมเงินสดย่อย ${t.holderName} ${baht(Number(t.amount))}${note ? ` · ${note}` : ""}` });
      return { t } as const;
    });
    if ("error" in res) return { error: res.error ?? "ทำไม่สำเร็จ" };
    const amt = baht(Number(res.t.amount));
    void notifyPettyTopupResult(
      orgId,
      [res.t.holderUserId],
      input.outcome === "approve" ? `เติมเงินสดย่อยแล้ว ${amt}` : `ไม่อนุมัติคำขอเติมเงิน ${amt}`,
      input.outcome === "approve" ? `${byName} อนุมัติแล้ว — ตรวจรับเงินให้ครบ` : `${byName}: ${note}`,
    );
    void clearActionNotifications(orgId, res.t.id, ["petty_topup"]);
    revalidatePath("/requests/petty-cash");
    return { ok: true };
  } catch (error) {
    return fail(error);
  }
}

/**
 * ติ๊ก/เอาออก คนถือเงินสดย่อย ที่หน้าเงินสดย่อย — HR/CEO (คนที่เติมเงินให้ได้ หรือตั้งค่าเบิกจ่ายได้)
 * เอาออกได้เมื่อเงินในมือเป็น 0 และไม่มีคำขอเติมค้าง — ไม่งั้นยอดที่ยังถืออยู่หายจากหน้าจอ
 */
export async function setPettyHolderAction(input: { userId: string; holds: boolean }): Promise<Result> {
  const ceo = await ceoTitle();
  try {
    const session = await guard();
    const orgId = session.orgId;
    if (!hasPermission(session, REQ_PERMS.pettyTopup) && !hasPermission(session, REQ_PERMS.settings)) return { error: `ตั้งคนถือเงินได้เฉพาะ HR หรือ ${ceo}` };
    const user = await prisma.user.findFirst({ where: { orgId, id: input.userId }, select: { id: true, name: true, isActive: true } });
    if (!user) return { error: "ไม่พบผู้ใช้" };
    if (input.holds && !user.isActive) return { error: "ผู้ใช้นี้ถูกปิดใช้งานอยู่" };
    const byName = await nameOf(session.userId);
    const res = await withRequestsTenant(orgId, async (tx) => {
      if (input.holds) {
        await tx.moneyPettyHolder.upsert({
          where: { orgId_userId: { orgId, userId: user.id } },
          create: { orgId, userId: user.id, addedByName: byName },
          update: { removedAt: null, removedByName: null, addedAt: new Date(), addedByName: byName },
        });
        await insertEvent(tx, orgId, { byUserId: session.userId, byName, action: "petty", summary: `ตั้ง ${user.name} เป็นคนถือเงินสดย่อย` });
        return "ok" as const;
      }
      const balance = (await pettyBalances(tx, orgId)).get(user.id) ?? 0;
      if (Math.abs(balance) > 0.005) return "balance" as const;
      if (await tx.moneyPettyTopup.findFirst({ where: { orgId, holderUserId: user.id, status: "pending" }, select: { id: true } })) return "pending" as const;
      await tx.moneyPettyHolder.updateMany({ where: { orgId, userId: user.id, removedAt: null }, data: { removedAt: new Date(), removedByName: byName } });
      await insertEvent(tx, orgId, { byUserId: session.userId, byName, action: "petty", summary: `เอา ${user.name} ออกจากคนถือเงินสดย่อย` });
      return "ok" as const;
    });
    if (res === "balance") return { error: `${user.name} ยังมีเงินในมือ — ให้คืนเงินแล้วกด "นับเงินไม่ตรง" ปรับเป็น 0 ก่อน` };
    if (res === "pending") return { error: `${user.name} มีคำขอเติมเงินรออยู่ — ตัดสินหรือยกเลิกก่อน` };
    revalidatePath("/requests/petty-cash");
    return { ok: true };
  } catch (error) {
    return fail(error);
  }
}

export async function cancelPettyTopupAction(input: { id: string }): Promise<Result> {
  try {
    const session = await guard();
    const orgId = session.orgId;
    const byName = await nameOf(session.userId);
    const ok = await withRequestsTenant(orgId, async (tx) => {
      const t = await tx.moneyPettyTopup.findFirst({ where: { orgId, id: input.id, status: "pending", requestedByUserId: session.userId } });
      if (!t) return false;
      await tx.moneyPettyTopup.update({ where: { id: t.id }, data: { status: "cancelled", decidedByUserId: session.userId, decidedByName: byName, decidedAt: new Date() } });
      await insertEvent(tx, orgId, { byUserId: session.userId, byName, action: "petty", summary: `ยกเลิกคำขอเติมเงินสดย่อย ${t.holderName} ${baht(Number(t.amount))}` });
      return true;
    });
    if (!ok) return { error: "ไม่พบคำขอ หรือมีคนตัดสินไปแล้ว" };
    void clearActionNotifications(orgId, input.id, ["petty_topup"]);
    revalidatePath("/requests/petty-cash");
    return { ok: true };
  } catch (error) {
    return fail(error);
  }
}

export async function addPettySpendAction(input: {
  title: string;
  category: string;
  /** ยอดเต็มตามบิล (รวม VAT) */
  amount: number;
  spentOn: string;
  attachments: Attachment[];
  /** ภาษี (ถ้ามี) — ผู้ใช้ 8/11/2569: ไม่มีก็ไม่ต้องใส่ มีก็ใส่ ระบบหักลบให้เอง */
  vatIncluded?: boolean;
  whtPercent?: number;
  payeeName?: string;
  payeeKind?: "person" | "company" | null;
  /** ร้านไม่มีบิล: ใบรับรองแทนใบเสร็จ (รูปที่แนบ = รูปของที่ซื้อ/หน้าร้าน) */
  noReceipt?: unknown;
}): Promise<Result> {
  try {
    const session = await guard();
    const orgId = session.orgId;
    const holder = await pettyHolder(orgId, session.userId);
    if (!holder) return { error: "คุณไม่ได้ถือเงินสดย่อย" };
    const title = input.title.trim().slice(0, 200);
    if (!title) return { error: "กรอกว่าจ่ายค่าอะไร" };
    if (!(PETTY_CATEGORIES as readonly string[]).includes(input.category)) return { error: "เลือกหมวด" };
    const bill = round2(Number(input.amount));
    if (!Number.isFinite(bill) || bill <= 0) return { error: "กรอกจำนวนเงิน" };
    const whtPercent = Number(input.whtPercent ?? 0);
    // เลือกจากรายการ หรือกรอกเอง — รับ 0–15% ทศนิยมไม่เกิน 2 ตำแหน่ง
    if (!Number.isFinite(whtPercent) || whtPercent < 0 || whtPercent > 15 || Math.round(whtPercent * 100) !== whtPercent * 100) return { error: "% หัก ณ ที่จ่ายไม่ถูกต้อง (0–15%)" };
    const payeeName = String(input.payeeName ?? "").trim().slice(0, 120);
    const payeeKind = input.payeeKind === "person" || input.payeeKind === "company" ? input.payeeKind : null;
    if (whtPercent > 0 && (!payeeName || !payeeKind)) return { error: "หัก ณ ที่จ่าย ต้องใส่ชื่อผู้รับเงิน และเลือกว่าเป็นบุคคลหรือบริษัท (ใช้ออก 50 ทวิ)" };
    const hasTax = !!input.vatIncluded || whtPercent > 0;
    // ค่าบริการที่หัก ณ ที่จ่าย: บริษัทเปิด "ต้องโอนจากบัญชีบริษัท" — จ่ายจากเงินสดย่อยไม่ได้ ลงเป็นใบจ่ายช่าง/ร้านค้าแทน
    if (whtPercent > 0 && (await withRequestsTenant(orgId, (tx) => readSettings(tx, orgId))).whtCompanyOnly) {
      return { error: "ค่าบริการที่หัก ณ ที่จ่าย ต้องโอนจากบัญชีบริษัท — จ่ายจากเงินสดย่อยไม่ได้ ให้ลงเป็นใบ “จ่ายช่าง / ร้านค้า” แทน" };
    }
    // VAT % ตามหน้าตั้งค่าเบิกจ่าย (ที่เดียวกับใบค่าช่าง) — เปลี่ยนอัตราเมื่อไหร่แก้ที่นั่น
    const vatPercent = (await withRequestsTenant(orgId, (tx) => readSettings(tx, orgId))).vatPercent;
    const tax = pettyTax(bill, !!input.vatIncluded, whtPercent, vatPercent);
    // เงินที่ออกจากมือจริง = บิล − หัก ณ ที่จ่าย
    const amount = tax.paid;
    const spentOn = normalizeDate(input.spentOn);
    if (!spentOn || spentOn > bangkokToday()) return { error: "วันที่จ่ายไม่ถูกต้อง" };
    const attachments = cleanAttachments(orgId, input.attachments, ["receipt", "evidence"]);
    if (attachments.length === 0) return { error: input.noReceipt ? "ไม่มีบิล: แนบรูปของที่ซื้อ หรือรูปหน้าร้าน" : "แนบรูปใบเสร็จ / บิล" };
    // บริษัทเปิด "ซื้อของเองต้องมีคนตรวจ" (ตั้งค่าเบิกจ่าย & OT) — ปิด = แบบเดิม ไม่ต้องตรวจ
    const pettySettings = await withRequestsTenant(orgId, (tx) => readSettings(tx, orgId));
    const needReview = pettySettings.pettySpendReview;
    let noReceipt: NoReceipt | null = null;
    if (input.noReceipt) {
      const nr = cleanNoReceipt(input.noReceipt, { max: pettySettings.noReceiptMax, signedName: holder.name, today: bangkokToday(), expectTotal: bill });
      if ("error" in nr) return nr;
      noReceipt = nr.value;
    }
    const res = await withRequestsTenant(orgId, async (tx) => {
      const balance = (await pettyBalances(tx, orgId)).get(holder.id) ?? 0;
      if (amount > balance + 0.005) return { error: `เงินในมือไม่พอ (เหลือ ${baht(balance)}) — กด “ขอเติมเงิน” ก่อน` } as const;
      // จ่ายไปแล้ว = หักเงินในมือทันที แต่ต้องมีคนตรวจทีหลัง (ผู้ใช้ 8/11/2569)
      const entry = await tx.moneyPettyCashEntry.create({
        data: {
          orgId,
          holderUserId: holder.id,
          holderName: holder.name,
          kind: "spend",
          delta: -amount,
          category: input.category,
          note: `${title} · จ่ายวันที่ ${thaiDate(spentOn)}`,
          attachments: attachments as unknown as object,
          byUserId: session.userId,
          byName: holder.name,
          ...(needReview ? { reviewStatus: "pending" } : {}),
          ...(hasTax
            ? { billAmount: tax.bill, vatAmount: tax.vat, whtPercent: tax.whtPercent, whtAmount: tax.wht, payeeName: whtPercent > 0 ? payeeName : payeeName || null, payeeKind: whtPercent > 0 ? payeeKind : null }
            : {}),
          ...(noReceipt ? { noReceipt: noReceipt as unknown as object } : {}),
        },
      });
      await insertEvent(tx, orgId, { byUserId: session.userId, byName: holder.name, action: "petty", summary: `จ่ายจากเงินสดย่อย ${holder.name} ${baht(amount)} · ${input.category} · ${title}${noReceipt ? ` · ไม่มีบิล: ใบรับรองแทนใบเสร็จ (${noReceipt.seller})` : ""}${hasTax ? ` · บิล ${baht(tax.bill)}${tax.vat ? ` VAT ${baht(tax.vat)}` : ""}${tax.wht ? ` หัก ณ ที่จ่าย ${tax.whtPercent}% ${baht(tax.wht)}` : ""}` : ""}${needReview ? " · รอตรวจ" : ""}` });
      return { ok: true, entryId: entry.id } as const;
    });
    if ("error" in res) return { error: res.error ?? "ทำไม่สำเร็จ" };
    if (needReview) void notifyPettySpendReviewers(orgId, { id: res.entryId, holderUserId: holder.id, holderName: holder.name, amount, title, needsCeo: await holderIsHr(orgId, holder.id) }).catch((error: unknown) =>
      console.error("[requests] petty spend notify failed", error),
    );
    revalidatePath("/requests/petty-cash");
    return { ok: true };
  } catch (error) {
    return fail(error);
  }
}

/**
 * ตรวจ "ซื้อของเอง" ที่ผู้ถือจ่ายจากเงินสดย่อยไปก่อน (ผู้ใช้ 8/11/2569)
 * ผ่าน = จบ · ไม่ผ่าน = เงินขาด ค้างคืน (ยอดยังหักอยู่) จน HR ได้เงินคืนแล้วกด "ได้เงินคืนแล้ว" (ยกเลิกรายการ)
 * คนตรวจ = HR/CEO ที่อนุมัติได้ · ไม่ตรวจของตัวเอง · ผู้ถือเป็น HR ⇒ CEO เท่านั้น (เหมือนคำขอเติมเงิน)
 */
export async function reviewPettySpendAction(input: { id: string; outcome: "approve" | "reject"; note: string }): Promise<Result> {
  const ceo = await ceoTitle();
  try {
    const session = await guard();
    const orgId = session.orgId;
    const viewer = await viewerOf(session);
    if (!(viewer.canApprove || viewer.canApproveCeo)) return { error: `ตรวจได้เฉพาะ HR หรือ ${ceo} ที่อนุมัติได้` };
    const note = input.note.trim().slice(0, 300);
    if (input.outcome === "reject" && !note) return { error: "ใส่เหตุผลที่ไม่ผ่าน" };
    const byName = await nameOf(session.userId);
    const res = await withRequestsTenant(orgId, async (tx) => {
  const ceo = await ceoTitle();
      const e = await tx.moneyPettyCashEntry.findFirst({ where: { orgId, id: input.id, voidedAt: null, reviewStatus: "pending" } });
      if (!e) return { error: "ไม่พบรายการ หรือมีคนตรวจไปแล้ว" } as const;
      if (e.holderUserId === session.userId || e.byUserId === session.userId) return { error: "ตรวจรายการของตัวเองไม่ได้" } as const;
      if (!viewer.canApproveCeo && (await holderIsHr(orgId, e.holderUserId))) return { error: `รายการของ HR ต้องให้ ${ceo} ตรวจ` } as const;
      const done = await tx.moneyPettyCashEntry.updateMany({
        where: { orgId, id: e.id, reviewStatus: "pending", voidedAt: null },
        data: { reviewStatus: input.outcome === "approve" ? "approved" : "rejected", reviewedByUserId: session.userId, reviewedByName: byName, reviewedAt: new Date(), reviewNote: note || null },
      });
      if (done.count === 0) return { error: "มีคนตรวจไปแล้ว — รีเฟรช" } as const;
      const amount = Math.abs(Number(e.delta));
      await insertEvent(tx, orgId, {
        byUserId: session.userId,
        byName,
        action: "petty",
        summary: input.outcome === "approve" ? `ผ่าน: เงินสดย่อย ${e.holderName} ${baht(amount)} · ${e.note}` : `ไม่ผ่าน: เงินสดย่อย ${e.holderName} ${baht(amount)} · ${e.note} · ${note} — ค้างคืนเงิน`,
      });
      return { ok: true, holderUserId: e.holderUserId, amount, title: e.note } as const;
    });
    if ("error" in res) return { error: res.error ?? "ทำไม่สำเร็จ" };
    // ตรวจแล้ว — แจ้งเตือน "ตรวจเงินสดย่อยที่จ่ายไปก่อน" ของทุกคนหายไป (ไม่ค้างให้คนอื่นกดซ้ำ)
    await clearActionNotifications(orgId, input.id, ["petty_topup"]);
    void notifyPettyTopupResult(
      orgId,
      [res.holderUserId],
      input.outcome === "approve" ? `เงินสดย่อยที่จ่ายไปก่อน ผ่านแล้ว ${baht(res.amount)}` : `เงินสดย่อยที่จ่ายไปก่อน ไม่ผ่าน ${baht(res.amount)}`,
      input.outcome === "approve" ? res.title : `${res.title} · ${note} — ต้องคืนเงินเข้าเงินสดย่อย แล้วแจ้ง HR`,
    ).catch(() => null);
    revalidatePath("/requests/petty-cash");
    return { ok: true };
  } catch (error) {
    return fail(error);
  }
}

/**
 * เงินขาดที่เรียกคืนไม่ได้ (เช่น เงินหาย) → บริษัทรับเป็นค่าใช้จ่าย (ผู้ใช้ 8/11/2569)
 * เฉพาะ CEO · ต้องมีเหตุผล · ไม่ใช่รายการของตัวเอง — เปลี่ยนผลตรวจเป็น "ผ่าน" พร้อมบันทึกเหตุผล ยอดยังหักจากเงินในมือ (เงินออกไปแล้วจริง)
 * แนวปฏิบัติ: เงินขาดที่คนถือเงินคุมไม่ได้ หน่วยงานรับเป็นค่าใช้จ่ายเอง (Bradley University / BYU petty cash policy)
 */
export async function writeOffPettyShortageAction(input: { id: string; reason: string }): Promise<Result> {
  const ceo = await ceoTitle();
  try {
    const session = await guard();
    const orgId = session.orgId;
    const viewer = await viewerOf(session);
    if (!viewer.canApproveCeo) return { error: `บริษัทรับเป็นค่าใช้จ่ายได้เฉพาะ ${ceo}` };
    const reason = input.reason.trim().slice(0, 300);
    if (!reason) return { error: "ใส่เหตุผลที่บริษัทรับเป็นค่าใช้จ่าย" };
    const byName = await nameOf(session.userId);
    const res = await withRequestsTenant(orgId, async (tx) => {
      const e = await tx.moneyPettyCashEntry.findFirst({ where: { orgId, id: input.id, voidedAt: null, reviewStatus: "rejected" } });
      if (!e) return { error: "ไม่พบรายการเงินขาด หรือจัดการไปแล้ว" } as const;
      if (e.holderUserId === session.userId || e.byUserId === session.userId) return { error: "จัดการเงินขาดของตัวเองไม่ได้" } as const;
      const done = await tx.moneyPettyCashEntry.updateMany({
        where: { orgId, id: e.id, reviewStatus: "rejected", voidedAt: null },
        data: { reviewStatus: "approved", reviewedByUserId: session.userId, reviewedByName: byName, reviewedAt: new Date(), reviewNote: `บริษัทรับเป็นค่าใช้จ่าย: ${reason} (เดิมไม่ผ่าน: ${e.reviewNote ?? ""})`.slice(0, 600) },
      });
      if (done.count === 0) return { error: "มีคนจัดการไปแล้ว — รีเฟรช" } as const;
      const amount = Math.abs(Number(e.delta));
      await insertEvent(tx, orgId, { byUserId: session.userId, byName, action: "petty", summary: `บริษัทรับเป็นค่าใช้จ่าย: เงินขาด ${e.holderName} ${baht(amount)} · ${e.note} · ${reason}` });
      return { ok: true, holderUserId: e.holderUserId, amount, title: e.note } as const;
    });
    if ("error" in res) return { error: res.error ?? "ทำไม่สำเร็จ" };
    void notifyPettyTopupResult(orgId, [res.holderUserId], `เงินขาด ${baht(res.amount)} บริษัทรับเป็นค่าใช้จ่ายแล้ว`, `${res.title} · ${reason} — ไม่ต้องคืนเงิน`).catch(() => null);
    revalidatePath("/requests/petty-cash");
    return { ok: true };
  } catch (error) {
    return fail(error);
  }
}

/* ═════════════════════════ ตั้งค่า ═════════════════════════ */

export async function saveSettingsAction(input: RequestSettings): Promise<Result> {
  const ceo = await ceoTitle();
  try {
    const session = await guard();
    const orgId = session.orgId;
    if (!hasPermission(session, REQ_PERMS.settings)) return { error: "ไม่มีสิทธิ์ตั้งค่า" };
    const rates = (input.otRates ?? [])
      .map((r, i) => ({ id: String(r.id || `r${i}`).slice(0, 30), label: String(r.label ?? "").trim().slice(0, 60), percent: round2(Number(r.percent)) }))
      .filter((r) => r.label && Number.isFinite(r.percent) && r.percent > 0 && r.percent <= 1000);
    if (rates.length === 0) return { error: "ต้องมีอัตรา OT อย่างน้อย 1 แบบ" };
    const wht = [...new Set((input.whtRates ?? []).map(Number).filter((n) => Number.isFinite(n) && n >= 0 && n <= 15))].sort((a, b) => a - b);
    if (!["none", "baht", "days"].includes(input.advanceCapMode)) return { error: "รูปแบบเพดานไม่ถูกต้อง" };
    const capValue = round2(Number(input.advanceCapValue));
    const advanceRules = parseAdvanceRules(input.advanceRules);
    if (!advanceRules) return { error: "กติกาเบิกล่วงหน้าไม่ครบ — เพดานต้องมากกว่า 0 · จำนวนครั้ง 1–100 · วันเริ่มรอบ 1–28" };
    if (input.advanceCapMode !== "none" && (!Number.isFinite(capValue) || capValue <= 0)) return { error: "กรอกเพดานเบิกล่วงหน้า" };
    const vat = Number(input.vatPercent);
    if (!Number.isFinite(vat) || vat < 0 || vat > 30) return { error: "% VAT ไม่ถูกต้อง" };
    const maxAge = Math.round(Number(input.receiptMaxAgeDays));
    const clearDays = Math.round(Number(input.clearDueDays));
    if (!(maxAge >= 1 && maxAge <= 3650) || !(clearDays >= 1 && clearDays <= 120)) return { error: "จำนวนวันไม่ถูกต้อง" };
    // เส้นทางอนุมัติรายประเภท — เกณฑ์ CEO เว้นว่าง = ไม่ต้องผ่าน CEO · 0 = ทุกใบ
    const approvalRoutes = {} as Record<RequestKind, { mode: "hr" | "ceo"; ceoAbove: number | null }>;
    for (const k of Object.keys(KIND_META) as RequestKind[]) {
      const r = input.approvalRoutes?.[k];
      const mode = r?.mode === "ceo" ? "ceo" : "hr";
      const above = r?.ceoAbove === null || r?.ceoAbove === undefined || (r.ceoAbove as unknown) === "" ? null : round2(Number(r.ceoAbove));
      if (above !== null && (!Number.isFinite(above) || above < 0)) return { error: `เกณฑ์ ${ceo} ของ ${KIND_META[k].label} ไม่ถูกต้อง` };
      approvalRoutes[k] = { mode, ceoAbove: mode === "ceo" ? null : above };
    }
    // วงเงินรายคน — รับเฉพาะคนในบริษัทนี้ · ใบรับรองแทนใบเสร็จ: ว่าง = ไม่เปิด
    const limits = parseSpendLimits(input.spendLimits);
    const limitUserIds = [...new Set(limits.flatMap((r) => r.userIds))];
    const realUsers = new Set(limitUserIds.length ? (await prisma.user.findMany({ where: { orgId, id: { in: limitUserIds } }, select: { id: true } })).map((u) => u.id) : []);
    const spendLimits = limits.map((r) => ({ ...r, userIds: r.userIds.filter((u) => realUsers.has(u)) }));
    const noReceiptMax = input.noReceiptMax === null || input.noReceiptMax === undefined || (input.noReceiptMax as unknown) === "" ? null : round2(Number(input.noReceiptMax));
    if (noReceiptMax !== null && (!Number.isFinite(noReceiptMax) || noReceiptMax <= 0 || noReceiptMax > 100_000)) return { error: "ยอดสูงสุดของใบรับรองแทนใบเสร็จไม่ถูกต้อง" };
    // ช่องทางการเงิน: บัญชีที่กรอกไม่ครบถูกตัด — เปิดบังคับหัก ณ ที่จ่ายต้องมีบัญชีบริษัทอย่างน้อย 1 บัญชี
    const companyAccounts = parseCompanyAccounts(input.companyAccounts);
    if ((input.companyAccounts ?? []).length !== companyAccounts.length) return { error: "บัญชีบริษัทกรอกไม่ครบ — ต้องมีธนาคาร เลขบัญชี (อย่างน้อย 6 หลัก) และชื่อบัญชี" };
    if (input.whtCompanyOnly && companyAccounts.length === 0) return { error: "เปิด “หัก ณ ที่จ่ายต้องโอนจากบัญชีบริษัท” ต้องเพิ่มบัญชีบริษัทก่อน" };
    const payerTaxId = String(input.payerTaxId ?? "").replace(/\D/g, "");
    if (payerTaxId && payerTaxId.length !== 13) return { error: "เลขประจำตัวผู้เสียภาษีของบริษัทต้องมี 13 หลัก" };
    const byName = await nameOf(session.userId);
    const data = {
      companyAccounts: companyAccounts as unknown as object,
      whtCompanyOnly: !!input.whtCompanyOnly,
      whtBorneAllowed: !!input.whtBorneAllowed,
      unlinkedAllowed: !!input.unlinkedAllowed,
      payerName: String(input.payerName ?? "").trim().slice(0, 160),
      payerTaxId,
      payerAddress: String(input.payerAddress ?? "").trim().slice(0, 300),
      spendLimits: spendLimits as unknown as object,
      cashConfirmMode: !!input.cashConfirmMode,
      noReceiptMax,
      autoCloseClear: !!input.autoCloseClear,
      approvalRoutes,
      otRates: rates,
      advanceCapMode: input.advanceCapMode,
      advanceCapValue: input.advanceCapMode === "none" ? 0 : capValue,
      advanceRules: advanceRules as unknown as object,
      whtRates: wht.length ? wht : [0, 3],
      vatPercent: vat,
      receiptMaxAgeDays: maxAge,
      clearDueDays: clearDays,
      pettySpendReview: !!input.pettySpendReview,
      otRoundBaht: !!input.otRoundBaht,
      otRateMode: input.otRateMode === "flat" ? "flat" : "standard",
      updatedBy: session.userId,
    };
    await withRequestsTenant(orgId, async (tx) => {
      await tx.moneyRequestSettings.upsert({ where: { orgId }, create: { orgId, ...data }, update: data });
      await insertEvent(tx, orgId, {
        byUserId: session.userId,
        byName,
        action: "settings",
        summary: `ตั้งค่า: อนุมัติ ${(Object.keys(approvalRoutes) as RequestKind[]).map((k) => `${KIND_META[k].short} ${ceoText(routeText(approvalRoutes[k]), ceo)}`).join(", ")} · OT ${rates.map((r) => `${r.label} ${r.percent}%`).join(", ")} · เพดานเบิกล่วงหน้า ${input.advanceCapMode === "none" ? "ไม่จำกัด" : input.advanceCapMode === "baht" ? baht(capValue) : `${capValue} วัน`} · VAT ${vat}% · ซื้อของเองจากเงินสดย่อย${input.pettySpendReview ? "ต้องมีคนตรวจ" : "ไม่ต้องตรวจ"} · ค่า OT ${input.otRoundBaht ? "ปัดขึ้นเป็นบาท" : "คิดถึงสตางค์"} · วิธีคิด OT ${input.otRateMode === "flat" ? "อัตราเดียว (ไม่คูณ %)" : "ตามตาราง %"} · วงเงินรายคน ${spendLimits.filter((r) => r.active).length ? spendLimits.filter((r) => r.active).map((r) => `${r.name} ครั้งละ ${baht(r.perRequest)} สัปดาห์ละ ${baht(r.perWeek)} (${r.userIds.length} คน)`).join(", ") : "ไม่ใช้"} · ใบรับรองแทนใบเสร็จ ${noReceiptMax === null ? "ไม่เปิด" : `ใบละไม่เกิน ${baht(noReceiptMax)}`} · จ่ายเงินสด${input.cashConfirmMode ? "ให้ผู้รับกดยืนยัน" : "ต้องแนบรูป"} · ยอดตรงปิดเอง ${input.autoCloseClear ? "เปิด" : "ปิด"} · บัญชีบริษัท ${companyAccounts.length ? companyAccounts.map(accountLabel).join(", ") : "ไม่มี"} · หัก ณ ที่จ่าย${input.whtCompanyOnly ? "ต้องโอนจากบัญชีบริษัท" : "จ่ายช่องทางใดก็ได้"} · เบิกล่วงหน้า ${advanceRules.who === "worker" ? "เฉพาะคนงาน" : advanceRules.who === "staff" ? "เฉพาะพนักงานรายเดือน" : "ทุกคน"}${advanceRules.who !== "staff" ? ` คนงาน${ruleText(advanceRules.worker)}` : ""}${advanceRules.who !== "worker" ? ` พนักงาน${ruleText(advanceRules.staff)}` : ""} รอบเดือนเริ่มวันที่ ${advanceRules.monthStartDay} สัปดาห์เริ่มวัน${WEEKDAY_NAMES[advanceRules.weekStart]} · ยื่นให้คนที่ยังไม่มีในระบบ ${input.unlinkedAllowed ? "ได้" : "ไม่ได้"} · ใบที่จ่ายร้านไปเต็มแล้ว (บริษัทออกภาษีให้) ${input.whtBorneAllowed ? "ลงได้ ต้องให้ CEO อนุมัติ" : "ไม่เปิด"}`,
      });
    });
    revalidatePath("/requests");
    return { ok: true };
  } catch (error) {
    return fail(error);
  }
}

/**
 * คนดูแลเงินเดือนแก้ยอดเงินในใบ OT พนักงาน (ผู้ใช้ 16/11/2569 "คนอนุมัติส่งเป็นชั่วโมงพอ ให้ HR/คนทำเงินเดือนจัดการเงิน")
 * แก้ได้/ไม่ได้ตาม staffOtEditState (ยังไม่จ่าย · ไม่อยู่ในงวดที่ส่งอนุมัติแล้ว · ไม่ใช่ของตัวเอง · ไม่ได้คิด OT แบบนับวัน)
 * ไม่เปลี่ยนสถานะการอนุมัติของใบ · ไม่แจ้งใคร — เก็บ log ในใบ (ใคร แก้จากเท่าไหร่เป็นเท่าไหร่ เมื่อไหร่ เหตุผล) ผู้ใช้ 16/11/2569 "ไม่ต้องแจ้ง boss เก็บ log ก็พอ"
 */
export async function editStaffOtAmountAction(input: { id: string; amount: number; note?: string }): Promise<Result> {
  try {
    const session = await guard();
    const orgId = session.orgId;
    const r = await withRequestsTenant(orgId, (tx) => loadOne(tx, orgId, input.id));
    if (!r) return { error: "ไม่พบใบ OT" };
    const { staffOtEditState } = await import("./lib/ot-edit");
    const state = await staffOtEditState(session, r);
    if (!state.canEdit) return { error: state.reason || "ใบนี้แก้ยอดไม่ได้" };
    const amount = round2(Number(input.amount));
    if (!Number.isFinite(amount) || amount < 0 || amount > 100_000) return { error: "ใส่ยอดเป็นตัวเลข 0 – 100,000 บาท" };
    if (Math.abs(amount - r.netAmount) < 0.005) return { error: "ยอดเท่าเดิม" };
    const note = String(input.note ?? "").trim().slice(0, 200);
    const byName = await nameOf(session.userId);
    const saved = await withRequestsTenant(orgId, async (tx) => {
      const res = await tx.moneyRequest.updateMany({
        where: { orgId, id: r.id, status: r.status, netAmount: r.netAmount },
        data: {
          amount,
          netAmount: amount,
          otBaseKind: "manual",
          otRateLabel: `${(r.otRateLabel ?? "").split(" · แก้ยอดโดย")[0]} · แก้ยอดโดย ${byName}${note ? ` (${note})` : ""}`.replace(/^ · /, ""),
        },
      });
      if (res.count === 0) return false;
      await insertEvent(tx, orgId, {
        requestId: r.id,
        byUserId: session.userId,
        byName,
        action: "edit",
        summary: `แก้ยอด OT ${baht(r.netAmount)} → ${baht(amount)}${note ? ` · ${note}` : ""}`,
      });
      return true;
    });
    if (!saved) return { error: "ใบนี้เพิ่งเปลี่ยน — รีเฟรชแล้วลองใหม่" };
    refresh(r.id);
    return { ok: true };
  } catch (error) {
    return fail(error);
  }
}

/**
 * "หักคืนแล้ว" — คนที่ยังไม่มีในระบบ (พิมพ์ชื่อในใบเบิก) ยืมเงินไป · HR หักจากค่าแรง/เงินเดือนที่จ่ายเงินสดเองแล้วบันทึกที่นี่ (ผู้ใช้ 2/12/2569)
 * คนในระบบไม่ใช้ปุ่มนี้: คนงาน = บัญชีค่าแรงหักเอง · พนักงาน = หักในงวดเงินเดือน
 */
export async function recordRepaymentAction(input: { requestId: string; amount: number; repaidOn: string; note?: string }): Promise<Result> {
  try {
    const session = await guard();
    const orgId = session.orgId;
    if (!hasPermission(session, REQ_PERMS.pay)) return { error: "เฉพาะคนที่จ่ายเงินได้ (HR)" };
    const amount = round2(Number(input.amount));
    if (!Number.isFinite(amount) || amount <= 0) return { error: "ใส่ยอดที่หักคืน" };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.repaidOn) || input.repaidOn > bangkokToday()) return { error: "วันที่หักคืนไม่ถูกต้อง" };
    const note = (input.note ?? "").trim().slice(0, 200);
    const byName = await nameOf(session.userId);
    const res = await withRequestsTenant(orgId, async (tx) => {
      const r = await loadOne(tx, orgId, input.requestId);
      if (!r) return "missing" as const;
      if (!isUnlinkedPerson(r)) return "linked" as const;
      const left = unlinkedBorrowLeft(r);
      if (left <= 0.005) return "none" as const;
      if (amount > left + 0.005) return { over: left };
      await tx.moneyRepayment.create({ data: { orgId, requestId: r.id, amount, repaidOn: dateOnly(input.repaidOn), note, byUserId: session.userId, byName } });
      const rest = round2(left - amount);
      await insertEvent(tx, orgId, { requestId: r.id, byUserId: session.userId, byName, action: "repay", summary: `หักคืน ${baht(amount)} (${thaiDate(input.repaidOn)})${note ? ` · ${note}` : ""} · ${rest > 0 ? `ค้างอีก ${baht(rest)}` : "คืนครบแล้ว"}` });
      return r;
    });
    if (res === "missing") return { error: "ไม่พบใบนี้" };
    if (res === "linked") return { error: "ใบนี้ผูกกับคนในระบบแล้ว — หักผ่านบัญชีค่าแรง/งวดเงินเดือน" };
    if (res === "none") return { error: "ใบนี้ไม่มียอดค้างคืน" };
    if ("over" in res) return { error: `หักได้ไม่เกินยอดค้าง ${baht(res.over)}` };
    refresh(res.id);
    revalidatePath("/requests/people");
    return { ok: true };
  } catch (error) {
    return fail(error);
  }
}

export async function voidRepaymentAction(input: { repaymentId: string }): Promise<Result> {
  try {
    const session = await guard();
    const orgId = session.orgId;
    if (!hasPermission(session, REQ_PERMS.pay)) return { error: "เฉพาะคนที่จ่ายเงินได้ (HR)" };
    const byName = await nameOf(session.userId);
    const res = await withRequestsTenant(orgId, async (tx) => {
      const x = await tx.moneyRepayment.findFirst({ where: { orgId, id: input.repaymentId, voidedAt: null } });
      if (!x) return null;
      const r = await loadOne(tx, orgId, x.requestId);
      if (!r || r.beneficiaryUserId) return null; // ผูกชื่อแล้ว = ยอดย้ายไปบัญชีคนนั้นแล้ว ห้ามแก้ย้อน
      await tx.moneyRepayment.update({ where: { id: x.id }, data: { voidedAt: new Date(), voidedByName: byName } });
      await insertEvent(tx, orgId, { requestId: r.id, byUserId: session.userId, byName, action: "repay_void", summary: `ยกเลิกหักคืน ${baht(Number(x.amount))} (${thaiDate(ymd(x.repaidOn))})` });
      return r;
    });
    if (!res) return { error: "ยกเลิกไม่ได้ (ไม่พบรายการ หรือใบนี้ผูกชื่อแล้ว)" };
    refresh(res.id);
    revalidatePath("/requests/people");
    return { ok: true };
  } catch (error) {
    return fail(error);
  }
}
