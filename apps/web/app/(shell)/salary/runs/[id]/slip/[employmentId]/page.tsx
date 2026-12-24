import { readData } from "@/lib/data-api/read";
import { notFound } from "next/navigation";

import { AppScaffold } from "@/components/module/app-scaffold";
import { Notice } from "@/modules/requests/components/ui";
import { PayslipDocument } from "@/modules/salary/components/payslip-document";
import { SlipTabs } from "@/modules/salary/components/slip-tabs";
import { SlipView } from "@/modules/salary/components/slip-view";
import { getAreaTx } from "@/lib/area-tx/server";

export const dynamic = "force-dynamic";

/** ดูสลิปของพนักงานคนหนึ่ง (CEO + คนที่ CEO เลือก) — รอบที่ยังไม่จ่ายขึ้นเป็นตัวอย่าง */
export default async function RunSlipPage({ params, searchParams }: { params: Promise<{ id: string; employmentId: string }>; searchParams: Promise<{ view?: string }> }) {
  const tx = await getAreaTx("pay-page");

  const { id, employmentId } = await params;
  const detail = (await searchParams).view === "detail";
  const base = `/salary/runs/${id}/slip/${employmentId}`;  const _data = await readData("salary.slip", { id, employmentId });
  if ("notFound" in _data) notFound();
  const { slip, org, settings, position, head, legalName, nationalId } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;

  return (
    <AppScaffold title={tx.raw("k55")} backHref={`/salary/runs/${id}?edit=${employmentId}`} width="max-w-none">
      <div className="flex flex-col gap-3">
        {slip.status !== "paid" && <Notice tone="warn">{tx.raw("k91")}</Notice>}
        <SlipTabs docHref={base} detailHref={`${base}?view=detail`} detail={detail} printHref={`/salary/slips/${id}?only=${employmentId}`} />
        {detail ? (
          <SlipView s={slip} company={head?.company.name ?? org?.name ?? ""} />
        ) : (
          <div className="overflow-hidden rounded-(--radius-lg) border border-(--line)">
            <PayslipDocument s={slip} company={head?.company.name ?? org?.name ?? ""} companyTaxId={head ? head.company.taxId : settings.companyTaxId} companyBranch={head?.company.branch} companyAddress={head?.company.address} slipNo={head?.slipNo} nationalIdMasked={nationalId} position={position} legalName={legalName} />
          </div>
        )}
      </div>
    </AppScaffold>
  );
}
