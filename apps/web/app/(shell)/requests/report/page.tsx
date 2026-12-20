import Link from "next/link";
import { ChevronLeft, ChevronRight, Download } from "lucide-react";

import { AppScaffold } from "@/components/module/app-scaffold";
import { PrintButton } from "@/modules/daily_worker/components/print-button";
import { REQ_PERMS } from "@/modules/requests/permissions";
import { requestsPage, statusOf, beneficiaryLabel } from "@/modules/requests/lib/page";
import { groupBy, kindTotals, monthRequests } from "@/modules/requests/lib/report";
import { KindChip, StatusChip } from "@/modules/requests/components/ui";
import { KINDS, kindMeta, bangkokToday, baht, costOf, monthTitle, round2, shiftMonthOf, thaiDate } from "@/modules/requests/lib/types";
import { canSeePay, maskRequest, payPrivacy } from "@/modules/requests/lib/pay-privacy";
import { moneyOutOfMonth } from "@/modules/requests/lib/petty-report";

import { ceoTitle } from "@/lib/ceo-title";
import { getTx } from "@/lib/i18n-server";
export const dynamic = "force-dynamic";

/** รายงานรายเดือน — แยกประเภท · รายคน · รายบ้าน + ตารางทุกใบ (ส่งออก Excel / พิมพ์ PDF) */
export default async function RequestsReportPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const tx = await getTx("req");
  const ceo = await ceoTitle();
  const { session, viewer } = await requestsPage(REQ_PERMS.viewAll);
  const sp = await searchParams;
  const month = sp.month && /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month) ? sp.month : bangkokToday().slice(0, 7);
  // ยอด OT พนักงานประจำ: เห็นเฉพาะเจ้าตัว/CEO/ผู้ดูแลเงินเดือน — ที่เหลือเป็น 0 + "ซ่อนยอด" (lib/pay-privacy.ts)
  const privacy = await payPrivacy(session);
  const rows = (await monthRequests(session.orgId, viewer, month)).map((r) => maskRequest(privacy, r));
  const hiddenCount = rows.filter((r) => r.payHidden).length;
  const kinds = kindTotals(rows);
  const total = round2(rows.reduce((s, r) => s + costOf(r), 0));
  const paid = round2(rows.reduce((s, r) => s + r.paidTotal, 0));
  const people = groupBy(rows, (r) => [r.beneficiaryUserId ?? r.vendorId ?? r.beneficiaryName, `${r.beneficiaryName} (${beneficiaryLabel(r)})`]);
  const places = groupBy(rows.filter((r) => r.propertyName), (r) => [r.propertyId ?? r.propertyName!, r.propertyName!]);
  const wht = round2(rows.reduce((s, r) => s + r.whtAmount, 0));
  const out = await moneyOutOfMonth(session.orgId, month, (r) => !canSeePay(privacy, r));

  return (
    <AppScaffold title={tx.raw("k1053")} backHref="/requests" width="max-w-none">
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <Link href={`?month=${shiftMonthOf(month, -1)}`} aria-label={tx.raw("k1054")} className="rounded-full border border-(--line) bg-(--bg) p-2 hover:bg-(--bg-soft)"><ChevronLeft className="h-4 w-4" /></Link>
          <div className="min-w-40 rounded-full border border-(--line) bg-(--bg) px-4 py-2 text-center text-sm font-semibold">{monthTitle(month, tx.raw("lang") === "en")}</div>
          <Link href={`?month=${shiftMonthOf(month, 1)}`} aria-label={tx.raw("k1055")} className="rounded-full border border-(--line) bg-(--bg) p-2 hover:bg-(--bg-soft)"><ChevronRight className="h-4 w-4" /></Link>
          <span className="flex-1" />
          <a href={`/requests/report/export?month=${month}`} className="inline-flex h-9 items-center gap-1.5 rounded-full border border-(--line) bg-(--bg) px-3.5 text-sm hover:bg-(--bg-soft)">
            <Download className="h-4 w-4" aria-hidden="true" /> Excel
          </a>
          <PrintButton />
        </div>
        <h1 className="hidden text-lg font-bold print:block">{tx.raw("k1056")}{monthTitle(month, tx.raw("lang") === "en")}</h1>
        {hiddenCount > 0 && (
          <p className="rounded-(--radius) border border-(--line) bg-(--bg-soft) px-3 py-2 text-xs text-(--ink-soft)">{tx.raw("k1057")}{hiddenCount}{tx.raw("k1058")}{ceo}{tx.raw("k1059")}</p>
        )}

        <section className="rounded-(--radius-lg) border-2 border-(--brand-navy,#1b2537) bg-(--bg) p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div className="text-sm font-bold">{tx.raw("k1060")}{monthTitle(month, tx.raw("lang") === "en")}</div>
            <div className="text-2xl font-bold tabular-nums">{baht(out.total)}</div>
          </div>
          <ul className="mt-2 flex flex-col gap-1 text-sm">
            <li className="flex justify-between gap-3"><span>{tx.raw("k1061")}</span><span className="tabular-nums">{baht(out.viaOther)}</span></li>
            <li className="flex justify-between gap-3"><span>{tx.raw("k1062")}</span><span className="tabular-nums">{baht(out.viaPetty)}</span></li>
            <li className="flex justify-between gap-3">
              <span>{tx.raw("k1063")}<Link href={`/requests/petty-cash?month=${month}`} className="text-xs text-(--app-strong) hover:underline print:hidden">{tx.raw("k1064")}</Link></span>
              <span className="tabular-nums">{baht(out.selfSpend)}</span>
            </li>
          </ul>
          {(out.selfSpendPending > 0 || out.shortage > 0) && (
            <ul className="mt-2 flex flex-col gap-1 border-t border-dashed border-(--line) pt-2 text-sm">
              <li className="text-[11px] font-semibold text-(--ink-soft)">{tx.raw("k1065")}</li>
              {out.selfSpendPending > 0 && (
                <li className="flex justify-between gap-3 text-amber-800"><span>{tx.raw("k1066")}</span><span className="tabular-nums">{baht(out.selfSpendPending)}</span></li>
              )}
              {out.shortage > 0 && (
                <li className="flex justify-between gap-3 text-red-700"><span>{tx.raw("k1067")}</span><span className="tabular-nums">{baht(out.shortage)}</span></li>
              )}
            </ul>
          )}
          <p className="mt-2 text-[11px] text-(--ink-soft)">{tx.raw("k1068")}{out.hiddenCount > 0 ? tx("k1069", { p0: String(out.hiddenCount) }) : ""}
          </p>
        </section>

        <section className="grid grid-cols-2 gap-2 lg:grid-cols-3">
          <div className="rounded-(--radius-lg) border border-(--line) bg-(--bg) p-3.5">
            <div className="text-xs text-(--ink-soft)">{tx.raw("k1070")}</div>
            <div className="text-2xl font-bold tabular-nums">{baht(total)}</div>
            <div className="text-[11px] text-(--ink-soft)">{rows.length}{tx.raw("k1071")}{baht(paid)}</div>
          </div>
          {kinds.filter((k) => k.count > 0).map((k) => (
            <div key={k.kind} className="rounded-(--radius-lg) border border-(--line) bg-(--bg) p-3.5">
              <div className="flex items-center gap-1.5 text-xs text-(--ink-soft)"><KindChip kind={k.kind} en={tx.raw("lang") === "en"} /> {k.count}{tx.raw("k1072")}</div>
              <div className="mt-1 text-xl font-bold tabular-nums">{baht(k.total)}</div>
              <div className="text-[11px] text-(--ink-soft)">{tx.raw("k1073")}{baht(k.paid)}{k.kind === "contractor" && wht > 0 ? tx("k1074", { p0: String(baht(wht)) }) : ""}</div>
            </div>
          ))}
        </section>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {[
            { title: tx.raw("k1075"), groups: people },
            { title: tx.raw("k1076"), groups: places },
          ].map((block) => (
            <section key={block.title} className="rounded-(--radius-lg) border border-(--line) bg-(--bg)">
              <h2 className="border-b border-(--line) px-4 py-3 text-sm font-bold">{block.title}</h2>
              {block.groups.length === 0 ? (
                <div className="px-4 py-6 text-center text-sm text-(--ink-soft)">{tx.raw("k1077")}</div>
              ) : (
                <ul className="divide-y divide-(--line)">
                  {block.groups.slice(0, 30).map((g) => (
                    <li key={g.key} className="flex items-center justify-between gap-3 px-4 py-2">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium">{g.label}</div>
                        <div className="truncate text-xs text-(--ink-soft)">
                          {KINDS.filter((k) => g.byKind[k]).map((k) => `${kindMeta(k, tx.raw("lang") === "en").short} ${baht(g.byKind[k]!)}`).join(" · ")}
                        </div>
                      </div>
                      <div className="shrink-0 text-sm font-bold tabular-nums">{baht(g.total)}</div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>

        <section className="rounded-(--radius-lg) border border-(--line) bg-(--bg)">
          <h2 className="border-b border-(--line) px-4 py-3 text-sm font-bold">{tx.raw("k1078")}</h2>
          {/* มือถือ: การ์ดทีละใบ (ตารางกว้างเกินจอ) */}
          <ul className="divide-y divide-(--line) sm:hidden print:hidden">
            {rows.map((r) => (
              <li key={r.id}>
                <Link href={`/requests/${r.id}`} className="flex items-start justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5"><KindChip kind={r.kind} en={tx.raw("lang") === "en"} /><span className="truncate text-sm font-semibold">{r.title}</span></div>
                    <div className="mt-0.5 truncate text-xs text-(--ink-soft)">{r.code} · {thaiDate(r.workDate, tx.raw("lang") === "en")} · {r.beneficiaryName}</div>
                    <div className="mt-1"><StatusChip info={statusOf(r, ceo, tx.raw("lang") === "en")} /></div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="text-sm font-bold tabular-nums">{r.payHidden ? tx.raw("k1079") : baht(costOf(r))}</div>
                    {!r.payHidden && <div className="text-[11px] text-(--ink-soft)">{tx.raw("k1080")}{baht(r.paidTotal)}</div>}
                  </div>
                </Link>
              </li>
            ))}
            <li className="flex justify-between px-4 py-2.5 text-sm font-bold"><span>{tx.raw("k1081")}{rows.length}{tx.raw("k1082")}</span><span className="tabular-nums">{baht(total)}</span></li>
          </ul>
          <div className="hidden overflow-x-auto sm:block print:block">
            <table className="w-full min-w-[820px] text-sm">
              <thead className="bg-(--bg-soft) text-left text-xs text-(--ink-soft)">
                <tr>
                  <th className="px-3 py-2 font-semibold">{tx.raw("k1083")}</th>
                  <th className="px-3 py-2 font-semibold">{tx.raw("k1084")}</th>
                  <th className="px-3 py-2 font-semibold">{tx.raw("k1085")}</th>
                  <th className="px-3 py-2 font-semibold">{tx.raw("k1086")}</th>
                  <th className="px-3 py-2 font-semibold">{tx.raw("k1087")}</th>
                  <th className="px-3 py-2 text-right font-semibold">{tx.raw("k1088")}</th>
                  <th className="px-3 py-2 text-right font-semibold">{tx.raw("k1089")}</th>
                  <th className="px-3 py-2 font-semibold">{tx.raw("k1090")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-(--line)">
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="whitespace-nowrap px-3 py-2 text-xs">{thaiDate(r.workDate, tx.raw("lang") === "en")}</td>
                    <td className="whitespace-nowrap px-3 py-2"><Link href={`/requests/${r.id}`} className="text-(--app-strong) hover:underline">{r.code}</Link></td>
                    <td className="px-3 py-2"><KindChip kind={r.kind} en={tx.raw("lang") === "en"} /></td>
                    <td className="px-3 py-2">{r.beneficiaryName}</td>
                    <td className="px-3 py-2">{r.title}{r.propertyName ? <span className="text-xs text-(--ink-soft)"> · {r.propertyName}</span> : null}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums">{r.payHidden ? <span className="text-xs font-normal text-(--ink-soft)">{tx.raw("k1091")}</span> : baht(costOf(r))}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{r.payHidden ? "—" : baht(r.paidTotal)}</td>
                    <td className="px-3 py-2"><StatusChip info={statusOf(r, ceo, tx.raw("lang") === "en")} /></td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t-2 border-(--line) font-bold">
                <tr>
                  <td className="px-3 py-2" colSpan={5}>{tx.raw("k1092")}{rows.length}{tx.raw("k1093")}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{baht(total)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{baht(paid)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        </section>
      </div>
    </AppScaffold>
  );
}
