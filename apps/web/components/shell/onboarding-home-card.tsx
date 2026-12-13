import Link from "next/link";
import { ChevronRight, Gift, Rocket } from "lucide-react";
import { hasPermission, type OrgSession } from "@smartboss/auth";
import { prisma } from "@smartboss/database";
import { ADMIN_PERMS } from "@/modules/admin/permissions";
import { loadOnboarding } from "@/lib/onboarding/progress";

/**
 * การ์ดบนหน้าแรก (13/12/2569)
 *  - คนจัดการบริษัท: "เริ่มต้นใช้งาน ทำแล้ว x จาก y" + ทดลองใช้เหลือกี่วัน — หายเมื่อทำครบ หรือกดซ่อน
 *  - คนอื่นที่เพิ่งเข้ามา (ไม่เกิน 7 วัน): "วันแรกของคุณ" พาไปคู่มือตามบทบาท
 */
export async function OnboardingHomeCard({ session }: { session: OrgSession }) {
  if (hasPermission(session, ADMIN_PERMS.orgManage)) {
    const p = await loadOnboarding(session.orgId);
    if (p.dismissed || p.done >= p.total) {
      if (p.trialDaysLeft === null) return null;
      return (
        <p className="mx-auto mb-6 flex w-fit items-center gap-2 rounded-full bg-(--bg-soft) px-4 py-1.5 text-sm text-(--ink)" data-testid="home-trial">
          <Gift className="h-4 w-4 text-(--brand-navy)" /> ทดลองใช้ฟรี เหลืออีก {p.trialDaysLeft} วัน
        </p>
      );
    }
    return (
      <Link href="/start" data-testid="home-onboarding" className="mb-8 flex items-center gap-4 rounded-(--radius-lg) border border-(--line) bg-(--bg) p-4 shadow-(--shadow-card) hover:bg-(--bg-soft)">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-(--brand-navy) text-white">
          <Rocket className="h-5 w-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold text-(--ink)">
            เริ่มต้นใช้งาน — ทำแล้ว {p.done} จาก {p.total} ข้อ
          </span>
          <span className="block text-sm text-(--ink-soft)">
            ตั้งค่าบริษัทให้พร้อมใช้ทีละขั้น{p.trialDaysLeft !== null ? ` · ทดลองใช้ฟรีเหลือ ${p.trialDaysLeft} วัน` : ""}
          </span>
        </span>
        <ChevronRight className="h-5 w-5 shrink-0 text-(--ink-soft)" />
      </Link>
    );
  }
  const me = await prisma.user.findFirst({ where: { orgId: session.orgId, id: session.userId }, select: { createdAt: true } });
  if (!me || Date.now() - me.createdAt.getTime() > 7 * 86_400_000) return null;
  return (
    <Link href="/welcome" data-testid="home-welcome" className="mb-8 flex items-center gap-4 rounded-(--radius-lg) border border-(--line) bg-(--bg) p-4 shadow-(--shadow-card) hover:bg-(--bg-soft)">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-(--brand-navy) text-white">
        <Rocket className="h-5 w-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold text-(--ink)">วันแรกของคุณ — เริ่มใช้งานใน 5 ขั้น</span>
        <span className="block text-sm text-(--ink-soft)">ลงเวลา ดูงาน ส่งรายงาน ขอลา ทำตามทีละข้อ</span>
      </span>
      <ChevronRight className="h-5 w-5 shrink-0 text-(--ink-soft)" />
    </Link>
  );
}
