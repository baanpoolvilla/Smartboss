import { randomUUID } from "node:crypto";
import { containerFormatExt, genericUploadExt } from "@/lib/upload-file-kind";

import { requireOrg, hasPermission } from "@smartboss/auth";

import { putFile } from "@/lib/storage";
import { storeDocThumbnail } from "@/modules/report_task/lib/thumbnail/store-doc-thumbnail";
import { sniffCompanyFileMime } from "@/modules/company-files/lib/upload-sniff";
import { COMPANY_FILES_PERMS } from "@/modules/company-files/permissions";
import { MAX_FILE_MB } from "@/modules/company-files/constants";
import { checkOrgQuota, toGB } from "@/modules/company-files/lib/quota";

import { logErrorRef } from "@/lib/error-ref";
import { fileTooLargeMessage } from "@/lib/file-limits";
/**
 * อัปโหลดไฟล์ของโมดูล "ไฟล์บริษัท" — เก็บผ่านชั้นเก็บไฟล์กลางเดียวกับ
 * report-task/chat/maintenance (apps/web/lib/storage) คนละ prefix
 * (`<orgId>/company-files`) ไม่ปนกับไฟล์โมดูลอื่น
 *
 * แค่เก็บไบต์ + คืน storageKey/ขนาด/ชนิดที่ตรวจจริงแล้ว — ไม่สร้างแถวในฐานข้อมูล
 * ที่นี่ (นั่นเป็นหน้าที่ของ createFile()/addFileVersion() ใน data/files.ts
 * ซึ่งเรียกหลังอัปโหลดสำเร็จ) เพื่อให้จุดเดียวเท่านั้นที่เขียนแถว CompanyFile/
 * CompanyFileVersion — กันแถวกำพร้าถ้าอัปโหลดสำเร็จแต่บันทึกฐานข้อมูลพัง
 */
export const dynamic = "force-dynamic";

const MIME_TO_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "application/pdf": "pdf",
  "text/plain": "txt",
  "application/zip": "zip",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.ms-excel": "xls",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "application/vnd.ms-powerpoint": "ppt",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
};

const MAX_BYTES = MAX_FILE_MB * 1024 * 1024;

export async function POST(request: Request) {
  try {
    const session = await requireOrg();
    if (!hasPermission(session, COMPANY_FILES_PERMS.upload)) {
      return Response.json({ error: "ไม่มีสิทธิ์อัปโหลดไฟล์" }, { status: 403 });
    }

    const form = await request.formData().catch(() => null);
    const file = form?.get("file");
    const originalName = typeof form?.get("name") === "string" ? String(form.get("name")) : null;
    if (!(file instanceof File)) {
      return Response.json({ error: "ต้องแนบไฟล์" }, { status: 400 });
    }
    if (file.size > MAX_BYTES) {
      return Response.json({ error: fileTooLargeMessage({ name: originalName ?? file.name, size: file.size }, MAX_BYTES) }, { status: 413 });
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    // ชนิดที่รู้จัก: เนื้อไฟล์ต้องตรงกับที่แจ้ง · ชนิดอื่น (CAD, Photoshop ฯลฯ) รับได้แบบดาวน์โหลดอย่างเดียว
    const claimedKnown = !!MIME_TO_EXT[file.type];
    const detected = sniffCompanyFileMime(bytes, file.type);
    const detectedExt = detected ? MIME_TO_EXT[detected] : null;
    if (claimedKnown && !detectedExt) {
      return Response.json({ error: "เนื้อไฟล์ไม่ตรงกับชนิดที่แจ้ง" }, { status: 400 });
    }
    let sniffed: string;
    let ext: string;
    // .ods/.odt/.heic ฯลฯ ที่เปลือกเหมือน zip/mp4 — เก็บตามนามสกุลจริง (lib/upload-file-kind.ts)
    const container = containerFormatExt(originalName ?? file.name, detected, bytes);
    if (container) {
      sniffed = "application/octet-stream";
      ext = container;
    } else if (detected && detectedExt) {
      sniffed = detected;
      ext = detectedExt;
    } else {
      const generic = genericUploadExt(originalName ?? file.name);
      if ("error" in generic) return Response.json({ error: generic.error }, { status: 415 });
      sniffed = "application/octet-stream";
      ext = generic.ext;
    }
    if (bytes.byteLength > MAX_BYTES) {
      return Response.json({ error: fileTooLargeMessage({ name: originalName ?? file.name, size: bytes.byteLength }, MAX_BYTES) }, { status: 413 });
    }

    // เพดานความจุต่อบริษัท (safety ceiling) — กันค่า storage วิ่งหนี
    const quota = await checkOrgQuota(session.orgId, bytes.byteLength);
    if (!quota.ok) {
      return Response.json(
        {
          error: `ความจุไฟล์ของบริษัทเต็ม (ใช้ไป ${toGB(quota.used)}GB จาก ${toGB(quota.limit)}GB) — ลบไฟล์เก่าหรืออัปเกรดแพ็กเกจเพื่อเพิ่มพื้นที่`,
        },
        { status: 413 }
      );
    }

    const url = await putFile(
      `${session.orgId}/company-files`,
      new File([bytes], `${randomUUID()}.${ext}`, { type: sniffed }),
      { ext }
    );
    // รูปหน้าแรก — หน้าเว็บหาเจอจาก URL ไฟล์เอง (lib/doc-thumb.ts)
    await storeDocThumbnail(url, bytes, ext);

    return Response.json({
      url,
      mimeType: sniffed,
      size: bytes.byteLength,
      name: originalName || file.name || `ไฟล์.${ext}`,
    });
  } catch (err) {
    const ref = logErrorRef("company-files/uploads", err);
    return Response.json({ error: `อัปโหลดไม่สำเร็จ ลองใหม่อีกครั้ง — ถ้ายังไม่ได้ แจ้งผู้ดูแลพร้อมรหัส ${ref}` }, { status: 500 });
  }
}
