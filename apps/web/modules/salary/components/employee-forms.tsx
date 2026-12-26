"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";

import { Notice } from "@/modules/requests/components/ui";
import { addRecurringAction, endRecurringAction, saveProfileAction, setSalaryAction, type ProfileInput } from "../actions";
import { ALLOWANCE_FIELDS, fmtBaht, normalizeAllowances, periodLabel, thaiDate, type AllowanceEntry } from "../lib/types";
import { Example, InfoTip } from "./help";
import { card, field, hint, label, labelText, navy, outline } from "./ui";
import { useRun } from "./use-run";

import { useCeoTitle } from "@/lib/ceo-title-client";
import { useLocale, useTranslations } from "next-intl";
import { useHrUiTx } from "@/lib/area-tx/hr-ui";
import { errorText } from "@/lib/error-text";
const BANKS = ["กสิกรไทย", "ไทยพาณิชย์", "กรุงเทพ", "กรุงไทย", "กรุงศรีอยุธยา", "ทหารไทยธนชาต (ttb)", "ออมสิน", "ธ.ก.ส.", "ยูโอบี", "ซีไอเอ็มบี", "เกียรตินาคินภัทร", "แลนด์ แอนด์ เฮ้าส์", "อื่นๆ"];

/** 1. เงินเดือน — ตั้ง/ขึ้นเงินเดือน (มีวันมีผล เก็บประวัติ) */
export function SalarySection({ employmentId, salary, history, hiredOn, today, log = [] }: { employmentId: string; salary: number | null; history: { amount: number; from: string; to: string | null; note: string }[]; hiredOn: string; today: string; log?: { at: string; byName: string; summary: string }[] }) {
  const tx = useTranslations("people.ui");
  const en = useLocale() === "en";
  const [amount, setAmount] = useState(salary !== null ? String(salary) : "");
  const [from, setFrom] = useState(salary === null ? hiredOn : today);
  const [reason, setReason] = useState("");
  const [open, setOpen] = useState(salary === null);
  const { busy, error, run } = useRun();
  return (
    <section className={`${card} flex flex-col gap-3 p-4 sm:p-5`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="flex items-center text-base font-bold text-(--ink)">{tx.raw("k259")}<InfoTip label={tx.raw("k260")} title={tx.raw("k261")}>
            <span>{tx.raw("k262")}</span>
            <Example>{tx.raw("k263")}</Example>
            <span className="text-(--ink-soft)">{tx.raw("k264")}</span>
          </InfoTip>
        </h2>
        {salary !== null && !open && <button type="button" className="text-sm font-semibold text-(--app-strong) underline" onClick={() => setOpen(true)}>{tx.raw("k265")}</button>}
      </div>
      {salary !== null && <div className="text-2xl font-bold tabular-nums text-(--ink)">{fmtBaht(salary)} <span className="text-sm font-normal text-(--ink-soft)">{tx.raw("k266")}</span></div>}
      {open && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <label className={label}>
            <span className={labelText}>{tx.raw("k267")}</span>
            <input inputMode="decimal" className={field} value={amount} onChange={(e) => setAmount(e.target.value)} />
          </label>
          <label className={label}>
            <span className={labelText}>{tx.raw("k268")}</span>
            <input type="date" className={field} value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className={label}>
            <span className={labelText}>{tx.raw("k151")}</span>
            <input className={field} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={tx.raw("k269")} />
          </label>
          <div className="flex gap-2 sm:col-span-3">
            {salary !== null && <button type="button" className={outline} onClick={() => setOpen(false)} disabled={busy}>{tx.raw("k20")}</button>}
            <button type="button" className={navy} disabled={busy || !amount || !from} onClick={() => run(() => setSalaryAction({ employmentId, amount: Number(amount.replace(/,/g, "")), effectiveFrom: from, reason }), () => setOpen(false))}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}{tx.raw("k270")}</button>
          </div>
          <p className={`${hint} sm:col-span-3`}>{tx.raw("k271")}{(() => { const open = history.find((h) => !h.to); return open ? thaiDate(open.from) : tx.raw("k272"); })()}{tx.raw("k273")}</p>
        </div>
      )}
      {error && <Notice tone="danger">{errorText(error)}</Notice>}
      {history.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-(--ink-soft)">{tx.raw("k274")}{history.length})</summary>
          <ul className="mt-2 flex flex-col gap-1">
            {history.map((h, i) => (
              <li key={i} className="flex justify-between gap-3">
                <span>{thaiDate(h.from)} – {h.to ? thaiDate(h.to) : tx.raw("k275")}{h.note ? ` · ${h.note}` : ""}</span>
                <span className="tabular-nums">{fmtBaht(h.amount)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
      {log.length > 0 && (
        <details className="text-sm" data-testid="salary-rate-log">
          <summary className="cursor-pointer text-(--ink-soft)">{tx.raw("k276")}{log.length})</summary>
          <ul className="mt-2 flex flex-col gap-1.5">
            {log.map((l, i) => (
              <li key={i} className="flex flex-wrap gap-x-3 gap-y-0.5">
                <span className="tabular-nums text-(--ink-soft)">{new Date(l.at).toLocaleString(en ? "en-GB" : "th-TH", { timeZone: "Asia/Bangkok", dateStyle: "medium", timeStyle: "short" })}</span>
                <span className="font-medium">{l.byName}</span>
                <span>{l.summary}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

/** 2–4. การรับเงิน · ประกันสังคม · ภาษี (ติ๊กแบบอื่นแล้วมีช่องให้กรอก) */
export function ProfileSection({
  employmentId,
  initial,
  year,
  taxEnabled = true,
  diligence,
}: {
  employmentId: string;
  initial: Omit<ProfileInput, "employmentId">;
  year: number;
  /** บริษัทปิดการคิดภาษี = ซ่อนหมวดภาษี */
  taxEnabled?: boolean;
  /** บริษัทเปิดเบี้ยขยัน — ขั้นที่ตั้งไว้ + ขั้นรอบล่าสุดที่จ่ายผ่านระบบแล้ว (มี = ช่องยกมาไม่มีผล) */
  diligence?: { steps: number[]; lastPaid: { amount: number; period: string } | null };
}) {
  const tx = useTranslations("people.ui");
  const txa = useHrUiTx();
  const ceo = useCeoTitle();
  const [v, setV] = useState(initial);
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useRun();
  const set = (patch: Partial<typeof v>) => {
    setSaved(false);
    setV({ ...v, ...patch });
  };
  // ช่องนับคน/ติ๊ก เก็บเป็น count · ช่องเงินเก็บ amount — ยอดจริงคิดด้วย normalizeAllowances ตัวเดียวกับ server
  const entry = (key: string) => v.allowances.find((a) => a.key === key);
  const setAllowance = (key: string, labelText: string, patch: Partial<AllowanceEntry>) => {
    const rest = v.allowances.filter((a) => a.key !== key);
    const next = { key, label: labelText, amount: 0, ...entry(key), ...patch };
    set({ allowances: (next.count ?? 0) > 0 || next.amount > 0 ? [...rest, next] : rest });
  };
  const others = v.allowances.filter((a) => !ALLOWANCE_FIELDS.some((f) => f.key === a.key));
  const normalized = normalizeAllowances(v.allowances);
  const total = normalized.list.reduce((s, a) => s + a.amount, 0);
  const countOf = (key: string) => normalized.list.find((a) => a.key === key)?.count ?? 0;
  const bankIsOther = v.bankName !== "" && !BANKS.slice(0, -1).includes(v.bankName);
  const chip = (on: boolean) => `h-10 rounded-full border px-4 text-sm ${on ? "border-(--brand-navy,#1b2537) bg-(--brand-navy,#1b2537)/10 font-semibold text-(--ink)" : "border-(--line) text-(--ink-soft)"}`;

  return (
    <div className="flex flex-col gap-4">
      <section className={`${card} flex flex-col gap-3 p-4 sm:p-5`}>
        <h2 className="text-base font-bold text-(--ink)">{tx.raw("k277")}</h2>
        <div role="radiogroup" aria-label={tx.raw("k278")} className="flex gap-2">
          <button type="button" role="radio" aria-checked={v.payChannel === "transfer"} className={chip(v.payChannel === "transfer")} onClick={() => set({ payChannel: "transfer" })}>{tx.raw("k100")}</button>
          <button type="button" role="radio" aria-checked={v.payChannel === "cash"} className={chip(v.payChannel === "cash")} onClick={() => set({ payChannel: "cash" })}>{tx.raw("k101")}</button>
        </div>
        {v.payChannel === "transfer" ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className={label}>
              <span className={labelText}>{tx.raw("k279")}</span>
              <select className={field} value={bankIsOther ? "อื่นๆ" : v.bankName} onChange={(e) => set({ bankName: e.target.value })}>
                <option value="">{tx.raw("k280")}</option>
                {BANKS.map((b) => <option key={b} value={b}>{txa.label(b)}</option>)}
              </select>
              {bankIsOther && (
                <input aria-label={tx.raw("k281")} className={field} value={v.bankName === "อื่นๆ" ? "" : v.bankName} onChange={(e) => set({ bankName: e.target.value || "อื่นๆ" })} placeholder={tx.raw("k282")} />
              )}
            </label>
            <label className={label}>
              <span className={labelText}>{tx.raw("k283")}</span>
              <input inputMode="numeric" className={field} value={v.bankAccount} onChange={(e) => set({ bankAccount: e.target.value.replace(/[^\d-]/g, "") })} placeholder={tx.raw("k284")} />
            </label>
            <label className={label}>
              <span className={labelText}>{tx.raw("k285")}</span>
              <input className={field} value={v.accountName} onChange={(e) => set({ accountName: e.target.value })} />
            </label>
          </div>
        ) : (
          <p className="rounded-(--radius) bg-(--bg-soft) px-3 py-2 text-sm">{tx.raw("k286")}</p>
        )}
      </section>

      <section className={`${card} flex flex-col gap-3 p-4 sm:p-5`}>
        <h2 className="flex items-center text-base font-bold text-(--ink)">{tx.raw("k287")}<InfoTip label={tx.raw("k125")} title={tx.raw("k288")}>
            <span>{tx.raw("k289")}</span>
            <span>{tx.raw("k290")}</span>
            <span className="text-(--ink-soft)">{tx.raw("k291")}{ceo}{tx.raw("k292")}</span>
          </InfoTip>
        </h2>
        <label className="flex min-h-11 items-center gap-3 text-sm">
          <input type="checkbox" className="h-5 w-5" checked={!v.ssoExempt} onChange={(e) => set({ ssoExempt: !e.target.checked })} />{tx.raw("k293")}</label>
        {v.ssoExempt && (
          <label className={label}>
            <span className={labelText}>{tx.raw("k294")}</span>
            <select className={field} value={["อายุเกิน 60 ปีตอนเริ่มงาน", "กรรมการ/เจ้าของ (ไม่ใช่ลูกจ้าง)", "แรงงานต่างด้าวที่ได้รับยกเว้น"].includes(v.ssoExemptReason) ? v.ssoExemptReason : v.ssoExemptReason ? "อื่น" : ""} onChange={(e) => set({ ssoExemptReason: e.target.value === "อื่น" ? " " : e.target.value })}>
              <option value="">{tx.raw("k280")}</option>
              <option value="อายุเกิน 60 ปีตอนเริ่มงาน">{tx.raw("k526")}</option>
              <option value="กรรมการ/เจ้าของ (ไม่ใช่ลูกจ้าง)">{tx.raw("k527")}</option>
              <option value="แรงงานต่างด้าวที่ได้รับยกเว้น">{tx.raw("k528")}</option>
              <option value="อื่น">{tx.raw("k220")}</option>
            </select>
            {!["", "อายุเกิน 60 ปีตอนเริ่มงาน", "กรรมการ/เจ้าของ (ไม่ใช่ลูกจ้าง)", "แรงงานต่างด้าวที่ได้รับยกเว้น"].includes(v.ssoExemptReason) && (
              <input className={field} value={v.ssoExemptReason.trim()} onChange={(e) => set({ ssoExemptReason: e.target.value || " " })} placeholder={tx.raw("k295")} />
            )}
          </label>
        )}
      </section>

      {diligence && (
        <section className={`${card} flex flex-col gap-3 p-4 sm:p-5`}>
          <h2 className="text-base font-bold text-(--ink)">{tx.raw("k131")}</h2>
          <label className="flex min-h-11 items-center gap-3 text-sm">
            <input type="checkbox" className="h-5 w-5" checked={v.diligenceEligible ?? true} onChange={(e) => set({ diligenceEligible: e.target.checked })} />{tx.raw("k296")}{diligence.steps.map((x) => x.toLocaleString("en-US")).join(" → ")})
          </label>
          {/* พนักงานใหม่ตั้งต้นไม่ติ๊ก (ผู้ใช้ 30/10/2569 — ได้เบี้ยขยัน/ค่าคอมเฉพาะผ่านโปร) */}
          {!(v.diligenceEligible ?? true) && (
            <p className={hint}>{tx.raw("k297")}</p>
          )}
          {(v.diligenceEligible ?? true) && (
            diligence.lastPaid ? (
              <p className={hint}>{tx.raw("k298")}{diligence.lastPaid.period}{tx.raw("k299")}{fmtBaht(diligence.lastPaid.amount)} — {diligence.lastPaid.amount > 0 ? tx.raw("k300") : tx.raw("k301")}
              </p>
            ) : (
              <label className={`${label} max-w-sm`}>
                <span className={labelText}>{tx.raw("k302")}</span>
                <select
                  className={field}
                  value={v.diligenceOpening === null || v.diligenceOpening === undefined ? "" : String(v.diligenceOpening)}
                  onChange={(e) => set({ diligenceOpening: e.target.value === "" ? null : Number(e.target.value) })}
                >
                  <option value="">{tx.raw("k303")}</option>
                  {diligence.steps.map((x) => (
                    <option key={x} value={x}>{x.toLocaleString("en-US")}{tx.raw("k304")}</option>
                  ))}
                </select>
                <span className={hint}>{tx.raw("k305")}</span>
              </label>
            )
          )}
        </section>
      )}

      {taxEnabled && (
      <section className={`${card} flex flex-col gap-3 p-4 sm:p-5`}>
        <h2 className="flex items-center text-base font-bold text-(--ink)">{tx.raw("k306")}<InfoTip label={tx.raw("k307")} title={tx.raw("k308")}>
            <span><strong>{tx.raw("k309")}</strong>{tx.raw("k310")}</span>
            <span><strong>{tx.raw("k311")}</strong>{tx.raw("k312")}</span>
            <span><strong>{tx.raw("k313")}</strong>{tx.raw("k314")}</span>
          </InfoTip>
        </h2>
        <div role="radiogroup" aria-label={tx.raw("k307")} className="flex flex-wrap gap-2">
          <button type="button" role="radio" aria-checked={v.taxMode === "auto"} className={chip(v.taxMode === "auto")} onClick={() => set({ taxMode: "auto" })}>{tx.raw("k309")}</button>
          <button type="button" role="radio" aria-checked={v.taxMode === "fixed"} className={chip(v.taxMode === "fixed")} onClick={() => set({ taxMode: "fixed" })}>{tx.raw("k311")}</button>
          <button type="button" role="radio" aria-checked={v.taxMode === "none"} className={chip(v.taxMode === "none")} onClick={() => set({ taxMode: "none" })}>{tx.raw("k313")}</button>
        </div>
        {v.taxMode === "fixed" && (
          <label className={`${label} max-w-xs`}>
            <span className={labelText}>{tx.raw("k315")}</span>
            <input inputMode="decimal" className={field} value={String(v.taxFixedAmount)} onChange={(e) => set({ taxFixedAmount: Number(e.target.value.replace(/,/g, "")) || 0 })} />
            <span className={hint}>{tx.raw("k316")}</span>
          </label>
        )}
        {v.taxMode === "none" && (
          <label className={label}>
            <span className={labelText}>{tx.raw("k152")}</span>
            <input className={field} value={v.taxNoneReason} onChange={(e) => set({ taxNoneReason: e.target.value })} placeholder={tx.raw("k317")} />
          </label>
        )}
        {v.taxMode !== "none" && (
          <>
            <div className="flex items-center text-sm font-semibold text-(--ink)">{tx.raw("k318")}<InfoTip label={tx.raw("k319")} title={tx.raw("k320")}>
                <span>{tx.raw("k321")}</span>
                <span>{tx.raw("k322")}</span>
                <Example>{tx.raw("k323")}</Example>
                <span className="text-(--ink-soft)">{tx.raw("k324")}</span>
              </InfoTip>
            </div>
            <p className={hint}>{tx.raw("k325")}</p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {ALLOWANCE_FIELDS.map((f) =>
                f.kind === "flag" ? (
                  <label key={f.key} className="flex min-h-11 items-center gap-3 self-end text-sm sm:col-span-1">
                    <input type="checkbox" className="h-5 w-5" checked={countOf(f.key) > 0} onChange={(e) => setAllowance(f.key, f.label, { count: e.target.checked ? 1 : 0, amount: 0 })} />
                    <span>{txa.label(f.label)} <span className="text-(--ink-soft)">({txa.label(f.hint)})</span></span>
                  </label>
                ) : f.kind === "count" ? (
                  <label key={f.key} className={label}>
                    <span className={labelText}>{txa.label(f.label)}</span>
                    <div className="flex items-center gap-2">
                      <input inputMode="numeric" className={`${field} w-24`} value={entry(f.key)?.count ? String(entry(f.key)!.count) : ""} onChange={(e) => setAllowance(f.key, f.label, { count: Math.floor(Number(e.target.value.replace(/\D/g, "")) || 0), amount: 0 })} placeholder="0" />
                      <span className="text-sm text-(--ink-soft)">{tx.raw("k326")}{countOf(f.key) > 0 && <> = <strong className="tabular-nums text-(--ink)">{fmtBaht(countOf(f.key) * f.per!)}</strong></>}</span>
                    </div>
                    {f.hint && <span className={hint}>{txa.label(f.hint)}</span>}
                  </label>
                ) : (
                  <label key={f.key} className={label}>
                    <span className={labelText}>{txa.label(f.label)}{tx.raw("k327")}</span>
                    <input inputMode="decimal" className={field} value={entry(f.key)?.amount ? String(entry(f.key)!.amount) : ""} onChange={(e) => setAllowance(f.key, f.label, { amount: Number(e.target.value.replace(/,/g, "")) || 0 })} placeholder="0" />
                    {f.hint && <span className={hint}>{txa.label(f.hint)}</span>}
                  </label>
                ),
              )}
            </div>
            {normalized.notes.length > 0 && <Notice tone="warn">{normalized.notes.map((n) => <div key={n}>{n}</div>)}</Notice>}
            {others.map((o: AllowanceEntry) => (
              <div key={o.key} className="grid grid-cols-[1fr_10rem_auto] gap-2">
                <input aria-label={tx.raw("k328")} className={field} value={o.label} onChange={(e) => set({ allowances: v.allowances.map((a) => (a.key === o.key ? { ...a, label: e.target.value } : a)) })} />
                <input aria-label={tx.raw("k329")} inputMode="decimal" className={field} value={String(o.amount)} onChange={(e) => set({ allowances: v.allowances.map((a) => (a.key === o.key ? { ...a, amount: Number(e.target.value.replace(/,/g, "")) || 0 } : a)) })} />
                <button type="button" className={outline} onClick={() => set({ allowances: v.allowances.filter((a) => a.key !== o.key) })}>{tx.raw("k330")}</button>
              </div>
            ))}
            <button type="button" className="self-start text-sm font-semibold text-(--app-strong) underline" onClick={() => set({ allowances: [...v.allowances, { key: `other_${Date.now()}`, label: "", amount: 0 }] })}>{tx.raw("k331")}</button>
            <div className="text-sm">{tx.raw("k332")}<strong className="tabular-nums">{fmtBaht(total)}</strong>{tx.raw("k333")}</div>
            <div className="grid grid-cols-1 gap-3 border-t border-(--line) pt-3 sm:grid-cols-3">
              <div className="sm:col-span-3">
                <div className="flex items-center text-sm font-semibold text-(--ink)">{tx.raw("k334")}{year + 543}{tx.raw("k335")}<InfoTip label={tx.raw("k336")} title={tx.raw("k337")}>
                    <span>{tx.raw("k338")}</span>
                    <Example>{tx.raw("k339")}</Example>
                    <span className="text-(--ink-soft)">{tx.raw("k340")}</span>
                  </InfoTip>
                </div>
                <p className={hint}>{tx.raw("k341")}</p>
              </div>
              <label className={label}>
                <span className={labelText}>{tx.raw("k342")}</span>
                <input inputMode="decimal" className={field} value={v.prevYear === year && v.prevIncome ? String(v.prevIncome) : ""} onChange={(e) => set({ prevIncome: Number(e.target.value.replace(/,/g, "")) || 0, prevYear: year })} placeholder="0" />
              </label>
              <label className={label}>
                <span className={labelText}>{tx.raw("k343")}</span>
                <input inputMode="decimal" className={field} value={v.prevYear === year && v.prevTax ? String(v.prevTax) : ""} onChange={(e) => set({ prevTax: Number(e.target.value.replace(/,/g, "")) || 0, prevYear: year })} placeholder="0" />
              </label>
              <label className={label}>
                <span className={labelText}>{tx.raw("k344")}</span>
                <input inputMode="decimal" className={field} value={v.prevYear === year && v.prevSso ? String(v.prevSso) : ""} onChange={(e) => set({ prevSso: Number(e.target.value.replace(/,/g, "")) || 0, prevYear: year })} placeholder="0" />
              </label>
            </div>
          </>
        )}
      </section>
      )}

      {error && <Notice tone="danger">{errorText(error)}</Notice>}
      {saved && <Notice tone="ok">{tx.raw("k345")}</Notice>}
      <div className="sticky bottom-3 flex justify-end">
        <button type="button" className={navy} disabled={busy} onClick={() => run(() => saveProfileAction({ employmentId, ...v, ssoExemptReason: v.ssoExemptReason.trim() }), () => setSaved(true))}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}{tx.raw("k346")}</button>
      </div>
    </div>
  );
}

/** 5. รายการประจำทุกเดือน */
export function RecurringSection({
  employmentId,
  rows,
  items,
  thisPeriod,
}: {
  employmentId: string;
  rows: { id: string; name: string; kind: string; amount: number; fromPeriod: string; toPeriod: string | null; note: string }[];
  items: { id: string; name: string; kind: string; savings?: boolean }[];
  thisPeriod: string;
}) {
  const tx = useTranslations("people.ui");
  const ceo = useCeoTitle();
  const [open, setOpen] = useState(false);
  const [itemId, setItemId] = useState("");
  const [amount, setAmount] = useState("");
  const [from, setFrom] = useState(thisPeriod);
  const [to, setTo] = useState("");
  const [note, setNote] = useState("");
  const [employer, setEmployer] = useState("");
  const { busy, error, run } = useRun();
  const isSavings = !!items.find((i) => i.id === itemId)?.savings;
  return (
    <section className={`${card} flex flex-col gap-3 p-4 sm:p-5`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="flex items-center text-base font-bold text-(--ink)">{tx.raw("k347")}<InfoTip label={tx.raw("k348")} title={tx.raw("k349")}>
            <span>{tx.raw("k350")}</span>
            <span>{tx.raw("k351")}</span>
            <span className="text-(--ink-soft)">{tx.raw("k352")}{ceo}{tx.raw("k353")}</span>
          </InfoTip>
        </h2>
        {!open && <button type="button" className="text-sm font-semibold text-(--app-strong) underline" onClick={() => setOpen(true)}>{tx.raw("k354")}</button>}
      </div>
      <p className={hint}>{tx.raw("k355")}</p>
      {rows.length === 0 && !open && <p className="text-sm text-(--ink-soft)">{tx.raw("k356")}</p>}
      {rows.map((r) => (
        <RecurringRow key={r.id} r={r} />
      ))}
      {open && (
        <div className="grid grid-cols-1 gap-3 rounded-(--radius) border border-dashed border-(--line) bg-(--bg-soft) p-3 sm:grid-cols-2">
          <label className={label}>
            <span className={labelText}>{tx.raw("k234")}</span>
            <select className={field} value={itemId} onChange={(e) => setItemId(e.target.value)}>
              <option value="">{tx.raw("k161")}</option>
              <optgroup label={tx.raw("k357")}>
                {items.filter((i) => i.kind === "earning").map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
              </optgroup>
              <optgroup label={tx.raw("k358")}>
                {items.filter((i) => i.kind !== "earning").map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
              </optgroup>
            </select>
          </label>
          <label className={label}>
            <span className={labelText}>{tx.raw("k359")}</span>
            <input inputMode="decimal" className={field} value={amount} onChange={(e) => setAmount(e.target.value)} />
          </label>
          <label className={label}>
            <span className={labelText}>{tx.raw("k360")}</span>
            <input type="month" className={field} value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className={label}>
            <span className={labelText}>{tx.raw("k361")}</span>
            <input type="month" className={field} value={to} onChange={(e) => setTo(e.target.value)} />
          </label>
          {isSavings && (
            <label className={`${label} sm:col-span-2`}>
              <span className={labelText}>{tx.raw("k362")}<span className="font-normal text-(--ink-soft)">{tx.raw("k178")}</span></span>
              <input inputMode="decimal" className={field} value={employer} onChange={(e) => setEmployer(e.target.value)} placeholder="0.00" />
            </label>
          )}
          <label className={`${label} sm:col-span-2`}>
            <span className={labelText}>{tx.raw("k245")}</span>
            <input className={field} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          <div className="flex gap-2 sm:col-span-2">
            <button type="button" className={outline} onClick={() => setOpen(false)} disabled={busy}>{tx.raw("k20")}</button>
            <button type="button" className={navy} disabled={busy || !itemId || !amount || !from} onClick={() => run(() => addRecurringAction({ employmentId, itemId, amount: Number(amount.replace(/,/g, "")), fromPeriod: from, toPeriod: to || null, note, employer: isSavings ? Number(employer.replace(/,/g, "") || 0) : 0 }), () => { setOpen(false); setAmount(""); setNote(""); setTo(""); setEmployer(""); })}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}{tx.raw("k363")}</button>
          </div>
        </div>
      )}
      {error && <Notice tone="danger">{errorText(error)}</Notice>}
    </section>
  );
}

function RecurringRow({ r }: { r: { id: string; name: string; kind: string; amount: number; fromPeriod: string; toPeriod: string | null; note: string } }) {
  const tx = useTranslations("people.ui");
  const en = useLocale() === "en";
  const { busy, error, run } = useRun();
  const [confirm, setConfirm] = useState(false);
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-(--radius) bg-(--bg-soft) px-3 py-2 text-sm">
      <div>
        <strong>{r.name}</strong> · {r.kind === "earning" ? tx.raw("k364") : tx.raw("k365")}{tx.raw("k366")}{periodLabel(r.fromPeriod, false, en)}{r.toPeriod ? tx("k367", { p0: String(periodLabel(r.toPeriod, false, en)) }) : tx.raw("k368")}
        {r.note && <div className="text-xs text-(--ink-soft)">{r.note}</div>}
      </div>
      <div className="flex items-center gap-2">
        <span className={`font-bold tabular-nums ${r.kind === "earning" ? "text-emerald-800" : "text-red-800"}`}>{r.kind === "earning" ? "+" : "−"}{fmtBaht(r.amount)}</span>
        {!confirm ? (
          <button type="button" className="text-xs font-semibold text-(--app-strong) underline" onClick={() => setConfirm(true)}>{tx.raw("k369")}</button>
        ) : (
          <button type="button" className="text-xs font-semibold text-red-700 underline" disabled={busy} onClick={() => run(() => endRecurringAction({ id: r.id }))}>{tx.raw("k370")}</button>
        )}
      </div>
      {error && <span className="w-full text-xs text-red-700">{errorText(error)}</span>}
    </div>
  );
}
