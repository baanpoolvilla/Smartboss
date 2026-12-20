import "server-only";
import { createHash } from "node:crypto";
import { prisma } from "@smartboss/database";

import { aiClientFor } from "./ai-billing";
import { needsIndex, rank, type Doc } from "./semantic-rules";
import { searchWith, vectorBackend } from "./vector-store";
import { prismaSql } from "./vector-sql";

/** ปิดจนกว่าจะตั้ง SEMANTIC_SEARCH=1 (มีค่า AI: สร้างเวกเตอร์ของรายงาน) */
export const semanticEnabled = (env: Record<string, string | undefined> = process.env) => env.SEMANTIC_SEARCH === "1";

const MODEL = "text-embedding-3-small";
/** ดอลลาร์ต่อ 1 ล้าน token (หน้าราคา OpenAI) — ใช้นับยอดเท่านั้น */
const PRICE_PER_M = 0.02;
const DIMENSIONS = 512;
const INDEX_PER_CALL = 200;

export const toDoc = (id: string, text: string): Doc => ({ id, text: text.slice(0, 2000), hash: createHash("sha1").update(text).digest("hex") });

/**
 * เรียงเอกสารตามความใกล้เคียงความหมายกับคำค้น · เอกสารที่ยังไม่มีเวกเตอร์ถูกสร้างเพิ่มครั้งละไม่เกิน 200
 * คืน token ที่ใช้ให้ผู้เรียกไปนับเงิน
 */
export async function semanticSearch(orgId: string, query: string, docs: Doc[], top = 15): Promise<{ hits: { id: string; score: number }[]; tokens: number; pending: number }> {
  const client = await aiClientFor(orgId);
  const embed = async (input: string[]) => client.embeddings.create({ model: MODEL, input, dimensions: DIMENSIONS });

  const stored = await prisma.searchVector.findMany({ where: { orgId, sourceId: { in: docs.map((d) => d.id) } } });
  const hashes = new Map(stored.map((r) => [r.sourceId, r.textHash]));
  const todo = needsIndex(docs, hashes, INDEX_PER_CALL);
  let tokens = 0;
  const vectors = new Map(stored.map((r) => [r.sourceId, r.embedding]));
  if (todo.length) {
    const res = await embed(todo.map((d) => d.text || "-"));
    tokens += res.usage.total_tokens;
    for (const [i, doc] of todo.entries()) {
      const embedding = res.data[i]!.embedding;
      vectors.set(doc.id, embedding);
      await prisma.searchVector.upsert({
        where: { orgId_sourceId: { orgId, sourceId: doc.id } },
        create: { orgId, sourceId: doc.id, textHash: doc.hash, embedding },
        update: { textHash: doc.hash, embedding },
      });
    }
  }
  const q = await embed([query]);
  tokens += q.usage.total_tokens;
  const rows = docs.flatMap((d) => (vectors.has(d.id) ? [{ id: d.id, embedding: vectors.get(d.id)! }] : []));
  const queryVector = q.data[0]!.embedding;
  // TOR แถว 50, 51, 112: ใช้ pgvector/Meilisearch เมื่อตั้ง VECTOR_BACKEND · ล้มเมื่อไรกลับมาคำนวณในแอปแบบเดิม
  const backend = vectorBackend(prismaSql);
  const hashOf = new Map(docs.map((d) => [d.id, d.hash]));
  const hits = backend
    ? await searchWith(backend, orgId, rows.map((r) => ({ ...r, hash: hashOf.get(r.id)! })), queryVector, top).catch((error: unknown) => {
        console.warn("[search] backend ใช้ไม่ได้ คำนวณในแอปแทน:", error instanceof Error ? error.message : error);
        return rank(queryVector, rows, top);
      })
    : rank(queryVector, rows, top);
  return { hits, tokens, pending: docs.length - rows.length };
}

export const embeddingCostUsd = (tokens: number) => (tokens / 1_000_000) * PRICE_PER_M;
