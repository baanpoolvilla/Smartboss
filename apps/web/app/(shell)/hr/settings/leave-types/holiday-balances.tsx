import Link from "next/link";
import { Button } from "@smartboss/ui/components/button";
import { DataTable, EmptyState, Pill, SectionCard, Td } from "@/modules/hr/components/ui";
import type { HolidayBalanceRow } from "@/modules/hr/lib/api";
import { AddHolidayDays } from "./add-holiday-days";
import { getAreaTx } from "@/lib/area-tx/server";
import type { AreaTx } from "@/lib/area-tx/core";

const MONTH_NAMES = [
  "มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน",
  "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม",
];
const MONTH_SHORT = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];

function shiftMonth(month: string, delta: number): string {
  const index = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + delta;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

const shortOf = (month: string) => MONTH_SHORT[Number(month.slice(5, 7)) - 1];

/** "13 ต.ค. วันนวมินทรมหาราช · วันแม่" — วันที่ไม่รู้ชื่อรวมเป็น "อีก N วัน" */
function dayNames(tx: AreaTx, days: { date: string | null; name: string }[]): string {
  const named = days
    .filter((d) => d.date !== null || d.name !== "")
    .map((d) => (d.date ? `${Number(d.date.slice(8, 10))} ${tx.label(shortOf(d.date))} ${d.name}` : d.name));
  const unnamed = days.length - named.length;
  return [...named, ...(unnamed > 0 ? [tx("k159", { p0: String(unnamed) })] : [])].join(" · ");
}

/**
 * ยอด Holiday คงเหลือของพนักงานทุกคน ณ เดือนหนึ่ง — ให้ HR เห็นว่าใครเหลือกี่วัน
 * และใครมีวันที่ต้องใช้ภายในเดือนนั้น (สิทธิ์ของแต่ละเดือนใช้ได้ภายใน 3 เดือน เกินนั้นตัดทิ้ง)
 * เรียงคนที่มีวันใกล้หมดอายุขึ้นก่อน — กลุ่มที่ HR ต้องเตือนให้รีบใช้
 */
export async function HolidayBalances({
  leaveTypeId,
  leaveTypeName,
  month,
  year,
  rows,
}: {
  /** มี = แสดงปุ่ม "+ เพิ่มวัน" รายคน */
  leaveTypeId?: string;
  leaveTypeName: string;
  month: string;
  /** ปีของตารางสิทธิ์รายเดือนด้านบน — คงไว้ในลิงก์เปลี่ยนเดือนไม่ให้ตารางนั้นเด้งกลับปีปัจจุบัน */
  year: number;
  rows: (HolidayBalanceRow & { name: string; code: string })[];
}) {
  const tx = await getAreaTx("hr-page");
  const sorted = [...rows].sort(
    (a, b) => b.expiring_days - a.expiring_days || b.available_days - a.available_days || a.name.localeCompare(b.name, "th"),
  );
  const expiringPeople = rows.filter((r) => r.expiring_days > 0).length;
  const link = (target: string) => `/hr/settings/leave-types?year=${year}&month=${target}#holiday-balances`;

  return (
    <div id="holiday-balances">
      <SectionCard
        title={tx("k160", { p0: String(leaveTypeName), p1: String(tx.label(MONTH_NAMES[Number(month.slice(5, 7)) - 1])), p2: String(Number(month.slice(0, 4)) + (tx.en ? 0 : 543)) })}
        description={
          expiringPeople > 0
            ? tx("k161", { p0: String(expiringPeople) })
            : tx.raw("k162")
        }
        action={
          <div className="flex gap-1">
            <Link href={link(shiftMonth(month, -1))}>
              <Button size="sm" variant="outline">{tx.raw("k163")}</Button>
            </Link>
            <Link href={link(shiftMonth(month, 1))}>
              <Button size="sm" variant="outline">{tx.raw("k164")}</Button>
            </Link>
          </div>
        }
      >
        {sorted.length === 0 ? (
          <EmptyState>{tx.raw("k165")}</EmptyState>
        ) : (
          <DataTable head={[tx.raw("k3"), tx.raw("k166"), tx.raw("k167"), tx.raw("k168"), tx.raw("k169"), ...(leaveTypeId ? [""] : [])]}
            headAlign={["left", "center", "center", "left", "center", "right"]}
          >
            {sorted.map((r) => (
              <tr key={r.employment_id} className="border-b border-(--line) last:border-b-0">
                <Td>
                  <span className="font-medium">{r.name}</span>{" "}
                  <span className="text-xs text-(--ink-soft)">{r.code}</span>
                </Td>
                <Td align="center" className="tabular-nums">{r.used_days}</Td>
                <Td align="center" className="tabular-nums">
                  <span className={r.available_days > 0 ? "font-semibold" : "text-(--ink-soft)"}>{r.available_days}</span>
                </Td>
                <Td>
                  {r.buckets.length === 0 ? (
                    <span className="text-(--ink-soft)">—</span>
                  ) : (
                    <div className="space-y-1 text-xs">
                      {r.buckets.map((b) => (
                        <div key={b.month}>
                          <div>{tx("k170", { p0: String(tx.label(shortOf(b.month))), p1: String(b.remaining_days), p2: String(tx.label(shortOf(b.expires_month))) })}</div>
                          {b.days && b.days.length > 0 && <div className="text-(--ink-soft)">{dayNames(tx, b.days)}</div>}
                        </div>
                      ))}
                    </div>
                  )}
                </Td>
                <Td align="center">
                  {r.expiring_days > 0 ? (
                    <Pill tone="var(--tone-warn)">{r.expiring_days}{tx.raw("k150")}</Pill>
                  ) : (
                    <span className="text-(--ink-soft)">—</span>
                  )}
                </Td>
                {leaveTypeId && (
                  <Td align="right">
                    <AddHolidayDays leaveTypeId={leaveTypeId} employmentId={r.employment_id} name={r.name} month={month} />
                  </Td>
                )}
              </tr>
            ))}
          </DataTable>
        )}
      </SectionCard>
    </div>
  );
}
