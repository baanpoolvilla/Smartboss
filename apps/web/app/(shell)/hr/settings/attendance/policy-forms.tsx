"use client";

import { useState } from "react";
import { Button } from "@smartboss/ui/components/button";
import { Field, inputClass } from "@/modules/hr/components/ui";
import type { CheckinPolicyGroup } from "@/modules/hr/lib/api";
import { CHECKIN_PHOTO_ENABLED } from "@/modules/hr/lib/app-clock";
import {
  assignCheckinPolicyAction,
  assignUnassignedToCheckinPolicyAction,
  createCheckinPolicyAction,
} from "../../actions";
import { useTranslations } from "next-intl";

/**
 * ค่าตั้งต้นที่ฟอร์มเปิดมาให้ = ชุดที่ "ใช้งานได้จริงตั้งแต่วันแรก"
 *
 * ตั้งใจให้หลวมกว่าค่า default ของ workforce (ซึ่งบังคับถ่ายรูปทุกครั้ง +
 * บังคับเครื่องที่อนุมัติแล้ว) เพราะสองข้อนั้นบน LINE Mini App คือกำแพงที่
 * ทำให้พนักงานลงเวลาไม่ผ่านตั้งแต่วันแรกโดยไม่มีใครรู้สาเหตุ
 *
 * และเพราะบน webview ตรวจ device attestation / mock GPS ไม่ได้อยู่แล้ว
 * (docs/line-mini-app-checkin-spec.md ข้อ 0.4) การเปิด `require_enrolled_device`
 * จึงได้ความเข้มงวดน้อยกว่าที่คิด แต่แลกด้วยงานอนุมัติเครื่องของ HR ทุกคน
 *
 * ⚠ ค่าเหล่านี้เป็นแค่ค่า *ตั้งต้นของฟอร์ม* ไม่ใช่กฎที่ฝังในโค้ด — ทุกบริษัท
 * ปรับเองได้ทั้งหมดตามกฎ "ห้าม hard code กฎธุรกิจ"
 */
const checkboxClass = "h-5 w-5 rounded border-(--line) accent-(--app)";

/*
 * ไม่มีช่อง "จำกัดเฉพาะสถานที่" โดยตั้งใจ — นโยบายอนุญาตทุกสถานที่ของนิติบุคคล
 * ตัวเองเสมอ (allowed_site_ids ว่าง) สถานที่ที่เพิ่มทีหลังจึงใช้ได้ทันทีโดยไม่ต้อง
 * กลับมาติ๊กอะไรอีก · เดิมช่องนี้ทำให้ไซต์ใหม่ลงเวลาไม่ผ่านแบบไม่มีใครรู้สาเหตุ
 */
export function CreatePolicyForm({ companyId }: { companyId: string }) {
  const tx = useTranslations("people.ui");
  const [photoRequired, setPhotoRequired] = useState("DISABLED");

  return (
    <form action={createCheckinPolicyAction} className="space-y-4">
      <input type="hidden" name="company_id" value={companyId} />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Field label={tx.raw("k642")}>
          <input
            name="name"
            required
            maxLength={120}
            placeholder={tx.raw("k643")}
            className={inputClass}
          />
        </Field>

        <Field label={tx.raw("k644")} hint={tx.raw("k645")}>
          <input
            name="radius_m"
            type="number"
            min={1}
            max={100000}
            defaultValue={200}
            className={inputClass}
          />
        </Field>

        <Field
          label={tx.raw("k646")}
          hint={tx.raw("k647")}
        >
          <input
            name="max_accuracy_m"
            type="number"
            min={1}
            max={10000}
            defaultValue={100}
            className={inputClass}
          />
        </Field>
      </div>

      <fieldset>
        <legend className="mb-2 text-sm font-medium">{tx.raw("k648")}</legend>
        <div className="flex flex-wrap gap-4">
          <Check name="allowed_methods" value="MOBILE_PHOTO" defaultChecked>{tx.raw("k649")}</Check>
          <Check name="allowed_methods" value="FINGERPRINT_DEVICE" defaultChecked>{tx.raw("k650")}</Check>
          <Check name="allowed_methods" value="WEB">{tx.raw("k651")}</Check>
          <Check name="allowed_methods" value="MANUAL">{tx.raw("k652")}</Check>
        </div>
      </fieldset>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Field label={tx.raw("k653")}>
          {CHECKIN_PHOTO_ENABLED ? (
            <select
              name="photo_required"
              value={photoRequired}
              onChange={(e) => setPhotoRequired(e.target.value)}
              className={inputClass}
            >
              <option value="DISABLED">{tx.raw("k654")}</option>
              <option value="ALWAYS">{tx.raw("k655")}</option>
              <option value="RISK_BASED">{tx.raw("k656")}</option>
            </select>
          ) : (
            // ปิดกล้องทั้งระบบอยู่ (modules/hr/lib/app-clock.ts) — ลงเวลาด้วย GPS อย่างเดียว
            <>
              <input type="hidden" name="photo_required" value="DISABLED" />
              <p className="flex h-11 items-center text-sm text-(--ink-soft)">{tx.raw("k657")}</p>
            </>
          )}
        </Field>

        {/* ไม่มีคิวรอตรวจแล้ว (เจ้าของงานตัดสิน 2026-10-07): GPS ไม่ตรง = ลงไม่ได้ตั้งแต่หน้าแอป
            ผ่านแล้วมีข้อสังเกต = นับเวลาเลย ขึ้นในหน้า "ลงเวลาผิดปกติ" ให้ HR ไปถามเอง */}
        <Field label={tx.raw("k658")}>
          <input type="hidden" name="risk_action" value="WARN" />
          <p className="flex h-11 items-center text-sm text-(--ink-soft)">{tx.raw("k659")}</p>
        </Field>

        <Field label={tx.raw("k660")} hint={tx.raw("k661")}>
          <input
            name="photo_retention_days"
            type="number"
            min={1}
            max={3650}
            defaultValue={90}
            className={inputClass}
          />
        </Field>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:gap-6">
        <Check name="location_required" value="1" defaultChecked>{tx.raw("k662")}</Check>
        <Check name="require_live_capture" value="1" defaultChecked>{tx.raw("k663")}</Check>
        <Check name="require_enrolled_device" value="1">{tx.raw("k664")}</Check>
      </div>

      <p className="rounded-(--radius) bg-(--bg-soft) p-3 text-xs text-(--ink-soft)">{tx.raw("k665")}</p>

      <Button type="submit">{tx.raw("k666")}</Button>
    </form>
  );
}

function Check({
  name,
  value,
  defaultChecked,
  children,
}: {
  name: string;
  value: string;
  defaultChecked?: boolean;
  children: React.ReactNode;
}) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input
        type="checkbox"
        name={name}
        value={value}
        defaultChecked={defaultChecked}
        className={checkboxClass}
      />
      {children}
    </label>
  );
}

export function AssignPanel({
  groups,
  employees,
  unassignedCount,
}: {
  groups: CheckinPolicyGroup[];
  employees: { id: string; label: string; groupId: string | null }[];
  unassignedCount: number;
}) {
  const tx = useTranslations("people.ui");
  if (groups.length === 0) {
    return (
      <p className="text-sm text-(--ink-soft)">{tx.raw("k667")}</p>
    );
  }

  return (
    <div className="space-y-5">
      {unassignedCount > 0 && (
        <form
          action={assignUnassignedToCheckinPolicyAction}
          className="rounded-(--radius) border border-(--tone-warn)/40 bg-(--bg-soft) p-3"
        >
          <p className="mb-2 text-sm">{tx.raw("k668")}<strong>{unassignedCount}{tx.raw("k669")}</strong>{tx.raw("k670")}</p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <select name="policy_group_id" required className={`${inputClass} sm:max-w-xs`}>
              <option value="">{tx.raw("k671")}</option>
              {groups.map((group) => (
                <option key={group.id} value={group.id}>
                  {group.name}
                </option>
              ))}
            </select>
            <Button type="submit">{tx.raw("k672")}</Button>
          </div>
          <p className="mt-2 text-xs text-(--ink-soft)">{tx.raw("k673")}</p>
        </form>
      )}

      <form action={assignCheckinPolicyAction} className="flex flex-col gap-2 sm:flex-row">
        <select name="employment_id" required className={inputClass}>
          <option value="">{tx.raw("k674")}</option>
          {employees.map((employee) => (
            <option key={employee.id} value={employee.id}>
              {employee.label}
            </option>
          ))}
        </select>
        <select name="policy_group_id" required className={inputClass}>
          <option value="">{tx.raw("k675")}</option>
          {groups.map((group) => (
            <option key={group.id} value={group.id}>
              {group.name}
            </option>
          ))}
        </select>
        <Button type="submit" variant="ghost">{tx.raw("k676")}</Button>
      </form>
    </div>
  );
}
