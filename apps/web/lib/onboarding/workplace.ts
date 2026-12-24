import "server-only";
import { WorkforceError, WorkforceUnavailableError, wfFetch, type Paged } from "@/modules/hr/lib/api";
import { MONTHLY_DAY_OFF, STANDARD_LEAVE_TYPES } from "@/modules/hr/lib/standard-leave-types";
import { syncUserToWorkforce } from "@/modules/admin/data/user-guards";
import { mergeOnboarding, selfSignupState } from "./state";
import { oneAtATime, registerWholeTeam, workforceCompanyId } from "./team-register";
import { bangkokToday, isHm, minutesOf, splitName } from "./work-rules";
import { prisma } from "@smartboss/database";
import { tidyThaiMarks } from "@/modules/shared-text/tidy-thai";

/**
 * ตั้งที่ทำงาน + เวลาทำงานในหน้าเดียว (23/12/2569 — บริษัทที่สมัครเอง) แทนการสร้าง นโยบาย → กะ → ประเภทลา → สถานที่ → ผูกกะ ทีละหน้า
 * ใช้ API และสิทธิ์เดียวกับหน้าตั้งค่าบุคคลเดิมทุกตัว · บันทึกซ้ำ = แก้ของเดิม ไม่สร้างชุดที่สอง
 */
export interface WorkplaceInput {
  name: string;
  latitude: number;
  longitude: number;
  radius: number;
  start: string;
  end: string;
  /** null = แต่ละคนหยุดไม่ตรงกัน */
  daysOff: number[] | null;
  meClock: boolean;
  /** นามสกุลของคนที่กรอก — ถามเฉพาะคนที่ลงเวลาด้วยและตอนสมัครใส่ชื่อคำเดียว */
  myLastName?: string;
}

export class SetupError extends Error {}

export function checkWorkplace(i: WorkplaceInput): string | null {
  if (!i.name.trim()) return "ใส่ชื่อที่ทำงาน";
  if (!Number.isFinite(i.latitude) || !Number.isFinite(i.longitude) || Math.abs(i.latitude) > 90 || Math.abs(i.longitude) > 180) return "ปักหมุดที่ทำงานบนแผนที่ก่อน";
  if (!Number.isInteger(i.radius) || i.radius < 30 || i.radius > 2000) return "ระยะที่ลงเวลาได้ต้องอยู่ระหว่าง 30 ถึง 2,000 เมตร";
  if (!isHm(i.start) || !isHm(i.end)) return "ใส่เวลาเข้างานและเลิกงาน";
  if (i.start === i.end) return "เวลาเข้างานกับเลิกงานต้องไม่ใช่เวลาเดียวกัน";
  const length = (minutesOf(i.end) - minutesOf(i.start) + 1440) % 1440;
  if (length > 16 * 60) return "เวลาทำงานยาวเกิน 16 ชั่วโมง ตรวจเวลาเข้าและเลิกอีกครั้ง";
  if (i.daysOff !== null) {
    if (i.daysOff.length === 0) return "เลือกวันหยุดประจำสัปดาห์อย่างน้อย 1 วัน หรือเลือก \"แต่ละคนหยุดไม่ตรงกัน\"";
    if (i.daysOff.length > 6 || i.daysOff.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) return "ต้องมีวันทำงานอย่างน้อย 1 วันต่อสัปดาห์";
  }
  return null;
}

const nextCode = (prefix: string, existing: { code?: string }[]): string => {
  const used = new Set(existing.map((e) => (e.code ?? "").toUpperCase()));
  let n = 1;
  while (used.has(`${prefix}${String(n).padStart(2, "0")}`)) n += 1;
  return `${prefix}${String(n).padStart(2, "0")}`;
};

type Shift = { id: string; code: string; start_minutes: number; end_minutes: number; rest_day: boolean; status: string };

/** คืนจำนวนคนที่ยังให้เวลาทำงานไม่ได้ */
export async function saveWorkplace(orgId: string, userId: string, input: WorkplaceInput): Promise<{ failed: number }> {
  const bad = checkWorkplace(input);
  if (bad) throw new SetupError(bad);
  return oneAtATime(orgId, async () => {
    const ctx = await selfSignupState(orgId);
    if (!ctx) throw new SetupError("หน้านี้ใช้ได้เฉพาะบริษัทที่สมัครใช้งานเอง");
    // เจ้าของที่สมัครไว้ก่อนมีหน้านี้ยังไม่มีสิทธิ์ตั้งสถานที่ — ได้ตรงนี้
    await syncUserToWorkforce(userId, orgId, userId);
    try {
      const companyId = await workforceCompanyId(orgId);
      if (!companyId) throw new SetupError("ระบบบุคคลของบริษัทนี้ยังไม่พร้อม ลองใหม่อีกครั้งใน 1 นาที");
      const work = ctx.state.work ?? {};
      const today = bangkokToday();

      const place = { name: input.name.trim().slice(0, 120), latitude: input.latitude, longitude: input.longitude, radius_m: input.radius };
      if (work.siteId) await wfFetch(`/sites/${work.siteId}`, { method: "PATCH", body: place });
      else {
        const sites = await wfFetch<Paged<{ code: string }>>("/sites");
        const site = await wfFetch<{ id: string }>("/sites", { method: "POST", body: { company_id: companyId, code: nextCode("SITE", sites.items), time_zone: "Asia/Bangkok", ...place } });
        // จำไว้ทันที — ขั้นถัดไปล้มแล้วกดบันทึกใหม่ ไม่ได้สถานที่ซ้ำ
        await mergeOnboarding(orgId, "work", { siteId: site.id });
      }

      const policies = await wfFetch<Paged<{ code: string }>>("/work-policies");
      if (policies.items.length === 0) {
        await wfFetch("/work-policies", {
          method: "POST",
          body: { company_id: companyId, code: "POLICY01", name: "เวลาทำงานปกติ", late_mode: "GRACE", grace_minutes: 5, ot_requires_approval: true, effective_from: today },
        });
      }

      const shifts = (await wfFetch<Paged<Shift>>("/shifts")).items;
      const from = minutesOf(input.start);
      const overnight = minutesOf(input.end) <= from;
      const to = minutesOf(input.end) + (overnight ? 1440 : 0);
      const addShift = async (body: Record<string, unknown>, prefix: string) => {
        const row = await wfFetch<{ id: string; code: string }>("/shifts", { method: "POST", body: { company_id: companyId, code: nextCode(prefix, shifts), ...body } });
        return row.id;
      };
      const shiftId =
        shifts.find((s) => !s.rest_day && s.status === "ACTIVE" && s.start_minutes === from && s.end_minutes === to)?.id ??
        (await addShift({ name: `เวลาทำงานปกติ ${input.start}–${input.end}`, start: input.start, end: input.end, crosses_midnight: overnight }, "SHIFT"));
      const restShiftId =
        input.daysOff === null
          ? null
          : (shifts.find((s) => s.rest_day && s.status === "ACTIVE")?.id ?? (await addShift({ name: "วันหยุดประจำสัปดาห์", start: "00:00", end: "00:00", rest_day: true }, "OFF")));

      await setLeaveTypes(companyId, input.daysOff === null, today);

      const lastName = input.meClock ? tidyThaiMarks((input.myLastName ?? "").trim()).slice(0, 100) : "";
      if (lastName) await saveMyLastName(orgId, userId, lastName);
      await mergeOnboarding(orgId, "clock", { [userId]: input.meClock });
      await mergeOnboarding(orgId, "work", { shiftId, restShiftId, start: input.start, end: input.end, daysOff: input.daysOff ?? [], done: true });
      const changed = work.done && (work.shiftId !== shiftId || String([...(work.daysOff ?? [])].sort()) !== String([...(input.daysOff ?? [])].sort()));
      return { failed: (await registerWholeTeam(orgId, changed ? work.shiftId : undefined)).length };
    } catch (error) {
      if (error instanceof WorkforceUnavailableError) throw new SetupError("ระบบบุคคลไม่พร้อมใช้งานชั่วคราว ลองกดบันทึกใหม่อีกครั้ง");
      if (error instanceof WorkforceError) {
        console.error("[onboarding] workplace save failed", error.problem);
        throw new SetupError(error.status === 403 ? "บัญชีนี้ไม่มีสิทธิ์ตั้งสถานที่ทำงาน ให้เจ้าของบริษัทเป็นคนตั้ง" : "บันทึกไม่สำเร็จ ลองกดบันทึกใหม่อีกครั้ง");
      }
      throw error;
    }
  });
}

/** เติมนามสกุลให้คนที่ชื่อในระบบมีคำเดียว — ใช้ทั้งชื่อบัญชีและตอนขึ้นทะเบียน */
async function saveMyLastName(orgId: string, userId: string, lastName: string): Promise<void> {
  const user = await prisma.user.findFirst({ where: { orgId, id: userId }, select: { id: true, name: true } });
  if (!user || splitName(user.name).lastName) return;
  await prisma.user.update({ where: { id: user.id }, data: { name: `${user.name.trim()} ${lastName}` } });
}

type LeaveType = { id: string; code: string; name: string; request_count?: number; archived?: boolean };

/**
 * ประเภทลาชุดมาตรฐาน — "วันหยุดประจำเดือน" (เลือกวันหยุดเองเดือนละ 6 วัน) มีเฉพาะบริษัทที่แต่ละคนหยุดไม่ตรงกัน
 * มีวันหยุดประจำสัปดาห์แล้วยังให้ชุดนี้ด้วย = ได้วันหยุดสองชุด · เคยใช้ลงวันหยุดไปแล้วไม่ลบให้
 */
async function setLeaveTypes(companyId: string, ownDays: boolean, today: string): Promise<void> {
  const all = (await wfFetch<Paged<LeaveType>>("/leave-types?include_archived=true")).items;
  const live = all.filter((t) => !t.archived);
  const wanted = STANDARD_LEAVE_TYPES.filter((t) => (t.name === MONTHLY_DAY_OFF ? ownDays : live.length === 0) && !live.some((l) => l.name.trim() === t.name));
  const codes: { code: string }[] = [...all];
  for (const t of wanted) {
    const code = nextCode("LEAVE", codes);
    codes.push({ code });
    await wfFetch("/leave-types", {
      method: "POST",
      body: { company_id: companyId, code, name: t.name, paid: t.paid, unit: "DAY", quota_minutes_per_year: 0, allow_negative: true, auto_approve: t.autoApprove, monthly_quota_days: t.monthlyDays, effective_from: today },
    });
  }
  const extra = ownDays ? undefined : live.find((l) => l.name.trim() === MONTHLY_DAY_OFF);
  if (extra && !extra.request_count && live.length > 1) await wfFetch(`/leave-types/${extra.id}/archive`, { method: "POST", body: { merge_into: null } });
}
