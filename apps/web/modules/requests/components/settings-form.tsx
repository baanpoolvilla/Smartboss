"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Plus, Trash2 } from "lucide-react";

import { saveSettingsAction } from "../actions";
import { kindMeta, KINDS, routeText, type ApprovalRoute, type OtRate, type OtRateMode, type RequestKind, type RequestSettings } from "../lib/types";
import { Notice } from "./ui";
import { WorkloadSettings, type WorkloadState } from "./workload-settings";
import { CompanyAccountsSettings, type AccountsState } from "./company-accounts-settings";
import { AdvanceRulesSettings, fromAdvanceForm, toAdvanceForm, type AdvanceRulesState } from "./advance-rules-settings";

import { useCeoTitle } from "@/lib/ceo-title-client";
import { ceoText } from "@/lib/ceo-title-shared";
import { useTranslations } from "next-intl";
import { errorText } from "@/lib/error-text";
const field = "h-11 w-full rounded-(--radius) border border-(--line) bg-(--bg) px-3 text-sm text-(--ink)";
const fieldNoW = field.replace("w-full ", "");

export function SettingsForm({ initial, people = [] }: { initial: RequestSettings; people?: { userId: string; name: string; isWorker: boolean }[] }) {
  const tx = useTranslations("req");
  const ceo = useCeoTitle();
  const router = useRouter();
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [rates, setRates] = useState<OtRate[]>(initial.otRates);
  // เกณฑ์ CEO เก็บเป็นข้อความในฟอร์ม — "" = ไม่ต้องผ่าน CEO
  const [routes, setRoutes] = useState<Record<RequestKind, { mode: "hr" | "ceo"; above: string }>>(
    Object.fromEntries(KINDS.map((k) => [k, { mode: initial.approvalRoutes[k].mode, above: initial.approvalRoutes[k].ceoAbove === null ? "" : String(initial.approvalRoutes[k].ceoAbove) }])) as Record<RequestKind, { mode: "hr" | "ceo"; above: string }>,
  );
  const setRoute = (k: RequestKind, patch: Partial<{ mode: "hr" | "ceo"; above: string }>) => setRoutes((r) => ({ ...r, [k]: { ...r[k], ...patch } }));
  const toRoute = (k: RequestKind): ApprovalRoute => ({ mode: routes[k].mode, ceoAbove: routes[k].mode === "ceo" || routes[k].above.trim() === "" ? null : Number(routes[k].above.replace(/,/g, "")) });
  const [adv, setAdv] = useState<AdvanceRulesState>(() => toAdvanceForm(initial.advanceRules));
  const [unlinkedAllowed, setUnlinkedAllowed] = useState(initial.unlinkedAllowed);
  const todayBkk = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Bangkok" });
  const [wht, setWht] = useState(initial.whtRates.join(", "));
  const [vat, setVat] = useState(String(initial.vatPercent));
  const [maxAge, setMaxAge] = useState(String(initial.receiptMaxAgeDays));
  const [pettyReview, setPettyReview] = useState(initial.pettySpendReview);
  const [otRoundBaht, setOtRoundBaht] = useState(initial.otRoundBaht);
  const [otRateMode, setOtRateMode] = useState<OtRateMode>(initial.otRateMode);
  const [clearDays, setClearDays] = useState(String(initial.clearDueDays));
  const [workload, setWorkload] = useState<WorkloadState>({
    spendLimits: initial.spendLimits,
    cashConfirmMode: initial.cashConfirmMode,
    noReceiptOn: initial.noReceiptMax !== null,
    noReceiptMax: initial.noReceiptMax === null ? "" : String(initial.noReceiptMax),
    autoCloseClear: initial.autoCloseClear,
  });
  const [accounts, setAccounts] = useState<AccountsState>({
    companyAccounts: initial.companyAccounts,
    whtCompanyOnly: initial.whtCompanyOnly,
    whtBorneAllowed: initial.whtBorneAllowed,
    payerName: initial.payerName,
    payerTaxId: initial.payerTaxId,
    payerAddress: initial.payerAddress,
  });

  function save() {
    setError(null);
    setSaved(false);
    start(async () => {
      const res = await saveSettingsAction({
        approvalRoutes: Object.fromEntries(KINDS.map((k) => [k, toRoute(k)])) as Record<RequestKind, ApprovalRoute>,
        otRates: rates,
        // เพดานแบบเดิม (ก่อนมีกติกา) คงค่าเดิมไว้ · กติกาใหม่อยู่ใน advanceRules
        advanceCapMode: initial.advanceCapMode,
        advanceCapValue: initial.advanceCapValue,
        advanceRules: fromAdvanceForm(adv),
        unlinkedAllowed,
        whtRates: wht.split(/[,\s]+/).filter(Boolean).map(Number),
        vatPercent: Number(vat),
        receiptMaxAgeDays: Number(maxAge),
        clearDueDays: Number(clearDays),
        pettySpendReview: pettyReview,
        otRoundBaht,
        otRateMode,
        spendLimits: workload.spendLimits,
        cashConfirmMode: workload.cashConfirmMode,
        noReceiptMax: workload.noReceiptOn ? Number(workload.noReceiptMax.replace(/,/g, "")) : null,
        autoCloseClear: workload.autoCloseClear,
        ...accounts,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setSaved(true);
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <section className="flex flex-col gap-3 rounded-(--radius-lg) border border-(--line) bg-(--bg) p-4">
        <div>
          <h2 className="text-sm font-bold text-(--ink)">{tx.raw("k1147")}</h2>
          <p className="text-xs text-(--ink-soft)">{tx.raw("k1148")}{ceo}{tx.raw("k1149")}</p>
        </div>
        <ul className="flex flex-col divide-y divide-(--line)">
          {KINDS.map((k) => (
            <li key={k} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:gap-4">
              <div className="min-w-0 sm:w-44">
                <div className="text-sm font-semibold text-(--ink)">{kindMeta(k, tx.raw("lang") === "en").label}</div>
                <div className="text-xs text-(--ink-soft)">{ceoText(routeText(toRoute(k), tx.raw("lang") === "en"), ceo)}</div>
              </div>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label={tx("k1150", { p0: String(kindMeta(k, tx.raw("lang") === "en").label) })}>
                {(
                  [
                    ["hr", tx.raw("k1151")],
                    ["ceo", tx("k1152", { p0: String(ceo) })],
                  ] as ["hr" | "ceo", string][]
                ).map(([m, label]) => (
                  <button key={m} type="button" aria-pressed={routes[k].mode === m} onClick={() => setRoute(k, { mode: m })} className={`h-9 rounded-full px-3.5 text-sm ${routes[k].mode === m ? "bg-(--brand-navy) font-semibold text-white" : "border border-(--line)"}`}>
                    {label}
                  </button>
                ))}
              </div>
              {routes[k].mode === "hr" && (
                <label className="flex flex-1 items-center gap-2 text-sm">
                  <span className="shrink-0 text-(--ink-soft)">{tx.raw("k1153")}</span>
                  <input inputMode="decimal" className={`${fieldNoW} w-28 text-right`} value={routes[k].above} placeholder={tx.raw("k1154")} onChange={(e) => setRoute(k, { above: e.target.value })} aria-label={tx("k1155", { p0: String(ceo), p1: String(kindMeta(k, tx.raw("lang") === "en").label) })} />
                  <span className="text-(--ink-soft)">{tx.raw("k1156")}{ceo}{tx.raw("k1157")}</span>
                </label>
              )}
            </li>
          ))}
        </ul>
        <p className="text-xs text-(--ink-soft)">{tx.raw("k1158")}{ceo}{tx.raw("k1159")}{ceo}</p>
      </section>

      <section className="flex flex-col gap-3 rounded-(--radius-lg) border border-(--line) bg-(--bg) p-4">
        <div>
          <h2 className="text-sm font-bold text-(--ink)">{tx.raw("k1160")}</h2>
          <p className="text-xs text-(--ink-soft)">{tx.raw("k1161")}</p>
        </div>
        <div role="radiogroup" aria-label={tx.raw("k1162")} className="flex flex-col gap-2">
          {([
            {
              v: "flat" as const,
              title: tx.raw("k1163"),
              body: tx.raw("k1164"),
              ex: tx.raw("k1165"),
            },
            {
              v: "standard" as const,
              title: tx.raw("k1166"),
              body: tx.raw("k1167"),
              ex: tx.raw("k1168"),
            },
          ]).map((o) => (
            <label key={o.v} className={`flex cursor-pointer items-start gap-3 rounded-(--radius) border p-3 text-sm ${otRateMode === o.v ? "border-(--brand-navy,#1b2537) bg-(--bg-soft)" : "border-(--line)"}`}>
              <input type="radio" name="otRateMode" className="mt-1 h-4 w-4" checked={otRateMode === o.v} onChange={() => setOtRateMode(o.v)} />
              <span className="flex flex-col gap-1">
                <span className="font-semibold text-(--ink)">{o.title}</span>
                <span className="text-xs text-(--ink-soft)">{o.body}</span>
                <span className="text-xs text-(--ink)">{tx.raw("k1169")}{o.ex}</span>
              </span>
            </label>
          ))}
        </div>
        {otRateMode === "standard" && <p className="text-xs font-semibold text-(--ink)">{tx.raw("k1170")}</p>}
        {otRateMode === "standard" && rates.map((r, i) => (
          <div key={i} className="flex gap-2">
            <input className={`${fieldNoW} min-w-0 flex-1`} value={r.label} aria-label={tx("k1171", { p0: String(i + 1) })} onChange={(e) => setRates(rates.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
            <div className="relative w-28">
              <input inputMode="decimal" className={`${field} pr-7 text-right`} value={r.percent} aria-label={tx("k1172", { p0: String(i + 1) })} onChange={(e) => setRates(rates.map((x, j) => (j === i ? { ...x, percent: Number(e.target.value) || 0 } : x)))} />
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-(--ink-soft)">%</span>
            </div>
            {rates.length > 1 && (
              <button type="button" aria-label={tx.raw("k1173")} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-(--radius) border border-(--line) text-(--ink-soft) hover:bg-(--bg-soft)" onClick={() => setRates(rates.filter((_, j) => j !== i))}>
                <Trash2 className="h-4 w-4" />
              </button>
            )}
          </div>
        ))}
        {otRateMode === "standard" && (
          <button type="button" className="inline-flex items-center gap-1 self-start text-sm font-medium text-(--app-strong) hover:underline" onClick={() => setRates([...rates, { id: `r${Date.now()}`, label: "", percent: 150 }])}>
            <Plus className="h-4 w-4" aria-hidden="true" />{tx.raw("k1174")}</button>
        )}
        <label className="flex items-start gap-3 text-sm text-(--ink)">
          <input type="checkbox" className="mt-1 h-4 w-4" checked={otRoundBaht} onChange={(e) => setOtRoundBaht(e.target.checked)} />
          <span>{tx.raw("k1175")}<span className="block text-xs text-(--ink-soft)">{tx.raw("k1176")}</span>
          </span>
        </label>
      </section>

      <AdvanceRulesSettings value={adv} onChange={setAdv} today={todayBkk} />

      <section className="flex flex-col gap-3 rounded-(--radius-lg) border border-(--line) bg-(--bg) p-4">
        <h2 className="text-sm font-bold text-(--ink)">{tx.raw("k1177")}</h2>
        <label className="flex items-start gap-3 text-sm text-(--ink)">
          <input type="checkbox" className="mt-1 h-4 w-4" checked={unlinkedAllowed} onChange={(e) => setUnlinkedAllowed(e.target.checked)} />
          <span>{tx.raw("k1178")}<span className="block text-xs text-(--ink-soft)">{tx.raw("k1179")}{ceo}{tx.raw("k1180")}</span>
          </span>
        </label>
      </section>

      <WorkloadSettings value={workload} onChange={setWorkload} people={people} />

      <CompanyAccountsSettings value={accounts} onChange={setAccounts} />

      <section className="flex flex-col gap-2 rounded-(--radius-lg) border border-(--line) bg-(--bg) p-4">
        <h2 className="text-sm font-bold text-(--ink)">{tx.raw("k1181")}</h2>
        <label className="flex items-start gap-2 text-sm text-(--ink)">
          <input type="checkbox" className="mt-1 h-4 w-4" checked={pettyReview} onChange={(e) => setPettyReview(e.target.checked)} />
          <span>{tx.raw("k1182")}<span className="block text-xs text-(--ink-soft)">{tx.raw("k1183")}{ceo}{tx.raw("k1184")}</span>
          </span>
        </label>
      </section>

      <section className="grid grid-cols-1 gap-3 rounded-(--radius-lg) border border-(--line) bg-(--bg) p-4 sm:grid-cols-2">
        <h2 className="text-sm font-bold text-(--ink) sm:col-span-2">{tx.raw("k1185")}</h2>
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="font-semibold">VAT (%)</span>
          <input inputMode="decimal" className={field} value={vat} onChange={(e) => setVat(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="font-semibold">{tx.raw("k1186")}</span>
          <input className={field} value={wht} onChange={(e) => setWht(e.target.value)} placeholder="0, 1, 2, 3, 5" />
          <span className="text-xs text-(--ink-soft)">{tx.raw("k1187")}</span>
        </label>
      </section>

      <section className="grid grid-cols-1 gap-3 rounded-(--radius-lg) border border-(--line) bg-(--bg) p-4 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="font-semibold">{tx.raw("k1188")}</span>
          <input inputMode="numeric" className={field} value={maxAge} onChange={(e) => setMaxAge(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="font-semibold">{tx.raw("k1189")}</span>
          <input inputMode="numeric" className={field} value={clearDays} onChange={(e) => setClearDays(e.target.value)} />
        </label>
      </section>

      {error && <Notice tone="danger">{errorText(error)}</Notice>}
      {saved && <Notice tone="ok">{tx.raw("k1190")}</Notice>}
      <button type="button" onClick={save} disabled={busy} className="inline-flex h-12 items-center justify-center gap-2 rounded-(--radius) bg-(--app) px-4 text-base font-semibold text-white hover:brightness-95 disabled:opacity-50">
        {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}{tx.raw("k1191")}</button>
    </div>
  );
}
