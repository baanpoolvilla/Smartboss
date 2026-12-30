import Link from "next/link";

import { readData } from "@/lib/data-api/read";
import { ErrorList, type ErrorRow } from "./error-list";

/** ใต้ตั๋วแจ้งปัญหา: ระบบบันทึกอะไรไว้รอบเวลาที่ลูกค้าแจ้ง — ของคนแจ้งก่อน แล้วคนอื่นในบริษัทเดียวกัน */
export async function TicketErrors({ orgId, userId, at, en }: { orgId: string; userId: string; at: string; en: boolean }) {
  // ของผู้แจ้งถามแยก — ถ้าดึงรวมแล้วค่อยกรอง บริษัทที่ error เยอะจะดันของเขาหลุดจาก 200 แถวล่าสุด
  const [own, all] = await Promise.all([readData("provider.errors", { org: orgId, at, user: userId }), readData("provider.errors", { org: orgId, at })]);
  if ("redirect" in own || "redirect" in all) return null;
  const mine = (own as unknown as { rows: ErrorRow[] }).rows;
  const others = (all as unknown as { rows: ErrorRow[] }).rows.filter((r) => r.userId !== userId);
  const L = (th: string, eng: string) => (en ? eng : th);

  return (
    <section className="mx-auto mt-6 flex w-full max-w-4xl flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-bold text-(--ink)">{L("ข้อผิดพลาดของผู้แจ้ง ก่อนและหลังแจ้งเรื่องนี้", "Errors the reporter hit around this report")}</h2>
        <Link href={`/provider/logs?org=${orgId}&days=30`} className="text-sm text-(--tone-info) hover:underline">{L("ดูทั้งบริษัท 30 วัน", "Whole company, 30 days")}</Link>
      </div>
      <p className="text-xs text-(--ink-soft)">{L("ย้อนหลัง 24 ชั่วโมงก่อนเกิดปัญหา ถึง 1 ชั่วโมงหลัง", "From 24 hours before the problem to 1 hour after")}</p>
      <ErrorList rows={mine} en={en} showCompany={false} />
      {others.length > 0 && (
        <details>
          <summary className="cursor-pointer py-1 text-sm font-semibold text-(--tone-info)">{L(`คนอื่นในบริษัทเดียวกันเจอ ${others.length} รายการ`, `${others.length} from others in this company`)}</summary>
          <div className="mt-2"><ErrorList rows={others} en={en} showCompany={false} /></div>
        </details>
      )}
    </section>
  );
}
