import Link from "next/link";
import { cookies } from "next/headers";
import { createTranslator } from "next-intl";
import { LanguageSwitch } from "@/components/language-switch";
import { i18nEnabled, LOCALE_COOKIE, messagesFor, resolveLocale } from "@/lib/i18n";
import { getSession } from "@smartboss/auth";
import { Logo } from "@/components/logo";
import { readData } from "@/lib/data-api/read";
import { loadErrorText, toEnglish } from "@/lib/error-text";
import { StepCoach } from "@/components/tour/step-coach";
import { JoinForm } from "./join-form";

/** เปิดลิงก์เชิญ (13/12/2569) — บอกว่าเข้าบริษัทไหน บทบาทอะไร แล้วตั้งชื่อ/รหัสผ่าน */
export const dynamic = "force-dynamic";

export default async function JoinPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const { invite, minPassword } = await readData("pub.join", { token });
  const session = await getSession({ twoFactorSetup: true });
  const locale = resolveLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  if (locale === "en") await loadErrorText();
  const t = createTranslator({ locale, messages: messagesFor(locale), namespace: "join" });
  return (
    <main className="relative flex min-h-dvh flex-col items-center justify-center bg-(--bg) px-4 py-10">
      {i18nEnabled() && <LanguageSwitch locale={locale} compact />}
      <div className="w-full max-w-[440px] rounded-(--radius-lg) border border-(--line) bg-(--bg) p-7 shadow-(--shadow-card) sm:p-8">
        <div className="mb-5 flex flex-col items-center gap-2 text-center">
          <Logo size="lg" />
        </div>
        {!invite.ok ? (
          <div className="flex flex-col gap-4 text-center" data-testid="join-invalid">
            <p className="m-0 text-(--ink)">{locale === "en" ? toEnglish(invite.error) : invite.error}</p>
            <Link href="/login" className="text-sm font-semibold text-(--brand-navy) underline">
              {t("toLogin")}
            </Link>
          </div>
        ) : session ? (
          <div className="flex flex-col gap-4 text-center">
            <p className="m-0 text-(--ink)">{invite.team && session.orgId === invite.orgId ? t("ownLink") : t("already")}</p>
            <Link href="/" className="text-sm font-semibold text-(--brand-navy) underline">
              {t("home")}
            </Link>
          </div>
        ) : (
          <>
            <h1 className="m-0 text-center text-lg font-semibold text-(--ink)">{t("title", { org: invite.orgName })}</h1>
            <p className="mt-2 mb-5 text-center text-sm text-(--ink-soft)" data-testid="join-summary">
              {t.rich(invite.inviterName ? "invitedBy" : "invited", { name: invite.inviterName ?? "", role: invite.roleName, b: (chunks) => <b className="text-(--ink)">{chunks}</b> })}
              {invite.departmentName ? t("department", { name: invite.departmentName }) : ""}
            </p>
            <JoinForm token={token} fixedEmail={invite.email} minPassword={minPassword} team={invite.team} />
            {invite.team && <StepCoach only="join" />}
            <p className="mt-5 text-center text-xs text-(--ink-soft)">
              {t("haveAccount")}{" "}
              <Link href="/login" className="font-semibold text-(--brand-navy) underline">
                {t("signIn")}
              </Link>
            </p>
          </>
        )}
      </div>
    </main>
  );
}
