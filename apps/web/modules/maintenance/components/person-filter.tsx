"use client";

import { UserRound } from "lucide-react";
import { useTranslations } from "next-intl";

/** ค่าพิเศษของตัวกรอง: งานที่ยังไม่ได้มอบหมายให้ใคร */
export const UNASSIGNED = "__unassigned__";
/** ค่าพิเศษ: งานที่ฉันได้รับมอบหมาย */
export const ASSIGNED_TO_ME = "__to_me__";
/** ค่าพิเศษ: งานที่ฉันมอบหมายให้คนอื่น */
export const ASSIGNED_BY_ME = "__by_me__";

/**
 * กรองตามคน (ผู้รับผิดชอบ) — ใช้ทั้งกระดานใบงานและกระดาน PR/PO
 *
 * เป็น <select> ไม่ใช่ชิปทีละคน: คนในทีมมีเป็นสิบ ชิปจะกินแถวเพิ่มอีกหนึ่งถึงสองแถวเหนือกระดาน
 * ซึ่งแถวบ้าน/หมวดก็ใช้ที่ไปสองแถวแล้ว · แสดงเฉพาะคนที่มีงานบนกระดานนี้จริง
 */
export function PersonFilter({
  label,
  value,
  onChange,
  people,
  showUnassigned = false,
  showMine = false,
  showPeople = true,
  compact = false,
}: {
  /** เช่น "ผู้รับผิดชอบ" */
  label: string;
  /** null = ทุกคน */
  value: string | null;
  onChange: (value: string | null) => void;
  people: { id: string; name: string }[];
  showUnassigned?: boolean;
  /** แสดงตัวเลือกด่วน "ได้รับมอบหมาย (ฉัน)" / "ฉันมอบหมาย" ไว้บนสุด */
  showMine?: boolean;
  /**
   * false = ไม่มีรายชื่อรายคน เหลือแค่ "ของฉัน" — สำหรับพนักงานทั่วไป (ไม่ใช่ผู้ดูแล/เห็นทั้งบริษัท)
   * เลือกดูงานของคนอื่นทีละคนเป็นมุมมองของหัวหน้า พนักงานต้องการแค่ "ของฉัน" กับ "ฉันมอบหมาย"
   */
  showPeople?: boolean;
  /** มือถือ: แถบหัวแคบ ย่อช่องและตัดคำนำหน้า "ผู้รับผิดชอบ:" */
  compact?: boolean;
}) {
  const tx = useTranslations("maint");
  const active = value !== null;
  return (
    <label
      className={`inline-flex h-8 items-center gap-1.5 rounded-[10px] border px-2.5 text-[13px] ${compact ? "min-w-0" : "shrink-0"}`}
      style={{
        backgroundColor: active ? "var(--app-soft)" : "var(--bg)",
        borderColor: "var(--line)",
        color: "#365B55",
      }}
    >
      <UserRound className="h-3.5 w-3.5 shrink-0" />
      <span className="sr-only">{label}</span>
      <select
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value === "" ? null : e.target.value)}
        aria-label={label}
        className={`${compact ? "min-w-0 max-w-[5.5rem] truncate" : "max-w-[14rem]"} cursor-pointer bg-transparent outline-none`}
      >
        <option value="">{compact ? tx.raw("k36") : tx("k37", { p0: String(label) })}</option>
        {showMine && (
          <optgroup label={tx.raw("k38")}>
            <option value={ASSIGNED_TO_ME}>{tx.raw("k39")}</option>
            <option value={ASSIGNED_BY_ME}>{tx.raw("k40")}</option>
          </optgroup>
        )}
        {showPeople && (
          <optgroup label={tx.raw("k41")}>
            {showUnassigned && <option value={UNASSIGNED}>{tx.raw("k42")}</option>}
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </optgroup>
        )}
      </select>
    </label>
  );
}
