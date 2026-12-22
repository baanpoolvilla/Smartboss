import { Button } from "@smartboss/ui/components/button";
import {
  DataTable,
  EmptyState,
  Field,
  Pill,
  SectionCard,
  Td,
  inputClass,
} from "@/modules/hr/components/ui";
import { formatDateTime } from "@/modules/hr/lib/labels";
import type {
  BiometricMismatch,
  BiometricOverview,
  BiometricSettings,
  SyncEvent,
  SyncJob,
  SyncJobStatus,
} from "@/modules/hr/lib/api";
import {
  clearOrphanSlotAction,
  resyncBiometricAction,
  retryBiometricJobAction,
  updateBiometricSettingsAction,
} from "../../actions";
import { ImportExistingForm } from "./import-existing-form";

/** สีและคำอธิบายของสถานะ sync — ใช้ CSS variable ของ design system เท่านั้น */
export const SYNC_STATUS: Record<SyncJobStatus, { label: string; tone: string }> = {
  PENDING: { label: "รอส่ง", tone: "var(--tone-warn)" },
  SYNCING: { label: "กำลัง sync", tone: "var(--tone-info, var(--app))" },
  SYNCED: { label: "สำเร็จ", tone: "var(--tone-ok)" },
  FAILED: { label: "ล้มเหลว", tone: "var(--danger)" },
  OFFLINE: { label: "เครื่องออฟไลน์", tone: "var(--tone-muted)" },
  RETRYING: { label: "รอลองใหม่", tone: "var(--tone-warn)" },
  REVOKED: { label: "ยกเลิก", tone: "var(--tone-muted)" },
  DELETE_PENDING: { label: "รอลบจากเครื่อง", tone: "var(--tone-warn)" },
  DELETED: { label: "ลบแล้ว", tone: "var(--tone-muted)" },
};

const MISMATCH_LABEL: Record<BiometricMismatch["kind"], string> = {
  MISSING_ON_SENSOR: "server มี แต่เซนเซอร์ไม่มี",
  ORPHAN_ON_SENSOR: "เซนเซอร์มี แต่ server ไม่รู้จัก (slot กำพร้า)",
  COUNT_DIFFERS: "จำนวนไม่ตรงกัน",
};

export interface BiometricSyncPanelProps {
  settings: BiometricSettings | null;
  overview: BiometricOverview | null;
  jobs: SyncJob[];
  events: SyncEvent[];
  mismatches: BiometricMismatch[];
  companyId: string;
  deviceCode: Map<string, string>;
  employmentName: Map<string, string>;
  canManage: boolean;
}

function Progress({ percent }: { percent: number }) {
  return (
    <div
      className="h-2 w-full overflow-hidden rounded-full bg-(--bg-soft)"
      role="progressbar"
      aria-valuenow={percent}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div className="h-full rounded-full bg-(--tone-ok)" style={{ width: `${percent}%` }} />
    </div>
  );
}

export function BiometricSyncPanel(props: BiometricSyncPanelProps) {
  const { settings, overview, jobs, events, mismatches, companyId, deviceCode, employmentName, canManage } = props;

  if (settings === null) return null; // ไม่มีสิทธิ์อ่าน — ไม่แสดงทั้งส่วน

  const live = settings.server_feature_enabled && settings.central_storage_enabled;
  const failed = jobs.filter((j) => j.status === "FAILED");

  return (
    <div className="mt-6 flex flex-col gap-4">
      {/* ───────── สถานะรวม + ตั้งค่า ───────── */}
      <SectionCard
        title="ลายนิ้วมือกลาง (ลงทะเบียนครั้งเดียว ใช้ได้ทุกเครื่อง)"
        description="template ถูกเข้ารหัสเก็บที่ server และส่งให้แต่ละเครื่องแบบเข้ารหัสเฉพาะเครื่อง — ไม่มีหน้าไหนแสดงข้อมูลลายนิ้วมือ"
        action={
          <Pill tone={live ? "var(--tone-ok)" : "var(--tone-muted)"}>
            {live ? "เปิดใช้งาน" : "ปิดอยู่ (ทำงานเหมือนเดิม)"}
          </Pill>
        }
      >
        {!settings.server_feature_enabled && (
          <p className="mb-3 rounded-(--radius) border border-(--line) bg-(--bg-soft) p-3 text-sm">
            ฟีเจอร์ปิดอยู่ที่ระดับเซิร์ฟเวอร์ (<code>BIOMETRIC_SYNC_ENABLED</code>) —
            ผู้ดูแลระบบต้องเปิดพร้อมตั้งกุญแจตู้เก็บก่อน หลังผ่านการตรวจ PDPA และทดสอบฮาร์ดแวร์จริงแล้วเท่านั้น
          </p>
        )}

        {canManage && (
          <form action={updateBiometricSettingsAction} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <input type="hidden" name="company_id" value={companyId} />

            <label className="flex items-start gap-2 text-sm sm:col-span-3">
              <input
                type="checkbox"
                name="central_storage_enabled"
                defaultChecked={settings.central_storage_enabled}
                className="mt-1"
              />
              <span>
                <strong>เปิดการเก็บลายนิ้วมือกลางของบริษัทนี้</strong>
                <span className="block text-xs text-(--ink-soft)">
                  ปิด = ระบบทำงานแบบเดิม (ลงทะเบียนทีละเครื่อง) · ข้อมูลที่เก็บไว้แล้วไม่ถูกลบเมื่อปิด
                </span>
              </span>
            </label>

            <label className="flex items-start gap-2 text-sm sm:col-span-3">
              <input
                type="checkbox"
                name="pdpa_approved"
                defaultChecked={settings.pdpa_approved_at !== null}
                className="mt-1"
              />
              <span>
                ยืนยันว่าผ่านการประเมิน PDPA/DPIA และได้ความยินยอมจากพนักงานแล้ว
                {settings.pdpa_approved_at && (
                  <span className="block text-xs text-(--ink-soft)">
                    ยืนยันเมื่อ {formatDateTime(settings.pdpa_approved_at)}
                  </span>
                )}
              </span>
            </label>

            <div className="sm:col-span-3">
              <Field label="บันทึกการอนุมัติ PDPA (เลขที่เอกสาร/ผู้อนุมัติ)">
                <input
                  name="pdpa_approval_note"
                  maxLength={1000}
                  defaultValue={settings.pdpa_approval_note}
                  className={inputClass}
                />
              </Field>
            </div>

            <Field label="สิทธิ์ใช้เครื่องเริ่มต้นของพนักงานใหม่">
              <select name="default_access_mode" defaultValue={settings.default_access_mode} className={inputClass}>
                <option value="ALL_DEVICES">ทุกเครื่อง (รวมเครื่องที่เพิ่มภายหลัง)</option>
                <option value="SELECTED">เลือกเฉพาะบางเครื่องรายคน</option>
              </select>
            </Field>

            <Field label="เก็บ template ต้นฉบับหลังพ้นสภาพ (วัน)" hint="0 = ทำลายทันที">
              <input
                type="number"
                name="retention_days_after_termination"
                min={0}
                max={3650}
                defaultValue={settings.retention_days_after_termination}
                className={inputClass}
              />
            </Field>

            <label className="flex items-center gap-2 pt-7 text-sm">
              <input
                type="checkbox"
                name="auto_delete_on_termination"
                defaultChecked={settings.auto_delete_on_termination}
              />
              ลบลายนิ้วมือทุกเครื่องอัตโนมัติเมื่อพ้นสภาพ
            </label>

            <Field label="ลองใหม่สูงสุด (ครั้ง)">
              <input type="number" name="retry_max_attempts" min={1} max={50} defaultValue={settings.retry_max_attempts} className={inputClass} />
            </Field>
            <Field label="รอก่อนลองใหม่ (วินาที)" hint="เพิ่มเป็นทวีคูณ">
              <input type="number" name="retry_backoff_seconds" min={5} max={86400} defaultValue={settings.retry_backoff_seconds} className={inputClass} />
            </Field>
            <Field label="ถือว่าออฟไลน์เมื่อเงียบเกิน (วินาที)">
              <input type="number" name="offline_after_seconds" min={30} max={86400} defaultValue={settings.offline_after_seconds} className={inputClass} />
            </Field>
            <Field label="อายุคำสั่ง sync (วินาที)">
              <input type="number" name="sync_command_ttl_seconds" min={60} max={86400} defaultValue={settings.sync_command_ttl_seconds} className={inputClass} />
            </Field>
            <Field label="อายุคำสั่งลบ (ชั่วโมง)" hint="ยาวกว่าเพื่อรอเครื่องออฟไลน์">
              <input type="number" name="deletion_command_ttl_hours" min={1} max={2160} defaultValue={settings.deletion_command_ttl_hours} className={inputClass} />
            </Field>

            <div className="flex items-end">
              <Button type="submit">บันทึกการตั้งค่า</Button>
            </div>
          </form>
        )}
      </SectionCard>

      {/* ───────── ภาพรวมรายเครื่อง ───────── */}
      {overview && overview.devices.length > 0 && (
        <SectionCard
          title="สถานะรายเครื่อง"
          description="ความจุและ slot ว่างมาจากที่เซนเซอร์รายงานจริง ไม่ใช่ค่าที่ตั้งไว้ในระบบ"
          action={
            canManage && live ? (
              <form action={resyncBiometricAction} className="flex items-center gap-2">
                {failed.length > 0 && <Pill tone="var(--danger)">ล้มเหลว {failed.length}</Pill>}
                <Button type="submit" size="sm">
                  {failed.length > 0 ? "ลองใหม่ที่ล้มเหลว + Sync ที่ค้าง" : "Sync ที่ค้างทั้งหมด"}
                </Button>
              </form>
            ) : undefined
          }
        >
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {overview.devices.map((d) => {
              const jobCounts = Object.entries(d.jobs).filter(([, n]) => n > 0);
              return (
                <div key={d.device_id} className="rounded-(--radius) border border-(--line) p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-mono text-sm font-semibold">{d.device_code}</p>
                      <p className="text-xs text-(--ink-soft)">{d.name}</p>
                    </div>
                    <Pill tone={d.online ? "var(--tone-ok)" : "var(--tone-muted)"}>
                      {d.online ? "ออนไลน์" : "ออฟไลน์"}
                    </Pill>
                  </div>

                  <dl className="mt-3 grid grid-cols-3 gap-2 text-center text-xs">
                    <div>
                      <dt className="text-(--ink-soft)">ในเซนเซอร์</dt>
                      <dd className="text-lg font-bold">{d.sensor_template_count ?? "—"}</dd>
                    </div>
                    <div>
                      <dt className="text-(--ink-soft)">ความจุ</dt>
                      <dd className="text-lg font-bold">{d.sensor_capacity ?? "—"}</dd>
                    </div>
                    <div>
                      <dt className="text-(--ink-soft)">ว่าง</dt>
                      <dd className="text-lg font-bold">{d.free_slots ?? "—"}</dd>
                    </div>
                  </dl>

                  <div className="mt-3">
                    <div className="mb-1 flex justify-between text-xs text-(--ink-soft)">
                      <span>ความคืบหน้า sync</span>
                      <span>{d.progress_percent}%</span>
                    </div>
                    <Progress percent={d.progress_percent} />
                  </div>

                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {jobCounts.length === 0 ? (
                      <span className="text-xs text-(--ink-soft)">ยังไม่มีงาน sync</span>
                    ) : (
                      jobCounts.map(([status, n]) => {
                        const meta = SYNC_STATUS[status as SyncJobStatus];
                        return (
                          <Pill key={status} tone={meta?.tone}>
                            {meta?.label ?? status} {n}
                          </Pill>
                        );
                      })
                    )}
                    {d.mismatch_count > 0 && (
                      <Pill tone="var(--danger)">ไม่ตรงกัน {d.mismatch_count}</Pill>
                    )}
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-(--ink-soft)">
                    <span>sync ล่าสุด {formatDateTime(d.last_synced_at)}</span>
                    {canManage && live && (
                      <form action={resyncBiometricAction}>
                        <input type="hidden" name="deviceId" value={d.device_id} />
                        <Button type="submit" size="sm" variant="outline">Sync เครื่องนี้</Button>
                      </form>
                    )}
                  </div>

                  {canManage && live && <ImportExistingForm deviceId={d.device_id} deviceCode={d.device_code} />}
                </div>
              );
            })}
          </div>
        </SectionCard>
      )}

      {/* ───────── แจ้งเตือนความไม่ตรงกัน ───────── */}
      {mismatches.length > 0 && (
        <SectionCard
          title="ข้อมูลระหว่าง server กับเซนเซอร์ไม่ตรงกัน"
          description="ระบบซ่อม “server มีแต่เซนเซอร์ไม่มี” ให้อัตโนมัติ · slot กำพร้าต้องให้คนตัดสินใจเพราะอาจเป็นลายนิ้วที่ลงไว้ก่อนใช้ระบบกลาง"
        >
          <DataTable head={["เครื่อง", "ประเภท", "Slot", "พนักงาน", "รายละเอียด", ...(canManage ? ["จัดการ"] : [])]}>
            {mismatches.map((m, i) => (
              <tr key={`${m.device_id}-${m.kind}-${m.template_slot ?? i}`} className="hover:bg-(--bg-soft)">
                <Td className="font-mono text-xs">{deviceCode.get(m.device_id) ?? "—"}</Td>
                <Td><Pill tone="var(--danger)">{MISMATCH_LABEL[m.kind]}</Pill></Td>
                <Td className="font-mono">{m.template_slot ?? "—"}</Td>
                <Td>{m.employment_id ? (employmentName.get(m.employment_id) ?? "—") : "—"}</Td>
                <Td className="text-xs">{m.detail}</Td>
                {canManage && (
                  <Td>
                    {m.kind === "ORPHAN_ON_SENSOR" && m.template_slot !== null && live ? (
                      <form action={clearOrphanSlotAction}>
                        <input type="hidden" name="deviceId" value={m.device_id} />
                        <input type="hidden" name="slot" value={m.template_slot} />
                        <Button type="submit" size="sm" variant="danger">ลบ slot นี้จากเครื่อง</Button>
                      </form>
                    ) : null}
                  </Td>
                )}
              </tr>
            ))}
          </DataTable>
        </SectionCard>
      )}

      {/* ───────── งาน sync รายพนักงาน/รายเครื่อง ───────── */}
      <SectionCard title="สถานะ sync รายพนักงาน × เครื่อง" description="แสดงล่าสุด 200 รายการ · ข้อความผิดพลาดไม่มีข้อมูลลายนิ้วมือ">
        {jobs.length === 0 ? (
          <EmptyState>ยังไม่มีงาน sync</EmptyState>
        ) : (
          <DataTable head={["พนักงาน", "เครื่อง", "Slot", "สถานะ", "ลองแล้ว", "ล่าสุด", "ข้อผิดพลาด", ...(canManage ? [""] : [])]}>
            {jobs.map((j) => {
              const meta = SYNC_STATUS[j.status];
              return (
                <tr key={j.id} className="hover:bg-(--bg-soft)">
                  <Td className="font-medium">{employmentName.get(j.employment_id) ?? "—"}</Td>
                  <Td className="font-mono text-xs">
                    {deviceCode.get(j.device_id) ?? "—"}
                    {j.is_source && <span className="ml-1 text-(--ink-soft)">(ต้นทาง)</span>}
                  </Td>
                  <Td className="font-mono">{j.template_slot ?? "—"}</Td>
                  <Td><Pill tone={meta.tone}>{meta.label}</Pill></Td>
                  <Td className="text-xs">{j.attempts}/{j.max_attempts}</Td>
                  <Td className="text-xs">{formatDateTime(j.synced_at ?? j.last_attempt_at)}</Td>
                  <Td className="max-w-56 text-xs"><span className="block truncate" title={j.last_error ?? ""}>{j.last_error ?? "—"}</span></Td>
                  {canManage && (
                    <Td>
                      {["FAILED", "RETRYING", "PENDING"].includes(j.stored_status) && (
                        <form action={retryBiometricJobAction}>
                          <input type="hidden" name="jobId" value={j.id} />
                          <Button type="submit" size="sm" variant="outline">ลองใหม่</Button>
                        </form>
                      )}
                    </Td>
                  )}
                </tr>
              );
            })}
          </DataTable>
        )}
      </SectionCard>

      {/* ───────── ประวัติ ───────── */}
      <SectionCard title="ประวัติ sync / audit" description="เหตุการณ์ล่าสุด 100 รายการ (ไม่มีข้อมูลลายนิ้วมือ)">
        {events.length === 0 ? (
          <EmptyState>ยังไม่มีเหตุการณ์</EmptyState>
        ) : (
          <DataTable head={["เวลา", "เหตุการณ์", "เครื่อง", "พนักงาน", "รายละเอียด"]}>
            {events.map((e) => (
              <tr key={e.id} className="hover:bg-(--bg-soft)">
                <Td className="text-xs">{formatDateTime(e.created_at)}</Td>
                <Td className="font-mono text-xs">{e.event_type}</Td>
                <Td className="font-mono text-xs">{e.device_id ? (deviceCode.get(e.device_id) ?? "—") : "—"}</Td>
                <Td>{e.employment_id ? (employmentName.get(e.employment_id) ?? "—") : "—"}</Td>
                <Td className="max-w-64 text-xs">
                  <span className="block truncate" title={JSON.stringify(e.detail)}>
                    {Object.keys(e.detail).length === 0 ? "—" : JSON.stringify(e.detail)}
                  </span>
                </Td>
              </tr>
            ))}
          </DataTable>
        )}
      </SectionCard>
    </div>
  );
}
