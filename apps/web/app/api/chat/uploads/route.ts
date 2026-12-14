import { randomUUID } from "node:crypto";
import { containerFormatExt, genericUploadExt } from "@/lib/upload-file-kind";

import { prisma } from "@smartboss/database";
import { rateLimit } from "@smartboss/auth/ratelimit";

import { putFile, heicToJpeg } from "@/lib/storage";
import { sniffMime } from "@/modules/report_task/lib/upload-sniff";
import { storeDocThumbnail } from "@/modules/report_task/lib/thumbnail/store-doc-thumbnail";
import { checkOrgQuota, toGB } from "@/modules/company-files/lib/quota";
import { chatActor, chatErrorResponse } from "@/modules/chat/data/route-helpers";
import type { ChatAttachmentKind } from "@/modules/chat/types";

import { fileTooLargeMessage } from "@/lib/file-limits";
/**
 * อัปโหลดไฟล์แนบของแชท — รูปถูกย่อในเครื่องก่อนส่งแล้ว (lib/image-compress.ts)
 * จึงปกติเหลือไม่กี่ร้อย KB ส่วนรูปย่อ (thumbnail) ก็อัปผ่านทางนี้เป็นอีกไฟล์
 *
 * ด่านตรวจ: สนิฟฟ์เนื้อไฟล์จริงแทนเชื่อ file.type, ตั้งชื่อไฟล์ใหม่จากนามสกุลที่ตรวจได้,
 * เช็คเพดานพื้นที่ของบริษัท (คลังไฟล์ + แชทรวมกัน), จำกัดจำนวนครั้งต่อคน
 * ทุกไฟล์ลงแถว chat.files — ใช้นับพื้นที่ และตรวจตอนส่งข้อความว่าไฟล์เป็นของบริษัทนี้จริง
 *
 * ขนาดสูงสุด 25MB ตามเพดาน request ของ Caddy (deploy/Caddyfile)
 */
export const dynamic = "force-dynamic";

const MB = 1024 * 1024;

const ALLOWED: Record<string, { ext: string; kind: ChatAttachmentKind; max: number }> = {
  "image/jpeg": { ext: "jpg", kind: "image", max: 10 * MB },
  "image/png": { ext: "png", kind: "image", max: 10 * MB },
  "image/webp": { ext: "webp", kind: "image", max: 10 * MB },
  "image/gif": { ext: "gif", kind: "image", max: 10 * MB },
  "application/pdf": { ext: "pdf", kind: "file", max: 25 * MB },
  "text/plain": { ext: "txt", kind: "file", max: 5 * MB },
  "text/csv": { ext: "csv", kind: "file", max: 10 * MB },
  "application/zip": { ext: "zip", kind: "file", max: 25 * MB },
  "application/msword": { ext: "doc", kind: "file", max: 25 * MB },
  "application/vnd.ms-excel": { ext: "xls", kind: "file", max: 25 * MB },
  "application/vnd.ms-powerpoint": { ext: "ppt", kind: "file", max: 25 * MB },
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": { ext: "docx", kind: "file", max: 25 * MB },
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": { ext: "xlsx", kind: "file", max: 25 * MB },
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": { ext: "pptx", kind: "file", max: 25 * MB },
  "video/mp4": { ext: "mp4", kind: "video", max: 25 * MB },
  "video/webm": { ext: "webm", kind: "video", max: 25 * MB },
};

/** ข้อความเสียงจาก MediaRecorder: Chrome = webm, Safari = mp4 — เนื้อไฟล์สนิฟฟ์ได้เป็น
 * video/* (คอนเทนเนอร์เดียวกัน) จึงแยกด้วยชนิดที่เครื่องบอกมาว่าเป็น audio/* */
const AUDIO_CONTAINER: Record<string, { ext: string; mime: string }> = {
  "video/webm": { ext: "webm", mime: "audio/webm" },
  "video/mp4": { ext: "mp4", mime: "audio/mp4" },
};
const MAX_AUDIO = 10 * MB;

export async function POST(request: Request) {
  try {
    const actor = await chatActor();
    // รูปหนึ่งรูป = 2 ครั้ง (ตัวรูป + รูปย่อ) — เดิม 60/นาที ลงอัลบั้มได้แค่ ~30 รูปก็ติด (ผู้ใช้เจอ 29/10/2569)
    // เพดานพื้นที่บริษัทยังกันการอัปเกินอยู่ · บอกเวลาที่ต้องรอ ให้หน้าอัลบั้มรอแล้วอัปต่อเอง
    const limited = await rateLimit(`chat:upload:${actor.userId}`, 300, 60);
    if (!limited.allowed) {
      return Response.json(
        { error: "อัปโหลดถี่เกินไป รอสักครู่แล้วลองใหม่", retryAfter: limited.resetSeconds },
        { status: 429, headers: { "Retry-After": String(limited.resetSeconds) } }
      );
    }

    const form = await request.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File) || file.size === 0) return Response.json({ error: "ต้องแนบไฟล์" }, { status: 400 });
    if (file.size > 25 * MB) return Response.json({ error: fileTooLargeMessage(file, 25 * MB) }, { status: 413 });

    const quota = await checkOrgQuota(actor.orgId, file.size);
    if (!quota.ok) {
      return Response.json(
        { error: `พื้นที่เก็บไฟล์ของบริษัทเต็มแล้ว (ใช้ไป ${toGB(quota.used)} จาก ${toGB(quota.limit)} GB) ติดต่อผู้ดูแลเพื่อเพิ่มพื้นที่` },
        { status: 413 }
      );
    }

    let bytes: Uint8Array<ArrayBuffer> = new Uint8Array(await file.arrayBuffer());
    let fileName = file.name;
    const claimedAudio = file.type.startsWith("audio/");
    const sniffed = sniffMime(bytes, file.type);
    let meta: { ext: string; kind: ChatAttachmentKind; max: number; mime: string };
    // .ods/.odt/.heic ฯลฯ ที่เปลือกเหมือน zip/mp4 — เก็บตามนามสกุลจริง (lib/upload-file-kind.ts)
    let container = claimedAudio ? null : containerFormatExt(file.name, sniffed, bytes);
    // รูป .heic จาก iPhone: แปลงเป็น JPEG ตั้งแต่ตอนรับ จะได้ขึ้นเป็น "รูป" ในแชท ไม่ใช่ไฟล์แนบที่เปิดดูไม่ได้
    const photo = container === "heic" || container === "heif" ? await heicToJpeg(Buffer.from(bytes)) : null;
    if (photo) {
      bytes = new Uint8Array(photo);
      fileName = file.name.replace(/\.(heic|heif)$/i, ".jpg");
      container = null;
    }
    if (photo) {
      meta = { ...ALLOWED["image/jpeg"]!, mime: "image/jpeg" };
    } else if (container) {
      meta = { ext: container, kind: "file", max: 25 * MB, mime: "application/octet-stream" };
    } else if (claimedAudio && sniffed && AUDIO_CONTAINER[sniffed]) {
      meta = { ...AUDIO_CONTAINER[sniffed]!, kind: "audio", max: MAX_AUDIO };
    } else if (sniffed && ALLOWED[sniffed]) {
      meta = { ...ALLOWED[sniffed]!, mime: sniffed };
    } else {
      // ไฟล์ชนิดอื่น (CAD, Photoshop, rar ฯลฯ) รับได้แบบดาวน์โหลดอย่างเดียว — ดู lib/upload-file-kind.ts
      const generic = genericUploadExt(file.name, { allowHtml: true });
      if ("error" in generic) return Response.json({ error: generic.error }, { status: 415 });
      const html = generic.ext === "html" || generic.ext === "htm";
      meta = { ext: generic.ext, kind: "file", max: 25 * MB, mime: html ? "text/html" : "application/octet-stream" };
    }
    if (bytes.byteLength > meta.max) {
      return Response.json({ error: fileTooLargeMessage({ name: file.name, size: bytes.byteLength }, meta.max) }, { status: 413 });
    }

    const url = await putFile(`${actor.orgId}/chat`, new File([bytes], `${randomUUID()}.${meta.ext}`, { type: meta.mime }), {
      ext: meta.ext,
    });
    await prisma.chatFile.create({
      data: { orgId: actor.orgId, uploadedById: actor.userId, url, size: bytes.byteLength, mime: meta.mime, kind: meta.kind },
    });
    // รูปหน้าแรกของเอกสาร — หน้าแชทหาเจอจาก URL ไฟล์เอง (lib/doc-thumb.ts) ไม่ต้องส่งกลับ
    if (meta.kind === "file") await storeDocThumbnail(url, bytes, meta.ext);

    return Response.json({
      url,
      mime: meta.mime,
      size: bytes.byteLength,
      name: fileName.slice(0, 200) || `ไฟล์.${meta.ext}`,
      kind: meta.kind,
    });
  } catch (err) {
    return chatErrorResponse(err, "uploads");
  }
}
