import { requireOrg } from "@smartboss/auth";

import { AppScaffold } from "@/components/module/app-scaffold";
import { Lock } from "lucide-react";

export const dynamic = "force-dynamic";

/** หน้าที่พนักงานทั่วไป (ไม่ใช่ผู้ดูแลบริษัท) เห็นเมื่อบริษัทหมดช่วงทดลอง/หมดอายุ — จ่ายเงินได้เฉพาะผู้ดูแล */
export default async function ExpiredPage() {
  await requireOrg();
  return (
    <AppScaffold title="ค่าบริการ" hideDefaultActions width="max-w-xl">
      <div className="mx-auto mt-6 flex max-w-md flex-col items-center gap-4 rounded-(--radius-lg) border border-(--line) bg-(--bg) p-8 text-center shadow-(--shadow-card)">
        <span className="grid h-14 w-14 place-items-center rounded-full bg-(--bg-soft) text-(--ink-soft)">
          <Lock className="h-6 w-6" aria-hidden />
        </span>
        <h1 className="text-lg font-bold text-(--ink)">บริษัทของคุณหมดช่วงทดลองใช้ฟรีแล้ว</h1>
        <p className="text-sm text-(--ink-soft)">ข้อมูลทั้งหมดยังอยู่ครบ กรุณาติดต่อผู้ดูแลบริษัทของคุณให้ชำระค่าบริการ แล้วจะกลับมาใช้งานได้ทันที</p>
      </div>
    </AppScaffold>
  );
}
