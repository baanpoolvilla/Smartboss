import { buildMyEventDetails, buildRowActions } from "@/lib/data-api/remote";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { requireOrg } from "@smartboss/auth";
import { HrPage } from "@/modules/hr/components/hr-page";
import { HR_PERMS } from "@/modules/hr/permissions";
import { EmptyState } from "@/modules/hr/components/ui";
import { callData } from "@/lib/data-api/call";
import { gradeColor, withoutSupersededLateReports } from "@/lib/performance";
import { hasBreakdown, ScoreBreakdown } from "@/components/performance/score-breakdown";
import { monthDisplay, shiftMonth } from "@/lib/performance-month";
import { ScoreRowAction } from "./score-row-action";
import { hasPassed, resolveScorePeriodParam, scorePeriodLabel, scorePeriodOf } from "@/lib/score-period";
import { ScorePeriodNotice, thaiDateTime } from "@/components/score-period-notice";
import { getTx } from "@/lib/i18n-server";
import { enRowSpec } from "./en-row";

/**
 * "คะแนนของฉัน" — ทุกคนเข้าได้ (HR_PERMS.access เดียวกับเมนู "ของฉัน")
 *
 * ต่างจากหน้า "คะแนน & เกรด" ของทั้งบริษัท (/hr/employees?tab=score,
 * core.performance.view — ADMIN/CEO/MANAGER เท่านั้น) ตรงที่หน้านี้เห็นได้
 * ทุกคนแต่เห็นแค่แถวของตัวเอง — เดิมพนักงานทั่วไปยื่นคำร้องขอแก้ไขคะแนนไม่ได้
 * เลยด้วยซ้ำ เพราะเข้าหน้าคะแนนรวมไม่ได้ตั้งแต่แรก
 *
 * ?month=YYYY-MM ดูเดือนย้อนหลังได้ (ผิดรูปแบบ/เดือนอนาคต ตกเป็นเดือนนี้) + ตาราง
 * ย้อนหลัง 12 เดือนท้ายหน้า กดแถวไหนก็เปิดเดือนนั้น
 */
const MONTHS_BACK = 12;

export default async function MyScorePage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string }>;
}) {
  const tx = await getTx("people.page");
  const sp = await searchParams;
  return (
    <HrPage
      title={tx.raw("k419")}
      permission={HR_PERMS.access}
      width="max-w-none"
      load={async () => {
        const session = await requireOrg();
        // เดือนนี้ (1 ถึงสิ้นเดือน) ตรงกับเกรด/ค่าคอมที่ตัดรอบรายเดือน — เดิม 30 วันล่าสุด วันที่ 1
        // คะแนนเลยไม่เริ่มใหม่ ยังเห็นที่โดนหักปลายเดือนก่อน
        // รอบเกรดตัดทุกวันที่ 25 (score-period.ts) — 26 ต.ค. เป็นต้นไปคือเกรดเดือน พ.ย.
        const period = await callData("scorePeriodConfig");
        const thisMonth = scorePeriodOf(period, new Date());
        const month = resolveScorePeriodParam(period, sp.month);
        const history = Array.from({ length: MONTHS_BACK }, (_, i) => shiftMonth(thisMonth, -i));

        const [{ settings, cards }, monthly] = await Promise.all([
          callData("periodScorecards", period, month),
          callData("myMonthlyScores", history, period),
        ]);
        const card = cards.find((c) => c.userId === session.userId);
        const gradeOrder = settings.gradeThresholds.map(([g]) => g);

        // เกรดพร้อมใช้ (นิ่ง คิดเงินเดือนได้) ตอนไหน — ของรอบปัจจุบัน (ป้าย ⚠) และของเดือนที่เลือกดู
        const [currentReadyAt, monthReadyAt] = await Promise.all([
          callData("scorePeriodReadyAt", period, thisMonth),
          callData("scorePeriodReadyAt", period, month),
        ]);
        const notice = <ScorePeriodNotice period={period} readyAt={currentReadyAt} />;
        const monthReady = hasPassed(monthReadyAt);
        const monthNav = (
          <div className="flex items-center justify-between gap-2">
            <Link
              prefetch={false}
              href={`/hr/my-score?month=${shiftMonth(month, -1)}`}
              className="inline-flex h-9 items-center gap-1 rounded-(--radius) border border-(--line) bg-white px-3 text-sm text-(--ink) hover:bg-(--bg-soft)"
            >
              <ChevronLeft className="h-4 w-4" />{tx.raw("k420")}</Link>
            <p className="text-center text-sm font-semibold text-(--ink)">
              {month === thisMonth ? tx("k325", { p0: String(monthDisplay(month)) }) : monthDisplay(month)}
              {/* รอบเกรดไม่ใช่เดือนปฏิทิน — บอกช่วงวันที่นับจริง */}
              <span className="block text-xs font-normal text-(--ink-soft)">{scorePeriodLabel(period, month, tx.en)}</span>
              <span
                className="mt-0.5 inline-block rounded-full px-2 py-0.5 text-[11px] font-medium"
                style={
                  monthReady
                    ? { color: "var(--tone-ok)", backgroundColor: "var(--bg-soft)" }
                    : { color: "var(--tone-warn)", backgroundColor: "var(--bg-soft)" }
                }
              >
                {monthReady ? tx.raw("k421") : tx("k422", { p0: String(thaiDateTime(monthReadyAt, tx.en)) })}
              </span>
            </p>
            {month < thisMonth ? (
              <Link
                prefetch={false}
                href={shiftMonth(month, 1) === thisMonth ? "/hr/my-score" : `/hr/my-score?month=${shiftMonth(month, 1)}`}
                className="inline-flex h-9 items-center gap-1 rounded-(--radius) border border-(--line) bg-white px-3 text-sm text-(--ink) hover:bg-(--bg-soft)"
              >{tx.raw("k423")}<ChevronRight className="h-4 w-4" />
              </Link>
            ) : (
              <span className="inline-flex h-9 items-center gap-1 rounded-(--radius) border border-(--line) px-3 text-sm text-(--ink-soft) opacity-50">{tx.raw("k423")}<ChevronRight className="h-4 w-4" />
              </span>
            )}
          </div>
        );

        // ย้อนหลัง 12 เดือน — กดแถวไหนก็เปิดเดือนนั้นด้านบน
        const historyCard = (
          <div className="rounded-2xl border border-(--line) bg-white p-5">
            <p className="text-sm font-semibold text-(--ink)">{tx.raw("k424")}</p>
            <p className="mb-3 text-xs text-(--ink-soft)">{MONTHS_BACK}{tx.raw("k425")}</p>
            <div className="flex flex-col">
              {monthly.map((m) => {
                const active = m.month === month;
                const pct = m.score === null ? 0 : Math.max(0, Math.min(100, (m.score / settings.baseScore) * 100));
                const tone = m.grade ? gradeColor(m.grade, gradeOrder) : "var(--line)";
                return (
                  <Link
                    key={m.month}
                    prefetch={false}
                    href={m.month === thisMonth ? "/hr/my-score" : `/hr/my-score?month=${m.month}`}
                    className={`grid grid-cols-[6.5rem_1fr_3rem_3.5rem] items-center gap-3 rounded-lg px-2 py-2 text-sm hover:bg-(--bg-soft) ${active ? "bg-(--bg-soft) font-semibold" : ""}`}
                  >
                    <span className="text-(--ink)">{monthDisplay(m.month)}</span>
                    <span className="h-2 overflow-hidden rounded-full bg-(--bg-soft)">
                      <span className="block h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: tone }} />
                    </span>
                    <span className="text-right tabular-nums text-(--ink)">{m.score ?? "–"}</span>
                    <span className="text-right text-xs font-bold" style={{ color: m.grade ? tone : "var(--ink-soft)" }}>
                      {m.grade ? tx("k426", { p0: String(m.grade) }) : tx.raw("k427")}
                    </span>
                  </Link>
                );
              })}
            </div>
          </div>
        );

        if (!card) {
          return (
            <div className="flex flex-col gap-4">
              {notice}
              {monthNav}
              <EmptyState>{tx.raw("k428")}{monthDisplay(month)}</EmptyState>
              {historyCard}
            </div>
          );
        }
        // ช่วงเดียวกับที่คิดคะแนนเดือนนี้ — จำนวนในแต่ละหมวดกับรายการข้างในจึงตรงกัน
        // ดึงเสมอ (ไม่ใช่แค่ตอนมีหมวดที่ติดลบ) — หมวดที่ได้คืนคะแนนหมดแล้วยังต้องเห็นว่า "คืนแล้ว"
        const events = withoutSupersededLateReports(await callData("myPeriodEvents", period, month));
        // ปุ่ม "ขอแก้ไข"/สถานะคำขอใต้ทุกรายการที่โดนหัก — ทุกหมวดยื่นได้จากหน้านี้หน้าเดียว (ผู้ใช้ขอ 21/10/2569)
        const [details, specs] = await Promise.all([buildMyEventDetails(session.orgId, events), buildRowActions(session.orgId, session.userId, events, period)]);
        const actions = new Map([...specs].map(([id, spec]) => [id, <ScoreRowAction key={id} spec={tx.en ? enRowSpec(spec) : spec} />]));

        return (
          <div className="flex flex-col gap-4">
            {notice}
            {monthNav}
            <div className="rounded-2xl border border-(--line) bg-white p-5">
              <div className="flex items-end justify-between">
                <div>
                  <p className="text-xs text-(--ink-soft)">{tx.raw("k429")}{monthDisplay(month)}</p>
                  <p className="mt-1 text-3xl font-bold text-(--ink)">{card.score}</p>
                </div>
                <span className="rounded-full bg-(--bg-soft) px-3 py-1 text-sm font-bold text-(--ink)">{tx.raw("k430")}{card.grade}
                </span>
              </div>
              <p className="mt-2 text-xs text-(--ink-soft)">{tx.raw("k431")}{settings.baseScore}{tx.raw("k432")}</p>
            </div>

            <div className="rounded-2xl border border-(--line) bg-white p-5">
              <p className="mb-3 text-sm font-semibold text-(--ink)">{tx.raw("k331")}</p>
              {!hasBreakdown(card.byCategory, events) ? (
                <p className="text-sm text-(--ink-soft)">{tx.raw("k433")}</p>
              ) : (
                <>
                  <p className="-mt-2 mb-3 text-xs text-(--ink-soft)">{tx.raw("k434")}</p>
                  <ScoreBreakdown rows={card.byCategory} events={events} details={details} actions={actions} />
                </>
              )}
            </div>

            {historyCard}
          </div>
        );
      }}
    />
  );
}
