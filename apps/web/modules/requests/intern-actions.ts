"use server";

import { revalidatePath } from "next/cache";
import { hasPermission, requireOrg } from "@smartboss/auth";
import { prisma } from "@smartboss/database";

import { saveInternDailyRate } from "@/lib/day-off-quota";
import { REQ_PERMS } from "./permissions";
import { loadInterns } from "./lib/intern-pay";
import { bangkokToday } from "./lib/types";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

type Result = { ok?: boolean; error?: string };

async function guard(perm: string) {
  const session = await requireOrg();
  if (!hasPermission(session, perm)) throw new Error("ไม่มีสิทธิ์ทำรายการนี้");
  const me = await prisma.user.findFirst({ where: { orgId: session.orgId, id: session.userId }, select: { name: true } });
  return { orgId: session.orgId, userId: session.userId, name: me?.name ?? "" };
}

const message = (error: unknown) => (error instanceof Error ? error.message : "บันทึกไม่สำเร็จ");

/** บันทึกว่าจ่ายค่าแรงแล้ว ถึงวันที่ upTo — expected = ยอดที่คนกดเห็น ถ้ายอดเปลี่ยนไปแล้วให้กดใหม่ */
export async function payInternAction(input: { employmentId: string; upTo: string; expected: number; amount: number; note: string }): Promise<Result> {
  try {
    const me = await guard(REQ_PERMS.pay);
    if (!DATE_RE.test(input.upTo) || input.upTo > bangkokToday()) return { error: "วันที่ไม่ถูกต้อง" };
    const amount = Math.round(Number(input.amount) * 100) / 100;
    if (!Number.isFinite(amount) || amount < 0 || amount > 1_000_000) return { error: "จำนวนเงินไม่ถูกต้อง" };
    const row = (await loadInterns(me.orgId, input.upTo)).rows.find((r) => r.employmentId === input.employmentId);
    if (!row || row.unpaid.length === 0) return { error: "ไม่มีวันค้างจ่ายแล้ว — รีเฟรชหน้า" };
    if (Math.abs(row.total - input.expected) > 0.005) return { error: "ยอดเปลี่ยนไปแล้ว — รีเฟรชหน้าแล้วตรวจอีกครั้ง" };
    const note = input.note.trim().slice(0, 200);
    if (Math.abs(amount - row.total) > 0.005 && !note) return { error: "จ่ายไม่เท่ายอดที่คิดได้ ต้องใส่หมายเหตุ" };
    const loadedAt = new Date();
    const raced = await prisma.$transaction(async (tx) => {
      // กันสองคนกดจ่ายคนเดียวกันพร้อมกัน
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`intern-pay:${me.orgId}:${input.employmentId}`}))`;
      const after = await tx.internPayment.count({ where: { orgId: me.orgId, employmentId: input.employmentId, voidedAt: null, createdAt: { gte: loadedAt } } });
      if (after > 0) return true;
      await tx.internPayment.create({
        data: { orgId: me.orgId, employmentId: input.employmentId, days: row.unpaid as unknown as object, computed: row.total, amount, note, paidByUserId: me.userId, paidByName: me.name },
      });
      return false;
    });
    if (raced) return { error: "มีคนบันทึกจ่ายคนนี้ไปแล้ว — รีเฟรชหน้า" };
    revalidatePath("/requests/interns");
    return { ok: true };
  } catch (error) {
    return { error: message(error) };
  }
}

/** ยกเลิกใบจ่าย (กดผิด) — วันในใบกลับไปค้างจ่าย เก็บประวัติว่าใครยกเลิก */
export async function voidInternPaymentAction(input: { id: string }): Promise<Result> {
  try {
    const me = await guard(REQ_PERMS.pay);
    const done = await prisma.internPayment.updateMany({ where: { orgId: me.orgId, id: input.id, voidedAt: null }, data: { voidedAt: new Date(), voidedByName: me.name } });
    if (done.count === 0) return { error: "ใบนี้ถูกยกเลิกไปแล้ว" };
    revalidatePath("/requests/interns");
    return { ok: true };
  } catch (error) {
    return { error: message(error) };
  }
}

/** ค่าแรงตั้งต้นของเด็กฝึกงาน (บาท/วัน) */
export async function saveInternRateAction(input: { baht: number }): Promise<Result> {
  try {
    const me = await guard(REQ_PERMS.settings);
    if (!Number.isInteger(input.baht) || input.baht <= 0 || input.baht > 10000) return { error: "ค่าแรงต้องเป็นจำนวนเต็ม 1–10,000 บาท" };
    await saveInternDailyRate(me.orgId, input.baht, me.userId);
    revalidatePath("/requests/interns");
    return { ok: true };
  } catch (error) {
    return { error: message(error) };
  }
}
