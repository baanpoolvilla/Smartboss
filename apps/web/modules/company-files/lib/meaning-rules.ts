/**
 * ค้นตามความหมายในช่องค้นของหน้าไฟล์บริษัท — ส่วนคำนวณล้วน (ไม่ import อะไร สคริปต์วัดผลโหลดไฟล์นี้ตรง ๆ)
 * TOR แถว 50, 51, 111, 112
 */

/** เปิดเมื่อ SEMANTIC_SEARCH=1 และตั้ง VECTOR_BACKEND (pgvector หรือ meili) ครบ — ไม่ครบ = หน้าค้นเหมือนเดิมทุกอย่าง */
export function meaningSearchOn(env: Record<string, string | undefined> = process.env): boolean {
  if (env.SEMANTIC_SEARCH !== "1") return false;
  // MEANING_SEARCH_PAGE=0: ใช้ฐานเวกเตอร์กับผู้ช่วย AI อย่างเดียว ยังไม่เปิดช่องค้นตามความหมายให้พนักงาน (เจ้าของระบบ 27/12/2569)
  if (env.MEANING_SEARCH_PAGE === "0") return false;
  if (env.VECTOR_BACKEND === "pgvector") return true;
  return env.VECTOR_BACKEND === "meili" && !!env.MEILI_URL && !!env.MEILI_KEY;
}

/** ข้อความของโพสต์รายงาน — ต้องเหมือน postText ใน boss-brief/company-ai.ts ทุกตัวอักษร ไม่งั้นสองที่จะทำเวกเตอร์ทับกันแล้วเสียเงินซ้ำ */
export const reportText = (p: { title?: string; sections: { heading: string; bullets: string[] }[] }) =>
  [p.title, ...p.sections.flatMap((x) => [x.heading, ...x.bullets])].filter(Boolean).join("\n");

/** คำในคำค้น (ภาษาไทยไม่เว้นวรรค จึงใช้ตัวตัดคำ) */
export function wordsOf(text: string): string[] {
  const seg = new Intl.Segmenter("th", { granularity: "word" });
  return [...new Set([...seg.segment(text.toLowerCase())].filter((w) => w.isWordLike && w.segment.length >= 2).map((w) => w.segment))];
}

/**
 * รวมอันดับ "คำตรง" กับ "ความหมายใกล้" แบบ reciprocal rank fusion — ใช้แค่ลำดับ ไม่ใช้คะแนนดิบ
 * เพราะคะแนนของ Meilisearch กับ pgvector คนละหน่วยกัน
 * docs ต้องเป็นรายการที่ผู้ถามเห็นได้เท่านั้น · รหัสจากดัชนีที่ไม่อยู่ในนี้ถูกทิ้ง
 */
export function blend(query: string, docs: readonly { id: string; text: string }[], meaning: readonly { id: string }[], top: number): string[] {
  const words = wordsOf(query);
  const allowed = new Set(docs.map((d) => d.id));
  const score = new Map<string, number>();
  const add = (id: string, rank: number, weight: number) => score.set(id, (score.get(id) ?? 0) + weight / (10 + rank));

  meaning.filter((h) => allowed.has(h.id)).forEach((h, i) => add(h.id, i, 1));
  // นับเฉพาะที่ตรงอย่างน้อยครึ่งหนึ่งของคำ — คำเชื่อมคำเดียวตรงไม่ถือว่าเกี่ยว · น้ำหนักน้อยกว่าความหมาย
  docs
    .map((d) => {
      const t = d.text.toLowerCase();
      return { id: d.id, n: words.filter((w) => t.includes(w)).length };
    })
    .filter((x) => x.n > 0 && x.n * 2 >= words.length)
    .sort((a, b) => b.n - a.n)
    .forEach((x, i) => add(x.id, i, 0.5));

  return [...score.entries()].sort((a, b) => b[1] - a[1]).slice(0, top).map(([id]) => id);
}
