"use client";

import { useState } from "react";
import { Loader2, X } from "lucide-react";

import { Notice } from "@/modules/requests/components/ui";
import { addRateAction, saveAccessAction, saveItemAction, saveSettingsAction, setTaxAndItemsAction, type SettingsInput } from "../actions";
import { fmtBaht, thaiDate, type SsoParams, type TaxParams } from "../lib/types";
import { card, field, hint, label, labelText, navy, outline } from "./ui";
import { useRun } from "./use-run";

import { useCeoTitle } from "@/lib/ceo-title-client";
import { useTranslations } from "next-intl";
import { errorText } from "@/lib/error-text";
/** ใครเห็น/แก้เงินเดือนได้ — CEO เท่านั้นที่แก้ส่วนนี้ */
export function AccessForm({
  canManage,
  users,
  initial,
}: {
  canManage: boolean;
  users: { id: string; name: string; roles: string }[];
  initial: { editorUserIds: string[]; superAdminAccess: boolean; editorsEditOwn: boolean };
}) {
  const tx = useTranslations("people.ui");
  const ceo = useCeoTitle();
  const [ids, setIds] = useState(initial.editorUserIds);
  const [superOn, setSuperOn] = useState(initial.superAdminAccess);
  const [editOwn, setEditOwn] = useState(initial.editorsEditOwn);
  const [pick, setPick] = useState("");
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useRun();
  const nameOf = (id: string) => users.find((u) => u.id === id)?.name ?? tx.raw("k407");
  return (
    <section className={`${card} flex flex-col gap-3 border-2 border-(--brand-navy,#1b2537) p-4 sm:p-5`}>
      <div>
        <h2 className="text-base font-bold text-(--ink)">{tx.raw("k408")}</h2>
        <p className={hint}>{ceo}{tx.raw("k409")}{ceo}{tx.raw("k410")}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {ids.length === 0 && <span className="text-sm text-(--ink-soft)">{tx.raw("k411")}{ceo})</span>}
        {ids.map((id) => (
          <span key={id} className="inline-flex items-center gap-1.5 rounded-full border border-(--line) bg-(--bg-soft) py-1 pl-3 pr-1 text-sm">
            {nameOf(id)}
            {canManage && (
              <button type="button" aria-label={tx("k412", { p0: String(nameOf(id)) })} onClick={() => { setSaved(false); setIds(ids.filter((x) => x !== id)); }} className="inline-flex h-7 w-7 items-center justify-center rounded-full hover:bg-(--bg)">
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </span>
        ))}
      </div>
      {canManage && (
        <>
          <div className="flex flex-wrap gap-2">
            {/* เลือกแล้วเข้ารายชื่อเลย ไม่ต้องกด "+ เพิ่ม" (ผู้ใช้ 8/11/2569 "ทำให้แค่กดบันทึกพอ") */}
            <select aria-label={tx.raw("k413")} className={`${field} max-w-xs`} value={pick} onChange={(e) => { const v = e.target.value; if (v && !ids.includes(v)) { setSaved(false); setIds([...ids, v]); } setPick(""); }}>
              <option value="">{tx.raw("k414")}</option>
              {users.filter((u) => !ids.includes(u.id)).map((u) => (
                <option key={u.id} value={u.id}>{u.name}{u.roles ? ` (${u.roles})` : ""}</option>
              ))}
            </select>
          </div>
          <label className="flex items-start gap-3 rounded-(--radius) border border-(--line) px-3 py-2.5 text-sm text-(--ink)">
            <input type="checkbox" className="mt-0.5 h-5 w-5" checked={editOwn} onChange={(e) => { setSaved(false); setEditOwn(e.target.checked); }} />
            <span>{tx.raw("k415")}<span className="block text-xs text-(--ink-soft)">{tx.raw("k416")}{ceo}{tx.raw("k417")}{ceo}{tx.raw("k418")}{ceo}{tx.raw("k419")}</span>
            </span>
          </label>
          <label className="flex min-h-11 items-center gap-3 rounded-(--radius) border border-amber-200 bg-amber-50 px-3 text-sm text-amber-950">
            <input type="checkbox" className="h-5 w-5" checked={superOn} onChange={(e) => { setSaved(false); setSuperOn(e.target.checked); }} />{tx.raw("k420")}</label>
          {error && <Notice tone="danger">{errorText(error)}</Notice>}
          {saved && <Notice tone="ok">{tx.raw("k421")}{ceo}{tx.raw("k422")}</Notice>}
          <div>
            <button type="button" className={navy} disabled={busy} onClick={() => {
              // เลือกชื่อไว้แต่ลืมกด "+ เพิ่ม" — นับรวมด้วย (8/11/2569 บันทึกไปแบบรายชื่อว่าง ทั้งที่เลือกพี่เซี้ยไว้)
              const next = pick && !ids.includes(pick) ? [...ids, pick] : ids;
              if (next !== ids) { setIds(next); setPick(""); }
              run(() => saveAccessAction({ editorUserIds: next, superAdminAccess: superOn, editorsEditOwn: editOwn }), () => setSaved(true));
            }}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}{tx.raw("k423")}</button>
          </div>
        </>
      )}
      {!canManage && <p className={hint}>{tx.raw("k424")}{ceo}</p>}
    </section>
  );
}

/** ตั้งค่าทั่วไป: ข้อมูลบริษัท · งวด/วันจ่าย · การอนุมัติ · สาย/ขาด/ลา · OT */
export function GeneralSettingsForm({ initial }: { initial: SettingsInput }) {
  const tx = useTranslations("people.ui");
  const ceo = useCeoTitle();
  const [v, setV] = useState(initial);
  const [stepsText, setStepsText] = useState(initial.diligenceSteps.join(", "));
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useRun();
  const set = (p: Partial<SettingsInput>) => { setSaved(false); setV({ ...v, ...p }); };
  const radio = (on: boolean) => `flex min-h-11 items-center gap-3 text-sm ${on ? "font-semibold text-(--ink)" : "text-(--ink-soft)"}`;
  return (
    <div className="flex flex-col gap-4">
      <section className={`${card} flex flex-col gap-3 p-4 sm:p-5`}>
        <h2 className="text-base font-bold text-(--ink)">{tx.raw("k425")}</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className={label}><span className={labelText}>{tx.raw("k426")}</span><input inputMode="numeric" className={field} value={v.companyTaxId} onChange={(e) => set({ companyTaxId: e.target.value })} /></label>
          <label className={label}><span className={labelText}>{tx.raw("k396")}</span><input inputMode="numeric" className={field} value={v.ssoEmployerNo} onChange={(e) => set({ ssoEmployerNo: e.target.value })} /></label>
          <label className={label}><span className={labelText}>{tx.raw("k395")}</span><input inputMode="numeric" className={field} value={v.ssoBranch} onChange={(e) => set({ ssoBranch: e.target.value })} /></label>
          <label className={label}><span className={labelText}>{tx.raw("k397")}</span>
            <div className="grid grid-cols-2 gap-2">
              <input aria-label={tx.raw("k279")} className={field} value={v.payBankName} onChange={(e) => set({ payBankName: e.target.value })} placeholder={tx.raw("k279")} />
              <input aria-label={tx.raw("k283")} inputMode="numeric" className={field} value={v.payBankAccount} onChange={(e) => set({ payBankAccount: e.target.value })} placeholder={tx.raw("k283")} />
            </div>
          </label>
          <label className={`${label} sm:col-span-2`}><span className={labelText}>{tx.raw("k398")}</span>
            <textarea rows={2} className={`${field} h-auto py-2`} value={v.companyAddress ?? ""} onChange={(e) => set({ companyAddress: e.target.value })} />
          </label>
        </div>
      </section>

      <section className={`${card} flex flex-col gap-3 p-4 sm:p-5`}>
        <h2 className="text-base font-bold text-(--ink)">{tx.raw("k427")}</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className={label}><span className={labelText}>{tx.raw("k428")}</span>
            <select className={field} value={v.cutoffDay} onChange={(e) => set({ cutoffDay: Number(e.target.value) })}>
              {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>{d === 31 ? tx.raw("k429") : d}</option>)}
            </select>
          </label>
          <label className={label}><span className={labelText}>{tx.raw("k430")}</span>
            <select className={field} value={v.payDay} onChange={(e) => set({ payDay: Number(e.target.value) })}>
              <option value={0}>{tx.raw("k429")}</option>
              {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </label>
        </div>
        <p className={hint}>{tx.raw("k431")}</p>
        <div role="radiogroup" aria-label={tx.raw("k432")} className="flex flex-col">
          <label className={radio(v.approvalMode === "ceo")}><input type="radio" className="h-4 w-4" checked={v.approvalMode === "ceo"} onChange={() => set({ approvalMode: "ceo" })} /> {ceo}{tx.raw("k433")}</label>
          <label className={radio(v.approvalMode === "ceo_on_change")}>
            <input type="radio" className="h-4 w-4" checked={v.approvalMode === "ceo_on_change"} onChange={() => set({ approvalMode: "ceo_on_change" })} />
            <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-1">
              <span>{ceo}{tx.raw("k434")}</span>
              <span className="inline-flex w-28 items-center gap-1.5">
                <input aria-label={tx.raw("k435")} inputMode="decimal" className={`${field} h-9`} value={v.changeThreshold} onChange={(e) => set({ changeThreshold: Number(e.target.value) || 0 })} />%
              </span>
              <span>{tx.raw("k436")}</span>
            </span>
          </label>
          <label className={radio(v.approvalMode === "hr")}><input type="radio" className="h-4 w-4" checked={v.approvalMode === "hr"} onChange={() => set({ approvalMode: "hr" })} />{tx.raw("k437")}{ceo}{tx.raw("k438")}</label>
        </div>
      </section>

      <section className={`${card} flex flex-col gap-2 p-4 sm:p-5`}>
        <h2 className="text-base font-bold text-(--ink)">{tx.raw("k439")}</h2>
        <label className="flex min-h-11 flex-wrap items-center gap-3 text-sm">
          <input type="checkbox" className="h-5 w-5" checked={v.deductLate} onChange={(e) => set({ deductLate: e.target.checked })} />{tx.raw("k440")}{v.deductLate && (
            <span className="flex flex-wrap items-center gap-2">
              <select aria-label={tx.raw("k441")} className={`${field} h-9 w-auto`} value={v.lateMode} onChange={(e) => set({ lateMode: e.target.value as SettingsInput["lateMode"] })}>
                <option value="minute">{tx.raw("k442")}</option>
                <option value="per_time">{tx.raw("k443")}</option>
              </select>
              {v.lateMode === "per_time" && <><span>{tx.raw("k444")}</span><input aria-label={tx.raw("k445")} inputMode="decimal" className={`${field} h-9 w-24`} value={v.latePerTime} onChange={(e) => set({ latePerTime: Number(e.target.value) || 0 })} /><span>{tx.raw("k224")}</span></>}
            </span>
          )}
        </label>
        <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" className="h-5 w-5" checked={v.deductAbsent} onChange={(e) => set({ deductAbsent: e.target.checked })} />{tx.raw("k446")}</label>
        <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" className="h-5 w-5" checked={v.deductUnpaidLeave} onChange={(e) => set({ deductUnpaidLeave: e.target.checked })} />{tx.raw("k447")}</label>
        <fieldset className="flex flex-col gap-1 rounded-(--radius) border border-(--line) p-3">
          <legend className="px-1 text-sm font-semibold text-(--ink)">{tx.raw("k448")}</legend>
          <label className="flex min-h-10 items-center gap-3 text-sm text-(--ink-soft)"><input type="checkbox" className="h-5 w-5" checked disabled />{tx.raw("k449")}</label>
          <label className="flex min-h-10 items-center gap-3 text-sm"><input type="checkbox" className="h-5 w-5" checked={v.commissionSsoBase} onChange={(e) => set({ commissionSsoBase: e.target.checked })} />{tx.raw("k450")}</label>
          <label className="flex min-h-10 items-center gap-3 text-sm"><input type="checkbox" className="h-5 w-5" checked={v.otSsoBase} onChange={(e) => set({ otSsoBase: e.target.checked })} />{tx.raw("k451")}</label>
          <label className="flex min-h-10 items-center gap-3 text-sm"><input type="checkbox" className="h-5 w-5" checked={v.diligenceSsoBase} onChange={(e) => set({ diligenceSsoBase: e.target.checked })} />{tx.raw("k452")}</label>
          <p className={hint}>{tx.raw("k453")}</p>
        </fieldset>
        <label className="flex min-h-11 items-start gap-3 text-sm">
          <input type="checkbox" className="mt-0.5 h-5 w-5" checked={v.savingsEmployer} onChange={(e) => set({ savingsEmployer: e.target.checked })} />
          <span>{tx.raw("k454")}<span className={`${hint} block`}>{tx.raw("k455")}</span>
          </span>
        </label>
        <p className={hint}>{tx.raw("k456")}</p>
      </section>

      <section className={`${card} flex flex-col gap-3 p-4 sm:p-5`}>
        <h2 className="text-base font-bold text-(--ink)">{tx.raw("k457")}</h2>
        <div role="radiogroup" aria-label={tx.raw("k458")} className="flex flex-col">
          <span className="text-sm font-semibold text-(--ink)">{tx.raw("k459")}</span>
          <label className={radio(v.otMode === "hours")}><input type="radio" className="h-4 w-4" checked={v.otMode === "hours"} onChange={() => set({ otMode: "hours" })} />{tx.raw("k460")}</label>
          <label className={radio(v.otMode === "days")}><input type="radio" className="h-4 w-4" checked={v.otMode === "days"} onChange={() => set({ otMode: "days" })} />{tx.raw("k461")}</label>
          {v.otMode === "days" && <p className={hint}>{tx.raw("k462")}</p>}
        </div>
        <label className="flex min-h-11 items-center gap-3 text-sm">
          <input type="checkbox" className="h-5 w-5" checked={v.taxEnabled} onChange={(e) => set({ taxEnabled: e.target.checked })} />{tx.raw("k463")}</label>
        {!v.taxEnabled && <p className={hint}>{tx.raw("k464")}</p>}
        <label className="flex min-h-11 items-center gap-3 text-sm">
          <input type="checkbox" className="h-5 w-5" checked={v.diligenceEnabled} onChange={(e) => set({ diligenceEnabled: e.target.checked })} />{tx.raw("k465")}</label>
        {v.diligenceEnabled && (
          <div className="flex flex-col gap-1.5 rounded-(--radius) border border-dashed border-(--line) bg-(--bg-soft) p-3">
            <label className={label}>
              <span className={labelText}>{tx.raw("k466")}</span>
              <input
                className={`${field} max-w-xs`}
                value={stepsText}
                onChange={(e) => {
                  setStepsText(e.target.value);
                  set({ diligenceSteps: e.target.value.split(/[,\s]+/).filter(Boolean).map((x) => Number(x.replace(/[^\d.]/g, ""))) });
                }}
                placeholder="500, 800, 1000"
              />
            </label>
            <p className={hint}>{tx.raw("k467")}</p>
            <div role="radiogroup" aria-label={tx.raw("k468")} className="flex flex-col">
              <span className="text-sm font-semibold text-(--ink)">{tx.raw("k469")}</span>
              <label className={radio(v.diligencePartial === "none")}><input type="radio" className="h-4 w-4" checked={v.diligencePartial === "none"} onChange={() => set({ diligencePartial: "none" })} />{tx.raw("k470")}</label>
              <label className={radio(v.diligencePartial === "prorate")}><input type="radio" className="h-4 w-4" checked={v.diligencePartial === "prorate"} onChange={() => set({ diligencePartial: "prorate" })} />{tx.raw("k471")}</label>
              <label className={radio(v.diligencePartial === "full")}><input type="radio" className="h-4 w-4" checked={v.diligencePartial === "full"} onChange={() => set({ diligencePartial: "full" })} />{tx.raw("k472")}</label>
            </div>
            <label className="flex flex-col gap-1">
              <span className="text-sm font-semibold text-(--ink)">{tx.raw("k473")}</span>
              <input
                type="month"
                className="w-48 rounded-(--radius) border border-(--line) bg-(--bg) px-3 py-2 text-sm"
                value={v.diligenceFromPeriod ?? ""}
                onChange={(e) => set({ diligenceFromPeriod: e.target.value })}
                aria-label={tx.raw("k474")}
              />
              <span className={hint}>{tx.raw("k475")}</span>
            </label>
            <p className={hint}>{tx.raw("k476")}</p>
          </div>
        )}
      </section>

      {error && <Notice tone="danger">{errorText(error)}</Notice>}
      {saved && <Notice tone="ok">{tx.raw("k477")}</Notice>}
      <div className="flex justify-end">
        <button type="button" className={navy} disabled={busy} onClick={() => run(() => saveSettingsAction(v), () => setSaved(true))}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}{tx.raw("k478")}</button>
      </div>
    </div>
  );
}

/** อัตราประกันสังคม — มีวันเริ่มมีผล ปรับ = เพิ่มอัตราใหม่ (งวดเก่าคิดด้วยอัตราเดิม) */
export function SsoRates({ current, history, isDefault }: { current: SsoParams; history: { from: string; p: SsoParams }[]; isDefault: boolean }) {
  const tx = useTranslations("people.ui");
  const [open, setOpen] = useState(false);
  const [v, setV] = useState(current);
  const [from, setFrom] = useState("");
  const { busy, error, run } = useRun();
  const num = (k: keyof SsoParams) => (e: React.ChangeEvent<HTMLInputElement>) => setV({ ...v, [k]: Number(e.target.value.replace(/,/g, "")) || 0 });
  return (
    <section className={`${card} flex flex-col gap-3 p-4 sm:p-5`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-base font-bold text-(--ink)">{tx.raw("k479")}</h2>
        {!open && <button type="button" className="text-sm font-semibold text-(--app-strong) underline" onClick={() => setOpen(true)}>{tx.raw("k480")}</button>}
      </div>
      <p className="text-sm">{tx.raw("k481")}{current.employeeRate}{tx.raw("k482")}{current.employerRate}{tx.raw("k483")}{fmtBaht(current.wageFloor)} – {fmtBaht(current.wageCeiling)}{tx.raw("k484")}{fmtBaht(current.maxContribution)}{tx.raw("k485")}{isDefault && <span className="text-(--ink-soft)">{tx.raw("k486")}</span>}
      </p>
      {history.length > 0 && <p className={hint}>{tx.raw("k487")}{history.map((h) => tx("k488", { p0: String(thaiDate(h.from)), p1: String(fmtBaht(h.p.wageCeiling)) })).join(" · ")}</p>}
      {open && (
        <div className="grid grid-cols-2 gap-3 rounded-(--radius) border border-dashed border-(--line) bg-(--bg-soft) p-3 sm:grid-cols-3">
          <label className={label}><span className={labelText}>{tx.raw("k268")}</span><input type="date" className={field} value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className={label}><span className={labelText}>{tx.raw("k489")}</span><input inputMode="decimal" className={field} defaultValue={v.employeeRate} onChange={num("employeeRate")} /></label>
          <label className={label}><span className={labelText}>{tx.raw("k490")}</span><input inputMode="decimal" className={field} defaultValue={v.employerRate} onChange={num("employerRate")} /></label>
          <label className={label}><span className={labelText}>{tx.raw("k491")}</span><input inputMode="decimal" className={field} defaultValue={v.wageFloor} onChange={num("wageFloor")} /></label>
          <label className={label}><span className={labelText}>{tx.raw("k492")}</span><input inputMode="decimal" className={field} defaultValue={v.wageCeiling} onChange={num("wageCeiling")} /></label>
          <label className={label}><span className={labelText}>{tx.raw("k493")}</span><input inputMode="decimal" className={field} defaultValue={v.maxContribution} onChange={num("maxContribution")} /></label>
          <div className="col-span-2 flex gap-2 sm:col-span-3">
            <button type="button" className={outline} onClick={() => setOpen(false)} disabled={busy}>{tx.raw("k20")}</button>
            <button type="button" className={navy} disabled={busy || !from} onClick={() => run(() => addRateAction({ kind: "sso", effectiveFrom: from, params: v }), () => setOpen(false))}>{tx.raw("k494")}</button>
          </div>
        </div>
      )}
      {error && <Notice tone="danger">{errorText(error)}</Notice>}
    </section>
  );
}

export function TaxRates({ current, isDefault }: { current: TaxParams; isDefault: boolean }) {
  const tx = useTranslations("people.ui");
  const [open, setOpen] = useState(false);
  const [v, setV] = useState(current);
  const [from, setFrom] = useState("");
  const { busy, error, run } = useRun();
  return (
    <section className={`${card} flex flex-col gap-3 p-4 sm:p-5`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-base font-bold text-(--ink)">{tx.raw("k126")}</h2>
        {!open && <button type="button" className="text-sm font-semibold text-(--app-strong) underline" onClick={() => setOpen(true)}>{tx.raw("k480")}</button>}
      </div>
      <p className="text-sm">{tx.raw("k495")}{current.expenseRate}{tx.raw("k496")}{fmtBaht(current.expenseCap)}{tx.raw("k497")}{fmtBaht(current.personalAllowance)}
        {isDefault && <span className="text-(--ink-soft)">{tx.raw("k498")}</span>}
      </p>
      <p className="text-xs text-(--ink-soft)">{tx.raw("k499")}{current.brackets.map((b, i) => `${i === 0 ? "0" : fmtBaht(current.brackets[i - 1]!.upTo ?? 0)}–${b.upTo === null ? tx.raw("k500") : fmtBaht(b.upTo)} ${b.rate}%`).join(" · ")}
      </p>
      <p className={hint}>{tx.raw("k501")}</p>
      {open && (
        <div className="flex flex-col gap-3 rounded-(--radius) border border-dashed border-(--line) bg-(--bg-soft) p-3">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <label className={label}><span className={labelText}>{tx.raw("k268")}</span><input type="date" className={field} value={from} onChange={(e) => setFrom(e.target.value)} /></label>
            <label className={label}><span className={labelText}>{tx.raw("k502")}</span><input inputMode="decimal" className={field} defaultValue={v.expenseRate} onChange={(e) => setV({ ...v, expenseRate: Number(e.target.value) || 0 })} /></label>
            <label className={label}><span className={labelText}>{tx.raw("k503")}</span><input inputMode="decimal" className={field} defaultValue={v.expenseCap} onChange={(e) => setV({ ...v, expenseCap: Number(e.target.value.replace(/,/g, "")) || 0 })} /></label>
            <label className={label}><span className={labelText}>{tx.raw("k504")}</span><input inputMode="decimal" className={field} defaultValue={v.personalAllowance} onChange={(e) => setV({ ...v, personalAllowance: Number(e.target.value.replace(/,/g, "")) || 0 })} /></label>
          </div>
          <div className="text-sm font-semibold">{tx.raw("k505")}</div>
          {v.brackets.map((b, i) => (
            <div key={i} className="grid grid-cols-[1fr_6rem] gap-2">
              <input aria-label={tx("k506", { p0: String(i + 1) })} inputMode="decimal" className={field} value={b.upTo === null ? "" : String(b.upTo)} placeholder={tx.raw("k507")} disabled={i === v.brackets.length - 1} onChange={(e) => setV({ ...v, brackets: v.brackets.map((x, j) => (j === i ? { ...x, upTo: Number(e.target.value.replace(/,/g, "")) || 0 } : x)) })} />
              <input aria-label={tx("k508", { p0: String(i + 1) })} inputMode="decimal" className={field} value={String(b.rate)} onChange={(e) => setV({ ...v, brackets: v.brackets.map((x, j) => (j === i ? { ...x, rate: Number(e.target.value) || 0 } : x)) })} />
            </div>
          ))}
          <div className="flex gap-2">
            <button type="button" className={outline} onClick={() => setOpen(false)} disabled={busy}>{tx.raw("k20")}</button>
            <button type="button" className={navy} disabled={busy || !from} onClick={() => run(() => addRateAction({ kind: "tax", effectiveFrom: from, params: v }), () => setOpen(false))}>{tx.raw("k494")}</button>
          </div>
        </div>
      )}
      {error && <Notice tone="danger">{errorText(error)}</Notice>}
    </section>
  );
}

/**
 * สวิตช์รวม ภาษีหัก ณ ที่จ่าย + ชื่อรายการปรับเพิ่ม/ปรับลด (ผู้ใช้ 30/10/2569: "ติ๊กปิดทั้งหมด เปิดก็ติ๊กเปิดทั้งหมด แล้วค่อยไปย่อยอีกที")
 * ตอนปิด HR พิมพ์รายเพิ่ม/รายหักเองในใบรายคน (รายเพิ่ม–รายหัก → อื่นๆ พิมพ์เอง)
 */
export function TaxAndItemsSwitch({ taxEnabled, activeItems, totalItems }: { taxEnabled: boolean; activeItems: number; totalItems: number }) {
  const tx = useTranslations("people.ui");
  const on = taxEnabled || activeItems > 0;
  const { busy, error, run } = useRun();
  return (
    <section className={`${card} flex flex-col gap-2 border-2 border-(--brand-navy,#1b2537) p-4 sm:p-5`}>
      <label className="flex min-h-11 items-center gap-3 text-base font-bold text-(--ink)">
        <input type="checkbox" className="h-6 w-6" checked={on} disabled={busy} onChange={(e) => run(() => setTaxAndItemsAction({ on: e.target.checked }))} />{tx.raw("k509")}{busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
      </label>
      {on ? (
        <p className={hint}>{tx.raw("k510")}{taxEnabled ? tx.raw("k511") : tx.raw("k512")}{tx.raw("k513")}{activeItems}/{totalItems}{tx.raw("k514")}</p>
      ) : (
        <p className={hint}>{tx.raw("k515")}</p>
      )}
      {error && <Notice tone="danger">{errorText(error)}</Notice>}
    </section>
  );
}

/** ชื่อรายการปรับเพิ่ม/ปรับลด ของบริษัท */
export function ItemsList({ items }: { items: { id: string; name: string; kind: "earning" | "deduction"; taxable: boolean; ssoBase: boolean; active: boolean; savings?: boolean }[] }) {
  const tx = useTranslations("people.ui");
  const [adding, setAdding] = useState(false);
  const [n, setN] = useState({ name: "", kind: "earning" as "earning" | "deduction", taxable: true, ssoBase: false });
  const { busy, error, run } = useRun();
  return (
    <section className={`${card} flex flex-col gap-3 p-4 sm:p-5`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-base font-bold text-(--ink)">{tx.raw("k516")}</h2>
        {!adding && <button type="button" className="text-sm font-semibold text-(--app-strong) underline" onClick={() => setAdding(true)}>{tx.raw("k517")}</button>}
      </div>
      <p className={hint}>{tx.raw("k518")}</p>
      {adding && (
        <div className="grid grid-cols-1 gap-2 rounded-(--radius) border border-dashed border-(--line) bg-(--bg-soft) p-3 sm:grid-cols-[1fr_auto]">
          <input aria-label={tx.raw("k163")} className={field} value={n.name} onChange={(e) => setN({ ...n, name: e.target.value })} placeholder={tx.raw("k163")} />
          <select aria-label={tx.raw("k217")} className={field} value={n.kind} onChange={(e) => setN({ ...n, kind: e.target.value as "earning" | "deduction" })}>
            <option value="earning">{tx.raw("k519")}</option>
            <option value="deduction">{tx.raw("k520")}</option>
          </select>
          {n.kind === "earning" && (
            <div className="flex flex-wrap gap-4 text-sm sm:col-span-2">
              <label className="flex items-center gap-2"><input type="checkbox" className="h-4 w-4" checked={n.taxable} onChange={(e) => setN({ ...n, taxable: e.target.checked })} />{tx.raw("k166")}</label>
              <label className="flex items-center gap-2"><input type="checkbox" className="h-4 w-4" checked={n.ssoBase} onChange={(e) => setN({ ...n, ssoBase: e.target.checked })} />{tx.raw("k167")}</label>
            </div>
          )}
          <div className="flex gap-2 sm:col-span-2">
            <button type="button" className={outline} onClick={() => setAdding(false)} disabled={busy}>{tx.raw("k20")}</button>
            <button type="button" className={navy} disabled={busy || !n.name.trim()} onClick={() => run(() => saveItemAction({ ...n, active: true }), () => { setAdding(false); setN({ name: "", kind: "earning", taxable: true, ssoBase: false }); })}>{tx.raw("k521")}</button>
          </div>
        </div>
      )}
      <ul className="flex flex-col divide-y divide-(--line)">
        {items.map((it) => (
          <ItemRow key={it.id} it={it} />
        ))}
      </ul>
      {error && <Notice tone="danger">{errorText(error)}</Notice>}
    </section>
  );
}

function ItemRow({ it }: { it: { id: string; name: string; kind: "earning" | "deduction"; taxable: boolean; ssoBase: boolean; active: boolean; savings?: boolean } }) {
  const tx = useTranslations("people.ui");
  const { busy, error, run } = useRun();
  const save = (patch: Partial<typeof it>) => run(() => saveItemAction({ ...it, ...patch }));
  return (
    <li className={`flex flex-wrap items-center justify-between gap-2 py-2 text-sm ${it.active ? "" : "opacity-60"}`}>
      <span><strong>{it.name}</strong> · {it.kind === "earning" ? tx.raw("k158") : tx.raw("k159")}</span>
      <span className="flex flex-wrap items-center gap-3 text-xs">
        {/* ปิดใช้ = แถวนี้ไม่มีผลอะไร → ไม่โชว์ช่องติ๊กให้งง */}
        {it.kind === "earning" && it.active && (
          <>
            <label className="flex items-center gap-1.5"><input type="checkbox" className="h-4 w-4" checked={it.taxable} disabled={busy} onChange={(e) => save({ taxable: e.target.checked })} />{tx.raw("k166")}</label>
            <label className="flex items-center gap-1.5"><input type="checkbox" className="h-4 w-4" checked={it.ssoBase} disabled={busy} onChange={(e) => save({ ssoBase: e.target.checked })} />{tx.raw("k522")}</label>
          </>
        )}
        {it.kind === "deduction" && it.active && (
          <label className="flex items-center gap-1.5"><input type="checkbox" className="h-4 w-4" checked={!!it.savings} disabled={busy} onChange={(e) => save({ savings: e.target.checked })} />{tx.raw("k523")}</label>
        )}
        <button type="button" className="font-semibold text-(--app-strong) underline" disabled={busy} onClick={() => save({ active: !it.active })}>{it.active ? tx.raw("k524") : tx.raw("k525")}</button>
      </span>
      {error && <span className="w-full text-xs text-red-700">{errorText(error)}</span>}
    </li>
  );
}
