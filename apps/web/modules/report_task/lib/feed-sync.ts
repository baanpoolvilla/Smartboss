import { applyFeedWrite, FEED_LISTS, merge3, type FeedItem, type FeedList, type FeedWrite, type FeedWriteResult, type ListWrite } from "./feed-window";
import { applyDelta, deepEqual, diffSlice, type StoreDelta } from "./store-delta";

/**
 * ตัวซิงก์ฟีดรายงานแบบโหลดเนื้อหาทีละช่วง (TOR แถว 153, FEED_WINDOW=1) — ไม่ผูกกับ React
 * ตัวต่อกับหน้าจออยู่ที่ components/shared/feed-window-sync.tsx · แบบเดิม (ปิดสวิตช์) อยู่ที่ server-store-sync.tsx
 *
 * base = ของเซิร์ฟเวอร์ ณ รุ่น `version` · ในมือ (store) = base + สิ่งที่ผู้ใช้เพิ่งแก้
 * ทั้งสองชุดมีครบทุกโพสต์เสมอ แต่ส่วนใหญ่เป็นแบบย่อ (light)
 *
 * กติกา
 *  - ห้ามบันทึกทั้งก้อน (/store/report-feed) เด็ดขาด — โพสต์ย่อจะไปทับเนื้อหาจริง ส่งได้แค่ เพิ่ม/แก้/ลบ ทีละรายการ
 *    ยกเว้นตอนสวิตช์ถูกปิด (feed_off): ดึงฟีดเต็มมาแทนโพสต์ย่อก่อน แล้วบันทึกที่ค้างทางเดิม จบแล้วส่งมอบให้ตัวซิงก์แบบเดิม
 *  - ของจากเซิร์ฟเวอร์เข้าทาง absorb() ทางเดียว: base = ของเซิร์ฟเวอร์, ในมือ = รวมสิ่งที่ยังไม่บันทึกทับ
 *  - บันทึกแล้วรุ่นขยับเกิน 1 = มีของคนอื่นแทรก ต้องดึงส่วนต่างก่อน ห้ามข้ามรุ่น
 */
export interface FeedSlice {
  topics: FeedItem[];
  posts: FeedItem[];
  albums: FeedItem[];
  pinnedLinks: FeedItem[];
  submitterGroups: FeedItem[];
}

export interface FeedSyncIo {
  request(query: string, init?: RequestInit): Promise<Response>;
  read(): FeedSlice;
  /** เขียนของจากเซิร์ฟเวอร์ลง store (ตัวฟังของ store ต้องไม่นับเป็นการแก้ของผู้ใช้ — ดู `applying`) */
  write(slice: FeedSlice): void;
  /** เติมช่องที่ขาดของข้อมูลเก่า */
  normalize(raw: Record<string, unknown>): FeedSlice;
  /** กำลังลากจัดลำดับ ฯลฯ — ห้ามเปลี่ยนข้อมูลใต้มือผู้ใช้ */
  held(): boolean;
  tell(what: "load-failed" | "save-retrying" | "save-recovered" | "too-large" | "rejected", detail?: string): void;
  /** อ่าน/บันทึกฟีดทั้งก้อนทางเดิม (/store/report-feed) */
  full(init?: RequestInit): Promise<Response>;
  /** สวิตช์ถูกปิดและไม่มีของค้างแล้ว — `slice` = ฟีดเต็มของรุ่น `version` */
  switchedOff(version: number, slice: FeedSlice): void;
}

async function isOff(res: Response): Promise<boolean> {
  if (res.status !== 404) return false;
  const body = (await res.clone().json().catch(() => null)) as { code?: string } | null;
  return body?.code === "feed_off";
}

export type LoadResult = "ok" | "failed" | "unsupported";

const BODY_BATCH = 50;
const SAVE_DELAY = 500;
const itemsOf = (slice: FeedSlice, list: FeedList) => slice[list];
const byId = (items: FeedItem[]) => new Map(items.map((x) => [x.id, x]));
const pick = (s: FeedSlice): FeedSlice => ({ topics: s.topics, posts: s.posts, albums: s.albums, pinnedLinks: s.pinnedLinks, submitterGroups: s.submitterGroups });
const isItemList = (v: unknown): v is FeedItem[] => Array.isArray(v) && v.every((x) => typeof (x as FeedItem | null)?.id === "string");

/** เฉพาะช่องที่เปลี่ยน (คอมเมนต์: เฉพาะรายการที่เปลี่ยน) — ช่องที่ไม่ส่ง เซิร์ฟเวอร์คงของเดิม */
function slimEdit(base: FeedItem, mine: FeedItem): { base: FeedItem; mine: FeedItem } {
  const b: FeedItem = { id: base.id };
  const m: FeedItem = { id: base.id };
  for (const k of new Set([...Object.keys(base), ...Object.keys(mine)])) {
    const x = base[k];
    const y = mine[k];
    if (x === y || deepEqual(x, y)) continue;
    if (k === "replies" && isItemList(x) && isItemList(y)) {
      const before = byId(x);
      const after = byId(y);
      b[k] = x.filter((r) => !deepEqual(r, after.get(r.id)));
      m[k] = y.filter((r) => !deepEqual(r, before.get(r.id)));
      continue;
    }
    if (x !== undefined) b[k] = x;
    if (y !== undefined) m[k] = y;
  }
  return { base: b, mine: m };
}

/** สิ่งที่ผู้ใช้เปลี่ยนจาก base · ไม่มี = null */
export function writeOf(base: FeedSlice, mine: FeedSlice): FeedWrite | null {
  const lists: Partial<Record<FeedList, ListWrite>> = {};
  for (const list of FEED_LISTS) {
    const was = itemsOf(base, list);
    const now = itemsOf(mine, list);
    if (was === now) continue;
    const before = byId(was);
    const after = byId(now);
    const w: Required<ListWrite> = { add: [], edit: [], remove: [] };
    for (const item of now) {
      const old = before.get(item.id);
      if (!old) {
        if (item.light) throw new Error("light post cannot be added");
        w.add.push(item);
      } else if (old !== item && !deepEqual(old, item)) w.edit.push(slimEdit(old, item));
    }
    for (const item of was) if (!after.has(item.id)) w.remove.push({ id: item.id });
    if (w.add.length + w.edit.length + w.remove.length > 0) lists[list] = w;
  }
  return Object.keys(lists).length > 0 ? { lists } : null;
}

/**
 * ของเซิร์ฟเวอร์ชุดใหม่ + สิ่งที่ยังไม่บันทึกในเครื่อง
 * sent = โพสต์ใหม่ฉบับที่ส่งไปแล้วแต่ยังไม่ได้คำตอบ — เซิร์ฟเวอร์อาจมีแล้ว ใช้เป็นจุดเทียบแทน base
 */
export function mergeLocal(base: FeedSlice, mine: FeedSlice, next: FeedSlice, sent: ReadonlyMap<string, FeedItem> = new Map()): FeedSlice {
  const out = { ...next };
  for (const list of FEED_LISTS) {
    const was = itemsOf(base, list);
    const now = itemsOf(mine, list);
    const srv = itemsOf(next, list);
    if (now === was) continue;
    const before = byId(was);
    const mineById = byId(now);
    const onServer = new Set(srv.map((x) => x.id));
    const merged: FeedItem[] = [];
    for (const item of srv) {
      const cur = mineById.get(item.id);
      const old = before.get(item.id) ?? sent.get(item.id);
      if (!cur) {
        if (!old) merged.push(item);
        continue; // มีอยู่ก่อนแล้วฉันลบ
      }
      merged.push(cur === old ? item : (merge3(old, cur, item) as FeedItem));
    }
    for (const item of now) if (!onServer.has(item.id) && !before.has(item.id)) merged.push(item);
    out[list] = merged;
  }
  return out;
}

export class FeedSync {
  /** true ระหว่างที่ตัวซิงก์เขียนลง store เอง */
  applying = false;
  version: number | null = null;
  private base: FeedSlice | null = null;
  /** ออกจากโมดูลแล้ว — ของในมือเก็บที่นี่แทน store (store ถูกล้าง) */
  private parked: FeedSlice | null = null;
  private attached = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private saving: Promise<void> | null = null;
  private pulling: Promise<void> | null = null;
  private loading: Promise<LoadResult> | null = null;
  /** ขยับทุกครั้งที่ base เปลี่ยนเพราะบันทึกสำเร็จ */
  private saves = 0;
  private dirty = false;
  private failures = 0;
  private behind = false;
  lastPull = 0;
  /** โพสต์ใหม่ฉบับที่เคยส่งไปแล้วแต่ไม่รู้ผล (เน็ตหลุดตอนรอคำตอบ) */
  private sentAdds = new Map<string, FeedItem>();
  /** รายการใหม่ของเราที่ใส่ base แล้วทั้งที่ยังไม่ได้ดึงของคนอื่นที่มาก่อน — ส่วนต่างรอบถัดไปมีมันอยู่ ให้วางตามลำดับของเซิร์ฟเวอร์ */
  private ahead = new Set<string>();
  private wanted = new Set<string>();
  private fetching = new Set<string>();
  private bodyTimer: ReturnType<typeof setTimeout> | null = null;
  private bodyFailures = 0;
  /** สวิตช์ถูกปิดระหว่างที่แท็บเปิดค้าง */
  off = false;
  /** base เป็นฟีดเต็มแล้ว (บันทึกทางเดิมได้) */
  private whole = false;
  handedOver = false;

  constructor(private io: FeedSyncIo) {}

  get loaded() {
    return this.base !== null;
  }
  /** ยังมีของที่ไม่ถึงเซิร์ฟเวอร์ */
  get pending() {
    return this.timer !== null || this.saving !== null || this.dirty || this.retry !== null;
  }
  private get mine(): FeedSlice {
    return this.attached ? pick(this.io.read()) : (this.parked ?? this.base!);
  }
  private put(slice: FeedSlice) {
    if (!this.attached) {
      this.parked = slice;
      return;
    }
    this.applying = true;
    try {
      this.io.write(slice);
    } finally {
      this.applying = false;
    }
  }

  /** เข้าหน้า: เคยโหลดแล้ว = ใช้ของเดิม (รวมที่ยังไม่บันทึก) แล้วถามเฉพาะส่วนต่าง */
  async attach(): Promise<LoadResult> {
    if (this.handedOver) return "unsupported";
    this.attached = true;
    if (!this.base) return (this.loading ??= this.load().finally(() => (this.loading = null)));
    this.put(this.parked ?? this.base);
    this.parked = null;
    await this.pull();
    return "ok";
  }

  /** ออกจากหน้า: จำของในมือไว้ บันทึกที่ค้าง */
  detach() {
    if (!this.attached) return;
    if (this.base) this.parked = this.mine;
    this.attached = false;
    if (!this.base) return;
    if (this.timer || this.retry) void this.flush();
  }

  private async index(): Promise<{ slice: FeedSlice; version: number } | "unsupported"> {
    const res = await this.io.request("?index=1");
    if (res.redirected) return "unsupported"; // บัญชีที่ไม่สังกัดบริษัทถูกพาไปหน้าแรก
    const version = Number(res.headers.get("X-Data-Version"));
    // 400 = ข้อมูลเดิมแก้ทีละรายการไม่ได้ · 404 = ปิดสวิตช์ไปแล้ว · ยังไม่มีฟีด = บันทึกครั้งแรกต้องใช้ทางเดิม
    if (res.status === 400 || res.status === 404) return "unsupported";
    if (res.status !== 200) throw new Error(String(res.status));
    const body = (await res.json()) as { empty?: boolean; feed?: Record<string, unknown> };
    if (body.empty || !version) return "unsupported";
    if (!body.feed) throw new Error("bad index");
    return { slice: this.io.normalize(body.feed), version };
  }

  private async load(): Promise<LoadResult> {
    try {
      const got = await this.index();
      if (got === "unsupported") return "unsupported";
      this.version = got.version;
      this.base = got.slice;
      this.lastPull = Date.now();
      if (this.attached) this.put(got.slice);
      return "ok";
    } catch {
      this.io.tell("load-failed");
      return "failed";
    }
  }

  private absorb(next: FeedSlice) {
    const base = this.base!;
    const merged = mergeLocal(base, this.mine, next, this.sentAdds);
    if (this.sentAdds.size > 0) for (const p of next.posts) this.sentAdds.delete(p.id);
    this.base = next;
    this.put(merged);
  }

  /* ───────────── ของใหม่จากเซิร์ฟเวอร์ ───────────── */

  /** ดึงทีละรอบ · ขอซ้ำระหว่างดึง = ดึงอีกรอบ */
  pull(): Promise<void> {
    if (this.pulling) {
      this.behind = true;
      return this.pulling;
    }
    this.pulling = (async () => {
      do {
        this.behind = false;
        await this.pullOnce();
      } while (this.behind);
    })()
      .catch(() => {
        this.behind = true; // รอบถัดไปลองใหม่
      })
      .finally(() => {
        this.pulling = null;
      });
    return this.pulling;
  }
  /** ดึงไม่สำเร็จ/ยังดึงไม่ได้ ค้างไว้รอบหน้า */
  get missed() {
    return this.behind;
  }
  markBehind() {
    this.behind = true;
  }

  private async pullOnce() {
    if (!this.base || this.version === null || this.off) return;
    this.lastPull = Date.now();
    const from = this.version;
    const saves = this.saves;
    const res = await this.io.request(`?since=${from}`);
    if (await isOff(res)) return this.goOff();
    if (res.status === 204) return;
    if (res.status !== 200) throw new Error(String(res.status));
    const version = Number(res.headers.get("X-Data-Version"));
    const body = (await res.json()) as { deltas?: StoreDelta[]; reset?: boolean };
    let next: FeedSlice | null = null;
    let to = version;
    if (Array.isArray(body.deltas) && version) next = this.withDeltas(body.deltas);
    if (!next) {
      const got = await this.index();
      if (got === "unsupported") throw new Error("feed index unavailable");
      next = got.slice;
      to = got.version;
    }
    // เนื้อหาของโพสต์ที่ถืออยู่แล้ว ขอก่อนสลับชุด การ์ดที่กำลังอ่านจะได้ไม่วูบหาย
    const bodies = new Map<string, FeedItem>();
    for (;;) {
      // บันทึกของเราเองแทรกระหว่างรอ — คำตอบนี้เก่ากว่าที่ถือ ดึงใหม่
      if (this.version !== from || this.saves !== saves) {
        this.behind = true;
        return;
      }
      const have = byId(this.base.posts);
      const need = next.posts.filter((p) => p.light && !bodies.has(p.id) && have.get(p.id)?.light === undefined && have.has(p.id)).map((p) => p.id);
      if (need.length === 0) break;
      const got = await this.bodies(need.slice(0, BODY_BATCH));
      for (const p of got.posts) bodies.set(p.id, p);
      // เพิ่งถูกลบ — ใช้แบบย่อไปก่อน รอบดึงถัดไปจะเอาออก
      for (const p of next.posts) if (got.missing.includes(p.id)) bodies.set(p.id, p);
    }
    if (bodies.size > 0) next = { ...next, posts: next.posts.map((p) => bodies.get(p.id) ?? p) };
    this.version = to;
    this.ahead.clear();
    this.absorb(next);
    // เช่น ลบโพสต์ที่ส่งไปแล้วแต่ตอนลบยังไม่รู้ว่าถึงเซิร์ฟเวอร์
    if (!this.pending && writeOf(this.base, this.mine)) this.touched();
  }

  private withDeltas(deltas: StoreDelta[]): FeedSlice | null {
    try {
      let out = this.base!;
      if (this.ahead.size > 0) {
        out = { ...out };
        for (const list of FEED_LISTS) out[list] = itemsOf(out, list).filter((x) => !this.ahead.has(`${list}:${x.id}`));
      }
      for (const d of deltas) {
        if (Object.keys(d.set).some((k) => (FEED_LISTS as readonly string[]).includes(k)) || d.unset.some((k) => (FEED_LISTS as readonly string[]).includes(k))) return null;
        const arrays: StoreDelta["arrays"] = {};
        for (const list of FEED_LISTS) {
          const patch = d.arrays[list];
          if (patch) arrays[list] = { ...patch, upsert: itemsOf(this.io.normalize({ [list]: patch.upsert }), list) };
        }
        out = applyDelta(out, { arrays, set: {}, unset: [] });
      }
      return out;
    } catch {
      return null;
    }
  }

  private async bodies(ids: string[]): Promise<{ posts: FeedItem[]; missing: string[]; version: number }> {
    const res = await this.io.request(`?ids=${ids.map(encodeURIComponent).join(",")}`);
    if (await isOff(res)) this.goOff();
    if (res.status !== 200) throw new Error(String(res.status));
    const body = (await res.json()) as { posts: FeedItem[]; missing: string[] };
    return { posts: this.io.normalize({ posts: body.posts }).posts, missing: body.missing, version: Number(res.headers.get("X-Data-Version")) };
  }

  /* ───────────── เนื้อหาโพสต์ที่เลื่อนไปถึง ───────────── */

  want(ids: string[]) {
    let any = false;
    for (const id of ids) {
      if (this.wanted.has(id) || this.fetching.has(id)) continue;
      this.wanted.add(id);
      any = true;
    }
    if (any) this.scheduleBodies(0);
  }

  private scheduleBodies(wait: number) {
    if (this.bodyTimer) return;
    this.bodyTimer = setTimeout(() => {
      this.bodyTimer = null;
      void this.fetchBodies();
    }, wait);
  }

  /** ดึงเนื้อหาที่ขอไว้ทั้งหมด */
  async fetchBodies(): Promise<void> {
    if (!this.base || this.off) return;
    if (this.io.held()) {
      if (this.wanted.size > 0) this.scheduleBodies(500);
      return;
    }
    const light = new Set(this.base.posts.filter((p) => p.light).map((p) => p.id));
    const ids = [...this.wanted].filter((id) => light.has(id));
    this.wanted.clear();
    const batches: string[][] = [];
    for (let i = 0; i < ids.length; i += BODY_BATCH) batches.push(ids.slice(i, i + BODY_BATCH));
    ids.forEach((id) => this.fetching.add(id));
    let again = false;
    await Promise.all(
      batches.map(async (batch) => {
        try {
          const got = await this.bodies(batch);
          this.bodyFailures = 0;
          if (got.missing.length > 0) void this.pull(); // ถูกลบไปแล้ว
          if (got.version < (this.version ?? 0)) {
            batch.forEach((id) => this.wanted.add(id));
            again = true;
            return;
          }
          const full = byId(got.posts);
          this.absorb({ ...this.base!, posts: this.base!.posts.map((p) => full.get(p.id) ?? p) });
        } catch {
          batch.forEach((id) => this.wanted.add(id));
          this.bodyFailures++;
          again = true;
        } finally {
          batch.forEach((id) => this.fetching.delete(id));
        }
      }),
    );
    if (again) this.scheduleBodies(Math.min(15_000, 500 * 2 ** Math.min(this.bodyFailures, 5)));
  }

  /* ───────────── บันทึก ───────────── */

  /** ผู้ใช้แก้อะไรใน store — หน่วงแล้วบันทึก */
  touched() {
    if (!this.base || this.applying || this.handedOver) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), SAVE_DELAY);
  }

  /** บันทึกเดี๋ยวนี้ ทีละรอบ · แก้เพิ่มระหว่างบันทึก = วนส่งอีกรอบ */
  flush(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (!this.base || this.handedOver) return Promise.resolve();
    if (this.saving) {
      this.dirty = true;
      return this.saving;
    }
    if (this.retry) clearTimeout(this.retry);
    this.retry = null;
    this.saving = this.run().finally(() => {
      this.saving = null;
      if (this.dirty && !this.retry) void this.flush(); // แก้เข้ามาจังหวะที่รอบบันทึกเพิ่งจบ
      else this.handOverIfClean();
    });
    return this.saving;
  }

  private async run() {
    do {
      this.dirty = false;
      if (!(await this.save())) {
        this.dirty = true;
        this.failures++;
        // แท็บที่แค่เปิดค้างตอนปิดสวิตช์ไม่มีของค้าง ไม่ต้องเตือน
        if (this.failures >= 2 && writeOf(this.base!, this.mine)) this.io.tell("save-retrying");
        const wait = Math.min(30_000, 2000 * 2 ** Math.min(this.failures - 1, 4));
        this.retry = setTimeout(() => {
          this.retry = null;
          void this.flush();
        }, wait);
        return;
      }
      if (this.failures >= 2) this.io.tell("save-recovered");
      this.failures = 0;
    } while (this.dirty);
  }

  /** true = เซิร์ฟเวอร์รับแล้ว (หรือปฏิเสธถาวรและคืนของเซิร์ฟเวอร์แล้ว) · false = ลองใหม่ ของในมือยังอยู่ */
  private async save(): Promise<boolean> {
    if (this.off) return this.saveWhole();
    const write = writeOf(this.base!, this.mine);
    if (!write) return true;
    for (const item of write.lists?.posts?.add ?? []) if (!this.sentAdds.has(item.id)) this.sentAdds.set(item.id, item);
    let res: Response;
    try {
      res = await this.io.request("", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(write) });
    } catch {
      return false;
    }
    if (!res.ok) {
      if (await isOff(res)) {
        this.goOff();
        return this.saveWhole();
      }
      if (!(await this.dropRejected(res))) return false;
      await this.pull();
      return true;
    }
    const saved = (await res.json().catch(() => null)) as { version?: number; changed?: boolean; skipped?: FeedWriteResult["skipped"] } | null;
    if (typeof saved?.version !== "number") return false; // หน้า HTML ตอนเซิร์ฟเวอร์กำลังขึ้น ฯลฯ
    this.acknowledge(write, saved.version, saved.changed === true, saved.skipped ?? []);
    if (this.version !== saved.version) await this.pull();
    return true;
  }

  /** เซิร์ฟเวอร์ปฏิเสธถาวร = แจ้งแล้วกลับไปใช้ของเซิร์ฟเวอร์ (แบบเดียวกับ ServerStoreSync) · false = ลองใหม่ได้ */
  private async dropRejected(res: Response): Promise<boolean> {
    const why = (await res.json().catch(() => null)) as { code?: string; error?: string } | null;
    const denied = res.status === 403 && why?.code === "store_forbidden";
    if (res.status !== 400 && res.status !== 413 && !denied) return false;
    if (!denied) this.io.tell(res.status === 413 ? "too-large" : "rejected", why?.code === "report_format" ? why.error : undefined);
    this.sentAdds.clear();
    this.put(this.base!);
    return true;
  }

  /* ───────────── สวิตช์ถูกปิด ───────────── */

  private goOff() {
    if (this.off) return;
    this.off = true;
    this.wanted.clear();
    void this.flush();
  }

  /** ดึงฟีดเต็มมาแทนโพสต์ย่อ (ของที่ยังไม่บันทึกรวมทับ) แล้วบันทึกส่วนที่ต่างทางเดิม */
  private async saveWhole(): Promise<boolean> {
    let forceFull = false;
    for (let attempt = 0; attempt < 8; attempt++) {
      let res: Response;
      try {
        const got = await this.io.full();
        const version = Number(got.headers.get("X-Data-Version"));
        const data = got.status === 200 && !got.redirected ? ((await got.json()) as Record<string, unknown> | null) : null;
        if (!data || !version) return false;
        this.version = version;
        this.whole = true;
        this.ahead.clear();
        this.absorb(this.io.normalize(data));
        const mine = this.mine;
        if (!writeOf(this.base!, mine)) return true;
        const patch = forceFull ? null : diffSlice(this.base, mine);
        res = await this.io.full({ method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch ? { patch, baseVersion: version } : { data: mine, expectedVersion: version }) });
        if (res.status === 409) continue;
        if (res.status === 422 && patch) {
          forceFull = true;
          continue;
        }
        if (!res.ok) return this.dropRejected(res);
        const saved = (await res.json()) as { version?: number };
        if (typeof saved.version !== "number") return false;
        this.saves++;
        this.base = mine;
        this.version = saved.version;
        this.sentAdds.clear();
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }

  private handOverIfClean() {
    if (!this.off || this.handedOver || !this.whole || this.pending) return;
    if (writeOf(this.base!, this.mine)) return this.touched();
    this.handedOver = true;
    this.io.switchedOff(this.version!, this.base!);
  }

  private acknowledge(write: FeedWrite, version: number, changed: boolean, skipped: FeedWriteResult["skipped"]) {
    const held = this.version!;
    const exists = new Set(skipped.filter((s) => s.why === "exists").map((s) => s.id));
    const posts = write.lists?.posts;
    if (version > held) {
      // เซิร์ฟเวอร์มีโพสต์นี้จากการส่งครั้งก่อน — ที่แก้หลังจากนั้นยังไม่ถูกบันทึก ต้องส่งเป็น "แก้"
      const done: FeedWrite =
        posts?.add && exists.size > 0
          ? { lists: { ...write.lists, posts: { ...posts, add: posts.add.map((p) => (exists.has(p.id) ? (this.sentAdds.get(p.id) ?? p) : p)) } } }
          : write;
      this.saves++;
      const before = this.base!;
      this.base = pick(applyFeedWrite(before, done).next as unknown as FeedSlice);
      // รุ่นถัดไปพอดีและเราเป็นคนเปลี่ยน = ไม่มีของคนอื่นคั่น · นอกนั้นคงรุ่นเดิมไว้ให้ save() ดึงส่วนต่าง
      if (changed && version === held + 1 && skipped.length === 0) this.version = version;
      else
        for (const list of FEED_LISTS) {
          const had = byId(itemsOf(before, list));
          for (const x of write.lists?.[list]?.add ?? []) if (!had.has(x.id)) this.ahead.add(`${list}:${x.id}`);
        }
    }
    if (exists.size > 0) this.dirty = true;
    for (const p of posts?.add ?? []) this.sentAdds.delete(p.id);
  }

  /** ปิดแท็บ — ส่งครั้งเดียวแบบ keepalive */
  unloadBody(): string | null {
    if (!this.base || !this.pending) return null;
    const write = writeOf(this.base, this.mine);
    if (!write) return null;
    if (!this.off) return JSON.stringify(write);
    // สวิตช์ปิดแล้ว: ส่งทางเดิมได้เมื่อมีฟีดเต็มเท่านั้น
    const patch = this.whole ? diffSlice(this.base, this.mine) : null;
    return patch ? JSON.stringify({ patch, baseVersion: this.version }) : null;
  }
}
