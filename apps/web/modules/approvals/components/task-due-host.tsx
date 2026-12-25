"use client";

import { useEffect } from "react";

import { StoreHydrator } from "@/modules/report_task/components/shared/store-hydrator";
import { TaskSync } from "@/modules/report_task/components/shared/task-sync";
import { setSessionOwner } from "@/modules/report_task/lib/directory";
import { useEmployeeStore } from "@/modules/report_task/store/employee-store";
import { useIdentityStore } from "@/modules/report_task/store/identity-store";
import type { User } from "@/modules/report_task/types";

/**
 * คำขอเลื่อนกำหนดส่งของ "งาน" ตัดสินที่ store ฝั่งเบราว์เซอร์ทางเดียว (decideDueDateRequest — ตัวเดียวกับ
 * บอร์ดงานและการ์ดในแชท) หน้า /approvals จึงต้องเติมข้อมูล store แบบเดียวกับ ReportTaskScaffold
 * mount เฉพาะเมื่อมีคำขอแบบนี้ให้ตัดสิน
 */
export function TaskDueHost({ currentUser, draftScope, children }: { currentUser: User; draftScope: string; children: React.ReactNode }) {
  useEffect(() => {
    if (!useEmployeeStore.getState().employees.some((e) => e.id === currentUser.id)) {
      useEmployeeStore.setState((s) => ({ employees: [...s.employees, currentUser] }));
    }
    setSessionOwner(currentUser.isOwner ? currentUser.id : null);
    useIdentityStore.getState().setViewingAs(currentUser.id);
  }, [currentUser]);

  return (
    <>
      <StoreHydrator />
      <TaskSync draftScope={draftScope} />
      {children}
    </>
  );
}
