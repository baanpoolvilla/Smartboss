import { describe, expect, it } from "vitest";

import { forEachOrg } from "../lib/cron-orgs";

const ids = ["a", "b", "c", "d", "e"];

describe("forEachOrg", () => {
  it("ทำครบทุกบริษัทเมื่อไม่หมดเวลา", async () => {
    const seen: string[] = [];
    const r = await forEachOrg("t-all", ids, async (id) => void seen.push(id));
    expect(seen.sort()).toEqual(ids);
    expect(r).toEqual({ done: 5, deferred: 0 });
  });

  it("หมดเวลาแล้วรอบถัดไปทำต่อจากที่ค้าง จนครบวง", async () => {
    let clock = 0;
    const seen: string[] = [];
    const once = () => forEachOrg("t-budget", ids, async (id) => { seen.push(id); clock += 10; }, { budgetMs: 20, now: () => clock });
    expect(await once()).toEqual({ done: 2, deferred: 3 });
    await once();
    await once();
    expect(seen).toEqual(["a", "b", "c", "d", "e", "a"]);
  });

  it("รอบก่อนยังไม่จบ รอบใหม่ไม่ซ้อน", async () => {
    let release = () => {};
    const first = forEachOrg("t-busy", ["a"], () => new Promise<void>((ok) => (release = ok)));
    expect(await forEachOrg("t-busy", ["a"], async () => {})).toEqual({ done: 0, deferred: 1, busy: true });
    release();
    await first;
    expect((await forEachOrg("t-busy", ["a"], async () => {})).done).toBe(1);
  });
});
