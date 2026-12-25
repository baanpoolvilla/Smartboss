"use client";

import { useActionState } from "react";
import { Button } from "@smartboss/ui/components/button";
import { Field, inputClass } from "@/modules/hr/components/ui";
import { FINGER_CONSENT_TEXT } from "@/modules/daily_worker/lib/consent";
import { requestEnrollmentAction, type EnrollState } from "../../actions";
import { useHrUiTx } from "@/lib/area-tx/hr-ui";
import { errorText } from "@/lib/error-text";

const EMPTY: EnrollState = {};

/** นิ้วที่ใช้บ่อย — เก็บเป็นข้อความอิสระฝั่ง API (สูงสุด 30 ตัวอักษร) */
const FINGERS = [
  ["RIGHT_THUMB", "นิ้วโป้งขวา"],
  ["RIGHT_INDEX", "นิ้วชี้ขวา"],
  ["RIGHT_MIDDLE", "นิ้วกลางขวา"],
  ["LEFT_THUMB", "นิ้วโป้งซ้าย"],
  ["LEFT_INDEX", "นิ้วชี้ซ้าย"],
  ["LEFT_MIDDLE", "นิ้วกลางซ้าย"],
] as const;

export interface EnrollOption {
  id: string;
  label: string;
}

export function EnrollFingerprintForm({
  employments,
  devices,
  /** ตั้งค่าเมื่ออยู่ในหน้าของพนักงานคนเดียว — ซ่อนช่องเลือกคนทิ้ง */
  lockedTo,
}: {
  employments: EnrollOption[];
  devices: EnrollOption[];
  lockedTo?: string;
}) {
  const tx = useHrUiTx();
  const [state, formAction, pending] = useActionState(requestEnrollmentAction, EMPTY);

  if (devices.length === 0) {
    return (
      <p className="text-sm text-(--ink-soft)">{tx.raw("k339")}</p>
    );
  }

  return (
    <>
      <form
        action={formAction}
        data-save-toast="off"
        className={`grid grid-cols-1 gap-3 ${lockedTo === undefined ? "sm:grid-cols-4" : "sm:grid-cols-3"}`}
      >
        {lockedTo === undefined ? (
          <Field label={tx.raw("k340")}>
            <select name="employment_id" required defaultValue={state.needConsent ?? ""} className={inputClass}>
              <option value="" disabled>{tx.raw("k341")}</option>
              {employments.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.label}
                </option>
              ))}
            </select>
          </Field>
        ) : (
          <input type="hidden" name="employment_id" value={lockedTo} />
        )}

        <Field label={tx.raw("k342")}>
          <select name="device_id" required defaultValue={devices[0]?.id} className={inputClass}>
            {devices.map((d) => (
              <option key={d.id} value={d.id}>
                {d.label}
              </option>
            ))}
          </select>
        </Field>

        <Field label={tx.raw("k343")}>
          <select name="finger_position" defaultValue="RIGHT_THUMB" className={inputClass}>
            {FINGERS.map(([value, label]) => (
              <option key={value} value={value}>
                {tx.label(label)}
              </option>
            ))}
          </select>
        </Field>

        {state.needConsent && (
          <label className="col-span-full flex items-start gap-2 rounded-(--radius) border border-(--line) bg-(--bg-soft) p-3 text-sm">
            <input type="checkbox" name="consent_for" value={state.needConsent} required className="mt-1" />
            <span>{FINGER_CONSENT_TEXT}</span>
          </label>
        )}

        <div className="flex items-end">
          <Button type="submit" disabled={pending}>
            {pending ? tx.raw("k344") : tx.raw("k345")}
          </Button>
        </div>
      </form>

      {state.error && <p className="mt-2 text-sm text-(--danger)">{errorText(state.error)}</p>}

      {state.ok && (
        <div className="mt-3 rounded-(--radius) border border-(--line) bg-(--bg-soft) p-3 text-sm">
          <p className="font-medium">{tx.raw("k346")}{state.slot}{tx.raw("k347")}</p>
          <p className="mt-1 text-(--ink-soft)">{tx.raw("k348")}<strong>{tx.raw("k349")}</strong>{tx.raw("k350")}<strong>{tx.raw("k351")}</strong>
            {" "}{tx.raw("k352")}</p>
          <p className="mt-1 text-(--ink-soft)">{tx.raw("k353")}</p>
        </div>
      )}
    </>
  );
}
