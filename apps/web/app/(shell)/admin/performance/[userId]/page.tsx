import { readData } from "@/lib/data-api/read";
import { redirect, notFound } from "next/navigation";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Card } from "@smartboss/ui/components/card";
import { AppScaffold } from "@/components/module/app-scaffold";
import { EmptyState } from "@/modules/admin/components/ui";
import { eventDay, gradeColor, PERFORMANCE_CATEGORIES } from "@/lib/performance";
import { monthDisplay } from "@/lib/performance-month";
import { getTx } from "@/lib/i18n-server";

/**
 * ที่มาของคะแนนคนหนึ่งคนในเดือนหนึ่งเดือน — ทีละเหตุการณ์พร้อมวันที่
 *
 * เดิมหน้าสรุป (/admin/performance) โชว์แค่ยอดรวมตามหมวด ("ขาดงาน −45 ×9")
 * ผู้บริหารเห็นว่าหักเยอะแต่ตอบไม่ได้ว่าหักวันไหนบ้าง ทำไมถึงหัก — พนักงานเองก็
 * โต้แย้งไม่ได้ว่าครั้งไหนผิดพลาด หน้านี้ไล่คืนจากยอดรวมไปหาเหตุการณ์ดิบทุกอัน
 * ที่ประกอบเป็นยอดนั้น ในช่วงเดือนเดียวกับที่หน้าสรุปกำลังดูอยู่พอดี
 */
export const dynamic = "force-dynamic";

export default async function PerformanceUserDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ userId: string }>;
  searchParams: Promise<{ month?: string }>;
}) {
  const tx = await getTx("people.page");


  const { userId } = await params;
  const { month: monthParam } = await searchParams;  const _data = await readData("admin.performanceUserId", { userId, monthParam });
  if ("redirect" in _data) redirect(_data.redirect as string);
  if ("notFound" in _data) notFound();
  const { month, settings, card, events } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;

  const gradeOrder = settings.gradeThresholds.map(([g]) => g);
  const color = gradeColor(card.grade, gradeOrder);

  return (
    <AppScaffold
      title={card.name}
      width="max-w-none"
      backHref={`/admin/performance?month=${month}`}
    >
      <Link
        href={`/admin/performance?month=${month}`}
        className="mb-3 inline-flex items-center gap-1 text-sm text-(--ink-soft) hover:text-(--ink)"
      >
        <ArrowLeft className="h-3.5 w-3.5" />{tx.raw("k991")}</Link>

      <Card className="mb-4 p-4">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex min-w-[76px] flex-col items-center">
            <span className="text-2xl leading-none font-bold tabular-nums" style={{ color }}>
              {card.score}
            </span>
            <span
              className="mt-1 rounded-full px-2 py-0.5 text-[11px] font-bold"
              style={{ color, backgroundColor: `color-mix(in srgb, ${color} 14%, transparent)` }}
            >{tx.raw("k430")}{card.grade}
            </span>
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-(--ink)">{card.name}</p>
            <p className="truncate text-xs text-(--ink-soft)">{card.email}</p>
            <p className="mt-1 text-xs text-(--ink-soft)">
              {monthDisplay(month)}{tx.raw("k992")}{settings.baseScore} ·{" "}
              {card.eventCount === 0 ? tx.raw("k993") : tx("k994", { p0: String(card.eventCount) })}
            </p>
          </div>
        </div>
      </Card>

      {events.length === 0 ? (
        <EmptyState>{tx.raw("k930")}</EmptyState>
      ) : (
        <div className="flex flex-col gap-1.5">
          {events.map((ev) => {
            const label =
              PERFORMANCE_CATEGORIES[ev.category as keyof typeof PERFORMANCE_CATEGORIES] ??
              ev.category;
            const points = Number(ev.points);
            const workDate = eventDay(ev.occurredAt);
            // work_order เชื่อมไปดูใบงานจริงได้ตรงๆ — refType อื่น (attendance_day,
            // pm_schedule, task) ยังไม่มีหน้ารายละเอียดที่ลิงก์ตรงได้ปลอดภัย แต่
            // note ที่บันทึกไว้ตอนหักคะแนนมีรายละเอียดพอที่จะตอบว่า "ทำไม" อยู่แล้ว
            const workOrderHref =
              ev.refType === "work_order" && ev.refId ? `/maintenance/work-orders/${ev.refId.split(":")[0]}` : null;

            return (
              <Card key={ev.id} className="flex items-center gap-3 p-3">
                <div className="w-24 shrink-0 text-xs text-(--ink-soft)">
                  {new Date(workDate).toLocaleDateString(tx.en ? "en-GB" : "th-TH", {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                    calendar: "buddhist",
                  })}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-(--ink)">{label}</p>
                  {ev.note && (
                    <p className="truncate text-xs text-(--ink-soft)" title={ev.note}>
                      {ev.note}
                    </p>
                  )}
                </div>
                <span
                  className="shrink-0 text-sm font-semibold tabular-nums"
                  style={{ color: points < 0 ? "var(--tone-danger)" : "var(--tone-ok)" }}
                >
                  {points > 0 ? `+${points}` : points}
                </span>
                {workOrderHref && (
                  <Link
                    href={workOrderHref}
                    className="shrink-0 text-xs text-(--brand-green) hover:underline"
                  >{tx.raw("k995")}</Link>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </AppScaffold>
  );
}
