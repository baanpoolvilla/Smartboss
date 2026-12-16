import Link from "next/link";
import type { OrgSession } from "@smartboss/auth";
import { prisma } from "@smartboss/database";
import { Button } from "@smartboss/ui/components/button";
import { EmptyState, Pill, SectionCard } from "@/modules/hr/components/ui";
import { buildPeriodScorecards, gradeOf, loadPerformanceSettings } from "@/lib/performance";
import { monthDisplay } from "@/lib/performance-month";
import { scorePeriodOf, type ScorePeriodConfig } from "@/lib/score-period";
import { summarizableMonths, summarizeScores } from "@/lib/grade-summary";

const SHORT = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];

/**
 * สรุปคะแนนและเกรดหลายรอบ — ทั้งปี / รายไตรมาส / ติ๊กเลือกเดือนเอง (ผู้ใช้ 16/12/2569)
 * ดูอย่างเดียว ไม่เกี่ยวกับเกรดที่ใช้คิดเงินเดือนหรือค่าคอม
 * ?view=sum&year=2026&m10=1&m11=1 · ไม่มี m.. = ทุกรอบที่นับได้ของปีนั้น
 * เดือนละคีย์ ไม่ใช่ m ซ้ำหลายตัว — แคชหน้าของ Next คิดคีย์จากค่าตัวสุดท้าย ชุดเดือนต่างกันจะได้หน้าเดิม
 */
export async function renderScoreSummary(
  session: OrgSession,
  period: ScorePeriodConfig,
  yearParam: string | undefined,
  monthParams: string[],
  toneOfGrade: (grade: string, order: string[]) => string,
): Promise<React.ReactNode> {
  const current = scorePeriodOf(period, new Date());
  const thisYear = Number(current.slice(0, 4));
  const [settings, firstEvent] = await Promise.all([
    loadPerformanceSettings(session.orgId),
    prisma.performanceEvent.aggregate({ where: { orgId: session.orgId }, _min: { occurredAt: true } }),
  ]);
  // เดือนก่อนที่เริ่มใช้ระบบคะแนนไม่มีอะไรให้หัก ทุกคนจะได้ 100 ฟรีแล้วดันค่าเฉลี่ยสูงเกินจริง — เริ่มจากวันเริ่มนับ หรือรายการแรกที่มี
  const first = firstEvent._min.occurredAt;
  const since = first && settings.scoringStartDate ? (first > settings.scoringStartDate ? first : settings.scoringStartDate) : (first ?? new Date());
  const years = [thisYear, thisYear - 1, thisYear - 2].filter((y) => y === thisYear || summarizableMonths(period, y, current, since).length > 0);
  const year = years.includes(Number(yearParam)) ? Number(yearParam) : thisYear;
  const available = summarizableMonths(period, year, current, since);
  const asked = new Set(monthParams.map((v) => `${year}-${String(Number(v)).padStart(2, "0")}`));
  const selected = asked.size > 0 ? available.filter((m) => asked.has(m)) : available;

  const [perMonth, users] = await Promise.all([
    Promise.all(selected.map(async (month) => ({ month, cards: (await buildPeriodScorecards(session.orgId, period, month)).cards }))),
    prisma.user.findMany({ where: { orgId: session.orgId }, select: { id: true, createdAt: true } }),
  ]);
  const rows = summarizeScores(period, perMonth, new Map(users.map((u) => [u.id, u.createdAt])));
  const order = settings.gradeThresholds.map(([g]) => g);

  const href = (months: number[]) => `/hr/employees?tab=score&view=sum&year=${year}${months.map((m) => `&m${m}=1`).join("")}`;
  const same = (months: string[]) => months.length === selected.length && months.every((m) => selected.includes(m));
  const presets = [
    { label: "ทั้งปี", months: available },
    ...[1, 2, 3, 4].map((q) => ({ label: `ไตรมาส ${q}`, months: available.filter((m) => Math.ceil(Number(m.slice(5)) / 3) === q) })),
  ];
  const chip = "inline-flex h-9 items-center rounded-full border px-3 text-xs font-medium";

  return (
    <SectionCard
      title={`สรุปคะแนนและเกรด ปี ${year + 543}`}
      description="เกรดสรุปคิดจากคะแนนเฉลี่ยของเดือนที่เลือก เทียบกับเกณฑ์เกรดปัจจุบัน · ใช้ดูภาพรวมเท่านั้น ไม่เปลี่ยนเกรดรายเดือนหรือเงินเดือน"
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {years.length > 1 &&
            years.map((y) => (
              <Link prefetch={false} key={y} href={`/hr/employees?tab=score&view=sum&year=${y}`} className={`${chip} ${y === year ? "border-(--brand-navy) bg-(--brand-navy) text-white" : "border-(--line) text-(--ink)"}`}>
                ปี {y + 543}
              </Link>
            ))}
          {presets.map((p) =>
            p.months.length === 0 ? (
              <span key={p.label} className={`${chip} border-(--line) text-(--ink-soft) opacity-50`} title="ยังไม่มีคะแนนในช่วงนี้">
                {p.label}
              </span>
            ) : (
              <Link prefetch={false} key={p.label} href={href(p.months.map((m) => Number(m.slice(5))))} className={`${chip} ${same(p.months) ? "border-(--brand-navy) bg-(--brand-navy) text-white" : "border-(--line) text-(--ink) hover:bg-(--bg-soft)"}`}>
                {p.label}
              </Link>
            ),
          )}
        </div>

        {/* key: เปลี่ยนชุดด้วยปุ่มด้านบนแล้วช่องติ๊กต้องเปลี่ยนตาม */}
        <form key={selected.join(",")} method="GET" action="/hr/employees" className="flex flex-col gap-2 rounded-(--radius) border border-(--line) p-3">
          <input type="hidden" name="tab" value="score" />
          <input type="hidden" name="view" value="sum" />
          <input type="hidden" name="year" value={year} />
          <span className="text-xs text-(--ink-soft)">หรือติ๊กเลือกเดือนเอง</span>
          <div className="grid grid-cols-3 gap-x-3 gap-y-2 sm:grid-cols-6">
            {SHORT.map((label, i) => {
              const key = `${year}-${String(i + 1).padStart(2, "0")}`;
              const ok = available.includes(key);
              return (
                <label key={key} className={`flex items-center gap-2 text-sm ${ok ? "text-(--ink)" : "text-(--ink-soft) opacity-40"}`}>
                  <input type="checkbox" name={`m${i + 1}`} value="1" disabled={!ok} defaultChecked={selected.includes(key)} className="h-4 w-4" />
                  {label}
                  {key === current && <span className="text-[10px] text-(--tone-warn)">ยังนับอยู่</span>}
                </label>
              );
            })}
          </div>
          <div>
            <Button type="submit" size="sm">ดูสรุป</Button>
          </div>
        </form>

        {selected.length === 0 || rows.length === 0 ? (
          <EmptyState>ยังไม่มีคะแนนในช่วงที่เลือก</EmptyState>
        ) : (
          <>
            {selected.includes(current) && <p className="text-xs text-(--tone-warn)">{monthDisplay(current)} ยังไม่จบรอบ คะแนนเดือนนี้ยังเปลี่ยนได้</p>}
            <div className="overflow-x-auto rounded-(--radius) border border-(--line)">
              <table className="w-full min-w-max border-collapse text-sm" data-testid="score-summary">
                <thead>
                  <tr className="bg-(--bg-soft) text-xs text-(--ink-soft)">
                    <th className="sticky left-0 z-10 bg-(--bg-soft) px-3 py-2 text-left font-semibold">พนักงาน</th>
                    <th className="px-3 py-2 text-center font-semibold">เกรดสรุป</th>
                    <th className="px-3 py-2 text-right font-semibold">เฉลี่ย</th>
                    <th className="px-3 py-2 text-right font-semibold">รวม</th>
                    {selected.map((m) => (
                      <th key={m} className="px-3 py-2 text-center font-semibold">{SHORT[Number(m.slice(5)) - 1]}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const grade = r.average === null ? null : gradeOf(r.average, settings.gradeThresholds);
                    return (
                      <tr key={r.userId} className="border-t border-(--line)">
                        <td className="sticky left-0 z-10 bg-(--bg) px-3 py-2 font-medium text-(--ink)">
                          {r.name}
                          <span className="block text-[11px] font-normal text-(--ink-soft)">{r.months > 0 ? `${r.months} เดือน` : "ยังไม่ได้เข้างานในช่วงนี้"}</span>
                        </td>
                        <td className="px-3 py-2 text-center">{grade ? <Pill tone={toneOfGrade(grade, order)}>{grade}</Pill> : "—"}</td>
                        <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums">{r.average ?? "—"}</td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-(--ink-soft)">{r.months > 0 ? r.sum : "—"}</td>
                        {selected.map((m) => {
                          const c = r.byMonth[m];
                          return (
                            <td key={m} className="px-3 py-2 text-center">
                              {c ? (
                                <>
                                  <span className="font-mono tabular-nums text-(--ink)">{c.score}</span>
                                  <span className="block text-[11px]" style={{ color: toneOfGrade(c.grade, order) }}>{c.grade}</span>
                                </>
                              ) : (
                                <span className="text-(--ink-soft)">—</span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </SectionCard>
  );
}
