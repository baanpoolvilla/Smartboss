import { redirect } from "next/navigation";
import { readData } from "@/lib/data-api/read";
import { Card } from "@smartboss/ui/components/card";
import { AppScaffold } from "@/modules/maintenance/components/app-scaffold";
import { WorkOrderCreateForm } from "@/modules/maintenance/components/wo-create-form";
import { getTx } from "@/lib/i18n-server";

export default async function NewWorkOrderPage({
  searchParams,
}: {
  searchParams: Promise<{
    title?: string;
    propertyId?: string;
    additionalPropertyIds?: string;
    technicianId?: string;
    assetId?: string;
    priority?: string;
    dueDate?: string;
    pmScheduleId?: string;
    pmScheduleIds?: string;
    description?: string;
    fromReport?: string;
  }>;
}) {
  const tx = await getTx("maint");
  const sp = await searchParams;
  const data = await readData("maintenance.workOrderNew", { pmScheduleId: sp.pmScheduleId, pmScheduleIds: sp.pmScheduleIds });
  if (data.redirect !== undefined) redirect(data.redirect);
  const { properties, users, defaultNoExpense, plan, canOpenPr, currentUserId, tagSuggestions } = data;

  return (
    <AppScaffold
      title={tx.raw("m1")}
      width="max-w-none"
      backHref="/maintenance/work-orders"
    >
      {/* กว้างเท่าหน้าต่างสร้างงาน (ผู้ใช้ 5/11/2569) */}
      <Card className="mx-auto w-full max-w-[640px] p-5">
        <WorkOrderCreateForm
          sp={sp}
          plan={plan}
          properties={properties}
          users={users}
          tagSuggestions={tagSuggestions}
          currentUserId={currentUserId}
          canOpenPr={canOpenPr}
          defaultNoExpense={defaultNoExpense}
        />
      </Card>
    </AppScaffold>
  );
}
