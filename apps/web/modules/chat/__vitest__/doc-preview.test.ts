import { describe, expect, it } from "vitest";

import { parseCsv, previewKind, previewPageKey, previewPdfKey } from "@/lib/doc-preview";
import { sourceKeyOfThumb } from "@/lib/doc-thumb";
import { listZip, parse7zList } from "@/lib/zip-listing";

describe("previewKind", () => {
  it.each([
    ["/api/files/o/chat/a.pdf", "pages"],
    ["/api/files/o/chat/a.docx", "pages"],
    ["/api/files/o/chat/a.XLSX", "sheet"],
    ["/api/files/o/chat/a.ods", "sheet"],
    ["/api/files/o/chat/a.odt", "pages"],
    ["/api/files/o/chat/a.rtf", "pages"],
    ["/api/files/o/chat/a.heic", "pages"],
    ["/api/files/o/chat/a.tiff", "pages"],
    ["/api/files/o/chat/a.ai", "pages"],
    ["/api/files/o/chat/a.tsv", "text"],
    ["/api/files/o/chat/a.jpg", "image"],
    ["/api/files/o/chat/a.mov", "video"],
    ["/api/files/o/chat/a.avi", "video"],
    ["/api/files/o/chat/a.m4a", "audio"],
    ["/api/files/o/chat/a.dxf", "dxf"],
    ["/api/files/o/chat/a.eml", "email"],
    ["/api/files/o/chat/a.msg", "email"],
    ["/api/files/o/chat/a.7z", "archive"],
    ["/api/files/o/chat/a.pptx", "pages"],
    ["/api/files/o/chat/a.html", "text"],
    ["/api/files/o/chat/a.csv", "text"],
    ["/api/files/o/chat/a.txt", "text"],
    ["/api/files/o/chat/a.json", "text"],
    ["/api/files/o/chat/a.md", "text"],
    ["/api/files/o/chat/a.stl", "model"],
    ["/api/files/o/chat/a.GLB", "model"],
    ["/api/files/o/chat/a.obj", "model"],
    ["/api/files/o/chat/a.fbx", "model"],
    ["/api/files/o/chat/a.3mf", "model"],
    ["/api/files/o/chat/a.psd", "psd"],
    ["/api/files/o/chat/a.zip", "archive"],
    ["/api/files/o/chat/a.rar", "archive"],
    ["/api/files/o/chat/a.dwg", "none"],
    ["/api/files/o/chat/a.skp", "none"],
  ])("%s → %s", (url, kind) => {
    expect(previewKind(url)).toBe(kind);
  });
});

describe("ไฟล์ที่หน้าดูไฟล์สร้าง ใช้สิทธิ์ของไฟล์ต้นทาง", () => {
  const src = "org/company-files/x/สัญญา.docx";
  it.each([previewPdfKey(src), previewPageKey(src, 1), previewPageKey(src, 37), `${src}.thumb.png`, `${src}.preview.mp4`])("%s", (k) => {
    expect(sourceKeyOfThumb(k)).toBe(src);
  });
  it("ไฟล์ทั่วไปไม่เปลี่ยน", () => {
    expect(sourceKeyOfThumb("org/chat/a.png")).toBe("org/chat/a.png");
    expect(sourceKeyOfThumb("org/chat/report.p1.pdf")).toBe("org/chat/report.p1.pdf");
  });
});

describe("parseCsv", () => {
  it("แยกช่องที่มีจุลภาคในเครื่องหมายคำพูด และ BOM", () => {
    expect(parseCsv('﻿บ้าน,ยอด\r\nPT-MG1,"1,850"\nA,"พูด ""ว่า"""\n')).toEqual([
      ["บ้าน", "ยอด"],
      ["PT-MG1", "1,850"],
      ["A", 'พูด "ว่า"'],
    ]);
  });
  it("tsv แยกด้วยแท็บ", () => {
    const TAB = String.fromCharCode(9);
    const NL = String.fromCharCode(10);
    const tsv = [`ชื่อ${TAB}แผนก`, `สมชาย${TAB}ช่าง`, ""].join(NL);
    expect(parseCsv(tsv, 500, TAB)).toEqual([["ชื่อ", "แผนก"], ["สมชาย", "ช่าง"]]);
  });
  it("จำกัดจำนวนแถว", () => {
    expect(parseCsv("a\nb\nc\nd\n", 2)).toHaveLength(2);
  });
});

/** สร้างซิปเฉพาะสารบัญ (ไม่มีเนื้อไฟล์) — พอสำหรับทดสอบตัวอ่านรายชื่อ */
function fakeZip(entries: { name: Uint8Array; size: number; utf8: boolean }[]): Uint8Array {
  const parts: number[] = [];
  for (const e of entries) {
    const h = new DataView(new ArrayBuffer(46));
    h.setUint32(0, 0x02014b50, true);
    h.setUint16(8, e.utf8 ? 0x800 : 0, true);
    h.setUint32(24, e.size, true);
    h.setUint16(28, e.name.length, true);
    parts.push(...new Uint8Array(h.buffer), ...e.name);
  }
  const eocd = new DataView(new ArrayBuffer(22));
  eocd.setUint32(0, 0x06054b50, true);
  eocd.setUint16(8, entries.length, true);
  eocd.setUint16(10, entries.length, true);
  eocd.setUint32(12, parts.length, true);
  eocd.setUint32(16, 0, true);
  return new Uint8Array([...parts, ...new Uint8Array(eocd.buffer)]);
}

describe("listZip", () => {
  const utf8 = (s: string) => new TextEncoder().encode(s);
  it("ชื่อไฟล์ UTF-8 + โฟลเดอร์", () => {
    const z = fakeZip([
      { name: utf8("แบบบ้าน/"), size: 0, utf8: true },
      { name: utf8("แบบบ้าน/ผังชั้น1.pdf"), size: 1200, utf8: true },
    ]);
    expect(listZip(z)).toEqual({
      total: 2,
      entries: [
        { name: "แบบบ้าน/", dir: true, size: null },
        { name: "แบบบ้าน/ผังชั้น1.pdf", dir: false, size: 1200 },
      ],
    });
  });
  it("ชื่อไทยจาก Windows (windows-874 ไม่ติดธง UTF-8)", () => {
    // "บ้าน.txt" ใน TIS-620/windows-874
    const tis = new Uint8Array([0xba, 0xe9, 0xd2, 0xb9, 0x2e, 0x74, 0x78, 0x74]);
    expect(listZip(fakeZip([{ name: tis, size: 5, utf8: false }]))?.entries[0]?.name).toBe("บ้าน.txt");
  });
  it("ไม่ใช่ซิป → null", () => {
    expect(listZip(new TextEncoder().encode("hello world, not a zip file at all"))).toBeNull();
  });
  it("จำกัดจำนวนรายการ แต่บอกจำนวนจริง", () => {
    const z = fakeZip(Array.from({ length: 5 }, (_, i) => ({ name: utf8(`f${i}.txt`), size: i, utf8: true })));
    const l = listZip(z, 3)!;
    expect(l.entries).toHaveLength(3);
    expect(l.total).toBe(5);
  });
});

describe("parse7zList", () => {
  it("อ่านผล 7zz l -slt (rar/7z)", () => {
    const out = [
      "7-Zip 24.09", "", "Listing archive: /in.rar", "--", "Path = /in.rar", "Type = Rar5", "", "----------",
      `Path = แบบ${String.fromCharCode(92)}ผังชั้น1.pdf`, "Folder = -", "Size = 15000", "",
      "Path = แบบ", "Folder = +", "Size = 0", "",
      "Path = สัญญา.docx", "Size = 42000", "Attributes = A", "",
    ];
    expect(parse7zList(out)).toEqual([
      { name: "แบบ/ผังชั้น1.pdf", dir: false, size: 15000 },
      { name: "แบบ/", dir: true, size: null },
      { name: "สัญญา.docx", dir: false, size: 42000 },
    ]);
  });
  it("ไม่มีเส้นคั่น = ไม่มีรายการ", () => {
    expect(parse7zList(["ERROR: not an archive"])).toEqual([]);
  });
});
