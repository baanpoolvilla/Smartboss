import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { audit, hasPermission, type OrgSession } from "@smartboss/auth";
import { prisma } from "@smartboss/database";

import { ADMIN_PERMS } from "@/modules/admin/permissions";
import { notifyUser } from "@/modules/maintenance/data/notify";
import { putFile } from "@/lib/storage";
import { approvePayment, platformReviewers, rejectPayment } from "./data";
import { payableTotal, sellerInfo, vatSettings } from "./receipt";
import { billingConfig, billingPrice, cardEnabled, isBillableOrg, isValidMonths, yearlyDiscountPercent } from "./rules";
import { checkSlip } from "./slip-check";
import { createCheckout, stripeConfig } from "./stripe";

/**
 * ขั้นตอนรับค่าบริการ — หน้าเว็บ (server action) และ API (/api/billing/*) เรียกชุดเดียวกัน (TOR แถว 21)
 * ไม่ redirect เอง: คืนผลให้ผู้เรียกจัดการ · บริษัท/ผู้ใช้มาจาก session เสมอ
 */
export type Failure = { ok: false; code: "forbidden" | "closed" | "invalid" | "limit" | "failed"; error: string };
export type Ok<T> = { ok: true } & T;

const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const fail = (code: Failure["code"], error: string): Failure => ({ ok: false, code, error });

/** ผู้ดูแลบริษัทเท่านั้น และเฉพาะบริษัทที่สมัครเอง */
async function gate(session: OrgSession): Promise<Failure | null> {
  if (!hasPermission(session, ADMIN_PERMS.orgManage)) return fail("forbidden", "ต้องเป็นผู้ดูแลบริษัท");
  const org = await prisma.organization.findUnique({ where: { id: session.orgId }, select: { signupSource: true } });
  if (!org || !isBillableOrg(org) || !billingPrice() || (!billingConfig() && !cardEnabled())) return fail("closed", "บริษัทนี้ไม่มีค่าบริการที่ต้องชำระ");
  return null;
}

export async function submitSlip(session: OrgSession, input: { months: number; slip: unknown }): Promise<Failure | Ok<{ paymentId: string; status: "approved" | "pending" | "rejected"; message: string }>> {
  const blocked = await gate(session);
  if (blocked) return blocked;
  const config = billingConfig();
  if (!config) return fail("closed", "ยังไม่เปิดรับโอนพร้อมเพย์");
  if (!isValidMonths(input.months)) return fail("invalid", "เลือกจำนวนเดือนไม่ถูกต้อง");
  if (!(input.slip instanceof File) || input.slip.size === 0) return fail("invalid", "ยังไม่ได้แนบสลิป");
  const slip = input.slip;
  const ext = EXT[slip.type];
  if (!ext || slip.size > 8 * 1024 * 1024) return fail("invalid", "สลิปต้องเป็นรูป JPG, PNG หรือ WebP ไม่เกิน 8MB");

  const slipHash = createHash("sha256").update(Buffer.from(await slip.arrayBuffer())).digest("hex");
  const used = await prisma.billingPayment.findFirst({ where: { orgId: session.orgId, slipHash, status: { not: "rejected" } }, select: { id: true } });
  if (used) return fail("invalid", "สลิปใบนี้ส่งมาแล้ว");
  // กันส่งรัว: มีรายการรอตรวจค้างได้ไม่เกิน 3
  if ((await prisma.billingPayment.count({ where: { orgId: session.orgId, status: "pending" } })) >= 3) return fail("limit", "มีสลิปรอตรวจอยู่ 3 รายการแล้ว รอผลก่อน");

  const months = input.months;
  const amount = payableTotal(config.pricePerMonth, months, yearlyDiscountPercent(), vatSettings());
  const slipUrl = await putFile(`${session.orgId}/billing`, slip, { ext });
  const row = await prisma.billingPayment.create({ data: { orgId: session.orgId, months, amount, slipUrl, slipHash, createdById: session.userId } });
  await audit({ userId: session.userId, action: "BILLING_SLIP_SUBMITTED", targetId: row.id, detail: { orgId: session.orgId, amount, months } });

  const verdict = await checkSlip(slip, { amount, notBefore: new Date(Date.now() - 3 * 86_400_000) });
  let message = "รับสลิปแล้ว รอตรวจสอบ";
  let status: "approved" | "pending" | "rejected" = "pending";
  if (verdict.result === "approved") {
    try {
      await approvePayment(session.orgId, row.id, { via: "auto", transRef: verdict.transRef });
      message = "ตรวจสลิปผ่านแล้ว ต่ออายุให้เรียบร้อย";
      status = "approved";
    } catch (err) {
      // transRef ซ้ำ = สลิปใบนี้ถูกใช้ไปแล้ว
      console.error("[billing] auto approve failed", err);
      await rejectPayment(session.orgId, row.id, "สลิปนี้ถูกใช้ไปแล้ว");
      message = "สลิปนี้ถูกใช้ไปแล้ว";
      status = "rejected";
    }
  } else if (verdict.result === "rejected") {
    await rejectPayment(session.orgId, row.id, verdict.reason);
    message = verdict.reason;
    status = "rejected";
  } else {
    await prisma.billingPayment.updateMany({ where: { id: row.id, orgId: session.orgId }, data: { note: verdict.reason } });
    // ระบบตรวจเองไม่ได้ → แจ้งทีมแพลตฟอร์มให้มาตรวจ (แจ้งไม่ได้ต้องไม่ทำให้การส่งสลิปพลาด)
    try {
      const org = await prisma.organization.findUnique({ where: { id: session.orgId }, select: { name: true } });
      for (const r of await platformReviewers()) {
        await notifyUser(r.orgId, r.id, { type: "billing_slip", referenceId: row.id, title: `สลิปค่าบริการรอตรวจ · ${org?.name ?? ""}`, body: `${months} เดือน ฿${amount.toLocaleString("th-TH", { minimumFractionDigits: 2 })} — ${verdict.reason}` });
      }
    } catch (error) {
      console.error("[billing] notify reviewers failed", error);
    }
  }
  return { ok: true, paymentId: row.id, status, message };
}

/** เริ่มจ่ายด้วยบัตร/พร้อมเพย์ออนไลน์ผ่าน Stripe — คืนลิงก์หน้าชำระเงิน · ผลชำระกลับมาทาง /api/webhooks/stripe แล้วต่ออายุให้เอง */
export async function startCardPayment(session: OrgSession, input: { months: number; origin: string }): Promise<Failure | Ok<{ paymentId: string; checkoutUrl: string; amount: number }>> {
  const blocked = await gate(session);
  if (blocked) return blocked;
  const stripe = stripeConfig();
  const price = billingPrice();
  if (!stripe || !cardEnabled()) return fail("closed", "ยังไม่เปิดรับชำระด้วยบัตร");
  if (!isValidMonths(input.months)) return fail("invalid", "เลือกจำนวนเดือนไม่ถูกต้อง");
  const months = input.months;
  // รายการบัตรที่ค้างเกิน 2 ชั่วโมง (ลูกค้าปิดหน้าชำระไปเฉย ๆ) ถือว่าหมดอายุ ไม่นับรวมกับโควตารอตรวจ
  await prisma.billingPayment.updateMany({
    where: { orgId: session.orgId, status: "pending", slipUrl: "", createdAt: { lt: new Date(Date.now() - 2 * 3_600_000) } },
    data: { status: "rejected", note: "หมดเวลาชำระ", decidedVia: "auto", decidedAt: new Date() },
  });
  if ((await prisma.billingPayment.count({ where: { orgId: session.orgId, status: "pending" } })) >= 3) return fail("limit", "มีรายการรอตรวจอยู่ 3 รายการแล้ว รอผลก่อน");

  const amount = payableTotal(price, months, yearlyDiscountPercent(), vatSettings());
  const id = randomUUID();
  await prisma.billingPayment.create({
    data: { id, orgId: session.orgId, months, amount, slipUrl: "", slipHash: `stripe:${id}`, note: "รอชำระผ่านหน้าชำระเงิน", createdById: session.userId },
  });
  try {
    const { url } = await createCheckout(stripe, {
      paymentId: id,
      orgId: session.orgId,
      months,
      amountBaht: amount,
      productName: sellerInfo().productName,
      successUrl: `${input.origin}/billing?msg=${encodeURIComponent("รับการชำระแล้ว ระบบกำลังต่ออายุให้ รอสักครู่แล้วรีเฟรชหน้านี้")}`,
      cancelUrl: `${input.origin}/billing`,
    });
    await audit({ userId: session.userId, action: "BILLING_CHECKOUT_STARTED", targetId: id, detail: { orgId: session.orgId, amount, months } });
    return { ok: true, paymentId: id, checkoutUrl: url, amount };
  } catch (error) {
    console.error("[billing] create checkout failed", error);
    await rejectPayment(session.orgId, id, "เปิดหน้าชำระเงินไม่สำเร็จ");
    return fail("failed", "เปิดหน้าชำระเงินไม่สำเร็จ ลองใหม่อีกครั้งหรือโอนด้วยพร้อมเพย์");
  }
}
