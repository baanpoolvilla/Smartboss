/** ส่วนตัดสินใจของคิว — ไม่ต่อ Redis จึงทดสอบได้ */
export interface PushJob {
  orgId: string;
  userIds: string[];
  payload: { title: string; body?: string; url?: string; tag?: string };
}

export const bullEnabled = (env: Record<string, string | undefined> = process.env) => env.QUEUE_BULL === "1" && !!env.REDIS_URL;

/** แจ้งเตือนค้างคิวนานเกินนี้ไม่ส่งแล้ว — ปิดคิวไว้หลายวันแล้วเปิดใหม่ ต้องไม่เด้งเรื่องเก่ารวดเดียว */
export const PUSH_MAX_AGE_MS = 6 * 3600_000;
export const isStalePush = (queuedAt: number, now = Date.now()) => now - queuedAt > PUSH_MAX_AGE_MS;

export async function dispatch<T>(
  job: T,
  io: { enabled: boolean; enqueue: (job: T) => Promise<void>; direct: (job: T) => Promise<void> },
  timeoutMs = 1500,
): Promise<void> {
  if (io.enabled) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([io.enqueue(job), new Promise((_, reject) => (timer = setTimeout(() => reject(new Error("queue timeout")), timeoutMs)))]);
      return;
    } catch (error) {
      console.warn("[queue] เข้าคิวไม่ได้ ทำทันทีแทน:", error instanceof Error ? error.message : error);
    } finally {
      clearTimeout(timer);
    }
  }
  await io.direct(job);
}

/**
 * ใครได้ส่งข้อความนี้: ตัวรับงานในคิว หรือทางส่งตรงตอนเข้าคิวไม่ทัน
 * Redis ตอบช้าเกินกำหนดแต่งานเข้าคิวไปแล้ว = ทั้งสองทางเห็นข้อความเดียวกัน ให้ทางที่มาก่อนทางเดียวส่ง
 */
export class SendClaims {
  private readonly owner = new Map<string, "queue" | "direct">();
  constructor(private readonly max = 5000) {}
  take(id: string, by: "queue" | "direct"): boolean {
    const current = this.owner.get(id);
    if (current) return current === by;
    this.owner.set(id, by);
    if (this.owner.size > this.max) this.owner.delete(this.owner.keys().next().value!);
    return true;
  }
}
