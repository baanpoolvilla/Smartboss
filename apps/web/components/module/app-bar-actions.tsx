"use client";

import { useState } from "react";
import { clearChatCache } from "@/modules/chat/lib/offline-cache";
import { Loader2, LogOut } from "lucide-react";
import { Button } from "@smartboss/ui/components/button";
import { Modal } from "./dialog";
import { InstallAppButton } from "@/components/shell/app-install";
import { IssueReportBarButton } from "@/modules/report_task/components/issue-report/issue-report-bar-button";
import { TourButton } from "@/components/tour/tour-button";
import { ReportNotificationSync } from "@/modules/report_task/components/shared/report-notification-sync";
import { NotificationBellPopover } from "@/modules/report_task/components/shared/notification-bell-popover";
import { useShell } from "@/components/shell/shell-context";
import { WorkerLangToggle } from "@/modules/daily_worker/components/lang-toggle";
import { ThemeToggleButton } from "@/components/shell/theme-picker";
import Link from "next/link";
import { Avatar } from "@smartboss/ui/components/avatar";
import { useShellTx } from "@/lib/area-tx/shell";

/**
 * ปุ่มขวาสุดของ AppBar — NotificationBell + ปุ่มออกจากระบบ (พร้อมกล่องยืนยัน)
 * จำนวนแจ้งเตือนบนกระดิ่งตอนนี้คำนวณเองจาก useUnifiedNotifications (รวม
 * report_task + maintenance จริง ไม่ใช่แค่ maintenance เหมือนก่อนหน้านี้)
 * เลยไม่ต้องรับเลข unread จาก ShellProvider มาบวกเพิ่มอีกที
 */
export function AppBarActions() {
  const tx = useShellTx();
  const [confirming, setConfirming] = useState(false);
  const { user } = useShell();
  const workerLang = user.workerLang ?? null;
  const [loading, setLoading] = useState(false);

  async function onLogout() {
    setLoading(true);
    try {
      // แชทที่จำไว้ในเครื่อง — คนถัดไปที่ใช้เครื่องนี้ต้องไม่เห็น
      clearChatCache();
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      // โหลดหน้าใหม่ทั้งหน้า ไม่ใช่ router.replace — หน้าที่มีตัวซิงก์เบื้องหลัง
      // (Kanban: TaskSync/realtime) ค้างสถานะฝั่ง client และ router cache ไว้
      // ทำให้ออกจากระบบแล้วยังเด้งกลับหน้าเดิม ล้างทุกอย่างด้วย hard navigation
      window.location.replace("/login");
    }
  }

  return (
    <>
      {/* มือถือในเบราว์เซอร์มีหน้าจอติดตั้งเต็มจออยู่แล้ว (InstallGate) — แถบบนของโมดูล
          บนจอแคบมีไอคอนแน่นอยู่แล้ว ใส่เพิ่มจะเบียดชื่อหน้า จึงโชว์ตั้งแต่จอกลางขึ้นไป */}
      {/* คนงาน: เลือกภาษา (พม่า/ไทย/อังกฤษ) มุมขวาบน */}
      {workerLang && <WorkerLangToggle lang={workerLang} />}
      {/* มือถือ: ติดตั้งแอป/ธีม/ออกจากระบบ อยู่ในหน้าบัญชี (กดรูปโปรไฟล์ขวาสุด) — แถบบนเหลือแจ้งบัค กระดิ่ง รูป
          ("ตรงที่วงมันดูรกไป" 13/12/2569) · ครอบด้วย span แทน className="hidden sm:inline-flex" เพราะปุ่มมี
          inline-flex ของตัวเองซึ่งชนะ hidden ปุ่มเลยยังโผล่บนมือถือ */}
      <span className="hidden sm:contents">
        <InstallAppButton />
        <ThemeToggleButton />
      </span>
      <TourButton />
      <IssueReportBarButton />
      <ReportNotificationSync />

      <NotificationBellPopover />

      <button
        type="button"
        onClick={() => setConfirming(true)}
        title={tx.raw("k8")}
        aria-label={tx.raw("k8")}
        className="hidden rounded-full p-2 text-(--app-strong) transition-colors hover:bg-(--bg-soft) sm:block"
      >
        <LogOut className="h-5 w-5" />
      </button>
      <Link prefetch={false} href="/account" aria-label={tx.raw("k9")} title={tx.raw("k9")} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full sm:hidden">
        <Avatar name={user.name} src={user.avatarUrl} className="h-8 w-8" />
      </Link>

      {confirming && (
        <Modal
          title={tx.raw("k10")}
          onClose={() => setConfirming(false)}
          actions={
            <>
              <Button
                variant="outline"
                onClick={() => setConfirming(false)}
                disabled={loading}
              >{tx.raw("k11")}</Button>
              <Button onClick={onLogout} disabled={loading} className="gap-2">
                {loading && <Loader2 className="h-4 w-4 animate-spin" />}{tx.raw("k8")}</Button>
            </>
          }
        >
          <p className="text-sm text-(--ink)">{tx.raw("k12")}</p>
        </Modal>
      )}
    </>
  );
}
