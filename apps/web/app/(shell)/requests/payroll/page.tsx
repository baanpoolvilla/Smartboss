import Link from "next/link";
import { AppScaffold } from "@/components/module/app-scaffold";
import { payrollHandoffBlock } from "@/modules/requests/lib/pay-privacy";
import { loadScorePeriodConfig } from "@/lib/score-period-config";
import { scorePeriodLabel, scorePeriodOf, scorePeriodRange } from "@/lib/score-period";
import { REQ_PERMS } from "@/modules/requests/permissions";
import { loadRequests, withRequestsTenant } from "@/modules/requests/lib/db";
import { requestsPage } from "@/modules/requests/lib/page";
import { PayrollForm, type PayrollItem } from "@/modules/requests/components/payroll-form";
import { round2 } from "@/modules/requests/lib/types";
import { getTx } from "@/lib/i18n-server";

export const dynamic = "force-dynamic";

/**
 * ส่งเข้าเงินเดือน — งวดเดียวกับรอบเกรด (ตัดวันที่ 25 — lib/score-period.ts)
 * บวก: OT พนักงานที่อนุมัติแล้วยังไม่จ่าย (ทำงานถึงวันสิ้นงวด) · หัก: เบิกล่วงหน้า/เงินเบิกไปก่อนที่ขาดคืน ที่ยังไม่หัก
 * ของงวดก่อนที่ยังไม่ได้ทำ ยกมาด้วย (ไม่มีอะไรหลุดหาย)
 */
export default async function RequestsPayrollPage() {
  const tx = await getTx("req");
  const { session } = await requestsPage(REQ_PERMS.pay);
  const orgId = session.orgId;
  // ตั้งแต่บริษัทเริ่มใช้โมดูลเงินเดือน: OT/เบิกล่วงหน้าเข้ารอบเงินเดือนเอง — หน้านี้ใช้ซ้ำไม่ได้แล้ว
  // (กดที่นี่ = ใบถูกนับว่าจ่ายผ่านเงินเดือน รอบเงินเดือนจะไม่ดึงมาอีก ⇒ เงินไม่เข้าจริง)
  // ยอด OT พนักงานบอกเงินเดือนได้ — ทำหน้านี้ได้เฉพาะ CEO/ผู้ดูแลเงินเดือน (lib/pay-privacy.ts)
  const block = await payrollHandoffBlock(session);
  if (block) {
    return (
      <AppScaffold title={tx.raw("k1137")} backHref="/requests" width="max-w-none">
        <div className="rounded-(--radius-lg) border border-(--line) bg-(--bg) px-4 py-3 text-sm text-(--ink)">
          {block}
          {block.startsWith("ตั้งแต่") && (
            <>
              {" "}
              <Link href="/salary" className="font-semibold text-(--app-strong) underline">{tx.raw("k1138")}</Link>
            </>
          )}
        </div>
      </AppScaffold>
    );
  }
  const config = await loadScorePeriodConfig(orgId);
  const period = scorePeriodOf(config, new Date());
  const range = scorePeriodRange(config, period);
  const { pays, deducts } = await withRequestsTenant(orgId, async (tx) => ({
    pays: await loadRequests(tx, orgId, { kind: "ot", status: "approved", beneficiaryKind: "staff", beneficiaryUserId: { not: null }, workDate: { lte: range.to } }, 500),
    deducts: await loadRequests(tx, orgId, { beneficiaryKind: "staff", deductedAt: null, deductAmount: { gt: 0 } }, 500),
  }));
  const toItem = (r: (typeof pays)[number], amount: number, note: string): PayrollItem => ({
    id: r.id,
    code: r.code,
    name: r.beneficiaryName,
    title: r.title,
    date: r.workDate,
    amount,
    note,
    self: r.beneficiaryUserId === session.userId,
  });

  return (
    <AppScaffold title={tx.raw("k1139")} backHref="/requests" width="max-w-none">
      <div className="flex flex-col gap-4">
        <div className="rounded-(--radius-lg) border border-(--line) bg-(--bg) px-4 py-3 text-sm">{tx.raw("k1140")}<strong>{scorePeriodLabel(config, period)}</strong>{tx.raw("k1141")}</div>
        <PayrollForm
          period={period}
          periodLabel={scorePeriodLabel(config, period)}
          pays={pays.map((r) => toItem(r, round2(r.netAmount - r.paidTotal), r.otMinutes ? `${r.otStart}–${r.otEnd}` : ""))}
          deducts={deducts.map((r) => toItem(r, r.deductAmount, r.kind === "advance" ? tx.raw("k1142") : tx.raw("k1143")))}
        />
      </div>
    </AppScaffold>
  );
}
