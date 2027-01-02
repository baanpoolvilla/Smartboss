import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft, ChevronRight, Download } from "lucide-react";

import { AppScaffold } from "@/components/module/app-scaffold";
import { readData } from "@/lib/data-api/read";
import { getTx } from "@/lib/i18n-server";
import { labelIn } from "@/lib/area-tx/labels";
import { LogRows } from "@/modules/admin/components/log-rows";
import { LogSubmenu } from "@/modules/admin/components/log-submenu";
import type { LogResult } from "@/modules/admin/data/log-feed";
import type { LogSectionKey } from "@/modules/admin/lib/log-feed";
import { parseHrLogParams } from "@/modules/hr/lib/change-log-params";
import { FormDateField } from "@/modules/maintenance/components/form-date-field";

const control = "h-9 w-full min-w-0 rounded-(--radius) border border-(--line) bg-(--bg) px-2 text-sm text-(--ink)";

/** หน้าประวัติของหนึ่งโมดูล — ตัวกรองและรายการแบบเดียวกันทุกหน้า */
export async function LogPage({ section, searchParams }: { section: LogSectionKey; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sections = (await readData("admin.logSections" as never)) as LogSectionKey[];
  if (!sections.includes(section)) redirect("/admin");
  const raw = await searchParams;
  const sp: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    const one = Array.isArray(v) ? v[0] : v;
    if (one) sp[k] = one;
  }
  const [data, tx] = await Promise.all([readData("admin.logPage" as never, { ...sp, section }) as Promise<LogResult>, getTx("people.page")]);
  const en = tx.en;
  const dates = parseHrLogParams(sp);
  const page = Math.min(Math.max(1, Number(sp.page) || 1), data.pages);
  const query = (over: Record<string, string>) => {
    const s = new URLSearchParams(Object.entries({ ...sp, ...over }).filter(([, v]) => v)).toString();
    return s ? `?${s}` : "?";
  };
  const select = (name: string, label: string, allText: string, options: { value: string; label: string }[]) => (
    <select name={name} aria-label={label} defaultValue={sp[name] ?? ""} className={`${control} sm:w-36`}>
      <option value="">{allText}</option>
      {options.map((o) => (
        <option key={o.value} value={o.value}>{labelIn(o.label, en)}</option>
      ))}
    </select>
  );
  const date = (name: "from" | "to", label: string) => (
    <div className="min-w-0 sm:w-36">
      <FormDateField name={name} defaultValue={name === "from" ? dates.fromYmd : dates.toYmd} label={label} className="h-9" />
    </div>
  );
  const filtered = ["from", "to", "actor", "type", "emp", "q", "checkins"].some((k) => sp[k]);

  return (
    <AppScaffold title={tx.raw("k827")} width="max-w-5xl">
      <input type="checkbox" id="log-filter" aria-label={en ? "Show filters" : "แสดงตัวกรอง"} className="peer sr-only sm:hidden" />
      <LogSubmenu sections={sections} current={section} en={en} filterId="log-filter" filtered={filtered} />
      {/* ตัวกรองแถวเดียว (จอแคบเรียง 2 ช่อง) — ผู้ใช้ 2/1/2570 "มันใหญ่เกินไป" */}
      <form key={query({ page: "" })} method="get" className="mb-3 hidden grid-cols-2 items-center gap-2 peer-checked:grid sm:flex sm:flex-wrap">
        {date("from", en ? "From" : "ตั้งแต่วันที่")}
        {date("to", en ? "To" : "ถึงวันที่")}
        {select("actor", en ? "Done by" : "คนที่ทำ", en ? "Everyone" : "ทุกคน", data.actors.map((a) => ({ value: a, label: a })))}
        {select("type", en ? "Type" : "ประเภท", en ? "All types" : "ทุกประเภท", data.types)}
        {section === "hr" && select("emp", en ? "Employee" : "ข้อมูลของพนักงาน", en ? "All employees" : "ข้อมูลของทุกคน", data.targets.map((t) => ({ value: t, label: t })))}
        <input type="search" name="q" aria-label={en ? "Search" : "ค้นหา"} defaultValue={sp.q ?? ""} placeholder={en ? "Search…" : "ค้นหา ชื่อ / เลขที่"} className={`${control} sm:w-auto sm:min-w-40 sm:flex-1`} />
        <button type="submit" className="h-9 rounded-(--radius) bg-(--brand-navy) px-4 text-sm font-semibold text-white">{en ? "Search" : "ค้นหา"}</button>
        {section === "hr" && (
          <label className="col-span-2 flex items-center gap-2 text-[13px] text-(--ink-soft)">
            <input type="checkbox" name="checkins" value="1" defaultChecked={sp.checkins === "1"} className="h-4 w-4 accent-(--brand-navy)" />
            {en ? "Include normal clock-ins" : "แสดงการลงเวลาปกติด้วย"}
          </label>
        )}
        {filtered && (
          <Link href={`/admin/audit/${section}`} className="text-[13px] text-(--ink-soft) underline">{en ? "Clear filters" : "ล้างตัวกรอง"}</Link>
        )}
      </form>

      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="text-sm text-(--ink-soft)">
          {en ? "Found " : "พบ "}
          <b className="text-(--ink)">{data.total.toLocaleString("th-TH")}</b>
          {en ? " items" : " รายการ"}
        </p>
        <a href={`/admin/audit/export${query({ section, page: "" })}`} className="inline-flex items-center gap-1.5 rounded-(--radius) px-1 text-sm font-semibold text-(--ink) underline-offset-2 hover:underline sm:border sm:border-(--line) sm:bg-(--bg) sm:px-3 sm:py-1.5">
          <Download className="h-4 w-4" aria-hidden="true" />
          Excel
        </a>
      </div>

      {(data.failed.length > 0 || data.truncated) && (
        <p className="mb-2 rounded-(--radius) border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {data.failed.length > 0 && `${en ? "Some data could not be loaded: " : "ข้อมูลบางส่วนโหลดไม่ได้: "}${data.failed.join(", ")} `}
          {data.truncated && (en ? "Too many records. Choose a shorter date range." : "รายการเยอะเกินไป เลือกช่วงวันที่ให้สั้นลง")}
        </p>
      )}

      {data.rows.length === 0 ? (
        <p className="rounded-(--radius-lg) border border-dashed border-(--line) px-4 py-10 text-center text-sm text-(--ink-soft)">{en ? "Nothing matches" : "ไม่มีรายการตามที่เลือก"}</p>
      ) : (
        <div className="overflow-hidden rounded-(--radius-lg) border border-(--line) bg-(--bg)">
          <LogRows rows={data.rows} en={en} />
        </div>
      )}

      {data.pages > 1 && (
        <div className="mt-3 flex items-center justify-center gap-3 text-sm">
          {page > 1 && (
            <Link href={query({ page: String(page - 1) })} className="inline-flex items-center gap-1 rounded-full border border-(--line) bg-(--bg) px-4 py-1.5 font-semibold text-(--ink)">
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              {en ? "Newer" : "ใหม่กว่า"}
            </Link>
          )}
          <span className="text-(--ink-soft)">{en ? "Page" : "หน้า"} {page} / {data.pages}</span>
          {page < data.pages && (
            <Link href={query({ page: String(page + 1) })} className="inline-flex items-center gap-1 rounded-full border border-(--line) bg-(--bg) px-4 py-1.5 font-semibold text-(--ink)">
              {en ? "Older" : "เก่ากว่า"}
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          )}
        </div>
      )}
    </AppScaffold>
  );
}
