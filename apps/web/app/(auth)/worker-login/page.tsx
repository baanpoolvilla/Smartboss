import { cookies } from "next/headers";
import { Logo } from "@/components/logo";
import { WORKER_LANG_COOKIE, parseWorkerLang } from "@/modules/daily_worker/i18n";
import { WorkerLogin } from "./worker-login";

/** คนงานสแกน QR จากมือถือหัวหน้า (23/12/2569) — รหัสอยู่หลัง # ในลิงก์ จึงไม่ค้างในบันทึกของเซิร์ฟเวอร์ */
export const dynamic = "force-dynamic";
export const metadata = { referrer: "no-referrer" as const };

export default async function WorkerLoginPage() {
  const lang = parseWorkerLang((await cookies()).get(WORKER_LANG_COOKIE)?.value);
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-(--bg) px-4 py-10">
      <div className="flex w-full max-w-[400px] flex-col items-center gap-5 rounded-(--radius-lg) border border-(--line) bg-(--bg) p-7 text-center shadow-(--shadow-card)">
        <Logo size="lg" />
        <WorkerLogin initialLang={lang} />
      </div>
    </main>
  );
}
