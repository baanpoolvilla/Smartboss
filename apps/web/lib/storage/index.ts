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
import { s3ClientConfig, s3TargetFromEnv } from "./s3-compat.mjs";
import { removeThumb } from "../thumb-disk";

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
 * ช่วงย้ายที่เก็บ (docs/storage-cloud-runbook.md): ตั้ง S3_FALLBACK_* (ที่เก็บเก่า) หรือ
 * S3_FALLBACK_LOCAL=1 (ดิสก์) — ไฟล์ที่ยังไม่มีในที่เก็บหลักจะอ่านจากที่เก่าแทน
 * ไฟล์ใหม่เขียนลงที่เก็บหลักอย่างเดียว · ลบไฟล์ = ลบทั้งสองที่ · ไม่ตั้ง = ทำงานเหมือนเดิม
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
  s3 = new S3Client(
    s3ClientConfig({
      region: S3_REGION,
      endpoint: S3_ENDPOINT,
      accessKeyId: S3_ACCESS_KEY_ID as string,
      secretAccessKey: S3_SECRET_ACCESS_KEY as string,
    })
  );
  return s3;
}

type Fallback = { kind: "s3"; client: S3Client; bucket: string } | { kind: "local" };

let fallbackMemo: Fallback | null | undefined;

/** ที่เก็บเก่าที่ยังอ่านได้ระหว่างย้าย — มีเฉพาะเมื่อที่เก็บหลักเป็น object storage */
function getFallback(): Fallback | null {
  if (fallbackMemo !== undefined) return fallbackMemo;
  if (!isRemoteStorage()) return (fallbackMemo = null);
  const target = s3TargetFromEnv(process.env, "S3_FALLBACK_");
  if (target) fallbackMemo = { kind: "s3", client: new S3Client(s3ClientConfig(target)), bucket: target.bucket };
  else fallbackMemo = process.env.S3_FALLBACK_LOCAL === "1" ? { kind: "local" } : null;
  return fallbackMemo;
}

/** key ที่ยืนยันแล้วว่าอยู่ในที่เก็บหลัก — ไม่ต้องถามซ้ำทุกครั้งที่เซ็นลิงก์ */
const inPrimary = new Set<string>();

async function headOk(client: S3Client, bucket: string | undefined, key: string): Promise<boolean> {
  try {
    await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
    return true;
  } catch {
    return false;
  }
}

async function existsInPrimary(key: string): Promise<boolean> {
  if (inPrimary.has(key)) return true;
  if (!(await headOk(getS3(), S3_BUCKET, key))) return false;
  if (inPrimary.size >= 20_000) inPrimary.clear();
  inPrimary.add(key);
  return true;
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
  let client = getS3();
  let bucket = S3_BUCKET;
  const fallback = getFallback();
  if (fallback && !(await existsInPrimary(key))) {
    if (fallback.kind === "local") {
      // อยู่บนดิสก์ = คืน null ให้ผู้เรียกอ่านด้วย readStoredFile
      if ((await readLocalFile(key)) !== null) return null;
    } else if (await headOk(fallback.client, fallback.bucket, key)) {
      client = fallback.client;
      bucket = fallback.bucket;
    }
  }
  return getSignedUrl(
    client,
    new GetObjectCommand({
      Bucket: bucket,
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
  // รูปย่อของฟีดที่เก็บไว้บนดิสก์ก็ต้องหายตาม (lib/thumb-disk.ts)
  await removeThumb(key);

  try {
    if (isRemoteStorage()) {
      // ลบที่เก่าก่อน — ไม่งั้นไฟล์ที่ลบแล้วกลับมาได้จาก fallback หรือการคัดลอกรอบถัดไป
      const oldGone = await deleteFromFallback(key);
      inPrimary.delete(key);
      await getS3().send(
        new DeleteObjectCommand({ Bucket: S3_BUCKET, Key: key })
      );
      return oldGone;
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

async function deleteFromFallback(key: string): Promise<boolean> {
  const fallback = getFallback();
  if (!fallback) return true;
  try {
    if (fallback.kind === "local") await (await localDisk()).deleteLocal(key);
    else await fallback.client.send(new DeleteObjectCommand({ Bucket: fallback.bucket, Key: key }));
    return true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === "ENOENT") return true;
    console.error("[storage] ลบจากที่เก็บเก่าไม่สำเร็จ", key, err);
    return false;
  }
}

async function readLocalFile(key: string): Promise<Buffer | null> {
  try {
    return await (await localDisk()).readLocal(key);
  } catch {
    return null;
  }
}

/** อ่านไฟล์จาก local disk (โหมด dev หรือช่วงย้ายที่เก็บด้วย S3_FALLBACK_LOCAL) */
export async function readStoredFile(
  key: string
): Promise<{ data: Buffer; contentType: string } | null> {
  const data = await readLocalFile(key);
  return data ? { data, contentType: contentTypeFor(key) } : null;
}

/** มีไฟล์ key นี้ในที่เก็บไหม (ทั้ง S3 และดิสก์) */
export async function storedFileExists(key: string): Promise<boolean> {
  if (isRemoteStorage()) {
    if (await headOk(getS3(), S3_BUCKET, key)) return true;
    const fallback = getFallback();
    if (!fallback) return false;
    if (fallback.kind === "local") return (await readLocalFile(key)) !== null;
    return headOk(fallback.client, fallback.bucket, key);
  }
  return (await readStoredFile(key)) !== null;
}

async function readObject(client: S3Client, bucket: string | undefined, key: string): Promise<Uint8Array | null> {
  try {
    const res = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    return (await res.Body?.transformToByteArray()) ?? null;
  } catch {
    return null;
  }
}

/** อ่านเนื้อไฟล์ฝั่งเซิร์ฟเวอร์ (ทั้ง S3 และดิสก์) — ไม่มีไฟล์/อ่านไม่ได้ = null */
export async function readStoredBytes(key: string): Promise<Uint8Array | null> {
  if (!isRemoteStorage()) {
    const local = await readStoredFile(key);
    return local ? new Uint8Array(local.data) : null;
  }
  const bytes = await readObject(getS3(), S3_BUCKET, key);
  if (bytes) return bytes;
  const fallback = getFallback();
  if (!fallback) return null;
  if (fallback.kind === "s3") return readObject(fallback.client, fallback.bucket, key);
  const data = await readLocalFile(key);
  return data ? new Uint8Array(data) : null;
}

/** เนื้อไฟล์พร้อมชนิด สำหรับ route ที่ส่งไฟล์ผ่านเซิร์ฟเวอร์เอง — ใช้ได้ทุกที่เก็บ */
export async function readStoredFileAnywhere(
  key: string
): Promise<{ data: Uint8Array; contentType: string } | null> {
  if (!key || key.includes("..")) return null;
  const data = await readStoredBytes(key);
  return data ? { data, contentType: contentTypeFor(key) } : null;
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
  const primary = await listBucket(getS3(), S3_BUCKET, prefix);
  const fallback = getFallback();
  if (!fallback) return primary;
  const old =
    fallback.kind === "s3"
      ? await listBucket(fallback.client, fallback.bucket, prefix)
      : await (await localDisk()).listLocal(prefix);
  // ไฟล์ที่มีทั้งสองที่นับครั้งเดียว ใช้ข้อมูลของที่เก็บหลัก
  const byKey = new Map([...old, ...primary].map((o) => [o.key, o]));
  return [...byKey.values()];
}

async function listBucket(client: S3Client, bucket: string | undefined, prefix: string): Promise<StoredObject[]> {
  const out: StoredObject[] = [];
  let token: string | undefined;
  do {
    const res = await client.send(
      new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken: token })
    );
    for (const o of res.Contents ?? []) {
      if (o.Key) out.push({ key: o.Key, size: o.Size ?? 0, lastModified: o.LastModified ?? null });
    }
    token = res.IsTruncated ? res.NextContinuationToken : undefined;
  } while (token);
  return out;
}
