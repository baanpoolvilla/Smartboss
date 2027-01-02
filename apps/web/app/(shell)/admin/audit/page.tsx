import { Suspense } from "react";
import { redirect } from "next/navigation";
import Link from "next/link";
import { AppScaffold } from "@/components/module/app-scaffold";
import { getTx } from "@/lib/i18n-server";
import { readData } from "@/lib/data-api/read";
import { LOG_SECTIONS, type LogSectionKey } from "@/modules/admin/lib/log-feed";
import { LogSubmenu } from "@/modules/admin/components/log-submenu";
import { LogSectionBody } from "@/modules/admin/components/log-section";
import { parseHrLogParams } from "@/modules/hr/lib/change-log-params";
import { FormDateField } from "@/modules/maintenance/components/form-date-field";

export const dynamic = "force-dynamic";

/** ประวัติการใช้งานรวมทุกโมดูลในหน้าเดียว เลื่อนดูทีละส่วน (ผู้ใช้ 2/1/2570) */
export default async function AdminAuditPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; q?: string }> }) {
  const [sections, sp, tx] = await Promise.all([readData("admin.logSections" as never) as Promise<LogSectionKey[]>, searchParams, getTx("people.page")]);
  if (sections.length === 0) redirect("/admin");
  const p = parseHrLogParams(sp);
  const params = { from: p.fromYmd, to: p.toYmd, q: p.q };
  const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString();
  const en = tx.en;

  return (
    <AppScaffold title={tx.raw("k827")} width="max-w-5xl">
      <input type="checkbox" id="log-filter" aria-label={en ? "Show filters" : "แสดงตัวกรอง"} className="peer sr-only sm:hidden" />
      <LogSubmenu sections={sections} current="all" en={en} filterId="log-filter" filtered={!!(p.q || sp.from || sp.to)} />
      <form method="get" className="mb-3 hidden grid-cols-2 gap-2 peer-checked:grid sm:grid sm:grid-cols-[11rem_11rem_minmax(0,1fr)_auto]">
        <FormDateField name="from" defaultValue={p.fromYmd} label={en ? "From" : "ตั้งแต่วันที่"} className="h-9" />
        <FormDateField name="to" defaultValue={p.toYmd} label={en ? "To" : "ถึงวันที่"} className="h-9" />
        <input type="search" name="q" defaultValue={p.q} placeholder={en ? "Search name or action" : "ค้นหาชื่อคน หรือสิ่งที่ทำ"} className="h-9 min-w-0 rounded-(--radius) border border-(--line) bg-(--bg) px-3 text-sm text-(--ink)" />
        <button type="submit" className="h-9 rounded-(--radius) bg-(--brand-navy) px-4 text-sm font-semibold text-white">{en ? "Search" : "ค้นหา"}</button>
      </form>

      {p.q || sp.from || sp.to ? (
        <Link href="/admin/audit" className="mb-3 inline-block text-sm text-(--ink-soft) underline">{en ? "Clear filters" : "ล้างตัวกรอง"}</Link>
      ) : null}

      <div className="flex flex-col gap-7">
        {sections.map((s) => (
          <section key={s} id={`log-${s}`}>
            <h2 className="mb-2 text-base font-bold text-(--ink)">{en ? LOG_SECTIONS[s].en : LOG_SECTIONS[s].th}</h2>
            <Suspense key={query} fallback={<div className="h-40 animate-pulse rounded-(--radius-lg) bg-(--line)/40" />}>
              <LogSectionBody section={s} params={params} moreHref={`/admin/audit/${s}${query ? `?${query}` : ""}`} en={en} />
            </Suspense>
          </section>
        ))}
      </div>
    </AppScaffold>
  );
}
