import { describe, expect, it } from "vitest";

import { fileTooLargeMessage, MB } from "@/lib/file-limits";
import { containerFormatExt, genericUploadExt, isPhotoFile, programFileError } from "@/lib/upload-file-kind";

describe("genericUploadExt", () => {
  it.each([
    ["บริษัท ซัน สไมล์ เซอร์วิส789 จำกัด-190724.dwg", "dwg"],
    ["PLAN.DXF", "dxf"],
    ["model.skp", "skp"],
    ["art.psd", "psd"],
    ["archive.rar", "rar"],
    ["ไม่มีนามสกุล", "bin"],
  ])("รับ %s", (name, ext) => {
    expect(genericUploadExt(name)).toEqual({ ext });
  });

  it.each(["setup.exe", "run.BAT", "a.ps1", "page.html", "x.svg", "a.js"])("ไม่รับ %s", (name) => {
    expect(genericUploadExt(name)).toHaveProperty("error");
  });

  it("แชทรับ .html/.htm ได้ แต่ .svg/.php ยังไม่รับ", () => {
    expect(genericUploadExt("TOR-Review.html", { allowHtml: true })).toEqual({ ext: "html" });
    expect(genericUploadExt("page.HTM", { allowHtml: true })).toEqual({ ext: "htm" });
    expect(genericUploadExt("x.svg", { allowHtml: true })).toHaveProperty("error");
    expect(genericUploadExt("a.php", { allowHtml: true })).toHaveProperty("error");
    expect(genericUploadExt("setup.exe", { allowHtml: true })).toHaveProperty("error");
  });

  it.each(["virus.pdf", "fake.jpg", "fake.docx"])("เนื้อไฟล์ไม่ตรงกับนามสกุล %s ไม่รับ", (name) => {
    expect(genericUploadExt(name)).toHaveProperty("error");
  });
});

describe("isPhotoFile", () => {
  it.each(["image/jpeg", "image/png", "image/webp", "image/heic"])("%s เป็นรูป", (t) => {
    expect(isPhotoFile(t)).toBe(true);
  });
  it.each(["image/vnd.dwg", "image/vnd.dxf", "image/vnd.adobe.photoshop", "application/acad", ""])("%s ไม่ใช่รูป", (t) => {
    expect(isPhotoFile(t)).toBe(false);
  });
});

describe("programFileError", () => {
  it.each(["setup.exe", "RUN.BAT", "a.ps1", "a.js", "app.apk"])("ไม่รับ %s", (name) => {
    expect(programFileError(name)).toContain(".zip");
  });
  it.each(["page.html", "plan.dwg", "a.pdf", "a.zip", "ไม่มีนามสกุล"])("รับ %s", (name) => {
    expect(programFileError(name)).toBeNull();
  });
});

describe("fileTooLargeMessage", () => {
  const msg = (name: string | null) => fileTooLargeMessage({ name, size: 30 * MB }, 25 * MB);
  it("บอกขนาดจริง เพดาน และชวนบีบอัดไฟล์ทั่วไป", () => {
    expect(msg("plan.dwg")).toContain("30 MB");
    expect(msg("plan.dwg")).toContain("25 MB");
    expect(msg("plan.dwg")).toContain(".zip");
  });
  it("ไฟล์ที่บีบอัดแล้วไม่เล็กลงไม่ชวนบีบอัด", () => {
    expect(msg("a.zip")).toContain("Google Drive");
    expect(msg("a.zip")).not.toContain("บีบอัดเป็น");
    expect(msg("a.mp4")).not.toContain("บีบอัดเป็น");
    expect(msg("a.jpg")).toContain("ย่อรูป");
  });
  it("ไม่มีชื่อไฟล์ไม่ต่อท้ายคำแนะนำ", () => {
    expect(msg(null)).not.toContain("บีบอัด");
  });
});

describe("containerFormatExt — ไฟล์ที่เปลือกเหมือน zip/mp4", () => {
  const ftyp = (brand: string) => new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, ...Array.from(brand, (c) => c.charCodeAt(0))]);
  it.each(["งบ.ods", "รายงาน.odt", "สไลด์.odp", "a.pages", "a.numbers", "a.key", "ชิ้นงาน.3mf"])("%s ไม่กลายเป็น .zip", (n) => {
    expect(containerFormatExt(n, "application/zip", new Uint8Array())).toBe(n.split(".").pop());
  });
  it("อีเมล Outlook .msg ไม่กลายเป็น .doc", () => {
    expect(containerFormatExt("ใบเสนอราคา.msg", "application/msword", new Uint8Array())).toBe("msg");
    expect(containerFormatExt("รายงาน.doc", "application/msword", new Uint8Array())).toBeNull();
  });
  it("zip ธรรมดายังเป็น zip", () => {
    expect(containerFormatExt("แบบ.zip", "application/zip", new Uint8Array())).toBeNull();
  });
  it("รูป HEIC จาก iPhone ไม่กลายเป็นวิดีโอ", () => {
    expect(containerFormatExt("IMG_0001.HEIC", "video/mp4", ftyp("heic"))).toBe("heic");
    expect(containerFormatExt("photo", "video/mp4", ftyp("mif1"))).toBe("heic");
    expect(containerFormatExt("a.avif", "video/mp4", ftyp("avif"))).toBe("avif");
  });
  it("วิดีโอ mov/mp4 ยังเป็นวิดีโอ", () => {
    expect(containerFormatExt("IMG_0002.MOV", "video/mp4", ftyp("qt  "))).toBeNull();
    expect(containerFormatExt("a.mp4", "video/mp4", ftyp("isom"))).toBeNull();
  });
});
