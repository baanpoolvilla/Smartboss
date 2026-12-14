"use client";

import { useActionState } from "react";
import { Button } from "@smartboss/ui/components/button";
import { Field, inputClass } from "@/modules/hr/components/ui";
import { setDayOffQuotaAction, type QuotaState } from "../../actions";
import type { DayOffQuotaSource } from "@/lib/day-off-quota";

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
  const [state, formAction, pending] = useActionState(setDayOffQuotaAction, EMPTY);
  const edited = source !== "type";
  const unlimited = !edited && typeDefault === 0;
  const defaultLabel = typeDefault === 0 ? "ไม่จำกัด" : `${typeDefault} วัน`;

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
        <span className="text-(--ink-soft)">
          · ลงไว้แล้ว {used} วัน{unlimited ? "" : ` จาก ${days} วัน`}
        </span>
      </p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field
          label={`${typeName} ของเดือน ${month} (วัน)`}
          hint={
            source === "month"
              ? fromMonth === month
                ? `ตั้งไว้เดือนนี้ · ใช้ต่อเดือนถัดไปจนกว่าจะแก้`
                : `ยกมาจากที่ตั้งไว้ ${fromMonth} · แก้แล้วมีผลตั้งแต่เดือนนี้เป็นต้นไป`
              : source === "legacy"
                ? `ค่าที่ตั้งไว้เดิมของคนนี้ · ค่าของประเภทคือ ${defaultLabel}`
                : `ใช้ค่าของประเภท (${defaultLabel}) · แก้แล้วมีผลตั้งแต่เดือนนี้เป็นต้นไป`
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
            placeholder={unlimited ? "ไม่จำกัด" : undefined}
            className={inputClass}
          />
        </Field>
        <Field label="หมายเหตุ" hint="เช่น ปิดกิจการชั่วคราว">
          <input name="note" maxLength={200} defaultValue={source === "month" && fromMonth === month ? note : ""} className={inputClass} />
        </Field>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? "กำลังบันทึก…" : "บันทึก (เดือนนี้เป็นต้นไป)"}
        </Button>
        {edited && (
          <Button type="submit" name="reset" value="1" formNoValidate variant="outline" disabled={pending}>
            กลับไปใช้ค่าของประเภท ({defaultLabel})
          </Button>
        )}
      </div>
      {state.error && <p className="text-sm text-(--danger)">{state.error}</p>}
      {state.ok && (
        <p className="text-sm text-(--ink-soft)">
          {state.cleared
            ? `กลับไปใช้ค่าของประเภท (${defaultLabel}) ตั้งแต่เดือนนี้แล้ว`
            : `บันทึกแล้ว — ตั้งแต่เดือนนี้คนนี้ได้ ${typeName} ${state.daysPerMonth} วัน/เดือน จนกว่าจะแก้`}
        </p>
      )}
    </form>
  );
}

/** คนที่เคยตั้ง "ค่าประจำ" ไว้ในระบบเดิม — ค่านั้นยังใช้กับเดือนที่ไม่ได้แก้อยู่ จนกว่าจะล้าง */
export function LegacyStandingNotice({ employmentId, standing }: { employmentId: string; standing: number }) {
  const [state, formAction, pending] = useActionState(setDayOffQuotaAction, EMPTY);
  return (
    <form action={formAction} data-save-toast="off" className="flex flex-wrap items-center gap-2 text-xs text-(--ink-soft)">
      <input type="hidden" name="employment_id" value={employmentId} />
      <input type="hidden" name="scope" value="standing" />
      <span>
        คนนี้เคยตั้งค่าประจำไว้ {standing} วัน/เดือน — เดือนที่ไม่ได้แก้จึงได้ {standing} วัน ไม่ใช่ค่าของประเภท
      </span>
      <Button type="submit" size="sm" variant="outline" disabled={pending}>
        ล้างค่าประจำเดิม
      </Button>
      {state.error && <span className="text-(--danger)">{state.error}</span>}
    </form>
  );
}

/** เด็กฝึกงาน: ติ๊กครั้งเดียว — หยุดได้สัปดาห์ละ N วัน เลือกวันเอง ไม่ต้องตั้งจำนวนวันรายเดือน */
export function InternWeeklyForm({ employmentId, weekly, daysPerWeek }: { employmentId: string; weekly: number | null; daysPerWeek: number }) {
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
        <strong>เด็กฝึกงาน</strong> — หยุดได้สัปดาห์ละ {weekly ?? daysPerWeek} วัน เลือกวันเอง
      </label>
      <p className="text-xs text-(--ink-soft)">
        นับสัปดาห์จันทร์–อาทิตย์ แทนจำนวนวันต่อเดือน · ยังต้องลงวันหยุดในปฏิทินทีม วันที่ไม่ได้ลงนับเป็นวันทำงาน
        <br />
        ค่าแรง: จ่ายที่เมนู “ค่าแรงเด็กฝึกงาน” = วันที่มาทำงาน × ค่าแรงรายวัน · ไม่หักสาย ไม่มี OT วันหยุดไม่ได้เงิน
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "กำลังบันทึก…" : "บันทึก"}
        </Button>
        {state.ok && state.scope === "weekly" && <span className="text-sm text-(--ink-soft)">บันทึกแล้ว</span>}
        {state.error && <span className="text-sm text-(--danger)">{state.error}</span>}
      </div>
    </form>
  );
}
