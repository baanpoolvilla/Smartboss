"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { clearChatCache } from "@/modules/chat/lib/offline-cache";
import { LogOut, Loader2 } from "lucide-react";
import { cn } from "@smartboss/ui/cn";
import { Button } from "@smartboss/ui/components/button";
import { Modal } from "@/components/module/dialog";

export function LogoutButton({
  className,
  variant = "sidebar",
  confirm = false,
}: {
  className?: string;
  /** page = ปุ่มใหญ่สีแดงท้ายหน้าบัญชี (มือถือออกจากระบบได้ที่นี่ที่เดียว) */
  variant?: "sidebar" | "menu" | "page";
  /** true = ถามยืนยันก่อนออก (หน้าบัญชี) · ไม่ส่ง = ออกทันทีแบบเดิม */
  confirm?: boolean;
}) {
  const t = useTranslations("logout");
  const [loading, setLoading] = useState(false);
  const [asking, setAsking] = useState(false);

  async function onLogout() {
    setLoading(true);
    try {
      // แชทที่จำไว้ในเครื่อง — คนถัดไปที่ใช้เครื่องนี้ต้องไม่เห็น
      clearChatCache();
      // ใต้ /api/auth/refresh — ที่เดียวที่เบราว์เซอร์ส่ง cookie ของ refresh token มาให้เพิกถอนได้จริง
      await fetch("/api/auth/refresh/logout", { method: "POST" });
    } finally {
      // โหลดหน้าใหม่ทั้งหน้า ไม่ใช่ router.replace — หน้าที่มีตัวซิงก์เบื้องหลัง
      // (Kanban: TaskSync/realtime) ค้างสถานะฝั่ง client และ router cache ไว้
      // ทำให้ออกจากระบบแล้วยังเด้งกลับหน้าเดิม ล้างทุกอย่างด้วย hard navigation
      window.location.replace("/login");
    }
  }

  return (
    <>
    <button
      type="button"
      onClick={confirm ? () => setAsking(true) : onLogout}
      disabled={loading}
      className={cn(
        "flex items-center gap-2 text-sm transition-colors disabled:opacity-60",
        variant === "sidebar"
          ? "w-full rounded-(--radius) border border-(--line) px-3 py-2 text-(--ink) hover:bg-(--bg-soft)"
          : variant === "page"
            ? "min-h-12 w-full justify-center rounded-(--radius-lg) border border-(--danger)/40 bg-(--danger-bg) px-4 py-3 text-[15px] font-semibold text-(--danger) hover:brightness-95"
            : "w-full rounded-[calc(var(--radius)-4px)] px-3 py-2 text-(--danger) hover:bg-(--danger-bg)",
        className
      )}
    >
      {loading ? (
        <Loader2 className="h-4 w-4 animate-spin" />
      ) : (
        <LogOut className="h-4 w-4" />
      )}
      {t("signOut")}
    </button>
    {asking && (
      <Modal
        title={t("confirmTitle")}
        onClose={() => setAsking(false)}
        actions={
          <>
            <Button variant="outline" onClick={() => setAsking(false)} disabled={loading}>{t("cancel")}</Button>
            <Button variant="danger" onClick={onLogout} disabled={loading} className="gap-2">
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
              {t("signOut")}
            </Button>
          </>
        }
      >
        <p className="text-sm text-(--ink)">{t("question")}</p>
      </Modal>
    )}
    </>
  );
}
