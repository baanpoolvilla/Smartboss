import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { htmlFileHeaders } from "@/lib/html-file-headers";
import { securityHeaderRules } from "@/lib/security-headers.mjs";

const { getPathMatch } = createRequire(import.meta.url)("next/dist/shared/lib/router/utils/path-match") as {
  getPathMatch: (source: string, options: object) => (path: string) => false | object;
};

/** หัวทั้งหมดที่ path นี้ได้ — ตัวจับคู่เดียวกับที่ Next ใช้ */
function headersFor(path: string) {
  const out: Record<string, string[]> = {};
  for (const rule of securityHeaderRules) {
    if (!getPathMatch(rule.source, { strict: true, removeUnnamedParams: true, sensitive: false })(path)) continue;
    for (const h of rule.headers) (out[h.key] ??= []).push(h.value);
  }
  return out;
}

describe("หัว HTTP ด้านความปลอดภัย", () => {
  it.each(["/", "/login", "/maintenance/work-orders", "/meetings", "/my", "/_next/static/x.js"])("%s ห้ามฝัง และได้ CSP ชุดเดียว", (p) => {
    const h = headersFor(p);
    expect(h["Content-Security-Policy"]).toHaveLength(1);
    expect(h["Content-Security-Policy"]![0]).toContain("frame-ancestors 'none'");
    expect(h["Content-Security-Policy-Report-Only"]).toHaveLength(1);
    expect(h["X-Content-Type-Options"]).toEqual(["nosniff"]);
  });

  it.each(["/m", "/m/today"])("%s (LINE Mini App) ฝังได้", (p) => {
    const h = headersFor(p);
    expect(h["Content-Security-Policy"]).toHaveLength(1);
    expect(h["Content-Security-Policy"]![0]).not.toContain("frame-ancestors");
  });

  it("/api ไม่มี CSP จาก config — ไม่ทับ sandbox ของ route", () => {
    const h = headersFor("/api/file-preview");
    expect(h["Content-Security-Policy"]).toBeUndefined();
    expect(h["X-Content-Type-Options"]).toEqual(["nosniff"]);
  });

  it("ไม่ปิดกล้อง ไมค์ ตำแหน่ง ที่แอปใช้อยู่", () => {
    const policy = headersFor("/")["Permissions-Policy"]![0]!;
    for (const used of ["camera", "microphone", "geolocation", "clipboard", "fullscreen", "display-capture", "autoplay"]) {
      expect(policy).not.toContain(used);
    }
  });

  it("ไฟล์ .html ที่อัปโหลดถูกแยก origin ชนิดอื่นไม่แตะ", () => {
    const value = htmlFileHeaders("text/html; charset=utf-8")["Content-Security-Policy"]!;
    expect(value).toMatch(/^sandbox /);
    expect(value).not.toContain("allow-same-origin");
    expect(htmlFileHeaders("application/pdf")).toEqual({});
  });
});
