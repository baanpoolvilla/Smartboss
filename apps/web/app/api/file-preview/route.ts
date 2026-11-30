import { getSession } from "@smartboss/auth";

import { canServeOwnedFileKey } from "@/lib/file-access";
import { readStoredBytes } from "@/lib/storage";
import {
  ARCHIVE_EXTS,
  extOfName,
  MAX_PREVIEW_PAGES,
  MAX_RAW_PREVIEW,
  MAX_TEXT_PREVIEW,
  PAGE_EXTS,
  RAW_EXTS,
  TEXT_EXTS,
  VIDEO_EXTS,
} from "@/lib/doc-preview";
import { listArchive, previewInfo, previewPage, previewVideo, type PreviewFail } from "@/lib/doc-preview-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * หน้าดูไฟล์ในแอป (lib/doc-preview.ts) — ?file=/api/files/... และอย่างใดอย่างหนึ่ง:
 *   &info=1   → { pages, total } ของ PDF/Office
 *   &page=N   → รูป PNG หน้า N
 *   &text=1   → เนื้อไฟล์ .txt/.csv/.html (ข้อความล้วน — หน้าเว็บเอา HTML ไปใส่กรอบแยก)
 *   &raw=1    → เนื้อไฟล์ 3D / Photoshop / Excel / dxf / อีเมล ให้หน้าเว็บอ่านเอง (โดเมนเดียวกับแอป ไม่ติดสิทธิ์ข้ามโดเมน)
 *   &list=1   → รายชื่อไฟล์ใน zip / rar / 7z / tar / gz
 *   &video=1  → วิดีโอที่แปลงเป็น MP4 ให้เบราว์เซอร์เล่นได้ (HEVC จาก iPhone ฯลฯ) รองรับ Range ให้กรอได้
 *
 * สิทธิ์เท่ากับไฟล์ต้นทางใน /api/files (lib/file-access.ts) — เช็คก่อนอ่าน/แปลงไฟล์เสมอ
 */

function fail(reason: PreviewFail): Response {
  const status = reason === "missing" ? 404 : reason === "busy" ? 503 : 501;
  return Response.json({ error: reason }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function GET(request: Request) {
  const session = await getSession();
  if (!session?.orgId) return new Response("Unauthorized", { status: 401 });

  const q = new URL(request.url).searchParams;
  const file = q.get("file") ?? "";
  const key = file.replace(/^\/api\/files\//, "");
  // ไฟล์ของบริษัทตัวเองทุกโมดูล — กติกาเดียวกับ /api/files (ชั้นละเอียดอยู่ใน canServeOwnedFileKey)
  if (key === file || key.includes("..") || !key.startsWith(`${session.orgId}/`)) {
    return new Response("Bad request", { status: 400 });
  }
  if (!(await canServeOwnedFileKey(session, key))) return new Response("Forbidden", { status: 403 });
  const ext = extOfName(key);

  if (q.get("text") === "1") {
    if (!TEXT_EXTS.has(ext)) return new Response("Bad request", { status: 400 });
    const bytes = await readStoredBytes(key);
    if (!bytes) return fail("missing");
    const truncated = bytes.byteLength > MAX_TEXT_PREVIEW;
    const text = new TextDecoder("utf-8").decode(truncated ? bytes.subarray(0, MAX_TEXT_PREVIEW) : bytes);
    // text/plain + nosniff: เปิด URL นี้ตรง ๆ ก็ไม่ถูกเรนเดอร์เป็นหน้าเว็บบนโดเมนแอป
    return new Response(text, {
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "sandbox",
        "X-Preview-Truncated": truncated ? "1" : "0",
        "Cache-Control": "private, max-age=3600",
      },
    });
  }

  if (q.get("raw") === "1") {
    if (!RAW_EXTS.has(ext)) return new Response("Bad request", { status: 400 });
    const bytes = await readStoredBytes(key);
    if (!bytes) return fail("missing");
    if (bytes.byteLength > MAX_RAW_PREVIEW) return fail("unavailable");
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Disposition": "attachment",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "sandbox",
        "Cache-Control": "private, max-age=3600",
      },
    });
  }

  if (q.get("list") === "1") {
    if (!ARCHIVE_EXTS.has(ext)) return new Response("Bad request", { status: 400 });
    const listing = await listArchive(key);
    if (typeof listing === "string") return fail(listing);
    return Response.json(listing, { headers: { "Cache-Control": "private, max-age=3600" } });
  }

  if (q.get("video") === "1") {
    if (!VIDEO_EXTS.has(ext)) return new Response("Bad request", { status: 400 });
    const mp4 = await previewVideo(key);
    if (typeof mp4 === "string") return fail(mp4);
    return rangeResponse(request, mp4, "video/mp4");
  }

  if (!PAGE_EXTS.has(ext)) return new Response("Bad request", { status: 400 });

  if (q.get("info") === "1") {
    const info = await previewInfo(key);
    if (typeof info === "string") return fail(info);
    return Response.json(info, { headers: { "Cache-Control": "private, max-age=3600" } });
  }

  const page = Number(q.get("page"));
  if (!Number.isInteger(page) || page < 1 || page > MAX_PREVIEW_PAGES) return new Response("Bad request", { status: 400 });
  const png = await previewPage(key, page);
  if (typeof png === "string") return fail(png);
  // รูป HEIC แปลงเป็น JPEG — ดูชนิดจากเนื้อไฟล์
  const type = png[0] === 0xff && png[1] === 0xd8 ? "image/jpeg" : "image/png";
  return new Response(new Uint8Array(png), {
    headers: { "Content-Type": type, "Cache-Control": "private, max-age=86400" },
  });
}

/** ส่งทั้งไฟล์หรือช่วงที่ขอ (Range) — <video> ใช้กรอไปมา */
function rangeResponse(request: Request, bytes: Uint8Array, type: string): Response {
  const total = bytes.byteLength;
  const base = { "Content-Type": type, "Accept-Ranges": "bytes", "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff" };
  const m = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get("range") ?? "");
  if (!m || (!m[1] && !m[2])) {
    return new Response(new Uint8Array(bytes), { headers: { ...base, "Content-Length": String(total) } });
  }
  let start = m[1] ? Number(m[1]) : Math.max(0, total - Number(m[2]));
  let end = m[1] && m[2] ? Number(m[2]) : total - 1;
  end = Math.min(end, total - 1);
  if (start > end || start >= total) {
    return new Response(null, { status: 416, headers: { ...base, "Content-Range": `bytes */${total}` } });
  }
  start = Math.max(0, start);
  return new Response(bytes.slice(start, end + 1), {
    status: 206,
    headers: { ...base, "Content-Length": String(end - start + 1), "Content-Range": `bytes ${start}-${end}/${total}` },
  });
}
