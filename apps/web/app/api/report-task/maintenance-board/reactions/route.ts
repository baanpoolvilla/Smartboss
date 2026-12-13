import { requireOrg } from "@smartboss/auth";
import { z } from "zod";

import {
  ReactionError,
  addPurchaseOrderReaction,
  addWorkOrderReaction,
  removeWorkOrderReaction,
} from "@/modules/report_task/lib/db/work-order-reactions";
import { notifyActorName, notifyUser } from "@/modules/maintenance/data/notify";
import { defaultStickers } from "@/modules/report_task/data/stickers";
import { readStore } from "@/modules/report_task/lib/db/org-store";
import type { Sticker } from "@/modules/report_task/types";
import { prisma } from "@smartboss/database";

/**
 * ติด / ยกเลิกสติกเกอร์บนการ์ดใบงานซ่อมในบอร์ดงาน — ตรวจสิทธิ์ + บันทึกคะแนนอยู่ใน
 * lib/db/work-order-reactions.ts · ผู้ให้มาจาก session เสมอ ไม่รับจาก body
 */
export const dynamic = "force-dynamic";

// workOrderId = ใบงาน · purchaseOrderId = PR/PO (13/12/2569) · notify = แจ้งผู้รับจากเซิร์ฟเวอร์ (บอร์ดแจ้งซ่อม —
// บอร์ดงานแจ้งจากฝั่งเครื่องเองเหมือนเดิม จึงไม่ส่ง)
const addSchema = z
  .object({ workOrderId: z.string().min(1).optional(), purchaseOrderId: z.string().min(1).optional(), stickerId: z.string().min(1), notify: z.boolean().optional() })
  .refine((v) => !!v.workOrderId !== !!v.purchaseOrderId);
const removeSchema = z.object({ reactionId: z.string().min(1) });

function fail(err: unknown) {
  if (err instanceof ReactionError) return Response.json({ error: err.message }, { status: err.status });
  console.error("[report-task/maintenance-board/reactions]", err);
  return Response.json({ error: "บันทึกสติกเกอร์ไม่สำเร็จ ลองใหม่อีกครั้ง" }, { status: 500 });
}

export async function POST(req: Request) {
  const session = await requireOrg();
  const parsed = addSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "ข้อมูลไม่ครบ" }, { status: 400 });
  try {
    const { workOrderId, purchaseOrderId, stickerId, notify } = parsed.data;
    const reaction = purchaseOrderId
      ? await addPurchaseOrderReaction(session.orgId, session.userId, purchaseOrderId, stickerId)
      : await addWorkOrderReaction(session.orgId, session.userId, workOrderId!, stickerId);
    if (notify && reaction.targetUserId !== session.userId) {
      const custom = await readStore<Sticker[]>(session.orgId, "stickers");
      const s = (custom.data ?? defaultStickers).find((x) => x.id === stickerId);
      const item = purchaseOrderId
        ? await prisma.purchaseOrder.findFirst({ where: { orgId: session.orgId, id: purchaseOrderId }, select: { code: true, title: true } })
        : await prisma.workOrder.findFirst({ where: { orgId: session.orgId, id: workOrderId! }, select: { code: true, title: true } });
      const who = (await notifyActorName(session.userId)) ?? "มีคน";
      const pts = s?.points ?? 0;
      await notifyUser(session.orgId, reaction.targetUserId, {
        title: `${who} ติดสติกเกอร์ ${s?.emoji ?? ""} ${s?.label ?? ""}${pts !== 0 ? ` (${pts > 0 ? `+${pts}` : pts} คะแนน)` : ""}`,
        body: `${item?.code ?? ""} ${item?.title ?? ""}`.trim(),
        type: purchaseOrderId ? "purchase_order" : "work_order",
        referenceId: purchaseOrderId ?? workOrderId!,
      });
    }
    return Response.json({ reaction });
  } catch (err) {
    return fail(err);
  }
}

export async function DELETE(req: Request) {
  const session = await requireOrg();
  const parsed = removeSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "ข้อมูลไม่ครบ" }, { status: 400 });
  try {
    await removeWorkOrderReaction(session.orgId, session.userId, parsed.data.reactionId);
    return Response.json({ ok: true });
  } catch (err) {
    return fail(err);
  }
}
