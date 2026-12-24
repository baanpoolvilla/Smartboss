import "server-only";
import { prisma } from "@smartboss/database";

import { postLineOnce } from "@/lib/line-send";
import { isStalePush, type PushJob } from "@/lib/queue-rules";
import { pushDevices, sendWebPush } from "@/lib/web-push";

/**
 * งานส่งแจ้งเตือนในคิว sb-push — TOR แถว 25–28
 *   push    แตกเป็นงานย่อยเครื่องละงาน (ยังไม่ส่งอะไร)
 *   device  ส่ง Web Push หนึ่งเครื่อง
 *   line    ส่ง LINE หนึ่งคน
 * หนึ่งงานต่อหนึ่งผู้รับ: ล้มแล้วลองใหม่เฉพาะรายนั้น คนที่ได้รับแล้วไม่ถูกส่งซ้ำ
 */
export type DeviceJob = PushJob & { deviceId: string };
export type LineJob =
  | { to: "org"; orgId: string; userId: string; message: string; url?: string | null }
  | { to: "central"; lineUserId: string; message: string; url?: string | null };
export type SendJobData = { id?: string } & (PushJob | DeviceJob | LineJob);

export interface RunnableJob {
  name: string;
  data: SendJobData;
  timestamp: number;
  attemptsMade: number;
  opts: { attempts?: number };
}

export interface ChildJob {
  name: "device";
  data: DeviceJob;
  opts: { jobId: string };
}

export async function runSendJob(job: RunnableJob, addChildren: (children: ChildJob[]) => Promise<unknown>): Promise<void> {
  if (isStalePush(job.timestamp)) return;
  if (job.name === "line") {
    await sendLineJob(job.data as LineJob & { id: string }, job.attemptsMade + 1 >= (job.opts.attempts ?? 1));
    return;
  }
  if (job.name === "device") {
    const d = job.data as DeviceJob;
    await sendWebPush(d.orgId, d.userIds, d.payload, { deviceId: d.deviceId });
    return;
  }
  const { id, orgId, userIds, payload } = job.data as PushJob & { id?: string };
  // งานจากรุ่นก่อนไม่มี id — ส่งแบบเดิม
  if (!id) return sendWebPush(orgId, userIds, payload);
  const devices = await pushDevices(orgId, userIds);
  if (devices.length === 0) return;
  await addChildren(
    devices.map((d) => ({
      name: "device",
      // ไม่มี tag = ใส่ให้ ถ้าเน็ตหลุดหลังส่งถึงแล้วต้องส่งอีกรอบ เครื่องจะแทนที่อันเดิม ไม่ขึ้นสองอัน
      data: { orgId, userIds: [d.userId], payload: { ...payload, tag: payload.tag ?? `q-${id}` }, deviceId: d.id },
      // ชื่องานคงที่: งานแม่ถูกทำซ้ำก็ไม่เพิ่มงานเครื่องเดิมอีก
      opts: { jobId: `${id}-${d.id}` },
    })),
  );
}

async function sendLineJob(job: LineJob & { id: string }, lastAttempt: boolean): Promise<void> {
  if (job.to === "central") {
    const token = process.env.LINE_CHANNEL_ACCESS_TOKEN ?? "";
    if (token) await postLineOnce(token, job.lineUserId, job.message, job.id, fetch, job.url);
    return;
  }
  const { orgId, userId, message } = job;
  const cfg = await prisma.lineConfig.findUnique({ where: { orgId } });
  if (!cfg?.enabled || !cfg.channelAccessToken) return;
  const user = await prisma.user.findFirst({ where: { id: userId, orgId }, select: { lineUserId: true } });
  if (!user?.lineUserId) return;

  // ประวัติการส่งลงบรรทัดเดียวต่อข้อความ (ผลสุดท้าย) · จดไม่ได้ต้องไม่ทำให้ส่งซ้ำ
  const log = (success: boolean, error: string | null) =>
    prisma.lineNotificationLog.create({ data: { orgId, userId, lineUserId: user.lineUserId, message, success, error } }).then(() => {}, () => {});
  try {
    const res = await postLineOnce(cfg.channelAccessToken, user.lineUserId, message, job.id, fetch, job.url);
    await log(res.ok, res.ok ? null : `HTTP ${res.status}`);
  } catch (err) {
    if (lastAttempt) await log(false, err instanceof Error ? err.message : String(err));
    throw err;
  }
}
