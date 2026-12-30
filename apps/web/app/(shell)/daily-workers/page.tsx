import { readData } from "@/lib/data-api/read";
import { Fragment } from "react";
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
import { PlaceBar, PlaceRow } from "@/modules/daily_worker/components/place-bar";
import { groupByPlace, inPlace, pickPlace } from "@/modules/daily_worker/lib/places";
import { PlacePanel } from "@/modules/daily_worker/components/place-panel";

export const dynamic = "force-dynamic";

/**
 * โมดูลคนงานรายวัน — ตารางวันหยุดคน × วัน (ลงทีละหลายช่องได้) + สรุปลงเวลารายเดือน (1–สิ้นเดือน)
 * เห็นเฉพาะคนที่มีสิทธิ์ของโมดูล (modules/daily_worker/permissions.ts)
 */
export default async function DailyWorkersPage({ searchParams }: { searchParams: Promise<{ month?: string; place?: string; manage?: string }> }) {
  const tx = await getAreaTx("pay-page");
  const session = await requireOrg();


  const { month: raw, place: rawPlace, manage } = await searchParams;
  const month = raw && /^\d{4}-(0[1-9]|1[0-2])$/.test(raw) ? raw : bangkokToday().slice(0, 7);  const _data = await readData("dw.home", { raw });
  if ("redirect" in _data) redirect(_data.redirect as string);
  const { data, departments, otList, places } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;

  const canView = hasPermission(session, DW_PERMS.view);
  const canManage = hasPermission(session, DW_PERMS.manage);
  const canOverride = hasPermission(session, DW_PERMS.override);
  const canPay = hasPermission(session, DW_PERMS.pay);
  const picked = pickPlace(places, rawPlace);
  const empOf = (r: { employmentId: string | null }) => r.employmentId;
  const shown = data ? { ...data, workers: inPlace(places, data.workers, empOf, picked) } : data;
  const shownOt = otList ? inPlace(places, otList, empOf, picked) : otList;

  return (
    <AppScaffold title={tx.raw("k92")} width="max-w-none">
      <WorkerTabs active="table" />
      {!data || !shown ? (
        <div className="rounded-2xl border border-(--line) bg-(--bg) p-6 text-sm text-(--ink-soft)">{tx.raw("k93")}</div>
      ) : (
        <div className="flex flex-col gap-6">
          {canManage && (
            <AddWorker
              departments={departments}
              shifts={data.shifts}
              today={data.today}
              canPay={canPay}
              places={places.places}
              placeId={places.places.some((p) => p.id === picked) ? picked : ""}
              unfinished={data.workers.filter((w) => w.managed && !w.leftOn && !w.employmentId).map((w) => ({ userId: w.userId, name: w.name }))}
            />
          )}
          <PlaceBar places={places} rows={data.workers} empOf={empOf} selected={picked} href={(p) => `?month=${month}${p ? `&place=${p}` : ""}`} canManage={canManage} manageHref={`?month=${month}${picked ? `&place=${picked}` : ""}${manage ? "" : "&manage=1"}`} panel={manage && canManage ? <PlacePanel /> : undefined} />
          {/* key: เปลี่ยนสถานที่ = ล้างช่องที่เลือกไว้ กันลงหยุด/OT ใส่คนที่มองไม่เห็น */}
          <WorkerRoster key={picked} data={shown} canManage={canManage} canOverride={canOverride} otList={shownOt} places={places} place={picked} />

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
                  {groupByPlace(places, shown.workers, empOf).map((g) => (
                    <Fragment key={g.id ?? "all"}>
                      {g.id && <PlaceRow name={g.name} count={g.rows.length} colSpan={9} />}
                      {g.rows.map((w) => {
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
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-(--ink-soft)">{tx.raw("k104")}{" "}
              <Link href={`/daily-workers/pay?month=${month}`} className="font-semibold underline">{tx.raw("k105")}</Link>
            </p>
          </section>

          <OtList rows={shownOt} places={places} month={month} canOpen={canSeeWorkerOt(session) && [REQ_PERMS.approve, REQ_PERMS.approveCeo, REQ_PERMS.viewAll].some((p) => hasPermission(session, p))} />
        </div>
      )}
    </AppScaffold>
  );
}
