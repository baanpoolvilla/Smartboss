"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

import {
  cancelRequestAction,
  confirmClearingAction,
  confirmReceivedAction,
  decideRequestAction,
  recordPaymentAction,
  submitClearingAction,
  voidPaymentAction,
  type UploadedFile,
} from "../actions";
import { SIMILAR_SLIP_PREFIX, baht, parseMoney, round2, thaiDate, type PaymentMethod, methodLabel } from "../lib/types";
import { NO_RECEIPT_REASONS } from "../lib/spend-rules";
import { accountLabel, slipFromMatches, type CompanyAccount } from "../lib/company-accounts";
import { FilePicker } from "./file-picker";
import { MoneyRow, Notice } from "./ui";

import { useCeoTitle } from "@/lib/ceo-title-client";
import { useTranslations } from "next-intl";
import { errorText } from "@/lib/error-text";
const field = "h-11 w-full rounded-(--radius) border border-(--line) bg-(--bg) px-3 text-sm text-(--ink) focus-visible:border-(--app) focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-(--app)/25";
const primary = "inline-flex h-11 items-center justify-center gap-2 rounded-(--radius) bg-(--app) px-4 text-sm font-semibold text-white hover:brightness-95 disabled:opacity-50";
const outline = "inline-flex h-11 items-center justify-center gap-2 rounded-(--radius) border border-(--line) bg-(--bg) px-4 text-sm font-medium text-(--ink) hover:bg-(--bg-soft) disabled:opacity-50";
const dangerOutline = "inline-flex h-11 items-center justify-center gap-2 rounded-(--radius) border border-red-200 bg-(--bg) px-4 text-sm font-semibold text-red-800 hover:bg-red-50 disabled:opacity-50";

function useRun() {
  const tx = useTranslations("req");
  const en = tx.raw("lang") === "en";
  const router = useRouter();
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  function run(fn: () => Promise<{ ok?: boolean; error?: string } | { ok: true }>, after?: () => void) {
    setError(null);
    start(async () => {
      const res = (await fn()) as { ok?: boolean; error?: string };
      if (!res.ok) {
        setError(res.error ?? tx.raw("k236"));
        return;
      }
      after?.();
      router.refresh();
    });
  }
  return { busy, error, run };
}

/* ───────── อนุมัติ ───────── */

export function DecidePanel({ id, version, level, isOt, forwardsToCeo = false, firstBy = null }: { id: string; version: string; level: "hr" | "ceo"; isOt: boolean; forwardsToCeo?: boolean; firstBy?: string | null }) {
  const tx = useTranslations("req");
  const en = tx.raw("lang") === "en";
  const ceo = useCeoTitle();
  const { busy, error, run } = useRun();
  const [note, setNote] = useState("");
  return (
    <section className="flex flex-col gap-3 rounded-(--radius-lg) border-2 border-(--app) bg-(--bg) p-4">
      <div>
        <h2 className="text-base font-bold text-(--ink)">{tx.raw("k237")}{level === "ceo" ? ` (${ceo})` : ""}{tx.raw("k238")}</h2>
        <p className="text-xs text-(--ink-soft)">{isOt ? tx.raw("k239") : tx.raw("k240")}</p>
        {forwardsToCeo && <p className="mt-1 text-xs font-medium text-amber-700">{tx.raw("k241")}{ceo}{tx.raw("k242")}</p>}
        {firstBy && <p className="mt-1 text-xs font-medium text-emerald-700">{firstBy}{tx.raw("k243")}{ceo}</p>}
      </div>
      <label className="flex flex-col gap-1.5 text-sm">
        <span className="font-semibold text-(--ink)">{tx.raw("k244")}<span className="font-normal text-(--ink-soft)">{tx.raw("k245")}</span></span>
        <textarea rows={2} className={`${field} h-auto py-2`} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      {error && <Notice tone="danger">{errorText(error)}</Notice>}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className={primary} disabled={busy} onClick={() => run(() => decideRequestAction({ id, outcome: "approve", note, version }))}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          {forwardsToCeo ? tx("k246", { p0: ceo }) : tx.raw("k247")}
        </button>
        <button type="button" className={dangerOutline} disabled={busy || !note.trim()} onClick={() => run(() => decideRequestAction({ id, outcome: "reject", note, version }))}>{tx.raw("k248")}</button>
      </div>
    </section>
  );
}

/* ───────── จ่ายเงิน ───────── */

export interface PettyHolder {
  userId: string;
  name: string;
  balance: number;
}

export function PayPanel({
  id,
  outstanding,
  methods,
  holders,
  myUserId,
  today,
  payrollPeriod,
  title: titleProp,
  noPhotoOk = false,
  companyAccounts = [],
  needCompanyAccount = false,
}: {
  id: string;
  outstanding: number;
  methods: PaymentMethod[];
  holders: PettyHolder[];
  myUserId: string;
  today: string;
  payrollPeriod: string;
  title?: string;
  /** จ่ายเงินสด/เงินสดย่อยไม่ต้องแนบรูป — ผู้รับกด "ได้รับเงินแล้ว" เอง (บริษัทเปิดในตั้งค่า + ผู้รับเป็นพนักงานที่มีบัญชี) */
  noPhotoOk?: boolean;
  /** บัญชีธนาคารบริษัท — โอนต้องเลือกบัญชี (ตั้งไว้ในตั้งค่า) */
  companyAccounts?: CompanyAccount[];
  /** ใบหัก ณ ที่จ่าย + บริษัทบังคับ — โอนจากบัญชีบริษัทอย่างเดียว */
  needCompanyAccount?: boolean;
}) {
  const tx = useTranslations("req");
  const en = tx.raw("lang") === "en";
  const title = titleProp ?? tx.raw("k249");
  const { busy, error, run } = useRun();
  const [amount, setAmount] = useState(String(outstanding));
  const allowed = needCompanyAccount ? methods.filter((m) => m === "transfer") : methods;
  const [method, setMethod] = useState<PaymentMethod>(allowed[0] ?? "transfer");
  const [accountId, setAccountId] = useState(companyAccounts.length === 1 ? companyAccounts[0]!.id : "");
  const account = companyAccounts.find((a) => a.id === accountId) ?? null;
  const useAccount = method === "transfer" && companyAccounts.length > 0;
  const [paidOn, setPaidOn] = useState(today);
  const [holder, setHolder] = useState(holders.find((h) => h.userId === myUserId)?.userId ?? holders[0]?.userId ?? "");
  const [note, setNote] = useState("");
  const [closeShort, setCloseShort] = useState(false);
  const [slips, setSlips] = useState<UploadedFile[]>([]);
  // สลิปคล้ายของใบก่อน — แสดงคำถามยืนยันแทน error ธรรมดา
  const [similar, setSimilar] = useState<string | null>(null);
  const amt = parseMoney(amount);
  const short = Number.isFinite(amt) && amt < outstanding - 0.005;
  const holderBal = holders.find((h) => h.userId === holder)?.balance ?? 0;
  const pettyShort = method === "petty_cash" && Number.isFinite(amt) && amt > holderBal + 0.005;
  // ยอดที่ระบบอ่านได้จากสลิป เทียบกับยอดที่จะบันทึก (เตือน ไม่บังคับ — สลิปเดียวอาจโอนรวมหลายใบ)
  const slipRead = slips.map((x) => x.ai?.amount).filter((x): x is number => typeof x === "number" && x > 0);
  const slipTotal = slipRead.length === slips.length && slipRead.length > 0 ? round2(slipRead.reduce((s, x) => s + x, 0)) : null;
  const slipMismatch = slipTotal !== null && Number.isFinite(amt) && Math.abs(slipTotal - amt) > 1;

  function pay(confirmSimilar: boolean) {
    setSimilar(null);
    run(async () => {
      const res = await recordPaymentAction({ id, amount: amt, method, paidOn, pettyHolderId: method === "petty_cash" ? holder : null, payrollPeriod: method === "payroll" ? payrollPeriod : null, note, slips, closeShort, confirmSimilar, companyAccountId: useAccount ? accountId || null : null });
      if (!res.ok && res.error.startsWith(SIMILAR_SLIP_PREFIX)) {
        setSimilar(res.error.split("|").slice(2).join("|"));
        return { error: "" };
      }
      return res;
    });
  }

  return (
    <section className="flex flex-col gap-3 rounded-(--radius-lg) border-2 border-(--app) bg-(--bg) p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-base font-bold text-(--ink)">{title}</h2>
        <span className="text-sm text-(--ink-soft)">{tx.raw("k250")}<strong className="text-(--ink)">{baht(outstanding)}</strong></span>
      </div>
      <fieldset className="flex flex-wrap gap-2">
        <legend className="sr-only">{tx.raw("k251")}</legend>
        {allowed.map((m) => (
          <label key={m} className={`inline-flex h-10 pointer-coarse:h-11 cursor-pointer items-center gap-2 rounded-(--radius) border px-3 text-sm has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-(--app)/40 ${method === m ? "border-(--brand-navy) bg-slate-100 font-semibold" : "border-(--line)"}`}>
            <input type="radio" name={`method-${id}`} className="sr-only" checked={method === m} onChange={() => setMethod(m)} />
            {methodLabel(m, en)}
          </label>
        ))}
      </fieldset>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="font-semibold text-(--ink)">{tx.raw("k252")}</span>
          <input inputMode="decimal" className={field} value={amount} onChange={(e) => setAmount(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="font-semibold text-(--ink)">{method === "payroll" ? tx.raw("k253") : tx.raw("k254")}</span>
          {method === "payroll" ? <input className={field} value={payrollPeriod} readOnly /> : <input type="date" className={field} value={paidOn} max={today} onChange={(e) => setPaidOn(e.target.value)} />}
        </label>
      </div>
      {needCompanyAccount && <Notice tone="warn">{tx.raw("k255")}</Notice>}
      {useAccount && (
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="font-semibold text-(--ink)">{tx.raw("k256")}<span className="font-normal text-red-700">*</span></span>
          <select className={field} value={accountId} onChange={(e) => setAccountId(e.target.value)} aria-label={tx.raw("k257")}>
            <option value="">{tx.raw("k258")}</option>
            {companyAccounts.map((a) => (
              <option key={a.id} value={a.id}>{accountLabel(a)}</option>
            ))}
          </select>
        </label>
      )}
      {method === "petty_cash" && (
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="font-semibold text-(--ink)">{tx.raw("k259")}</span>
          <select className={field} value={holder} onChange={(e) => setHolder(e.target.value)}>
            {holders.map((h) => (
              <option key={h.userId} value={h.userId}>{h.name}{tx.raw("k260")}{baht(h.balance)}</option>
            ))}
          </select>
          {pettyShort && <span className="text-xs font-medium text-red-700">{tx.raw("k261")}</span>}
        </label>
      )}
      {method !== "payroll" && (
        <FilePicker
          role="slip"
          files={slips}
          onChange={setSlips}
          label={method === "transfer" ? tx.raw("k262") : noPhotoOk ? tx.raw("k263") : tx.raw("k264")}
          hint={method === "transfer" ? tx.raw("k265") : noPhotoOk ? tx.raw("k266") : tx.raw("k267")}
          today={today}
        />
      )}
      {slipMismatch && <Notice tone="warn">{tx.raw("k268")}{baht(slipTotal!)}{tx.raw("k269")}{baht(amt)}{tx.raw("k270")}</Notice>}
      {useAccount && account && slips.some((x) => slipFromMatches(x.ai, account) === false) && (
        <Notice tone="warn">{tx.raw("k271")}{slips.map((x) => x.ai?.fromName || x.ai?.fromAccount).filter(Boolean).join(", ") || "—"}{tx.raw("k272")}{accountLabel(account)}{tx.raw("k273")}</Notice>
      )}
      {useAccount && account && slips.length > 0 && slips.every((x) => slipFromMatches(x.ai, account) === true) && <Notice tone="ok">{tx.raw("k274")}</Notice>}
      {short && (
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1 h-4 w-4" checked={closeShort} onChange={(e) => setCloseShort(e.target.checked)} />
          <span>{tx.raw("k275")}{baht(amt)}{tx.raw("k276")}{baht(round2(outstanding - amt))})
            <span className="block text-xs text-(--ink-soft)">{tx.raw("k277")}</span>
          </span>
        </label>
      )}
      <label className="flex flex-col gap-1.5 text-sm">
        <span className="font-semibold text-(--ink)">{tx.raw("k278")}{short && <span className="font-normal text-red-700">{tx.raw("k279")}</span>}</span>
        <input className={field} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      {error && <Notice tone="danger">{errorText(error)}</Notice>}
      {similar && (
        <div className="flex flex-col gap-2 rounded-(--radius) border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <span>{errorText(similar)}</span>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={outline} onClick={() => setSimilar(null)}>{tx.raw("k280")}</button>
            <button type="button" className={primary} disabled={busy} onClick={() => pay(true)}>{tx.raw("k281")}</button>
          </div>
        </div>
      )}
      <button
        type="button"
        className={primary}
        disabled={busy || !Number.isFinite(amt) || amt <= 0 || pettyShort || (useAccount && !accountId) || (method !== "payroll" && slips.length === 0 && !(noPhotoOk && (method === "cash" || method === "petty_cash"))) || (short && !note.trim())}
        onClick={() => pay(false)}
      >
        {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}{tx.raw("k282")}{Number.isFinite(amt) && amt > 0 ? baht(amt) : ""}
      </button>
    </section>
  );
}

/* ───────── ยกเลิก / ยกเลิกการจ่าย / ได้รับเงินแล้ว ───────── */

export function CancelButton({ id, label: labelProp }: { id: string; label?: string }) {
  const tx = useTranslations("req");
  const en = tx.raw("lang") === "en";
  const label = labelProp ?? tx.raw("k283");
  const { busy, error, run } = useRun();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  if (!open) {
    return (
      <button type="button" className={`${dangerOutline} w-full`} onClick={() => setOpen(true)}>
        {label}
      </button>
    );
  }
  return (
    <div className="flex flex-col gap-2 rounded-(--radius-lg) border border-red-200 bg-red-50/50 p-3">
      <label className="flex flex-col gap-1.5 text-sm">
        <span className="font-semibold text-(--ink)">{tx.raw("k284")}</span>
        <input className={field} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
      </label>
      {error && <Notice tone="danger">{errorText(error)}</Notice>}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className={outline} onClick={() => setOpen(false)}>{tx.raw("k285")}</button>
        <button type="button" className={dangerOutline} disabled={busy || !reason.trim()} onClick={() => run(() => cancelRequestAction({ id, reason }))}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}{tx.raw("k286")}</button>
      </div>
    </div>
  );
}

export function VoidPaymentButton({ paymentId }: { paymentId: string }) {
  const tx = useTranslations("req");
  const en = tx.raw("lang") === "en";
  const { busy, error, run } = useRun();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  if (!open) {
    return (
      <button type="button" className="pointer-coarse:min-h-11 text-xs font-medium text-red-700 hover:underline" onClick={() => setOpen(true)}>{tx.raw("k287")}</button>
    );
  }
  return (
    <div className="mt-2 flex flex-col gap-2">
      <input className={field} placeholder={tx.raw("k288")} value={reason} onChange={(e) => setReason(e.target.value)} aria-label={tx.raw("k289")} autoFocus />
      {error && <Notice tone="danger">{errorText(error)}</Notice>}
      <div className="flex gap-2">
        <button type="button" className={`${outline} h-9`} onClick={() => setOpen(false)}>{tx.raw("k290")}</button>
        <button type="button" className={`${dangerOutline} h-9`} disabled={busy || !reason.trim()} onClick={() => run(() => voidPaymentAction({ paymentId, reason }))}>{tx.raw("k291")}</button>
      </div>
    </div>
  );
}

export function ConfirmReceivedButton({ id, amount }: { id: string; amount: number }) {
  const tx = useTranslations("req");
  const en = tx.raw("lang") === "en";
  const { busy, error, run } = useRun();
  return (
    <section className="flex flex-col gap-2 rounded-(--radius-lg) border-2 border-(--app) bg-(--bg) p-4">
      <h2 className="text-base font-bold text-(--ink)">{tx.raw("k292")}{baht(amount)}{tx.raw("k293")}</h2>
      <p className="text-xs text-(--ink-soft)">{tx.raw("k294")}</p>
      {error && <Notice tone="danger">{errorText(error)}</Notice>}
      <button type="button" className={primary} disabled={busy} onClick={() => run(() => confirmReceivedAction({ id }))}>
        {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}{tx.raw("k295")}</button>
    </section>
  );
}

/* ───────── เคลียร์เงินที่เบิกไปก่อน ───────── */

export function ClearingSubmit({ id, paid, dueDate, today, maxAgeDays, noReceiptMax = null, title = "" }: { id: string; paid: number; dueDate: string | null; today: string; maxAgeDays: number; noReceiptMax?: number | null; title?: string }) {
  const tx = useTranslations("req");
  const en = tx.raw("lang") === "en";
  const { busy, error, run } = useRun();
  const [spent, setSpent] = useState("");
  const [returned, setReturned] = useState("");
  const [note, setNote] = useState("");
  const [receipts, setReceipts] = useState<UploadedFile[]>([]);
  // ร้านไม่มีบิล — ใบรับรองแทนใบเสร็จ (บริษัทเปิดในตั้งค่า)
  const [noBill, setNoBill] = useState(false);
  const [photos, setPhotos] = useState<UploadedFile[]>([]);
  const [nrSeller, setNrSeller] = useState("");
  const [nrItem, setNrItem] = useState(title);
  const [nrReason, setNrReason] = useState<string>(NO_RECEIPT_REASONS[0]);
  const s = parseMoney(spent);
  const r = parseMoney(returned || "0");
  const diff = Number.isFinite(s) && Number.isFinite(r) ? round2(paid - s - r) : null;
  // dueDate / today เป็น YYYY-MM-DD ทั้งคู่ — เดิมส่งวันที่ไทย "13 พ.ย. 2569" มาเทียบ ขึ้น "เลยกำหนด" ผิดทุกวันที่ 1–20
  const overdue = dueDate !== null && dueDate < today;
  return (
    <section className="flex flex-col gap-3 rounded-(--radius-lg) border-2 border-(--app) bg-(--bg) p-4">
      <div>
        <h2 className="text-base font-bold text-(--ink)">{tx.raw("k296")}<span className="font-normal text-(--ink-soft)">{tx.raw("k297")}{baht(paid)})</span></h2>
        {dueDate && <p className={`text-xs ${overdue ? "font-semibold text-red-700" : "text-(--ink-soft)"}`}>{overdue ? tx.raw("k298") : tx.raw("k299")} {thaiDate(dueDate, en)}</p>}
      </div>
      {noReceiptMax !== null && (
        <label className="flex items-start gap-3 rounded-(--radius) border border-(--line) px-3 py-2.5 text-sm">
          <input type="checkbox" className="mt-1 h-4 w-4" checked={noBill} onChange={(e) => setNoBill(e.target.checked)} />
          <span>{tx.raw("k300")}<span className="block text-xs text-(--ink-soft)">{tx.raw("k301")}{baht(noReceiptMax)}</span>
          </span>
        </label>
      )}
      {noBill ? (
        <div className="flex flex-col gap-3 rounded-(--radius) border border-amber-200 bg-amber-50/60 p-3">
          <div className="text-sm font-semibold text-(--ink)">{tx.raw("k302")}</div>
          <label className="flex flex-col gap-1.5 text-sm">
            <span className="font-semibold text-(--ink)">{tx.raw("k303")}</span>
            <input className={field} value={nrSeller} onChange={(e) => setNrSeller(e.target.value)} placeholder={tx.raw("k304")} />
          </label>
          <label className="flex flex-col gap-1.5 text-sm">
            <span className="font-semibold text-(--ink)">{tx.raw("k305")}</span>
            <input className={field} value={nrItem} onChange={(e) => setNrItem(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1.5 text-sm">
            <span className="font-semibold text-(--ink)">{tx.raw("k306")}</span>
            <select className={field} value={nrReason} onChange={(e) => setNrReason(e.target.value)}>
              {NO_RECEIPT_REASONS.map((x) => (
                <option key={x} value={x}>{x}</option>
              ))}
            </select>
          </label>
          <FilePicker role="evidence" files={photos} onChange={setPhotos} label={tx.raw("k307")} hint={tx.raw("k308")} today={today} />
        </div>
      ) : (
        <FilePicker
          role="clearing"
          files={receipts}
          onChange={setReceipts}
          label={tx.raw("k309")}
          today={today}
          claimDate={today}
          maxAgeDays={maxAgeDays}
          onAiRead={(f) => {
            if (!spent && f.ai?.amount) setSpent(String(f.ai.amount));
          }}
        />
      )}
      <div className="grid grid-cols-2 gap-3">
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="font-semibold text-(--ink)">{tx.raw("k310")}</span>
          <input inputMode="decimal" className={field} value={spent} onChange={(e) => setSpent(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="font-semibold text-(--ink)">{tx.raw("k311")}</span>
          <input inputMode="decimal" className={field} value={returned} onChange={(e) => setReturned(e.target.value)} placeholder="0" />
        </label>
      </div>
      {diff !== null && (
        <div className="rounded-(--radius) bg-(--bg-soft) p-3">
          <MoneyRow label={tx.raw("k312")} value={paid} />
          <MoneyRow label={tx.raw("k313")} value={s} minus />
          <MoneyRow label={tx.raw("k314")} value={r} minus />
          <MoneyRow strong label={diff > 0.005 ? tx.raw("k315") : diff < -0.005 ? tx.raw("k316") : tx.raw("k317")} value={Math.abs(diff)} />
          {diff > 0.005 && <p className="mt-1 text-xs text-amber-700">{tx.raw("k318")}</p>}
        </div>
      )}
      <label className="flex flex-col gap-1.5 text-sm">
        <span className="font-semibold text-(--ink)">{tx.raw("k319")}</span>
        <input className={field} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      {error && <Notice tone="danger">{errorText(error)}</Notice>}
      <button
        type="button"
        className={primary}
        disabled={busy || !Number.isFinite(s) || s < 0 || (s > 0 && (noBill ? photos.length === 0 || !nrSeller.trim() || !nrItem.trim() : receipts.length === 0))}
        onClick={() =>
          run(() =>
            submitClearingAction({
              id,
              spent: s,
              returned: Number.isFinite(r) ? r : 0,
              note,
              receipts: noBill ? photos : receipts,
              noReceipt: noBill && s > 0 ? { date: today, seller: nrSeller, sellerAddress: "", reason: nrReason, items: [{ item: nrItem, amount: s }] } : undefined,
            }),
          )
        }
      >
        {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}{tx.raw("k320")}</button>
    </section>
  );
}

/** คนถือเงินสดย่อยที่จ่ายใบนี้ — ยอดตรงแล้ว กดรับเงินทอนครั้งเดียว ใบปิดเอง (ไม่ต้องรอ HR ตรวจ) */
export function HolderChangeButton({ id, returned, spent }: { id: string; returned: number; spent: number }) {
  const tx = useTranslations("req");
  const en = tx.raw("lang") === "en";
  const { busy, error, run } = useRun();
  return (
    <section className="flex flex-col gap-2 rounded-(--radius-lg) border-2 border-(--app) bg-(--bg) p-4">
      <h2 className="text-base font-bold text-(--ink)">{tx.raw("k321")}{baht(returned)}</h2>
      <p className="text-xs text-(--ink-soft)">{tx.raw("k322")}{baht(spent)}{tx.raw("k323")}</p>
      {error && <Notice tone="danger">{errorText(error)}</Notice>}
      <button type="button" className={primary} disabled={busy} onClick={() => run(() => confirmClearingAction({ id, returnedTo: null, note: "" }))}>
        {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}{tx.raw("k324")}{baht(returned)}
      </button>
    </section>
  );
}

export function ClearingConfirm({ id, paid, spent, returned, holders, worker }: { id: string; paid: number; spent: number; returned: number; holders: PettyHolder[]; worker: boolean }) {
  const tx = useTranslations("req");
  const en = tx.raw("lang") === "en";
  const { busy, error, run } = useRun();
  const [returnedTo, setReturnedTo] = useState(holders[0]?.userId ?? "");
  const [note, setNote] = useState("");
  const diff = round2(paid - spent - returned);
  return (
    <section className="flex flex-col gap-3 rounded-(--radius-lg) border-2 border-(--app) bg-(--bg) p-4">
      <h2 className="text-base font-bold text-(--ink)">{tx.raw("k325")}</h2>
      <div className="rounded-(--radius) bg-(--bg-soft) p-3">
        <MoneyRow label={tx.raw("k326")} value={paid} />
        <MoneyRow label={tx.raw("k327")} value={spent} minus />
        <MoneyRow label={tx.raw("k328")} value={returned} minus />
        <MoneyRow strong label={diff > 0.005 ? tx.raw("k329") : diff < -0.005 ? tx.raw("k330") : tx.raw("k331")} value={Math.abs(diff)} />
        {diff > 0.005 && <p className="mt-1 text-xs text-(--ink-soft)">{worker ? tx.raw("k332") : tx.raw("k333")}</p>}
        {diff < -0.005 && <p className="mt-1 text-xs text-(--ink-soft)">{tx.raw("k334")}</p>}
      </div>
      {returned > 0 && (
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="font-semibold text-(--ink)">{tx.raw("k335")}{baht(returned)}{tx.raw("k336")}</span>
          <select className={field} value={returnedTo} onChange={(e) => setReturnedTo(e.target.value)}>
            <option value="">{tx.raw("k337")}</option>
            {holders.map((h) => (
              <option key={h.userId} value={h.userId}>{h.name}</option>
            ))}
          </select>
        </label>
      )}
      <label className="flex flex-col gap-1.5 text-sm">
        <span className="font-semibold text-(--ink)">{tx.raw("k338")}</span>
        <input className={field} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      {error && <Notice tone="danger">{errorText(error)}</Notice>}
      <button type="button" className={primary} disabled={busy} onClick={() => run(() => confirmClearingAction({ id, returnedTo: returnedTo || null, note }))}>
        {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}{tx.raw("k339")}</button>
    </section>
  );
}
