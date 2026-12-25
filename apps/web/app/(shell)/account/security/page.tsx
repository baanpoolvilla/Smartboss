import { isSuperAdmin, requireAuth } from "@smartboss/auth";
import { readData } from "@/lib/data-api/read";
import { LauncherPage } from "@/components/shell/launcher-page";
import { SectionCard } from "@/modules/admin/components/ui";
import { platformAdminPolicy } from "@/lib/platform-security";
import { twoFactorRequiredFor } from "@/lib/security-settings";
import { AccountTabs } from "../account-tabs";
import { DeviceList, type DeviceRow } from "./device-list";
import { TwoFactorPanel } from "./two-factor-panel";
import { getTx } from "@/lib/i18n-server";

/**
 * บัญชีของฉัน › ความปลอดภัย — ทุกคนที่ล็อกอินได้เข้าได้
 * ยืนยันตัวตน 2 ชั้น · อุปกรณ์ที่เข้าสู่ระบบอยู่ · สรุปว่าบริษัทตั้งกฎอะไรไว้กับบัญชีนี้บ้าง
 */
export const dynamic = "force-dynamic";

const fmt = (d: Date, en: boolean) =>
  new Intl.DateTimeFormat(en ? "en-GB" : "th-TH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Bangkok" }).format(d);

export default async function AccountSecurityPage({
  searchParams,
}: {
  searchParams: Promise<{ setup?: string; recovery?: string }>;
}) {
  const tx = await getTx("people.page");
  const session = await requireAuth();
  const { setup, recovery } = await searchParams;

  const { user, devices: deviceData, settings } = await readData("account.security");

  const enabled = !!user.totpEnabledAt;
  // บังคับได้ 2 ทาง: บริษัท (หลังบ้าน › ความปลอดภัย) หรือระบบกลางกับผู้ดูแลสูงสุด (TOR แถว 136) — ข้อความบอกให้ตรงว่ามาจากไหน
  const byPlatform = isSuperAdmin(session) && platformAdminPolicy().requireTwoFactor;
  const required = byPlatform || twoFactorRequiredFor(settings, session.roles);
  const devices: DeviceRow[] = deviceData.map((t) => ({
    id: t.id,
    label: t.label,
    mobile: t.mobile,
    lastActiveText: fmt(t.createdAt, tx.en),
    ip: t.ip && t.ip !== "unknown" ? t.ip : null,
  }));
  const recoveryLeft = Number(recovery);

  return (
    <LauncherPage title={tx.raw("k1")} width="max-w-none" tabs={<AccountTabs active="/account/security" inline />}>

      {required && !enabled && (
        <div role="alert" className="mb-4 rounded-(--radius) border border-(--tone-warn) p-3 sm:p-4">
          <p className="text-sm font-semibold text-(--ink)">{tx.raw("k2")}</p>
          <p className="mt-1 text-sm text-(--ink-soft)">{byPlatform ? tx.raw("k1005") : tx.raw("k3")}{setup === "required" ? tx.raw("k4") : ""}
          </p>
        </div>
      )}

      {recovery !== undefined && Number.isFinite(recoveryLeft) && (
        <div role="status" className="mb-4 rounded-(--radius) border border-(--tone-warn) p-3 sm:p-4">
          <p className="text-sm font-semibold text-(--ink)">{tx.raw("k5")}</p>
          <p className="mt-1 text-sm text-(--ink-soft)">{tx.raw("k6")}{recoveryLeft}{tx.raw("k7")}</p>
        </div>
      )}

      <SectionCard
        title={tx.raw("k8")}
        description={tx.raw("k9")}
      >
        <TwoFactorPanel
          enabled={enabled}
          enabledAtText={user.totpEnabledAt ? fmt(user.totpEnabledAt, tx.en) : null}
          recoveryLeft={user.totpRecoveryHashes.length}
          required={required}
          byPlatform={byPlatform}
        />
      </SectionCard>

      <SectionCard
        title={tx.raw("k10")}
        description={tx.raw("k11")}
        className="mt-4"
      >
        <DeviceList devices={devices} />
      </SectionCard>

      <SectionCard title={tx.raw("k12")} className="mt-4">
        <ul className="list-disc space-y-1.5 pl-5 text-sm text-(--ink)">
          <li>{tx.raw("k13")}{settings.maxFailedLogins}{tx.raw("k14")}{settings.lockMinutes}{tx.raw("k15")}</li>
          <li>{tx.raw("k16")}</li>
          <li>
            {settings.idleLogoutMinutes > 0
              ? tx("k17", { p0: String(settings.idleLogoutMinutes) })
              : tx.raw("k18")}
          </li>
          <li>
            {settings.notifyNewDevice
              ? tx.raw("k19")
              : tx.raw("k20")}
          </li>
          {user.lineUserId && !enabled && <li>{tx.raw("k21")}</li>}
        </ul>
      </SectionCard>
    </LauncherPage>
  );
}
