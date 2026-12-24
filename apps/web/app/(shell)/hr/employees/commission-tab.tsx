import { loadCommissionMonth, readPeriodClose } from "@/lib/data-api/remote";
import { callData } from "@/lib/data-api/call";
import Link from "next/link";
import type { OrgSession } from "@smartboss/auth";
import { Button } from "@smartboss/ui/components/button";
import {
  DataTable,
  EmptyState,
  Field,
  Pill,
  SectionCard,
  StatCard,
  Td,
  inputClass,
} from "@/modules/hr/components/ui";
import { gradeColor } from "@/lib/performance";
import { HalfStepWeightsButton } from "@/modules/hr/components/half-step-weights-button";
import { monthDisplay, shiftMonth } from "@/lib/performance-month";
import { scorePeriodOf } from "@/lib/score-period";
import { ScorePeriodStatus } from "@/components/score-period-status";
import { COMMISSION_METHODS, TIER_INPUT_PATTERN, formatExact, formatSatang } from "@/modules/hr/lib/commission";
import { commissionForUser } from "@/modules/hr/lib/commission-data";
import {
  computePeriodCloseAction,
  saveCommissionEligibilityAction,
  saveCommissionGradeShareAction,
  saveCommissionMethodAction,
  saveCommissionPoolAction,
  saveCommissionRoundAction,
  saveCommissionValuesAction,
  saveCommissionWeightsAction,
} from "../actions";

/** ช่องยอดค่าคอมรวม — ว่างได้ (ยังไม่รู้ยอด) · ตรงกับ parseBahtToSatang (ตัด , ช่องว่าง ฿) */
const AMOUNT_INPUT_PATTERN = String.raw`\s*฿?\s*(\d[\d,]*(\.\d{1,2})?)?\s*`;

/** สตางค์แบบไม่ปัด → บาท ทศนิยมไม่เกิน 4 ตำแหน่ง (การ์ดมือถือของตาราง Tier) */
const fmt4 = (satang: number) => (satang / 100).toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 4 });

/** คิดจากอะไร · ทุกรอบต้องทำอะไร · ตัวอย่าง — แต่ละบริษัทเลือกต่างกัน คนตั้งค่าต้องอ่านแล้วรู้ทันที */
function MethodDetails({ m }: { m: (typeof COMMISSION_METHODS)[number] }) {
  const rows: [string, string][] = [
    ["คิดจาก", m.from],
    ["ทุกรอบต้องทำ", m.each],
    ["ตัวอย่าง", m.example],
  ];
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 text-xs">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="whitespace-nowrap text-(--ink-soft)">{k}</dt>
          <dd className="m-0 text-(--ink)">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * แท็บ "ค่าคอม" ของหน้าพนักงาน — บริษัทเลือกวิธีคิดเอง (Pool ÷ ตัวคูณ · % ของเงินเดือน · บาทต่อเกรด · ไม่คิดจากเกรด)
 * และเลือกคนที่ได้ (บางแผนก · ยกเว้นรายคน) · ยอดเข้างวดเงินเดือนเดือนเดียวกันอัตโนมัติ (โมดูลเงินเดือน)
 */
export async function renderCommissionTab(
  session: OrgSession,
  month: string,
  canManage: boolean,
  /** หน้าที่แสดงแท็บนี้ — ระบบบุคคล (เดิม) หรือ เงินเดือน › ค่าคอม (รวมเรื่องเงินไว้ที่เดียว 30/10/2569) */
  base: string = "/hr/employees?tab=commission",
): Promise<React.ReactNode> {
  const data = await loadCommissionMonth(session.orgId, month);
  const { split, gradeOrder, weights, pool, method, values, members, departments, eligibility, newHireUserIds } = data;

  // รอบเกรด (ตัดวันที่ 25 — score-period.ts) ไม่ใช่เดือนปฏิทิน
  const period = await callData("scorePeriodConfig");
  const thisMonth = scorePeriodOf(period, new Date());
  const isCurrent = month === thisMonth;
  const readyAt = await callData("scorePeriodReadyAt", period, month);
  const rankOrder = gradeOrder.filter((g) => g !== "F");
  const label = monthDisplay(month);
  const closed = await readPeriodClose(session.orgId, month);

  const eligibleMembers = members.filter((m) => m.eligible);
  const countByGrade = new Map<string, number>();
  for (const m of eligibleMembers) countByGrade.set(m.grade, (countByGrade.get(m.grade) ?? 0) + 1);
  const perPersonOf = (grade: string) =>
    split.perUnitSatang === null ? null : Math.round(split.perUnitSatang * (weights[grade] ?? 0));
  const deptName = new Map(departments.map((d) => [d.id, d.name]));

  const rows = members
    .map((m) => ({ ...m, comm: commissionForUser(data, m.userId, label) }))
    .sort(
      (a, b) =>
        Number(b.eligible) - Number(a.eligible) ||
        (b.comm?.kind === "amount" ? b.comm.satang : 0) - (a.comm?.kind === "amount" ? a.comm.satang : 0) ||
        b.score - a.score ||
        a.name.localeCompare(b.name, "th"),
    );
  const receiving = rows.filter((r) => r.comm !== null).length;
  // ตัวหาร = คนที่มีสิทธิ์ได้ค่าคอม — คนที่ติ๊กว่าไม่ได้ (ยังไม่ผ่านโปร/ยกเว้น) ไม่นับ ไม่งั้นดูเหมือนมีคนตกหล่น
  const notEligible = members.length - eligibleMembers.length;
  const receivingHint = notEligible > 0 ? `คน · ไม่นับ ${notEligible} คนที่ไม่ได้ค่าคอม` : "คน";
  const totalSatang = rows.reduce((sum, r) => sum + (r.comm?.kind === "amount" ? r.comm.satang : 0), 0);

  const monthLink = (m: string) => `${base}${base.includes("?") ? "&" : "?"}month=${m}`;
  // grade_tier: คะแนน Tier ของรอบก่อน — ใช้เติมช่องที่ยังไม่ได้ใส่ให้ (ยังไม่บันทึกจนกว่าจะกดบันทึก)
  const gt = data.gradeTier;
  const prevTiers =
    method === "grade_tier"
      ? (((await callData("commissionTierScores", shiftMonth(month, -1))) ?? {}) as Record<string, unknown>)
      : {};
  const gtReady = pool !== null && gt.problems.length === 0;
  const methodInfo = COMMISSION_METHODS.find((x) => x.id === method)!;

  return (
    <div className="flex flex-col gap-4">
      {canManage && method !== "off" && Date.now() >= new Date(readyAt).getTime() && (
        <form action={computePeriodCloseAction} className="flex flex-wrap items-center gap-2 text-xs text-(--ink-soft)">
          <input type="hidden" name="month" value={month} />
          <Button type="submit" variant="outline" size="sm">{closed ? "คำนวณยอดปิดรอบใหม่" : "คำนวณยอดปิดรอบ"}</Button>
          <span>
            {closed
              ? `คำนวณไว้เมื่อ ${new Date(closed.computedAt).toLocaleString("th-TH", { timeZone: "Asia/Bangkok", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} น.${closed.totalSatang > 0 ? ` · ค่าคอมรวมตอนนั้น ${formatSatang(closed.totalSatang)}` : ""} · ตัวเลขด้านล่างเป็นค่าปัจจุบัน`
              : "เก็บยอดของรอบนี้ไว้เทียบภายหลัง ไม่เปลี่ยนยอดในหน้านี้หรือเงินเดือน"}
          </span>
        </form>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Link prefetch={false} href={monthLink(shiftMonth(month, -1))}>
          <Button size="sm" variant="outline" aria-label="เดือนก่อน">
            ‹
          </Button>
        </Link>
        <span className="min-w-28 text-center text-sm font-semibold text-(--ink)">ค่าคอม {label}</span>
        {isCurrent ? (
          <Button size="sm" variant="outline" disabled aria-label="เดือนถัดไป">
            ›
          </Button>
        ) : (
          <Link prefetch={false} href={monthLink(shiftMonth(month, 1))}>
            <Button size="sm" variant="outline" aria-label="เดือนถัดไป">
              ›
            </Button>
          </Link>
        )}
        {!isCurrent && (
          <Link prefetch={false} href={monthLink(thisMonth)} className="text-xs text-(--app-strong) hover:underline">
            กลับเดือนนี้
          </Link>
        )}
      </div>

      {/* เกรดของเดือนนี้พร้อมใช้คำนวณเงินหรือยัง — ยอดค่าคอมเป็นยอดสุดท้ายเมื่อปิดรอบแล้ว */}
      {method !== "off" && <ScorePeriodStatus period={period} month={month} readyAt={readyAt} />}

      <SectionCard title="วิธีคิดค่าคอม" description="ตั้งครั้งเดียว ใช้ทุกเดือน · ยอดของแต่ละคนเข้างวดเงินเดือนเดือนเดียวกันเอง (แก้รายคนได้ในงวดเงินเดือน)">
        {canManage ? (
          <form action={saveCommissionMethodAction} className="flex flex-col gap-3">
            <div role="radiogroup" aria-label="วิธีคิดค่าคอม" className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {COMMISSION_METHODS.map((m) => (
                <label
                  key={m.id}
                  className="flex cursor-pointer items-start gap-3 rounded-(--radius) border border-(--line) p-3 has-[:checked]:border-(--brand-navy) has-[:checked]:bg-(--bg-soft)"
                >
                  <input type="radio" name="method" value={m.id} defaultChecked={m.id === method} className="mt-1 h-4 w-4" />
                  <span className="flex min-w-0 flex-col gap-1.5">
                    <span className="text-sm font-semibold text-(--ink)">{m.label}</span>
                    <MethodDetails m={m} />
                  </span>
                </label>
              ))}
            </div>
            <p className="text-xs text-(--ink-soft)">
              เปลี่ยนวิธีได้ทุกเมื่อ — มีผลกับงวดเงินเดือนที่ยังเป็นร่าง (กดคำนวณใหม่ในงวดนั้น) · งวดที่ส่งอนุมัติหรือจ่ายแล้วไม่เปลี่ยน · ทุกวิธีใช้เกรดของรอบเดียวกัน และให้เฉพาะคนที่ติ๊กไว้ในส่วน &ldquo;ใครได้ค่าคอม&rdquo; ด้านล่าง
            </p>
            <div className="flex justify-end">
              <Button type="submit" size="sm">
                บันทึกวิธีคิด
              </Button>
            </div>
          </form>
        ) : (
          <div className="flex flex-col gap-1.5">
            <p className="text-sm font-semibold text-(--ink)">{methodInfo.label}</p>
            <MethodDetails m={methodInfo} />
          </div>
        )}
      </SectionCard>

      {method === "off" ? (
        <p className="rounded-(--radius) border border-(--line) bg-(--bg-soft) px-3 py-2 text-sm text-(--ink)">
          ไม่คิดค่าคอมจากเกรด — ถ้าเดือนไหนมีค่าคอม ให้ใส่เองรายคนในงวดเงินเดือน (แก้ไข › รายการปรับเพิ่ม › คอมมิชชั่น)
        </p>
      ) : (
        <>
          {method === "grade_tier" ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <StatCard label="ค่าคอมรวมประจำรอบ" value={pool === null ? "—" : formatSatang(pool.satang)} hint={pool === null ? "ยังไม่ได้ใส่ยอด" : "บาท"} tone={pool === null ? "var(--ink-soft)" : "var(--app-strong)"} />
              <StatCard label={`ก้อน Grade ${gt.gradeShare}%`} value={pool === null ? "—" : formatSatang(gt.gradePoolSatang)} hint={`คะแนน Grade รวม ${gt.totalGrade.toLocaleString("th-TH")}`} />
              <StatCard label={`ก้อน Tier ${Math.round((100 - gt.gradeShare) * 100) / 100}%`} value={pool === null ? "—" : formatSatang(gt.tierPoolSatang)} hint={`คะแนน Tier รวม ${gt.totalTier.toLocaleString("th-TH")}`} />
              <StatCard label="ได้รับค่าคอม" value={`${gtReady ? gt.shares.filter((x) => x.totalSatang > 0).length : 0}/${eligibleMembers.length}`} hint={receivingHint} />
            </div>
          ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {method === "pool" ? (
              <StatCard
                label="Pool รวม"
                value={pool === null ? "—" : formatSatang(pool.satang)}
                hint={pool === null ? "ยังไม่ได้ใส่ยอด" : "บาท"}
                tone={pool === null ? "var(--ink-soft)" : "var(--app-strong)"}
              />
            ) : (
              <StatCard label="วิธีคิด" value={method === "percent" ? "% เงินเดือน" : "บาทต่อเกรด"} hint="ตั้งไว้ด้านบน" />
            )}
            <StatCard label="ได้รับค่าคอม" value={`${receiving}/${eligibleMembers.length}`} hint={receivingHint} />
            {method === "pool" ? (
              <>
                <StatCard label="หน่วยรวม" value={split.totalUnits.toLocaleString("th-TH")} hint="ผลรวมตัวคูณคนที่ได้" />
                <StatCard
                  label="เงินต่อหน่วย"
                  value={split.perUnitSatang === null || pool === null ? "—" : formatSatang(Math.round(split.perUnitSatang))}
                  hint="บาท ต่อตัวคูณ 1"
                />
              </>
            ) : (
              <StatCard
                label="รวมทั้งเดือน"
                value={method === "fixed" ? formatSatang(totalSatang) : "—"}
                hint={method === "fixed" ? "บาท" : "คิดจากเงินเดือนในงวดเงินเดือน"}
              />
            )}
          </div>
          )}

          {method === "grade_tier" && pool !== null && gt.problems.length > 0 && (
            <div role="alert" className="rounded-(--radius) border border-(--danger)/35 bg-(--danger)/10 px-3 py-2 text-sm text-(--ink)">
              <strong>ยังสรุปเงินเดือนไม่ได้ — แก้ก่อน:</strong>
              <ul className="mt-1 list-disc pl-5">
                {gt.problems.map((p) => <li key={p}>{p}</li>)}
              </ul>
            </div>
          )}
          {method === "grade_tier" && pool === null && (
            <p role="alert" className="rounded-(--radius) border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">
              ยังไม่ได้ใส่ค่าคอมรวมของรอบ {label} — งวดเงินเดือนจะส่งอนุมัติไม่ได้จนกว่าจะใส่ (รอบนี้ไม่มีค่าคอม ใส่ 0)
            </p>
          )}

          {method === "grade_tier" && (
            <SectionCard
              title="ค่าคอมรวมประจำรอบ + คะแนน Tier รายคน"
              description={`ก้อน Grade ${gt.gradeShare}% แบ่งตามคะแนน Grade · ก้อน Tier แบ่งตามคะแนน Tier · คิดแบบไม่ปัดเศษ แล้วปัดขึ้นที่ทศนิยม 2 ตำแหน่งตอนจ่าย (100.012 → 100.02)`}
            >
              <form action={saveCommissionRoundAction} className="flex flex-col gap-3">
                <input type="hidden" name="month" value={month} />
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_2fr]">
                  <Field label="ค่าคอมรวมประจำรอบ (บาท)">
                    <input
                      id="commission-round-amount"
                      name="amount"
                      inputMode="decimal"
                      placeholder="ยังไม่รู้ยอด เว้นว่างไว้ก่อนได้ · ไม่มีค่าคอม ใส่ 0"
                      defaultValue={pool === null ? "" : (pool.satang / 100).toFixed(2)}
                      disabled={!canManage}
                      // เช็กในเบราว์เซอร์ก่อนส่ง — พิมพ์ผิดแล้วไม่ขึ้นหน้า error (รูปแบบเดียวกับ parseBahtToSatang)
                      pattern={AMOUNT_INPUT_PATTERN}
                      title="ใส่ตัวเลข ทศนิยมไม่เกิน 2 ตำแหน่ง เช่น 10000 หรือ 10,000.50 · ยังไม่รู้ยอดเว้นว่างได้"
                      className={`${inputClass} user-invalid:bg-(--danger)/10 user-invalid:ring-2 user-invalid:ring-(--danger)`}
                    />
                  </Field>
                  <Field label="หมายเหตุ">
                    <input id="commission-round-note" name="note" maxLength={500} placeholder="เช่น ยอดขายรวม ต.ค. × 3%" defaultValue={pool?.note ?? ""} disabled={!canManage} className={inputClass} />
                  </Field>
                </div>
                {eligibleMembers.length === 0 ? (
                  <EmptyState>ยังไม่มีพนักงานที่ได้ค่าคอมในรอบนี้</EmptyState>
                ) : (
                  <DataTable
                    stackOnMobile
                    headAlign={["left", "left", "right", "left", "right", "right", "right"]}
                    head={["พนักงาน", "Grade", "คะแนน Grade", "คะแนน Tier", "ค่าคอม Grade", "ค่าคอม Tier", "รวม (จ่ายจริง)"]}
                  >
                    {/* มือถือ: แต่ละคนเป็นการ์ด — ชื่อ+เกรด · ช่องคะแนน Tier · ยอดที่ได้ ไม่ต้องปัดตารางไปขวาเพื่อดูเงิน */}
                    {eligibleMembers.map((m) => {
                      const s = gt.shares.find((x) => x.userId === m.userId);
                      const saved = s?.tier ?? null;
                      const prev = typeof prevTiers[m.userId] === "number" ? (prevTiers[m.userId] as number) : null;
                      const ready = !!s && gtReady;
                      return (
                        <tr key={m.userId} className="hover:bg-(--bg-soft) max-sm:flex max-sm:flex-col max-sm:gap-2 max-sm:p-3">
                          <Td className="max-sm:flex max-sm:items-center max-sm:gap-2 max-sm:p-0">
                            <span className="font-medium">{m.name}</span>
                            <span className="sm:hidden">
                              <Pill tone={gradeColor(m.grade, rankOrder)}>{m.grade}</Pill>
                            </span>
                            <span className="text-xs text-(--ink-soft) sm:hidden">คะแนน Grade {weights[m.grade] ?? 0}</span>
                            <input type="hidden" name="tierUserId" value={m.userId} />
                          </Td>
                          <Td className="max-sm:hidden">
                            <Pill tone={gradeColor(m.grade, rankOrder)}>{m.grade}</Pill>
                          </Td>
                          <Td align="right" className="font-mono max-sm:hidden">
                            {weights[m.grade] ?? 0}
                          </Td>
                          <Td className="max-sm:p-0">
                            <label className="max-sm:flex max-sm:items-center max-sm:gap-2">
                              <span className="text-xs text-(--ink-soft) sm:hidden">คะแนน Tier</span>
                              <input
                                name="tier"
                                inputMode="decimal"
                                aria-label={`คะแนน Tier ${m.name}`}
                                defaultValue={saved !== null ? String(saved) : prev !== null ? String(prev) : ""}
                                disabled={!canManage}
                                // เช็กในเบราว์เซอร์ก่อนส่ง — ช่องผิดช่องเดียวไม่ทำให้ที่พิมพ์ไว้ทั้งฟอร์มหาย (รูปแบบเดียวกับ parseTierScore)
                                pattern={TIER_INPUT_PATTERN}
                                title="ใส่ตัวเลขไม่ติดลบ ทศนิยมไม่เกิน 2 ตำแหน่ง เช่น 16, 12.5 หรือ 16%"
                                className={`${inputClass} h-9 w-24 ${saved === null ? "border-amber-400 bg-amber-50" : ""} user-invalid:bg-(--danger)/10 user-invalid:ring-2 user-invalid:ring-(--danger)`}
                              />
                            </label>
                            {saved === null && <span className="mt-0.5 block text-[11px] text-amber-800">{prev !== null ? "ยังไม่บันทึก (เติมจากรอบก่อน)" : "ยังไม่ใส่"}</span>}
                          </Td>
                          <Td align="right" className="font-mono text-xs max-sm:hidden">
                            {ready ? formatExact(s.gradeExact) : "—"}
                          </Td>
                          <Td align="right" className="font-mono text-xs max-sm:hidden">
                            {ready ? formatExact(s.tierExact) : "—"}
                          </Td>
                          <Td align="right" className="font-mono font-semibold max-sm:p-0 max-sm:text-left max-sm:font-sans">
                            <span className="max-sm:hidden">{ready ? formatSatang(s.totalSatang) : "—"}</span>
                            <span className="flex flex-wrap items-baseline justify-between gap-x-3 sm:hidden">
                              <span className="text-xs font-normal text-(--ink-soft)">
                                {/* ทศนิยม 4 ตำแหน่ง ไม่งั้น 1,000.00 + 473.68 ดูไม่เท่ากับ 1,473.69 (ระบบปัดขึ้นจากยอดเต็ม) */}
                                {ready ? `Grade ${fmt4(s.gradeExact)} + Tier ${fmt4(s.tierExact)} ปัดขึ้น` : "ยังคิดไม่ได้"}
                              </span>
                              <span>จ่ายจริง <span className="font-mono">{ready ? formatSatang(s.totalSatang) : "—"}</span></span>
                            </span>
                          </Td>
                        </tr>
                      );
                    })}
                    {gtReady && (
                      <tr className="border-t border-(--line) max-sm:flex max-sm:flex-wrap max-sm:justify-between max-sm:gap-x-3 max-sm:gap-y-1 max-sm:bg-(--bg-soft) max-sm:p-3">
                        <Td className="font-semibold max-sm:p-0">รวม</Td>
                        <Td className="max-sm:hidden">{""}</Td>
                        <Td align="right" className="font-mono max-sm:hidden">
                          {gt.totalGrade}
                        </Td>
                        <Td className="font-mono max-sm:p-0 max-sm:font-sans max-sm:text-xs max-sm:text-(--ink-soft)">
                          <span className="sm:hidden">คะแนน Tier รวม </span>
                          {gt.totalTier}
                        </Td>
                        <Td align="right" className="font-mono text-xs max-sm:hidden">
                          {formatSatang(gt.gradePoolSatang)}
                        </Td>
                        <Td align="right" className="font-mono text-xs max-sm:hidden">
                          {formatSatang(gt.tierPoolSatang)}
                        </Td>
                        <Td align="right" className="font-mono font-semibold max-sm:w-full max-sm:p-0 max-sm:text-left max-sm:font-sans">
                          <span className="sm:hidden">จ่ายจริงรวม </span>
                          <span className="font-mono">{formatSatang(gt.shares.reduce((n, x) => n + x.totalSatang, 0))}</span>
                        </Td>
                      </tr>
                    )}
                  </DataTable>
                )}
                {canManage && (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-(--ink-soft)">ช่องเหลือง = ยังไม่ได้บันทึก · คะแนน 0 = ไม่ได้ส่วน Tier · ยอดรวมทุกคนอาจเกินค่าคอมรวมได้ไม่กี่สตางค์ (ปัดขึ้นรายคน)</p>
                    <Button type="submit">บันทึกยอดรวม + คะแนน Tier</Button>
                  </div>
                )}
              </form>
            </SectionCard>
          )}

          {method === "grade_tier" && canManage && (
            <SectionCard title="สัดส่วนก้อน Grade / Tier" description="ค่าตั้งต้น Grade 70% · Tier 30% — ใช้กับทุกรอบ">
              <form action={saveCommissionGradeShareAction} className="flex flex-wrap items-end gap-3">
                <Field label="ก้อน Grade (%)">
                  <input id="commission-grade-share" name="gradeShare" inputMode="decimal" defaultValue={String(gt.gradeShare)} className={`${inputClass} w-28`} />
                </Field>
                <span className="pb-2 text-sm text-(--ink-soft)">ก้อน Tier = ส่วนที่เหลือ</span>
                <Button type="submit" size="sm" variant="outline">
                  บันทึกสัดส่วน
                </Button>
              </form>
            </SectionCard>
          )}

          {method === "pool" && split.undistributedSatang > 0 && (
            <p className="rounded-(--radius) border border-(--danger)/35 bg-(--danger)/10 px-3 py-2 text-xs text-(--ink)">
              แจกค่าคอมไม่ออก {formatSatang(split.undistributedSatang)} บาท — ทุกคนได้เกรดที่ตัวคูณเป็น 0 ปรับตัวคูณด้านล่างก่อน
            </p>
          )}

          {method === "pool" && canManage && (
            <SectionCard
              title="ยอด Pool ของเดือนนี้"
              description="ยอดค่าคอมรวมของทั้งบริษัท — ระบบแบ่งให้คนที่ได้ค่าคอมตามตัวคูณของเกรดเดือนเดียวกัน · เว้นว่างแล้วบันทึก = ลบยอดของเดือนนี้"
            >
              <form action={saveCommissionPoolAction} className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_2fr_auto]">
                <input type="hidden" name="month" value={month} />
                <Field label="ยอด Pool (บาท)">
                  <input
                    id="commission-pool-amount"
                    name="amount"
                    inputMode="decimal"
                    placeholder="0.00"
                    defaultValue={pool === null ? "" : (pool.satang / 100).toFixed(2)}
                    className={inputClass}
                  />
                </Field>
                <Field label="หมายเหตุ">
                  <input
                    id="commission-pool-note"
                    name="note"
                    maxLength={500}
                    placeholder="เช่น ยอดขายรวม ก.ย. × 3%"
                    defaultValue={pool?.note ?? ""}
                    className={inputClass}
                  />
                </Field>
                <div className="flex items-end">
                  <Button type="submit">บันทึกยอด</Button>
                </div>
              </form>
            </SectionCard>
          )}

          {method === "pool" || method === "grade_tier" ? (
            <SectionCard
              title={method === "grade_tier" ? "คะแนน Grade (ตัวคูณตามเกรด)" : "ตัวคูณตามเกรด"}
              description={
                data.weightsUnsetGrades.length > 0
                  ? `⚠ เกรด ${data.weightsUnsetGrades.join(", ")} ยังไม่ได้ตั้งตัวคูณ — ตอนนี้ใช้ค่าตั้งต้นของระบบ กรอกแล้วกดบันทึก`
                  : data.weightsCustomized
                    ? "ใช้ตัวคูณที่บริษัทตั้งไว้ — มีผลกับทุกเดือนที่เปิดดู"
                    : "ยังไม่เคยตั้ง — ตอนนี้ใช้ค่าตั้งต้นไล่ลงตามอันดับเกรด"
              }
            >
              <form action={saveCommissionWeightsAction} className="flex flex-col gap-3">
                <DataTable head={method === "grade_tier" ? ["เกรด", "คะแนน", "จำนวนคน", "ก้อน Grade ได้คนละ (บาท)"] : ["เกรด", "ตัวคูณ", "จำนวนคน", "ได้คนละ (บาท)"]}>
                  {gradeOrder.map((grade) => {
                    const perPerson = perPersonOf(grade);
                    return (
                      <tr key={grade} className="hover:bg-(--bg-soft)">
                        <Td>
                          <Pill tone={gradeColor(grade, rankOrder)}>{grade}</Pill>
                        </Td>
                        <Td>
                          <input type="hidden" name="gradeName" value={grade} />
                          {canManage ? (
                            <input
                              id={`commission-weight-${grade}`}
                              name="weight"
                              inputMode="decimal"
                              defaultValue={String(weights[grade] ?? 0)}
                              aria-label={`ตัวคูณของเกรด ${grade}`}
                              className={`${inputClass} h-9 w-24`}
                            />
                          ) : (
                            <span className="font-mono">{weights[grade] ?? 0}</span>
                          )}
                        </Td>
                        <Td align="right">{countByGrade.get(grade) ?? 0}</Td>
                        <Td align="right" className="font-mono">
                          {method === "grade_tier"
                            ? pool === null || gt.totalGrade <= 0
                              ? "—"
                              : formatExact(((weights[grade] ?? 0) * gt.gradePoolSatang) / gt.totalGrade)
                            : pool === null || perPerson === null
                              ? "—"
                              : formatSatang(perPerson)}
                        </Td>
                      </tr>
                    );
                  })}
                </DataTable>
                {canManage && (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-(--ink-soft)">ตัวคูณ 0 = ไม่ได้ค่าคอม · ตัวอย่าง A = 1, B = 0.8 → คนเกรด B ได้ 80% ของคนเกรด A</p>
                    <div className="flex flex-wrap items-center gap-2">
                      <HalfStepWeightsButton grades={gradeOrder} />
                      <Button type="submit" size="sm" variant="outline">
                        บันทึกตัวคูณ
                      </Button>
                    </div>
                  </div>
                )}
              </form>
            </SectionCard>
          ) : (
            <SectionCard
              title={method === "percent" ? "% ของเงินเดือน ตามเกรด" : "จำนวนเงิน ตามเกรด"}
              description={method === "percent" ? "เช่น A = 10 → คนเกรด A เงินเดือน 20,000 ได้ค่าคอม 2,000 · 0 = ไม่ได้" : "ทุกคนในเกรดเดียวกันได้เท่ากัน · 0 = ไม่ได้"}
            >
              <form action={saveCommissionValuesAction} className="flex flex-col gap-3">
                <DataTable head={["เกรด", method === "percent" ? "% ของเงินเดือน" : "บาทต่อคน", "จำนวนคน"]}>
                  {gradeOrder.map((grade) => (
                    <tr key={grade} className="hover:bg-(--bg-soft)">
                      <Td>
                        <Pill tone={gradeColor(grade, rankOrder)}>{grade}</Pill>
                      </Td>
                      <Td>
                        <input type="hidden" name="gradeName" value={grade} />
                        {canManage ? (
                          <input
                            id={`commission-value-${grade}`}
                            name="value"
                            inputMode="decimal"
                            defaultValue={String(values[grade] ?? 0)}
                            aria-label={`${method === "percent" ? "% ของเงินเดือน" : "จำนวนเงิน"} ของเกรด ${grade}`}
                            className={`${inputClass} h-9 w-32`}
                          />
                        ) : (
                          <span className="font-mono">{values[grade] ?? 0}</span>
                        )}
                      </Td>
                      <Td align="right">{countByGrade.get(grade) ?? 0}</Td>
                    </tr>
                  ))}
                </DataTable>
                {canManage && (
                  <div className="flex justify-end">
                    <Button type="submit" size="sm" variant="outline">
                      บันทึก
                    </Button>
                  </div>
                )}
              </form>
            </SectionCard>
          )}

          <SectionCard
            title="ใครได้ค่าคอม"
            description={
              data.registry === "registry"
                ? "พนักงานในทะเบียนที่ทำงานอยู่ในเดือนนี้ · เกรดจากคะแนนผลงานของเดือนเดียวกัน"
                : "อ่านทะเบียนพนักงานไม่ได้ จึงแสดงผู้ใช้ที่เปิดใช้งานทุกคนแทน · เกรดจากคะแนนผลงานของเดือนเดียวกัน"
            }
          >
            <form action={saveCommissionEligibilityAction} className="flex flex-col gap-4">
              {departments.length > 0 && (
                <fieldset className="flex flex-col gap-2">
                  <legend className="mb-1 text-sm font-semibold text-(--ink)">เฉพาะแผนก (ไม่ติ๊กเลย = ทุกแผนก)</legend>
                  <div className="flex flex-wrap gap-2">
                    {departments.map((d) => (
                      <label key={d.id} className="flex items-center gap-2 rounded-full border border-(--line) px-3 py-1.5 text-sm has-[:checked]:border-(--brand-navy) has-[:checked]:bg-(--bg-soft)">
                        <input type="checkbox" name="departmentId" value={d.id} defaultChecked={eligibility.departmentIds.includes(d.id)} disabled={!canManage} className="h-4 w-4" />
                        {d.name}
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}

              {rows.length === 0 ? (
                <EmptyState>ยังไม่มีพนักงานที่มีคะแนนในเดือนนี้</EmptyState>
              ) : (
                <DataTable head={["พนักงาน", "เกรด", "คะแนน", "ค่าคอมเดือนนี้", ...(canManage ? ["ไม่ให้ค่าคอม (ยังไม่ผ่านโปร)"] : [])]}>
                  {rows.map((row) => (
                    <tr key={row.userId} className={row.eligible ? "hover:bg-(--bg-soft)" : "bg-(--bg-soft) text-(--ink-soft)"}>
                      <Td>
                        <span className="font-medium">{row.name}</span>
                        <span className="block truncate text-xs text-(--ink-soft)">
                          {[row.departmentId ? deptName.get(row.departmentId) : null, row.email].filter(Boolean).join(" · ")}
                        </span>
                      </Td>
                      <Td>
                        <Pill tone={gradeColor(row.grade, rankOrder)}>{row.grade}</Pill>
                      </Td>
                      <Td align="right" className="font-mono">
                        {row.score}
                      </Td>
                      <Td align="right" className="font-mono font-medium">
                        {!row.eligible
                          ? eligibility.excludedUserIds.includes(row.userId)
                            ? newHireUserIds.includes(row.userId)
                              ? "ไม่ได้ (พนักงานใหม่ ยังไม่ผ่านโปร)"
                              : "ไม่ได้ (ยังไม่ผ่านโปร / ยกเว้น)"
                            : "ไม่ได้ (นอกแผนกที่เลือก)"
                          : row.comm === null
                            ? "—"
                            : row.comm.kind === "amount"
                              ? formatSatang(row.comm.satang)
                              : row.comm.kind === "blocked"
                                ? "รอข้อมูลครบ"
                                : `${row.comm.percent}% ของเงินเดือน`}
                      </Td>
                      {canManage && (
                        <Td align="center">
                          {/* พนักงานใหม่ตั้งต้นติ๊กไว้ — ส่งรายชื่อไปให้รู้ว่าเอาติ๊กออก = ผ่านโปรแล้ว */}
                          {newHireUserIds.includes(row.userId) && <input type="hidden" name="newHireUserId" value={row.userId} />}
                          <input
                            type="checkbox"
                            name="excludedUserId"
                            value={row.userId}
                            defaultChecked={eligibility.excludedUserIds.includes(row.userId)}
                            aria-label={`ไม่ให้ค่าคอม ${row.name}`}
                            className="h-4 w-4"
                          />
                        </Td>
                      )}
                    </tr>
                  ))}
                  {method !== "percent" && receiving > 0 && (
                    <tr className="border-t border-(--line)">
                      <Td className="font-semibold">รวม</Td>
                      <Td>{""}</Td>
                      <Td>{""}</Td>
                      <Td align="right" className="font-mono font-semibold">
                        {formatSatang(totalSatang)}
                      </Td>
                      {canManage && <Td>{""}</Td>}
                    </tr>
                  )}
                </DataTable>
              )}
              {canManage && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {/* ผู้ใช้ 30/10/2569: ผ่านโปรไม่มีวันแน่นอน — HR ติ๊ก/เอาออกเอง ให้ขั้นตอนอ่านจบในที่เดียว */}
                  <div className="flex max-w-xl flex-col gap-1 rounded-(--radius) bg-(--bg-soft) px-3 py-2 text-xs text-(--ink)">
                    <span><b>รับคนใหม่ (ยังไม่ผ่านโปร):</b> ระบบติ๊กให้เอง (พนักงานที่เริ่มงานหลังเปิดใช้กติกานี้) · ไม่ได้ค่าคอมทุกเดือนจนกว่าจะเอาติ๊กออก</span>
                    <span>
                      <b>ผ่านโปรแล้ว:</b> เอาติ๊กออก → กดบันทึก · ได้ค่าคอมตั้งแต่เดือนนี้ · ถ้าขึ้นเงินเดือนด้วย ไปที่{" "}
                      <Link href="/salary/employees" className="font-semibold text-(--app-strong) underline">เงินเดือน › รายชื่อพนักงาน</Link> › คนนั้น › แก้เงินเดือน/ขึ้นเงินเดือน
                    </span>
                    <span className="text-(--ink-soft)">ไม่ผ่านโปร / ยังไม่ตัดสิน = ไม่ต้องทำอะไร</span>
                  </div>
                  <Button type="submit" size="sm" variant="outline">
                    บันทึกคนที่ได้ค่าคอม
                  </Button>
                </div>
              )}
            </form>
          </SectionCard>
        </>
      )}
    </div>
  );
}
