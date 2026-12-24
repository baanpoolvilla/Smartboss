import { loadGradeCommissionColumn } from "@/lib/data-api/remote";
import { callData } from "@/lib/data-api/call";
import Link from "next/link";
import { Card } from "@smartboss/ui/components/card";
import { Button } from "@smartboss/ui/components/button";
import { Field, SectionCard, inputClass } from "@/modules/admin/components/ui";
import {
  DEFAULT_RULE_POINTS,
  PERFORMANCE_CATEGORIES,
  type PerformanceCategory,
  type PerformanceSettings,
} from "@/lib/performance";
import { savePerformanceSettingsAction } from "@/app/(shell)/admin/actions";
import { GradeThresholdsEditor } from "@/modules/admin/components/grade-thresholds-editor";
import { scorePeriodOf } from "@/lib/score-period";
import { monthDisplay, shiftMonth } from "@/lib/performance-month";
import { getTx } from "@/lib/i18n-server";

/**
 * ฟอร์มตั้งเกณฑ์คะแนนผลงานของบริษัท — ใช้ร่วมกันสองที่:
 *   /hr/settings/scoring        (ตั้งค่าของระบบบุคคล — ไม่ต้องเด้งออกไปหลังบ้าน)
 *   /admin/performance/settings (หลังบ้าน สำหรับคนที่ไม่ได้ใช้โมดูลบุคคล)
 * ข้อมูลชุดเดียวกัน (core.performance_settings) บันทึกด้วย action เดียวกัน
 *
 * ทุกตัวเลขที่ใช้ตัดสินว่า "ผลงานดีหรือไม่ดี" อยู่ที่นี่ — ไม่มีค่าฝังในโค้ด
 * เพราะแต่ละบริษัทมีมาตรฐานคนละแบบ บางที่สาย 5 นาทีถือว่าสาย บางที่ผ่อนผัน 30 นาที
 */


/**
 * task_late / task_manual_dock ไม่มีกลุ่มในนี้ — สองตัวนี้ไม่เคยถูก rulePoints
 * ที่ตั้งในหน้านี้พาไปใช้จริง:
 *
 *   - task_manual_dock: คะแนนมาจากสติกเกอร์ที่หัวหน้ากดบนการ์ดงาน Kanban
 *   - task_late: sweep อัตโนมัติส่งค่า points มาเองเสมอ (แก้ที่ /report-task/settings)
 *
 * เคยแสดงเป็นช่องกรอกได้ในหน้านี้ทั้งที่ตั้งแล้วไม่มีผล — เอาออกกันเข้าใจผิด
 *
 * report_missed / report_late ต่างจากสองตัวบน — "จำนวนแต้ม" ที่ตั้งในหน้านี้
 * (กลุ่ม "รายงาน" ด้านล่าง) มีผลจริงแล้ว ตั้งแต่ sweep เฟส 2 (ดู
 * lib/report-penalty-sweep.ts + /api/report-task/reports/sweep) ต่อเข้ากับ
 * recordPerformanceEvents ที่มีอยู่แล้ว — แต่ "จะหักจริงไหม" ยังเป็นสวิตช์แยก
 * ต่างหากที่ /report-task/settings (ห้อง Report → หักคะแนน HR, ปิดไว้เป็น
 * ค่าเริ่มต้น) ไม่ใช่ที่นี่ — เห็นเลข rulePoints ที่นี่ไม่ได้แปลว่าหักจริงแล้ว
 */
const REPORT_TASK_SETTINGS_HREF = "/report-task/settings";

/** จัดกลุ่มตามโมดูลต้นทาง ให้หาเจอง่ายกว่าเรียงยาวเป็นพืด */
const GROUPS: { title: string; hint: string; keys: PerformanceCategory[] }[] = [
  {
    title: "k934",
    hint: "k935",
    keys: ["workorder_overdue", "pm_missed"],
  },
  {
    title: "k650",
    hint: "k936",
    keys: ["attendance_late", "attendance_absent"],
  },
  {
    title: "k937",
    hint: "k938",
    keys: ["report_missed", "report_late"],
  },
];

export async function PerformanceSettingsForm({
  settings: s,
  orgId,
  canEditCommission,
}: {
  settings: PerformanceSettings;
  orgId: string;
  /** แก้เงินเดือน/ค่าคอมได้ — ได้คอลัมน์ค่าคอมต่อเกรดในตารางเกรด */
  canEditCommission: boolean;
}) {
  const tx = await getTx("people.page");
  const currentRound = scorePeriodOf(await callData("scorePeriodConfig"), new Date());
  const lastOld = s.gradeHistory[s.gradeHistory.length - 1];
  const gradeNames = s.gradeThresholds.map(([g]) => g);
  const column = canEditCommission ? await loadGradeCommissionColumn(orgId, gradeNames) : null;
  const commissionNote = !canEditCommission
    ? tx.raw("k939")
    : column === null
      ? tx.raw("k940")
      : null;

  return (
    <form action={savePerformanceSettingsAction} className="flex flex-col gap-4">
      <SectionCard
        title={tx.raw("k941")}
        description={tx.raw("k942")}
      >
        <label className="flex items-center gap-2.5 text-sm text-(--ink)">
          <input
            type="checkbox"
            name="enabled"
            value="1"
            defaultChecked={s.enabled}
            className="h-4 w-4"
          />{tx.raw("k943")}</label>
      </SectionCard>

      <SectionCard
        title={tx.raw("k944")}
        description={tx.raw("k945")}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={tx.raw("k321")}>
            <input
              type="number"
              name="baseScore"
              defaultValue={s.baseScore}
              min={0}
              max={1000}
              required
              className={inputClass}
            />
          </Field>
        </div>

        <p className="mt-4 mb-1 text-xs font-medium text-(--ink)">{tx.raw("k946")}</p>
        <p className="mb-2 text-xs text-(--ink-soft)">{tx.raw("k947")}</p>
        <GradeThresholdsEditor
          key={JSON.stringify([s.gradeThresholds, s.gradeHistory.length, column?.values ?? null])}
          commission={column ? { label: column.label, isWeight: column.method === "pool" || column.method === "grade_tier", values: column.values, unset: column.unset } : null}
          commissionNote={commissionNote}
          initial={s.gradeThresholds}
          baseScore={s.baseScore}
          currentRoundLabel={monthDisplay(currentRound)}
          nextRoundLabel={monthDisplay(shiftMonth(currentRound, 1))}
          historyNote={lastOld ? tx("k948", { p0: String(monthDisplay(lastOld.until)), p1: String(lastOld.thresholds.map(([g, m]) => `${g} ${m}`).join(" · ")) }) : null}
        />
      </SectionCard>

      <SectionCard
        title={tx.raw("k949")}
        description={tx.raw("k950")}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label={tx.raw("k951")}
            hint={tx.raw("k952")}
          >
            <input
              type="date"
              name="scoringStartDate"
              defaultValue={s.scoringStartDate?.toISOString().slice(0, 10) ?? ""}
              className={inputClass}
            />
          </Field>
        </div>
        <label className="mt-3 flex items-start gap-2.5 text-sm text-(--ink)">
          <input
            type="checkbox"
            name="missingPunchCountsAsAbsent"
            value="1"
            defaultChecked={s.missingPunchCountsAsAbsent}
            className="mt-1 h-4 w-4"
          />
          <span>{tx.raw("k953")}<span className="block text-xs text-(--ink-soft)">{tx.raw("k954")}</span>
          </span>
        </label>
        {/*
          เอาออกตามคำขอ — เส้นแบ่งขาดงาน (240 นาที) กับช่วงย้อนดูผลลงเวลา
          (45 วัน) ตรึงเป็นค่าคงที่ในโค้ดแทน (ABSENCE_THRESHOLD_MINUTES,
          ATTENDANCE_LOOKBACK_DAYS ใน lib/performance.ts) ไม่ให้ตั้งต่อบริษัท
        */}
      </SectionCard>

      <SectionCard title={tx.raw("k955")} description={tx.raw("k956")}>
        <p className="text-sm text-(--ink-soft)">{tx.raw("k957")}{" "}
          <Link href={REPORT_TASK_SETTINGS_HREF} className="text-(--app-strong) underline">{tx.raw("k958")}</Link>{" "}{tx.raw("k959")}{" "}
          <Link
            href={`${REPORT_TASK_SETTINGS_HREF}?tab=report&section=penalty`}
            className="text-(--app-strong) underline"
          >{tx.raw("k960")}</Link>{" "}{tx.raw("k961")}</p>
      </SectionCard>

      {GROUPS.map((group) => (
        <SectionCard key={group.title} title={tx.raw(group.title)} description={tx.raw(group.hint)}>
          <div className="grid gap-3 sm:grid-cols-2">
            {group.keys.map((key) => (
              <Field
                key={key}
                label={PERFORMANCE_CATEGORIES[key]}
                hint={tx("k962", { p0: String(DEFAULT_RULE_POINTS[key]) })}
              >
                <input
                  type="number"
                  name={`rule_${key}`}
                  defaultValue={s.rulePoints[key]}
                  min={-100}
                  max={100}
                  className={inputClass}
                />
              </Field>
            ))}
          </div>
        </SectionCard>
      ))}

      <Card className="p-4">
        <p className="mb-3 text-xs text-(--ink-soft)">{tx.raw("k963")}</p>
        <Button type="submit" className="w-full sm:w-40">{tx.raw("k964")}</Button>
      </Card>
    </form>
  );
}
