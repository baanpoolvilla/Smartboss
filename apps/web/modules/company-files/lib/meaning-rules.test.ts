import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { blend, meaningSearchOn, reportText } from "./meaning-rules";

describe("meaningSearchOn", () => {
  it("เปิดเฉพาะเมื่อมีทั้งสวิตช์และที่เก็บเวกเตอร์ครบ", () => {
    expect(meaningSearchOn({})).toBe(false);
    expect(meaningSearchOn({ SEMANTIC_SEARCH: "1" })).toBe(false);
    expect(meaningSearchOn({ VECTOR_BACKEND: "pgvector" })).toBe(false);
    expect(meaningSearchOn({ SEMANTIC_SEARCH: "1", VECTOR_BACKEND: "meili" })).toBe(false);
    expect(meaningSearchOn({ SEMANTIC_SEARCH: "1", VECTOR_BACKEND: "meili", MEILI_URL: "u", MEILI_KEY: "k" })).toBe(true);
    expect(meaningSearchOn({ SEMANTIC_SEARCH: "1", VECTOR_BACKEND: "pgvector" })).toBe(true);
    expect(meaningSearchOn({ SEMANTIC_SEARCH: "1", VECTOR_BACKEND: "pgvector", MEANING_SEARCH_PAGE: "0" })).toBe(false);
  });
});

describe("blend", () => {
  const docs = [
    { id: "a", text: "แอร์ห้องประชุมไม่เย็น" },
    { id: "b", text: "ลูกค้าจองบ้านพักเพิ่ม" },
  ];
  it("ทิ้งรหัสจากดัชนีที่ไม่อยู่ในรายการที่เห็นได้", () => {
    expect(blend("เครื่องปรับอากาศ", docs, [{ id: "ของบริษัทอื่น" }, { id: "a" }], 5)).toEqual(["a"]);
  });
  it("คำตรงภาษาไทยช่วยดันอันดับ", () => {
    expect(blend("จองบ้านพัก", docs, [{ id: "a" }, { id: "b" }], 5)[0]).toBe("b");
  });
});

it("reportText ตรงกับ postText ของผู้ช่วย AI (ใช้เวกเตอร์ชุดเดียวกัน)", () => {
  const source = readFileSync("modules/report_task/lib/boss-brief/company-ai.ts", "utf8");
  expect(source).toContain('const postText = (p: ReportPost) => [p.title, ...p.sections.flatMap((x) => [x.heading, ...x.bullets])].filter(Boolean).join("\\n");');
  expect(reportText({ title: "ก", sections: [{ heading: "ข", bullets: ["ค"] }] })).toBe("ก\nข\nค");
});
