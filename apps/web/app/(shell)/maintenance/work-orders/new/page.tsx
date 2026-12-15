import { prisma } from "@smartboss/database";
import { redirect } from "next/navigation";
import { requireOrg, hasPermission } from "@smartboss/auth";
import { Card } from "@smartboss/ui/components/card";
import { MAINT_PERMS } from "@/modules/maintenance/permissions";
import { listProperties } from "@/modules/maintenance/data/properties";
import { listOrgUsers } from "@/modules/maintenance/data/users";
import { pmPlansSkipExpense } from "@/modules/maintenance/data/pm";
import { AppScaffold } from "@/modules/maintenance/components/app-scaffold";
import { WorkOrderCreateForm } from "@/modules/maintenance/components/wo-create-form";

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
  const session = await requireOrg();
  if (!hasPermission(session, MAINT_PERMS.workorderManage)) {
    redirect("/maintenance/work-orders");
  }
  const sp = await searchParams;
  const pmIds = [sp.pmScheduleId, ...(sp.pmScheduleIds?.split(",") ?? [])].filter((x): x is string => !!x);
  const [properties, users, defaultNoExpense] = await Promise.all([
    listProperties(session.orgId),
    listOrgUsers(session.orgId),
    pmPlansSkipExpense(session.orgId, pmIds),
  ]);
  // เปิดใบจากแผน PM: ทีม วิธีปิดงาน และเช็กลิสต์ตามแผน (แก้ในฟอร์มได้)
  const plan = sp.pmScheduleId
    ? await prisma.pmSchedule.findFirst({
        where: { orgId: session.orgId, id: sp.pmScheduleId },
        select: { assignedTo: true, groupMemberIds: true, completionRule: true, checklist: true },
      })
    : null;

  // เห็นช่อง "เปิด PR ต่อเลย" เฉพาะคนที่เปิด PR ได้จริง — ติ๊กแล้วไปต่อหน้า PR
  // ซึ่ง guard ด้วยสิทธิ์เดียวกัน คนที่เปิดไม่ได้ติ๊กไปก็เจอแค่หน้าเด้งกลับ
  const canOpenPr = hasPermission(session, MAINT_PERMS.poCreate);

  return (
    <AppScaffold
      title="สร้างใบแจ้งซ่อม"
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
          currentUserId={session.userId}
          canOpenPr={canOpenPr}
          defaultNoExpense={defaultNoExpense}
        />
      </Card>
    </AppScaffold>
  );
}
