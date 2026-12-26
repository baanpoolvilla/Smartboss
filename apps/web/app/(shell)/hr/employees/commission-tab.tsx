import { labelIn } from "@/lib/area-tx/labels";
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
import { getTx } from "@/lib/i18n-server";

/** ช่องยอดค่าคอมรวม — ว่างได้ (ยังไม่รู้ยอด) · ตรงกับ parseBahtToSatang (ตัด , ช่องว่าง ฿) */
const AMOUNT_INPUT_PATTERN = String.raw`\s*฿?\s*(\d[\d,]*(\.\d{1,2})?)?\s*`;

/** สตางค์แบบไม่ปัด → บาท ทศนิยมไม่เกิน 4 ตำแหน่ง (การ์ดมือถือของตาราง Tier) */
const fmt4 = (satang: number) => (satang / 100).toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 4 });

/** คิดจากอะไร · ทุกรอบต้องทำอะไร · ตัวอย่าง — แต่ละบริษัทเลือกต่างกัน คนตั้งค่าต้องอ่านแล้วรู้ทันที */
async function MethodDetails({ m }: { m: (typeof COMMISSION_METHODS)[number] }) {
  const tx = await getTx("people.page");
  const rows: [string, string][] = [
    [tx.raw("k435"), labelIn(m.from, tx.en)],
    [tx.raw("k436"), labelIn(m.each, tx.en)],
    [tx.raw("k437"), labelIn(m.example, tx.en)],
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
  const tx = await getTx("people.page");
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
  const receivingHint = notEligible > 0 ? tx("k438", { p0: String(notEligible) }) : tx.raw("k317");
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
          <Button type="submit" variant="outline" size="sm">{closed ? tx.raw("k439") : tx.raw("k440")}</Button>
          <span>
            {closed
              ? tx("k442", { p0: String(new Date(closed.computedAt).toLocaleString(tx.en ? "en-GB" : "th-TH", { timeZone: "Asia/Bangkok", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })), p1: String(closed.totalSatang > 0 ? tx("k441", { p0: String(formatSatang(closed.totalSatang)) }) : "") })
              : tx.raw("k443")}
          </span>
        </form>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Link prefetch={false} href={monthLink(shiftMonth(month, -1))}>
          <Button size="sm" variant="outline" aria-label={tx.raw("k444")}>
            ‹
          </Button>
        </Link>
        <span className="min-w-28 text-center text-sm font-semibold text-(--ink)">{tx.raw("k445")}{label}</span>
        {isCurrent ? (
          <Button size="sm" variant="outline" disabled aria-label={tx.raw("k446")}>
            ›
          </Button>
        ) : (
          <Link prefetch={false} href={monthLink(shiftMonth(month, 1))}>
            <Button size="sm" variant="outline" aria-label={tx.raw("k446")}>
              ›
            </Button>
          </Link>
        )}
        {!isCurrent && (
          <Link prefetch={false} href={monthLink(thisMonth)} className="text-xs text-(--app-strong) hover:underline">{tx.raw("k447")}</Link>
        )}
      </div>

      {/* เกรดของเดือนนี้พร้อมใช้คำนวณเงินหรือยัง — ยอดค่าคอมเป็นยอดสุดท้ายเมื่อปิดรอบแล้ว */}
      {method !== "off" && <ScorePeriodStatus period={period} month={month} readyAt={readyAt} />}

      <SectionCard title={tx.raw("k448")} description={tx.raw("k449")}>
        {canManage ? (
          <form action={saveCommissionMethodAction} className="flex flex-col gap-3">
            <div role="radiogroup" aria-label={tx.raw("k448")} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {COMMISSION_METHODS.map((m) => (
                <label
                  key={m.id}
                  className="flex cursor-pointer items-start gap-3 rounded-(--radius) border border-(--line) p-3 has-[:checked]:border-(--brand-navy) has-[:checked]:bg-(--bg-soft)"
                >
                  <input type="radio" name="method" value={m.id} defaultChecked={m.id === method} className="mt-1 h-4 w-4" />
                  <span className="flex min-w-0 flex-col gap-1.5">
                    <span className="text-sm font-semibold text-(--ink)">{labelIn(m.label, tx.en)}</span>
                    <MethodDetails m={m} />
                  </span>
                </label>
              ))}
            </div>
            <p className="text-xs text-(--ink-soft)">{tx.raw("k450")}</p>
            <div className="flex justify-end">
              <Button type="submit" size="sm">{tx.raw("k451")}</Button>
            </div>
          </form>
        ) : (
          <div className="flex flex-col gap-1.5">
            <p className="text-sm font-semibold text-(--ink)">{labelIn(methodInfo.label, tx.en)}</p>
            <MethodDetails m={methodInfo} />
          </div>
        )}
      </SectionCard>

      {method === "off" ? (
        <p className="rounded-(--radius) border border-(--line) bg-(--bg-soft) px-3 py-2 text-sm text-(--ink)">{tx.raw("k452")}</p>
      ) : (
        <>
          {method === "grade_tier" ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <StatCard label={tx.raw("k453")} value={pool === null ? "—" : formatSatang(pool.satang)} hint={pool === null ? tx.raw("k454") : tx.raw("k455")} tone={pool === null ? "var(--ink-soft)" : "var(--app-strong)"} />
              <StatCard label={tx("k456", { p0: String(gt.gradeShare) })} value={pool === null ? "—" : formatSatang(gt.gradePoolSatang)} hint={tx("k457", { p0: String(gt.totalGrade.toLocaleString("th-TH")) })} />
              <StatCard label={tx("k458", { p0: String(Math.round((100 - gt.gradeShare) * 100) / 100) })} value={pool === null ? "—" : formatSatang(gt.tierPoolSatang)} hint={tx("k459", { p0: String(gt.totalTier.toLocaleString("th-TH")) })} />
              <StatCard label={tx.raw("k460")} value={`${gtReady ? gt.shares.filter((x) => x.totalSatang > 0).length : 0}/${eligibleMembers.length}`} hint={receivingHint} />
            </div>
          ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {method === "pool" ? (
              <StatCard
                label={tx.raw("k461")}
                value={pool === null ? "—" : formatSatang(pool.satang)}
                hint={pool === null ? tx.raw("k454") : tx.raw("k455")}
                tone={pool === null ? "var(--ink-soft)" : "var(--app-strong)"}
              />
            ) : (
              <StatCard label={tx.raw("k462")} value={method === "percent" ? tx.raw("k463") : tx.raw("k464")} hint={tx.raw("k465")} />
            )}
            <StatCard label={tx.raw("k460")} value={`${receiving}/${eligibleMembers.length}`} hint={receivingHint} />
            {method === "pool" ? (
              <>
                <StatCard label={tx.raw("k466")} value={split.totalUnits.toLocaleString("th-TH")} hint={tx.raw("k467")} />
                <StatCard
                  label={tx.raw("k468")}
                  value={split.perUnitSatang === null || pool === null ? "—" : formatSatang(Math.round(split.perUnitSatang))}
                  hint={tx.raw("k469")}
                />
              </>
            ) : (
              <StatCard
                label={tx.raw("k470")}
                value={method === "fixed" ? formatSatang(totalSatang) : "—"}
                hint={method === "fixed" ? tx.raw("k455") : tx.raw("k471")}
              />
            )}
          </div>
          )}

          {method === "grade_tier" && pool !== null && gt.problems.length > 0 && (
            <div role="alert" className="rounded-(--radius) border border-(--danger)/35 bg-(--danger)/10 px-3 py-2 text-sm text-(--ink)">
              <strong>{tx.raw("k472")}</strong>
              <ul className="mt-1 list-disc pl-5">
                {gt.problems.map((p) => <li key={p}>{p}</li>)}
              </ul>
            </div>
          )}
          {method === "grade_tier" && pool === null && (
            <p role="alert" className="rounded-(--radius) border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">{tx.raw("k473")}{label}{tx.raw("k474")}</p>
          )}

          {method === "grade_tier" && (
            <SectionCard
              title={tx.raw("k475")}
              description={tx("k476", { p0: String(gt.gradeShare) })}
            >
              <form action={saveCommissionRoundAction} className="flex flex-col gap-3">
                <input type="hidden" name="month" value={month} />
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_2fr]">
                  <Field label={tx.raw("k477")}>
                    <input
                      id="commission-round-amount"
                      name="amount"
                      inputMode="decimal"
                      placeholder={tx.raw("k478")}
                      defaultValue={pool === null ? "" : (pool.satang / 100).toFixed(2)}
                      disabled={!canManage}
                      // เช็กในเบราว์เซอร์ก่อนส่ง — พิมพ์ผิดแล้วไม่ขึ้นหน้า error (รูปแบบเดียวกับ parseBahtToSatang)
                      pattern={AMOUNT_INPUT_PATTERN}
                      title={tx.raw("k479")}
                      className={`${inputClass} user-invalid:bg-(--danger)/10 user-invalid:ring-2 user-invalid:ring-(--danger)`}
                    />
                  </Field>
                  <Field label={tx.raw("k480")}>
                    <input id="commission-round-note" name="note" maxLength={500} placeholder={tx.raw("k481")} defaultValue={pool?.note ?? ""} disabled={!canManage} className={inputClass} />
                  </Field>
                </div>
                {eligibleMembers.length === 0 ? (
                  <EmptyState>{tx.raw("k482")}</EmptyState>
                ) : (
                  <DataTable
                    stackOnMobile
                    headAlign={["left", "left", "right", "left", "right", "right", "right"]}
                    head={[tx.raw("k316"), "Grade", tx.raw("k483"), tx.raw("k484"), tx.raw("k485"), tx.raw("k486"), tx.raw("k487")]}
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
                            <span className="text-xs text-(--ink-soft) sm:hidden">{tx.raw("k488")}{weights[m.grade] ?? 0}</span>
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
                              <span className="text-xs text-(--ink-soft) sm:hidden">{tx.raw("k484")}</span>
                              <input
                                name="tier"
                                inputMode="decimal"
                                aria-label={tx("k489", { p0: String(m.name) })}
                                defaultValue={saved !== null ? String(saved) : prev !== null ? String(prev) : ""}
                                disabled={!canManage}
                                // เช็กในเบราว์เซอร์ก่อนส่ง — ช่องผิดช่องเดียวไม่ทำให้ที่พิมพ์ไว้ทั้งฟอร์มหาย (รูปแบบเดียวกับ parseTierScore)
                                pattern={TIER_INPUT_PATTERN}
                                title={tx.raw("k490")}
                                className={`${inputClass} h-9 w-24 ${saved === null ? "border-amber-400 bg-amber-50" : ""} user-invalid:bg-(--danger)/10 user-invalid:ring-2 user-invalid:ring-(--danger)`}
                              />
                            </label>
                            {saved === null && <span className="mt-0.5 block text-[11px] text-amber-800">{prev !== null ? tx.raw("k491") : tx.raw("k492")}</span>}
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
                                {ready ? tx("k493", { p0: String(fmt4(s.gradeExact)), p1: String(fmt4(s.tierExact)) }) : tx.raw("k494")}
                              </span>
                              <span>{tx.raw("k495")}<span className="font-mono">{ready ? formatSatang(s.totalSatang) : "—"}</span></span>
                            </span>
                          </Td>
                        </tr>
                      );
                    })}
                    {gtReady && (
                      <tr className="border-t border-(--line) max-sm:flex max-sm:flex-wrap max-sm:justify-between max-sm:gap-x-3 max-sm:gap-y-1 max-sm:bg-(--bg-soft) max-sm:p-3">
                        <Td className="font-semibold max-sm:p-0">{tx.raw("k362")}</Td>
                        <Td className="max-sm:hidden">{""}</Td>
                        <Td align="right" className="font-mono max-sm:hidden">
                          {gt.totalGrade}
                        </Td>
                        <Td className="font-mono max-sm:p-0 max-sm:font-sans max-sm:text-xs max-sm:text-(--ink-soft)">
                          <span className="sm:hidden">{tx.raw("k496")}</span>
                          {gt.totalTier}
                        </Td>
                        <Td align="right" className="font-mono text-xs max-sm:hidden">
                          {formatSatang(gt.gradePoolSatang)}
                        </Td>
                        <Td align="right" className="font-mono text-xs max-sm:hidden">
                          {formatSatang(gt.tierPoolSatang)}
                        </Td>
                        <Td align="right" className="font-mono font-semibold max-sm:w-full max-sm:p-0 max-sm:text-left max-sm:font-sans">
                          <span className="sm:hidden">{tx.raw("k497")}</span>
                          <span className="font-mono">{formatSatang(gt.shares.reduce((n, x) => n + x.totalSatang, 0))}</span>
                        </Td>
                      </tr>
                    )}
                  </DataTable>
                )}
                {canManage && (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-(--ink-soft)">{tx.raw("k498")}</p>
                    <Button type="submit">{tx.raw("k499")}</Button>
                  </div>
                )}
              </form>
            </SectionCard>
          )}

          {method === "grade_tier" && canManage && (
            <SectionCard title={tx.raw("k500")} description={tx.raw("k501")}>
              <form action={saveCommissionGradeShareAction} className="flex flex-wrap items-end gap-3">
                <Field label={tx.raw("k502")}>
                  <input id="commission-grade-share" name="gradeShare" inputMode="decimal" defaultValue={String(gt.gradeShare)} className={`${inputClass} w-28`} />
                </Field>
                <span className="pb-2 text-sm text-(--ink-soft)">{tx.raw("k503")}</span>
                <Button type="submit" size="sm" variant="outline">{tx.raw("k504")}</Button>
              </form>
            </SectionCard>
          )}

          {method === "pool" && split.undistributedSatang > 0 && (
            <p className="rounded-(--radius) border border-(--danger)/35 bg-(--danger)/10 px-3 py-2 text-xs text-(--ink)">{tx.raw("k505")}{formatSatang(split.undistributedSatang)}{tx.raw("k506")}</p>
          )}

          {method === "pool" && canManage && (
            <SectionCard
              title={tx.raw("k507")}
              description={tx.raw("k508")}
            >
              <form action={saveCommissionPoolAction} className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_2fr_auto]">
                <input type="hidden" name="month" value={month} />
                <Field label={tx.raw("k509")}>
                  <input
                    id="commission-pool-amount"
                    name="amount"
                    inputMode="decimal"
                    placeholder="0.00"
                    defaultValue={pool === null ? "" : (pool.satang / 100).toFixed(2)}
                    className={inputClass}
                  />
                </Field>
                <Field label={tx.raw("k480")}>
                  <input
                    id="commission-pool-note"
                    name="note"
                    maxLength={500}
                    placeholder={tx.raw("k510")}
                    defaultValue={pool?.note ?? ""}
                    className={inputClass}
                  />
                </Field>
                <div className="flex items-end">
                  <Button type="submit">{tx.raw("k511")}</Button>
                </div>
              </form>
            </SectionCard>
          )}

          {method === "pool" || method === "grade_tier" ? (
            <SectionCard
              title={method === "grade_tier" ? tx.raw("k512") : tx.raw("k513")}
              description={
                data.weightsUnsetGrades.length > 0
                  ? tx("k514", { p0: String(data.weightsUnsetGrades.join(", ")) })
                  : data.weightsCustomized
                    ? tx.raw("k515")
                    : tx.raw("k516")
              }
            >
              <form action={saveCommissionWeightsAction} className="flex flex-col gap-3">
                <DataTable head={method === "grade_tier" ? [tx.raw("k329"), tx.raw("k517"), tx.raw("k518"), tx.raw("k519")] : [tx.raw("k329"), tx.raw("k520"), tx.raw("k518"), tx.raw("k521")]}>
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
                              aria-label={tx("k522", { p0: String(grade) })}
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
                    <p className="text-xs text-(--ink-soft)">{tx.raw("k523")}</p>
                    <div className="flex flex-wrap items-center gap-2">
                      <HalfStepWeightsButton grades={gradeOrder} />
                      <Button type="submit" size="sm" variant="outline">{tx.raw("k524")}</Button>
                    </div>
                  </div>
                )}
              </form>
            </SectionCard>
          ) : (
            <SectionCard
              title={method === "percent" ? tx.raw("k525") : tx.raw("k526")}
              description={method === "percent" ? tx.raw("k527") : tx.raw("k528")}
            >
              <form action={saveCommissionValuesAction} className="flex flex-col gap-3">
                <DataTable head={[tx.raw("k329"), method === "percent" ? tx.raw("k529") : tx.raw("k530"), tx.raw("k518")]}>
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
                            aria-label={tx("k532", { p0: String(method === "percent" ? tx.raw("k529") : tx.raw("k531")), p1: String(grade) })}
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
                    <Button type="submit" size="sm" variant="outline">{tx.raw("k533")}</Button>
                  </div>
                )}
              </form>
            </SectionCard>
          )}

          <SectionCard
            title={tx.raw("k534")}
            description={
              data.registry === "registry"
                ? tx.raw("k535")
                : tx.raw("k536")
            }
          >
            <form action={saveCommissionEligibilityAction} className="flex flex-col gap-4">
              {departments.length > 0 && (
                <fieldset className="flex flex-col gap-2">
                  <legend className="mb-1 text-sm font-semibold text-(--ink)">{tx.raw("k537")}</legend>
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
                <EmptyState>{tx.raw("k538")}</EmptyState>
              ) : (
                <DataTable head={[tx.raw("k316"), tx.raw("k329"), tx.raw("k330"), tx.raw("k539"), ...(canManage ? [tx.raw("k540")] : [])]}>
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
                              ? tx.raw("k541")
                              : tx.raw("k542")
                            : tx.raw("k543")
                          : row.comm === null
                            ? "—"
                            : row.comm.kind === "amount"
                              ? formatSatang(row.comm.satang)
                              : row.comm.kind === "blocked"
                                ? tx.raw("k544")
                                : tx("k545", { p0: String(row.comm.percent) })}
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
                            aria-label={tx("k546", { p0: String(row.name) })}
                            className="h-4 w-4"
                          />
                        </Td>
                      )}
                    </tr>
                  ))}
                  {method !== "percent" && receiving > 0 && (
                    <tr className="border-t border-(--line)">
                      <Td className="font-semibold">{tx.raw("k362")}</Td>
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
                    <span><b>{tx.raw("k547")}</b>{tx.raw("k548")}</span>
                    <span>
                      <b>{tx.raw("k549")}</b>{tx.raw("k550")}{" "}
                      <Link href="/salary/employees" className="font-semibold text-(--app-strong) underline">{tx.raw("k551")}</Link>{tx.raw("k552")}</span>
                    <span className="text-(--ink-soft)">{tx.raw("k553")}</span>
                  </div>
                  <Button type="submit" size="sm" variant="outline">{tx.raw("k554")}</Button>
                </div>
              )}
            </form>
          </SectionCard>
        </>
      )}
    </div>
  );
}
