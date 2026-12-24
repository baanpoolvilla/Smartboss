import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { audit, hashPassword } from "@smartboss/auth";
import { prisma } from "@smartboss/database";
import { crossOrg } from "@smartboss/database/cross-org";

import { placeholderEmail } from "@/lib/no-email";
import { publishToUsers } from "@/lib/realtime/server";
import { syncUserToWorkforce } from "@/modules/admin/data/user-guards";
import { wfFetch, WorkforceError } from "@/modules/hr/lib/api";
import { employeeCodeAllocator } from "@/modules/hr/lib/employee-code";
import { tokenHolding } from "@/modules/hr/lib/system-token";
import { withWorkforceTenant } from "@/modules/report_task/lib/db/workforce-calendar";
import { WORKER_ROLE_CODE } from "../permissions";

/**
 * คนงานที่ไม่มีอีเมล (23/12/2569) — หัวหน้าเพิ่มให้ · ลงเวลาด้วยลายนิ้วมือ · เปิดแชทเป็นรายคนแล้วเข้าด้วย QR
 * คนงาน ≠ พนักงาน: อยู่ในโมดูลคนงานรายวันเท่านั้น (ค่าแรงรายวัน ไม่คิดคะแนน/เกรด ไม่อยู่ในขั้นเริ่มใช้งานของทีม)
 * คนงานเดิมที่มีอีเมลใช้งานเหมือนเดิม — ไม่มีแถว worker_access หรือ managed = false
 */

export class WorkerError extends Error {}

/** รุ่นของข้อความยินยอมที่แสดงตอนลงนิ้ว (components/worker-panel.tsx) — แก้ข้อความ = เปลี่ยนรุ่น */
export const CONSENT_VERSION = "2026-12-23";
export const QR_MINUTES = 5;

const ENROLL = ["workforce.devices.enroll-biometric"];
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const day = (ymd: string) => new Date(`${ymd}T00:00:00Z`);

/** สิทธิ์ของบทบาทคนงานตอนสร้างให้บริษัทที่ยังไม่มี — แชท ห้องรายงานที่ใส่ชื่อไว้ และดูเวลาเข้าออกของตัวเอง */
const WORKER_ROLE_PERMS = ["chat.access", "report_task.access", "report_task.report.view", "report_task.report.submit", "hr.access"];

/** บทบาทคนงานของบริษัท — มีอยู่แล้วใช้ของเดิม ไม่แตะสิทธิ์ที่บริษัทตั้งไว้ */
async function workerRoleId(orgId: string): Promise<string> {
  const found = await prisma.role.findUnique({ where: { orgId_code: { orgId, code: WORKER_ROLE_CODE } }, select: { id: true } });
  if (found) return found.id;
  const perms = await prisma.permission.findMany({ where: { code: { in: WORKER_ROLE_PERMS } }, select: { id: true } });
  try {
    const role = await prisma.role.create({
      data: { orgId, code: WORKER_ROLE_CODE, name: "คนงาน", description: "คนงานรายวัน ไม่คิดคะแนน", isSystem: false, permissions: { create: perms.map((p) => ({ permissionId: p.id })) } },
      select: { id: true },
    });
    return role.id;
  } catch (error) {
    // กดพร้อมกันสองคน — ใช้ตัวที่อีกคนเพิ่งสร้าง
    const again = await prisma.role.findUnique({ where: { orgId_code: { orgId, code: WORKER_ROLE_CODE } }, select: { id: true } });
    if (again) return again.id;
    throw error;
  }
}

export interface NewWorker {
  /** เลขที่ฟอร์มสร้างไว้ก่อนกด — กดซ้ำ/ลองใหม่ได้คนเดิม ไม่สร้างซ้ำ */
  id: string;
  firstName: string;
  lastName: string;
  departmentId: string | null;
  startsOn: string;
  chat: boolean;
}

const sameName = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();

/** สร้างบัญชี (ไม่มีอีเมล ไม่มีรหัสผ่านที่ใครรู้) — เรียกซ้ำด้วย id เดิมได้ */
export async function createWorkerUser(orgId: string, actorId: string, input: NewWorker, allowSameName: boolean): Promise<{ duplicate?: string }> {
  const name = [input.firstName, input.lastName].filter(Boolean).join(" ");
  const existing = await crossOrg("auth:lookup-by-globally-unique-external-id", () =>
    prisma.user.findUnique({ where: { id: input.id }, select: { orgId: true, isActive: true, workerAccess: { select: { managed: true } } } }),
  );
  if (existing) {
    if (existing.orgId !== orgId || !existing.isActive || !existing.workerAccess?.managed) throw new WorkerError("เพิ่มคนงานไม่สำเร็จ ปิดฟอร์มแล้วลองใหม่");
    return {};
  }
  if (input.departmentId && !(await prisma.department.count({ where: { orgId, id: input.departmentId } }))) throw new WorkerError("ไม่พบแผนกนี้");
  if (!allowSameName) {
    const workers = await prisma.user.findMany({ where: { orgId, isActive: true, roles: { some: { role: { code: WORKER_ROLE_CODE } } } }, select: { name: true } });
    const dup = workers.find((w) => sameName(w.name) === sameName(name));
    if (dup) return { duplicate: dup.name };
  }
  const [roleId, passwordHash] = await Promise.all([workerRoleId(orgId), hashPassword(randomBytes(32).toString("base64url"))]);
  await prisma.user
    .create({
      data: {
        id: input.id,
        orgId,
        name,
        email: placeholderEmail(input.id),
        passwordHash,
        departmentId: input.departmentId,
        roles: { create: { roleId } },
        workerAccess: { create: { orgId, managed: true, chatEnabled: input.chat, createdBy: actorId } },
      },
    })
    .catch((error: { code?: string }) => {
      if (error?.code !== "P2002") throw error; // กดสองครั้งพร้อมกัน — อีกครั้งสร้างให้แล้ว
    });
  await audit({ userId: actorId, action: "WORKER_ADDED", targetId: input.id, detail: { name, chat: input.chat } });
  return {};
}

/** ขึ้นทะเบียนฝั่งระบบบุคคลให้ครบ (คน + การจ้างแบบรายวัน + ผูกบัญชี) — ทำเฉพาะส่วนที่ยังขาด คืน employment id */
export async function ensureWorkerEmployment(orgId: string, actorId: string, wf: typeof wfFetch, input: NewWorker): Promise<string> {
  const email = placeholderEmail(input.id);
  const find = () =>
    withWorkforceTenant(orgId, (tx) =>
      tx.$queryRaw<{ person: string; employment: string | null }[]>`
        SELECT pe.id::text AS person, e.id::text AS employment
          FROM workforce.people pe LEFT JOIN workforce.employments e ON e.person_id = pe.id AND e.status <> 'TERMINATED'
         WHERE pe.email = ${email} ORDER BY e.id NULLS LAST LIMIT 1`,
    );
  let row = (await find())[0];
  if (!row) {
    const person = await wf<{ id: string }>("/people", { method: "POST", body: { first_name: input.firstName, last_name: input.lastName || "-", email } });
    row = { person: person.id, employment: null };
  }
  if (!row.employment) {
    const [companies, used] = await withWorkforceTenant(orgId, async (tx) => [
      await tx.$queryRaw<{ id: string }[]>`SELECT id::text AS id FROM workforce.companies ORDER BY created_at LIMIT 1`,
      await tx.$queryRaw<{ code: string }[]>`SELECT employee_code AS code FROM workforce.employments`,
    ] as const);
    if (!companies[0]) throw new WorkerError("ระบบบุคคลของบริษัทนี้ยังไม่พร้อม");
    const codes = employeeCodeAllocator(used.map((r) => r.code));
    for (let attempt = 0; !row.employment; attempt += 1) {
      try {
        const made = await wf<{ id: string }>("/employments", {
          method: "POST",
          body: { company_id: companies[0].id, person_id: row.person, employee_code: codes.take(), employment_type: "DAILY", hired_on: input.startsOn, time_zone: "Asia/Bangkok" },
        });
        row.employment = made.id;
      } catch (error) {
        if (!(error instanceof WorkforceError && error.status === 409) || attempt >= 4) throw error;
      }
    }
  }
  await syncUserToWorkforce(input.id, orgId, actorId);
  return row.employment;
}

/** คนงานของบริษัทนี้ — ต้องถือบทบาทคนงานอย่างเดียว (คนที่มีบทบาทอื่นด้วยไม่ใช่คนงานรายวันแล้ว) */
export async function findWorker(orgId: string, userId: string) {
  const [user, org] = await Promise.all([
    prisma.user.findFirst({
      where: { orgId, id: userId },
      select: { id: true, name: true, email: true, isActive: true, departmentId: true, roles: { select: { role: { select: { code: true } } } }, workerAccess: true },
    }),
    prisma.organization.findUnique({ where: { id: orgId }, select: { ownerUserId: true } }),
  ]);
  if (!user || user.roles.length === 0 || user.roles.some((r) => r.role.code !== WORKER_ROLE_CODE) || org?.ownerUserId === user.id) return null;
  return user;
}

/** ตัดทุกเครื่องที่ใช้อยู่: ใบเข้าสู่ระบบเดิม ท่อแชทสด และแจ้งเตือนเด้งของเครื่องเก่า */
async function cutDevices(orgId: string, userId: string): Promise<void> {
  await prisma.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
  await prisma.webPushSubscription.deleteMany({ where: { orgId, userId } });
  publishToUsers([userId], { type: "session.ended" });
}

export async function setWorkerChat(orgId: string, actorId: string, userId: string, on: boolean): Promise<void> {
  const worker = await findWorker(orgId, userId);
  if (!worker?.workerAccess?.managed || !worker.isActive || worker.workerAccess.leftOn) throw new WorkerError("ตั้งได้เฉพาะคนงานที่ไม่มีอีเมลและยังทำงานอยู่");
  await prisma.workerAccess.updateMany({
    where: { orgId, userId },
    data: on ? { chatEnabled: true } : { chatEnabled: false, qrHash: null, qrExpiresAt: null, sessionsFrom: new Date() },
  });
  if (!on) await cutDevices(orgId, userId);
  await audit({ userId: actorId, action: "WORKER_CHAT_CHANGED", targetId: userId, detail: { on } });
}

/** ออก QR ใหม่ — ใบก่อนหน้าที่ยังไม่ได้สแกนใช้ไม่ได้ทันที */
export async function issueWorkerQr(orgId: string, actorId: string, userId: string): Promise<{ token: string; expiresAt: Date }> {
  const worker = await findWorker(orgId, userId);
  if (!worker || !worker.isActive || !worker.workerAccess?.managed || worker.workerAccess.leftOn) throw new WorkerError("ออก QR ได้เฉพาะคนงานที่ไม่มีอีเมลและยังทำงานอยู่");
  if (!worker.workerAccess.chatEnabled) throw new WorkerError("เปิดแชทให้คนงานคนนี้ก่อน");
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + QR_MINUTES * 60_000);
  await prisma.workerAccess.updateMany({ where: { orgId, userId }, data: { qrHash: sha(token), qrExpiresAt: expiresAt } });
  await audit({ userId: actorId, action: "WORKER_QR_ISSUED", targetId: userId, detail: { expiresAt: expiresAt.toISOString() } });
  return { token, expiresAt };
}

/** ใช้ QR — สำเร็จได้ครั้งเดียว · เครื่องเดิมทุกเครื่องหลุดทันที · คืน user id ให้เปิด session */
export async function redeemWorkerQr(token: string): Promise<string | null> {
  if (!/^[\w-]{40,60}$/.test(token)) return null;
  const qrHash = sha(token);
  const row = await crossOrg("auth:lookup-by-globally-unique-external-id", () => prisma.workerAccess.findUnique({ where: { qrHash }, select: { userId: true, orgId: true } }));
  if (!row) return null;
  const worker = await findWorker(row.orgId, row.userId);
  if (!worker?.isActive) return null;
  // เงื่อนไขทั้งหมดอยู่ในคำสั่งเดียว — สองเครื่องสแกนพร้อมกันได้เครื่องเดียว
  const used = await prisma.workerAccess.updateMany({
    where: { orgId: row.orgId, userId: row.userId, qrHash, qrExpiresAt: { gt: new Date() }, managed: true, chatEnabled: true, leftOn: null },
    data: { qrHash: null, qrExpiresAt: null, sessionsFrom: new Date() },
  });
  if (used.count !== 1) return null;
  await cutDevices(row.orgId, row.userId);
  return row.userId;
}

/** บัญชีคนงานของการจ้างนี้ (ผูกผ่าน principal ก่อน ไม่มีค่อยเทียบอีเมล) — null = ไม่ใช่คนงาน */
export async function workerOfEmployment(orgId: string, employmentId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(employmentId)) return null;
  const rows = await withWorkforceTenant(orgId, (tx) =>
    tx.$queryRaw<{ subject: string | null; email: string | null; status: string; terminated_on: string | null; hired_on: string }[]>`
      SELECT (SELECT p.subject FROM workforce.principals p WHERE p.person_id = e.person_id LIMIT 1) AS subject, pe.email, e.status,
             e.terminated_on::text AS terminated_on, e.hired_on::text AS hired_on
        FROM workforce.employments e JOIN workforce.people pe ON pe.id = e.person_id
       WHERE e.id = ${employmentId}::uuid`,
  );
  const row = rows[0];
  if (!row) return null;
  const id =
    row.subject ??
    (row.email ? (await prisma.user.findFirst({ where: { orgId, email: { equals: row.email, mode: "insensitive" } }, select: { id: true } }))?.id : null);
  const user = id ? await findWorker(orgId, id) : null;
  return user ? { user, status: row.status, terminatedOn: row.terminated_on, hiredOn: row.hired_on } : null;
}

/** คนงานคนนี้ยังไม่ได้ยินยอมให้เก็บลายนิ้วมือ — พนักงานประจำ = false เสมอ (ขั้นตอนเดิม) */
export async function needsFingerConsent(orgId: string, employmentId: string): Promise<boolean> {
  const worker = await workerOfEmployment(orgId, employmentId);
  return !!worker && !worker.user.workerAccess?.consentAt;
}

export async function recordFingerConsent(orgId: string, actorId: string, employmentId: string): Promise<void> {
  const worker = await workerOfEmployment(orgId, employmentId);
  if (!worker || worker.user.workerAccess?.consentAt) return;
  const consent = { consentAt: new Date(), consentBy: actorId, consentVersion: CONSENT_VERSION };
  await prisma.workerAccess.upsert({ where: { userId: worker.user.id, orgId }, create: { userId: worker.user.id, orgId, ...consent }, update: consent });
  await audit({ userId: actorId, action: "WORKER_FINGER_CONSENT", targetId: worker.user.id, detail: { employmentId, version: CONSENT_VERSION } });
}

/** สั่งให้เครื่องสแกนรอรับนิ้ว (คนกดไม่ต้องมีสิทธิ์ตั้งค่าเครื่อง — หน้าเว็บตรวจสิทธิ์จัดการคนงานแล้ว) */
export async function startFingerEnroll(orgId: string, employmentId: string, deviceId: string, finger: string): Promise<void> {
  const token = await tokenHolding(orgId, ENROLL);
  if (!token) throw new WorkerError("ยังไม่มีใครในบริษัทดูแลเครื่องสแกน ให้ผู้ดูแลระบบตั้งก่อน");
  await wfFetch("/biometric-enrollments", { method: "POST", token, body: { employment_id: employmentId, device_id: deviceId, finger_position: finger, ttl_seconds: 600 } });
}

/** ลายนิ้วมือที่ยังไม่ถูกสั่งลบ */
export async function liveFingers(orgId: string, employmentId: string): Promise<number> {
  const rows = await withWorkforceTenant(orgId, (tx) =>
    tx.$queryRaw<{ n: number }[]>`
      SELECT count(*)::int AS n FROM workforce.biometric_enrollments
       WHERE employment_id = ${employmentId}::uuid AND status IN ('PENDING', 'ACTIVE', 'SUSPENDED') AND deleted_at IS NULL`,
  );
  return rows[0]?.n ?? 0;
}

export async function deleteFingers(orgId: string, employmentId: string): Promise<void> {
  if ((await liveFingers(orgId, employmentId)) === 0) return;
  const token = await tokenHolding(orgId, ENROLL);
  if (!token) throw new WorkerError("ยังไม่มีใครในบริษัทดูแลเครื่องสแกน");
  await wfFetch(`/employments/${employmentId}/biometric-enrollments:delete`, { method: "POST", token, body: { reason: "คนงานเลิกจ้าง — ลบอัตโนมัติจาก Smartboss" } });
}

/** ปิดทางเข้าใช้ทั้งหมดของคนงานที่เลิกจ้าง (ทำเสมอ ไม่ขึ้นกับระบบบุคคล) */
export async function closeWorkerLogin(orgId: string, actorId: string | null, userId: string, lastDay: string): Promise<void> {
  const off = { chatEnabled: false, qrHash: null, qrExpiresAt: null, sessionsFrom: new Date(), leftOn: day(lastDay) };
  await prisma.workerAccess.upsert({ where: { userId, orgId }, create: { userId, orgId, ...off }, update: off });
  await prisma.user.updateMany({ where: { orgId, id: userId }, data: { isActive: false, disableOn: null } });
  await cutDevices(orgId, userId);
  await syncUserToWorkforce(userId, orgId, actorId ?? userId);
}

/** ลบนิ้วของคนงานจากบัญชีผู้ใช้ — ใช้ตอนบัญชีถูกปิดเองเมื่อพ้นวันสุดท้าย (lib/offboarding.ts) */
export async function deleteFingersOfUser(orgId: string, userId: string): Promise<void> {
  const rows = await withWorkforceTenant(orgId, (tx) =>
    tx.$queryRaw<{ id: string }[]>`
      SELECT e.id::text AS id FROM workforce.principals p JOIN workforce.employments e ON e.person_id = p.person_id
       WHERE p.subject = ${userId} AND e.status = 'TERMINATED'`,
  );
  for (const r of rows) await deleteFingers(orgId, r.id);
}

/** HR แจ้งพ้นสภาพล่วงหน้า/วันนี้ — จดวันสุดท้ายไว้ ชื่อและยอดค้างจ่ายยังอยู่ในหน้าคนงาน */
export async function markWorkerLeaving(orgId: string, userId: string, lastDay: string): Promise<void> {
  await prisma.workerAccess.upsert({ where: { userId, orgId }, create: { userId, orgId, leftOn: day(lastDay) }, update: { leftOn: day(lastDay) } });
}

export async function scanners(orgId: string): Promise<{ id: string; name: string }[]> {
  return withWorkforceTenant(orgId, (tx) => tx.$queryRaw<{ id: string; name: string }[]>`SELECT id::text AS id, COALESCE(NULLIF(name, ''), device_code) AS name FROM workforce.devices WHERE status = 'ACTIVE' AND device_type = 'FINGERPRINT_TERMINAL' ORDER BY 2`);
}

/** กล่อง "การลงเวลาและแชท" ในหน้าของคนงาน */
export async function workerPanel(orgId: string, employmentId: string) {
  const worker = await workerOfEmployment(orgId, employmentId);
  if (!worker) return null;
  const [devices, prints] = await Promise.all([
    scanners(orgId),
    withWorkforceTenant(orgId, (tx) =>
      tx.$queryRaw<{ device: string; status: string; finger: string | null; requested: Date }[]>`
        SELECT COALESCE(NULLIF(d.name, ''), d.device_code) AS device, b.status, b.finger_position AS finger, b.created_at AS requested
          FROM workforce.biometric_enrollments b JOIN workforce.devices d ON d.id = b.device_id
         WHERE b.employment_id = ${employmentId}::uuid AND b.deleted_at IS NULL AND b.status IN ('PENDING', 'ACTIVE', 'SUSPENDED', 'DELETE_PENDING')
         ORDER BY b.created_at DESC`,
    ),
  ]);
  const a = worker.user.workerAccess;
  const signedIn = !!a?.managed && a.chatEnabled && (await prisma.refreshToken.count({ where: { userId: worker.user.id, revokedAt: null, expiresAt: { gt: new Date() } } })) > 0;
  return {
    userId: worker.user.id,
    active: worker.user.isActive,
    managed: !!a?.managed,
    chat: !!a?.chatEnabled,
    signedIn,
    consented: !!a?.consentAt,
    leftOn: a?.leftOn ? a.leftOn.toISOString().slice(0, 10) : null,
    // HR ตั้งวันสุดท้ายไว้และยังไม่พ้นวันนั้น — ยังใช้ได้ถึงสิ้นวัน แล้วระบบปิดให้เอง
    closesLater: worker.user.isActive && !!a?.leftOn && a.leftOn.toISOString().slice(0, 10) >= new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10),
    employed: worker.status !== "TERMINATED",
    devices,
    // คำสั่งลงนิ้วหมดอายุใน 10 นาที ไม่ได้ไปวางนิ้ว = ไม่นับว่ากำลังรอ
    prints: prints.map((p) => ({ device: p.device, status: p.status === "PENDING" && Date.now() - p.requested.getTime() > 10 * 60_000 ? "EXPIRED" : p.status, finger: p.finger })),
  };
}
export type WorkerPanelData = NonNullable<Awaited<ReturnType<typeof workerPanel>>>;
