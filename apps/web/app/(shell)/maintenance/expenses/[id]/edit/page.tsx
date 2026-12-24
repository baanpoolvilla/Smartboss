import { notFound, redirect } from "next/navigation";
import { readData } from "@/lib/data-api/read";
import { ExpenseForm } from "@/modules/maintenance/components/expense-form";
import { AppScaffold } from "@/modules/maintenance/components/app-scaffold";
import { createNoExpenseAction, updateExpenseAction } from "../../actions";
import { getTx } from "@/lib/i18n-server";

/** YYYY-MM-DDTHH:mm เวลาไทย — ค่าของ input datetime-local */
const toLocalInput = (d: Date | null) => (d ? new Date(d.getTime() + 7 * 3600e3).toISOString().slice(0, 16) : "");

/** แก้รายการค่าใช้จ่ายที่บันทึกแล้ว (ผู้ใช้ 3/11/2569 "ใบไหนบันทึกเสร็จ เพื่อเค้ามาแก้") */
export default async function EditExpensePage({ params }: { params: Promise<{ id: string }> }) {
  const tx = await getTx("maint");
  const { id } = await params;
  const data = await readData("maintenance.expenseEdit", { id });
  if (data.notFound) notFound();
  if (data.redirect !== undefined) redirect(data.redirect);
  const { e, wo, house, houseLines, simpleForm, returnTo, reqSettings } = data;

  return (
    <AppScaffold title={tx.raw("m889")} width="max-w-none" backHref={returnTo}>
      <ExpenseForm
        saveAction={updateExpenseAction}
        noExpenseAction={createNoExpenseAction}
        workOrders={wo ? [{ id: wo.id, title: `${wo.code} · ${house?.name ?? "-"} · ${wo.title}`, propertyCount: 1 + wo.additionalPropertyIds.length, houseLines }] : []}
        pmSchedules={[]}
        lockedWorkOrderId={wo?.id}
        returnTo={returnTo}
        edit={{
          id: e.id,
          amount: String(Number(e.amount)),
          description: e.description ?? "",
          paidBy: e.paidBy,
          receiptUrl: e.receiptUrl,
          receiptNo: e.receiptNo ?? "",
          payee: e.payee ?? "",
          payer: e.payer ?? "",
          paidAt: toLocalInput(e.paidAt),
          paymentMethod: e.paymentMethod ?? "",
          noReceipt: e.noReceipt,
          costKind: e.costKind === "goods" || e.costKind === "service" ? e.costKind : null,
          payeeKind: e.payeeKind === "person" || e.payeeKind === "company" ? e.payeeKind : null,
          vatIncluded: Number(e.vatAmount ?? 0) > 0,
          whtPercent: e.whtPercent === null ? null : Number(e.whtPercent),
        }}
        simple={simpleForm}
        tax={{ vatPercent: reqSettings.vatPercent, whtRates: reqSettings.whtRates.filter((r) => r > 0) }}
      />
    </AppScaffold>
  );
}
