import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { LanguageSwitch } from "@/components/language-switch";
import { i18nEnabled, LOCALE_COOKIE, resolveLocale } from "@/lib/i18n";
import { getSession } from "@smartboss/auth";
import { Logo } from "@/components/logo";
import { SignupWizard } from "./signup-wizard";
import { SECURITY_DEFAULTS } from "@/lib/security-settings";
import { StepCoach } from "@/components/tour/step-coach";
import { GuidedTour } from "@/components/tour/guided-tour";

/** สมัครใช้งาน SmartBoss (13/12/2569) — สร้างบัญชี → ยืนยันอีเมล → ข้อมูลบริษัท → เข้าใช้งานทันที */
export const dynamic = "force-dynamic";

export default async function SignupPage() {
  if (await getSession()) redirect("/");
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-(--bg) px-4 py-10">
      <div className="w-full max-w-[480px] rounded-(--radius-lg) border border-(--line) bg-(--bg) p-6 shadow-(--shadow-card) sm:p-8">
        <div className="mb-5 flex flex-col items-center gap-2 text-center">
          <Logo size="lg" />
        </div>
        <SignupWizard minPassword={SECURITY_DEFAULTS.passwordMinLength} />
        {i18nEnabled() && (
          <div className="mt-4 flex justify-center">
            <LanguageSwitch locale={resolveLocale((await cookies()).get(LOCALE_COOKIE)?.value)} />
          </div>
        )}
      </div>
      {/* ทัวร์ชี้ทีละช่องของหน้าสมัคร (ไม่รับทัวร์ที่ค้างจากบัญชีอื่นในเครื่องนี้) */}
      <StepCoach only="signup" />
      <GuidedTour role={null} canManage={false} only="signup-" />
    </main>
  );
}
