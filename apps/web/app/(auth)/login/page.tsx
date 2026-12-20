import Link from "next/link";
import { redirect } from "next/navigation";
import { getSession } from "@smartboss/auth";
import { Logo } from "@/components/logo";
import { ModuleStrip } from "@/components/module-strip";
import { LoginForm } from "./login-form";
import { googleConfig } from "@/lib/google-oauth";
import { cookies } from "next/headers";
import { LanguageSwitch } from "@/components/language-switch";
import { i18nEnabled, LOCALE_COOKIE, messagesFor, resolveLocale } from "@/lib/i18n";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; idle?: string; changed?: string; oauth?: string }>;
}) {
  // login แล้วไม่ต้องเข้าหน้านี้ซ้ำ
  const session = await getSession();
  if (session) redirect("/");

  const { next, idle, changed, oauth } = await searchParams;
  const locale = resolveLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  const ui = messagesFor(locale).ui;
  // บอกให้ชัดว่าทำไมถึงมาอยู่หน้านี้ — ไม่งั้นคนจะนึกว่าระบบหลุดเอง
  const idleMinutes = Number(idle);
  const oauthMessage: Record<string, string> = {
    nouser: "ไม่พบบัญชีที่ใช้อีเมล Google นี้ — ใช้อีเมลเดียวกับที่สมัครไว้ หรือขอลิงก์เชิญจากผู้ดูแล",
    twofactor: "บัญชีนี้เปิดยืนยันตัวตน 2 ชั้นไว้ — เข้าด้วยอีเมลและรหัสผ่าน",
    locked: "บัญชีถูกล็อกชั่วคราว ลองใหม่ภายหลัง",
    busy: "พยายามเข้าสู่ระบบบ่อยเกินไป กรุณารอสักครู่",
    failed: "เข้าด้วย Google ไม่สำเร็จ ลองใหม่อีกครั้ง",
  };
  const notice = oauth
    ? (oauthMessage[oauth] ?? oauthMessage.failed)
    : changed
    ? "เปลี่ยนรหัสผ่านแล้ว และออกจากระบบทุกเครื่องแล้ว — เข้าใหม่ด้วยรหัสผ่านใหม่"
    : idle
      ? `ออกจากระบบให้แล้ว เพราะไม่มีการใช้งาน${Number.isFinite(idleMinutes) && idleMinutes > 0 ? `เกิน ${idleMinutes} นาที` : "ตามเวลาที่บริษัทตั้งไว้"} — เข้าใหม่ได้เลย`
      : undefined;

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-(--bg) px-4 py-10">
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
          {i18nEnabled() && (
            <div className="mt-4 flex justify-center">
              <LanguageSwitch locale={locale} />
            </div>
          )}
        </div>

        <div className="mt-6 flex flex-col items-center gap-3">
          <ModuleStrip />
          <p className="text-xs text-(--ink-soft)">© Smartboss</p>
        </div>
      </div>
    </main>
  );
}
