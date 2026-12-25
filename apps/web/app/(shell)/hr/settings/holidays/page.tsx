import Link from "next/link";
import { Button } from "@smartboss/ui/components/button";
import { HrPage } from "@/modules/hr/components/hr-page";
import { SettingsSubnav } from "@/modules/hr/components/design-kit";
import { HR_PERMS } from "@/modules/hr/permissions";
import {
  wfFetch,
  wfTry,
  type Company,
  type Employment,
  type HolidayCalendar,
  type HolidayDate,
  type Paged,
} from "@/modules/hr/lib/api";
import {
  DataTable,
  EmptyState,
  NotProvisioned,
  Pill,
  SectionCard,
  Td,
} from "@/modules/hr/components/ui";
import { formatBuddhistYear, formatDate } from "@/modules/hr/lib/labels";
import { deleteHolidayAction } from "../../actions";
import { AddHolidayForm } from "./add-holiday-form";
import { getTx } from "@/lib/i18n-server";

const MONTH_NAMES = [
  "k337", "k338", "k339", "k340", "k341", "k342",
  "k343", "k344", "k345", "k346", "k347", "k348",
];
const DOW = ["k703", "k704", "k705", "k706", "k707", "k708", "k709"];

/** ปฏิทินหนึ่งเดือน — จุดสีคือวันหยุด ชื่อวันหยุดอยู่ใน title ให้ hover ดู */
async function MonthGrid({
  year,
  month,
  holidays,
}: {
  year: number;
  month: number;
  holidays: Map<string, HolidayDate>;
}) {
  const tx = await getTx("people.page");
  const first = new Date(Date.UTC(year, month, 1));
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const leading = first.getUTCDay();

  const cells: (number | null)[] = [
    ...Array.from({ length: leading }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];

  return (
    <div className="rounded-(--radius) border border-(--line) p-2">
      <p className="mb-1 text-center text-xs font-semibold text-(--ink)">
        {tx.raw(MONTH_NAMES[month]!)}
      </p>
      <div className="grid grid-cols-7 gap-0.5 text-center">
        {DOW.map((d) => (
          <span key={d} className="text-[10px] text-(--ink-soft)">
            {tx.raw(d)}
          </span>
        ))}
        {cells.map((day, index) => {
          if (day === null) return <span key={`x${index}`} />;
          const iso = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
          const holiday = holidays.get(iso);
          return (
            <span
              key={iso}
              title={holiday ? `${iso} · ${holiday.name}` : iso}
              className="rounded py-0.5 text-[11px]"
              style={
                holiday
                  ? {
                      color: "var(--danger)",
                      backgroundColor: "color-mix(in srgb, var(--danger) 12%, transparent)",
                      fontWeight: 600,
                    }
                  : undefined
              }
            >
              {day}
            </span>
          );
        })}
      </div>
    </div>
  );
}

export default async function HolidaysPage({
  searchParams,
}: {
  searchParams: Promise<{ year?: string; emp?: string; month?: string }>;
}) {
  const tx = await getTx("people.page");
  const sp = await searchParams;
  const thisYear = new Date().getFullYear();
  const year =
    Number(sp.year) >= 2000 && Number(sp.year) <= 2100 ? Number(sp.year) : thisYear;
  const month = /^\d{4}-\d{2}$/.test(sp.month ?? "")
    ? sp.month!
    : new Date().toISOString().slice(0, 7);

  return (
    <HrPage
      title={tx.raw("k710")}
      backHref="/hr/settings"
      permission={HR_PERMS.settingManage}
      load={async () => {
        const companies = await wfFetch<Paged<Company>>("/companies");
        const companyId = companies.items[0]?.id;
        if (companyId === undefined) return <NotProvisioned what={tx.raw("k711")} />;

        const daysInMonth = new Date(
          Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0),
        ).getUTCDate();
        const monthFrom = `${month}-01`;
        const monthTo = `${month}-${String(daysInMonth).padStart(2, "0")}`;

        const [calendars, employments, shifts] = await Promise.all([
          wfTry<Paged<HolidayCalendar>>(
            `/holiday-calendars?company_id=${companyId}&from=${year}-01-01&to=${year}-12-31`,
          ),
          wfTry<Paged<Employment>>("/employments"),
          wfTry<Paged<{ id: string; name: string; code: string; rest_day: boolean }>>(
            `/shifts?company_id=${companyId}`,
          ),
        ]);

        const people = (employments?.items ?? []).filter((e) => e.terminated_on === null);
        const selectedEmp =
          people.find((e) => e.id === sp.emp)?.id ?? people[0]?.id ?? null;

        // กะที่ติ๊ก "เป็นวันหยุด" คือตัวที่ใช้ทับวันที่พนักงานขอหยุด
        const restShiftId = (shifts?.items ?? []).find((sh) => sh.rest_day)?.id ?? null;
        const workShifts = (shifts?.items ?? [])
          .filter((sh) => !sh.rest_day)
          .map((sh) => ({ id: sh.id, label: `${sh.code} · ${sh.name}` }));

        // วันที่ถูกลงไว้แล้วในเดือนนี้ — เอามาติ๊กไว้ให้ตรงกับของจริง
        const assigned =
          selectedEmp === null
            ? null
            : await wfTry<{ items: { work_date: string; shift_id: string | null }[] }>(
                `/shift-assignments?from=${monthFrom}&to=${monthTo}&employment_id=${selectedEmp}`,
              );
        const initialOff = (assigned?.items ?? [])
          .filter((a) => a.shift_id !== null && a.shift_id === restShiftId)
          .map((a) => a.work_date);

        const dates = (calendars?.items ?? []).flatMap((c) => c.dates);
        const byDate = new Map(dates.map((d) => [d.holiday_date, d]));
        const sorted = [...dates].sort((a, b) =>
          a.holiday_date.localeCompare(b.holiday_date),
        );

        return (
          <div className="flex flex-col gap-6 sm:flex-row sm:items-start">
          <SettingsSubnav active="/hr/settings/holidays" />
          <div className="flex min-w-0 flex-1 flex-col gap-4">
            <SectionCard
              title={tx.raw("k712")}
              description={tx.raw("k713")}
            >
              <Link prefetch={false}
                href="/hr/employees"
                className="text-sm text-(--app-strong) hover:underline"
              >{tx.raw("k714")}</Link>
            </SectionCard>

            <SectionCard
              title={tx.raw("k715")}
              description={tx.raw("k716")}
            >
              <AddHolidayForm companyId={companyId} defaultDate={`${year}-01-01`} />
            </SectionCard>

            <SectionCard
              title={tx("k717", { p0: String((tx.en ? year : formatBuddhistYear(year))) })}
              description={tx("k718", { p0: String(dates.length) })}
              action={
                <div className="flex gap-1">
                  {[year - 1, year, year + 1].map((y) => (
                    <Link prefetch={false} key={y} href={`/hr/settings/holidays?year=${y}`}>
                      <Button size="sm" variant={y === year ? "primary" : "outline"}>
                        {tx.en ? y : formatBuddhistYear(y)}
                      </Button>
                    </Link>
                  ))}
                </div>
              }
            >
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                {Array.from({ length: 12 }, (_, m) => (
                  <MonthGrid key={m} year={year} month={m} holidays={byDate} />
                ))}
              </div>
            </SectionCard>

            <SectionCard title={tx("k719", { p0: String((tx.en ? year : formatBuddhistYear(year))) })}>
              {sorted.length === 0 ? (
                <EmptyState>{tx.raw("k720")}</EmptyState>
              ) : (
                <DataTable head={[tx.raw("k721"), tx.raw("k722"), tx.raw("k723"), tx.raw("k724")]}>
                  {sorted.map((d) => (
                    <tr key={d.id} className="hover:bg-(--bg-soft)">
                      <Td className="text-xs">{formatDate(d.holiday_date, tx.en)}</Td>
                      <Td className="font-medium">{d.name}</Td>
                      <Td>
                        {d.paid ? (
                          <Pill tone="var(--tone-ok)">{tx.raw("k725")}</Pill>
                        ) : (
                          <Pill tone="var(--tone-muted)">{tx.raw("k726")}</Pill>
                        )}
                      </Td>
                      <Td>
                        <form action={deleteHolidayAction}>
                          <input type="hidden" name="holidayDateId" value={d.id} />
                          <Button type="submit" size="sm" variant="danger">{tx.raw("k724")}</Button>
                        </form>
                      </Td>
                    </tr>
                  ))}
                </DataTable>
              )}
              <p className="mt-3 text-xs text-(--ink-soft)">{tx.raw("k727")}</p>
            </SectionCard>
          </div>
          </div>
        );
      }}
    />
  );
}
