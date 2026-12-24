import Link from "next/link";
import { Card } from "@smartboss/ui/components/card";
import { FileIcon } from "lucide-react";
import { formatFileSize, fileIconKind } from "@/modules/company-files/lib/file-meta";
import { DocThumbMini } from "@/modules/report_task/components/report-feed/doc-attachment-card";
import type { AllFilesRow } from "@/modules/company-files/data/files";
import { getAreaTx } from "@/lib/area-tx/server";

/**
 * มุมมองรวม "ไฟล์ทั้งหมด" ที่ผู้ใช้เห็นได้ ไม่ว่าจะอยู่ที่ราก โฟลเดอร์ไหน หรือ
 * ห้องไหน — แบบเดียวกับหน้า SharePoint/OneDrive ที่รวมไฟล์จากทุกไซต์ที่มีสิทธิ์
 * ไว้หน้าเดียว แทนที่จะให้ไล่กดเข้าโฟลเดอร์/ห้องทีละที่ ไฟล์ในห้องที่เข้าไม่ได้
 * จะไม่ปรากฏในลิสต์นี้เลย (กรองจริงฝั่งเซิร์ฟเวอร์ ดู listAllFiles)
 */
export async function AllFilesList({ files }: { files: AllFilesRow[] }) {
  const tx = await getAreaTx("files-page");
  if (files.length === 0) {
    return <Card className="p-10 text-center text-sm text-(--ink-soft)">{tx.raw("k1")}</Card>;
  }

  return (
    <div className="flex flex-col gap-1.5">
      {files.map((f) => (
        <Link key={f.id} href={`/company-files/file/${f.id}`} className="block min-w-0">
          <Card className="p-3 flex items-center gap-3 hover:bg-(--bg-soft) transition-colors">
            <DocThumbMini
              media={{ url: f.storageKey, name: f.name, thumbUrl: f.mimeType.startsWith("image/") ? f.storageKey : undefined }}
              className="h-14 w-11 shrink-0"
              fallback={
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-(--radius) bg-(--bg-soft)">
                  <FileIcon className="h-4.5 w-4.5 text-(--ink-soft)" />
                </span>
              }
            />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium truncate">{f.name}</p>
              <p className="truncate text-[11px] text-(--ink-soft)">
                {formatFileSize(f.size)} · {tx.label(fileIconKind(f.mimeType))} · v{f.currentVersion}
                {f.uploaderName && <>{tx.raw("k2")}{f.uploaderName}</>}
              </p>
              <p className="truncate text-[11px] text-(--ink-faint,#7f93a6)">{tx.raw("k3")}{new Date(f.updatedAt).toLocaleDateString(tx.en ? "en-GB" : "th-TH")}
                {f.modifiedByName && <>{tx.raw("k4")}{f.modifiedByName}</>}
              </p>
              {/* มือถือ: ที่อยู่ของไฟล์ลงมาบรรทัดล่าง ไม่บีบชื่อไฟล์จนข้อความหักหลายบรรทัด */}
              <span className="mt-1 inline-block max-w-full truncate rounded-full bg-(--bg-soft) px-2 py-0.5 text-[11px] text-(--ink-soft) sm:hidden">
                {tx.label(f.sourceLabel)}
              </span>
            </div>
            <span className="hidden max-w-[40%] shrink-0 truncate rounded-full bg-(--bg-soft) px-2.5 py-1 text-[11px] text-(--ink-soft) sm:inline-block">
              {tx.label(f.sourceLabel)}
            </span>
          </Card>
        </Link>
      ))}
    </div>
  );
}
