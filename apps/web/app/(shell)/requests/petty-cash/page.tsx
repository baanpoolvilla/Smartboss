import Link from "next/link";
import { ChevronLeft, ChevronRight, Download } from "lucide-react";
import { fileUrlWithName } from "@/lib/doc-thumb";
import { DocThumbMini } from "@/modules/report_task/components/report-feed/doc-attachment-card";
import { redirect } from "next/navigation";
import { prisma } from "@smartboss/database";
import { hasPermission } from "@smartboss/auth";

import { AppScaffold } from "@/components/module/app-scaffold";
import { InfoTip } from "@/modules/salary/components/help";
import { REQ_PERMS } from "@/modules/requests/permissions";
import { WORKER_ROLE_CODE } from "@/modules/daily_worker/permissions";
import { loadRequests, pettyBalances, readSettings, toPetty, toPettyTopup, withRequestsTenant } from "@/modules/requests/lib/db";
import { usersWithPermission } from "@/modules/maintenance/data/notify";
import { listPettyHolders } from "@/modules/requests/lib/holders";
import { pettyMonth } from "@/modules/requests/lib/petty-report";
import { payableByHolder, pettyAccess, requestsPage } from "@/modules/requests/lib/page";
import { maskRequest, payPrivacy } from "@/modules/requests/lib/pay-privacy";
import { MoneyBackButton, PendingTopupRow, PettyHolderCard, PettyHoldersButton, ReviewSpendButtons, VoidPettyButton, WriteOffButton } from "@/modules/requests/components/petty-forms";
import { bangkokToday, baht, monthTitle, shiftMonthOf, thaiDateTime } from "@/modules/requests/lib/types";

import { ceoTitle } from "@/lib/ceo-title";
import { getTx } from "@/lib/i18n-server";
export const dynamic = "force-dynamic";

/** ภาษีของ "ซื้อของเอง" — บิลเต็ม · VAT · หัก ณ ที่จ่าย · จ่ายจริง (ผู้ใช้ 8/11/2569) */
async function TaxLine({ tax, paid }: { tax: { bill: number; vat: number; whtPercent: number; wht: number; payeeName: string | null; payeeKind: "person" | "company" | null }; paid: number }) {
  const tx = await getTx("req");
  return (
    <div className="text-xs tabular-nums text-(--ink-soft)">{tx.raw("k910")}{baht(tax.bill)}
      {tax.vat > 0 && <> · VAT {baht(tax.vat)}</>}
      {tax.wht > 0 && <>{tx.raw("k911")}{tax.whtPercent}% {baht(tax.wht)}{tax.payeeName ? ` (${tax.payeeName} · ${tax.payeeKind === "company" ? tx.raw("k912") : tx.raw("k913")})` : ""}</>}
      {" "}{tx.raw("k914")}<b className="text-(--ink)">{baht(paid)}</b>
    </div>
  );
}

const KIND_EN = { top_up: "Top-up received", spend: "Paid out", return: "Change received", adjust: "Adjustment (cash count)", income: "Money received" } as const;
const KIND_LABEL = { top_up: "รับเงินเติม", spend: "จ่ายเงิน", return: "รับเงินทอนคืน", adjust: "ปรับยอด (นับเงินจริง)", income: "รับเงินเข้า" } as const;

/**
 * เงินสดย่อย — แอดมิน/HR แต่ละคนถือเงินก้อนของตัวเอง ยอดคงเหลือ = เติม + รับคืน − จ่าย ± ปรับ
 * จ่ายออกเกิดตอนบันทึกจ่ายคำขอแบบ "เงินสดย่อย" หรือผู้ถือกด "จ่ายค่าของ" เอง · รับคืนเกิดตอน HR ตรวจเคลียร์ที่มีเงินทอน
 *
 * ผู้ใช้ 30/10/2569: ปุ่มอยู่บนการ์ดของแต่ละคน + ⓘ อธิบาย · ผู้ถือขอเติมเอง → HR/CEO อนุมัติ (ไม่อนุมัติของตัวเอง,
 * HR ขอเอง = CEO) · บัญชีผู้ดูแลระบบสูงสุด (SUPER_ADMIN) ไม่ใช่คนถือเงินจริง ไม่ขึ้นการ์ด
 * 31/10/2569: ใครเห็น/เติม/ปรับยอด ใช้สิทธิ์เงินสดย่อยแยก (REQ_PERMS.petty*) ไม่ผูกกับสิทธิ์ใบเบิกแล้ว
 *             ใครถือเงิน = HR/CEO ติ๊กรายคนที่ปุ่ม "ตั้งคนถือเงิน" บนหน้านี้ (lib/holders.ts)
 */
export default async function PettyCashPage({ searchParams }: { searchParams: Promise<{ holder?: string; month?: string }> }) {
  const tx = await getTx("req");
  const ceo = await ceoTitle();
  const { session, viewer } = await requestsPage();
  // HR/CEO ที่ไม่ได้ถือเงินเองก็ต้องเข้ามาอนุมัติคำขอเติม/เติมเงินให้คนอื่นได้
  const petty = pettyAccess(session);
  const canTopUp = petty.topUp;
  if (!viewer.isPettyHolder && !petty.view && !petty.topUp && !petty.adjust) redirect("/requests");
  const orgId = session.orgId;
  const sp = await searchParams;
  const holderUsers = await listPettyHolders(orgId);
  const { balances, pending, toReview, reqSettings } = await withRequestsTenant(orgId, async (tx) => ({
    reqSettings: await readSettings(tx, orgId),
    balances: await pettyBalances(tx, orgId),
    pending: (await tx.moneyPettyTopup.findMany({ where: { orgId, status: "pending" }, orderBy: { createdAt: "asc" } })).map(toPettyTopup),
    // "ซื้อของเอง" ที่จ่ายไปก่อน: รอตรวจ + ไม่ผ่านที่ยังไม่ได้เงินคืน (ทุกเดือน ไม่ใช่แค่เดือนที่เลือก)
    toReview: (await tx.moneyPettyCashEntry.findMany({ where: { orgId, voidedAt: null, reviewStatus: { in: ["pending", "rejected"] } }, orderBy: { createdAt: "asc" } })).map(toPetty),
  }));
  const seesAll = petty.view || petty.topUp || petty.adjust;
  const holders = holderUsers.map((u) => ({ userId: u.id, name: u.name, balance: balances.get(u.id) ?? 0 }));
  // สรุปรายเดือน + ประวัติของเดือนที่เลือก — คนถือเงินเห็นแค่ของตัวเอง (ผู้ใช้ 31/10/2569)
  const thisMonth = bangkokToday().slice(0, 7);
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month ?? "") ? sp.month! : thisMonth;
  const holder = seesAll ? sp.holder : session.userId;
  const monthHolders = (seesAll ? holders : holders.filter((h) => h.userId === session.userId)).map((h) => ({ userId: h.userId, name: h.name }));
  const summary = await pettyMonth(orgId, month, monthHolders, holder);
  const sumRows = holder ? summary.rows.filter((r) => r.userId === holder) : summary.rows;
  const totalOf = (k: "opening" | "topUp" | "paidRequests" | "selfSpend" | "other" | "closing") => sumRows.reduce((t, r) => t + r[k], 0);
  const catMax = Math.max(1, ...summary.byCategory.map((c) => c.amount));
  const qs = (m: string, h?: string) => `?month=${m}${h ? `&holder=${h}` : ""}`;
  // ของตัวเองขึ้นก่อน
  const visibleHolders = (seesAll ? holders : holders.filter((h) => h.userId === session.userId)).sort((a, b) => Number(b.userId === session.userId) - Number(a.userId === session.userId));
  const visiblePending = seesAll ? pending : pending.filter((p) => p.holderUserId === session.userId);
  const visibleEntries = summary.entries;
  const total = holders.reduce((s, h) => s + h.balance, 0);
  const today = bangkokToday();
  // ตั้งคนถือเงิน: HR/CEO — รายชื่อให้ติ๊ก = ทุกคนที่ยังใช้งานอยู่ ยกเว้นคนงานรายวัน
  const canSetHolders = canTopUp || hasPermission(session, REQ_PERMS.settings);
  const people = canSetHolders
    ? await prisma.user.findMany({
        where: { orgId, isActive: true, roles: { none: { role: { code: WORKER_ROLE_CODE } } } },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      })
    : [];
  // ใบเบิกที่อนุมัติแล้วรอจ่าย — ให้คนถือเงินกดจ่ายตามใบได้จากปุ่ม "จ่ายเงิน" › ให้คนที่ขอมา (ยอดหักจากเงินในมือเอง)
  const privacy = viewer.isPettyHolder ? await payPrivacy(session) : null;
  const payable = privacy
    ? (await withRequestsTenant(orgId, (tx) => loadRequests(tx, orgId, { status: "approved" }, 200)))
        .map((r) => maskRequest(privacy, r))
        .filter((r) => payableByHolder(r, session.userId))
        // หัก ณ ที่จ่าย + บริษัทบังคับโอนจากบัญชีบริษัท — จ่ายจากเงินสดย่อยไม่ได้ ไม่ขึ้นในรายการของคนถือเงิน
        .filter((r) => !(reqSettings.whtCompanyOnly && r.whtAmount > 0.005))
        .map((r) => ({ id: r.id, code: r.code, title: r.title, beneficiaryName: r.beneficiaryName, outstanding: r.netAmount - r.paidTotal }))
    : [];
  // ตรวจ "ซื้อของเอง": HR/CEO ที่อนุมัติได้ · ไม่ตรวจของตัวเอง · ผู้ถือเป็น HR ⇒ CEO
  const [hrIds, ceoIds] = await Promise.all([usersWithPermission(orgId, REQ_PERMS.approve), usersWithPermission(orgId, REQ_PERMS.approveCeo)]);
  const holderNeedsCeo = (id: string) => hrIds.includes(id) && !ceoIds.includes(id);
  const reviewers = viewer.canApprove || viewer.canApproveCeo;
  const canReview = (e: (typeof toReview)[number]) =>
    reviewers && e.holderUserId !== session.userId && e.byUserId !== session.userId && (!holderNeedsCeo(e.holderUserId) || viewer.canApproveCeo);
  const reviewList = toReview.filter((e) => e.review?.status === "pending" && (seesAll || reviewers || e.holderUserId === session.userId));
  const shortList = toReview.filter((e) => e.review?.status === "rejected" && (seesAll || reviewers || e.holderUserId === session.userId));
  const canDecide = (p: (typeof pending)[number]) => canTopUp && p.holderUserId !== session.userId && p.requestedByUserId !== session.userId && (!p.needsCeo || viewer.canApproveCeo);

  return (
    <AppScaffold title={tx.raw("k915")} backHref="/requests" width="max-w-none">
      <div className="flex flex-col gap-4">
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-(--radius-lg) border border-(--line) bg-(--bg) px-4 py-3">
          <p className="flex items-center text-sm text-(--ink)">{tx.raw("k916")}<InfoTip label={tx.raw("k917")} title={tx.raw("k918")}>
              <b>{tx.raw("k919")}</b> — HR/{ceo}{tx.raw("k920")}<br />
              <b>{tx.raw("k921")}</b>{tx.raw("k922")}<br />
              <b>{tx.raw("k923")}</b>{tx.raw("k924")}<br />
              <br />{tx.raw("k925")}{ceo}{tx.raw("k926")}</InfoTip>
          </p>
          <div className="flex flex-wrap items-center gap-3">
            {seesAll && holders.length > 1 && (
              <div className="text-sm text-(--ink-soft)">{tx.raw("k927")}<span className="font-bold tabular-nums text-(--ink)">{baht(total)}</span>
              </div>
            )}
            {canSetHolders && (
              <PettyHoldersButton
                people={people.map((u) => ({ userId: u.id, name: u.name, balance: balances.get(u.id) ?? 0 }))}
                holderIds={holders.map((h) => h.userId)}
              />
            )}
          </div>
        </section>

        {visiblePending.length > 0 && (
          <section className="rounded-(--radius-lg) border-2 border-amber-300 bg-(--bg)">
            <h2 className="flex items-center border-b border-(--line) px-4 py-3 text-sm font-bold text-(--ink)">{tx.raw("k928")}{visiblePending.length})
              <InfoTip label={tx.raw("k929")}>{tx.raw("k930")}{ceo}{tx.raw("k931")}{ceo}{tx.raw("k932")}</InfoTip>
            </h2>
            <ul className="divide-y divide-(--line)">
              {visiblePending.map((p) => (
                <PendingTopupRow key={p.id} item={p} canDecide={canDecide(p)} isMine={p.requestedByUserId === session.userId} waitingFor={p.needsCeo ? ceo : tx("k933", { p0: String(ceo) })} today={today} />
              ))}
            </ul>
          </section>
        )}

        {reviewList.length > 0 && (
          <section className="rounded-(--radius-lg) border-2 border-amber-300 bg-(--bg)">
            <h2 className="flex items-center border-b border-(--line) px-4 py-3 text-sm font-bold text-(--ink)">{tx.raw("k934")}{reviewList.length})
              <InfoTip label={tx.raw("k935")}>{tx.raw("k936")}{ceo}{tx.raw("k937")}{ceo}{tx.raw("k938")}</InfoTip>
            </h2>
            <ul className="divide-y divide-(--line)">
              {reviewList.map((e) => (
                <li key={e.id} className="px-4 py-3">
                  <div className="flex items-baseline justify-between gap-3">
                    <div className="min-w-0 text-sm">
                      <span className="font-semibold text-(--ink)">{e.holderName}</span>
                      {e.category && <span className="ml-1.5 rounded-full bg-(--bg-soft) px-2 py-0.5 text-xs text-(--ink-soft)">{e.category}</span>}
                      <div className="text-(--ink)">{e.note}</div>
                      {e.tax && <TaxLine tax={e.tax} paid={-e.delta} />}{e.noReceipt && <span className="ml-1 rounded-full bg-amber-100 px-1.5 text-[11px] font-semibold text-amber-900">{tx.raw("k939")}{e.noReceipt.seller})</span>}
                    </div>
                    <div className="shrink-0 text-sm font-bold tabular-nums text-(--danger)">{baht(-e.delta)}</div>
                  </div>
                  <div className="text-xs text-(--ink-soft)">{tx.raw("k940")}{thaiDateTime(e.at, tx.raw("lang") === "en")}
                    {e.attachments.map((a, i) => (
                      <a key={i} href={fileUrlWithName(a.url, a.name)} target="_blank" rel="noreferrer" className="ml-2 text-(--app-strong) hover:underline">{tx.raw("k941")}{e.attachments.length > 1 ? ` ${i + 1}` : ""}</a>
                    ))}
                  </div>
                  {canReview(e) ? (
                    <ReviewSpendButtons id={e.id} />
                  ) : (
                    <div className="mt-1 text-xs text-amber-800">{tx.raw("k942")}{holderNeedsCeo(e.holderUserId) ? ` ${ceo}` : tx("k943", { p0: String(ceo) })}{tx.raw("k944")}</div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        {shortList.length > 0 && (
          <section className="rounded-(--radius-lg) border-2 border-red-300 bg-(--bg)">
            <h2 className="flex items-center border-b border-(--line) px-4 py-3 text-sm font-bold text-red-800">{tx.raw("k945")}{shortList.length}{tx.raw("k946")}{baht(shortList.reduce((t, e) => t - e.delta, 0))})
              <InfoTip label={tx.raw("k947")}>{tx.raw("k948")}{ceo}{tx.raw("k949")}</InfoTip>
            </h2>
            <ul className="divide-y divide-(--line)">
              {shortList.map((e) => (
                <li key={e.id} className="px-4 py-3">
                  <div className="flex items-baseline justify-between gap-3">
                    <div className="min-w-0 text-sm">
                      <span className="font-semibold text-(--ink)">{e.holderName}</span> · {e.note}
                    </div>
                    <div className="shrink-0 text-sm font-bold tabular-nums text-(--danger)">{baht(-e.delta)}</div>
                  </div>
                  <div className="text-xs text-red-700">{tx.raw("k950")}{e.review?.byName} · {e.review?.note}</div>
                  <div className="flex flex-wrap gap-2">
                    {petty.adjust && <MoneyBackButton id={e.id} />}
                    {viewer.canApproveCeo && e.holderUserId !== session.userId && <WriteOffButton id={e.id} />}
                  </div>
                  {!petty.adjust && e.holderUserId === session.userId && (
                    <div className="mt-1 text-xs text-(--ink-soft)">{tx.raw("k951")}</div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        {visibleHolders.length === 0 ? (
          <div className="rounded-(--radius-lg) border border-dashed border-(--line) p-6 text-center text-sm text-(--ink-soft)">{tx.raw("k952")}{ceo}{tx.raw("k953")}</div>
        ) : (
          <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {visibleHolders.map((h) => {
              const isMe = h.userId === session.userId;
              return (
                <PettyHolderCard
                  tax={{ review: reqSettings.pettySpendReview, vatPercent: reqSettings.vatPercent, whtRates: reqSettings.whtRates.filter((r) => r > 0), noReceiptMax: reqSettings.noReceiptMax, whtCompanyOnly: reqSettings.whtCompanyOnly, whtBorneAllowed: reqSettings.whtBorneAllowed }}
                  key={h.userId}
                  holder={h}
                  isMe={isMe && viewer.isPettyHolder}
                  canTopUp={canTopUp}
                  canAdjust={isMe || petty.adjust}
                  pendingMine={pending.some((p) => p.holderUserId === h.userId)}
                  payable={isMe ? payable : []}
                  today={today}
                  selected={sp.holder === h.userId}
                  href={sp.holder === h.userId ? qs(month) : qs(month, h.userId)}
                />
              );
            })}
          </section>
        )}

        <section className="rounded-(--radius-lg) border border-(--line) bg-(--bg)">
          <div className="flex flex-wrap items-center gap-2 border-b border-(--line) px-4 py-3">
            <h2 className="flex items-center text-sm font-bold text-(--ink)">{tx.raw("k954")}<InfoTip label={tx.raw("k955")}>{tx.raw("k956")}{ceo}{tx.raw("k957")}</InfoTip>
            </h2>
            <span className="flex-1" />
            <Link href={qs(shiftMonthOf(month, -1), sp.holder)} aria-label={tx.raw("k958")} className="rounded-full border border-(--line) p-2 hover:bg-(--bg-soft)"><ChevronLeft className="h-4 w-4" /></Link>
            <div className="min-w-32 text-center text-sm font-semibold">{monthTitle(month, tx.raw("lang") === "en")}</div>
            <Link href={qs(shiftMonthOf(month, 1), sp.holder)} aria-label={tx.raw("k959")} className="rounded-full border border-(--line) p-2 hover:bg-(--bg-soft)"><ChevronRight className="h-4 w-4" /></Link>
            <a href={`/requests/petty-cash/export${qs(month, sp.holder)}`} className="inline-flex h-9 items-center gap-1.5 rounded-full border border-(--line) px-3.5 text-sm hover:bg-(--bg-soft)">
              <Download className="h-4 w-4" aria-hidden="true" /> Excel
            </a>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="bg-(--bg-soft) text-left text-xs text-(--ink-soft)">
                <tr>
                  <th className="px-3 py-2 font-semibold">{tx.raw("k960")}</th>
                  <th className="px-3 py-2 text-right font-semibold">{tx.raw("k961")}</th>
                  <th className="px-3 py-2 text-right font-semibold">{tx.raw("k962")}</th>
                  <th className="px-3 py-2 text-right font-semibold">{tx.raw("k963")}</th>
                  <th className="px-3 py-2 text-right font-semibold">{tx.raw("k964")}</th>
                  <th className="px-3 py-2 text-right font-semibold">{tx.raw("k965")}</th>
                  <th className="px-3 py-2 text-right font-semibold">{tx.raw("k966")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-(--line)">
                {sumRows.map((r) => (
                  <tr key={r.userId}>
                    <td className="px-3 py-2">
                      {seesAll ? <Link href={qs(month, r.userId)} className="text-(--app-strong) hover:underline">{r.name}</Link> : r.name}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{baht(r.opening)}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-emerald-700">{r.topUp ? `+${baht(r.topUp)}` : "—"}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-(--danger)">{r.paidRequests ? `−${baht(r.paidRequests)}` : "—"}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-(--danger)">{r.selfSpend ? `−${baht(r.selfSpend)}` : "—"}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{r.other ? `${r.other > 0 ? "+" : ""}${baht(r.other)}` : "—"}</td>
                    <td className="px-3 py-2 text-right font-bold tabular-nums">{baht(r.closing)}</td>
                  </tr>
                ))}
              </tbody>
              {sumRows.length > 1 && (
                <tfoot className="border-t-2 border-(--line) font-bold">
                  <tr>
                    <td className="px-3 py-2">{tx.raw("k967")}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{baht(totalOf("opening"))}</td>
                    <td className="px-3 py-2 text-right tabular-nums">+{baht(totalOf("topUp"))}</td>
                    <td className="px-3 py-2 text-right tabular-nums">−{baht(totalOf("paidRequests"))}</td>
                    <td className="px-3 py-2 text-right tabular-nums">−{baht(totalOf("selfSpend"))}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{baht(totalOf("other"))}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{baht(totalOf("closing"))}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
          {(summary.tax.vat > 0 || summary.tax.whtCount > 0 || summary.review.pendingCount > 0 || summary.review.shortCount > 0) && (
            <div className="flex flex-col gap-1 border-t border-(--line) px-4 py-3 text-sm">
              {summary.tax.vat > 0 && (
                <div>{tx.raw("k968")}<b className="tabular-nums">{baht(summary.tax.vat)}</b> <span className="text-(--ink-soft)">{tx.raw("k969")}</span></div>
              )}
              {summary.tax.whtCount > 0 && (
                <div>{tx.raw("k970")}{summary.tax.whtCount}{tx.raw("k971")}{" "}
                  {summary.tax.wht3 > 0 && <>{tx.raw("k972")}<b className="tabular-nums">{baht(summary.tax.wht3)}</b> </>}
                  {summary.tax.wht53 > 0 && <>{tx.raw("k973")}<b className="tabular-nums">{baht(summary.tax.wht53)}</b> </>}
                  <span className="text-(--ink-soft)">{tx.raw("k974")}</span>
                </div>
              )}
              {summary.review.pendingCount > 0 && <div className="text-amber-800">{tx.raw("k975")}{summary.review.pendingCount}{tx.raw("k976")}{baht(summary.review.pendingAmount)}</div>}
              {summary.review.shortCount > 0 && <div className="text-red-700">{tx.raw("k977")}{summary.review.shortCount}{tx.raw("k978")}{baht(summary.review.shortAmount)}</div>}
            </div>
          )}
          {summary.byCategory.length > 0 && (
            <div className="flex flex-col gap-1.5 border-t border-(--line) px-4 py-3">
              <div className="text-xs font-semibold text-(--ink-soft)">{tx.raw("k979")}</div>
              {summary.byCategory.map((c) => (
                <div key={c.category} className="grid grid-cols-[140px_1fr_80px] items-center gap-2 text-sm">
                  <span className="truncate">{c.category}</span>
                  <span className="h-2 rounded-full bg-(--bg-soft)"><span className="block h-2 rounded-full bg-(--brand-navy,#1b2537)" style={{ width: `${Math.max(4, (c.amount / catMax) * 100)}%` }} /></span>
                  <span className="text-right tabular-nums">{baht(c.amount)}</span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-(--radius-lg) border border-(--line) bg-(--bg)">
          <h2 className="flex flex-wrap items-center gap-2 border-b border-(--line) px-4 py-3 text-sm font-bold text-(--ink)">
            <span className="flex items-center">{tx.raw("k980")}{monthTitle(month, tx.raw("lang") === "en")}{sp.holder ? ` · ${holders.find((h) => h.userId === sp.holder)?.name ?? ""}` : ""}
              <InfoTip label={tx.raw("k981")}>{tx.raw("k982")}</InfoTip>
            </span>
            {sp.holder && (
              <Link href={qs(month)} className="text-xs font-normal text-(--app-strong) hover:underline">{tx.raw("k983")}</Link>
            )}
          </h2>
          {visibleEntries.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-(--ink-soft)">{tx.raw("k984")}</div>
          ) : (
            <ul className="divide-y divide-(--line)">
              {visibleEntries.map((e) => (
                <li key={e.id} className={`px-4 py-2.5 ${e.voided ? "opacity-55" : ""}`}>
                  <div className="flex items-baseline justify-between gap-3">
                    <div className="min-w-0 text-sm">
                      <span className="font-semibold text-(--ink)">{(tx.raw("lang") === "en" ? KIND_EN : KIND_LABEL)[e.kind]}</span> · {e.holderName}
                      {e.category && <span className="ml-1.5 rounded-full bg-(--bg-soft) px-2 py-0.5 text-xs text-(--ink-soft)">{e.category}</span>}
                      {e.review && !e.voided && (
                        <span className={`ml-1.5 inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${e.review.status === "pending" ? "bg-amber-100 text-amber-900" : e.review.status === "approved" ? "bg-slate-100 text-slate-700" : "bg-red-100 text-red-800"}`}>
                          {e.review.status === "pending" ? tx.raw("k985") : e.review.status === "approved" ? tx("k986", { p0: String(e.review.byName ?? "") }) : tx.raw("k987")}
                        </span>
                      )}
                      {e.requestId && (
                        <>
                          {" · "}
                          <Link href={`/requests/${e.requestId}`} className="text-(--app-strong) hover:underline">{e.requestCode ?? tx.raw("k988")}</Link>
                          {e.paidTo && <span className="text-(--ink-soft)">{tx.raw("k989")}{e.paidTo}</span>}
                        </>
                      )}
                    </div>
                    <div className={`shrink-0 text-sm font-bold tabular-nums ${e.voided ? "line-through" : e.delta < 0 ? "text-(--danger)" : "text-emerald-700"}`}>
                      {e.delta > 0 ? "+" : ""}
                      {baht(e.delta)}
                    </div>
                  </div>
                  <div className="text-xs text-(--ink-soft)">
                    {thaiDateTime(e.at, tx.raw("lang") === "en")} · {e.byName}
                    {e.note ? ` · ${e.note}` : ""}
                    {e.attachments.length > 0 && (
                      <>
                        {" · "}
                        {e.attachments.map((a, i) => (
                          <a key={i} href={fileUrlWithName(a.url, a.name)} target="_blank" rel="noreferrer" title={a.name} className="text-(--app-strong) hover:underline">
                            {/* รูปถ่ายคงเป็นลิงก์ข้อความเหมือนเดิม — หน้านี้โหลดไว้ไม่ต้องดึงรูปทุกแถว */}
                            {a.mime.startsWith("image/") ? (
                              <>{tx.raw("k990")}{e.attachments.length > 1 ? ` ${i + 1}` : ""} </>
                            ) : (
                              <DocThumbMini
                                media={{ url: a.url, name: a.name }}
                                className="mr-1 inline-block h-14 w-11 align-middle"
                                fallback={<>{tx.raw("k991")}{e.attachments.length > 1 ? ` ${i + 1}` : ""} </>}
                              />
                            )}
                          </a>
                        ))}
                      </>
                    )}
                  </div>
                  {e.tax && <TaxLine tax={e.tax} paid={-e.delta} />}{e.noReceipt && <span className="ml-1 rounded-full bg-amber-100 px-1.5 text-[11px] font-semibold text-amber-900">{tx.raw("k992")}{e.noReceipt.seller})</span>}
                  {e.voided && <div className="text-xs font-medium text-red-700">{tx.raw("k993")}{e.voided.byName} · {e.voided.reason}</div>}
                  {!e.voided && !e.requestId && (petty.adjust || (e.holderUserId === session.userId && (!e.review || e.review.status === "pending"))) && <VoidPettyButton id={e.id} />}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </AppScaffold>
  );
}
