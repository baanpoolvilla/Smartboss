"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card } from "@smartboss/ui/components/card";
import { Button } from "@smartboss/ui/components/button";
import { Download, Eye, History, Link2, RotateCcw, Trash2, Upload, Copy, Ban, Pencil, CalendarClock, FolderInput, Activity } from "lucide-react";
import {
  addFileVersion,
  restoreFileVersion,
  deleteCompanyFile,
  createShareLink,
  revokeShareLink,
  renameFile,
  moveFile,
} from "@/modules/company-files/data/files";
import { uploadCompanyFile } from "@/modules/company-files/lib/upload";
import { formatFileSize, fileIconKind, isPreviewable, fileKindOf } from "@/modules/company-files/lib/file-meta";
import { fileUrlWithName } from "@/lib/doc-thumb";
import { SHARE_LINK_ROLE_LABELS, SHARE_LINK_SCOPE_LABELS, type ShareLinkRole, type ShareLinkScope } from "@/modules/company-files/types";
import type { CompanyFile, CompanyFileVersion, CompanyFileShareLink } from "@prisma/client";
import { PasteDropFiles } from "@/components/annotate/paste-drop-files";
import { FilePreview } from "@/components/file-preview/file-preview";
import { useFilesTx } from "@/lib/area-tx/files";
import { errorText } from "@/lib/error-text";

export function FileDetail({
  file,
  versions,
  shareLinks,
  uploaderNames,
  movableFolders,
  activity,
}: {
  file: CompanyFile;
  versions: CompanyFileVersion[];
  shareLinks: CompanyFileShareLink[];
  uploaderNames: Record<string, string>;
  movableFolders: { id: string; name: string; roomId: string | null }[];
  activity: { id: string; action: string; detail: string | null; createdAt: Date; actorName: string | null }[];
}) {
  const tx = useFilesTx();
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [viewing, setViewing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [shareRole, setShareRole] = useState<ShareLinkRole>("view");
  const [shareExpiry, setShareExpiry] = useState<string>("0");
  const [shareCreated, setShareCreated] = useState<string | null>(null);
  const [moveTarget, setMoveTarget] = useState<string>(file.folderId ?? "__root__");
  const [shareScope, setShareScope] = useState<ShareLinkScope>("anyone");
  const [sharePassword, setSharePassword] = useState<string>("");

  function run(action: () => Promise<unknown>) {
    setError(null);
    startTransition(async () => {
      try {
        await action();
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : tx.raw("k19"));
      }
    });
  }

  function handleNewVersion(fileList: FileList | null) {
    const picked = fileList?.[0];
    if (!picked) return;
    run(async () => {
      const uploaded = await uploadCompanyFile(picked);
      await addFileVersion(file.id, uploaded);
    });
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  function handleDelete() {
    if (!window.confirm(tx("k20", { p0: String(file.name) }))) return;
    run(async () => {
      await deleteCompanyFile(file.id);
      router.push(file.folderId ? `/company-files?folder=${file.folderId}` : "/company-files");
    });
  }

  function handleCreateShareLink() {
    const days = shareExpiry === "0" ? null : Number(shareExpiry);
    const scope = shareScope;
    const password = sharePassword.trim() || null;
    run(async () => {
      const link = await createShareLink(file.id, shareRole, days, { scope, password });
      setShareCreated(`${window.location.origin}/s/${link.token}`);
      setSharePassword("");
    });
  }

  function handleRename() {
    const name = window.prompt(tx.raw("k21"), file.name);
    if (name === null || !name.trim()) return;
    run(async () => {
      await renameFile(file.id, name.trim());
    });
  }

  function handleMove() {
    const target = moveTarget === "__root__" ? null : moveTarget;
    if (target === file.folderId) return;
    run(async () => {
      await moveFile(file.id, target);
    });
  }

  return (
    <PasteDropFiles label={tx.raw("k22")}>
    <div className="flex flex-col gap-4">
      <Card className="p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs text-(--ink-soft)">
              {tx.label(fileIconKind(file.mimeType))} · {formatFileSize(file.size)}{tx.raw("k23")}{file.currentVersion}
              {tx.raw("k24")}{uploaderNames[file.createdBy] ?? tx.raw("k25")}
            </p>
            <h2 className="text-base font-semibold mt-0.5 break-words">{file.name}</h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {/* หน้าดูไฟล์ทุกชนิด แบบ Google Drive (30/11/2569) */}
            <Button size="sm" onClick={() => setViewing(true)} data-testid="company-file-view">
              <Eye className="h-4 w-4" />{tx.raw("k26")}</Button>
            {/* ?download= ให้เซิร์ฟเวอร์ตั้งชื่อจริง — download attribute ใช้ไม่ได้เมื่อไฟล์อยู่คนละโดเมน */}
            <a href={`${file.storageKey}?download=${encodeURIComponent(file.name)}`} download={file.name} className="inline-flex">
              <Button variant="outline" size="sm"><Download className="h-4 w-4" />{tx.raw("k27")}</Button>
            </a>
            <Button variant="outline" size="sm" disabled={isPending} onClick={() => fileInputRef.current?.click()}>
              <Upload className="h-4 w-4" />{tx.raw("k28")}</Button>
            <input ref={fileInputRef} type="file" className="hidden" onChange={(e) => handleNewVersion(e.target.files)} />
            <Button variant="outline" size="sm" disabled={isPending} onClick={handleRename}>
              <Pencil className="h-4 w-4" />{tx.raw("k29")}</Button>
            <Button variant="danger" size="sm" disabled={isPending} onClick={handleDelete}>
              <Trash2 className="h-4 w-4" />{tx.raw("k30")}</Button>
          </div>
        </div>

        {isPreviewable(file.mimeType) && (
          <div className="mt-4 rounded-(--radius) border border-(--line) overflow-hidden bg-(--bg-soft)">
            {fileKindOf(file.mimeType) === "image" ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={file.storageKey} alt={file.name} className="max-h-[500px] w-full object-contain" />
            ) : (
              <iframe src={fileUrlWithName(file.storageKey, file.name)} title={file.name} className="w-full h-[500px]" />
            )}
          </div>
        )}

        {error && <p className="text-sm text-red-600 mt-3">{errorText(error)}</p>}
        {viewing && <FilePreview file={{ url: file.storageKey, name: file.name, size: file.size }} onClose={() => setViewing(false)} />}
      </Card>

      {/* ย้ายไฟล์ */}
      <Card className="p-4 sm:p-5">
        <h3 className="text-sm font-semibold flex items-center gap-1.5 mb-3"><FolderInput className="h-4 w-4" />{tx.raw("k31")}</h3>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={moveTarget}
            onChange={(e) => setMoveTarget(e.target.value)}
            className="h-9 min-w-[220px] rounded-(--radius) border border-(--line) bg-(--bg) px-2 text-sm"
          >
            <option value="__root__">{tx.raw("k32")}</option>
            {movableFolders.map((f) => (
              <option key={f.id} value={f.id}>{f.roomId ? tx("k33", { p0: String(f.name) }) : f.name}</option>
            ))}
          </select>
          <Button size="sm" disabled={isPending || moveTarget === (file.folderId ?? "__root__")} onClick={handleMove}>{tx.raw("k34")}</Button>
        </div>
      </Card>

      {/* ลิงก์แชร์ */}
      <Card className="p-4 sm:p-5">
        <h3 className="text-sm font-semibold flex items-center gap-1.5 mb-3"><Link2 className="h-4 w-4" />{tx.raw("k35")}</h3>
        <div className="flex flex-wrap items-center gap-2 mb-3">
          <select
            value={shareRole}
            onChange={(e) => setShareRole(e.target.value as ShareLinkRole)}
            className="h-9 rounded-(--radius) border border-(--line) bg-(--bg) px-2 text-sm"
          >
            {(Object.keys(SHARE_LINK_ROLE_LABELS) as ShareLinkRole[]).map((r) => (
              <option key={r} value={r}>{tx.label(SHARE_LINK_ROLE_LABELS[r])}</option>
            ))}
          </select>
          <select
            value={shareExpiry}
            onChange={(e) => setShareExpiry(e.target.value)}
            className="h-9 rounded-(--radius) border border-(--line) bg-(--bg) px-2 text-sm"
            aria-label={tx.raw("k36")}
          >
            <option value="0">{tx.raw("k37")}</option>
            <option value="7">{tx.raw("k38")}</option>
            <option value="30">{tx.raw("k39")}</option>
            <option value="90">{tx.raw("k40")}</option>
          </select>
          <select
            value={shareScope}
            onChange={(e) => setShareScope(e.target.value as ShareLinkScope)}
            className="h-9 rounded-(--radius) border border-(--line) bg-(--bg) px-2 text-sm"
            aria-label={tx.raw("k41")}
          >
            {(Object.keys(SHARE_LINK_SCOPE_LABELS) as ShareLinkScope[]).map((sc) => (
              <option key={sc} value={sc}>{tx.label(SHARE_LINK_SCOPE_LABELS[sc])}</option>
            ))}
          </select>
          <input
            type="text"
            value={sharePassword}
            onChange={(e) => setSharePassword(e.target.value)}
            placeholder={tx.raw("k42")}
            className="h-9 rounded-(--radius) border border-(--line) bg-(--bg) px-2 text-sm"
            aria-label={tx.raw("k43")}
          />
          <Button size="sm" disabled={isPending} onClick={handleCreateShareLink}>{tx.raw("k44")}</Button>
        </div>
        {shareCreated && (
          <div className="flex items-center gap-2 mb-3 rounded-(--radius) bg-(--bg-soft) px-3 py-2">
            <code className="text-xs flex-1 truncate">{shareCreated}</code>
            <button
              type="button"
              onClick={() => navigator.clipboard.writeText(shareCreated)}
              className="text-(--ink-soft) hover:text-(--ink)"
              aria-label={tx.raw("k45")}
            >
              <Copy className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
        {shareLinks.length === 0 ? (
          <p className="text-xs text-(--ink-soft)">{tx.raw("k46")}</p>
        ) : (
          <div className="flex flex-col gap-1.5">
            {shareLinks.map((link) => (
              <div key={link.id} className="flex items-center justify-between gap-2 text-xs px-2.5 py-1.5 rounded-(--radius) bg-(--bg-soft)">
                <span className={link.revoked ? "line-through text-(--ink-soft)" : "flex items-center gap-1.5 flex-wrap"}>
                  {tx.label(SHARE_LINK_ROLE_LABELS[link.role as ShareLinkRole] ?? link.role)}{tx.raw("k47")}{new Date(link.createdAt).toLocaleDateString(tx.en ? "en-GB" : "th-TH")}
                  {link.expiresAt && (
                    <span className={`inline-flex items-center gap-1 ${new Date(link.expiresAt).getTime() < Date.now() ? "text-red-600" : "text-(--ink-soft)"}`}>
                      <CalendarClock className="h-3 w-3" />
                      {new Date(link.expiresAt).getTime() < Date.now()
                        ? tx.raw("k48")
                        : tx("k49", { p0: String(new Date(link.expiresAt).toLocaleDateString(tx.en ? "en-GB" : "th-TH")) })}
                    </span>
                  )}
                </span>
                {!link.revoked && (
                  <button
                    type="button"
                    onClick={() => run(() => revokeShareLink(link.id))}
                    className="text-(--ink-soft) hover:text-red-600 flex items-center gap-1 shrink-0"
                  >
                    <Ban className="h-3 w-3" />{tx.raw("k50")}</button>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* ประวัติเวอร์ชัน */}
      <Card className="p-4 sm:p-5">
        <h3 className="text-sm font-semibold flex items-center gap-1.5 mb-3"><History className="h-4 w-4" />{tx.raw("k51")}</h3>
        <div className="flex flex-col gap-1.5">
          {versions.map((v) => (
            <div key={v.id} className="flex items-center justify-between gap-2 text-xs px-2.5 py-1.5 rounded-(--radius) bg-(--bg-soft)">
              <span>
                v{v.versionNumber} · {formatFileSize(v.size)} ·{" "}
                {v.uploadedBy.startsWith("share-link:") ? tx.raw("k52") : uploaderNames[v.uploadedBy] ?? tx.raw("k25")} ·{" "}
                {new Date(v.uploadedAt).toLocaleString(tx.en ? "en-GB" : "th-TH")}
                {v.note && ` · ${v.note}`}
              </span>
              {v.versionNumber !== file.currentVersion && (
                <button
                  type="button"
                  onClick={() => run(() => restoreFileVersion(file.id, v.versionNumber))}
                  className="text-(--brand-green-dark,#166534) hover:underline flex items-center gap-1 shrink-0"
                >
                  <RotateCcw className="h-3 w-3" />{tx.raw("k53")}</button>
              )}
            </div>
          ))}
        </div>
      </Card>

      {/* audit log / กิจกรรม */}
      <Card className="p-4 sm:p-5">
        <h3 className="text-sm font-semibold flex items-center gap-1.5 mb-3"><Activity className="h-4 w-4" />{tx.raw("k54")}</h3>
        {activity.length === 0 ? (
          <p className="text-xs text-(--ink-soft)">{tx.raw("k55")}</p>
        ) : (
          <div className="flex flex-col gap-1.5">
            {activity.map((a) => (
              <div key={a.id} className="flex items-center justify-between gap-2 text-xs px-2.5 py-1.5 rounded-(--radius) bg-(--bg-soft)">
                <span>
                  {tx.label(ACTIVITY_LABELS[a.action] ?? a.action)}
                  {a.detail && ` · ${a.detail}`}
                  {" · "}{a.actorName ?? tx.raw("k25")}
                </span>
                <span className="text-(--ink-soft) shrink-0">{new Date(a.createdAt).toLocaleString(tx.en ? "en-GB" : "th-TH")}</span>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
    </PasteDropFiles>
  );
}

const ACTIVITY_LABELS: Record<string, string> = {
  create: "อัปโหลดไฟล์",
  version: "อัปโหลดเวอร์ชันใหม่",
  rename: "เปลี่ยนชื่อ",
  move: "ย้ายไฟล์",
  delete: "ย้ายเข้าถังขยะ",
  restore: "กู้คืน",
  purge: "ลบถาวร",
  share: "สร้างลิงก์แชร์",
  revoke: "เพิกถอนลิงก์แชร์",
};
