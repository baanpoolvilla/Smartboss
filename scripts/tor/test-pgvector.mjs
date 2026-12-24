// TOR แถว 50, 111 — ทดสอบ pgvector บน PostgreSQL ในเครื่อง ด้วย deploy/enable-pgvector.sql และ pgvectorBackend ตัวจริงของแอป
//   PG_ADMIN_URL=postgresql://postgres:<รหัส>@127.0.0.1:5432/postgres node_modules/.bin/tsx scripts/tor/test-pgvector.mjs
// ต้องมีส่วนเสริม: apt install postgresql-18-pgvector · สร้างฐานชั่วคราว tor_vec_* แล้วลบเมื่อจบ (ORGS, PER_ORG, P95_MS)
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { pgvectorBackend } from "../../apps/web/modules/report_task/lib/boss-brief/vector-store.ts";

const require = createRequire(new URL("../../packages/workforce/db/package.json", import.meta.url));
const { Client } = require("pg");

const ADMIN = process.env.PG_ADMIN_URL;
if (!ADMIN || !["127.0.0.1", "localhost"].includes(new URL(ADMIN).hostname)) {
  console.error("ตั้ง PG_ADMIN_URL ให้ชี้ PostgreSQL ในเครื่องนี้ (127.0.0.1)");
  process.exit(2);
}
const ORGS = Number(process.env.ORGS || 10);
const PER_ORG = Number(process.env.PER_ORG || 5000);
const P95_MS = Number(process.env.P95_MS || 300);
const DIM = 512;
const TOP = 10;
const DB = `tor_vec_${process.pid}_${Date.now() % 100000}`;

// เลขสุ่มแบบกำหนดเมล็ด ผลซ้ำได้
let seed = 42;
const rand = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const gauss = () => Math.sqrt(-2 * Math.log(rand() || 1e-12)) * Math.cos(2 * Math.PI * rand());
const unit = (v) => {
  const n = Math.hypot(...v);
  return v.map((x) => Number((x / n).toFixed(6)));
};
// เป็นกลุ่มก้อนเหมือนข้อความจริง — เวกเตอร์สุ่มล้วนทุกตัวห่างเท่า ๆ กัน วัดความแม่นไม่ได้
const centers = Array.from({ length: 50 }, () => unit(Array.from({ length: DIM }, gauss)));
const near = (c, noise) => unit(c.map((x) => x + gauss() * noise));
const cosine = (a, b) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
};
const p95 = (times) => times.sort((a, b) => a - b)[Math.ceil(times.length * 0.95) - 1];

let failed = 0;
const check = (ok, name) => {
  console.log(`${ok ? "ผ่าน " : "ไม่ผ่าน"} ${name}`);
  if (!ok) failed++;
};

const admin = new Client({ connectionString: ADMIN });
await admin.connect();
let db;
try {
  if (!(await admin.query("select 1 from pg_available_extensions where name = 'vector'")).rowCount) {
    throw new Error("PostgreSQL ไม่มีส่วนเสริม vector — apt install postgresql-18-pgvector");
  }
  await admin.query(`create database ${DB}`);
  const url = new URL(ADMIN);
  url.pathname = `/${DB}`;
  db = new Client({ connectionString: url.href });
  await db.connect();
  const script = readFileSync(new URL("../../deploy/enable-pgvector.sql", import.meta.url), "utf8");
  await db.query("create schema core");
  await db.query(script);
  await db.query(script); // รันซ้ำได้

  // ใส่ข้อมูลก่อนแล้วสร้างดัชนีด้วยคำสั่งเดิมของโปรเจกต์ (เร็วกว่าเพิ่มทีละแถว)
  await db.query("drop index core.search_vectors_pg_embedding_hnsw");
  const data = new Map();
  for (let o = 0; o < ORGS; o++) {
    const org = `org${o}`;
    // รหัสเอกสารซ้ำกันทุกบริษัทโดยตั้งใจ
    const docs = new Map(Array.from({ length: PER_ORG }, (_, i) => [`doc-${i}`, near(centers[i % centers.length], 0.03)]));
    data.set(org, docs);
    const rows = [...docs];
    for (let i = 0; i < rows.length; i += 500) {
      const part = rows.slice(i, i + 500);
      await db.query(
        "insert into core.search_vectors_pg select $1, s, 'h', e::vector from unnest($2::text[], $3::text[]) as t(s, e)",
        [org, part.map((r) => r[0]), part.map((r) => `[${r[1].join(",")}]`)],
      );
    }
  }
  await db.query("set maintenance_work_mem = '512MB'");
  let t = Date.now();
  await db.query(script);
  await db.query("analyze core.search_vectors_pg");
  console.log(`ข้อมูล ${ORGS} บริษัท × ${PER_ORG} · สร้างดัชนี HNSW ${((Date.now() - t) / 1000).toFixed(1)} วินาที`);

  const sql = async (text, params) => (await db.query(text, params)).rows;
  const backend = pgvectorBackend(sql);

  // ── 1) คำสั่งค้นของแอป: แยกบริษัท + เพื่อนบ้านใกล้สุด + p95 ──
  for (const size of [Math.min(500, PER_ORG), PER_ORG]) {
    const times = [];
    let wrong = 0;
    let missed = 0;
    for (let q = 0; q < 100; q++) {
      const org = `org${q % ORGS}`;
      const docs = data.get(org);
      const ids = [...docs.keys()];
      for (let i = ids.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [ids[i], ids[j]] = [ids[j], ids[i]];
      }
      ids.length = size;
      const vector = near(centers[q % centers.length], 0.03);
      const start = performance.now();
      const hits = await backend.search(org, ids, vector, TOP);
      times.push(performance.now() - start);
      const exact = ids.map((id) => cosine(docs.get(id), vector)).sort((a, b) => b - a).slice(0, TOP);
      if (hits.length !== Math.min(TOP, size)) missed++;
      hits.forEach((h, i) => {
        // คะแนนต้องมาจากเวกเตอร์ของบริษัทตัวเอง (รหัสซ้ำกันข้ามบริษัท)
        if (!docs.has(h.id) || Math.abs(cosine(docs.get(h.id), vector) - h.score) > 1e-3) wrong++;
        if (Math.abs(h.score - exact[i]) > 1e-3) missed++;
      });
    }
    check(wrong === 0, `แอปค้น ${size} รายการ: ไม่มีผลข้ามบริษัท (ผิด ${wrong})`);
    check(missed === 0, `แอปค้น ${size} รายการ: ตรงกับการคำนวณตรง (พลาด ${missed})`);
    check(p95(times) <= P95_MS, `แอปค้น ${size} รายการ: p95 ${p95(times).toFixed(1)} ms (≤ ${P95_MS})`);
  }

  // รหัสที่มีเฉพาะบริษัทอื่น ต้องไม่ถูกส่งกลับ แม้ตรงกับคำค้นพอดี
  const secret = near(centers[0], 0);
  await backend.upsert("org1", [{ id: "only-org1", hash: "s", embedding: secret }]);
  check((await backend.search("org0", ["only-org1"], secret, TOP)).length === 0, "ขอรหัสของบริษัทอื่นได้ผลว่าง");
  check((await backend.existing("org0", ["only-org1"])).size === 0, "existing() ไม่เห็นของบริษัทอื่น");
  await backend.upsert("org0", [{ id: "doc-0", hash: "new", embedding: secret }]);
  check((await backend.existing("org1", ["doc-0"])).get("doc-0") === "h", "upsert ไม่ทับรหัสเดียวกันของบริษัทอื่น");

  // ── 2) ดัชนี HNSW (คำค้นที่ไม่กรอง — แอปปัจจุบันไม่ได้ใช้เส้นนี้) ──
  const ann = `select org_id || '/' || source_id as k from core.search_vectors_pg order by embedding <=> $1::vector limit ${TOP}`;
  const literal = (v) => `[${v.join(",")}]`;
  const plan = JSON.stringify((await db.query(`explain (format json) ${ann}`, [literal(centers[1])])).rows);
  check(plan.includes("search_vectors_pg_embedding_hnsw"), "คำค้นไม่กรองใช้ดัชนี HNSW (EXPLAIN)");
  // ค่าเริ่มต้นของ pgvector คือ 40 — รายงานไว้ด้วย เกณฑ์ตัดสินที่ 100
  const at40 = [];
  for (let q = 0; q < 30; q++) {
    const vector = literal(near(centers[q % centers.length], 0.03));
    const fast = (await db.query(ann, [vector])).rows.map((r) => r.k);
    await db.query("set enable_indexscan = off");
    const exact = new Set((await db.query(ann, [vector])).rows.map((r) => r.k));
    await db.query("reset enable_indexscan");
    at40.push(fast.filter((k) => exact.has(k)).length / TOP);
  }
  console.log(`ข้อมูล: recall ที่ hnsw.ef_search=40 = ${(at40.reduce((a, b) => a + b, 0) / at40.length).toFixed(3)}`);
  await db.query("set hnsw.ef_search = 100");
  const times = [];
  let found = 0;
  for (let q = 0; q < 100; q++) {
    const vector = literal(near(centers[q % centers.length], 0.03));
    t = performance.now();
    const fast = (await db.query(ann, [vector])).rows.map((r) => r.k);
    times.push(performance.now() - t);
    await db.query("set enable_indexscan = off");
    const exact = new Set((await db.query(ann, [vector])).rows.map((r) => r.k));
    await db.query("reset enable_indexscan");
    found += fast.filter((k) => exact.has(k)).length;
  }
  const recall = found / (100 * TOP);
  check(recall >= 0.9, `HNSW (ef_search=100) recall@${TOP} = ${recall.toFixed(3)} (≥ 0.9)`);
  check(p95(times) <= P95_MS, `HNSW p95 ${p95(times).toFixed(1)} ms (≤ ${P95_MS})`);
  const filtered = (await db.query(`select 1 from core.search_vectors_pg where org_id = 'org0' order by embedding <=> $1::vector limit ${TOP}`, [literal(centers[2])])).rowCount;
  console.log(`ข้อมูล: ค้นผ่านดัชนีแล้วกรองบริษัทได้ ${filtered}/${TOP} แถว (เหตุผลที่แอปกรองก่อนแล้วเทียบตรง)`);
} catch (error) {
  console.error(error.message);
  failed++;
} finally {
  await db?.end().catch(() => {});
  await admin.query(`drop database if exists ${DB} with (force)`).catch((e) => console.error(`ลบฐาน ${DB} เองด้วย: ${e.message}`));
  await admin.end();
}
console.log(failed ? "✗ ไม่ผ่าน" : "✓ ผ่าน");
process.exit(failed ? 1 : 0);
