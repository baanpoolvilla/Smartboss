import Link from "next/link";
import { getSession } from "@smartboss/auth";
import { Logo } from "@/components/logo";
import { lookupInvite } from "@/modules/admin/data/invites";
import { JoinForm } from "./join-form";
import { loadSecuritySettings } from "@/lib/security-settings";

/** เปิดลิงก์เชิญ (13/12/2569) — บอกว่าเข้าบริษัทไหน บทบาทอะไร แล้วตั้งชื่อ/รหัสผ่าน */
export const dynamic = "force-dynamic";

export default async function JoinPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const invite = await lookupInvite(token);
  const session = await getSession();
  const minPassword = invite.ok ? (await loadSecuritySettings(invite.orgId)).passwordMinLength : 12;
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-(--bg) px-4 py-10">
      <div className="w-full max-w-[440px] rounded-(--radius-lg) border border-(--line) bg-(--bg) p-7 shadow-(--shadow-card) sm:p-8">
        <div className="mb-5 flex flex-col items-center gap-2 text-center">
          <Logo size="lg" />
        </div>
        {!invite.ok ? (
          <div className="flex flex-col gap-4 text-center" data-testid="join-invalid">
            <p className="m-0 text-(--ink)">{invite.error}</p>
            <Link href="/login" className="text-sm font-semibold text-(--brand-navy) underline">
              ไปหน้าเข้าสู่ระบบ
            </Link>
          </div>
        ) : session ? (
          <div className="flex flex-col gap-4 text-center">
            <p className="m-0 text-(--ink)">คุณเข้าสู่ระบบอยู่แล้ว — ออกจากระบบก่อน ถ้าจะสร้างบัญชีใหม่จากลิงก์นี้</p>
            <Link href="/" className="text-sm font-semibold text-(--brand-navy) underline">
              กลับหน้าหลัก
            </Link>
          </div>
        ) : (
          <>
            <h1 className="m-0 text-center text-lg font-semibold text-(--ink)">เข้าร่วม {invite.orgName}</h1>
            <p className="mt-2 mb-5 text-center text-sm text-(--ink-soft)" data-testid="join-summary">
              {invite.inviterName ? `${invite.inviterName} เชิญคุณ` : "คุณได้รับเชิญ"}เข้าใช้งานในบทบาท <b className="text-(--ink)">{invite.roleName}</b>
              {invite.departmentName ? ` แผนก ${invite.departmentName}` : ""}
            </p>
            <JoinForm token={token} fixedEmail={invite.email} minPassword={minPassword} />
            <p className="mt-5 text-center text-xs text-(--ink-soft)">
              มีบัญชีอยู่แล้ว?{" "}
              <Link href="/login" className="font-semibold text-(--brand-navy) underline">
                เข้าสู่ระบบ
              </Link>
            </p>
          </>
        )}
      </div>
    </main>
  );
}
