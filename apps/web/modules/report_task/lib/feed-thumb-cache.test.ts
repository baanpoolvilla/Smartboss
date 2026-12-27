import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const storage = vi.hoisted(() => ({ readStoredBytes: vi.fn(), storedFileExists: vi.fn() }));
vi.mock("@/lib/storage", () => storage);
vi.mock("server-only", () => ({}));

const dir = mkdtempSync(path.join(tmpdir(), "thumb-test-"));
process.env.FEED_THUMB_DIR = dir;
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** โหลดโมดูลใหม่พร้อมล้างความจำในโปรเซส = เว็บเพิ่งรีสตาร์ต */
async function restart() {
  delete (globalThis as { __feedThumbs?: unknown }).__feedThumbs;
  vi.resetModules();
  return (await import("@/lib/feed-thumb-server")).feedThumb;
}

const photo = () => sharp({ create: { width: 1600, height: 1200, channels: 3, noise: { type: "gaussian", mean: 128, sigma: 30 }, background: "#888" } }).jpeg().toBuffer();

describe("รูปย่อของฟีดเก็บลงดิสก์", () => {
  beforeEach(() => {
    storage.readStoredBytes.mockReset();
    storage.storedFileExists.mockReset().mockResolvedValue(true);
  });

  it("รีสตาร์ตแล้วได้รูปเดิมจากดิสก์ ไม่แปลงใหม่", async () => {
    storage.readStoredBytes.mockResolvedValue(await photo());
    const first = await (await restart())("org/a.jpg");
    const again = await (await restart())("org/a.jpg");
    expect(again?.equals(first!)).toBe(true);
    expect(storage.readStoredBytes).toHaveBeenCalledTimes(1);
  });

  it("ต้นฉบับถูกลบ = ไม่ส่งรูปที่เก็บไว้ และลบออกจากดิสก์", async () => {
    storage.readStoredBytes.mockResolvedValue(await photo());
    await (await restart())("org/b.jpg");
    const before = readdirSync(dir).length;
    storage.storedFileExists.mockResolvedValue(false);
    storage.readStoredBytes.mockResolvedValue(null);
    expect(await (await restart())("org/b.jpg")).toBeNull();
    expect(readdirSync(dir).length).toBe(before - 1);
  });

  it("อ่านต้นฉบับพลาดชั่วคราวไม่ถูกจำลงดิสก์ รอบหน้าลองใหม่ได้", async () => {
    storage.readStoredBytes.mockRejectedValueOnce(new Error("timeout")).mockResolvedValue(await photo());
    expect(await (await restart())("org/c.jpg")).toBeNull();
    expect(await (await restart())("org/c.jpg")).not.toBeNull();
  });
});
