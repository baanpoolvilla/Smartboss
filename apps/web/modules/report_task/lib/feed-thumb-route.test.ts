/** รูปย่อของฟีด — ผ่านการตรวจสิทธิ์ชุดเดียวกับต้นฉบับ และไม่แตะต้นฉบับ */
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  session: { orgId: "org-a", userId: "u" } as { orgId: string; userId: string } | null,
  allowed: true,
  checked: [] as string[],
  reads: 0,
  original: Buffer.alloc(0),
  deleted: false,
}));

vi.mock("@smartboss/auth", () => ({ getSession: async () => h.session }));
vi.mock("@/lib/file-access", () => ({
  canServeOwnedFileKey: async (_s: unknown, key: string) => {
    h.checked.push(key);
    return h.allowed;
  },
}));
vi.mock("@/lib/legacy-file-owner", () => ({ canServeLegacyMaintenanceKey: async () => false, isPlainFileKey: (k: string) => !k.includes("..") }));
vi.mock("@/modules/maintenance/lib/storage", () => ({
  getSignedFileUrl: async () => null,
  readStoredFile: async () => ({ data: h.original, contentType: "image/png" }),
}));
vi.mock("@/lib/storage", () => ({
  signedUrlCacheSeconds: () => 0,
  storedFileExists: async () => !h.deleted,
  readStoredBytes: async () => {
    h.reads++;
    return h.deleted ? null : h.original;
  },
}));

import { GET } from "@/app/api/files/[...key]/route";
import { feedImageSrc } from "@/modules/report_task/lib/feed-image";

let n = 0;
const call = (key: string, query = "?thumb=feed") => GET(new Request(`http://x/api/files/${key}${query}`), { params: Promise.resolve({ key: key.split("/") }) });
const fresh = () => `org-a/report-task/${++n}-a.png`;

beforeEach(async () => {
  process.env.FEED_FIRST_SCREEN = "1";
  h.session = { orgId: "org-a", userId: "u" };
  h.allowed = true;
  h.checked = [];
  h.reads = 0;
  h.deleted = false;
  h.original = await sharp({ create: { width: 2000, height: 1500, channels: 3, background: "#369" } }).png({ compressionLevel: 0 }).toBuffer();
});
afterEach(() => void delete process.env.FEED_FIRST_SCREEN);

describe("GET /api/files?thumb=feed", () => {
  it("ได้รูปย่อ webp ที่ยังใหญ่พอสำหรับกรอบในฟีด", async () => {
    const res = await call(fresh());
    expect(res.headers.get("content-type")).toBe("image/webp");
    const meta = await sharp(Buffer.from(await res.arrayBuffer())).metadata();
    expect([meta.width, meta.height]).toEqual([840, 630]);
  });

  it.each([
    ["ไม่ login", () => void (h.session = null), 401],
    ["ไม่มีสิทธิ์ห้อง", () => void (h.allowed = false), 403],
    ["ไฟล์บริษัทอื่น", () => void (h.session = { orgId: "org-b", userId: "u" }), 403],
  ])("%s = ถูกปฏิเสธเหมือนต้นฉบับ และไม่อ่านไฟล์เลย", async (_name, deny, status) => {
    deny();
    const key = fresh();
    expect((await call(key)).status).toBe(status);
    expect((await call(key, "")).status).toBe(status);
    expect(h.reads).toBe(0);
  });

  it("รูปที่จำไว้แล้วก็ยังตรวจสิทธิ์ทุกครั้ง", async () => {
    const key = fresh();
    expect((await call(key)).status).toBe(200);
    h.allowed = false;
    expect((await call(key)).status).toBe(403);
  });

  it("ลบไฟล์แล้ว = ไม่ส่งรูปย่อที่จำไว้", async () => {
    const key = fresh();
    expect((await call(key)).headers.get("content-type")).toBe("image/webp");
    h.deleted = true;
    expect((await call(key)).headers.get("content-type")).toBe("image/png");
  });

  it("ปิดสวิตช์ / กดดาวน์โหลด = ต้นฉบับ", async () => {
    for (const [off, query] of [[true, "?thumb=feed"], [false, "?thumb=feed&download=a.png"]] as const) {
      if (off) delete process.env.FEED_FIRST_SCREEN;
      else process.env.FEED_FIRST_SCREEN = "1";
      const res = await call(fresh(), query);
      expect(res.headers.get("content-type")).toBe("image/png");
      expect((await res.arrayBuffer()).byteLength).toBe(h.original.length);
    }
    expect(h.reads).toBe(0);
  });

  it("ไฟล์ที่ย่อไม่ได้ = ส่งต้นฉบับ", async () => {
    h.original = Buffer.from("not an image");
    const res = await call(fresh());
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("not an image");
  });

  it("หน้าจอขอรูปย่อเฉพาะรูปของระบบ", () => {
    expect(feedImageSrc("/api/files/o/report-task/a.jpg", true)).toBe("/api/files/o/report-task/a.jpg?thumb=feed");
    for (const url of ["/api/files/o/report-task/a.gif", "/stickers/a.png", "https://x/a.jpg", undefined]) expect(feedImageSrc(url, true)).toBe(url);
    expect(feedImageSrc("/api/files/o/report-task/a.jpg", false)).toBe("/api/files/o/report-task/a.jpg");
  });
});
