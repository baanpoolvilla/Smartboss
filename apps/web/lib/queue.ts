import "server-only";
import { randomUUID } from "node:crypto";
import { Queue, Worker } from "bullmq";
import Redis from "ioredis";

import { bullEnabled, dispatch, SendClaims, type PushJob } from "@/lib/queue-rules";
import { runSendJob, type LineJob, type SendJobData } from "@/lib/send-jobs";
import { sendWebPush } from "@/lib/web-push";
import { computePeriodClose } from "@/modules/hr/lib/period-close";

/**
 * คิว Bull สำหรับส่งแจ้งเตือน (Web Push และ LINE) — TOR แถว 25–28, 81 · ปิดจนกว่าจะตั้ง QUEUE_BULL=1 และมี REDIS_URL
 * เพิ่มเข้าคิวไม่ได้ (Redis ล่ม/ช้า) = ส่งตรงแบบเดิม แจ้งเตือนไม่หาย
 *
 * ⚠ Redis บนเครื่องจริงค่าเริ่มต้นไม่เก็บลงดิสก์ งานค้างในคิวหายเมื่อรีสตาร์ต — ตั้ง REDIS_APPENDONLY=yes ใน deploy/.env ก่อนเปิดคิว
 * แนะนำ: ปริมาณแจ้งเตือนตอนนี้ส่งตรงได้สบาย เปิดคิวเมื่อส่งทีละหลายร้อยคน
 * ล้มชั่วคราว = คิวลองใหม่เองรวม 5 ครั้ง ห่างขึ้นเรื่อย ๆ (10, 20, 40, 80 วินาที) เฉพาะผู้รับที่ยังไม่ได้ — lib/send-jobs.ts
 * คิวที่สอง (sb-period) คำนวณเกรดและคอมมิชชันของรอบที่ปิดแล้ว — modules/hr/lib/period-close.ts
 */
const NAME = "sb-push";
const g = globalThis as unknown as { __pushQueue?: Queue<SendJobData>; __sendClaims?: SendClaims };
const claims = () => (g.__sendClaims ??= new SendClaims());

function queue(): Queue<SendJobData> {
  if (g.__pushQueue) return g.__pushQueue;
  const url = process.env.REDIS_URL!;
  // BullMQ ต้องใช้ connection ของตัวเอง: ฝั่งรับงานห้ามจำกัดการลองใหม่ · ฝั่งส่งงานต้องล้มทันทีเมื่อ Redis ไม่พร้อม
  const producer = new Redis(url, { maxRetriesPerRequest: 1, enableOfflineQueue: false });
  const consumer = new Redis(url, { maxRetriesPerRequest: null });
  producer.on("error", () => {});
  consumer.on("error", () => {});
  const q = new Queue<SendJobData>(NAME, {
    connection: producer,
    // งานที่เสร็จเก็บไว้ 1 ชม. ให้ชื่องานกันเพิ่มซ้ำได้
    defaultJobOptions: { attempts: 5, backoff: { type: "exponential", delay: 10_000 }, removeOnComplete: { age: 3600, count: 5000 }, removeOnFail: 100 },
  });
  q.on("error", () => {});
  // ตัวรับงานอยู่ในโปรเซสเว็บ เพราะต้องรู้ว่าเครื่องไหนกำลังเปิดหน้าจอดูอยู่
  const worker = new Worker<SendJobData>(
    NAME,
    async (job) => {
      if (job.data.id && !claims().take(job.data.id, "queue")) return; // ส่งตรงไปแล้วตอน Redis ตอบช้า
      await runSendJob(job, (children) => q.addBulk(children));
    },
    { connection: consumer, concurrency: 10 },
  );
  worker.on("error", () => {});
  worker.on("failed", (job, error) => {
    if (job && job.attemptsMade >= (job.opts.attempts ?? 1)) console.error("[queue] ส่งแจ้งเตือนไม่สำเร็จ ลองครบแล้ว", job.name, job.id, error.message);
  });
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

/** เข้าคิวไม่ทัน = ส่งตรง แต่ถ้าคิวหยิบไปส่งแล้วไม่ส่งซ้ำ */
function enqueueSend(name: "push" | "line", data: PushJob | LineJob, direct: () => Promise<void>): Promise<void> {
  const id = randomUUID();
  return dispatch(data, {
    enabled: bullEnabled(),
    enqueue: async () => void (await queue().add(name, { ...data, id }, { jobId: id })),
    direct: async () => {
      if (claims().take(id, "direct")) await direct();
    },
  });
}

export function queuedWebPush(job: PushJob): Promise<void> {
  return enqueueSend("push", job, () => sendWebPush(job.orgId, job.userIds, job.payload));
}

/** ข้อความ LINE ผ่านคิว · ปิดคิวอยู่หรือเข้าคิวไม่ได้ = เรียก direct ซึ่งเป็นทางส่งเดิมของผู้เรียก */
export function queuedLine(job: LineJob, direct: () => Promise<void>): Promise<void> {
  return enqueueSend("line", job, direct);
}
