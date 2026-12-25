import { NextResponse } from "next/server";
import { getSession } from "@smartboss/auth";
import { canServeOwnedFileKey } from "@/lib/file-access";
import { canServeLegacyMaintenanceKey, isPlainFileKey } from "@/lib/legacy-file-owner";
import {
  getSignedFileUrl,
  readStoredFile,
} from "@/modules/maintenance/lib/storage";
import { htmlFileHeaders } from "@/lib/html-file-headers";
import { signedUrlCacheSeconds } from "@/lib/storage";

export const runtime = "nodejs";

/**
 * เสิร์ฟไฟล์แนบของทุกโมดูล (รายงาน/แชท/ไฟล์บริษัท/งานซ่อม ฯลฯ)
 * ไฟล์เหล่านี้เป็นข้อมูลของบริษัท — **ต้อง login + ต้องเป็นไฟล์ของบริษัทตัวเองเท่านั้น**
 *
 * ⚠ Multi-tenant: storageKey ทุกไฟล์ (ยกเว้น maintenance รุ่นเก่า ดูด้านล่าง)
 * ขึ้นต้นด้วย `<orgId>/...` (ดู putFile ใน lib/storage + ทุก upload route) จึงกันการ
 * ข้ามบริษัทได้ด้วยการบังคับว่า segment แรกของ key ต้องตรงกับ orgId ของ session
 * แค่ login อย่างเดียวไม่พอ ไม่งั้นผู้ใช้บริษัทอื่นที่ได้ URL ไฟล์ (หลุด/แชร์ผิด) จะ
 * โหลดไฟล์ของบริษัทเราได้ และคนในบริษัทเดียวกันที่ไม่ได้อยู่ในห้องก็ยังเปิดไฟล์ห้อง
 * นั้นด้วย URL ตรง ๆ ไม่ได้ (คลังไฟล์กลางจะไม่รั่วผ่านทางนี้)
 *
 * ลิงก์แชร์สาธารณะไม่ได้ผ่าน route นี้ — ใช้ /api/company-files/share/[token] ที่มี
 * การตรวจสิทธิ์/รหัสผ่านของตัวเอง จึงไม่กระทบ
 *
 * โหมด object storage: 302 ไป presigned URL (หมดอายุสั้น) ให้ browser โหลดตรง
 */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ key: string[] }> }
) {
  const session = await getSession();
  if (!session) return new NextResponse("Unauthorized", { status: 401 });

  const { key } = await params;
  const joined = key.join("/");
  const url = new URL(_req.url);
  // มาจากปุ่ม "ดาวน์โหลด" โดยเฉพาะ (report-image-lightbox.tsx) — ต่างจากการกด
  // เปิดดูเฉย ๆ ที่อยากให้ browser render ในหน้าเลย (PDF ทำได้) ไม่ใช่บังคับ
  // save-as ทุกครั้ง ชื่อไฟล์มาจาก client เพราะฝั่งนี้เก็บแต่ key สุ่ม ไม่รู้ชื่อจริง
  const downloadFileName = url.searchParams.get("download") || undefined;
  // เปิดดูในหน้า (ตัวดู PDF ใน lightbox) แต่บอกชื่อจริงไปด้วย — กดบันทึกจากตัวดูจะได้ชื่อไฟล์
  // เดิมของคนอัปโหลด ไม่ใช่ชื่อสุ่มของที่เก็บ
  const inlineFileName = url.searchParams.get("name") || undefined;

  // กัน path traversal · key ว่าง · ชื่ออื่นของไฟล์เดียวกัน ("a//b", "a/./b") ที่หลุดการเช็คสิทธิ์
  if (!isPlainFileKey(joined)) {
    return new NextResponse("Bad request", { status: 400 });
  }

  const firstSegment = joined.split("/")[0];
  const ownedByOrg = !!session.orgId && firstSegment === session.orgId;

  /*
   * ไฟล์ maintenance ที่อัปโหลด "ก่อน" เพิ่ม orgId prefix — key ไม่บอกว่าเป็นของบริษัทไหน
   * จึงดูจากรายการที่อ้างถึงไฟล์แทน (lib/legacy-file-owner.ts) · ย้าย key เก่าครบเมื่อไหร่ค่อยลบทางนี้
   */
  const legacyMaintenance = joined.startsWith("maintenance/");

  if (!ownedByOrg && !legacyMaintenance) {
    return new NextResponse("Forbidden", { status: 403 });
  }

  if (legacyMaintenance && !(await canServeLegacyMaintenanceKey(session, joined))) {
    return new NextResponse("Forbidden", { status: 403 });
  }

  // ชั้นที่สอง — สิทธิ์ละเอียดกว่าระดับบริษัท (ห้อง / ใบเบิก / ใบเสร็จ) ดู lib/file-access.ts
  if (ownedByOrg && !(await canServeOwnedFileKey(session, joined))) {
    return new NextResponse("Forbidden", { status: 403 });
  }

  // รูปย่อของฟีดรายงาน (FEED_FIRST_SCREEN=1) — ผ่านการตรวจสิทธิ์ชุดเดียวกันข้างบนแล้ว · ย่อไม่ได้ = ส่งต้นฉบับตามทางปกติ
  if (url.searchParams.get("thumb") === "feed" && !downloadFileName && process.env.FEED_FIRST_SCREEN === "1" && /\.(jpe?g|png|webp)$/i.test(joined)) {
    const { feedThumb } = await import("@/lib/feed-thumb-server");
    const small = await feedThumb(joined);
    if (small) {
      return new NextResponse(new Uint8Array(small), {
        headers: { "Content-Type": "image/webp", "Cache-Control": "private, max-age=3600" },
      });
    }
  }

  /*
   * รูป .heic (iPhone) ที่เก็บไว้ก่อนระบบแปลงตอนอัปโหลด — เบราว์เซอร์คอม/Android วาดใน <img> ไม่ได้ (ขึ้นช่องว่าง)
   * ส่ง JPEG ให้แทนเฉพาะตอนถูกขอเป็น "รูป" (แปลงครั้งเดียวแล้วเก็บไว้) · ปุ่มดาวน์โหลดยังได้ไฟล์เดิม
   */
  if (/\.(heic|heif)$/i.test(joined) && !downloadFileName && _req.headers.get("sec-fetch-dest") === "image") {
    const { previewPage } = await import("@/lib/doc-preview-server");
    for (let attempt = 0; attempt < 15; attempt++) {
      const jpg = await previewPage(joined, 1);
      if (jpg === "busy") {
        // ตัวแปลงกำลังทำรูปอื่นอยู่ (หน้าเดียวมีหลายรูป) — รอคิว
        await new Promise((r) => setTimeout(r, 600));
        continue;
      }
      if (typeof jpg === "string") break; // แปลงไม่ได้ — ส่งไฟล์เดิมตามทางปกติ
      return new NextResponse(new Uint8Array(jpg), {
        headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=86400" },
      });
    }
  }

  const signedUrl = await getSignedFileUrl(joined, { downloadFileName, inlineFileName });

  /*
   * ?proxy=1 — ส่งไฟล์รูปผ่านเซิร์ฟเวอร์นี้เอง แทนการเด้งไปโดเมนไฟล์ ใช้ตอนกด "แก้ไข/วาด"
   * บนรูปที่ส่งไปแล้ว (lib/annotate) — รูปจากโดเมนอื่นวาดลง canvas แล้วส่งออกไม่ได้
   * (เบราว์เซอร์กันข้อมูลข้ามโดเมน) ดูรูปปกติยังเด้งไป presigned URL เหมือนเดิม ไม่เปลืองเครื่อง
   * จำกัดแค่ไฟล์รูป ≤ 25MB
   */
  if (signedUrl && url.searchParams.get("proxy") === "1") {
    const upstream = await fetch(signedUrl).catch(() => null);
    const type = upstream?.headers.get("content-type") ?? "";
    const size = Number(upstream?.headers.get("content-length") ?? 0);
    if (!upstream?.ok || !type.startsWith("image/") || size > 25 * 1024 * 1024) {
      return new NextResponse("Not an editable image", { status: 415 });
    }
    return new NextResponse(upstream.body, { headers: { "Content-Type": type, "Cache-Control": "private, no-store" } });
  }

  if (signedUrl) {
    return NextResponse.redirect(signedUrl, {
      status: 302,
      // private = ห้าม CDN/proxy ร่วมกันแคช (response นี้ผ่าน auth มาแล้ว)
      // อายุ cache = เวลาที่เหลือจนลิงก์ S3 เปลี่ยน (ดู signedUrlCacheSeconds) —
      // เดิม 60 วิ ทำให้เปิดหน้าซ้ำ/สลับกลับมาเกิน 1 นาที รูปทุกใบต้องวิ่งมาที่
      // server ใหม่หมด ทั้งที่ลิงก์ปลายทางยังเป็นอันเดิมทั้งชั่วโมง
      headers: { "Cache-Control": `private, max-age=${Math.max(60, signedUrlCacheSeconds())}` },
    });
  }

  const result = await readStoredFile(joined);
  if (!result) return new NextResponse("Not found", { status: 404 });
  return new NextResponse(new Uint8Array(result.data), {
    headers: {
      "Content-Type": result.contentType,
      ...htmlFileHeaders(result.contentType),
      "Cache-Control": "private, max-age=31536000, immutable",
      ...(downloadFileName
        ? { "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(downloadFileName)}` }
        : inlineFileName
          ? { "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(inlineFileName)}` }
          : {}),
    },
  });
}
