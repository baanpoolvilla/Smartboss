import { ProjectGroupView } from "@/modules/report_task/components/projects/project-group-view";
import { TaskDataGate } from "@/modules/report_task/components/shared/task-data-gate";
import { Skeleton } from "@/modules/report_task/components/ui/skeleton";

/** หน้าภาพรวมหัวข้อ — หัวข้อ › โปรเจกต์ › งาน (ผู้ใช้ 30/11/2569) */
export default async function ProjectGroupPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <TaskDataGate fallback={<Skeleton className="h-[560px] w-full rounded-xl" />}>
      <ProjectGroupView groupId={id} />
    </TaskDataGate>
  );
}
