import { execFileSync } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * TOR แถว 8, 63, 69 — หน้าเว็บ (page.tsx / layout.tsx) ต้องอ่านข้อมูลผ่าน API กลาง (lib/data-api) ไม่ใช่ฐานข้อมูลตรง
 * ตัวตรวจอยู่ที่ scripts/data-api/check.mjs · เพิ่มหน้าใหม่ที่เรียก Prisma/ชั้นข้อมูลตรง ๆ เทสต์นี้จะล้ม
 * (ย้ายส่วนดึงข้อมูลไป modules/<m>/data/page-loaders.ts แล้วเรียกด้วย readData/callData)
 */
describe("หน้าเว็บอ่านข้อมูลผ่าน API กลาง", () => {
  it("ไม่มีหน้า/เลย์เอาต์ที่อ่านชั้นข้อมูลตรง", () => {
    const script = path.resolve(process.cwd(), "../../scripts/data-api/check.mjs");
    let out = "";
    try {
      out = execFileSync(process.execPath, [script, "--list"], { encoding: "utf8" });
    } catch (error) {
      out = String((error as { stdout?: string }).stdout ?? error);
      throw new Error(`ยังมีหน้าอ่านฐานข้อมูลตรง:\n${out}`);
    }
    expect(out).toContain(": 0");
  });
});
