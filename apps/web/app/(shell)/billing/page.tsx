import { billingStatus } from "@/lib/data-api/remote";
import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import QRCode from "qrcode";
import { Building2, CalendarCheck, CalendarPlus, FileText, Flag, Gift, Check, CheckCircle2, Clock, CreditCard, Lock, QrCode, Receipt, ShieldCheck, Upload, XCircle, Zap } from "lucide-react";
import { hasPermission, requireOrg } from "@smartboss/auth";
import { Button } from "@smartboss/ui/components/button";

import { AppScaffold } from "@/components/module/app-scaffold";
import { ADMIN_PERMS } from "@/modules/admin/permissions";
import { payableTotal, sellerInfo, splitVat, vatSettings, type BuyerProfile } from "@/lib/billing/receipt";
import { billingAmount, billingConfig, billingPrice, cardEnabled, coveragePeriods, isBillableOrg, isValidMonths, nextPaidUntil, yearlyDiscountPercent } from "@/lib/billing/rules";
import { LanguageSwitch } from "@/components/language-switch";
import { LOCALE_COOKIE } from "@/lib/i18n";
import { COPY, localize, type Lang } from "./copy";
import { Countdown } from "./countdown";
import { promptPayPayload } from "@/lib/billing/promptpay";
import { payByCardAction, saveBillingProfileAction, submitSlipAction } from "./actions";
import { getAreaTx } from "@/lib/area-tx/server";

export const dynamic = "force-dynamic";

const fieldClass = "h-11 w-full rounded-(--radius) border border-(--line) bg-(--bg) px-3 text-sm text-(--ink) focus-visible:border-(--brand-navy) focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-(--brand-navy)/20";
/** ตัวจัดรูปแบบวันที่/เงินตามภาษา (ไทย = พ.ศ. · อังกฤษ = ค.ศ. เวลาไทย) */
function formatters(lang: Lang) {
  const loc = COPY[lang].locale;
  const zone = { timeZone: "Asia/Bangkok" } as const;
  return {
    day: (d: Date | null) => (d ? d.toLocaleDateString(loc, { ...zone, day: "numeric", month: "long", year: "numeric" }) : "—"),
    dt: (d: Date) => `${d.toLocaleString(loc, { ...zone, day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}${lang === "th" ? " น." : ""}`,
    shortDay: (d: Date) => d.toLocaleDateString(loc, { ...zone, day: "numeric", month: "short", year: "numeric" }),
    time: (d: Date) => d.toLocaleTimeString(loc, { ...zone, hour: "2-digit", minute: "2-digit" }),
    baht: (n: number) => n.toLocaleString(loc, { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    /** จำนวนเต็มไม่มีทศนิยม · มีเศษสตางค์แสดงสองตำแหน่ง (ต้องตรงกับยอดรวมที่จ่ายจริง) */
    bahtShort: (n: number) => (Number.isInteger(n) ? n.toLocaleString(loc) : n.toLocaleString(loc, { minimumFractionDigits: 2, maximumFractionDigits: 2 })),
  };
}

const STATUS: Record<string, { cls: string; Icon: typeof Clock }> = {
  pending: { cls: "bg-amber-50 text-(--tone-warn)", Icon: Clock },
  approved: { cls: "bg-green-50 text-(--tone-ok)", Icon: CheckCircle2 },
  rejected: { cls: "bg-(--danger-bg) text-(--danger)", Icon: XCircle },
};

type Method = "card" | "qr";

export default async function BillingPage({ searchParams }: { searchParams: Promise<{ months?: string; plan?: string; method?: string; msg?: string }> }) {
  const tr = await getAreaTx("office-ui");
  const tx = await getAreaTx("office-page");
  const session = await requireOrg();
  const lang: Lang = (await cookies()).get(LOCALE_COOKIE)?.value === "en" ? "en" : "th";
  const L = COPY[lang];
  const { day, dt, shortDay, time, baht, bahtShort } = formatters(lang);
  if (!hasPermission(session, ADMIN_PERMS.orgManage)) redirect("/");
  const config = billingConfig();
  const price = billingPrice();
  const card = cardEnabled();
  const { org, payments, paidUntil } = await billingStatus(session.orgId);
  // เปิดได้ด้วยพร้อมเพย์ (สลิป) หรือบัตร (Stripe) อย่างใดอย่างหนึ่ง
  if (!price || (!config && !card) || !org || !isBillableOrg(org)) redirect("/");

  const sp = await searchParams;
  // รายเดือน = 1–12 เดือน · รายปี = 1/2/3 ปี (12/24/36 เดือน)
  const asked = isValidMonths(Number(sp.months)) ? Number(sp.months) : 1;
  const plan: "month" | "year" = asked > 12 || sp.plan === "year" ? "year" : "month";
  const months = plan === "year" ? Math.min(36, Math.max(12, Math.ceil(asked / 12) * 12)) : asked;
  const method: Method = sp.method === "qr" && config ? "qr" : sp.method === "card" && card ? "card" : card ? "card" : "qr";
  const discount = yearlyDiscountPercent();
  const vat = vatSettings();
  const product = sellerInfo().productName;
  const profile = (org.billingProfile as BuyerProfile | null) ?? null;
  const amount = payableTotal(price, months, discount, vat); // ยอดที่ลูกค้าจ่ายจริง (รวม VAT)
  const net = billingAmount(price, months, discount); // หลังส่วนลด ก่อนบวก VAT (กรณียังไม่รวม VAT)
  const fullPrice = price * months;
  const vatParts = splitVat(amount, vat.percent);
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
    ? { text: L.status.active, cls: "bg-white/15 text-white" }
    : trial
      ? { text: L.status.trial, cls: "bg-white/15 text-white" }
      : expired
        ? { text: L.status.expired, cls: "bg-red-500/90 text-white" }
        : { text: L.status.none, cls: "bg-white/15 text-white" };

  // ไทม์ไลน์: สมัคร → ทดลองใช้ → แต่ละครั้งที่ชำระ → หมดอายุ
  const periods = coveragePeriods(payments.filter((p) => p.status === "approved"), org.trialEndsAt);
  const timeline: { key: string; title: string; detail: string; Icon: typeof Flag; tone: string }[] = [
    { key: "signup", title: L.tSignup, detail: dt(org.createdAt), Icon: CalendarPlus, tone: "bg-(--brand-navy) text-white" },
  ];
  if (org.trialEndsAt) {
    timeline.push({
      key: "trial",
      title: L.tTrial(Math.max(1, Math.round((org.trialEndsAt.getTime() - org.createdAt.getTime()) / 86_400_000))),
      detail: L.tRange(dt(org.createdAt), dt(org.trialEndsAt)),
      Icon: Gift,
      tone: "bg-(--bg-soft) text-(--ink)",
    });
  }
  for (const [i, r] of periods.entries()) {
    timeline.push({
      key: r.id,
      title: L.tPaid(i === 0 ? L.tFirst : L.tRenew, r.months, dt(r.paidAt)),
      detail: L.tCovers(dt(r.from), dt(r.to)),
      Icon: CheckCircle2,
      tone: "bg-green-50 text-(--tone-ok)",
    });
  }
  if (until) {
    timeline.push({
      key: "end",
      title: active || trial ? L.tWillExpire : L.tExpiredAt,
      detail: `${dt(until)}${daysLeft !== null ? L.tDaysLeft(daysLeft) : ""}`,
      Icon: Flag,
      tone: active || trial ? "bg-amber-50 text-(--tone-warn)" : "bg-(--danger-bg) text-(--danger)",
    });
  }

  const href = (m: number, meth: Method, pl: "month" | "year" = plan) => `/billing?months=${m}&plan=${pl}&method=${meth}`;
  const untilFor = (m: number) => nextPaidUntil(now, m, paidUntil, org.trialEndsAt);

  return (
    <AppScaffold title={L.title} hideDefaultActions width="max-w-5xl">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
        <div className="flex justify-end"><LanguageSwitch locale={lang} /></div>
        {sp.msg && (
          <p role="status" className="flex items-start gap-2.5 rounded-(--radius) border border-(--line) bg-(--bg-soft) p-3.5 text-sm text-(--ink)">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-(--tone-info)" aria-hidden />
            <span>{localize(sp.msg.slice(0, 200), lang)}</span>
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
              <p className="mt-4 text-sm text-white/70">{active || trial ? L.usableUntil : L.expiryDate}</p>
              <p className="mt-0.5 text-3xl font-bold tracking-tight sm:text-4xl">{until ? day(until) : L.notPaidYet}</p>
              {until && <p className="mt-1 text-sm text-white/70">{L.time(time(until))}</p>}
              {(active || trial) && until && (
                <div className="mt-4">
                  <p className="mb-2 text-xs text-white/70">{L.timeLeft}</p>
                  <Countdown until={until.getTime()} serverNow={now.getTime()} lang={lang} />
                </div>
              )}
            </div>
            <div className="rounded-(--radius) bg-white/10 px-4 py-3 text-right">
              <p className="text-xs text-white/70">{L.fee}</p>
              <p className="text-2xl font-bold">฿{bahtShort(price)}</p>
              <p className="text-xs text-white/70">{L.perMonth}{vat.percent > 0 ? (vat.includesVat ? L.inclVat : L.exclVat) : ""}</p>
            </div>
          </div>
        </section>

        {/* ช่วงเวลาการใช้งาน */}
        <section className="rounded-(--radius-lg) border border-(--line) bg-(--bg) p-5 shadow-(--shadow-card) sm:p-6">
          <h2 className="text-base font-bold text-(--ink)">{L.timelineTitle}</h2>
          <ol className="mt-4 flex flex-col">
            {timeline.map((t, i) => (
              <li key={t.key} className="relative flex gap-4 pb-5 last:pb-0">
                {i < timeline.length - 1 && <span className="absolute left-[15px] top-8 h-[calc(100%-1.5rem)] w-px bg-(--line)" aria-hidden />}
                <span className={`z-10 grid h-8 w-8 shrink-0 place-items-center rounded-full ${t.tone}`}>
                  <t.Icon className="h-4 w-4" aria-hidden />
                </span>
                <div className="min-w-0 pt-0.5">
                  <p className="text-sm font-semibold text-(--ink)">{t.title}</p>
                  <p className="text-sm text-(--ink-soft)">{t.detail}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="flex min-w-0 flex-col gap-6">
            {/* 1. ระยะเวลา */}
            <section className="rounded-(--radius-lg) border border-(--line) bg-(--bg) p-5 shadow-(--shadow-card) sm:p-6">
              <h2 className="flex items-center gap-2.5 text-base font-bold text-(--ink)">
                <span className="grid h-6 w-6 place-items-center rounded-full bg-(--brand-navy) text-xs font-bold text-white">1</span>
                {L.step1}
              </h2>

              <div role="tablist" aria-label={L.tabsLabel} className="mt-4 grid grid-cols-2 gap-1.5 rounded-full bg-(--bg-soft) p-1.5">
                {(
                  [
                    ["month", L.monthly, 1],
                    ["year", L.yearly, 12],
                  ] as const
                ).map(([key, label, start]) => (
                  <Link
                    key={key}
                    role="tab"
                    aria-selected={plan === key}
                    href={href(plan === key ? months : start, method, key)}
                    scroll={false}
                    className={`rounded-full px-3 py-2.5 text-center text-sm font-semibold transition-colors ${
                      plan === key ? "bg-(--brand-navy) text-white shadow-sm" : "text-(--ink-soft) hover:text-(--ink)"
                    }`}
                  >
                    {label}
                  </Link>
                ))}
              </div>

              {plan === "month" ? (
                <div className="mt-4 grid grid-cols-4 gap-2 sm:grid-cols-6">
                  {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                    <Link
                      key={m}
                      href={href(m, method, "month")}
                      scroll={false}
                      aria-current={m === months ? "true" : undefined}
                      className={`flex h-14 flex-col items-center justify-center rounded-(--radius) border-2 text-center transition-colors ${
                        m === months ? "border-(--brand-navy) bg-(--brand-navy) text-white" : "border-(--line) text-(--ink) hover:border-(--ink-soft)"
                      }`}
                    >
                      <span className="text-lg font-bold leading-none">{m}</span>
                      <span className={`mt-1 text-[11px] leading-none ${m === months ? "text-white/80" : "text-(--ink-soft)"}`}>{m === 12 ? L.month1yr : L.monthUnit}</span>
                    </Link>
                  ))}
                </div>
              ) : (
                <div className="mt-4 grid gap-3 sm:grid-cols-3">
                  {[12, 24, 36].map((m) => {
                    const on = m === months;
                    return (
                      <Link
                        key={m}
                        href={href(m, method, "year")}
                        scroll={false}
                        aria-current={on ? "true" : undefined}
                        className={`relative flex flex-col rounded-(--radius) border-2 px-4 py-3.5 transition-colors ${on ? "border-(--brand-navy) bg-(--bg-soft)" : "border-(--line) hover:border-(--ink-soft)"}`}
                      >
                        {on && (
                          <span className="absolute right-2.5 top-2.5 grid h-5 w-5 place-items-center rounded-full bg-(--brand-navy) text-white">
                            <Check className="h-3 w-3" strokeWidth={3} aria-hidden />
                          </span>
                        )}
                        <span className="text-sm font-semibold text-(--ink)">{L.years(m / 12)}</span>
                        {discount > 0 && (
                          <span className="absolute left-3 top-0 -translate-y-1/2 rounded-full bg-(--tone-ok) px-2.5 py-0.5 text-[11px] font-bold text-white">{L.save(discount)}</span>
                        )}
                        <span className="mt-1 flex items-baseline gap-2">
                          <span className="text-xl font-bold text-(--ink)">฿{bahtShort(payableTotal(price, m, discount, vat))}</span>
                          {discount > 0 && <span className="text-sm text-(--ink-soft) line-through">฿{bahtShort(payableTotal(price, m, 0, vat))}</span>}
                        </span>
                        <span className="mt-0.5 text-xs text-(--ink-soft)">{L.avg(bahtShort(Math.round((payableTotal(price, m, discount, vat) / m) * 100) / 100))} · {L.usableTo(shortDay(untilFor(m)))}</span>
                      </Link>
                    );
                  })}
                </div>
              )}

              <p className="mt-4 rounded-(--radius) bg-(--bg-soft) px-3.5 py-2.5 text-sm text-(--ink)">
                {L.pickSummary(plan === "year" ? L.years(months / 12) : L.unitMonths(months), "", "").a}<strong>฿{baht(amount)}</strong>{L.pickSummary("", "", "").c}<strong>{day(afterPay)}</strong>
              </p>
            </section>

            {/* 2. ข้อมูลสำหรับใบเสร็จ/ใบกำกับภาษี */}
            <section className="rounded-(--radius-lg) border border-(--line) bg-(--bg) p-5 shadow-(--shadow-card) sm:p-6">
              <details open={!profile} className="group">
                <summary className="cursor-pointer list-none">
                  <div className="flex items-center justify-between gap-3">
                    <h2 className="flex items-center gap-2.5 text-base font-bold text-(--ink)">
                      <span className="grid h-6 w-6 place-items-center rounded-full bg-(--brand-navy) text-xs font-bold text-white">2</span>
                      {L.step2(vat.percent > 0)}
                    </h2>
                    <span className="text-xs font-semibold text-(--app-strong) group-open:hidden">{profile ? L.edit : L.fill}</span>
                  </div>
                  {profile && (
                    <div className="mt-3 flex items-start gap-2.5 rounded-(--radius) bg-(--bg-soft) p-3 text-sm text-(--ink) group-open:hidden">
                      <Building2 className="mt-0.5 h-4 w-4 shrink-0 text-(--ink-soft)" aria-hidden />
                      <div>
                        <strong>{profile.name}</strong>
                        {profile.taxId ? ` · ${L.taxIdLabel} ${profile.taxId}` : ""}{profile.country ? ` · ${profile.country}` : ""}{profile.branch ? ` · ${profile.branch}` : ""}
                        <div className="text-xs text-(--ink-soft)">{profile.address}</div>
                      </div>
                    </div>
                  )}
                </summary>
                <form action={saveBillingProfileAction} data-save-toast={lang === "en" ? "Saved" : tr.raw("k156")} className="mt-4 grid gap-3 sm:grid-cols-2">
                  {!profile && (
                    <p className="rounded-(--radius) bg-amber-50 p-3 text-sm text-(--tone-warn) sm:col-span-2">{L.fillFirst}</p>
                  )}
                  <label className="flex flex-col gap-1 text-sm sm:col-span-2"><span className="font-medium text-(--ink)">{L.fName}</span><input name="name" required maxLength={200} defaultValue={profile?.name ?? org.name ?? ""} className={fieldClass} /></label>
                  <label className="flex flex-col gap-1 text-sm"><span className="font-medium text-(--ink)">{L.fCountry}</span><input name="country" maxLength={60} placeholder={tx.raw("k163")} defaultValue={profile?.country ?? ""} className={fieldClass} /></label>
                  <label className="flex flex-col gap-1 text-sm"><span className="font-medium text-(--ink)">{L.fTaxId}</span><input name="taxId" maxLength={40} defaultValue={profile?.taxId ?? ""} className={fieldClass} /></label>
                  <label className="flex flex-col gap-1 text-sm sm:col-span-2"><span className="font-medium text-(--ink)">{L.fBranch}</span><input name="branch" maxLength={60} defaultValue={profile?.branch ?? (lang === "en" ? "" : tr.raw("k157"))} className={fieldClass} /></label>
                  <label className="flex flex-col gap-1 text-sm sm:col-span-2"><span className="font-medium text-(--ink)">{L.fAddress}</span><textarea name="address" required rows={2} maxLength={400} defaultValue={profile?.address ?? ""} className={`${fieldClass} h-auto py-2`} /></label>
                  <div className="sm:col-span-2"><Button type="submit" variant="outline">{L.save1}</Button></div>
                </form>
              </details>
            </section>

            {/* 3. วิธีชำระ */}
            <section className="rounded-(--radius-lg) border border-(--line) bg-(--bg) p-5 shadow-(--shadow-card) sm:p-6">
              <h2 className="flex items-center gap-2.5 text-base font-bold text-(--ink)">
                <span className="grid h-6 w-6 place-items-center rounded-full bg-(--brand-navy) text-xs font-bold text-white">3</span>
                {L.step3}
              </h2>

              {card && config && (
                <div role="tablist" aria-label={L.payTabs} className="mt-4 grid grid-cols-2 gap-1.5 rounded-full bg-(--bg-soft) p-1.5">
                  {(
                    [
                      ["card", L.payCard, CreditCard],
                      ["qr", L.payQr, QrCode],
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
                <form action={payByCardAction} data-save-toast="off" className="mt-5 flex flex-col gap-4">
                  <input type="hidden" name="months" value={months} />
                  <ul className="grid gap-3 text-sm text-(--ink) sm:grid-cols-2">
                    <li className="flex items-start gap-2.5"><Zap className="mt-0.5 h-4 w-4 shrink-0 text-(--tone-info)" aria-hidden />{L.c1}</li>
                    <li className="flex items-start gap-2.5"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-(--tone-info)" aria-hidden />{L.c2}</li>
                    <li className="flex items-start gap-2.5"><CreditCard className="mt-0.5 h-4 w-4 shrink-0 text-(--tone-info)" aria-hidden />{L.c3}</li>
                    <li className="flex items-start gap-2.5"><QrCode className="mt-0.5 h-4 w-4 shrink-0 text-(--tone-info)" aria-hidden />{L.c4}</li>
                  </ul>
                  <Button type="submit" className="h-12 w-full gap-2 text-base">
                    <Lock className="h-4 w-4" aria-hidden />
                    {L.pay(baht(amount))}
                  </Button>
                </form>
              )}

              {method === "qr" && config && (
                <div className="mt-5 grid gap-6 md:grid-cols-[auto_minmax(0,1fr)] md:items-start">
                  <div className="mx-auto w-full max-w-[300px] overflow-hidden rounded-(--radius-lg) border border-(--line) bg-white shadow-(--shadow-card)">
                    <div className="bg-[#1b4f8a] px-4 py-2.5 text-center text-sm font-bold tracking-wide text-white">{tx.raw("k164")}</div>
                    {qr ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={qr} alt={L.qrAlt(baht(amount))} width={260} height={260} className="mx-auto mt-4 aspect-square w-[260px] max-w-[86%]" />
                    ) : (
                      <p className="p-6 text-sm text-red-600">{L.qrBad}</p>
                    )}
                    <div className="px-4 pb-4 pt-2 text-center">
                      <p className="text-xs text-(--ink-soft)">{L.transferAmount}</p>
                      <p className="text-2xl font-bold text-(--ink)">฿{baht(amount)}</p>
                    </div>
                  </div>

                  <div className="flex flex-col gap-4">
                    <ol className="flex flex-col gap-3 text-sm text-(--ink)">
                      {[L.q1, L.q2, L.q3].map((t, i) => (
                        <li key={t} className="flex items-start gap-3">
                          <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-(--bg-soft) text-xs font-bold text-(--ink)">{i + 1}</span>
                          <span className="pt-0.5">{t}</span>
                        </li>
                      ))}
                    </ol>
                    <form action={submitSlipAction} data-save-toast="off" className="flex flex-col gap-3">
                      <input type="hidden" name="months" value={months} />
                      <label className="flex cursor-pointer flex-col items-center gap-2 rounded-(--radius) border-2 border-dashed border-(--line) bg-(--bg-soft) p-4 text-center transition-colors hover:border-(--brand-navy)">
                        <Upload className="h-5 w-5 text-(--ink-soft)" aria-hidden />
                        <span className="text-sm font-semibold text-(--ink)">{L.attach}</span>
                        <span className="text-xs text-(--ink-soft)">{L.attachHint}</span>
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
                        {L.sendSlip}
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
              <h2 className="text-base font-bold text-(--ink)">{L.summary}</h2>
              <dl className="mt-4 flex flex-col gap-3 text-sm">
                <div className="flex justify-between gap-3"><dt className="text-(--ink-soft)">{L.pkg}</dt><dd className="font-medium text-(--ink)">{product} · {L.unitMonths(months)}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-(--ink-soft)">{L.price}</dt><dd className="font-medium text-(--ink)">฿{bahtShort(price)} × {months}</dd></div>
                {fullPrice > net && (
                  <div className="flex justify-between gap-3"><dt className="text-(--ink-soft)">{L.discountLine(discount)}</dt><dd className="font-medium text-(--tone-ok)">−฿{baht(fullPrice - net)}</dd></div>
                )}
                {vat.percent > 0 && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-(--ink-soft)">{vat.includesVat ? L.vatIncl(vat.percent) : L.vatExcl(vat.percent)}</dt>
                    <dd className="font-medium text-(--ink)">{vat.includesVat ? "" : "+"}฿{baht(vatParts.vat)}</dd>
                  </div>
                )}
                <div className="flex justify-between gap-3 border-t border-(--line) pt-3 text-base"><dt className="font-bold text-(--ink)">{L.total}</dt><dd className="font-bold text-(--ink)">฿{baht(amount)}</dd></div>
              </dl>
              <div className="mt-4 flex items-start gap-2.5 rounded-(--radius) bg-(--bg-soft) p-3.5 text-sm">
                <CalendarCheck className="mt-0.5 h-4 w-4 shrink-0 text-(--tone-ok)" aria-hidden />
                <p className="text-(--ink)">
                  {L.afterPay} <strong>{day(afterPay)}</strong>
                  <span className="mt-0.5 block text-xs text-(--ink-soft)">{L.noLoss}</span>
                </p>
              </div>
            </section>
          </aside>
        </div>

        {/* ประวัติ */}
        {payments.length > 0 && (
          <section className="rounded-(--radius-lg) border border-(--line) bg-(--bg) p-5 shadow-(--shadow-card) sm:p-6">
            <h2 className="text-base font-bold text-(--ink)">{L.history}</h2>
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
                        {L.unitMonths(p.months)} · ฿{baht(Number(p.amount))}
                      </p>
                      <p className="text-xs text-(--ink-soft)">
                        {shortDay(p.createdAt)} · {online ? L.viaOnline : L.viaTransfer}
                        {p.note && p.status !== "approved" ? ` · ${localize(p.note, lang)}` : ""}
                      </p>
                      {p.status === "approved" && (
                        <a href={`/billing/receipt/${p.id}`} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1.5 text-xs font-semibold text-(--app-strong) hover:underline">
                          <FileText className="h-3.5 w-3.5" aria-hidden />
                          {L.receipt(vat.percent > 0)}{p.receiptNo ? ` ${p.receiptNo}` : ""}
                        </a>
                      )}
                    </div>
                    <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${s.cls}`}>
                      <s.Icon className="h-3.5 w-3.5" aria-hidden />
                      {L.pStatus[p.status] ?? p.status}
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
