import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

/** ลดความช้าของ API กลาง (TOR แถว 8, 63, 69) — ของที่เร็วขึ้นต้องให้ผลเหมือนเดิม และไม่ข้ามคน/ข้ามบริษัท */
const h = vi.hoisted(() => ({ users: {} as Record<string, unknown>, loads: [] as string[], claims: { sub: "u1", iat: 1000 } }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ value: "t" }), toString: () => "sb_access=t" }), headers: async () => ({ get: () => null }) }));
vi.mock("next/navigation", () => ({ redirect: () => {}, notFound: () => {} }));
vi.mock("@smartboss/auth", () => ({ requireOrg: async () => ({ orgId: "o", userId: "u" }), requireAuth: async () => ({ userId: "u" }) }));
vi.mock("@/lib/data-api/registry", () => ({ loaders: {} }));
vi.mock("../../../../packages/auth/user", () => ({
  loadAuthUser: async (id: string) => {
    h.loads.push(id);
    return h.users[id] ?? null;
  },
}));
vi.mock("../../../../packages/auth/jwt", () => ({ verifyAccessToken: async () => h.claims }));
vi.mock("../../../../packages/auth/two-factor-gate", () => ({ mustSetupTwoFactor: async () => false }));

import { decode, encode } from "@/lib/data-api/codec";
import { requestCache, requestScope } from "@/lib/request-cache";

/** ตัวแปลงชุดเดิม — ข้อความที่ส่งต้องเหมือนกันทุกตัวอักษร */
function before(v: unknown): unknown {
  if (v === undefined) return { $t: "u" };
  if (typeof v === "bigint") return { $t: "n", v: v.toString() };
  if (v === null || typeof v !== "object") return v;
  if (v instanceof Date) return { $t: "d", v: v.getTime() };
  if (Prisma.Decimal.isDecimal(v)) return { $t: "c", v: String(v) };
  if (v instanceof Map) return { $t: "m", v: [...v].map(([k, x]) => [before(k), before(x)]) };
  if (v instanceof Set) return { $t: "s", v: [...v].map(before) };
  if (Array.isArray(v)) return v.map(before);
  const entries = Object.entries(v).map(([k, x]) => [k, before(x)]);
  const out = Object.fromEntries(entries);
  return "$t" in out ? { $t: "o", v: entries } : out;
}

const sample = () => {
  const plain = { a: 1, b: "ข", c: null, d: [true, { e: "f" }] };
  return {
    plain,
    again: plain,
    at: new Date(0),
    money: new Prisma.Decimal("12.50"),
    big: 9n,
    map: new Map<unknown, unknown>([["k", { at: new Date(1) }], [2, undefined]]),
    set: new Set([new Date(2)]),
    none: undefined,
    list: [undefined, 1, [new Date(3)]],
    holes: Object.assign(new Array(3), { 1: new Date(4) }),
    escaped: { $t: "d", v: 5, inner: { $t: undefined } },
    proto: JSON.parse('{"__proto__":{"x":1},"y":2}'),
    protoDate: Object.fromEntries([["__proto__", new Date(6)]]),
    bare: Object.assign(Object.create(null), { z: 1 }),
    nan: [Number.NaN, -0],
  };
};

describe("codec", () => {
  it("ข้อความที่ส่งเหมือนตัวเดิมทุกตัวอักษร และไม่แก้ข้อมูลต้นทาง", () => {
    const input = sample();
    expect(encode(input)).toBe(JSON.stringify(before(sample())));
    expect(input).toEqual(sample());
  });

  it("แปลงกลับได้ค่าและชนิดเดิม", () => {
    const out = decode<ReturnType<typeof sample>>(encode(sample()));
    expect(out.at).toEqual(new Date(0));
    expect(Prisma.Decimal.isDecimal(out.money)).toBe(true);
    expect(out.big).toBe(9n);
    expect(out.map.get("k")).toEqual({ at: new Date(1) });
    expect(out.map.has(2)).toBe(true);
    expect([...out.set]).toEqual([new Date(2)]);
    expect("none" in out && out.none === undefined).toBe(true);
    expect(out.list).toEqual([undefined, 1, [new Date(3)]]);
    expect(out.escaped).toEqual({ $t: "d", v: 5, inner: { $t: undefined } });
    expect(Object.getOwnPropertyDescriptor(out.proto, "__proto__")?.value).toEqual({ x: 1 });
    expect(Object.getPrototypeOf(out.proto)).toBe(Object.prototype);
    expect(Object.getOwnPropertyDescriptor(out.protoDate, "__proto__")?.value).toEqual(new Date(6));
  });

  it("ฟังก์ชันและชนิดแปลกยังส่งไม่ได้", () => {
    expect(() => encode({ a: [() => 1] })).toThrow();
    expect(() => encode({ a: new (class Thing {})() })).toThrow();
  });
});

describe("requestCache", () => {
  const calls: string[] = [];
  const load = requestCache(async (orgId: string) => {
    calls.push(orgId);
    return { orgId };
  });
  const twice = (orgId: string) =>
    requestScope(async () => {
      const first = await load(orgId);
      await new Promise((r) => setTimeout(r, 5));
      return [first, await load(orgId)] as const;
    });

  beforeEach(() => (calls.length = 0));

  it("คำขอเดียวกันอ่านครั้งเดียว · คำขอที่ทำพร้อมกันไม่ใช้ค่าร่วมกัน", async () => {
    const [a, b, c] = await Promise.all([twice("A"), twice("B"), twice("A")]);
    expect(calls).toEqual(["A", "B", "A"]);
    expect(a[0]).toBe(a[1]);
    expect(a.map((x) => x.orgId)).toEqual(["A", "A"]);
    expect(b.map((x) => x.orgId)).toEqual(["B", "B"]);
    expect(c[0]).not.toBe(a[0]);
  });

  it("คำขอถัดไปอ่านใหม่ · งานที่ค้างหลังคำขอจบไม่ได้ค่าเก่า", async () => {
    let late!: Promise<unknown>;
    await requestScope(async () => {
      await load("A");
      late = new Promise((r) => setTimeout(r, 5)).then(() => load("A"));
    });
    await late;
    await requestScope(() => load("A"));
    expect(calls).toEqual(["A", "A", "A"]);
  });

  it("คำขอที่พังไม่ทิ้งค่าไว้", async () => {
    await expect(requestScope(async () => (await load("A"), Promise.reject(new Error("x"))))).rejects.toThrow("x");
    await requestScope(() => load("A"));
    expect(calls).toEqual(["A", "A"]);
  });
});

describe("สิทธิ์ของผู้ใช้ที่หน้าเว็บกับ API กลางอ่านร่วมกัน", () => {
  const user = (id: string, orgId: string, sessionsFrom: Date | null = null) => ({ id, orgId, roles: [], permissions: [`p.${id}`], sessionsFrom });
  /** Next แยกชุดโค้ดต่อเส้นทาง — จำลองด้วยการโหลดโมดูลใหม่ */
  const copy = async () => {
    vi.resetModules();
    return (await import("../../../../packages/auth/session")).getSession;
  };

  beforeEach(() => {
    (globalThis as { __sbLiveUsers?: Map<string, unknown> }).__sbLiveUsers?.clear();
    h.loads.length = 0;
    h.users = { u1: user("u1", "o1"), u2: user("u2", "o2") };
    h.claims = { sub: "u1", iat: 1000 };
    vi.useRealTimers();
  });

  it("สองชุดโค้ดอ่านฐานข้อมูลครั้งเดียว และคนละคนได้สิทธิ์ของตัวเอง", async () => {
    const [page, api] = [await copy(), await copy()];
    expect((await page())?.orgId).toBe("o1");
    expect((await api())?.orgId).toBe("o1");
    h.claims = { sub: "u2", iat: 1000 };
    expect(await api()).toMatchObject({ userId: "u2", orgId: "o2", permissions: ["p.u2"] });
    expect(h.loads).toEqual(["u1", "u2"]);
  });

  it("ครบ 2 วินาทีอ่านใหม่ — ปิดบัญชีมีผลเท่าเดิม", async () => {
    vi.useFakeTimers();
    const [page, api] = [await copy(), await copy()];
    expect(await page()).not.toBeNull();
    h.users = {};
    vi.advanceTimersByTime(2001);
    expect(await api()).toBeNull();
  });

  it("บัตรที่ออกก่อน sessionsFrom ยังใช้ไม่ได้ แม้ค่าผู้ใช้มาจากที่จำไว้", async () => {
    h.users = { u1: user("u1", "o1", new Date(2_000_000)) };
    const [page, api] = [await copy(), await copy()];
    h.claims = { sub: "u1", iat: 3000 };
    expect(await page()).not.toBeNull();
    h.claims = { sub: "u1", iat: 1000 };
    expect(await api()).toBeNull();
    expect(h.loads).toEqual(["u1"]);
  });
});

describe("เรียก API ในเครื่องเดียวกัน", () => {
  it("ขอแบบไม่บีบอัด · API คนละเครื่องยังบีบอัด", async () => {
    const sent: Record<string, string>[] = [];
    vi.stubGlobal("fetch", async (_url: string, init: { headers: Record<string, string> }) => (sent.push(init.headers), new Response("{}")));
    vi.stubEnv("WEB_READS_VIA_API", "1");
    vi.stubEnv("DATA_API_URL", "");
    const { readData } = await import("@/lib/data-api/read");
    await readData("x.a" as never);
    vi.stubEnv("DATA_API_URL", "http://api.internal");
    await readData("x.b" as never);
    expect(sent[0]!["accept-encoding"]).toBe("identity");
    expect(sent[1]!["accept-encoding"]).toBeUndefined();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
});
