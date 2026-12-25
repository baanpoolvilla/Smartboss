/** ฟีดแบบถือไม่ครบ: โพสต์ที่เครื่องไม่ได้ถือต้องไม่หายไม่ว่ากรณีใด — TOR แถว 153 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const rows = new Map<string, { data: any; version: number }>();
let beforeWrite: (() => void) | null = null;
vi.mock("@smartboss/database", () => ({
  prisma: {
    reportTaskStore: {
      findUnique: vi.fn(async ({ where, select }: any) => {
        const row = rows.get(`${where.orgId_key.orgId}:${where.orgId_key.key}`);
        return row ? (select?.data ? structuredClone(row) : { version: row.version }) : null;
      }),
      updateMany: vi.fn(async ({ where, data }: any) => {
        beforeWrite?.();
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
vi.mock("@smartboss/auth", () => ({ requireOrg: vi.fn(async () => ({ orgId: "org-1", userId: "u-1" })) }));
const hooks = vi.hoisted(() => ({ sticker: vi.fn(async () => {}), refund: vi.fn(async () => {}) }));
vi.mock("./db/report-feed-performance", () => ({ recordReportStickerEvents: hooks.sticker, refundDeletedReportRoundEvents: hooks.refund }));
vi.mock("./boss-brief/instant-review", () => ({ reviewNewReports: vi.fn(async () => {}) }));

const { prisma } = await import("@smartboss/database");
const { applyFeedWrite, feedPostsByIds, FeedWriteError, feedWindow, merge3 } = await import("./feed-window");
const { GET, PUT } = await import("@/app/api/report-task/feed-window/route");
const { PUT: PUT_FULL } = await import("@/app/api/report-task/store/[key]/route");
const { forgetDeltas } = await import("./db/store-delta-log");

const post = (id: string, day: number, extra: any = {}) => ({
  id, topicId: day % 2 ? "t1" : "t2", authorId: "u-1", createdAt: new Date(Date.UTC(2026, 0, 1 + day)).toISOString(), title: id, sections: [],
  pinned: false, savedBy: [], unreadFor: ["a", "b", "c"], reactions: {}, replies: [], ...extra,
});
const feed = (n: number) => ({ topics: [{ id: "t1", name: "หนึ่ง" }, { id: "t2", name: "สอง" }], posts: Array.from({ length: n }, (_, i) => post(`p${i}`, i)), albums: [], pinnedLinks: [], submitterGroups: [] });
const store = () => rows.get("org-1:report-feed")!;
const idsOf = (d: any) => d.posts.map((p: any) => p.id);

beforeEach(() => {
  rows.clear();
  beforeWrite = null;
  vi.clearAllMocks();
  forgetDeltas("org-1", "report-feed");
  (globalThis as any).__bigStoreRead?.clear();
  rows.set("org-1:report-feed", { data: feed(300), version: 7 });
  process.env.FEED_WINDOW = "1";
});

describe("applyFeedWrite", () => {
  it("แก้/เพิ่ม/ลบ เฉพาะที่สั่ง ที่เหลืออยู่ครบ ลำดับเดิม และไม่แก้ก้อนเดิม", () => {
    const now = feed(300);
    const copy = structuredClone(now);
    const { next, skipped } = applyFeedWrite(now, {
      lists: { posts: { add: [post("new", 400)], edit: [{ base: now.posts[299], mine: { ...now.posts[299], title: "แก้แล้ว" } }], remove: [now.posts[298]] } },
    });
    expect(idsOf(next)).toEqual([...copy.posts.map((p) => p.id).filter((id) => id !== "p298"), "new"]);
    expect((next.posts as any[]).find((p) => p.id === "p299").title).toBe("แก้แล้ว");
    expect(skipped).toEqual([]);
    expect(now).toEqual(copy);
  });

  it("เพิ่ม id ที่มีอยู่แล้ว = ไม่ทับ · แก้โพสต์ที่ถูกลบ = ไม่คืนชีพ · ลบซ้ำ = ไม่มีผล", () => {
    const now = feed(3);
    const r = applyFeedWrite(now, { lists: { posts: { add: [post("p1", 1, { title: "ทับ" })], edit: [{ base: post("หาย", 1), mine: post("หาย", 1, { title: "x" }) }], remove: [post("หายแล้ว", 2)] } } });
    expect(r.next).toEqual(now);
    expect(r.changed).toBe(false);
    expect(r.skipped).toEqual([{ list: "posts", id: "หาย", why: "gone" }, { list: "posts", id: "p1", why: "exists" }]);
  });

  it("แก้โพสต์เดียวกันพร้อมกัน: ของทั้งสองคนอยู่ครบ", () => {
    const base = post("p", 1, { reactions: { "👍": ["a"] }, replies: [{ id: "r1", text: "เดิม" }], pinnedAt: "x" });
    const mine = { ...base, title: "ชื่อใหม่", unreadFor: ["b", "c"], reactions: { "👍": ["a", "me"] }, pinnedAt: undefined };
    const theirs = { ...base, unreadFor: ["a", "c"], reactions: { "👍": ["a", "you"], "❤️": ["you"] }, replies: [{ id: "r1", text: "เดิม" }, { id: "r2", text: "ใหม่" }] };
    const got = merge3(base, mine, theirs) as any;
    expect(got).toMatchObject({ title: "ชื่อใหม่", unreadFor: ["c"], reactions: { "👍": ["a", "you", "me"], "❤️": ["you"] } });
    expect(got.replies.map((r: any) => r.id)).toEqual(["r1", "r2"]);
    expect("pinnedAt" in got).toBe(false);
    expect(merge3(base, mine, got)).toEqual(got); // ส่งซ้ำได้ผลเดิม
  });

  it("เอาหัวใจออก/ลบคอมเมนต์ ตอนมีคนอื่นแก้ด้วย", () => {
    const base = post("p", 1, { reactions: { "👍": ["me", "a"] }, replies: [{ id: "r1" }, { id: "r2" }] });
    const got = merge3(base, { ...base, reactions: { "👍": ["a"] }, replies: [{ id: "r2" }] }, { ...base, reactions: { "👍": ["me", "a", "b"] }, replies: [{ id: "r1" }, { id: "r2" }, { id: "r3" }] }) as any;
    expect(got.reactions["👍"]).toEqual(["a", "b"]);
    expect(got.replies).toEqual([{ id: "r2" }, { id: "r3" }]);
    // ลบทั้งช่อง: ของคนอื่นที่เพิ่งกดต้องอยู่
    expect(merge3({ "👍": ["me"] }, {}, { "👍": ["me", "you"] })).toEqual({ "👍": ["you"] });
    expect(merge3({ x: [{ id: "1" }] }, {}, { x: [{ id: "1" }, { id: "2" }] })).toEqual({ x: [{ id: "2" }] });
    expect(merge3({ "👍": ["me"], a: 1 }, { a: 1 }, { "👍": ["me"], a: 2 })).toEqual({ a: 2 });
  });

  it("ลบห้องแล้วโพสต์ที่ไม่ได้ถือยังอยู่", () => {
    const now = feed(10);
    const { next } = applyFeedWrite(now, { lists: { topics: { remove: [now.topics[0] as any] }, posts: { remove: [now.posts[9]] } } });
    expect(next.topics).toHaveLength(1);
    expect(next.posts).toHaveLength(9);
  });

  it.each([
    ["ส่งโพสต์ทั้งก้อน", { set: { posts: { mine: [] } } }],
    ["ก้อนแบบเดิม", { data: { posts: [] } }],
    ["patch แบบเดิม", { arrays: { posts: { upsert: [], remove: ["p1"] } } }],
    ["เรียงใหม่", { lists: { posts: { order: ["p1"] } } }],
    ["ลบโดยส่งแค่ id", { lists: { posts: { remove: ["p1"] } } }],
    ["แก้โดยไม่มีฉบับก่อนแก้", { lists: { posts: { edit: [{ mine: post("p1", 1) }] } } }],
    ["id ซ้ำ", { lists: { posts: { edit: [{ base: post("p1", 1), mine: post("p1", 1) }], remove: [post("p1", 1)] } } }],
    ["รายการที่ไม่รู้จัก", { lists: { อื่น: {} } }],
    ["ว่าง", null],
  ])("ไม่รับ: %s", (_name, write) => {
    expect(() => applyFeedWrite(feed(3), write)).toThrow(FeedWriteError);
  });
});

describe("feedWindow", () => {
  it("เลื่อนจนหมดได้ครบทุกโพสต์ ไม่ซ้ำ แม้มีคนโพสต์และลบระหว่างทาง", () => {
    let data: any = feed(230);
    data.posts[5].createdAt = data.posts[6].createdAt; // เวลาเท่ากัน
    data.posts[7].createdAt = "เสีย"; // ยังต้องเลื่อนเจอ
    const expected = new Set(idsOf(data));
    const seen: string[] = [];
    let before: string | undefined;
    for (let i = 0; i < 50; i++) {
      const w = feedWindow(data, { before, limit: 25 });
      expect(!!w.rest).toBe(i === 0);
      seen.push(...w.posts.map((p) => p.id));
      if (i === 1) data = { ...data, posts: [...data.posts.filter((p: any) => p.id !== seen[seen.length - 1]), post("มาใหม่", 999)] };
      if (!w.next) break;
      before = w.next;
    }
    expect(seen[0]).toBe("p229");
    expect(seen).toHaveLength(230);
    expect(new Set(seen)).toEqual(expected);
  });

  it("เฉพาะห้อง และตาม id", () => {
    const w = feedWindow(feed(20), { topicId: "t1", limit: 3 });
    expect(w.posts.map((p) => p.id)).toEqual(["p19", "p17", "p15"]);
    expect(w.total).toBe(10);
    expect(feedPostsByIds(feed(5), ["p1", "ไม่มี"])).toMatchObject({ posts: [{ id: "p1" }], missing: ["ไม่มี"] });
  });
});

const call = (body: unknown) => PUT(new Request("http://x/api/report-task/feed-window", { method: "PUT", body: JSON.stringify(body) }) as any);
const full = (data: unknown, expectedVersion: number) =>
  PUT_FULL(new Request("http://x/api/report-task/store/report-feed", { method: "PUT", body: JSON.stringify({ data, expectedVersion }) }) as any, { params: Promise.resolve({ key: "report-feed" }) });

describe("API /feed-window", () => {
  it("ปิดอยู่ (ค่าเริ่มต้น) = 404 ทั้งอ่านและเขียน ไม่แตะข้อมูล", async () => {
    delete process.env.FEED_WINDOW;
    expect((await call({ lists: { posts: { remove: [post("p1", 1)] } } })).status).toBe(404);
    expect((await GET(new Request("http://x/api/report-task/feed-window") as any)).status).toBe(404);
    expect(store().version).toBe(7);
  });

  it("อ่านชุดแรก: โพสต์ใหม่สุด + ห้อง + เลขรุ่น", async () => {
    const res = await GET(new Request("http://x/api/report-task/feed-window?limit=10") as any);
    const body = await res.json();
    expect(res.headers.get("X-Data-Version")).toBe("7");
    expect(body.posts).toHaveLength(10);
    expect(body.posts[0].id).toBe("p299");
    expect(body.rest.topics).toHaveLength(2);
  });

  it("มีคนบันทึกแทรกระหว่างทาง: คำนวณใหม่ ของทั้งคู่อยู่ครบ", async () => {
    let once = true;
    beforeWrite = () => {
      if (!once) return;
      once = false;
      const s = store();
      rows.set("org-1:report-feed", { data: { ...s.data, posts: [...s.data.posts, post("แทรก", 500)] }, version: s.version + 1 });
    };
    const res = await call({ lists: { posts: { add: [post("ของฉัน", 501)] } } });
    expect(await res.json()).toMatchObject({ ok: true, version: 9 });
    expect(idsOf(store().data)).toHaveLength(302);
    expect(idsOf(store().data)).toEqual(expect.arrayContaining(["แทรก", "ของฉัน", "p0"]));
  });

  it("ชนทุกครั้ง: ตอบ 409 ไม่บันทึกทับ", async () => {
    beforeWrite = () => rows.set("org-1:report-feed", { data: store().data, version: store().version + 1 });
    const res = await call({ lists: { posts: { add: [post("ของฉัน", 501)] } } });
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("feed_busy");
    expect(idsOf(store().data)).not.toContain("ของฉัน");
  });

  it("ส่งซ้ำเพราะไม่ได้รับคำตอบ: ไม่ซ้ำ ไม่เขียนอีก", async () => {
    const w = { lists: { posts: { add: [post("n", 501)] } } };
    await call(w);
    const v = store().version;
    expect(await (await call(w)).json()).toMatchObject({ ok: true, version: v, skipped: [] });
    expect(store().version).toBe(v);
  });

  it("คำขอผิดรูปแบบ / ยังไม่มีฟีด: 400 (ส่งซ้ำไม่ช่วย) และไม่แตะข้อมูล · ใหญ่เกิน 413", async () => {
    expect((await call({ set: { posts: { mine: [] } } })).status).toBe(400);
    expect((await call({ x: "x".repeat(8 * 1024 * 1024) })).status).toBe(413);
    expect(store().data.posts).toHaveLength(300);
    rows.clear();
    expect((await call({ lists: {} })).status).toBe(400);
    expect(rows.size).toBe(0);
  });

  it("ผ่านขั้นตอนเดิมหลังบันทึก: คะแนนสติกเกอร์และคืนคะแนนได้ก้อนเต็มก่อน/หลัง", async () => {
    await call({ lists: { posts: { remove: [post("p3", 3)] } } });
    for (const h of [hooks.sticker, hooks.refund]) {
      const [org, before, after] = h.mock.calls[0] as unknown as [string, any, any];
      expect([org, before.posts.length, after.posts.length]).toEqual(["org-1", 300, 299]);
    }
  });

  it("ตรวจรูปแบบรายงานยังทำงาน (400 จากเส้นทางเดิม)", async () => {
    store().data.topics[0].submissionRounds = [{ id: "r1", requiredTopics: ["ปัญหา"] }];
    const res = await call({ lists: { posts: { add: [post("n", 501, { topicId: "t1", roundId: "r1", title: "สั้น" })] } } });
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("report_format");
    expect(store().version).toBe(7);
  });

  it("สุ่ม 400 ครั้ง: เครื่องที่ถือไม่ครบปนกับเครื่องแบบเดิม — ไม่มีโพสต์หายนอกจากที่สั่งลบ", async () => {
    let seed = 5;
    const rand = (n: number) => ((seed = (seed * 1103515245 + 12345) % 2147483648) >>> 12) % n;
    const alive = new Set<string>(idsOf(store().data));
    const replies = new Map<string, Set<string>>();
    // เครื่องที่ถือไม่ครบ: ของในมืออาจเก่าหลายรุ่น
    const clients = await Promise.all(Array.from({ length: 4 }, async () => feedWindow(store().data, { limit: 20 }).posts as any[]));
    let n = 0;
    for (let i = 0; i < 400; i++) {
      const c = rand(5);
      const id = `n${n++}`;
      if (c === 4) {
        // เครื่องแบบเดิม ถือครบและเป็นรุ่นล่าสุด
        const s = store();
        expect((await full({ ...s.data, posts: [...s.data.posts, post(id, 400 + i)] }, s.version)).status).toBe(200);
        alive.add(id);
        continue;
      }
      const held = clients[c]!;
      const pick = held[rand(held.length)];
      const action = pick ? rand(5) : 0;
      if (action === 0) {
        const fresh = post(id, 400 + i);
        expect((await call({ lists: { posts: { add: [fresh] } } })).status).toBe(200);
        held.push(fresh);
        alive.add(id);
      } else if (action === 1 && held.length > 5) {
        expect((await call({ lists: { posts: { remove: [pick] } } })).status).toBe(200);
        held.splice(held.indexOf(pick), 1);
        alive.delete(pick.id);
      } else if (action === 2) {
        clients[c] = feedWindow(store().data, { limit: 20 }).posts as any[];
      } else {
        const mine = action === 3 ? { ...pick, replies: [...pick.replies, { id, text: "ตอบ" }] } : { ...pick, reactions: { ...pick.reactions, "👍": [...(pick.reactions["👍"] ?? []), id] } };
        expect((await call({ lists: { posts: { edit: [{ base: pick, mine }] } } })).status).toBe(200);
        held[held.indexOf(pick)] = mine;
        if (alive.has(pick.id)) replies.set(pick.id, (replies.get(pick.id) ?? new Set()).add(id));
      }
    }
    const end = store().data.posts as any[];
    expect(new Set(end.map((p) => p.id))).toEqual(alive);
    expect(end).toHaveLength(alive.size);
    // คอมเมนต์/หัวใจของทุกเครื่องบนโพสต์ที่ยังอยู่ ต้องครบ
    for (const [pid, marks] of replies) {
      const p = end.find((x) => x.id === pid);
      if (!p) continue;
      const got = new Set([...p.replies.map((r: any) => r.id), ...(p.reactions["👍"] ?? [])]);
      for (const m of marks) expect(got.has(m), `${pid} ขาด ${m}`).toBe(true);
    }
  }, 60_000);
});

describe("API /store/report-feed: ฟีดจากเครื่องที่ถือไม่ครบ", () => {
  const putRaw = (body: unknown) =>
    PUT_FULL(new Request("http://x/api/report-task/store/report-feed", { method: "PUT", body: JSON.stringify(body) }) as any, { params: Promise.resolve({ key: "report-feed" }) });
  const light = { light: true, id: "p3", topicId: "t1", authorId: "u-1", createdAt: post("p3", 3).createdAt };
  const untouched = () => expect(store()).toEqual({ data: feed(300), version: 7 });

  it("โพสต์ย่อทั้งก้อนหรือเฉพาะส่วน = 400 ไม่ทับรีพอตจริง", async () => {
    const data = feed(300);
    expect((await full({ ...data, posts: data.posts.map((p) => (p.id === "p3" ? light : p)) }, 7)).status).toBe(400);
    const res = await putRaw({ patch: { arrays: { posts: { upsert: [light], remove: [] } }, set: {}, unset: [] }, baseVersion: 7 });
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("feed_unsafe");
    untouched();
  });

  it("โพสต์หายยกชุด (posts: [] / เหลือแค่ของใหม่) = 400 ทั้งก้อนและเฉพาะส่วน", async () => {
    expect((await full({ ...feed(300), posts: [] }, 7)).status).toBe(400);
    expect((await full({ ...feed(300), posts: [post("n", 500)] }, 7)).status).toBe(400);
    expect((await putRaw({ patch: { arrays: { posts: { upsert: [], remove: idsOf(feed(300)) } }, set: {}, unset: [] }, baseVersion: 7 })).status).toBe(400);
    untouched();
  });

  it("ไม่บอกรุ่น (โหลดไม่สำเร็จ) ทับฟีดที่มีอยู่ไม่ได้ = 409 ให้ไปดึงมารวม · ยังไม่มีฟีด = สร้างได้", async () => {
    const mine = { topics: [], posts: [post("n", 500)], albums: [], pinnedLinks: [], submitterGroups: [] };
    expect((await putRaw({ data: mine, expectedVersion: null })).status).toBe(409);
    untouched();
    rows.clear();
    (prisma.reportTaskStore as any).upsert = vi.fn(async () => ({ version: 1 }));
    expect((await putRaw({ data: mine, expectedVersion: null })).status).toBe(200);
  });

  it("ลบทีละโพสต์ ลบหลายโพสต์ที่ค้างส่ง และลบทั้งห้อง ยังบันทึกได้", async () => {
    const data = feed(300);
    expect((await full({ ...data, posts: data.posts.slice(3) }, 7)).status).toBe(200);
    const rooms = { ...data, topics: data.topics.slice(1), posts: data.posts.slice(3).filter((p) => p.topicId !== "t1") };
    expect((await full(rooms, 8)).status).toBe(200);
  });

  it("ฉบับเก่าที่ขาดโพสต์ใหม่ของคนอื่นยังได้ 409 ให้รวมตามเดิม", async () => {
    expect((await full({ ...feed(300), posts: [] }, 6)).status).toBe(409);
  });
});
