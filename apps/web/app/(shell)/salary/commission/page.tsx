import { readData } from "@/lib/data-api/read";
import { requireOrg } from "@smartboss/auth";
import { AppScaffold } from "@/components/module/app-scaffold";
import { SalaryTabs } from "@/modules/salary/components/tabs";
import { renderCommissionTab } from "../../hr/employees/commission-tab";
import { getTx } from "@/lib/i18n-server";

export const dynamic = "force-dynamic";

/**
 * เงินเดือน › ค่าคอม — หน้าจอเดียวกับ ระบบบุคคล › พนักงาน › ค่าคอม (ข้อมูลชุดเดียวกัน)
 * ผู้ใช้ 30/10/2569: รวมเรื่องคิดเงินไว้ที่เงินเดือนที่เดียว HR จะได้ไม่งง · สิทธิ์เท่าเดิม (คนทำเงินเดือน)
 */
export default async function SalaryCommissionPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const tx = await getTx("people.page");
  const session = await requireOrg();

  const sp = await searchParams;  const _data = await readData("salary.commission", { ...sp });
  const { access, month } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;

  return (
    <AppScaffold title={tx.raw("k39")} width="max-w-none">
      <div className="flex flex-col gap-4">
        <SalaryTabs active="commission" />
        {await renderCommissionTab(session, month, access.canEdit, "/salary/commission")}
      </div>
    </AppScaffold>
  );
}
