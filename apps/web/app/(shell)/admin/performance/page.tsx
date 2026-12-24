import { readData } from "@/lib/data-api/read";
import { redirect } from "next/navigation";
import { AlertTriangle, ClipboardList, Minus, TrendingDown, TrendingUp, Wrench } from "lucide-react";
import { requireOrg, hasPermission } from "@smartboss/auth";
import { Card } from "@smartboss/ui/components/card";
import { Button } from "@smartboss/ui/components/button";
import { AppScaffold } from "@/components/module/app-scaffold";
import { ADMIN_PERMS } from "@/modules/admin/permissions";
import { EmptyState } from "@/modules/admin/components/ui";
import Link from "next/link";
import { gradeColor } from "@/lib/performance";
import { monthDisplay, shiftMonth } from "@/lib/performance-month";
import { resolveScorePeriodParam } from "@/lib/score-period";
import { ScorePeriodNotice } from "@/components/score-period-notice";
import { ScorePeriodStatus } from "@/components/score-period-status";
import { getTx } from "@/lib/i18n-server";

/**
 * สรุปผลงานรายคน — รวมคะแนนจากทุกโมดูลไว้ที่เดียว
 *
 * นี่คือหน้าที่ระบบนี้ถูกสร้างมาเพื่อมัน: ผู้บริหารเห็นว่าแต่ละคนเป็นอย่างไร
 * โดยไม่ต้องไล่เปิดทีละโมดูล งานที่ค้างในบอร์ด ใบแจ้งซ่อมที่ปล่อยเลยกำหนด
 * และรอบบำรุงรักษาที่ไม่ได้ทำ ถูกนับรวมเป็นคะแนนเดียวกัน
 *
 * เกณฑ์ทั้งหมด (คะแนนตั้งต้น อัตราหัก เกณฑ์เกรด) ตั้งค่าได้รายบริษัทที่
 * /admin/performance/settings — หน้านี้อ่านค่าที่บริษัทตั้งไว้เสมอ ไม่มีค่าฝังในโค้ด
 *
 * ⚠ เปลี่ยนจากช่วง "N วันล่าสุด" (หน้าต่างเลื่อนไปเรื่อยๆ ที่คาบเกี่ยวสองเดือน
 * ปฏิทินได้) มาเป็น "ทีละเดือนปฏิทิน" ตรงตัว — เพราะคะแนนรายเดือนต้องเทียบกัน
 * ข้ามเดือนได้แน่นอนสำหรับคำนวณโบนัสปลายปี ("เดือนที่แล้วเกรดอะไร เดือนนี้
 * เกรดอะไร") ซึ่งหน้าต่างเลื่อนแบบเดิมตอบไม่ได้ตรงๆ (เจ้าของระบบสั่งแก้ 2569-09-12)
 */
export const dynamic = "force-dynamic";

const TREND_MONTHS = 6;

const SOURCE_META = [
  { key: "report_task", label: "k911", Icon: ClipboardList, color: "var(--mod-report)" },
  { key: "maintenance", label: "k912", Icon: Wrench, color: "var(--mod-maintenance)" },
  { key: "workforce", label: "k913", Icon: AlertTriangle, color: "var(--mod-hr)" },
] as const;

/*
 * สีของเกรดคิดจาก "อันดับ" ไม่ใช่ชื่อ — บริษัทตั้งชื่อเกรดเองได้ (A/B/C หรือ
 * ดีมาก/ดี/พอใช้) ถ้าผูกสีกับตัวอักษรตายตัว เกรดที่ตั้งชื่อเองจะไม่มีสี
 */

export default async function PerformancePage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string }>;
}) {
  const tx = await getTx("people.page");
  const session = await requireOrg();


  const { month: monthParam } = await searchParams;  const _data = await readData("admin.performance", { monthParam });
  if ("redirect" in _data) redirect(_data.redirect as string);
  const { period, month, prevMonthKey, trendMonths, current, previous, trend, readyAtNow, readyAtMonth } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;

  const isCurrentMonth = month === resolveScorePeriodParam(period, undefined);

  const { settings, cards } = current;
  const prevByUser = new Map(previous.cards.map((c) => [c.userId, c]));
  const trendByUser = new Map<string, { month: string; grade: string; score: number }[]>();
  trendMonths.forEach((m, i) => {
    for (const c of trend[i]!.cards) {
      const arr = trendByUser.get(c.userId) ?? [];
      arr.push({ month: m, grade: c.grade, score: c.score });
      trendByUser.set(c.userId, arr);
    }
  });

  const needsAttention = cards.filter((c) => c.score < settings.baseScore);
  const gradeOrder = settings.gradeThresholds.map(([g]) => g);
  const canConfigure = hasPermission(session, ADMIN_PERMS.performanceSettingManage);

  return (
    <AppScaffold title={tx.raw("k914")} width="max-w-none" backHref="/admin">
      <div className="mb-4">
        <ScorePeriodNotice
          period={period}
          readyAt={readyAtNow}
        />
      </div>
      <div className="mb-4">
        <ScorePeriodStatus period={period} month={month} readyAt={readyAtMonth} />
      </div>
      <Card className="mb-4 p-4">
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Link href={`/admin/performance?month=${shiftMonth(month, -1)}`}>
            <Button type="button" variant="outline" size="sm">{tx.raw("k915")}</Button>
          </Link>
          <div className="min-w-[150px] text-center">
            <span className="text-base font-bold text-(--ink)">{monthDisplay(month)}</span>
            {isCurrentMonth && (
              <span className="ml-2 rounded-full bg-(--brand-green)/15 px-2 py-0.5 text-[11px] font-semibold text-(--brand-green)">{tx.raw("k916")}</span>
            )}
          </div>
          {isCurrentMonth ? (
            <Button type="button" variant="outline" size="sm" disabled>{tx.raw("k917")}</Button>
          ) : (
            <Link href={`/admin/performance?month=${shiftMonth(month, 1)}`}>
              <Button type="button" variant="outline" size="sm">{tx.raw("k917")}</Button>
            </Link>
          )}
          {!isCurrentMonth && (
            <Link href="/admin/performance">
              <Button type="button" variant="ghost" size="sm">{tx.raw("k447")}</Button>
            </Link>
          )}
        </div>
      </Card>

      {!settings.enabled && (
        <Card className="mb-3 border-(--tone-warn) p-4 text-sm">
          <span className="font-semibold text-(--tone-warn)">{tx.raw("k918")}</span>{" "}
          <span className="text-(--ink-soft)">{tx.raw("k919")}</span>
        </Card>
      )}

      <p className="mb-3 text-sm text-(--ink-soft)">
        {cards.length}{tx.raw("k920")}{" "}
        {needsAttention.length > 0 ? (
          <span className="font-semibold text-(--tone-warn)">{tx.raw("k921")}{needsAttention.length}{tx.raw("k851")}</span>
        ) : (
          <span className="text-(--tone-ok)">{tx.raw("k922")}</span>
        )}
      </p>

      {canConfigure && (
        <p className="mb-3 text-sm">
          <Link
            href="/admin/performance/settings"
            className="text-(--brand-green) hover:underline"
          >{tx.raw("k923")}</Link>
        </p>
      )}

      {cards.length === 0 ? (
        <EmptyState>{tx.raw("k924")}</EmptyState>
      ) : (
        <div className="flex flex-col gap-2">
          {cards.map((c) => {
            const color = gradeColor(c.grade, gradeOrder);
            const prev = prevByUser.get(c.userId);
            const prevColor = prev ? gradeColor(prev.grade, gradeOrder) : null;
            const delta = prev ? c.score - prev.score : null;
            const history = trendByUser.get(c.userId) ?? [];

            return (
              <Card key={c.userId} className="p-4">
                <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
                  {/* คะแนน + เกรดเดือนนี้ อยู่ซ้ายสุด อ่านได้ในแวบเดียว */}
                  <div className="flex min-w-[76px] flex-col items-center">
                    <span
                      className="text-2xl leading-none font-bold tabular-nums"
                      style={{ color }}
                    >
                      {c.score}
                    </span>
                    <span
                      className="mt-1 rounded-full px-2 py-0.5 text-[11px] font-bold"
                      style={{
                        color,
                        backgroundColor: `color-mix(in srgb, ${color} 14%, transparent)`,
                      }}
                    >{tx.raw("k430")}{c.grade}
                    </span>
                  </div>

                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-(--ink)">
                      <Link href={`/admin/performance/${c.userId}?month=${month}`} className="hover:underline">
                        {c.name}
                      </Link>
                      {c.userId === session.userId && (
                        <span className="ml-2 text-[11px] font-normal text-(--ink-soft)">{tx.raw("k925")}</span>
                      )}
                    </p>
                    <p className="truncate text-xs text-(--ink-soft)">{c.email}</p>

                    {/* เดือนที่แล้วเทียบเดือนนี้ — ตัวเลขที่ต้องใช้ตอนคิดโบนัสปลายปี */}
                    {prev && (
                      <p className="mt-1.5 flex items-center gap-1.5 text-xs">
                        <span className="text-(--ink-soft)">{monthDisplay(prevMonthKey)}:</span>
                        <span
                          className="rounded-full px-1.5 py-0.5 font-semibold"
                          style={{
                            color: prevColor!,
                            backgroundColor: `color-mix(in srgb, ${prevColor} 14%, transparent)`,
                          }}
                        >
                          {prev.grade} · {prev.score}
                        </span>
                        {delta !== null && delta !== 0 && (
                          <span
                            className="flex items-center gap-0.5 font-medium"
                            style={{ color: delta > 0 ? "var(--tone-ok)" : "var(--tone-danger)" }}
                          >
                            {delta > 0 ? (
                              <TrendingUp className="h-3 w-3" />
                            ) : (
                              <TrendingDown className="h-3 w-3" />
                            )}
                            {delta > 0 ? `+${delta}` : delta}
                          </span>
                        )}
                        {delta === 0 && (
                          <span className="flex items-center gap-0.5 text-(--ink-soft)">
                            <Minus className="h-3 w-3" />{tx.raw("k926")}</span>
                        )}
                      </p>
                    )}

                    {c.byCategory.length > 0 && (
                      <ul className="mt-2 flex flex-wrap gap-1.5">
                        {c.byCategory.slice(0, 4).map((cat) => (
                          <li key={cat.category}>
                            <Link
                              href={`/admin/performance/${c.userId}?month=${month}`}
                              className="block rounded-full border border-(--line) px-2 py-0.5 text-[11px] text-(--ink-soft) hover:border-(--ink-soft)"
                              title={tx.raw("k927")}
                            >
                              {cat.label}{" "}
                              <span className={`font-semibold tabular-nums ${cat.points < 0 ? "text-(--tone-danger)" : cat.points > 0 ? "text-(--tone-ok)" : "text-(--ink-soft)"}`}>
                                {cat.points > 0 ? `+${cat.points}` : cat.points}
                              </span>
                              {cat.count > 1 && (
                                <span className="text-(--ink-soft)"> ×{cat.count}</span>
                              )}
                            </Link>
                          </li>
                        ))}
                      </ul>
                    )}

                    {/* เทรนด์ {TREND_MONTHS} เดือนล่าสุด — ดูรวดเดียวได้ว่าดีขึ้น/แย่ลงต่อเนื่องไหม
                        โดยไม่ต้องกดย้อนทีละเดือน (ใช้ตอนสรุปโบนัสปลายปี) */}
                    {history.length > 0 && (
                      <div className="mt-2 flex items-center gap-1">
                        {trendMonths.map((m) => {
                          const h = history.find((x) => x.month === m);
                          const hColor = h ? gradeColor(h.grade, gradeOrder) : "var(--line)";
                          return (
                            <span
                              key={m}
                              title={h ? tx("k928", { p0: String(monthDisplay(m)), p1: String(h.grade), p2: String(h.score) }) : monthDisplay(m)}
                              className="h-2.5 w-2.5 rounded-sm"
                              style={{ backgroundColor: h ? hColor : "var(--line)" }}
                            />
                          );
                        })}
                        <span className="ml-1 text-[10px] text-(--ink-soft)">
                          {TREND_MONTHS}{tx.raw("k929")}</span>
                      </div>
                    )}
                  </div>

                  {/* แยกตามโมดูล — บอกว่าเสียคะแนนมาจากงานฝั่งไหน */}
                  <div className="flex shrink-0 gap-3">
                    {SOURCE_META.map(({ key: src, label: srcKey, Icon, color: srcColor }) => {
                      const v = c.bySource[src];
                      return (
                        <div key={src} className="flex flex-col items-center gap-0.5">
                          <Icon className="h-3.5 w-3.5" style={{ color: srcColor }} />
                          <span
                            className="text-xs font-semibold tabular-nums"
                            style={{ color: v < 0 ? "var(--tone-danger)" : "var(--ink-soft)" }}
                          >
                            {v === 0 ? "—" : v}
                          </span>
                          <span className="text-[10px] text-(--ink-soft)">{tx.raw(srcKey)}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {c.eventCount === 0 ? (
                  <p className="mt-2 text-xs text-(--ink-soft)">{tx.raw("k930")}</p>
                ) : (
                  <Link
                    href={`/admin/performance/${c.userId}?month=${month}`}
                    className="mt-2 inline-block text-xs text-(--brand-green) hover:underline"
                  >{tx.raw("k931")}</Link>
                )}
              </Card>
            );
          })}
        </div>
      )}

      <p className="mt-4 text-xs text-(--ink-soft)">{tx.raw("k431")}{settings.baseScore}{tx.raw("k932")}{" "}
        {monthDisplay(month)}{tx.raw("k933")}</p>
    </AppScaffold>
  );
}
