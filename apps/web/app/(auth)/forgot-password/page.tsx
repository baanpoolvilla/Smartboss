import { Logo } from "@/components/logo";
import { ResetForm } from "./reset-form";

/** ลืมรหัสผ่าน (13/12/2569) — รหัส 6 หลักทางอีเมล แล้วตั้งรหัสใหม่ */
export default function ForgotPasswordPage() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-(--bg) px-4 py-10">
      <div className="w-full max-w-[400px] rounded-(--radius-lg) border border-(--line) bg-(--bg) p-7 shadow-(--shadow-card) sm:p-8">
        <div className="mb-5 flex flex-col items-center gap-2 text-center">
          <Logo size="lg" />
          <h1 className="m-0 mt-2 text-lg font-semibold text-(--ink)">ลืมรหัสผ่าน</h1>
        </div>
        <ResetForm />
      </div>
    </main>
  );
}
