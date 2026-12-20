"use client";

import { Plus, Trash2 } from "lucide-react";

import type { CompanyAccount } from "../lib/company-accounts";
import { useCeoTitle } from "@/lib/ceo-title-client";
import { useTranslations } from "next-intl";

const field = "h-11 w-full rounded-(--radius) border border-(--line) bg-(--bg) px-3 text-sm text-(--ink)";

export interface AccountsState {
  companyAccounts: CompanyAccount[];
  whtCompanyOnly: boolean;
  whtBorneAllowed: boolean;
  payerName: string;
  payerTaxId: string;
  payerAddress: string;
}

/**
 * ช่องทางการเงินของบริษัท + ผู้จ่ายเงินใน 50 ทวิ (ลอกแนว PEAK — ผู้ใช้ 22/11/2569)
 * บัญชีธนาคารบริษัท → เลือกตอนบันทึกโอน · สวิตช์ "หัก ณ ที่จ่ายต้องโอนจากบัญชีบริษัท" (ปิด = แบบเดิม)
 */
export function CompanyAccountsSettings({ value, onChange }: { value: AccountsState; onChange: (v: AccountsState) => void }) {
  const tx = useTranslations("req");
  const ceo = useCeoTitle();
  const set = (patch: Partial<AccountsState>) => onChange({ ...value, ...patch });
  const setAcc = (i: number, patch: Partial<CompanyAccount>) => set({ companyAccounts: value.companyAccounts.map((a, j) => (j === i ? { ...a, ...patch } : a)) });
  return (
    <section className="flex flex-col gap-4 rounded-(--radius-lg) border border-(--line) bg-(--bg) p-4">
      <div>
        <h2 className="text-sm font-bold text-(--ink)">{tx.raw("k1250")}</h2>
        <p className="text-xs text-(--ink-soft)">{tx.raw("k1251")}</p>
      </div>
      {value.companyAccounts.map((a, i) => (
        <div key={a.id} className="grid grid-cols-1 gap-2 rounded-(--radius) border border-(--line) p-3 sm:grid-cols-[1fr_1fr_1.4fr_auto]">
          <input className={field} value={a.bankName} onChange={(e) => setAcc(i, { bankName: e.target.value })} placeholder={tx.raw("k1252")} aria-label={tx("k1253", { p0: String(i + 1) })} />
          <input className={field} value={a.accountNo} onChange={(e) => setAcc(i, { accountNo: e.target.value })} placeholder={tx.raw("k1254")} inputMode="numeric" aria-label={tx("k1255", { p0: String(i + 1) })} />
          <input className={field} value={a.accountName} onChange={(e) => setAcc(i, { accountName: e.target.value })} placeholder={tx.raw("k1256")} aria-label={tx("k1257", { p0: String(i + 1) })} />
          <button type="button" onClick={() => set({ companyAccounts: value.companyAccounts.filter((_, j) => j !== i) })} aria-label={tx("k1258", { p0: String(i + 1) })} className="flex h-11 w-11 items-center justify-center rounded-(--radius) border border-(--line) text-(--ink-soft) hover:bg-(--bg-soft)">
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() => set({ companyAccounts: [...value.companyAccounts, { id: `acc-${Date.now().toString(36)}`, bankName: "", accountNo: "", accountName: "" }] })}
        className="inline-flex items-center gap-1 self-start text-sm font-medium text-(--app-strong) hover:underline"
      >
        <Plus className="h-4 w-4" aria-hidden="true" />{tx.raw("k1259")}</button>

      <label className="flex items-start gap-3 text-sm text-(--ink)">
        <input type="checkbox" className="mt-1 h-4 w-4" checked={value.whtCompanyOnly} onChange={(e) => set({ whtCompanyOnly: e.target.checked })} />
        <span>{tx.raw("k1260")}<span className="block text-xs text-(--ink-soft)">{tx.raw("k1261")}</span>
        </span>
      </label>

      <label className="flex items-start gap-3 text-sm text-(--ink)">
        <input type="checkbox" className="mt-1 h-4 w-4" checked={value.whtBorneAllowed} onChange={(e) => set({ whtBorneAllowed: e.target.checked })} />
        <span>{tx.raw("k1262")}<span className="block text-xs text-(--ink-soft)">{tx.raw("k1263")}{ceo}{tx.raw("k1264")}</span>
        </span>
      </label>

      <div className="h-px bg-(--line)" />
      <div>
        <h3 className="text-sm font-semibold text-(--ink)">{tx.raw("k1265")}</h3>
        <p className="text-xs text-(--ink-soft)">{tx.raw("k1266")}</p>
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <input className={field} value={value.payerName} onChange={(e) => set({ payerName: e.target.value })} placeholder={tx.raw("k1267")} aria-label={tx.raw("k1268")} />
        <input className={field} value={value.payerTaxId} onChange={(e) => set({ payerTaxId: e.target.value })} placeholder={tx.raw("k1269")} inputMode="numeric" aria-label={tx.raw("k1270")} />
        <input className={`${field} sm:col-span-2`} value={value.payerAddress} onChange={(e) => set({ payerAddress: e.target.value })} placeholder={tx.raw("k1271")} aria-label={tx.raw("k1272")} />
      </div>
    </section>
  );
}
