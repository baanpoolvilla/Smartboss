import { readData } from "@/lib/data-api/read";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { hasPermission, requireOrg } from "@smartboss/auth";
import { LauncherPage } from "@/components/shell/launcher-page";
import { ADMIN_PERMS } from "@/modules/admin/permissions";
import { ROLE_FIRST_DAY, guideRoleOf, type GuideRole } from "@/lib/onboarding/guides";
import { RightsList } from "@/components/shell/rights-list";
import { TeachButton } from "@/components/tour/teach-button";
import { getAreaTx } from "@/lib/area-tx/server";
import { loadTranslator, onboardingText } from "@/lib/onboarding/translate";

/**
 * วันแรกของคุณ (13/12/2569) — คู่มือสั้นตามบทบาท ทำตามทีละข้อ (คนรับคำเชิญมาที่หน้านี้ทันที)
 * คนจัดการบริษัทดูคู่มือของบทบาทอื่นได้ด้วย (ไว้สอนทีม)
 */
export const dynamic = "force-dynamic";

const LABEL = (boss: string): Record<GuideRole, string> => ({ boss, it: "IT / ผู้ดูแลระบบ", manager: "หัวหน้า", hr: "ฝ่ายบุคคล", staff: "พนักงาน" });

const ROLE_CODE: Record<GuideRole, string> = { boss: "CEO", it: "ADMIN", manager: "MANAGER", hr: "HR_OFFICER", staff: "STAFF" };

export default async function WelcomePage({ searchParams }: { searchParams: Promise<{ role?: string }> }) {
  const tx = await getAreaTx("office-ui");
  const session = await requireOrg();

  const { role } = await searchParams;  const _data = await readData("account.welcome", {  });
  const { org, me, boss, clock, self, rights } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;

  const mine = guideRoleOf(session.roles);
  const canBrowse = hasPermission(session, ADMIN_PERMS.orgManage);
  const show: GuideRole = canBrowse && role && role in ROLE_FIRST_DAY ? (role as GuideRole) : mine;
  const guide = await onboardingText(ROLE_FIRST_DAY[show], tx.en);
  // ชื่อเรียก CEO เป็นคำที่บริษัทตั้งเอง ไม่แปล
  const labels = LABEL(boss);
  if (tx.en) {
    const tr = await loadTranslator();
    for (const r of ["it", "manager", "hr", "staff"] as const) labels[r] = tr(labels[r]);
  }
  const picked = !rights ? null : show === mine && !role ? rights.mine : (rights.byRole[ROLE_CODE[show]] ?? null);
  const yours = !!rights && picked === rights.mine;
  const shown = picked && (await onboardingText(picked, tx.en));
  return (
    <LauncherPage title={tx.raw("k355")} width="max-w-3xl">
      <div className="flex flex-col gap-4" data-tour-hold={self ? "" : undefined}>
        <div className="rounded-(--radius-lg) border border-(--line) bg-(--bg) p-5">
          <p className="m-0 text-lg font-semibold text-(--ink)" data-testid="welcome-title">{tx.raw("k356")}{me ? tx("k357", { p0: String(me.name) }) : ""}{tx.raw("k358")}{org?.name ?? "SmartBoss"}
          </p>
          <p className="m-0 mt-1 text-sm text-(--ink-soft)">
            {guide.title} · {guide.intro}
          </p>
          {clock === "waiting" && show === mine && (
            <p className="m-0 mt-2 text-sm text-(--tone-warn)" data-testid="welcome-clock-waiting">{tx.raw("k359")}</p>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {clock === "ready" && show === mine && (
              <Link href="/hr/clock" data-testid="welcome-clock" className="inline-flex min-h-11 items-center justify-center rounded-(--radius) bg-(--brand-navy) px-5 text-sm font-semibold text-white hover:brightness-110">{tx.raw("k360")}</Link>
            )}
            <TeachButton tour={`role:${show}`} label={tx.raw("k361")} primary={!(clock === "ready" && show === mine)} testid="welcome-teach-all" />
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
              <span className="min-w-0 flex-1 basis-[60%]">
                <span className="block text-sm font-semibold text-(--ink)">{s.title}</span>
                <span className="block text-xs text-(--ink-soft)">{s.why}</span>
              </span>
              <span className="flex flex-wrap items-center gap-2 max-sm:w-full max-sm:pl-11">
                {s.points?.length ? <TeachButton tour={`role:${show}`} step={i + 1} testid="welcome-teach" /> : null}
                <Link href={s.href} className="inline-flex items-center gap-1 rounded-(--radius) px-2 py-1.5 text-sm font-semibold text-(--ink-soft) hover:bg-(--bg-soft)">
                  {s.action} <ChevronRight className="h-4 w-4" />
                </Link>
              </span>
            </li>
          ))}
        </ol>
        {shown && (
          <section className="rounded-(--radius-lg) border border-(--line) bg-(--bg) p-4 sm:p-5" data-testid="welcome-rights">
            <h2 className="m-0 mb-3 text-base font-semibold text-(--ink)">{yours ? tx.raw("k362") : tx("k363", { p0: String(labels[show]) })}</h2>
            <RightsList rights={shown} you={yours} />
            {canBrowse && (
              <Link href="/admin/roles" className="mt-3 inline-flex min-h-11 items-center text-sm font-medium text-(--brand-navy) underline">{tx.raw("k364")}</Link>
            )}
          </section>
        )}
        <Link href="/" className="self-start text-sm text-(--ink-soft) underline">{tx.raw("k365")}</Link>
      </div>
    </LauncherPage>
  );
}
