import Link from "next/link";
import { redirect } from "next/navigation";
import { CheckCircle2, ChevronRight, Circle, Gift, QrCode, Mail, Link2, Users } from "lucide-react";
import { hasPermission, requireOrg } from "@smartboss/auth";
import { prisma } from "@smartboss/database";
import { LauncherPage } from "@/components/shell/launcher-page";
import { ADMIN_PERMS } from "@/modules/admin/permissions";
import { loadOnboarding } from "@/lib/onboarding/progress";
import { ROLE_FIRST_DAY, guideRoleOf, type GuideRole } from "@/lib/onboarding/guides";
import { roleGuide } from "@/lib/onboarding/roles";
import { listOpenInvites } from "@/modules/admin/data/invites";
import { ceoTitle } from "@/lib/ceo-title";

/**
 * ต้นแบบหน้า "เริ่มต้นใช้งาน" แบบใหม่ (15/12/2569) — ใช้ข้อมูลและส่วนประกอบจริงของระบบ
 * ไม่ลิงก์จากเมนูใด ๆ · ดูอย่างเดียวก่อน ยังไม่แทนหน้า /start เดิม
 */
export const dynamic = "force-dynamic";

type Row = { key: string; title: string; why: string; href: string; done: boolean; action: string };

export default async function StartLab({ searchParams }: { searchParams: Promise<{ role?: string }> }) {
  const session = await requireOrg();
  const { role } = await searchParams;
  const mine = guideRoleOf(session.roles);
  const canManage = hasPermission(session, ADMIN_PERMS.orgManage);
  const view: GuideRole = canManage && role && role in ROLE_FIRST_DAY ? (role as GuideRole) : mine;
  const boss = await ceoTitle(session.orgId);
  const [org, me, onboarding, invites, byRole] = await Promise.all([
    prisma.organization.findUnique({ where: { id: session.orgId }, select: { name: true } }),
    prisma.user.findFirst({ where: { orgId: session.orgId, id: session.userId }, select: { name: true } }),
    loadOnboarding(session.orgId),
    listOpenInvites(session.orgId),
    prisma.userRole.findMany({ where: { user: { orgId: session.orgId, isActive: true } }, select: { role: { select: { code: true } } } }),
  ]);
  const members = byRole.length;

  const isCompanyView = view === "boss" || view === "it";
  const rows: Row[] = isCompanyView
    ? onboarding.items.map((i) => ({ ...i, action: i.done ? "ดู" : "ทำเลย" }))
    : ROLE_FIRST_DAY[view].steps.map((s) => ({ key: s.title, title: s.title, why: s.why, href: s.href, done: false, action: s.action }));
  const done = rows.filter((r) => r.done).length;
  const pct = Math.round((done / Math.max(1, rows.length)) * 100);
  const next = rows.find((r) => !r.done);
  const LABEL: Record<GuideRole, string> = { boss, it: "IT / ผู้ดูแลระบบ", manager: "หัวหน้า", hr: "ฝ่ายบุคคล", staff: "พนักงาน" };
  if (!canManage && role) redirect("/start-lab");

  return (
    <LauncherPage title="เริ่มต้นใช้งาน" width="max-w-4xl">
      <div className="flex flex-col gap-4">
        {canManage && (
          <div className="flex flex-wrap items-center gap-2" data-testid="lab-tabs">
            <span className="text-xs text-(--ink-soft)">ดูในมุมของ</span>
            {(Object.keys(ROLE_FIRST_DAY) as GuideRole[]).map((r) => (
              <Link key={r} href={`/start-lab?role=${r}`} className={`rounded-full px-3 py-1.5 text-sm font-semibold ${r === view ? "bg-(--brand-navy) text-white" : "bg-(--bg-soft) text-(--ink)"}`}>
                {LABEL[r]}
              </Link>
            ))}
          </div>
        )}

        <div className="rounded-(--radius-lg) bg-(--brand-navy) p-5 text-white">
          <p className="m-0 text-xl font-semibold">
            ยินดีต้อนรับ{me ? ` คุณ${me.name}` : ""} สู่ {org?.name ?? "SmartBoss"}
          </p>
          <p className="m-0 mt-1 text-sm text-white/80">
            {isCompanyView ? "ตั้งบริษัทให้พร้อม แล้วทีมของคุณก็เริ่มใช้งานได้" : ROLE_FIRST_DAY[view].intro}
          </p>
          <div className="mt-4 h-2.5 overflow-hidden rounded-full bg-white/25">
            <div className="h-full rounded-full bg-emerald-400" style={{ width: `${pct}%` }} />
          </div>
          <p className="m-0 mt-2 flex flex-wrap items-center gap-x-4 text-sm">
            <span>ทำแล้ว {done} จาก {rows.length} ข้อ ({pct}%)</span>
            {isCompanyView && onboarding.trialDaysLeft !== null && (
              <span className="inline-flex items-center gap-1 text-white/80"><Gift className="h-4 w-4" /> ทดลองใช้เหลือ {onboarding.trialDaysLeft} วัน</span>
            )}
          </p>
        </div>

        {next && (
          <div className="rounded-(--radius-lg) border-2 border-(--brand-navy) bg-(--bg) p-5" data-testid="lab-next">
            <p className="m-0 text-xs font-bold text-(--brand-navy)">ขั้นต่อไป · ข้อที่ {rows.indexOf(next) + 1} จาก {rows.length}</p>
            <p className="m-0 mt-1 text-lg font-semibold text-(--ink)">{next.title}</p>
            <p className="m-0 mt-1 text-sm text-(--ink-soft)">{next.why}</p>
            <Link href={next.href} className="mt-4 inline-flex items-center gap-1 rounded-full bg-(--brand-navy) px-5 py-2.5 text-sm font-semibold text-white">
              {next.action} <ChevronRight className="h-4 w-4" />
            </Link>
          </div>
        )}

        <ol className="m-0 flex list-none flex-col gap-2 p-0" data-testid="lab-list">
          {rows.map((r, i) => {
            const cur = r === next;
            return (
              <li key={r.key}>
                <Link href={r.href} className={`flex items-center gap-3 rounded-(--radius-lg) border p-4 hover:bg-(--bg-soft) ${cur ? "border-(--brand-navy) bg-(--bg-soft)" : "border-(--line) bg-(--bg)"}`}>
                  {r.done ? <CheckCircle2 className="h-6 w-6 shrink-0 text-emerald-600" /> : <Circle className={`h-6 w-6 shrink-0 ${cur ? "text-(--brand-navy)" : "text-(--line)"}`} />}
                  <span className="min-w-0 flex-1">
                    <span className={`block text-sm font-semibold ${r.done ? "text-(--ink-soft) line-through" : "text-(--ink)"}`}>{i + 1}. {r.title}</span>
                    <span className="block text-xs text-(--ink-soft)">{r.why}</span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-(--ink-soft)" />
                </Link>
              </li>
            );
          })}
        </ol>

        {isCompanyView && (
          <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded-(--radius-lg) border border-(--line) bg-(--bg) p-5" data-testid="lab-invite">
              <p className="m-0 flex items-center gap-2 text-base font-semibold text-(--ink)"><Users className="h-5 w-5" /> เชิญทีม</p>
              <p className="m-0 mt-1 text-sm text-(--ink-soft)">คนที่ได้รับเชิญกรอกชื่อและตั้งรหัสผ่านเอง ผู้เชิญเลือกแค่บทบาทกับแผนก</p>
              <div className="mt-3 grid grid-cols-3 gap-2 text-center text-sm">
                {[[Mail, "อีเมล"], [Link2, "ลิงก์"], [QrCode, "QR code"]].map(([Ic, t]) => {
                  const I = Ic as typeof Mail;
                  return (
                    <Link key={String(t)} href="/admin/users/invite" className="flex flex-col items-center gap-1 rounded-(--radius) border border-(--line) p-3 hover:bg-(--bg-soft)">
                      <I className="h-6 w-6 text-(--brand-navy)" />
                      {String(t)}
                    </Link>
                  );
                })}
              </div>
              <p className="m-0 mt-3 text-xs text-(--ink-soft)">ตอนนี้: คนในบริษัท {members} บทบาท · คำเชิญที่ยังรอ {invites.length} ใบ</p>
            </div>
            <div className="rounded-(--radius-lg) border border-(--line) bg-(--bg) p-5" data-testid="lab-roles">
              <p className="m-0 text-base font-semibold text-(--ink)">แต่ละบทบาททำอะไรได้</p>
              <ul className="m-0 mt-2 flex list-none flex-col gap-2 p-0 text-sm">
                {(["CEO", "ADMIN", "MANAGER", "STAFF"] as const).map((c) => {
                  const g = roleGuide(c, boss);
                  return (
                    <li key={c}>
                      <b className="text-(--ink)">{g.label}</b>
                      <span className="block text-xs text-(--ink-soft)">{g.desc}</span>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        )}
      </div>
    </LauncherPage>
  );
}
