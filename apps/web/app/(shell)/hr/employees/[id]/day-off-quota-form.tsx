"use client";

import { useActionState } from "react";
import { Button } from "@smartboss/ui/components/button";
import { Field, inputClass } from "@/modules/hr/components/ui";
import { setDayOffQuotaAction, type QuotaState } from "../../actions";
import type { DayOffQuotaSource } from "@/lib/day-off-quota";
import { useTranslations } from "next-intl";
import { errorText } from "@/lib/error-text";

const EMPTY: QuotaState = {};

/**
 * วันหยุดตามสิทธิ์ของคนนี้ในเดือนที่กำลังดู — หนึ่งฟอร์มต่อหนึ่งประเภทวันหยุด (Day-Off, หยุดชดเชย ฯลฯ)
 *
 * แก้เดือนไหน = มีผลตั้งแต่เดือนนั้นเป็นต้นไปจนกว่าจะแก้อีก · ไม่เคยแก้ = วัน/เดือน ของประเภทนั้น (ตั้งที่ ตั้งค่า › ประเภทการลา)
 * ช่องเดียว ใส่จำนวนวันที่ได้ตรง ๆ (เดือนนี้ให้ 7 ก็ใส่ 7 · ให้ 4 ก็ใส่ 4)
 *
 * เดิมมีสองช่อง "ค่าประจำทุกเดือน" กับ "ทับเฉพาะเดือน" และเป็นเลขเดียวของทุกประเภท — ค่าประจำย้อนไปมีผลกับ
 * เดือนเก่าด้วย และบริษัทที่มีวันหยุดตามสิทธิ์สองประเภทตั้งแยกกันไม่ได้ ("เอาเป็นเดือน ๆ ไป" /
 * "วันหยุดรูปแบบนี้คนนี้ได้กี่วัน") จึงเหลือช่องรายเดือนช่องเดียวต่อประเภท
 */
export function DayOffQuotaForm({
  employmentId,
  month,
  leaveTypeId,
  typeName,
  days,
  source,
  typeDefault,
  used,
  note,
  fromMonth,
}: {
  employmentId: string;
  /** "YYYY-MM" — เดือนที่การ์ดนี้กำลังตั้งค่าอยู่ */
  month: string;
  leaveTypeId: string;
  typeName: string;
  /** จำนวนวันที่ใช้จริงของเดือนนี้ */
  days: number;
  source: DayOffQuotaSource;
  /** วัน/เดือน ของประเภท · 0 = ไม่จำกัด */
  typeDefault: number;
  /** ลงไว้แล้วกี่วันในเดือนนี้ (รวมที่พนักงานลงเอง) */
  used: number;
  note: string;
  /** เดือนที่ตั้งเลขนี้ไว้ — ไม่ใช่เดือนนี้ = ยกมาจากเดือนก่อน */
  fromMonth: string | null;
}) {
  const tx = useTranslations("people.ui");
  const [state, formAction, pending] = useActionState(setDayOffQuotaAction, EMPTY);
  const edited = source !== "type";
  const unlimited = !edited && typeDefault === 0;
  const defaultLabel = typeDefault === 0 ? tx.raw("k565") : tx("k566", { p0: String(typeDefault) });

  return (
    <form
      action={formAction}
      data-save-toast="off"
      // key = ค่าปัจจุบันของเดือน — บันทึก/ล้างแล้วช่องต้องกลับมาแสดงค่าจริงล่าสุด ไม่ค้างค่าที่พิมพ์ไว้
      key={`${month}:${source}:${days}:${fromMonth}`}
      className="flex flex-col gap-3 rounded-(--radius) border border-(--line) p-3"
    >
      <input type="hidden" name="employment_id" value={employmentId} />
      <input type="hidden" name="month" value={month} />
      <input type="hidden" name="leave_type_id" value={leaveTypeId} />
      <input type="hidden" name="scope" value="month" />
      <p className="text-sm">
        <strong>{typeName}</strong>{" "}
        <span className="text-(--ink-soft)">{tx.raw("k567")}{used}{tx.raw("k568")}{unlimited ? "" : tx("k569", { p0: String(days) })}
        </span>
      </p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field
          label={tx("k570", { p0: String(typeName), p1: String(month) })}
          hint={
            source === "month"
              ? fromMonth === month
                ? tx.raw("k571")
                : tx("k572", { p0: String(fromMonth) })
              : source === "legacy"
                ? tx("k573", { p0: String(defaultLabel) })
                : tx("k574", { p0: String(defaultLabel) })
          }
        >
          <input
            name="month_days"
            type="number"
            min={0}
            max={31}
            step={1}
            inputMode="numeric"
            required
            defaultValue={unlimited ? "" : String(days)}
            placeholder={unlimited ? tx.raw("k565") : undefined}
            className={inputClass}
          />
        </Field>
        <Field label={tx.raw("k245")} hint={tx.raw("k575")}>
          <input name="note" maxLength={200} defaultValue={source === "month" && fromMonth === month ? note : ""} className={inputClass} />
        </Field>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? tx.raw("k576") : tx.raw("k577")}
        </Button>
        {edited && (
          <Button type="submit" name="reset" value="1" formNoValidate variant="outline" disabled={pending}>{tx.raw("k578")}{defaultLabel})
          </Button>
        )}
      </div>
      {state.error && <p className="text-sm text-(--danger)">{errorText(state.error)}</p>}
      {state.ok && (
        <p className="text-sm text-(--ink-soft)">
          {state.cleared
            ? tx("k579", { p0: String(defaultLabel) })
            : tx("k580", { p0: String(typeName), p1: String(state.daysPerMonth) })}
        </p>
      )}
    </form>
  );
}

/** คนที่เคยตั้ง "ค่าประจำ" ไว้ในระบบเดิม — ค่านั้นยังใช้กับเดือนที่ไม่ได้แก้อยู่ จนกว่าจะล้าง */
export function LegacyStandingNotice({ employmentId, standing }: { employmentId: string; standing: number }) {
  const tx = useTranslations("people.ui");
  const [state, formAction, pending] = useActionState(setDayOffQuotaAction, EMPTY);
  return (
    <form action={formAction} data-save-toast="off" className="flex flex-wrap items-center gap-2 text-xs text-(--ink-soft)">
      <input type="hidden" name="employment_id" value={employmentId} />
      <input type="hidden" name="scope" value="standing" />
      <span>{tx.raw("k581")}{standing}{tx.raw("k582")}{standing}{tx.raw("k583")}</span>
      <Button type="submit" size="sm" variant="outline" disabled={pending}>{tx.raw("k584")}</Button>
      {state.error && <span className="text-(--danger)">{errorText(state.error)}</span>}
    </form>
  );
}

/** เด็กฝึกงาน: ติ๊กครั้งเดียว — หยุดได้สัปดาห์ละ N วัน เลือกวันเอง ไม่ต้องตั้งจำนวนวันรายเดือน */
export function InternWeeklyForm({ employmentId, weekly, daysPerWeek }: { employmentId: string; weekly: number | null; daysPerWeek: number }) {
  const tx = useTranslations("people.ui");
  const [state, formAction, pending] = useActionState(setDayOffQuotaAction, EMPTY);
  const on = weekly !== null;
  return (
    <form
      action={formAction}
      data-save-toast="off"
      key={String(weekly)}
      className="flex flex-col gap-2 rounded-(--radius) border border-(--line) p-3"
    >
      <input type="hidden" name="employment_id" value={employmentId} />
      <input type="hidden" name="scope" value="weekly" />
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="intern" value="1" defaultChecked={on} className="h-4 w-4" />
        <strong>{tx.raw("k585")}</strong>{tx.raw("k586")}{weekly ?? daysPerWeek}{tx.raw("k587")}</label>
      <p className="text-xs text-(--ink-soft)">{tx.raw("k588")}<br />{tx.raw("k589")}</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? tx.raw("k576") : tx.raw("k156")}
        </Button>
        {state.ok && state.scope === "weekly" && <span className="text-sm text-(--ink-soft)">{tx.raw("k477")}</span>}
        {state.error && <span className="text-sm text-(--danger)">{errorText(state.error)}</span>}
      </div>
    </form>
  );
}
