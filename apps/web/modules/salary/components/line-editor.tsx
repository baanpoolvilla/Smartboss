"use client";

import { useState } from "react";
import Link from "next/link";
import { Loader2, X } from "lucide-react";

import { Notice } from "@/modules/requests/components/ui";
import { addAdjustmentAction, deferAdvanceAction, excludeAction, overrideAction, removeAdjustmentAction } from "../actions";
import type { Adjustment, PayLine, TaxBreak } from "../lib/compute";
import { fmtBaht, type SsoParams } from "../lib/types";
import { AdvanceExplain, FlagsExplain, SalaryExplain, SsoExplain } from "./explain-content";
import { Explain } from "./help";
import { TaxSteps } from "./tax-steps";
import { dangerOutline, field, hint, label, labelText, navy, outline } from "./ui";
import { useRun } from "./use-run";

import { useCeoTitle } from "@/lib/ceo-title-client";
import { useTranslations } from "next-intl";
import { errorText } from "@/lib/error-text";
export interface EditorData {
  runId: string;
  employmentId: string;
  name: string;
  department: string;
  employeeCode: string;
  editable: boolean;
  /** บรรทัดของคนที่เปิดเอง (คนทำเงินเดือนที่ไม่ใช่ CEO) — ดูได้ แก้ไม่ได้ */
  ownLocked?: boolean;
  expectUpdatedAt: string;
  lines: PayLine[];
  adjustments: Adjustment[];
  overrides: { sso?: { amount: number; reason: string }; tax?: { amount: number; reason: string }; commission?: { amount: number; reason: string }; diligence?: { amount: number; reason: string } };
  /** เบี้ยขยันที่ระบบคิดได้ (ไม่มี = บริษัทไม่ได้เปิด/คนนี้ไม่ได้) */
  diligenceComputed?: number | null;
  deferred: { refId: string; code: string; amount: number }[];
  items: { id: string; name: string; kind: "earning" | "deduction"; taxable: boolean; ssoBase: boolean; savings?: boolean }[];
  gross: number;
  deductions: number;
  net: number;
  ssoEmployer: number;
  ssoComputed: number;
  taxComputed: number;
  /** ค่าคอมตามเกรดที่ระบบคิดได้ (0 = ไม่มี) */
  commissionComputed: number;
  warnings: string[];
  /** วิธีคิดภาษีทีละขั้น (รอบที่คำนวณก่อนมีระบบนี้ไม่มี) */
  taxBreak?: TaxBreak;
  sso: SsoParams;
  /** บริษัทปิดการคิดภาษี = ไม่มีแถวภาษี */
  taxEnabled?: boolean;
  /** เงินสะสม: มีช่องบริษัทสมทบ (ปิด = เก็บแค่ยอดฝาก) */
  savingsEmployer?: boolean;
  closeHref: string;
  employeeHref: string;
  slipHref: string;
}

const BADGE: Record<string, { text: string; cls: string }> = {
  auto: { text: "k112", cls: "bg-sky-100 text-sky-900" },
  recurring: { text: "k113", cls: "bg-slate-100 text-slate-800" },
  adjustment: { text: "k114", cls: "bg-amber-100 text-amber-900" },
};

/**
 * แก้ไขพนักงานในรอบ — แบบหน้าต่าง "แก้ไขพนักงาน" ของ FlowAccount
 * (ข้อมูลเงินเดือน · รายการปรับเพิ่ม · รายการปรับลด · + เพิ่มรายการ) แต่ทุกบรรทัดบอกว่าคิดยังไง
 * ประกันสังคม/ภาษีปรับเองได้ ต้องมีเหตุผล และโชว์ยอดที่ระบบคิดได้คู่กันเสมอ
 */
export function LineEditor({ d }: { d: EditorData }) {
  const tx = useTranslations("people.ui");
  const ceo = useCeoTitle();
  const earn = d.lines.filter((l) => l.kind === "earning" && l.source !== "salary" && l.source !== "commission" && l.source !== "diligence");
  const diligence = d.lines.find((l) => l.source === "diligence");
  const showDiligence = !!diligence || d.diligenceComputed !== undefined && d.diligenceComputed !== null || !!d.overrides.diligence;
  const commission = d.lines.find((l) => l.source === "commission");
  // รวมกรณีเกรดยังไม่ปิด (มีเตือนค่าคอม) — ใส่ยอดเองได้เลยไม่ต้องรอ
  const showCommission = !!commission || d.commissionComputed > 0 || !!d.overrides.commission || d.warnings.some((w) => w.startsWith("ค่าคอม"));
  const salary = d.lines.find((l) => l.source === "salary");
  const sso = d.lines.find((l) => l.key === "sso");
  const tax = d.lines.find((l) => l.key === "tax");
  const ded = d.lines.filter((l) => l.kind === "deduction" && l.key !== "sso" && l.key !== "tax");
  const ctx = { runId: d.runId, employmentId: d.employmentId, expectUpdatedAt: d.expectUpdatedAt };

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/30" role="dialog" aria-modal="true" aria-label={tx("k115", { p0: String(d.name) })}>
      <Link href={d.closeHref} aria-label={tx.raw("k116")} className="hidden flex-1 sm:block" />
      <div className="flex h-full w-full max-w-xl flex-col bg-(--bg) shadow-xl">
        <div className="flex items-start gap-3 border-b border-(--line) px-5 py-4">
          <div className="min-w-0 flex-1">
            <div className="text-lg font-bold text-(--ink)">{d.name}</div>
            <div className="text-xs text-(--ink-soft)">{[d.employeeCode, d.department].filter(Boolean).join(" · ")}</div>
          </div>
          <Link href={d.closeHref} aria-label={tx.raw("k116")} className="inline-flex h-10 w-10 items-center justify-center rounded-(--radius) border border-(--line) hover:bg-(--bg-soft)">
            <X className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          <div className="flex flex-col gap-5">
            {d.ownLocked && <Notice tone="warn">{tx.raw("k117")}{ceo}{tx.raw("k118")}</Notice>}
            {!d.editable && !d.ownLocked && <Notice tone="info">{tx.raw("k119")}</Notice>}
            {d.warnings.map((w, i) => (
              <Notice key={i} tone={w.includes("ติดลบ") ? "danger" : "warn"}>{errorText(w)}</Notice>
            ))}

            <section className="flex flex-col gap-2">
              <h3 className="text-sm font-bold text-(--ink)">{tx.raw("k120")}</h3>
              <Row
                label={tx.raw("k121")}
                how={salary?.how ?? tx.raw("k122")}
                amount={salary?.amount ?? 0}
                extra={<Link href={d.employeeHref} className="text-xs font-semibold text-(--app-strong) underline">{tx.raw("k123")}</Link>}
                help={<Explain q={tx.raw("k124")}><SalaryExplain /></Explain>}
              />
              <OverrideRow which="sso" title={tx.raw("k125")} line={sso} computed={d.ssoComputed} current={d.overrides.sso} ctx={ctx} editable={d.editable} help={<Explain q={tx.raw("k124")}><SsoExplain p={d.sso} /></Explain>} />
              {d.taxEnabled !== false && (
                <OverrideRow
                  which="tax"
                  title={tx.raw("k126")}
                  line={tax}
                  computed={d.taxComputed}
                  current={d.overrides.tax}
                  ctx={ctx}
                  editable={d.editable}
                  help={d.taxBreak ? <Explain q={tx.raw("k127")}><TaxSteps b={d.taxBreak} /></Explain> : undefined}
                />
              )}
            </section>

            <section className="flex flex-col gap-2">
              <h3 className="text-sm font-bold text-emerald-800">{tx.raw("k128")}</h3>
              {showCommission && (
                <OverrideRow
                  which="commission"
                  title={commission?.label ?? tx.raw("k129")}
                  line={commission}
                  computed={d.commissionComputed}
                  current={d.overrides.commission}
                  ctx={ctx}
                  editable={d.editable}
                  fallbackHow={d.overrides.commission ? tx("k130", { p0: String(d.overrides.commission.reason) }) : undefined}
                />
              )}
              {showDiligence && (
                <OverrideRow
                  which="diligence"
                  title={tx.raw("k131")}
                  line={diligence}
                  computed={d.diligenceComputed ?? 0}
                  current={d.overrides.diligence}
                  ctx={ctx}
                  editable={d.editable}
                  fallbackHow={d.overrides.diligence ? tx("k130", { p0: String(d.overrides.diligence.reason) }) : undefined}
                />
              )}
              {earn.length === 0 && !showCommission && !showDiligence && <p className={hint}>{tx.raw("k122")}</p>}
              {earn.map((l) => (
                <Row
                  key={l.key}
                  label={l.label}
                  how={l.how}
                  amount={l.amount}
                  badge={l.source === "ot" || l.source === "diligence" ? "auto" : l.source}
                  remove={l.source === "adjustment" && d.editable ? { ...ctx, adjustmentId: l.refId! } : undefined}
                  help={l.formula ? <Explain q={tx.raw("k124")}><div>{l.formula}</div><div className="text-(--ink-soft)">{tx.raw("k132")}</div></Explain> : undefined}
                />
              ))}
              {d.editable && <AddForm kind="earning" items={d.items} ctx={ctx} />}
            </section>

            <section className="flex flex-col gap-2">
              <h3 className="text-sm font-bold text-red-800">{tx.raw("k133")}</h3>
              {ded.length === 0 && d.deferred.length === 0 && <p className={hint}>{tx.raw("k134")}</p>}
              {ded.map((l) => (
                <Row
                  key={l.key}
                  label={l.label}
                  how={l.how}
                  amount={l.amount}
                  minus
                  badge={l.source === "adjustment" ? "adjustment" : l.source === "recurring" ? "recurring" : "auto"}
                  remove={l.source === "adjustment" && d.editable ? { ...ctx, adjustmentId: l.refId! } : undefined}
                  defer={l.source === "advance" && d.editable ? { ...ctx, requestId: l.refId!, defer: true } : undefined}
                  help={l.source === "advance" ? <Explain q={tx.raw("k135")}><AdvanceExplain /></Explain> : undefined}
                />
              ))}
              {d.deferred.map((x) => (
                <div key={x.refId} className="flex items-center justify-between gap-3 rounded-(--radius) border border-dashed border-(--line) px-3 py-2 text-sm">
                  <div>
                    <div className="text-(--ink-soft) line-through">{tx.raw("k136")}{x.code}</div>
                    <div className={hint}>{tx.raw("k137")}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="tabular-nums text-(--ink-soft)">{fmtBaht(x.amount)}</span>
                    {d.editable && <DeferButton ctx={{ ...ctx, requestId: x.refId, defer: false }} text={tx.raw("k138")} />}
                  </div>
                </div>
              ))}
              {d.editable && <AddForm kind="deduction" items={d.items} ctx={ctx} employerOn={!!d.savingsEmployer} />}
            </section>

            <section className="flex flex-col gap-1.5 rounded-(--radius) bg-(--bg-soft) p-3 text-sm">
              <div className="flex justify-between"><span>{tx.raw("k139")}</span><span className="font-semibold tabular-nums">{fmtBaht(d.gross)}</span></div>
              <div className="flex justify-between"><span>{tx.raw("k140")}</span><span className="font-semibold tabular-nums text-red-800">({fmtBaht(d.deductions)})</span></div>
              <div className="flex justify-between border-t border-(--line) pt-1.5 text-lg font-bold"><span>{tx.raw("k141")}</span><span className={`tabular-nums ${d.net < 0 ? "text-red-700" : ""}`}>{fmtBaht(d.net)}</span></div>
              <div className={hint}>{tx.raw("k142")}{fmtBaht(d.ssoEmployer)}{tx.raw("k143")}</div>
            </section>

            <div className="flex flex-wrap gap-2">
              <Link href={d.slipHref} className={outline}>{tx.raw("k144")}</Link>
              {d.editable && <ExcludeButton ctx={ctx} />}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Row({
  label: text,
  how,
  amount,
  minus = false,
  badge,
  extra,
  remove,
  defer,
  help,
}: {
  label: string;
  how: string;
  amount: number;
  minus?: boolean;
  badge?: string;
  extra?: React.ReactNode;
  remove?: { runId: string; employmentId: string; expectUpdatedAt: string; adjustmentId: string };
  defer?: { runId: string; employmentId: string; expectUpdatedAt: string; requestId: string; defer: boolean };
  help?: React.ReactNode;
}) {
  const tx = useTranslations("people.ui");
  const b = badge ? BADGE[badge] : undefined;
  const { busy, error, run } = useRun();
  return (
    <div className="rounded-(--radius) border border-(--line) px-3 py-2">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-sm font-medium text-(--ink)">
            {text} {b && <span className={`ml-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${b.cls}`}>{tx.raw(b.text)}</span>}
          </div>
          <div className="text-xs text-(--ink-soft)">{how}</div>
          {extra}
          {help}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <span className={`text-sm font-semibold tabular-nums ${minus ? "text-red-800" : "text-(--ink)"}`}>{minus ? `(${fmtBaht(amount)})` : fmtBaht(amount)}</span>
          {remove && (
            <button type="button" aria-label={tx("k145", { p0: String(text) })} disabled={busy} onClick={() => run(() => removeAdjustmentAction(remove))} className="inline-flex h-8 w-8 items-center justify-center rounded-(--radius) border border-(--line) hover:bg-red-50">
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <X className="h-3.5 w-3.5" aria-hidden="true" />}
            </button>
          )}
        </div>
      </div>
      {defer && (
        <div className="mt-1.5">
          <DeferButton ctx={defer} text={tx.raw("k137")} />
        </div>
      )}
      {error && <div className="mt-1 text-xs text-red-700">{errorText(error)}</div>}
    </div>
  );
}

function DeferButton({ ctx, text }: { ctx: { runId: string; employmentId: string; expectUpdatedAt: string; requestId: string; defer: boolean }; text: string }) {
  const tx = useTranslations("people.ui");
  const { busy, error, run } = useRun();
  return (
    <>
      <button type="button" disabled={busy} onClick={() => run(() => deferAdvanceAction(ctx))} className="text-xs font-semibold text-(--app-strong) underline disabled:opacity-50">
        {busy ? tx.raw("k146") : text}
      </button>
      {error && <span className="ml-2 text-xs text-red-700">{errorText(error)}</span>}
    </>
  );
}

function OverrideRow({
  which,
  title,
  line,
  computed,
  current,
  ctx,
  editable,
  help,
  fallbackHow,
}: {
  which: "sso" | "tax" | "commission" | "diligence";
  title: string;
  line?: PayLine;
  computed: number;
  current?: { amount: number; reason: string };
  ctx: { runId: string; employmentId: string; expectUpdatedAt: string };
  editable: boolean;
  help?: React.ReactNode;
  /** คำอธิบายเมื่อไม่มีบรรทัด (เช่น ปรับค่าคอมเป็น 0) */
  fallbackHow?: string;
}) {
  const tx = useTranslations("people.ui");
  const ceo = useCeoTitle();
  const earning = which === "commission" || which === "diligence";
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(String(current?.amount ?? computed));
  const [reason, setReason] = useState(current?.reason ?? "");
  const { busy, error, run } = useRun();
  return (
    <div className="rounded-(--radius) border border-(--line) px-3 py-2">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-sm font-medium text-(--ink)">
            {title}{" "}
            <span className={`ml-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${current ? BADGE.adjustment!.cls : BADGE.auto!.cls}`}>{current ? tx.raw("k147") : tx.raw("k112")}</span>
          </div>
          <div className="text-xs text-(--ink-soft)">{line?.how ?? fallbackHow}</div>
        </div>
        {earning ? (
          <span className="shrink-0 text-sm font-semibold tabular-nums text-emerald-800">{fmtBaht(line?.amount ?? 0)}</span>
        ) : (
          <span className="shrink-0 text-sm font-semibold tabular-nums text-red-800">({fmtBaht(line?.amount ?? 0)})</span>
        )}
      </div>
      {help}
      {editable && !open && (
        <div className="mt-1.5 flex gap-3">
          <button type="button" className="text-xs font-semibold text-(--app-strong) underline" onClick={() => setOpen(true)}>{tx.raw("k148")}</button>
          {current && (
            <button type="button" className="text-xs font-semibold text-(--app-strong) underline" disabled={busy} onClick={() => run(() => overrideAction({ ...ctx, which, amount: null, reason: "" }))}>{tx.raw("k149")}{fmtBaht(computed)})
            </button>
          )}
        </div>
      )}
      {open && (
        <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-[8rem_1fr_auto]">
          <input aria-label={tx("k150", { p0: String(title) })} inputMode="decimal" className={field} value={amount} onChange={(e) => setAmount(e.target.value)} />
          <input aria-label={tx.raw("k151")} className={field} placeholder={tx.raw("k152")} value={reason} onChange={(e) => setReason(e.target.value)} />
          <p className={`${hint} sm:col-span-3 sm:order-last`}>
            {which === "diligence"
              ? tx("k153", { p0: String(ceo) })
              : earning
              ? tx("k154", { p0: String(ceo) })
              : tx("k155", { p0: String(ceo) })}
          </p>
          <div className="flex gap-1.5">
            <button type="button" className={outline} onClick={() => setOpen(false)} disabled={busy}>{tx.raw("k20")}</button>
            <button type="button" className={navy} disabled={busy || !reason.trim()} onClick={() => run(() => overrideAction({ ...ctx, which, amount: Number(amount.replace(/,/g, "")), reason }), () => setOpen(false))}>{tx.raw("k156")}</button>
          </div>
        </div>
      )}
      {error && <div className="mt-1 text-xs text-red-700">{errorText(error)}</div>}
    </div>
  );
}

const OTHER = "__other__";

function AddForm({ kind, items, ctx, employerOn = false }: { kind: "earning" | "deduction"; items: EditorData["items"]; ctx: { runId: string; employmentId: string; expectUpdatedAt: string }; employerOn?: boolean }) {
  const tx = useTranslations("people.ui");
  const ceo = useCeoTitle();
  const [open, setOpen] = useState(false);
  const choices = items.filter((i) => i.kind === kind);
  const [itemId, setItemId] = useState(choices.length ? "" : OTHER);
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [repeat, setRepeat] = useState<"once" | "monthly" | "months">("once");
  const [months, setMonths] = useState("3");
  const [taxable, setTaxable] = useState(true);
  const [ssoBase, setSsoBase] = useState(false);
  const [saveName, setSaveName] = useState(false);
  const [savingsTick, setSavingsTick] = useState(false);
  const [employer, setEmployer] = useState("");
  const { busy, error, run } = useRun();
  const other = itemId === OTHER;
  // เงินสะสม (เช่น กองทุนสงเคราะห์ลูกจ้าง): มีช่องบริษัทสมทบ · ยอดเข้าสมุดเงินสะสมรายคนเมื่อรอบจ่ายแล้ว
  const isSavings = kind === "deduction" && (other ? savingsTick : !!choices.find((c) => c.id === itemId)?.savings);
  const reset = () => {
    setOpen(false);
    setAmount("");
    setReason("");
    setName("");
    setRepeat("once");
    setEmployer("");
    setSavingsTick(false);
  };
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={`self-start text-sm font-semibold underline ${kind === "earning" ? "text-emerald-800" : "text-red-800"}`}>{tx.raw("k157")}{kind === "earning" ? tx.raw("k158") : tx.raw("k159")}
      </button>
    );
  }
  return (
    <div className="flex flex-col gap-3 rounded-(--radius) border border-dashed border-(--line) bg-(--bg-soft) p-3">
      <label className={label}>
        <span className={labelText}>{tx.raw("k160")}</span>
        <select className={field} value={itemId} onChange={(e) => setItemId(e.target.value)}>
          <option value="">{tx.raw("k161")}</option>
          {choices.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
          <option value={OTHER}>{tx.raw("k162")}</option>
        </select>
      </label>
      {other && (
        <div className="flex flex-col gap-2 rounded-(--radius) border border-(--line) bg-(--bg) p-2.5">
          <label className={label}>
            <span className={labelText}>{tx.raw("k163")}</span>
            <input className={field} value={name} onChange={(e) => setName(e.target.value)} placeholder={kind === "earning" ? tx.raw("k164") : tx.raw("k165")} />
          </label>
          {kind === "earning" && (
            <div className="flex flex-wrap gap-4 text-sm">
              <label className="flex items-center gap-2"><input type="checkbox" checked={taxable} onChange={(e) => setTaxable(e.target.checked)} className="h-4 w-4" />{tx.raw("k166")}</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={ssoBase} onChange={(e) => setSsoBase(e.target.checked)} className="h-4 w-4" />{tx.raw("k167")}</label>
              <div className="basis-full"><Explain q={tx.raw("k168")}><FlagsExplain /></Explain></div>
            </div>
          )}
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={saveName} onChange={(e) => setSaveName(e.target.checked)} className="h-4 w-4" />{tx.raw("k169")}</label>
          {kind === "deduction" && (
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" checked={savingsTick} onChange={(e) => setSavingsTick(e.target.checked)} className="mt-0.5 h-4 w-4" />
              <span>{tx.raw("k170")}<span className="text-(--ink-soft)">{tx.raw("k171")}</span></span>
            </label>
          )}
        </div>
      )}
      <div className="grid grid-cols-2 gap-2">
        <label className={label}>
          <span className={labelText}>{tx.raw("k172")}</span>
          <input inputMode="decimal" className={field} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" />
        </label>
        <label className={label}>
          <span className={labelText}>{tx.raw("k173")}</span>
          <select className={field} value={repeat} onChange={(e) => setRepeat(e.target.value as typeof repeat)}>
            <option value="once">{tx.raw("k174")}</option>
            <option value="monthly">{tx.raw("k175")}</option>
            <option value="months">{tx.raw("k176")}</option>
          </select>
        </label>
      </div>
      {isSavings && employerOn && (
        <label className={label}>
          <span className={labelText}>{tx.raw("k177")}<span className="font-normal text-(--ink-soft)">{tx.raw("k178")}{repeat !== "once" ? tx.raw("k179") : ""}</span></span>
          <input inputMode="decimal" className={field} value={employer} onChange={(e) => setEmployer(e.target.value)} placeholder="0.00" />
        </label>
      )}
      {repeat === "months" && (
        <label className={label}>
          <span className={labelText}>{tx.raw("k180")}</span>
          <input inputMode="numeric" className={field} value={months} onChange={(e) => setMonths(e.target.value)} />
        </label>
      )}
      <label className={label}>
        <span className={labelText}>{tx.raw("k181")}<span className="font-normal text-(--ink-soft)">{tx.raw("k182")}{ceo}{tx.raw("k183")}</span></span>
        <input className={field} value={reason} onChange={(e) => setReason(e.target.value)} />
      </label>
      {error && <Notice tone="danger">{errorText(error)}</Notice>}
      <div className="flex gap-2">
        <button type="button" className={outline} onClick={reset} disabled={busy}>{tx.raw("k20")}</button>
        <button
          type="button"
          className={navy}
          disabled={busy || !itemId || !amount || !reason.trim() || (other && !name.trim())}
          onClick={() =>
            run(
              () =>
                addAdjustmentAction({
                  ...ctx,
                  kind,
                  itemId: other ? null : itemId,
                  label: other ? name : "",
                  amount: Number(amount.replace(/,/g, "")),
                  taxable,
                  ssoBase,
                  reason,
                  repeat,
                  months: Number(months),
                  saveName,
                  savings: other ? savingsTick : undefined,
                  employer: isSavings && employerOn ? Number(employer.replace(/,/g, "") || 0) : 0,
                }),
              reset,
            )
          }
        >
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}{tx.raw("k184")}</button>
      </div>
    </div>
  );
}

function ExcludeButton({ ctx }: { ctx: { runId: string; employmentId: string } }) {
  const tx = useTranslations("people.ui");
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const { busy, error, run } = useRun();
  if (!open) return <button type="button" className={dangerOutline} onClick={() => setOpen(true)}>{tx.raw("k185")}</button>;
  return (
    <div className="flex w-full flex-col gap-2 rounded-(--radius) border border-red-200 bg-red-50 p-3">
      <span className="text-sm text-red-900">{tx.raw("k186")}</span>
      <input className={field} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={tx.raw("k187")} />
      <div className="flex gap-2">
        <button type="button" className={outline} onClick={() => setOpen(false)} disabled={busy}>{tx.raw("k20")}</button>
        <button type="button" className={dangerOutline} disabled={busy || !reason.trim()} onClick={() => run(() => excludeAction({ ...ctx, exclude: true, reason }))}>{tx.raw("k188")}</button>
      </div>
      {error && <span className="text-xs text-red-700">{errorText(error)}</span>}
    </div>
  );
}
