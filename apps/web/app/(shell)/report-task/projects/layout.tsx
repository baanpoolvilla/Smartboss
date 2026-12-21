import { redirect } from "next/navigation";
import { requireOrg } from "@smartboss/auth";
import { callData } from "@/lib/data-api/call";
import { PROJECTS_CODE } from "@/modules/report_task/constants";

/** บริษัทที่ไม่ได้เปิดโมดูลโปรเจกต์ (/admin/modules) เข้าหน้านี้ตรง ๆ ไม่ได้ */
export default async function ProjectsLayout({ children }: { children: React.ReactNode }) {
  const session = await requireOrg();
  const on = await callData("moduleEnabled", PROJECTS_CODE);
  if (!on) redirect("/");
  return children;
}
