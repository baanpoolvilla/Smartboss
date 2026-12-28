import { cookies } from "next/headers";
import { createTranslator } from "next-intl";
import { Logo } from "@/components/logo";
import { LanguageSwitch } from "@/components/language-switch";
import { i18nEnabled, LOCALE_COOKIE, messagesFor, resolveLocale } from "@/lib/i18n";
import { ResetForm } from "./reset-form";

/** ลืมรหัสผ่าน (13/12/2569) — รหัส 6 หลักทางอีเมล แล้วตั้งรหัสใหม่ */
export default async function ForgotPasswordPage() {
  const locale = resolveLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  const t = createTranslator({ locale, messages: messagesFor(locale), namespace: "reset" });
  return (
    <main className="relative flex min-h-dvh flex-col items-center justify-center bg-(--bg) px-4 py-10">
      {i18nEnabled() && <LanguageSwitch locale={locale} compact />}
      <div className="w-full max-w-[400px] rounded-(--radius-lg) border border-(--line) bg-(--bg) p-7 shadow-(--shadow-card) sm:p-8">
        <div className="mb-5 flex flex-col items-center gap-2 text-center">
          <Logo size="lg" />
          <h1 className="m-0 mt-2 text-lg font-semibold text-(--ink)">{t("title")}</h1>
        </div>
        <ResetForm />
      </div>
    </main>
  );
}
