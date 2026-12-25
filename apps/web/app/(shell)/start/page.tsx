import { loadOnboarding } from "@/lib/data-api/remote";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Check, ChevronDown, Gift } from "lucide-react";
import { hasPermission, requireOrg } from "@smartboss/auth";
import { LauncherPage } from "@/components/shell/launcher-page";
import { ADMIN_PERMS } from "@/modules/admin/permissions";
import { stepId } from "@/lib/onboarding/step-id";
import { DismissToggle } from "./dismiss-toggle";
import { CoachOnButton } from "@/components/tour/step-coach";
import { TeachButton } from "@/components/tour/teach-button";
import { MODULE_GUIDES, tourForChecklist } from "@/lib/onboarding/guides";
import { getAreaTx } from "@/lib/area-tx/server";
import { onboardingText } from "@/lib/onboarding/translate";

/**
 * เริ่มต้นใช้งาน (13/12/2569) — รายการสิ่งที่ต้องทำให้บริษัทพร้อมใช้ เรียงตามลำดับ ทีละข้อ
 * สำหรับคนที่จัดการบริษัทได้ (เจ้าของ / IT) · คนอื่นไปหน้า "วันแรกของคุณ"
 */
export const dynamic = "force-dynamic";

export default async function StartPage() {
  const tx = await getAreaTx("office-ui");
  const session = await requireOrg();
  if (!hasPermission(session, ADMIN_PERMS.orgManage)) redirect("/welcome");
  const p = await loadOnboarding(session.orgId);
  const items = await onboardingText(p.items, tx.en);
  const guides = await onboardingText(MODULE_GUIDES, tx.en);
  // ข้อถัดไป = ข้อแรกที่ยังไม่เสร็จและไม่ได้รอคนอื่น เปิดรอไว้ให้ข้อเดียว ข้ออื่นย่อเหลือชื่อ
  const ready = p.items.findIndex((it) => !it.done && !it.waiting);
  const next = ready >= 0 ? ready : p.items.findIndex((it) => !it.done);
  return (
    <LauncherPage title={tx.raw("k251")} width="max-w-2xl">
      <div className="flex flex-col gap-4" data-tour-hold={p.self ? "" : undefined}>
        <section className="rounded-(--radius-lg) border border-(--line) bg-(--bg) p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <p className="m-0 text-lg font-semibold text-(--ink)" data-testid="start-progress">{tx.raw("k252")}{p.done}{tx.raw("k253")}{p.total}{tx.raw("k254")}</p>
            {p.trialDaysLeft !== null && (
              <p className="m-0 inline-flex items-center gap-1.5 rounded-full bg-(--bg-soft) px-3 py-1 text-xs font-medium text-(--ink)" data-testid="start-trial">
                <Gift className="h-3.5 w-3.5 text-(--brand-navy)" aria-hidden />{tx.raw("k255")}{p.trialDaysLeft}{tx.raw("k256")}</p>
            )}
          </div>
          <div className="mt-3 flex gap-1" aria-hidden>
            {p.items.map((it, i) => (
              <span key={it.key} className={`h-1.5 flex-1 rounded-full ${it.done ? "bg-emerald-600" : i === next ? "bg-(--brand-navy)" : "bg-(--line)"}`} />
            ))}
          </div>
          <p className="m-0 mt-3 text-sm text-(--ink-soft)">
            {next < 0 ? tx.raw("k257") : tx.raw("k258")}
          </p>
          {next < 0 && (
            <Link href="/" className="mt-4 flex min-h-11 items-center justify-center rounded-(--radius) bg-(--brand-navy) px-5 text-sm font-semibold text-white hover:brightness-110 sm:inline-flex">{tx.raw("k259")}</Link>
          )}
        </section>

        <ol className="m-0 flex list-none flex-col divide-y divide-(--line) overflow-hidden rounded-(--radius-lg) border border-(--line) bg-(--bg) p-0" data-testid="start-list" aria-label={tx.raw("k260")}>
          {items.map((it, i) => {
            const current = i === next;
            return (
              <li key={it.key}>
                <details open={current} className="group" data-testid={`start-step-${it.key}`}>
                  <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-4 py-3 hover:bg-(--bg-soft) focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--brand-navy) sm:px-6 [&::-webkit-details-marker]:hidden">
                    {it.done ? (
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white">
                        <Check className="h-4 w-4" strokeWidth={3} aria-hidden />
                        <span className="sr-only">{tx.raw("k261")}</span>
                      </span>
                    ) : (
                      <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${current ? "bg-(--brand-navy) text-white" : "border border-(--line) text-(--ink-soft)"}`}>{i + 1}</span>
                    )}
                    <span className={`min-w-0 flex-1 ${current ? "text-base font-semibold text-(--ink)" : it.done ? "text-sm text-(--ink-soft)" : "text-sm font-medium text-(--ink)"}`}>{it.title}{it.note && <span className="block text-xs font-normal text-(--ink-soft)" data-testid={`start-note-${it.key}`}>{it.note}</span>}</span>
                    <ChevronDown className="h-4 w-4 shrink-0 text-(--ink-soft) group-open:rotate-180 motion-safe:transition-transform" aria-hidden />
                  </summary>
                  <div className="px-4 pb-5 sm:pr-6 sm:pl-16">
                    <p className="m-0 text-sm text-(--ink-soft)">{it.why}</p>
                    <div data-step-go={p.self && !it.done ? stepId(it.key, it.href) : undefined} className="mt-4 flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-3 [&>button]:min-h-11 [&>button]:justify-center [&>button]:px-5">
                      {it.direct ? (
                        <Link
                          href={it.href}
                          data-testid={`start-go-${it.key}`}
                          className={`inline-flex min-h-11 items-center justify-center rounded-(--radius) px-5 text-sm font-semibold ${it.done ? "border border-(--line) text-(--brand-navy) hover:bg-(--bg-soft)" : "bg-(--brand-navy) text-white hover:brightness-110"}`}
                        >
                          {it.done ? tx.raw("k262") : tx.raw("k263")}
                        </Link>
                      ) : (
                        <TeachButton tour={tourForChecklist(it.key)} label={it.done ? tx.raw("k264") : tx.raw("k263")} primary={!it.done} testid="start-teach" />
                      )}
                      {!it.direct && <Link href={it.href} data-testid={`start-item-${it.key}`} className="inline-flex min-h-11 items-center justify-center rounded-(--radius) px-3 text-sm font-medium text-(--ink-soft) hover:bg-(--bg-soft) hover:text-(--ink)">
                        {it.done ? tx.raw("k265") : tx.raw("k266")}
                      </Link>}
                    </div>
                  </div>
                </details>
              </li>
            );
          })}
        </ol>

        {p.self && (
          <section className="rounded-(--radius-lg) border border-(--line) bg-(--bg) p-4 sm:px-6" data-testid="start-more">
            <h2 className="m-0 text-sm font-semibold text-(--ink)">{tx.raw("k267")}</h2>
            <div className="mt-1 flex flex-wrap gap-x-5">
              {guides.filter((g) => !p.items.some((it) => it.key === `module:${g.code}`)).map((g) => (
                <Link key={g.code} href={`/start/${g.code}`} className="inline-flex min-h-11 items-center text-sm font-medium text-(--brand-navy) hover:underline">
                  {g.name}
                </Link>
              ))}
            </div>
          </section>
        )}

        <div className="flex flex-col items-center gap-2 text-sm sm:flex-row sm:flex-wrap sm:justify-between [&>*]:inline-flex [&>*]:min-h-10 [&>*]:items-center">
          <Link href="/welcome" className="text-(--brand-navy) underline">{tx.raw("k268")}</Link>
          {p.self ? <CoachOnButton /> : <TeachButton tour="start" label={tx.raw("k269")} testid="start-replay" />}
          <DismissToggle dismissed={p.dismissed} />
        </div>
      </div>
    </LauncherPage>
  );
}
