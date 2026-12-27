/** ตัวซิงก์แบบเดิมหลังถูกถอด (เปลี่ยนหน้า) ต้องไม่อ่าน/เขียน store อีก — ตอนนั้นอาจเป็นโพสต์ย่อหรือ [] ของ feed-window-sync */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { create } from "zustand";

const effects = vi.hoisted(() => [] as (() => void | (() => void))[]);
const listeners = vi.hoisted(() => [] as ((event: any) => void)[]);
vi.mock("react", () => ({ useEffect: (f: () => void) => void effects.push(f), useRef: (current: unknown) => ({ current }) }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/lib/area-tx/more-ui", () => ({ useMoreUiTx: () => Object.assign((k: string) => k, { raw: (k: string) => k }) }));
vi.mock("@/lib/realtime-client", () => ({ realtimeStatus: () => "closed", subscribeRealtime: (f: (event: any) => void) => (listeners.push(f), () => {}) }));
vi.mock("@/lib/unsaved-work", () => ({ registerSyncProbe: () => () => {} }));

const { ServerStoreSync, handOverStore } = await import("./server-store-sync");

type Post = { id: string; title?: string; light?: boolean };
const real: Post[] = [{ id: "a", title: "A" }, { id: "b", title: "B" }];
const light: Post[] = [{ id: "a", light: true }, { id: "b", light: true }];
const json = (body: unknown, status = 200, version?: number) =>
  new Response(JSON.stringify(body), { status, headers: version ? { "X-Data-Version": String(version) } : {} });

let puts: any[];
let onPut: (n: number) => Response | Promise<Response>;
let server: { posts: Post[]; version: number };
let gets: number;

beforeEach(() => {
  vi.useFakeTimers();
  effects.length = 0;
  listeners.length = 0;
  puts = [];
  gets = 0;
  server = { posts: real, version: 1 };
  vi.stubGlobal("window", { addEventListener() {}, removeEventListener() {} });
  vi.stubGlobal("document", { addEventListener() {}, removeEventListener() {}, visibilityState: "visible" });
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "PUT") {
      puts.push(JSON.parse(String(init.body)));
      return onPut(puts.length);
    }
    // คำถามเลข version รวม (store-batch.ts) — ไม่ใช่การโหลดข้อมูล
    if (url.includes("?versions=")) return json({ versions: { "report-feed": server.version } });
    gets++;
    return json({ posts: server.posts }, 200, server.version);
  }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function mount(apiKey: "report-feed") {
  const store = create<{ posts: Post[] }>(() => ({ posts: [] }));
  ServerStoreSync({ apiKey, store, pollMs: false, select: (s) => ({ posts: s.posts }), apply: (s, slice) => ({ ...s, ...slice }) });
  const unmount = effects.pop()!() as () => void;
  await vi.advanceTimersByTimeAsync(0);
  return { store, unmount };
}
const rename = (store: Awaited<ReturnType<typeof mount>>["store"]) => store.setState({ posts: [{ id: "a", title: "แก้แล้ว" }, real[1]!] });
const sentOnlyMyEdit = (body: any) => {
  expect(body.patch.arrays.posts.remove).toEqual([]);
  expect(body.patch.arrays.posts.upsert).toEqual([{ id: "a", title: "แก้แล้ว" }]);
};

describe.each([["โพสต์ย่อ", light], ["ว่าง", [] as Post[]]])("หลังถูกถอด store เป็น%s", (_name, after) => {
  it("ลองใหม่ด้วยของที่ค้างตอนถอด ไม่ใช่ของใน store", async () => {
    const { store, unmount } = await mount("report-feed");
    // รอบแรก + รอบที่ยิงตอนถอดพลาดทั้งคู่ → ตั้งเวลาลองใหม่หลังถูกถอด
    onPut = (n) => (n <= 2 ? json({}, 500) : json({ ok: true, version: 2 }));
    rename(store);
    await vi.advanceTimersByTimeAsync(500);
    unmount();
    store.setState({ posts: after });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(puts).toHaveLength(3);
    sentOnlyMyEdit(puts[2]);
  });

  it("กำลังส่งอยู่แล้วชน 409: รวมบนสำเนา ไม่แตะ store", async () => {
    const { store, unmount } = await mount("report-feed");
    let release!: () => void;
    onPut = (n) =>
      n === 1 ? new Promise((done) => (release = () => done(json({}, 409)))) : json({ ok: true, version: 3 });
    rename(store);
    await vi.advanceTimersByTimeAsync(500);
    unmount();
    store.setState({ posts: after });
    server = { posts: [...real, { id: "c", title: "ของคนอื่น" }], version: 2 };
    release();
    await vi.advanceTimersByTimeAsync(10_000);
    sentOnlyMyEdit(puts[1]);
    expect(puts[1].baseVersion).toBe(2);
    expect(store.getState().posts).toBe(after);
  });

  it("ถูกปฏิเสธหลังถอด: ไม่โหลดมาทับ ไม่ส่งซ้ำ", async () => {
    const { store, unmount } = await mount("report-feed");
    let release!: () => void;
    onPut = () => new Promise((done) => (release = () => done(json({}, 400))));
    rename(store);
    await vi.advanceTimersByTimeAsync(500);
    unmount();
    store.setState({ posts: after });
    const before = gets;
    release();
    await vi.advanceTimersByTimeAsync(100_000);
    expect(gets).toBe(before);
    expect(store.getState().posts).toBe(after);
  });
});

it("รับช่วงจากตัวซิงก์แบบทีละช่วง: ใช้ของบนจอต่อเลย การแก้ที่ยังไม่ส่งไม่ถูกโหลดมาทับ", async () => {
  const store = create<{ posts: Post[] }>(() => ({ posts: [{ id: "a", title: "แก้แล้ว" }, real[1]!] }));
  handOverStore("report-feed", 5, { posts: real }, true);
  onPut = () => json({ ok: true, version: 6 });
  ServerStoreSync({ apiKey: "report-feed", store, pollMs: false, select: (s) => ({ posts: s.posts }), apply: (s, slice) => ({ ...s, ...slice }) });
  const unmount = effects.pop()!() as () => void;
  await vi.advanceTimersByTimeAsync(500);
  expect(gets).toBe(0);
  expect(puts[0].baseVersion).toBe(5);
  sentOnlyMyEdit(puts[0]);
  unmount();
});

it("รับช่วงแล้วถามของใหม่รอบถัดไปเลย (อาจมีคนบันทึกระหว่างเปลี่ยนตัว)", async () => {
  const store = create<{ posts: Post[] }>(() => ({ posts: real }));
  handOverStore("report-feed", 5, { posts: real }, true);
  server = { posts: [...real, { id: "c", title: "ของคนอื่น" }], version: 6 };
  ServerStoreSync({ apiKey: "report-feed", store, pollMs: 60_000, select: (s) => ({ posts: s.posts }), apply: (s, slice) => ({ ...s, ...slice }) });
  const unmount = effects.pop()!() as () => void;
  // รอบถัดไป 4 วินาที + ช่วงรวมคำถามเลข version 0.1 วินาที
  await vi.advanceTimersByTimeAsync(4100);
  expect(gets).toBe(1);
  expect(store.getState().posts).toHaveLength(3);
  unmount();
});

it("รอบเช็คเองแล้วเลข version ไม่เปลี่ยน: ถามรวมอย่างเดียว ไม่โหลดข้อมูล", async () => {
  const store = create<{ posts: Post[] }>(() => ({ posts: real }));
  handOverStore("report-feed", 5, { posts: real }, true);
  server = { posts: real, version: 5 };
  ServerStoreSync({ apiKey: "report-feed", store, pollMs: 60_000, select: (s) => ({ posts: s.posts }), apply: (s, slice) => ({ ...s, ...slice }) });
  const unmount = effects.pop()!() as () => void;
  await vi.advanceTimersByTimeAsync(130_000);
  expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).includes("?versions=report-feed"))).toBe(true);
  expect(gets).toBe(0);
  unmount();
});

const mountHandedOver = () => {
  const store = create<{ posts: Post[] }>(() => ({ posts: real }));
  handOverStore("report-feed", 5, { posts: real }, true);
  ServerStoreSync({ apiKey: "report-feed", store, pollMs: 60_000, select: (s) => ({ posts: s.posts }), apply: (s, slice) => ({ ...s, ...slice }) });
  return { store, unmount: effects.pop()!() as () => void };
};

it("ระหว่างรอเลข version มีสัญญาณให้โหลดแทรก: ส่วนที่เปลี่ยนประกอบบนชุดล่าสุด ของรอบแรกไม่หาย", async () => {
  const add = (id: string, version: number) =>
    new Response(JSON.stringify({ deltas: [{ arrays: { posts: { upsert: [{ id }], remove: [] } }, set: {}, unset: [] }] }), {
      headers: { "X-Data-Version": String(version), "X-Delta": "1" },
    });
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url.includes("?versions=")) return json({ versions: { "report-feed": 7 } });
    const known = (init?.headers as Record<string, string> | undefined)?.["X-Known-Version"];
    return known === "5" ? add("c", 6) : add("d", 7);
  }));
  const { store, unmount } = mountHandedOver();
  await vi.advanceTimersByTimeAsync(4050); // รอบเช็คเริ่มแล้ว คำถามรวมยังไม่ถูกส่ง
  listeners.forEach((f) => f({ type: "store.changed", key: "report-feed", version: 6 }));
  await vi.advanceTimersByTimeAsync(500);
  expect(store.getState().posts.map((p) => p.id)).toEqual(["a", "b", "c", "d"]);
  unmount();
});

it("ถามเลข version รวมไม่ได้: กลับไปถามรายคีย์แบบเดิม", async () => {
  vi.stubGlobal("fetch", vi.fn(async (url: string) =>
    url.includes("?versions=") ? json({}, 500) : json({ posts: [...real, { id: "c" }] }, 200, 6)
  ));
  const { store, unmount } = mountHandedOver();
  await vi.advanceTimersByTimeAsync(4200);
  expect(store.getState().posts).toHaveLength(3);
  unmount();
});

it("คีย์ที่ยังไม่เคยบันทึก: ถามรายคีย์ครั้งเดียว รอบต่อไปใช้คำถามรวม", async () => {
  let single = 0;
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url.includes("?versions=")) return json({ versions: { "report-feed": 0 } });
    if (url.includes("?keys=")) return json({ stores: { "report-feed": { data: null, version: 0 } } });
    single++;
    return new Response("null", { headers: { "X-Data-Version": "0" } });
  }));
  const store = create<{ posts: Post[] }>(() => ({ posts: [] }));
  ServerStoreSync({ apiKey: "report-feed", store, pollMs: 60_000, select: (s) => ({ posts: s.posts }), apply: (s, slice) => ({ ...s, ...slice }) });
  const unmount = effects.pop()!() as () => void;
  await vi.advanceTimersByTimeAsync(65_000);
  const after = single;
  await vi.advanceTimersByTimeAsync(300_000);
  expect(single).toBe(after);
  unmount();
});
