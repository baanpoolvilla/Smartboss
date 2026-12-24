// TOR แถว 25–28, 81: คิวส่งแจ้งเตือน — ลองใหม่เฉพาะคนที่ยังไม่ได้ ไม่ส่งซ้ำคนที่ได้แล้ว · ปิดคิว = เหมือนเดิม
import { createECDH, generateKeyPairSync, randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  subs: [] as { id: string; userId: string; endpoint: string; p256dh: string; auth: string }[],
  logs: [] as { success: boolean; error: string | null }[],
  removed: [] as string[],
  dbDown: false,
  addMode: "ok" as "ok" | "down" | "late",
  jobs: [] as any[],
  processor: null as null | ((job: any) => Promise<void>),
}));

vi.mock("@smartboss/database", () => ({
  prisma: {
    webPushSubscription: {
      findMany: async ({ where }: any) => {
        if (h.dbDown) throw new Error("db down");
        return h.subs.filter((s) => where.userId.in.includes(s.userId) && (!where.id || where.id === s.id));
      },
      deleteMany: async ({ where }: any) => void h.removed.push(...where.id.in),
    },
    lineConfig: { findUnique: async () => ({ enabled: true, channelAccessToken: "tok" }) },
    user: { findFirst: async () => ({ lineUserId: "U1" }) },
    lineNotificationLog: { create: async ({ data }: any) => void h.logs.push({ success: data.success, error: data.error }) },
  },
}));
vi.mock("@/lib/realtime/server", () => ({ viewingEndpoints: async () => new Set<string>() }));
vi.mock("@/modules/report_task/lib/ssrf-guard", () => ({ BlockedAddressError: class extends Error {}, assertPublicHttpsUrl: async () => {} }));
vi.mock("@/modules/hr/lib/period-close", () => ({ computePeriodClose: async () => {} }));
vi.mock("ioredis", () => ({ default: class { on() {} } }));
vi.mock("bullmq", () => ({
  Queue: class {
    constructor(_n: string, private readonly o: any) {}
    on() {}
    push(name: string, data: any, opts: any) {
      if (h.jobs.some((j) => j.id === opts.jobId)) return; // Bull ไม่เพิ่มงานชื่อซ้ำ
      h.jobs.push({ id: opts.jobId, name, data, timestamp: Date.now(), attemptsMade: 0, opts: this.o.defaultJobOptions, state: "wait" });
    }
    async add(name: string, data: any, opts: any) {
      if (h.addMode === "down") throw new Error("redis down");
      this.push(name, data, opts);
      if (h.addMode === "late") await new Promise(() => {});
    }
    async addBulk(list: any[]) {
      for (const c of list) this.push(c.name, c.data, c.opts);
    }
  },
  Worker: class {
    constructor(name: string, fn: any) {
      if (name === "sb-push") h.processor = fn;
    }
    on() {}
  },
}));

/** เดินคิวจนหมด เหมือนตัวรับงานจริง: throw = ลองใหม่จนครบจำนวนครั้ง */
async function drain() {
  for (let job; (job = h.jobs.find((j) => j.state === "wait")); ) {
    try {
      await h.processor!(job);
      job.state = "done";
    } catch {
      job.attemptsMade++;
      if (job.attemptsMade >= job.opts.attempts) job.state = "failed";
    }
  }
}

const sent: { url: string; headers: Record<string, string> }[] = [];
let reply: (url: string, nth: number) => number | "network";
const count = (url: string) => sent.filter((s) => s.url === url).length;

function device(id: string, userId: string) {
  const ecdh = createECDH("prime256v1");
  h.subs.push({ id, userId, endpoint: `https://push/${id}`, p256dh: ecdh.generateKeys().toString("base64url"), auth: randomBytes(16).toString("base64url") });
}

beforeEach(() => {
  Object.assign(h, { subs: [], logs: [], removed: [], jobs: [], dbDown: false, addMode: "ok" });
  sent.length = 0;
  reply = () => 201;
  const jwk = generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey.export({ format: "jwk" });
  const pub = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x!, "base64url"), Buffer.from(jwk.y!, "base64url")]).toString("base64url");
  Object.assign(process.env, { VAPID_PUBLIC_KEY: pub, VAPID_PRIVATE_KEY: jwk.d, VAPID_SUBJECT: "mailto:a@b.c", QUEUE_BULL: "1", REDIS_URL: "redis://x" });
  vi.stubGlobal("fetch", async (url: string, init: { headers: Record<string, string> }) => {
    sent.push({ url, headers: init.headers });
    const r = reply(url, count(url));
    if (r === "network") throw new Error("ECONNRESET");
    return new Response(null, { status: r });
  });
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
  delete process.env.QUEUE_BULL;
  delete process.env.REDIS_URL;
});

const push = { orgId: "o", userIds: ["a", "b"], payload: { title: "t" } };
const line = { to: "org", orgId: "o", userId: "a", message: "m" } as const;

describe("คิวเปิด: Web Push", () => {
  it("เครื่องที่ล้มถูกลองใหม่ เครื่องที่ได้แล้วได้ครั้งเดียว", async () => {
    device("d1", "a");
    device("d2", "b");
    reply = (url, n) => (url.endsWith("d2") && n < 3 ? (n === 1 ? 503 : "network") : 201);
    const { queuedWebPush } = await import("@/lib/queue");
    await queuedWebPush(push);
    await drain();
    expect(count("https://push/d1")).toBe(1);
    expect(count("https://push/d2")).toBe(3);
    expect(h.jobs.every((j) => j.state === "done")).toBe(true);
  });

  it("404/410/400 ไม่ลองใหม่ · 404/410 ลบเครื่องทิ้ง", async () => {
    device("d1", "a");
    device("d2", "a");
    device("d3", "b");
    reply = (url) => ({ d1: 404, d2: 410, d3: 400 })[url.slice(-2)]!;
    const { queuedWebPush } = await import("@/lib/queue");
    await queuedWebPush(push);
    await drain();
    expect(sent).toHaveLength(3);
    expect(h.removed.sort()).toEqual(["d1", "d2"]);
  });

  it("ล้มตลอด = หยุดเมื่อครบ 5 ครั้ง", async () => {
    device("d1", "a");
    reply = () => 500;
    const { queuedWebPush } = await import("@/lib/queue");
    await queuedWebPush(push);
    await drain();
    expect(sent).toHaveLength(5);
  });

  it("งานแม่ถูกทำซ้ำ ไม่เพิ่มงานเครื่องเดิม", async () => {
    device("d1", "a");
    const { queuedWebPush } = await import("@/lib/queue");
    await queuedWebPush(push);
    await drain();
    h.jobs[0].state = "wait";
    await drain();
    expect(sent).toHaveLength(1);
  });

  it("ฐานข้อมูลล่มตอนแตกงาน = ลองใหม่ แล้วส่งได้", async () => {
    device("d1", "a");
    const { queuedWebPush } = await import("@/lib/queue");
    await queuedWebPush(push);
    h.dbDown = true;
    await expect(h.processor!(h.jobs[0])).rejects.toThrow("db down");
    h.dbDown = false;
    await drain();
    expect(sent).toHaveLength(1);
  });

  it("Redis ตอบช้าแต่งานเข้าไปแล้ว: ส่งตรงครั้งเดียว คิวไม่ส่งซ้ำ", async () => {
    device("d1", "a");
    h.addMode = "late";
    const { queuedWebPush } = await import("@/lib/queue");
    await queuedWebPush(push);
    expect(sent).toHaveLength(1);
    await drain();
    expect(sent).toHaveLength(1);
  });

  it("Redis ตอบช้าแต่คิวหยิบไปส่งก่อน: ทางส่งตรงไม่ส่งซ้ำ (Push และ LINE)", async () => {
    device("d1", "a");
    h.addMode = "late";
    const { queuedWebPush, queuedLine } = await import("@/lib/queue");
    const direct = vi.fn(async () => {});
    const waiting = [queuedWebPush(push), queuedLine(line, direct)];
    await drain();
    await Promise.all(waiting);
    expect(count("https://push/d1")).toBe(1);
    expect(sent).toHaveLength(2);
    expect(direct).not.toHaveBeenCalled();
  });

  it("Redis ล่ม = ส่งตรง", async () => {
    device("d1", "a");
    h.addMode = "down";
    const { queuedWebPush } = await import("@/lib/queue");
    await queuedWebPush(push);
    expect(sent).toHaveLength(1);
    expect(h.jobs).toHaveLength(0);
  });
});

describe("คิวเปิด: LINE", () => {
  it("ลองใหม่ด้วยรหัสเดิม · 409 = LINE รับไปแล้ว นับว่าสำเร็จ · จดผลบรรทัดเดียว", async () => {
    reply = (_u, n) => (n === 1 ? 500 : n === 2 ? "network" : 409);
    const { queuedLine } = await import("@/lib/queue");
    await queuedLine(line, async () => expect.unreachable());
    await drain();
    expect(sent).toHaveLength(3);
    expect(new Set(sent.map((s) => s.headers["X-Line-Retry-Key"])).size).toBe(1);
    expect(sent[0]!.headers["X-Line-Retry-Key"]).toMatch(/^[0-9a-f-]{36}$/);
    expect(h.logs).toEqual([{ success: true, error: null }]);
  });

  it("400 ไม่ลองใหม่ · ล้มครบ 5 ครั้งจดว่าไม่สำเร็จ", async () => {
    const { queuedLine } = await import("@/lib/queue");
    reply = () => 400;
    await queuedLine(line, async () => {});
    await drain();
    expect(sent).toHaveLength(1);
    expect(h.logs).toEqual([{ success: false, error: "HTTP 400" }]);
    reply = () => 503;
    await queuedLine(line, async () => {});
    await drain();
    expect(sent).toHaveLength(6);
    expect(h.logs).toHaveLength(2);
  });

  it("429: ยิงถี่ไปลองใหม่ได้ · โควตาเดือนหมดไม่ลอง", async () => {
    const { postLineOnce } = await import("@/lib/line-send");
    const answer = (message: string) => (async () => new Response(JSON.stringify({ message }), { status: 429 })) as unknown as typeof fetch;
    await expect(postLineOnce("t", "U", "m", "k", answer("The API rate limit has been exceeded"))).rejects.toThrow("429");
    await expect(postLineOnce("t", "U", "m", "k", answer("You have reached your monthly limit."))).resolves.toEqual({ ok: false, status: 429 });
  });
});

describe("คิวปิด = ทางเดิม", () => {
  it("push ส่งทันทีทุกเครื่องและตั้งเวลาลองใหม่ในหน่วยความจำ · LINE เรียกทางเดิมของผู้เรียก", async () => {
    delete process.env.QUEUE_BULL;
    device("d1", "a");
    device("d2", "b");
    reply = (url, n) => (url.endsWith("d2") && n === 1 ? 503 : 201);
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    const { queuedWebPush, queuedLine } = await import("@/lib/queue");
    await queuedWebPush(push);
    expect(sent).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(5_000);
    await vi.waitFor(() => expect(count("https://push/d2")).toBe(2));
    expect(count("https://push/d1")).toBe(1);
    const direct = vi.fn(async () => {});
    await queuedLine(line, direct);
    expect(direct).toHaveBeenCalledOnce();
    expect(h.jobs).toHaveLength(0);
  });
});
