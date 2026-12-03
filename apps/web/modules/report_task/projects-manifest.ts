import { createElement } from "react";
import type { ModuleManifest } from "@/module-registry";
import { WORKER_ROLE_CODE } from "@/modules/daily_worker/permissions";

import { PROJECTS_BASE, PROJECTS_CODE } from "./constants";
import { REPORT_TASK_PERMS } from "./permissions";
import { ProjectNavBadge } from "./components/shared/project-nav-badge";

/**
 * "โปรเจกต์" — แยกจาก Project Management มาเป็นไอคอนของตัวเองฝั่งขวา (ผู้ใช้ 3/12/2569 "ไว้ใช้ภายในก่อน")
 * มีแถว Module ของตัวเอง ปิดเป็นค่าเริ่มต้น เปิดทีละบริษัทที่ /admin/modules
 * หน้า ข้อมูล และสิทธิ์ยังเป็นของ report_task ชุดเดิม
 */
export const projectsManifest: ModuleManifest = {
  id: PROJECTS_CODE,
  name: "โปรเจกต์",
  hideForRoles: [WORKER_ROLE_CODE],
  color: "#4F46E5",
  colorBg: "#EEF2FF",
  basePath: PROJECTS_BASE,
  icon: "GanttChart",
  menus: [
    {
      label: "โปรเจกต์",
      path: PROJECTS_BASE,
      permission: REPORT_TASK_PERMS.taskView,
      icon: "GanttChart",
      badge: createElement(ProjectNavBadge),
      // เมนูเดียวครอบทุกหน้าย่อย (โปรเจกต์ / หัวข้อ / แม่แบบ)
      activeFor: [PROJECTS_BASE],
    },
  ],
  permissions: [REPORT_TASK_PERMS.taskView],
};
