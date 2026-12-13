"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@smartboss/ui/components/button";
import { setModuleSetupAction } from "../actions";

export function ModuleDoneButton({ code, done }: { code: string; done: boolean }) {
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button
        type="button"
        variant={done ? "outline" : "primary"}
        disabled={pending}
        data-testid="module-done"
        onClick={() =>
          start(async () => {
            await setModuleSetupAction(code, !done);
            toast.success(done ? "เปิดให้ตั้งค่าต่อแล้ว" : "บันทึกแล้ว — ติ๊กในรายการเริ่มต้นใช้งานให้แล้ว");
          })
        }
      >
        {done ? "ยังตั้งค่าไม่เสร็จ" : "ตั้งค่าส่วนนี้เสร็จแล้ว"}
      </Button>
      {done && <span className="text-sm text-emerald-700">ตั้งค่าส่วนนี้เสร็จแล้ว</span>}
    </div>
  );
}
