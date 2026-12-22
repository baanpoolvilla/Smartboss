import { billingStatus } from "@/lib/data-api/remote";
import Link from "next/link";
import { redirect } from "next/navigation";
import QRCode from "qrcode";
import { CalendarCheck, Check, CheckCircle2, Clock, CreditCard, Lock, QrCode, Receipt, ShieldCheck, Upload, XCircle, Zap } from "lucide-react";
import { hasPermission, requireOrg } from "@smartboss/auth";
import { Button } from "@smartboss/ui/components/button";

import { AppScaffold } from "@/components/module/app-scaffold";
import { ADMIN_PERMS } from "@/modules/admin/permissions";
import { billingConfig, billingPrice, cardEnabled, isBillableOrg, MONTH_CHOICES, nextPaidUntil } from "@/lib/billing/rules";
import { promptPayPayload } from "@/lib/billing/promptpay";
import { payByCardAction, submitSlipAction } from "./actions";

export const dynamic = "force-dynamic";

const day = (d: Date | null) => (d ? d.toLocaleDateString("th-TH", { timeZone: "Asia/Bangkok", day: "numeric", month: "long", year: "numeric" }) : "—");
const shortDay = (d: Date) => d.toLocaleDateString("th-TH", { timeZone: "Asia/Bangkok", day: "numeric", month: "short", year: "numeric" });
const baht = (n: number) => n.toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const bahtShort = (n: number) => n.toLocaleString("th-TH", { maximumFractionDigits: 0 });

const STATUS: Record<string, { label: string; cls: string; Icon: typeof Clock }> = {
  pending: { label: "รอตรวจ", cls: "bg-amber-50 text-(--tone-warn)", Icon: Clock },
  approved: { label: "ชำระแล้ว", cls: "bg-green-50 text-(--tone-ok)", Icon: CheckCircle2 },
  rejected: { label: "ไม่ผ่าน", cls: "bg-(--danger-bg) text-(--danger)", Icon: XCircle },
};

type Method = "card" | "qr";

export default async function BillingPage({ searchParams }: { searchParams: Promise<{ months?: string; method?: string; msg?: string }> }) {
  const session = await requireOrg();
  if (!hasPermission(session, ADMIN_PERMS.orgManage)) redirect("/");
  const config = billingConfig();
  const price = billingPrice();
  const card = cardEnabled();
  const { org, payments, paidUntil } = await billingStatus(session.orgId);
  // เปิดได้ด้วยพร้อมเพย์ (สลิป) หรือบัตร (Stripe) อย่างใดอย่างหนึ่ง
  if (!price || (!config && !card) || !org || !isBillableOrg(org)) redirect("/");

  const sp = await searchParams;
  const months = (MONTH_CHOICES as readonly number[]).includes(Number(sp.months)) ? Number(sp.months) : 1;
  const method: Method = sp.method === "qr" && config ? "qr" : sp.method === "card" && card ? "card" : card ? "card" : "qr";
  const amount = Math.round(price * months * 100) / 100;
  const now = new Date();
  const afterPay = nextPaidUntil(now, months, paidUntil, org.trialEndsAt);
  const payload = config ? promptPayPayload(config.promptPayId, amount) : null;
  const qr = payload ? await QRCode.toDataURL(payload, { width: 320, margin: 1 }) : null;

  // สถานะบนการ์ดด้านบน
  const active = paidUntil && paidUntil > now;
  const trial = !active && org.trialEndsAt && org.trialEndsAt > now;
  const expired = !active && !trial && (paidUntil || org.trialEndsAt);
  const until = active ? paidUntil : trial ? org.trialEndsAt : (paidUntil ?? org.trialEndsAt);
  const daysLeft = until && (active || trial) ? Math.max(0, Math.ceil((until.getTime() - now.getTime()) / 86_400_000)) : null;
  const badge = active
    ? { text: "ใช้งานอยู่", cls: "bg-white/15 text-white" }
    : trial
      ? { text: "ทดลองใช้ฟรี", cls: "bg-white/15 text-white" }
      : expired
        ? { text: "หมดอายุแล้ว", cls: "bg-red-500/90 text-white" }
        : { text: "ยังไม่ได้ชำระ", cls: "bg-white/15 text-white" };

  const href = (m: number, meth: Method) => `/billing?months=${m}&method=${meth}`;

  return (
    <AppScaffold title="ค่าบริการ" hideDefaultActions width="max-w-5xl">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
        {sp.msg && (
          <p role="status" className="flex items-start gap-2.5 rounded-(--radius) border border-(--line) bg-(--bg-soft) p-3.5 text-sm text-(--ink)">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-(--tone-info)" aria-hidden />
            <span>{sp.msg.slice(0, 200)}</span>
          </p>
        )}

        {/* สถานะการใช้งาน */}
        <section className="overflow-hidden rounded-(--radius-lg) bg-(--brand-navy) p-6 text-white shadow-(--shadow-card) sm:p-7">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${badge.cls}`}>
                <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden />
                {badge.text}
              </span>
              <p className="mt-4 text-sm text-white/70">{active || trial ? "ใช้งานได้ถึง" : "วันที่หมดอายุ"}</p>
              <p className="mt-0.5 text-3xl font-bold tracking-tight sm:text-4xl">{until ? day(until) : "ยังไม่มีการชำระ"}</p>
              {daysLeft !== null && <p className="mt-2 text-sm text-white/80">เหลืออีก {daysLeft.toLocaleString("th-TH")} วัน</p>}
            </div>
            <div className="rounded-(--radius) bg-white/10 px-4 py-3 text-right">
              <p className="text-xs text-white/70">ค่าบริการ</p>
              <p className="text-2xl font-bold">฿{bahtShort(price)}</p>
              <p className="text-xs text-white/70">ต่อเดือน</p>
            </div>
          </div>
        </section>

        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="flex min-w-0 flex-col gap-6">
            {/* 1. ระยะเวลา */}
            <section className="rounded-(--radius-lg) border border-(--line) bg-(--bg) p-5 shadow-(--shadow-card) sm:p-6">
              <h2 className="flex items-center gap-2.5 text-base font-bold text-(--ink)">
                <span className="grid h-6 w-6 place-items-center rounded-full bg-(--brand-navy) text-xs font-bold text-white">1</span>
                เลือกระยะเวลา
              </h2>
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {MONTH_CHOICES.map((m) => {
                  const on = m === months;
                  return (
                    <Link
                      key={m}
                      href={href(m, method)}
                      scroll={false}
                      aria-current={on ? "true" : undefined}
                      className={`relative flex min-h-[80px] flex-col justify-center rounded-(--radius) border-2 px-4 py-3 transition-colors ${
                        on ? "border-(--brand-navy) bg-(--bg-soft)" : "border-(--line) hover:border-(--ink-soft)"
                      }`}
                    >
                      {on && (
                        <span className="absolute right-2.5 top-2.5 grid h-5 w-5 place-items-center rounded-full bg-(--brand-navy) text-white">
                          <Check className="h-3 w-3" strokeWidth={3} aria-hidden />
                        </span>
                      )}
                      <span className="text-sm font-semibold text-(--ink)">{m} เดือน</span>
                      <span className="mt-1 text-lg font-bold text-(--ink)">฿{bahtShort(price * m)}</span>
                    </Link>
                  );
                })}
              </div>
            </section>

            {/* 2. วิธีชำระ */}
            <section className="rounded-(--radius-lg) border border-(--line) bg-(--bg) p-5 shadow-(--shadow-card) sm:p-6">
              <h2 className="flex items-center gap-2.5 text-base font-bold text-(--ink)">
                <span className="grid h-6 w-6 place-items-center rounded-full bg-(--brand-navy) text-xs font-bold text-white">2</span>
                ชำระเงิน
              </h2>

              {card && config && (
                <div role="tablist" aria-label="วิธีชำระเงิน" className="mt-4 grid grid-cols-2 gap-1.5 rounded-full bg-(--bg-soft) p-1.5">
                  {(
                    [
                      ["card", "บัตร / พร้อมเพย์ออนไลน์", CreditCard],
                      ["qr", "สแกน QR โอนเงิน", QrCode],
                    ] as const
                  ).map(([key, label, Icon]) => (
                    <Link
                      key={key}
                      role="tab"
                      aria-selected={method === key}
                      href={href(months, key)}
                      scroll={false}
                      className={`flex items-center justify-center gap-2 rounded-full px-3 py-2.5 text-center text-sm font-semibold transition-colors ${
                        method === key ? "bg-(--brand-navy) text-white shadow-sm" : "text-(--ink-soft) hover:text-(--ink)"
                      }`}
                    >
                      <Icon className="hidden h-4 w-4 sm:block" aria-hidden />
                      {label}
                    </Link>
                  ))}
                </div>
              )}

              {method === "card" && card && (
                <form action={payByCardAction} className="mt-5 flex flex-col gap-4">
                  <input type="hidden" name="months" value={months} />
                  <ul className="grid gap-3 text-sm text-(--ink) sm:grid-cols-2">
                    <li className="flex items-start gap-2.5"><Zap className="mt-0.5 h-4 w-4 shrink-0 text-(--tone-info)" aria-hidden />ต่ออายุให้ทันทีที่ชำระ ไม่ต้องแนบสลิป</li>
                    <li className="flex items-start gap-2.5"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-(--tone-info)" aria-hidden />ชำระผ่านหน้าที่ปลอดภัยของ Stripe เราไม่เก็บข้อมูลบัตร</li>
                    <li className="flex items-start gap-2.5"><CreditCard className="mt-0.5 h-4 w-4 shrink-0 text-(--tone-info)" aria-hidden />รับบัตรเครดิต/เดบิต Visa, Mastercard, JCB</li>
                    <li className="flex items-start gap-2.5"><QrCode className="mt-0.5 h-4 w-4 shrink-0 text-(--tone-info)" aria-hidden />หรือเลือกจ่ายด้วย PromptPay ในหน้าชำระเงิน</li>
                  </ul>
                  <Button type="submit" className="h-12 w-full gap-2 text-base">
                    <Lock className="h-4 w-4" aria-hidden />
                    ชำระ ฿{baht(amount)}
                  </Button>
                </form>
              )}

              {method === "qr" && config && (
                <div className="mt-5 grid gap-6 md:grid-cols-[auto_minmax(0,1fr)] md:items-start">
                  <div className="mx-auto w-full max-w-[300px] overflow-hidden rounded-(--radius-lg) border border-(--line) bg-white shadow-(--shadow-card)">
                    <div className="bg-[#1b4f8a] px-4 py-2.5 text-center text-sm font-bold tracking-wide text-white">PromptPay · พร้อมเพย์</div>
                    {qr ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={qr} alt={`QR พร้อมเพย์ ${baht(amount)} บาท`} width={260} height={260} className="mx-auto mt-4 aspect-square w-[260px] max-w-[86%]" />
                    ) : (
                      <p className="p-6 text-sm text-red-600">ตั้งเลขพร้อมเพย์ของระบบไม่ถูกต้อง แจ้งทีมงาน</p>
                    )}
                    <div className="px-4 pb-4 pt-2 text-center">
                      <p className="text-xs text-(--ink-soft)">ยอดที่ต้องโอน</p>
                      <p className="text-2xl font-bold text-(--ink)">฿{baht(amount)}</p>
                    </div>
                  </div>

                  <div className="flex flex-col gap-4">
                    <ol className="flex flex-col gap-3 text-sm text-(--ink)">
                      {["เปิดแอปธนาคาร แล้วสแกน QR นี้ ยอดเงินใส่ให้แล้ว", "โอนเสร็จ บันทึกสลิปเก็บไว้", "แนบสลิปด้านล่าง ระบบตรวจและต่ออายุให้"].map((t, i) => (
                        <li key={t} className="flex items-start gap-3">
                          <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-(--bg-soft) text-xs font-bold text-(--ink)">{i + 1}</span>
                          <span className="pt-0.5">{t}</span>
                        </li>
                      ))}
                    </ol>
                    <form action={submitSlipAction} className="flex flex-col gap-3">
                      <input type="hidden" name="months" value={months} />
                      <label className="flex cursor-pointer flex-col items-center gap-2 rounded-(--radius) border-2 border-dashed border-(--line) bg-(--bg-soft) p-4 text-center transition-colors hover:border-(--brand-navy)">
                        <Upload className="h-5 w-5 text-(--ink-soft)" aria-hidden />
                        <span className="text-sm font-semibold text-(--ink)">แนบสลิปการโอน</span>
                        <span className="text-xs text-(--ink-soft)">รูป JPG, PNG หรือ WebP ไม่เกิน 8 MB</span>
                        <input
                          type="file"
                          name="slip"
                          accept="image/jpeg,image/png,image/webp"
                          required
                          className="w-full text-xs text-(--ink-soft) file:mr-3 file:cursor-pointer file:rounded-full file:border-0 file:bg-(--brand-navy) file:px-4 file:py-2 file:text-xs file:font-semibold file:text-white"
                        />
                      </label>
                      <Button type="submit" className="h-12 w-full gap-2 text-base">
                        <Receipt className="h-4 w-4" aria-hidden />
                        ส่งสลิป
                      </Button>
                    </form>
                  </div>
                </div>
              )}
            </section>
          </div>

          {/* สรุปรายการ */}
          <aside className="lg:sticky lg:top-4">
            <section className="rounded-(--radius-lg) border border-(--line) bg-(--bg) p-5 shadow-(--shadow-card) sm:p-6">
              <h2 className="text-base font-bold text-(--ink)">สรุปรายการ</h2>
              <dl className="mt-4 flex flex-col gap-3 text-sm">
                <div className="flex justify-between gap-3"><dt className="text-(--ink-soft)">แพ็กเกจ</dt><dd className="font-medium text-(--ink)">SmartBoss · {months} เดือน</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-(--ink-soft)">ราคา</dt><dd className="font-medium text-(--ink)">฿{bahtShort(price)} × {months}</dd></div>
                <div className="flex justify-between gap-3 border-t border-(--line) pt-3 text-base"><dt className="font-bold text-(--ink)">ยอดรวม</dt><dd className="font-bold text-(--ink)">฿{baht(amount)}</dd></div>
              </dl>
              <div className="mt-4 flex items-start gap-2.5 rounded-(--radius) bg-(--bg-soft) p-3.5 text-sm">
                <CalendarCheck className="mt-0.5 h-4 w-4 shrink-0 text-(--tone-ok)" aria-hidden />
                <p className="text-(--ink)">
                  หลังชำระ ใช้งานได้ถึง <strong>{day(afterPay)}</strong>
                  <span className="mt-0.5 block text-xs text-(--ink-soft)">ชำระก่อนหมดอายุไม่เสียวันที่เหลือ</span>
                </p>
              </div>
            </section>
          </aside>
        </div>

        {/* ประวัติ */}
        {payments.length > 0 && (
          <section className="rounded-(--radius-lg) border border-(--line) bg-(--bg) p-5 shadow-(--shadow-card) sm:p-6">
            <h2 className="text-base font-bold text-(--ink)">ประวัติการชำระ</h2>
            <ul className="mt-3 divide-y divide-(--line)">
              {payments.map((p) => {
                const s = STATUS[p.status] ?? STATUS.pending!;
                const online = !p.slipUrl;
                return (
                  <li key={p.id} className="flex items-center gap-3.5 py-3.5">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-(--bg-soft) text-(--ink-soft)">
                      {online ? <CreditCard className="h-4 w-4" aria-hidden /> : <Receipt className="h-4 w-4" aria-hidden />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-(--ink)">
                        {p.months} เดือน · ฿{baht(Number(p.amount))}
                      </p>
                      <p className="text-xs text-(--ink-soft)">
                        {shortDay(p.createdAt)} · {online ? "บัตร/พร้อมเพย์ออนไลน์" : "โอนพร้อมเพย์"}
                        {p.note && p.status !== "approved" ? ` · ${p.note}` : ""}
                      </p>
                    </div>
                    <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${s.cls}`}>
                      <s.Icon className="h-3.5 w-3.5" aria-hidden />
                      {s.label}
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </div>
    </AppScaffold>
  );
}
