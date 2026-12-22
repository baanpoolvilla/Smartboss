import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, CheckCircle2, Clock, CreditCard, ExternalLink, FileText, Receipt, XCircle } from "lucide-react";
import { isSuperAdmin, requireAuth } from "@smartboss/auth";
import { Button } from "@smartboss/ui/components/button";

import { AppScaffold } from "@/components/module/app-scaffold";
import { inputClass } from "@/modules/admin/components/ui";
import { loadCustomer } from "@/lib/data-api/remote";
import { reviewPaymentAction } from "../../actions";

export const dynamic = "force-dynamic";

const baht = (n: number) => n.toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dt = (d: Date | null) => (d ? `${d.toLocaleString("th-TH", { timeZone: "Asia/Bangkok", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })} น.` : "—");
const STATUS: Record<string, { label: string; cls: string; Icon: typeof Clock }> = {
  pending: { label: "รอตรวจ", cls: "bg-amber-50 text-(--tone-warn)", Icon: Clock },
  approved: { label: "ชำระแล้ว", cls: "bg-green-50 text-(--tone-ok)", Icon: CheckCircle2 },
  rejected: { label: "ไม่ผ่าน", cls: "bg-(--danger-bg) text-(--danger)", Icon: XCircle },
};
const STATE: Record<string, string> = { active: "ใช้งานอยู่", trial: "ทดลองใช้", expired: "หมดอายุแล้ว", none: "ยังไม่ชำระ" };
const VIA: Record<string, string> = { auto: "ระบบตรวจสลิปอัตโนมัติ", gateway: "Stripe (ระบบรับผลชำระ)", admin: "ทีมงานกดอนุมัติ" };

/** รายละเอียดบริษัทลูกค้าหนึ่งราย (ทีมแพลตฟอร์ม): สถานะ ช่วงเวลาที่ครอบคลุม ทุกรายการชำระ ใครส่ง/ใครอนุมัติ สลิป ใบเสร็จ */
export default async function CustomerPage({ params }: { params: Promise<{ orgId: string }> }) {
  const session = await requireAuth();
  if (!isSuperAdmin(session)) redirect("/");
  const data = await loadCustomer((await params).orgId);
  if (!data) notFound();
  const { org, sub, periods, payments } = data;
  const days = sub.msLeft === null ? null : Math.floor(sub.msLeft / 86_400_000);
  const hours = sub.msLeft === null ? null : Math.floor((sub.msLeft % 86_400_000) / 3_600_000);

  return (
    <AppScaffold title={org.name} hideDefaultActions width="max-w-4xl">
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-5">
        <Link href="/billing/customers" className="inline-flex w-fit items-center gap-1.5 text-sm font-semibold text-(--app-strong) hover:underline">
          <ArrowLeft className="h-4 w-4" aria-hidden />
          บริษัทลูกค้าทั้งหมด
        </Link>

        <section className="rounded-(--radius-lg) bg-(--brand-navy) p-6 text-white shadow-(--shadow-card)">
          <p className="text-sm text-white/70">{org.code} · {STATE[sub.state]}</p>
          <p className="mt-1 text-2xl font-bold">{sub.until ? dt(sub.until) : "ยังไม่มีวันหมดอายุ"}</p>
          {days !== null && <p className="mt-1 text-sm text-white/80">เหลืออีก {days} วัน {hours} ชั่วโมง</p>}
          <dl className="mt-4 grid gap-x-6 gap-y-1 text-sm text-white/80 sm:grid-cols-2">
            <div><dt className="inline text-white/60">สมัครเมื่อ </dt><dd className="inline">{dt(org.createdAt)}</dd></div>
            <div><dt className="inline text-white/60">ทดลองใช้ถึง </dt><dd className="inline">{dt(org.trialEndsAt)}</dd></div>
            <div className="sm:col-span-2"><dt className="inline text-white/60">เจ้าของบริษัท </dt><dd className="inline">{data.owner || "—"}</dd></div>
            {org.billingProfile && (
              <div className="sm:col-span-2"><dt className="inline text-white/60">ข้อมูลออกใบเสร็จ </dt><dd className="inline">{org.billingProfile.name}{org.billingProfile.taxId ? ` · Tax ID ${org.billingProfile.taxId}` : ""}{org.billingProfile.country ? ` · ${org.billingProfile.country}` : ""}</dd></div>
            )}
          </dl>
        </section>

        {periods.length > 0 && (
          <section className="rounded-(--radius-lg) border border-(--line) bg-(--bg) p-5 shadow-(--shadow-card) sm:p-6">
            <h2 className="text-base font-bold text-(--ink)">ช่วงที่ชำระครอบคลุม</h2>
            <ul className="mt-3 flex flex-col gap-2 text-sm">
              {periods.map((p) => (
                <li key={p.id} className="flex flex-wrap justify-between gap-2 rounded-(--radius) bg-(--bg-soft) px-3.5 py-2.5">
                  <span className="font-medium text-(--ink)">{p.months} เดือน · ชำระ {dt(p.paidAt)}</span>
                  <span className="text-(--ink-soft)">{dt(p.from)} → {dt(p.to)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="rounded-(--radius-lg) border border-(--line) bg-(--bg) p-5 shadow-(--shadow-card) sm:p-6">
          <h2 className="text-base font-bold text-(--ink)">รายการชำระทั้งหมด ({payments.length})</h2>
          {payments.length === 0 && <p className="mt-3 text-sm text-(--ink-soft)">ยังไม่มีรายการ</p>}
          <ul className="mt-3 divide-y divide-(--line)">
            {payments.map((p) => {
              const s = STATUS[p.status] ?? STATUS.pending!;
              return (
                <li key={p.id} className="flex flex-col gap-2.5 py-4">
                  <div className="flex items-start gap-3.5">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-(--bg-soft) text-(--ink-soft)">
                      {p.channel === "card" ? <CreditCard className="h-4 w-4" aria-hidden /> : <Receipt className="h-4 w-4" aria-hidden />}
                    </span>
                    <div className="min-w-0 flex-1 text-sm">
                      <p className="font-bold text-(--ink)">{p.months} เดือน · ฿{baht(p.amount)}</p>
                      <p className="text-xs text-(--ink-soft)">
                        {p.channel === "card" ? "บัตร/พร้อมเพย์ออนไลน์ (Stripe)" : "โอนพร้อมเพย์ + สลิป"} · ส่งเมื่อ {dt(p.createdAt)}
                      </p>
                      <p className="text-xs text-(--ink-soft)">ผู้ทำรายการ: {p.submittedBy || "—"}</p>
                      {p.status !== "pending" && p.decidedAt && (
                        <p className="text-xs text-(--ink-soft)">
                          ตัดสินเมื่อ {dt(p.decidedAt)} · {VIA[p.decidedVia ?? ""] ?? "—"}
                          {p.decidedBy ? ` · ${p.decidedBy}` : ""}
                        </p>
                      )}
                      {p.note && p.status !== "approved" && <p className="mt-0.5 text-xs text-(--ink-soft)">หมายเหตุ: {p.note}</p>}
                      {p.status === "approved" && <p className="text-xs text-(--ink-soft)">ใช้งานได้ถึง {dt(p.paidUntil)}</p>}
                    </div>
                    <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${s.cls}`}>
                      <s.Icon className="h-3.5 w-3.5" aria-hidden />
                      {s.label}
                    </span>
                  </div>
                  <div className="ml-[54px] flex flex-wrap gap-4 text-sm font-medium text-(--app-strong)">
                    {p.hasSlip && (
                      <a href={`/api/billing/slip/${p.id}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 hover:underline">
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                        ดูสลิป
                      </a>
                    )}
                    {p.status === "approved" && (
                      <a href={`/billing/receipt/${p.id}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 hover:underline">
                        <FileText className="h-3.5 w-3.5" aria-hidden />
                        ใบเสร็จ {p.receiptNo ?? ""}
                      </a>
                    )}
                  </div>
                  {p.status === "pending" && (
                    <form action={reviewPaymentAction} className="flex flex-col gap-2 rounded-(--radius) bg-(--bg-soft) p-3 sm:ml-[54px] sm:flex-row sm:items-center">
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
