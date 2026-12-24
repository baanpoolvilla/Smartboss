import { readData } from "@/lib/data-api/read";
import { AppScaffold } from "@/components/module/app-scaffold";
import { SalaryGuide } from "@/modules/salary/components/guide";
import { SalaryTabs } from "@/modules/salary/components/tabs";
import { getTx } from "@/lib/i18n-server";

export const dynamic = "force-dynamic";

/** คู่มือเงินเดือน — สำหรับคนทำเงินเดือน (CEO + คนที่ CEO เลือก) · พนักงานมีคำอธิบายบนสลิปของตัวเองแทน */
export default async function SalaryGuidePage() {
  const tx = await getTx("people.page");
  const _data = await readData("salary.guide", {  });
  const { settings } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;

  return (
    <AppScaffold title={tx.raw("k39")} backHref="/salary" width="max-w-none">
      <div className="flex flex-col gap-4">
        <SalaryTabs active="guide" />
        <div>
          <h1 className="text-xl font-bold text-(--ink)">{tx.raw("k302")}</h1>
          <p className="text-sm text-(--ink-soft)">{tx.raw("k303")}</p>
        </div>
        <SalaryGuide cutoffDay={settings.cutoffDay} payDayText={settings.payDay === 0 ? tx.raw("k304") : tx("k305", { p0: String(settings.payDay) })} />
      </div>
    </AppScaffold>
  );
}
