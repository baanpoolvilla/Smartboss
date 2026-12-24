import { ceoTitle } from "@/lib/data-api/remote";
import { redirect } from "next/navigation";
import { readData } from "@/lib/data-api/read";
import { requireOrg, hasPermission } from "@smartboss/auth";
import { Card } from "@smartboss/ui/components/card";
import { MAINT_PERMS } from "@/modules/maintenance/permissions";
import { ExpenseForm } from "@/modules/maintenance/components/expense-form";
import { AppScaffold } from "@/modules/maintenance/components/app-scaffold";
import { createExpenseAction, createNoExpenseAction } from "../actions";
import { getTx } from "@/lib/i18n-server";
export default async function NewExpensePage({
  searchParams,
}: {
  searchParams: Promise<{ workOrderId?: string; pmScheduleId?: string; from?: string }>;
}) {
  const tx = await getTx("maint");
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

  const [ceo, data] = await Promise.all([ceoTitle(), readData("maintenance.expenseNew", { workOrderId })]);
  if ("redirect" in data) redirect(data.redirect as string);
  if ("blocked" in data) {
    return (
      <AppScaffold title={tx.raw("m875")} width="max-w-none" backHref={returnTo}>
        {data.blocked === "manage" ? (
          <Card className="p-6 text-center text-sm text-(--ink-soft)">{tx.raw("m883")}{ceo}{tx.raw("m884")}</Card>
        ) : (
          <Card className="p-6 text-center text-sm text-(--ink-soft)" data-testid="recorder-only-block">{tx.raw("m885")}<b className="text-(--ink)">{data.recorderNames || tx.raw("m886")}</b>{tx.raw("m887")}{ceo}{tx.raw("m888")}</Card>
        )}
      </AppScaffold>
    );
  }
  const { pmSchedules, woOptions, expectedExpenses, prefill, tax, simpleForm } = data as Exclude<typeof data, { redirect: unknown } | { blocked: unknown }>;

  return (
    <AppScaffold
      title={tx.raw("m875")}
      width="max-w-none"
      backHref={returnTo}
    >
      <ExpenseForm
        saveAction={createExpenseAction}
        noExpenseAction={createNoExpenseAction}
        workOrders={woOptions}
        pmSchedules={pmSchedules}
        lockedWorkOrderId={workOrderId}
        lockedPmScheduleId={pmScheduleId}
        returnTo={workOrderId ? returnTo : undefined}
        prefill={prefill}
        expectedExpenses={expectedExpenses}
        tax={tax}
        simple={simpleForm}
      />
    </AppScaffold>
  );
}
