"use client";

import { useState } from "react";
import { Loader2, X } from "lucide-react";

import { Notice } from "@/modules/requests/components/ui";
import { addRateAction, saveAccessAction, saveItemAction, saveSettingsAction, setTaxAndItemsAction, type SettingsInput } from "../actions";
import { fmtBaht, thaiDate, type SsoParams, type TaxParams } from "../lib/types";
import { card, field, hint, label, labelText, navy, outline } from "./ui";
import { useRun } from "./use-run";

import { useCeoTitle } from "@/lib/ceo-title-client";
/** ใครเห็น/แก้เงินเดือนได้ — CEO เท่านั้นที่แก้ส่วนนี้ */
export function AccessForm({
  canManage,
  users,
  initial,
}: {
  canManage: boolean;
  users: { id: string; name: string; roles: string }[];
  initial: { editorUserIds: string[]; superAdminAccess: boolean; editorsEditOwn: boolean };
}) {
  const ceo = useCeoTitle();
  const [ids, setIds] = useState(initial.editorUserIds);
  const [superOn, setSuperOn] = useState(initial.superAdminAccess);
  const [editOwn, setEditOwn] = useState(initial.editorsEditOwn);
  const [pick, setPick] = useState("");
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useRun();
  const nameOf = (id: string) => users.find((u) => u.id === id)?.name ?? "ผู้ใช้ที่ปิดไปแล้ว";
  return (
    <section className={`${card} flex flex-col gap-3 border-2 border-(--brand-navy,#1b2537) p-4 sm:p-5`}>
      <div>
        <h2 className="text-base font-bold text-(--ink)">ใครเห็น / แก้ข้อมูลเงินเดือนได้</h2>
        <p className={hint}>{ceo} เห็นและแก้ได้เสมอ · เพิ่มคนอื่นได้เฉพาะ {ceo} · HR คนอื่นและผู้ดูแลบริษัท (IT) ไม่เห็นเงินเดือนของใคร · พนักงานทุกคนเห็นสลิปของตัวเอง</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {ids.length === 0 && <span className="text-sm text-(--ink-soft)">ยังไม่ได้เลือกใคร (นอกจาก {ceo})</span>}
        {ids.map((id) => (
          <span key={id} className="inline-flex items-center gap-1.5 rounded-full border border-(--line) bg-(--bg-soft) py-1 pl-3 pr-1 text-sm">
            {nameOf(id)}
            {canManage && (
              <button type="button" aria-label={`เอา ${nameOf(id)} ออก`} onClick={() => { setSaved(false); setIds(ids.filter((x) => x !== id)); }} className="inline-flex h-7 w-7 items-center justify-center rounded-full hover:bg-(--bg)">
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </span>
        ))}
      </div>
      {canManage && (
        <>
          <div className="flex flex-wrap gap-2">
            {/* เลือกแล้วเข้ารายชื่อเลย ไม่ต้องกด "+ เพิ่ม" (ผู้ใช้ 8/11/2569 "ทำให้แค่กดบันทึกพอ") */}
            <select aria-label="เลือกคน" className={`${field} max-w-xs`} value={pick} onChange={(e) => { const v = e.target.value; if (v && !ids.includes(v)) { setSaved(false); setIds([...ids, v]); } setPick(""); }}>
              <option value="">— เลือกคน (เช่น หัวหน้า HR) —</option>
              {users.filter((u) => !ids.includes(u.id)).map((u) => (
                <option key={u.id} value={u.id}>{u.name}{u.roles ? ` (${u.roles})` : ""}</option>
              ))}
            </select>
          </div>
          <label className="flex items-start gap-3 rounded-(--radius) border border-(--line) px-3 py-2.5 text-sm text-(--ink)">
            <input type="checkbox" className="mt-0.5 h-5 w-5" checked={editOwn} onChange={(e) => { setSaved(false); setEditOwn(e.target.checked); }} />
            <span>
              คนในรายชื่อแก้ข้อมูลเงินเดือนของตัวเองได้
              <span className="block text-xs text-(--ink-soft)">เช่น HR ที่ทำเงินเดือนเอง · ทุกครั้งที่แก้ {ceo} ได้แจ้งเตือน หน้าอนุมัติขึ้นป้าย “แก้โดยเจ้าตัว” และรอบนั้นต้องให้ {ceo} อนุมัติ · ปิด = ต้องให้ {ceo} แก้ให้</span>
            </span>
          </label>
          <label className="flex min-h-11 items-center gap-3 rounded-(--radius) border border-amber-200 bg-amber-50 px-3 text-sm text-amber-950">
            <input type="checkbox" className="h-5 w-5" checked={superOn} onChange={(e) => { setSaved(false); setSuperOn(e.target.checked); }} />
            ผู้ดูแลระบบสูงสุดเห็นข้อมูลเงินเดือนได้ (ช่วงติดตั้ง/แก้ปัญหา) — ปิดเมื่อพร้อมใช้จริง
          </label>
          {error && <Notice tone="danger">{error}</Notice>}
          {saved && <Notice tone="ok">บันทึกแล้ว — สิทธิ์ส่งไปที่ระบบบุคคลแล้ว · {ceo} คนอื่นได้แจ้งเตือน</Notice>}
          <div>
            <button type="button" className={navy} disabled={busy} onClick={() => {
              // เลือกชื่อไว้แต่ลืมกด "+ เพิ่ม" — นับรวมด้วย (8/11/2569 บันทึกไปแบบรายชื่อว่าง ทั้งที่เลือกพี่เซี้ยไว้)
              const next = pick && !ids.includes(pick) ? [...ids, pick] : ids;
              if (next !== ids) { setIds(next); setPick(""); }
              run(() => saveAccessAction({ editorUserIds: next, superAdminAccess: superOn, editorsEditOwn: editOwn }), () => setSaved(true));
            }}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} บันทึกรายชื่อ
            </button>
          </div>
        </>
      )}
      {!canManage && <p className={hint}>เปลี่ยนรายชื่อได้เฉพาะ {ceo}</p>}
    </section>
  );
}

/** ตั้งค่าทั่วไป: ข้อมูลบริษัท · งวด/วันจ่าย · การอนุมัติ · สาย/ขาด/ลา · OT */
export function GeneralSettingsForm({ initial }: { initial: SettingsInput }) {
  const ceo = useCeoTitle();
  const [v, setV] = useState(initial);
  const [stepsText, setStepsText] = useState(initial.diligenceSteps.join(", "));
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useRun();
  const set = (p: Partial<SettingsInput>) => { setSaved(false); setV({ ...v, ...p }); };
  const radio = (on: boolean) => `flex min-h-11 items-center gap-3 text-sm ${on ? "font-semibold text-(--ink)" : "text-(--ink-soft)"}`;
  return (
    <div className="flex flex-col gap-4">
      <section className={`${card} flex flex-col gap-3 p-4 sm:p-5`}>
        <h2 className="text-base font-bold text-(--ink)">ข้อมูลบริษัท (ใช้ในไฟล์ประกันสังคม / ภ.ง.ด.1 / ไฟล์โอน)</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className={label}><span className={labelText}>เลขผู้เสียภาษีบริษัท (13 หลัก)</span><input inputMode="numeric" className={field} value={v.companyTaxId} onChange={(e) => set({ companyTaxId: e.target.value })} /></label>
          <label className={label}><span className={labelText}>เลขบัญชีนายจ้าง ประกันสังคม (10 หลัก)</span><input inputMode="numeric" className={field} value={v.ssoEmployerNo} onChange={(e) => set({ ssoEmployerNo: e.target.value })} /></label>
          <label className={label}><span className={labelText}>ลำดับที่สาขา (สำนักงานใหญ่ = 000000)</span><input inputMode="numeric" className={field} value={v.ssoBranch} onChange={(e) => set({ ssoBranch: e.target.value })} /></label>
          <label className={label}><span className={labelText}>บัญชีบริษัทที่ใช้จ่ายเงินเดือน</span>
            <div className="grid grid-cols-2 gap-2">
              <input aria-label="ธนาคาร" className={field} value={v.payBankName} onChange={(e) => set({ payBankName: e.target.value })} placeholder="ธนาคาร" />
              <input aria-label="เลขบัญชี" inputMode="numeric" className={field} value={v.payBankAccount} onChange={(e) => set({ payBankAccount: e.target.value })} placeholder="เลขบัญชี" />
            </div>
          </label>
          <label className={`${label} sm:col-span-2`}><span className={labelText}>ที่อยู่บริษัท (แสดงบนหัวสลิป · เว้นว่างได้)</span>
            <textarea rows={2} className={`${field} h-auto py-2`} value={v.companyAddress ?? ""} onChange={(e) => set({ companyAddress: e.target.value })} />
          </label>
        </div>
      </section>

      <section className={`${card} flex flex-col gap-3 p-4 sm:p-5`}>
        <h2 className="text-base font-bold text-(--ink)">งวดและการอนุมัติ</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className={label}><span className={labelText}>ตัดงวดทุกวันที่</span>
            <select className={field} value={v.cutoffDay} onChange={(e) => set({ cutoffDay: Number(e.target.value) })}>
              {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>{d === 31 ? "สิ้นเดือน" : d}</option>)}
            </select>
          </label>
          <label className={label}><span className={labelText}>จ่ายทุกวันที่</span>
            <select className={field} value={v.payDay} onChange={(e) => set({ payDay: Number(e.target.value) })}>
              <option value={0}>สิ้นเดือน</option>
              {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </label>
        </div>
        <p className={hint}>เป็นค่าเริ่มต้นตอนสร้างรอบ — แก้วันของแต่ละรอบได้ตอนกด &quot;สร้างใหม่&quot;</p>
        <div role="radiogroup" aria-label="การอนุมัติ" className="flex flex-col">
          <label className={radio(v.approvalMode === "ceo")}><input type="radio" className="h-4 w-4" checked={v.approvalMode === "ceo"} onChange={() => set({ approvalMode: "ceo" })} /> {ceo} อนุมัติทุกงวด (แนะนำ)</label>
          <label className={radio(v.approvalMode === "ceo_on_change")}>
            <input type="radio" className="h-4 w-4" checked={v.approvalMode === "ceo_on_change"} onChange={() => set({ approvalMode: "ceo_on_change" })} />
            <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-1">
              <span>{ceo} อนุมัติเฉพาะเมื่อยอดต่างจากงวดก่อนเกิน</span>
              <span className="inline-flex w-28 items-center gap-1.5">
                <input aria-label="เปอร์เซ็นต์" inputMode="decimal" className={`${field} h-9`} value={v.changeThreshold} onChange={(e) => set({ changeThreshold: Number(e.target.value) || 0 })} />%
              </span>
              <span>หรือ HR เพิ่ม/ปรับรายการเอง</span>
            </span>
          </label>
          <label className={radio(v.approvalMode === "hr")}><input type="radio" className="h-4 w-4" checked={v.approvalMode === "hr"} onChange={() => set({ approvalMode: "hr" })} /> HR อนุมัติเอง ({ceo} ได้แจ้งเตือน)</label>
        </div>
      </section>

      <section className={`${card} flex flex-col gap-2 p-4 sm:p-5`}>
        <h2 className="text-base font-bold text-(--ink)">สาย / ขาด / ลา / OT</h2>
        <label className="flex min-h-11 flex-wrap items-center gap-3 text-sm">
          <input type="checkbox" className="h-5 w-5" checked={v.deductLate} onChange={(e) => set({ deductLate: e.target.checked })} /> หักเงินมาสาย / กลับก่อน
          {v.deductLate && (
            <span className="flex flex-wrap items-center gap-2">
              <select aria-label="วิธีหักสาย" className={`${field} h-9 w-auto`} value={v.lateMode} onChange={(e) => set({ lateMode: e.target.value as SettingsInput["lateMode"] })}>
                <option value="minute">ตามนาทีจริง (เงินเดือน ÷ 30 ÷ 8 ÷ 60)</option>
                <option value="per_time">เป็นครั้ง</option>
              </select>
              {v.lateMode === "per_time" && <><span>ครั้งละ</span><input aria-label="บาทต่อครั้ง" inputMode="decimal" className={`${field} h-9 w-24`} value={v.latePerTime} onChange={(e) => set({ latePerTime: Number(e.target.value) || 0 })} /><span>บาท</span></>}
            </span>
          )}
        </label>
        <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" className="h-5 w-5" checked={v.deductAbsent} onChange={(e) => set({ deductAbsent: e.target.checked })} /> หักเงินขาดงาน (เงินเดือน ÷ 30 ต่อวัน)</label>
        <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" className="h-5 w-5" checked={v.deductUnpaidLeave} onChange={(e) => set({ deductUnpaidLeave: e.target.checked })} /> หักลาไม่รับค่าจ้าง เฉพาะวันที่ลง (เงินเดือน ÷ 30 ต่อวัน)</label>
        <fieldset className="flex flex-col gap-1 rounded-(--radius) border border-(--line) p-3">
          <legend className="px-1 text-sm font-semibold text-(--ink)">คิดประกันสังคมจาก</legend>
          <label className="flex min-h-10 items-center gap-3 text-sm text-(--ink-soft)"><input type="checkbox" className="h-5 w-5" checked disabled /> เงินเดือน (นับเสมอ)</label>
          <label className="flex min-h-10 items-center gap-3 text-sm"><input type="checkbox" className="h-5 w-5" checked={v.commissionSsoBase} onChange={(e) => set({ commissionSsoBase: e.target.checked })} /> ค่าคอม</label>
          <label className="flex min-h-10 items-center gap-3 text-sm"><input type="checkbox" className="h-5 w-5" checked={v.otSsoBase} onChange={(e) => set({ otSsoBase: e.target.checked })} /> ค่า OT</label>
          <label className="flex min-h-10 items-center gap-3 text-sm"><input type="checkbox" className="h-5 w-5" checked={v.diligenceSsoBase} onChange={(e) => set({ diligenceSsoBase: e.target.checked })} /> เบี้ยขยัน</label>
          <p className={hint}>ไม่ติ๊ก = พนักงานยังได้เงินนั้นเต็ม แค่ไม่เอาไปรวมคิดประกันสังคม · ไม่แน่ใจให้ถามนักบัญชี</p>
        </fieldset>
        <label className="flex min-h-11 items-start gap-3 text-sm">
          <input type="checkbox" className="mt-0.5 h-5 w-5" checked={v.savingsEmployer} onChange={(e) => set({ savingsEmployer: e.target.checked })} />
          <span>
            เงินสะสม (เช่น กองทุนสงเคราะห์ลูกจ้าง): บันทึกส่วนบริษัทสมทบด้วย
            <span className={`${hint} block`}>ไม่ติ๊ก = เก็บแค่ยอดที่พนักงานฝาก ไม่มีช่องบริษัทสมทบให้กรอก</span>
          </span>
        </label>
        <p className={hint}>ปิดสาย/ขาด = มีผลแค่คะแนนและเกรดเหมือนเดิม · OT ดึงจากใบที่อนุมัติในเบิกจ่าย &amp; OT เอง</p>
      </section>

      <section className={`${card} flex flex-col gap-3 p-4 sm:p-5`}>
        <h2 className="text-base font-bold text-(--ink)">สูตรเงินเดือนของบริษัท</h2>
        <div role="radiogroup" aria-label="วิธีคิด OT" className="flex flex-col">
          <span className="text-sm font-semibold text-(--ink)">ค่า OT</span>
          <label className={radio(v.otMode === "hours")}><input type="radio" className="h-4 w-4" checked={v.otMode === "hours"} onChange={() => set({ otMode: "hours" })} /> ตามใบ OT รายชั่วโมง (เงินเดือน ÷ 30 ÷ 8 × % × ชั่วโมง)</label>
          <label className={radio(v.otMode === "days")}><input type="radio" className="h-4 w-4" checked={v.otMode === "days"} onChange={() => set({ otMode: "days" })} /> นับเป็นวัน: ปัดขึ้น(เงินเดือน ÷ 30) × จำนวนวันที่มี OT</label>
          {v.otMode === "days" && <p className={hint}>ตัวอย่าง เงินเดือน 10,000 ÷ 30 = 333.33 → ปัดขึ้นเป็น 334 บาท/วัน · OT 2 วัน = 668 บาท · ใบ OT หลายใบในวันเดียวกันนับ 1 วัน</p>}
        </div>
        <label className="flex min-h-11 items-center gap-3 text-sm">
          <input type="checkbox" className="h-5 w-5" checked={v.taxEnabled} onChange={(e) => set({ taxEnabled: e.target.checked })} /> คิดและหักภาษีหัก ณ ที่จ่าย
        </label>
        {!v.taxEnabled && <p className={hint}>ปิดอยู่ — ไม่มีบรรทัดภาษีในเงินเดือนและสลิป ไม่หักภาษีใคร</p>}
        <label className="flex min-h-11 items-center gap-3 text-sm">
          <input type="checkbox" className="h-5 w-5" checked={v.diligenceEnabled} onChange={(e) => set({ diligenceEnabled: e.target.checked })} /> เบี้ยขยันขั้นบันได (ไม่ลา ไม่สาย ไม่ขาด = เลื่อนขั้น)
        </label>
        {v.diligenceEnabled && (
          <div className="flex flex-col gap-1.5 rounded-(--radius) border border-dashed border-(--line) bg-(--bg-soft) p-3">
            <label className={label}>
              <span className={labelText}>ขั้นเบี้ยขยัน (บาท คั่นด้วยจุลภาค เรียงน้อยไปมาก)</span>
              <input
                className={`${field} max-w-xs`}
                value={stepsText}
                onChange={(e) => {
                  setStepsText(e.target.value);
                  set({ diligenceSteps: e.target.value.split(/[,\s]+/).filter(Boolean).map((x) => Number(x.replace(/[^\d.]/g, ""))) });
                }}
                placeholder="500, 800, 1000"
              />
            </label>
            <p className={hint}>
              รอบแรกได้ขั้นแรก · งวดไหนไม่ลา ไม่สาย ไม่ขาด = เลื่อนจากขั้นรอบก่อนหนึ่งขั้น (ถึงขั้นสูงสุดแล้วคงไว้) · มีลา/สาย/ขาด = กลับไปขั้นแรก ·
              วันหยุดปกติ/นักขัตฤกษ์ไม่นับ · ใช้ข้อมูลลงเวลาและการลาของงวด (เช่น 26 ก.ย. – 25 ต.ค.)
            </p>
            <div role="radiogroup" aria-label="เบี้ยขยันคนเข้า/ออกกลางรอบ" className="flex flex-col">
              <span className="text-sm font-semibold text-(--ink)">คนที่เข้างาน/ลาออกกลางรอบ</span>
              <label className={radio(v.diligencePartial === "none")}><input type="radio" className="h-4 w-4" checked={v.diligencePartial === "none"} onChange={() => set({ diligencePartial: "none" })} /> ไม่ได้รอบนั้น — ต้องทำงานครบรอบ (รอบแรกที่ครบเริ่มขั้นแรก)</label>
              <label className={radio(v.diligencePartial === "prorate")}><input type="radio" className="h-4 w-4" checked={v.diligencePartial === "prorate"} onChange={() => set({ diligencePartial: "prorate" })} /> เฉลี่ยตามวันที่ทำงาน</label>
              <label className={radio(v.diligencePartial === "full")}><input type="radio" className="h-4 w-4" checked={v.diligencePartial === "full"} onChange={() => set({ diligencePartial: "full" })} /> ได้เต็มขั้น</label>
            </div>
            <label className="flex flex-col gap-1">
              <span className="text-sm font-semibold text-(--ink)">เริ่มนับขั้นตั้งแต่งวด</span>
              <input
                type="month"
                className="w-48 rounded-(--radius) border border-(--line) bg-(--bg) px-3 py-2 text-sm"
                value={v.diligenceFromPeriod ?? ""}
                onChange={(e) => set({ diligenceFromPeriod: e.target.value })}
                aria-label="เริ่มนับขั้นเบี้ยขยันตั้งแต่งวด"
              />
              <span className={hint}>
                ขั้นรอบก่อนดูจากงวดก่อนหน้าโดยตรง (ไม่ต้องรอกดจ่าย) · งวดก่อนเดือนนี้ เช่น งวดทดลอง ไม่นับ — ทุกคนเริ่มขั้นแรก (หรือขั้นยกมา) ในงวดนี้ ·
                เดือนที่ไม่ได้ทำงวดในระบบ ระบบนับจากการลงเวลาจริงของเดือนนั้นให้ · ส่งงวดใหม่ได้เมื่องวดก่อนหน้าอนุมัติแล้ว · ว่าง = นับทุกงวด
              </span>
            </label>
            <p className={hint}>คนที่เคยได้ขั้นสูงกว่าขั้นแรกในระบบเดิม ใส่ &quot;ขั้นรอบล่าสุดจากระบบเดิม&quot; ที่หน้าพนักงานแต่ละคนก่อนรอบแรก · ยอดรายคนปรับเองได้ในรอบเงินเดือน (กดชื่อ › เบี้ยขยัน › ปรับยอด)</p>
          </div>
        )}
      </section>

      {error && <Notice tone="danger">{error}</Notice>}
      {saved && <Notice tone="ok">บันทึกแล้ว</Notice>}
      <div className="flex justify-end">
        <button type="button" className={navy} disabled={busy} onClick={() => run(() => saveSettingsAction(v), () => setSaved(true))}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} บันทึกตั้งค่า
        </button>
      </div>
    </div>
  );
}

/** อัตราประกันสังคม — มีวันเริ่มมีผล ปรับ = เพิ่มอัตราใหม่ (งวดเก่าคิดด้วยอัตราเดิม) */
export function SsoRates({ current, history, isDefault }: { current: SsoParams; history: { from: string; p: SsoParams }[]; isDefault: boolean }) {
  const [open, setOpen] = useState(false);
  const [v, setV] = useState(current);
  const [from, setFrom] = useState("");
  const { busy, error, run } = useRun();
  const num = (k: keyof SsoParams) => (e: React.ChangeEvent<HTMLInputElement>) => setV({ ...v, [k]: Number(e.target.value.replace(/,/g, "")) || 0 });
  return (
    <section className={`${card} flex flex-col gap-3 p-4 sm:p-5`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-base font-bold text-(--ink)">ประกันสังคม (มาตรา 33)</h2>
        {!open && <button type="button" className="text-sm font-semibold text-(--app-strong) underline" onClick={() => setOpen(true)}>เพิ่มอัตราใหม่</button>}
      </div>
      <p className="text-sm">
        ตอนนี้: ลูกจ้าง {current.employeeRate}% · บริษัท {current.employerRate}% · ค่าจ้างที่ใช้คิด {fmtBaht(current.wageFloor)} – {fmtBaht(current.wageCeiling)} · สมทบสูงสุด {fmtBaht(current.maxContribution)}/เดือน
        {isDefault && <span className="text-(--ink-soft)"> (ค่าตั้งต้นปี 2569)</span>}
      </p>
      {history.length > 0 && <p className={hint}>ประวัติ: {history.map((h) => `${thaiDate(h.from)} เพดาน ${fmtBaht(h.p.wageCeiling)}`).join(" · ")}</p>}
      {open && (
        <div className="grid grid-cols-2 gap-3 rounded-(--radius) border border-dashed border-(--line) bg-(--bg-soft) p-3 sm:grid-cols-3">
          <label className={label}><span className={labelText}>มีผลตั้งแต่</span><input type="date" className={field} value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className={label}><span className={labelText}>ลูกจ้าง %</span><input inputMode="decimal" className={field} defaultValue={v.employeeRate} onChange={num("employeeRate")} /></label>
          <label className={label}><span className={labelText}>บริษัท %</span><input inputMode="decimal" className={field} defaultValue={v.employerRate} onChange={num("employerRate")} /></label>
          <label className={label}><span className={labelText}>ค่าจ้างต่ำสุดที่ใช้คิด</span><input inputMode="decimal" className={field} defaultValue={v.wageFloor} onChange={num("wageFloor")} /></label>
          <label className={label}><span className={labelText}>เพดานค่าจ้าง</span><input inputMode="decimal" className={field} defaultValue={v.wageCeiling} onChange={num("wageCeiling")} /></label>
          <label className={label}><span className={labelText}>สมทบสูงสุด/เดือน</span><input inputMode="decimal" className={field} defaultValue={v.maxContribution} onChange={num("maxContribution")} /></label>
          <div className="col-span-2 flex gap-2 sm:col-span-3">
            <button type="button" className={outline} onClick={() => setOpen(false)} disabled={busy}>ยกเลิก</button>
            <button type="button" className={navy} disabled={busy || !from} onClick={() => run(() => addRateAction({ kind: "sso", effectiveFrom: from, params: v }), () => setOpen(false))}>บันทึกอัตราใหม่</button>
          </div>
        </div>
      )}
      {error && <Notice tone="danger">{error}</Notice>}
    </section>
  );
}

export function TaxRates({ current, isDefault }: { current: TaxParams; isDefault: boolean }) {
  const [open, setOpen] = useState(false);
  const [v, setV] = useState(current);
  const [from, setFrom] = useState("");
  const { busy, error, run } = useRun();
  return (
    <section className={`${card} flex flex-col gap-3 p-4 sm:p-5`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-base font-bold text-(--ink)">ภาษีหัก ณ ที่จ่าย</h2>
        {!open && <button type="button" className="text-sm font-semibold text-(--app-strong) underline" onClick={() => setOpen(true)}>เพิ่มอัตราใหม่</button>}
      </div>
      <p className="text-sm">
        หักค่าใช้จ่าย {current.expenseRate}% ไม่เกิน {fmtBaht(current.expenseCap)} · ลดหย่อนส่วนตัว {fmtBaht(current.personalAllowance)}
        {isDefault && <span className="text-(--ink-soft)"> (ค่าตั้งต้นปัจจุบัน)</span>}
      </p>
      <p className="text-xs text-(--ink-soft)">
        ขั้นบันได: {current.brackets.map((b, i) => `${i === 0 ? "0" : fmtBaht(current.brackets[i - 1]!.upTo ?? 0)}–${b.upTo === null ? "ขึ้นไป" : fmtBaht(b.upTo)} ${b.rate}%`).join(" · ")}
      </p>
      <p className={hint}>วิธีคิด: ประมาณเงินได้ทั้งปี → หักค่าใช้จ่าย → หักลดหย่อน → คิดขั้นบันได → หักที่หักไปแล้ว → หารงวดที่เหลือ · โบนัส/OT คิดภาษีเฉพาะงวดที่จ่าย</p>
      {open && (
        <div className="flex flex-col gap-3 rounded-(--radius) border border-dashed border-(--line) bg-(--bg-soft) p-3">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <label className={label}><span className={labelText}>มีผลตั้งแต่</span><input type="date" className={field} value={from} onChange={(e) => setFrom(e.target.value)} /></label>
            <label className={label}><span className={labelText}>หักค่าใช้จ่าย %</span><input inputMode="decimal" className={field} defaultValue={v.expenseRate} onChange={(e) => setV({ ...v, expenseRate: Number(e.target.value) || 0 })} /></label>
            <label className={label}><span className={labelText}>ไม่เกิน (บาท)</span><input inputMode="decimal" className={field} defaultValue={v.expenseCap} onChange={(e) => setV({ ...v, expenseCap: Number(e.target.value.replace(/,/g, "")) || 0 })} /></label>
            <label className={label}><span className={labelText}>ลดหย่อนส่วนตัว</span><input inputMode="decimal" className={field} defaultValue={v.personalAllowance} onChange={(e) => setV({ ...v, personalAllowance: Number(e.target.value.replace(/,/g, "")) || 0 })} /></label>
          </div>
          <div className="text-sm font-semibold">ขั้นบันได (เงินได้สุทธิถึง · อัตรา %)</div>
          {v.brackets.map((b, i) => (
            <div key={i} className="grid grid-cols-[1fr_6rem] gap-2">
              <input aria-label={`ขั้นที่ ${i + 1} ถึง`} inputMode="decimal" className={field} value={b.upTo === null ? "" : String(b.upTo)} placeholder="ขึ้นไป (ขั้นสุดท้าย)" disabled={i === v.brackets.length - 1} onChange={(e) => setV({ ...v, brackets: v.brackets.map((x, j) => (j === i ? { ...x, upTo: Number(e.target.value.replace(/,/g, "")) || 0 } : x)) })} />
              <input aria-label={`ขั้นที่ ${i + 1} อัตรา`} inputMode="decimal" className={field} value={String(b.rate)} onChange={(e) => setV({ ...v, brackets: v.brackets.map((x, j) => (j === i ? { ...x, rate: Number(e.target.value) || 0 } : x)) })} />
            </div>
          ))}
          <div className="flex gap-2">
            <button type="button" className={outline} onClick={() => setOpen(false)} disabled={busy}>ยกเลิก</button>
            <button type="button" className={navy} disabled={busy || !from} onClick={() => run(() => addRateAction({ kind: "tax", effectiveFrom: from, params: v }), () => setOpen(false))}>บันทึกอัตราใหม่</button>
          </div>
        </div>
      )}
      {error && <Notice tone="danger">{error}</Notice>}
    </section>
  );
}

/**
 * สวิตช์รวม ภาษีหัก ณ ที่จ่าย + ชื่อรายการปรับเพิ่ม/ปรับลด (ผู้ใช้ 30/10/2569: "ติ๊กปิดทั้งหมด เปิดก็ติ๊กเปิดทั้งหมด แล้วค่อยไปย่อยอีกที")
 * ตอนปิด HR พิมพ์รายเพิ่ม/รายหักเองในใบรายคน (รายเพิ่ม–รายหัก → อื่นๆ พิมพ์เอง)
 */
export function TaxAndItemsSwitch({ taxEnabled, activeItems, totalItems }: { taxEnabled: boolean; activeItems: number; totalItems: number }) {
  const on = taxEnabled || activeItems > 0;
  const { busy, error, run } = useRun();
  return (
    <section className={`${card} flex flex-col gap-2 border-2 border-(--brand-navy,#1b2537) p-4 sm:p-5`}>
      <label className="flex min-h-11 items-center gap-3 text-base font-bold text-(--ink)">
        <input type="checkbox" className="h-6 w-6" checked={on} disabled={busy} onChange={(e) => run(() => setTaxAndItemsAction({ on: e.target.checked }))} />
        ใช้ภาษีหัก ณ ที่จ่าย และชื่อรายการปรับเพิ่ม / ปรับลด
        {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
      </label>
      {on ? (
        <p className={hint}>
          เปิดอยู่ — ภาษี{taxEnabled ? "เปิด" : "ปิด"} · ชื่อรายการเปิด {activeItems}/{totalItems} · ปิดทีละอย่างได้ที่ &quot;สูตรเงินเดือนของบริษัท&quot; (ภาษี) และรายการด้านล่าง · เอาติ๊กออก = ปิดทั้งหมดในครั้งเดียว
        </p>
      ) : (
        <p className={hint}>
          ปิดอยู่ทั้งหมด — ไม่คิด/ไม่หักภาษีใคร และไม่มีชื่อรายการให้เลือก · HR เพิ่มยอดเองได้ที่รอบเงินเดือน › &quot;รายเพิ่ม–รายหัก&quot; › เลือก &quot;อื่นๆ (พิมพ์เอง)&quot; แล้วใส่ชื่อกับจำนวนเงิน · ติ๊ก = เปิดภาษีและทุกชื่อรายการกลับมา แล้วค่อยปิดทีละอัน
        </p>
      )}
      {error && <Notice tone="danger">{error}</Notice>}
    </section>
  );
}

/** ชื่อรายการปรับเพิ่ม/ปรับลด ของบริษัท */
export function ItemsList({ items }: { items: { id: string; name: string; kind: "earning" | "deduction"; taxable: boolean; ssoBase: boolean; active: boolean; savings?: boolean }[] }) {
  const [adding, setAdding] = useState(false);
  const [n, setN] = useState({ name: "", kind: "earning" as "earning" | "deduction", taxable: true, ssoBase: false });
  const { busy, error, run } = useRun();
  return (
    <section className={`${card} flex flex-col gap-3 p-4 sm:p-5`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-base font-bold text-(--ink)">ชื่อรายการปรับเพิ่ม / ปรับลด</h2>
        {!adding && <button type="button" className="text-sm font-semibold text-(--app-strong) underline" onClick={() => setAdding(true)}>+ เพิ่มชื่อรายการ</button>}
      </div>
      <p className={hint}>ใช้เลือกตอนเพิ่มรายการรายคนเท่านั้น · ปิดใช้ = ไม่มีผลอะไร · ค่าคอม/เบี้ยขยัน/OT ที่ระบบคิดให้ ตั้งที่ &quot;คิดประกันสังคมจาก&quot; ด้านบน · &quot;อื่นๆ (พิมพ์เอง)&quot; มีให้เสมอ</p>
      {adding && (
        <div className="grid grid-cols-1 gap-2 rounded-(--radius) border border-dashed border-(--line) bg-(--bg-soft) p-3 sm:grid-cols-[1fr_auto]">
          <input aria-label="ชื่อรายการ" className={field} value={n.name} onChange={(e) => setN({ ...n, name: e.target.value })} placeholder="ชื่อรายการ" />
          <select aria-label="ชนิด" className={field} value={n.kind} onChange={(e) => setN({ ...n, kind: e.target.value as "earning" | "deduction" })}>
            <option value="earning">ปรับเพิ่ม (เงินได้)</option>
            <option value="deduction">ปรับลด (รายการหัก)</option>
          </select>
          {n.kind === "earning" && (
            <div className="flex flex-wrap gap-4 text-sm sm:col-span-2">
              <label className="flex items-center gap-2"><input type="checkbox" className="h-4 w-4" checked={n.taxable} onChange={(e) => setN({ ...n, taxable: e.target.checked })} /> คิดภาษี</label>
              <label className="flex items-center gap-2"><input type="checkbox" className="h-4 w-4" checked={n.ssoBase} onChange={(e) => setN({ ...n, ssoBase: e.target.checked })} /> นับเป็นค่าจ้างคิดประกันสังคม</label>
            </div>
          )}
          <div className="flex gap-2 sm:col-span-2">
            <button type="button" className={outline} onClick={() => setAdding(false)} disabled={busy}>ยกเลิก</button>
            <button type="button" className={navy} disabled={busy || !n.name.trim()} onClick={() => run(() => saveItemAction({ ...n, active: true }), () => { setAdding(false); setN({ name: "", kind: "earning", taxable: true, ssoBase: false }); })}>เพิ่ม</button>
          </div>
        </div>
      )}
      <ul className="flex flex-col divide-y divide-(--line)">
        {items.map((it) => (
          <ItemRow key={it.id} it={it} />
        ))}
      </ul>
      {error && <Notice tone="danger">{error}</Notice>}
    </section>
  );
}

function ItemRow({ it }: { it: { id: string; name: string; kind: "earning" | "deduction"; taxable: boolean; ssoBase: boolean; active: boolean; savings?: boolean } }) {
  const { busy, error, run } = useRun();
  const save = (patch: Partial<typeof it>) => run(() => saveItemAction({ ...it, ...patch }));
  return (
    <li className={`flex flex-wrap items-center justify-between gap-2 py-2 text-sm ${it.active ? "" : "opacity-60"}`}>
      <span><strong>{it.name}</strong> · {it.kind === "earning" ? "ปรับเพิ่ม" : "ปรับลด"}</span>
      <span className="flex flex-wrap items-center gap-3 text-xs">
        {/* ปิดใช้ = แถวนี้ไม่มีผลอะไร → ไม่โชว์ช่องติ๊กให้งง */}
        {it.kind === "earning" && it.active && (
          <>
            <label className="flex items-center gap-1.5"><input type="checkbox" className="h-4 w-4" checked={it.taxable} disabled={busy} onChange={(e) => save({ taxable: e.target.checked })} /> คิดภาษี</label>
            <label className="flex items-center gap-1.5"><input type="checkbox" className="h-4 w-4" checked={it.ssoBase} disabled={busy} onChange={(e) => save({ ssoBase: e.target.checked })} /> คิดประกันสังคม</label>
          </>
        )}
        {it.kind === "deduction" && it.active && (
          <label className="flex items-center gap-1.5"><input type="checkbox" className="h-4 w-4" checked={!!it.savings} disabled={busy} onChange={(e) => save({ savings: e.target.checked })} /> เงินสะสม</label>
        )}
        <button type="button" className="font-semibold text-(--app-strong) underline" disabled={busy} onClick={() => save({ active: !it.active })}>{it.active ? "ปิดใช้" : "เปิดใช้"}</button>
      </span>
      {error && <span className="w-full text-xs text-red-700">{error}</span>}
    </li>
  );
}
