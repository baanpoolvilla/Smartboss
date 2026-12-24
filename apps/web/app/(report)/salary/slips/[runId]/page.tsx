import { readData } from "@/lib/data-api/read";
import { notFound, redirect } from "next/navigation";
import { requireOrg } from "@smartboss/auth";

import { PrintButton } from "@/modules/daily_worker/components/print-button";
import { PayslipDocument } from "@/modules/salary/components/payslip-document";
import { getAreaTx } from "@/lib/area-tx/server";

export const dynamic = "force-dynamic";
export const metadata = { title: "สลิปเงินเดือน · Smartboss" };

/**
 * สลิปเงินเดือนสำหรับพิมพ์/บันทึก PDF — หน้าละคน
 *   ?mine=1  สลิปของตัวเอง (ทุกคน · เฉพาะงวดที่จ่ายแล้ว)
 *   ไม่มี    ทุกคนในรอบ (CEO + คนที่ CEO เลือกเท่านั้น) · ?only=<employmentId> = คนเดียว
 * รูปแบบเอกสาร (payslip-document.tsx) พิมพ์แนวนอน A4
 * อยู่นอกกลุ่ม (shell) ให้ไม่มีเมนูแอปติดตอนพิมพ์
 */
export default async function PrintSlips({ params, searchParams }: { params: Promise<{ runId: string }>; searchParams: Promise<{ mine?: string; only?: string; company?: string }> }) {
  const tx = await getAreaTx("pay-page");
  const session = await requireOrg();

  const { runId } = await params;
  const sp = await searchParams;
  const _data = await readData("salary.printSlips", { runId, ...sp });
  if ("redirect" in _data) redirect(_data.redirect as string);
  if ("notFound" in _data) notFound();
  const { slips, org, settings, positions, heads, nationalIds, legalNames } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;

  const orgId = session.orgId;
  return (
    <div className="min-h-screen bg-(--bg-soft) py-6 text-(--ink) print:bg-white print:py-0">
      <style>{"@page { size: A4 landscape; margin: 8mm; }"}</style>
      <div className="mx-auto mb-4 flex max-w-5xl justify-end px-4 print:hidden">
        <PrintButton />
      </div>
      {slips.map((s, i) => (
        <div key={s.line.employmentId} data-paper className="mx-auto mb-6 max-w-5xl bg-(--bg) shadow-sm print:mb-0 print:max-w-none print:break-after-page print:shadow-none print:last:break-after-auto">
          {s.status !== "paid" && <p className="px-8 pt-4 text-sm font-semibold text-amber-800 print:px-0">{tx.raw("k51")}</p>}
          <PayslipDocument
            s={s}
            company={heads.get(s.line.employmentId)?.company.name ?? org?.name ?? ""}
            companyTaxId={heads.get(s.line.employmentId)?.company.taxId ?? settings.companyTaxId}
            companyBranch={heads.get(s.line.employmentId)?.company.branch}
            companyAddress={heads.get(s.line.employmentId)?.company.address}
            slipNo={heads.get(s.line.employmentId)?.slipNo}
            nationalIdMasked={nationalIds[i]}
            position={positions[i]}
            legalName={legalNames[i]}
          />
        </div>
      ))}
    </div>
  );
}
