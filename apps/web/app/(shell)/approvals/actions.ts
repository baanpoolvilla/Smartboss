"use server";

import { unstable_rethrow } from "next/navigation";

import { decideLeaveAction, approveAttendanceCorrectionAction, rejectAttendanceCorrectionAction } from "@/app/(shell)/hr/actions";
import { decideScoreRequestAction } from "@/app/(shell)/hr/my-score/score-request-actions";
import { decidePoDueAction } from "@/app/(shell)/maintenance/purchase-orders/actions";
import { reviewWorkOrderAction } from "@/app/(shell)/maintenance/work-orders/actions";
import { decideDueRequestAction } from "@/app/(shell)/maintenance/work-orders/due-request-actions";
import { decideExpenseExtensionAction } from "@/app/(shell)/maintenance/work-orders/expense-deadline-actions";
import { decideRequestAction, reviewPettySpendAction } from "@/modules/requests/actions";
import type { ActionKind } from "@/modules/approvals/data/types";

/**
 * ปุ่มอนุมัติของหน้า /approvals — ส่งต่อให้ server action เดิมของแต่ละเรื่องเท่านั้น
 * สิทธิ์ การแจ้งเตือน และประวัติ อยู่ใน action เดิมทั้งหมด · ที่นี่แค่แปลงผลให้หน้าจอแสดงได้
 */
export async function decideAction(input: { kind: ActionKind; id: string; approve: boolean; note: string; version?: string }): Promise<{ error?: string }> {
  const { kind, id, approve, version } = input;
  const note = String(input.note ?? "").trim();
  const form = (fields: Record<string, string>) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(fields)) f.set(k, v);
    return f;
  };
  try {
    switch (kind) {
      case "leave":
        await decideLeaveAction(form({ requestId: id, outcome: approve ? "APPROVED" : "REJECTED", reason: note }));
        return {};
      case "correction":
        await (approve ? approveAttendanceCorrectionAction : rejectAttendanceCorrectionAction)(form({ adjustment_id: id, reason: note }));
        return {};
      case "score":
        return await decideScoreRequestAction({ id, decision: approve ? "approved" : "rejected", note });
      case "request": {
        const r = await decideRequestAction({ id, outcome: approve ? "approve" : "reject", note, version });
        return "error" in r ? { error: r.error } : {};
      }
      case "petty_spend": {
        const r = await reviewPettySpendAction({ id, outcome: approve ? "approve" : "reject", note });
        return "error" in r ? { error: r.error } : {};
      }
      case "wo_review":
        if (!approve) return { error: "ไม่ผ่าน ให้เปิดใบแล้วใส่เหตุผลกับกำหนดส่งใหม่" };
        return await reviewWorkOrderAction(form({ id, decision: "pass" }));
      case "wo_due":
        return await decideDueRequestAction(id, approve, note);
      case "wo_expense":
        return await decideExpenseExtensionAction(id, approve, note);
      case "po_due": {
        const r = await decidePoDueAction({ id, approve, note, at: version });
        return r.ok ? {} : { error: r.error };
      }
      default:
        return { error: "ไม่รู้จักรายการนี้" };
    }
  } catch (error) {
    unstable_rethrow(error);
    return { error: error instanceof Error ? error.message : "ทำรายการไม่สำเร็จ" };
  }
}
