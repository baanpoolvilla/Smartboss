import "server-only";
import { prisma } from "@smartboss/database";
import { crossOrg } from "@smartboss/database/cross-org";

import { appLink } from "@/lib/line-flex";
import { linePushConfigured, pushLineText } from "@/lib/line";
import { queuedLine } from "@/lib/queue";
import { listIssueStaff } from "@/modules/admin/data/issue-staff";
import { readStore } from "@/modules/report_task/lib/db/org-store";
import { migrateIssueStoreSlice } from "@/modules/report_task/lib/issue-migration";
import { selfHelpLineEnabled } from "../config";
import { claim } from "./store";

/**
 * LINE หาทีมรับเรื่องของ SmartBoss เมื่อมีตั๋วใหม่ — ใช้ OA กลางของเรา (ไม่ใช่ LINE ของบริษัทลูกค้า)
 * อ่านตั๋วจากฐานเอง (หน้าเว็บบันทึกช้ากว่าราวครึ่งวินาที จึงลองซ้ำ) · ตั๋วละครั้งเดียว · ไม่ใส่รายละเอียดที่ลูกค้าพิมพ์
 */
export async function lineIssueStaff(orgId: string, userId: string, ticketId: string, waitMs = 1000): Promise<void> {
  try {
    if (!selfHelpLineEnabled() || !linePushConfigured()) return;
    let ticket;
    for (let i = 0; i < 8 && !ticket; i++) {
      if (i > 0) await new Promise((r) => setTimeout(r, waitMs));
      const { data } = await readStore<unknown>(orgId, "issue-reports");
      ticket = migrateIssueStoreSlice(data).tickets.find((t) => t.id === ticketId && t.reporterId === userId);
    }
    if (!ticket) return;
    const first = await claim<string[]>(orgId, "self-help-line-sent", (sent) => (sent?.includes(ticketId) ? null : [ticketId, ...(sent ?? [])].slice(0, 500)));
    if (!first) return;

    const ids = (await listIssueStaff()).map((u) => u.id);
    const [staff, org] = await Promise.all([
      crossOrg("admin:platform-support-console-cross-company-users", () =>
        prisma.user.findMany({ where: { id: { in: ids }, isActive: true, lineUserId: { not: null } }, select: { lineUserId: true } }),
      ),
      prisma.organization.findUnique({ where: { id: orgId }, select: { name: true } }),
    ]);
    const url = appLink(`/admin/issue-reports/${orgId}/${ticketId}`);
    // ใส่ลิงก์ในข้อความด้วย — ปุ่มบนการ์ดมีเฉพาะตอนเปิด LINE_FLEX
    const message = [`SmartBoss: มีเรื่องแจ้งปัญหาใหม่`, org?.name ?? "", `${ticket.code} ${ticket.title}`, url].filter(Boolean).join("\n");
    for (const { lineUserId } of staff) {
      if (!lineUserId) continue;
      await queuedLine({ to: "central", lineUserId, message, url }, async () => void (await pushLineText(lineUserId, message, url))).catch(() => undefined);
    }
  } catch (err) {
    console.error("[help] line to issue staff failed", err);
  }
}
