import { readData } from "@/lib/data-api/read";

/** ตัวเลขบนลิงก์ "รอคุณอนุมัติ" — โหลดตามหลังหน้าแรก · 0 หรือนับไม่ครบ = ไม่แสดง */
export async function ApprovalsHomeCount() {
  const data = await readData("approvals.count").catch(() => null);
  const total = data && "total" in data ? data.total : null;
  if (!total) return null;
  return (
    <span data-testid="approvals-count" className="inline-flex min-w-5 items-center justify-center rounded-full bg-red-600 px-1.5 text-xs font-semibold text-white">
      {total}
    </span>
  );
}
