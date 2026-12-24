/**
 * ตรรกะคัดลอกไฟล์ระหว่างที่เก็บ (bucket ↔ bucket หรือ โฟลเดอร์ → bucket)
 *
 * - ไม่เปลี่ยน key ⇒ ลิงก์ในฐานข้อมูลใช้ได้เหมือนเดิม และไฟล์ของแต่ละบริษัทยังอยู่ใต้รหัสบริษัทเดิม
 * - ไม่มีคำสั่งลบในนี้เลย
 * - รันซ้ำได้: ไฟล์ที่ปลายทางเหมือนต้นทางแล้วจะข้าม จึงหยุดกลางคันแล้วสั่งใหม่ได้
 * - ทุกไฟล์ที่คัดลอก อ่านกลับจากปลายทางมาเทียบ sha256
 */
import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { GetObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { s3ClientConfig } from "../lib/storage/s3-compat.mjs";

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
const md5 = (buf) => createHash("md5").update(buf).digest("hex");

/** @param {{ bucket: string, endpoint?: string, region?: string, accessKeyId: string, secretAccessKey: string }} target */
export function s3Store(target) {
  const client = new S3Client(s3ClientConfig(target));
  const Bucket = target.bucket;
  return {
    label: `${target.endpoint ?? "AWS"}/${Bucket}`,
    async list(prefix = "") {
      const out = new Map();
      let token;
      do {
        const res = await client.send(new ListObjectsV2Command({ Bucket, Prefix: prefix, ContinuationToken: token }));
        for (const o of res.Contents ?? []) {
          out.set(o.Key, { size: o.Size ?? 0, etag: (o.ETag ?? "").replaceAll('"', ""), modified: o.LastModified?.getTime() ?? 0 });
        }
        token = res.IsTruncated ? res.NextContinuationToken : undefined;
      } while (token);
      return out;
    },
    async get(key) {
      const res = await client.send(new GetObjectCommand({ Bucket, Key: key }));
      return {
        body: Buffer.from(await res.Body.transformToByteArray()),
        contentType: res.ContentType,
        contentDisposition: res.ContentDisposition,
        metadata: res.Metadata,
      };
    },
    async put(key, obj) {
      await client.send(
        new PutObjectCommand({
          Bucket,
          Key: key,
          Body: obj.body,
          ContentType: obj.contentType,
          ContentDisposition: obj.contentDisposition,
          Metadata: obj.metadata,
          ContentMD5: createHash("md5").update(obj.body).digest("base64"),
        })
      );
    },
  };
}

const TYPES = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif",
  pdf: "application/pdf", txt: "text/plain; charset=utf-8", csv: "text/csv; charset=utf-8", zip: "application/zip",
  mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", webm: "video/webm",
  doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  html: "text/html; charset=utf-8", htm: "text/html; charset=utf-8",
};

/** โฟลเดอร์บนดิสก์ (UPLOAD_DIR) — ใช้เป็นต้นทางอย่างเดียว ไม่มี put โดยตั้งใจ */
export function dirStore(root) {
  const base = path.resolve(root);
  return {
    label: base,
    async list(prefix = "") {
      await fs.access(base); // โฟลเดอร์ผิด ต้องล้ม ไม่ใช่รายงานว่าไม่มีไฟล์
      const out = new Map();
      for (const e of await fs.readdir(base, { recursive: true, withFileTypes: true })) {
        if (!e.isFile()) continue;
        const full = path.join(e.parentPath, e.name);
        const key = path.relative(base, full).split(path.sep).join("/");
        if (!key.startsWith(prefix)) continue;
        const st = await fs.stat(full);
        out.set(key, { size: st.size, etag: "", modified: st.mtimeMs });
      }
      return out;
    },
    async get(key) {
      const body = await fs.readFile(path.join(base, key));
      return { body, contentType: TYPES[key.split(".").pop().toLowerCase()] ?? "application/octet-stream" };
    },
  };
}

const isMd5 = (etag) => /^[0-9a-f]{32}$/i.test(etag);

async function same(source, dest, key, s, d) {
  if (s.size !== d.size) return false;
  // ETag ตรง = เหมือนกันแน่ · ไม่ตรงอาจเพราะ ETag ไม่ใช่ md5 (multipart, ถังที่เข้ารหัส) จึงเทียบเนื้อไฟล์
  if (isMd5(d.etag)) {
    if (s.etag === d.etag) return true;
    if (!s.etag && md5((await source.get(key)).body) === d.etag) return true;
  }
  return sha256((await source.get(key)).body) === sha256((await dest.get(key)).body);
}

async function pool(items, size, fn) {
  let i = 0;
  await Promise.all(
    Array.from({ length: size }, async () => {
      while (i < items.length) await fn(items[i++]);
    })
  );
}

/**
 * @param {object} o
 * @param {any} o.source
 * @param {any} o.dest
 * @param {number} [o.concurrency]
 * @param {(line: string) => void} [o.log]
 * @param {boolean} [o.apply]  false (ค่าปริยาย) = ดูเฉย ๆ ไม่เขียนอะไร
 * @param {boolean} [o.verify] อ่านทั้งสองฝั่งมาเทียบ sha256 ทุกไฟล์ ไม่เขียน
 * @param {string} [o.prefix]  จำกัดเฉพาะ key ที่ขึ้นต้นด้วยค่านี้ เช่น "<orgId>/"
 *
 * conflicts = ปลายทางมีเนื้อต่างและ **ใหม่กว่า** ต้นทาง (เช่นถูกเขียนหลังสลับแล้ว) — ไม่เขียนทับ
 * extra     = มีที่ปลายทางแต่ไม่มีที่ต้นทาง (ถูกลบหลังคัดลอก หรือเป็นไฟล์ใหม่ของปลายทาง) — ไม่แตะ
 */
export async function migrate({ source, dest, apply = false, verify = false, prefix = "", concurrency = 4, log = () => {} }) {
  const [from, to] = await Promise.all([source.list(prefix), dest.list(prefix)]);
  /** @type {{ total: number, identical: number, toCopy: number, copied: number, bytes: number, missing: string[], conflicts: string[], failed: { key: string, error: string }[], extra: string[] }} */
  const r = { total: from.size, identical: 0, toCopy: 0, copied: 0, bytes: 0, missing: [], conflicts: [], failed: [], extra: [] };
  r.extra = [...to.keys()].filter((k) => !from.has(k));
  let done = 0;

  await pool([...from], concurrency, async ([key, s]) => {
    try {
      const d = to.get(key);
      if (verify) {
        if (!d) r.missing.push(key);
        else if (sha256((await source.get(key)).body) === sha256((await dest.get(key)).body)) r.identical++;
        else r.failed.push({ key, error: "เนื้อไฟล์ไม่ตรง" });
        return;
      }
      if (d) {
        if (await same(source, dest, key, s, d)) return void r.identical++;
        if (s.modified <= d.modified) return void r.conflicts.push(key);
      }
      r.toCopy++;
      r.bytes += s.size;
      if (!apply) return;
      const obj = await source.get(key);
      await dest.put(key, obj);
      if (sha256((await dest.get(key)).body) !== sha256(obj.body)) throw new Error("อ่านกลับแล้วไม่ตรง");
      r.copied++;
    } catch (err) {
      r.failed.push({ key, error: err?.message ?? String(err) });
    } finally {
      if (++done % 500 === 0) log(`… ${done}/${from.size}`);
    }
  });
  return r;
}
