import { readData } from "@/lib/data-api/read";
import Link from "next/link";
import { notFound } from "next/navigation";

import { AppScaffold } from "@/components/module/app-scaffold";
import { CashConfirm } from "@/modules/salary/components/cash-confirm";
import { PayslipDocument } from "@/modules/salary/components/payslip-document";
import { SlipTabs } from "@/modules/salary/components/slip-tabs";
import { SlipView } from "@/modules/salary/components/slip-view";
import { outline } from "@/modules/salary/components/ui";
import { periodLabel } from "@/modules/salary/lib/types";

export const dynamic = "force-dynamic";

/** สลิปของตัวเอง — เห็นได้เฉพาะของตัวเอง และเฉพาะงวดที่บริษัทบันทึกจ่ายแล้ว */
export default async function MySlipPage({ params, searchParams }: { params: Promise<{ runId: string }>; searchParams: Promise<{ view?: string }> }) {

  const { runId } = await params;
  const detail = (await searchParams).view === "detail";
  const base = `/salary/my/${runId}`;  const _data = await readData("salary.mySlip", { runId });
  if ("notFound" in _data) notFound();
  const { slip, org, settings, position, head, legalName, nationalId } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;

  return (
    <AppScaffold title={`สลิป ${periodLabel(slip.period)}`} backHref="/salary/my" width="max-w-none">
      <div className="flex flex-col gap-3">
        <SlipTabs docHref={base} detailHref={`${base}?view=detail`} detail={detail} />
        {detail ? (
          <SlipView s={slip} company={head?.company.name ?? org?.name ?? ""} />
        ) : (
          <div className="overflow-hidden rounded-(--radius-lg) border border-(--line)">
            <PayslipDocument s={slip} company={head?.company.name ?? org?.name ?? ""} companyTaxId={head ? head.company.taxId : settings.companyTaxId} companyBranch={head?.company.branch} companyAddress={head?.company.address} slipNo={head?.slipNo} nationalIdMasked={nationalId} position={position} legalName={legalName} />
          </div>
        )}
        {slip.line.payChannel === "cash" && <CashConfirm runId={runId} />}
        <Link href={`/salary/slips/${runId}?mine=1`} target="_blank" className={outline}>พิมพ์ / บันทึก PDF</Link>
        <p className="text-center text-xs text-(--ink-soft)">ยอดไม่ตรงหรือสงสัยตรงไหน ติดต่อฝ่ายบุคคล</p>
      </div>
    </AppScaffold>
  );
}
