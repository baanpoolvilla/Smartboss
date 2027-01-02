import { describe, expect, it } from "vitest";
import { searchSystemGuide } from "./system-guide";

const admin = { pages: [{ path: "/admin/modules" }, { path: "/admin/audit" }], boss: true };
const staff = { pages: [{ path: "/" }, { path: "/hr" }], boss: false };

describe("คู่มือระบบของน้อง", () => {
  it("ถามเปิดปิดโมดูล ได้หน้าโมดูลพร้อมลิงก์", () => {
    expect(searchSystemGuide("ปิดโมดูลตรงไหน", admin)[0]).toMatchObject({ topic: "เปิดปิดโมดูลของบริษัท", link: "/admin/modules" });
  });
  it("พนักงานไม่ได้ลิงก์หน้าผู้ดูแล แต่รู้ว่าต้องให้ใครทำ", () => {
    const hit = searchSystemGuide("ปิดโมดูลตรงไหน", staff)[0]!;
    expect(hit).not.toHaveProperty("link");
    expect(hit).toHaveProperty("note");
  });
  it("หน้าบัญชีและแจ้งเตือนเปิดได้ทุกคน", () => {
    expect(searchSystemGuide("ตั้งค่าการแจ้งเตือน", staff)[0]).toMatchObject({ link: "/notifications/settings" });
  });
  it("ใช้คู่มือเริ่มต้นใช้งานของโมดูลด้วย และเรื่องที่ไม่มีคืนว่าง", () => {
    expect(searchSystemGuide("วันหยุดบริษัท เพิ่มยังไง", admin).some((h) => h.topic.startsWith("ระบบบุคคล"))).toBe(true);
    expect(searchSystemGuide("zzz qqq", admin)).toEqual([]);
  });
});
