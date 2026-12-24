import { headers } from "next/headers";
import { applyPlatformSettings } from "@/lib/data-api/remote";
import { redirect } from "next/navigation";
import { isSuperAdmin, requireAuth } from "@smartboss/auth";
import { Button } from "@smartboss/ui/components/button";

import { AppScaffold } from "@/components/module/app-scaffold";
import { SectionCard, inputClass } from "@/modules/admin/components/ui";
import { MODULE_OPTIONS, SETTING_DEFS } from "@/lib/platform-settings-keys";
import { enforceEnabled, trialModules } from "@/lib/billing/entitlement";
import { billingConfig, billingPrice, cardEnabled } from "@/lib/billing/rules";
import { sellerInfo, sellerMissing, vatSettings } from "@/lib/billing/receipt";
import { publicOrigin } from "@/lib/google-oauth";
import { savePlatformSettingsAction } from "./actions";

export const dynamic = "force-dynamic";

/** หน้าของผู้ให้บริการระบบ: ปรับค่าที่เกี่ยวกับ TOR โดยไม่ต้องแก้ไฟล์บนเครื่อง */
export default async function PlatformSettingsPage({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const session = await requireAuth();
  if (!isSuperAdmin(session)) redirect("/");
  const saved = await applyPlatformSettings();
  const { msg } = await searchParams;
  // ความพร้อมรับค่าบริการ — บอกว่าขาดอะไร (อ่านจากค่าที่ตั้งอยู่ตอนนี้)
  const seller = sellerInfo();
  const missing = sellerMissing(seller);
  const vat = vatSettings();
  const origin = publicOrigin(await headers(), "https://<โดเมนเว็บ>");
  // ป้ายและคำอธิบายเปลี่ยนตามสถานะ: แดง = บอกว่าต้องกรอกอะไร · เขียว = พร้อมใช้งาน (ผู้ใช้ 23/12/2569)
  const priced = billingPrice() > 0;
  const promptPay = Boolean(process.env.BILLING_PROMPTPAY_ID?.trim());
  const card = cardEnabled();
  const slipCheck = Boolean(process.env.SLIPOK_BRANCH_ID && process.env.SLIPOK_API_KEY);
  const enforcing = enforceEnabled();
  const checks: { ok: boolean | null; required: boolean; label: string; hint: string }[] = [
    { ok: priced, required: true, label: "ค่าบริการต่อเดือน", hint: priced ? `พร้อมใช้งาน · ${billingPrice().toLocaleString("th-TH")} บาท/เดือน` : "กรอกช่อง \"ค่าบริการต่อเดือน\" ด้านล่าง · ไม่กรอก = หน้าค่าบริการปิดทั้งระบบ" },
    { ok: promptPay ? true : card ? null : false, required: !card, label: "ช่องทางรับเงิน: พร้อมเพย์ (QR + สลิป)", hint: promptPay ? "พร้อมใช้งาน" : card ? "ไม่ได้ตั้ง · รับเงินผ่าน Stripe อยู่แล้ว" : "กรอกช่อง \"พร้อมเพย์รับเงิน\" ด้านล่าง" },
    { ok: missing.length === 0, required: true, label: "ข้อมูลผู้ออกใบเสร็จ", hint: missing.length ? `ต้องกรอกเพิ่ม: ${missing.join(", ")}` : `พร้อมใช้งาน · ${seller.name} · ${seller.taxId}` },
    { ok: card ? true : null, required: false, label: "รับบัตรออนไลน์ (Stripe)", hint: card ? "พร้อมใช้งาน" : `ไม่ใช้ก็ได้ · จะใช้ต้องใส่ STRIPE_SECRET_KEY และ STRIPE_WEBHOOK_SECRET ในไฟล์ env แล้วตั้ง webhook มาที่ ${origin}/api/webhooks/stripe` },
    { ok: slipCheck ? true : null, required: false, label: "ตรวจสลิปอัตโนมัติ (SlipOK)", hint: slipCheck ? "พร้อมใช้งาน" : "ไม่ใช้ก็ได้ · ทีมงานตรวจและกดอนุมัติเองที่ /billing/review" },
    { ok: enforcing ? true : null, required: false, label: enforcing ? "บังคับค่าบริการ: เปิดอยู่" : "บังคับค่าบริการ: ปิดอยู่", hint: enforcing ? "หมดช่วงทดลองแล้วไม่จ่ายจะถูกล็อก" : "ลูกค้ายังใช้ต่อได้แม้หมดทดลอง · เปิดหลังลองจ่ายจริงแล้ว" },
    { ok: vat.percent > 0 ? true : null, required: false, label: vat.percent > 0 ? `จด VAT ${vat.percent}% · ราคา${vat.includesVat ? "รวม" : "ยังไม่รวม"} VAT` : "VAT: ยังไม่จด", hint: vat.percent > 0 ? "ออกใบกำกับภาษี · ให้ฝ่ายบัญชีตรวจรูปแบบใบก่อนใช้จริง" : "ออกใบเสร็จรับเงินธรรมดา · จดแล้วค่อยใส่อัตรา" },
  ];
  const lacking = checks.filter((c) => c.required && c.ok !== true);
  const requiredKeys = new Set(["BILLING_PRICE_PER_MONTH", "BILLING_SELLER_NAME", "BILLING_SELLER_ADDRESS", "BILLING_SELLER_TAX_ID", ...(card ? [] : ["BILLING_PROMPTPAY_ID"])]);
  const requiredTag = <span className="ml-1.5 rounded-full border border-(--line) px-1.5 py-px align-middle text-[11px] font-medium text-(--ink-soft)">จำเป็น</span>;

  const field = (d: (typeof SETTING_DEFS)[number]) => (

    d.type === "modules" ? (
      <fieldset key={d.key} className="flex flex-col gap-2 text-sm">
        <legend className="font-semibold text-(--ink)">
          {d.label} <span className="font-normal text-(--ink-soft)">· TOR แถว {d.tor}</span>
        </legend>
        <input type="hidden" name={`${d.key}__present`} value="1" />
        {(() => {
          const on = trialModules({ TRIAL_MODULES: saved.get(d.key) ?? process.env[d.key] });
          return MODULE_OPTIONS.map((m) => (
            <label key={m.code} className="flex items-center gap-2.5">
              <input type="checkbox" name={d.key} value={m.code} defaultChecked={on === null || on.has(m.code)} className="h-4 w-4" />
              {m.label}
            </label>
          ));
        })()}
        <span className="text-xs text-(--ink-soft)">แนะนำ: {d.advice}</span>
      </fieldset>
    ) : (
    <label key={d.key} className="flex flex-col gap-1 text-sm">
      <span className="font-semibold text-(--ink)">
        {d.label}{requiredKeys.has(d.key) && requiredTag} <span className="font-normal text-(--ink-soft)">· TOR แถว {d.tor}</span>
      </span>
      {d.type === "bool" ? (
        <select name={d.key} defaultValue={saved.get(d.key) ?? ""} className={inputClass}>
          <option value="">ตามค่าของเครื่อง{process.env[d.key] ? ` (ตอนนี้ ${process.env[d.key] === "1" ? "เปิด" : "ปิด"})` : ""}</option>
          <option value="1">เปิด</option>
          <option value="0">ปิด</option>
        </select>
      ) : (
        <input
          name={d.key}
          type={d.type === "number" ? "number" : "text"}
          min={d.min}
          max={d.max}
          defaultValue={saved.get(d.key) ?? ""}
          placeholder={process.env[d.key] ? `ตามค่าของเครื่อง: ${process.env[d.key]}` : "ยังไม่ได้ตั้ง"}
          className={inputClass}
        />
      )}
      <span className="text-xs text-(--ink-soft)">แนะนำ: {d.advice}</span>
    </label>
    )
  );
  const isBilling = (d: (typeof SETTING_DEFS)[number]) => d.key.startsWith("BILLING_") || d.key === "TRIAL_MODULES";

  return (
    <AppScaffold title="ตั้งค่าระบบตาม TOR" hideDefaultActions>
      <form action={savePlatformSettingsAction} className="flex max-w-2xl flex-col gap-4">
        {msg && <p role="status" className="rounded-(--radius) border border-(--line) bg-(--bg-soft) p-3 text-sm">{msg.slice(0, 300)}</p>}
        <p className="text-sm text-(--ink-soft)">เว้นว่าง = ใช้ค่าในไฟล์ของเครื่อง/ค่าปกติ · รหัสลับ (key ของ Google, SlipOK) ยังต้องใส่ในไฟล์ env</p>
        <SectionCard title="ความพร้อมรับค่าบริการ">
          <p role="status" className={`mb-3 rounded-(--radius) px-3 py-2 text-sm font-semibold text-white ${lacking.length === 0 ? "bg-(--tone-ok)" : "bg-(--danger)"}`}>
            {lacking.length === 0 ? "✓ พร้อมรับเงินแล้ว — ข้อที่จำเป็นครบทุกข้อ" : `ยังไม่พร้อม — ต้องกรอกอีก ${lacking.length} ข้อ: ${lacking.map((c) => c.label).join(" · ")}`}
          </p>
          <ul className="flex flex-col gap-2.5">
            {checks.map((c) => (
              <li key={c.label} className="flex items-start gap-3 text-sm">
                <span className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full text-xs font-bold text-white ${c.ok === true ? "bg-(--tone-ok)" : c.ok === false ? "bg-(--danger)" : "bg-(--tone-muted)"}`} aria-label={c.ok === true ? "พร้อม" : c.ok === false ? "ยังไม่พร้อม" : "ไม่เกี่ยวข้อง"}>
                  {c.ok === true ? "✓" : c.ok === false ? "!" : "–"}
                </span>
                <span>
                  <span className="font-semibold text-(--ink)">{c.label}</span>
                  {c.required ? requiredTag : <span className="ml-1.5 text-[11px] text-(--ink-soft)">ไม่บังคับ</span>}
                  <span className="block text-xs text-(--ink-soft)">{c.hint}</span>
                </span>
              </li>
            ))}
          </ul>
        </SectionCard>
        <SectionCard title="ค่าบริการและใบเสร็จ (TOR แถว 21)">
          <div className="flex flex-col gap-4">{SETTING_DEFS.filter(isBilling).map(field)}</div>
        </SectionCard>
        <SectionCard title="ค่าที่ปรับได้ (ระบบ)">
          <div className="flex flex-col gap-4">{SETTING_DEFS.filter((d) => !isBilling(d)).map(field)}</div>
        </SectionCard>
        <SectionCard title="ตั้งจากหน้านี้ไม่ได้">
          <p className="text-sm text-(--ink-soft)">TLS 1.3 (แถว 129) ตั้ง APP_TLS_MIN=tls1.3 ที่ตัวรับ HTTPS บนเครื่อง · สำรองข้อมูลและแจ้งเตือน (แถว 139–145) ตั้งตารางงานบนเครื่อง</p>
        </SectionCard>
        <Button type="submit">บันทึก</Button>
      </form>
    </AppScaffold>
  );
}
