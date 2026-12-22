"use server";

import { createHash, randomUUID } from "node:crypto";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { audit, hasPermission, isSuperAdmin, requireAuth, requireOrg } from "@smartboss/auth";
import { prisma } from "@smartboss/database";

import { ADMIN_PERMS } from "@/modules/admin/permissions";
import { approvePayment, findForReview, platformReviewers, rejectPayment } from "@/lib/billing/data";
import { notifyUser } from "@/modules/maintenance/data/notify";
import { billingConfig, billingPrice, cardEnabled, isBillableOrg, isValidMonths, yearlyDiscountPercent } from "@/lib/billing/rules";
import { normalizeBuyerProfile, payableTotal, sellerInfo, vatSettings } from "@/lib/billing/receipt";
import { createCheckout, stripeConfig } from "@/lib/billing/stripe";
import { publicOrigin } from "@/lib/google-oauth";
import { checkSlip } from "@/lib/billing/slip-check";
import { putFile } from "@/lib/storage";

const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const back = (msg: string): never => redirect(`/billing?msg=${encodeURIComponent(msg)}`);

export async function submitSlipAction(form: FormData): Promise<void> {
  const session = await requireOrg();
  if (!hasPermission(session, ADMIN_PERMS.orgManage)) redirect("/");
  const config = billingConfig();
  const org = await prisma.organization.findUnique({ where: { id: session.orgId }, select: { signupSource: true } });
  if (!config || !org || !isBillableOrg(org)) redirect("/");

  const months = Number(form.get("months"));
  if (!isValidMonths(months)) back("เลือกจำนวนเดือนไม่ถูกต้อง");
  const file = form.get("slip");
  if (!(file instanceof File) || file.size === 0) back("ยังไม่ได้แนบสลิป");
  const slip = file as File;
  const ext = EXT[slip.type];
  if (!ext || slip.size > 8 * 1024 * 1024) back("สลิปต้องเป็นรูป JPG, PNG หรือ WebP ไม่เกิน 8MB");

  const slipHash = createHash("sha256").update(Buffer.from(await slip.arrayBuffer())).digest("hex");
  const used = await prisma.billingPayment.findFirst({ where: { orgId: session.orgId, slipHash, status: { not: "rejected" } }, select: { id: true } });
  if (used) back("สลิปใบนี้ส่งมาแล้ว");
  // กันส่งรัว: มีรายการรอตรวจค้างได้ไม่เกิน 3
  if ((await prisma.billingPayment.count({ where: { orgId: session.orgId, status: "pending" } })) >= 3) back("มีสลิปรอตรวจอยู่ 3 รายการแล้ว รอผลก่อน");

  const amount = payableTotal(config.pricePerMonth, months, yearlyDiscountPercent(), vatSettings());
  const slipUrl = await putFile(`${session.orgId}/billing`, slip, { ext: ext! });
  const row = await prisma.billingPayment.create({
    data: { orgId: session.orgId, months, amount, slipUrl, slipHash, createdById: session.userId },
  });
  await audit({ userId: session.userId, action: "BILLING_SLIP_SUBMITTED", targetId: row.id, detail: { orgId: session.orgId, amount, months } });

  const verdict = await checkSlip(slip, { amount, notBefore: new Date(Date.now() - 3 * 86_400_000) });
  let message = "รับสลิปแล้ว รอตรวจสอบ";
  if (verdict.result === "approved") {
    try {
      await approvePayment(session.orgId, row.id, { via: "auto", transRef: verdict.transRef });
      message = "ตรวจสลิปผ่านแล้ว ต่ออายุให้เรียบร้อย";
    } catch (err) {
      // transRef ซ้ำ = สลิปใบนี้ถูกใช้ไปแล้ว
      console.error("[billing] auto approve failed", err);
      await rejectPayment(session.orgId, row.id, "สลิปนี้ถูกใช้ไปแล้ว");
      message = "สลิปนี้ถูกใช้ไปแล้ว";
    }
  } else if (verdict.result === "rejected") {
    await rejectPayment(session.orgId, row.id, verdict.reason);
    message = verdict.reason;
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
  revalidatePath("/billing");
  back(message);
}

/** บันทึกข้อมูลผู้ซื้อสำหรับใบเสร็จ/ใบกำกับภาษี — ใบที่ออกไปแล้วไม่เปลี่ยน (เก็บข้อมูล ณ วันที่ออก) */
export async function saveBillingProfileAction(form: FormData): Promise<void> {
  const session = await requireOrg();
  if (!hasPermission(session, ADMIN_PERMS.orgManage)) redirect("/");
  const parsed = normalizeBuyerProfile(Object.fromEntries(form));
  if (!parsed.ok) back(parsed.error);
  else {
    await prisma.organization.update({ where: { id: session.orgId }, data: { billingProfile: parsed.value } });
    await audit({ userId: session.userId, action: "BILLING_PROFILE_SAVED", targetId: session.orgId, detail: { orgId: session.orgId } });
    revalidatePath("/billing");
    back("บันทึกข้อมูลสำหรับใบเสร็จแล้ว");
  }
}

/** จ่ายด้วยบัตร/พร้อมเพย์ผ่านหน้าชำระเงินของ Stripe — ผลชำระกลับมาทาง /api/webhooks/stripe แล้วต่ออายุให้เอง */
export async function payByCardAction(form: FormData): Promise<void> {
  const session = await requireOrg();
  if (!hasPermission(session, ADMIN_PERMS.orgManage)) redirect("/");
  const stripe = stripeConfig();
  const price = billingPrice();
  const org = await prisma.organization.findUnique({ where: { id: session.orgId }, select: { signupSource: true } });
  if (!stripe || !price || !cardEnabled() || !org || !isBillableOrg(org)) redirect("/");

  const months = Number(form.get("months"));
  if (!isValidMonths(months)) back("เลือกจำนวนเดือนไม่ถูกต้อง");
  // รายการบัตรที่ค้างเกิน 2 ชั่วโมง (ลูกค้าปิดหน้าชำระไปเฉย ๆ) ถือว่าหมดอายุ ไม่นับรวมกับโควตารอตรวจ
  await prisma.billingPayment.updateMany({
    where: { orgId: session.orgId, status: "pending", slipUrl: "", createdAt: { lt: new Date(Date.now() - 2 * 3_600_000) } },
    data: { status: "rejected", note: "หมดเวลาชำระ", decidedVia: "auto", decidedAt: new Date() },
  });
  if ((await prisma.billingPayment.count({ where: { orgId: session.orgId, status: "pending" } })) >= 3) back("มีรายการรอตรวจอยู่ 3 รายการแล้ว รอผลก่อน");

  const amount = payableTotal(price, months, yearlyDiscountPercent(), vatSettings());
  const id = randomUUID();
  await prisma.billingPayment.create({
    data: { id, orgId: session.orgId, months, amount, slipUrl: "", slipHash: `stripe:${id}`, note: "รอชำระผ่านหน้าชำระเงิน", createdById: session.userId },
  });
  const origin = publicOrigin(await headers(), process.env.NEXT_PUBLIC_APP_ORIGIN ?? "http://localhost:3000");
  let url: string;
  try {
    ({ url } = await createCheckout(stripe, {
      paymentId: id,
      orgId: session.orgId,
      months,
      amountBaht: amount,
      productName: sellerInfo().productName,
      successUrl: `${origin}/billing?msg=${encodeURIComponent("รับการชำระแล้ว ระบบกำลังต่ออายุให้ รอสักครู่แล้วรีเฟรชหน้านี้")}`,
      cancelUrl: `${origin}/billing`,
    }));
  } catch (error) {
    console.error("[billing] create checkout failed", error);
    await rejectPayment(session.orgId, id, "เปิดหน้าชำระเงินไม่สำเร็จ");
    back("เปิดหน้าชำระเงินไม่สำเร็จ ลองใหม่อีกครั้งหรือโอนด้วยพร้อมเพย์");
  }
  await audit({ userId: session.userId, action: "BILLING_CHECKOUT_STARTED", targetId: id, detail: { orgId: session.orgId, amount, months } });
  redirect(url!);
}

export async function reviewPaymentAction(form: FormData): Promise<void> {
  const session = await requireAuth();
  if (!isSuperAdmin(session)) redirect("/");
  const row = await findForReview(String(form.get("id") ?? ""));
  if (row) {
    const approve = form.get("decision") === "approve";
    if (approve) await approvePayment(row.orgId, row.id, { via: "admin", userId: session.userId });
    else await rejectPayment(row.orgId, row.id, String(form.get("note") ?? "").trim().slice(0, 200) || "ไม่ผ่านการตรวจ", session.userId);
    await audit({ userId: session.userId, action: approve ? "BILLING_APPROVED" : "BILLING_REJECTED", targetId: row.id, detail: { orgId: row.orgId } });
  }
  revalidatePath("/billing/review");
}
