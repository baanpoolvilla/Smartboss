import { describe, expect, it } from "vitest";

import { errorCause, isNoise, routePath, safeMessage, safePage, safeStack, scrubText } from "@/lib/error-scrub";
import { fromConsole } from "@/lib/error-capture";

describe("error scrub", () => {
  it("ตัดรหัสลับและข้อมูลส่วนตัว", () => {
    const out = scrubText(
      'password="hunter2" token: abc123 Bearer zzz.yyy eyJhbGciOiJIUzI1.eyJzdWIiOiIx.c2ln somchai@example.com 081-234-5678 1103700123456 postgresql://u:pw@db/x ?q=secretword Key (email)=(a@b.co)',
    );
    for (const leak of ["hunter2", "abc123", "zzz.yyy", "c2ln", "somchai@", "081-234", "1103700", ":pw@", "secretword", "a@b.co"]) expect(out).not.toContain(leak);
  });

  it("ข้อความ Prisma เหลือแค่สาเหตุ ไม่มีข้อมูลที่ส่งเข้าไป", () => {
    const out = safeMessage("PrismaClientValidationError", '\nInvalid `prisma.user.create()` invocation:\n\n{\n  data: { name: "สมชาย ใจดี", salary: "x" }\n}\n\nUnknown argument `salary`.');
    expect(out).toContain("prisma.user.create");
    expect(out).toContain("Unknown argument");
    expect(out).not.toContain("สมชาย");
  });

  it("stack เหลือแต่ตำแหน่ง path ไม่มี query และโทเคน", () => {
    expect(safeStack("Error: ลับ\n    at save (a.ts:1:2)")).toBe("at save (a.ts:1:2)".padStart(22));
    expect(safePage("https://app.example/hr/leave?name=x#y")).toBe("/hr/leave");
    expect(safePage("/u/AbC123token/x")).toBe("/u/…/x");
    expect(routePath("/(shell)/hr/page")).toBe("/hr");
    expect(routePath("/(shell)/page")).toBe("/");
    expect(scrubText("node_modules/.pnpm/@prisma+client@5.22.0_prisma@5.22.0/x.js")).not.toContain("[email]");
  });

  it("ข้ามเรื่องที่ไม่ใช่ปัญหา", () => {
    expect(isNoise("Error", "NEXT_REDIRECT", "NEXT_REDIRECT;replace;/")).toBe(true);
    expect(isNoise("ChunkLoadError", "Loading chunk 12 failed")).toBe(true);
    expect(isNoise("TypeError", "x is not a function")).toBe(false);
    expect(isNoise("Error", 'data-api hr.page: 500 {"error":"x"}')).toBe(true);
    expect(isNoise("Error", "data-api hr.page: timeout")).toBe(false);
  });

  it("บอกสาเหตุ และอ่าน console.error ได้", () => {
    expect(errorCause("PrismaClientKnownRequestError", "deadlock")).toBe("database");
    expect(errorCause("TypeError", "x is undefined")).toBe("code");
    expect(fromConsole(["[m/leave] ref=a1b2c3", new Error("boom")])).toMatchObject({ message: "[m/leave] boom", ref: "a1b2c3" });
    expect(fromConsole(["[perf] slow query"])).toBeNull();
    expect(fromConsole(["ข้อความทั่วไป"])).toBeNull();
  });
});
