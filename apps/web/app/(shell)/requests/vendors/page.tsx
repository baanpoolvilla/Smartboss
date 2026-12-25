import { ceoTitle } from "@/lib/data-api/remote";
import { redirect } from "next/navigation";
import { requireOrg } from "@smartboss/auth";
import { readData } from "@/lib/data-api/read";
import Link from "next/link";

import { AppScaffold } from "@/components/module/app-scaffold";
import { statusOf } from "@/modules/requests/lib/page";
import { VendorEditToggle, VendorForm } from "@/modules/requests/components/vendor-form";
import { StatusChip } from "@/modules/requests/components/ui";
import { bangkokToday, baht, round2, thaiDate } from "@/modules/requests/lib/types";
import { getTx } from "@/lib/i18n-server";

export const dynamic = "force-dynamic";

/**
 * ทะเบียนช่าง/ร้านภายนอก — เลขผู้เสียภาษี บัญชีธนาคาร % หัก ณ ที่จ่ายตั้งต้น และประวัติงาน
 * ยอดปีนี้แยก ก่อนหัก / หัก ณ ที่จ่าย / จ่ายจริง ให้เห็นชัดว่าหักอะไรไปเท่าไหร่
 */
export default async function VendorsPage() {
  const tx = await getTx("req");
  const session = await requireOrg();
  const [ceo, data] = await Promise.all([ceoTitle(), readData("requests.vendors")]);
  if ("redirect" in data) redirect(data.redirect);
  const orgId = session.orgId;
  const year = bangkokToday().slice(0, 4);
  const { vendors, jobs, settings } = data;

  return (
    <AppScaffold title={tx.raw("k1122")} backHref="/requests" width="max-w-none">
      <div className="flex flex-wrap items-start gap-4">
        <div className="flex min-w-0 flex-[999_1_520px] flex-col gap-3">
          {vendors.length === 0 && <div className="rounded-(--radius-lg) border border-dashed border-(--line) bg-(--bg) p-6 text-center text-sm text-(--ink-soft)">{tx.raw("k1123")}</div>}
          {vendors.map((v) => {
            const mine = jobs.filter((j) => j.vendorId === v.id);
            const thisYear = mine.filter((j) => j.workDate.startsWith(year));
            const gross = round2(thisYear.reduce((s, j) => s + j.amount + j.vatAmount, 0));
            const wht = round2(thisYear.reduce((s, j) => s + j.whtAmount, 0));
            const net = round2(thisYear.reduce((s, j) => s + j.netAmount, 0));
            return (
              <section key={v.id} className={`rounded-(--radius-lg) border border-(--line) bg-(--bg) p-4 ${v.active ? "" : "opacity-60"}`}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="text-sm font-bold text-(--ink)">{v.name}{!v.active && tx.raw("k1124")}</h2>
                    <div className="text-xs text-(--ink-soft)">
                      {v.kind === "company" ? tx.raw("k1125") : tx.raw("k1126")} · {v.taxId ? tx("k1127", { p0: String(v.taxId) }) : tx.raw("k1128")}{tx.raw("k1129")}{v.whtPercent}%{v.vatRegistered ? tx.raw("k1130") : ""}
                    </div>
                    {v.bankAccount && <div className="text-xs text-(--ink-soft)">{v.bankName} {v.bankAccount} · {v.accountName || v.name}</div>}
                    {v.phone && <div className="text-xs text-(--ink-soft)">{tx.raw("k1131")}{v.phone}</div>}
                  </div>
                  <VendorEditToggle initial={{ ...v, kind: v.kind === "company" ? "company" : "person" }} whtRates={settings.whtRates} />
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2 rounded-(--radius) bg-(--bg-soft) p-2.5 text-center">
                  <div><div className="text-[11px] text-(--ink-soft)">{tx.raw("k1132")}{tx.raw("lang") === "en" ? year : Number(year) + 543}{tx.raw("k1133")}</div><div className="text-sm font-bold tabular-nums">{baht(gross)}</div></div>
                  <div><div className="text-[11px] text-(--ink-soft)">{tx.raw("k1134")}</div><div className="text-sm font-bold tabular-nums text-(--danger)">{wht > 0 ? `−${baht(wht)}` : baht(0)}</div></div>
                  <div><div className="text-[11px] text-(--ink-soft)">{tx.raw("k1135")}</div><div className="text-sm font-bold tabular-nums">{baht(net)}</div></div>
                </div>
                {mine.length > 0 && (
                  <ul className="mt-2 divide-y divide-(--line) text-sm">
                    {mine.slice(0, 8).map((j) => (
                      <li key={j.id} className="flex items-center justify-between gap-2 py-1.5">
                        <Link href={`/requests/${j.id}`} className="min-w-0 truncate hover:underline">
                          <span className="text-xs text-(--ink-soft)">{thaiDate(j.workDate, tx.raw("lang") === "en")} · </span>{j.title}{j.propertyName ? ` · ${j.propertyName}` : ""}
                        </Link>
                        <span className="flex shrink-0 items-center gap-2">
                          <StatusChip info={statusOf(j, ceo)} />
                          <span className="font-semibold tabular-nums">{baht(j.netAmount)}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
        <aside className="min-w-0 flex-[1_1_320px] rounded-(--radius-lg) border border-(--line) bg-(--bg) p-4">
          <h2 className="mb-3 text-sm font-bold text-(--ink)">{tx.raw("k1136")}</h2>
          <VendorForm whtRates={settings.whtRates} />
        </aside>
      </div>
    </AppScaffold>
  );
}
