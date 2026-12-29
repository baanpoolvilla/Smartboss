import { enOtScanNote } from "../../../requests/en-ot-scan";
import { ceoTitle } from "@/lib/data-api/remote";
import { readData } from "@/lib/data-api/read";
import { requireOrg } from "@smartboss/auth";
import { Fragment } from "react";
import { PlaceBar, PlaceHeading } from "@/modules/daily_worker/components/place-bar";
import { groupByPlace, inPlace, pickPlace } from "@/modules/daily_worker/lib/places";
import Link from "next/link";
import { redirect } from "next/navigation";
import { hasPermission } from "@smartboss/auth";

import { AppScaffold } from "@/components/module/app-scaffold";
import { WorkerTabs } from "@/modules/daily_worker/components/worker-tabs";
import { PayTabs } from "@/modules/daily_worker/components/pay-tabs";
import { DW_PERMS } from "@/modules/daily_worker/permissions";
import { DecidePanel } from "@/modules/requests/components/request-actions";
import { LinkWorkerPanel } from "@/modules/requests/components/link-worker";
import { SetOtAmountPanel } from "@/modules/requests/components/set-ot-amount";
import { WorkerOtAmountPanel } from "@/modules/requests/components/worker-ot-amount";
import { Notice, StatusChip } from "@/modules/requests/components/ui";
import { canDecide, canSetOtAmount, isUnlinkedOt } from "@/modules/requests/lib/data";
import { statusOf } from "@/modules/requests/lib/page";
import { baht, bangkokToday, hoursText, multText, round2, thaiDate } from "@/modules/requests/lib/types";
import { getAreaTx } from "@/lib/area-tx/server";

export const dynamic = "force-dynamic";

/**
 * OT คนงาน — ใบ OT ของคนงานรายวันเท่านั้น (รวมคนที่พิมพ์ชื่อไว้) แก้ชั่วโมง อัตรา ยอด และอนุมัติที่ฝั่งคนงาน (ผู้ใช้ 2/12/2569)
 * เป็นใบชุดเดียวกับ OT & เบิกจ่าย ใช้กล่องและกติกาเดียวกันทุกข้อ
 */
export default async function WorkerOtPage({ searchParams }: { searchParams: Promise<{ id?: string; month?: string; created?: string; place?: string }> }) {
  const tx = await getAreaTx("pay-page");
  const session = await requireOrg();

  const sp = await searchParams;
  const thisMonth = bangkokToday().slice(0, 7);
  const month = sp.month && /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month) ? sp.month : thisMonth;
  const first = new Date(`${month}-01T00:00:00Z`);
  const next = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 1));
  const picked = sp.id && /^[0-9a-f-]{36}$/.test(sp.id) ? [{ id: sp.id }] : [];
  const shift = (d: number) => {
    const x = new Date(`${month}-15T00:00:00Z`);
    x.setUTCMonth(x.getUTCMonth() + d);
    return x.toISOString().slice(0, 7);
  };  const [ceo, _data] = await Promise.all([ceoTitle(), readData("dw.payOt", { ...sp })]);
  if ("redirect" in _data) redirect(_data.redirect as string);
  const { viewer, all, settings, detail, places } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;

  const orgId = session.orgId;
  const seesAll = viewer.canViewAll || viewer.canApprove || viewer.canApproveCeo || viewer.canPay || viewer.isPettyHolder;
  const placeSel = pickPlace(places, sp.place);
  const placeQuery = placeSel ? `&place=${placeSel}` : "";
  const href = (id: string) => `/daily-workers/pay/ot?month=${month}&id=${id}${placeQuery}`;
  const empOf = (r: (typeof all)[number]) => r.employmentId;
  const shown = inPlace(places, all, empOf, placeSel);
  const waiting = shown.filter((r) => r.status === "pending");
  const done = shown.filter((r) => r.status !== "pending" && r.workDate.startsWith(month));
  const grouped = (list: typeof shown) =>
    groupByPlace(places, list, empOf).map((g) => (
      <Fragment key={g.id ?? "all"}>
        {g.id && (
          <li>
            <PlaceHeading name={g.name} count={new Set(g.rows.map((r) => r.beneficiaryName)).size} />
          </li>
        )}
        {g.rows.map(row)}
      </Fragment>
    ));
  const selected = all.find((r) => r.id === sp.id) ?? waiting[0] ?? null;

  const row = (r: (typeof all)[number]) => (
    <li key={r.id}>
      <Link
        href={href(r.id)}
        scroll={false}
        aria-current={selected?.id === r.id ? "true" : undefined}
        className={`grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-0.5 rounded-(--radius) border p-3 ${selected?.id === r.id ? "border-2 border-(--brand-navy) bg-(--bg-soft)" : "border-(--line) hover:bg-(--bg-soft)"}`}
      >
        <span className="min-w-0 text-sm font-semibold text-(--ink)">
          {r.beneficiaryName}
          {!r.beneficiaryUserId && <span className="ml-1.5 whitespace-nowrap rounded-full bg-amber-100 px-1.5 text-[11px] font-semibold text-amber-900">{tx.raw("k112")}</span>}
        </span>
        <span className="text-right text-base font-bold tabular-nums text-(--ink)">{r.netAmount > 0 ? baht(r.netAmount) : tx.raw("k113")}</span>
        <span className="min-w-0 text-xs text-(--ink-soft)">
          {thaiDate(r.workDate, tx.en)} · {r.otStart}–{r.otEnd} · {r.title}
        </span>
        <span className="text-right"><StatusChip info={statusOf(r, ceo)} /></span>
      </Link>
    </li>
  );

  return (
    <AppScaffold title={tx.raw("k92")} width="max-w-none">
      <WorkerTabs active="pay" />
      <div data-app="hr" className="flex flex-col gap-4">
        <PayTabs active="ot" month={month} canSetPay={hasPermission(session, DW_PERMS.pay)} canSeeOt />
        {sp.created && <Notice tone="ok">{tx.raw("k114")}{Number(sp.created) > 0 ? Number(sp.created) : 1}{tx.raw("k115")}</Notice>}
        <PlaceBar places={places} rows={all.filter((r) => r.status === "pending" || r.workDate.startsWith(month))} empOf={empOf} selected={placeSel} href={(p) => `/daily-workers/pay/ot?month=${month}${p ? `&place=${p}` : ""}`} canManage={false} />
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <div className={`flex flex-col gap-4 ${sp.id ? "order-2 lg:order-1" : ""}`}>
            <section className="flex flex-col gap-3 rounded-(--radius-lg) border border-(--line) bg-(--bg) p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold text-(--ink)">{tx.raw("k116")}{waiting.length}{tx.raw("k115")}</h2>
                {viewer.canFileOthers && (
                  <Link href="/requests/new?kind=ot&who=worker" className="inline-flex h-10 items-center rounded-full bg-(--brand-navy) px-4 text-sm font-semibold text-white">{tx.raw("k117")}</Link>
                )}
              </div>
              {waiting.length === 0 ? <p className="text-sm text-(--ink-soft)">{tx.raw("k118")}</p> : <ul className="flex flex-col gap-2">{grouped(waiting)}</ul>}
            </section>
            <section className="flex flex-col gap-3 rounded-(--radius-lg) border border-(--line) bg-(--bg) p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold text-(--ink)">{tx.raw("k119")}{thaiDate(`${month}-01`, tx.en).replace(/^\d+\s/, "")}</h2>
                <span className="flex gap-2 text-sm">
                  <Link href={`/daily-workers/pay/ot?month=${shift(-1)}${placeQuery}`} className="rounded-full border border-(--line) px-3 py-1.5">{tx.raw("k106")}</Link>
                  {month < thisMonth && <Link href={`/daily-workers/pay/ot?month=${shift(1)}${placeQuery}`} className="rounded-full border border-(--line) px-3 py-1.5">{tx.raw("k107")}</Link>}
                </span>
              </div>
              {done.length === 0 ? <p className="text-sm text-(--ink-soft)">{tx.raw("k120")}</p> : <ul className="flex flex-col gap-2">{grouped(done)}</ul>}
            </section>
          </div>
          <div className={sp.id ? "order-1 lg:order-2" : ""}>{selected ? <Detail key={selected.id} /> : null}</div>
        </div>
      </div>
    </AppScaffold>
  );

  async function Detail() {
    const r = selected!;
    const unlinked = isUnlinkedOt(r);
    const canSetWorker =
      r.status === "pending" && !r.firstDecidedAt && !!r.beneficiaryUserId && !!r.employmentId &&
      (viewer.canApprove || viewer.canApproveCeo) && r.createdBy !== session.userId && r.beneficiaryUserId !== session.userId;
    const { rate, workers, note: rawNote, companyOtPercent } = detail!;
    const note = tx.en ? enOtScanNote(rawNote) : rawNote;
    const canLink = unlinked && (r.createdBy === session.userId || viewer.canApprove || viewer.canApproveCeo);
    const hours = r.otDayHours ?? 8;
    return (
      <div className="flex flex-col gap-3">
        <section className="flex flex-col gap-2 rounded-(--radius-lg) border border-(--line) bg-(--bg) p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-base font-bold text-(--ink)">{r.beneficiaryName}</h2>
            <span className="text-xl font-bold tabular-nums text-(--ink)">{r.netAmount > 0 ? baht(r.netAmount) : tx.raw("k113")}</span>
          </div>
          <div className="text-sm text-(--ink)">{r.title}</div>
          <div className="text-xs text-(--ink-soft)">{thaiDate(r.workDate, tx.en)} · {r.otStart}–{r.otEnd} ({hoursText(r.otMinutes ?? 0, tx.en)}{tx.raw("k121")}{r.createdByName}</div>
          <div className="rounded-(--radius) bg-(--bg-soft) px-3 py-2 text-xs text-(--ink)">
            {r.otBaseKind === "daily" && r.otBase
              ? tx("k122", { p0: String(baht(r.otBase)), p1: String(hours), p2: String(baht(round2(r.otBase / hours))), p3: String(multText(r.otPercent ?? 150).slice(1)), p4: String(hoursText(r.otMinutes ?? 0, tx.en)) })
              : r.netAmount > 0 ? tx.raw("k123") : tx.raw("k124")}
            {r.otRateLabel ? <div className="text-(--ink-soft)">{r.otRateLabel}</div> : null}
          </div>
          {note && <Notice tone={note.tone}>{note.text}</Notice>}
          <Link href={`/requests/${r.id}`} className="text-sm font-semibold text-(--app-strong) hover:underline">
            {r.status === "approved" && !r.beneficiaryUserId ? tx.raw("k125") : tx.raw("k126")}
          </Link>
        </section>
        {canSetOtAmount(r, viewer) && !canSetWorker && (
          <SetOtAmountPanel
            id={r.id}
            minutes={r.otMinutes ?? 0}
            current={r.netAmount > 0 ? r.netAmount : null}
            worker={unlinked ? { wage: r.otBaseKind === "daily" ? r.otBase : null, pct: r.otPercent ?? companyOtPercent, roundBaht: settings.otRoundBaht, dayHours: hours } : null}
          />
        )}
        {canSetWorker && (
          <WorkerOtAmountPanel
            id={r.id}
            system={rate?.wage ? { wage: rate.wage, ownPct: rate.otPercent, dayHours: rate.dayHours, minutes: r.otMinutes ?? 0, roundBaht: settings.otRoundBaht } : null}
            current={{ manual: r.otBaseKind === "manual", amount: r.netAmount, pct: r.otBaseKind === "daily" ? r.otPercent : null, dayHours: r.otBaseKind === "daily" && r.otBase ? hours : null }}
          />
        )}
        {canLink && <LinkWorkerPanel id={r.id} typedName={r.beneficiaryName} workers={workers} optional />}
        {canDecide(r, viewer) && (
          <>
            {unlinked && <Notice tone="warn">{r.beneficiaryName}{tx.raw("k127")}</Notice>}
            <DecidePanel id={r.id} version={r.updatedAt} level={r.approverLevel} isOt forwardsToCeo={r.approverLevel === "hr" && r.needCeo && !viewer.canApproveCeo} firstBy={r.firstDecidedByName} />
          </>
        )}
      </div>
    );
  }
}
