import Link from "next/link";
import { cookies } from "next/headers";
import { LanguageSwitch } from "@/components/language-switch";
import { i18nEnabled, LOCALE_COOKIE, messagesFor, resolveLocale } from "@/lib/i18n";
import { requireAuth } from "@smartboss/auth";
import { prisma } from "@smartboss/database";
import { Card } from "@smartboss/ui/components/card";
import { Button } from "@smartboss/ui/components/button";
import { Avatar } from "@smartboss/ui/components/avatar";
import { LauncherPage } from "@/components/shell/launcher-page";
import { Field, SectionCard, inputClass } from "@/modules/admin/components/ui";
import { ThemePicker } from "@/components/shell/theme-picker";
import { InstallAppRow } from "@/components/shell/app-install";
import { TourReplayRow } from "@/components/tour/tour-button";
import { LogoutButton } from "@/components/shell/logout-button";
import { loadSecuritySettings } from "@/lib/security-settings";
import { AccountTabs } from "./account-tabs";
import { changeOwnPasswordAction, removeOwnAvatarAction, updateOwnProfileAction } from "./actions";
import { AvatarForm } from "./avatar-form";
import { OwnNameForm } from "./own-name-form";
import { loadOwnNameParts } from "@/modules/hr/lib/own-name";
import { PasswordInput } from "@/components/password-input";
import { loadOwnership } from "@/modules/admin/data/ownership";
import { IncomingTransferCard, OwnerCard } from "@/modules/admin/components/owner-card";

/**
 * บัญชีของฉัน — ทุกคนที่ล็อกอินได้เข้าหน้านี้ได้ ไม่ต้องมีสิทธิ์อะไรเพิ่ม
 *
 * ก่อนมีหน้านี้ พนักงานทั่วไปเปลี่ยนรหัสผ่านตัวเองไม่ได้เลย ต้องไปขอแอดมิน
 * รีเซ็ตให้ ซึ่งแปลว่าแอดมินต้องรู้รหัสใหม่ของทุกคน — ใช้ไม่ได้กับระบบที่เก็บ
 * ข้อมูลเงินเดือน
 */
export const dynamic = "force-dynamic";

export default async function AccountPage({ searchParams }: { searchParams: Promise<{ pw?: string }> }) {
  const session = await requireAuth();
  const locale = resolveLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  const { pw } = await searchParams;

  const user = await prisma.user.findUniqueOrThrow({
    where: { id: session.userId },
    select: {
      name: true,
      email: true,
      avatarUrl: true,
      createdAt: true,
      organization: { select: { name: true } },
      roles: { select: { role: { select: { name: true } } } },
    },
  });

  const roleNames = user.roles.map((r) => r.role.name).join(" · ") || "—";
  // มีทะเบียนพนักงาน = แก้เป็นสามช่อง (ชื่อประกอบตามรูปแบบบริษัท) · ไม่มี (เช่นแอดมินระบบ) = ช่องเดียวแบบเดิม
  const nameParts = session.orgId ? await loadOwnNameParts(session.orgId, session.userId, user.email) : null;

  // ต้องตรงกับที่ changeOwnPasswordAction ใช้ตรวจจริง (ตั้งได้ที่ /admin/security)
  const { passwordMinLength, requireCurrentPassword } = await loadSecuritySettings(session.orgId ?? null);

  // เจ้าของบริษัท (13/12/2569): คำขอโอนที่ส่งมาหาเรา · บริษัทที่ยังไม่มีเจ้าของ = CEO กดรับได้ที่นี่ (CEO ไม่มีหน้าข้อมูลบริษัท)
  const ownership = session.orgId ? await loadOwnership(session.orgId) : null;
  const incoming = ownership?.pending && ownership.pending.toUserId === session.userId ? ownership.pending : null;
  const canClaim = !!ownership && !ownership.owner && session.roles.includes("CEO");

  return (
    <LauncherPage title="บัญชีของฉัน" width="max-w-none">
      <AccountTabs active="/account" />

      {incoming && <IncomingTransferCard id={incoming.id} fromName={incoming.fromName} expiresAt={incoming.expiresAt.toISOString()} />}
      {canClaim && (
        <SectionCard title="เจ้าของบริษัท">
          <OwnerCard view={{ owner: null, pending: null }} meId={session.userId} members={[]} canClaim controllers={2} />
        </SectionCard>
      )}

      <SectionCard title="ข้อมูลบัญชี">
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
          <dt className="text-(--ink-soft)">อีเมล</dt>
          <dd className="text-(--ink)">{user.email}</dd>
          <dt className="text-(--ink-soft)">บริษัท</dt>
          <dd className="text-(--ink)">{user.organization?.name ?? "—"}</dd>
          <dt className="text-(--ink-soft)">บทบาท</dt>
          <dd className="text-(--ink)">{roleNames}</dd>
        </dl>
        <p className="mt-3 text-xs text-(--ink-soft)">
          อีเมลใช้เป็นชื่อผู้ใช้สำหรับเข้าระบบ · ต้องการเปลี่ยนอีเมลหรือบทบาท
          ให้แจ้งผู้ดูแลของบริษัท
        </p>
      </SectionCard>

      {i18nEnabled() && (
        <SectionCard title={messagesFor(locale).ui.language}>
          <LanguageSwitch locale={locale} />
        </SectionCard>
      )}

      {/* ธีมหน้าจอ (ผู้ใช้ 23/11/2569) — จำในเครื่องนี้ · มือถือเปลี่ยนได้ที่นี่ที่เดียว */}
      <SectionCard title="ธีมหน้าจอ" description="สว่าง · มืด · หรือตามที่ตั้งไว้ในเครื่อง (มือถือ/คอมสลับโหมดเองตามเวลา) — จำไว้ในเครื่องนี้">
        <ThemePicker />
      </SectionCard>

      {/* มือถือ: ติดตั้งแอป + ออกจากระบบ ย้ายมาจากแถบบน (กดรูปโปรไฟล์มาหน้านี้) — ติดตั้งแล้วกล่องนี้ไม่ขึ้น */}
      <InstallAppRow />

      {/* ปุ่มสอนบนแถบบนหายหลังเรียนแล้ว — เปิดเรียนใหม่ได้ที่นี่ (ผู้ใช้ 15/12/2569) */}
      <TourReplayRow />

      {/* ทางเข้าหน้าตั้งค่าแจ้งเตือนอีกทาง (มือถือ: แท็บ "บัญชี") — ระดับปัจจุบันอยู่ในหน้านั้น */}
      <SectionCard title="การแจ้งเตือน" description="เลือกว่าจะให้เตือนเรื่องอะไรบ้าง ทีละโมดูลหรือทีละหัวข้อ">
        <Link
          href="/notifications/settings"
          className="flex items-center justify-between rounded-lg border border-(--line) px-3 py-2.5 text-sm font-medium text-(--ink) hover:bg-(--bg-soft)"
        >
          🔔 ตั้งค่าการแจ้งเตือน
          <span className="text-(--ink-soft)">›</span>
        </Link>
      </SectionCard>

      <SectionCard
        title="รูปโปรไฟล์"
        description="แสดงในเมนูมุมขวาบนและทุกที่ที่มีชื่อคุณขึ้น"
        className="mt-4"
      >
        <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
          <Avatar name={user.name} src={user.avatarUrl} className="h-20 w-20 text-2xl" />

          <div className="flex flex-1 flex-col gap-3">
            <AvatarForm />

            {user.avatarUrl && (
              <form action={removeOwnAvatarAction}>
                <button
                  type="submit"
                  className="text-xs text-(--ink-soft) underline-offset-2 hover:underline"
                >
                  ลบรูปโปรไฟล์
                </button>
              </form>
            )}

            <p className="text-xs text-(--ink-soft)">
              JPG, PNG, WEBP หรือ GIF — ขนาดไม่เกิน 5MB
            </p>
          </div>
        </div>
      </SectionCard>

      {nameParts ? (
        <div className="mt-4">
          <SectionCard title="ชื่อที่แสดง" description="กรอกแยกช่อง ระบบประกอบชื่อตามรูปแบบที่บริษัทเลือก — ทั้งระบบบุคคล แชท บอร์ดงาน และรายงาน">
            <OwnNameForm
              firstName={nameParts.firstName}
              lastName={nameParts.lastName}
              preferredName={nameParts.preferredName}
              format={nameParts.format}
              current={user.name}
            />
          </SectionCard>
        </div>
      ) : (
      <form action={updateOwnProfileAction} className="mt-4">
        <SectionCard title="ชื่อที่แสดง" description="ชื่อที่คนอื่นเห็นในระบบ">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1">
              <Field label="ชื่อ-นามสกุล">
                <input
                  type="text"
                  name="name"
                  defaultValue={user.name}
                  required
                  maxLength={120}
                  className={inputClass}
                />
              </Field>
            </div>
            <Button type="submit" variant="outline" className="h-11 sm:w-32">
              บันทึก
            </Button>
          </div>
        </SectionCard>
      </form>
      )}

      <form action={changeOwnPasswordAction} className="mt-4 scroll-mt-20" id="change-password">
        <SectionCard
          title="เปลี่ยนรหัสผ่าน"
          description={
            requireCurrentPassword
              ? "บริษัทของคุณกำหนดให้กรอกรหัสผ่านปัจจุบันก่อน — ลืมรหัสให้แจ้งผู้ดูแลของบริษัทตั้งให้ใหม่"
              : "ลืมรหัสเดิมก็ตั้งใหม่ได้เลย ไม่ต้องกรอกรหัสผ่านปัจจุบัน"
          }
        >
          <div className="grid gap-3">
            {pw === "wrong" && (
              <p role="alert" className="rounded-(--radius) border border-(--danger-line) bg-(--danger-bg) px-3 py-2 text-sm text-(--danger)">
                รหัสผ่านปัจจุบันไม่ถูกต้อง — ยังไม่ได้เปลี่ยนรหัส ลองใหม่อีกครั้ง
              </p>
            )}
            {requireCurrentPassword && (
              <Field label="รหัสผ่านปัจจุบัน">
                <PasswordInput
                  name="currentPassword"
                  required
                  autoComplete="current-password"
                  className={inputClass}
                />
              </Field>
            )}
            <Field label="รหัสผ่านใหม่" hint={`อย่างน้อย ${passwordMinLength} ตัวอักษร`}>
              <PasswordInput
                name="newPassword"
                required
                minLength={passwordMinLength}
                autoComplete="new-password"
                className={inputClass}
              />
            </Field>
            <Field label="ยืนยันรหัสผ่านใหม่">
              <PasswordInput
                name="confirmPassword"
                required
                minLength={passwordMinLength}
                autoComplete="new-password"
                className={inputClass}
              />
            </Field>
          </div>

          <Card className="mt-4 border-(--tone-warn) p-3">
            <p className="text-xs text-(--ink-soft)">
              เปลี่ยนแล้วระบบจะ<strong className="text-(--ink)">ออกจากระบบทุกเครื่อง</strong>
              รวมถึงเครื่องนี้ แล้วให้เข้าใหม่ด้วยรหัสใหม่ —
              ตั้งใจให้เป็นแบบนั้น เพราะคนที่เปลี่ยนรหัสผ่านมักเปลี่ยนเพราะสงสัยว่ารหัสหลุด
            </p>
          </Card>

          <Button type="submit" className="mt-4 w-full sm:w-44">
            เปลี่ยนรหัสผ่าน
          </Button>
        </SectionCard>
      </form>

      {/* ออกจากระบบ — ปุ่มใหญ่ท้ายหน้า ถามยืนยันก่อน (มือถือไม่มีปุ่มนี้บนแถบบนแล้ว) */}
      <div className="mt-6">
        <LogoutButton variant="page" confirm />
      </div>
    </LauncherPage>
  );
}
