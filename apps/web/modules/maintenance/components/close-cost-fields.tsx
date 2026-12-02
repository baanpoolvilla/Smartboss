"use client";

import { useState } from "react";
import { MinusCircle, Plus, Receipt } from "lucide-react";
import { lineTotal, readSettleLines, type CloseMode } from "@/modules/maintenance/lib/closer-settle";
import { QuickExpenseFields } from "./quick-expense-fields";

const EMPTY = { name: "", qty: "1", price: "", houseId: "" };
const input = "h-10 min-w-0 rounded-(--radius) border border-(--line) bg-(--bg) px-3 text-sm text-(--ink)";

/** ปิดงาน: เลือก 1 ใน 3 — ไม่มีค่าใช้จ่าย / รู้ราคาแล้ว (ไม่ต้องไปผู้บันทึก) / ยังไม่รู้ราคา (ทางเดิม) */
export function CloseCostFields({
  workOrderId,
  houses,
  laterText,
  review,
  onValidChange,
}: {
  workOrderId: string;
  houses: { id: string; name: string }[];
  laterText: string;
  /** ใบนี้ต้องตรวจ ผ่าน/ไม่ผ่าน ก่อน */
  review: boolean;
  onValidChange: (ok: boolean) => void;
}) {
  const [mode, setMode] = useState<CloseMode | "">("");
  const [rows, setRows] = useState([EMPTY]);
  const [file, setFile] = useState("");
  const check = (next: typeof rows) => "lines" in readSettleLines(next, houses.map((h) => h.id));
  const pick = (m: CloseMode) => {
    setMode(m);
    setFile("");
    onValidChange(m === "none" || (m === "price" && check(rows)));
  };
  const change = (next: typeof rows) => {
    setRows(next);
    onValidChange(check(next));
  };
  const set = (i: number, patch: Partial<typeof EMPTY>) => change(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const total = rows.reduce((n, r) => n + (lineTotal(r.qty, r.price) ?? 0), 0);

  const choices: [CloseMode, string, string][] = [
    ["none", "ไม่มีค่าใช้จ่าย", review ? "ตรวจผ่านแล้วจบเลย" : "กดยืนยันแล้วจบเลย"],
    ["price", "รู้ราคาแล้ว", review ? "ใส่ราคา ตรวจผ่านแล้วจบเลย" : "ใส่ราคาแล้วจบเลย"],
    ["later", "ยังไม่รู้ราคา", laterText],
  ];

  return (
    <div className="flex flex-col gap-3" data-testid="close-cost">
      <p className="text-sm font-bold text-(--ink)">งานนี้มีค่าใช้จ่ายไหม *</p>
      <div className="grid gap-2 sm:grid-cols-3">
        {choices.map(([m, label, hint]) => (
          <label
            key={m}
            className={`flex cursor-pointer items-start gap-2 rounded-(--radius) border p-3 ${mode === m ? "border-(--brand-navy) ring-1 ring-(--brand-navy)" : "border-(--line)"}`}
          >
            <input type="radio" name="closeMode" value={m} checked={mode === m} onChange={() => pick(m)} className="mt-1 h-4 w-4 shrink-0" />
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-(--ink)">{label}</span>
              <span className="block text-xs text-(--ink-soft)">{hint}</span>
            </span>
          </label>
        ))}
      </div>

      {mode === "price" && (
        <div className="flex flex-col gap-2 rounded-(--radius) border border-(--line) p-3" data-testid="close-price">
          <p className="text-xs text-(--ink-soft)">เช่น ล้างแอร์ จำนวน 10 ราคาต่อหน่วย 400 รวม 4,000 บาท · รู้แค่ยอดรวม ใส่จำนวน 1</p>
          {rows.map((r, i) => (
            <div key={i} className="flex flex-col gap-2 border-b border-(--line) pb-2">
              <div className="flex items-center gap-2">
                <input name="settleName" value={r.name} maxLength={200} onChange={(e) => set(i, { name: e.target.value })} placeholder="จ่ายค่าอะไร เช่น ล้างแอร์" aria-label={`รายการที่ ${i + 1}`} className={`${input} flex-1`} />
                {rows.length > 1 && (
                  <button type="button" aria-label="ลบรายการ" onClick={() => change(rows.filter((_, j) => j !== i))} className="text-[#DC2626]">
                    <MinusCircle className="h-5 w-5" />
                  </button>
                )}
              </div>
              {houses.length > 1 && (
                <select name="settleHouse" value={r.houseId} onChange={(e) => set(i, { houseId: e.target.value })} aria-label="บ้าน" className={input}>
                  <option value="">เลือกบ้านที่จ่าย</option>
                  {houses.map((h) => (
                    <option key={h.id} value={h.id}>{h.name}</option>
                  ))}
                </select>
              )}
              <div className="flex items-center gap-2 text-sm text-(--ink)">
                <input name="settleQty" value={r.qty} inputMode="decimal" onChange={(e) => set(i, { qty: e.target.value })} aria-label="จำนวน" placeholder="จำนวน" className={`${input} w-16`} />
                ×
                <input name="settlePrice" value={r.price} inputMode="decimal" onChange={(e) => set(i, { price: e.target.value })} aria-label="ราคาต่อหน่วย" placeholder="ราคาต่อหน่วย" className={`${input} flex-1`} />
                <span className="shrink-0 font-semibold">= ฿{(lineTotal(r.qty, r.price) ?? 0).toLocaleString()}</span>
              </div>
            </div>
          ))}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button type="button" onClick={() => change([...rows, EMPTY])} className="inline-flex items-center gap-1 text-sm text-[#0F766E]">
              <Plus className="h-4 w-4" /> เพิ่มรายการ
            </button>
            <span className="text-sm font-bold text-(--ink)">รวม ฿{total.toLocaleString()}</span>
          </div>
          <label className="inline-flex w-fit cursor-pointer items-center gap-2 rounded-(--radius) border border-[#0D9488] px-3 py-2 text-sm text-[#0F766E]">
            <Receipt className="h-4 w-4" /> {file ? "เปลี่ยนรูปใบเสร็จ" : "แนบรูปใบเสร็จ (ถ้ามี)"}
            <input type="file" name="expenseReceipt" accept="image/*" className="hidden" onChange={(e) => setFile(e.target.files?.[0]?.name ?? "")} />
          </label>
          {file && <p className="truncate text-xs text-(--ink-soft)">{file}</p>}
          <p className="text-xs text-amber-700">{review ? "ตรวจผ่านแล้ว ยอดนี้ลงเป็นค่าใช้จ่ายให้เลย ดูตัวเลขก่อนกด" : "กดยืนยันแล้ว ยอดนี้ลงเป็นค่าใช้จ่ายทันที ดูตัวเลขก่อนกด"}</p>
        </div>
      )}
      {mode === "later" && <QuickExpenseFields workOrderId={workOrderId} onValidChange={onValidChange} hideNone />}
    </div>
  );
}
