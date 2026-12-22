import { billingStatus } from "@/lib/data-api/remote";
import { redirect } from "next/navigation";
import QRCode from "qrcode";
import { hasPermission, requireOrg } from "@smartboss/auth";
import { Button } from "@smartboss/ui/components/button";

import { AppScaffold } from "@/components/module/app-scaffold";
import { ADMIN_PERMS } from "@/modules/admin/permissions";
import { SectionCard } from "@/modules/admin/components/ui";
import { billingConfig, billingPrice, cardEnabled, isBillableOrg, MONTH_CHOICES } from "@/lib/billing/rules";
import { promptPayPayload } from "@/lib/billing/promptpay";
import { payByCardAction, submitSlipAction } from "./actions";

export const dynamic = "force-dynamic";

const day = (d: Date | null) => (d ? d.toLocaleDateString("th-TH", { timeZone: "Asia/Bangkok", day: "numeric", month: "short", year: "numeric" }) : "—");
const baht = (n: number) => n.toLocaleString("th-TH", { minimumFractionDigits: 2 });
const STATUS: Record<string, string> = { pending: "รอตรวจ", approved: "ชำระแล้ว", rejected: "ไม่ผ่าน" };

export default async function BillingPage({ searchParams }: { searchParams: Promise<{ months?: string; msg?: string }> }) {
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
  const amount = Math.round(price * months * 100) / 100;
  const payload = config ? promptPayPayload(config.promptPayId, amount) : null;
  const qr = payload ? await QRCode.toDataURL(payload, { width: 280, margin: 2 }) : null;

  return (
    <AppScaffold title="ค่าบริการ" hideDefaultActions>
      <div className="flex max-w-xl flex-col gap-4">
        {sp.msg && <p role="status" className="rounded-(--radius) border border-(--line) bg-(--bg-soft) p-3 text-sm">{sp.msg.slice(0, 200)}</p>}
        <SectionCard title="อายุการใช้งาน">
          <p className="text-sm">
            {paidUntil ? `ใช้งานได้ถึง ${day(paidUntil)}` : org.trialEndsAt ? `ทดลองใช้ฟรีถึง ${day(org.trialEndsAt)}` : "ยังไม่มีการชำระ"}
          </p>
        </SectionCard>
        <SectionCard title="1. เลือกระยะเวลา">
          <div className="flex flex-wrap gap-2">
            {MONTH_CHOICES.map((m) => (
              <a
                key={m}
                href={`/billing?months=${m}`}
                className={`rounded-full border px-4 py-2 text-sm ${m === months ? "border-(--brand-navy) bg-(--brand-navy) font-semibold text-white" : "border-(--line)"}`}
              >
                {m} เดือน
              </a>
            ))}
          </div>
        </SectionCard>
        {card && (
          <SectionCard title={`2. จ่ายด้วยบัตรหรือพร้อมเพย์ ${baht(amount)} บาท`}>
            <form action={payByCardAction} className="flex flex-col gap-3">
              <input type="hidden" name="months" value={months} />
              <p className="text-sm text-(--ink-soft)">ไปหน้าชำระเงินที่ปลอดภัยของ Stripe จ่ายเสร็จระบบต่ออายุให้เองทันที ไม่ต้องแนบสลิป</p>
              <Button type="submit">จ่ายเลย</Button>
            </form>
          </SectionCard>
        )}
        {config && (<>
        <SectionCard title={`${card ? "หรือ " : ""}${card ? "" : "2. "}สแกนจ่าย ${baht(amount)} บาท`}>
          {qr ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={qr} alt={`QR พร้อมเพย์ ${baht(amount)} บาท`} width={280} height={280} className="mx-auto rounded-(--radius) bg-white" />
          ) : (
            <p className="text-sm text-red-600">ตั้งเลขพร้อมเพย์ของระบบไม่ถูกต้อง แจ้งทีมงาน</p>
          )}
        </SectionCard>
        <SectionCard title={`${card ? "แล้ว" : "3. "}แนบสลิป`}>
          <form action={submitSlipAction} className="flex flex-col gap-3">
            <input type="hidden" name="months" value={months} />
            <input type="file" name="slip" accept="image/jpeg,image/png,image/webp" required className="text-sm" />
            <Button type="submit">ส่งสลิป</Button>
          </form>
        </SectionCard>
        </>)}
        {payments.length > 0 && (
          <SectionCard title="ประวัติ">
            <ul className="divide-y divide-(--line)">
              {payments.map((p) => (
                <li key={p.id} className="flex items-baseline justify-between gap-3 py-2 text-sm">
                  <span>
                    {day(p.createdAt)} · {p.months} เดือน · {baht(Number(p.amount))} บาท
                    {p.note && <span className="block text-xs text-(--ink-soft)">{p.note}</span>}
                  </span>
                  <span className="shrink-0 font-semibold">{STATUS[p.status] ?? p.status}</span>
                </li>
              ))}
            </ul>
          </SectionCard>
        )}
      </div>
    </AppScaffold>
  );
}
