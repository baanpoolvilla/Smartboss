import "server-only";
import { parseGradeHistory, thresholdsForRound, type GradeHistoryEntry } from "@/lib/grade-thresholds";
import { workerUserIds } from "@/lib/worker-role";
import { WORKER_ROLE_CODE } from "@/modules/daily_worker/permissions";
import { prisma } from "@smartboss/database";
import {
  effectiveScorePeriodOf,
  scorePeriodCloseAt,
  scorePeriodRange,
  scorePeriodSystemCloseAt,
  type ScorePeriodConfig,
} from "@/lib/score-period";

/**
 * คะแนนผลงานรายบุคคล — ชั้นกลางที่ทุกโมดูลส่งเหตุการณ์มารวมกัน
 *
 * ทำไมต้องมี: ระบบนี้สร้างมาให้ผู้บริหารเห็นภาพรวมการทำงานของแต่ละคน
 * แต่งานของคน ๆ หนึ่งกระจายอยู่หลายโมดูล — งานในบอร์ด Kanban, ใบแจ้งซ่อม
 * ที่รับผิดชอบ, การมาสาย ถ้าแต่ละโมดูลเก็บคะแนนของตัวเองแยกกัน จะไม่มีที่ไหน
 * ตอบได้ว่า "เดือนนี้คนนี้เป็นอย่างไร"
 *
 * เก็บเป็น "เหตุการณ์" ไม่ใช่ "ยอดสะสม" — คะแนนรวมคำนวณใหม่ได้เสมอ ย้อนดูที่มา
 * ได้ทุกแต้ม และแก้ย้อนหลังได้เมื่อกฎเปลี่ยน
 *
 * ⚠ ตัวเลขทุกตัวที่ใช้ตัดสินว่า "ดีหรือไม่ดี" อยู่ในการตั้งค่ารายบริษัท
 * (core.performance_settings) ค่าใน DEFAULT_* ด้านล่างเป็นแค่ค่าเริ่มต้น
 * สำหรับบริษัทที่ยังไม่เคยตั้ง — **ห้ามอ่านค่าเหล่านี้ไปใช้ตรง ๆ ในโค้ดอื่น**
 * ให้เรียก loadPerformanceSettings(orgId) เสมอ
 */

/** โมดูลต้นทางของเหตุการณ์ */
export type PerformanceSource = "report_task" | "maintenance" | "workforce";

/** ชนิดเหตุการณ์ที่ระบบรู้จัก + ป้ายภาษาไทย (ป้ายไม่ใช่ค่าตั้งค่า) */
export const PERFORMANCE_CATEGORIES = {
  // ── งานในบอร์ด (report_task) ──
  task_late: "ส่งงานเลยกำหนด",
  task_manual_dock: "หักคะแนนโดยหัวหน้า",
  report_missed: "ไม่ส่งรายงาน",
  report_late: "ส่งรายงานสาย",

  // ── งานซ่อมบำรุง (maintenance) ──
  workorder_overdue: "ใบงานเกินกำหนด",
  pm_missed: "ไม่ทำบำรุงรักษาตามรอบ",
  expense_overdue: "บันทึกค่าใช้จ่ายเลยกำหนด",
  po_overdue: "งาน PR/PO เกินกำหนด",

  // ── ลงเวลา (workforce) ──
  attendance_late: "มาสาย",
  attendance_absent: "ขาดงาน",
} as const;

export type PerformanceCategory = keyof typeof PERFORMANCE_CATEGORIES;

/** ค่าเริ่มต้นสำหรับบริษัทที่ยังไม่เคยตั้งค่า — ติดลบ = หัก */
export const DEFAULT_RULE_POINTS: Record<PerformanceCategory, number> = {
  task_late: -3,
  task_manual_dock: 0, // คะแนนมาจากที่หัวหน้ากรอกเอง
  report_missed: -2,
  report_late: -1,
  workorder_overdue: -3,
  pm_missed: -1,
  expense_overdue: -3, // ไม่มีช่องตั้งแยก — ตอนหักใช้ค่าของ workorder_overdue (data/cron.ts)
  po_overdue: -3, // ไม่มีช่องตั้งแยก — ตอนหักใช้ค่าของ workorder_overdue (ผู้ใช้ 4/12/2569 "หักเหมือนงาน")
  attendance_late: -1,
  attendance_absent: -5,
};

export const DEFAULT_GRADE_THRESHOLDS: Record<string, number> = {
  A: 90,
  B: 80,
  C: 70,
  D: 60,
};

/*
 * ตรึงไว้ไม่ให้ตั้งค่าต่อบริษัท (ตามคำขอ — สองตัวนี้ถูกเอาออกจากหน้าตั้งค่า)
 * ต่างจากตัวเลขอื่นในไฟล์นี้ตรงที่ไม่มีบริบทให้แต่ละบริษัทอยากได้ค่าต่างกัน:
 *
 *   ABSENCE_THRESHOLD_MINUTES — เส้นแบ่งระหว่าง "สาย" กับ "ขาดงาน" ของวันหนึ่ง
 *   ATTENDANCE_LOOKBACK_DAYS  — cron ย้อนดูข้อมูลกี่วันย้อนหลังในแต่ละรอบ
 *     (ไม่ใช่กติกาตัดสิน แค่ขอบเขตที่ cron มองย้อนกลับไป)
 */
export const ABSENCE_THRESHOLD_MINUTES = 240;
export const ATTENDANCE_LOOKBACK_DAYS = 45;

export interface PerformanceSettings {
  enabled: boolean;
  baseScore: number;
  lateThresholdMinutes: number;
  pmGraceDays: number;
  workOrderGraceDays: number;
  /** เหตุการณ์ก่อนวันนี้ไม่ถูกบันทึกและไม่ถูกนับ — null = นับทั้งหมด */
  scoringStartDate: Date | null;
  /** PM แบบนับรอบเริ่มวันนี้ — null = PM แบบเดิม (ดู modules/maintenance/lib/pm-rounds.ts) */
  pmRoundsFrom: Date | null;
  /** PM แบบนับรอบ: เปิดใบงานก่อนครบกำหนดกี่วัน */
  pmLeadDays: number;
  /** สแกนแค่ครั้งเดียว (ลืมสแกนเข้าหรือออก) นับเป็นขาดงานไหม */
  missingPunchCountsAsAbsent: boolean;
  rulePoints: Record<PerformanceCategory, number>;
  /** เรียงจากคะแนนสูงไปต่ำแล้ว — ตัวแรกที่ผ่านคือเกรดที่ได้ */
  gradeThresholds: [string, number][];
  /** เกณฑ์ชุดเก่าของรอบที่ผ่านมา (lib/grade-thresholds.ts) — ว่าง = ทุกรอบใช้ gradeThresholds */
  gradeHistory: GradeHistoryEntry[];
}

/*
 * lateThresholdMinutes = 0 โดยตั้งใจ — ไม่ใช่ "ไม่ผ่อนผันการมาสาย"
 *
 * late_minutes ที่ได้จากฝั่ง workforce **หักเวลาผ่อนผันของกะออกให้แล้ว**
 * (นโยบายลงเวลาโหมด GRACE: late_minutes = เวลาเข้าจริง − เวลาเข้ากะ − ผ่อนผัน
 * ดู packages/workforce/attendance-engine/src/calculate.ts computeLate)
 * เข้างาน 08:16 โดยกะเริ่ม 08:00 ผ่อนผัน 15 นาที ⇒ late_minutes = 1
 *
 * เดิมค่านี้เป็น 15 ทำให้ผ่อนผันซ้อนสองชั้น (15 ของกะ + 15 ของคะแนน = 30 นาที)
 * ใครเข้างานก่อน 08:30 จึงไม่เคยถูกหักคะแนนเลยแม้ระบบลงเวลาจะบันทึกว่า "มาสาย"
 * ไปแล้วก็ตาม — ค่านี้คือ "ผ่อนผันเพิ่มจากของกะอีกกี่นาที" ปกติต้องเป็น 0
 */
const FALLBACK: PerformanceSettings = {
  enabled: true,
  baseScore: 100,
  lateThresholdMinutes: 0,
  pmGraceDays: 0,
  workOrderGraceDays: 0,
  scoringStartDate: null,
  pmRoundsFrom: null,
  pmLeadDays: 14,
  missingPunchCountsAsAbsent: false,
  rulePoints: DEFAULT_RULE_POINTS,
  gradeThresholds: Object.entries(DEFAULT_GRADE_THRESHOLDS).sort((a, b) => b[1] - a[1]),
  gradeHistory: [],
};

function toNumberMap(value: unknown): Record<string, number> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (typeof v === "number" && Number.isFinite(v)) out[k] = v;
  }
  return out;
}

/**
 * การตั้งค่าของบริษัท — ไม่เคยตั้ง = ใช้ค่าเริ่มต้น
 *
 * rulePoints ที่บันทึกไว้จะ **ทับเฉพาะคีย์ที่ระบุ** เหตุการณ์ชนิดใหม่ที่เพิ่ม
 * ทีหลังจึงใช้ค่าเริ่มต้นได้ทันทีโดยไม่ต้องให้ทุกบริษัทมาตั้งใหม่
 */
export async function loadPerformanceSettings(orgId: string): Promise<PerformanceSettings> {
  const row = await prisma.performanceSetting.findUnique({ where: { orgId } });
  if (!row) return FALLBACK;

  const overrides = toNumberMap(row.rulePoints);
  const grades = toNumberMap(row.gradeThresholds);

  return {
    enabled: row.enabled,
    baseScore: row.baseScore,
    lateThresholdMinutes: row.lateThresholdMinutes,
    pmGraceDays: row.pmGraceDays,
    workOrderGraceDays: row.workOrderGraceDays,
    scoringStartDate: row.scoringStartDate,
    pmRoundsFrom: row.pmRoundsFrom,
    pmLeadDays: row.pmLeadDays,
    missingPunchCountsAsAbsent: row.missingPunchCountsAsAbsent,
    rulePoints: { ...DEFAULT_RULE_POINTS, ...overrides } as Record<
      PerformanceCategory,
      number
    >,
    gradeThresholds:
      Object.keys(grades).length > 0
        ? Object.entries(grades).sort((a, b) => b[1] - a[1])
        : FALLBACK.gradeThresholds,
    gradeHistory: parseGradeHistory(row.gradeThresholdHistory),
  };
}

/** โหลดการตั้งค่าของหลายบริษัทพร้อมกัน — ใช้ใน cron ที่วิ่งข้ามบริษัท */
export async function loadPerformanceSettingsMap(
  orgIds: string[]
): Promise<Map<string, PerformanceSettings>> {
  const rows = await prisma.performanceSetting.findMany({
    where: { orgId: { in: orgIds } },
  });
  const byOrg = new Map<string, PerformanceSettings>();
  for (const orgId of orgIds) byOrg.set(orgId, FALLBACK);

  for (const row of rows) {
    const overrides = toNumberMap(row.rulePoints);
    const grades = toNumberMap(row.gradeThresholds);
    byOrg.set(row.orgId, {
      enabled: row.enabled,
      baseScore: row.baseScore,
      lateThresholdMinutes: row.lateThresholdMinutes,
      pmGraceDays: row.pmGraceDays,
      workOrderGraceDays: row.workOrderGraceDays,
      scoringStartDate: row.scoringStartDate,
      pmRoundsFrom: row.pmRoundsFrom,
      pmLeadDays: row.pmLeadDays,
      missingPunchCountsAsAbsent: row.missingPunchCountsAsAbsent,
      rulePoints: { ...DEFAULT_RULE_POINTS, ...overrides } as Record<
        PerformanceCategory,
        number
      >,
      gradeThresholds:
        Object.keys(grades).length > 0
          ? Object.entries(grades).sort((a, b) => b[1] - a[1])
          : FALLBACK.gradeThresholds,
      gradeHistory: parseGradeHistory(row.gradeThresholdHistory),
    });
  }
  return byOrg;
}

export interface PerformanceEventInput {
  orgId: string;
  /** core.users.id */
  userId: string;
  source: PerformanceSource;
  category: PerformanceCategory;
  occurredAt: Date;
  /** ไม่ระบุ = ใช้คะแนนตามการตั้งค่าของบริษัทนั้น */
  points?: number;
  /** ต้นเรื่อง เช่น work_order / pm_schedule / task — ใช้กันหักซ้ำ */
  refType?: string;
  refId?: string;
  note?: string;
  /** มีค่า = คนกดหักเอง, ไม่ระบุ = ระบบคำนวณเอง */
  createdBy?: string;
}

/**
 * บันทึกเหตุการณ์ — เรียกซ้ำด้วยต้นเรื่องเดิมได้ ไม่หักซ้ำ
 *
 * ตัวกวาดงานเลยกำหนดรันทุก 60 วินาที ถ้าไม่กันซ้ำ ใบงานใบเดียวจะโดนหักทุกนาที
 * unique (orgId, source, category, refType, refId) เป็นตัวกัน — เหตุการณ์ที่ไม่มี
 * ต้นเรื่อง (หักมือ) มี refId เป็น null จึงบันทึกซ้ำได้ตามต้องการ
 *
 * ข้ามบริษัทที่ปิดระบบคะแนนไว้ (settings.enabled = false)
 */
export async function recordPerformanceEvents(
  events: PerformanceEventInput[]
): Promise<number> {
  if (events.length === 0) return 0;

  const settingsByOrg = await loadPerformanceSettingsMap([
    ...new Set(events.map((e) => e.orgId)),
  ]);
  // คนงาน (บทบาท WORKER) ไม่คิดคะแนนทุกเรื่อง — จุดเดียวที่เกือบทุกแหล่งผ่าน (lib/worker-role.ts)
  // การคืนคะแนนยังผ่านได้ (คืนของที่หักไว้ก่อนเป็นคนงาน)
  const workers = await workerUserIds(events.filter((e) => !isReversalEvent(e)).map((e) => e.userId));

  const rows = events
    .filter((e) => {
      // การคืนคะแนน (…_undo / …_correction) ต้องผ่านเสมอ — มันลงวันเดียวกับรายการที่หักไป
      // ถ้ารายการนั้นอยู่ก่อนวันเริ่มนับ (ตั้งวันเริ่มนับทีหลัง) หรือบริษัทปิดระบบคะแนนไว้
      // แล้วกรองทิ้ง = หักค้างตลอดไป คืนไม่ได้ (กติกาเดียวกับคำร้องขอแก้ไขคะแนน)
      if (isReversalEvent(e)) return true;
      if (workers.has(e.userId)) return false;
      const st = settingsByOrg.get(e.orgId);
      if (st?.enabled === false) return false;
      // จุดเดียวที่ทุก cron/โมดูลผ่าน — กันทั้ง cron ลงเวลาที่ย้อนดู 45 วัน และ sweep
      // งานที่ส่งเหตุการณ์ของงานเก่าซ้ำทุกครั้งที่มีงานเปลี่ยน ไม่ให้เก็บช่วงก่อนวันเริ่มนับกลับมา
      return !(st?.scoringStartDate && e.occurredAt < st.scoringStartDate);
    })
    .map((e) => ({
      orgId: e.orgId,
      userId: e.userId,
      source: e.source,
      category: e.category,
      points: e.points ?? settingsByOrg.get(e.orgId)!.rulePoints[e.category],
      occurredAt: e.occurredAt,
      refType: e.refType ?? null,
      refId: e.refId ?? null,
      note: e.note ?? null,
      createdBy: e.createdBy ?? null,
    }));

  if (rows.length === 0) return 0;
  const result = await prisma.performanceEvent.createMany({
    data: rows,
    skipDuplicates: true,
  });
  return result.count;
}

/**
 * ลบเหตุการณ์ที่ระบบบันทึกเองตามต้นเรื่อง — ใช้ตอนที่การหักอัตโนมัติกลายเป็น
 * ไม่ถูกต้อง (เช่น เลื่อนกำหนดส่งก่อนครบกำหนด) ไม่แตะรายการที่คนกดหักเอง
 */
export async function revokePerformanceEvents(input: {
  orgId: string;
  source: string;
  category: string;
  refType: string;
  refIds: string[];
}): Promise<number> {
  if (input.refIds.length === 0) return 0;
  const where = {
    orgId: input.orgId,
    source: input.source,
    category: input.category,
    refType: input.refType,
    refId: { in: input.refIds },
    createdBy: null,
  };
  const gone = await prisma.performanceEvent.findMany({ where, select: { refId: true } });
  const result = await prisma.performanceEvent.deleteMany({ where });
  // ของเดิมหายไปแล้ว ⇒ การคืนคะแนนของมัน (<refType>_undo — คำขอแก้คะแนนที่อนุมัติ / เจ้าของระบบยกเลิก)
  // ต้องหายตาม ไม่งั้นได้ +คะแนนลอย ๆ (คืนสองรอบ) · คำขอที่ยังค้างของรายการนี้ปิดไปเลย
  const goneRefIds = gone.map((g) => g.refId).filter((x): x is string => !!x);
  if (goneRefIds.length > 0) {
    await prisma.performanceEvent.deleteMany({
      where: {
        orgId: input.orgId,
        source: input.source,
        category: input.category,
        refType: `${input.refType}_undo`,
        refId: { in: goneRefIds },
      },
    });
    const { closePendingScoreRequests } = await import("@/lib/score-request-store");
    await closePendingScoreRequests(
      input.orgId,
      goneRefIds.map((refId) => ({ category: input.category, refId })),
      "ระบบคืนคะแนนให้แล้ว (เลื่อนกำหนดส่งทัน / ปิดงานทันกำหนด)"
    );
  }
  return result.count;
}

/** บันทึกเหตุการณ์เดียว */
export async function recordPerformanceEvent(input: PerformanceEventInput): Promise<void> {
  await recordPerformanceEvents([input]);
}

/*
 * การยกเลิก/คืนคะแนนไม่ลบเหตุการณ์เดิม แต่ออกเหตุการณ์ใหม่ที่แต้มหักล้างกัน:
 *   "<refType>_undo"          refId เดียวกับของเดิม (สติกเกอร์, รอบรายงาน)
 *   "attendance_day_correction" refId = id ของเหตุการณ์เดิม
 * แต้มรวมถูกอยู่แล้วเพราะบวกลบกันเอง แต่ "จำนวนครั้ง" ต้องไม่นับทั้งคู่ — ไม่งั้นโดนหัก 1 ครั้ง
 * แล้วยกเลิก ขึ้นเป็น "2 ครั้ง 0 คะแนน" (เจอจริง: "มาสาย 2 · 0")
 */
type ReversibleEvent = { id: string; userId: string; category: string; refType: string | null; refId: string | null };

/** เหตุการณ์นี้เป็นตัวยกเลิก/คืนคะแนนของอีกรายการหรือเปล่า */
export function isReversalEvent(e: { refType?: string | null }): boolean {
  return Boolean(e.refType && (e.refType.endsWith("_undo") || e.refType.endsWith("_correction")));
}

/** แถวแสดงผลของสติกเกอร์ที่ "ให้" คะแนน (task_manual_dock ที่เป็นบวก) — ไม่ใช่หมวดที่บันทึกจริง */
export const MANUAL_BONUS_ROW = "task_manual_bonus";

/**
 * หมวดสำหรับแสดงผล — สติกเกอร์ของหัวหน้าเก็บหมวดเดียว (task_manual_dock) ทั้ง + และ − เดิมรวมเป็นแถว
 * "หักคะแนนโดยหัวหน้า" แถวเดียว ได้ +1 ก็ขึ้นว่า "หัก 1" / ได้ +1 โดน −1 ขึ้น "หัก 0 ×2" ⇒ แยกตามเครื่องหมาย
 * รายการยกเลิกมีเครื่องหมายกลับกับของเดิม จึงดูเครื่องหมายของเดิม (−points) ให้ไปอยู่แถวเดียวกัน
 */
export function displayCategory(e: { category: string; points: unknown; refType?: string | null }): string {
  if (e.category !== "task_manual_dock") return e.category;
  const p = Number(e.points);
  return (isReversalEvent(e) ? -p : p) > 0 ? MANUAL_BONUS_ROW : e.category;
}

export function categoryLabel(category: string): string {
  if (category === MANUAL_BONUS_ROW) return "หัวหน้าให้คะแนนเพิ่ม";
  return PERFORMANCE_CATEGORIES[category as PerformanceCategory] ?? category;
}

/** คืนตัวเช็คว่ารายการไหน "ถูกยกเลิกไปแล้ว" จากเหตุการณ์ชุดเดียวกัน */
//
// ⚠ จับคู่ต้องรวมหมวด (category) ด้วย — รอบรายงานเดียวกันมีได้ทั้ง "ไม่ส่ง" และ "ส่งสาย"
// ใต้ refId เดียวกัน แล้ว sweep ของรายงานคืนคะแนนทีละหมวด (reports/sweep/route.ts
// "บันทึกคะแนนซ้ำสองสถานะ") · เดิมไม่ดูหมวด ⇒ คืน "ส่งสาย" แล้วฝั่ง "ไม่ส่ง" ถูกขีดฆ่าตามไปด้วย
// ขึ้น "0 ครั้ง −2" ทั้งที่ −2 นั้นยังหักอยู่จริง
export function reversedChecker(events: ReversibleEvent[]): (e: ReversibleEvent) => boolean {
  const keys = new Set<string>();
  for (const e of events) {
    if (!e.refType || !e.refId) continue;
    if (e.refType.endsWith("_undo")) keys.add(`${e.userId}|${e.category}|${e.refType.slice(0, -"_undo".length)}|${e.refId}`);
    else if (e.refType.endsWith("_correction")) keys.add(`${e.userId}|${e.category}|id|${e.refId}`);
  }
  return (e) =>
    keys.has(`${e.userId}|${e.category}|id|${e.id}`) ||
    Boolean(e.refType && e.refId && keys.has(`${e.userId}|${e.category}|${e.refType}|${e.refId}`));
}

/**
 * "สาย" −1 ชั่วคราวที่กลายเป็น "ไม่ส่ง" −2 ของรอบเดียวกัน: เลยรอบส่งยังไม่ส่ง หัก −1 ไว้ก่อน พอเลยเวลาปิดรับ
 * ระบบคืน +1 แล้วหัก −2 แทน — เป็นการเปลี่ยนสถานะ ไม่ใช่ "ได้คะแนนคืน" จึงไม่แสดงให้งง
 * (ผู้ใช้ 4/11/2569 "สายต้องเปลี่ยนเป็นไม่ส่ง ทำไมมี 2 อัน") · คะแนนรวมไม่เปลี่ยน: −1 กับ +1 หักล้างกันอยู่แล้ว
 * ประวัติยังอยู่ครบในฐานข้อมูล · ต้องเห็นครบทั้งสามรายการในชุดเดียวกันถึงซ่อน
 */
export function supersededLateReportIds(
  events: { id: string; userId: string; category: string; refType: string | null; refId: string | null }[],
): Set<string> {
  const key = (e: { userId: string; refId: string | null }) => `${e.userId}|${e.refId}`;
  const lateDock = new Map<string, string>();
  const lateUndo = new Map<string, string>();
  const missed = new Set<string>();
  for (const e of events) {
    if (!e.refId) continue;
    if (e.category === "report_missed" && e.refType === "report_round") missed.add(key(e));
    if (e.category === "report_late" && e.refType === "report_round") lateDock.set(key(e), e.id);
    if (e.category === "report_late" && e.refType === "report_round_undo") lateUndo.set(key(e), e.id);
  }
  const out = new Set<string>();
  for (const [k, dockId] of lateDock) {
    const undoId = lateUndo.get(k);
    if (undoId && missed.has(k)) {
      out.add(dockId);
      out.add(undoId);
    }
  }
  return out;
}

/** ตัด "สาย" ที่กลายเป็น "ไม่ส่ง" ออกจากรายการที่แสดง (supersededLateReportIds) */
export function withoutSupersededLateReports<
  T extends { id: string; userId: string; category: string; refType: string | null; refId: string | null },
>(events: T[]): T[] {
  const hidden = supersededLateReportIds(events);
  return hidden.size === 0 ? events : events.filter((e) => !hidden.has(e.id));
}

export interface UserScorecard {
  userId: string;
  name: string;
  email: string;
  /** คะแนนรวมในช่วงที่ขอ (เริ่มจาก baseScore ของบริษัท แล้วบวก/ลบตามเหตุการณ์) */
  score: number;
  grade: string;
  bySource: Record<PerformanceSource, number>;
  /** แยกตามชนิดเหตุการณ์ — ไว้บอกว่าเสียคะแนนเพราะอะไรมากสุด · count = ครั้งที่โดนจริง ไม่รวมที่ยกเลิกแล้ว */
  byCategory: { category: string; label: string; points: number; count: number }[];
  /** จำนวนครั้งที่โดนจริง (ไม่รวมที่ยกเลิก/คืนคะแนนแล้ว และไม่นับตัวรายการยกเลิกเอง) */
  eventCount: number;
  /** หมวดที่โดนหักแล้วได้คืนในรอบนี้ — byCategory ซ่อนหมวดที่คืนครบ (0 ครั้ง 0 คะแนน) จึงแยกไว้ให้ตารางบอกว่าคืนอะไร */
  refunds: { category: string; label: string; count: number }[];
}

/**
 * วันของเหตุการณ์ตามปฏิทินไทย (YYYY-MM-DD) — ใช้แสดงผล
 *
 * occurredAt มีสองแบบในระบบ: ลงเวลาเก็บเที่ยงคืน UTC ของวันทำงาน, รายงานเก็บเที่ยงคืน
 * **เวลาไทย** (= 17:00 UTC ของวันก่อน) เดิมหน้าเว็บใช้ toISOString().slice(0, 10) ⇒
 * คะแนนรายงานทุกรายการโชว์ "เร็วไปหนึ่งวัน" (เจอจริง: −2 ของวันที่ 26 ขึ้นเป็นวันที่ 25
 * ทั้งที่วันที่ 25 ส่งครบ) อ่านเป็นวันไทยได้ถูกทั้งสองแบบ
 */
export function eventDay(at: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(at);
}

/** การตั้งค่าที่ gradeThresholds เป็นเกณฑ์ของรอบ `month` (รอบที่ผ่านมาอาจเป็นชุดเก่า) */
export function settingsForRound(settings: PerformanceSettings, month: string): PerformanceSettings {
  const t = thresholdsForRound(settings.gradeThresholds, settings.gradeHistory, month);
  return t === settings.gradeThresholds ? settings : { ...settings, gradeThresholds: t };
}

/** เกรดจากคะแนนตามเกณฑ์ของบริษัท — ต่ำกว่าเกณฑ์สุดท้ายได้ F */
export function gradeOf(score: number, thresholds: [string, number][]): string {
  for (const [grade, min] of thresholds) {
    if (score >= min) return grade;
  }
  return "F";
}

/**
 * สีของเกรดคิดจาก "อันดับ" ไม่ใช่ชื่อ — บริษัทตั้งชื่อเกรดเองได้ (A/B/C หรือ
 * ดีมาก/ดี/พอใช้) ถ้าผูกสีกับตัวอักษรตายตัว เกรดที่ตั้งชื่อเองจะไม่มีสี
 */
export function gradeColor(grade: string, order: string[]): string {
  const i = order.indexOf(grade);
  if (i === -1) return "var(--tone-danger)"; // ต่ำกว่าทุกเกณฑ์
  const ratio = order.length <= 1 ? 0 : i / (order.length - 1);
  if (ratio <= 0.34) return "var(--tone-ok)";
  if (ratio <= 0.67) return "var(--tone-warn)";
  return "var(--tone-danger)";
}

/**
 * รายการของรอบ `month` — เกิดในรอบนี้ และบันทึกก่อนรอบปิด (ล็อกแล้วจบ ไม่แก้ — effectiveScorePeriodOf)
 */
function periodEventsWhere(config: ScorePeriodConfig, month: string, scoringStartDate: Date | null) {
  const { from, to } = scorePeriodRange(config, month);
  const start = scoringStartDate && scoringStartDate > from ? scoringStartDate : from;
  return {
    occurredAt: { gte: start, lte: to },
    // คน: ก่อน 23:59 ของวันตัดรอบ · ระบบ: ถึงเวลาพร้อมใช้ (scorePeriodReadyAt — 00:30 หรือหลังกะดึกหักเสร็จ)
    OR: [
      { createdAt: { lt: scorePeriodCloseAt(config, month) } },
      { createdBy: null, createdAt: { lt: scorePeriodSystemCloseAt(config, month) } },
    ],
  };
}

/** คะแนนทุกคนของรอบเกรด `month` (ล็อกหลังรอบปิด — ดู effectiveScorePeriodOf) */
export function buildPeriodScorecards(orgId: string, config: ScorePeriodConfig, month: string) {
  const { from, to } = scorePeriodRange(config, month);
  return buildScorecards(orgId, from, to, { config, month });
}

/** รายการคะแนนของคนหนึ่งในรอบเกรด `month` — ชุดเดียวกับที่ buildPeriodScorecards นับ */
export async function listUserPeriodEvents(orgId: string, userId: string, config: ScorePeriodConfig, month: string, limit = 1000) {
  const settings = await loadPerformanceSettings(orgId);
  return prisma.performanceEvent.findMany({
    where: { orgId, userId, ...periodEventsWhere(config, month, settings.scoringStartDate) },
    orderBy: { occurredAt: "desc" },
    take: limit,
  });
}

/**
 * สรุปคะแนนของทุกคนในบริษัทตามช่วงเวลา — ใช้ในหน้าภาพรวมของผู้บริหาร
 *
 * รวมคนที่ยังไม่มีเหตุการณ์เลยด้วย (คะแนนเต็ม) ไม่งั้นคนที่ทำงานเรียบร้อย
 * จะหายไปจากรายงาน เหลือแต่คนที่มีปัญหา
 */
export async function buildScorecards(
  orgId: string,
  from: Date,
  to: Date,
  /** รอบเกรด (score-period.ts) — ใส่มา = นับเฉพาะที่บันทึกก่อนรอบปิด (ล็อกแล้วจบ) */
  period?: { config: ScorePeriodConfig; month: string },
): Promise<{ settings: PerformanceSettings; cards: UserScorecard[] }> {
  const loaded = await loadPerformanceSettings(orgId);
  // รอบที่ผ่านมาใช้เกณฑ์ของรอบนั้น (เปลี่ยนเกณฑ์แล้วเกรดเก่าไม่เปลี่ยนตาม) — ผู้เรียกที่ใช้ settings.gradeThresholds ได้ชุดของรอบนี้
  const settings = period ? settingsForRound(loaded, period.month) : loaded;
  const start =
    settings.scoringStartDate && settings.scoringStartDate > from ? settings.scoringStartDate : from;
  const select = {
    id: true, userId: true, source: true, category: true, points: true, refType: true, refId: true, occurredAt: true, createdAt: true,
  } as const;
  const [users, rawEvents] = await Promise.all([
    prisma.user.findMany({
      // คนงาน (WORKER) ไม่คิดคะแนน ไม่ขึ้นในหน้าคะแนน/เกรด/ค่าคอม (โมดูลคนงานรายวัน)
      where: { orgId, isActive: true, NOT: { roles: { some: { role: { code: WORKER_ROLE_CODE } } } } },
      select: { id: true, name: true, email: true },
      orderBy: { name: "asc" },
    }),
    prisma.performanceEvent.findMany({
      where: period ? { orgId, ...periodEventsWhere(period.config, period.month, settings.scoringStartDate) } : { orgId, occurredAt: { gte: start, lte: to } },
      select,
    }),
  ]);
  const events = rawEvents;
  const isReversed = reversedChecker(events);
  const superseded = supersededLateReportIds(events);

  const byUser = new Map<string, UserScorecard>();
  for (const u of users) {
    byUser.set(u.id, {
      userId: u.id,
      name: u.name,
      email: u.email,
      score: settings.baseScore,
      grade: gradeOf(settings.baseScore, settings.gradeThresholds),
      bySource: { report_task: 0, maintenance: 0, workforce: 0 },
      byCategory: [],
      eventCount: 0,
      refunds: [],
    });
  }

  const catTotals = new Map<string, Map<string, { points: number; count: number }>>();
  const refundTotals = new Map<string, Map<string, number>>();

  for (const e of events) {
    const card = byUser.get(e.userId);
    if (!card) continue; // ผู้ใช้ถูกปิดใช้งาน/ลบไปแล้ว — ไม่แสดงในรายงาน

    const points = Number(e.points);
    const counts = !isReversalEvent(e) && !isReversed(e);
    card.score += points;
    if (counts) card.eventCount += 1;
    if (e.source in card.bySource) {
      card.bySource[e.source as PerformanceSource] += points;
    }

    if (!catTotals.has(e.userId)) catTotals.set(e.userId, new Map());
    const cats = catTotals.get(e.userId)!;
    const row = displayCategory(e);
    const prev = cats.get(row) ?? { points: 0, count: 0 };
    cats.set(row, { points: prev.points + points, count: prev.count + (counts ? 1 : 0) });

    if (!isReversalEvent(e) && isReversed(e) && !superseded.has(e.id)) {
      if (!refundTotals.has(e.userId)) refundTotals.set(e.userId, new Map());
      const r = refundTotals.get(e.userId)!;
      r.set(displayCategory(e), (r.get(displayCategory(e)) ?? 0) + 1);
    }
  }

  for (const [userId, cats] of refundTotals) {
    const card = byUser.get(userId);
    if (!card) continue;
    card.refunds = [...cats.entries()].map(([category, count]) => ({
      category,
      label: categoryLabel(category),
      count,
    }));
  }

  for (const [userId, cats] of catTotals) {
    const card = byUser.get(userId);
    if (!card) continue;
    card.byCategory = [...cats.entries()]
      .map(([category, v]) => ({
        category,
        label: categoryLabel(category),
        points: v.points,
        count: v.count,
      }))
      // โดนแล้วยกเลิกหมดทั้งหมวด (0 ครั้ง 0 คะแนน) — ไม่ต้องโชว์ให้งง
      .filter((row) => row.count !== 0 || row.points !== 0)
      // เรียงจากที่เสียคะแนนมากสุดขึ้นก่อน — เป็นสิ่งที่ผู้บริหารอยากเห็นก่อน
      .sort((a, b) => a.points - b.points);
  }

  for (const card of byUser.values()) {
    card.grade = gradeOf(card.score, settings.gradeThresholds);
  }

  return {
    settings,
    cards: [...byUser.values()].sort((a, b) => a.score - b.score),
  };
}

/**
 * เหตุการณ์ของคนหนึ่งคน — ใช้ในหน้ารายละเอียด
 *
 * ไม่ระบุ from/to = ล่าสุดเท่าที่ limit อนุญาต (หน้าโปรไฟล์พนักงาน) ระบุมาเมื่อ
 * ต้องการเฉพาะเหตุการณ์ที่ประกอบเป็นคะแนนของเดือนใดเดือนหนึ่ง (หน้าผลงานรายคน
 * ที่แยกดูทีละเดือน) — ให้ตรงกับช่วงเดียวกับที่ buildScorecards ใช้คิดคะแนน
 * เดือนนั้นเป๊ะ ๆ ไม่งั้นรายการที่เห็นกับยอดรวมที่โชว์จะไม่ตรงกัน
 */
export async function listUserEvents(
  orgId: string,
  userId: string,
  opts: { limit?: number; from?: Date; to?: Date } = {},
) {
  return prisma.performanceEvent.findMany({
    where: {
      orgId,
      userId,
      ...(opts.from || opts.to
        ? {
            occurredAt: {
              ...(opts.from ? { gte: opts.from } : {}),
              ...(opts.to ? { lte: opts.to } : {}),
            },
          }
        : {}),
    },
    orderBy: { occurredAt: "desc" },
    take: opts.limit ?? 100,
  });
}

/**
 * คะแนน/เกรดรายเดือนย้อนหลังของคนคนเดียว (หน้า "คะแนนของฉัน") — คิดแบบเดียวกับ
 * buildScorecards ทุกอย่าง (baseScore + ผลรวม points ของเดือนนั้น, ตัดที่ scoringStartDate)
 * แต่ดึงเหตุการณ์ของคนเดียวรวดเดียวทั้งช่วง ไม่ต้องคิดทั้งบริษัททีละเดือน
 *
 * `months` = รายการ YYYY-MM ของรอบเกรด (ตัดรอบวันที่ 25 — score-period.ts) · รอบที่จบก่อน
 * scoringStartDate ได้ score = null (ยังไม่เริ่มนับคะแนน — ไม่ใช่ "คะแนนเต็ม")
 */
export async function buildUserMonthlyScores(
  orgId: string,
  userId: string,
  months: string[],
  period: ScorePeriodConfig,
): Promise<{ month: string; score: number | null; grade: string | null; eventCount: number }[]> {
  if (months.length === 0) return [];
  const settings = await loadPerformanceSettings(orgId);
  const bounds = (m: string) => scorePeriodRange(period, m);
  const sorted = [...months].sort();
  const from = bounds(sorted[0]!).from;
  const to = bounds(sorted[sorted.length - 1]!).to;
  const start = settings.scoringStartDate && settings.scoringStartDate > from ? settings.scoringStartDate : from;
  const events = await prisma.performanceEvent.findMany({
    // รายการที่บันทึกหลังรอบของมันปิดไม่นับ (effectiveScorePeriodOf → null)
    where: { orgId, userId, occurredAt: { gte: start, lte: to } },
    select: { id: true, userId: true, category: true, occurredAt: true, createdAt: true, createdBy: true, points: true, refType: true, refId: true },
  });
  const isReversed = reversedChecker(events);

  const sum = new Map<string, { points: number; count: number }>();
  for (const e of events) {
    const key = effectiveScorePeriodOf(period, e.occurredAt, e.createdAt, e.createdBy);
    if (key === null) continue;
    const cur = sum.get(key) ?? { points: 0, count: 0 };
    cur.points += Number(e.points);
    if (!isReversalEvent(e) && !isReversed(e)) cur.count += 1;
    sum.set(key, cur);
  }

  return months.map((month) => {
    if (settings.scoringStartDate && bounds(month).to < settings.scoringStartDate) {
      return { month, score: null, grade: null, eventCount: 0 };
    }
    const s = sum.get(month) ?? { points: 0, count: 0 };
    const score = settings.baseScore + s.points;
    return { month, score, grade: gradeOf(score, thresholdsForRound(settings.gradeThresholds, settings.gradeHistory, month)), eventCount: s.count };
  });
}
