"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Minus, Plus } from "lucide-react";

import { Modal } from "@/components/module/dialog";
import { InfoTip } from "@/modules/salary/components/help";
import {
  addPettyEntryAction,
  addPettyIncomeAction,
  addPettySpendAction,
  pettyTopupSuggestionAction,
  cancelPettyTopupAction,
  decidePettyTopupAction,
  recordPaymentAction,
  requestPettyTopupAction,
  reviewPettySpendAction,
  setPettyHolderAction,
  writeOffPettyShortageAction,
  voidPettyEntryAction,
  type UploadedFile,
} from "../actions";
import { PETTY_CATEGORIES, SIMILAR_SLIP_PREFIX, baht, parseMoney, pettyTax, thaiDateTime } from "../lib/types";
import { NO_RECEIPT_REASONS } from "../lib/spend-rules";
import { FilePicker } from "./file-picker";
import { Notice } from "./ui";

import { useCeoTitle } from "@/lib/ceo-title-client";
import { useLocale, useTranslations } from "next-intl";
import { errorText } from "@/lib/error-text";
import { labelIn } from "@/lib/area-tx/labels";
/*
 * เงินสดย่อย (ผู้ใช้ 30/10/2569: "ใช้ยาก งง" → ปุ่มอยู่บนการ์ดของแต่ละคน + ปุ่ม ⓘ บอกว่าทำอะไร)
 *   ผู้ถือ:   − จ่ายเงิน = หน้าต่างเดียวสองแบบ (ผู้ใช้ 31/10/2569 "ทำทีเดียวกันเลย")
 *             · ให้คนที่ขอมา — เลือกใบเบิกที่ HR อนุมัติแล้ว แนบรูปตอนให้เงิน กดจ่าย (recordPaymentAction แบบเงินสดย่อย)
 *             · ซื้อของเอง — ค่าอะไร + หมวด + ใบเสร็จ (addPettySpendAction) ไม่ต้องมีใบเบิก
 *           + ขอเติมเงิน (รอ HR/CEO อนุมัติ)
 *   HR/CEO:  + เติมเงิน ให้คนอื่น (สลิปบังคับ) · อนุมัติคำขอเติม (แนบสลิปโอน/รูปเงินสด) · ของตัวเองอนุมัติไม่ได้
 *   นับเงินไม่ตรง: ผู้ถือเอง หรือ HR — ใส่ยอดที่นับได้จริง ระบบปรับให้ตรง
 */

const field = "h-11 w-full rounded-(--radius) border border-(--line) bg-(--bg) px-3 text-sm text-(--ink)";
const primary = "inline-flex h-11 items-center justify-center gap-2 rounded-(--radius) bg-(--brand-navy,#1b2537) px-4 text-sm font-semibold text-white hover:brightness-95 disabled:opacity-50";
const ghost = "inline-flex h-11 items-center justify-center rounded-(--radius) border border-(--line) px-4 text-sm text-(--ink) hover:bg-(--bg-soft)";

export interface PettyHolderView {
  userId: string;
  name: string;
  balance: number;
}

/** ใบเบิกที่อนุมัติแล้วรอจ่าย — คนถือเงินกดเข้าไปจ่ายในใบได้ */
export interface PettyPayableItem {
  id: string;
  code: string;
  title: string;
  beneficiaryName: string;
  outstanding: number;
}

export interface PettyTopupItem {
  id: string;
  holderUserId: string;
  holderName: string;
  amount: number;
  note: string;
  requestedByUserId: string;
  needsCeo: boolean;
  at: string;
  /** ขอเติมเท่าที่ใช้ไป (คำขอแบบใหม่) — null = พิมพ์ยอดเอง */
  spentSince?: number | null;
  counted?: number | null;
  balanceAtRequest?: number | null;
  breakdown?: { label: string; count: number; amount: number }[];
}

/** สรุปที่มาของคำขอเติม — ใช้ไปเท่าไหร่ แยกหมวด + นับเงินจริงได้เท่าไหร่ (ให้คนอนุมัติเห็นก่อนกด) */
function TopupBasis({ item }: { item: PettyTopupItem }) {
  const tx = useTranslations("req");
  if (item.spentSince === null || item.spentSince === undefined) return null;
  const diff = item.counted !== null && item.counted !== undefined && item.balanceAtRequest !== null && item.balanceAtRequest !== undefined ? Math.round((item.counted - item.balanceAtRequest) * 100) / 100 : null;
  return (
    <div className="flex flex-col gap-0.5 rounded-(--radius) bg-(--bg-soft) px-3 py-2 text-xs">
      <div className="flex justify-between gap-2 text-sm"><span>{tx.raw("k708")}</span><b className="tabular-nums">{baht(item.spentSince)}</b></div>
      {(item.breakdown ?? []).map((g) => (
        <div key={g.label} className="flex justify-between gap-2 text-(--ink-soft)"><span>{g.label} ({g.count})</span><span className="tabular-nums">{baht(g.amount)}</span></div>
      ))}
      {item.counted !== null && item.counted !== undefined && (
        <div className={`mt-1 flex justify-between gap-2 border-t border-(--line) pt-1 ${diff !== null && Math.abs(diff) > 0.005 ? "font-semibold text-amber-800" : "text-(--ink-soft)"}`}>
          <span>{tx.raw("k709")}{baht(item.counted)}{tx.raw("k710")}{baht(item.balanceAtRequest ?? 0)})</span>
          <span>{diff === null || Math.abs(diff) < 0.005 ? tx.raw("k711") : `${diff < 0 ? tx.raw("k712") : tx.raw("k713")} ${baht(Math.abs(diff))}`}</span>
        </div>
      )}
      {Math.abs(item.amount - item.spentSince) > 0.005 && <div className="mt-1 text-amber-800">{tx.raw("k714")}{baht(item.amount)}{tx.raw("k715")}{baht(item.spentSince)}</div>}
    </div>
  );
}

/** แถบบอกขั้นตอนในหน้าต่าง — อ่านจบรู้ว่ากดแล้วเกิดอะไร ไม่ต้องเดา */
function Explain({ children }: { children: React.ReactNode }) {
  return <p className="rounded-(--radius) bg-(--bg-soft) px-3 py-2 text-xs leading-relaxed text-(--ink-soft)">{children}</p>;
}

function Field({ label, required, tip, children }: { label: string; required?: boolean; tip?: React.ReactNode; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5 text-sm">
      <span className="flex items-center font-semibold text-(--ink)">
        {label}
        {required && <span className="ml-1 font-normal text-red-700">*</span>}
        {tip && <InfoTip label={label}>{tip}</InfoTip>}
      </span>
      {children}
    </label>
  );
}

/** หน้าต่างกรอก + ปุ่มบันทึก — ทุกฟอร์มในหน้านี้ใช้ร่วมกัน */
function useSave(onDone: () => void) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const run = (fn: () => Promise<{ ok?: boolean; error?: string }>) => {
    setError(null);
    start(async () => {
      const res = await fn();
      if (res.error) return setError(res.error);
      onDone();
      router.refresh();
    });
  };
  return { busy, error, run };
}

function SaveButtons({ busy, disabled, label, onSave, onClose }: { busy: boolean; disabled: boolean; label: string; onSave: () => void; onClose: () => void }) {
  const tx = useTranslations("req");
  return (
    <>
      <button type="button" className={ghost} onClick={onClose}>{tx.raw("k716")}</button>
      <button type="button" className={primary} disabled={busy || disabled} onClick={onSave}>
        {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        {label}
      </button>
    </>
  );
}

/* ───────────── ตั้งคนถือเงิน (HR/CEO) ───────────── */

/**
 * ติ๊กรายคน = ถือเงินสดย่อย (ผู้ใช้ 31/10/2569 "ติ๊กอันนี้แบบจบ") — ได้การ์ด + เมนูเงินสดย่อย + ทะเบียนช่าง/ร้านภายนอก
 * กดแล้วบันทึกทันทีทีละคน · เอาออกไม่ได้ถ้ายังมีเงินในมือหรือมีคำขอเติมค้าง (เซิร์ฟเวอร์บอกเหตุผล)
 */
export function PettyHoldersButton({ people, holderIds }: { people: PettyHolderView[]; holderIds: string[] }) {
  const tx = useTranslations("req");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [, start] = useTransition();
  const holds = new Set(holderIds);
  const shown = people
    .filter((p) => p.name.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => Number(holds.has(b.userId)) - Number(holds.has(a.userId)));
  const toggle = (p: PettyHolderView) => {
    setError(null);
    setBusyId(p.userId);
    start(async () => {
      const res = await setPettyHolderAction({ userId: p.userId, holds: !holds.has(p.userId) });
      setBusyId(null);
      if ("error" in res) return setError(res.error);
      router.refresh();
    });
  };
  return (
    <>
      <button type="button" className={ghost} onClick={() => setOpen(true)}>{tx.raw("k717")}{holderIds.length})
      </button>
      {open && (
        <Modal title={tx.raw("k718")} onClose={() => setOpen(false)} actions={<button type="button" className={primary} onClick={() => setOpen(false)}>{tx.raw("k719")}</button>}>
          <div className="flex flex-col gap-3">
            <Explain>{tx.raw("k720")}</Explain>
            <input className={field} placeholder={tx.raw("k721")} value={query} onChange={(e) => setQuery(e.target.value)} aria-label={tx.raw("k722")} />
            {error && <Notice tone="danger">{errorText(error)}</Notice>}
            <ul className="max-h-[50vh] divide-y divide-(--line) overflow-y-auto rounded-(--radius) border border-(--line)">
              {shown.map((p) => {
                const on = holds.has(p.userId);
                return (
                  <li key={p.userId}>
                    <label className="flex cursor-pointer items-center gap-3 px-3 py-2.5 text-sm hover:bg-(--bg-soft)">
                      <input type="checkbox" className="h-4 w-4 accent-(--brand-navy,#1b2537)" checked={on} disabled={busyId !== null} onChange={() => toggle(p)} />
                      <span className="min-w-0 flex-1 truncate text-(--ink)">{p.name}</span>
                      {busyId === p.userId ? (
                        <Loader2 className="h-4 w-4 animate-spin text-(--ink-soft)" aria-hidden="true" />
                      ) : on ? (
                        <span className="text-xs tabular-nums text-(--ink-soft)">{tx.raw("k723")}{baht(p.balance)}</span>
                      ) : null}
                    </label>
                  </li>
                );
              })}
              {shown.length === 0 && <li className="px-3 py-6 text-center text-sm text-(--ink-soft)">{tx.raw("k724")}</li>}
            </ul>
          </div>
        </Modal>
      )}
    </>
  );
}

/* ───────────── การ์ดของแต่ละคน ───────────── */

export function PettyHolderCard({
  holder,
  isMe,
  canTopUp,
  canAdjust,
  pendingMine,
  today,
  selected,
  href,
  payable = [],
  tax = { vatPercent: 7, whtRates: [1, 2, 3, 5] },
}: {
  /** VAT % + อัตราหัก ณ ที่จ่าย จากหน้าตั้งค่าเบิกจ่าย (ที่เดียวกับใบค่าช่าง) */
  tax?: PettyTaxSettings;
  holder: PettyHolderView;
  isMe: boolean;
  /** HR/CEO — เติมเงินให้คนอื่นได้ */
  canTopUp: boolean;
  canAdjust: boolean;
  /** มีคำขอเติมของคนนี้รออยู่ */
  pendingMine: boolean;
  today: string;
  selected: boolean;
  href: string;
  /** ใบเบิกที่รอคนนี้จ่ายจากเงินสดย่อย (เฉพาะการ์ดของตัวเอง) */
  payable?: PettyPayableItem[];
}) {
  const tx = useTranslations("req");
  const ceo = useCeoTitle();
  const [open, setOpen] = useState<"spend" | "request" | "topup" | "adjust" | "income" | null>(null);
  const close = () => setOpen(null);
  return (
    <section className={`flex flex-col gap-3 rounded-(--radius-lg) border bg-(--bg) p-4 ${selected ? "border-2 border-(--brand-navy)" : "border-(--line)"}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <a href={href} className="block truncate text-sm font-semibold text-(--ink) hover:underline">
            {holder.name}
            {isMe && <span className="ml-1.5 rounded-full bg-(--bg-soft) px-2 py-0.5 text-xs font-normal text-(--ink-soft)">{tx.raw("k725")}</span>}
          </a>
          <div className="mt-1 flex items-center text-xs text-(--ink-soft)">{tx.raw("k726")}<InfoTip label={tx.raw("k727")}>{tx.raw("k728")}{holder.name}{tx.raw("k729")}<br />{tx.raw("k730")}</InfoTip>
          </div>
          <div className={`text-2xl font-bold tabular-nums ${holder.balance < 0 ? "text-(--danger)" : "text-(--ink)"}`}>{baht(holder.balance)}</div>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {isMe && (
          <>
            <button type="button" onClick={() => setOpen("spend")} className="inline-flex h-10 items-center gap-1.5 rounded-(--radius) bg-(--app) px-3.5 text-sm font-semibold text-white hover:brightness-95">
              <Minus className="h-4 w-4" aria-hidden="true" />{tx.raw("k731")}{payable.length > 0 && <span className="rounded-full bg-white/25 px-1.5 text-xs">{payable.length}</span>}
            </button>
            <button
              type="button"
              disabled={pendingMine}
              onClick={() => setOpen("request")}
              className="inline-flex h-10 items-center gap-1.5 rounded-(--radius) border border-(--line) px-3.5 text-sm font-semibold text-(--ink) hover:bg-(--bg-soft) disabled:opacity-50"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              {pendingMine ? tx.raw("k732") : tx.raw("k733")}
            </button>
            <button type="button" onClick={() => setOpen("income")} className="inline-flex h-10 items-center gap-1.5 rounded-(--radius) border border-(--line) px-3.5 text-sm font-semibold text-(--ink) hover:bg-(--bg-soft)">
              <Plus className="h-4 w-4" aria-hidden="true" />{tx.raw("k734")}</button>
          </>
        )}
        {!isMe && canTopUp && (
          <button type="button" onClick={() => setOpen("topup")} className="inline-flex h-10 items-center gap-1.5 rounded-(--radius) border border-(--line) px-3.5 text-sm font-semibold text-(--ink) hover:bg-(--bg-soft)">
            <Plus className="h-4 w-4" aria-hidden="true" />{tx.raw("k735")}</button>
        )}
        {(isMe || canTopUp) && (
          <InfoTip label={tx.raw("k736")} title={tx.raw("k737")}>
            {isMe && (
              <>
                <b>{tx.raw("k738")}</b>{tx.raw("k739")}<b>{tx.raw("k740")}</b>{tx.raw("k741")}<b>{tx.raw("k742")}</b>{tx.raw("k743")}<br />
                <br />
                <b>{tx.raw("k744")}</b>{tx.raw("k745")}{ceo}{tx.raw("k746")}{ceo}{tx.raw("k747")}<br />
                <br />
              </>
            )}
            {!isMe && canTopUp && (
              <>
                <b>{tx.raw("k748")}</b> — HR/{ceo}{tx.raw("k749")}<br />
                <br />
              </>
            )}
            <b>{tx.raw("k750")}</b>{tx.raw("k751")}</InfoTip>
        )}
      </div>

      {canAdjust && (
        <button type="button" onClick={() => setOpen("adjust")} className="self-start text-xs text-(--ink-soft) underline hover:text-(--ink)">{tx.raw("k752")}</button>
      )}

      {open === "spend" && <PayModal holder={holder} today={today} payable={payable} tax={tax} onClose={close} />}
      {open === "request" && <RequestTopupModal holder={holder} onClose={close} />}
      {open === "topup" && <TopUpModal holder={holder} today={today} onClose={close} />}
      {open === "adjust" && <AdjustModal holder={holder} onClose={close} />}
      {open === "income" && <IncomeModal holder={holder} today={today} onClose={close} />}
    </section>
  );
}

/* ───────────── − จ่ายเงิน: ให้คนที่ขอมา / ซื้อของเอง ───────────── */

export interface PettyTaxSettings {
  /** บริษัทเปิด "ซื้อของเองต้องมีคนตรวจ" */
  review?: boolean;
  vatPercent: number;
  /** % หัก ณ ที่จ่ายที่ให้กดเลือก (ไม่รวม 0) */
  whtRates: number[];
  /** ใบรับรองแทนใบเสร็จ ใบละไม่เกิน — null/ไม่ส่ง = ไม่เปิดให้ใช้ */
  noReceiptMax?: number | null;
  /** บริษัทบังคับ หัก ณ ที่จ่ายต้องโอนจากบัญชีบริษัท — ซื้อของเองที่มีหัก ณ ที่จ่ายลงไม่ได้ */
  whtCompanyOnly?: boolean;
  whtBorneAllowed?: boolean;
}

function PayModal({ holder, today, payable, tax, onClose }: { holder: PettyHolderView; today: string; payable: PettyPayableItem[]; tax: PettyTaxSettings; onClose: () => void }) {
  const tx = useTranslations("req");
  const [mode, setMode] = useState<"request" | "self">(payable.length > 0 ? "request" : "self");
  const tab = (on: boolean) => `h-10 rounded-(--radius) text-sm ${on ? "bg-(--brand-navy,#1b2537) font-semibold text-white" : "text-(--ink) hover:bg-white"}`;
  return (
    <Modal title={tx.raw("k753")} onClose={onClose}>
      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-1 rounded-(--radius) bg-(--bg-soft) p-1" role="tablist" aria-label={tx.raw("k754")}>
          <button type="button" role="tab" aria-selected={mode === "request"} className={tab(mode === "request")} onClick={() => setMode("request")}>{tx.raw("k755")}{payable.length})
          </button>
          <button type="button" role="tab" aria-selected={mode === "self"} className={tab(mode === "self")} onClick={() => setMode("self")}>{tx.raw("k756")}</button>
        </div>
        {mode === "request" ? (
          <RequestPayForm holder={holder} today={today} payable={payable} onClose={onClose} />
        ) : (
          <SpendForm balance={holder.balance} today={today} taxSettings={tax} onClose={onClose} />
        )}
      </div>
    </Modal>
  );
}

/** จ่ายใบเบิกที่ HR อนุมัติแล้ว จากเงินในมือของตัวเอง — จ่ายเต็มยอดที่ค้าง (จ่ายบางส่วน: เปิดใบ) */
function RequestPayForm({ holder, today, payable, onClose }: { holder: PettyHolderView; today: string; payable: PettyPayableItem[]; onClose: () => void }) {
  const tx = useTranslations("req");
  const router = useRouter();
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [similar, setSimilar] = useState<string | null>(null);
  const [picked, setPicked] = useState(payable[0]?.id ?? "");
  const [paidOn, setPaidOn] = useState(today);
  const [slips, setSlips] = useState<UploadedFile[]>([]);
  const item = payable.find((p) => p.id === picked);
  const over = !!item && item.outstanding > holder.balance + 0.005;
  const ready = !!item && !over && !!paidOn && slips.length > 0;

  if (payable.length === 0) {
    return <Explain>{tx.raw("k757")}</Explain>;
  }
  const pay = (confirmSimilar: boolean) => {
    if (!item) return;
    setError(null);
    setSimilar(null);
    start(async () => {
      const res = await recordPaymentAction({ id: item.id, amount: item.outstanding, method: "petty_cash", paidOn, pettyHolderId: holder.userId, payrollPeriod: null, note: "", slips, confirmSimilar });
      if ("error" in res) {
        if (res.error.startsWith(SIMILAR_SLIP_PREFIX)) return setSimilar(res.error.split("|").slice(2).join("|"));
        return setError(res.error);
      }
      onClose();
      router.refresh();
    });
  };
  return (
    <div className="flex flex-col gap-3">
      <Explain>{tx.raw("k758")}{baht(holder.balance)}{tx.raw("k759")}</Explain>
      <fieldset className="flex max-h-64 flex-col gap-2 overflow-y-auto">
        <legend className="sr-only">{tx.raw("k760")}</legend>
        {payable.map((p) => (
          <label key={p.id} className={`flex cursor-pointer items-center gap-3 rounded-(--radius) border p-3 text-sm ${picked === p.id ? "border-2 border-(--brand-navy,#1b2537)" : "border-(--line)"}`}>
            <input type="radio" name="petty-pay-request" className="h-4 w-4 accent-(--brand-navy,#1b2537)" checked={picked === p.id} onChange={() => setPicked(p.id)} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-(--ink)">
                {p.beneficiaryName} · {p.title}
              </span>
              <a href={`/requests/${p.id}`} target="_blank" rel="noreferrer" className="text-xs text-(--app-strong) hover:underline">
                {p.code}{tx.raw("k761")}</a>
            </span>
            <span className="shrink-0 font-semibold tabular-nums text-(--ink)">{baht(p.outstanding)}</span>
          </label>
        ))}
      </fieldset>
      <Field label={tx.raw("k762")} required>
        <input type="date" max={today} className={field} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
      </Field>
      {over && <Notice tone="warn">{tx.raw("k763")}{baht(holder.balance)}{tx.raw("k764")}</Notice>}
      <FilePicker role="slip" files={slips} onChange={setSlips} label={tx.raw("k765")} hint={tx.raw("k766")} today={today} />
      {error && <Notice tone="danger">{errorText(error)}</Notice>}
      {similar && (
        <div className="flex flex-col gap-2 rounded-(--radius) border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <span>{errorText(similar)}</span>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={ghost} onClick={() => setSimilar(null)}>{tx.raw("k767")}</button>
            <button type="button" className={primary} disabled={busy} onClick={() => pay(true)}>{tx.raw("k768")}</button>
          </div>
        </div>
      )}
      <div className="flex justify-end gap-2 border-t border-(--line) pt-3">
        <SaveButtons busy={busy} disabled={!ready} label={item ? tx("k769", { p0: String(baht(item.outstanding)) }) : tx.raw("k770")} onClose={onClose} onSave={() => pay(false)} />
      </div>
    </div>
  );
}

/** คำอธิบายใต้ปุ่มหัก ณ ที่จ่ายที่เลือก — ให้คนถือเงินรู้ว่าเลือกถูกไหมโดยไม่ต้องมีรายการยาว */
const WHT_HINT_EN: Record<string, string> = { "0": "Goods, or services under THB 1,000: no withholding", "1": "Transport", "2": "Advertising", "3": "Labour, services, repairs, made-to-order work", "5": "Rent", other: "A rate given by accounting" };
const WHT_HINT: Record<string, string> = {
  "0": "ซื้อของ หรือค่าบริการต่ำกว่า 1,000 บาท ไม่ต้องหัก",
  "1": "ค่าขนส่ง",
  "2": "ค่าโฆษณา",
  "3": "ค่าจ้าง ค่าบริการ ค่าซ่อม ทำของ",
  "5": "ค่าเช่า",
  other: "อัตราอื่นที่ฝ่ายบัญชีบอก",
};

/** ซื้อของเองด้วยเงินในมือ — ไม่มีใบเบิก */
function SpendForm({ balance, today, taxSettings, onClose }: { balance: number; today: string; taxSettings: PettyTaxSettings; onClose: () => void }) {
  const tx = useTranslations("req");
  const en = useLocale() === "en";
  const ceo = useCeoTitle();
  const vatRate = taxSettings.vatPercent;
  const { busy, error, run } = useSave(onClose);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("");
  const [amount, setAmount] = useState("");
  const [spentOn, setSpentOn] = useState(today);
  const [files, setFiles] = useState<UploadedFile[]>([]);
  // ภาษี (ถ้ามี) — ผู้ใช้ 8/11/2569: ใส่ยอดเต็มตามบิล ไม่มีภาษีก็ข้าม มีก็เลือก ระบบหักลบให้เอง
  const [taxOpen, setTaxOpen] = useState(false);
  const [vatIncluded, setVatIncluded] = useState(false);
  // หัก ณ ที่จ่าย: เลือกจากรายการ หรือ "อื่น ๆ" พิมพ์ % เอง (ผู้ใช้ 8/11/2569)
  const [whtChoice, setWhtChoice] = useState("0");
  const [whtCustom, setWhtCustom] = useState("");
  const customPct = parseMoney(whtCustom);
  const whtPercent = whtChoice === "other" ? (Number.isFinite(customPct) && customPct > 0 && customPct <= 15 ? Math.round(customPct * 100) / 100 : 0) : Number(whtChoice);
  const customBad = whtChoice === "other" && whtPercent === 0;
  // ปิดกล่องภาษี = ไม่มีภาษี ล้างค่าที่เลือกไว้
  const closeTax = () => {
    setTaxOpen(false);
    setVatIncluded(false);
    setWhtChoice("0");
    setWhtCustom("");
  };
  const [payeeName, setPayeeName] = useState("");
  const [payeeKind, setPayeeKind] = useState<"person" | "company" | null>(null);
  // ร้านไม่มีบิล — ใบรับรองแทนใบเสร็จ + รูปของ (ผู้ใช้ 22/11/2569)
  const noReceiptMax = taxSettings.noReceiptMax ?? null;
  const [noBill, setNoBill] = useState(false);
  const [nrSeller, setNrSeller] = useState("");
  const [nrReason, setNrReason] = useState<string>(NO_RECEIPT_REASONS[0]);
  const value = parseMoney(amount);
  const tax = Number.isFinite(value) && value > 0 ? pettyTax(value, vatIncluded, whtPercent, vatRate) : null;
  const paid = tax ? tax.paid : value;
  const over = Number.isFinite(paid) && paid > balance + 0.005;
  const payeeOk = whtPercent === 0 || (payeeName.trim() && payeeKind);
  const ready = title.trim() && category && Number.isFinite(value) && value > 0 && !over && spentOn && files.length > 0 && payeeOk && !customBad && (!noBill || nrSeller.trim()) && !(taxSettings.whtCompanyOnly && whtPercent > 0);
  return (
      <div className="flex flex-col gap-3">
        <Explain>{tx.raw("k771")}{taxSettings.review ? tx("k772", { p0: String(ceo) }) : ""}{tx.raw("k773")}{baht(balance)}</Explain>
        <Field label={tx.raw("k774")} required>
          <input className={field} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={tx.raw("k775")} />
        </Field>
        <Field label={tx.raw("k776")} required tip={tx.raw("k777")}>
          <select className={field} value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">{tx.raw("k778")}</option>
            {PETTY_CATEGORIES.map((c) => (
              <option key={c} value={c}>{labelIn(c, en)}</option>
            ))}
          </select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={tx.raw("k779")} required>
            <input inputMode="decimal" className={field} value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
          <Field label={tx.raw("k780")} required>
            <input type="date" max={today} className={field} value={spentOn} onChange={(e) => setSpentOn(e.target.value)} />
          </Field>
        </div>
        {!taxOpen ? (
          <button type="button" onClick={() => setTaxOpen(true)} className="self-start text-sm font-semibold text-(--app-strong) hover:underline">{tx.raw("k781")}</button>
        ) : (
          <fieldset className="flex flex-col gap-2.5 rounded-(--radius) border border-(--line) p-3">
            <legend className="flex items-center gap-2 px-1 text-sm font-semibold text-(--ink)">{tx.raw("k782")}<button type="button" onClick={closeTax} className="text-xs font-normal text-(--ink-soft) hover:underline">{tx.raw("k783")}</button>
            </legend>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="h-4 w-4" checked={vatIncluded} onChange={(e) => setVatIncluded(e.target.checked)} />{tx.raw("k784")}{vatRate}{tx.raw("k785")}</label>
            <div className="flex flex-col gap-1.5 text-sm">
              <span>{tx.raw("k786")}</span>
              <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={tx.raw("k787")}>
                {[{ v: "0", t: tx.raw("k788") }, ...taxSettings.whtRates.map((r) => ({ v: String(r), t: `${r}%` })), { v: "other", t: tx.raw("k789") }].map((o) => (
                  <label key={o.v} className={`inline-flex h-9 min-w-12 cursor-pointer items-center justify-center rounded-full border px-3 text-sm ${whtChoice === o.v ? "border-(--brand-navy,#1b2537) bg-(--brand-navy,#1b2537) font-semibold text-white" : "border-(--line)"}`}>
                    <input type="radio" className="sr-only" name="wht-choice" checked={whtChoice === o.v} onChange={() => setWhtChoice(o.v)} />
                    {o.t}
                  </label>
                ))}
              </div>
              {WHT_HINT[whtChoice] && <span className="text-xs text-(--ink-soft)">{(tx.raw("lang") === "en" ? WHT_HINT_EN : WHT_HINT)[whtChoice]}</span>}
            </div>
            {whtChoice === "other" && (
              <label className="flex items-center gap-2 text-sm">
                <span>{tx.raw("k790")}</span>
                <input inputMode="decimal" className={`${field} w-24 text-right`} value={whtCustom} onChange={(e) => setWhtCustom(e.target.value)} placeholder={tx.raw("k791")} aria-label={tx.raw("k792")} autoFocus />
                <span>%</span>
                {customBad && whtCustom.trim() !== "" && <span className="text-xs text-red-700">{tx.raw("k793")}</span>}
              </label>
            )}
            {whtPercent > 0 && (
              <div className="flex flex-col gap-2">
                <input className={field} value={payeeName} onChange={(e) => setPayeeName(e.target.value)} placeholder={tx.raw("k794")} aria-label={tx.raw("k795")} maxLength={120} />
                <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={tx.raw("k796")}>
                  {([["person", tx.raw("k797")], ["company", tx.raw("k798")]] as const).map(([k, label]) => (
                    <label key={k} className={`inline-flex h-9 cursor-pointer items-center rounded-full border px-3 text-sm ${payeeKind === k ? "border-(--brand-navy,#1b2537) bg-(--brand-navy,#1b2537) font-semibold text-white" : "border-(--line)"}`}>
                      <input type="radio" className="sr-only" name="payee-kind" checked={payeeKind === k} onChange={() => setPayeeKind(k)} />
                      {label}
                    </label>
                  ))}
                </div>
                {tax && tax.base < 1000 && <span className="text-xs text-amber-700">{tx.raw("k799")}</span>}
              </div>
            )}
            {taxSettings.whtCompanyOnly && whtPercent > 0 && (
              <Notice tone="warn">{tx.raw("k800")}{taxSettings.whtBorneAllowed ? tx.raw("k801") : ""}</Notice>
            )}
            {tax && (vatIncluded || whtPercent > 0) && (
              <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 rounded-(--radius) bg-(--bg-soft) px-3 py-2 text-sm tabular-nums">
                {vatIncluded && (<><dt className="text-(--ink-soft)">{tx.raw("k802")}</dt><dd className="text-right">{baht(tax.base)}</dd><dt className="text-(--ink-soft)">VAT {vatRate}%</dt><dd className="text-right">{baht(tax.vat)}</dd></>)}
                {whtPercent > 0 && (<><dt className="text-(--ink-soft)">{tx.raw("k803")}{whtPercent}%</dt><dd className="text-right">−{baht(tax.wht)}</dd></>)}
                <dt className="font-semibold text-(--ink)">{tx.raw("k804")}</dt><dd className="text-right font-bold text-(--ink)">{baht(tax.paid)}</dd>
              </dl>
            )}
          </fieldset>
        )}
        {over && <Notice tone="warn">{tx.raw("k805")}{baht(balance)}{tx.raw("k806")}</Notice>}
        {noReceiptMax !== null && (
          <label className="flex items-start gap-3 rounded-(--radius) border border-(--line) px-3 py-2.5 text-sm">
            <input type="checkbox" className="mt-1 h-4 w-4" checked={noBill} onChange={(e) => { setNoBill(e.target.checked); setFiles([]); }} />
            <span>{tx.raw("k807")}<span className="block text-xs text-(--ink-soft)">{tx.raw("k808")}{baht(noReceiptMax)}</span>
            </span>
          </label>
        )}
        {noBill && (
          <div className="flex flex-col gap-3 rounded-(--radius) border border-amber-200 bg-amber-50/60 p-3">
            <div className="text-sm font-semibold text-(--ink)">{tx.raw("k809")}</div>
            <Field label={tx.raw("k810")} required>
              <input className={field} value={nrSeller} onChange={(e) => setNrSeller(e.target.value)} placeholder={tx.raw("k811")} />
            </Field>
            <Field label={tx.raw("k812")}>
              <select className={field} value={nrReason} onChange={(e) => setNrReason(e.target.value)}>
                {NO_RECEIPT_REASONS.map((x) => (
                  <option key={x} value={x}>{x}</option>
                ))}
              </select>
            </Field>
          </div>
        )}
        <FilePicker
          role={noBill ? "evidence" : "receipt"}
          files={files}
          onChange={setFiles}
          label={noBill ? tx.raw("k813") : tx.raw("k814")}
          hint={tx.raw("k815")}
          today={today}
          claimDate={spentOn}
          onAiRead={(f) => {
            if (!amount && f.ai?.amount) setAmount(String(f.ai.amount));
            // บิลแสดง VAT แยก → ติ๊กให้ (ผู้ถือเอาออกเองได้ถ้าไม่ใช่ใบกำกับเต็มรูป)
            if (f.ai?.vat) {
              setTaxOpen(true);
              setVatIncluded(true);
            }
          }}
        />
        {error && <Notice tone="danger">{errorText(error)}</Notice>}
        <div className="flex justify-end gap-2 border-t border-(--line) pt-3">
          <SaveButtons busy={busy} disabled={!ready} label={tx.raw("k816")} onClose={onClose} onSave={() => run(() => addPettySpendAction({ title, category, amount: value, spentOn, attachments: files, vatIncluded, whtPercent, payeeName, payeeKind, noReceipt: noBill ? { date: spentOn, seller: nrSeller, sellerAddress: "", reason: nrReason, items: [{ item: title, amount: value }] } : undefined }))} />
        </div>
      </div>
  );
}

/* ───────────── + ขอเติมเงิน (ผู้ถือ) ───────────── */

function RequestTopupModal({ holder, onClose }: { holder: PettyHolderView; onClose: () => void }) {
  const tx = useTranslations("req");
  const ceo = useCeoTitle();
  const { busy, error, run } = useSave(onClose);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [counted, setCounted] = useState("");
  // ใช้ไปเท่าไหร่ตั้งแต่เติมครั้งก่อน — เติมคืนเท่าที่ใช้ (ผู้ใช้ 22/11/2569 "จ่าย 4,500 เติมคืน 4,500")
  const [used, setUsed] = useState<{ spent: number; balance: number; since: string | null; count: number; breakdown: { label: string; count: number; amount: number }[] } | null>(null);
  useEffect(() => {
    let alive = true;
    void pettyTopupSuggestionAction().then((res) => {
      if (!alive || !res.ok) return;
      setUsed(res);
      if (res.spent > 0) setAmount((a) => a || String(res.spent));
    });
    return () => {
      alive = false;
    };
  }, []);
  const value = parseMoney(amount);
  const countedValue = counted.trim() === "" ? null : parseMoney(counted);
  const diff = countedValue !== null && Number.isFinite(countedValue) && used ? Math.round((countedValue - used.balance) * 100) / 100 : null;
  const ok = Number.isFinite(value) && value > 0 && (note.trim() || (countedValue !== null && Number.isFinite(countedValue)));
  return (
    <Modal
      title={tx.raw("k817")}
      onClose={onClose}
      actions={<SaveButtons busy={busy} disabled={!ok} label={Number.isFinite(value) && value > 0 ? tx("k818", { p0: String(baht(value)) }) : tx.raw("k819")} onClose={onClose} onSave={() => run(() => requestPettyTopupAction({ amount: value, note, counted: countedValue }))} />}
    >
      <div className="flex flex-col gap-3">
        <Explain>{tx.raw("k820")}{ceo}{tx.raw("k821")}{ceo}{tx.raw("k822")}</Explain>
        {used && (
          <div className="flex flex-col gap-1 rounded-(--radius) border border-(--line) p-3 text-sm">
            <div className="flex justify-between gap-2"><span className="text-(--ink-soft)">{tx.raw("k823")}{used.since ? ` (${thaiDateTime(used.since, tx.raw("lang") === "en")})` : ""}</span><b className="tabular-nums">{baht(used.spent)}</b></div>
            {used.breakdown.map((g) => (
              <div key={g.label} className="flex justify-between gap-2 text-xs text-(--ink-soft)"><span>{g.label} ({g.count})</span><span className="tabular-nums">{baht(g.amount)}</span></div>
            ))}
            <div className="flex justify-between gap-2 border-t border-(--line) pt-1"><span className="text-(--ink-soft)">{tx.raw("k824")}</span><b className="tabular-nums">{baht(used.balance)}</b></div>
          </div>
        )}
        <Field label={tx.raw("k825")} required>
          <input inputMode="decimal" className={field} value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <Field label={tx.raw("k826")} tip={tx.raw("k827")}>
          <input inputMode="decimal" className={field} value={counted} onChange={(e) => setCounted(e.target.value)} placeholder={used ? String(used.balance) : ""} />
        </Field>
        {diff !== null && (
          <Notice tone={Math.abs(diff) > 0.005 ? "warn" : "ok"}>{Math.abs(diff) < 0.005 ? tx.raw("k828") : tx("k831", { p0: String(diff < 0 ? tx.raw("k829") : tx.raw("k830")), p1: String(baht(Math.abs(diff))) })}</Notice>
        )}
        <Field label={tx.raw("k832")} required={countedValue === null}>
          <input className={field} value={note} onChange={(e) => setNote(e.target.value)} placeholder={tx.raw("k833")} />
        </Field>
        {error && <Notice tone="danger">{errorText(error)}</Notice>}
      </div>
    </Modal>
  );
}

/* ───────────── + รับเงินเข้า (ผู้ถือ) ───────────── */

// ค่าที่บันทึกยังเป็นไทยเสมอ แปลเฉพาะที่แสดง
const INCOME_EN: Record<string, string> = { "ขายของเก่า / เศษวัสดุ": "Sale of scrap / used items", "แขกจ่ายค่าเสียหาย": "Guest paid damages", "แขกจ่ายค่าบริการเพิ่ม": "Guest paid for extra service", "เงินคืนจากร้าน": "Refund from a shop", "อื่น ๆ": "Other" };
const INCOME_SOURCES = ["ขายของเก่า / เศษวัสดุ", "แขกจ่ายค่าเสียหาย", "แขกจ่ายค่าบริการเพิ่ม", "เงินคืนจากร้าน", "อื่น ๆ"] as const;

function IncomeModal({ holder, today, onClose }: { holder: PettyHolderView; today: string; onClose: () => void }) {
  const tx = useTranslations("req");
  const { busy, error, run } = useSave(onClose);
  const [amount, setAmount] = useState("");
  const [source, setSource] = useState<string>("");
  const [note, setNote] = useState("");
  const [files, setFiles] = useState<UploadedFile[]>([]);
  const value = parseMoney(amount);
  return (
    <Modal
      title={tx.raw("k834")}
      onClose={onClose}
      actions={<SaveButtons busy={busy} disabled={!(Number.isFinite(value) && value > 0 && source)} label={Number.isFinite(value) && value > 0 ? tx("k835", { p0: String(baht(value)) }) : tx.raw("k836")} onClose={onClose} onSave={() => run(() => addPettyIncomeAction({ amount: value, source, note, attachments: files }))} />}
    >
      <div className="flex flex-col gap-3">
        <Explain>{tx.raw("k837")}{baht(holder.balance)}</Explain>
        <Field label={tx.raw("k838")} required>
          <select className={field} value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="">{tx.raw("k839")}</option>
            {INCOME_SOURCES.map((s) => (
              <option key={s} value={s}>{tx.raw("lang") === "en" ? INCOME_EN[s] : s}</option>
            ))}
          </select>
        </Field>
        <Field label={tx.raw("k840")} required>
          <input inputMode="decimal" className={field} value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <Field label={tx.raw("k841")}>
          <input className={field} value={note} onChange={(e) => setNote(e.target.value)} placeholder={tx.raw("k842")} />
        </Field>
        <FilePicker role="evidence" files={files} onChange={setFiles} label={tx.raw("k843")} today={today} />
        {error && <Notice tone="danger">{errorText(error)}</Notice>}
      </div>
    </Modal>
  );
}

/* ───────────── + เติมเงินให้ (HR/CEO → คนอื่น) ───────────── */

function TopUpModal({ holder, today, onClose }: { holder: PettyHolderView; today: string; onClose: () => void }) {
  const tx = useTranslations("req");
  const { busy, error, run } = useSave(onClose);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [files, setFiles] = useState<UploadedFile[]>([]);
  const value = parseMoney(amount);
  return (
    <Modal
      title={tx("k844", { p0: String(holder.name) })}
      onClose={onClose}
      actions={
        <SaveButtons
          busy={busy}
          disabled={!(Number.isFinite(value) && value > 0 && files.length > 0)}
          label={tx.raw("k845")}
          onClose={onClose}
          onSave={() => run(() => addPettyEntryAction({ holderUserId: holder.userId, kind: "top_up", amount: value, note, attachments: files }))}
        />
      }
    >
      <div className="flex flex-col gap-3">
        <Explain>{tx.raw("k846")}{holder.name}{tx.raw("k847")}{baht(holder.balance)}</Explain>
        <Field label={tx.raw("k848")} required>
          <input inputMode="decimal" className={field} value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        {Number.isFinite(value) && value > 0 && <span className="-mt-1 text-xs text-(--ink-soft)">{tx.raw("k849")}{baht(holder.balance + value)}</span>}
        <Field label={tx.raw("k850")}>
          <input className={field} value={note} onChange={(e) => setNote(e.target.value)} placeholder={tx.raw("k851")} />
        </Field>
        <FilePicker role="slip" files={files} onChange={setFiles} label={tx.raw("k852")} hint={tx.raw("k853")} today={today} />
        {error && <Notice tone="danger">{errorText(error)}</Notice>}
      </div>
    </Modal>
  );
}

/* ───────────── นับเงินไม่ตรง ───────────── */

function AdjustModal({ holder, onClose }: { holder: PettyHolderView; onClose: () => void }) {
  const tx = useTranslations("req");
  const { busy, error, run } = useSave(onClose);
  const [counted, setCounted] = useState("");
  const [note, setNote] = useState("");
  const c = parseMoney(counted);
  const delta = Number.isFinite(c) ? Math.round((c - holder.balance) * 100) / 100 : NaN;
  const same = Number.isFinite(delta) && Math.abs(delta) < 0.005;
  return (
    <Modal
      title={tx("k854", { p0: String(holder.name) })}
      onClose={onClose}
      actions={
        <SaveButtons
          busy={busy}
          disabled={!Number.isFinite(delta) || same || !note.trim()}
          label={tx.raw("k855")}
          onClose={onClose}
          onSave={() => run(() => addPettyEntryAction({ holderUserId: holder.userId, kind: "adjust", amount: delta, note, attachments: [] }))}
        />
      }
    >
      <div className="flex flex-col gap-3">
        <Explain>{tx.raw("k856")}{baht(holder.balance)}</Explain>
        <Field label={tx.raw("k857")} required>
          <input inputMode="decimal" className={field} value={counted} onChange={(e) => setCounted(e.target.value)} />
        </Field>
        {Number.isFinite(delta) && (
          <span className={`-mt-1 text-xs ${same ? "text-(--ink-soft)" : "font-medium text-amber-700"}`}>
            {same ? tx.raw("k858") : tx("k861", { p0: String(delta > 0 ? tx.raw("k859") : tx.raw("k860")), p1: String(baht(Math.abs(delta))) })}
          </span>
        )}
        <Field label={tx.raw("k862")} required>
          <input className={field} value={note} onChange={(e) => setNote(e.target.value)} placeholder={tx.raw("k863")} />
        </Field>
        {error && <Notice tone="danger">{errorText(error)}</Notice>}
      </div>
    </Modal>
  );
}

/* ───────────── คำขอเติมเงินที่รออยู่ ───────────── */

export function PendingTopupRow({ item, canDecide, isMine, waitingFor, today }: { item: PettyTopupItem; canDecide: boolean; isMine: boolean; waitingFor: string; today: string }) {
  const tx = useTranslations("req");
  const [open, setOpen] = useState<"approve" | "reject" | null>(null);
  const { busy, error, run } = useSave(() => setOpen(null));
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
      <div className="min-w-0 text-sm">
        <div>
          <span className="font-semibold text-(--ink)">{item.holderName}</span>{tx.raw("k864")}<span className="font-bold tabular-nums">{baht(item.amount)}</span>
        </div>
        <div className="text-xs text-(--ink-soft)">
          {thaiDateTime(item.at, tx.raw("lang") === "en")} · {item.note} · <span className="font-medium">{tx.raw("k865")}{waitingFor}{tx.raw("k866")}</span>
        </div>
        <div className="mt-1.5 max-w-md"><TopupBasis item={item} /></div>
        {error && !open && <div className="mt-1 text-xs text-red-700">{errorText(error)}</div>}
      </div>
      <div className="flex gap-2">
        {canDecide && (
          <>
            <button type="button" className="h-9 rounded-(--radius) border border-(--line) px-3 text-sm text-(--ink) hover:bg-(--bg-soft)" onClick={() => setOpen("reject")}>{tx.raw("k867")}</button>
            <button type="button" className="h-9 rounded-(--radius) bg-(--app) px-3 text-sm font-semibold text-white hover:brightness-95" onClick={() => setOpen("approve")}>{tx.raw("k868")}</button>
          </>
        )}
        {isMine && (
          <button type="button" disabled={busy} className="h-9 rounded-(--radius) border border-(--line) px-3 text-sm text-red-700 hover:bg-(--bg-soft) disabled:opacity-50" onClick={() => run(() => cancelPettyTopupAction({ id: item.id }))}>{tx.raw("k869")}</button>
        )}
      </div>
      {open === "approve" && <ApproveTopupModal item={item} today={today} onClose={() => setOpen(null)} />}
      {open === "reject" && <RejectTopupModal item={item} onClose={() => setOpen(null)} />}
    </li>
  );
}

function ApproveTopupModal({ item, today, onClose }: { item: PettyTopupItem; today: string; onClose: () => void }) {
  const tx = useTranslations("req");
  const { busy, error, run } = useSave(onClose);
  const [method, setMethod] = useState<"transfer" | "cash">("transfer");
  const [note, setNote] = useState("");
  const [files, setFiles] = useState<UploadedFile[]>([]);
  return (
    <Modal
      title={tx("k870", { p0: String(baht(item.amount)), p1: String(item.holderName) })}
      onClose={onClose}
      actions={<SaveButtons busy={busy} disabled={files.length === 0} label={tx.raw("k871")} onClose={onClose} onSave={() => run(() => decidePettyTopupAction({ id: item.id, outcome: "approve", method, note, attachments: files }))} />}
    >
      <div className="flex flex-col gap-3">
        <Explain>{tx.raw("k872")}{item.holderName}{tx.raw("k873")}{baht(item.amount)}{tx.raw("k874")}</Explain>
        <div className="text-sm">
          <span className="text-(--ink-soft)">{tx.raw("k875")}</span> {item.note}
        </div>
        <TopupBasis item={item} />
        {item.counted !== null && item.counted !== undefined && item.balanceAtRequest !== null && item.balanceAtRequest !== undefined && Math.abs(item.counted - item.balanceAtRequest) > 0.005 && (
          <Notice tone="warn">{tx.raw("k876")}</Notice>
        )}
        <div role="group" aria-labelledby="topup-method" className="flex flex-col gap-1.5 text-sm">
          <span id="topup-method" className="font-semibold text-(--ink)">{tx.raw("k877")}<span className="font-normal text-red-700">*</span>
          </span>
          <div className="flex gap-2">
            {(["transfer", "cash"] as const).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={method === m}
                onClick={() => setMethod(m)}
                className={`h-10 flex-1 rounded-(--radius) text-sm ${method === m ? "bg-(--brand-navy) font-semibold text-white" : "border border-(--line) text-(--ink)"}`}
              >
                {m === "transfer" ? tx.raw("k878") : tx.raw("k879")}
              </button>
            ))}
          </div>
        </div>
        <FilePicker role="slip" files={files} onChange={setFiles} label={method === "transfer" ? tx.raw("k880") : tx.raw("k881")} hint={tx.raw("k882")} today={today} />
        <Field label={tx.raw("k883")}>
          <input className={field} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        {error && <Notice tone="danger">{errorText(error)}</Notice>}
      </div>
    </Modal>
  );
}

function RejectTopupModal({ item, onClose }: { item: PettyTopupItem; onClose: () => void }) {
  const tx = useTranslations("req");
  const { busy, error, run } = useSave(onClose);
  const [note, setNote] = useState("");
  return (
    <Modal
      title={tx("k884", { p0: String(item.holderName) })}
      onClose={onClose}
      actions={<SaveButtons busy={busy} disabled={!note.trim()} label={tx.raw("k885")} onClose={onClose} onSave={() => run(() => decidePettyTopupAction({ id: item.id, outcome: "reject", method: "transfer", note, attachments: [] }))} />}
    >
      <div className="flex flex-col gap-3">
        <Explain>{item.holderName}{tx.raw("k886")}</Explain>
        <Field label={tx.raw("k887")} required>
          <input className={field} value={note} onChange={(e) => setNote(e.target.value)} placeholder={tx.raw("k888")} />
        </Field>
        {error && <Notice tone="danger">{errorText(error)}</Notice>}
      </div>
    </Modal>
  );
}

/* ───────────── ยกเลิกรายการในประวัติ ───────────── */

export function VoidPettyButton({ id }: { id: string }) {
  const tx = useTranslations("req");
  const router = useRouter();
  const [busy, start] = useTransition();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  if (!open) return <button type="button" className="text-xs text-red-700 hover:underline" onClick={() => setOpen(true)}>{tx.raw("k889")}</button>;
  return (
    <div className="mt-1 flex flex-wrap items-center gap-2">
      <input className="h-9 flex-1 rounded-(--radius) border border-(--line) px-2 text-sm" placeholder={tx.raw("k890")} value={reason} onChange={(e) => setReason(e.target.value)} aria-label={tx.raw("k891")} autoFocus />
      <button
        type="button"
        disabled={busy || !reason.trim()}
        className="h-9 rounded-(--radius) border border-red-200 px-3 text-sm font-semibold text-red-800 disabled:opacity-50"
        onClick={() =>
          start(async () => {
            const res = await voidPettyEntryAction({ id, reason });
            if (!res.ok) setError(res.error);
            else router.refresh();
          })
        }
      >{tx.raw("k892")}</button>
      {error && <span className="w-full text-xs text-red-700">{errorText(error)}</span>}
    </div>
  );
}

/**
 * ตรวจ "ซื้อของเอง" ที่จ่ายจากเงินสดย่อยไปก่อน (ผู้ใช้ 8/11/2569) — ผ่าน / ไม่ผ่าน (ต้องมีเหตุผล)
 * ไม่ผ่าน = เงินขาด ค้างคืน · HR กด "ได้เงินคืนแล้ว" เมื่อผู้ถือคืนเงินเข้ากองแล้ว
 */
export function ReviewSpendButtons({ id }: { id: string }) {
  const tx = useTranslations("req");
  const router = useRouter();
  const [busy, start] = useTransition();
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const go = (outcome: "approve" | "reject") =>
    start(async () => {
      setError(null);
      const res = await reviewPettySpendAction({ id, outcome, note });
      if (!res.ok) setError(res.error);
      else router.refresh();
    });
  return (
    <div className="mt-2 flex flex-col gap-2">
      {!rejecting ? (
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy} onClick={() => go("approve")} className="inline-flex h-9 items-center gap-1.5 rounded-(--radius) bg-(--brand-navy,#1b2537) px-4 text-sm font-semibold text-white disabled:opacity-50">
            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}{tx.raw("k893")}</button>
          <button type="button" disabled={busy} onClick={() => setRejecting(true)} className="h-9 rounded-(--radius) border border-red-200 px-4 text-sm font-semibold text-red-800 disabled:opacity-50">{tx.raw("k894")}</button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <input className="h-9 min-w-48 flex-1 rounded-(--radius) border border-(--line) px-2 text-sm" placeholder={tx.raw("k895")} value={note} onChange={(e) => setNote(e.target.value)} aria-label={tx.raw("k896")} autoFocus />
          <button type="button" disabled={busy || !note.trim()} onClick={() => go("reject")} className="h-9 rounded-(--radius) border border-red-200 bg-red-50 px-3 text-sm font-semibold text-red-800 disabled:opacity-50">{tx.raw("k897")}</button>
          <button type="button" disabled={busy} onClick={() => setRejecting(false)} className="h-9 px-2 text-sm text-(--ink-soft)">{tx.raw("k898")}</button>
        </div>
      )}
      {error && <span className="text-xs text-red-700">{errorText(error)}</span>}
    </div>
  );
}

/** เงินขาดจากรายการที่ไม่ผ่าน — ผู้ถือคืนเงินเข้ากองแล้ว HR กดปิด (ยกเลิกรายการ = ยอดในมือกลับมา) */
export function MoneyBackButton({ id }: { id: string }) {
  const tx = useTranslations("req");
  const router = useRouter();
  const [busy, start] = useTransition();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className="mt-2 h-9 rounded-(--radius) border border-(--line) px-3 text-sm font-semibold text-(--ink) hover:bg-(--bg-soft)">{tx.raw("k899")}</button>
    );
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <input className="h-9 min-w-48 flex-1 rounded-(--radius) border border-(--line) px-2 text-sm" placeholder={tx.raw("k900")} value={note} onChange={(e) => setNote(e.target.value)} aria-label={tx.raw("k901")} autoFocus />
      <button
        type="button"
        disabled={busy}
        className="h-9 rounded-(--radius) bg-(--brand-navy,#1b2537) px-3 text-sm font-semibold text-white disabled:opacity-50"
        onClick={() =>
          start(async () => {
            const res = await voidPettyEntryAction({ id, reason: tx("k902", { p0: String(note.trim() ? ` · ${note.trim()}` : "") }) });
            if (!res.ok) setError(res.error);
            else router.refresh();
          })
        }
      >{tx.raw("k903")}</button>
      <button type="button" disabled={busy} onClick={() => setOpen(false)} className="h-9 px-2 text-sm text-(--ink-soft)">{tx.raw("k904")}</button>
      {error && <span className="w-full text-xs text-red-700">{errorText(error)}</span>}
    </div>
  );
}

/** เงินขาดที่เรียกคืนไม่ได้ — CEO กดให้บริษัทรับเป็นค่าใช้จ่าย (ต้องมีเหตุผล) */
export function WriteOffButton({ id }: { id: string }) {
  const tx = useTranslations("req");
  const router = useRouter();
  const [busy, start] = useTransition();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className="mt-2 h-9 rounded-(--radius) border border-(--line) px-3 text-sm text-(--ink-soft) hover:bg-(--bg-soft)">{tx.raw("k905")}</button>
    );
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <input className="h-9 min-w-48 flex-1 rounded-(--radius) border border-(--line) px-2 text-sm" placeholder={tx.raw("k906")} value={reason} onChange={(e) => setReason(e.target.value)} aria-label={tx.raw("k907")} autoFocus />
      <button
        type="button"
        disabled={busy || !reason.trim()}
        className="h-9 rounded-(--radius) border border-(--line) bg-(--bg-soft) px-3 text-sm font-semibold text-(--ink) disabled:opacity-50"
        onClick={() =>
          start(async () => {
            const res = await writeOffPettyShortageAction({ id, reason });
            if (!res.ok) setError(res.error);
            else router.refresh();
          })
        }
      >{tx.raw("k908")}</button>
      <button type="button" disabled={busy} onClick={() => setOpen(false)} className="h-9 px-2 text-sm text-(--ink-soft)">{tx.raw("k909")}</button>
      {error && <span className="w-full text-xs text-red-700">{errorText(error)}</span>}
    </div>
  );
}
