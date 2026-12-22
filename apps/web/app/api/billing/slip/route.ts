import { requireOrg } from "@smartboss/auth";

import { billingCaller, failureResponse } from "@/lib/billing/api";
import { submitSlip } from "@/lib/billing/service";

export const dynamic = "force-dynamic";

/**
 * ส่งสลิปโอนพร้อมเพย์ (multipart/form-data: months = จำนวนเดือน 1–36, slip = รูป JPG/PNG/WebP ไม่เกิน 8 MB)
 * ตรวจผ่านแล้วต่ออายุให้ทันที · ตรวจเองไม่ได้ = รอทีมแพลตฟอร์มตรวจ (status "pending")
 */
export async function POST(request: Request) {
  const caller = await billingCaller(await requireOrg().catch(() => null));
  if ("response" in caller) return caller.response;
  const form = await request.formData().catch(() => null);
  if (!form) return Response.json({ error: "ต้องส่งเป็น multipart/form-data" }, { status: 400 });
  const done = await submitSlip(caller.session, { months: Number(form.get("months")), slip: form.get("slip") });
  if (!done.ok) return failureResponse(done);
  return Response.json({ paymentId: done.paymentId, status: done.status, message: done.message }, { status: 201 });
}
