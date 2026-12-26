import Link from "next/link";
import { requireOrg, hasPermission } from "@smartboss/auth";
import { Button } from "@smartboss/ui/components/button";
import { HrPage } from "@/modules/hr/components/hr-page";
import { SettingsSubnav } from "@/modules/hr/components/design-kit";
import { HR_PERMS } from "@/modules/hr/permissions";
import {
  wfFetch,
  wfTry,
  type BiometricEnrollment,
  type BiometricMismatch,
  type BiometricOverview,
  type BiometricSettings,
  type Company,
  type Device,
  type Employment,
  type Paged,
  type SyncEvent,
  type SyncJob,
} from "@/modules/hr/lib/api";
import {
  DataTable,
  EmptyState,
  Field,
  NotProvisioned,
  Pill,
  SectionCard,
  StatusBadge,
  Td,
  inputClass,
} from "@/modules/hr/components/ui";
import { deviceTypeLabel, formatDateTime } from "@/modules/hr/lib/labels";
import { createDeviceAction } from "../../actions";
import { IssueTokenButton } from "./issue-token-button";
import { RevokeDeviceButton } from "./revoke-device-button";
import { DeleteEnrollmentsButton } from "./delete-enrollments-button";
import { BiometricSyncPanel } from "./biometric-sync-panel";
import { getAreaTx } from "@/lib/area-tx/server";

const FINGER_LABEL: Record<string, string> = {
  RIGHT_THUMB: "นิ้วโป้งขวา",
  RIGHT_INDEX: "นิ้วชี้ขวา",
  RIGHT_MIDDLE: "นิ้วกลางขวา",
  LEFT_THUMB: "นิ้วโป้งซ้าย",
  LEFT_INDEX: "นิ้วชี้ซ้าย",
  LEFT_MIDDLE: "นิ้วกลางซ้าย",
};

const ENROLL_STATUS: Record<string, { label: string; tone: string }> = {
  PENDING: { label: "รอวางนิ้วที่เครื่อง", tone: "var(--tone-warn)" },
  ACTIVE: { label: "ใช้งานได้", tone: "var(--tone-ok)" },
  SUSPENDED: { label: "ระงับชั่วคราว", tone: "var(--tone-warn)" },
  DELETE_PENDING: { label: "รอลบจากเครื่อง (สแกนไม่ได้แล้ว)", tone: "var(--tone-warn)" },
  DELETED: { label: "ลบแล้ว", tone: "var(--tone-muted)" },
};

export default async function DevicesPage() {
  const tx = await getAreaTx("hr-page");
  const session = await requireOrg();
  const canManage = hasPermission(session, HR_PERMS.settingManage);

  return (
    <HrPage
      title={tx.raw("k114")}
      backHref="/hr/settings"
      permission={HR_PERMS.settingManage}
      load={async () => {
        const [devices, companies, employments, enrollments] = await Promise.all([
          wfFetch<Paged<Device>>("/devices"),
          wfTry<Paged<Company>>("/companies"),
          // wfTry: คนที่ดูเครื่องได้อาจไม่มีสิทธิ์อ่านทะเบียนพนักงาน
          // ปล่อยให้ 403 ล้มทั้งหน้าจะทำให้เข้าหน้าเครื่องสแกนไม่ได้เลย
          wfTry<Paged<Employment>>("/employments"),
          wfTry<Paged<BiometricEnrollment>>("/biometric-enrollments"),
        ]);
        const companyId = companies?.items[0]?.id;

        // ฟีเจอร์ลายนิ้วมือกลาง — wfTry ทั้งหมด: ไม่มีสิทธิ์/ฟีเจอร์ยังไม่ถูกตั้งต้นต้องไม่ทำให้หน้าเครื่องสแกนพัง
        const [bioSettings, bioOverview, bioJobs, bioEvents, bioMismatches] = companyId
          ? await Promise.all([
              wfTry<BiometricSettings>(`/biometric-sync/settings?company_id=${companyId}`),
              wfTry<BiometricOverview>(`/biometric-sync/overview?company_id=${companyId}`),
              wfTry<{ items: SyncJob[] }>("/biometric-sync/jobs?limit=200"),
              wfTry<{ items: SyncEvent[] }>("/biometric-sync/events?limit=100"),
              wfTry<{ items: BiometricMismatch[] }>("/biometric-sync/mismatches"),
            ])
          : [null, null, null, null, null];

        // companies = null คือไม่มีสิทธิ์อ่าน ไม่ใช่ยังไม่ถูกตั้งต้น — คนละเรื่องกัน
        if (companies !== null && companyId === undefined) {
          return <NotProvisioned what={tx.raw("k115")} />;
        }

        // สั่ง enroll ได้เฉพาะเครื่องที่ activate แล้ว — ฝั่ง API ปฏิเสธด้วย 409
        // ถ้าเครื่องยังไม่ ACTIVE จึงไม่มีประโยชน์ที่จะให้เลือก
        const activeEmployments = (employments?.items ?? []).filter(
          (e) => e.terminated_on === null,
        );
        const liveEnrollments = (enrollments?.items ?? []).filter(
          (en) => en.status !== "DELETED",
        );


        const employmentName = new Map(
          activeEmployments.map((e) => [e.id, `${e.employee_code} · ${e.full_name}`]),
        );
        const deviceCode = new Map(devices.items.map((d) => [d.id, d.device_code]));

        return (
          <div className="flex flex-col gap-6 sm:flex-row sm:items-start">
          <SettingsSubnav active="/hr/settings/devices" />
          <div className="min-w-0 flex-1">
            <p className="mb-3 text-sm text-(--ink-soft)">{tx.raw("k116")}</p>

            {canManage && companyId && (
              <SectionCard title={tx.raw("k117")} className="mb-4">
                <form
                  action={createDeviceAction}
                  className="grid grid-cols-1 gap-3 sm:grid-cols-4"
                >
                  <input type="hidden" name="company_id" value={companyId} />
                  <Field label={tx.raw("k118")} hint="A-Z 0-9 . _ -">
                    <input
                      name="device_code"
                      required
                      maxLength={50}
                      pattern="[A-Za-z0-9._\-]+"
                      placeholder="TERM-01"
                      className={`${inputClass} font-mono`}
                    />
                  </Field>
                  <Field label={tx.raw("k119")}>
                    <input name="name" maxLength={120} className={inputClass} />
                  </Field>
                  <Field label={tx.raw("k53")}>
                    <select
                      name="device_type"
                      defaultValue="FINGERPRINT_TERMINAL"
                      className={inputClass}
                    >
                      <option value="FINGERPRINT_TERMINAL">{tx.raw("k120")}</option>
                      <option value="KIOSK">Kiosk</option>
                      <option value="GATEWAY">Gateway</option>
                    </select>
                  </Field>
                  <div className="flex items-end">
                    <Button type="submit">{tx.raw("k121")}</Button>
                  </div>
                </form>
              </SectionCard>
            )}

            {devices.items.length === 0 ? (
              <EmptyState>{tx.raw("k122")}</EmptyState>
            ) : (
            <DataTable
              head={[
                tx.raw("k123"),
                tx.raw("k124"),
                tx.raw("k53"),
                tx.raw("k125"),
                tx.raw("k126"),
                tx.raw("k104"),
                ...(canManage ? [tx.raw("k100")] : []),
              ]}
            >
              {devices.items.map((device) => (
                <tr key={device.id} className="hover:bg-(--bg-soft)">
                  <Td className="font-mono text-xs">{device.device_code}</Td>
                  <Td className="font-medium">{device.name}</Td>
                  <Td>{tx.label(deviceTypeLabel(device.device_type))}</Td>
                  <Td>{device.firmware_version ?? "—"}</Td>
                  <Td>{formatDateTime(device.last_seen_at, tx.en)}</Td>
                  <Td>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <StatusBadge value={device.status} />
                      {device.has_active_credential ? (
                        <Pill tone="var(--tone-ok)">{tx.raw("k127")}</Pill>
                      ) : (
                        <Pill tone="var(--tone-warn)">{tx.raw("k128")}</Pill>
                      )}
                    </div>
                  </Td>
                  {canManage && (
                    <Td>
                      <div className="flex flex-wrap items-center gap-2">
                        <IssueTokenButton deviceId={device.id} />
                        {device.has_active_credential && (
                          <RevokeDeviceButton deviceId={device.id} deviceCode={device.device_code} />
                        )}
                      </div>
                    </Td>
                  )}
                </tr>
              ))}
            </DataTable>
            )}

            {canManage && (
              <SectionCard
                title={tx.raw("k129")}
                description={tx.raw("k130")}
                className="mt-6"
              >
                <p className="text-sm text-(--ink-soft)">{tx.raw("k131")}{" "}
                  <Link prefetch={false}
                    href="/hr/employees"
                    className="text-(--app-strong) hover:underline"
                  >{tx.raw("k132")}</Link>{" "}{tx.raw("k133")}</p>

                {liveEnrollments.length > 0 && (
                  <div className="mt-4">
                    <DataTable
                      head={[tx.raw("k3"), tx.raw("k98"), "Slot", tx.raw("k134"), tx.raw("k104"), tx.raw("k135"), tx.raw("k136")]}
                    >
                      {liveEnrollments.map((en) => {
                        const status = ENROLL_STATUS[en.status] ?? {
                          label: en.status,
                          tone: "var(--tone-muted)",
                        };
                        return (
                          <tr key={en.id} className="hover:bg-(--bg-soft)">
                            <Td className="font-medium">
                              {employmentName.get(en.employment_id) ?? "—"}
                            </Td>
                            <Td className="font-mono text-xs">
                              {deviceCode.get(en.device_id) ?? "—"}
                            </Td>
                            <Td className="font-mono">{en.template_slot}</Td>
                            <Td>
                              {en.finger_position
                                ? (tx.label(FINGER_LABEL[en.finger_position] ?? en.finger_position))
                                : "—"}
                            </Td>
                            <Td>
                              <Pill tone={status.tone}>{tx.label(status.label)}</Pill>
                            </Td>
                            <Td>{formatDateTime(en.enrolled_at, tx.en)}</Td>
                            <Td>
                              <DeleteEnrollmentsButton
                                employmentId={en.employment_id}
                                employeeName={employmentName.get(en.employment_id) ?? tx.raw("k137")}
                              />
                            </Td>
                          </tr>
                        );
                      })}
                    </DataTable>
                    <p className="mt-2 text-xs text-(--ink-soft)">{tx.raw("k138")}</p>
                  </div>
                )}
              </SectionCard>
            )}

            {companyId && (
              <BiometricSyncPanel
                settings={bioSettings}
                overview={bioOverview}
                jobs={bioJobs?.items ?? []}
                events={bioEvents?.items ?? []}
                mismatches={bioMismatches?.items ?? []}
                companyId={companyId}
                deviceCode={deviceCode}
                employmentName={employmentName}
                canManage={canManage}
              />
            )}
          </div>
          </div>
        );
      }}
    />
  );
}
