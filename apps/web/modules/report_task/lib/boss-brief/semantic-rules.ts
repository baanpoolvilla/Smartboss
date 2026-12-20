/** ค้นตามความหมาย — ส่วนคำนวณล้วน ทดสอบได้ */
export function cosine(a: readonly number[], b: readonly number[]): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i]! * b[i]!;
    na += a[i]! * a[i]!;
    nb += b[i]! * b[i]!;
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

export interface Doc {
  id: string;
  text: string;
  hash: string;
}

/** ข้อความที่ยังไม่มีเวกเตอร์หรือถูกแก้แล้ว — ใหม่สุดก่อน (ตามลำดับที่ส่งเข้ามา) จำกัดต่อครั้งกันค่าใช้จ่ายพุ่ง */
export function needsIndex(docs: readonly Doc[], stored: ReadonlyMap<string, string>, max: number): Doc[] {
  return docs.filter((d) => stored.get(d.id) !== d.hash).slice(0, max);
}

export function rank<T extends { id: string; embedding: readonly number[] }>(query: readonly number[], rows: readonly T[], top: number): { id: string; score: number }[] {
  return rows.map((r) => ({ id: r.id, score: cosine(query, r.embedding) })).sort((a, b) => b.score - a.score).slice(0, top);
}
