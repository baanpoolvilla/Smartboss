/**
 * ที่เก็บเวกเตอร์ภายนอกแอป — TOR แถว 50, 51, 111, 112
 *   VECTOR_BACKEND=pgvector   ต้องรัน deploy/enable-pgvector.sql ก่อน
 *   VECTOR_BACKEND=meili      ต้องมี Meilisearch 1.13 ขึ้นไป + MEILI_URL, MEILI_KEY
 *   ไม่ตั้ง                     คำนวณในแอปแบบเดิม
 * ส่งออกเฉพาะรหัสเอกสารกับเวกเตอร์ ไม่ส่งข้อความ · ค้นเฉพาะรหัสที่ผู้ถามมีสิทธิ์เห็น
 *
 * แนะนำ: ไม่เกินหลักหมื่นรายการ คำนวณในแอปพอ · เมื่อเกินให้เลือก pgvector ก่อน Meilisearch
 *        เพราะไม่ต้องดูแลบริการเพิ่มอีกตัวบนเครื่อง 4GB
 */
export interface Item {
  id: string;
  hash: string;
  embedding: number[];
}
export interface Hit {
  id: string;
  score: number;
}
export interface VectorBackend {
  existing(orgId: string, ids: string[]): Promise<Map<string, string>>;
  upsert(orgId: string, items: Item[]): Promise<void>;
  search(orgId: string, ids: string[], vector: number[], top: number): Promise<Hit[]>;
}
export type Sql = (text: string, params: unknown[]) => Promise<unknown>;

export async function searchWith(backend: VectorBackend, orgId: string, items: Item[], vector: number[], top: number): Promise<Hit[]> {
  if (!items.length) return [];
  const ids = items.map((i) => i.id);
  const have = await backend.existing(orgId, ids);
  const todo = items.filter((i) => have.get(i.id) !== i.hash);
  if (todo.length) await backend.upsert(orgId, todo);
  return backend.search(orgId, ids, vector, top);
}

export function pgvectorBackend(sql: Sql): VectorBackend {
  const vec = (v: number[]) => `[${v.join(",")}]`;
  return {
    async existing(orgId, ids) {
      const rows = (await sql(`SELECT source_id, text_hash FROM core.search_vectors_pg WHERE org_id = $1 AND source_id = ANY($2::text[])`, [orgId, ids])) as { source_id: string; text_hash: string }[];
      return new Map(rows.map((r) => [r.source_id, r.text_hash]));
    },
    async upsert(orgId, items) {
      for (const item of items) {
        await sql(
          `INSERT INTO core.search_vectors_pg (org_id, source_id, text_hash, embedding) VALUES ($1, $2, $3, $4::vector)
           ON CONFLICT (org_id, source_id) DO UPDATE SET text_hash = EXCLUDED.text_hash, embedding = EXCLUDED.embedding RETURNING source_id`,
          [orgId, item.id, item.hash, vec(item.embedding)],
        );
      }
    },
    async search(orgId, ids, vector, top) {
      const rows = (await sql(
        `SELECT source_id, 1 - (embedding <=> $3::vector) AS score FROM core.search_vectors_pg
         WHERE org_id = $1 AND source_id = ANY($2::text[]) ORDER BY embedding <=> $3::vector LIMIT ${Math.floor(top)}`,
        [orgId, ids, vec(vector)],
      )) as { source_id: string; score: number }[];
      return rows.map((r) => ({ id: r.source_id, score: Number(r.score) }));
    },
  };
}

export function meiliBackend(url: string, key: string, fetcher: typeof fetch = fetch): VectorBackend {
  const call = async (path: string, init?: { method?: string; body?: unknown }) => {
    const res = await fetcher(`${url.replace(/\/$/, "")}${path}`, {
      method: init?.method ?? "GET",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: init?.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`meilisearch ${res.status} ${path}`);
    return res.json();
  };
  /** Meilisearch ทำงานเขียนแบบคิว — รอให้เสร็จก่อนค้น */
  const done = async (task: { taskUid: number }) => {
    for (let i = 0; i < 50; i++) {
      const t = await call(`/tasks/${task.taskUid}`);
      if (t.status === "succeeded") return;
      if (t.status === "failed" || t.status === "canceled") throw new Error(`meilisearch task ${t.status}: ${t.error?.message ?? ""}`);
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error("meilisearch task timeout");
  };
  const index = (orgId: string) => `/indexes/docs_${orgId.replace(/[^a-zA-Z0-9_-]/g, "_")}`;
  const filter = (ids: string[]) => `id IN [${ids.map((i) => JSON.stringify(i)).join(",")}]`;
  return {
    async existing(orgId, ids) {
      try {
        const res = await call(`${index(orgId)}/documents/fetch`, { method: "POST", body: { filter: filter(ids), fields: ["id", "hash"], limit: ids.length } });
        return new Map((res.results as { id: string; hash: string }[]).map((d) => [d.id, d.hash]));
      } catch {
        return new Map(); // ยังไม่มีดัชนี
      }
    },
    async upsert(orgId, items) {
      const dimensions = items[0]!.embedding.length;
      await done(await call(`${index(orgId)}/settings`, { method: "PATCH", body: { filterableAttributes: ["id"], embedders: { default: { source: "userProvided", dimensions } } } }));
      await done(await call(`${index(orgId)}/documents?primaryKey=id`, { method: "POST", body: items.map((i) => ({ id: i.id, hash: i.hash, _vectors: { default: i.embedding } })) }));
    },
    async search(orgId, ids, vector, top) {
      const res = await call(`${index(orgId)}/search`, { method: "POST", body: { vector, hybrid: { embedder: "default", semanticRatio: 1 }, filter: filter(ids), limit: top, showRankingScore: true } });
      return (res.hits as { id: string; _rankingScore?: number }[]).map((h) => ({ id: h.id, score: h._rankingScore ?? 0 }));
    },
  };
}

export function vectorBackend(sql: Sql, env: Record<string, string | undefined> = process.env): VectorBackend | null {
  if (env.VECTOR_BACKEND === "pgvector") return pgvectorBackend(sql);
  if (env.VECTOR_BACKEND === "meili" && env.MEILI_URL && env.MEILI_KEY) return meiliBackend(env.MEILI_URL, env.MEILI_KEY);
  return null;
}
