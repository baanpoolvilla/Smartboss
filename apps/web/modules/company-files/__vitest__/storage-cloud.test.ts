import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { startFakeS3 } from "../../../scripts/storage-fake-s3.mjs";
import { dirStore, migrate, s3Store } from "../../../scripts/storage-migrate-core.mjs";
import { s3ClientConfig } from "../../../lib/storage/s3-compat.mjs";

type Fake = Awaited<ReturnType<typeof startFakeS3>>;
let cloud: Fake;
let old: Fake;
const creds = { accessKeyId: "k", secretAccessKey: "s", region: "us-east-1" };
const store = (f: Fake) => s3Store({ ...creds, bucket: "b", endpoint: f.endpoint });
const text = (t: string) => ({ body: Buffer.from(t), contentType: "text/plain" });
const keys = (f: Fake) => [...f.objects.keys()].map((k) => k.slice(2)).sort();

beforeAll(async () => {
  cloud = await startFakeS3({ rejectSse: true, pageSize: 2 });
  old = await startFakeS3();
});
afterAll(async () => {
  await cloud.close();
  await old.close();
});
beforeEach(() => {
  cloud.objects.clear();
  old.objects.clear();
  cloud.requests.length = 0;
  old.requests.length = 0;
});
afterEach(() => vi.unstubAllEnvs());

/** lib/storage อ่าน env ตอน import จึงต้องโหลดใหม่ทุกครั้ง */
async function storage(extra: Record<string, string> = {}) {
  vi.resetModules();
  const env = {
    S3_BUCKET: "b", S3_ENDPOINT: cloud.endpoint, S3_REGION: "us-east-1", S3_ACCESS_KEY_ID: "k", S3_SECRET_ACCESS_KEY: "s",
    S3_FALLBACK_BUCKET: "", S3_FALLBACK_LOCAL: "", ...extra,
  };
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  return import("@/lib/storage");
}
const fallbackEnv = () => ({
  S3_FALLBACK_BUCKET: "b", S3_FALLBACK_ENDPOINT: old.endpoint, S3_FALLBACK_REGION: "us-east-1",
  S3_FALLBACK_ACCESS_KEY_ID: "k", S3_FALLBACK_SECRET_ACCESS_KEY: "s",
});

describe("ค่าตั้ง S3", () => {
  it("MinIO ได้ค่าเดิม · เฉพาะ R2/Spaces ที่ปิด checksum อัตโนมัติ", () => {
    expect(s3ClientConfig({ ...creds, endpoint: "https://files.example.com" })).not.toHaveProperty("requestChecksumCalculation");
    for (const endpoint of ["https://x.r2.cloudflarestorage.com", "https://sgp1.digitaloceanspaces.com"]) {
      expect(s3ClientConfig({ ...creds, endpoint })).toMatchObject({ forcePathStyle: true, requestChecksumCalculation: "WHEN_REQUIRED" });
    }
  });
});

describe("ไม่ตั้ง fallback = พฤติกรรมเดิม", () => {
  it("เซ็นลิงก์โดยไม่ยิงถามที่เก็บ และลิงก์คงที่ในชั่วโมงเดียวกัน", async () => {
    const s = await storage();
    const url = await s.getSignedFileUrl("org-a/x.txt");
    expect(url).toContain(`${cloud.endpoint}/b/org-a/x.txt?`);
    expect(url).toContain("X-Amz-Signature=");
    expect(url).toContain("X-Amz-Expires=3900");
    expect(await s.getSignedFileUrl("org-a/x.txt")).toBe(url);
    expect(cloud.requests).toHaveLength(0);
    expect(old.requests).toHaveLength(0);
  });
});

describe("อ่านจากที่เก่าระหว่างย้าย", () => {
  it("ไฟล์ที่ยังไม่ย้ายเซ็นลิงก์จากที่เก่า · ย้ายแล้วใช้ที่ใหม่", async () => {
    await store(old).put("org-a/old.txt", text("เก่า"));
    await store(cloud).put("org-a/new.txt", text("ใหม่"));
    const s = await storage(fallbackEnv());
    expect(await s.getSignedFileUrl("org-a/old.txt")).toContain(old.endpoint);
    expect(await s.getSignedFileUrl("org-a/new.txt")).toContain(cloud.endpoint);
    expect(Buffer.from((await s.readStoredBytes("org-a/old.txt"))!).toString()).toBe("เก่า");
    expect(await s.storedFileExists("org-a/old.txt")).toBe(true);
    expect(await s.storedFileExists("org-a/none.txt")).toBe(false);
    expect(await s.readStoredBytes("org-a/none.txt")).toBeNull();
  });

  it("ไฟล์ใหม่ลงที่ใหม่อย่างเดียว · ลบแล้วหายทั้งสองที่", async () => {
    await store(old).put("org-a/both.txt", text("1"));
    await store(cloud).put("org-a/both.txt", text("1"));
    const s = await storage(fallbackEnv());
    await s.putStoredFileAtKey("org-a/fresh.txt", Buffer.from("2"));
    expect(keys(old)).toEqual(["org-a/both.txt"]);
    expect(await s.deleteFile("/api/files/org-a/both.txt")).toBe(true);
    expect(keys(old)).toEqual([]);
    expect(keys(cloud)).toEqual(["org-a/fresh.txt"]);
  });

  it("นับพื้นที่รวมสองที่โดยไม่นับซ้ำ และไม่ปนบริษัทอื่น", async () => {
    for (const k of ["org-a/1.txt", "org-a/2.txt", "org-a/3.txt", "org-ab/secret.txt"]) await store(old).put(k, text("x"));
    await store(cloud).put("org-a/1.txt", text("x"));
    await store(cloud).put("org-b/secret.txt", text("x"));
    const s = await storage(fallbackEnv());
    expect((await s.listStoredFiles("org-a/")).map((o) => o.key).sort()).toEqual(["org-a/1.txt", "org-a/2.txt", "org-a/3.txt"]);
  });

  it("ที่เก่าเป็นดิสก์ (S3_FALLBACK_LOCAL=1)", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "sb-fallback-"));
    try {
      await mkdir(path.join(dir, "org-a"), { recursive: true });
      await writeFile(path.join(dir, "org-a", "disk.txt"), "บนดิสก์");
      const s = await storage({ S3_FALLBACK_LOCAL: "1", UPLOAD_DIR: dir });
      expect(await s.getSignedFileUrl("org-a/disk.txt")).toBeNull();
      expect((await s.readStoredFile("org-a/disk.txt"))!.data.toString()).toBe("บนดิสก์");
      expect((await s.readStoredFileAnywhere("org-a/disk.txt"))!.contentType).toContain("text/plain");
      expect(await s.deleteFile("org-a/disk.txt")).toBe(true);
      await expect(readFile(path.join(dir, "org-a", "disk.txt"))).rejects.toThrow();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("สลิป (อ่านผ่านเซิร์ฟเวอร์) เปิดได้ในโหมด S3", async () => {
    await store(cloud).put("org-a/slip.png", text("png"));
    const s = await storage();
    expect((await s.readStoredFileAnywhere("org-a/slip.png"))!.contentType).toBe("image/png");
  });
});

describe("สคริปต์ย้าย", () => {
  const run = (opts = {}) => migrate({ source: store(old), dest: store(cloud), ...opts });

  it("ปริยายไม่เขียน · คัดลอกแล้วรันซ้ำไม่ทำอะไร · ต้นทางอยู่ครบ · key ไม่เปลี่ยน", async () => {
    const all = ["maintenance/legacy.txt", "org-a/1.txt", "org-a/ไทย ชื่อ+เว้นวรรค.txt", "org-b/1.txt"];
    for (const k of all) await store(old).put(k, { ...text(k), metadata: { who: "test" } });
    expect(await run()).toMatchObject({ total: 4, toCopy: 4, copied: 0 });
    expect(keys(cloud)).toEqual([]);
    expect(await run({ apply: true })).toMatchObject({ copied: 4, failed: [] });
    expect(keys(cloud)).toEqual(keys(old));
    expect(keys(old)).toHaveLength(4);
    expect((await store(cloud).get("org-a/1.txt")).metadata).toEqual({ who: "test" });
    expect(await run({ apply: true })).toMatchObject({ identical: 4, toCopy: 0, copied: 0 });
    expect(old.requests.filter((r) => r.method === "DELETE")).toHaveLength(0);
    expect(cloud.requests.filter((r) => r.method === "DELETE")).toHaveLength(0);
  });

  it("จำกัดบริษัทด้วย prefix", async () => {
    await store(old).put("org-a/1.txt", text("a"));
    await store(old).put("org-b/1.txt", text("b"));
    await run({ apply: true, prefix: "org-a/" });
    expect(keys(cloud)).toEqual(["org-a/1.txt"]);
  });

  it("ปลายทางใหม่กว่าและเนื้อต่าง = ไม่เขียนทับ · ต้นทางใหม่กว่า = อัปเดต · --verify จับไฟล์ต่าง/ขาด", async () => {
    await store(old).put("org-a/1.txt", text("aaa"));
    await store(cloud).put("org-a/1.txt", text("bbb"));
    cloud.objects.get("b/org-a/1.txt")!.modified = new Date(Date.now() + 60_000);
    expect(await run({ apply: true })).toMatchObject({ copied: 0, conflicts: ["org-a/1.txt"] });
    await store(old).put("org-a/2.txt", text("2"));
    const v = await run({ verify: true });
    expect(v.missing).toEqual(["org-a/2.txt"]);
    expect(v.failed.map((f) => f.key)).toEqual(["org-a/1.txt"]);
    old.objects.get("b/org-a/1.txt")!.modified = new Date(Date.now() + 120_000);
    expect(await run({ apply: true })).toMatchObject({ copied: 2, conflicts: [], failed: [] });
  });

  it("ต้นทางเป็นโฟลเดอร์บนดิสก์ และไฟล์ยังอยู่", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "sb-migrate-"));
    try {
      await mkdir(path.join(dir, "org-a", "report"), { recursive: true });
      await writeFile(path.join(dir, "org-a", "report", "a.pdf"), "pdf");
      const opts = { source: dirStore(dir), dest: store(cloud), apply: true };
      expect(await migrate(opts)).toMatchObject({ copied: 1, failed: [] });
      expect(await migrate(opts)).toMatchObject({ copied: 0, identical: 1 });
      expect((await store(cloud).get("org-a/report/a.pdf")).contentType).toBe("application/pdf");
      expect((await readFile(path.join(dir, "org-a", "report", "a.pdf"))).toString()).toBe("pdf");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
