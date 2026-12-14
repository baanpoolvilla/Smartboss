import Link from "next/link";
import { Gift, Rocket } from "lucide-react";
import { hasPermission, type OrgSession } from "@smartboss/auth";
import { prisma } from "@smartboss/database";
import { ADMIN_PERMS } from "@/modules/admin/permissions";
import { loadOnboarding } from "@/lib/onboarding/progress";
import { setOnboardingDismissedAction } from "@/app/(shell)/start/actions";

async function hideOnboarding() {
  "use server";
  await setOnboardingDismissedAction(true);
}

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
    // แถบเล็กใต้วันที่ (ผู้ใช้ 14/12/2569 "อันใหญ่มากมันดันลงมา") — กด "ซ่อน" ได้
    return (
      <div className="mx-auto -mt-4 mb-6 flex w-fit max-w-full flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-full border border-(--line) bg-(--bg) px-4 py-1.5 text-sm text-(--ink)">
        <Rocket className="h-4 w-4 text-(--brand-navy)" />
        <span>
          ตั้งค่าบริษัท {p.done} จาก {p.total} ข้อ{p.trialDaysLeft !== null ? ` · ทดลองใช้เหลือ ${p.trialDaysLeft} วัน` : ""}
        </span>
        <Link href="/start" data-testid="home-onboarding" className="inline-flex min-h-8 items-center font-semibold text-(--brand-navy) hover:underline">
          ทำต่อ
        </Link>
        <form action={hideOnboarding}>
          <button type="submit" data-testid="home-onboarding-hide" className="min-h-8 text-(--ink-soft) hover:underline">
            ซ่อน
          </button>
        </form>
      </div>
    );
  }
  const me = await prisma.user.findFirst({ where: { orgId: session.orgId, id: session.userId }, select: { createdAt: true } });
  if (!me || Date.now() - me.createdAt.getTime() > 7 * 86_400_000) return null;
  return (
    <Link href="/welcome" data-testid="home-welcome" className="mx-auto -mt-4 mb-6 flex min-h-9 w-fit max-w-full items-center gap-2 rounded-full border border-(--line) bg-(--bg) px-4 py-1.5 text-sm text-(--ink) hover:bg-(--bg-soft)">
      <Rocket className="h-4 w-4 text-(--brand-navy)" />
      <span>วันแรกของคุณ</span>
      <span className="font-semibold text-(--brand-navy)">ดูรายการ</span>
    </Link>
  );
}
