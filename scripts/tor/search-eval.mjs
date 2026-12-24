#!/usr/bin/env node
// วัดความแม่นของการค้นตามความหมายภาษาไทย (TOR แถว 50, 51, 111, 112): คำค้น 50 ข้อบนข้อมูลสมมติ
// เกณฑ์ผ่าน: เอกสารที่ถูกต้องอยู่ใน 5 อันดับแรก >= 90%
//
//   OPENAI_API_KEY=... VECTOR_BACKEND=meili MEILI_URL=http://127.0.0.1:7700 MEILI_KEY=... node scripts/tor/search-eval.mjs
//   OPENAI_API_KEY=... VECTOR_BACKEND=pgvector EVAL_DATABASE_URL=postgresql://...@127.0.0.1:5432/db node scripts/tor/search-eval.mjs
//     (pgvector ต้องรัน deploy/enable-pgvector.sql บนฐานนั้นก่อน)
//
// ต้องใช้ Node 23.6 ขึ้นไป · เรียก OpenAI จริง (ค่าใช้จ่ายต่ำกว่า 1 สตางค์ต่อรอบ) · ต่อได้เฉพาะที่เก็บในเครื่องนี้
// จบด้วยรหัส 0 = ผ่าน, 1 = ไม่ผ่าน, 2 = ยังรันไม่ได้ (ไม่มีคีย์/ที่เก็บ)
import { createHash } from "node:crypto";
import { createRequire } from "node:module";

import { meiliBackend, pgvectorBackend, searchStored } from "../../apps/web/modules/report_task/lib/boss-brief/vector-store.ts";
import { blend } from "../../apps/web/modules/company-files/lib/meaning-rules.ts";

const stop = (message) => {
  console.error(`ยังวัดผลไม่ได้: ${message}`);
  process.exit(2);
};
const local = (address) => ["localhost", "127.0.0.1", "[::1]"].includes(new URL(address).hostname);

// [ข้อความในรายงาน, คำค้นที่ใช้คำต่างจากต้นฉบับ]
const CASES = [
  ["แอร์ห้องประชุมชั้น 2 ไม่เย็น มีน้ำหยด เรียกช่างแล้ว", "เครื่องปรับอากาศเสีย"],
  ["ลูกค้าจองวิลล่าช่วงปีใหม่เต็มทุกหลังแล้ว", "ยอดจองเทศกาลสิ้นปี"],
  ["ท่อน้ำใต้อ่างล้างจานรั่ว พื้นครัวเปียก", "ปัญหาประปาในครัว"],
  ["สระว่ายน้ำบ้าน 5 น้ำเขียวขุ่น ต้องเติมคลอรีน", "ดูแลความสะอาดสระ"],
  ["พนักงานลาป่วยสองคน งานทำความสะอาดล่าช้า", "คนไม่พอทำงานเพราะเจ็บไข้"],
  ["ค่าไฟเดือนนี้สูงขึ้นสามพันบาทจากเดือนก่อน", "ค่าใช้จ่ายสาธารณูปโภคเพิ่ม"],
  ["แขกแจ้งว่าอินเทอร์เน็ตหลุดบ่อยตอนกลางคืน", "สัญญาณไวไฟมีปัญหา"],
  ["สั่งผ้าปูที่นอนและผ้าเช็ดตัวใหม่ 40 ชุด", "จัดซื้อเครื่องนอน"],
  ["ยิงโฆษณาเฟซบุ๊กแล้วมีคนทักแชทเยอะขึ้น", "ผลการตลาดออนไลน์"],
  ["ลูกค้าโอนมัดจำผิดบัญชี ฝ่ายบัญชีกำลังตรวจสอบ", "เงินจองเข้าผิดที่"],
  ["หลังคาโรงจอดรถรั่วตอนฝนตกหนัก", "น้ำฝนซึมที่จอดรถ"],
  ["พบมดและแมลงสาบในห้องเก็บของ นัดบริษัทกำจัดปลวก", "สัตว์รบกวนในอาคาร"],
  ["กล้องวงจรปิดหน้าประตูบันทึกภาพไม่ได้", "ระบบรักษาความปลอดภัยเสีย"],
  ["ตู้เย็นบ้าน 3 ไม่ทำความเย็น อาหารแขกเสีย", "เครื่องแช่ของชำรุด"],
  ["ประชุมทีมขายตั้งเป้ารายได้ไตรมาสหน้าเพิ่ม 20%", "แผนยอดขายงวดถัดไป"],
  ["แขกให้คะแนนรีวิวสองดาวเพราะเช็คอินช้า", "ลูกค้าไม่พอใจการต้อนรับ"],
  ["เครื่องทำน้ำอุ่นไม่ร้อน แขกต้องอาบน้ำเย็น", "ฮีตเตอร์ห้องน้ำพัง"],
  ["รถรับส่งของบริษัทยางแตก ต้องเปลี่ยนสองเส้น", "ยานพาหนะชำรุด"],
  ["จ่ายค่าแรงคนสวนรายวันครบแล้ว", "เงินลูกจ้างชั่วคราว"],
  ["ตัดหญ้าและแต่งกิ่งต้นไม้รอบบ้านพักเรียบร้อย", "งานภูมิทัศน์"],
  ["ถังดับเพลิงหมดอายุสามถัง ต้องส่งเติม", "อุปกรณ์ป้องกันอัคคีภัย"],
  ["กุญแจห้อง 12 หาย ต้องเปลี่ยนลูกบิดใหม่", "ล็อกประตูหาย"],
  ["เด็กฝึกงานเริ่มงานวันจันทร์ ต้องสอนระบบลงเวลา", "อบรมคนใหม่"],
  ["ขอเบิกเงินสดย่อยซื้อน้ำยาล้างจานและกระดาษทิชชู", "ซื้อของใช้สิ้นเปลือง"],
  ["เครื่องซักผ้าร้านซักรีดเสียงดังผิดปกติ สั่นแรง", "เครื่องซักทำงานผิดปกติ"],
  ["ลูกค้าบริษัทขอใบกำกับภาษีย้อนหลัง", "เอกสารการเงินให้นิติบุคคล"],
  ["ปั๊มน้ำไม่ทำงาน น้ำไม่ไหลขึ้นชั้นสอง", "ชั้นบนไม่มีน้ำใช้"],
  ["เพื่อนบ้านร้องเรียนแขกเปิดเพลงดังหลังเที่ยงคืน", "เสียงรบกวนยามวิกาล"],
  ["ทาสีรั้วหน้าบ้านใหม่เป็นสีขาว", "ปรับปรุงภายนอกอาคาร"],
  ["อบรมการปฐมพยาบาลให้พนักงานหน้างาน", "ฝึกช่วยชีวิตเบื้องต้น"],
  ["ที่นอนมีคราบและกลิ่นอับ ส่งซักอบฆ่าเชื้อ", "ฟูกสกปรกเหม็น"],
  ["ไฟทางเดินในสวนดับหลายดวง เปลี่ยนหลอดแล้ว", "แสงสว่างภายนอกเสีย"],
  ["ยอดเข้าพักเดือนกันยายนต่ำ เพราะหน้าฝน", "ช่วงโลว์ซีซันแขกน้อย"],
  ["ต่อสัญญาเช่าที่ดินกับเจ้าของอีกสามปี", "ขยายระยะเวลาเช่าพื้นที่"],
  ["แก๊สหุงต้มหมดระหว่างแขกทำบาร์บีคิว", "เชื้อเพลิงทำอาหารไม่พอ"],
  ["โทรทัศน์ห้องนั่งเล่นจอดำ รีโมทใช้ไม่ได้", "ทีวีเปิดไม่ติด"],
  ["กระจกประตูบานเลื่อนแตกจากเด็กเตะบอล", "บานประตูแก้วเสียหาย"],
  ["เสนอเพิ่มโปรโมชั่นพักสามคืนจ่ายสองคืน", "แคมเปญลดราคาเข้าพักยาว"],
  ["ส่งเงินประกันสังคมของพนักงานเดือนนี้แล้ว", "เงินสมทบลูกจ้าง"],
  ["น้ำประปาหมู่บ้านหยุดจ่ายสองวัน ต้องสั่งรถน้ำ", "ขาดแคลนน้ำต้องซื้อเพิ่ม"],
  ["สุนัขจรจัดเข้ามาคุ้ยถังขยะทุกคืน", "หมาหลงรื้อเศษอาหาร"],
  ["เครื่องสแกนนิ้วไม่อ่าน พนักงานเข้างานไม่ได้บันทึก", "ระบบตอกบัตรขัดข้อง"],
  ["ช่างมาล้างแอร์ครบทุกห้องตามรอบหกเดือน", "บำรุงรักษาตามกำหนด"],
  ["ลูกค้าทำไวน์แดงหกใส่โซฟา คิดค่าเสียหาย", "เฟอร์นิเจอร์เปื้อนเรียกเก็บเงิน"],
  ["เปิดรับสมัครแม่บ้านเพิ่มสองตำแหน่ง", "หาพนักงานทำความสะอาด"],
  ["ถนนทางเข้าบ้านพักเป็นหลุมลึก รถลูกค้าติดหล่ม", "ทางเข้าชำรุดขับลำบาก"],
  ["ตั้งราคาห้องช่วงสงกรานต์สูงกว่าปกติ 30%", "ปรับเรตเดือนเมษายน"],
  ["ลิฟต์ค้างระหว่างชั้น เรียกบริษัทดูแลด่วน", "คนติดอยู่ในลิฟต์"],
  ["บ่อดักไขมันเต็ม ส่งกลิ่นเหม็นหลังครัว", "ท่อน้ำทิ้งมีกลิ่น"],
  ["ทำบัญชีปิดงบประจำปีส่งผู้สอบบัญชี", "เตรียมตรวจสอบการเงินสิ้นปี"],
];

const env = process.env;
const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 23 || (major === 23 && minor < 6)) stop("ต้องใช้ Node 23.6 ขึ้นไป");
if (!env.OPENAI_API_KEY) stop("ไม่มี OPENAI_API_KEY จึงสร้างเวกเตอร์ (embedding) ไม่ได้");

let backend;
let cleanup = async () => {};
const org = `tor-eval-${Date.now()}`;
if (env.VECTOR_BACKEND === "meili") {
  if (!env.MEILI_URL || !env.MEILI_KEY) stop("ต้องตั้ง MEILI_URL และ MEILI_KEY");
  if (!local(env.MEILI_URL)) stop("MEILI_URL ต้องเป็นเครื่องนี้เท่านั้น (localhost)");
  const call = (path, method = "GET") => fetch(`${env.MEILI_URL.replace(/\/$/, "")}${path}`, { method, headers: { Authorization: `Bearer ${env.MEILI_KEY}` } });
  await call("/health").then((r) => r.ok || stop(`Meilisearch ตอบ ${r.status}`), () => stop("ต่อ Meilisearch ไม่ได้ (เปิดบริการก่อน)"));
  backend = meiliBackend(env.MEILI_URL, env.MEILI_KEY);
  cleanup = async () => void (await call(`/indexes/docs_${org}`, "DELETE"));
} else if (env.VECTOR_BACKEND === "pgvector") {
  if (!env.EVAL_DATABASE_URL) stop("ต้องตั้ง EVAL_DATABASE_URL (ฐานข้อมูลทดสอบในเครื่อง)");
  if (!local(env.EVAL_DATABASE_URL)) stop("EVAL_DATABASE_URL ต้องเป็นเครื่องนี้เท่านั้น (localhost)");
  const { PrismaClient } = createRequire(new URL("../../packages/database/package.json", import.meta.url))("@prisma/client");
  const db = new PrismaClient({ datasourceUrl: env.EVAL_DATABASE_URL });
  const sql = (text, params = []) => db.$queryRawUnsafe(text, ...params);
  await sql("SELECT source_id FROM core.search_vectors_pg LIMIT 1").catch((e) => stop(`ต่อฐานข้อมูลไม่ได้ หรือยังไม่ได้รัน deploy/enable-pgvector.sql: ${e.message}`));
  backend = pgvectorBackend(sql);
  cleanup = async () => {
    await db.$executeRawUnsafe("DELETE FROM core.search_vectors_pg WHERE org_id = $1", org);
    await db.$disconnect();
  };
} else stop("ตั้ง VECTOR_BACKEND=meili หรือ pgvector");

async function embed(input) {
  const res = await fetch("https://api.openai.com/v1/embeddings", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.OPENAI_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: "text-embedding-3-small", dimensions: 512, input }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`OpenAI ตอบ ${res.status}`);
  return (await res.json()).data.map((d) => d.embedding);
}

let exitCode = 1;
try {
  const docs = CASES.map(([text], i) => ({ id: `post-${i}`, text }));
  const vectors = await embed(docs.map((d) => d.text)).catch((e) => stop(`สร้างเวกเตอร์ไม่ได้: ${e.message}`));
  const queries = await embed(CASES.map(([, q]) => q)).catch((e) => stop(`สร้างเวกเตอร์ไม่ได้: ${e.message}`));
  const fresh = docs.map((d, i) => ({ id: d.id, hash: createHash("sha1").update(d.text).digest("hex"), embedding: vectors[i] }));
  const source = { madeFrom: new Map(fresh.map((f) => [f.id, f.hash])), fresh: [], load: async (ids) => fresh.filter((f) => ids.includes(f.id)) };

  let right = 0;
  for (const [i, [text, query]] of CASES.entries()) {
    // ทางเดียวกับหน้าเว็บ: ผลจากที่เก็บเวกเตอร์ รวมกับคำตรง แล้วเอา 5 อันดับแรก
    const hits = await searchStored(backend, org, source, queries[i], 20);
    if (blend(query, docs, hits, 5).includes(`post-${i}`)) right++;
    else console.log(`ไม่พบใน 5 อันดับ: "${query}" → ${text}`);
  }
  const percent = (right / CASES.length) * 100;
  console.log(`${env.VECTOR_BACKEND}: ถูกใน 5 อันดับแรก ${right}/${CASES.length} (${percent.toFixed(0)}%) · เกณฑ์ 90%`);
  exitCode = percent >= 90 ? 0 : 1;
} finally {
  await cleanup().catch((e) => console.error(`ลบข้อมูลทดสอบไม่สำเร็จ: ${e.message}`));
}
process.exit(exitCode);
