-- Centralized encrypted biometric template storage + multi-device sync
--
-- ที่มา: docs/audit/fingerprint-multi-device-sync-audit.md (แนวทาง A)
-- ลงทะเบียนนิ้วที่เครื่องต้นทางครั้งเดียว → เก็บเข้ารหัสใน vault → แจกจ่ายไปเครื่องที่ได้รับสิทธิ์
--
-- ปิดไว้เป็นค่าเริ่มต้น: ต้องเปิดทั้ง BIOMETRIC_SYNC_ENABLED (env) และ
-- biometric_settings.central_storage_enabled (ต่อบริษัท ซึ่งต้องบันทึกการอนุมัติ PDPA)
--
-- ข้อห้ามที่ schema นี้บังคับ:
--   * ไม่มีคอลัมน์ template แบบ plaintext — มีแต่ ciphertext + wrapped_dek
--   * ไม่มีคอลัมน์เก็บภาพลายนิ้วมือ
--   * เมื่อลบ (DELETED) ciphertext/wrapped_dek ต้องเป็น NULL (secure deletion)
--
-- Rollback: packages/workforce/db/rollbacks/0027_biometric_central_sync.down.sql

-- ---------------------------------------------------------------------------
-- Settings ต่อบริษัท — ห้าม hard code ค่าธุรกิจ
-- ---------------------------------------------------------------------------

CREATE TABLE workforce.biometric_settings (
  tenant_id                      uuid NOT NULL REFERENCES workforce.tenants (id),
  company_id                     uuid NOT NULL REFERENCES workforce.companies (id),
  -- master switch ระดับบริษัท; false = ระบบทำงานเหมือนก่อน migration นี้
  central_storage_enabled        boolean NOT NULL DEFAULT false,
  -- บันทึกว่าใครอนุมัติ PDPA/DPIA เมื่อใด (บังคับก่อนเปิดใช้)
  pdpa_approved_at               timestamptz,
  pdpa_approved_by               uuid,
  pdpa_approval_note             text NOT NULL DEFAULT '',
  -- พนักงานใหม่ได้สิทธิ์ทุกเครื่องหรือไม่ ถ้าไม่มี policy รายคน
  default_access_mode            text NOT NULL DEFAULT 'ALL_DEVICES'
                                   CHECK (default_access_mode IN ('ALL_DEVICES', 'SELECTED')),
  -- ลบ template ใน vault หลังลาออกกี่วัน (0 = ทันที)
  retention_days_after_termination integer NOT NULL DEFAULT 0 CHECK (retention_days_after_termination >= 0),
  -- ลาออกแล้วสร้าง deletion job ทุกเครื่องอัตโนมัติ (R1)
  auto_delete_on_termination     boolean NOT NULL DEFAULT true,
  -- retry
  retry_max_attempts             integer NOT NULL DEFAULT 5 CHECK (retry_max_attempts BETWEEN 1 AND 50),
  retry_backoff_seconds          integer NOT NULL DEFAULT 60 CHECK (retry_backoff_seconds BETWEEN 5 AND 86400),
  -- เครื่องไม่ส่ง heartbeat เกินนี้ = OFFLINE (derived ไม่เก็บสถานะ)
  offline_after_seconds          integer NOT NULL DEFAULT 180 CHECK (offline_after_seconds BETWEEN 30 AND 86400),
  -- อายุคำสั่ง sync/upload ที่ออกให้เครื่อง "ตอนเครื่อง poll อยู่" (ออนไลน์อยู่จริง) จึงสั้นได้;
  -- ถ้าไม่ ACK ภายในนี้คำสั่งหมดอายุและ job เข้า RETRYING พร้อม backoff
  sync_command_ttl_seconds       integer NOT NULL DEFAULT 600 CHECK (sync_command_ttl_seconds BETWEEN 60 AND 86400),
  -- คำสั่งลบที่ออกทันทีตอนลาออกแม้เครื่อง offline ต้องอยู่ได้นานกว่า
  deletion_command_ttl_hours     integer NOT NULL DEFAULT 168 CHECK (deletion_command_ttl_hours BETWEEN 1 AND 2160),
  enroll_command_ttl_seconds     integer NOT NULL DEFAULT 600 CHECK (enroll_command_ttl_seconds BETWEEN 60 AND 3600),
  -- ตรวจ reconcile เครื่องอย่างน้อยทุกกี่วินาที
  reconcile_interval_seconds     integer NOT NULL DEFAULT 300 CHECK (reconcile_interval_seconds BETWEEN 30 AND 86400),
  created_at                     timestamptz NOT NULL DEFAULT now(),
  updated_at                     timestamptz NOT NULL DEFAULT now(),
  updated_by                     uuid,
  PRIMARY KEY (tenant_id, company_id),
  -- เปิดใช้ได้ก็ต่อเมื่อมีบันทึกการอนุมัติ PDPA
  CHECK (central_storage_enabled = false OR pdpa_approved_at IS NOT NULL)
);

-- ---------------------------------------------------------------------------
-- Vault: template เข้ารหัส (envelope encryption: DEK ต่อ record + KEK จาก secret store)
-- ---------------------------------------------------------------------------

CREATE TABLE workforce.biometric_templates (
  id                   uuid PRIMARY KEY,
  tenant_id            uuid NOT NULL REFERENCES workforce.tenants (id),
  company_id           uuid NOT NULL REFERENCES workforce.companies (id),
  employment_id        uuid NOT NULL REFERENCES workforce.employments (id),
  finger_position      text NOT NULL DEFAULT '',
  version              integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  -- AES-256-GCM(template) ด้วย DEK ของ record นี้; NULL เมื่อถูกลบ
  ciphertext           bytea,
  -- DEK ที่ห่อด้วย KEK; NULL เมื่อถูกลบ (crypto-shredding)
  wrapped_dek          bytea,
  key_id               text NOT NULL,
  -- sha256 ของ template ต้นฉบับ ใช้ตรวจความสมบูรณ์ตอนแจก/ACK (ไม่ใช่ตัว template)
  template_hash        bytea NOT NULL,
  template_size        integer NOT NULL CHECK (template_size BETWEEN 1 AND 4096),
  source_device_id     uuid REFERENCES workforce.devices (id),
  source_kind          text NOT NULL DEFAULT 'ENROLL' CHECK (source_kind IN ('ENROLL', 'IMPORT')),
  status               text NOT NULL DEFAULT 'ACTIVE'
                         CHECK (status IN ('ACTIVE', 'SUPERSEDED', 'DELETE_PENDING', 'DELETED')),
  -- DELETE_PENDING จะถูกลบจริงเมื่อถึงเวลานี้ (retention)
  purge_after          timestamptz,
  created_at           timestamptz NOT NULL DEFAULT now(),
  created_by           uuid,
  deleted_at           timestamptz,
  CHECK (status = 'DELETED' OR (ciphertext IS NOT NULL AND wrapped_dek IS NOT NULL)),
  CHECK (status <> 'DELETED' OR (ciphertext IS NULL AND wrapped_dek IS NULL))
);
-- หนึ่งพนักงาน หนึ่งตำแหน่งนิ้ว มี template ACTIVE ได้ชุดเดียว
CREATE UNIQUE INDEX biometric_templates_active_key
  ON workforce.biometric_templates (employment_id, finger_position)
  WHERE status = 'ACTIVE';
CREATE INDEX biometric_templates_employment_idx
  ON workforce.biometric_templates (tenant_id, employment_id, status);
CREATE INDEX biometric_templates_purge_idx
  ON workforce.biometric_templates (purge_after) WHERE status = 'DELETE_PENDING';

-- ---------------------------------------------------------------------------
-- สิทธิ์การสแกนรายเครื่อง (ทุกสาขา หรือกำหนดรายเครื่อง)
-- ---------------------------------------------------------------------------

CREATE TABLE workforce.biometric_access_policies (
  tenant_id     uuid NOT NULL REFERENCES workforce.tenants (id),
  employment_id uuid NOT NULL REFERENCES workforce.employments (id),
  mode          text NOT NULL CHECK (mode IN ('ALL_DEVICES', 'SELECTED')),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  updated_by    uuid,
  PRIMARY KEY (tenant_id, employment_id)
);

CREATE TABLE workforce.biometric_device_grants (
  tenant_id     uuid NOT NULL REFERENCES workforce.tenants (id),
  employment_id uuid NOT NULL REFERENCES workforce.employments (id),
  device_id     uuid NOT NULL REFERENCES workforce.devices (id),
  granted_at    timestamptz NOT NULL DEFAULT now(),
  granted_by    uuid,
  PRIMARY KEY (tenant_id, employment_id, device_id)
);

-- ---------------------------------------------------------------------------
-- Sync jobs: template × เครื่อง
-- ---------------------------------------------------------------------------

CREATE TABLE workforce.biometric_sync_jobs (
  id              uuid PRIMARY KEY,
  tenant_id       uuid NOT NULL REFERENCES workforce.tenants (id),
  template_id     uuid NOT NULL REFERENCES workforce.biometric_templates (id),
  employment_id   uuid NOT NULL REFERENCES workforce.employments (id),
  device_id       uuid NOT NULL REFERENCES workforce.devices (id),
  -- แถว slot-mapping เดิม: server จัด slot ให้ต่อเครื่อง (ไม่ใช้เลข slot ของเครื่องต้นทางซ้ำ)
  enrollment_id   uuid REFERENCES workforce.biometric_enrollments (id),
  template_slot   integer CHECK (template_slot IS NULL OR template_slot >= 0),
  -- OFFLINE ไม่เก็บ: คำนวณจาก devices.last_seen_at ตอนอ่าน
  status          text NOT NULL DEFAULT 'PENDING'
                    CHECK (status IN ('PENDING', 'SYNCING', 'SYNCED', 'FAILED', 'RETRYING',
                                      'REVOKED', 'DELETE_PENDING', 'DELETED')),
  is_source       boolean NOT NULL DEFAULT false,
  attempts        integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts    integer NOT NULL DEFAULT 5 CHECK (max_attempts >= 1),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  command_id      uuid REFERENCES workforce.device_commands (id),
  last_error      text,
  last_attempt_at timestamptz,
  synced_at       timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
-- template เดียวมี job ที่ยังไม่จบได้ job เดียวต่อเครื่อง → ป้องกันสร้างซ้ำ/ACK ซ้ำ
CREATE UNIQUE INDEX biometric_sync_jobs_live_key
  ON workforce.biometric_sync_jobs (template_id, device_id)
  WHERE status NOT IN ('REVOKED', 'DELETED');
CREATE INDEX biometric_sync_jobs_device_idx
  ON workforce.biometric_sync_jobs (tenant_id, device_id, status, next_attempt_at);
CREATE INDEX biometric_sync_jobs_employment_idx
  ON workforce.biometric_sync_jobs (tenant_id, employment_id);

-- ประวัติ sync (ไม่เก็บ template/secret ใน detail)
CREATE TABLE workforce.biometric_sync_events (
  id            uuid PRIMARY KEY,
  tenant_id     uuid NOT NULL REFERENCES workforce.tenants (id),
  job_id        uuid REFERENCES workforce.biometric_sync_jobs (id),
  template_id   uuid REFERENCES workforce.biometric_templates (id),
  employment_id uuid REFERENCES workforce.employments (id),
  device_id     uuid REFERENCES workforce.devices (id),
  event_type    text NOT NULL,
  detail        jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX biometric_sync_events_job_idx
  ON workforce.biometric_sync_events (tenant_id, job_id, created_at);
CREATE INDEX biometric_sync_events_time_idx
  ON workforce.biometric_sync_events (tenant_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- ขยายตารางเดิม (ไม่ลบ/ไม่เปลี่ยนความหมายของข้อมูลเดิม)
-- ---------------------------------------------------------------------------

-- ข้อมูลเซ็นเซอร์ที่เครื่องรายงานผ่าน heartbeat — เป็นเลข/bitmap ไม่ใช่ template
ALTER TABLE workforce.devices
  ADD COLUMN sensor_capacity      integer CHECK (sensor_capacity IS NULL OR sensor_capacity > 0),
  ADD COLUMN sensor_slots         bytea,
  ADD COLUMN sensor_reported_at   timestamptz,
  ADD COLUMN last_reconciled_at   timestamptz;

-- ชนิดคำสั่งใหม่: SYNC_TEMPLATE (รับ template มาลง slot), UPLOAD_TEMPLATE (อ่านจาก slot ส่งขึ้น vault)
ALTER TABLE workforce.device_commands DROP CONSTRAINT IF EXISTS device_commands_command_type_check;
ALTER TABLE workforce.device_commands
  ADD CONSTRAINT device_commands_command_type_check
  CHECK (command_type IN (
    'ENROLL_BIOMETRIC', 'DELETE_BIOMETRIC', 'CLEAR_SENSOR',
    'UPDATE_CONFIG', 'REBOOT', 'SYNC_TEMPLATE', 'UPLOAD_TEMPLATE'
  ));

-- สถานะ enrollment ใหม่: SUSPENDED (ระงับทันที ไม่ถูก resolve เป็นเวลาทำงาน) และ DELETE_PENDING
-- ทั้งสองยังถือว่า slot "ถูกครอง" จนกว่าเครื่องจะ ACK การลบ — กัน slot ถูก reuse แล้ว match ผิดคน
ALTER TABLE workforce.biometric_enrollments DROP CONSTRAINT IF EXISTS biometric_enrollments_status_check;
ALTER TABLE workforce.biometric_enrollments
  ADD CONSTRAINT biometric_enrollments_status_check
  CHECK (status IN ('PENDING', 'ACTIVE', 'SUSPENDED', 'DELETE_PENDING', 'DELETED'));

ALTER TABLE workforce.biometric_enrollments
  ADD COLUMN template_id uuid REFERENCES workforce.biometric_templates (id),
  ADD COLUMN source text NOT NULL DEFAULT 'LOCAL' CHECK (source IN ('LOCAL', 'SYNC', 'IMPORT'));

DROP INDEX workforce.biometric_enrollments_device_slot_key;
CREATE UNIQUE INDEX biometric_enrollments_device_slot_key
  ON workforce.biometric_enrollments (device_id, template_slot)
  WHERE status IN ('PENDING', 'ACTIVE', 'SUSPENDED', 'DELETE_PENDING');

-- ---------------------------------------------------------------------------
-- RLS + grants (แบบเดียวกับ 0002)
-- ---------------------------------------------------------------------------

ALTER TABLE workforce.biometric_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE workforce.biometric_settings FORCE ROW LEVEL SECURITY;
CREATE POLICY biometric_settings_isolation ON workforce.biometric_settings
  USING (tenant_id = workforce.current_tenant_id())
  WITH CHECK (tenant_id = workforce.current_tenant_id());

ALTER TABLE workforce.biometric_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE workforce.biometric_templates FORCE ROW LEVEL SECURITY;
CREATE POLICY biometric_templates_isolation ON workforce.biometric_templates
  USING (tenant_id = workforce.current_tenant_id())
  WITH CHECK (tenant_id = workforce.current_tenant_id());

ALTER TABLE workforce.biometric_access_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE workforce.biometric_access_policies FORCE ROW LEVEL SECURITY;
CREATE POLICY biometric_access_policies_isolation ON workforce.biometric_access_policies
  USING (tenant_id = workforce.current_tenant_id())
  WITH CHECK (tenant_id = workforce.current_tenant_id());

ALTER TABLE workforce.biometric_device_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE workforce.biometric_device_grants FORCE ROW LEVEL SECURITY;
CREATE POLICY biometric_device_grants_isolation ON workforce.biometric_device_grants
  USING (tenant_id = workforce.current_tenant_id())
  WITH CHECK (tenant_id = workforce.current_tenant_id());

ALTER TABLE workforce.biometric_sync_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE workforce.biometric_sync_jobs FORCE ROW LEVEL SECURITY;
CREATE POLICY biometric_sync_jobs_isolation ON workforce.biometric_sync_jobs
  USING (tenant_id = workforce.current_tenant_id())
  WITH CHECK (tenant_id = workforce.current_tenant_id());

ALTER TABLE workforce.biometric_sync_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE workforce.biometric_sync_events FORCE ROW LEVEL SECURITY;
CREATE POLICY biometric_sync_events_isolation ON workforce.biometric_sync_events
  USING (tenant_id = workforce.current_tenant_id())
  WITH CHECK (tenant_id = workforce.current_tenant_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON
  workforce.biometric_settings,
  workforce.biometric_templates,
  workforce.biometric_access_policies,
  workforce.biometric_device_grants,
  workforce.biometric_sync_jobs,
  workforce.biometric_sync_events
TO workforce_app;
