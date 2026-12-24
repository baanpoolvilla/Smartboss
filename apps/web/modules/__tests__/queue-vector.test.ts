// TOR แถว 25–27, 50, 51: คิวแจ้งเตือนและที่เก็บเวกเตอร์ — ของใหม่ล้มเมื่อไรต้องกลับทางเดิมได้
import assert from "node:assert/strict";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite/vector";
import { readFileSync } from "node:fs";

import { bullEnabled, dispatch, isStalePush, type PushJob } from "../../lib/queue-rules";
import { meiliBackend, pgvectorBackend, searchWith, vectorBackend } from "../report_task/lib/boss-brief/vector-store";

const job: PushJob = { orgId: "o", userIds: ["u"], payload: { title: "t" } };

test("คิว: เข้าคิวได้ไม่ส่งตรง · เข้าไม่ได้/ค้าง ส่งตรง · ปิดอยู่ส่งตรง", async () => {
  const run = async (enabled: boolean, enqueue: () => Promise<void>) => {
    let direct = 0;
    await dispatch(job, { enabled, enqueue, direct: async () => void direct++ }, 20);
    return direct;
  };
  assert.equal(await run(true, async () => {}), 0);
  assert.equal(await run(true, async () => Promise.reject(new Error("down"))), 1);
  assert.equal(await run(true, () => new Promise<void>(() => {})), 1);
  assert.equal(await run(false, async () => assert.fail("ไม่ควรเข้าคิว")), 1);
  assert.equal(bullEnabled({ QUEUE_BULL: "1" }), false);
  assert.equal(bullEnabled({ QUEUE_BULL: "1", REDIS_URL: "redis://x" }), true);
});

test("คิว: แจ้งเตือนที่ค้างนานข้ามไป ของเพิ่งเข้าคิวยังส่ง", () => {
  const now = Date.now();
  assert.equal(isStalePush(now - 60_000, now), false);
  assert.equal(isStalePush(now - 24 * 3600_000, now), true);
});

test("pgvector: สคริปต์เปิดใช้ + ค้นเรียงถูก เฉพาะรหัสที่ให้และบริษัทตัวเอง", async () => {
  const db = new PGlite({ extensions: { vector } });
  await db.exec("CREATE SCHEMA core");
  await db.exec(readFileSync(new URL("../../../../deploy/enable-pgvector.sql", import.meta.url), "utf8"));
  const backend = pgvectorBackend(async (text, params) => (await db.query(text, params)).rows);
  const axis = (i: number) => Array.from({ length: 512 }, (_, k) => (k === i ? 1 : 0.01));
  const items = [0, 1, 2].map((i) => ({ id: `d${i}`, hash: "h", embedding: axis(i) }));
  await backend.upsert("other", [{ id: "d9", hash: "h", embedding: axis(1) }]);
  const hits = await searchWith(backend, "o1", items, axis(1), 2);
  assert.equal(hits[0]!.id, "d1");
  assert.equal(hits.length, 2);
  assert.ok(!hits.some((h) => h.id === "d9"));
  assert.deepEqual([...(await backend.existing("o1", ["d0", "d9"])).keys()], ["d0"]);
  await db.close();
});

test("Meilisearch: ส่งเฉพาะรหัสกับเวกเตอร์ กรองตามรหัสที่มีสิทธิ์ และโยน error เมื่อปลายทางล้ม", async () => {
  const sent: { path: string; body: any }[] = [];
  const fake = (async (url: string, init: { body?: string }) => {
    const path = url.replace("http://m", "");
    sent.push({ path, body: init.body ? JSON.parse(init.body) : null });
    const body = path.startsWith("/tasks/") ? { status: "succeeded" } : path.endsWith("/documents/fetch") ? { results: [] } : path.endsWith("/search") ? { hits: [{ id: "a", _rankingScore: 0.9 }] } : { taskUid: 1 };
    return new Response(JSON.stringify(body));
  }) as unknown as typeof fetch;
  const hits = await searchWith(meiliBackend("http://m", "k", fake), "o1", [{ id: "a", hash: "h", embedding: [1, 0] }], [1, 0], 5);
  assert.deepEqual(hits, [{ id: "a", score: 0.9 }]);
  assert.equal(sent.find((s) => s.path.endsWith("/search"))!.body.filter, 'id IN ["a"]');
  assert.ok(sent.every((s) => !JSON.stringify(s.body).includes('"text"')));
  const down = meiliBackend("http://m", "k", (async () => new Response("", { status: 500 })) as typeof fetch);
  await assert.rejects(searchWith(down, "o1", [{ id: "a", hash: "h", embedding: [1] }], [1], 1));
  assert.equal(vectorBackend(async () => [], {}), null);
});
