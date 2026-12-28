import Link from "next/link";
import { redirect } from "next/navigation";
import { getSession } from "@smartboss/auth";
import { Logo } from "@/components/logo";
import { ModuleStrip } from "@/components/module-strip";
import { LoginForm } from "./login-form";
import { InstallLink } from "./install-link";
import { googleConfig } from "@/lib/google-oauth";
import { cookies } from "next/headers";
import { LanguageSwitch } from "@/components/language-switch";
import { i18nEnabled, LOCALE_COOKIE, messagesFor, resolveLocale } from "@/lib/i18n";
import { getAreaTx } from "@/lib/area-tx/server";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; idle?: string; changed?: string; oauth?: string }>;
}) {
  const tx = await getAreaTx("office-ui");
  // login แล้วไม่ต้องเข้าหน้านี้ซ้ำ
  const session = await getSession();
  if (session) redirect("/");

  const { next, idle, changed, oauth } = await searchParams;
  const locale = resolveLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  const ui = messagesFor(locale).ui;
  // บอกให้ชัดว่าทำไมถึงมาอยู่หน้านี้ — ไม่งั้นคนจะนึกว่าระบบหลุดเอง
  const idleMinutes = Number(idle);
  const oauthMessage: Record<string, string> = {
    nouser: tx.raw("k13"),
    twofactor: tx.raw("k14"),
    locked: tx.raw("k15"),
    busy: tx.raw("k16"),
    failed: tx.raw("k17"),
  };
  const notice = oauth
    ? (oauthMessage[oauth] ?? oauthMessage.failed)
    : changed
    ? tx.raw("k18")
    : idle
      ? tx("k19", { p0: String(Number.isFinite(idleMinutes) && idleMinutes > 0 ? tx("k21", { p0: String(idleMinutes) }) : tx.raw("k20")) })
      : undefined;

  return (
    <main className="relative flex min-h-dvh flex-col items-center justify-center bg-(--bg) px-4 py-10">
      {i18nEnabled() && <LanguageSwitch locale={locale} compact />}
      <div className="w-full max-w-[400px]">
        <div className="rounded-(--radius-lg) border border-(--line) bg-(--bg) p-7 shadow-(--shadow-card) sm:p-8">
          <div className="mb-6 flex flex-col items-center gap-2 text-center">
            <Logo size="lg" />
            <h1 className="mt-2 text-lg font-semibold text-(--ink)">
              {ui.signIn}
            </h1>
          </div>

          <LoginForm next={next} notice={notice} />

          {googleConfig() && (
            <a
              href="/api/auth/google"
              className="mt-3 flex h-11 items-center justify-center rounded-(--radius) border border-(--line) text-sm font-semibold text-(--ink)"
            >
              {ui.google}
            </a>
          )}

          {/* สมัครเอง + ลืมรหัสผ่าน (13/12/2569) */}
          <div className="mt-5 flex flex-col items-center gap-2 text-sm">
            <Link href="/forgot-password" className="text-(--ink-soft) underline" data-testid="login-forgot">
              {ui.forgot}
            </Link>
            <p className="m-0 text-(--ink-soft)">
              {ui.noAccount}{" "}
              <Link href="/signup" className="font-semibold text-(--brand-navy) underline" data-testid="login-signup">
                {ui.signUp}
              </Link>
            </p>
          </div>
          <p className="mt-3 text-center text-xs text-(--ink-soft)">
            {ui.staffHint}
          </p>
          <InstallLink label={ui.installApp} />
        </div>

        <div className="mt-6 flex flex-col items-center gap-3">
          <ModuleStrip />
          <p className="text-xs text-(--ink-soft)">© Smartboss</p>
        </div>
      </div>
    </main>
  );
}
