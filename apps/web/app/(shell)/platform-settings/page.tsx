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
import { EN_MODULES, EN_SETTINGS } from "./en-settings";
import { getAreaTx } from "@/lib/area-tx/server";
import { loadErrorText, toEnglish } from "@/lib/error-text";

export const dynamic = "force-dynamic";

/** หน้าของผู้ให้บริการระบบ: ปรับค่าที่เกี่ยวกับ TOR โดยไม่ต้องแก้ไฟล์บนเครื่อง */
export default async function PlatformSettingsPage({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const tx = await getAreaTx("office-ui");
  const session = await requireAuth();
  if (!isSuperAdmin(session)) redirect("/");
  const saved = await applyPlatformSettings();
  const { msg: rawMsg } = await searchParams;
  if (tx.en) await loadErrorText();
  const msg = tx.en && rawMsg ? toEnglish(rawMsg) : rawMsg;
  // ความพร้อมรับค่าบริการ — บอกว่าขาดอะไร (อ่านจากค่าที่ตั้งอยู่ตอนนี้)
  const seller = sellerInfo();
  const missing = sellerMissing(seller);
  const vat = vatSettings();
  const origin = publicOrigin(await headers(), tx.raw("k166"));
  // ป้ายและคำอธิบายเปลี่ยนตามสถานะ: แดง = บอกว่าต้องกรอกอะไร · เขียว = พร้อมใช้งาน (ผู้ใช้ 23/12/2569)
  const priced = billingPrice() > 0;
  const promptPay = Boolean(process.env.BILLING_PROMPTPAY_ID?.trim());
  const card = cardEnabled();
  const slipCheck = Boolean(process.env.SLIPOK_BRANCH_ID && process.env.SLIPOK_API_KEY);
  const enforcing = enforceEnabled();
  const checks: { ok: boolean | null; required: boolean; label: string; hint: string }[] = [
    { ok: priced, required: true, label: tx.raw("k167"), hint: priced ? tx("k168", { p0: String(billingPrice().toLocaleString("th-TH")) }) : tx.raw("k169") },
    { ok: promptPay ? true : card ? null : false, required: !card, label: tx.raw("k170"), hint: promptPay ? tx.raw("k171") : card ? tx.raw("k172") : tx.raw("k173") },
    { ok: missing.length === 0, required: true, label: tx.raw("k174"), hint: missing.length ? tx("k175", { p0: String(missing.join(", ")) }) : tx("k176", { p0: String(seller.name), p1: String(seller.taxId) }) },
    { ok: card ? true : null, required: false, label: tx.raw("k177"), hint: card ? tx.raw("k171") : tx("k178", { p0: String(origin) }) },
    { ok: slipCheck ? true : null, required: false, label: tx.raw("k179"), hint: slipCheck ? tx.raw("k171") : tx.raw("k180") },
    { ok: enforcing ? true : null, required: false, label: enforcing ? tx.raw("k181") : tx.raw("k182"), hint: enforcing ? tx.raw("k183") : tx.raw("k184") },
    { ok: vat.percent > 0 ? true : null, required: false, label: vat.percent > 0 ? tx("k185", { p0: String(vat.percent), p1: String(vat.includesVat ? tx.raw("k187") : tx.raw("k186")) }) : tx.raw("k188"), hint: vat.percent > 0 ? tx.raw("k189") : tx.raw("k190") },
  ];
  const lacking = checks.filter((c) => c.required && c.ok !== true);
  const requiredKeys = new Set(["BILLING_PRICE_PER_MONTH", "BILLING_SELLER_NAME", "BILLING_SELLER_ADDRESS", "BILLING_SELLER_TAX_ID", ...(card ? [] : ["BILLING_PROMPTPAY_ID"])]);
  const requiredTag = <span className="ml-1.5 rounded-full border border-(--line) px-1.5 py-px align-middle text-[11px] font-medium text-(--ink-soft)">{tx.raw("k191")}</span>;

  const words = (d: (typeof SETTING_DEFS)[number]) => (tx.en ? { ...d, ...EN_SETTINGS[d.key] } : d);
  const field = (d: (typeof SETTING_DEFS)[number]) => (

    d.type === "modules" ? (
      <fieldset key={d.key} className="flex flex-col gap-2 text-sm">
        <legend className="font-semibold text-(--ink)">
          {words(d).label} <span className="font-normal text-(--ink-soft)">{tx.raw("k192")}{d.tor}</span>
        </legend>
        <input type="hidden" name={`${d.key}__present`} value="1" />
        {(() => {
          const on = trialModules({ TRIAL_MODULES: saved.get(d.key) ?? process.env[d.key] });
          return MODULE_OPTIONS.map((m) => (
            <label key={m.code} className="flex items-center gap-2.5">
              <input type="checkbox" name={d.key} value={m.code} defaultChecked={on === null || on.has(m.code)} className="h-4 w-4" />
              {tx.en ? (EN_MODULES[m.code] ?? m.label) : m.label}
            </label>
          ));
        })()}
        <span className="text-xs text-(--ink-soft)">{tx.raw("k193")}{words(d).advice}</span>
      </fieldset>
    ) : (
    <label key={d.key} className="flex flex-col gap-1 text-sm">
      <span className="font-semibold text-(--ink)">
        {words(d).label}{requiredKeys.has(d.key) && requiredTag} <span className="font-normal text-(--ink-soft)">{tx.raw("k192")}{d.tor}</span>
      </span>
      {d.type === "bool" ? (
        <select name={d.key} defaultValue={saved.get(d.key) ?? ""} className={inputClass}>
          <option value="">{tx.raw("k194")}{process.env[d.key] ? tx("k195", { p0: String(process.env[d.key] === "1" ? tx.raw("k49") : tx.raw("k50")) }) : ""}</option>
          <option value="1">{tx.raw("k49")}</option>
          <option value="0">{tx.raw("k50")}</option>
        </select>
      ) : (
        <input
          name={d.key}
          type={d.type === "number" ? "number" : "text"}
          min={d.min}
          max={d.max}
          defaultValue={saved.get(d.key) ?? ""}
          placeholder={process.env[d.key] ? tx("k196", { p0: String(process.env[d.key]) }) : tx.raw("k197")}
          className={inputClass}
        />
      )}
      <span className="text-xs text-(--ink-soft)">{tx.raw("k193")}{words(d).advice}</span>
    </label>
    )
  );
  const isBilling = (d: (typeof SETTING_DEFS)[number]) => d.key.startsWith("BILLING_") || d.key === "TRIAL_MODULES";

  return (
    <AppScaffold title={tx.raw("k198")} hideDefaultActions>
      <form action={savePlatformSettingsAction} className="flex max-w-2xl flex-col gap-4">
        {msg && <p role="status" className="rounded-(--radius) border border-(--line) bg-(--bg-soft) p-3 text-sm">{msg.slice(0, 300)}</p>}
        <p className="text-sm text-(--ink-soft)">{tx.raw("k199")}</p>
        <SectionCard title={tx.raw("k200")}>
          <p role="status" className={`mb-3 rounded-(--radius) px-3 py-2 text-sm font-semibold text-white ${lacking.length === 0 ? "bg-(--tone-ok)" : "bg-(--danger)"}`}>
            {lacking.length === 0 ? tx.raw("k201") : tx("k202", { p0: String(lacking.length), p1: String(lacking.map((c) => c.label).join(" · ")) })}
          </p>
          <ul className="flex flex-col gap-2.5">
            {checks.map((c) => (
              <li key={c.label} className="flex items-start gap-3 text-sm">
                <span className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full text-xs font-bold text-white ${c.ok === true ? "bg-(--tone-ok)" : c.ok === false ? "bg-(--danger)" : "bg-(--tone-muted)"}`} aria-label={c.ok === true ? tx.raw("k203") : c.ok === false ? tx.raw("k204") : tx.raw("k205")}>
                  {c.ok === true ? "✓" : c.ok === false ? "!" : "–"}
                </span>
                <span>
                  <span className="font-semibold text-(--ink)">{c.label}</span>
                  {c.required ? requiredTag : <span className="ml-1.5 text-[11px] text-(--ink-soft)">{tx.raw("k206")}</span>}
                  <span className="block text-xs text-(--ink-soft)">{c.hint}</span>
                </span>
              </li>
            ))}
          </ul>
        </SectionCard>
        <SectionCard title={tx.raw("k207")}>
          <div className="flex flex-col gap-4">{SETTING_DEFS.filter(isBilling).map(field)}</div>
        </SectionCard>
        <SectionCard title={tx.raw("k208")}>
          <div className="flex flex-col gap-4">{SETTING_DEFS.filter((d) => !isBilling(d)).map(field)}</div>
        </SectionCard>
        <SectionCard title={tx.raw("k209")}>
          <p className="text-sm text-(--ink-soft)">{tx.raw("k210")}</p>
        </SectionCard>
        <Button type="submit">{tx.raw("k26")}</Button>
      </form>
    </AppScaffold>
  );
}
