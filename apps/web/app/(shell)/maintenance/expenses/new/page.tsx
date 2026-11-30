import { redirect } from "next/navigation";
import { requireOrg, hasPermission } from "@smartboss/auth";
import { prisma } from "@smartboss/database";
import { Card } from "@smartboss/ui/components/card";
import { MAINT_PERMS } from "@/modules/maintenance/permissions";
import { getWorkOrder, listWorkOrders, workOrderIdsWithExpenses } from "@/modules/maintenance/data/work-orders";
import { loadExpenseSimpleForm, loadExpenseTracking, sessionMayRecordWoExpense } from "@/modules/maintenance/data/expense-tracking";
import { userNameMap } from "@/modules/maintenance/data/users";
import { listProperties } from "@/modules/maintenance/data/properties";
import { listActivePmSchedules } from "@/modules/maintenance/data/pm";
import { ExpenseForm } from "@/modules/maintenance/components/expense-form";
import { AppScaffold } from "@/modules/maintenance/components/app-scaffold";
import type { ReceiptData } from "@/modules/maintenance/lib/receipt-read";
import { createExpenseAction, createNoExpenseAction } from "../actions";
import { loadSettings as loadRequestSettings } from "@/modules/requests/lib/data";

import { ceoTitle } from "@/lib/ceo-title";
export default async function NewExpensePage({
  searchParams,
}: {
  searchParams: Promise<{ workOrderId?: string; pmScheduleId?: string; from?: string }>;
}) {
  const ceo = await ceoTitle();
  const session = await requireOrg();
  if (!hasPermission(session, MAINT_PERMS.expenseView)) redirect("/");
  const { workOrderId, pmScheduleId, from } = await searchParams;
  /*
   * เปิดมาจากปุ่ม "เพิ่มค่าใช้จ่าย" ในหน้าใบงาน = บันทึกเสร็จ/กดย้อนกลับ ต้องกลับไปใบงานนั้น ไม่ใช่หน้ารวม
   * ค่าใช้จ่าย ("กดบันทึกแล้วต้องเด้งไปที่การ์ดงานที่เรากดเข้า ดูว่ามันขึ้น แล้วค่อยออกไปหน้าการ์ดรวม")
   * ?from=tasks ติดไปด้วย ให้ปุ่มย้อนกลับของใบงานยังพากลับบอร์ดงานได้เหมือนเดิม
   */
  const returnTo = workOrderId
    ? `/maintenance/work-orders/${encodeURIComponent(workOrderId)}${from === "tasks" ? "?from=tasks" : ""}`
    : "/maintenance/expenses";

  if (!hasPermission(session, MAINT_PERMS.expenseManage)) {
    return (
      <AppScaffold
        title="เพิ่มค่าใช้จ่าย"
        width="max-w-none"
        backHref={returnTo}
      >
        <Card className="p-6 text-center text-sm text-(--ink-soft)">
          เฉพาะ Manager, {ceo} และ Super Admin เท่านั้นที่บันทึกค่าใช้จ่ายได้
        </Card>
      </AppScaffold>
    );
  }

  // ใบงานที่ต้องลงบิล + บริษัทเปิด "เฉพาะผู้บันทึกและ Boss" (ผู้ใช้ 26/11/2569) — บอกตั้งแต่เปิดฟอร์ม ไม่ต้องกรอกแล้วค่อยโดนปฏิเสธ
  if (workOrderId) {
    const lockedFor = await getWorkOrder(session.orgId, workOrderId);
    if (lockedFor && !(await sessionMayRecordWoExpense(session, lockedFor))) {
      const tracking = await loadExpenseTracking(session.orgId);
      const recorderNames = Object.values(await userNameMap(session.orgId, tracking.recorderIds)).join(", ");
      return (
        <AppScaffold title="เพิ่มค่าใช้จ่าย" width="max-w-none" backHref={returnTo}>
          <Card className="p-6 text-center text-sm text-(--ink-soft)" data-testid="recorder-only-block">
            ค่าใช้จ่ายของใบงานนี้ ให้ <b className="text-(--ink)">{recorderNames || "ผู้บันทึกค่าใช้จ่าย"}</b> หรือ {ceo} เป็นคนลง
          </Card>
        </AppScaffold>
      );
    }
  }

  const [orders, pms, properties, withExpense, categories, simpleForm] = await Promise.all([
    listWorkOrders(session.orgId),
    listActivePmSchedules(session.orgId),
    listProperties(session.orgId),
    workOrderIdsWithExpenses(session.orgId),
    prisma.propertyCategory.findMany({ where: { orgId: session.orgId }, select: { id: true, displayName: true } }),
    loadExpenseSimpleForm(session.orgId),
  ]);
  const houseName = new Map(properties.map((p) => [p.id, p.name]));
  // บรรทัดบ้านใต้ช่องใบงาน (ผู้ใช้ 30/11/2569 "ดึงชื่อบ้านมาแสดง") — ชื่อบ้าน · หมวด · ที่อยู่
  const categoryName = new Map(categories.map((c) => [c.id, c.displayName]));
  const houseLine = (id: string) => {
    const h = properties.find((p) => p.id === id);
    return h ? [h.name, h.categoryId ? categoryName.get(h.categoryId) : null, h.address].filter(Boolean).join(" · ") : "-";
  };
  /*
   * ช่องเลือกเดิมโชว์แค่ชื่องาน — ชื่อซ้ำกันทุกบ้าน ("เติมเกลือ", "ล้างแอร์ประจำปี") เลือกผิดใบ/ผิดบ้านง่าย
   * (เจอจริง: ฿180 ของ WO-0078 ไปผูก WO-0077) ⇒ ใส่เลขใบงาน + ชื่อบ้าน และเอาใบที่ปิดแล้วแต่ยังไม่บันทึก
   * ค่าใช้จ่าย (ที่ต้องกรอกจริง ๆ) ขึ้นก่อน ใบยกเลิกไม่ต้องมี
   */
  const needsExpense = (o: (typeof orders)[number]) =>
    o.status === "completed" && o.reviewState !== "pending" && o.requiresExpense && !withExpense.has(o.id);
  const woOptions = orders
    .filter((o) => o.status !== "cancelled" || o.id === workOrderId)
    .sort((a, b) => Number(needsExpense(b)) - Number(needsExpense(a)))
    .map((o) => ({
      id: o.id,
      title: `${o.code} · ${houseName.get(o.propertyId) ?? "-"} · ${o.title}${needsExpense(o) ? " (ยังไม่บันทึก)" : ""}`,
      propertyCount: 1 + o.additionalPropertyIds.length,
      houseLines: [o.propertyId, ...o.additionalPropertyIds].map(houseLine),
      houses: o.additionalPropertyIds.length > 0 ? [o.propertyId, ...o.additionalPropertyIds].map((id) => ({ id, name: houseName.get(id) ?? "-" })) : undefined,
    }));

  // ที่ช่างกรอกตอนปิดงาน — เติมให้ผู้บันทึกตรวจ (completeWorkOrderAction)
  const lockedWo = workOrderId ? orders.find((o) => o.id === workOrderId) : undefined;
  // จำนวนรายการตอนเปิดฟอร์ม — กันบันทึกชนกัน (ดู saveExpense)
  const expectedExpenses = workOrderId ? await prisma.expense.count({ where: { orgId: session.orgId, workOrderId } }) : undefined;
  const draft = (lockedWo?.expenseDraft ?? null) as { name?: string; price?: string; noReceipt?: boolean; receiptUrl?: string | null; ai?: ReceiptData | null } | null;
  const ai = draft?.ai ?? null;
  const prefill = draft
    ? {
        amount: String(draft.price ?? "").replace(/[\s,฿]/g, "") || (ai?.amount != null ? String(ai.amount) : ""),
        description: draft.name ?? ai?.summary ?? "",
        paidBy: "company",
        receiptUrl: draft.receiptUrl ?? null,
        receiptNo: ai?.receiptNo ?? "",
        payee: ai?.payee ?? "",
        payer: ai?.payer ?? "",
        paidAt: ai?.paidAt ?? "",
        paymentMethod: ai?.paymentMethod ?? (draft.noReceipt ? "cash" : ""),
        noReceipt: !!draft.noReceipt,
      }
    : undefined;

  return (
    <AppScaffold
      title="เพิ่มค่าใช้จ่าย"
      width="max-w-none"
      backHref={returnTo}
    >
      <ExpenseForm
        saveAction={createExpenseAction}
        noExpenseAction={createNoExpenseAction}
        workOrders={woOptions}
        pmSchedules={pms.map((p) => ({ id: p.id, title: `${houseName.get(p.propertyId) ?? "-"} · ${p.title}` }))}
        lockedWorkOrderId={workOrderId}
        lockedPmScheduleId={pmScheduleId}
        returnTo={workOrderId ? returnTo : undefined}
        prefill={prefill}
        expectedExpenses={expectedExpenses}
        tax={await taxSettings(session.orgId)}
        simple={simpleForm}
      />
    </AppScaffold>
  );
}

/** VAT % + อัตราหัก ณ ที่จ่าย จากตั้งค่าเบิกจ่าย & OT — ช่องภาษีของค่าแรง/ค่าบริการ */
async function taxSettings(orgId: string) {
  const st = await loadRequestSettings(orgId);
  return { vatPercent: st.vatPercent, whtRates: st.whtRates.filter((r) => r > 0) };
}
