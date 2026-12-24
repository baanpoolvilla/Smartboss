"use client";

import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/modules/report_task/components/ui/dialog";
import { Button } from "@/modules/report_task/components/ui/button";
import { holidayValidityText, naturalExpiryMonth, yearCarryRuleText } from "@/modules/hr/lib/holiday-valid-months";
import { useCalendarTx } from "@/lib/area-tx/calendar";

interface HolidayGrantDetail {
  month: string;
  grantedDays: number;
  remainingDays: number;
  expiresMonth: string;
  holidays: { date: string; name: string }[];
}

interface HolidayDetail {
  leaveTypeId: string;
  name: string;
  availableDays: number;
  expiringDays: number;
  validMonths?: number;
  yearCarryMonths?: number | null;
  grants?: HolidayGrantDetail[];
  used?: { startsOn: string; endsOn: string; days: number; pending: boolean }[];
}

const MONTHS_TH = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const MONTHS_TH_FULL = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];

const MONTHS_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-12" → "ธันวาคม 2569" */
function monthLong(key: string, en: boolean): string {
  const [y, m] = key.split("-").map(Number) as [number, number];
  if (en) return `${MONTHS_EN[m - 1]} ${y}`;
  return `${MONTHS_TH_FULL[m - 1]} ${y + 543}`;
}
/** "2027-02" → "ก.พ. 70" */
function monthShort(key: string, en: boolean): string {
  const [y, m] = key.split("-").map(Number) as [number, number];
  if (en) return `${MONTHS_EN[m - 1]} ${y}`;
  return `${MONTHS_TH[m - 1]} ${String((y + 543) % 100).padStart(2, "0")}`;
}
/** "2026-12-05" → "5 ธ.ค." */
function dayShort(date: string, en: boolean): string {
  const [, m, d] = date.split("-").map(Number) as [number, number, number];
  return `${d} ${(en ? MONTHS_EN : MONTHS_TH)[m - 1]}`;
}
/** สิ้นเดือนของ "2027-02" → "28 ก.พ. 2570" */
function endOfMonthLong(key: string, en: boolean): string {
  const [y, m] = key.split("-").map(Number) as [number, number];
  const last = new Date(y, m, 0).getDate();
  if (en) return `${last} ${MONTHS_EN[m - 1]} ${y}`;
  return `${last} ${MONTHS_TH[m - 1]} ${y + 543}`;
}

/**
 * กดช่อง "Holiday เหลือ" ในการ์ด "วันหยุดของฉัน" (leave-sidebar.tsx) — ได้สิทธิ์มาจากวันหยุดไหน
 * เหลือเท่าไหร่ ใช้ได้ถึงเมื่อไหร่ ใช้ไปแล้ววันไหน และกติกาการนับ · ข้อมูลจาก
 * /api/report-task/hr/holiday-balance?detail=1 (ของตัวเองเท่านั้น)
 */
export function HolidayDetailDialog({
  open,
  onOpenChange,
  month,
  leaveTypeId,
  onBookHoliday,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** เดือนที่ปฏิทินแสดงอยู่ "YYYY-MM" */
  month: string;
  leaveTypeId: string;
  onBookHoliday: () => void;
}) {
  const tx = useCalendarTx();
  const [detail, setDetail] = useState<HolidayDetail | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    fetch(`/api/report-task/hr/holiday-balance?month=${month}&detail=1`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((data: { items?: HolidayDetail[] }) => {
        if (cancelled) return;
        setDetail(data.items?.find((i) => i.leaveTypeId === leaveTypeId) ?? null);
        setFailed(false);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [open, month, leaveTypeId]);

  const grants = detail?.grants ?? [];
  const used = detail?.used ?? [];
  const granted = grants.reduce((sum, g) => sum + g.grantedDays, 0);
  const usedDays = grants.reduce((sum, g) => sum + (g.grantedDays - g.remainingDays), 0);
  const nextExpiring = grants.find((g) => g.remainingDays > 0);
  // สิทธิ์ที่หมดเร็วกว่าปกติเพราะตัดตามรอบปี (ผู้ใช้ 19/11/2569 — ให้พนักงานรู้ว่าทำไมหมดก่อนครบเดือน)
  const yearCut = (g: HolidayGrantDetail) => g.expiresMonth < naturalExpiryMonth(g.month, detail?.validMonths ?? 3);
  // หลายก้อนหมดเดือนเดียวกันได้ (ตัดตามรอบปี: ของ พ.ย. กับ ธ.ค. หมดสิ้น ม.ค. พร้อมกัน) — รวมทุกก้อนในป้ายเตือน
  const expiringGroup = nextExpiring ? grants.filter((g) => g.remainingDays > 0 && g.expiresMonth === nextExpiring.expiresMonth) : [];
  const expiringDays = expiringGroup.reduce((sum, g) => sum + g.remainingDays, 0);
  const beYear = Number(month.slice(0, 4)) + 543;
  // ช่วงต้นปี ยังมีสิทธิ์ของปีก่อนค้าง → บอกกติกาของปีก่อน · ปลายปี → บอกของปีนี้
  const ruleYear = grants.some((g) => g.remainingDays > 0 && Number(g.month.slice(0, 4)) + 543 < beYear) ? beYear - 1 : beYear;
  const yearRule = yearCarryRuleText(detail?.yearCarryMonths, ruleYear, tx.en);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{detail?.name ?? "Holiday"}{tx.raw("k165")}</DialogTitle>
          <p className="text-xs text-[var(--ink-soft)]">{tx.raw("k244")}{monthLong(month, tx.en)}</p>
        </DialogHeader>

        {failed ? (
          <p className="text-sm text-[var(--danger)]">{tx.raw("k245")}</p>
        ) : !detail ? (
          <p className="text-sm text-[var(--ink-soft)]">{tx.raw("k246")}</p>
        ) : (
          <div className="space-y-4">
            <div>
              <p className="flex flex-wrap items-baseline gap-2">
                <span className="text-3xl font-bold tabular-nums">{detail.availableDays}</span>
                <span className="text-sm text-[var(--ink-soft)]">{tx.raw("k247")}{granted}{tx.raw("k248")}{usedDays}
                </span>
              </p>
              {nextExpiring && (
                <p
                  className="mt-2 rounded-lg px-3 py-2 text-xs font-medium"
                  style={{ background: "var(--bg-soft)", color: "var(--tone-warn)" }}
                >
                  {expiringDays}{tx.raw("k249")}{endOfMonthLong(nextExpiring.expiresMonth, tx.en)}{tx.raw("k250")}{expiringGroup.some(yearCut) ? tx.raw("k251") : ""}
                </p>
              )}
              {yearRule && (
                <p className="mt-2 rounded-lg border border-[var(--line)] px-3 py-2 text-xs" data-testid="holiday-year-rule">
                  {yearRule}
                </p>
              )}
            </div>

            <section className="space-y-2">
              <h3 className="text-xs font-semibold text-[var(--ink-soft)]">{tx.raw("k252")}</h3>
              {grants.length === 0 ? (
                <p className="text-sm text-[var(--ink-soft)]">{tx.raw("k253")}{detail.validMonths ?? 3}{tx.raw("k254")}</p>
              ) : (
                grants.map((g) => {
                  const usedPart = g.grantedDays - g.remainingDays;
                  return (
                    <div key={g.month} className="space-y-2 rounded-xl border border-[var(--line)] p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm font-semibold">
                          {monthLong(g.month, tx.en)}{tx.raw("k255")}{g.grantedDays}{tx.raw("k110")}</span>
                        <span
                          className="rounded-full px-2 py-0.5 text-[11px] font-semibold"
                          style={
                            g.remainingDays === 0
                              ? { background: "var(--bg-soft)", color: "var(--ink-soft)" }
                              : { background: "var(--accent)", color: "var(--brand-green-dark)" }
                          }
                        >
                          {g.remainingDays === 0
                            ? tx.raw("k256")
                            : tx("k257", { p0: String(g.remainingDays), p1: String(monthShort(g.expiresMonth, tx.en)), p2: String(yearCut(g) ? tx.raw("k251") : "") })}
                        </span>
                      </div>
                      <div
                        className="flex h-1.5 overflow-hidden rounded-full bg-[var(--bg-soft)]"
                        aria-label={tx("k258", { p0: String(usedPart), p1: String(g.grantedDays) })}
                      >
                        <span className="h-full bg-[var(--ink-soft)] opacity-40" style={{ width: `${(usedPart / g.grantedDays) * 100}%` }} />
                        <span className="h-full bg-[var(--brand-green)]" style={{ width: `${(g.remainingDays / g.grantedDays) * 100}%` }} />
                      </div>
                      {g.holidays.length > 0 ? (
                        <ul className="space-y-0.5 text-[13px]">
                          {g.holidays.map((h) => (
                            <li key={h.date} className="flex gap-2">
                              <span className="w-14 shrink-0 tabular-nums text-[var(--ink-soft)]">{dayShort(h.date, tx.en)}</span>
                              <span className="min-w-0">{h.name}</span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        // HR กำหนดจำนวนวันของเดือนนี้เอง (ไม่ได้มาจากวันในปฏิทิน)
                        <p className="text-xs text-[var(--ink-soft)]">{tx.raw("k259")}</p>
                      )}
                    </div>
                  );
                })
              )}
            </section>

            <section className="space-y-2">
              <h3 className="text-xs font-semibold text-[var(--ink-soft)]">{tx.raw("k260")}</h3>
              {used.length === 0 ? (
                <p className="text-sm text-[var(--ink-soft)]">{tx.raw("k261")}{detail.name}{tx.raw("k262")}</p>
              ) : (
                <ul className="space-y-1.5">
                  {used.map((u) => (
                    <li
                      key={`${u.startsOn}-${u.endsOn}`}
                      className="flex flex-wrap justify-between gap-2 rounded-lg bg-[var(--bg-soft)] px-3 py-2 text-[13px]"
                    >
                      <span>
                        {u.startsOn === u.endsOn ? dayShort(u.startsOn, tx.en) : `${dayShort(u.startsOn, tx.en)} – ${dayShort(u.endsOn, tx.en)}`}{" "}
                        · {u.days}{tx.raw("k110")}</span>
                      {u.pending && <span className="text-xs" style={{ color: "var(--tone-warn)" }}>{tx.raw("k263")}</span>}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="space-y-1">
              <h3 className="text-xs font-semibold text-[var(--ink-soft)]">{tx.raw("k264")}</h3>
              <ul className="list-disc space-y-0.5 pl-5 text-xs leading-relaxed text-[var(--ink-soft)]">
                <li>{tx.raw("k265")}{detail.name}{tx.raw("k266")}</li>
                <li>{holidayValidityText(detail.validMonths, tx.en)}</li>
                {yearRule && <li>{yearRule}</li>}
                <li>{tx.raw("k267")}</li>
                <li>{tx.raw("k268")}</li>
              </ul>
            </section>

            <Button
              onClick={() => {
                onOpenChange(false);
                onBookHoliday();
              }}
            >{tx.raw("k269")}{detail.name}
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
