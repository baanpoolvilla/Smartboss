import { withWorkforceTenant } from "@/modules/report_task/lib/db/workforce-calendar";

/**
 * "ลายเซ็น" ของข้อมูลลงเวลาวันนั้น — เปลี่ยนเมื่อมีสแกนใหม่ คำขอแก้เวลา หรือการตรวจรายการผิดปกติ
 * อ่านแค่จำนวนกับเวลาล่าสุด ไม่อ่านเนื้อหา จึงถามถี่ได้โดยไม่ต้องสร้างหน้าใหม่ (29/12/2569)
 */
export async function attendanceVersion(orgId: string, date: string): Promise<string> {
  const from = new Date(`${date}T00:00:00+07:00`);
  const to = new Date(from.getTime() + 86_400_000);
  const rows = await withWorkforceTenant(orgId, (tx) =>
    tx.$queryRaw<{ v: string }[]>`
      SELECT concat_ws('|',
        (SELECT concat(count(*), ':', max(received_at)) FROM workforce.raw_time_events
          WHERE tenant_id = ${orgId}::uuid AND captured_at >= ${from} AND captured_at < ${to}),
        (SELECT concat(count(*), ':', max(updated_at), ':', max(approved_at)) FROM workforce.time_event_adjustments
          WHERE tenant_id = ${orgId}::uuid AND work_date = ${date}::date),
        (SELECT concat(count(reviewed_at), ':', max(reviewed_at)) FROM workforce.mobile_risk_assessments
          WHERE tenant_id = ${orgId}::uuid AND created_at >= ${from})
      ) AS v
    `,
  );
  return rows[0]?.v ?? "";
}
