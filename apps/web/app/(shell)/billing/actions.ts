"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { audit, hasPermission, isSuperAdmin, requireAuth, requireOrg } from "@smartboss/auth";
import { prisma } from "@smartboss/database";

import { ADMIN_PERMS } from "@/modules/admin/permissions";
import { approvePayment, findForReview, rejectPayment } from "@/lib/billing/data";
import { billingConfig, isBillableOrg, MONTH_CHOICES } from "@/lib/billing/rules";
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
  if (!(MONTH_CHOICES as readonly number[]).includes(months)) back("เลือกจำนวนเดือนไม่ถูกต้อง");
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

  const amount = Math.round(config.pricePerMonth * months * 100) / 100;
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
  }
  revalidatePath("/billing");
  back(message);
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
