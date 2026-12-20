/** ส่วนตัดสินใจของคิว — ไม่ต่อ Redis จึงทดสอบได้ */
export interface PushJob {
  orgId: string;
  userIds: string[];
  payload: { title: string; body?: string; url?: string; tag?: string };
}

export const bullEnabled = (env: Record<string, string | undefined> = process.env) => env.QUEUE_BULL === "1" && !!env.REDIS_URL;

export async function dispatch(
  job: PushJob,
  io: { enabled: boolean; enqueue: (job: PushJob) => Promise<void>; direct: (job: PushJob) => Promise<void> },
  timeoutMs = 1500,
): Promise<void> {
  if (io.enabled) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([io.enqueue(job), new Promise((_, reject) => (timer = setTimeout(() => reject(new Error("queue timeout")), timeoutMs)))]);
      return;
    } catch (error) {
      console.warn("[queue] เข้าคิวไม่ได้ ส่งตรงแทน:", error instanceof Error ? error.message : error);
    } finally {
      clearTimeout(timer);
    }
  }
  await io.direct(job);
}
