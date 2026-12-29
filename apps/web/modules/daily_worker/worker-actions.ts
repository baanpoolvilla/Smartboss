"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import QRCode from "qrcode";
import { audit, hasPermission, requireOrg } from "@smartboss/auth";
import { prisma } from "@smartboss/database";

import { oneAtATime } from "@/lib/onboarding/team-register";
import { splitName } from "@/lib/onboarding/work-rules";
import { WorkforceError } from "@/modules/hr/lib/api";
import { HR_PERMS } from "@/modules/hr/permissions";
import { withWorkforceTenant } from "@/modules/report_task/lib/db/workforce-calendar";
import { assignShiftAction, savePayRateAction, setTimeEditAction } from "./actions";
import { bangkokToday, loadDay, loadMoney, loadMonth, readPayRates } from "./lib/data";
import { insertAudit, logDw, withDailyWorkerTenant } from "./lib/db";
import { TICK_REASON, tickTimes } from "./lib/tick";
import { makeWf } from "./lib/wf";
import {
  QR_MINUTES,
  WorkerError,
  closeWorkerLogin,
  createWorkerUser,
  deleteFingers,
  ensureWorkerEmployment,
  findWorker,
  issueWorkerQr,
  liveFingers,
  recordFingerConsent,
  needsFingerConsent,
  scanners,
  setWorkerChat,
  startFingerEnroll,
  workerOfEmployment,
  type NewWorker,
} from "./lib/worker-account";
import { DW_PERMS } from "./permissions";
import { setPlaceMembersDb } from "./lib/places-db";

/** งานของคนงานที่ไม่มีอีเมล (23/12/2569): เพิ่ม · QR เข้าแชท · ลงนิ้ว · เลิกจ้าง · ติ๊กเวลาแทนเครื่องสแกน */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
type Fail = { ok?: undefined; error: string };

async function guard(permission: string) {
  const session = await requireOrg();
  if (!hasPermission(session, permission)) throw new WorkerError("ไม่มีสิทธิ์ดำเนินการนี้");
  const me = await prisma.user.findFirst({ where: { orgId: session.orgId, id: session.userId }, select: { name: true } });
  return { ...session, name: me?.name ?? "" };
}

function message(error: unknown): string {
  if (error instanceof WorkerError) return error.message;
  if (error instanceof WorkforceError) return error.status === 403 ? "ระบบบุคคลยังไม่รู้ว่าคุณมีสิทธิ์นี้ ลองใหม่อีกครั้ง" : error.displayMessage;
  console.error("[daily-workers] worker action failed", error);
  return "ระบบบุคคลไม่ตอบ ลองใหม่อีกครั้ง";
}

const daysFrom = (ymd: string, n: number) => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export interface AddWorkerInput extends NewWorker {
  /** กะของแต่ละวัน จันทร์ → อาทิตย์ (รหัสกะ หรือ "t:08:00-17:00") */
  week: string[];
  dailyWage: number | null;
  allowSameName: boolean;
  /** สถานที่ (ใช้จัดกลุ่มรายชื่อ) — เลือกหรือไม่ก็ได้ */
  placeId?: string | null;
}

/** เพิ่มคนงานคนเดียวจบ — พลาดกลางทางกดบันทึกอีกครั้งด้วยฟอร์มเดิมได้ ทำต่อเฉพาะส่วนที่ขาด */
export async function addWorkerAction(raw: AddWorkerInput): Promise<{ ok: true; employmentId: string } | (Fail & { duplicate?: true })> {
  try {
    const session = await guard(DW_PERMS.manage);
    const today = bangkokToday();
    const clean = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, 100);
    const input = { ...raw, firstName: clean(raw.firstName), lastName: clean(raw.lastName), chat: raw.chat === true };
    if (!UUID.test(input.id)) return { error: "ปิดฟอร์มแล้วลองใหม่" };
    if (!input.firstName) return { error: "ใส่ชื่อคนงาน" };
    if (!YMD.test(input.startsOn) || input.startsOn < daysFrom(today, -31) || input.startsOn > daysFrom(today, 31)) return { error: "วันเริ่มงานต้องอยู่ในช่วง 1 เดือนก่อนหรือหลังวันนี้" };
    const wage = input.dailyWage;
    if (wage !== null && !hasPermission(session, DW_PERMS.pay)) return { error: "ค่าแรงให้คนที่มีสิทธิ์ตั้งค่าแรงเป็นคนใส่" };
    if (wage !== null && !(wage > 0 && wage <= 100_000)) return { error: "ค่าแรงต่อวันไม่ถูกต้อง" };

    return await oneAtATime(session.orgId, async () => {
      const made = await createWorkerUser(session.orgId, session.userId, input, input.allowSameName);
      if (made.duplicate) return { error: `มีคนงานชื่อ ${made.duplicate} อยู่แล้ว ถ้าเป็นคนละคน กดเพิ่มอีกครั้ง`, duplicate: true as const };
      const again = (what: string, why: string) => ({ error: `บันทึกชื่อแล้ว แต่${what}ไม่สำเร็จ (${why}) กดเพิ่มอีกครั้งเพื่อทำต่อ ชื่อจะไม่ซ้ำ` });
      let employmentId: string;
      try {
        employmentId = await ensureWorkerEmployment(session.orgId, session.userId, makeWf(), input);
      } catch (error) {
        return again("ขึ้นทะเบียน", message(error));
      }
      const hasShift = await withWorkforceTenant(session.orgId, (tx) =>
        tx.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM workforce.recurring_work_patterns WHERE employment_id = ${employmentId}::uuid`,
      );
      if (!hasShift[0]?.n) {
        const r = await assignShiftAction({ employmentIds: [employmentId], week: input.week, from: input.startsOn });
        if (r.error && !r.error.startsWith("บันทึกกะแล้ว")) return again("ตั้งเวลาทำงาน", r.error);
      }
      if (wage !== null && !(await readPayRates(session.orgId)).some((r) => r.employmentId === employmentId)) {
        const r = await savePayRateAction({ employmentIds: [employmentId], dailyWage: wage, otPercent: null, from: input.startsOn });
        if (r.error) return again("ตั้งค่าแรง", r.error);
      }
      // จัดกลุ่มพลาดไม่ถือว่าเพิ่มคนงานไม่สำเร็จ — เลือกใหม่ได้ที่หน้าของคนนั้น
      if (input.placeId) {
        await setPlaceMembersDb(session.orgId, input.placeId, [employmentId], [], { byUserId: session.userId, byName: session.name }).catch((error: unknown) => console.error("[daily-workers] set place failed", error));
      }
      await logDw(session.orgId, { byUserId: session.userId, byName: session.name, action: "worker_add", employmentIds: [employmentId], workDate: input.startsOn, summary: `เพิ่มคนงาน เริ่มงาน ${input.startsOn}${input.chat ? " · ให้ใช้แชท" : ""}` });
      revalidatePath("/daily-workers", "layout");
      return { ok: true as const, employmentId };
    });
  } catch (error) {
    return { error: message(error) };
  }
}

/** ทำต่อให้คนที่บันทึกชื่อไว้แล้วแต่ขึ้นทะเบียนไม่สำเร็จ (ปิดฟอร์มไปก่อน) */
export async function finishWorkerAction(userId: string): Promise<{ ok: true } | Fail> {
  try {
    const session = await guard(DW_PERMS.manage);
    const worker = await findWorker(session.orgId, userId);
    if (!worker?.isActive || !worker.workerAccess?.managed) return { error: "ไม่พบคนงาน" };
    const input = { id: userId, ...splitName(worker.name), departmentId: worker.departmentId, startsOn: bangkokToday(), chat: worker.workerAccess.chatEnabled };
    await oneAtATime(session.orgId, () => ensureWorkerEmployment(session.orgId, session.userId, makeWf(), input));
    revalidatePath("/daily-workers", "layout");
    return { ok: true };
  } catch (error) {
    return { error: message(error) };
  }
}

export async function setWorkerChatAction(userId: string, on: boolean): Promise<{ ok: true } | Fail> {
  try {
    const session = await guard(DW_PERMS.manage);
    await setWorkerChat(session.orgId, session.userId, userId, on);
    revalidatePath("/daily-workers", "layout");
    return { ok: true };
  } catch (error) {
    return { error: message(error) };
  }
}

export async function workerQrAction(userId: string): Promise<{ ok: true; svg: string; url: string; minutes: number; expiresAt: string } | Fail> {
  try {
    const session = await guard(DW_PERMS.manage);
    const { token, expiresAt } = await issueWorkerQr(session.orgId, session.userId, userId);
    const h = await headers();
    const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
    const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
    const url = `${proto}://${host}/worker-login#${token}`;
    return { ok: true, svg: await QRCode.toString(url, { type: "svg", margin: 2 }), url, minutes: QR_MINUTES, expiresAt: expiresAt.toISOString() };
  } catch (error) {
    return { error: message(error) };
  }
}

/** QR ถูกใช้ไปหรือยัง — หน้าจอหัวหน้าเปลี่ยนเป็น "เข้าใช้แล้ว" เอง */
export async function workerQrUsedAction(userId: string): Promise<boolean> {
  const session = await guard(DW_PERMS.manage);
  const row = await prisma.workerAccess.findFirst({ where: { orgId: session.orgId, userId }, select: { qrHash: true, sessionsFrom: true } });
  return !!row && !row.qrHash && !!row.sessionsFrom;
}

export async function enrollFingerAction(input: { employmentId: string; deviceId: string; finger: string; consent: boolean }): Promise<{ ok: true } | Fail> {
  try {
    const session = await guard(DW_PERMS.manage);
    const worker = await workerOfEmployment(session.orgId, input.employmentId);
    if (!worker?.user.isActive || worker.status === "TERMINATED") return { error: "ลงนิ้วได้เฉพาะคนงานที่ยังทำงานอยู่" };
    if (!UUID.test(input.deviceId)) return { error: "เลือกเครื่องสแกน" };
    if (await needsFingerConsent(session.orgId, input.employmentId)) {
      if (input.consent !== true) return { error: "ต้องให้คนงานยินยอมก่อนลงนิ้ว" };
      await recordFingerConsent(session.orgId, session.userId, input.employmentId);
    }
    await startFingerEnroll(session.orgId, input.employmentId, input.deviceId, input.finger.slice(0, 30));
    await logDw(session.orgId, { byUserId: session.userId, byName: session.name, action: "finger", employmentIds: [input.employmentId], summary: "สั่งลงลายนิ้วมือ" });
    revalidatePath("/daily-workers", "layout");
    return { ok: true };
  } catch (error) {
    return { error: message(error) };
  }
}

/** คนที่หัวหน้าเพิ่มเองเลิกจ้างได้ · คนงานเดิมที่มีอีเมลต้องเป็นคนที่จัดการทะเบียนพนักงานได้ */
async function quitTarget(employmentId: string) {
  const session = await guard(DW_PERMS.manage);
  const worker = await workerOfEmployment(session.orgId, employmentId);
  if (!worker) throw new WorkerError("ไม่พบคนงาน");
  if (!worker.user.workerAccess?.managed && !hasPermission(session, HR_PERMS.employeeManage)) throw new WorkerError("คนงานที่มีอีเมล ให้ HR เป็นคนแจ้งเลิกจ้าง");
  if (worker.user.id === session.userId) throw new WorkerError("เลิกจ้างตัวเองไม่ได้");
  return { session, worker };
}

/** วันนี้ลงเข้าแล้วแต่ยังไม่ลงออก — ถ้าปิดเลย วันนี้จะกลายเป็นขาดและไม่ได้ค่าแรง */
async function openToday(orgId: string, employmentId: string) {
  const today = bangkokToday();
  const row = (await loadDay(orgId, today)).rows.find((r) => r.employmentId === employmentId);
  return row?.inAt && !row.outAt && !row.cell?.ot ? row : null;
}

export async function quitInfoAction(employmentId: string): Promise<{ ok: true; owed: number; inAt: string | null; today: string } | Fail> {
  try {
    const { session } = await quitTarget(employmentId);
    const today = bangkokToday();
    const [open, money] = await Promise.all([openToday(session.orgId, employmentId), loadMoney(session.orgId, today.slice(0, 7))]);
    return { ok: true, owed: money.money.get(employmentId)?.closing ?? 0, inAt: open?.inAt ?? null, today };
  } catch (error) {
    return { error: message(error) };
  }
}

/**
 * เลิกจ้างครั้งเดียวปิดครบ: แชท/QR/ทุกเครื่อง → พ้นสภาพในทะเบียน → ลบลายนิ้วมือ
 * ปิดทางเข้าใช้ก่อนเสมอ (ไม่ต้องพึ่งระบบบุคคล) · ส่วนที่พลาดกดซ้ำได้ ทำเฉพาะที่เหลือ
 */
export async function quitWorkerAction(input: { employmentId: string; lastDay: string; outAt: string; reason: string }): Promise<{ ok: true; left: string[] } | Fail> {
  try {
    const { session, worker } = await quitTarget(input.employmentId);
    const orgId = session.orgId;
    const today = bangkokToday();
    const lastDay = worker.user.workerAccess?.leftOn?.toISOString().slice(0, 10) ?? input.lastDay;
    const first = !worker.user.workerAccess?.leftOn;
    if (first) {
      if (!YMD.test(lastDay) || lastDay > today) return { error: "วันสุดท้ายเลือกได้ถึงวันนี้" };
      if (lastDay < worker.hiredOn) return { error: "วันสุดท้ายต้องไม่ก่อนวันเริ่มงาน" };
      // ยังมาทำงานหลังวันที่เลือก = เลือกวันผิด (ค่าแรงของวันหลังจากนั้นจะหาย)
      for (const month of new Set([lastDay.slice(0, 7), today.slice(0, 7)])) {
        const w = (await loadMonth(orgId, month)).workers.find((x) => x.employmentId === input.employmentId);
        const late = Object.entries(w?.cells ?? {}).find(([d, c]) => c.inAt && `${month}-${d.padStart(2, "0")}` > lastDay);
        if (late) return { error: `คนนี้ยังลงเวลาวันที่ ${late[0]} เลือกวันสุดท้ายใหม่` };
      }
    }
    const closing = first || worker.user.isActive;
    // รวมคนที่ HR ตั้งวันสุดท้ายไว้แล้วกดปิดก่อนสิ้นวัน — ปิดแล้วสแกนออกไม่ได้ วันนี้จะไม่ได้ค่าแรง
    const open = closing && lastDay >= today ? await openToday(orgId, input.employmentId) : null;
    if (open) {
      if (!HM.test(input.outAt)) return { error: "วันนี้ยังไม่ได้ลงออก ใส่เวลาออกก่อน ไม่งั้นวันนี้จะไม่ได้ค่าแรง" };
      if (input.outAt <= open.inAt!) return { error: `เวลาออกต้องหลังเวลาเข้า (${open.inAt})` };
      const r = await setTimeEditAction({ employmentId: input.employmentId, date: today, inAt: open.inAt!, outAt: input.outAt, reason: "เลิกจ้างวันนี้ ลบลายนิ้วมือแล้วสแกนออกไม่ได้" });
      if (r.error) return { error: r.error };
    }
    if (closing) await closeWorkerLogin(orgId, session.userId, worker.user.id, lastDay > today ? today : lastDay);
    const left: string[] = [];
    if (worker.status !== "TERMINATED") {
      try {
        await makeWf()(`/employments/${input.employmentId}/terminate`, { method: "POST", body: { terminated_on: lastDay, reason: input.reason.trim().slice(0, 400) || "เลิกจ้าง" } });
      } catch (error) {
        console.error("[daily-workers] terminate failed", error);
        left.push("แจ้งพ้นสภาพในทะเบียน");
      }
    }
    try {
      await deleteFingers(orgId, input.employmentId);
      if ((await liveFingers(orgId, input.employmentId)) > 0) left.push("ลบลายนิ้วมือ");
    } catch (error) {
      console.error("[daily-workers] delete fingers failed", error);
      left.push("ลบลายนิ้วมือ");
    }
    if (first) {
      await audit({ userId: session.userId, action: "WORKER_LEFT", targetId: worker.user.id, detail: { employmentId: input.employmentId, lastDay, left } });
      await logDw(orgId, { byUserId: session.userId, byName: session.name, action: "worker_left", employmentIds: [input.employmentId], workDate: lastDay, summary: `เลิกจ้าง วันสุดท้าย ${lastDay}${input.reason.trim() ? ` · ${input.reason.trim().slice(0, 100)}` : ""}` });
    }
    revalidatePath("/daily-workers", "layout");
    return { ok: true, left };
  } catch (error) {
    return { error: message(error) };
  }
}

/**
 * บริษัทที่ยังไม่มีเครื่องสแกน: หัวหน้าติ๊กคนที่มา ระบบใส่เวลาตามกะให้
 * เป็นการแก้เวลาแบบเดิม (มีชื่อคนติ๊กและเหตุผล) · ไม่ทับเวลาที่ลงไว้แล้ว ไม่ใส่เวลาที่ยังมาไม่ถึง
 */
export async function tickPresentAction(input: { date: string; employmentIds: string[] }): Promise<{ ok: true; done: number; skipped: number } | Fail> {
  try {
    const session = await guard(DW_PERMS.override);
    const orgId = session.orgId;
    if (!YMD.test(input.date) || input.date > bangkokToday()) return { error: "วันที่ไม่ถูกต้อง" };
    if ((await scanners(orgId)).length > 0) return { error: "บริษัทมีเครื่องสแกนแล้ว ใช้ปุ่มแก้เวลาเป็นรายคน" };
    const now = new Date();
    const day = await loadDay(orgId, input.date, now);
    const picked = input.employmentIds.filter((id) => UUID.test(id)).slice(0, 500);
    // ก่อนวันเริ่มงานติ๊กไม่ได้
    const hired = await withWorkforceTenant(orgId, (tx) => tx.$queryRaw<{ id: string }[]>`SELECT id::text AS id FROM workforce.employments WHERE id = ANY(${picked}::uuid[]) AND hired_on <= ${input.date}::date`);
    const wanted = new Set(hired.map((r) => r.id));
    const todo = day.rows.flatMap((r) => {
      const t = r.employmentId && wanted.has(r.employmentId) ? tickTimes(r, input.date, now) : null;
      return t ? [{ employmentId: r.employmentId!, ...t }] : [];
    });
    const workDate = new Date(`${input.date}T00:00:00Z`);
    const done = await withDailyWorkerTenant(orgId, async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`dw-tick:${orgId}:${input.date}`}))`;
      const saved: string[] = [];
      for (const t of todo) {
        const where = { orgId, employmentId: t.employmentId, workDate, revokedAt: null };
        // มีคนแก้เวลาระหว่างนี้ — ของคนที่แก้เองชนะ
        const current = await tx.dailyWorkerTimeEdit.findFirst({ where });
        if (current && (current.reason !== TICK_REASON || current.outAt)) continue;
        if (current && !t.outAt) continue;
        if (current) await tx.dailyWorkerTimeEdit.updateMany({ where, data: { revokedAt: now, revokedByName: session.name } });
        await tx.dailyWorkerTimeEdit.create({ data: { orgId, employmentId: t.employmentId, workDate, inAt: t.inAt, outAt: t.outAt, reason: TICK_REASON, byUserId: session.userId, byName: session.name } });
        saved.push(t.employmentId);
      }
      if (saved.length > 0) {
        await insertAudit(tx, orgId, { byUserId: session.userId, byName: session.name, action: "time_edit", employmentIds: saved, workDate: input.date, summary: `ติ๊กว่ามาทำงาน ${saved.length} คน (ยังไม่มีเครื่องสแกน)` });
      }
      return saved.length;
    });
    revalidatePath("/daily-workers", "layout");
    return { ok: true, done, skipped: picked.length - done };
  } catch (error) {
    return { error: message(error) };
  }
}
