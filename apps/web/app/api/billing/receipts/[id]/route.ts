import { requireOrg } from "@smartboss/auth";

import { billingCaller } from "@/lib/billing/api";
import { loadReceipt } from "@/lib/billing/data";

export const dynamic = "force-dynamic";

/** ข้อมูลใบเสร็จ/ใบกำกับภาษีเป็น JSON (ผู้ขาย ผู้ซื้อ ยอดก่อน VAT VAT ยอดรวม) ไว้ให้ระบบบัญชีดึงไปใช้ · เฉพาะรายการที่ชำระแล้วของบริษัทตัวเอง */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const caller = await billingCaller(await requireOrg().catch(() => null));
  if ("response" in caller) return caller.response;
  const receipt = await loadReceipt((await params).id, { orgId: caller.session.orgId });
  if (!receipt) return Response.json({ error: "ไม่พบใบเสร็จ" }, { status: 404 });
  return Response.json(receipt.data);
}
