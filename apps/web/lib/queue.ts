import "server-only";
import { Queue, Worker } from "bullmq";
import Redis from "ioredis";

import { bullEnabled, dispatch, type PushJob } from "@/lib/queue-rules";
import { sendWebPush } from "@/lib/web-push";
import { computePeriodClose } from "@/modules/hr/lib/period-close";

/**
 * คิว Bull สำหรับส่งแจ้งเตือน — TOR แถว 25–27, 81 · ปิดจนกว่าจะตั้ง QUEUE_BULL=1 และมี REDIS_URL
 * เพิ่มเข้าคิวไม่ได้ (Redis ล่ม/ช้า) = ส่งตรงแบบเดิม แจ้งเตือนไม่หาย
 *
 * ⚠ Redis บนเครื่องจริงตั้งไม่เก็บลงดิสก์ งานค้างในคิวหายเมื่อรีสตาร์ต — ใช้คู่กับ deploy/extras/compose.queue.yml
 * แนะนำ: ปริมาณแจ้งเตือนตอนนี้ส่งตรงได้สบาย เปิดคิวเมื่อส่งทีละหลายร้อยคน
 * คิวที่สอง (sb-period) คำนวณเกรดและคอมมิชชันของรอบที่ปิดแล้ว — modules/hr/lib/period-close.ts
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

type PeriodJob = { orgId: string; month: string };
const gp = globalThis as unknown as { __periodQueue?: Queue<PeriodJob> };

function periodQueue(): Queue<PeriodJob> {
  if (gp.__periodQueue) return gp.__periodQueue;
  const url = process.env.REDIS_URL!;
  const producer = new Redis(url, { maxRetriesPerRequest: 1, enableOfflineQueue: false });
  const consumer = new Redis(url, { maxRetriesPerRequest: null });
  producer.on("error", () => {});
  consumer.on("error", () => {});
  const q = new Queue<PeriodJob>("sb-period", {
    connection: producer,
    defaultJobOptions: { attempts: 3, backoff: { type: "exponential", delay: 60_000 }, removeOnComplete: true, removeOnFail: true },
  });
  q.on("error", () => {});
  // ทีละบริษัท ไม่ให้งานคำนวณแย่งเครื่องจากคนที่กำลังใช้
  const worker = new Worker<PeriodJob>("sb-period", async (job) => void (await computePeriodClose(job.data.orgId, job.data.month)), { connection: consumer, concurrency: 1 });
  worker.on("error", () => {});
  worker.on("failed", (job, error) => console.error("[period-close]", job?.data.orgId, job?.data.month, error.message));
  return (gp.__periodQueue = q);
}

/** jobId ซ้ำ = งานเดิมยังรออยู่ กดรัว ๆ ไม่เพิ่มซ้ำ · เข้าคิวไม่ได้ (Redis ล่ม/ช้า) = คำนวณทันทีแบบตอนปิดคิว */
export async function enqueuePeriodClose(orgId: string, month: string): Promise<void> {
  await dispatch(
    { orgId, month },
    {
      enabled: true,
      enqueue: async (data) => void (await periodQueue().add("close", data, { jobId: `close-${data.orgId}-${data.month}` })),
      direct: async (data) => void (await computePeriodClose(data.orgId, data.month)),
    },
  );
}

/** เปิดตัวรับงานตอนเว็บสตาร์ต — ไม่งั้นงานที่ค้างก่อนรีสตาร์ตจะรอจนกว่าจะมีคนส่งงานใหม่ · เรียกซ้ำได้ */
export function startQueues(): void {
  if (!bullEnabled()) return;
  queue();
  periodQueue();
}

export function queuedWebPush(job: PushJob): Promise<void> {
  return dispatch(job, {
    enabled: bullEnabled(),
    enqueue: async (data) => void (await queue().add("push", data)),
    direct: (data) => sendWebPush(data.orgId, data.userIds, data.payload),
  });
}
