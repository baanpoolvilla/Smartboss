"use client";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Card } from "@smartboss/ui/components/card";
import { Button } from "@smartboss/ui/components/button";
import { Folder as FolderIcon, FileIcon, Upload, FolderPlus, ChevronRight, Home, MessagesSquare, Trash2 } from "lucide-react";
import { createFolder, createFile, type FolderPathEntry } from "@/modules/company-files/data/files";
import { uploadCompanyFile } from "@/modules/company-files/lib/upload";
import { formatFileSize, fileIconKind } from "@/modules/company-files/lib/file-meta";
import { DocThumbMini } from "@/modules/report_task/components/report-feed/doc-attachment-card";
import type { CompanyFile, CompanyFolder } from "@prisma/client";
import { PasteDropFiles } from "@/components/annotate/paste-drop-files";
import { useFilesTx } from "@/lib/area-tx/files";
import { errorText } from "@/lib/error-text";

/**
 * Folder browser for "ไฟล์บริษัท" — plain URL-driven navigation (`?folder=id`,
 * a server component re-fetches on every link click) rather than client-side
 * state, same reasoning the admin issue-reports list uses: this module has
 * no Dialog/Sheet component available (packages/ui is deliberately minimal —
 * see admin module's own pages), so folders/files are plain pages, not
 * modals.
 */
export function FileBrowser({
  currentFolderId,
  path,
  folders,
  files,
  roomFolders = [],
  uploaderNames = {},
}: {
  currentFolderId: string | null;
  path: FolderPathEntry[];
  folders: CompanyFolder[];
  files: CompanyFile[];
  /** โฟลเดอร์ที่ผูกกับห้องของโมดูลรายงาน — เห็นเฉพาะคนที่ยังเป็นสมาชิกห้องนั้นอยู่
   * (ข้อมูลก็กรองมาจากฝั่งเซิร์ฟเวอร์แล้ว ที่นี่แค่โชว์) มีแค่ตอนอยู่หน้าราก */
  roomFolders?: CompanyFolder[];
  /** userId → ชื่อ (คนแก้ล่าสุด/คนอัปโหลด) สำหรับคอลัมน์ "แก้โดย" — ส่งจาก page ฝั่ง server */
  uploaderNames?: Record<string, string>;
}) {
  const tx = useFilesTx();
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [sortBy, setSortBy] = useState<"name" | "modified" | "size">("name");

  const sortedFiles = [...files].sort((a, b) => {
    if (sortBy === "modified") return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    if (sortBy === "size") return b.size - a.size;
    return a.name.localeCompare(b.name, "th");
  });

  function handleCreateFolder() {
    const name = window.prompt(tx.raw("k1"));
    if (!name?.trim()) return;
    setError(null);
    startTransition(async () => {
      try {
        await createFolder(currentFolderId, name.trim());
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : tx.raw("k2"));
      }
    });
  }

  function handleUploadClick() {
    fileInputRef.current?.click();
  }

  function handleFilesSelected(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    setError(null);
    const picked = Array.from(fileList);
    startTransition(async () => {
      try {
        for (const f of picked) {
          const uploaded = await uploadCompanyFile(f);
          await createFile(currentFolderId, uploaded);
        }
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : tx.raw("k3"));
      } finally {
        if (fileInputRef.current) fileInputRef.current.value = "";
      }
    });
  }

  return (
    <PasteDropFiles label={tx.raw("k4")}>
    <div className="flex flex-col gap-4">
      {/* Breadcrumb */}
      <div className="flex items-center gap-1 text-sm text-(--ink-soft) flex-wrap">
        <Link href="/company-files" className="flex items-center gap-1 hover:text-(--ink)">
          <Home className="h-3.5 w-3.5" />{tx.raw("k5")}</Link>
        {path.map((p) => (
          <span key={p.id} className="flex items-center gap-1">
            <ChevronRight className="h-3.5 w-3.5" />
            <Link href={`/company-files?folder=${p.id}`} className="hover:text-(--ink)">
              {p.name}
            </Link>
          </span>
        ))}
      </div>

      {/* flex-wrap: มือถือ 4 ปุ่มไม่พอบรรทัดเดียว — เดิมดันทั้งหน้าให้กว้างเกินจอ (ผู้ใช้แจ้ง 19/10/2569) */}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" disabled={isPending} onClick={handleCreateFolder}>
          <FolderPlus className="h-4 w-4" />{tx.raw("k6")}</Button>
        <Button size="sm" disabled={isPending} onClick={handleUploadClick}>
          <Upload className="h-4 w-4" />{tx.raw("k7")}</Button>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => handleFilesSelected(e.target.files)}
        />
        {isPending && <span className="text-xs text-(--ink-soft)">{tx.raw("k8")}</span>}
        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as "name" | "modified" | "size")}
          className="h-9 rounded-(--radius) border border-(--line) bg-(--bg) px-2 text-sm sm:ml-auto"
          aria-label={tx.raw("k9")}
        >
          <option value="name">{tx.raw("k10")}</option>
          <option value="modified">{tx.raw("k11")}</option>
          <option value="size">{tx.raw("k12")}</option>
        </select>
        <Link
          href="/company-files/trash"
          className="inline-flex items-center gap-1.5 h-9 rounded-(--radius) border border-(--line) px-3 text-sm text-(--ink-soft) hover:text-(--ink) hover:bg-(--bg-soft)"
        >
          <Trash2 className="h-4 w-4" />{tx.raw("k13")}</Link>
      </div>

      {error && <p className="text-sm text-red-600">{errorText(error)}</p>}

      {roomFolders.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <p className="text-xs font-medium text-(--ink-soft) flex items-center gap-1.5">
            <MessagesSquare className="h-3.5 w-3.5" />{tx.raw("k14")}</p>
          {roomFolders.map((f) => (
            <Link key={f.id} href={`/company-files?folder=${f.id}`} className="block min-w-0">
              <Card className="p-3 flex items-center gap-3 hover:bg-(--bg-soft) transition-colors">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-(--radius) bg-(--accent-soft,#e0f2fe)">
                  <MessagesSquare className="h-4.5 w-4.5 text-(--accent-dark,#0177ac)" />
                </span>
                <span className="text-sm font-medium truncate">{f.name}</span>
                <span className="ml-auto hidden shrink-0 text-[11px] text-(--ink-soft) sm:inline">{tx.raw("k15")}</span>
              </Card>
            </Link>
          ))}
        </div>
      )}

      {folders.length === 0 && files.length === 0 ? (
        <Card className="p-10 text-center text-sm text-(--ink-soft)">{tx.raw("k16")}</Card>
      ) : (
        <div className="flex flex-col gap-1.5">
          {folders.map((f) => (
            <Link key={f.id} href={`/company-files?folder=${f.id}`} className="block min-w-0">
              <Card className="p-3 flex items-center gap-3 hover:bg-(--bg-soft) transition-colors">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-(--radius) bg-(--bg-soft)">
                  <FolderIcon className="h-4.5 w-4.5 text-(--ink-soft)" />
                </span>
                <span className="text-sm font-medium truncate">{f.name}</span>
              </Card>
            </Link>
          ))}
          {sortedFiles.map((f) => (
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
                  </p>
                  <p className="truncate text-[11px] text-(--ink-faint,#7f93a6)">{tx.raw("k17")}{new Date(f.updatedAt).toLocaleDateString(tx.en ? "en-GB" : "th-TH")}
                    {(uploaderNames[f.updatedBy ?? ""] ?? uploaderNames[f.createdBy]) && (
                      <>{tx.raw("k18")}{uploaderNames[f.updatedBy ?? ""] ?? uploaderNames[f.createdBy]}</>
                    )}
                  </p>
                </div>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
    </PasteDropFiles>
  );
}
