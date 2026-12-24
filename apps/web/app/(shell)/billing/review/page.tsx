import { listForReview } from "@/lib/data-api/remote";
import { redirect } from "next/navigation";
import { CheckCircle2, Clock, CreditCard, ExternalLink, Receipt, XCircle } from "lucide-react";
import { isSuperAdmin, requireAuth } from "@smartboss/auth";
import { Button } from "@smartboss/ui/components/button";

import { AppScaffold } from "@/components/module/app-scaffold";
import { inputClass } from "@/modules/admin/components/ui";
import { sellerInfo, sellerMissing } from "@/lib/billing/receipt";
import { reviewPaymentAction } from "../actions";
import { getAreaTx } from "@/lib/area-tx/server";
import type { AreaTx } from "@/lib/area-tx/core";

export const dynamic = "force-dynamic";

const STATUS: Record<string, { label: string; cls: string; Icon: typeof Clock }> = {
  pending: { label: "รอตรวจ", cls: "bg-amber-50 text-(--tone-warn)", Icon: Clock },
  approved: { label: "ชำระแล้ว", cls: "bg-green-50 text-(--tone-ok)", Icon: CheckCircle2 },
  rejected: { label: "ไม่ผ่าน", cls: "bg-(--danger-bg) text-(--danger)", Icon: XCircle },
};
const baht = (n: number) => n.toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const when = (tx: AreaTx, d: Date) => d.toLocaleString(tx.en ? "en-GB" : "th-TH", { timeZone: "Asia/Bangkok", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** หน้าของทีมแพลตฟอร์ม: ตรวจสลิปที่ระบบตรวจเองไม่ได้ */
export default async function BillingReviewPage() {
  const tx = await getAreaTx("office-page");
  const session = await requireAuth();
  if (!isSuperAdmin(session)) redirect("/");
  const rows = await listForReview();
  const count = (s: string) => rows.filter((r) => r.status === s).length;
  const missing = sellerMissing(sellerInfo());

  return (
    <AppScaffold title={tx.raw("k165")} hideDefaultActions width="max-w-4xl">
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-5">
        {missing.length > 0 && (
          <p role="alert" className="rounded-(--radius) border border-amber-300 bg-amber-50 p-3.5 text-sm text-(--tone-warn)">{tx.raw("k166")}{missing.join(", ")}{tx.raw("k167")}{" "}
            <a href="/platform-settings" className="font-semibold underline">{tx.raw("k168")}</a>
          </p>
        )}
        <div className="grid grid-cols-3 gap-3">
          {(["pending", "approved", "rejected"] as const).map((s) => {
            const st = STATUS[s]!;
            return (
              <div key={s} className="rounded-(--radius-lg) border border-(--line) bg-(--bg) p-4 shadow-(--shadow-card)">
                <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${st.cls}`}>
                  <st.Icon className="h-3.5 w-3.5" aria-hidden />
                  {tx.label(st.label)}
                </span>
                <p className="mt-2 text-3xl font-bold text-(--ink)">{count(s)}</p>
              </div>
            );
          })}
        </div>

        <section className="rounded-(--radius-lg) border border-(--line) bg-(--bg) p-5 shadow-(--shadow-card) sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-bold text-(--ink)">{tx.raw("k169")}</h2>
            <a href="/billing/customers" className="text-sm font-semibold text-(--app-strong) hover:underline">{tx.raw("k170")}</a>
          </div>
          {rows.length === 0 && <p className="mt-3 text-sm text-(--ink-soft)">{tx.raw("k129")}</p>}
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
                        {p.months}{tx.raw("k130")}{baht(Number(p.amount))}
                      </p>
                      <p className="mt-0.5 text-xs text-(--ink-soft)">
                        {when(tx, p.createdAt)} · {online ? tx.raw("k131") : tx.raw("k171")}
                        {online && p.decidedVia === "gateway" ? tx.raw("k172") : ""}
                        {p.receiptNo ? tx("k173", { p0: String(p.receiptNo) }) : ""}
                      </p>
                      {p.note && <p className="mt-1 text-xs text-(--ink-soft)">{p.note}</p>}
                    </div>
                    <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${s.cls}`}>
                      <s.Icon className="h-3.5 w-3.5" aria-hidden />
                      {tx.label(s.label)}
                    </span>
                  </div>
                  {p.slipUrl && (
                    <a href={`/api/billing/slip/${p.id}`} target="_blank" rel="noreferrer" className="ml-[54px] inline-flex w-fit items-center gap-1.5 text-sm font-medium text-(--app-strong) hover:underline">
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden />{tx.raw("k138")}</a>
                  )}
                  {p.status === "pending" && (
                    <form action={reviewPaymentAction} className="ml-0 flex flex-col gap-2 rounded-(--radius) bg-(--bg-soft) p-3 sm:ml-[54px] sm:flex-row sm:items-center">
                      <input type="hidden" name="id" value={p.id} />
                      <input name="note" placeholder={tx.raw("k140")} className={`${inputClass} sm:flex-1`} />
                      <div className="flex gap-2">
                        <Button type="submit" name="decision" value="approve" className="flex-1 sm:flex-none">{tx.raw("k141")}</Button>
                        <Button type="submit" name="decision" value="reject" variant="outline" className="flex-1 sm:flex-none">{tx.raw("k142")}</Button>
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
