import "server-only";
import { prisma } from "@smartboss/database";
import { withActor } from "@/lib/audit-actor";
import { buildPeriodScorecards } from "@/lib/performance";
import { bangkokDay, scorePeriodRange } from "@/lib/score-period";
import { wfTry, type Employment, type Paged, type Person } from "@/modules/hr/lib/api";
import {
  commissionGradeOrder,
  formatSatang,
  isCommissionEligible,
  parseBahtToSatang,
  parseGradeValue,
  parseGradeWeight,
  resolveGradeValues,
  resolveGradeWeights,
  formatExact,
  parseGradeShare,
  parseTierScore,
  splitCommissionPool,
  splitGradeTier,
  toCommissionMethod,
  type CommissionEligibility,
  type CommissionFor,
  type CommissionMethod,
  type CommissionSplit,
  type GradeTierSplit,
} from "./commission";
import { loadScorePeriodConfig } from "@/lib/score-period-config";
import { isNewHire } from "@/modules/salary/lib/probation";
import { insertEvent, withSalaryTenant } from "@/modules/salary/lib/db";

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

export interface CommissionMonth {
  month: string;
  pool: { satang: number; note: string | null; updatedAt: Date } | null;
  /** เรียงจากเกรดดีสุด ต่อท้ายด้วย F */
  gradeOrder: string[];
  weights: Record<string, number>;
  /** บริษัทเคยตั้งตัวคูณเองแล้วหรือยัง — ยัง = ใช้ค่าตั้งต้น */
  weightsCustomized: boolean;
  /** เกรดที่บริษัทตั้งตัวคูณไว้แล้วบางเกรด แต่เกรดนี้ยังไม่ได้ตั้ง (เช่นเพิ่งเพิ่มเกรดบวก) — ใช้ค่าตั้งต้นอยู่ */
  weightsUnsetGrades: string[];
  /** แบ่ง Pool เฉพาะคนที่ได้ค่าคอม (วิธี pool) */
  split: CommissionSplit;
  method: CommissionMethod;
  /** % หรือบาทต่อเกรด (วิธี percent/fixed) */
  values: Record<string, number>;
  eligibility: CommissionEligibility;
  /** พนักงานใหม่ในรายชื่อเดือนนี้ (เริ่มงานตั้งแต่ probation_from) — ตั้งต้นไม่ได้ค่าคอมจนกว่า HR เอาติ๊กออก */
  newHireUserIds: string[];
  /** ทุกคนที่มีเกรดเดือนนั้น พร้อมว่าได้ค่าคอมไหม */
  members: { userId: string; name: string; email: string; grade: string; score: number; departmentId: string | null; eligible: boolean }[];
  departments: { id: string; name: string }[];
  /**
   * registry = เฉพาะคนในทะเบียนพนักงานที่ทำงานอยู่ในเดือนนั้น
   * all-users = อ่านทะเบียนไม่ได้ (ไม่มีสิทธิ์/ระบบบุคคลล่ม) จึงนับผู้ใช้ที่เปิดใช้งานทุกคน
   */
  registry: "registry" | "all-users";
  /** วิธี grade_tier: % ก้อน Grade */
  gradeShare: number;
  /** คะแนน Tier ที่บันทึกของเดือนนี้ (ไม่มีคีย์ = ยังไม่ใส่) */
  tierScores: Record<string, number>;
  /** วิธี grade_tier: ผลแบ่งของเดือนนี้ (เฉพาะคนที่ได้ค่าคอม) */
  gradeTier: GradeTierSplit;
}

/** { userId: number } จาก JSON — ทิ้งค่าที่ไม่ใช่ตัวเลข ≥ 0 */
function toTierScores(value: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(toObject(value))) {
    if (typeof v === "number" && Number.isFinite(v) && v >= 0) out[k] = v;
  }
  return out;
}

/** อ่านทุกหน้าของรายการ — ทะเบียนเกิน 200 คนต้องไม่ถูกตัดทิ้งเงียบ ๆ */
async function fetchAll<T>(path: string): Promise<T[] | null> {
  const items: T[] = [];
  let cursor: string | null | undefined;
  for (let page = 0; page < 50; page += 1) {
    const sep = path.includes("?") ? "&" : "?";
    const url = `${path}${sep}limit=200${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
    const res = await wfTry<Paged<T>>(url);
    if (res === null) return null;
    items.push(...res.items);
    cursor = res.next_cursor;
    if (!cursor) break;
  }
  return items;
}

/**
 * อีเมลของพนักงานที่ทำงานอยู่ในรอบเกรดนั้น (เริ่มงานก่อนวันตัดรอบ และไม่พ้นสภาพก่อนวันเริ่มรอบ)
 * เดิมใช้เดือนปฏิทิน ⇒ คนเริ่มงาน 27 ต.ค. (หลังรอบเกรด ต.ค. ปิด) ได้เกรดเต็มและหาร Pool ต.ค. ด้วย ทั้งที่ไม่อยู่ในงวดเงินเดือนนั้น
 * คะแนนผูกกับ core.users ส่วนทะเบียนอยู่ฝั่ง workforce — จับคู่ด้วยอีเมลแบบเดียวกับหน้าทะเบียน
 */
async function employedEmails(first: string, last: string): Promise<Map<string, string> | null> {
  const [employments, people] = await Promise.all([
    fetchAll<Employment>("/employments"),
    fetchAll<Person>("/people"),
  ]);
  if (employments === null || people === null) return null;

  const personIds = new Set(
    employments
      .filter((e) => e.hired_on <= last && (e.terminated_on === null || e.terminated_on >= first))
      .map((e) => e.person_id),
  );
  // อีเมล → วันเริ่มงาน (ของการจ้างที่อยู่ในรอบ — เช็กพนักงานใหม่ยังไม่ผ่านโปร)
  const hiredBy = new Map<string, string>();
  for (const e of employments) {
    if (!(e.hired_on <= last && (e.terminated_on === null || e.terminated_on >= first))) continue;
    const prev = hiredBy.get(e.person_id);
    if (!prev || e.hired_on > prev) hiredBy.set(e.person_id, e.hired_on);
  }
  return new Map(
    people
      .filter((p) => p.email !== null && personIds.has(p.id))
      .map((p) => [p.email!.toLowerCase(), hiredBy.get(p.id) ?? ""] as const),
  );
}

function toObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export async function loadCommissionMonth(
  orgId: string,
  month: string,
  /** อีเมลพนักงานของรอบ — ค่าเริ่มต้นอ่านผ่าน API ระบบบุคคลด้วย token ของคนที่เปิดหน้า · งานเบื้องหลังส่งตัวอ่านจากฐานมาแทน */
  readEmployed: (first: string, last: string) => Promise<Map<string, string> | null> = employedEmails,
): Promise<CommissionMonth> {
  // เกรดของค่าคอม = รอบเกรดเดียวกับหน้าคะแนน (ตัดวันที่ 25 — score-period.ts)
  const period = await loadScorePeriodConfig(orgId);
  const range = scorePeriodRange(period, month);
  const [scores, setting, pool, emails, departments] = await Promise.all([
    buildPeriodScorecards(orgId, period, month),
    prisma.commissionSetting.findUnique({ where: { orgId } }),
    prisma.commissionPool.findUnique({ where: { orgId_month: { orgId, month } } }),
    readEmployed(bangkokDay(range.from), bangkokDay(range.to)),
    prisma.department.findMany({ where: { orgId }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);

  const gradeNames = scores.settings.gradeThresholds.map(([grade]) => grade);
  const saved = toObject(setting?.gradeWeights);
  const weights = resolveGradeWeights(gradeNames, saved);

  const method = toCommissionMethod(setting?.method);
  const order = commissionGradeOrder(gradeNames);
  // ค่าแยกตามวิธี ({ percent: {...}, fixed: {...} }) — สลับวิธีไปมาแล้วตัวเลขไม่ปนกัน (3,000 บาท ไม่กลายเป็น 3,000%)
  const values = resolveGradeValues(order, toObject(toObject(setting?.gradeValues)[method]), method);
  const cards = scores.cards.filter((c) => emails === null || emails.has(c.email.toLowerCase()));
  // พนักงานใหม่ (ผู้ใช้ 30/10/2569): ตั้งต้น "ไม่ให้ค่าคอม (ยังไม่ผ่านโปร)" จนกว่า HR เอาติ๊กออก (= probation_passed_user_ids)
  const probationFrom = setting?.probationFrom ? setting.probationFrom.toISOString().slice(0, 10) : null;
  const passed = new Set(setting?.probationPassedUserIds ?? []);
  const newHireUserIds = emails === null ? [] : cards.filter((c) => isNewHire(emails.get(c.email.toLowerCase()), probationFrom)).map((c) => c.userId);
  const waiting = newHireUserIds.filter((id) => !passed.has(id));
  const eligibility: CommissionEligibility = {
    departmentIds: setting?.eligibleDepartmentIds ?? [],
    excludedUserIds: [...new Set([...(setting?.excludedUserIds ?? []), ...waiting])],
  };

  const deptOf = new Map(
    (await prisma.user.findMany({ where: { orgId, id: { in: cards.map((c) => c.userId) } }, select: { id: true, departmentId: true } })).map((u) => [u.id, u.departmentId]),
  );
  const all = cards.map((c) => {
    const departmentId = deptOf.get(c.userId) ?? null;
    return { userId: c.userId, name: c.name, email: c.email, grade: c.grade, score: c.score, departmentId, eligible: isCommissionEligible({ userId: c.userId, departmentId }, eligibility) };
  });
  const members = all.filter((m) => m.eligible).map(({ userId, name, email, grade, score }) => ({ userId, name, email, grade, score }));

  // แถวที่มีแต่คะแนน Tier (ยังไม่ใส่ยอด) = ยังไม่ใส่ยอดรวม เหมือนไม่มีแถว — คะแนน Tier ยังอ่านจากแถวนั้น
  const amountSet = pool !== null && pool.amount !== null;
  const poolSatang = amountSet ? Math.round(Number(pool.amount!.toString()) * 100) : 0;
  const gradeShare = setting ? Number(setting.gradeShare.toString()) : 70;
  const tierScores = toTierScores(pool?.tierScores);

  return {
    gradeShare,
    tierScores,
    gradeTier: splitGradeTier(poolSatang, gradeShare, members, weights, tierScores),
    month,
    pool: amountSet ? { satang: poolSatang, note: pool!.note, updatedAt: pool!.updatedAt } : null,
    gradeOrder: order,
    weights,
    weightsCustomized: Object.keys(saved).length > 0,
    weightsUnsetGrades: Object.keys(saved).length > 0 ? order.filter((g) => !(g in saved)) : [],
    split: splitCommissionPool(poolSatang, members, weights),
    method,
    values,
    eligibility,
    newHireUserIds,
    members: all,
    departments,
    registry: emails === null ? "all-users" : "registry",
  };
}

/**
 * ค่าคอมของคนหนึ่งในเดือนนั้นตามวิธีที่บริษัทเลือก — ใช้ทั้งแท็บค่าคอมและงวดเงินเดือน
 * null = ไม่ได้ (ไม่คิดจากเกรด · ไม่อยู่ในกลุ่มที่ได้ · เกรดได้ 0 · Pool ยังไม่ใส่)
 */
export function commissionForUser(data: CommissionMonth, userId: string, label: string): CommissionFor {
  const m = data.members.find((x) => x.userId === userId);
  if (!m || !m.eligible || data.method === "off") return null;
  if (data.method === "grade_tier") {
    const g = data.gradeTier;
    if (!data.pool) return { kind: "blocked", reason: `ยังไม่ได้ใส่ค่าคอมรวมของรอบ ${label} (ระบบบุคคล › การเงิน › ค่าคอม) — รอบนี้ไม่มีค่าคอมให้ใส่ 0` };
    if (g.poolSatang <= 0) return null;
    if (g.problems.length > 0) return { kind: "blocked", reason: `ค่าคอม ${label}: ${g.problems.join(" · ")}` };
    const s = g.shares.find((x) => x.userId === userId);
    if (!s || s.totalSatang <= 0) return null;
    const gradeTxt = `Grade ${s.grade} (${s.weight}) × ${formatSatang(g.gradePoolSatang)} ÷ ${g.totalGrade} = ${formatExact(s.gradeExact)}`;
    const tierTxt = `Tier ${s.tier} × ${formatSatang(g.tierPoolSatang)} ÷ ${g.totalTier} = ${formatExact(s.tierExact)}`;
    return {
      kind: "amount",
      satang: s.totalSatang,
      detail: `${gradeTxt} + ${tierTxt} · ยอดรวม ${label} ${formatSatang(g.poolSatang)} (Grade ${g.gradeShare}% / Tier ${Math.round((100 - g.gradeShare) * 100) / 100}%)`,
      parts: {
        grade: s.grade,
        gradeScore: s.weight,
        gradeExact: s.gradeExact,
        tier: s.tier ?? 0,
        tierExact: s.tierExact,
        gradePool: g.gradePoolSatang,
        tierPool: g.tierPoolSatang,
        totalGrade: g.totalGrade,
        totalTier: g.totalTier,
      },
    };
  }
  if (data.method === "pool") {
    const share = data.split.shares.find((x) => x.userId === userId);
    if (!data.pool || !share || share.amountSatang <= 0) return null;
    const unit = data.split.perUnitSatang !== null ? ` × ${formatSatang(Math.round(data.split.perUnitSatang))} บาทต่อหน่วย` : "";
    return { kind: "amount", satang: share.amountSatang, detail: `เกรด ${m.grade} (ตัวคูณ ${share.weight})${unit} · Pool ${label}` };
  }
  const v = data.values[m.grade] ?? 0;
  if (v <= 0) return null;
  if (data.method === "fixed") return { kind: "amount", satang: Math.round(v * 100), detail: `เกรด ${m.grade} ได้ ${formatSatang(Math.round(v * 100))} บาท · เกรด ${label}` };
  return { kind: "percent", percent: v, detail: `เกรด ${m.grade} ได้ ${v}% ของเงินเดือน · เกรด ${label}` };
}

/* ═════════ ประวัติการแก้ค่าคอม → Log การบันทึกระบบบุคคล (ผู้ใช้ 27/11/2569) ═════════ */

type LogChange = { label: string; before: string | null; after: string | null };

const METHOD_LABEL: Record<string, string> = { pool: "แบ่ง Pool ตามเกรด", grade_tier: "Grade + Tier", percent: "% ของเงินเดือนตามเกรด", fixed: "บาทต่อคนตามเกรด", off: "ไม่คิดจากเกรด" };

function numText(v: unknown): string | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n.toLocaleString("th-TH", { maximumFractionDigits: 2 }) : String(v);
}

/** ค่าต่อคีย์ (เกรด/คน) ที่เปลี่ยน → แถวเดิม→ใหม่ */
function mapChanges(before: Record<string, unknown>, after: Record<string, unknown>, label: (k: string) => string): LogChange[] {
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])];
  return keys
    .filter((k) => numText(before[k]) !== numText(after[k]))
    .map((k) => ({ label: label(k), before: numText(before[k]), after: numText(after[k]) }));
}

/** เก็บที่ salary.events (action "commission") — การบันทึกค่าคอมไม่ล้มเพราะเก็บประวัติไม่ได้ */
async function logCommission(orgId: string, userId: string, summary: string, changes: LogChange[]): Promise<void> {
  if (changes.length === 0) return;
  try {
    const by = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
    await withSalaryTenant(orgId, (tx) => insertEvent(tx, orgId, { byUserId: userId, byName: by?.name ?? "—", action: "commission", summary, detail: { changes } }));
  } catch (error) {
    console.error("[commission] log", error);
  }
}

async function userNames(orgId: string, ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const rows = await prisma.user.findMany({ where: { orgId, id: { in: ids } }, select: { id: true, name: true } });
  return new Map(rows.map((u) => [u.id, u.name]));
}

/** ใส่/แก้ยอด Pool ของเดือน · ช่องยอดว่าง = ลบยอดของเดือนนั้น */
export async function saveCommissionPool(input: {
  orgId: string;
  userId: string;
  month: string;
  amount: string;
  note: string;
}): Promise<void> {
  if (!MONTH.test(input.month)) throw new Error("เดือนไม่ถูกต้อง");
  const prev = await prisma.commissionPool.findUnique({ where: { orgId_month: { orgId: input.orgId, month: input.month } }, select: { amount: true, note: true } });
  const logPool = (amount: string | null, note: string | null) =>
    logCommission(input.orgId, input.userId, `แก้ยอด Pool ค่าคอม เดือน ${input.month}`, [
      ...(numText(prev?.amount?.toString()) !== numText(amount) ? [{ label: "ยอด Pool (บาท)", before: numText(prev?.amount?.toString()), after: numText(amount) }] : []),
      ...((prev?.note ?? null) !== note ? [{ label: "หมายเหตุ", before: prev?.note ?? null, after: note }] : []),
    ]);

  if (input.amount.trim() === "") {
    // มีคะแนน Tier ค้างอยู่ (เคยใช้วิธี Grade + Tier) — ล้างแค่ยอด ไม่ลบคะแนนที่กรอกไว้
    const row = await prisma.commissionPool.findUnique({ where: { orgId_month: { orgId: input.orgId, month: input.month } }, select: { tierScores: true } });
    const hasTiers = !!row && typeof row.tierScores === "object" && row.tierScores !== null && Object.keys(row.tierScores).length > 0;
    if (hasTiers) await withActor(prisma.commissionPool.update({ where: { orgId_month: { orgId: input.orgId, month: input.month } }, data: { amount: null, note: null, updatedBy: input.userId } }));
    else await withActor(prisma.commissionPool.deleteMany({ where: { orgId: input.orgId, month: input.month } }));
    await logPool(null, null);
    return;
  }
  const satang = parseBahtToSatang(input.amount.trim());
  if (satang === null) {
    throw new Error("ยอด Pool ไม่ถูกต้อง — ใส่เป็นตัวเลข ทศนิยมไม่เกิน 2 ตำแหน่ง ไม่เกิน 99,999,999.99 บาท");
  }

  const data = {
    amount: (satang / 100).toFixed(2),
    note: input.note.trim().slice(0, 500) || null,
    updatedBy: input.userId,
  };
  await withActor(prisma.commissionPool.upsert({
    where: { orgId_month: { orgId: input.orgId, month: input.month } },
    update: data,
    create: { orgId: input.orgId, month: input.month, ...data },
  }));
  await logPool(data.amount, data.note);
}

/**
 * วิธี grade_tier: บันทึกยอดรวมประจำรอบ + คะแนน Tier รายคนพร้อมกัน (ฟอร์มเดียว)
 * ยอดรวมว่างได้ = ยังไม่รู้ยอด บันทึกแค่คะแนน Tier ไว้ก่อน (งวดเงินเดือนยังส่งไม่ได้จนกว่าจะใส่) · ไม่มีค่าคอม = 0
 * คะแนนว่าง = ยังไม่ใส่ (ระบบไม่ให้สรุปรอบจนกว่าจะครบ)
 * รับเฉพาะ id ผู้ใช้ของบริษัทนี้
 */
export async function saveCommissionRound(input: {
  orgId: string;
  userId: string;
  month: string;
  amount: string;
  note: string;
  tierUserIds: string[];
  tierValues: string[];
}): Promise<void> {
  if (!MONTH.test(input.month)) throw new Error("เดือนไม่ถูกต้อง");
  const amountRaw = input.amount.trim();
  const satang = amountRaw === "" ? null : parseBahtToSatang(amountRaw);
  if (amountRaw !== "" && satang === null) throw new Error("ยอดค่าคอมรวมไม่ถูกต้อง — ใส่ตัวเลข ทศนิยมไม่เกิน 2 ตำแหน่ง (รอบนี้ไม่มีค่าคอม ใส่ 0)");
  const known = new Set(
    (await prisma.user.findMany({ where: { orgId: input.orgId, id: { in: input.tierUserIds } }, select: { id: true } })).map((u) => u.id),
  );
  const tierScores: Record<string, number> = {};
  input.tierUserIds.forEach((id, i) => {
    if (!known.has(id)) return;
    const v = parseTierScore(input.tierValues[i] ?? "");
    if (v === null) throw new Error(`คะแนน Tier ช่องที่ ${i + 1} ไม่ถูกต้อง — ใส่ตัวเลขไม่ติดลบ ทศนิยมไม่เกิน 2 ตำแหน่ง`);
    if (v !== undefined) tierScores[id] = v;
  });
  const data = {
    amount: satang === null ? null : (satang / 100).toFixed(2),
    note: input.note.trim().slice(0, 500) || null,
    tierScores,
    updatedBy: input.userId,
  };
  const prev = await prisma.commissionPool.findUnique({ where: { orgId_month: { orgId: input.orgId, month: input.month } }, select: { amount: true, note: true, tierScores: true } });
  await withActor(prisma.commissionPool.upsert({
    where: { orgId_month: { orgId: input.orgId, month: input.month } },
    update: data,
    create: { orgId: input.orgId, month: input.month, ...data },
  }));
  const prevTiers = toObject(prev?.tierScores);
  const names = await userNames(input.orgId, [...new Set([...Object.keys(prevTiers), ...Object.keys(tierScores)])]);
  await logCommission(input.orgId, input.userId, `แก้ค่าคอมรอบ ${input.month} (ยอดรวม / คะแนน Tier)`, [
    ...(numText(prev?.amount?.toString()) !== numText(data.amount) ? [{ label: "ยอดค่าคอมรวม (บาท)", before: numText(prev?.amount?.toString()), after: numText(data.amount) }] : []),
    ...((prev?.note ?? null) !== data.note ? [{ label: "หมายเหตุ", before: prev?.note ?? null, after: data.note }] : []),
    ...mapChanges(prevTiers, tierScores, (id) => `คะแนน Tier · ${names.get(id) ?? id}`),
  ]);
}

/** วิธี grade_tier: % ก้อน Grade (ที่เหลือเป็นก้อน Tier) */
export async function saveCommissionGradeShare(input: { orgId: string; userId: string; gradeShare: string }): Promise<void> {
  const v = parseGradeShare(input.gradeShare);
  if (v === null) throw new Error("% ก้อน Grade ต้องเป็น 0–100");
  const prevShare = await prisma.commissionSetting.findUnique({ where: { orgId: input.orgId }, select: { gradeShare: true } });
  await logCommission(input.orgId, input.userId, "แก้ % ก้อน Grade ของค่าคอม", numText(prevShare?.gradeShare?.toString()) !== numText(v) ? [{ label: "% ก้อน Grade", before: numText(prevShare?.gradeShare?.toString()), after: numText(v) }] : []);
  await withActor(prisma.commissionSetting.upsert({
    where: { orgId: input.orgId },
    update: { gradeShare: v, updatedBy: input.userId },
    create: { orgId: input.orgId, gradeShare: v, updatedBy: input.userId },
  }));
}

/** บันทึกตัวคูณต่อเกรด — คู่ gradeName[i] กับ weight[i] จากฟอร์ม */
export async function saveCommissionWeights(input: {
  orgId: string;
  userId: string;
  grades: string[];
  weights: string[];
}): Promise<void> {
  const gradeWeights: Record<string, number> = {};
  input.grades.forEach((grade, i) => {
    const name = grade.trim();
    if (!name) return;
    const value = parseGradeWeight(input.weights[i] ?? "");
    if (value === null) {
      throw new Error(`ตัวคูณของเกรด ${name} ไม่ถูกต้อง — ใส่ 0 ถึง 100 ทศนิยมไม่เกิน 2 ตำแหน่ง`);
    }
    gradeWeights[name] = value;
  });

  const prevW = await prisma.commissionSetting.findUnique({ where: { orgId: input.orgId }, select: { gradeWeights: true } });
  await logCommission(input.orgId, input.userId, "แก้ตัวคูณค่าคอมต่อเกรด", mapChanges(toObject(prevW?.gradeWeights), gradeWeights, (g) => `ตัวคูณเกรด ${g}`));
  await withActor(prisma.commissionSetting.upsert({
    where: { orgId: input.orgId },
    update: { gradeWeights, updatedBy: input.userId },
    create: { orgId: input.orgId, gradeWeights, updatedBy: input.userId },
  }));
}

/** เลือกวิธีคิดค่าคอม */
export async function saveCommissionMethod(input: { orgId: string; userId: string; method: string }): Promise<void> {
  const method = toCommissionMethod(input.method);
  const prevM = await prisma.commissionSetting.findUnique({ where: { orgId: input.orgId }, select: { method: true } });
  const was = toCommissionMethod(prevM?.method);
  await logCommission(input.orgId, input.userId, "เปลี่ยนวิธีคิดค่าคอม", was !== method ? [{ label: "วิธีคิดค่าคอม", before: METHOD_LABEL[was] ?? was, after: METHOD_LABEL[method] ?? method }] : []);
  await withActor(prisma.commissionSetting.upsert({
    where: { orgId: input.orgId },
    update: { method, updatedBy: input.userId },
    create: { orgId: input.orgId, method, updatedBy: input.userId },
  }));
}

/** % หรือบาทต่อเกรด (วิธี percent/fixed) — คู่ gradeName[i] กับ value[i] จากฟอร์ม */
export async function saveCommissionValues(input: { orgId: string; userId: string; grades: string[]; values: string[] }): Promise<void> {
  const setting = await prisma.commissionSetting.findUnique({ where: { orgId: input.orgId }, select: { method: true, gradeValues: true } });
  const method = toCommissionMethod(setting?.method);
  const gradeValues: Record<string, number> = {};
  input.grades.forEach((grade, i) => {
    const name = grade.trim();
    if (!name) return;
    const value = parseGradeValue(input.values[i] ?? "", method);
    if (value === null) throw new Error(method === "percent" ? `% ของเกรด ${name} ไม่ถูกต้อง — ใส่ 0 ถึง 100` : `จำนวนเงินของเกรด ${name} ไม่ถูกต้อง`);
    gradeValues[name] = value;
  });
  const all = { ...toObject(setting?.gradeValues), [method]: gradeValues };
  await logCommission(input.orgId, input.userId, method === "percent" ? "แก้ค่าคอม % ของเงินเดือนต่อเกรด" : "แก้ค่าคอมบาทต่อคนต่อเกรด", mapChanges(toObject(toObject(setting?.gradeValues)[method]), gradeValues, (g) => `เกรด ${g}`));
  await withActor(prisma.commissionSetting.upsert({
    where: { orgId: input.orgId },
    update: { gradeValues: all, updatedBy: input.userId },
    create: { orgId: input.orgId, gradeValues: all, updatedBy: input.userId },
  }));
}

/** ใครได้ค่าคอม: แผนกที่ได้ (ว่าง = ทุกแผนก) + ยกเว้นรายคน — รับเฉพาะ id ของบริษัทนี้ */
export async function saveCommissionEligibility(input: { orgId: string; userId: string; departmentIds: string[]; excludedUserIds: string[]; newHireUserIds?: string[] }): Promise<void> {
  const [depts, users] = await Promise.all([
    prisma.department.findMany({ where: { orgId: input.orgId, id: { in: input.departmentIds } }, select: { id: true } }),
    prisma.user.findMany({ where: { orgId: input.orgId, id: { in: input.excludedUserIds } }, select: { id: true } }),
  ]);
  // พนักงานใหม่ที่แสดงในหน้า: ไม่ติ๊ก = ผ่านโปรแล้ว (ได้ค่าคอม) · ติ๊ก = ยังไม่ผ่าน · คนที่ไม่อยู่ในหน้านี้คงค่าเดิม
  const shownNew = new Set(input.newHireUserIds ?? []);
  const excluded = new Set(users.map((u) => u.id));
  const before = await prisma.commissionSetting.findUnique({ where: { orgId: input.orgId }, select: { probationPassedUserIds: true, eligibleDepartmentIds: true, excludedUserIds: true } });
  const probationPassedUserIds = [
    ...(before?.probationPassedUserIds ?? []).filter((id) => !shownNew.has(id)),
    ...[...shownNew].filter((id) => !excluded.has(id)),
  ];
  const data = { eligibleDepartmentIds: depts.map((d) => d.id), excludedUserIds: users.map((u) => u.id), probationPassedUserIds, updatedBy: input.userId };
  await withActor(prisma.commissionSetting.upsert({ where: { orgId: input.orgId }, update: data, create: { orgId: input.orgId, ...data } }));
  const names = await userNames(input.orgId, [...new Set([...(before?.excludedUserIds ?? []), ...data.excludedUserIds, ...(before?.probationPassedUserIds ?? []), ...probationPassedUserIds])]);
  const deptIds = [...new Set([...(before?.eligibleDepartmentIds ?? []), ...data.eligibleDepartmentIds])];
  const deptNames = new Map(
    deptIds.length === 0 ? [] : (await prisma.department.findMany({ where: { orgId: input.orgId, id: { in: deptIds } }, select: { id: true, name: true } })).map((d) => [d.id, d.name] as const),
  );
  const listText = (ids: string[], m: Map<string, string>, empty: string) => (ids.length === 0 ? empty : ids.map((id) => m.get(id) ?? id).join(", "));
  const same = (x: string[], y: string[]) => [...x].sort().join() === [...y].sort().join();
  const wasDepts = before?.eligibleDepartmentIds ?? [];
  const wasExcluded = before?.excludedUserIds ?? [];
  const wasPassed = before?.probationPassedUserIds ?? [];
  await logCommission(input.orgId, input.userId, "แก้คนที่ได้ค่าคอม", [
    ...(!same(wasDepts, data.eligibleDepartmentIds) ? [{ label: "แผนกที่ได้ค่าคอม", before: listText(wasDepts, deptNames, "ทุกแผนก"), after: listText(data.eligibleDepartmentIds, deptNames, "ทุกแผนก") }] : []),
    ...(!same(wasExcluded, data.excludedUserIds) ? [{ label: "ไม่ได้ค่าคอม (รายคน)", before: listText(wasExcluded, names, "—"), after: listText(data.excludedUserIds, names, "—") }] : []),
    ...(!same(wasPassed, probationPassedUserIds) ? [{ label: "ผ่านโปรแล้ว (ได้ค่าคอม)", before: listText(wasPassed, names, "—"), after: listText(probationPassedUserIds, names, "—") }] : []),
  ]);
}

/* ═════════ ค่าคอมต่อเกรด แก้พร้อมเกณฑ์เกรด (หน้าเกณฑ์คะแนน) ═════════ */

export interface GradeCommissionColumn {
  method: CommissionMethod;
  /** หัวคอลัมน์ในตารางเกรด */
  label: string;
  /** ค่าที่ใช้อยู่ของแต่ละเกรด (รวม F) — เกรดที่ยังไม่เคยตั้งได้ค่าตั้งต้นของระบบ */
  values: Record<string, number>;
  /** เกรดที่ยังไม่เคยบันทึกค่าไว้ */
  unset: string[];
}

/** ค่าคอมของแต่ละเกรดสำหรับตารางเกรด — วิธี "ไม่คิดจากเกรด" = null (ไม่มีคอลัมน์) */
export async function loadGradeCommissionColumn(orgId: string, gradeNames: string[]): Promise<GradeCommissionColumn | null> {
  const setting = await prisma.commissionSetting.findUnique({ where: { orgId } });
  const method = toCommissionMethod(setting?.method);
  if (method === "off") return null;
  const order = commissionGradeOrder(gradeNames);
  if (method === "pool" || method === "grade_tier") {
    const saved = toObject(setting?.gradeWeights);
    return { method, label: "ตัวคูณค่าคอม", values: resolveGradeWeights(gradeNames, saved), unset: order.filter((g) => !(g in saved)) };
  }
  const saved = toObject(toObject(setting?.gradeValues)[method]);
  return {
    method,
    label: method === "percent" ? "ค่าคอม % ของเงินเดือน" : "ค่าคอม บาทต่อคน",
    values: resolveGradeValues(order, saved, method),
    unset: order.filter((g) => !(g in saved)),
  };
}

/**
 * ตรวจค่าคอมต่อเกรดจากตารางเกรด — ผิดสักช่อง = throw ก่อนบันทึกอะไรเลย · คืน data สำหรับ commissionSetting
 * เก็บเฉพาะเกรดที่มีอยู่ตอนนี้ (เกรดที่ลบไปหายจากที่ตั้งไว้ด้วย)
 */
export async function buildGradeCommissionUpdate(orgId: string, entries: [string, string][]): Promise<{ gradeWeights: Record<string, number> } | { gradeValues: Record<string, unknown> } | null> {
  const setting = await prisma.commissionSetting.findUnique({ where: { orgId }, select: { method: true, gradeValues: true } });
  const method = toCommissionMethod(setting?.method);
  if (method === "off") return null;
  const out: Record<string, number> = {};
  for (const [grade, raw] of entries) {
    if (raw.trim() === "") throw new Error(`ยังไม่ได้ใส่ค่าคอมของเกรด ${grade}`);
    const v = method === "pool" || method === "grade_tier" ? parseGradeWeight(raw) : parseGradeValue(raw, method);
    if (v === null) {
      throw new Error(
        method === "pool" || method === "grade_tier"
          ? `ตัวคูณค่าคอมของเกรด ${grade} ไม่ถูกต้อง — ใส่ 0 ถึง 100 ทศนิยมไม่เกิน 2 ตำแหน่ง`
          : method === "percent"
            ? `% ค่าคอมของเกรด ${grade} ไม่ถูกต้อง — ใส่ 0 ถึง 100`
            : `จำนวนเงินค่าคอมของเกรด ${grade} ไม่ถูกต้อง`,
      );
    }
    out[grade] = v;
  }
  if (method === "pool" || method === "grade_tier") return { gradeWeights: out };
  return { gradeValues: { ...toObject(setting?.gradeValues), [method]: out } };
}
