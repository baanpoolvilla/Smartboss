import Link from "next/link";
import { Button } from "@smartboss/ui/components/button";
import { HrPage } from "@/modules/hr/components/hr-page";
import { SettingsSubnav } from "@/modules/hr/components/design-kit";
import { HR_PERMS } from "@/modules/hr/permissions";
import {
  wfFetch,
  wfTry,
  type Company,
  type Paged,
} from "@/modules/hr/lib/api";
import {
  DataTable,
  EmptyState,
  Field,
  NotProvisioned,
  Pill,
  SectionCard,
  StatusBadge,
  Td,
  inputClass,
} from "@/modules/hr/components/ui";
import { createShiftAction, createWorkPolicyAction } from "../actions";
import { requireOrg } from "@smartboss/auth";
import { callData } from "@/lib/data-api/call";
import { getTx } from "@/lib/i18n-server";

interface Shift {
  id: string;
  company_id: string;
  code: string;
  name: string;
  start_minutes: number;
  end_minutes: number;
  rest_day: boolean;
  status: string;
  breaks: {
    start_minutes: number;
    duration_minutes: number;
    paid: boolean;
    auto_deduct: boolean;
  }[];
}

interface WorkPolicy {
  id: string;
  code: string;
  name: string;
  late_mode: string;
  grace_minutes: number;
  ot_requires_approval: boolean;
  ot_on_workdays: boolean;
}

/** 480 → "08:00" · เกิน 1440 = ข้ามวัน แสดง +1 */
/**
 * ระบบหักคะแนนลงเวลาของกะนี้ตอนไหน — เลิกกะ + 2 ชม. แล้วรอบเช็ก :59 ถัดไป (dockFinishedShifts)
 * ตรงกับ SHIFT_SETTLE_MS ใน lib/attendance-performance.ts
 */
function dockTimeLabel(endMinutes: number, nextDay: string): string {
  const settle = endMinutes + 120;
  const runHour = Math.ceil((settle - 59) / 60); // ชั่วโมงของรอบ :59 แรกที่ไม่ก่อนเวลานิ่ง
  const day = Math.floor(runHour / 24);
  const hour = String(runHour % 24).padStart(2, "0");
  return `${hour}:59${day > 0 ? nextDay : ""}`;
}

/** เกรดพร้อมใช้ตอนไหนเมื่อกะนี้เลิกช้าที่สุด — 30 นาทีหลังรอบที่หักกะนี้ (scorePeriodReadyAt ใน lib/score-period.ts) */
function readyTimeLabel(endMinutes: number): string {
  const runHour = Math.ceil((endMinutes + 120 - 59) / 60);
  return `${String((runHour + 1) % 24).padStart(2, "0")}:30`;
}

function minutesToClock(minutes: number | null): string {
  if (minutes === null || minutes === undefined) return "—";
  const day = Math.floor(minutes / 1440);
  const withinDay = minutes - day * 1440;
  const hour = String(Math.floor(withinDay / 60)).padStart(2, "0");
  const minute = String(withinDay % 60).padStart(2, "0");
  return day > 0 ? `${hour}:${minute} (+${day})` : `${hour}:${minute}`;
}

/** ต้องตรงกับ late_mode ใน createWorkPolicySchema — STRICT | GRACE | FLEX */
const LATE_MODE: Record<string, string> = {
  STRICT: "k555",
  GRACE: "k556",
  FLEX: "k557",
};

/*
 * ตั้งค่าส่วนที่มีหน้าจอของตัวเองอยู่แล้ว "นอก" ต้นไม้ /hr/settings — ที่เหลือ
 * (วันหยุด/อุปกรณ์/ชุดกฎ/เกณฑ์คะแนน) ย้ายเข้า sub-nav ของหน้าตั้งค่าแล้ว
 * (SettingsSubnav) ไม่ต้องมีลิงก์ซ้ำอีกที่นี่
 */
const ELSEWHERE: { href: string; label: string; hint: string }[] = [
  {
    href: "/hr/employees",
    label: "k558",
    hint: "k559",
  },
  /*
   * ย้ายโค้ดจริงมาไว้ที่นี่ไม่ได้ — หน้าจัดการสติกเกอร์ผูกกับ StoreHydrator
   * ที่ติดตั้งเฉพาะใน layout ของโมดูล report_task เท่านั้น เอามาวางนอกโมดูล
   * ปุ่ม "บันทึก" จะกดได้แต่ข้อมูลไม่ถูกส่งไปเซิร์ฟเวอร์จริง (ซิงก์ไม่ทำงาน)
   * ⇒ ลิงก์ตรงไปหน้าจริงพร้อม deep-link เปิดแท็บ/หัวข้อที่ถูกต้องให้เลย
   */
  {
    href: "/report-task/settings?tab=task&section=stickers",
    label: "k560",
    hint: "k561",
  },
];

/**
 * หน้า index ของ /hr/settings — กะทำงาน + นโยบายการมาสาย
 *
 * ประเภทการลาแยกไปอยู่ /hr/settings/leave-types แล้ว ส่วนวันหยุด/อุปกรณ์/
 * ชุดกฎ/เกณฑ์คะแนนอยู่ในหน้าย่อยอื่นของ /hr/settings เช่นกัน — ดู SettingsSubnav
 */
export default async function HrSettingsPage() {
  const tx = await getTx("people.page");
  return (
    <HrPage
      title={tx.raw("k562")}
      permission={HR_PERMS.settingManage}
      load={async () => {
        const companies = await wfFetch<Paged<Company>>("/companies");
        const companyId = companies.items[0]?.id;
        if (companyId === undefined) {
          return <NotProvisioned what={tx.raw("k563")} />;
        }

        const session = await requireOrg();
        const [shifts, policies, usage] = await Promise.all([
          wfTry<Paged<Shift>>(`/shifts?company_id=${companyId}`),
          wfTry<Paged<WorkPolicy>>("/work-policies"),
          // คนที่อยู่แต่ละกะใน 30 วันที่ผ่านมา (จากผลลงเวลา) — ให้เห็นว่ากะไหนใช้จริง · null = ไม่ได้ผูกกะ
          callData("shiftUsage"),
        ]);
        const peopleByShift = new Map(usage.map((u) => [u.shift_id, u.people] as const));
        const noShiftPeople = peopleByShift.get(null) ?? 0;
        // กะทำงาน (ไม่ใช่วันหยุด) ที่ยังเปิดใช้ เลิกช้าที่สุด — ตัวกำหนดว่าเกรดพร้อมใช้ตอนไหน (score-period.ts)
        const latest = (shifts?.items ?? [])
          .filter((sh) => sh.status === "ACTIVE" && !sh.rest_day)
          .sort((a, b) => b.end_minutes - a.end_minutes)[0];

        const today = new Date().toISOString().slice(0, 10);

        return (
          <div className="flex flex-col gap-6 sm:flex-row sm:items-start">
          <SettingsSubnav active="/hr/settings" />
          <div className="flex min-w-0 flex-1 flex-col gap-4">
            <SectionCard
              title={tx.raw("k564")}
              description={tx.raw("k565")}
            >
              {/* สรุปให้ HR รู้ว่ากะของบริษัททำให้เกรดพร้อมใช้ตอนไหน */}
              <div className="mb-3 rounded-(--radius) border border-(--line) bg-(--bg-soft) px-3 py-2 text-sm text-(--ink)">
                {/* เลิกกะ + 2 ชม. เลยเที่ยงคืน (กะดึก หรือกะเลิกดึก) ⇒ เกรดพร้อมใช้หลังรอบที่หักกะนั้น */}
                {latest && latest.end_minutes + 120 > 1440 ? (
                  <>
                    <b>{latest.end_minutes > 1440 ? tx.raw("k566") : tx.raw("k567")}</b>{tx.raw("k568")}{latest.name}{tx.raw("k569")}{" "}
                    {minutesToClock(latest.end_minutes)}{tx.raw("k570")}{dockTimeLabel(latest.end_minutes, tx.raw("k757"))}{tx.raw("k571")}{readyTimeLabel(latest.end_minutes)}{tx.raw("k572")}</>
                ) : (
                  <>
                    <b>{tx.raw("k573")}</b>
                    {latest ? tx("k574", { p0: String(latest.name), p1: String(minutesToClock(latest.end_minutes)) }) : ""}{tx.raw("k575")}</>
                )}
                <span className="block text-xs text-(--ink-soft)">{tx.raw("k576")}{noShiftPeople > 0 ? tx("k577", { p0: String(noShiftPeople) }) : ""}{tx.raw("k578")}</span>
              </div>
              {!shifts || shifts.items.length === 0 ? (
                <EmptyState>{tx.raw("k579")}</EmptyState>
              ) : (
                <DataTable
                  head={[tx.raw("k580"), tx.raw("k375"), tx.raw("k581"), tx.raw("k582"), tx.raw("k583"), tx.raw("k584"), tx.raw("k585"), tx.raw("k586"), tx.raw("k72")]}
                >
                  {shifts.items.map((shift) => {
                    const breakMinutes = shift.breaks.reduce(
                      (sum, b) => sum + b.duration_minutes,
                      0
                    );
                    return (
                      <tr key={shift.id} className="hover:bg-(--bg-soft)">
                        <Td className="font-medium">{shift.name}</Td>
                        <Td className="font-mono text-xs text-(--ink-soft)">{shift.code}</Td>
                        <Td>{minutesToClock(shift.start_minutes)}</Td>
                        <Td>
                          {minutesToClock(shift.end_minutes)}{" "}
                          {shift.end_minutes > 1440 && (
                            <Pill tone="var(--tone-warn)">{tx.raw("k587")}</Pill>
                          )}
                        </Td>
                        <Td>{breakMinutes > 0 ? tx("k588", { p0: String(breakMinutes) }) : "—"}</Td>
                        <Td>
                          {shift.rest_day ? (
                            <Pill tone="var(--tone-info)">{tx.raw("k589")}</Pill>
                          ) : (
                            <Pill tone="var(--tone-ok)">{tx.raw("k590")}</Pill>
                          )}
                        </Td>
                        <Td numeric>{peopleByShift.get(shift.id) ?? 0}</Td>
                        <Td>{shift.rest_day ? "—" : dockTimeLabel(shift.end_minutes, tx.raw("k757"))}</Td>
                        <Td>
                          <StatusBadge value={shift.status} />
                        </Td>
                      </tr>
                    );
                  })}
                </DataTable>
              )}
            </SectionCard>

            <SectionCard
              title={tx.raw("k591")}
              description={tx.raw("k592")}
            >
              <form
                action={createShiftAction}
                className="grid grid-cols-1 gap-3 sm:grid-cols-3"
              >
                <input type="hidden" name="company_id" value={companyId} />
                <Field label={tx.raw("k593")}>
                  <input
                    name="name"
                    required
                    maxLength={120}
                    placeholder={tx.raw("k594")}
                    className={inputClass}
                  />
                </Field>
                <Field label={tx.raw("k595")} hint={tx.raw("k596")}>
                  <select name="work_policy_id" defaultValue="" className={inputClass}>
                    <option value="">{tx.raw("k597")}</option>
                    {(policies?.items ?? []).map((policy) => (
                      <option key={policy.id} value={policy.id}>
                        {policy.name}
                        {policy.late_mode === "GRACE"
                          ? tx("k598", { p0: String(policy.grace_minutes) })
                          : ` · ${LATE_MODE[policy.late_mode] ? tx.raw(LATE_MODE[policy.late_mode]!) : policy.late_mode}`}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label={tx.raw("k599")}>
                  <input type="time" name="start" required className={inputClass} />
                </Field>
                <Field label={tx.raw("k600")}>
                  <input type="time" name="end" required className={inputClass} />
                </Field>
                <div className="flex flex-col justify-end gap-2 pb-1 text-sm">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      name="crosses_midnight"
                      value="1"
                      className="h-4 w-4"
                    />{tx.raw("k587")}</label>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" name="rest_day" value="1" className="h-4 w-4" />{tx.raw("k601")}</label>
                </div>
                <div className="sm:col-span-3">
                  <Button type="submit" className="sm:w-40">{tx.raw("k602")}</Button>
                </div>
              </form>
              <p className="mt-3 text-xs text-(--ink-soft)">{tx.raw("k603")}<Link prefetch={false}
                  href="/hr/employees"
                  className="mx-1 text-(--app-strong) hover:underline"
                >{tx.raw("k604")}</Link>{tx.raw("k605")}</p>
            </SectionCard>

            <SectionCard
              title={tx.raw("k606")}
              description={tx.raw("k607")}
            >
              {!policies || policies.items.length === 0 ? (
                <p className="text-sm text-(--ink-soft)">{tx.raw("k608")}</p>
              ) : (
                <DataTable
                  head={[tx.raw("k609"), tx.raw("k610"), tx.raw("k556"), tx.raw("k611"), tx.raw("k612")]}
                >
                  {policies.items.map((policy) => (
                    <tr key={policy.id} className="hover:bg-(--bg-soft)">
                      <Td className="font-medium">{policy.name}</Td>
                      <Td>{LATE_MODE[policy.late_mode] ? tx.raw(LATE_MODE[policy.late_mode]!) : policy.late_mode}</Td>
                      <Td align="right">{policy.grace_minutes}{tx.raw("k613")}</Td>
                      <Td>
                        {policy.ot_requires_approval ? (
                          <Pill tone="var(--tone-warn)">{tx.raw("k614")}</Pill>
                        ) : (
                          <Pill tone="var(--tone-muted)">{tx.raw("k615")}</Pill>
                        )}
                      </Td>
                      <Td>
                        {policy.ot_on_workdays ? (
                          <Pill tone="var(--tone-ok)">{tx.raw("k616")}</Pill>
                        ) : (
                          <Pill tone="var(--tone-muted)">{tx.raw("k617")}</Pill>
                        )}
                      </Td>
                    </tr>
                  ))}
                </DataTable>
              )}
            </SectionCard>

            <SectionCard
              title={tx.raw("k618")}
              description={tx.raw("k619")}
            >
              <form
                action={createWorkPolicyAction}
                className="grid grid-cols-1 gap-3 sm:grid-cols-3"
              >
                <input type="hidden" name="company_id" value={companyId} />
                <Field label={tx.raw("k620")}>
                  <input
                    name="name"
                    required
                    maxLength={120}
                    placeholder={tx.raw("k621")}
                    className={inputClass}
                  />
                </Field>
                <Field label={tx.raw("k622")}>
                  <input
                    type="date"
                    name="effective_from"
                    required
                    defaultValue={today}
                    className={inputClass}
                  />
                </Field>

                <Field label={tx.raw("k623")}>
                  <select name="late_mode" defaultValue="GRACE" className={inputClass}>
                    <option value="GRACE">{tx.raw("k624")}</option>
                    <option value="STRICT">{tx.raw("k625")}</option>
                    <option value="FLEX">{tx.raw("k626")}</option>
                  </select>
                </Field>
                <Field label={tx.raw("k627")} hint={tx.raw("k628")}>
                  <input
                    type="number"
                    name="grace_minutes"
                    min={0}
                    max={240}
                    defaultValue={15}
                    className={inputClass}
                  />
                </Field>
                <Field label={tx.raw("k629")}>
                  <select
                    name="grace_deduction"
                    defaultValue="EXCESS_OVER_GRACE"
                    className={inputClass}
                  >
                    <option value="EXCESS_OVER_GRACE">{tx.raw("k630")}</option>
                    <option value="FULL_FROM_SCHEDULED">{tx.raw("k631")}</option>
                  </select>
                </Field>

                <Field label={tx.raw("k632")} hint="0-240">
                  <input
                    type="number"
                    name="early_out_tolerance_minutes"
                    min={0}
                    max={240}
                    defaultValue={0}
                    className={inputClass}
                  />
                </Field>
                <div className="flex items-end pb-3 text-sm">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      name="ot_requires_approval"
                      value="1"
                      defaultChecked
                      className="h-4 w-4"
                    />{tx.raw("k633")}</label>
                </div>
                <div className="flex items-end pb-3 text-sm">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      name="ot_on_workdays"
                      value="1"
                      className="h-4 w-4"
                    />{tx.raw("k634")}</label>
                </div>
                <div className="flex items-end">
                  <Button type="submit" className="sm:w-40">{tx.raw("k635")}</Button>
                </div>
              </form>
              <p className="mt-3 text-xs text-(--ink-soft)">{tx.raw("k636")}</p>
            </SectionCard>

            <SectionCard
              title={tx.raw("k637")}
              description={tx.raw("k638")}
            >
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {ELSEWHERE.map((item) => (
                  <Link prefetch={false}
                    key={item.href}
                    href={item.href}
                    className="rounded-(--radius) border border-(--line) p-3 transition-colors hover:bg-(--bg-soft)"
                  >
                    <span className="block text-sm font-medium text-(--app-strong)">
                      {tx.raw(item.label)}
                    </span>
                    <span className="mt-0.5 block text-xs text-(--ink-soft)">
                      {tx.raw(item.hint)}
                    </span>
                  </Link>
                ))}
              </div>
            </SectionCard>
          </div>
          </div>
        );
      }}
    />
  );
}
