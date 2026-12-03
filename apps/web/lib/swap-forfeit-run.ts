import "server-only";
import { randomUUID } from "node:crypto";
import { prisma } from "@smartboss/database";
import { signAccessToken } from "@smartboss/auth/jwt";
import { WORKFORCE_API_BASE } from "@/modules/hr/lib/api";
import { clearApprovalNotifications, leaveOwner, notifyApprovers, notifyLeaveOwner } from "@/modules/hr/lib/hr-notify";

/**
 * รอบประจำวัน (06:10): คำขอสลับ Day-Off ที่ไม่ได้รับอนุมัติและวันนั้นจบแล้ว
 * มาทำงาน → วันหยุดเดิมยังอยู่ · ไม่มา → เสียวันหยุดเดิม (กติกาอยู่ที่ workforce swap-forfeit.service.ts)
 * ปิดเป็นค่าเริ่มต้น — บริษัทที่ไม่ได้เปิดถูกข้ามทันที · ไม่หักคะแนน ไม่แตะเงิน
 */

interface SettledSwap {
  request_id: string;
  old_request_id: string | null;
  closed_request_ids: string[];
  starts_on: string;
  swap_from_date: string;
  outcome: "RETURNED" | "FORFEITED" | "REVIEW";
  was_forfeited: boolean;
}

const thaiDay = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("th-TH", { day: "numeric", month: "short", timeZone: "UTC" });

/** คนในบริษัทที่มีทั้งสิทธิ์คำนวณลงเวลาและอนุมัติลาอยู่แล้ว — แบบเดียวกับ attendance-recalc.ts */
async function targetFor(orgId: string): Promise<{ enabled: boolean; subject: string | null }> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe("SET LOCAL ROLE workforce_app");
    await tx.$executeRaw`SELECT set_config('workforce.tenant_id', ${orgId}, true)`;
    const on = await tx.$queryRaw<{ one: number }[]>`
      SELECT 1 AS one FROM workforce.leave_types WHERE forfeit_swap_since IS NOT NULL LIMIT 1`;
    if (on.length === 0) return { enabled: false, subject: null };
    const who = await tx.$queryRaw<{ subject: string }[]>`
      SELECT p.subject
      FROM workforce.principals p
      JOIN workforce.principal_role_assignments a ON a.principal_id = p.id
      JOIN workforce.role_permissions rp ON rp.role_id = a.role_id
      WHERE p.status = 'ACTIVE'
        AND rp.permission IN ('workforce.attendance.read.all', 'workforce.leave.approve')
        AND a.company_id IS NULL
        AND (a.expires_at IS NULL OR a.expires_at > now())
      GROUP BY p.id, p.subject, p.created_at
      HAVING count(DISTINCT rp.permission) = 2
      ORDER BY p.created_at
      LIMIT 1`;
    return { enabled: true, subject: who[0]?.subject ?? null };
  });
}

async function call<T>(token: string, method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${WORKFORCE_API_BASE}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(method === "POST" ? { "content-type": "application/json", "idempotency-key": randomUUID() } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status}`);
  return (await res.json()) as T;
}

async function notify(orgId: string, s: SettledSwap): Promise<void> {
  const oldDay = thaiDay(s.swap_from_date);
  const newDay = thaiDay(s.starts_on);
  const referenceId = [s.request_id, s.old_request_id].filter(Boolean).join(",");
  for (const id of s.closed_request_ids) await clearApprovalNotifications(orgId, "hr_leave_submitted", id);

  if (s.outcome === "FORFEITED") {
    await notifyLeaveOwner(orgId, s.request_id, {
      title: `วันหยุด ${oldDay} ถูกตัดแล้ว วันนั้นต้องมาทำงาน`,
      body: `เพราะขอย้ายมาหยุด ${newDay} แต่ไม่ได้รับอนุมัติ และไม่ได้มาทำงานวันนั้น · ถ้าไม่ถูกต้อง แจ้ง HR`,
      type: "hr_leave_decided",
      referenceId,
    });
  } else if (s.outcome === "RETURNED" && s.was_forfeited) {
    await clearApprovalNotifications(orgId, "hr_leave_decided", s.request_id);
    await notifyLeaveOwner(orgId, s.request_id, {
      title: `ได้วันหยุด ${oldDay} คืนแล้ว`,
      body: `ตรวจแล้วว่าวันที่ ${newDay} มาทำงานหรือได้รับอนุมัติให้ลา`,
      type: "hr_leave_decided",
      referenceId,
    });
  } else if (s.outcome === "RETURNED" && s.closed_request_ids.includes(s.request_id)) {
    await notifyLeaveOwner(orgId, s.request_id, {
      title: `วันหยุด ${oldDay} ยังเป็นวันหยุดเหมือนเดิม`,
      body: `คำขอย้ายมา ${newDay} ปิดแล้ว เพราะวันนั้นมาทำงาน`,
      type: "hr_leave_decided",
      referenceId,
    });
  } else if (s.outcome === "REVIEW") {
    await notifyApprovers(orgId, "workforce.leave.approve", (await leaveOwner(orgId, s.request_id)) ?? undefined, {
      title: "ช่วยตรวจคำขอย้ายวันหยุด ระบบตัดสินเองไม่ได้",
      body: `ขอย้ายจาก ${oldDay} มา ${newDay}${s.was_forfeited ? " · วันหยุดเดิมถูกตัดไปแล้ว" : " · ยังไม่ได้ตัดวันหยุด"}`,
      type: "hr_leave_submitted",
      referenceId: s.request_id,
    });
  }
}

export async function settleUnapprovedSwaps(): Promise<{
  orgs: number;
  forfeited: number;
  returned: number;
  review: number;
  waiting: number;
  errors: string[];
}> {
  const result = { orgs: 0, forfeited: 0, returned: 0, review: 0, waiting: 0, errors: [] as string[] };
  const orgs = await prisma.organization.findMany({ where: { isActive: true }, select: { id: true } });
  for (const org of orgs) {
    try {
      const target = await targetFor(org.id);
      if (!target.enabled) continue;
      if (!target.subject) {
        result.errors.push(`${org.id}: ไม่มีคนที่มีสิทธิ์คำนวณลงเวลาและอนุมัติลา`);
        continue;
      }
      result.orgs++;
      const token = await signAccessToken({ sub: target.subject, orgId: org.id, roles: [], permissions: [] });
      const due = await call<{ items: { request_id: string; employment_id: string; starts_on: string }[] }>(
        token,
        "GET",
        "/leave-swaps/due"
      );

      // ตัดสินเฉพาะใบที่คำนวณเวลาเข้างานล่าสุดสำเร็จ — ผลเก่าอาจยังไม่เห็นการสแกน
      const fresh: string[] = [];
      for (const item of due.items) {
        try {
          await call(token, "POST", "/attendance-results:recalculate", {
            employment_id: item.employment_id,
            from: item.starts_on,
            to: item.starts_on,
          });
          fresh.push(item.request_id);
        } catch (error) {
          result.errors.push(`${item.request_id}: ${String(error)}`);
        }
      }
      if (fresh.length === 0) continue;
      const settled = await call<{ items: SettledSwap[]; waiting: number }>(token, "POST", "/leave-swaps/settle", {
        request_ids: fresh,
      });
      result.waiting += settled.waiting;
      for (const s of settled.items) {
        if (s.outcome === "FORFEITED") result.forfeited++;
        else if (s.outcome === "RETURNED") result.returned++;
        else result.review++;
        await notify(org.id, s);
      }
    } catch (error) {
      console.error("[swap-forfeit]", org.id, error);
      result.errors.push(`${org.id}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return result;
}
