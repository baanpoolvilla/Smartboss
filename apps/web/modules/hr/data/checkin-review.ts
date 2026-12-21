import "server-only";
import { withWorkforceTenant } from "@/modules/report_task/lib/db/workforce-calendar";

export interface RiskAssessment {
  id: string;
  raw_time_event_id: string | null;
  employment_id: string;
  decision: string;
  risk_flags: string[];
  score: number;
  details: Record<string, unknown> | null;
  created_at: string;
}

/**
 * อ่านผลตรวจจากฐานข้อมูลตรง — ทางสำรองเมื่อ API ไม่ยอม (GET /attendance-risk-assessments ต้องยืนยันตัวตน 2 ชั้น
 * ที่ Smartboss ยังไม่มี ⇒ เดิมหน้านี้ขึ้น "ไม่มีสิทธิ์" กับทุกคน 29/10/2569) · เอาแค่เวลา/พิกัด/ธง ไม่มีรูป
 * สิทธิ์คุมด้วย HR_PERMS.employeeManage ของหน้า (HrPage) เหมือนเดิม
 */
export async function assessmentsFromDb(orgId: string, decision: string, unreviewedOnly: boolean): Promise<{ items: RiskAssessment[] }> {
  const rows = await withWorkforceTenant(orgId, (tx) =>
    tx.$queryRaw<
      { id: string; raw_time_event_id: string | null; employment_id: string; decision: string; risk_flags: string[]; score: number; details: Record<string, unknown> | null; created_at: Date }[]
    >`
      SELECT ra.id::text, ra.raw_time_event_id::text, ra.employment_id::text, ra.decision, ra.risk_flags, ra.score, ra.details, ra.created_at
      FROM workforce.mobile_risk_assessments ra
      WHERE ra.decision = ${decision} AND (${!unreviewedOnly} OR ra.reviewed_at IS NULL)
      ORDER BY ra.created_at DESC
      LIMIT 100
    `
  );
  return { items: rows.map((r) => ({ ...r, created_at: new Date(r.created_at).toISOString() })) };
}

export interface MobilePunch {
  assessmentId: string;
  employmentId: string;
  intent: string;
  at: string;
  reviewOutcome: string | null;
}

/** เข้า/ออกจากมือถือห่างกันไม่เกินกี่นาที = น่าจะกดซ้ำ (เคส Nok 30/10/2569: เข้า 06:48:26 ออก 06:48:29) */
export const DUPLICATE_MINUTES = 5;

/**
 * กดซ้ำติดกัน 7 วันล่าสุด — ระบบไม่ติดธงให้ (GPS ผ่าน = ACCEPTED เฉย ๆ) เลยไม่เคยขึ้นในรายการผิดปกติ
 * จับคู่ เข้า/ออก ของคนเดียวกันที่ห่างกัน ≤ DUPLICATE_MINUTES แล้วแสดงทุกครั้งที่กดในวันนั้นของคนนั้น
 * ให้ HR เลือกเองว่าอันไหนไม่นับ (เคส Nok ต้องไม่นับ 2 อัน: ออก 06:48 และเข้า 07:56 ที่กดซ้ำทีหลัง)
 */
export async function duplicateTapDays(orgId: string): Promise<{ employmentId: string; day: string; punches: MobilePunch[] }[]> {
  const rows = await withWorkforceTenant(orgId, (tx) =>
    tx.$queryRaw<{ assessment_id: string; employment_id: string; event_intent: string; captured_at: Date; review_outcome: string | null }[]>`
      SELECT ra.id::text AS assessment_id, e.employment_id::text, e.event_intent, e.captured_at, ra.review_outcome
      FROM workforce.raw_time_events e
      JOIN workforce.mobile_risk_assessments ra ON ra.raw_time_event_id = e.id
      WHERE e.source_type = 'MOBILE_APP'
        AND e.employment_id IS NOT NULL
        AND e.event_intent IN ('CLOCK_IN', 'CLOCK_OUT', 'AUTO')
        AND e.captured_at >= now() - interval '7 days'
      ORDER BY e.employment_id, e.captured_at
    `
  );
  const dayOf = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(d);
  const groups = new Map<string, MobilePunch[]>();
  for (const r of rows) {
    const key = `${r.employment_id}|${dayOf(new Date(r.captured_at))}`;
    const list = groups.get(key) ?? [];
    list.push({ assessmentId: r.assessment_id, employmentId: r.employment_id, intent: r.event_intent, at: new Date(r.captured_at).toISOString(), reviewOutcome: r.review_outcome });
    groups.set(key, list);
  }
  const out: { employmentId: string; day: string; punches: MobilePunch[] }[] = [];
  for (const [key, punches] of groups) {
    // นับคู่จากทุกครั้ง (รวมที่ไม่นับไปแล้ว) — กล่องค้างจนจัดการครบทุกครั้งของวันนั้น เพราะบางวันต้องไม่นับมากกว่า 1 อัน
    // (Nok: ไม่นับออก 06:48 แล้ว ยังต้องไม่นับเข้า 07:56 ที่กดซ้ำทีหลัง) · อันที่เก็บไว้ กด "ปกติ" = ปิดเรื่อง
    const hasPair = punches.some((p, i) => i > 0 && new Date(p.at).getTime() - new Date(punches[i - 1]!.at).getTime() <= DUPLICATE_MINUTES * 60_000);
    if (!hasPair || punches.every((p) => p.reviewOutcome !== null)) continue;
    const [employmentId, day] = key.split("|") as [string, string];
    out.push({ employmentId, day, punches });
  }
  return out.sort((a, b) => b.day.localeCompare(a.day));
}

