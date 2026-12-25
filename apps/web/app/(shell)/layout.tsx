import { shellBoot } from "@/lib/data-api/call";
import { cookies, headers } from "next/headers";
import { LOCALE_COOKIE, resolveLocale } from "@/lib/i18n";
import { onboardingText } from "@/lib/onboarding/translate";
import { redirect } from "next/navigation";
import { EntitlementGate } from "@/components/shell/entitlement-gate";
import { lockFor } from "@/lib/billing/entitlement";
import { loadShellNav } from "@/lib/nav";
import { Shell } from "@/components/shell/shell";
import { CeoTitleProvider } from "@/lib/ceo-title-client";
import { StepCoach } from "@/components/tour/step-coach";
import { StepDoneBar } from "@/components/shell/step-done-bar";
import { SecurityGuards } from "@/components/shell/security-guards";
import { GuidedTour } from "@/components/tour/guided-tour";
import { TourWelcome } from "@/components/tour/tour-welcome";
import { TourAvailableProvider } from "@/components/tour/tour-button";

export default async function ShellLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // ทั้งสามอย่างมากับคำขอเดียว (shellBoot) — loadShellNav ใช้ชุดเดียวกันแล้วเติมตัวเลขแจ้งเตือน
  // title = ชื่อเรียกตำแหน่งสูงสุดของบริษัท (CEO/Boss) ส่งให้ฝั่งเบราว์เซอร์ผ่าน useCeoTitle()
  // guards = ออกจากระบบเมื่อไม่ใช้งาน / บังคับยืนยันตัวตน 2 ชั้น เฉพาะบริษัทที่เปิดไว้ (หลังบ้าน › ความปลอดภัย)
  const [nav, { title, guards }] = await Promise.all([loadShellNav(), shellBoot()]);
  if (!nav) redirect("/login");
  // หมดช่วงทดลองแล้วไม่จ่าย: โหลดหน้าไหนก็พาไปหน้าจ่ายเงิน (ตอนกดเมนูข้ามหน้า EntitlementGate ฝั่งหน้าเว็บจัดการ)
  if (nav.entitlement?.phase === "expired") {
    const path = (await headers()).get("x-sb-path") ?? "/";
    if (lockFor(nav.entitlement, path)?.kind === "expired") redirect(nav.entitlement.canPay ? "/billing" : "/billing/expired");
  }

  // ชื่อบทเรียนตามแผนกเป็นภาษาของคนดู
  const en = resolveLocale((await cookies()).get(LOCALE_COOKIE)?.value) === "en";
  const packs = await onboardingText(nav.tour.packs, en);

  return (
    <CeoTitleProvider title={title}>
      <TourAvailableProvider value={{ available: nav.tour.menus.length > 0, icon: nav.tour.menus.length > 0 && nav.tour.isNew && nav.tour.done.length === 0 }}>
        <Shell user={nav.user} modules={nav.modules} unread={nav.unread}>
          <EntitlementGate entitlement={nav.entitlement}>{children}</EntitlementGate>
        </Shell>
      </TourAvailableProvider>
      {/* ทัวร์สอนใช้งานบนหน้าจริง + ปุ่ม "สอนการใช้หน้านี้" (หน้าที่มีคู่มือ) */}
      <GuidedTour role={nav.tour.role} canManage={nav.tour.canManage} menus={nav.tour.menus} packs={packs} done={nav.tour.done} welcomed={nav.tour.welcomed} />
      <TourWelcome force={nav.tour.force} name={nav.user.name.split(" ")[0]!} packs={packs} done={nav.tour.done} />
      <StepDoneBar />
      <StepCoach />
      {(guards.idleMinutes > 0 || guards.mustSetupTwoFactor) && (
        <SecurityGuards idleMinutes={guards.idleMinutes} mustSetupTwoFactor={guards.mustSetupTwoFactor} />
      )}
    </CeoTitleProvider>
  );
}
