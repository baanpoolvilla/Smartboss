import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { companyTools, llmToolsDoc } from "./company-ai-tools";

const read = (name: string) => readFileSync(new URL(`../../../../../../docs/api/${name}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const names = (on: { semantic: boolean; files: boolean }) => companyTools(on).map((t) => t.name);

describe("เครื่องมือของผู้ช่วย AI", () => {
  it("เอกสารตรงกับโค้ด (ไม่ตรง: cd apps/web && npx tsx scripts/gen-llm-tools-doc.ts)", () => {
    const { json, md } = llmToolsDoc();
    expect(read("llm-tools.json")).toBe(json);
    expect(read("llm-tools.md")).toBe(md);
  });
  it("เครื่องมือค้นตามความหมายมีเฉพาะตอนเปิด", () => {
    expect(names({ semantic: false, files: true })).not.toContain("search_company_files");
    expect(names({ semantic: true, files: false })).not.toContain("search_company_files");
    expect(names({ semantic: true, files: true })).toEqual(expect.arrayContaining(["semantic_search", "search_company_files"]));
    const all = names({ semantic: true, files: true });
    expect(new Set(all).size).toBe(all.length);
  });
});
