import Link from "next/link";
import { redirect } from "next/navigation";

import { AppScaffold } from "@/components/module/app-scaffold";
import { readData } from "@/lib/data-api/read";
import { getAreaTx } from "@/lib/area-tx/server";
import { ErrorList, type ErrorRow } from "@/modules/provider/error-list";

export const dynamic = "force-dynamic";

export default async function ProviderErrorsPage({ searchParams }: { searchParams: Promise<{ org?: string; user?: string; days?: string }> }) {
  const tx = await getAreaTx("office-page");
  const L = (th: string, en: string) => (tx.en ? en : th);
  const { org, user, days: rawDays } = await searchParams;
  const data = await readData("provider.errors", { org, user, days: rawDays });
  if ("redirect" in data) redirect(data.redirect as string);
  const { rows, orgs, days, full } = data as unknown as { rows: ErrorRow[]; orgs: { id: string; name: string }[]; days: number; full: boolean };

  const field = "h-11 rounded-(--radius) border border-(--line) bg-(--bg) px-3 text-sm text-(--ink)";
  const person = user ? rows.find((r) => r.userId === user)?.userName : null;

  return (
    <AppScaffold title={L("บันทึกข้อผิดพลาด", "Error log")} backHref={full ? "/provider" : "/admin/issue-reports"} width="max-w-4xl">
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-3">
        <form className="flex flex-wrap items-center gap-2" action="/provider/errors">
          <select name="org" defaultValue={org ?? ""} className={`${field} min-w-0 flex-1 basis-48`} aria-label={L("บริษัท", "Company")}>
            <option value="">{L("ทุกบริษัท", "All companies")}</option>
            {orgs.map((o) => (
              <option key={o.id} value={o.id}>{o.name}</option>
            ))}
          </select>
          <select name="days" defaultValue={String(days)} className={field} aria-label={L("ช่วงเวลา", "Period")}>
            {[1, 7, 30, 90].map((d) => (
              <option key={d} value={d}>{d === 1 ? L("24 ชั่วโมง", "24 hours") : L(`${d} วัน`, `${d} days`)}</option>
            ))}
          </select>
          {user && <input type="hidden" name="user" value={user} />}
          <button type="submit" className="h-11 rounded-(--radius) bg-(--brand-navy) px-5 text-sm font-semibold text-white">{L("ดู", "Show")}</button>
        </form>
        {user && (
          <p className="text-sm text-(--ink)">
            {L(`เฉพาะของ ${person ?? "ผู้ใช้คนนี้"}`, `Only ${person ?? "this user"}`)}{" "}
            <Link href={`/provider/errors?org=${org ?? ""}&days=${days}`} className="text-(--tone-info) hover:underline">{L("ดูทุกคน", "Show everyone")}</Link>
          </p>
        )}
        <ErrorList rows={rows} en={tx.en} />
        <p className="text-xs text-(--ink-soft)">
          {L("เก็บ 90 วัน · แสดงล่าสุดไม่เกิน 200 รายการ · เรื่องเดียวกันในชั่วโมงเดียวกันรวมเป็นแถวเดียว · ไม่เก็บรหัสผ่าน อีเมล เบอร์โทร หรือข้อมูลที่กรอก", "Kept 90 days · newest 200 shown · repeats within an hour are grouped · passwords, emails, phone numbers and form data are not stored")}
        </p>
      </div>
    </AppScaffold>
  );
}
