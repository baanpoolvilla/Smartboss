import { listForReview } from "@/lib/data-api/remote";
import { redirect } from "next/navigation";
import { isSuperAdmin, requireAuth } from "@smartboss/auth";
import { Button } from "@smartboss/ui/components/button";

import { AppScaffold } from "@/components/module/app-scaffold";
import { SectionCard, inputClass } from "@/modules/admin/components/ui";
import { reviewPaymentAction } from "../actions";

export const dynamic = "force-dynamic";

const STATUS: Record<string, string> = { pending: "รอตรวจ", approved: "ชำระแล้ว", rejected: "ไม่ผ่าน" };

/** หน้าของทีมแพลตฟอร์ม: ตรวจสลิปที่ระบบตรวจเองไม่ได้ */
export default async function BillingReviewPage() {
  const session = await requireAuth();
  if (!isSuperAdmin(session)) redirect("/");
  const rows = await listForReview();

  return (
    <AppScaffold title="ตรวจค่าบริการ" hideDefaultActions>
      <SectionCard title="รายการโอนของลูกค้า">
        {rows.length === 0 && <p className="text-sm text-(--ink-soft)">ยังไม่มีรายการ</p>}
        <ul className="divide-y divide-(--line)">
          {rows.map((p) => (
            <li key={p.id} className="flex flex-col gap-2 py-3 text-sm">
              <div className="flex items-baseline justify-between gap-3">
                <span>
                  <strong>{p.orgName}</strong> · {p.months} เดือน · {Number(p.amount).toLocaleString("th-TH", { minimumFractionDigits: 2 })} บาท
                  {p.note && <span className="block text-xs text-(--ink-soft)">{p.note}</span>}
                </span>
                <span className="shrink-0 font-semibold">{STATUS[p.status] ?? p.status}</span>
              </div>
              {p.slipUrl ? (
                <a href={`/api/billing/slip/${p.id}`} target="_blank" rel="noreferrer" className="w-fit underline">
                  ดูสลิป
                </a>
              ) : (
                <span className="text-xs text-(--ink-soft)">ชำระผ่านหน้าชำระเงิน (บัตร/พร้อมเพย์ผ่าน Stripe){p.decidedVia === "gateway" ? " · ระบบรับผลชำระแล้ว" : ""}</span>
              )}
              {p.status === "pending" && (
                <form action={reviewPaymentAction} className="flex flex-wrap items-center gap-2">
                  <input type="hidden" name="id" value={p.id} />
                  <input name="note" placeholder="เหตุผล (กรณีไม่ผ่าน)" className={inputClass} />
                  <Button type="submit" name="decision" value="approve">อนุมัติ</Button>
                  <Button type="submit" name="decision" value="reject" variant="outline">ไม่ผ่าน</Button>
                </form>
              )}
            </li>
          ))}
        </ul>
      </SectionCard>
    </AppScaffold>
  );
}
