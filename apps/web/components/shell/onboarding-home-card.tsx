import { callData } from "@/lib/data-api/call";
import { loadOnboarding } from "@/lib/data-api/remote";
import Link from "next/link";
import { Gift, Rocket } from "lucide-react";
import { hasPermission, type OrgSession } from "@smartboss/auth";
import { ADMIN_PERMS } from "@/modules/admin/permissions";
import { NextStepCard } from "./next-step-card";
import { setOnboardingDismissedAction } from "@/app/(shell)/start/actions";
import { useMoreUiTx } from "@/lib/area-tx/more-ui";
import { getAreaTx } from "@/lib/area-tx/server";
import { onboardingText } from "@/lib/onboarding/translate";

async function hideOnboarding() {
  "use server";
  await setOnboardingDismissedAction(true);
}

/**
 * การ์ดบนหน้าแรก (13/12/2569)
 *  - คนจัดการบริษัท: "เริ่มต้นใช้งาน ทำแล้ว x จาก y" + ทดลองใช้เหลือกี่วัน — หายเมื่อทำครบ หรือกดซ่อน
 *  - คนอื่นที่เพิ่งเข้ามา (ไม่เกิน 7 วัน): "วันแรกของคุณ" พาไปคู่มือตามบทบาท
 */
export async function OnboardingHomeCard({ session, self = false }: { session: OrgSession; self?: boolean }) {
  const tx = await getAreaTx("more-ui");
  // บริษัทที่สมัครเอง (23/12/2569): การ์ดเดียว "ขั้นต่อไป" ตามตำแหน่งและสิ่งที่ทำไปแล้วจริง · บริษัทอื่นเหมือนเดิม
  if (self) {
    const d = await callData("homeStep");
    if (d?.step) {
      // ชื่องาน (การ์ดข้อ task) เป็นข้อความของผู้ใช้ ไม่แปล
      const step = await onboardingText(d.step, tx.en, d.step.key === "task" ? ["title"] : []);
      return <NextStepCard step={step} hide={step.dismiss === "hide" ? hideOnboarding : undefined} />;
    }
    if (d && d.trialDaysLeft !== null) return <TrialPill days={d.trialDaysLeft} />;
    return d?.firstWeek ? <FirstDayPill /> : null;
  }
  if (hasPermission(session, ADMIN_PERMS.orgManage)) {
    const p = await loadOnboarding(session.orgId);
    if (p.dismissed || p.done >= p.total) {
      if (p.trialDaysLeft === null) return null;
      return <TrialPill days={p.trialDaysLeft} />;
    }
    // แถบเล็กใต้วันที่ (ผู้ใช้ 14/12/2569 "อันใหญ่มากมันดันลงมา") — กด "ซ่อน" ได้
    return (
      <div className="mx-auto -mt-4 mb-6 flex w-fit max-w-full flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-full border border-(--line) bg-(--bg) px-4 py-1.5 text-sm text-(--ink)">
        <Rocket className="h-4 w-4 text-(--brand-navy)" />
        <span>{tx.raw("k70")}{p.done}{tx.raw("k71")}{p.total}{tx.raw("k72")}{p.trialDaysLeft !== null ? tx("k73", { p0: String(p.trialDaysLeft) }) : ""}
        </span>
        <Link href="/start" data-testid="home-onboarding" className="inline-flex min-h-8 items-center font-semibold text-(--brand-navy) hover:underline">{tx.raw("k74")}</Link>
        <form action={hideOnboarding}>
          <button type="submit" data-testid="home-onboarding-hide" className="min-h-8 text-(--ink-soft) hover:underline">{tx.raw("k75")}</button>
        </form>
      </div>
    );
  }
  const createdAt = await callData("myCreatedAt");
  if (!createdAt || Date.now() - createdAt.getTime() > 7 * 86_400_000) return null;
  return <FirstDayPill />;
}

function TrialPill({ days }: { days: number }) {
  const tx = useMoreUiTx();
  return (
    <p className="mx-auto mb-6 flex w-fit items-center gap-2 rounded-full bg-(--bg-soft) px-4 py-1.5 text-sm text-(--ink)" data-testid="home-trial">
      <Gift className="h-4 w-4 text-(--brand-navy)" />{tx.raw("k76")}{days}{tx.raw("k77")}</p>
  );
}

function FirstDayPill() {
  const tx = useMoreUiTx();
  return (
    <Link href="/welcome" data-testid="home-welcome" className="mx-auto -mt-4 mb-6 flex min-h-9 w-fit max-w-full items-center gap-2 rounded-full border border-(--line) bg-(--bg) px-4 py-1.5 text-sm text-(--ink) hover:bg-(--bg-soft)">
      <Rocket className="h-4 w-4 text-(--brand-navy)" />
      <span>{tx.raw("k78")}</span>
      <span className="font-semibold text-(--brand-navy)">{tx.raw("k79")}</span>
    </Link>
  );
}
