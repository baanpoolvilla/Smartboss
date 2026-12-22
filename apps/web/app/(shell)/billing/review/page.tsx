import { listForReview } from "@/lib/data-api/remote";
import { redirect } from "next/navigation";
import { CheckCircle2, Clock, CreditCard, ExternalLink, Receipt, XCircle } from "lucide-react";
import { isSuperAdmin, requireAuth } from "@smartboss/auth";
import { Button } from "@smartboss/ui/components/button";

import { AppScaffold } from "@/components/module/app-scaffold";
import { inputClass } from "@/modules/admin/components/ui";
import { sellerInfo, sellerMissing } from "@/lib/billing/receipt";
import { reviewPaymentAction } from "../actions";

export const dynamic = "force-dynamic";

const STATUS: Record<string, { label: string; cls: string; Icon: typeof Clock }> = {
  pending: { label: "รอตรวจ", cls: "bg-amber-50 text-(--tone-warn)", Icon: Clock },
  approved: { label: "ชำระแล้ว", cls: "bg-green-50 text-(--tone-ok)", Icon: CheckCircle2 },
  rejected: { label: "ไม่ผ่าน", cls: "bg-(--danger-bg) text-(--danger)", Icon: XCircle },
};
const baht = (n: number) => n.toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const when = (d: Date) => d.toLocaleString("th-TH", { timeZone: "Asia/Bangkok", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** หน้าของทีมแพลตฟอร์ม: ตรวจสลิปที่ระบบตรวจเองไม่ได้ */
export default async function BillingReviewPage() {
  const session = await requireAuth();
  if (!isSuperAdmin(session)) redirect("/");
  const rows = await listForReview();
  const count = (s: string) => rows.filter((r) => r.status === s).length;
  const missing = sellerMissing(sellerInfo());

  return (
    <AppScaffold title="ตรวจค่าบริการ" hideDefaultActions width="max-w-4xl">
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-5">
        {missing.length > 0 && (
          <p role="alert" className="rounded-(--radius) border border-amber-300 bg-amber-50 p-3.5 text-sm text-(--tone-warn)">
            ข้อมูลผู้ออกใบเสร็จยังไม่ครบ ({missing.join(", ")}) — ใบเสร็จที่ออกตอนนี้จะไม่สมบูรณ์ ตั้งที่หน้า{" "}
            <a href="/platform-settings" className="font-semibold underline">ตั้งค่าแพลตฟอร์ม</a>
          </p>
        )}
        <div className="grid grid-cols-3 gap-3">
          {(["pending", "approved", "rejected"] as const).map((s) => {
            const st = STATUS[s]!;
            return (
              <div key={s} className="rounded-(--radius-lg) border border-(--line) bg-(--bg) p-4 shadow-(--shadow-card)">
                <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${st.cls}`}>
                  <st.Icon className="h-3.5 w-3.5" aria-hidden />
                  {st.label}
                </span>
                <p className="mt-2 text-3xl font-bold text-(--ink)">{count(s)}</p>
              </div>
            );
          })}
        </div>

        <section className="rounded-(--radius-lg) border border-(--line) bg-(--bg) p-5 shadow-(--shadow-card) sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-bold text-(--ink)">รายการชำระของลูกค้า</h2>
            <a href="/billing/customers" className="text-sm font-semibold text-(--app-strong) hover:underline">ดูแยกรายบริษัท ›</a>
          </div>
          {rows.length === 0 && <p className="mt-3 text-sm text-(--ink-soft)">ยังไม่มีรายการ</p>}
          <ul className="mt-3 divide-y divide-(--line)">
            {rows.map((p) => {
              const s = STATUS[p.status] ?? STATUS.pending!;
              const online = !p.slipUrl;
              return (
                <li key={p.id} className="flex flex-col gap-3 py-4">
                  <div className="flex items-start gap-3.5">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-(--bg-soft) text-(--ink-soft)">
                      {online ? <CreditCard className="h-4 w-4" aria-hidden /> : <Receipt className="h-4 w-4" aria-hidden />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-(--ink)"><a href={`/billing/customers/${p.orgId}`} className="hover:underline">{p.orgName}</a></p>
                      <p className="text-sm text-(--ink)">
                        {p.months} เดือน · ฿{baht(Number(p.amount))}
                      </p>
                      <p className="mt-0.5 text-xs text-(--ink-soft)">
                        {when(p.createdAt)} · {online ? "บัตร/พร้อมเพย์ออนไลน์ (Stripe)" : "โอนพร้อมเพย์"}
                        {online && p.decidedVia === "gateway" ? " · ระบบรับผลชำระแล้ว" : ""}
                        {p.receiptNo ? ` · ใบเสร็จ ${p.receiptNo}` : ""}
                      </p>
                      {p.note && <p className="mt-1 text-xs text-(--ink-soft)">{p.note}</p>}
                    </div>
                    <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${s.cls}`}>
                      <s.Icon className="h-3.5 w-3.5" aria-hidden />
                      {s.label}
                    </span>
                  </div>
                  {p.slipUrl && (
                    <a href={`/api/billing/slip/${p.id}`} target="_blank" rel="noreferrer" className="ml-[54px] inline-flex w-fit items-center gap-1.5 text-sm font-medium text-(--app-strong) hover:underline">
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                      ดูสลิป
                    </a>
                  )}
                  {p.status === "pending" && (
                    <form action={reviewPaymentAction} className="ml-0 flex flex-col gap-2 rounded-(--radius) bg-(--bg-soft) p-3 sm:ml-[54px] sm:flex-row sm:items-center">
                      <input type="hidden" name="id" value={p.id} />
                      <input name="note" placeholder="เหตุผล (กรณีไม่ผ่าน)" className={`${inputClass} sm:flex-1`} />
                      <div className="flex gap-2">
                        <Button type="submit" name="decision" value="approve" className="flex-1 sm:flex-none">อนุมัติ</Button>
                        <Button type="submit" name="decision" value="reject" variant="outline" className="flex-1 sm:flex-none">ไม่ผ่าน</Button>
                      </div>
                    </form>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </AppScaffold>
  );
}
