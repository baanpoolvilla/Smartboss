/** ตัวซิงก์ของเครื่องที่ถือเนื้อหาไม่ครบ ยิงเข้าเส้นทาง API จริง (จำลองแค่ตารางในฐานข้อมูล) — TOR แถว 153 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  const { AsyncLocalStorage } = require("node:async_hooks") as typeof import("node:async_hooks");
  return { who: new AsyncLocalStorage<string>() };
});
const rows = new Map<string, { data: any; version: number }>();
vi.mock("@smartboss/database", () => ({
  prisma: {
    reportTaskStore: {
      findUnique: vi.fn(async ({ where, select }: any) => {
        const row = rows.get(`${where.orgId_key.orgId}:${where.orgId_key.key}`);
        return row ? (select?.data ? structuredClone(row) : { version: row.version }) : null;
      }),
      updateMany: vi.fn(async ({ where, data }: any) => {
        const k = `${where.orgId}:${where.key}`;
        const row = rows.get(k);
        if (!row || row.version !== where.version) return { count: 0 };
        rows.set(k, { data: structuredClone(data.data), version: row.version + 1 });
        return { count: 1 };
      }),
    },
  },
}));
vi.mock("@/lib/notify-push", () => ({ announceNotification: vi.fn() }));
vi.mock("@smartboss/auth", () => ({ requireOrg: vi.fn(async () => ({ orgId: "org-1", userId: h.who.getStore() ?? "u-1" })) }));
vi.mock("./db/report-feed-performance", () => ({ recordReportStickerEvents: vi.fn(async () => {}), refundDeletedReportRoundEvents: vi.fn(async () => {}) }));
vi.mock("./boss-brief/instant-review", () => ({ reviewNewReports: vi.fn(async () => {}) }));

const { FeedSync } = await import("./feed-sync");
const { lightPost } = await import("./feed-index");
const { GET, PUT } = await import("@/app/api/report-task/feed-window/route");
const { GET: GET_FULL, PUT: PUT_FULL } = await import("@/app/api/report-task/store/[key]/route");
const { forgetDeltas } = await import("./db/store-delta-log");
const { normalizeReportFeedSlice, useReportFeedStore } = await import("@/modules/report_task/store/report-feed-store");
const { useEmployeeStore } = await import("@/modules/report_task/store/employee-store");
type Slice = import("./feed-sync").FeedSlice;

const normalize = (raw: any) => normalizeReportFeedSlice(raw) as unknown as Slice;
const post = (id: string, day: number, extra: any = {}) => ({
  id, topicId: day % 2 ? "t1" : "t2", authorId: "u-9", createdAt: new Date(Date.UTC(2026, 0, 1, day)).toISOString(), editedAt: null, title: `เรื่อง ${id}`,
  sections: [{ id: "s", heading: "งาน", bullets: [`เนื้อหา ${id}`] }], images: [], tagIds: [], pinned: false, savedBy: [], unreadFor: ["u-1", "u-2", "u-3"], reactions: {}, stickerReactions: [], replies: [], ...extra,
});
const topic = (id: string) => ({ id, name: id, color: "#000", createdAt: "2026-01-01T00:00:00.000Z", minImages: 0, cutoffs: [] });
const server = () => rows.get("org-1:report-feed")!;
const onServer = (id: string) => server().data.posts.find((p: any) => p.id === id);

const fullRoute = (me: string, init?: RequestInit) => {
  const req = new Request("http://x/api/report-task/store/report-feed", init) as any;
  const ctx = { params: Promise.resolve({ key: "report-feed" }) };
  return h.who.run(me, () => (init?.method === "PUT" ? PUT_FULL(req, ctx) : GET_FULL(req, ctx)));
};

function client(me: string) {
  let state: Slice = { topics: [], posts: [], albums: [], pinnedLinks: [], submitterGroups: [] };
  const told: string[] = [];
  const calls: string[] = [];
  /** แทรกเหตุการณ์ระหว่างทาง: คืน Response = ตอบแทนเซิร์ฟเวอร์ */
  const net = { before: null as null | ((query: string, init?: RequestInit) => Promise<Response | void> | Response | void), after: null as null | ((query: string, res: Response, init?: RequestInit) => Promise<Response | void> | Response | void) };
  const switched: { version: number; slice: Slice }[] = [];
  const sync = new FeedSync({
    async full(init) {
      calls.push(`${init?.method ?? "GET"} full`);
      const early = await net.before?.("full", init);
      if (early) return early;
      const res = await fullRoute(me, init);
      return (await net.after?.("full", res, init)) ?? res;
    },
    switchedOff: (version, slice) => void switched.push({ version, slice }),
    async request(query, init) {
      calls.push(`${init?.method ?? "GET"} ${query}`);
      const early = await net.before?.(query, init);
      if (early) return early;
      const req = new Request(`http://x/api/report-task/feed-window${query}`, init) as any;
      const res = await h.who.run(me, () => (init?.method === "PUT" ? PUT(req) : GET(req)));
      return (await net.after?.(query, res, init)) ?? res;
    },
    read: () => state,
    write: (s) => void (state = s),
    normalize,
    held: () => false,
    tell: (w, d) => void told.push(d ? `${w}:${d}` : w),
  });
  const setPosts = (fn: (posts: any[]) => any[]) => {
    state = { ...state, posts: fn(state.posts) };
    sync.touched();
  };
  return {
    me, sync, told, calls, net, setPosts, switched,
    get state() { return state; },
    get: (id: string) => state.posts.find((p) => p.id === id) as any,
    edit: (id: string, fn: (p: any) => object) => setPosts((all) => all.map((p) => (p.id === id ? { ...p, ...fn(p) } : p))),
    setState(next: Partial<Slice>) { state = { ...state, ...next }; sync.touched(); },
    async open(...ids: string[]) { sync.want(ids); await sync.fetchBodies(); },
  };
}
type Client = ReturnType<typeof client>;
const start = async (me: string) => {
  const c = client(me);
  expect(await c.sync.attach()).toBe("ok");
  return c;
};
/** ในมือ = สิ่งที่เซิร์ฟเวอร์จะส่งให้ ทุกโพสต์ทุกช่อง (ย่อ/เต็มตามที่ถือ) */
const expectInStep = (c: Client) => {
  const want = normalize(JSON.parse(JSON.stringify(server().data)));
  const lights = normalize({ posts: JSON.parse(JSON.stringify(server().data.posts.map((p: any) => lightPost(p, c.me)))) }).posts;
  expect(c.sync.version).toBe(server().version);
  expect(c.state.posts.map((p) => p.id)).toEqual(want.posts.map((p) => p.id));
  // คำตอบที่ตัวเองเพิ่งพิมพ์อยู่เต็มในโพสต์ย่อได้ — ย่อก่อนเทียบ
  c.state.posts.forEach((p, i) => expect(p.light ? normalize({ posts: [lightPost(p, c.me)] }).posts[0] : p).toEqual(p.light ? lights[i] : want.posts[i]));
  expect({ ...c.state, posts: 0 }).toEqual({ ...want, posts: 0 });
};
const reply = (id: string, authorId: string, extra: object = {}) => ({ id, authorId, createdAt: "2026-02-01T00:00:00.000Z", body: `ตอบ ${id}`, images: [], reactions: {}, ...extra });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  rows.clear();
  forgetDeltas("org-1", "report-feed");
  (globalThis as any).__bigStoreRead?.clear();
  (globalThis as any).__feedBody?.clear(); // เลขรุ่นเริ่มใหม่ทุกเทสต์ (ของจริงเพิ่มอย่างเดียว)
  rows.set("org-1:report-feed", { data: { topics: [topic("t1"), topic("t2")], posts: Array.from({ length: 120 }, (_, i) => post(`p${i}`, i)), albums: [], pinnedLinks: [], submitterGroups: [] }, version: 7 });
  process.env.FEED_WINDOW = "1";
});
afterEach(() => vi.useRealTimers());

describe("โหลด", () => {
  it("เปิดมาได้ทุกโพสต์แบบย่อ แล้วได้เนื้อหาเฉพาะที่เลื่อนถึง", async () => {
    const c = await start("u-1");
    expect(c.state.posts).toHaveLength(120);
    expect(c.state.posts.every((p) => p.light)).toBe(true);
    await c.open("p119", "p118");
    expect(c.get("p119")).toEqual(post("p119", 119));
    expect(c.state.posts.filter((p) => !p.light)).toHaveLength(2);
    expectInStep(c);
    c.calls.length = 0;
    await c.open("p119"); // มีแล้วไม่ขอซ้ำ
    expect(c.calls).toEqual([]);
  });

  it("ขอหลายโพสต์แบ่งเป็นชุดละ 50", async () => {
    const c = await start("u-1");
    c.calls.length = 0;
    await c.open(...c.state.posts.map((p) => p.id));
    expect(c.calls).toHaveLength(3);
    expect(c.state.posts.some((p) => p.light)).toBe(false);
    expectInStep(c);
  });

  it("ปิดสวิตช์ / ยังไม่มีฟีด / ข้อมูลไม่มี id = ให้ใช้แบบเดิม · เน็ตหลุด = ลองใหม่", async () => {
    delete process.env.FEED_WINDOW;
    expect(await client("u-1").sync.attach()).toBe("unsupported");
    process.env.FEED_WINDOW = "1";
    const c = client("u-1");
    c.net.before = () => { throw new Error("offline"); };
    expect(await c.sync.attach()).toBe("failed");
    expect(c.told).toEqual(["load-failed"]);
    c.net.before = null;
    expect(await c.sync.attach()).toBe("ok");
    server().data.posts.push({ title: "ไม่มี id" });
    server().version++;
    expect(await client("u-1").sync.attach()).toBe("unsupported");
    rows.clear();
    expect(await client("u-1").sync.attach()).toBe("unsupported");
  });

  it("เนื้อหามาถึงตอนมีของที่ยังไม่บันทึก: ไม่ทับกัน", async () => {
    const c = await start("u-1");
    c.edit("p5", () => ({ unreadFor: [] }));
    await c.open("p5");
    expect(c.get("p5")).toMatchObject({ title: "เรื่อง p5", unreadFor: ["u-2", "u-3"] });
    await c.sync.flush();
    expect(onServer("p5")).toEqual(post("p5", 5, { unreadFor: ["u-2", "u-3"] }));
    expectInStep(c);
  });

  it("เนื้อหาที่เก่ากว่ารุ่นที่ถือ ไม่ถูกนำมาใช้", async () => {
    const c = await start("u-1");
    const other = await start("u-2");
    await other.open("p5");
    c.net.after = async (q) => {
      if (!q.startsWith("?ids")) return;
      c.net.after = null;
      other.edit("p5", () => ({ title: "ใหม่กว่า" }));
      await other.sync.flush();
      await c.sync.pull();
    };
    await c.open("p5");
    await c.sync.fetchBodies();
    expect(c.get("p5").title).toBe("ใหม่กว่า");
    expectInStep(c);
  });
});

describe("แก้/ลบ/ตอบ โพสต์ที่ไม่ได้โหลดเนื้อหา", () => {
  it("อ่านแล้ว ปักหมุด บันทึก ตอบ: เนื้อหาจริงบนเซิร์ฟเวอร์ไม่หาย", async () => {
    const c = await start("u-1");
    expect(c.get("p3").light).toBe(true);
    c.edit("p3", (p) => ({ unreadFor: [], pinned: true, savedBy: ["u-1"], replies: [...p.replies, reply("r1", "u-1")] }));
    await c.sync.flush();
    expect(onServer("p3")).toEqual(post("p3", 3, { unreadFor: ["u-2", "u-3"], pinned: true, savedBy: ["u-1"], replies: [reply("r1", "u-1")] }));
    expect(server().data.posts).toHaveLength(120);
    expect(server().data.posts.filter((p: any) => p.light)).toEqual([]);
  });

  it("ลบโพสต์ และลบห้องพร้อมโพสต์ทั้งห้อง", async () => {
    const c = await start("u-1");
    c.setPosts((all) => all.filter((p) => p.id !== "p4"));
    await c.sync.flush();
    expect(onServer("p4")).toBeUndefined();
    c.setState({ topics: c.state.topics.filter((t) => t.id !== "t1"), posts: c.state.posts.filter((p) => p.topicId !== "t1") });
    await c.sync.flush();
    expect(server().data.topics.map((t: any) => t.id)).toEqual(["t2"]);
    expect(server().data.posts).toHaveLength(59);
    expect(onServer("p2")).toEqual(post("p2", 2));
    expectInStep(c);
  });

  it("เซิร์ฟเวอร์ไม่รับโพสต์ย่อเป็นโพสต์ใหม่", async () => {
    const res = await PUT(new Request("http://x/api/report-task/feed-window", { method: "PUT", body: JSON.stringify({ lists: { posts: { add: [{ ...lightPost(post("x", 1) as any, "u-1"), id: "x" }] } } }) }) as any);
    expect(res.status).toBe(400);
    expect(onServer("x")).toBeUndefined();
  });
});

describe("ของคนอื่นที่เข้ามา", () => {
  it("แก้/ตอบ/ลบ/โพสต์ใหม่ นอกส่วนที่เลื่อนถึง", async () => {
    const c = await start("u-1");
    const other = await start("u-2");
    await c.open("p119");
    await other.open("p1", "p119");
    other.edit("p1", (p) => ({ title: "แก้โดยคนอื่น", replies: [...p.replies, reply("r-o", "u-2", { unreadFor: ["u-1"] })] }));
    other.setPosts((all) => [...all.filter((p) => p.id !== "p2"), post("ใหม่", 300, { authorId: "u-2" })]);
    await other.sync.flush();
    await c.sync.pull();
    expect(c.get("p1").replies).toHaveLength(1);
    expect(c.get("p2")).toBeUndefined();
    expect(c.state.posts.at(-1)!.id).toBe("ใหม่");
    expect(c.get("p119").light).toBeUndefined();
    expectInStep(c);
  });

  it("เปลี่ยนทีละหลายโพสต์ (อ่านทั้งห้อง): การ์ดที่เปิดอยู่ไม่กลับไปเป็นย่อ", async () => {
    const c = await start("u-1");
    const other = await start("u-2");
    await c.open("p119", "p118");
    other.setPosts((all) => all.map((p) => ({ ...p, unreadFor: p.unreadFor.filter((u: string) => u !== "u-2") })));
    await other.sync.flush();
    await c.sync.pull();
    expect(c.get("p119")).toMatchObject({ title: "เรื่อง p119", unreadFor: ["u-1", "u-3"] });
    expect(c.get("p119").light).toBeUndefined();
    expectInStep(c);
  });

  it("ส่วนต่างขาดช่วง (เซิร์ฟเวอร์เพิ่งเริ่มใหม่): ขอสารบัญใหม่ ของที่ยังไม่บันทึกอยู่ครบ", async () => {
    const c = await start("u-1");
    const other = await start("u-2");
    await c.open("p119");
    other.edit("p8", () => ({ pinned: true }));
    await other.sync.flush();
    forgetDeltas("org-1", "report-feed");
    c.edit("p9", () => ({ unreadFor: [] }));
    c.calls.length = 0;
    await c.sync.pull();
    expect(c.calls).toEqual(expect.arrayContaining(["GET ?index=1", "GET ?ids=p119"]));
    expect(c.get("p8").pinned).toBe(true);
    expect(c.get("p9").unreadFor).toEqual([]);
    await c.sync.flush();
    expect(onServer("p9").unreadFor).toEqual(["u-2", "u-3"]);
    expectInStep(c);
  });

  it("มีคนบันทึกก่อนเรา โดยที่เรายังไม่ได้ดึง: ไม่ข้ามรุ่น", async () => {
    const c = await start("u-1");
    const other = await start("u-2");
    other.edit("p8", (p) => ({ replies: [...p.replies, reply("r-o", "u-2")] }));
    await other.sync.flush();
    c.edit("p8", (p) => ({ replies: [...p.replies, reply("r-me", "u-1")] }));
    await c.sync.flush();
    expect(onServer("p8").replies.map((r: any) => r.id)).toEqual(["r-o", "r-me"]);
    expectInStep(c);
    await other.sync.pull();
    expectInStep(other);
  });
});

describe("บันทึกไม่ราบรื่น", () => {
  it("โพสต์ใหม่ถึงเซิร์ฟเวอร์แต่คำตอบหาย แล้วแก้ต่อ: ไม่ซ้ำ และที่แก้ไม่หาย", async () => {
    const c = await start("u-1");
    c.setPosts((all) => [...all, post("n", 300, { authorId: "u-1", title: "แรก" })]);
    c.net.after = (_q, _r, init) => {
      if (init?.method === "PUT") { c.net.after = null; throw new Error("คำตอบหาย"); }
    };
    await c.sync.flush();
    expect(onServer("n").title).toBe("แรก");
    expect(c.sync.pending).toBe(true);
    c.edit("n", () => ({ title: "แก้แล้ว" }));
    await c.sync.flush();
    await c.sync.flush();
    expect(server().data.posts.filter((p: any) => p.id === "n")).toHaveLength(1);
    expect(onServer("n").title).toBe("แก้แล้ว");
    expect(c.sync.pending).toBe(false);
    expectInStep(c);
  });

  it("เน็ตหลุดหลายครั้ง: ของในมืออยู่ครบ บอกผู้ใช้ แล้วบันทึกได้เอง", async () => {
    const c = await start("u-1");
    c.net.before = () => new Response("ล่ม", { status: 502 });
    c.edit("p1", (p) => ({ replies: [...p.replies, reply("r1", "u-1")] }));
    await c.sync.flush();
    await vi.advanceTimersByTimeAsync(2000);
    expect(c.told).toEqual(["save-retrying"]);
    expect(c.get("p1").replies).toHaveLength(1);
    c.net.before = null;
    await vi.advanceTimersByTimeAsync(5000);
    await vi.waitFor(() => expect(c.sync.pending).toBe(false));
    expect(c.told).toEqual(["save-retrying", "save-recovered"]);
    expect(onServer("p1").replies).toHaveLength(1);
    expectInStep(c);
  });

  it("แก้เพิ่มระหว่างกำลังบันทึก: ถูกส่งต่อ", async () => {
    const c = await start("u-1");
    c.net.before = (_q, init) => {
      if (init?.method !== "PUT") return;
      c.net.before = null;
      c.edit("p2", () => ({ unreadFor: [] }));
      void c.sync.flush();
    };
    c.edit("p1", () => ({ unreadFor: [] }));
    await c.sync.flush();
    await vi.waitFor(() => expect(c.sync.pending).toBe(false));
    expect([onServer("p1"), onServer("p2")].map((p) => p.unreadFor)).toEqual([["u-2", "u-3"], ["u-2", "u-3"]]);
    expectInStep(c);
  });

  it("รายงานขาดหัวข้อบังคับ: แจ้งเหตุผลเดิม และคืนของเซิร์ฟเวอร์", async () => {
    server().data.topics[0].submissionRounds = [{ id: "r1", requiredTopics: ["ปัญหา"] }];
    const c = await start("u-1");
    c.setPosts((all) => [...all, post("n", 301, { roundId: "r1", authorId: "u-1", title: "สั้น" })]);
    await c.sync.flush();
    expect(c.told).toHaveLength(1);
    expect(c.told[0]).toMatch(/^rejected:.+/);
    expect(c.get("n")).toBeUndefined();
    expectInStep(c);
  });

  it("ออกจากหน้าทันทีหลังแก้ แล้วกลับเข้ามา: บันทึกแล้ว และไม่โหลดใหม่ทั้งหมด", async () => {
    const c = await start("u-1");
    await c.open("p119");
    c.edit("p1", () => ({ unreadFor: [] }));
    expect(JSON.parse(c.sync.unloadBody()!).lists.posts.edit).toHaveLength(1);
    c.sync.detach();
    await vi.waitFor(() => expect(c.sync.pending).toBe(false));
    expect(onServer("p1").unreadFor).toEqual(["u-2", "u-3"]);
    c.calls.length = 0;
    expect(await c.sync.attach()).toBe("ok");
    expect(c.calls.filter((x) => x.includes("index"))).toEqual([]);
    expect(c.get("p119").light).toBeUndefined();
    expectInStep(c);
  });
});

describe("รุ่นที่ขยับไม่ใช่ของเรา", () => {
  it("คนอื่นลบห้องไปก่อน แล้วเราลบโพสต์ในห้องนั้น (ไม่มีอะไรให้บันทึก): ยังได้ของที่คนอื่นเปลี่ยน", async () => {
    const [c, other] = [await start("u-1"), await start("u-2")];
    other.setState({ topics: other.state.topics.filter((t) => t.id !== "t1"), posts: other.state.posts.filter((p) => p.topicId !== "t1") });
    await other.sync.flush();
    c.setPosts((all) => all.filter((p) => p.id !== "p1"));
    await c.sync.flush();
    expect(c.state.topics.map((t) => t.id)).toEqual(["t2"]);
    expect(c.state.posts).toHaveLength(60);
    expectInStep(c);
  });

  it("คนเดียวกันสองเครื่อง: เครื่องแรกอ่านแล้วและตอบ เครื่องสองแค่อ่าน — คำตอบต้องขึ้น", async () => {
    const [a, b] = [await start("u-1"), await start("u-1")];
    a.edit("p1", (p) => ({ unreadFor: [], replies: [...p.replies, reply("r-a", "u-1")] }));
    await a.sync.flush();
    b.edit("p1", () => ({ unreadFor: [] }));
    await b.sync.flush();
    expect(b.get("p1").replies.map((r: any) => r.id)).toEqual(["r-a"]);
    expectInStep(b);
  });

  it("คำตอบหาย แล้วระหว่างส่งซ้ำดึงโพสต์นั้นมาได้ก่อน และมีคนบันทึกต่อ: โพสต์ใหม่ของเราไม่หาย", async () => {
    const [c, other] = [await start("u-1"), await start("u-2")];
    c.net.after = (_q, _r, init) => { if (init?.method === "PUT") throw new Error("คำตอบหาย"); };
    c.setPosts((all) => [...all, post("n", 300, { authorId: "u-1" })]);
    await c.sync.flush();
    c.net.after = null;
    c.net.before = async (_q, init) => {
      if (init?.method !== "PUT") return;
      c.net.before = null;
      await c.sync.pull();
      other.edit("p7", () => ({ pinned: true }));
      await other.sync.flush();
    };
    await c.sync.flush();
    expect(c.get("n")).toBeDefined();
    expect(c.get("p7").pinned).toBe(true);
    expectInStep(c);
  });
});

describe("คำสั่งจริงของ store: ฟีดที่ถือแบบย่อ ต้องได้ข้อมูลบนเซิร์ฟเวอร์เท่ากับถือครบ", () => {
  const rich = () => {
    const posts = Array.from({ length: 12 }, (_, i) =>
      post(`p${i}`, i, {
        savedBy: i % 3 ? ["u-2"] : ["u-1", "u-3"], pinned: i % 5 === 0, tagIds: ["tag"], linkedTaskId: i % 4 ? undefined : "task-1",
        reactions: { "👍": ["u-2", "u-1"], "❤️": ["u-3"] }, stickerReactions: [{ id: `st${i}`, stickerId: "x", byUserId: "u-2", createdAt: "2026-01-02" }],
        images: [{ id: `im${i}`, name: "รูป.jpg", url: `/f/${i}.jpg`, mime: "image/jpeg", albumId: "a1" }],
        replies: [
          reply("r1", "u-2", { unreadFor: ["u-1", "u-3"], reactions: { "👍": ["u-1"] }, images: [{ id: "ri", name: "x.png", url: "/f/x.png" }], linkedTaskId: "task-2" }),
          reply("r2", "u-3", { unreadFor: ["u-2"], replyToId: "r1", highlightColor: "red" }),
          reply("r3", "u-3"),
        ],
      }),
    );
    return JSON.parse(JSON.stringify({ topics: [topic("t1"), { ...topic("t2"), visibility: { userIds: ["u-1", "u-2"] } }], posts, albums: [{ id: "a1", topicId: "t1", name: "อัลบั้ม", createdAt: "2026-01-01", createdBy: "u-1" }], pinnedLinks: [], submitterGroups: [] }));
  };
  const S = () => useReportFeedStore.getState();
  const slice = () => { const { topics, posts, albums, pinnedLinks, submitterGroups } = S(); return JSON.parse(JSON.stringify({ topics, posts, albums, pinnedLinks, submitterGroups })); };
  /** รหัสที่สุ่มใหม่ทุกครั้ง */
  const plain = (v: unknown) => JSON.parse(JSON.stringify(v).replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, "ID"));

  const actions: [string, () => unknown, string[]?][] = [
    ["อ่านทั้งห้อง", () => S().markTopicRead("t1", "u-1")],
    ["อ่านบางโพสต์", () => S().markPostsRead(["p1", "p2"], "u-1")],
    ["ทำเป็นยังไม่อ่าน/อ่านแล้ว", () => S().toggleUnread("p3", "u-1")],
    ["ปักหมุด", () => S().togglePin("p1")],
    ["ปลดหมุด", () => S().togglePin("p5")],
    ["บันทึกไว้", () => S().toggleSave("p1", "u-1")],
    ["เลิกบันทึก", () => S().toggleSave("p3", "u-1")],
    ["ซ่อนป้ายสาย", () => S().setLateBadgeHidden("p3", true)],
    ["ผูกงาน", () => S().setPostLinkedTask("p1", "task-9")],
    ["ผูกงานกับคอมเมนต์", () => S().setReplyLinkedTask("p1", "r2", "task-9")],
    ["การ์ดงาน", () => S().addTaskCardReply("p1", "u-1", { id: "task-9", title: "งาน" } as never)],
    ["ตอบ", () => S().addReply("p1", "u-1", "ข้อความ")],
    ["ลบคอมเมนต์", () => S().deleteReply("p1", "r1")],
    ["ลบโพสต์", () => S().removePost("p1")],
    ["ลบห้อง", () => S().removeTopic("t1")],
    ["โพสต์ใหม่", () => S().addPost("t2", "u-1", { title: "ใหม่", sections: [], images: [], tagIds: [] } as never)],
    ["ปักห้องโปรด", () => S().toggleFavoriteTopic("t1", "u-1")],
    ["ตั้งค่าห้อง", () => S().updateTopicSettings("t1", { name: "ชื่อใหม่" } as never)],
    // ปุ่มเหล่านี้อยู่บนการ์ด/แท็บไฟล์ ซึ่งโหลดเนื้อหาโพสต์แล้วเสมอ
    ["หัวใจ", () => S().toggleReaction("p1", "👍", "u-1"), ["p1"]],
    ["หัวใจคอมเมนต์", () => S().toggleReplyReaction("p1", "r1", "👍", "u-1"), ["p1"]],
    ["แก้โพสต์", () => S().editPost("p1", { title: "แก้", sections: [], images: [], tagIds: [] } as never), ["p1"]],
    ["แก้คอมเมนต์", () => S().editReply("p1", "r1", { body: "แก้", images: [] }), ["p1"]],
    ["เอาสติกเกอร์ออก", () => S().removeStickerReaction("p1", "st1", "u-1"), ["p1"]],
    ["ย้ายรูปเข้าอัลบั้ม", () => S().setImageAlbum("p1", "im1", "a2"), ["p1"]],
    ["ลบอัลบั้ม", () => S().removeAlbum("a1"), "all" as never],
  ];
  it.each(actions)("%s", async (_name, act, bodies) => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"], now: new Date("2026-03-01T00:00:00Z") });
    useEmployeeStore.setState({ employees: ["u-1", "u-2", "u-3", "u-9"].map((id) => ({ id, name: id, email: "", avatar: "", role: "", departmentId: "d1" })) as never });
    // แบบเดิม: ถือครบ บันทึกทั้งก้อน
    useReportFeedStore.setState({ ...normalizeReportFeedSlice(rich()), loaded: true });
    const untouched = slice();
    act();
    const full = plain(normalize(slice()));
    expect(slice()).not.toEqual(untouched);
    // แบบใหม่
    rows.set("org-1:report-feed", { data: rich(), version: 7 });
    const sync = new FeedSync({
      request: (q, init) => { const req = new Request(`http://x/api/report-task/feed-window${q}`, init) as any; return h.who.run("u-1", () => (init?.method === "PUT" ? PUT(req) : GET(req))); },
      full: (init) => fullRoute("u-1", init),
      switchedOff: () => { throw new Error("switched off"); },
      read: () => S() as unknown as Slice,
      write: (s) => useReportFeedStore.setState(s as never),
      normalize, held: () => false, tell: (w) => { throw new Error(w); },
    });
    expect(await sync.attach()).toBe("ok");
    expect(S().posts.every((p) => p.light)).toBe(true);
    sync.want((bodies as unknown) === "all" ? S().posts.map((p) => p.id) : (bodies ?? []));
    await sync.fetchBodies();
    act();
    await sync.flush();
    expect(server().version).toBe(8);
    expect(plain(normalize(server().data))).toEqual(full);
  });
});

it.each([1, 2, 3])("สุ่ม (ชุด %i): เครื่องแบบใหม่ 3 เครื่องปนแบบเดิม เน็ตหลุดเป็นระยะ — ไม่มีอะไรหาย ทุกเครื่องตรงกัน", async (from) => {
  let seed = from * 7919;
  const rand = (n: number) => ((seed = (seed * 1103515245 + 12345) % 2147483648) >>> 12) % n;
  const clients = await Promise.all(["u-1", "u-2", "u-3"].map(start));
  for (const c of clients) {
    c.net.before = () => { if (rand(12) === 0) throw new Error("หลุดก่อนถึง"); };
    c.net.after = () => { if (rand(12) === 0) throw new Error("หลุดก่อนได้คำตอบ"); };
  }
  const alive = new Set<string>(server().data.posts.map((p: any) => p.id));
  const marks = new Map<string, Set<string>>();
  const mark = (pid: string, id: string) => marks.set(pid, (marks.get(pid) ?? new Set()).add(id));
  const background: Promise<unknown>[] = [];
  for (let i = 0; i < 300; i++) {
    const id = `n${i}`;
    const c = clients[rand(4)];
    if (!c) {
      const s = server();
      const res = await PUT_FULL(new Request("http://x/api/report-task/store/report-feed", { method: "PUT", body: JSON.stringify({ data: { ...s.data, posts: [...s.data.posts, post(id, 400 + i)] }, expectedVersion: s.version }) }) as any, { params: Promise.resolve({ key: "report-feed" }) });
      if (res.status === 200) alive.add(id);
      continue;
    }
    const p = c.state.posts[rand(c.state.posts.length)] as any;
    const action = rand(9);
    if (action === 0) { c.setPosts((all) => [...all, post(id, 400 + i, { authorId: c.me })]); alive.add(id); }
    else if (action === 1 && rand(3) === 0) { c.setPosts((all) => all.filter((x) => x.id !== p.id)); alive.delete(p.id); }
    else if (action <= 3) { c.edit(p.id, (x) => ({ replies: [...x.replies, reply(id, c.me)] })); mark(p.id, id); }
    else if (action === 4) c.edit(p.id, (x) => ({ unreadFor: x.unreadFor.filter((u: string) => u !== c.me) }));
    else if (action === 5 && !p.light) { c.edit(p.id, (x) => ({ reactions: { ...x.reactions, "👍": [...(x.reactions["👍"] ?? []), id] } })); mark(p.id, id); }
    else if (action === 6) background.push(c.open(p.id));
    else if (action === 7) background.push(c.sync.pull());
    else background.push(c.sync.flush());
    if (rand(3) === 0) await Promise.all(background.splice(0));
  }
  await Promise.all(background);
  for (const c of clients) c.net.before = c.net.after = null;
  for (let round = 0; round < 4; round++)
    for (const c of clients) {
      await c.sync.flush();
      await vi.advanceTimersByTimeAsync(40_000);
      await vi.waitFor(() => expect(c.sync.pending).toBe(false));
      await c.sync.pull();
    }
  const end = server().data.posts as any[];
  expect(new Set(end.map((p) => p.id))).toEqual(alive);
  expect(end).toHaveLength(alive.size);
  for (const p of end) {
    expect(p.light).toBeUndefined();
    expect(p.title).toBe(`เรื่อง ${p.id}`);
    expect(p.sections[0].bullets).toEqual([`เนื้อหา ${p.id}`]);
    const got = [...p.replies.map((r: any) => r.id), ...(p.reactions["👍"] ?? [])];
    expect(new Set(got).size).toBe(got.length);
    expect([...(marks.get(p.id) ?? [])].filter((m) => !got.includes(m))).toEqual([]);
  }
  for (const c of clients) {
    expectInStep(c);
    expect(c.told.filter((t) => t.startsWith("rejected") || t === "too-large")).toEqual([]);
  }
}, 60_000);

describe("ปิดสวิตช์ตอนแท็บยังเปิดค้าง", () => {
  const turnOff = () => delete process.env.FEED_WINDOW;
  const settle = async (c: Client) => {
    for (let i = 0; i < 5; i++) await vi.advanceTimersByTimeAsync(40_000);
    await vi.waitFor(() => expect(c.sync.pending).toBe(false));
  };
  const answer = (c: Client) => c.edit("p3", (p) => ({ unreadFor: [], replies: [...p.replies, reply("r1", "u-1")] }));
  const saved = post("p3", 3, { unreadFor: ["u-2", "u-3"], replies: [reply("r1", "u-1")] });
  const handedOver = (c: Client) => {
    expect(c.switched).toHaveLength(1);
    expect(c.switched[0]!.version).toBe(server().version);
    expect(c.switched[0]!.slice.posts.some((p) => p.light)).toBe(false);
    expect(server().data.posts.filter((p: any) => p.light)).toEqual([]);
    expect(server().data.posts).toHaveLength(120);
    expect(c.sync.pending).toBe(false);
  };

  it("คำตอบที่ยังไม่บันทึกถูกบันทึกทางเดิม แล้วส่งมอบด้วยฟีดเต็ม", async () => {
    const c = await start("u-1");
    answer(c);
    turnOff();
    await c.sync.flush();
    await settle(c);
    expect(onServer("p3")).toEqual(saved);
    expect(c.state.posts.some((p) => p.light)).toBe(false);
    expect(c.get("p3").title).toBe("เรื่อง p3");
    handedOver(c);
    expect(c.told).toEqual([]);
    expect(await c.sync.attach()).toBe("unsupported");
  });

  it("ออกจากหน้าไปแล้วก็ยังบันทึกได้", async () => {
    const c = await start("u-1");
    answer(c);
    turnOff();
    c.sync.detach();
    await settle(c);
    expect(onServer("p3")).toEqual(saved);
    handedOver(c);
  });

  it("แท็บที่แค่เปิดค้าง (ดึงของใหม่ / เปิดโพสต์) ก็ย้ายเอง", async () => {
    for (const poke of [(c: Client) => c.sync.pull(), (c: Client) => c.open("p5")]) {
      process.env.FEED_WINDOW = "1";
      const c = await start("u-1");
      turnOff();
      await poke(c);
      await settle(c);
      expect(c.calls.some((x) => x.startsWith("PUT"))).toBe(false);
      handedOver(c);
    }
  });

  it("มีคนบันทึกแทรก (409) และเน็ตหลุดระหว่างย้าย: ของทั้งคู่อยู่ครบ ไม่ซ้ำ", async () => {
    const c = await start("u-1");
    answer(c);
    turnOff();
    let puts = 0;
    c.net.before = (q, init) => {
      if (q !== "full" || init?.method !== "PUT") return;
      puts++;
      if (puts === 1) {
        server().data.posts.find((p: any) => p.id === "p3").replies.push(reply("คนอื่น", "u-2"));
        server().version++;
      }
      if (puts === 2) throw new Error("offline");
    };
    await c.sync.flush();
    expect(c.switched).toEqual([]);
    await settle(c);
    expect(onServer("p3").replies.map((r: any) => r.id).sort()).toEqual(["r1", "คนอื่น"].sort());
    expect(onServer("p3").title).toBe("เรื่อง p3");
    handedOver(c);
  });

  it("แก้เพิ่มระหว่างกำลังบันทึกรอบส่งมอบ: ส่งตามไปก่อนส่งมอบ", async () => {
    const c = await start("u-1");
    answer(c);
    turnOff();
    let once = true;
    c.net.after = (q, _res, init) => {
      if (!once || q !== "full" || init?.method !== "PUT") return;
      once = false;
      c.edit("p4", () => ({ title: "แก้ระหว่างรอ" }));
    };
    await c.sync.flush();
    await settle(c);
    expect(onServer("p4").title).toBe("แก้ระหว่างรอ");
    expect(onServer("p3")).toEqual(saved);
    handedOver(c);
  });

  it("404 ระหว่าง deploy (ไม่มี feed_off) = เก็บไว้ลองใหม่ทางเดิม ไม่ย้าย", async () => {
    const c = await start("u-1");
    answer(c);
    c.net.before = () => new Response("not found", { status: 404 });
    await c.sync.flush();
    expect(c.sync.pending).toBe(true);
    c.net.before = null;
    await settle(c);
    expect(c.switched).toEqual([]);
    expect(c.calls.some((x) => x.endsWith("full"))).toBe(false);
    expect(onServer("p3")).toEqual(saved);
  });
});

describe("เซิร์ฟเวอร์ปฏิเสธถาวร", () => {
  it.each([400, 413])("%i: แจ้ง คืนของเซิร์ฟเวอร์ ไม่ส่งซ้ำ", async (status) => {
    const c = await start("u-1");
    c.edit("p3", () => ({ pinned: true }));
    if (status === 413) await c.open("p3");
    c.net.before = (_q, init) => {
      if (init?.method !== "PUT") return;
      // ของจริงจาก route: ส่งเกินเพดาน / คำขอที่ทำไม่ได้
      const body = status === 413 ? "x".repeat(8 * 1024 * 1024 + 1) : JSON.stringify({ set: { posts: { mine: [] } } });
      return h.who.run("u-1", () => PUT(new Request("http://x/api/report-task/feed-window", { method: "PUT", body }) as any));
    };
    await c.sync.flush();
    expect(c.told).toEqual([status === 413 ? "too-large" : "rejected"]);
    expect(c.get("p3").pinned).toBeFalsy();
    expect(c.sync.pending).toBe(false);
  });
});
