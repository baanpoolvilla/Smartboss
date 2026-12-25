import Link from "next/link";
import { Card } from "@smartboss/ui/components/card";

import { readData } from "@/lib/data-api/read";
import { getAreaTx } from "@/lib/area-tx/server";

/** ผลตามความหมาย ใต้ผลค้นชื่อไฟล์ — ไม่มีผล/ปิด/ผิดพลาด = ไม่แสดงอะไรเลย · shown = ลิงก์ไฟล์ที่อยู่ในผลปกติแล้ว */
export async function MeaningResults({ q, shown }: { q: string; shown: string[] }) {
  const tr = await getAreaTx("office-ui");
  const found = await readData("cf.meaning", { q }).catch(() => null);
  if (!found) return null;
  const files = found.files.filter((f) => !shown.includes(f.link));
  const en = (await getAreaTx("files-page")).en;
  const rows = [
    ...files.map((f) => ({ link: f.link, title: f.name, excerpt: f.excerpt })),
    ...found.reports.map((r) => ({
      link: r.link,
      title: [r.room, r.person, new Date(r.date).toLocaleDateString(en ? "en-GB" : "th-TH", { timeZone: "Asia/Bangkok" })].filter(Boolean).join(" · "),
      excerpt: r.excerpt,
    })),
  ];
  if (!rows.length) return null;
  return (
    <div>
      <p className="mb-2 text-sm font-semibold">{en ? "Related by meaning" : tr.raw("k585")}</p>
      <div className="flex flex-col gap-1.5">
        {rows.map((r, i) => (
          <Link key={`${r.link}-${i}`} href={r.link} className="block min-w-0">
            <Card className="p-3 transition-colors hover:bg-(--bg-soft)">
              <p className="truncate text-sm font-medium">{r.title}</p>
              <p className="line-clamp-2 text-xs text-(--ink-soft)">{r.excerpt}</p>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  );
}
