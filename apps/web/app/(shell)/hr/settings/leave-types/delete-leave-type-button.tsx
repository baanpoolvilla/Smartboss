"use client";

import { useState, useTransition } from "react";
import { Button } from "@smartboss/ui/components/button";
import { inputClass } from "@/modules/hr/components/ui";
import { deleteLeaveTypeAction } from "../../actions";
import { useHrUiTx } from "@/lib/area-tx/hr-ui";
import { errorText } from "@/lib/error-text";

/**
 * ลบประเภทการลาออกจากรายการ — ถามยืนยันในที่เดิมก่อน เพราะกดแล้วพนักงานเลือกประเภทนี้ไม่ได้ทันที
 *
 * เลือกได้ว่าใบที่ลงไว้แล้วจะ "คงประเภทเดิม" หรือ "ย้ายไปประเภทอื่น" — อย่างหลังใช้รวมประเภทที่สร้างซ้ำกัน
 * (เช่น "วันหยุดประจำเดือน" กับ "Day-Off" ซึ่งคืออันเดียวกัน: ย้ายแล้วปฏิทินและโควตารายเดือนนับรวมเป็นประเภทเดียว)
 */
export function DeleteLeaveTypeButton({
  id,
  name,
  others,
}: {
  id: string;
  name: string;
  /** ประเภทอื่นที่ยังใช้งาน — ปลายทางให้ย้ายใบไป */
  others: { id: string; name: string }[];
}) {
  const tx = useHrUiTx();
  const [confirming, setConfirming] = useState(false);
  const [mergeInto, setMergeInto] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();

  if (!confirming) {
    return (
      <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-xs text-(--danger)" onClick={() => setConfirming(true)}>{tx.raw("k157")}</Button>
    );
  }
  return (
    <span className="flex basis-full flex-wrap items-center gap-1.5 rounded-(--radius) border border-(--line) bg-(--bg-soft) px-2 py-1.5 text-xs">
      <span className="text-(--ink)">{tx.raw("k158")}{name}{tx.raw("k159")}</span>
      <select value={mergeInto} onChange={(e) => setMergeInto(e.target.value)} className={`${inputClass} h-7 w-auto text-xs`} aria-label={tx.raw("k160")}>
        <option value="">{tx.raw("k161")}{name}{tx.raw("k162")}</option>
        {others.map((o) => (
          <option key={o.id} value={o.id}>{tx.raw("k163")}{o.name}”
          </option>
        ))}
      </select>
      <Button
        type="button"
        size="sm"
        variant="danger"
        className="h-7 px-2 text-xs"
        disabled={busy}
        onClick={() =>
          start(async () => {
            const result = await deleteLeaveTypeAction(id, mergeInto || null);
            if (result.error) setError(result.error);
          })
        }
      >
        {busy ? tx.raw("k164") : tx.raw("k165")}
      </Button>
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="h-7 px-2 text-xs"
        disabled={busy}
        onClick={() => {
          setConfirming(false);
          setError(null);
        }}
      >{tx.raw("k8")}</Button>
      {error && <span className="basis-full text-(--danger)">{errorText(error)}</span>}
    </span>
  );
}

/**
 * ประเภทที่ลบไปแล้วแต่ยังมีใบค้างอยู่ (ตอนลบเลือก "คงชื่อเดิม") — ย้ายใบที่เหลือไปประเภทอื่นทีหลัง
 * ย้ายแล้วชิปของประเภทนี้จะหายจากปฏิทินทีม เพราะไม่มีรายการเหลือใต้ชื่อนี้
 */
export function MoveLeftoverEntries({
  id,
  name,
  count,
  others,
}: {
  id: string;
  name: string;
  count: number;
  others: { id: string; name: string }[];
}) {
  const tx = useHrUiTx();
  const [target, setTarget] = useState(others[0]?.id ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  return (
    <span className="flex flex-wrap items-center gap-1.5 text-xs">
      <span className="text-(--ink)">
        “{name}” <span className="text-(--ink-soft)">{tx.raw("k166")}{count}{tx.raw("k167")}</span>
      </span>
      <select value={target} onChange={(e) => setTarget(e.target.value)} className={`${inputClass} h-7 w-auto text-xs`} aria-label={tx("k168", { p0: String(name) })}>
        {others.map((o) => (
          <option key={o.id} value={o.id}>{tx.raw("k163")}{o.name}”
          </option>
        ))}
      </select>
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="h-7 px-2 text-xs"
        disabled={busy || !target}
        onClick={() =>
          start(async () => {
            const result = await deleteLeaveTypeAction(id, target);
            if (result.error) setError(result.error);
          })
        }
      >
        {busy ? tx.raw("k169") : tx.raw("k170")}
      </Button>
      {error && <span className="basis-full text-(--danger)">{errorText(error)}</span>}
    </span>
  );
}
