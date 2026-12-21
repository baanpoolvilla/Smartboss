import { beforeEach, describe, expect, it, vi } from "vitest";

/** readData ต้องเด้งกลับ/ตอบไม่พบเอง เมื่อ loader ตอบมาแบบนั้น — หน้าที่ลืมเช็กจะได้ไม่ error */
const { result } = vi.hoisted(() => ({ result: { current: {} as unknown } }));
vi.mock("next/headers", () => ({ cookies: async () => "" }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`);
  },
  notFound: () => {
    throw new Error("notFound");
  },
}));
vi.mock("@smartboss/auth", () => ({ requireOrg: async () => ({ orgId: "o", userId: "u" }), requireAuth: async () => ({ userId: "u" }) }));
vi.mock("@/lib/data-api/registry", () => ({ loaders: { "x.y": async () => result.current } }));

import { readData } from "@/lib/data-api/read";

const read = () => readData("x.y" as never);

describe("readData", () => {
  beforeEach(() => vi.stubEnv("WEB_READS_VIA_API", ""));

  it("loader ตอบ redirect → เด้งไปหน้านั้น", async () => {
    result.current = { redirect: "/" };
    await expect(read()).rejects.toThrow("redirect:/");
  });

  it("loader ตอบ notFound → หน้าไม่พบ", async () => {
    result.current = { notFound: true };
    await expect(read()).rejects.toThrow("notFound");
  });

  it("ข้อมูลปกติ (รวม redirect ว่าง) ส่งกลับตามเดิม", async () => {
    result.current = { redirect: undefined, notFound: false, rows: [1] };
    await expect(read()).resolves.toEqual({ redirect: undefined, notFound: false, rows: [1] });
  });
});
