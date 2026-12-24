import { requireOrg } from "@smartboss/auth";

import { LauncherPage } from "@/components/shell/launcher-page";
import { readData } from "@/lib/data-api/read";
import { ApprovalRow } from "@/modules/approvals/components/approval-row";

export const dynamic = "force-dynamic";

export default async function ApprovalsPage() {
  await requireOrg();
  const { groups } = await readData("approvals.list");
  const total = groups.reduce((n, g) => n + g.items.length, 0);

  return (
    <LauncherPage title="รอคุณอนุมัติ" width="max-w-3xl">
      <div className="flex flex-col gap-6">
        {groups.length === 0 && <p className="rounded-2xl border border-(--line) bg-(--bg) p-6 text-sm text-(--ink-soft)">ตอนนี้ไม่มีรายการรอคุณอนุมัติ</p>}
        {total > 0 && <p className="text-sm text-(--ink-soft)">ทั้งหมด {total} รายการ เรียงจากรายการที่รอนานสุด</p>}
        {groups.map((g) => (
          <section key={g.key} className="flex flex-col gap-2">
            <h2 className="text-sm font-semibold text-(--ink)">
              {g.label}
              {!g.failed && ` (${g.items.length})`}
            </h2>
            {g.failed ? (
              <p className="rounded-2xl border border-red-200 bg-(--bg) p-4 text-sm text-red-600">โหลดหัวข้อนี้ไม่สำเร็จ ลองรีเฟรชหน้า หรือเปิดดูที่หน้าของเรื่องนี้</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {g.items.map((item) => (
                  <ApprovalRow key={item.id} item={item} />
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
    </LauncherPage>
  );
}
