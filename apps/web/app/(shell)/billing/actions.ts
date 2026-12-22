"use server";

import { cookies, headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { audit, hasPermission, isSuperAdmin, requireAuth, requireOrg } from "@smartboss/auth";
import { prisma } from "@smartboss/database";

import { ADMIN_PERMS } from "@/modules/admin/permissions";
import { approvePayment, findForReview, rejectPayment } from "@/lib/billing/data";
import { startCardPayment, submitSlip } from "@/lib/billing/service";
import { LOCALE_COOKIE } from "@/lib/i18n";
import { normalizeBuyerProfile } from "@/lib/billing/receipt";
import { localize } from "./copy";
import { publicOrigin } from "@/lib/google-oauth";

/** กลับหน้าค่าบริการพร้อมข้อความ — แปลเป็นอังกฤษถ้าผู้ใช้เลือกภาษาอังกฤษไว้ */
const back = async (msg: string): Promise<never> => {
  const lang = (await cookies()).get(LOCALE_COOKIE)?.value === "en" ? "en" : "th";
  return redirect(`/billing?msg=${encodeURIComponent(localize(msg, lang))}`);
};

export async function submitSlipAction(form: FormData): Promise<void> {
  const session = await requireOrg();
  const done = await submitSlip(session, { months: Number(form.get("months")), slip: form.get("slip") });
  if (!done.ok && (done.code === "forbidden" || done.code === "closed")) redirect("/");
  revalidatePath("/billing");
  await back(done.ok ? done.message : done.error);
}

/** บันทึกข้อมูลผู้ซื้อสำหรับใบเสร็จ/ใบกำกับภาษี — ใบที่ออกไปแล้วไม่เปลี่ยน (เก็บข้อมูล ณ วันที่ออก) */
export async function saveBillingProfileAction(form: FormData): Promise<void> {
  const session = await requireOrg();
  if (!hasPermission(session, ADMIN_PERMS.orgManage)) redirect("/");
  const parsed = normalizeBuyerProfile(Object.fromEntries(form));
  if (!parsed.ok) await back(parsed.error);
  else {
    await prisma.organization.update({ where: { id: session.orgId }, data: { billingProfile: parsed.value } });
    await audit({ userId: session.userId, action: "BILLING_PROFILE_SAVED", targetId: session.orgId, detail: { orgId: session.orgId } });
    revalidatePath("/billing");
    await back("บันทึกข้อมูลสำหรับใบเสร็จแล้ว");
  }
}

/** จ่ายด้วยบัตร/พร้อมเพย์ผ่านหน้าชำระเงินของ Stripe — ผลชำระกลับมาทาง /api/webhooks/stripe แล้วต่ออายุให้เอง */
export async function payByCardAction(form: FormData): Promise<void> {
  const session = await requireOrg();
  const origin = publicOrigin(await headers(), process.env.NEXT_PUBLIC_APP_ORIGIN ?? "http://localhost:3000");
  const started = await startCardPayment(session, { months: Number(form.get("months")), origin });
  if (!started.ok && (started.code === "forbidden" || started.code === "closed")) redirect("/");
  if (!started.ok) await back(started.error);
  else redirect(started.checkoutUrl);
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
