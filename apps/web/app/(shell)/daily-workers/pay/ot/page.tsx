import Link from "next/link";
import { redirect } from "next/navigation";
import { hasPermission } from "@smartboss/auth";

import { AppScaffold } from "@/components/module/app-scaffold";
import { ceoTitle } from "@/lib/ceo-title";
import { PayTabs } from "@/modules/daily_worker/components/pay-tabs";
import { DW_PERMS } from "@/modules/daily_worker/permissions";
import { canSeeWorkerOt } from "@/modules/daily_worker/lib/ot-access";
import { DecidePanel } from "@/modules/requests/components/request-actions";
import { LinkWorkerPanel } from "@/modules/requests/components/link-worker";
import { SetOtAmountPanel } from "@/modules/requests/components/set-ot-amount";
import { WorkerOtAmountPanel } from "@/modules/requests/components/worker-ot-amount";
import { Notice, StatusChip } from "@/modules/requests/components/ui";
import { canDecide, canSee, canSetOtAmount, isUnlinkedOt, listPeople, loadSettings, workerCompanyOtPercent, workerRateOn } from "@/modules/requests/lib/data";
import { loadRequests, withRequestsTenant } from "@/modules/requests/lib/db";
import { otScanNote } from "@/modules/requests/lib/ot-scan";
import { requestsPage, statusOf } from "@/modules/requests/lib/page";
import { canSeePay, payPrivacy } from "@/modules/requests/lib/pay-privacy";
import { baht, bangkokToday, hoursText, multText, round2, thaiDate } from "@/modules/requests/lib/types";

export const dynamic = "force-dynamic";

/**
 * OT คนงาน — ใบ OT ของคนงานรายวันเท่านั้น (รวมคนที่พิมพ์ชื่อไว้) แก้ชั่วโมง อัตรา ยอด และอนุมัติที่ฝั่งคนงาน (ผู้ใช้ 2/12/2569)
 * เป็นใบชุดเดียวกับ OT & เบิกจ่าย ใช้กล่องและกติกาเดียวกันทุกข้อ
 */
export default async function WorkerOtPage({ searchParams }: { searchParams: Promise<{ id?: string; month?: string; created?: string }> }) {
  const { session, viewer } = await requestsPage();
  if (!canSeeWorkerOt(session)) redirect("/daily-workers/pay");
  const ceo = await ceoTitle();
  const orgId = session.orgId;
  const sp = await searchParams;
  const thisMonth = bangkokToday().slice(0, 7);
  const month = sp.month && /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month) ? sp.month : thisMonth;
  const privacy = await payPrivacy(session);
  const seesAll = viewer.canViewAll || viewer.canApprove || viewer.canApproveCeo || viewer.canPay || viewer.isPettyHolder;
  const first = new Date(`${month}-01T00:00:00Z`);
  const next = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 1));
  const picked = sp.id && /^[0-9a-f-]{36}$/.test(sp.id) ? [{ id: sp.id }] : [];
  // ดึงเฉพาะ OT คนงาน: ที่รออนุมัติทั้งหมด + ของเดือนนี้ + ใบที่เปิดอยู่
  const all = (
    await withRequestsTenant(orgId, (tx) =>
      loadRequests(tx, orgId, {
        kind: "ot",
        beneficiaryKind: "worker",
        OR: [{ status: "pending" }, { workDate: { gte: first, lt: next } }, ...picked],
        ...(seesAll ? {} : { AND: [{ OR: [{ createdBy: viewer.userId }, { beneficiaryUserId: viewer.userId }] }] }),
      }, 1000),
    )
  ).filter((r) => canSee(r, viewer) && canSeePay(privacy, r));
  const waiting = all.filter((r) => r.status === "pending");
  const done = all.filter((r) => r.status !== "pending" && r.workDate.startsWith(month));
  const selected = all.find((r) => r.id === sp.id) ?? waiting[0] ?? null;
  const settings = await loadSettings(orgId);
  const href = (id: string) => `/daily-workers/pay/ot?month=${month}&id=${id}`;
  const shift = (d: number) => {
    const x = new Date(`${month}-15T00:00:00Z`);
    x.setUTCMonth(x.getUTCMonth() + d);
    return x.toISOString().slice(0, 7);
  };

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
          {!r.beneficiaryUserId && <span className="ml-1.5 whitespace-nowrap rounded-full bg-amber-100 px-1.5 text-[11px] font-semibold text-amber-900">ยังไม่มีในระบบ</span>}
        </span>
        <span className="text-right text-base font-bold tabular-nums text-(--ink)">{r.netAmount > 0 ? baht(r.netAmount) : "รอใส่ยอด"}</span>
        <span className="min-w-0 text-xs text-(--ink-soft)">
          {thaiDate(r.workDate)} · {r.otStart}–{r.otEnd} · {r.title}
        </span>
        <span className="text-right"><StatusChip info={statusOf(r, ceo)} /></span>
      </Link>
    </li>
  );

  return (
    <AppScaffold title="จ่ายเงินคนงาน" width="max-w-none">
      <div data-app="hr" className="flex flex-col gap-4">
        <PayTabs active="ot" month={month} canSetPay={hasPermission(session, DW_PERMS.pay)} canSeeOt />
        {sp.created && <Notice tone="ok">ส่งใบ OT แล้ว {Number(sp.created) > 0 ? Number(sp.created) : 1} ใบ</Notice>}
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <div className={`flex flex-col gap-4 ${sp.id ? "order-2 lg:order-1" : ""}`}>
            <section className="flex flex-col gap-3 rounded-(--radius-lg) border border-(--line) bg-(--bg) p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold text-(--ink)">รออนุมัติ {waiting.length} ใบ</h2>
                {viewer.canFileOthers && (
                  <Link href="/requests/new?kind=ot&who=worker" className="inline-flex h-10 items-center rounded-full bg-(--brand-navy) px-4 text-sm font-semibold text-white">
                    ＋ ลง OT คนงาน
                  </Link>
                )}
              </div>
              {waiting.length === 0 ? <p className="text-sm text-(--ink-soft)">ไม่มีใบรออนุมัติ</p> : <ul className="flex flex-col gap-2">{waiting.map(row)}</ul>}
            </section>
            <section className="flex flex-col gap-3 rounded-(--radius-lg) border border-(--line) bg-(--bg) p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold text-(--ink)">ตัดสินแล้ว · {thaiDate(`${month}-01`).replace(/^\d+\s/, "")}</h2>
                <span className="flex gap-2 text-sm">
                  <Link href={`/daily-workers/pay/ot?month=${shift(-1)}`} className="rounded-full border border-(--line) px-3 py-1.5">เดือนก่อน</Link>
                  {month < thisMonth && <Link href={`/daily-workers/pay/ot?month=${shift(1)}`} className="rounded-full border border-(--line) px-3 py-1.5">เดือนถัดไป</Link>}
                </span>
              </div>
              {done.length === 0 ? <p className="text-sm text-(--ink-soft)">เดือนนี้ยังไม่มี</p> : <ul className="flex flex-col gap-2">{done.map(row)}</ul>}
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
    const rate = canSetWorker ? await workerRateOn(orgId, r.employmentId!, r.workDate) : null;
    const canLink = unlinked && (r.createdBy === session.userId || viewer.canApprove || viewer.canApproveCeo);
    const workers = canLink
      ? (await listPeople(orgId))
          .filter((p) => p.isWorker && p.userId !== r.createdBy)
          .map((p) => ({ id: p.userId, name: p.name, badge: "คนงาน", sub: [p.departmentName, p.email].filter(Boolean).join(" · "), keywords: p.email ?? "" }))
      : [];
    const note = await otScanNote(orgId, r);
    const hours = r.otDayHours ?? 8;
    return (
      <div className="flex flex-col gap-3">
        <section className="flex flex-col gap-2 rounded-(--radius-lg) border border-(--line) bg-(--bg) p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-base font-bold text-(--ink)">{r.beneficiaryName}</h2>
            <span className="text-xl font-bold tabular-nums text-(--ink)">{r.netAmount > 0 ? baht(r.netAmount) : "รอใส่ยอด"}</span>
          </div>
          <div className="text-sm text-(--ink)">{r.title}</div>
          <div className="text-xs text-(--ink-soft)">{thaiDate(r.workDate)} · {r.otStart}–{r.otEnd} ({hoursText(r.otMinutes ?? 0)}) · ลงโดย {r.createdByName}</div>
          <div className="rounded-(--radius) bg-(--bg-soft) px-3 py-2 text-xs text-(--ink)">
            {r.otBaseKind === "daily" && r.otBase
              ? `ค่าแรง ${baht(r.otBase)} ÷ ${hours} ชม. = ${baht(round2(r.otBase / hours))}/ชม. × ${multText(r.otPercent ?? 150).slice(1)} เท่า × ${hoursText(r.otMinutes ?? 0)}`
              : r.netAmount > 0 ? "กรอกยอดเอง" : "ยังไม่คิดเงิน"}
            {r.otRateLabel ? <div className="text-(--ink-soft)">{r.otRateLabel}</div> : null}
          </div>
          {note && <Notice tone={note.tone}>{note.text}</Notice>}
          <Link href={`/requests/${r.id}`} className="text-sm font-semibold text-(--app-strong) hover:underline">
            {r.status === "approved" && !r.beneficiaryUserId ? "ไปบันทึกการจ่ายเงิน →" : "ดูใบเต็ม หลักฐาน และประวัติ →"}
          </Link>
        </section>
        {canSetOtAmount(r, viewer) && !canSetWorker && (
          <SetOtAmountPanel
            id={r.id}
            minutes={r.otMinutes ?? 0}
            current={r.netAmount > 0 ? r.netAmount : null}
            worker={unlinked ? { wage: r.otBaseKind === "daily" ? r.otBase : null, pct: r.otPercent ?? (await workerCompanyOtPercent(orgId)), roundBaht: settings.otRoundBaht, dayHours: hours } : null}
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
            {unlinked && <Notice tone="warn">{r.beneficiaryName} ยังไม่มีในระบบ อนุมัติแล้วจ่ายเงินสดหรือโอนเอง ไม่เข้าบัญชีค่าแรง</Notice>}
            <DecidePanel id={r.id} version={r.updatedAt} level={r.approverLevel} isOt forwardsToCeo={r.approverLevel === "hr" && r.needCeo && !viewer.canApproveCeo} firstBy={r.firstDecidedByName} />
          </>
        )}
      </div>
    );
  }
}
