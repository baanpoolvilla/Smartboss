import { redirect } from "next/navigation";
import Link from "next/link";
import { Bot, Building2, Bug, Check, ChevronRight, CreditCard, HardDrive, Moon, ReceiptText, TimerReset, TriangleAlert, type LucideIcon } from "lucide-react";

import { AppScaffold } from "@/components/module/app-scaffold";
import { readData } from "@/lib/data-api/read";
import { getAreaTx } from "@/lib/area-tx/server";
import { CLOSED_STATUSES, type IssueStatus } from "@/modules/report_task/types/issue";
import { SectionTitle, tint, type Tone } from "@/modules/provider/ui";

export const dynamic = "force-dynamic";

/** หน้ารวมของผู้ให้บริการ — เรื่องของลูกค้าทุกบริษัทอยู่ที่เดียว (28/12/2569) */
export default async function ProviderPage() {
  const tx = await getAreaTx("office-page");
  const L = (th: string, en: string) => (tx.en ? en : th);
  const [data, store] = await Promise.all([readData("provider.overview"), readData("provider.storage")]);
  if ("redirect" in data) redirect(data.redirect as string);
  if ("redirect" in store) redirect(store.redirect as string);
  const { rows, tickets, errorsToday } = data as Exclude<typeof data, { redirect: unknown }>;
  const { totalBytes } = store as Exclude<typeof store, { redirect: unknown }>;
  const ai = await readData("provider.ai");
  if ("redirect" in ai) redirect(ai.redirect as string);
  const aiThb = (ai as Exclude<typeof ai, { redirect: unknown }>).rows.reduce((sum, r) => sum + r.thb, 0);

  const customers = rows.filter((r) => !r.ours && r.isActive);
  const newIssues = tickets.filter((t) => t.status === "new").length;
  const openIssues = tickets.filter((t) => !CLOSED_STATUSES.includes(t.status as IssueStatus)).length;
  const expiring = customers.filter((c) => c.billing && (c.billing.state === "expired" || (c.billing.daysLeft !== null && c.billing.daysLeft <= 7))).length;
  const slips = customers.reduce((sum, c) => sum + (c.billing?.pending ?? 0), 0);
  const quiet = customers.filter((c) => c.idleDays === null || c.idleDays > 7).length;
  const activeWeek = customers.length - quiet;
  const gb = totalBytes / 1024 ** 3;

  // ขึ้นเฉพาะเรื่องที่มีจริง — ศูนย์ไม่ต้องโชว์ · แต่ละแถวบอกว่ากดแล้วไปทำอะไร
  const todo: Row[] = [
    { n: newIssues, href: "/admin/issue-reports", icon: Bug, tone: "danger" as Tone, text: L("ปัญหาใหม่จากลูกค้า รอรับเรื่อง", "New customer issues") },
    { n: errorsToday, href: "/provider/logs?kind=error", icon: TriangleAlert, tone: "danger" as Tone, text: L("ข้อผิดพลาดของระบบใน 24 ชั่วโมง", "System errors in 24 hours") },
    { n: slips, href: "/billing/review", icon: ReceiptText, tone: "warn" as Tone, text: L("สลิปรอตรวจ", "Slips to review") },
    { n: expiring, href: "/provider/usage", icon: TimerReset, tone: "warn" as Tone, text: L("บริษัทหมดอายุหรือใกล้หมด", "Companies expired or ending") },
    { n: quiet, href: "/provider/usage", icon: Moon, tone: "info" as Tone, text: L("บริษัทไม่เข้าใช้เกิน 7 วัน", "Companies quiet for 7+ days") },
  ]
    .filter((r) => r.n > 0)
    .map((r) => ({ ...r, value: String(r.n) }));

  const totals: Row[] = [
    { href: "/admin/organizations", icon: Building2, text: L("บริษัทลูกค้า", "Companies"), note: L(`เข้าใช้ใน 7 วันนี้ ${activeWeek}`, `${activeWeek} active this week`), value: String(customers.length) },
    { href: "/admin/issue-reports", icon: Bug, text: L("ปัญหาที่ยังไม่ปิด", "Open issues"), value: String(openIssues) },
    { href: "/billing/customers", icon: CreditCard, text: L("บริษัทที่สมัครเอง", "Self-signup companies"), value: String(customers.filter((c) => c.billing).length) },
    { href: "/provider/ai", icon: Bot, text: L("ค่า AI เดือนนี้", "AI cost this month"), value: `฿${aiThb.toLocaleString("th-TH", { maximumFractionDigits: 2 })}` },
    { href: "/admin/storage", icon: HardDrive, text: L("พื้นที่เก็บไฟล์", "File storage"), value: `${gb.toLocaleString("th-TH", { maximumFractionDigits: 2 })} GB` },
  ];

  return (
    <AppScaffold title={L("ผู้ให้บริการ", "Provider")} width="max-w-2xl">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
        <section>
          <SectionTitle>{L("ต้องดูตอนนี้", "Needs attention")}</SectionTitle>
          {todo.length ? (
            <List rows={todo} big />
          ) : (
            <p className="flex items-center gap-2 rounded-(--radius-lg) border border-(--line) bg-(--bg) p-4 text-sm font-semibold text-(--ink)">
              <Check className="h-5 w-5 text-(--ink-soft)" aria-hidden />
              {L("ไม่มีเรื่องค้าง", "Nothing waiting")}
            </p>
          )}
        </section>
        <section>
          <SectionTitle>{L("ตัวเลขรวม", "Totals")}</SectionTitle>
          <List rows={totals} />
        </section>
      </div>
    </AppScaffold>
  );
}

type Row = { href: string; icon: LucideIcon; text: string; value: string; note?: string; tone?: Tone };

function List({ rows, big }: { rows: Row[]; big?: boolean }) {
  return (
    <ul className="divide-y divide-(--line) overflow-hidden rounded-(--radius-lg) border border-(--line) bg-(--bg) shadow-(--shadow-card)">
      {rows.map(({ href, icon: Icon, text, value, note, tone = "muted" }) => (
        <li key={text}>
          <Link href={href} className="flex min-h-14 items-center gap-3 px-4 py-3 transition-colors hover:bg-(--bg-soft)">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full" style={{ backgroundColor: tint(tone), color: tone === "muted" ? "var(--ink-soft)" : tone === "danger" ? "var(--danger)" : `var(--tone-${tone})` }}>
              <Icon className="h-4.5 w-4.5" aria-hidden />
            </span>
            <span className="min-w-0 flex-1 text-sm font-semibold text-(--ink)">
              {text}
              {note && <span className="block text-xs font-normal text-(--ink-soft)">{note}</span>}
            </span>
            <span className={`shrink-0 font-bold tabular-nums text-(--ink) ${big ? "text-2xl" : "text-base"}`}>{value}</span>
            <ChevronRight className="h-4 w-4 shrink-0 text-(--ink-soft)" aria-hidden />
          </Link>
        </li>
      ))}
    </ul>
  );
}
