import { readData } from "@/lib/data-api/read";
import { redirect } from "next/navigation";
import { requireOrg } from "@smartboss/auth";

import { AppScaffold } from "@/components/module/app-scaffold";
import { WorkerTabs } from "@/modules/daily_worker/components/worker-tabs";
import { bangkokToday } from "@/modules/daily_worker/lib/data";
import { PaySettings } from "@/modules/daily_worker/components/pay-settings";
import { PayTabs } from "@/modules/daily_worker/components/pay-tabs";
import { canSeeWorkerOt } from "@/modules/daily_worker/lib/ot-access";
import { getAreaTx } from "@/lib/area-tx/server";

export const dynamic = "force-dynamic";

/** ตั้งค่าแรงคนงาน — แยกจากหน้าตารางคนงาน (ผู้ใช้ 19/10/2569) · เฉพาะคนที่มีสิทธิ์ตั้งค่าแรง (HR/CEO) */
export default async function PaySettingsPage() {
  const tx = await getAreaTx("pay-page");
  const session = await requireOrg();

  const today = bangkokToday();  const _data = await readData("dw.paySettings", {  });
  if ("redirect" in _data) redirect(_data.redirect as string);
  const { data, ot } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;


  return (
    <AppScaffold title={tx.raw("k92")} width="max-w-none">
      <WorkerTabs active="pay" />
      <div className="flex flex-col gap-4">
        <PayTabs active="settings" month={today.slice(0, 7)} canSetPay canSeeOt={canSeeWorkerOt(session)} />
        {!data ? (
          <div className="rounded-2xl border border-(--line) bg-(--bg) p-6 text-sm text-(--ink-soft)">{tx.raw("k132")}</div>
        ) : (
          <PaySettings
            rows={data.workers
              .filter((w) => w.employmentId)
              .map((w) => ({ employmentId: w.employmentId!, name: w.name, employeeCode: w.employeeCode, dailyWage: w.dailyWage, otPercent: w.otPercent, dayHours: w.dayHours }))}
            otPercent={data.otPercent}
            otPerPerson={data.otPerPerson}
            today={data.today}
            ot={ot}
          />
        )}
      </div>
    </AppScaffold>
  );
}
