import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { hasPermission, requireOrg } from "@smartboss/auth";
import { prisma } from "@smartboss/database";
import { LauncherPage } from "@/components/shell/launcher-page";
import { ADMIN_PERMS } from "@/modules/admin/permissions";
import { ROLE_FIRST_DAY, guideRoleOf, type GuideRole } from "@/lib/onboarding/guides";
import { ceoTitle } from "@/lib/ceo-title";
import { TeachButton } from "@/components/tour/teach-button";

/**
 * วันแรกของคุณ (13/12/2569) — คู่มือสั้นตามบทบาท ทำตามทีละข้อ (คนรับคำเชิญมาที่หน้านี้ทันที)
 * คนจัดการบริษัทดูคู่มือของบทบาทอื่นได้ด้วย (ไว้สอนทีม)
 */
export const dynamic = "force-dynamic";

const LABEL = (boss: string): Record<GuideRole, string> => ({ boss, it: "IT / ผู้ดูแลระบบ", manager: "หัวหน้า", hr: "ฝ่ายบุคคล", staff: "พนักงาน" });

export default async function WelcomePage({ searchParams }: { searchParams: Promise<{ role?: string }> }) {
  const session = await requireOrg();
  const { role } = await searchParams;
  const mine = guideRoleOf(session.roles);
  const canBrowse = hasPermission(session, ADMIN_PERMS.orgManage);
  const show: GuideRole = canBrowse && role && role in ROLE_FIRST_DAY ? (role as GuideRole) : mine;
  const guide = ROLE_FIRST_DAY[show];
  const [org, me, boss] = await Promise.all([
    prisma.organization.findUnique({ where: { id: session.orgId }, select: { name: true } }),
    prisma.user.findFirst({ where: { orgId: session.orgId, id: session.userId }, select: { name: true } }),
    ceoTitle(session.orgId),
  ]);
  const labels = LABEL(boss);
  return (
    <LauncherPage title="วันแรกของคุณ" width="max-w-3xl">
      <div className="flex flex-col gap-4">
        <div className="rounded-(--radius-lg) border border-(--line) bg-(--bg) p-5">
          <p className="m-0 text-lg font-semibold text-(--ink)" data-testid="welcome-title">
            ยินดีต้อนรับ{me ? ` คุณ${me.name}` : ""} สู่ {org?.name ?? "SmartBoss"}
          </p>
          <p className="m-0 mt-1 text-sm text-(--ink-soft)">
            {guide.title} · {guide.intro}
          </p>
          <div className="mt-3">
            <TeachButton tour={`role:${show}`} label="พาฉันทำทีละข้อ" primary testid="welcome-teach-all" />
          </div>
        </div>
        {canBrowse && (
          <div className="flex flex-wrap gap-2" data-testid="welcome-role-tabs">
            {(Object.keys(ROLE_FIRST_DAY) as GuideRole[]).map((r) => (
              <Link
                key={r}
                href={`/welcome?role=${r}`}
                className={`rounded-full px-3 py-1.5 text-sm font-semibold ${r === show ? "bg-(--brand-navy) text-white" : "bg-(--bg-soft) text-(--ink)"}`}
              >
                {labels[r]}
              </Link>
            ))}
          </div>
        )}
        <ol className="m-0 flex list-none flex-col gap-2 p-0" data-testid="welcome-steps">
          {guide.steps.map((s, i) => (
            <li key={s.title} className="flex flex-wrap items-center gap-3 rounded-(--radius-lg) border border-(--line) bg-(--bg) p-4">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-(--bg-soft) text-sm font-bold text-(--ink)">{i + 1}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-(--ink)">{s.title}</span>
                <span className="block text-xs text-(--ink-soft)">{s.why}</span>
              </span>
              <span className="flex flex-wrap items-center gap-2">
                {s.points?.length ? <TeachButton tour={`role:${show}`} step={i + 1} testid="welcome-teach" /> : null}
                <Link href={s.href} className="inline-flex items-center gap-1 rounded-(--radius) px-2 py-1.5 text-sm font-semibold text-(--ink-soft) hover:bg-(--bg-soft)">
                  {s.action} <ChevronRight className="h-4 w-4" />
                </Link>
              </span>
            </li>
          ))}
        </ol>
        <Link href="/" className="self-start text-sm text-(--ink-soft) underline">
          ไปหน้าแรก
        </Link>
      </div>
    </LauncherPage>
  );
}
