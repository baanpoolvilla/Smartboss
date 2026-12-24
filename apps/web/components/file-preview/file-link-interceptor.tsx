"use client";

import { useEffect, useState } from "react";

import { FilePreview, type PreviewFile } from "./file-preview";
import { useCommonTx } from "@/lib/area-tx/common";
import type { AreaTx } from "@/lib/area-tx/core";

/**
 * ลิงก์ไฟล์ทุกที่ในระบบเปิดในหน้าดูไฟล์ (ผู้ใช้ 30/11/2569 "ทำให้ครบเลย") — ห้องรายงาน คลังไฟล์
 * งาน ใบแจ้งซ่อม คำขอ ฯลฯ ไม่ต้องแก้ทีละหน้า: ดักคลิกที่ <a href="/api/files/..."> ระดับทั้งเอกสาร
 *
 * ไม่แตะ (ทำงานเหมือนเดิม):
 * - ลิงก์สั่งดาวน์โหลด (?download= หรือมี attribute download)
 * - Ctrl/⌘/Shift/Alt + คลิก หรือคลิกกลาง → เปิดแท็บใหม่ตามปกติของเบราว์เซอร์
 * - ที่จัดการคลิกเองแล้ว (preventDefault เช่น lightbox รูป) หรือใส่ data-no-preview
 */
function fileFromLink(tx: AreaTx, a: HTMLAnchorElement): PreviewFile | null {
  if (a.hasAttribute("download") || a.closest("[data-no-preview]")) return null;
  let u: URL;
  try {
    u = new URL(a.href, window.location.href);
  } catch {
    return null;
  }
  if (u.origin !== window.location.origin || !u.pathname.startsWith("/api/files/")) return null;
  if (u.searchParams.has("download")) return null;
  const key = decodeURIComponent(u.pathname);
  const name =
    u.searchParams.get("name") ||
    a.getAttribute("title")?.trim() ||
    (a.textContent ?? "").trim().split("\n")[0]!.trim() ||
    key.split("/").pop() ||
    tx.raw("k101");
  // ชื่อที่ได้จากข้อความลิงก์ต้องมีนามสกุล ไม่งั้นใช้ชื่อไฟล์จริงในที่เก็บ
  const finalName = /\.[a-z0-9]{1,8}$/i.test(name) ? name : `${name}${key.match(/\.[a-z0-9]{1,8}$/i)?.[0] ?? ""}`;
  return { url: u.pathname, name: finalName };
}

export function FileLinkInterceptor() {
  const tx = useCommonTx();
  const [file, setFile] = useState<PreviewFile | null>(null);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a) return;
      const f = fileFromLink(tx, a);
      if (!f) return;
      e.preventDefault();
      setFile(f);
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);

  return file ? <FilePreview file={file} onClose={() => setFile(null)} /> : null;
}
