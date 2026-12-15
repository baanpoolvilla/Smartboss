import { redirect } from "next/navigation";
import { loadShellNav } from "@/lib/nav";
import { Shell } from "@/components/shell/shell";
import { ceoTitle } from "@/lib/ceo-title";
import { CeoTitleProvider } from "@/lib/ceo-title-client";
import { loadSecurityGuards } from "@/lib/security-guards";
import { SecurityGuards } from "@/components/shell/security-guards";
import { GuidedTour } from "@/components/tour/guided-tour";
import { TourWelcome } from "@/components/tour/tour-welcome";
import { TourAvailableProvider } from "@/components/tour/tour-button";

export default async function ShellLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const nav = await loadShellNav();
  if (!nav) redirect("/login");
  // ชื่อเรียกตำแหน่งสูงสุดของบริษัท (CEO/Boss) ให้ทุกหน้าจอฝั่งเบราว์เซอร์ใช้ผ่าน useCeoTitle()
  const title = await ceoTitle();
  // ออกจากระบบเมื่อไม่ใช้งาน / บังคับยืนยันตัวตน 2 ชั้น — เฉพาะบริษัทที่เปิดไว้ (หลังบ้าน › ความปลอดภัย)
  const guards = await loadSecurityGuards();

  return (
    <CeoTitleProvider title={title}>
      <TourAvailableProvider value={{ available: nav.tour.menus.length > 0, icon: nav.tour.menus.length > 0 && nav.tour.isNew && nav.tour.done.length === 0 }}>
        <Shell user={nav.user} modules={nav.modules} unread={nav.unread}>
          {children}
        </Shell>
      </TourAvailableProvider>
      {/* ทัวร์สอนใช้งานบนหน้าจริง + ปุ่ม "สอนการใช้หน้านี้" (หน้าที่มีคู่มือ) */}
      <GuidedTour role={nav.tour.role} canManage={nav.tour.canManage} menus={nav.tour.menus} packs={nav.tour.packs} done={nav.tour.done} welcomed={nav.tour.welcomed} />
      <TourWelcome force={nav.tour.force} name={nav.user.name.split(" ")[0]!} packs={nav.tour.packs} done={nav.tour.done} />
      {(guards.idleMinutes > 0 || guards.mustSetupTwoFactor) && (
        <SecurityGuards idleMinutes={guards.idleMinutes} mustSetupTwoFactor={guards.mustSetupTwoFactor} />
      )}
    </CeoTitleProvider>
  );
}
