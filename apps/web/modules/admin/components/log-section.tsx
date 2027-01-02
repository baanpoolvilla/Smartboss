import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { readData } from "@/lib/data-api/read";
import { LogRows } from "@/modules/admin/components/log-rows";
import type { LogRow } from "@/modules/admin/lib/log-feed";

/** รายการประวัติของหนึ่งโมดูล — หน้าตาเดียวกันทุกโมดูล */
export async function LogSectionBody({ section, params, moreHref, en }: { section: string; params: Record<string, string | undefined>; moreHref: string; en: boolean }) {
  let data: { rows: LogRow[]; total: number; failed: string[] };
  try {
    data = (await readData("admin.logFeed" as never, { ...params, section })) as typeof data;
  } catch (error) {
    unstable_rethrow(error); // การพาไปหน้าต่ออายุ/เข้าระบบ ไม่ใช่โหลดพลาด
    console.error(`[log-feed] ${section}`, error);
    return <Box>{en ? "Could not load this part. Try again." : "โหลดส่วนนี้ไม่สำเร็จ ลองใหม่อีกครั้ง"}</Box>;
  }
  const { rows, total, failed } = data;
  return (
    <>
      {failed.length > 0 && (
        <p className="mb-2 rounded-(--radius) border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {en ? "Some data could not be loaded: " : "ข้อมูลบางส่วนโหลดไม่ได้: "}
          {failed.join(", ")}
        </p>
      )}
      {rows.length === 0 ? (
        <Box>{en ? "Nothing in this period" : "ไม่มีรายการในช่วงนี้"}</Box>
      ) : (
        <div className="overflow-hidden rounded-(--radius-lg) border border-(--line) bg-(--bg)">
          <LogRows rows={rows} en={en} />
          <Link href={moreHref} className="flex items-center justify-center gap-1.5 border-t border-(--line) px-4 py-2.5 text-sm font-semibold text-(--ink) hover:bg-(--bg-soft)">
            {en ? "See all" : "ดูทั้งหมด"}
            {total > rows.length ? ` (${total.toLocaleString("th-TH")})` : ""}
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      )}
    </>
  );
}

function Box({ children }: { children: React.ReactNode }) {
  return <p className="rounded-(--radius-lg) border border-dashed border-(--line) px-4 py-6 text-center text-sm text-(--ink-soft)">{children}</p>;
}
