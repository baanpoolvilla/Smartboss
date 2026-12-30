import Link from "next/link";
import { redirect } from "next/navigation";

import { AppScaffold } from "@/components/module/app-scaffold";
import { readData } from "@/lib/data-api/read";
import { getAreaTx } from "@/lib/area-tx/server";
import { LogList, type LogItem } from "@/modules/provider/log-list";
import { LogPicker } from "@/modules/provider/log-picker";

export const dynamic = "force-dynamic";

type Query = { org?: string; user?: string; module?: string; kind?: string; days?: string; at?: string; before?: string };

export default async function ProviderLogsPage({ searchParams }: { searchParams: Promise<Query> }) {
  const tx = await getAreaTx("office-page");
  const L = (th: string, en: string) => (tx.en ? en : th);
  const query = await searchParams;
  const data = await readData("provider.logs", query);
  if ("redirect" in data) redirect(data.redirect as string);
  const { items, next, failed, full, canAnalyze, orgs, oursId, personName, modules, filter } = data as unknown as {
    items: LogItem[]; next: string | null; failed: string[]; full: boolean; canAnalyze: boolean;
    orgs: { id: string; name: string }[]; oursId: string | null; personName: string | null; modules: Record<string, string>;
    filter: { org: string; user: string; module: string; kind: string; days: number; at: string };
  };

  const link = (over: Record<string, string>) => {
    const q = new URLSearchParams(Object.entries({ org: filter.org, user: filter.user, module: filter.module, kind: filter.kind, days: String(filter.days), ...over }).filter(([, v]) => v));
    return `/provider/logs?${q}`;
  };
  // เปลี่ยนบริษัทแล้วคน/เวลาที่กรองไว้ใช้ต่อไม่ได้
  const company = (org: string) => link({ org, user: "", at: "" });
  const customers = orgs.filter((o) => o.id !== oursId);
  const customer = customers.some((o) => o.id === filter.org) ? filter.org : "";
  const on = "bg-(--brand-navy) text-white";
  const off = "border border-(--line) bg-(--bg) text-(--ink) hover:bg-(--bg-soft)";
  const pill = (active: boolean) => `inline-flex h-10 shrink-0 items-center rounded-full px-4 text-sm font-semibold whitespace-nowrap ${active ? on : off}`;
  const select = "h-10 min-w-0 rounded-full border border-(--line) px-3 text-sm font-semibold";
  const kinds: [string, string, string][] = [
    ["all", "ทั้งหมด", "All"],
    ["error", "ผิดพลาด", "Errors"],
    ...(full ? ([["add", "เพิ่ม", "Added"], ["edit", "แก้ไข", "Edited"], ["delete", "ลบ/ยกเลิก", "Removed"], ["approve", "อนุมัติ", "Approvals"]] as [string, string, string][]) : []),
  ];

  return (
    <AppScaffold title={L("บันทึกระบบ", "System log")} backHref={full ? "/provider" : "/admin/issue-reports"} width="max-w-4xl">
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-3">
        <nav aria-label={L("บริษัท", "Company")} className="flex flex-wrap items-center gap-2">
          <Link href={company("")} className={pill(!filter.org)}>{L("ทุกบริษัท", "All companies")}</Link>
          {oursId && <Link href={company(oursId)} className={pill(filter.org === oursId)}>{L("บริษัทของเรา", "Our company")}</Link>}
          <LogPicker
            label={L("บริษัทลูกค้า", "Customer company")}
            value={customer}
            className={`${select} max-w-full flex-1 sm:flex-none ${customer ? on : "bg-(--bg) text-(--ink)"}`}
            options={[{ value: "", href: company(""), text: L("เลือกบริษัทลูกค้า", "Pick a customer") }, ...customers.map((o) => ({ value: o.id, href: company(o.id), text: o.name }))]}
          />
        </nav>
        <nav aria-label={L("ส่วนของระบบ", "Area")} className="flex gap-1 overflow-x-auto border-b border-(--line) sm:flex-wrap">
          {[["", L("ทุกส่วน", "All areas")], ...Object.entries(modules)].map(([id, name]) => (
            <Link key={id} href={link({ module: id! })} aria-current={filter.module === id ? "page" : undefined}
              className={`shrink-0 border-b-2 px-3 py-2 text-sm font-semibold whitespace-nowrap ${filter.module === id ? "border-(--brand-navy) text-(--ink)" : "border-transparent text-(--ink-soft) hover:text-(--ink)"}`}>
              {name}
            </Link>
          ))}
        </nav>
        <div className="flex flex-wrap items-center gap-2">
          {kinds.map(([id, th, en]) => (
            <Link key={id} href={link({ kind: id })} className={pill(filter.kind === id)}>{L(th, en)}</Link>
          ))}
          <LogPicker
            label={L("ช่วงเวลา", "Period")}
            value={String(filter.days)}
            className={`${select} bg-(--bg) text-(--ink) sm:ml-auto`}
            options={[["1", L("24 ชั่วโมง", "24 hours")], ["7", L("7 วัน", "7 days")], ["30", L("30 วัน", "30 days")]].map(([v, text]) => ({ value: v!, href: link({ days: v! }), text: text! }))}
          />
        </div>
        {(filter.user || filter.at) && (
          <p className="text-sm text-(--ink)">
            {filter.user && L(`เฉพาะของ ${personName ?? "ผู้ใช้คนนี้"}`, `Only ${personName ?? "this user"}`)}
            {filter.at && L(" · ช่วง 30 นาทีก่อนถึง 10 นาทีหลังเกิดปัญหา", " · 30 minutes before to 10 minutes after the error")}{" "}
            <Link href={link({ user: "", at: "" })} className="text-(--tone-info) hover:underline">{L("ดูทุกคน ทุกเวลา", "Show everyone")}</Link>
          </p>
        )}
        {full && !filter.org && filter.kind !== "error" && <p className="text-sm text-(--ink-soft)">{L("ตอนนี้แสดงเฉพาะข้อผิดพลาดของทุกบริษัท เลือกบริษัทเพื่อดูว่าใครเพิ่ม แก้ไข หรือลบอะไร", "Showing errors of all companies. Pick a company to see who did what.")}</p>}
        {failed.length > 0 && <p className="text-sm text-(--danger)">{L(`อ่านบันทึกบางส่วนไม่ได้: ${failed.join(", ")}`, `Some logs could not be read: ${failed.join(", ")}`)}</p>}
        <LogList items={items} modules={modules} canAnalyze={canAnalyze} full={full} en={tx.en} more={!!next} />
        {next && <Link href={link({ before: next })} className="self-center text-sm font-semibold text-(--tone-info) hover:underline">{L("ดูรายการเก่ากว่า", "Older")}</Link>}
        <p className="text-xs text-(--ink-soft)">
          {L("การกระทำแสดงเฉพาะที่ระบบบันทึกไว้ (ไม่รวมการเปิดดูหน้าทั่วไปและข้อความแชท) · ไม่แสดงจำนวนเงิน ชื่องาน หรือเนื้อหาของลูกค้า · ข้อผิดพลาดเก็บ 90 วัน", "Actions show only what the system records (not page views or chat messages). Amounts, titles and customer content are not shown. Errors are kept 90 days.")}
        </p>
      </div>
    </AppScaffold>
  );
}
