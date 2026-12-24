-- TOR แถว 7, 65: ตารางข้อมูลบริษัท 7 ตารางที่เดิมรู้บริษัทผ่านตารางแม่ ให้มี org_id ของตัวเอง
-- ฐานข้อมูลเติมให้เองทุกครั้งที่เขียน (โค้ดเดิมไม่ต้องแก้) และไม่รับค่าที่ไม่ตรงกับตารางแม่
-- org_id ว่างได้เฉพาะแถวที่แม่ไม่มีบริษัท: ผู้ดูแลแพลตฟอร์ม บทบาทกลาง และประวัติที่ไม่มีผู้ใช้
--
-- รันซ้ำได้ · COMMIT คั่นแต่ละช่วงโดยตั้งใจ (Prisma ส่งทั้งไฟล์เป็น transaction เดียว ไม่คั่น = ล็อกค้างตลอดการเติมค่า)
-- รอล็อกเกิน 3 วินาที = หยุด ไม่ค้างเว็บ แล้วสั่งใหม่:
--   prisma migrate resolve --rolled-back 20261224120000_org_id_everywhere  แล้ว  pnpm db:deploy
SET lock_timeout = '3s';

-- ── ลูก: เติมจากแม่ / ปฏิเสธค่าที่ไม่ตรง ──
-- FOR KEY SHARE = ล็อกเดียวกับที่ FK ใช้อยู่แล้ว ไม่ชนการแก้ข้อมูลผู้ใช้ทั่วไป ชนเฉพาะตอนกำลังย้ายบริษัท (core.org_id_moved)
CREATE OR REPLACE FUNCTION core.fill_org_id() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  want text;
BEGIN
  CASE TG_TABLE_SCHEMA || '.' || TG_TABLE_NAME
    WHEN 'company_files.file_versions', 'company_files.file_share_links' THEN
      SELECT p.org_id INTO want FROM company_files.files p WHERE p.id = NEW.file_id FOR KEY SHARE;
    WHEN 'core.department_heads' THEN
      SELECT p.org_id INTO want FROM core.departments p WHERE p.id = NEW.department_id FOR KEY SHARE;
    WHEN 'core.role_permissions' THEN
      SELECT p.org_id INTO want FROM core.roles p WHERE p.id = NEW.role_id FOR KEY SHARE;
    WHEN 'core.user_roles', 'core.refresh_tokens', 'core.audit_logs' THEN
      SELECT p.org_id INTO want FROM core.users p WHERE p.id = NEW.user_id FOR KEY SHARE;
  END CASE;
  -- ไม่ได้ส่งมา หรือย้ายแม่โดยไม่ได้แตะ org_id = คิดให้ใหม่
  IF NEW.org_id IS NULL THEN
    NEW.org_id := want;
  ELSIF TG_OP = 'UPDATE' AND NEW.org_id IS NOT DISTINCT FROM OLD.org_id THEN
    NEW.org_id := want;
  ELSIF NEW.org_id IS DISTINCT FROM want THEN
    RAISE EXCEPTION 'org_id ของ %.% ไม่ตรงกับตารางแม่ (ได้ %, ต้องเป็น %)', TG_TABLE_SCHEMA, TG_TABLE_NAME, NEW.org_id, COALESCE(want, 'ว่าง')
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END $$;

-- ── แม่ย้ายบริษัท: แถวลูกย้ายตาม · audit_logs ไม่ตาม เพราะเป็นประวัติว่าตอนนั้นอยู่บริษัทไหน ──
CREATE OR REPLACE FUNCTION core.org_id_moved() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF TG_WHEN = 'BEFORE' THEN
    -- รอแถวลูกที่กำลังเพิ่มค้างอยู่ให้จบก่อน และให้ตัวที่มาทีหลังรออ่านบริษัทใหม่
    EXECUTE format('SELECT 1 FROM %I.%I WHERE id = $1 FOR UPDATE', TG_TABLE_SCHEMA, TG_TABLE_NAME) USING OLD.id;
    RETURN NEW;
  END IF;
  CASE TG_TABLE_SCHEMA || '.' || TG_TABLE_NAME
    WHEN 'core.users' THEN
      UPDATE core.user_roles SET org_id = NEW.org_id WHERE user_id = NEW.id AND org_id IS DISTINCT FROM NEW.org_id;
      UPDATE core.refresh_tokens SET org_id = NEW.org_id WHERE user_id = NEW.id AND org_id IS DISTINCT FROM NEW.org_id;
    WHEN 'core.roles' THEN
      UPDATE core.role_permissions SET org_id = NEW.org_id WHERE role_id = NEW.id AND org_id IS DISTINCT FROM NEW.org_id;
    WHEN 'core.departments' THEN
      UPDATE core.department_heads SET org_id = NEW.org_id WHERE department_id = NEW.id AND org_id IS DISTINCT FROM NEW.org_id;
    WHEN 'company_files.files' THEN
      UPDATE company_files.file_versions SET org_id = NEW.org_id WHERE file_id = NEW.id AND org_id IS DISTINCT FROM NEW.org_id;
      UPDATE company_files.file_share_links SET org_id = NEW.org_id WHERE file_id = NEW.id AND org_id IS DISTINCT FROM NEW.org_id;
  END CASE;
  RETURN NULL;
END $$;
COMMIT;

-- ── 1) เพิ่มช่องว่าง + ตัวเติม ทีละตาราง: แก้แค่โครง ไม่เขียนแถวเดิมใหม่ ล็อกชั่วพริบตา ──
DO $$ BEGIN
  ALTER TABLE company_files.file_versions ADD COLUMN IF NOT EXISTS org_id text;
  CREATE OR REPLACE TRIGGER fill_org_id BEFORE INSERT OR UPDATE OF org_id, file_id ON company_files.file_versions FOR EACH ROW EXECUTE FUNCTION core.fill_org_id();
END $$;
COMMIT;
DO $$ BEGIN
  ALTER TABLE company_files.file_share_links ADD COLUMN IF NOT EXISTS org_id text;
  CREATE OR REPLACE TRIGGER fill_org_id BEFORE INSERT OR UPDATE OF org_id, file_id ON company_files.file_share_links FOR EACH ROW EXECUTE FUNCTION core.fill_org_id();
END $$;
COMMIT;
DO $$ BEGIN
  ALTER TABLE core.department_heads ADD COLUMN IF NOT EXISTS org_id text;
  CREATE OR REPLACE TRIGGER fill_org_id BEFORE INSERT OR UPDATE OF org_id, department_id ON core.department_heads FOR EACH ROW EXECUTE FUNCTION core.fill_org_id();
END $$;
COMMIT;
DO $$ BEGIN
  ALTER TABLE core.role_permissions ADD COLUMN IF NOT EXISTS org_id text;
  CREATE OR REPLACE TRIGGER fill_org_id BEFORE INSERT OR UPDATE OF org_id, role_id ON core.role_permissions FOR EACH ROW EXECUTE FUNCTION core.fill_org_id();
END $$;
COMMIT;
DO $$ BEGIN
  ALTER TABLE core.user_roles ADD COLUMN IF NOT EXISTS org_id text;
  CREATE OR REPLACE TRIGGER fill_org_id BEFORE INSERT OR UPDATE OF org_id, user_id ON core.user_roles FOR EACH ROW EXECUTE FUNCTION core.fill_org_id();
END $$;
COMMIT;
DO $$ BEGIN
  ALTER TABLE core.refresh_tokens ADD COLUMN IF NOT EXISTS org_id text;
  CREATE OR REPLACE TRIGGER fill_org_id BEFORE INSERT OR UPDATE OF org_id, user_id ON core.refresh_tokens FOR EACH ROW EXECUTE FUNCTION core.fill_org_id();
END $$;
COMMIT;
-- audit_logs: ตอนเพิ่มเท่านั้น — การแก้ทุกแบบถูก audit_logs_guard ห้ามอยู่แล้ว และตอนลบผู้ใช้ (FK ล้าง user_id) org_id ต้องอยู่เหมือนเดิม
DO $$ BEGIN
  ALTER TABLE core.audit_logs ADD COLUMN IF NOT EXISTS org_id text;
  CREATE OR REPLACE TRIGGER fill_org_id BEFORE INSERT ON core.audit_logs FOR EACH ROW EXECUTE FUNCTION core.fill_org_id();
END $$;
COMMIT;

-- ── 2) ตัวตามเมื่อแม่ย้ายบริษัท ──
DO $$ BEGIN
  CREATE OR REPLACE TRIGGER org_id_move_lock BEFORE UPDATE OF org_id ON core.users FOR EACH ROW WHEN (OLD.org_id IS DISTINCT FROM NEW.org_id) EXECUTE FUNCTION core.org_id_moved();
  CREATE OR REPLACE TRIGGER org_id_moved AFTER UPDATE OF org_id ON core.users FOR EACH ROW WHEN (OLD.org_id IS DISTINCT FROM NEW.org_id) EXECUTE FUNCTION core.org_id_moved();
END $$;
COMMIT;
DO $$ BEGIN
  CREATE OR REPLACE TRIGGER org_id_move_lock BEFORE UPDATE OF org_id ON core.roles FOR EACH ROW WHEN (OLD.org_id IS DISTINCT FROM NEW.org_id) EXECUTE FUNCTION core.org_id_moved();
  CREATE OR REPLACE TRIGGER org_id_moved AFTER UPDATE OF org_id ON core.roles FOR EACH ROW WHEN (OLD.org_id IS DISTINCT FROM NEW.org_id) EXECUTE FUNCTION core.org_id_moved();
END $$;
COMMIT;
DO $$ BEGIN
  CREATE OR REPLACE TRIGGER org_id_move_lock BEFORE UPDATE OF org_id ON core.departments FOR EACH ROW WHEN (OLD.org_id IS DISTINCT FROM NEW.org_id) EXECUTE FUNCTION core.org_id_moved();
  CREATE OR REPLACE TRIGGER org_id_moved AFTER UPDATE OF org_id ON core.departments FOR EACH ROW WHEN (OLD.org_id IS DISTINCT FROM NEW.org_id) EXECUTE FUNCTION core.org_id_moved();
END $$;
COMMIT;
DO $$ BEGIN
  CREATE OR REPLACE TRIGGER org_id_move_lock BEFORE UPDATE OF org_id ON company_files.files FOR EACH ROW WHEN (OLD.org_id IS DISTINCT FROM NEW.org_id) EXECUTE FUNCTION core.org_id_moved();
  CREATE OR REPLACE TRIGGER org_id_moved AFTER UPDATE OF org_id ON company_files.files FOR EACH ROW WHEN (OLD.org_id IS DISTINCT FROM NEW.org_id) EXECUTE FUNCTION core.org_id_moved();
END $$;
COMMIT;

-- ── 3) เติมแถวเดิม ──
-- ตารางเล็ก: ปิดตัวบันทึก capture_change เฉพาะใน transaction นี้ ไม่งั้น core.data_changes ได้แถวขยะเท่าจำนวนแถว ลบไม่ได้ 90 วัน
-- (คนอื่นเขียนตารางนั้นได้หลังจบ จึงไม่มีการแก้จริงที่หลุดบันทึก) · ปิด-เปิด ไม่ลบทิ้ง เพราะ COMMENT ของ trigger เก็บลายนิ้วมือไว้
CREATE OR REPLACE FUNCTION pg_temp.fill_small(child regclass, parent regclass, fk text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  quiet boolean := EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = child AND t.tgname = 'capture_change' AND t.tgenabled = 'O');
BEGIN
  IF quiet THEN EXECUTE format('ALTER TABLE %s DISABLE TRIGGER capture_change', child); END IF;
  EXECUTE format('UPDATE %s c SET org_id = p.org_id FROM %s p WHERE p.id = c.%I AND c.org_id IS DISTINCT FROM p.org_id', child, parent, fk);
  IF quiet THEN EXECUTE format('ALTER TABLE %s ENABLE TRIGGER capture_change', child); END IF;
END $$;
COMMIT;
DO $$ BEGIN PERFORM pg_temp.fill_small('company_files.file_versions', 'company_files.files', 'file_id'); END $$;
COMMIT;
DO $$ BEGIN PERFORM pg_temp.fill_small('company_files.file_share_links', 'company_files.files', 'file_id'); END $$;
COMMIT;
DO $$ BEGIN PERFORM pg_temp.fill_small('core.department_heads', 'core.departments', 'department_id'); END $$;
COMMIT;
DO $$ BEGIN PERFORM pg_temp.fill_small('core.role_permissions', 'core.roles', 'role_id'); END $$;
COMMIT;
DO $$ BEGIN PERFORM pg_temp.fill_small('core.user_roles', 'core.users', 'user_id'); END $$;
COMMIT;

-- refresh_tokens อาจใหญ่ (หมุนใบทุกครั้งที่ต่ออายุ ไม่มีการล้าง): ใบที่ตายแล้วก่อน ใบที่ยังใช้อยู่แยกเป็นช่วงสั้น ๆ คนต่ออายุจะได้ไม่ต้องรอ
UPDATE core.refresh_tokens c SET org_id = p.org_id FROM core.users p
 WHERE p.id = c.user_id AND c.org_id IS DISTINCT FROM p.org_id AND (c.revoked_at IS NOT NULL OR c.expires_at < (now() AT TIME ZONE 'utc'));
COMMIT;
UPDATE core.refresh_tokens c SET org_id = p.org_id FROM core.users p
 WHERE p.id = c.user_id AND c.org_id IS DISTINCT FROM p.org_id;
COMMIT;

-- audit_logs (ใหญ่ที่สุด) แก้ไม่ได้ด้วย audit_logs_guard และต้องเป็นแบบนั้นต่อไป: ใน transaction นี้เท่านั้น สลับตัวกันเป็นรุ่นที่ยอม
-- "org_id จากว่างเป็นมีค่า อย่างอื่นเหมือนเดิมทุกช่อง" แล้วคืนตัวเดิมจากต้นฉบับก่อนจบ — คนอื่นไม่เห็นรุ่นนี้เลย พลาดกลางทาง = ย้อนทั้งก้อน
-- ไม่ใช้ DISABLE TRIGGER เพราะล็อกตาราง ทำให้ล็อกอินทุกคนต้องรอจนเติมเสร็จ
DO $do$
DECLARE
  guard oid := to_regprocedure('core.audit_logs_guard()');
  original text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM core.audit_logs a LEFT JOIN core.users u ON u.id = a.user_id
                  WHERE a.org_id IS NULL AND COALESCE(u.org_id, a.actor_org_id) IS NOT NULL) THEN RETURN; END IF;
  IF guard IS NOT NULL THEN
    original := pg_get_functiondef(guard);
    CREATE OR REPLACE FUNCTION core.audit_logs_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $g$
    BEGIN
      IF TG_OP = 'UPDATE' THEN
        IF OLD.org_id IS NULL AND NEW.org_id IS NOT NULL AND (to_jsonb(NEW) - 'org_id') = (to_jsonb(OLD) - 'org_id') THEN RETURN NEW; END IF;
      END IF;
      RAISE EXCEPTION 'audit_logs แก้ไขไม่ได้';
    END $g$;
  END IF;
  UPDATE core.audit_logs a SET org_id = s.org_id
    FROM (SELECT x.id, COALESCE(u.org_id, x.actor_org_id) AS org_id FROM core.audit_logs x LEFT JOIN core.users u ON u.id = x.user_id WHERE x.org_id IS NULL) s
   WHERE s.id = a.id AND a.org_id IS NULL AND s.org_id IS NOT NULL;
  IF original IS NOT NULL THEN EXECUTE original; END IF;
END $do$;
COMMIT;

-- ── 4) index หลังเติม (สร้างครั้งเดียวจบ) · เขียนตารางนั้นรอระหว่างสร้าง อ่านได้ปกติ ──
CREATE INDEX IF NOT EXISTS "file_versions_org_id_idx" ON company_files.file_versions (org_id);
COMMIT;
CREATE INDEX IF NOT EXISTS "file_share_links_org_id_idx" ON company_files.file_share_links (org_id);
COMMIT;
CREATE INDEX IF NOT EXISTS "department_heads_org_id_idx" ON core.department_heads (org_id);
COMMIT;
CREATE INDEX IF NOT EXISTS "role_permissions_org_id_idx" ON core.role_permissions (org_id);
COMMIT;
CREATE INDEX IF NOT EXISTS "user_roles_org_id_idx" ON core.user_roles (org_id);
COMMIT;
CREATE INDEX IF NOT EXISTS "refresh_tokens_org_id_idx" ON core.refresh_tokens (org_id);
COMMIT;
CREATE INDEX IF NOT EXISTS "audit_logs_org_id_created_at_idx" ON core.audit_logs (org_id, created_at);
COMMIT;

DROP FUNCTION IF EXISTS pg_temp.fill_small(regclass, regclass, text);
RESET lock_timeout;
