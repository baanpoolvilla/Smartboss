"use client";

import { FormDateField, thaiDateText } from "@/modules/maintenance/components/form-date-field";
import { TimePickerField } from "@/modules/report_task/components/shared/time-picker-field";
import { SubmitButton } from "./submit-button";

import { useActionState, useRef, useState } from "react";
import { Info, Loader2, Receipt, MinusCircle, Sparkles } from "lucide-react";
import { PAYMENT_METHODS, paymentMethodLabel, receiptDateWarning, receiptHasData, type ReceiptData } from "@/modules/maintenance/lib/receipt-read";
import type { ExpenseFormState } from "@/app/(shell)/maintenance/expenses/actions";
import { Card } from "@smartboss/ui/components/card";
import { pettyTax } from "@/modules/requests/lib/types";
import { PasteDropFiles } from "@/components/annotate/paste-drop-files";
import { useTranslations } from "next-intl";
import { labelIn } from "@/modules/maintenance/lib/label-en";
import { errorText } from "@/lib/error-text";

const inputClass =
  "h-11 w-full rounded-(--radius) border border-(--line) bg-(--bg) px-3 text-sm text-(--ink) focus-visible:border-(--brand-green) focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-(--brand-green)/30";

export interface WoOption {
  id: string;
  title: string;
  propertyCount: number;
  /** ใบหลายบ้าน: ให้กรอกยอดจริงทีละบ้าน */
  houses?: { id: string; name: string }[];
  /** บ้านของใบนี้ "ชื่อ · หมวด · ที่อยู่" — โชว์ใต้ช่องใบงาน (ผู้ใช้ 30/11/2569) */
  houseLines?: string[];
}

/** ฟอร์มค่าใช้จ่าย — port ตรงจาก expense_form_screen.dart */
type ExpenseAction = (prev: ExpenseFormState, formData: FormData) => Promise<ExpenseFormState>;
const EMPTY: ExpenseFormState = {};

export function ExpenseForm({
  saveAction,
  noExpenseAction,
  workOrders,
  pmSchedules,
  lockedWorkOrderId,
  lockedPmScheduleId,
  returnTo,
  edit,
  prefill,
  expectedExpenses,
  tax = { vatPercent: 7, whtRates: [1, 2, 3, 5] },
  simple = false,
}: {
  /** ฟอร์มแบบย่อ (ตั้งค่าบริษัท · ผู้ใช้ 30/11/2569): ไม่มีใบเสร็จ/รายละเอียดใบเสร็จ, "ค่าอะไร" รวมอย่างเดียว ไม่คิดภาษี */
  simple?: boolean;
  /** VAT % + อัตราหัก ณ ที่จ่าย จากตั้งค่าเบิกจ่าย & OT (ที่เดียวกับเงินสดย่อย) */
  tax?: { vatPercent: number; whtRates: number[] };
  saveAction: ExpenseAction;
  noExpenseAction: ExpenseAction;
  workOrders: WoOption[];
  pmSchedules: { id: string; title: string }[];
  lockedWorkOrderId?: string;
  lockedPmScheduleId?: string;
  /** บันทึกเสร็จแล้วกลับไปหน้านี้ (หน้าใบงานที่กดเข้ามา) — ไม่ส่ง = หน้ารวมค่าใช้จ่าย */
  returnTo?: string;
  /** แก้รายการที่บันทึกแล้ว */
  edit?: {
    id: string;
    amount: string;
    description: string;
    paidBy: string;
    receiptUrl: string | null;
    receiptNo: string;
    payee: string;
    payer: string;
    paidAt: string;
    paymentMethod: string;
    noReceipt: boolean;
    /** ค่าของ / ค่าแรง-ค่าบริการ + ภาษี — ไม่มี = รายการเดิม */
    costKind?: "goods" | "service" | null;
    payeeKind?: "person" | "company" | null;
    vatIncluded?: boolean;
    whtPercent?: number | null;
  };
  /** จำนวนรายการของใบนี้ตอนเปิดฟอร์ม — กันบันทึกชนกับคนอื่น */
  expectedExpenses?: number;
  /** ที่ช่างกรอกตอนปิดงาน รอตรวจ */
  prefill?: {
    amount: string;
    description: string;
    paidBy: string;
    receiptUrl: string | null;
    receiptNo: string;
    payee: string;
    payer: string;
    paidAt: string;
    paymentMethod: string;
    noReceipt: boolean;
  };
}) {
  const tx = useTranslations("maint");
  const en = tx.raw("lang") === "en";
  const locked = Boolean(lockedWorkOrderId || lockedPmScheduleId);
  const [costType, setCostType] = useState(
    lockedPmScheduleId ? "pm" : "work_order"
  );
  const [woId, setWoId] = useState(lockedWorkOrderId ?? "");
  const [receiptName, setReceiptName] = useState<string | null>(null);
  const init = edit ?? prefill;
  const [amount, setAmount] = useState(init?.amount ?? "");
  const [houseAmounts, setHouseAmounts] = useState<Record<string, string>>({});
  const [description, setDescription] = useState(init?.description ?? "");
  const [receiptNo, setReceiptNo] = useState(init?.receiptNo ?? "");
  const [payee, setPayee] = useState(init?.payee ?? "");
  const [payer, setPayer] = useState(init?.payer ?? "");
  const [paidAt, setPaidAt] = useState(init?.paidAt ?? "");
  const [paymentMethod, setPaymentMethod] = useState(init?.paymentMethod ?? "");
  const [noReceipt, setNoReceipt] = useState(init?.noReceipt ?? false);
  // ค่าอะไร (ผู้ใช้ 8/11/2569): ค่าของ = จบ · ค่าแรง/ค่าบริการ = ถามจ่ายให้ใคร + ภาษีถ้าถึง 1,000
  const [costKind, setCostKind] = useState<"" | "goods" | "service">(edit?.costKind ?? "");
  const [payeeKind, setPayeeKind] = useState<"" | "person" | "company">(edit?.payeeKind ?? "");
  const [vatIncluded, setVatIncluded] = useState(edit?.vatIncluded ?? false);
  // null = ยังไม่ได้แตะ → ตั้งแต่ 1,000 เลือก 3% ไว้ให้ (หรืออัตราแรกที่ตั้งไว้) · "other" = พิมพ์เอง
  const [whtChoice, setWhtChoice] = useState<string | null>(edit?.costKind === "service" ? String(edit.whtPercent ?? 0) : null);
  const [whtCustom, setWhtCustom] = useState("");
  const [warnings, setWarnings] = useState<string[]>([]);
  const [aiRead, setAiRead] = useState<ReceiptData | null>(null);
  const dateWarning = labelIn(en, receiptDateWarning(paidAt || null) ?? "");
  // ช่องรายละเอียดพับไว้ (ผู้ใช้ 3/11/2569 "ไม่ต้องเยอะ") บรรทัดสรุปบอกว่าเติมอะไรแล้ว
  const detailSummary = [payee, paidAt ? `${thaiDateText(paidAt.slice(0, 10), "numeric", en)} ${paidAt.slice(11, 16)}` : "", receiptNo ? tx("m902", { p0: String(receiptNo) }) : "", labelIn(en, paymentMethodLabel(paymentMethod) ?? "")].filter(Boolean).join(" · ");
  // อ่านใบเสร็จ: เติมลงช่องให้ คนตรวจแล้วกดบันทึกเอง (lib/receipt-read.ts) · เลือกรูปใหม่ระหว่างรอ = ทิ้งผลของรูปเก่า
  const [reading, setReading] = useState(false);
  const [readNote, setReadNote] = useState<{ ok: boolean; text: string } | null>(null);
  const readSeq = useRef(0);
  async function readReceipt(file: File) {
    const seq = ++readSeq.current;
    setReading(true);
    setReadNote(null);
    setWarnings([]);
    setAiRead(null);
    try {
      const body = new FormData();
      body.append("receipt", file);
      if (lockedWorkOrderId) body.append("workOrderId", lockedWorkOrderId);
      const res = await fetch("/api/maintenance/receipt-read", { method: "POST", body });
      const json = (await res.json().catch(() => null)) as { data?: ReceiptData; warnings?: string[]; error?: string } | null;
      if (seq !== readSeq.current) return;
      // เตือนวันที่คิดสดจากช่อง (แก้แล้วหายเอง) ไม่ใช้ของ route
      setWarnings((json?.warnings ?? []).filter((w) => !w.includes("วันที่บนใบเสร็จ")));
      const d = json?.data;
      if (!d || !receiptHasData(d)) {
        setReadNote({ ok: false, text: errorText(json?.error) ?? tx.raw("m961") });
        return;
      }
      setAiRead(d);
      if (d.amount !== null) setAmount(String(d.amount));
      if (d.paidAt) setPaidAt(d.paidAt);
      if (d.receiptNo) setReceiptNo(d.receiptNo);
      if (d.payee) setPayee(d.payee);
      if (d.payer) setPayer(d.payer);
      if (d.paymentMethod) setPaymentMethod(d.paymentMethod);
      if (d.summary) setDescription((cur) => cur || d.summary!);
      setReadNote({ ok: true, text: tx.raw("m962") });
    } catch {
      if (seq === readSeq.current) setReadNote({ ok: false, text: tx.raw("m963") });
    } finally {
      if (seq === readSeq.current) setReading(false);
    }
  }
  // สองปุ่มเป็นคนละ action — ไม่ฝากค่าไว้กับตัวปุ่ม (formAction + name/value ค่าไม่ถูกส่งมา)
  const [saveState, save] = useActionState(saveAction, EMPTY);
  const [noExpState, saveNoExpense] = useActionState(noExpenseAction, EMPTY);
  const [lastPressed, setLastPressed] = useState<"save" | "none">("save");
  const error = lastPressed === "none" ? noExpState.error : saveState.error;

  const propertyCount =
    workOrders.find((w) => w.id === woId)?.propertyCount ?? 0;
  const houseLines = costType === "work_order" ? workOrders.find((w) => w.id === woId)?.houseLines : undefined;
  const splitHouses = !edit ? workOrders.find((w) => w.id === woId)?.houses : undefined;
  const asNumber = (v: string) => Number(v.replace(/[\s,฿]/g, "")) || 0;
  const splitSum = (splitHouses ?? []).reduce((n, h) => n + asNumber(houseAmounts[h.id] ?? ""), 0);
  const amt = asNumber(amount);
  const service = !simple && costKind === "service";
  const bigService = service && amt >= 1000;
  const defaultWht = tax.whtRates.includes(3) ? 3 : (tax.whtRates[0] ?? 0);
  const whtShown = whtChoice ?? (bigService ? String(defaultWht) : "0");
  const whtPercent = !bigService ? 0 : whtShown === "other" ? Math.min(15, Math.max(0, asNumber(whtCustom))) : Number(whtShown);
  const taxCalc = bigService && amt > 0 ? pettyTax(amt, vatIncluded, whtPercent, tax.vatPercent) : null;
  const payeeInput = (
    <input name="payee" value={payee} onChange={(e) => setPayee(e.target.value)} maxLength={200} className={inputClass} required={bigService} placeholder={service ? tx.raw("m964") : undefined} />
  );
  const chip = (on: boolean) =>
    `inline-flex min-h-10 cursor-pointer items-center justify-center rounded-full border px-4 text-sm ${on ? "border-(--brand-navy,#1b2537) bg-(--brand-navy,#1b2537) font-semibold text-white" : "border-(--line) text-(--ink)"}`;

  // แบบย่อไม่มีช่องแนบใบเสร็จ — ไม่รับวาง/ลากรูปเข้ามาด้วย
  const DropWrap = simple ? NoDrop : PasteDropFiles;
  return (
    <Card className="p-5">
      <DropWrap label={tx.raw("m583")}>
      {/* action คืน { error } แบบไม่โยน (ตอบ 200 ทั้งที่ไม่สำเร็จ) — ปิด toast กลาง แสดงผลเองข้างล่าง
          สำเร็จแล้วพาไปหน้ารายการค่าใช้จ่าย ซึ่งเห็นรายการที่เพิ่งบันทึก */}
      <form className="flex flex-col gap-4" data-save-toast="off">
        {propertyCount > 1 && !splitHouses && (
          <div
            className="flex items-start gap-2 rounded-[8px] p-3 text-[13px]"
            style={{ backgroundColor: "#EFF6FF", border: "1px solid #BFDBFE", color: "#1E40AF" }}
          >
            <Info className="mt-0.5 h-4 w-4 shrink-0" />{tx.raw("m965")}{propertyCount}{tx.raw("m966")}{propertyCount}{" "}{tx.raw("m967")}</div>
        )}

        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-(--ink)">{tx.raw("m968")}</span>
          <select
            name="costType"
            value={costType}
            disabled={locked}
            onChange={(e) => {
              setCostType(e.target.value);
              setWoId("");
            }}
            className={`${inputClass} ${locked ? "bg-(--bg-soft)" : ""}`}
          >
            <option value="work_order">{tx.raw("m485")}</option>
            <option value="pm">{tx.raw("m969")}</option>
          </select>
          {locked && <input type="hidden" name="costType" value={costType} />}
        </label>

        {/* เปิดจากหน้าใบงานที่อุปกรณ์มี PM = ประเภทเป็น PM แต่ต้องส่งใบงานไปด้วย ให้ค่าใช้จ่ายผูกกับใบงานนั้น
            (ช่องเลือกใบงานข้างล่างไม่ได้แสดงตอนเป็น PM — เดิมเลยไม่ได้ส่ง ใบงานค้าง "ยังไม่บันทึกค่าใช้จ่าย") */}
        {returnTo && <input type="hidden" name="returnTo" value={returnTo} />}
        {edit && <input type="hidden" name="expenseId" value={edit.id} />}
        {expectedExpenses !== undefined && <input type="hidden" name="expectedExpenses" value={expectedExpenses} />}

        {costType === "pm" && lockedWorkOrderId && (
          <input type="hidden" name="workOrderId" value={lockedWorkOrderId} />
        )}

        {costType === "work_order" ? (
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-(--ink)">{tx.raw("m970")}</span>
            <select
              name="workOrderId"
              required
              value={woId}
              disabled={Boolean(lockedWorkOrderId)}
              onChange={(e) => setWoId(e.target.value)}
              className={`${inputClass} ${lockedWorkOrderId ? "bg-(--bg-soft)" : ""}`}
            >
              <option value="">{tx.raw("m971")}</option>
              {workOrders.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.title}
                </option>
              ))}
            </select>
            {lockedWorkOrderId && (
              <input type="hidden" name="workOrderId" value={lockedWorkOrderId} />
            )}
          </label>
        ) : (
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-(--ink)">{tx.raw("m972")}</span>
            <select
              name="pmScheduleId"
              required
              defaultValue={lockedPmScheduleId ?? ""}
              disabled={Boolean(lockedPmScheduleId)}
              className={`${inputClass} ${lockedPmScheduleId ? "bg-(--bg-soft)" : ""}`}
            >
              <option value="">{tx.raw("m973")}</option>
              {pmSchedules.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
            {lockedPmScheduleId && (
              <input
                type="hidden"
                name="pmScheduleId"
                value={lockedPmScheduleId}
              />
            )}
          </label>
        )}

        {houseLines && houseLines.length > 0 && (
          <div className="-mt-2 flex items-start gap-1.5 rounded-(--radius) bg-(--bg-soft) px-3 py-2 text-sm text-(--ink)" data-testid="wo-house">
            <span aria-hidden>🏠</span>
            <span className="min-w-0">
              <span className="text-(--ink-soft)">{tx.raw("m974")}</span>
              {houseLines.map((h, i) => (
                <span key={i} className="font-semibold">{i > 0 ? ", " : ""}{h}</span>
              ))}
            </span>
          </div>
        )}

        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-(--ink)">{tx.raw("m975")}</span>
          <select name="paidBy" defaultValue={edit?.paidBy ?? "company"} className={inputClass}>
            <option value="company">{tx.raw("m718")}</option>
            <option value="owner">{tx.raw("m976")}</option>
          </select>
        </label>

        {/* ใบเสร็จอยู่ก่อนช่องกรอก — แนบแล้วระบบเติมช่องด้านล่างให้ · แบบย่อไม่มีส่วนนี้ */}
        {!simple && (
        <div className="flex flex-col gap-2 rounded-(--radius) border border-(--line) p-3">
          <div className="flex flex-wrap items-center gap-3">
            {!noReceipt && (
              <label className="inline-flex w-fit cursor-pointer items-center gap-2 rounded-(--radius) border border-[#0D9488] px-3 py-2 text-sm text-[#0F766E]">
                <Receipt className="h-4 w-4" />
                {receiptName || init?.receiptUrl ? tx.raw("m263") : tx.raw("m271")}
                <input
                  type="file"
                  name="receipt"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    setReceiptName(f?.name ?? null);
                    if (f) void readReceipt(f);
                  }}
                />
              </label>
            )}
            <label className="inline-flex items-center gap-2 text-sm text-(--ink)">
              <input
                type="checkbox"
                name="noReceipt"
                value="1"
                checked={noReceipt}
                onChange={(e) => {
                  setNoReceipt(e.target.checked);
                  if (e.target.checked) {
                    readSeq.current++;
                    setReading(false);
                    setReadNote(null);
                    setWarnings([]);
                    setAiRead(null);
                    setPaymentMethod((m) => m || "cash");
                  }
                }}
                className="h-4 w-4"
              />{tx.raw("m977")}</label>
          </div>
          {!noReceipt && receiptName && <p className="truncate text-xs text-(--ink-soft)">{receiptName}</p>}
          {!noReceipt && !receiptName && init?.receiptUrl && (
            <a href={init.receiptUrl} target="_blank" rel="noreferrer" className="w-fit text-xs text-[#0F766E] underline">
              {edit ? tx.raw("m978") : tx.raw("m979")}
            </a>
          )}
          {prefill && !edit && <p className="text-xs text-(--ink-soft)">{tx.raw("m980")}</p>}
          {aiRead && <input type="hidden" name="receiptAi" value={JSON.stringify(aiRead)} />}
          {[...warnings, ...(dateWarning ? [dateWarning] : [])].map((w) => (
            <p key={w} className="rounded-(--radius) bg-amber-50 px-2 py-1 text-xs text-amber-800">
              ⚠ {w}
            </p>
          ))}
          {reading && (
            <p className="inline-flex items-center gap-1.5 text-xs text-(--ink-soft)">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />{tx.raw("m273")}</p>
          )}
          {readNote && (
            <p role="status" className={`inline-flex items-center gap-1.5 text-xs ${readNote.ok ? "text-[#0F766E]" : "text-(--ink-soft)"}`}>
              {readNote.ok && <Sparkles className="h-3.5 w-3.5" />}
              {readNote.text}
            </p>
          )}
        </div>
        )}

        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-(--ink)">{tx.raw("m981")}</span>
          <input name="amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className={inputClass} />
        </label>

        {simple ? (
          <div className="flex flex-col gap-1.5" data-testid="cost-kind-simple">
            <span className="text-sm font-medium text-(--ink)">{tx.raw("m982")}</span>
            <div className="flex flex-col rounded-(--radius) border-2 border-[#0F766E] bg-[#F0FDFA] px-3 py-2.5">
              <span className="text-sm font-semibold text-(--ink)">{tx.raw("m983")}</span>
              <span className="text-xs text-(--ink-soft)">{tx.raw("m984")}</span>
            </div>
          </div>
        ) : (
        <fieldset className="flex flex-col gap-2" data-testid="cost-kind">
          <legend className="mb-1.5 text-sm font-medium text-(--ink)">{tx.raw("m985")}</legend>
          <div className="grid grid-cols-2 gap-2">
            {([
              ["goods", tx.raw("m986"), tx.raw("m987")],
              ["service", tx.raw("m988"), tx.raw("m989")],
            ] as const).map(([k, title, sub]) => (
              <label key={k} className={`flex cursor-pointer flex-col rounded-(--radius) border px-3 py-2.5 ${costKind === k ? "border-2 border-[#0F766E] bg-[#F0FDFA]" : "border-(--line)"}`}>
                <input type="radio" name="costKind" value={k} required className="sr-only" checked={costKind === k} onChange={() => setCostKind(k)} />
                <span className="text-sm font-semibold text-(--ink)">{costKind === k ? "✓ " : ""}{title}</span>
                <span className="text-xs text-(--ink-soft)">{sub}</span>
              </label>
            ))}
          </div>
          {service && (
            <div className="flex flex-col gap-3 rounded-(--radius) border border-(--line) p-3">
              <label className="flex flex-col gap-1.5">
                <span className="text-sm font-medium text-(--ink)">{tx.raw("m990")}{bigService && "*"}</span>
                {payeeInput}
              </label>
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={tx.raw("m991")}>
                {([["person", tx.raw("m992")], ["company", tx.raw("m993")]] as const).map(([k, label]) => (
                  <label key={k} className={chip(payeeKind === k)}>
                    <input type="radio" className="sr-only" checked={payeeKind === k} onChange={() => setPayeeKind(k)} />
                    {label}
                  </label>
                ))}
              </div>
              {bigService && (
                <div className="flex flex-col gap-2 border-t border-(--line) pt-3">
                  <p className="text-xs text-(--ink-soft)">{tx.raw("m994")}</p>
                  <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={tx.raw("m995")}>
                    {[{ v: "0", t: tx.raw("m514") }, ...tax.whtRates.map((r) => ({ v: String(r), t: `${r}%` })), { v: "other", t: tx.raw("m996") }].map((o) => (
                      <label key={o.v} className={chip(whtShown === o.v)}>
                        <input type="radio" className="sr-only" checked={whtShown === o.v} onChange={() => setWhtChoice(o.v)} />
                        {o.t}
                      </label>
                    ))}
                  </div>
                  {whtShown === "other" && (
                    <label className="flex items-center gap-2 text-sm">{tx.raw("m997")}<input inputMode="decimal" value={whtCustom} onChange={(e) => setWhtCustom(e.target.value)} className={`${inputClass} w-24! text-right`} aria-label={tx.raw("m998")} placeholder={tx.raw("m999")} /> %
                    </label>
                  )}
                  <label className="flex items-center gap-2 text-sm text-(--ink)">
                    <input type="checkbox" className="h-4 w-4" checked={vatIncluded} onChange={(e) => setVatIncluded(e.target.checked)} />{tx.raw("m1000")}{tax.vatPercent}{tx.raw("m1001")}</label>
                  {taxCalc && (vatIncluded || whtPercent > 0) && (
                    <dl className="grid grid-cols-[1fr_auto] gap-x-3 rounded-(--radius) bg-(--bg-soft) px-3 py-2 text-sm tabular-nums">
                      {vatIncluded && (<><dt className="text-(--ink-soft)">{tx.raw("m1002")}</dt><dd className="text-right">฿{taxCalc.base.toLocaleString()}</dd><dt className="text-(--ink-soft)">VAT</dt><dd className="text-right">฿{taxCalc.vat.toLocaleString()}</dd></>)}
                      {whtPercent > 0 && (<><dt className="text-(--ink-soft)">{tx.raw("m1003")}{whtPercent}{tx.raw("m1004")}</dt><dd className="text-right">−฿{taxCalc.wht.toLocaleString()}</dd></>)}
                      <dt className="font-semibold text-(--ink)">{tx.raw("m1005")}</dt><dd className="text-right font-bold text-(--ink)">฿{taxCalc.paid.toLocaleString()}</dd>
                    </dl>
                  )}
                </div>
              )}
              <input type="hidden" name="payeeKind" value={payeeKind} />
              <input type="hidden" name="vatIncluded" value={bigService && vatIncluded ? "1" : ""} />
              <input type="hidden" name="whtPercent" value={bigService ? String(whtPercent) : "0"} />
            </div>
          )}
        </fieldset>
        )}

        {splitHouses && splitHouses.length > 1 && (
          <div className="flex flex-col gap-2 rounded-(--radius) border border-(--line) p-3" data-testid="house-amounts">
            <span className="text-sm font-medium text-(--ink)">{tx.raw("m1006")}</span>
            {splitHouses.map((h) => (
              <label key={h.id} className="flex items-center justify-between gap-3 text-sm text-(--ink)">
                <span className="min-w-0 break-words">{h.name}</span>
                <input type="hidden" name="houseId" value={h.id} />
                <input
                  name="houseAmount"
                  inputMode="decimal"
                  aria-label={tx("m1007", { p0: String(h.name) })}
                  placeholder="0"
                  value={houseAmounts[h.id] ?? ""}
                  onChange={(e) => setHouseAmounts((cur) => ({ ...cur, [h.id]: e.target.value }))}
                  className={`${inputClass} w-32! shrink-0 text-right`}
                />
              </label>
            ))}
            <p className={`text-xs ${Math.abs(splitSum - asNumber(amount)) > 0.005 ? "text-amber-700" : "text-(--ink-soft)"}`} data-testid="house-sum">{tx.raw("m1008")}{splitSum.toLocaleString()}{tx.raw("m1009")}{asNumber(amount).toLocaleString()}{tx.raw("m1010")}</p>
          </div>
        )}

        {!simple && (
        <details className="rounded-(--radius) border border-(--line) p-3" data-testid="receipt-details">
          <summary className="cursor-pointer text-sm text-(--ink)">{tx.raw("m1011")}<span className="ml-2 text-xs text-(--ink-soft)">{detailSummary || tx.raw("m1012")}</span>
          </summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {/* ค่าแรง/ค่าบริการ: ช่อง "จ่ายให้ใคร" ย้ายไปอยู่ข้างบนให้เห็น (ไม่ซ้ำสองช่อง) */}
          {!service && (
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-(--ink)">{tx.raw("m1013")}</span>
              {payeeInput}
            </label>
          )}
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-(--ink)">{tx.raw("m1014")}</span>
            <input name="payer" value={payer} onChange={(e) => setPayer(e.target.value)} maxLength={200} className={inputClass} />
          </label>
          <div className="flex flex-col gap-1.5" data-testid="expense-paid-at">
            <span className="text-sm font-medium text-(--ink)">{tx.raw("m1015")}</span>
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <FormDateField clearable value={paidAt.slice(0, 10)} onChange={(d) => setPaidAt(d ? `${d}T${paidAt.slice(11, 16) || "12:00"}` : "")} startYear={2015} label={tx.raw("m1016")} />
              </div>
              {paidAt && <TimePickerField value={paidAt.slice(11, 16)} onChange={(t) => setPaidAt(`${paidAt.slice(0, 10)}T${t}`)} className="h-11 w-28 shrink-0" />}
            </div>
            <input type="hidden" name="paidAt" value={paidAt} />
          </div>
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-(--ink)">{tx.raw("m1017")}</span>
            <input name="receiptNo" value={receiptNo} onChange={(e) => setReceiptNo(e.target.value)} maxLength={100} className={inputClass} />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-(--ink)">{tx.raw("m1018")}</span>
            <select name="paymentMethod" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)} className={inputClass}>
              <option value="">{tx.raw("m573")}</option>
              {PAYMENT_METHODS.map((m) => (
                <option key={m.value} value={m.value}>{labelIn(en, m.label)}</option>
              ))}
            </select>
          </label>
          </div>
        </details>
        )}

        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-(--ink)">{tx.raw("m5")}</span>
          <textarea
            name="description"
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="w-full rounded-(--radius) border border-(--line) bg-(--bg) px-3 py-2 text-sm text-(--ink)"
          />
        </label>

        {error && (
          <p role="alert" className="rounded-(--radius) border border-(--danger) px-3 py-2 text-sm text-(--danger)">{tx.raw("m1019")}{errorText(error)}
          </p>
        )}

        <div className="flex gap-3">
          {!edit && (
            <SubmitButton
              variant="outline"
              formAction={saveNoExpense}
              formNoValidate
              onClick={() => setLastPressed("none")}
              className="flex-1"
            >
              <MinusCircle className="h-4 w-4" />{tx.raw("m1020")}</SubmitButton>
          )}
          <SubmitButton
            formAction={save}
            onClick={() => setLastPressed("save")}
            className="flex-1"
          >
            {edit ? tx.raw("m1021") : tx.raw("m1022")}
          </SubmitButton>
        </div>
      </form>
      </DropWrap>
    </Card>
  );
}

/** ตัวแทน PasteDropFiles ตอนฟอร์มแบบย่อ — แสดงลูกเฉย ๆ */
function NoDrop({ children }: { label?: string; children: React.ReactNode }) {
  return <>{children}</>;
}
