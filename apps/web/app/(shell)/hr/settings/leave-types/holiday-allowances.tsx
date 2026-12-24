import Link from "next/link";
import { holidayValidityText, yearCarryRuleText } from "@/modules/hr/lib/holiday-valid-months";
import { Button } from "@smartboss/ui/components/button";
import { DataTable, Pill, SectionCard, Td, inputClass } from "@/modules/hr/components/ui";
import { formatBuddhistYear, formatDate } from "@/modules/hr/lib/labels";
import type { MonthAllowance } from "@/modules/hr/lib/api";
import { importThaiHolidaysAction, setMonthAllowanceAction } from "../../actions";
import { getAreaTx } from "@/lib/area-tx/server";

const MONTH_NAMES = [
  "มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน",
  "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม",
];

/**
 * ตารางสิทธิ์ Holiday รายเดือนของประเภทที่นับสิทธิ์จากวันหยุดบริษัท
 *
 * ค่าเริ่มต้นของแต่ละเดือน = จำนวนวันหยุดบริษัทในเดือนนั้น (แก้วันหยุดได้ที่หน้า "วันหยุดบริษัท")
 * บางเดือนบริษัทให้ไม่ตรงกับปฏิทิน ⇒ HR ใส่จำนวนทับได้ทีละเดือน · แก้ย้อนหลังแล้วยอดของทุกคนคิดใหม่เอง
 */
export async function HolidayAllowances({
  companyId,
  leaveTypeId,
  leaveTypeName,
  year,
  months,
  validMonths,
  yearCarryMonths,
}: {
  companyId: string;
  leaveTypeId: string;
  leaveTypeName: string;
  year: number;
  months: MonthAllowance[];
  /** สิทธิ์ของแต่ละเดือนใช้ได้กี่เดือน (ตั้งที่ "รูปแบบวันหยุด Holiday") */
  validMonths?: number;
  yearCarryMonths?: number | null;
}) {
  const tx = await getAreaTx("hr-page");
  const yearRule = yearCarryRuleText(yearCarryMonths, year + 543, tx.en);
  const total = months.reduce((sum, m) => sum + m.days, 0);
  return (
    <SectionCard
      title={tx("k139", { p0: String(leaveTypeName), p1: String(tx.en ? year : formatBuddhistYear(year)) })}
      description={tx("k140", { p0: String(holidayValidityText(validMonths, tx.en)), p1: String(yearRule ? ` · ${yearRule}` : ""), p2: String(total) })}
      action={
        <div className="flex flex-wrap justify-end gap-1">
          <form action={importThaiHolidaysAction}>
            <input type="hidden" name="company_id" value={companyId} />
            <input type="hidden" name="year" value={year} />
            <Button
              type="submit"
              size="sm"
              variant="outline"
              title={tx.raw("k141")}
            >{tx.raw("k142")}</Button>
          </form>
          <Link href={`/hr/settings/leave-types?year=${year - 1}`}>
            <Button size="sm" variant="outline">{tx.raw("k143")}</Button>
          </Link>
          <Link href={`/hr/settings/leave-types?year=${year + 1}`}>
            <Button size="sm" variant="outline">{tx.raw("k144")}</Button>
          </Link>
        </div>
      }
    >
      <DataTable head={[tx.raw("k145"), tx.raw("k146"), tx.raw("k147"), tx.raw("k148")]}>
        {months.map((m) => (
          <tr key={m.month} className="border-b border-(--line) last:border-b-0">
            <Td className="whitespace-nowrap font-medium">{tx.label(MONTH_NAMES[Number(m.month.slice(5, 7)) - 1])}</Td>
            <Td>
              {m.holiday_count === 0 ? (
                <span className="text-(--ink-soft)">{tx.raw("k149")}</span>
              ) : (
                <span>
                  {m.holiday_count}{tx.raw("k150")}{" "}
                  <span className="text-xs text-(--ink-soft)">
                    ({m.holidays.map((h) => `${formatDate(h.date, tx.en)} ${h.name}`).join(" · ")})
                  </span>
                </span>
              )}
            </Td>
            <Td className="whitespace-nowrap">
              <span className="font-semibold">{m.days}</span>{" "}
              {m.override_days !== null && <Pill tone="var(--tone-warn)">{tx.raw("k151")}</Pill>}
            </Td>
            <Td>
              <form action={setMonthAllowanceAction} className="flex items-center gap-1">
                <input type="hidden" name="leave_type_id" value={leaveTypeId} />
                <input type="hidden" name="month" value={m.month} />
                <input
                  type="number"
                  name="days"
                  min={0}
                  max={31}
                  required
                  defaultValue={m.days}
                  className={`${inputClass} h-7 w-16 text-xs`}
                  aria-label={tx("k152", { p0: String(leaveTypeName), p1: String(tx.label(MONTH_NAMES[Number(m.month.slice(5, 7)) - 1])) })}
                />
                <Button type="submit" size="sm" variant="outline" className="h-7 px-2 text-xs">{tx.raw("k153")}</Button>
                {m.override_days !== null && (
                  <Button
                    type="submit"
                    name="reset"
                    value="1"
                    formNoValidate
                    size="sm"
                    variant="outline"
                    className="h-7 px-2 text-xs"
                    title={tx("k154", { p0: String(m.holiday_count) })}
                  >{tx.raw("k155")}</Button>
                )}
              </form>
            </Td>
          </tr>
        ))}
      </DataTable>
      <p className="mt-3 text-xs text-(--ink-soft)">{tx.raw("k156")}{" "}
        <Link href="/hr/settings/holidays" className="underline">{tx.raw("k157")}</Link>{" "}{tx.raw("k158")}</p>
    </SectionCard>
  );
}
