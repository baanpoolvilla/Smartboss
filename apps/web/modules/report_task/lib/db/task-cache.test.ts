import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const db = { version: 1, tasks: [{ id: "t1", title: "งานเดิม" }] as { id: string; title: string }[], reads: 0 };
vi.mock("@/modules/report_task/lib/db/task-repo", () => ({
  readTasksVersion: vi.fn(async () => db.version),
  readTasks: vi.fn(async () => {
    db.reads += 1;
    return { tasks: JSON.parse(JSON.stringify(db.tasks)), version: db.version };
  }),
}));

const { readTasksCached, readTasksJson } = await import("./task-cache");

describe("readTasksCached — งานเบื้องหลังใช้ชุดที่จำไว้เมื่อไม่มีใครแก้งาน", () => {
  beforeEach(() => {
    (globalThis as { __taskCache?: Map<string, unknown> }).__taskCache?.clear();
    db.version = 1;
    db.tasks = [{ id: "t1", title: "งานเดิม" }];
    db.reads = 0;
  });

  it("ไม่มีใครแก้ → อ่านฐานข้อมูลครั้งเดียว รอบถัดไปใช้ชุดที่จำไว้", async () => {
    await readTasksCached("org");
    await readTasksCached("org");
    const third = await readTasksCached("org");
    expect(db.reads).toBe(1);
    expect(third.tasks).toEqual([{ id: "t1", title: "งานเดิม" }]);
    expect(third.version).toBe(1);
  });

  it("มีคนแก้งาน (เลขรุ่นขยับ) → อ่านใหม่ เห็นของล่าสุดทันที", async () => {
    await readTasksCached("org");
    db.version = 2;
    db.tasks = [{ id: "t1", title: "แก้แล้ว" }, { id: "t2", title: "งานใหม่" }];
    const next = await readTasksCached("org");
    expect(db.reads).toBe(2);
    expect(next.tasks.map((t) => t.title)).toEqual(["แก้แล้ว", "งานใหม่"]);
    expect(next.version).toBe(2);
  });

  it("ผู้เรียกแก้ข้อมูลที่ได้ไป (ตัวหักคะแนนทำแบบนี้) → ชุดที่จำไว้ไม่เพี้ยน", async () => {
    const first = await readTasksCached("org");
    (first.tasks[0] as { title: string }).title = "ถูกแก้ในหน่วยความจำ";
    first.tasks.push({ id: "x", title: "เพิ่มเอง" } as never);
    const second = await readTasksCached("org");
    (second.tasks[0] as { title: string }).title = "แก้อีกรอบ";
    const third = await readTasksCached("org");
    expect(third.tasks).toEqual([{ id: "t1", title: "งานเดิม" }]);
    expect(db.reads).toBe(1);
  });

  it("แยกตามบริษัท — คนละบริษัทไม่ใช้ชุดเดียวกัน", async () => {
    await readTasksCached("org-a");
    await readTasksCached("org-b");
    expect(db.reads).toBe(2);
  });
});

describe("readTasksJson — รายการงานที่ส่งให้หน้าจอ", () => {
  const all = () => true;
  beforeEach(() => {
    (globalThis as { __taskCache?: Map<string, unknown> }).__taskCache?.clear();
    db.version = 1;
    db.tasks = [{ id: "t1", title: "งานเดิม" }, { id: "t2", title: "ส่วนตัวของคนอื่น" }];
    db.reads = 0;
  });

  it("ข้อความเหมือน JSON.stringify ของรายการเดิม และอ่านฐานข้อมูลครั้งเดียว", async () => {
    expect((await readTasksJson("org")).bodyFor(all)).toBe(JSON.stringify(db.tasks));
    await readTasksJson("org");
    expect(db.reads).toBe(1);
  });

  it("คัดตามผู้ขอทุกครั้ง — คนก่อนหน้าเห็นครบ ไม่ทำให้คนถัดไปเห็นงานส่วนตัวของคนอื่น", async () => {
    expect(JSON.parse((await readTasksJson("org")).bodyFor(all))).toHaveLength(2);
    expect(JSON.parse((await readTasksJson("org")).bodyFor((t) => t.id === "t1"))).toEqual([db.tasks[0]]);
    expect((await readTasksJson("org")).bodyFor(() => false)).toBe("[]");
  });

  it("bytesFor = bodyFor เป็น UTF-8 · คนที่ถูกซ่อนงานไม่ได้ชุดรวมที่จำไว้ของคนที่เห็นครบ", async () => {
    const full = (await readTasksJson("org")).bytesFor(all);
    expect(full.toString("utf8")).toBe(JSON.stringify(db.tasks));
    expect((await readTasksJson("org")).bytesFor(all)).toBe(full);
    expect((await readTasksJson("org")).bytesFor((t) => t.id === "t1").toString("utf8")).toBe(JSON.stringify([db.tasks[0]]));
    db.version = 2;
    db.tasks = [{ id: "t1", title: "แก้แล้ว" }];
    expect((await readTasksJson("org")).bytesFor(all).toString("utf8")).toBe(JSON.stringify(db.tasks));
  });

  it("มีคนแก้ (เลขรุ่นขยับ) → ได้ของใหม่ทันที", async () => {
    await readTasksJson("org");
    db.version = 2;
    db.tasks = [{ id: "t1", title: "แก้แล้ว" }];
    const next = await readTasksJson("org");
    expect(next.version).toBe(2);
    expect(JSON.parse(next.bodyFor(all))).toEqual(db.tasks);
  });
});

describe("readTasksJson — ดึงพร้อมกันหลังบันทึก", () => {
  it("อ่านฐานข้อมูลชุดเดียว และรอบถัดไปหลังรุ่นขยับอ่านใหม่", async () => {
    (globalThis as { __taskCache?: Map<string, unknown> }).__taskCache?.clear();
    db.version = 5;
    db.reads = 0;
    const all = await Promise.all([readTasksJson("org"), readTasksJson("org"), readTasksJson("org")]);
    expect(db.reads).toBe(1);
    expect(new Set(all.map((r) => r.bodyFor(() => true))).size).toBe(1);
    db.version = 6;
    await readTasksJson("org");
    expect(db.reads).toBe(2);
  });
});

describe("งานเบื้องหลังกับหน้าจอใช้ชุดเดียวกัน", () => {
  beforeEach(() => {
    (globalThis as { __taskCache?: Map<string, unknown> }).__taskCache?.clear();
    db.version = 1;
    db.tasks = [{ id: "t1", title: "งานเดิม" }];
    db.reads = 0;
  });

  it("ดึงพร้อมกันอ่านฐานข้อมูลครั้งเดียว และแก้สำเนาแล้วข้อความที่ส่งหน้าจอไม่เปลี่ยน", async () => {
    const [a, b, json] = await Promise.all([readTasksCached("org"), readTasksCached("org"), readTasksJson("org")]);
    expect(db.reads).toBe(1);
    expect(a.tasks).not.toBe(b.tasks);
    (a.tasks[0] as { title: string }).title = "ถูกแก้";
    expect(b.tasks).toEqual(db.tasks);
    expect(json.bodyFor(() => true)).toBe(JSON.stringify(db.tasks));
    expect((await readTasksJson("org")).bodyFor(() => true)).toBe(JSON.stringify(db.tasks));
    expect(db.reads).toBe(1);
  });
});
