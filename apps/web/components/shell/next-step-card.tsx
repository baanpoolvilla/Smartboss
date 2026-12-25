import Link from "next/link";
import { CalendarCheck, CheckCircle2, ClipboardList, Clock, Gift, MapPin, ShieldCheck, Users, type LucideIcon } from "lucide-react";
import type { HomeStep, StepIcon } from "@/lib/onboarding/next-step";
import { stepId } from "@/lib/onboarding/step-id";
import { TrialLater } from "./trial-later";
import { useMoreUiTx } from "@/lib/area-tx/more-ui";

const ICON: Record<StepIcon, LucideIcon> = { clock: Clock, task: ClipboardList, leave: CalendarCheck, owner: ShieldCheck, pin: MapPin, team: Users, gift: Gift, check: CheckCircle2 };

/** การ์ด "ขั้นต่อไป" บนหน้าหลัก — เรื่องเดียว ปุ่มเดียว · บริษัทที่สมัครเอง */
export function NextStepCard({ step, hide }: { step: HomeStep; hide?: () => Promise<void> }) {
  const tx = useMoreUiTx();
  const Icon = ICON[step.icon];
  const card = (
    <section className="mx-auto mb-6 w-full max-w-md rounded-(--radius-lg) border border-(--brand-navy) bg-(--bg) p-4 text-left" data-testid="home-step" data-step={step.key} aria-label={step.label}>
      <div className="flex items-center justify-between gap-3 text-xs text-(--ink-soft)">
        <span>{step.label}</span>
        {step.left && <span>{step.left}</span>}
      </div>
      <div className="mt-2 flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-(--radius) bg-(--bg-soft) text-(--brand-navy)">
          <Icon className="h-5 w-5" aria-hidden />
        </span>
        <div className="min-w-0">
          <p className="m-0 text-base font-semibold break-words text-(--ink)" data-testid="home-step-title">
            {step.title}
          </p>
          <p className="m-0 mt-0.5 text-sm text-(--ink-soft)">{step.why}</p>
        </div>
      </div>
      {step.action && (
        <Link href={step.action.href} data-step-go={stepId(step.key, step.action.href)} data-testid="home-step-go" className="mt-3 flex min-h-11 items-center justify-center rounded-(--radius) bg-(--brand-navy) px-5 text-sm font-semibold text-white hover:brightness-110">
          {step.action.text}
        </Link>
      )}
      {(step.more || hide) && (
        <div className="mt-1 flex items-center justify-between gap-3 text-sm">
          {step.more ? (
            <Link href={step.more.href} data-testid="home-step-more" className="inline-flex min-h-11 items-center text-(--brand-navy) hover:underline">
              {step.more.text}
            </Link>
          ) : (
            <span />
          )}
          {hide && (
            <form action={hide}>
              <button type="submit" data-testid="home-step-hide" className="min-h-11 cursor-pointer text-(--ink-soft) hover:underline">{tx.raw("k75")}</button>
            </form>
          )}
        </div>
      )}
    </section>
  );
  return step.dismiss === "later" ? <TrialLater title={step.title}>{card}</TrialLater> : card;
}
