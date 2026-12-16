import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { hasPermission, requireOrg } from "@smartboss/auth";
import { LauncherPage } from "@/components/shell/launcher-page";
import { ADMIN_PERMS } from "@/modules/admin/permissions";
import { MODULE_GUIDES } from "@/lib/onboarding/guides";
import { loadOnboarding } from "@/lib/onboarding/progress";
import { ModuleDoneButton } from "./module-done-button";
import { TeachButton } from "@/components/tour/teach-button";

/** ตัวช่วยตั้งค่าโมดูลทีละขั้น (13/12/2569) — แต่ละขั้นบอกว่าทำไปเพื่ออะไร และพาไปหน้าตั้งค่าจริง */
export const dynamic = "force-dynamic";

export default async function ModuleSetupPage({ params }: { params: Promise<{ module: string }> }) {
  const { module } = await params;
  const guide = MODULE_GUIDES.find((g) => g.code === module);
  if (!guide) notFound();
  const session = await requireOrg();
  if (!hasPermission(session, ADMIN_PERMS.orgManage)) redirect("/welcome");
  const p = await loadOnboarding(session.orgId);
  const done = !!p.state.modules?.[guide.code];
  return (
    <LauncherPage title={`ตั้งค่า${guide.name}`} width="max-w-3xl" backHref="/start" backLabel="เริ่มต้นใช้งาน">
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-3 rounded-(--radius-lg) border border-(--line) bg-(--bg) p-4 sm:flex-row sm:items-center">
          <p className="m-0 flex-1 text-sm text-(--ink-soft)">
            {guide.summary} — กด &quot;ดูวิธีทำทีละขั้น&quot; ระบบจะพาไปหน้าตั้งค่าจริงและชี้ว่าต้องกรอกตรงไหน ข้อที่บอกว่า &quot;ถ้าใช้&quot; ข้ามได้
          </p>
          <TeachButton tour={`module:${guide.code}`} label="ดูวิธีทำทีละขั้น" primary testid="module-teach-all" />
        </div>
        <ol className="m-0 flex list-none flex-col gap-2 p-0" data-testid="module-steps">
          {guide.steps.map((s, i) => (
            <li key={s.title} className="flex flex-wrap items-center gap-3 rounded-(--radius-lg) border border-(--line) bg-(--bg) p-4">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-(--bg-soft) text-sm font-bold text-(--ink)">{i + 1}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-(--ink)">{s.title}</span>
                <span className="block text-xs text-(--ink-soft)">{s.why}</span>
              </span>
              <span className="flex flex-wrap items-center gap-2">
                {s.points?.length ? <TeachButton tour={`module:${guide.code}`} step={i} testid="module-teach" /> : null}
                <Link href={s.href} className="inline-flex items-center gap-1 rounded-(--radius) px-2 py-1.5 text-sm font-semibold text-(--ink-soft) hover:bg-(--bg-soft)">
                  {s.action} <ChevronRight className="h-4 w-4" />
                </Link>
              </span>
            </li>
          ))}
        </ol>
        <ModuleDoneButton code={guide.code} done={done} />
      </div>
    </LauncherPage>
  );
}
