/**
 * รอให้ผู้ใช้แตะ/กด/หมุนล้อครั้งแรกก่อนค่อยทำ — การ์ดชวนที่ขึ้นตามหลังจะไม่ถูกนับเป็น LCP (TOR แถว 156)
 * จำระดับโมดูล: เคยแตะแล้ว (เปลี่ยนหน้าในแอป) = ทำทันที
 * ไม่ฟัง "scroll" เพราะฟีด/แชทเลื่อนเองด้วยโค้ดตอนเปิด
 */
const EVENTS = ["pointerdown", "keydown", "wheel"] as const;

let interacted = false;
const waiting = new Set<() => void>();

function onFirst() {
  interacted = true;
  for (const e of EVENTS) window.removeEventListener(e, onFirst, true);
  for (const run of waiting) run();
  waiting.clear();
}

if (typeof window !== "undefined") {
  for (const e of EVENTS) window.addEventListener(e, onFirst, { capture: true, passive: true });
}

/** คืนฟังก์ชันเลิกรอ (ใช้เป็น cleanup ของ effect) */
export function afterFirstInteraction(run: () => void): () => void {
  if (interacted) {
    run();
    return () => {};
  }
  waiting.add(run);
  return () => void waiting.delete(run);
}
