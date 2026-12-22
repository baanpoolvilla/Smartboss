import Link from "next/link";
import { redirect } from "next/navigation";
import { Building2, ChevronRight, Clock, ReceiptText } from "lucide-react";
import { isSuperAdmin, requireAuth } from "@smartboss/auth";

import { AppScaffold } from "@/components/module/app-scaffold";
import { listCustomers } from "@/lib/data-api/remote";

export const dynamic = "force-dynamic";

const baht = (n: number) => n.toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const day = (d: Date | null) => (d ? d.toLocaleDateString("th-TH", { timeZone: "Asia/Bangkok", day: "numeric", month: "short", year: "numeric" }) : "—");
const STATE: Record<string, { label: string; cls: string }> = {
  active: { label: "ใช้งานอยู่", cls: "bg-green-50 text-(--tone-ok)" },
  trial: { label: "ทดลองใช้", cls: "bg-blue-50 text-(--tone-info)" },
  expired: { label: "หมดอายุ", cls: "bg-(--danger-bg) text-(--danger)" },
  none: { label: "ยังไม่ชำระ", cls: "bg-(--bg-soft) text-(--ink-soft)" },
};
const FILTERS = [
  ["all", "ทั้งหมด"],
  ["active", "ใช้งานอยู่"],
  ["trial", "ทดลองใช้"],
  ["expired", "หมดอายุ"],
  ["soon", "ใกล้หมด (≤ 7 วัน)"],
  ["pending", "มีสลิปรอตรวจ"],
] as const;

function left(ms: number | null) {
  if (ms === null) return "";
  const days = Math.floor(ms / 86_400_000);
  const hours = Math.floor((ms % 86_400_000) / 3_600_000);
  return days > 0 ? `เหลือ ${days} วัน ${hours} ชม.` : `เหลือ ${hours} ชม. ${Math.floor((ms % 3_600_000) / 60_000)} นาที`;
}

/** หน้าของทีมแพลตฟอร์ม: บริษัทลูกค้าทุกรายที่สมัครเอง — ใครใช้อยู่ เหลือกี่วัน จ่ายไปเท่าไหร่ มีสลิปรอตรวจไหม */
export default async function CustomersPage({ searchParams }: { searchParams: Promise<{ f?: string; q?: string }> }) {
  const session = await requireAuth();
  if (!isSuperAdmin(session)) redirect("/");
  const sp = await searchParams;
  const all = await listCustomers();
  const f = FILTERS.some(([k]) => k === sp.f) ? sp.f! : "all";
  const q = (sp.q ?? "").trim().toLowerCase();
  const rows = all
    .filter((c) => (f === "all" ? true : f === "soon" ? c.msLeft !== null && c.msLeft <= 7 * 86_400_000 : f === "pending" ? c.pending > 0 : c.state === f))
    .filter((c) => !q || `${c.name} ${c.code} ${c.owner}`.toLowerCase().includes(q))
    .sort((a, b) => (a.msLeft ?? Infinity) - (b.msLeft ?? Infinity) || b.signedUpAt.getTime() - a.signedUpAt.getTime());
  const count = (s: string) => all.filter((c) => c.state === s).length;
  const revenue = all.reduce((a, c) => a + c.totalPaid, 0);

  return (
    <AppScaffold title="บริษัทลูกค้า" hideDefaultActions width="max-w-5xl">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-5">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            ["ใช้งานอยู่", count("active"), "text-(--tone-ok)"],
            ["ทดลองใช้", count("trial"), "text-(--tone-info)"],
            ["หมดอายุ", count("expired"), "text-(--danger)"],
            ["รายได้รวม (฿)", baht(revenue), "text-(--ink)"],
          ].map(([label, value, cls]) => (
            <div key={String(label)} className="rounded-(--radius-lg) border border-(--line) bg-(--bg) p-4 shadow-(--shadow-card)">
              <p className="text-xs text-(--ink-soft)">{label}</p>
              <p className={`mt-1 text-2xl font-bold ${cls}`}>{value}</p>
            </div>
          ))}
        </div>

        <section className="rounded-(--radius-lg) border border-(--line) bg-(--bg) p-5 shadow-(--shadow-card) sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-bold text-(--ink)">บริษัทที่สมัครใช้งาน ({rows.length})</h2>
            <Link href="/billing/review" className="inline-flex items-center gap-1.5 text-sm font-semibold text-(--app-strong) hover:underline">
              <ReceiptText className="h-4 w-4" aria-hidden />
              ตรวจสลิป{all.reduce((a, c) => a + c.pending, 0) > 0 ? ` (รอ ${all.reduce((a, c) => a + c.pending, 0)})` : ""}
            </Link>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {FILTERS.map(([k, label]) => (
              <Link
                key={k}
                href={`/billing/customers?f=${k}${q ? `&q=${encodeURIComponent(q)}` : ""}`}
                className={`rounded-full border px-3.5 py-1.5 text-sm ${f === k ? "border-(--brand-navy) bg-(--brand-navy) font-semibold text-white" : "border-(--line) text-(--ink)"}`}
              >
                {label}
              </Link>
            ))}
          </div>
          <form className="mt-3">
            <input type="hidden" name="f" value={f} />
            <input name="q" defaultValue={sp.q ?? ""} placeholder="ค้นหาชื่อบริษัท รหัส หรือเจ้าของ" className="h-11 w-full rounded-(--radius) border border-(--line) bg-(--bg) px-3 text-sm" />
          </form>

          {rows.length === 0 && <p className="mt-4 text-sm text-(--ink-soft)">ไม่พบบริษัทตามเงื่อนไข</p>}
          <ul className="mt-2 divide-y divide-(--line)">
            {rows.map((c) => {
              const s = STATE[c.state]!;
              return (
                <li key={c.id}>
                  <Link href={`/billing/customers/${c.id}`} className="flex items-center gap-3.5 py-4 hover:bg-(--bg-soft)">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-(--bg-soft) text-(--ink-soft)">
                      <Building2 className="h-4 w-4" aria-hidden />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold text-(--ink)">
                        {c.name} <span className="font-normal text-(--ink-soft)">· {c.code}</span>
                      </p>
                      <p className="truncate text-xs text-(--ink-soft)">
                        สมัคร {day(c.signedUpAt)}
                        {c.owner ? ` · ${c.owner}` : ""}
                      </p>
                      <p className="text-xs text-(--ink-soft)">
                        {c.expiresAt ? `${c.state === "expired" ? "หมดอายุเมื่อ" : "ถึง"} ${day(c.expiresAt)}${c.msLeft !== null ? ` · ${left(c.msLeft)}` : ""}` : "ยังไม่มีวันหมดอายุ"} · จ่ายรวม ฿{baht(c.totalPaid)} ({c.paymentCount} ครั้ง)
                      </p>
                    </div>
                    {c.pending > 0 && (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-(--tone-warn)">
                        <Clock className="h-3.5 w-3.5" aria-hidden />
                        รอตรวจ {c.pending}
                      </span>
                    )}
                    <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${s.cls}`}>{s.label}</span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-(--ink-soft)" aria-hidden />
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </AppScaffold>
  );
}
