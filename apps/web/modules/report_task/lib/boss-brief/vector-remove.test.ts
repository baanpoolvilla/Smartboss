import { describe, expect, it, vi } from "vitest";

import { meiliBackend, pgvectorBackend } from "./vector-store";

describe("ลบเวกเตอร์ออกจากที่เก็บภายนอก", () => {
  it("pgvector ลบเฉพาะรหัสของบริษัทนั้น", async () => {
    const sql = vi.fn(async (_text: string, _params: unknown[]) => []);
    await pgvectorBackend(sql).remove("org1", ["a", "b"]);
    expect(sql.mock.calls[0]![0]).toContain("WHERE org_id = $1 AND source_id = ANY($2::text[])");
    expect(sql.mock.calls[0]![1]).toEqual(["org1", ["a", "b"]]);
  });

  it("Meilisearch ลบในดัชนีของบริษัทนั้น แล้วรอคิวจนเสร็จ", async () => {
    const calls: [string, string | undefined][] = [];
    const fetcher = (async (url: string, init: { body?: string }) => {
      calls.push([url, init.body]);
      return { ok: true, json: async () => (url.includes("/tasks/") ? { status: "succeeded" } : { taskUid: 7 }) };
    }) as unknown as typeof fetch;
    await meiliBackend("http://127.0.0.1:7700", "k", fetcher).remove("org1", ["a"]);
    expect(calls).toEqual([
      ["http://127.0.0.1:7700/indexes/docs_org1/documents/delete-batch", '["a"]'],
      ["http://127.0.0.1:7700/tasks/7", undefined],
    ]);
  });
});
