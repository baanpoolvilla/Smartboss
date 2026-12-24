/**
 * ย้ายไฟล์ระหว่างที่เก็บ + ตรวจที่เก็บใหม่ · คู่มือ: docs/storage-cloud-runbook.md
 *
 *   node apps/web/scripts/storage-migrate.mjs --check --to=S3_NEW_ --origin=https://app.example.com
 *   node apps/web/scripts/storage-migrate.mjs --from=S3_ --to=S3_NEW_            # ดูเฉย ๆ
 *   node apps/web/scripts/storage-migrate.mjs --from=S3_ --to=S3_NEW_ --apply    # คัดลอกจริง
 *   node apps/web/scripts/storage-migrate.mjs --from=S3_ --to=S3_NEW_ --verify   # เทียบ sha256 ทุกไฟล์
 *
 * --from / --to = คำนำหน้าชื่อตัวแปร env (ต้องมี <คำนำหน้า>BUCKET, ENDPOINT, REGION, ACCESS_KEY_ID, SECRET_ACCESS_KEY)
 * --from-dir=<โฟลเดอร์>  ใช้ดิสก์เป็นต้นทาง
 * --from-bucket= --to-bucket=  เปลี่ยนเฉพาะชื่อถัง (กรณี STORAGE_BUCKET คนละถังกับ S3_BUCKET)
 * --prefix=<orgId>/  เฉพาะบริษัทเดียว
 *
 * ไม่ลบไฟล์ที่ต้นทางหรือปลายทางเลย · จบด้วยรหัส 1 เมื่อมีไฟล์ล้มเหลว/ขาด/ขัดกัน
 */
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { isCloudObjectHost, s3ClientConfig, s3TargetFromEnv } from "../lib/storage/s3-compat.mjs";
import { dirStore, migrate, s3Store } from "./storage-migrate-core.mjs";

function target(prefix, bucket) {
  if (!prefix) throw new Error("ต้องระบุ --from / --to (คำนำหน้าชื่อตัวแปร env)");
  const t = s3TargetFromEnv(process.env, prefix);
  if (!t) throw new Error(`env ${prefix}BUCKET / ${prefix}ACCESS_KEY_ID / ${prefix}SECRET_ACCESS_KEY ไม่ครบ`);
  return bucket ? { ...t, bucket } : t;
}

/** ทดสอบสิทธิ์และความเข้ากันได้ของถังด้วยไฟล์ทดสอบใต้ _check/ — ลบเฉพาะไฟล์ที่ตัวเองสร้าง */
export async function check(t, origin, print = console.log) {
  const client = new S3Client(s3ClientConfig(t));
  const Bucket = t.bucket;
  const Key = `_check/${randomBytes(8).toString("hex")}.txt`;
  const text = "smartboss storage check";
  let ok = true;
  const step = async (name, fn) => {
    try {
      await fn();
      print(`✓ ${name}`);
    } catch (err) {
      ok = false;
      print(`✗ ${name}: ${err?.name ?? ""} ${err?.message ?? err}`);
    }
  };
  const url = () => getSignedUrl(client, new GetObjectCommand({ Bucket, Key }), { expiresIn: 300 });

  const object = { Bucket, Key, Body: Buffer.from(text), ContentType: "text/plain", Metadata: { check: "1" } };
  // MinIO ที่ไม่มี KMS ไม่รับการสั่งเข้ารหัส — เตือนอย่างเดียว ไม่นับว่าถังใช้ไม่ได้ (R2/Spaces ระบบไม่ส่ง header นี้อยู่แล้ว)
  if (!isCloudObjectHost(t.endpoint)) {
    try {
      await client.send(new PutObjectCommand({ ...object, ServerSideEncryption: "AES256" }));
    } catch (err) {
      print(`⚠ ที่เก็บนี้ไม่รับ ServerSideEncryption (${err?.name}) — ระบบบุคคลจะอัปโหลดไม่ได้กับที่เก็บนี้`);
    }
  }
  await step("เขียนไฟล์", () => client.send(new PutObjectCommand(object)));
  await step("ถามข้อมูลไฟล์ (HEAD)", () => client.send(new HeadObjectCommand({ Bucket, Key })));
  await step("แสดงรายการไฟล์", async () => {
    const res = await client.send(new ListObjectsV2Command({ Bucket, Prefix: "_check/" }));
    if (!res.Contents?.some((o) => o.Key === Key)) throw new Error("ไม่เจอไฟล์ที่เพิ่งเขียน");
  });
  await step("เปิดด้วยลิงก์ชั่วคราว (presigned URL)", async () => {
    const res = await fetch(await url());
    if ((await res.text()) !== text) throw new Error(`HTTP ${res.status}`);
  });
  await step("เปิดโดยไม่มีลายเซ็นต้องไม่ได้ (ถังไม่เปิดสาธารณะ)", async () => {
    const res = await fetch((await url()).split("?")[0]);
    if (res.ok) throw new Error("เปิดได้โดยไม่ต้องมีสิทธิ์ — ปิด public access ก่อนใช้งาน");
  });
  if (origin) {
    await step(`CORS อนุญาต ${origin}`, async () => {
      const res = await fetch(await url(), { headers: { Origin: origin } });
      const allow = res.headers.get("access-control-allow-origin");
      if (allow !== origin && allow !== "*") throw new Error("ยังไม่ได้ตั้ง CORS (ดูคู่มือ)");
    });
  } else print("– ข้าม CORS (ไม่ได้ใส่ --origin)");
  await step("ลบไฟล์ทดสอบ", () => client.send(new DeleteObjectCommand({ Bucket, Key })));
  return ok;
}

export async function main(argv = process.argv.slice(2)) {
  const { values: a } = parseArgs({
    args: argv,
    options: {
      from: { type: "string" }, to: { type: "string" }, "from-dir": { type: "string" },
      "from-bucket": { type: "string" }, "to-bucket": { type: "string" }, prefix: { type: "string" },
      origin: { type: "string" }, apply: { type: "boolean" }, verify: { type: "boolean" }, check: { type: "boolean" },
    },
  });
  if (a.check) return (await check(target(a.to, a["to-bucket"]), a.origin)) ? 0 : 1;
  if (a.apply && a.verify) throw new Error("--apply กับ --verify ใช้พร้อมกันไม่ได้");

  const dest = target(a.to, a["to-bucket"]);
  let source;
  if (a["from-dir"]) source = dirStore(a["from-dir"]);
  else {
    const src = target(a.from, a["from-bucket"]);
    if (src.endpoint === dest.endpoint && src.bucket === dest.bucket) throw new Error("ต้นทางกับปลายทางเป็นถังเดียวกัน");
    source = s3Store(src);
  }
  const to = s3Store(dest);
  const mode = a.verify ? "ตรวจเทียบ" : a.apply ? "คัดลอกจริง" : "ดูเฉย ๆ (ยังไม่เขียน — ใส่ --apply เพื่อคัดลอก)";
  console.log(`${source.label}  →  ${to.label}\nโหมด: ${mode}`);
  const { STORAGE_BUCKET, S3_BUCKET } = process.env;
  if (STORAGE_BUCKET && S3_BUCKET && STORAGE_BUCKET !== S3_BUCKET) {
    console.log("⚠ STORAGE_BUCKET กับ S3_BUCKET เป็นคนละถัง — ต้องรันอีกรอบสำหรับอีกถังด้วย --from-bucket");
  }

  const r = await migrate({ source, dest: to, apply: a.apply, verify: a.verify, prefix: a.prefix, log: console.log });
  console.log(
    `ต้นทาง ${r.total} ไฟล์ · ตรงกันแล้ว ${r.identical}` +
      (a.verify ? ` · ปลายทางยังขาด ${r.missing.length}` : ` · ต้องคัดลอก ${r.toCopy} (${(r.bytes / 1024 ** 2).toFixed(1)} MB) · คัดลอกแล้ว ${r.copied}`) +
      ` · ขัดกัน ${r.conflicts.length} · ล้มเหลว ${r.failed.length} · มีเฉพาะปลายทาง ${r.extra.length}`
  );
  const show = (title, keys) => {
    if (keys.length) console.log(`${title}:\n  ${keys.slice(0, 50).join("\n  ")}${keys.length > 50 ? `\n  … อีก ${keys.length - 50}` : ""}`);
  };
  show("ปลายทางยังขาด", r.missing);
  show("ขัดกัน (ปลายทางใหม่กว่า ไม่เขียนทับ)", r.conflicts);
  show("ล้มเหลว", r.failed.map((f) => `${f.key} — ${f.error}`));
  show("มีเฉพาะปลายทาง (ไม่แตะ)", r.extra);
  return r.failed.length || r.missing.length || r.conflicts.length ? 1 : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().then(
    (code) => (process.exitCode = code),
    (err) => {
      console.error(err.message ?? err);
      process.exitCode = 1;
    }
  );
}
