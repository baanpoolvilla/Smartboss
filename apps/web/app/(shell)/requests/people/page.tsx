import { ceoTitle } from "@/lib/data-api/remote";
import { redirect } from "next/navigation";
import { requireOrg } from "@smartboss/auth";
import { readData } from "@/lib/data-api/read";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { AppScaffold } from "@/components/module/app-scaffold";
import { PrintButton } from "@/modules/daily_worker/components/print-button";
import { statusOf } from "@/modules/requests/lib/page";
import { type PersonRow } from "@/modules/requests/lib/people-summary";
import { KindChip, StatusChip } from "@/modules/requests/components/ui";
import { RepayForm } from "@/modules/requests/components/repay-form";
import { bangkokToday, baht, costOf, monthTitle, round2, shiftMonthOf, thaiDate } from "@/modules/requests/lib/types";
import { getTx } from "@/lib/i18n-server";
import { getAreaTx } from "@/lib/area-tx/server";
import type { AreaTx } from "@/lib/area-tx/core";

export const dynamic = "force-dynamic";

const hrs = (txa: AreaTx, min: number) => {
  const h = Math.floor(min / 60), m = min % 60;
  return m ? txa("k262", { p0: String(h), p1: String(m) }) : txa("k263", { p0: String(h) });
};

/**
 * สรุปรายคน · รายเดือน (ผู้ใช้ 2/12/2569) — ใครได้อะไร ใครยืมเท่าไร คืนแล้วเท่าไร ค้างเท่าไร
 * แยกแท็บ คนงาน / พนักงาน ไม่ปนกันทั้งรายชื่อ ยอดรวม และใบพิมพ์ (จ่ายคนละแบบ)
 * รวมคนที่ยังไม่มีในระบบ (พิมพ์ชื่อในใบ) · ยืมค้างนับทุกเดือนจนถึงวันนี้ · ?p= เปิดคนนั้นไว้
 */
export default async function RequestsPeoplePage({ searchParams }: { searchParams: Promise<{ month?: string; f?: string; p?: string; who?: string }> }) {
  const txa = await getAreaTx("hr-page");
  const tx = await getTx("req");
  const session = await requireOrg();
  const sp = await searchParams;
  const [ceo, data] = await Promise.all([ceoTitle(), readData("requests.people", { month: sp.month })]);
  if ("redirect" in data) redirect(data.redirect);
  const { viewer, month, everyone } = data;
  const filter = sp.f === "unlinked" || sp.f === "borrow" ? sp.f : "all";
  const today = bangkokToday();
  const pass = (p: PersonRow) => (filter === "unlinked" ? !p.linked : filter === "borrow" ? p.borrowLeft > 0 : true);
  // ลิงก์เปิดคนใดคนหนึ่ง (?p=) ⇒ แท็บของคนนั้น · ไม่ระบุ = คนงาน เว้นแต่มีแต่พนักงาน
  const opened = everyone.find((p) => p.key === sp.p);
  const who = sp.who === "staff" || sp.who === "worker" ? sp.who : (opened?.kind ?? (everyone.some((p) => p.kind === "worker" && pass(p)) || !everyone.some(pass) ? "worker" : "staff"));
  const people = everyone.filter((p) => (who === "worker") === (p.kind === "worker"));

  const shown = people.filter(pass);
  const unlinkedCount = people.filter((p) => !p.linked).length;
  const borrowTotal = round2(people.reduce((s, p) => s + p.borrowLeft, 0));
  const borrowManual = round2(people.filter((p) => !p.linked).reduce((s, p) => s + p.borrowLeft, 0));
  const owedTotal = round2(people.reduce((s, p) => s + p.owed, 0));
  const otTotal = round2(people.reduce((s, p) => s + p.ot.amount, 0));
  const hidden = people.reduce((s, p) => s + p.ot.hidden, 0);
  const q = (patch: Record<string, string | undefined>) => {
    const u = new URLSearchParams({ month, who, ...(filter !== "all" ? { f: filter } : {}) });
    for (const [k, v] of Object.entries(patch)) (v ? u.set(k, v) : u.delete(k));
    return `?${u.toString()}`;
  };

  return (
    <AppScaffold title={tx.raw("k994")} backHref="/requests" width="max-w-none">
      <div className="flex flex-col gap-4">
        <nav className="flex gap-1 border-b border-(--line) print:hidden" aria-label={tx.raw("k995")}>
          {(["worker", "staff"] as const).map((k) => (
            <Link key={k} href={q({ who: k, f: undefined })} aria-current={who === k ? "page" : undefined} className={`-mb-px border-b-2 px-5 py-2.5 text-sm ${who === k ? "border-(--brand-navy) font-bold text-(--ink)" : "border-transparent text-(--ink-soft) hover:text-(--ink)"}`}>
              {k === "worker" ? tx.raw("k996") : tx.raw("k997")} ({everyone.filter((p) => (k === "worker") === (p.kind === "worker")).length})
            </Link>
          ))}
        </nav>
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <Link href={q({ month: shiftMonthOf(month, -1) })} aria-label={tx.raw("k998")} className="rounded-full border border-(--line) bg-(--bg) p-2 hover:bg-(--bg-soft)"><ChevronLeft className="h-4 w-4" /></Link>
          <div className="min-w-40 rounded-full border border-(--line) bg-(--bg) px-4 py-2 text-center text-sm font-semibold">{monthTitle(month, tx.raw("lang") === "en")}</div>
          <Link href={q({ month: shiftMonthOf(month, 1) })} aria-label={tx.raw("k999")} className="rounded-full border border-(--line) bg-(--bg) p-2 hover:bg-(--bg-soft)"><ChevronRight className="h-4 w-4" /></Link>
          <span className="flex-1" />
          <PrintButton />
        </div>
        <h1 className="hidden text-lg font-bold print:block">{tx.raw("k1000")}{who === "worker" ? tx.raw("k1001") : tx.raw("k1002")}{tx.raw("k1003")}{monthTitle(month, tx.raw("lang") === "en")}</h1>

        <section className="grid grid-cols-2 gap-2 lg:grid-cols-4">
          <Card label={tx.raw("k1004")} value={tx("k1005", { p0: String(people.filter((p) => p.items.length > 0).length) })} sub={unlinkedCount > 0 ? tx("k1006", { p0: String(unlinkedCount) }) : undefined} />
          <Card label={tx.raw("k1007")} value={baht(otTotal)} sub={hidden > 0 ? tx("k1008", { p0: String(hidden) }) : undefined} />
          <Card label={tx.raw("k1009")} value={baht(owedTotal)} tone={owedTotal > 0 ? "warn" : undefined} />
          <Card label={tx.raw("k1010")} value={baht(borrowTotal)} sub={borrowManual > 0 ? tx("k1011", { p0: String(baht(borrowManual)) }) : undefined} tone={borrowManual > 0 ? "warn" : undefined} />
        </section>

        <nav className="flex flex-wrap gap-2 print:hidden" aria-label={tx.raw("k1012")}>
          {([["all", tx("k1013", { p0: String(people.length) })], ["unlinked", tx("k1014", { p0: String(unlinkedCount) })], ["borrow", tx("k1015", { p0: String(people.filter((p) => p.borrowLeft > 0).length) })]] as const).map(([id, label]) => (
            <Link key={id} href={q({ f: id === "all" ? undefined : id })} aria-current={filter === id ? "page" : undefined} className={`h-9 rounded-full px-3.5 text-sm leading-9 ${filter === id ? "bg-(--brand-navy) font-semibold text-white" : "border border-(--line) bg-(--bg) text-(--ink)"}`}>
              {label}
            </Link>
          ))}
        </nav>

        {shown.length === 0 ? (
          <div className="rounded-(--radius-lg) border border-(--line) bg-(--bg) px-4 py-10 text-center text-sm text-(--ink-soft)">{tx.raw("k1016")}</div>
        ) : (
          <section className="overflow-hidden rounded-(--radius-lg) border border-(--line) bg-(--bg)">
            <div className="hidden grid-cols-[minmax(12rem,2fr)_repeat(6,minmax(6rem,1fr))] gap-2 border-b border-(--line) bg-(--bg-soft) px-4 py-2 text-xs font-semibold text-(--ink-soft) lg:grid">
              <span>{tx.raw("k1017")}</span>
              <span className="text-right">OT</span>
              <span className="text-right">{tx.raw("k1018")}</span>
              <span className="text-right">{tx.raw("k1019")}</span>
              <span className="text-right">{tx.raw("k1020")}</span>
              <span className="text-right">{tx.raw("k1021")}</span>
              <span className="text-right">{tx.raw("k1022")}</span>
            </div>
            <ul className="divide-y divide-(--line)">
              {shown.map((p) => (
                <li key={p.key} id={p.key}>
                  <details open={sp.p === p.key} className="group">
                    <summary className="cursor-pointer list-none px-4 py-3 hover:bg-(--bg-soft) [&::-webkit-details-marker]:hidden">
                      <div className="grid grid-cols-2 gap-x-3 gap-y-1 lg:grid-cols-[minmax(12rem,2fr)_repeat(6,minmax(6rem,1fr))] lg:items-center lg:gap-2">
                        <div className="col-span-2 min-w-0 lg:col-span-1">
                          <div className="truncate text-sm font-semibold text-(--ink)">
                            <span className="mr-1 inline-block text-(--ink-soft) transition-transform group-open:rotate-90">›</span>
                            {p.name}
                          </div>
                          <div className="mt-0.5 flex flex-wrap gap-1 text-[11px]">
                            {!p.linked && <span className="rounded-full bg-amber-100 px-1.5 font-semibold text-amber-900">{tx.raw("k1023")}</span>}
                            {p.pending > 0 && <span className="rounded-full bg-(--bg-soft) px-1.5 text-(--ink-soft)">{tx.raw("k1024")}{p.pending}{tx.raw("k1025")}</span>}
                          </div>
                        </div>
                        <Num label="OT" value={p.ot.count === 0 ? "—" : p.ot.hidden === p.ot.count ? tx.raw("k1026") : baht(p.ot.amount)} sub={p.ot.count > 0 ? tx("k1027", { p0: String(p.ot.days), p1: String(hrs(txa, p.ot.minutes)) }) : undefined} />
                        <Num label={tx.raw("k1028")} value={p.advance ? baht(p.advance) : "—"} />
                        <Num label={tx.raw("k1029")} value={p.other ? baht(p.other) : "—"} />
                        <Num label={tx.raw("k1030")} value={p.paid ? baht(p.paid) : "—"} />
                        <Num label={tx.raw("k1031")} value={p.owed ? baht(p.owed) : "—"} tone={p.owed > 0 ? "warn" : undefined} />
                        <Num
                          label={tx.raw("k1032")}
                          value={p.borrowLeft ? baht(p.borrowLeft) : "—"}
                          sub={p.repaidMonth > 0 ? tx("k1033", { p0: String(baht(p.repaidMonth)) }) : p.borrowLeft > 0 ? (p.linked ? tx.raw("k1034") : tx.raw("k1035")) : p.linked && p.kind === "worker" && p.advance > 0 ? tx.raw("k1036") : undefined}
                          tone={p.borrowLeft > 0 && !p.linked ? "danger" : undefined}
                        />
                      </div>
                    </summary>
                    <div className="flex flex-col gap-3 border-t border-dashed border-(--line) bg-(--bg-soft)/40 px-4 py-3">
                      {p.borrows.length > 0 && (
                        <div className="flex flex-col gap-2">
                          <h3 className="text-xs font-bold text-(--ink)">{tx.raw("k1037")}</h3>
                          {p.borrows.map((b) => (
                            <div key={b.r.id} className="flex flex-col gap-2 rounded-(--radius) border border-(--line) bg-(--bg) p-3">
                              <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                                <span>
                                  <Link href={`/requests/${b.r.id}`} className="font-semibold text-(--app-strong) hover:underline">{b.r.code}</Link>
                                  <span className="text-(--ink-soft)"> · {thaiDate(b.r.workDate, tx.raw("lang") === "en")} · {b.r.title}</span>
                                </span>
                                <span className="tabular-nums">{tx.raw("k1038")}{baht(b.owed)}{b.via === "manual" && b.owed - b.left > 0.005 ? tx("k1039", { p0: String(baht(round2(b.owed - b.left))) }) : ""} · <b className={b.via === "manual" ? "text-red-700" : ""}>{tx.raw("k1040")}{baht(b.left)}</b>
                                </span>
                              </div>
                              {b.via === "payroll" && <p className="text-xs text-(--ink-soft)">{tx.raw("k1041")}</p>}
                              {b.via === "manual" && viewer.canPay && b.left > 0 && <RepayForm requestId={b.r.id} left={b.left} today={today} compact />}
                            </div>
                          ))}
                        </div>
                      )}
                      <div className="flex flex-col gap-1">
                        <h3 className="text-xs font-bold text-(--ink)">{tx.raw("k1042")}</h3>
                        {p.items.length === 0 ? (
                          <p className="text-xs text-(--ink-soft)">{tx.raw("k1043")}</p>
                        ) : (
                          <ul className="divide-y divide-(--line) rounded-(--radius) border border-(--line) bg-(--bg)">
                            {p.items.map((r) => (
                              <li key={r.id}>
                                <Link href={`/requests/${r.id}`} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 hover:bg-(--bg-soft)">
                                  <span className="flex min-w-0 items-center gap-1.5 text-sm">
                                    <KindChip kind={r.kind} en={tx.raw("lang") === "en"} />
                                    <span className="truncate">{thaiDate(r.workDate, tx.raw("lang") === "en")} · {r.kind === "ot" && r.otStart ? `${r.otStart}–${r.otEnd} · ` : ""}{r.title}</span>
                                  </span>
                                  <span className="flex items-center gap-2">
                                    <StatusChip info={statusOf(r, ceo, tx.raw("lang") === "en")} />
                                    <span className="text-sm font-semibold tabular-nums">{r.payHidden ? tx.raw("k1044") : r.netAmount > 0 || r.kind !== "ot" ? baht(costOf(r)) : tx.raw("k1045")}</span>
                                  </span>
                                </Link>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                      {!p.linked && (
                        <p className="text-xs text-(--ink-soft)">{tx.raw("k1046")}<Link href="/hr/employees" className="text-(--app-strong) hover:underline">{tx.raw("k1047")}</Link>{tx.raw("k1048")}</p>
                      )}
                    </div>
                  </details>
                </li>
              ))}
            </ul>
          </section>
        )}
        <p className="text-[11px] text-(--ink-soft)">{tx.raw("k1049")}{who === "worker" ? tx.raw("k1050") : tx.raw("k1051")}{tx.raw("k1052")}</p>
      </div>
    </AppScaffold>
  );
}

function Card({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "warn" }) {
  return (
    <div className="rounded-(--radius-lg) border border-(--line) bg-(--bg) p-3.5">
      <div className="text-xs text-(--ink-soft)">{label}</div>
      <div className={`text-xl font-bold tabular-nums ${tone === "warn" ? "text-amber-800" : "text-(--ink)"}`}>{value}</div>
      {sub && <div className={`text-[11px] ${tone === "warn" ? "text-amber-800" : "text-(--ink-soft)"}`}>{sub}</div>}
    </div>
  );
}

function Num({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "warn" | "danger" }) {
  const color = tone === "danger" ? "text-red-700" : tone === "warn" ? "text-amber-800" : "text-(--ink)";
  return (
    <div className="flex items-baseline justify-between gap-2 lg:block lg:text-right">
      <span className="text-xs text-(--ink-soft) lg:hidden">{label}</span>
      <span>
        <span className={`block text-sm font-semibold tabular-nums ${color}`}>{value}</span>
        {sub && <span className="block text-[11px] text-(--ink-soft)">{sub}</span>}
      </span>
    </div>
  );
}
