import "server-only";

/** เลขรออนุมัติบนหน้าแรก — หน้าแรกดึงใหม่เองทุกนาที จึงจำไว้สั้น ๆ รายคน · เปิดหน้ารายการเมื่อไรได้เลขใหม่ทันที (เซิร์ฟเวอร์เว็บตัวเดียว) */
const TTL_MS = 60_000;
const counts = new Map<string, { total: number | null; at: number }>();

export function rememberPendingCount(orgId: string, userId: string, total: number | null): void {
  if (counts.size > 5000) counts.clear();
  counts.set(`${orgId}:${userId}`, { total, at: Date.now() });
}

export function recallPendingCount(orgId: string, userId: string): { total: number | null } | null {
  const hit = counts.get(`${orgId}:${userId}`);
  return hit && Date.now() - hit.at < TTL_MS ? hit : null;
}
