import "server-only";
import { randomBytes } from "node:crypto";
import { docThumbKey, isDocFileKey } from "@/lib/doc-thumb";
import { toWebp } from "./to-webp";
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  DeleteObjectCommand,
  ListObjectsV2Command,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

/**
 * Storage abstraction — เลือก backend จาก env อัตโนมัติ
 *   - ตั้ง S3_BUCKET + S3_ACCESS_KEY_ID + S3_SECRET_ACCESS_KEY → object storage
 *     (Cloudflare R2 / AWS S3 / MinIO / Supabase Storage — S3-compatible ทุกตัว)
 *   - ไม่ตั้ง → local disk (dev). Vercel เขียน disk ไม่ได้ prod จึง **ต้อง** ตั้ง S3_*
 *
 * ทุก backend คืน URL รูปแบบเดียวกัน `/api/files/<key>` เพื่อให้แถวใน DB
 * ไม่ผูกกับ backend — ย้าย backend แล้วข้อมูลเดิมยังใช้ได้
 * route นั้นเช็ค session ก่อนแล้วค่อย 302 ไป presigned URL (ดู app/api/files)
 *
 * ⚠ อยู่ที่ apps/web/lib/ ไม่ใช่ใต้ modules/<โมดูล>/ โดยตั้งใจ — สามโมดูลใช้ร่วมกัน
 * (maintenance · report_task · chat) ถ้าไปวางใต้โมดูลใดโมดูลหนึ่งจะกลายเป็น
 * โมดูลอ้างของกันเอง ซึ่งผิดสัญญาโมดูลที่วางไว้
 *
 * ⚠ โค้ดฝั่ง local disk อยู่คนละไฟล์และโหลดแบบ dynamic — ดูเหตุผลใน local-disk.ts
 */

const S3_BUCKET = process.env.S3_BUCKET;
const S3_ENDPOINT = process.env.S3_ENDPOINT; // R2: https://<account_id>.r2.cloudflarestorage.com
const S3_REGION = process.env.S3_REGION || "auto"; // R2 ใช้ "auto"
const S3_ACCESS_KEY_ID = process.env.S3_ACCESS_KEY_ID;
const S3_SECRET_ACCESS_KEY = process.env.S3_SECRET_ACCESS_KEY;

/**
 * presigned URL เซ็นแบบ "ช่วงเวลาคงที่" แทนเวลาปัจจุบัน — ลายเซ็นมีเวลาที่เซ็นฝังอยู่
 * ถ้าเซ็นด้วย "ตอนนี้" ลิงก์จะไม่ซ้ำกันเลยทุกครั้งที่ขอ เบราว์เซอร์เลยมองว่าเป็นรูปใหม่
 * แล้วโหลดจาก S3 ใหม่หมดทุกครั้งที่เปิด/สลับหน้า ("รูปโหลดมาแสดงช้าจัง")
 * เซ็นด้วยต้นชั่วโมงแทน ⇒ ลิงก์เดิมทั้งชั่วโมง ⇒ cache ของเบราว์เซอร์ใช้ได้
 *
 * อายุลิงก์ = ช่วง + ส่วนเผื่อ ⇒ ไม่ว่าจะขอตอนไหนของช่วง ลิงก์ยังเหลืออายุ
 * อย่างน้อยเท่าส่วนเผื่อ (เท่ากับอายุ 5 นาทีเดิม) ส่วนลิงก์ที่หลุดออกไปใช้ได้นานสุด
 * ~1 ชม. 5 นาที แทน 5 นาที — ยังต้องผ่าน /api/files (login + ตรวจบริษัท) ก่อนถึงจะได้ลิงก์
 */
const SIGNED_URL_WINDOW_SECONDS = 3600;
const SIGNED_URL_GRACE_SECONDS = 300;

function signedUrlWindowStart(nowMs = Date.now()): number {
  const windowMs = SIGNED_URL_WINDOW_SECONDS * 1000;
  return Math.floor(nowMs / windowMs) * windowMs;
}

/** วินาทีที่เหลือก่อนขึ้นช่วงใหม่ (ลิงก์จะเปลี่ยน) — ให้ /api/files ใช้เป็นอายุ cache
 * ของ redirect เพื่อให้ทั้งช่วงเบราว์เซอร์ไม่ต้องวิ่งกลับมาถามเซิร์ฟเวอร์ซ้ำ */
export function signedUrlCacheSeconds(nowMs = Date.now()): number {
  const end = signedUrlWindowStart(nowMs) + SIGNED_URL_WINDOW_SECONDS * 1000;
  return Math.max(0, Math.floor((end - nowMs) / 1000));
}

const IMG_EXT = new Set(["jpg", "jpeg", "png", "webp", "heic", "gif"]);

/** prod ใช้ object storage หรือไม่ */
export function isRemoteStorage(): boolean {
  return Boolean(S3_BUCKET && S3_ACCESS_KEY_ID && S3_SECRET_ACCESS_KEY);
}

/**
 * โหลดโหมด local disk ตอนใช้จริงเท่านั้น — production (ตั้ง S3_* ไว้) ไม่เคยเรียก
 *
 * ⚠ **ห้ามใส่ turbopackIgnore ตรงนี้** ถึงแม้จะลดขนาด NFT ได้ครึ่งหนึ่งก็ตาม
 * ลองมาแล้ว: รายชื่อไฟล์ต่อ route ลดจาก 982 เหลือ 484 และคำเตือนหายหมด
 * แต่ Turbopack จะไม่ emit ./local-disk ออกมาเลย เหลือแต่ import() ลอย ๆ ใน
 * chunk ที่ resolve ไม่เจอ ⇒ โหมด local disk (ซึ่งคือเครื่อง dev ทุกเครื่อง) พัง
 * โดยที่ readStoredFile กับ deleteFile กลืน error ไว้ใน try/catch ⇒ รูปหาย 404
 * เงียบ ๆ หาสาเหตุไม่เจอ
 */
function localDisk() {
  return import("./local-disk");
}

let s3: S3Client | null = null;

function getS3(): S3Client {
  if (s3) return s3;
  s3 = new S3Client({
    region: S3_REGION,
    // AWS S3 แท้ ๆ ไม่ต้องตั้ง endpoint (SDK เดาจาก region เอง)
    ...(S3_ENDPOINT ? { endpoint: S3_ENDPOINT } : {}),
    // SDK v3 default = virtual-host style (https://<bucket>.<endpoint>/<key>)
    // MinIO/R2 ต้องใช้ path-style (https://<endpoint>/<bucket>/<key>) ไม่งั้น
    // presigned URL จะชี้ไป subdomain ที่ไม่มีอยู่ → DNS ไม่รู้จัก/cert ไม่ตรง
    ...(S3_ENDPOINT ? { forcePathStyle: true } : {}),
    credentials: {
      accessKeyId: S3_ACCESS_KEY_ID as string,
      secretAccessKey: S3_SECRET_ACCESS_KEY as string,
    },
  });
  return s3;
}

function safeExt(name: string): string {
  const e = name.split(".").pop()?.toLowerCase() ?? "jpg";
  return IMG_EXT.has(e) ? e : "jpg";
}

function contentTypeFor(key: string): string {
  const ext = key.split(".").pop()?.toLowerCase() ?? "";
  switch (ext) {
    case "jpg":
    case "jpeg":
      return "image/jpeg";
    case "png":
      return "image/png";
    case "webp":
      return "image/webp";
    case "gif":
      return "image/gif";
    case "pdf":
      return "application/pdf";
    case "txt":
      return "text/plain; charset=utf-8";
    case "csv":
      return "text/csv; charset=utf-8";
    case "zip":
      return "application/zip";
    case "mp4":
    case "m4v":
      return "video/mp4";
    case "mov":
      return "video/quicktime";
    case "webm":
      return "video/webm";
    // เอกสารออฟฟิศ — ต้องมีที่นี่ให้ครบ ไม่งั้นตกไป default ด้านล่าง แล้วเปิดไม่ได้เลย
    // (เพิ่มไว้ให้โมดูลไฟล์บริษัทที่รับไฟล์พวกนี้โดยเฉพาะ)
    case "doc":
      return "application/msword";
    case "docx":
      return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    case "xls":
      return "application/vnd.ms-excel";
    case "xlsx":
      return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    case "ppt":
      return "application/vnd.ms-powerpoint";
    case "pptx":
      return "application/vnd.openxmlformats-officedocument.presentationml.presentation";
    // Opens inline (viewable in a tab, not forced to download) rather than
    // octet-stream, per explicit request — any <script> the file carries
    // does run in the viewer's browser on this origin, but that origin is
    // already login-gated and cookie-isolated from the main app (see
    // uploads/route.ts's own doc comment), and everyone with access here is
    // an already-authenticated teammate, not the public.
    case "html":
    case "htm":
      return "text/html; charset=utf-8";
    default:
      // Was "image/jpeg" — silently correct for the one extension that
      // used to fall through here (.jpg, now its own case above) but wrong
      // for anything else that reaches this branch (report-task's uploads
      // route now accepts arbitrary file types, see its own doc comment).
      // A generic download beats mislabeling some unrelated file as a JPEG.
      return "application/octet-stream";
  }
}

/** แปลงไม่ได้ = คืน null แล้วเก็บไฟล์เดิม (ยังดาวน์โหลดได้) */
// แปลงทีละรูป — ตัวแปลงกินหน่วยความจำมาก ส่งมาพร้อมกัน 10 รูปบนเครื่องจริงอาจทำเซิร์ฟเวอร์หน่วยความจำเต็ม
let heicQueue: Promise<unknown> = Promise.resolve();

/** .heic/.heif (รูปจาก iPhone) → JPEG · แปลงไม่สำเร็จคืน null (ผู้เรียกเก็บไฟล์เดิม) */
export function heicToJpeg(buf: Buffer): Promise<Buffer | null> {
  const run = heicQueue.then(() => convertHeic(buf));
  heicQueue = run.catch(() => {});
  return run;
}

async function convertHeic(buf: Buffer): Promise<Buffer | null> {
  try {
    const { default: convert } = await import("heic-convert");
    return Buffer.from(await convert({ buffer: buf, format: "JPEG", quality: 0.85 }));
  } catch (err) {
    console.error("[storage] แปลง HEIC ไม่สำเร็จ เก็บไฟล์เดิม", err);
    return null;
  }
}

/**
 * อัปโหลดไฟล์ คืน URL (/api/files/<key>)
 *
 * `opts.ext` มีไว้ให้ผู้เรียกที่ **ตรวจชนิดไฟล์จากเนื้อไฟล์จริงมาแล้ว** กำหนดนามสกุลเอง
 * — โดยปริยาย safeExt() รู้จักแต่รูปภาพ (ตอนเขียนมีแต่โมดูลซ่อมบำรุงใช้) อย่างอื่น
 * ตกเป็น .jpg หมด ซึ่งทำให้ pdf/txt/zip ถูกเสิร์ฟกลับเป็น image/jpeg แล้วเปิดไม่ได้
 * ⚠ อย่าเอา file.name จาก client มาใส่ตรง ๆ — เท่ากับให้คนอัปโหลดเลือก
 *   Content-Type ที่ปลายทางจะเสิร์ฟได้เอง
 */
export async function putFile(
  prefix: string,
  file: File,
  opts?: { ext?: string }
): Promise<string> {
  let buf: Buffer = Buffer.from(await file.arrayBuffer());
  let ext = opts?.ext ?? safeExt(file.name);
  // รูป HEIC จาก iPhone เบราว์เซอร์เปิดไม่ได้ (ผู้ใช้ 14/12/2569) → เก็บเป็น JPG · คลังไฟล์บริษัทเก็บต้นฉบับ
  if ((ext === "heic" || ext === "heif") && !prefix.includes("company-files")) {
    const jpg = await heicToJpeg(buf);
    if (jpg) {
      buf = jpg;
      ext = "jpg";
    }
  }
  const webp = await toWebp(buf, ext, prefix);
  if (webp) {
    buf = webp;
    ext = "webp";
  }
  const key = `${prefix}/${Date.now()}-${randomBytes(8).toString("hex")}.${ext}`;

  if (isRemoteStorage()) {
    await getS3().send(
      new PutObjectCommand({
        Bucket: S3_BUCKET,
        Key: key,
        Body: buf,
        ContentType: contentTypeFor(key),
      })
    );
  } else {
    await (await localDisk()).writeLocal(key, buf);
  }

  return `/api/files/${key}`;
}

/** อัปโหลดหลายไฟล์ (ข้ามไฟล์ว่าง) */
export async function putFiles(prefix: string, files: File[]): Promise<string[]> {
  const urls: string[] = [];
  for (const f of files) {
    if (!f || typeof f.arrayBuffer !== "function" || f.size === 0) continue;
    urls.push(await putFile(prefix, f));
  }
  return urls;
}

/**
 * presigned URL สำหรับดาวน์โหลดตรงจาก object storage (หมดอายุใน 5 นาที)
 * คืน null เมื่อรันโหมด local disk — ผู้เรียกต้อง fallback ไป readStoredFile
 */
export async function getSignedFileUrl(
  key: string,
  opts?: { downloadFileName?: string; inlineFileName?: string }
): Promise<string | null> {
  if (!isRemoteStorage()) return null;
  return getSignedUrl(
    getS3(),
    new GetObjectCommand({
      Bucket: S3_BUCKET,
      Key: key,
      // ตั้งเฉพาะตอนกด "ดาวน์โหลด" จริง ๆ (ดู /api/files) — ไม่งั้น browser จะ
      // บังคับ save-as ทุกครั้งที่กดดูไฟล์ แม้แต่ PDF ที่โชว์แบบฝังในหน้าได้เลย
      ...(opts?.downloadFileName
        ? { ResponseContentDisposition: `attachment; filename*=UTF-8''${encodeURIComponent(opts.downloadFileName)}` }
        : opts?.inlineFileName
          ? // เปิดดูในหน้าเหมือนเดิม แค่บอกชื่อจริง — key ในที่เก็บเป็นชื่อสุ่ม ตัวดู PDF
            // ของเบราว์เซอร์จะเอาชื่อสุ่มนั้นไปตั้งตอนกดบันทึกถ้าไม่บอก
            { ResponseContentDisposition: `inline; filename*=UTF-8''${encodeURIComponent(opts.inlineFileName)}` }
          : {}),
    }),
    {
      signingDate: new Date(signedUrlWindowStart()),
      expiresIn: SIGNED_URL_WINDOW_SECONDS + SIGNED_URL_GRACE_SECONDS,
    }
  );
}

/**
 * ลบไฟล์ที่ไม่มีใครอ้างถึงแล้ว — รับได้ทั้ง key ล้วนและ URL `/api/files/<key>`
 *
 * **ไม่โยน error เมื่อลบไม่ได้** โดยตั้งใจ: ผู้เรียกมักลบไฟล์หลังลบแถวในฐานข้อมูล
 * สำเร็จแล้ว ถ้าปล่อยให้ล้มตรงนี้ ผู้ใช้จะเห็น error ทั้งที่สิ่งที่เขาสั่ง (ลบคอมเมนต์)
 * ทำสำเร็จไปแล้ว · ผลเสียของไฟล์ค้างคือเปลืองพื้นที่ ซึ่งเบากว่าการทำให้ผู้ใช้สับสน
 *
 * @returns true = ลบแล้ว · false = ลบไม่ได้ (ไฟล์ค้างอยู่ ไม่มีผลกับข้อมูล)
 */
export async function deleteFile(urlOrKey: string): Promise<boolean> {
  const key = urlOrKey.replace(/^\/api\/files\//, "");
  if (!key || key.includes("..")) return false;

  // รูปหน้าแรกของเอกสาร (lib/doc-thumb.ts) ต้องหายตามไฟล์ — ไฟล์หมดอายุ/ถูกลบแล้ว
  // เนื้อหาหน้าแรกต้องไม่ค้างอยู่ · ลบไม่ได้ไม่กระทบผลของไฟล์หลัก
  if (isDocFileKey(key)) await deleteFile(docThumbKey(key)).catch(() => false);

  try {
    if (isRemoteStorage()) {
      await getS3().send(
        new DeleteObjectCommand({ Bucket: S3_BUCKET, Key: key })
      );
      return true;
    }
    return await (await localDisk()).deleteLocal(key);
  } catch {
    return false;
  }
}

/** ลบหลายไฟล์ — คืนจำนวนที่ลบสำเร็จ */
export async function deleteFiles(urlsOrKeys: string[]): Promise<number> {
  let n = 0;
  for (const u of urlsOrKeys) if (await deleteFile(u)) n++;
  return n;
}

/** อ่านไฟล์จาก local disk (โหมด dev เท่านั้น) */
export async function readStoredFile(
  key: string
): Promise<{ data: Buffer; contentType: string } | null> {
  try {
    const data = await (await localDisk()).readLocal(key);
    if (!data) return null;
    return { data, contentType: contentTypeFor(key) };
  } catch {
    return null;
  }
}

/** มีไฟล์ key นี้ในที่เก็บไหม (ทั้ง S3 และดิสก์) */
export async function storedFileExists(key: string): Promise<boolean> {
  if (isRemoteStorage()) {
    try {
      await getS3().send(new HeadObjectCommand({ Bucket: S3_BUCKET, Key: key }));
      return true;
    } catch {
      return false;
    }
  }
  return (await readStoredFile(key)) !== null;
}

/** อ่านเนื้อไฟล์ฝั่งเซิร์ฟเวอร์ (ทั้ง S3 และดิสก์) — ไม่มีไฟล์/อ่านไม่ได้ = null */
export async function readStoredBytes(key: string): Promise<Uint8Array | null> {
  if (!isRemoteStorage()) {
    const local = await readStoredFile(key);
    return local ? new Uint8Array(local.data) : null;
  }
  try {
    const res = await getS3().send(new GetObjectCommand({ Bucket: S3_BUCKET, Key: key }));
    return (await res.Body?.transformToByteArray()) ?? null;
  } catch {
    return null;
  }
}

/** เขียนไฟล์ลง key ที่ผู้เรียกกำหนดเอง (ต่างจาก putFile ที่สุ่ม key ให้) */
export async function putStoredFileAtKey(key: string, data: Buffer): Promise<void> {
  if (isRemoteStorage()) {
    await getS3().send(
      new PutObjectCommand({ Bucket: S3_BUCKET, Key: key, Body: data, ContentType: contentTypeFor(key) })
    );
    return;
  }
  await (await localDisk()).writeLocal(key, data);
}

export interface StoredObject {
  /** key ใน storage (ไม่มี /api/files/ นำหน้า) */
  key: string;
  size: number;
  lastModified: Date | null;
}

/**
 * ไฟล์ทั้งหมดใต้ prefix (เช่น `<orgId>/`) พร้อมขนาด — นับพื้นที่ตามระบบในหน้า admin/storage
 * อ่านอย่างเดียว ไล่ทีละ 1,000 รายการจนครบ (S3 ListObjectsV2)
 */
export async function listStoredFiles(prefix: string): Promise<StoredObject[]> {
  if (!prefix || prefix.includes("..")) return [];
  if (!isRemoteStorage()) {
    return (await localDisk()).listLocal(prefix);
  }
  const out: StoredObject[] = [];
  let token: string | undefined;
  do {
    const res = await getS3().send(
      new ListObjectsV2Command({ Bucket: S3_BUCKET, Prefix: prefix, ContinuationToken: token })
    );
    for (const o of res.Contents ?? []) {
      if (o.Key) out.push({ key: o.Key, size: o.Size ?? 0, lastModified: o.LastModified ?? null });
    }
    token = res.IsTruncated ? res.NextContinuationToken : undefined;
  } while (token);
  return out;
}
