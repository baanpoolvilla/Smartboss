import Link from "next/link";
import { redirect } from "next/navigation";
import { CheckCircle2, ChevronRight, Circle, Gift } from "lucide-react";
import { hasPermission, requireOrg } from "@smartboss/auth";
import { LauncherPage } from "@/components/shell/launcher-page";
import { ADMIN_PERMS } from "@/modules/admin/permissions";
import { loadOnboarding } from "@/lib/onboarding/progress";
import { DismissToggle } from "./dismiss-toggle";
import { TeachButton } from "@/components/tour/teach-button";
import { tourForChecklist } from "@/lib/onboarding/guides";

/**
 * เริ่มต้นใช้งาน (13/12/2569) — รายการสิ่งที่ต้องทำให้บริษัทพร้อมใช้ เรียงตามลำดับ ทีละข้อ
 * สำหรับคนที่จัดการบริษัทได้ (เจ้าของ / IT) · คนอื่นไปหน้า "วันแรกของคุณ"
 */
export const dynamic = "force-dynamic";

export default async function StartPage() {
  const session = await requireOrg();
  if (!hasPermission(session, ADMIN_PERMS.orgManage)) redirect("/welcome");
  const p = await loadOnboarding(session.orgId);
  const pct = Math.round((p.done / p.total) * 100);
  return (
    <LauncherPage title="เริ่มต้นใช้งาน" width="max-w-3xl">
      <div className="flex flex-col gap-4">
        <div className="rounded-(--radius-lg) border border-(--line) bg-(--bg) p-5">
          <p className="m-0 text-lg font-semibold text-(--ink)" data-testid="start-progress">
            ทำแล้ว {p.done} จาก {p.total} ข้อ
          </p>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-(--bg-soft)">
            <div className="h-full rounded-full bg-(--brand-navy)" style={{ width: `${pct}%` }} />
          </div>
          <p className="m-0 mt-3 text-sm text-(--ink-soft)">ทำตามลำดับจากบนลงล่าง กด &quot;ดูวิธีทำ&quot; แล้วระบบจะพาไปหน้าจริงและชี้ให้ทีละจุด กลับมาหน้านี้ได้เสมอจากการ์ดบนหน้าแรก</p>
          {p.trialDaysLeft !== null && (
            <p className="m-0 mt-3 flex items-center gap-2 rounded-(--radius) bg-(--bg-soft) px-3 py-2 text-sm text-(--ink)" data-testid="start-trial">
              <Gift className="h-4 w-4 text-(--brand-navy)" /> ทดลองใช้ฟรี เหลืออีก {p.trialDaysLeft} วัน
            </p>
          )}
        </div>

        <ol className="m-0 flex list-none flex-col gap-2 p-0" data-testid="start-list">
          {p.items.map((it, i) => (
            <li key={it.key} className="flex items-center gap-2 rounded-(--radius-lg) border border-(--line) bg-(--bg) pr-3 hover:bg-(--bg-soft)">
              <Link
                href={it.href}
                data-testid={`start-item-${it.key}`}
                className="flex min-w-0 flex-1 items-center gap-3 p-4"
              >
                {it.done ? <CheckCircle2 className="h-6 w-6 shrink-0 text-emerald-600" /> : <Circle className="h-6 w-6 shrink-0 text-(--line)" />}
                <span className="min-w-0 flex-1">
                  <span className={`block text-sm font-semibold ${it.done ? "text-(--ink-soft) line-through" : "text-(--ink)"}`}>
                    {i + 1}. {it.title}
                  </span>
                  <span className="block text-xs text-(--ink-soft)">{it.why}</span>
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-(--ink-soft)" />
              </Link>
              <TeachButton tour={tourForChecklist(it.key)} testid="start-teach" />
            </li>
          ))}
        </ol>

        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <Link href="/welcome" className="text-(--brand-navy) underline">
            ดูคู่มือวันแรกของแต่ละบทบาท
          </Link>
          <span className="flex flex-wrap items-center gap-3">
            <TeachButton tour="start" label="ดูวิธีใช้หน้านี้อีกครั้ง" testid="start-replay" />
            <DismissToggle dismissed={p.dismissed} />
          </span>
        </div>
      </div>
    </LauncherPage>
  );
}
