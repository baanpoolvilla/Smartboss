import { readData } from "@/lib/data-api/read";
import { requireOrg } from "@smartboss/auth";
import { AppScaffold } from "@/components/module/app-scaffold";
import { MySlipList } from "@/modules/salary/components/my-slips";
import { SalaryTabs } from "@/modules/salary/components/tabs";
import { MySavingsBox } from "@/modules/salary/components/my-slips";
import { getAreaTx } from "@/lib/area-tx/server";

export const dynamic = "force-dynamic";

/** สลิปของฉัน — ทุกคน (คนที่จัดการเงินเดือนเห็นเป็นแท็บหนึ่ง) */
export default async function MySlipsPage() {
  const tx = await getAreaTx("pay-page");
  const session = await requireOrg();
  const _data = await readData("salary.mySalary", {  });
  const { access } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;

  return (
    <AppScaffold title={tx.raw("k55")} width="max-w-none">
      <div className="flex flex-col gap-4">
        {access.canEdit && <SalaryTabs active="my" />}
        <MySavingsBox orgId={session.orgId} userId={session.userId} />
        <MySlipList orgId={session.orgId} userId={session.userId} />
      </div>
    </AppScaffold>
  );
}
