"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import Link from "next/link";
import { Plus } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/modules/report_task/components/ui/dialog";
import { useTranslations } from "next-intl";

/** ปิดหน้าต่างสร้างใบงาน — null = ฟอร์มอยู่บนหน้าเต็ม (/work-orders/new) */
const CloseContext = createContext<(() => void) | null>(null);

/**
 * ปุ่ม "สร้างใบงาน" บนบอร์ด — เด้งหน้าต่างทันทีแบบปุ่มสร้างงาน (ผู้ใช้ 15/12/2569)
 * ปิดได้ทาง ✕ / ยกเลิก / ปุ่มย้อนกลับ เท่านั้น: ตัวเลือกบ้าน/ผู้รับผิดชอบเป็นหน้าต่างซ้อนอีกชั้น
 * กดในนั้น (หรือกด Esc) ต้องไม่ทำให้หน้าต่างนี้ปิดแล้วข้อความที่พิมพ์หายหมด
 */
export function WoCreateDialog({ label, title, children }: { label: string; title?: string; children: React.ReactNode }) {
  const tx = useTranslations("maint");
  const [open, setOpen] = useState(false);
  return (
    <>
      {/* หน้าตาเดียวกับ Fab (components/module/app-scaffold.tsx) แต่เป็นปุ่ม ไม่พาไปหน้าอื่น */}
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="fixed bottom-[84px] right-4 z-40 inline-flex h-14 items-center justify-center gap-2 rounded-2xl px-5 text-[15px] font-medium text-white shadow-[0_4px_14px_rgba(13,148,136,0.4)] transition-transform hover:brightness-105 active:scale-95 lg:bottom-6 lg:right-6"
        style={{ backgroundColor: "var(--app-accent, var(--brand-navy-fill, var(--brand-navy)))" }}
      >
        <Plus className="h-5 w-5" />
        {label}
      </button>
      <Dialog
        open={open}
        modal={false}
        disablePointerDismissal
        onOpenChange={(next, details) => {
          if (next || !details || details.reason === "close-press") setOpen(next);
        }}
      >
        <DialogContent className="sm:max-w-lg md:max-w-2xl max-h-[92dvh] gap-0 p-0">
          <DialogHeader className="px-5 pt-5 pb-1">
            <DialogTitle>{title ?? tx.raw("k19")}</DialogTitle>
          </DialogHeader>
          <div className="p-5">
            <CloseContext.Provider value={() => setOpen(false)}>{children}</CloseContext.Provider>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function WoCancel({ inDialog, label }: { inDialog: boolean; label?: string }) {
  const tx = useTranslations("maint");
  const close = useContext(CloseContext);
  const className =
    "inline-flex h-10 items-center rounded-(--radius) border border-(--line) px-4 text-sm font-medium text-(--ink) hover:bg-(--bg-soft)";
  return inDialog && close ? (
    <button type="button" onClick={close} className={className}>{label ?? tx.raw("k20")}</button>
  ) : (
    <Link href="/maintenance/work-orders" className={className}>{tx.raw("k21")}</Link>
  );
}

/** ส่งฟอร์มเสร็จ (เซิร์ฟเวอร์ตอบแล้ว) → ปิดหน้าต่าง · ต้องอยู่ใน <form> */
export function WoCloseOnSaved() {
  const close = useContext(CloseContext);
  const { pending } = useFormStatus();
  const sent = useRef(false);
  useEffect(() => {
    if (pending) sent.current = true;
    else if (sent.current) {
      sent.current = false;
      close?.();
    }
  }, [pending, close]);
  return null;
}
