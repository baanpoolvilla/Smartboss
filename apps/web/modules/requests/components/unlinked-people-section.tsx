import Link from "next/link";

/**
 * หน้าพนักงาน: คนที่ยังไม่มีในระบบ (พิมพ์ชื่อในใบ OT/เบิก) — โชว์ไว้ก่อน (ผู้ใช้ 2/12/2569)
 * กดชื่อ = สรุปรายคน · "เพิ่มเข้าระบบ" = หน้าเพิ่มผู้ใช้งานกรอกชื่อ/บทบาทไว้ให้
 */
export function UnlinkedPeopleSection({ items, canAddUser }: { items: { key: string; name: string; kind: string; count: number; last: string; borrowLeft: number }[]; canAddUser: boolean }) {
  return (
    <>
      {items.length > 0 && (
        <section className="mt-6 rounded-(--radius-lg) border border-amber-300 bg-(--bg)">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-amber-200 bg-amber-50 px-4 py-3">
            <h2 className="text-sm font-bold text-amber-900">ยังไม่มีในระบบ · {items.length} คน</h2>
            <Link prefetch={false} href="/requests/people?f=unlinked" className="text-xs font-medium text-(--app-strong) hover:underline">ดูสรุปรายคน (OT / ยืม)</Link>
          </div>
          <p className="px-4 pt-3 text-xs text-(--ink-soft)">
            ชื่อที่พิมพ์ไว้ในใบ OT / ใบเบิก ยังไม่ได้เพิ่มเข้าระบบ — จ่ายเงินสด/โอนแยก ไม่เข้าค่าแรง/เงินเดือน · เพิ่มเข้าระบบแล้วกด “ผูกชื่อ” ในใบเบิก ยอดยืมที่ค้างจะย้ายไปหักเอง
          </p>
          <ul className="divide-y divide-(--line)">
            {items.map((t) => (
              <li key={t.key} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                <Link prefetch={false} href={`/requests/people?p=${encodeURIComponent(t.key)}`} className="min-w-0 hover:underline">
                  <span className="text-sm font-medium text-(--ink)">{t.name}</span>
                  <span className="ml-1.5 rounded-full bg-(--bg-soft) px-1.5 text-[11px] text-(--ink-soft)">{t.kind === "worker" ? "คนงาน" : "พนักงาน"}</span>
                  <span className="block text-xs text-(--ink-soft)">{t.count} ใบ · ล่าสุด {new Date(`${t.last}T00:00:00Z`).toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}</span>
                </Link>
                <span className="flex items-center gap-3">
                  {t.borrowLeft > 0 && <span className="text-sm font-semibold tabular-nums text-red-700">ยืมค้าง ฿{t.borrowLeft.toLocaleString("th-TH", { maximumFractionDigits: 2 })}</span>}
                  {canAddUser && (
                    <Link prefetch={false} href={`/admin/users/new?name=${encodeURIComponent(t.name)}${t.kind === "worker" ? "&role=WORKER" : ""}`} className="rounded-full border border-(--line) px-3 py-1 text-xs font-medium text-(--ink) hover:bg-(--bg-soft)">
                      เพิ่มเข้าระบบ
                    </Link>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
