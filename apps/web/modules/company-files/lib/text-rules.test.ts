import { describe, expect, it } from "vitest";
import { chunkText, cleanText, decodeText, MAX_TEXT_CHARS, ownedKey, textKindOf } from "./text-rules";

describe("chunkText", () => {
  it("ครบทุกส่วน ไม่เกินขนาด และซ้อนกัน", () => {
    const text = Array.from({ length: 400 }, (_, i) => `ข้อ${i} พนักงานต้องปฏิบัติ`).join("\n");
    const chunks = chunkText(text);
    expect(chunks.length).toBeGreaterThan(5);
    expect(chunks.every((c) => c.length <= 900)).toBe(true);
    for (let i = 0; i < 400; i++) expect(chunks.some((c) => c.includes(`ข้อ${i} พนักงานต้องปฏิบัติ`))).toBe(true);
  });
  it("ข้อความไม่มีช่องว่างเลยก็ตัดได้ ไม่วนไม่จบ ไม่ผ่าอีโมจิ", () => {
    const text = "ก".repeat(899) + "😀".repeat(1500);
    const chunks = chunkText(text);
    expect(chunks.every((c) => c.length <= 900 && !/\p{Surrogate}/u.test(c))).toBe(true);
    expect(chunkText("")).toEqual([]);
    expect(chunkText("สั้น")).toEqual(["สั้น"]);
  });
});

describe("ข้อความจากไฟล์", () => {
  it("ตัดอักขระที่ฐานข้อมูลเก็บไม่ได้ รวมสระอำ และจำกัดความยาว", () => {
    expect(cleanText("นํ้า\uFFFD")).toBe("น้ำ");
    expect(cleanText("ทํา\u0000งาน  ดี\r\n\n\n\nต่อ\f")).toBe("ทำงาน ดี\n\nต่อ");
    expect(cleanText("ก".repeat(MAX_TEXT_CHARS + 10))).toHaveLength(MAX_TEXT_CHARS);
  });
  it("อ่านไทยแบบ UTF-8 และแบบ Windows เดิม", () => {
    expect(decodeText(new TextEncoder().encode("ลา"))).toBe("ลา");
    expect(decodeText(new Uint8Array([0xc5, 0xd2]))).toBe("ลา");
  });
  it("รับเฉพาะชนิดที่อ่านได้ และ key ของบริษัทตัวเอง", () => {
    expect(["a.pdf", "a.DOCX", "a.xlsx", "a.md", "a.png", "a"].map(textKindOf)).toEqual(["pdf", "office", "office", "text", null, null]);
    expect(ownedKey("o1", "/api/files/o1/company-files/a.pdf")).toBe("o1/company-files/a.pdf");
    expect(ownedKey("o1", "/api/files/o2/company-files/a.pdf")).toBeNull();
    expect(ownedKey("o1", "/api/files/o1/../o2/a.pdf")).toBeNull();
    expect(ownedKey("o1", "https://x/o1/a.pdf")).toBeNull();
  });
});
