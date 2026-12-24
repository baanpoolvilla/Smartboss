import { readData } from "@/lib/data-api/read";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requireOrg, hasPermission } from "@smartboss/auth";

import { AppScaffold } from "@/components/module/app-scaffold";
import { WorkerTabs } from "@/modules/daily_worker/components/worker-tabs";
import { DW_PERMS } from "@/modules/daily_worker/permissions";
import { bangkokToday, summarize } from "@/modules/daily_worker/lib/data";
import { hoursLabel, shiftLabel } from "@/modules/daily_worker/lib/types";
import { AddWorker } from "@/modules/daily_worker/components/add-worker";
import { WorkerRoster } from "@/modules/daily_worker/components/worker-roster";
import { OtList } from "@/modules/daily_worker/components/ot-list";
import { canSeeWorkerOt } from "@/modules/daily_worker/lib/ot-access";
import { REQ_PERMS } from "@/modules/requests/permissions";
import { getAreaTx } from "@/lib/area-tx/server";

export const dynamic = "force-dynamic";

/**
 * โมดูลคนงานรายวัน — ตารางวันหยุดคน × วัน (ลงทีละหลายช่องได้) + สรุปลงเวลารายเดือน (1–สิ้นเดือน)
 * เห็นเฉพาะคนที่มีสิทธิ์ของโมดูล (modules/daily_worker/permissions.ts)
 */
export default async function DailyWorkersPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const tx = await getAreaTx("pay-page");
  const session = await requireOrg();


  const { month: raw } = await searchParams;
  const month = raw && /^\d{4}-(0[1-9]|1[0-2])$/.test(raw) ? raw : bangkokToday().slice(0, 7);  const _data = await readData("dw.home", { raw });
  if ("redirect" in _data) redirect(_data.redirect as string);
  const { data, departments, otList } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;

  const canView = hasPermission(session, DW_PERMS.view);
  const canManage = hasPermission(session, DW_PERMS.manage);
  const canOverride = hasPermission(session, DW_PERMS.override);
  const canPay = hasPermission(session, DW_PERMS.pay);

  return (
    <AppScaffold title={tx.raw("k92")} width="max-w-none">
      <WorkerTabs active="table" />
      {!data ? (
        <div className="rounded-2xl border border-(--line) bg-(--bg) p-6 text-sm text-(--ink-soft)">{tx.raw("k93")}</div>
      ) : (
        <div className="flex flex-col gap-6">
          {canManage && (
            <AddWorker
              departments={departments}
              shifts={data.shifts}
              today={data.today}
              canPay={canPay}
              unfinished={data.workers.filter((w) => w.managed && !w.leftOn && !w.employmentId).map((w) => ({ userId: w.userId, name: w.name }))}
            />
          )}
          <WorkerRoster data={data} canManage={canManage} canOverride={canOverride} otList={otList} />

          <section className="flex flex-col gap-2">
            <h2 className="text-base font-semibold">{tx.raw("k94")}{data.today.startsWith(month) ? tx.raw("k95") : ""}</h2>
            <div className="overflow-x-auto rounded-2xl border border-(--line) bg-(--bg)">
              <table className="w-full min-w-[720px] text-sm">
                <thead className="bg-(--bg-soft) text-xs text-(--ink-soft)">
                  <tr>
                    <th className="px-3 py-2 text-left font-semibold">{tx.raw("k17")}</th>
                    <th className="px-3 py-2 text-left font-semibold">{tx.raw("k96")}</th>
                    <th className="px-3 py-2 text-right font-semibold">{tx.raw("k97")}</th>
                    <th className="px-3 py-2 text-right font-semibold">{tx.raw("k98")}</th>
                    <th className="px-3 py-2 text-right font-semibold">{tx.raw("k8")}</th>
                    <th className="px-3 py-2 text-right font-semibold">{tx.raw("k99")}</th>
                    <th className="px-3 py-2 text-right font-semibold">{tx.raw("k100")}</th>
                    <th className="px-3 py-2 text-right font-semibold">{tx.raw("k101")}</th>
                    <th className="px-3 py-2 text-right font-semibold">OT</th>

                  </tr>
                </thead>
                <tbody>
                  {data.workers.map((w) => {
                    const s = summarize(w);
                    const dash = !w.shiftId;
                    return (
                      <tr key={w.userId} className="border-t border-(--line)">
                        <td className="px-3 py-2 font-medium">
                          {w.employmentId ? (
                            <Link href={`/daily-workers/w/${w.employmentId}?month=${month}`} className="hover:underline">
                              {w.name}
                            </Link>
                          ) : (
                            w.name
                          )}
                        </td>
                        <td className="px-3 py-2 text-(--ink-soft)">{shiftLabel(w) ?? tx.raw("k102")}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{s.present}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-(--tone-warn)">{dash ? "—" : s.late ? tx("k103", { p0: String(s.late), p1: String(s.lateMin) }) : 0}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-(--tone-danger)">{dash ? "—" : s.absent}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{dash ? "—" : s.early ? tx("k103", { p0: String(s.early), p1: String(s.earlyMin) }) : 0}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{s.noShow}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{s.off + s.leave}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{s.otMinutes ? hoursLabel(s.otMinutes) : "0"}</td>

                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-(--ink-soft)">{tx.raw("k104")}{" "}
              <Link href={`/daily-workers/pay?month=${month}`} className="font-semibold underline">{tx.raw("k105")}</Link>
            </p>
          </section>

          <OtList rows={otList} month={month} canOpen={canSeeWorkerOt(session) && [REQ_PERMS.approve, REQ_PERMS.approveCeo, REQ_PERMS.viewAll].some((p) => hasPermission(session, p))} />
        </div>
      )}
    </AppScaffold>
  );
}
