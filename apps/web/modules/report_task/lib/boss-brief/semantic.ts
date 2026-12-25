import "server-only";
import { createHash } from "node:crypto";
import { prisma } from "@smartboss/database";

import { aiClientFor } from "./ai-billing";
import { needsIndex, rank, type Doc } from "./semantic-rules";
import { searchStored, vectorBackend, type Item } from "./vector-store";
import { prismaSql } from "./vector-sql";

/** ปิดจนกว่าจะตั้ง SEMANTIC_SEARCH=1 (มีค่า AI: สร้างเวกเตอร์ของรายงาน) */
export const semanticEnabled = (env: Record<string, string | undefined> = process.env) => env.SEMANTIC_SEARCH === "1";

const MODEL = "text-embedding-3-small";
/** ดอลลาร์ต่อ 1 ล้าน token (หน้าราคา OpenAI) — ใช้นับยอดเท่านั้น */
const PRICE_PER_M = 0.02;
const DIMENSIONS = 512;
const INDEX_PER_CALL = 200;
/** ต่อคำขอ: OpenAI รับรวมไม่เกิน 300,000 token · ข้อความไทย 2,000 ตัวอักษร × 200 ชิ้นเกินได้ */
const EMBED_PER_REQUEST = 100;

export const toDoc = (id: string, text: string): Doc => ({ id, text: text.slice(0, 2000), hash: createHash("sha1").update(text).digest("hex") });

/**
 * เรียงเอกสารตามความใกล้เคียงความหมายกับคำค้น · เอกสารที่ยังไม่มีเวกเตอร์ถูกสร้างเพิ่มครั้งละไม่เกิน 200
 * คืน token ที่ใช้ให้ผู้เรียกไปนับเงิน
 * limit: จำนวนที่สร้างเวกเตอร์เพิ่มได้ในครั้งนี้ และจำนวนที่ส่งต่อคำขอ (OpenAI จำกัด token ต่อคำขอ)
 */
export async function semanticSearch(orgId: string, query: string, docs: Doc[], top = 15, limit = { index: INDEX_PER_CALL, perRequest: EMBED_PER_REQUEST }): Promise<{ hits: { id: string; score: number }[]; tokens: number; pending: number }> {
  const client = await aiClientFor(orgId);
  const embed = async (input: string[]) => client.embeddings.create({ model: MODEL, input, dimensions: DIMENSIONS });

  const ids = docs.map((d) => d.id);
  // อ่านแค่รหัสกับ hash ก่อน — ตัวเวกเตอร์ (512 ช่องต่อฉบับ) โหลดเฉพาะเมื่อต้องคำนวณในแอปหรือส่งไปที่เก็บภายนอก
  const heads = await prisma.searchVector.findMany({ where: { orgId, sourceId: { in: ids } }, select: { sourceId: true, textHash: true } });
  /** hash ของข้อความที่เวกเตอร์ถูกทำมาจริง — ฉบับที่ถูกแก้แต่ยังไม่ถึงคิวทำใหม่ ยังเป็น hash เก่า */
  const madeFrom = new Map(heads.map((r) => [r.sourceId, r.textHash]));
  const todo = needsIndex(docs, madeFrom, limit.index);
  const q = await embed([query]);
  let tokens = q.usage.total_tokens;
  const queryVector = q.data[0]!.embedding;
  const fresh: Item[] = [];
  for (let at = 0; at < todo.length; at += limit.perRequest) {
    const batch = todo.slice(at, at + limit.perRequest);
    const res = await embed(batch.map((d) => d.text || "-")).catch((error: unknown) => {
      if (at === 0) throw error;
      // ชุดก่อนหน้าจ่ายเงินไปแล้ว — ค้นจากที่ทำได้และคืนยอดให้ครบ
      console.warn("[search] ทำเวกเตอร์ได้บางส่วน:", error instanceof Error ? error.message : error);
      return null;
    });
    if (!res) break;
    tokens += res.usage.total_tokens;
    for (const [i, doc] of batch.entries()) {
      const embedding = res.data[i]!.embedding;
      fresh.push({ id: doc.id, hash: doc.hash, embedding });
      madeFrom.set(doc.id, doc.hash);
      await prisma.searchVector.upsert({
        where: { orgId_sourceId: { orgId, sourceId: doc.id } },
        create: { orgId, sourceId: doc.id, textHash: doc.hash, embedding },
        update: { textHash: doc.hash, embedding },
      });
    }
  }
  /** hash มากับเวกเตอร์แถวเดียวกันเสมอ ห้ามใช้ hash ของข้อความปัจจุบันแทน */
  const load = async (some: string[]): Promise<Item[]> =>
    (await prisma.searchVector.findMany({ where: { orgId, sourceId: { in: some } }, select: { sourceId: true, textHash: true, embedding: true } })).map((r) => ({
      id: r.sourceId,
      hash: r.textHash,
      embedding: r.embedding,
    }));
  const inApp = async () => {
    const done = new Set(fresh.map((f) => f.id));
    return rank(queryVector, [...fresh, ...(await load([...madeFrom.keys()].filter((id) => !done.has(id))))], top);
  };
  // TOR แถว 50, 51, 112: ใช้ pgvector/Meilisearch เมื่อตั้ง VECTOR_BACKEND · ล้มเมื่อไรกลับมาคำนวณในแอปแบบเดิม
  const backend = vectorBackend(prismaSql);
  const hits = backend
    ? await searchStored(backend, orgId, { madeFrom, fresh, load }, queryVector, top).catch((error: unknown) => {
        console.warn("[search] backend ใช้ไม่ได้ คำนวณในแอปแทน:", error instanceof Error ? error.message : error);
        return inApp();
      })
    : await inApp();
  // ฉบับที่ถูกแก้แล้วแต่ยังค้นด้วยเวกเตอร์เก่า นับเป็นค้างทำดัชนีด้วย
  return { hits, tokens, pending: docs.filter((d) => madeFrom.get(d.id) !== d.hash).length };
}

export const EMBEDDING_PRICE = { input: PRICE_PER_M, output: 0 };
export const embeddingCostUsd = (tokens: number) => (tokens / 1_000_000) * PRICE_PER_M;
