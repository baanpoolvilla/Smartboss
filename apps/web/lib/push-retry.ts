/**
 * ส่งแจ้งเตือนซ้ำเมื่อปลายทางล่มชั่วคราว — TOR แถว 28
 * รอบแรกผู้เรียกรอผล · รอบต่อไปทำเบื้องหลัง ปุ่มบันทึกจึงไม่ช้าลง
 * เก็บในหน่วยความจำ: รีสตาร์ตระหว่างรอ = รอบที่เหลือหาย (กระดิ่งในระบบยังอยู่)
 */
export const PUSH_RETRY_DELAYS_MS = [5_000, 30_000, 120_000];

export type PushOutcome = "done" | "retry";

export function isTransientPushStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

export async function sendWithRetry(
  send: () => Promise<PushOutcome>,
  delays: readonly number[] = PUSH_RETRY_DELAYS_MS,
  schedule: (fn: () => void, ms: number) => void = (fn, ms) => void setTimeout(fn, ms).unref?.(),
): Promise<void> {
  if ((await send()) === "done" || delays.length === 0) return;
  const [wait, ...rest] = delays;
  schedule(() => void sendWithRetry(send, rest, schedule), wait!);
}

/** ล้มชั่วคราว ลองใหม่แล้วอาจผ่าน — งานในคิวโยนตัวนี้ให้คิวตั้งเวลาลองใหม่เอง (ล้มถาวรไม่โยน) */
export class TransientSendError extends Error {}

/** ส่งครั้งเดียวสำหรับงานในคิว: การลองใหม่เป็นหน้าที่ของคิว ไม่ตั้งเวลาในหน่วยความจำ */
export async function sendOnce(send: () => Promise<PushOutcome>): Promise<void> {
  if ((await send()) === "retry") throw new TransientSendError("push: ปลายทางไม่พร้อม");
}
