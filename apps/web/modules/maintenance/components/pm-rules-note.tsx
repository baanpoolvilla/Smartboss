"use client";

import { useState } from "react";
import { ChevronRight, Info } from "lucide-react";
import { ROUND_REMIND_DAYS } from "@/modules/maintenance/lib/pm-rounds";
import { Button } from "@smartboss/ui/components/button";
import { Modal } from "./dialog";

import { useCeoTitle } from "@/lib/ceo-title-client";
import { useTranslations } from "next-intl";
/**
 * บอกกติกา PM ให้คนใช้งานรู้ตรงหน้าจอ (ผู้ใช้ 4/11/2569 "อยากให้มีบอกให้ชัดเจน")
 * ตัวเลขมาจากการตั้งค่าจริงของบริษัท เปลี่ยนคะแนนแล้วข้อความเปลี่ยนตาม
 *
 * เหลือแถวเดียว กดแล้วเปิดเป็นหน้าต่าง (ผู้ใช้ 5/11/2569 "มันรกไป ... แสดงเป็น pop up") —
 * คนที่รู้แล้วไม่ต้องเห็นทุกครั้ง คนที่ไม่เข้าใจกดอ่านได้
 */
export function PmRulesNote({ points, leadDays, className = "" }: { points: number; leadDays: number; className?: string }) {
  const tx = useTranslations("maint");
  const ceo = useCeoTitle();
  const [open, setOpen] = useState(false);
  const before = ROUND_REMIND_DAYS.filter((d) => d > 0 && d < leadDays).join(", ");
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        data-testid="pm-rules"
        className={`inline-flex max-w-full items-center gap-1.5 rounded-full border border-[#BFDBFE] bg-[#EFF6FF] px-3 py-1.5 text-left text-xs font-medium text-[#1E40AF] hover:bg-[#DBEAFE] ${className}`}
      >
        <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span className="truncate">{tx.raw("k132")}{Math.abs(points)}{tx.raw("k133")}</span>
        <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      </button>
      {open && (
        <Modal
          title={tx.raw("k134")}
          onClose={() => setOpen(false)}
          actions={
            <Button type="button" size="sm" variant="outline" onClick={() => setOpen(false)} data-testid="pm-rules-close">{tx.raw("k135")}</Button>
          }
        >
          <div data-testid="pm-rules-body" className="text-sm text-(--ink)">
            <ul className="list-disc space-y-1.5 pl-5">
              <li>{tx.raw("k136")}{leadDays}{tx.raw("k137")}{before}{tx.raw("k138")}</li>
              <li>{tx.raw("k139")}</li>
              <li>{tx("k140", { p0: String(Math.abs(points)) })}</li>
              <li>{tx.raw("k141")}</li>
              <li>{tx.raw("k142")}</li>
              <li>{tx.raw("k143")}</li>
              <li>{tx.raw("k144")}</li>
              <li>{tx.raw("k145")}{ceo}{tx.raw("k146")}{ceo}</li>
              <li>{tx.raw("k147")}</li>
              <li>{tx.raw("k148")}</li>
            </ul>
          </div>
        </Modal>
      )}
    </>
  );
}
