import "server-only";
import { Queue, Worker } from "bullmq";
import Redis from "ioredis";

import { bullEnabled, dispatch, type PushJob } from "@/lib/queue-rules";
import { sendWebPush } from "@/lib/web-push";

/**
 * คิว Bull สำหรับส่งแจ้งเตือน — TOR แถว 25–27, 81 · ปิดจนกว่าจะตั้ง QUEUE_BULL=1 และมี REDIS_URL
 * เพิ่มเข้าคิวไม่ได้ (Redis ล่ม/ช้า) = ส่งตรงแบบเดิม แจ้งเตือนไม่หาย
 *
 * ⚠ Redis บนเครื่องจริงตั้งไม่เก็บลงดิสก์ งานค้างในคิวหายเมื่อรีสตาร์ต — ใช้คู่กับ deploy/extras/compose.queue.yml
 * แนะนำ: ปริมาณแจ้งเตือนตอนนี้ส่งตรงได้สบาย เปิดคิวเมื่อส่งทีละหลายร้อยคน · การคิดเกรดยังรันด้วย cron
 *        ซึ่งพอสำหรับงานคืนละครั้ง
 */
const NAME = "sb-push";
const g = globalThis as unknown as { __pushQueue?: Queue<PushJob> };

function queue(): Queue<PushJob> {
  if (g.__pushQueue) return g.__pushQueue;
  const url = process.env.REDIS_URL!;
  // BullMQ ต้องใช้ connection ของตัวเอง: ฝั่งรับงานห้ามจำกัดการลองใหม่ · ฝั่งส่งงานต้องล้มทันทีเมื่อ Redis ไม่พร้อม
  const producer = new Redis(url, { maxRetriesPerRequest: 1, enableOfflineQueue: false });
  const consumer = new Redis(url, { maxRetriesPerRequest: null });
  producer.on("error", () => {});
  consumer.on("error", () => {});
  const q = new Queue<PushJob>(NAME, { connection: producer, defaultJobOptions: { removeOnComplete: true, removeOnFail: 100 } });
  q.on("error", () => {});
  // ตัวรับงานอยู่ในโปรเซสเว็บ เพราะต้องรู้ว่าเครื่องไหนกำลังเปิดหน้าจอดูอยู่
  const worker = new Worker<PushJob>(NAME, async (job) => sendWebPush(job.data.orgId, job.data.userIds, job.data.payload), { connection: consumer, concurrency: 5 });
  worker.on("error", () => {});
  return (g.__pushQueue = q);
}

export function queuedWebPush(job: PushJob): Promise<void> {
  return dispatch(job, {
    enabled: bullEnabled(),
    enqueue: async (data) => void (await queue().add("push", data)),
    direct: (data) => sendWebPush(data.orgId, data.userIds, data.payload),
  });
}
