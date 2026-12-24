-- TOR แถว 144 (ต่อจาก 20261220130000): บันทึกให้ครบทุกการลบ แก้เงิน เปลี่ยนเกรด/คะแนน เปลี่ยนสิทธิ์ และรู้ว่าใครทำ
-- รันซ้ำได้ · ตารางที่ยังไม่มีถูกข้าม แล้วเรียก SELECT * FROM core.attach_change_triggers() อีกครั้งหลัง wf:migrate
-- บันทึกพลาดไม่ทำให้งานหลักล้ม

-- ── ตัดค่าลับและค่าก้อนใหญ่ก่อนเก็บ ──
CREATE OR REPLACE FUNCTION core.audit_clean(j jsonb, only_keys text[]) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$
  SELECT COALESCE(jsonb_object_agg(e.key, CASE
    WHEN e.value = 'null'::jsonb THEN e.value
    WHEN e.key ~* '(password|secret|token|totp|credential|api_key|recovery|_hash$)' THEN '"***"'::jsonb
    WHEN e.key = 'value' AND j ->> 'key' ~* '(password|secret|token|credential|_key$)' THEN '"***"'::jsonb
    WHEN length(e.value::text) > 4000 THEN jsonb_build_object('_cut', left(e.value::text, 500), 'size', length(e.value::text), 'md5', md5(e.value::text))
    ELSE e.value END), '{}'::jsonb)
  FROM jsonb_each(j) e
  WHERE only_keys IS NULL OR e.key = ANY (only_keys)
$$;

-- ── ตัวบันทึก: อาร์กิวเมนต์แรก = รายชื่อช่องที่เก็บได้ (ว่าง = ทุกช่อง) · UPDATE เก็บเฉพาะช่องที่เปลี่ยน + ช่องระบุตัวแถว ──
CREATE OR REPLACE FUNCTION core.capture_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  keys constant text[] := ARRAY['id','org_id','tenant_id','user_id','role_id','permission_id','permission','principal_id',
    'department_id','module_id','employment_id','key','month','code'];
  only_keys text[];
  o jsonb;
  n jsonb;
  r jsonb;
  changed text[];
  org text;
  who text;
  who_name text;
  col text;
BEGIN
  BEGIN
    IF TG_NARGS > 0 AND TG_ARGV[0] <> '' THEN only_keys := string_to_array(TG_ARGV[0], ','); END IF;
    IF TG_OP <> 'INSERT' THEN o := to_jsonb(OLD); END IF;
    IF TG_OP <> 'DELETE' THEN n := to_jsonb(NEW); END IF;
    r := COALESCE(n, o);

    IF TG_OP = 'UPDATE' THEN
      SELECT array_agg(e.key) INTO changed FROM jsonb_each(n) e
       WHERE e.value IS DISTINCT FROM o -> e.key
         AND e.key NOT IN ('updated_at', 'reminded_key')
         AND (only_keys IS NULL OR e.key = ANY (only_keys));
      IF changed IS NULL THEN RETURN NULL; END IF;
      only_keys := changed || keys;
    END IF;

    -- ใครทำ: ค่าที่แอปตั้งใน transaction ก่อน ไม่มีค่อยใช้ช่อง "โดยใคร" ที่คำสั่งนี้เพิ่งเขียนเอง (ค่าเก่าค้างไม่นับ)
    who := NULLIF(current_setting('smartboss.actor', true), '');
    IF who IS NULL AND TG_OP <> 'DELETE' THEN
      FOREACH col IN ARRAY (CASE WHEN TG_OP = 'INSERT'
        THEN ARRAY['created_by','by_user_id','granted_by','invited_by','requested_by_user_id','updated_by']
        ELSE ARRAY['updated_by','deleted_by','decided_by_user_id','decided_by','approved_by'] END) LOOP
        IF n ->> col IS NOT NULL AND (TG_OP = 'INSERT' OR n -> col IS DISTINCT FROM o -> col) THEN
          -- ระบบบุคคลเก็บรหัส principal ไม่ใช่รหัสผู้ใช้
          who := CASE WHEN TG_TABLE_SCHEMA = 'workforce' THEN 'principal:' ELSE '' END || (n ->> col);
          EXIT;
        END IF;
      END LOOP;
    END IF;
    IF who IS NOT NULL THEN SELECT u.name INTO who_name FROM core.users u WHERE u.id = who; END IF;

    org := COALESCE(r ->> 'org_id', r ->> 'tenant_id');
    IF org IS NULL THEN
      CASE TG_TABLE_SCHEMA || '.' || TG_TABLE_NAME
        WHEN 'core.role_permissions' THEN SELECT x.org_id INTO org FROM core.roles x WHERE x.id = r ->> 'role_id';
        WHEN 'core.user_roles' THEN SELECT x.org_id INTO org FROM core.users x WHERE x.id = r ->> 'user_id';
        WHEN 'core.department_heads' THEN SELECT x.org_id INTO org FROM core.departments x WHERE x.id = r ->> 'department_id';
        WHEN 'core.organizations' THEN org := r ->> 'id';
        WHEN 'company_files.file_share_links' THEN SELECT x.org_id INTO org FROM company_files.files x WHERE x.id = r ->> 'file_id';
        ELSE NULL;
      END CASE;
    END IF;

    INSERT INTO core.data_changes (table_name, op, org_id, before, after, actor_id, actor_name, txid)
    VALUES (TG_TABLE_SCHEMA || '.' || TG_TABLE_NAME, TG_OP, org,
      core.audit_clean(COALESCE(o, '{}'::jsonb), only_keys), CASE WHEN n IS NOT NULL THEN core.audit_clean(n, only_keys) END,
      who, who_name, pg_current_xact_id()::text::bigint);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'data_changes: บันทึกไม่สำเร็จ % %', TG_TABLE_NAME, SQLERRM;
  END;
  RETURN NULL;
END $$;

-- ── ลบแถวประวัติได้เมื่อไร: เกิน 90 วัน หรือผู้ดูแลฐานลบตามกฎหมาย ──
-- ทางผู้ดูแล: ล็อกอินด้วยบัญชีฐานที่ไม่ใช่เจ้าของตาราง (= ไม่ใช่บัญชีของเว็บ) ที่เป็น superuser หรืออยู่ในกลุ่ม smartboss_audit_admin
-- แล้วตั้ง smartboss.audit_purge = on กับ smartboss.audit_purge_reason ใน transaction · ทุกแถวที่ลบทิ้งร่องรอย op = PURGE ที่ลบต่อไม่ได้
CREATE OR REPLACE FUNCTION core.audit_delete_ok(rel oid, r jsonb) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  reason text := NULLIF(btrim(current_setting('smartboss.audit_purge_reason', true)), '');
  me oid;
BEGIN
  IF (r ->> 'created_at')::timestamp < (now() AT TIME ZONE 'utc') - interval '90 days' THEN RETURN true; END IF;
  IF current_setting('smartboss.audit_purge', true) IS DISTINCT FROM 'on' OR reason IS NULL OR r ->> 'op' = 'PURGE' THEN RETURN false; END IF;
  SELECT x.oid INTO me FROM pg_roles x WHERE x.rolname = session_user;
  IF me = (SELECT c.relowner FROM pg_class c WHERE c.oid = rel) THEN RETURN false; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles x WHERE x.oid = me AND x.rolsuper)
     AND NOT EXISTS (SELECT 1 FROM pg_auth_members m JOIN pg_roles g ON g.oid = m.roleid WHERE m.member = me AND g.rolname = 'smartboss_audit_admin')
  THEN RETURN false; END IF;
  INSERT INTO core.data_changes (table_name, op, org_id, before, after, actor_id, txid)
  VALUES (rel::regclass::text, 'PURGE', r ->> 'org_id', jsonb_build_object('id', r -> 'id', 'created_at', r -> 'created_at'),
    jsonb_build_object('reason', reason), 'db:' || session_user, pg_current_xact_id()::text::bigint);
  RETURN true;
END $$;

CREATE OR REPLACE FUNCTION core.data_changes_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF core.audit_delete_ok(TG_RELID, to_jsonb(OLD)) THEN RETURN OLD; END IF;
  END IF;
  RAISE EXCEPTION '% แก้ไขหรือลบภายใน 90 วันไม่ได้', TG_TABLE_NAME;
END $$;

-- audit_logs ต่างตรงเดียว: ลบผู้ใช้แล้ว user_id ถูกล้างโดย FK — จดรหัส ชื่อ บริษัทของคนนั้นไว้แทน
CREATE OR REPLACE FUNCTION core.audit_logs_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  gone jsonb;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF core.audit_delete_ok(TG_RELID, to_jsonb(OLD)) THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'audit_logs ลบไม่ได้ภายใน 90 วัน';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD.user_id IS NOT NULL AND NEW.user_id IS NULL AND (to_jsonb(NEW) - 'user_id') = (to_jsonb(OLD) - 'user_id')
       AND NOT EXISTS (SELECT 1 FROM core.users u WHERE u.id = OLD.user_id) THEN
      gone := NULLIF(current_setting('smartboss.deleted_user', true), '')::jsonb;
      NEW.actor_id := OLD.user_id;
      IF gone ->> 'id' = OLD.user_id THEN
        NEW.actor_name := gone ->> 'name';
        NEW.actor_org_id := gone ->> 'org_id';
      END IF;
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'audit_logs แก้ไขไม่ได้';
  END IF;
  RAISE EXCEPTION 'audit_logs ล้างไม่ได้';
END $$;

-- ชื่อ trigger ขึ้นต้น A_ เพื่อให้ทำก่อน FK (RI_...) ที่จะล้าง user_id
CREATE OR REPLACE FUNCTION core.remember_deleted_user() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  PERFORM set_config('smartboss.deleted_user', jsonb_build_object('id', OLD.id, 'name', OLD.name, 'org_id', OLD.org_id)::text, true);
  RETURN NULL;
END $$;

-- ── รายการตารางที่บันทึก · ops: I เพิ่ม U แก้ D ลบ · cols = จับ UPDATE เฉพาะช่องนี้ · keep = เก็บเฉพาะช่องนี้ ──
-- ไม่มี report_task.stores และการแก้งานบนบอร์ดโดยตั้งใจ (ก้อนใหญ่ บันทึกถี่)
CREATE OR REPLACE FUNCTION core.change_trigger_spec() RETURNS TABLE (tbl text, ops text, cols text, keep text)
LANGUAGE sql IMMUTABLE AS $$ VALUES
  -- สิทธิ์
  ('core.role_permissions','IUD','',''), ('core.user_roles','IUD','',''), ('core.roles','IUD','',''),
  ('core.department_heads','IUD','',''), ('core.org_modules','IUD','',''), ('core.security_settings','IUD','',''),
  ('core.platform_settings','IUD','',''), ('core.ownership_transfers','IUD','',''),
  ('core.org_invitations','IUD','status,role_code,department_id',''),
  ('core.worker_access','IUD','managed,chat_enabled,left_on',''),
  ('core.users','IUD','org_id,email,name,line_user_id,is_active,department_id,disable_on','id,org_id,email,name,line_user_id,is_active,department_id,disable_on'),
  ('core.organizations','UD','name,is_active,plan_code,storage_quota_mb,owner_user_id,trial_ends_at','id,code,name,is_active,plan_code,storage_quota_mb,owner_user_id,trial_ends_at'),
  ('company_files.file_share_links','IUD','',''),
  ('workforce.roles','IUD','',''), ('workforce.role_permissions','IUD','',''), ('workforce.principal_role_assignments','IUD','',''),
  ('workforce.principals','UD','status',''), ('workforce.biometric_device_grants','IUD','',''),
  -- คะแนน-เกรด
  ('core.performance_events','IUD','',''), ('core.performance_settings','IUD','',''),
  -- เงิน
  ('core.billing_payments','IUD','',''), ('core.commission_pools','IUD','',''), ('core.commission_settings','IUD','',''), ('core.intern_payments','IUD','',''),
  ('daily_worker.payments','IUD','',''), ('daily_worker.pay_rates','IUD','',''), ('daily_worker.settings','IUD','',''), ('daily_worker.time_edits','UD','',''),
  ('maintenance.expenses','IUD','',''), ('maintenance.contractor_history','UD','',''), ('maintenance.contractors','UD','price',''),
  ('maintenance.purchase_orders','UD','total_price,items,status,is_self_purchase,is_emergency_purchase',''),
  ('requests.requests','UD','',''), ('requests.payments','IUD','',''), ('requests.petty_cash_entries','IUD','',''), ('requests.petty_topups','IUD','',''),
  ('requests.repayments','IUD','',''), ('requests.settings','IUD','',''), ('requests.vendors','IUD','',''), ('requests.petty_holders','IUD','',''),
  ('salary.profiles','IUD','',''), ('salary.rates','IUD','',''), ('salary.items','IUD','',''), ('salary.employee_items','IUD','',''),
  ('salary.savings_entries','IUD','',''), ('salary.settings','IUD','',''), ('salary.companies','IUD','',''),
  ('salary.runs','UD','',''), ('salary.run_lines','UD','',''),
  ('workforce.compensation_rates','IUD','',''), ('workforce.employment_pay_items','IUD','',''), ('workforce.payroll_runs','UD','',''), ('workforce.payroll_lines','UD','',''),
  -- การลบ
  ('core.departments','D','',''), ('core.employee_day_off_quotas','UD','',''), ('core.employee_day_off_quota_defaults','UD','',''),
  ('maintenance.work_orders','D','',''), ('maintenance.work_order_comments','D','',''), ('maintenance.work_order_external_photos','D','',''),
  ('maintenance.purchase_order_comments','D','',''), ('maintenance.equipment_returns','D','',''), ('maintenance.pm_schedules','D','',''),
  ('maintenance.properties','D','',''), ('maintenance.property_categories','D','',''), ('maintenance.assets','D','',''),
  ('report_task.tasks','D','','org_id,id,code,title,status,priority,assigned_by_id,assignee_ids,parent_id,start_date,due_date,completed_at,created_at'),
  ('report_task.note_sections','UD','deleted_at','id,org_id,topic_id,name,created_by,deleted_at'),
  ('report_task.note_pages','UD','deleted_at','id,org_id,topic_id,section_id,title,created_by,deleted_at,deleted_by'),
  ('company_files.files','UD','deleted_at',''), ('company_files.folders','UD','deleted_at',''),
  -- แชท: จดว่าลบ ไม่เก็บเนื้อความ
  ('chat.messages','UD','deleted_at','id,org_id,channel_id,author_id,kind,created_at,deleted_at'),
  ('chat.channels','D','','id,org_id,type,name,created_by_id,created_at'),
  ('chat.albums','D','','id,org_id,channel_id,name,created_by_id,created_at'),
  ('chat.notes','D','','id,org_id,channel_id,author_id,created_at'),
  ('chat.note_comments','D','','id,org_id,note_id,author_id,created_at'),
  ('workforce.holiday_dates','D','',''), ('workforce.outing_days','D','',''),
  ('workforce.leave_month_allowances','UD','',''), ('workforce.leave_person_grants','UD','','')
$$;

-- ติด trigger ให้ทุกตารางที่มีอยู่ — ตัวที่ตรงแล้วไม่แตะ (ไม่ล็อกตาราง) · ตารางที่มีคนใช้ค้างเกิน 3 วินาทีถูกข้าม เรียกซ้ำได้
CREATE OR REPLACE FUNCTION core.attach_change_triggers() RETURNS TABLE (table_name text, result text)
LANGUAGE plpgsql SET search_path = pg_catalog SET lock_timeout = '3s' AS $$
DECLARE
  s record;
  g text;
  rel oid;
  ev text;
  cols text;
  ddl text;
  tag text;
BEGIN
  FOR s IN SELECT * FROM core.change_trigger_spec() LOOP
    table_name := s.tbl;
    rel := to_regclass(s.tbl);
    IF rel IS NULL THEN result := 'missing'; RETURN NEXT; CONTINUE; END IF;
    BEGIN
      ev := concat_ws(' OR ', CASE WHEN s.ops LIKE '%I%' THEN 'INSERT' END, CASE WHEN s.ops LIKE '%D%' THEN 'DELETE' END);
      IF s.ops LIKE '%U%' THEN
        SELECT string_agg(quote_ident(a.attname), ', ' ORDER BY a.attnum) INTO cols FROM pg_attribute a
         WHERE a.attrelid = rel AND a.attnum > 0 AND NOT a.attisdropped AND a.attname = ANY (string_to_array(s.cols, ','));
        IF s.cols = '' THEN ev := concat_ws(' OR ', NULLIF(ev, ''), 'UPDATE');
        ELSIF cols IS NOT NULL THEN ev := concat_ws(' OR ', NULLIF(ev, ''), 'UPDATE OF ' || cols); END IF;
      END IF;
      ddl := format('CREATE OR REPLACE TRIGGER capture_change AFTER %s ON %s FOR EACH ROW EXECUTE FUNCTION core.capture_change(%L)', ev, s.tbl, s.keep);
      tag := md5(ddl);
      IF EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = rel AND t.tgname = 'capture_change' AND obj_description(t.oid, 'pg_trigger') = tag) THEN
        result := 'ok';
      ELSE
        EXECUTE ddl;
        EXECUTE format('COMMENT ON TRIGGER capture_change ON %s IS %L', s.tbl, tag);
        result := 'attached';
      END IF;
    EXCEPTION WHEN OTHERS THEN
      result := 'failed: ' || SQLERRM;
      RAISE WARNING 'attach_change_triggers % %', s.tbl, SQLERRM;
    END;
    RETURN NEXT;
  END LOOP;

  -- ประวัติของโมดูลที่ยังไม่มีตัวกัน · ALWAYS = ยังทำงานแม้ปิด trigger ทั้ง session ด้วย session_replication_role
  FOREACH g IN ARRAY ARRAY['maintenance.activity_logs', 'company_files.file_activity', 'core.data_changes', 'core.audit_logs'] LOOP
    table_name := g;
    rel := to_regclass(g);
    IF rel IS NULL THEN result := 'missing'; RETURN NEXT; CONTINUE; END IF;
    BEGIN
      result := 'guard ok';
      tag := split_part(g, '.', 2);
      IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = rel AND t.tgname = tag || '_guard_row') THEN
        EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %s FOR EACH ROW EXECUTE FUNCTION core.data_changes_guard()', tag || '_guard_row', g);
        EXECUTE format('CREATE TRIGGER %I BEFORE TRUNCATE ON %s FOR EACH STATEMENT EXECUTE FUNCTION core.data_changes_guard()', tag || '_guard_truncate', g);
      END IF;
      IF EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = rel AND t.tgname LIKE tag || '\_guard\_%' AND t.tgenabled <> 'A') THEN
        EXECUTE format('ALTER TABLE %s ENABLE ALWAYS TRIGGER %I, ENABLE ALWAYS TRIGGER %I', g, tag || '_guard_row', tag || '_guard_truncate');
        result := 'guard attached';
      END IF;
    EXCEPTION WHEN OTHERS THEN
      result := 'failed: ' || SQLERRM;
      RAISE WARNING 'attach_change_triggers % %', g, SQLERRM;
    END;
    RETURN NEXT;
  END LOOP;

  table_name := 'core.users (ชื่อคนที่ถูกลบ)';
  rel := to_regclass('core.users');
  BEGIN
    IF rel IS NULL THEN result := 'missing';
    ELSIF EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = rel AND t.tgname = 'A_remember_deleted_user') THEN result := 'ok';
    ELSE
      CREATE TRIGGER "A_remember_deleted_user" AFTER DELETE ON core.users FOR EACH ROW EXECUTE FUNCTION core.remember_deleted_user();
      result := 'attached';
    END IF;
  EXCEPTION WHEN OTHERS THEN
    result := 'failed: ' || SQLERRM;
    RAISE WARNING 'attach_change_triggers core.users %', SQLERRM;
  END;
  RETURN NEXT;
END $$;

DO $$ BEGIN PERFORM core.attach_change_triggers(); END $$;

-- เพิ่มช่องว่างเปล่า = แก้แค่โครง ไม่เขียนแถวเดิมใหม่ · รอล็อกไม่เกิน 5 วินาที ไม่ได้ = ยกเลิกทั้งไฟล์ ไม่ค้างเว็บ
DO $$ BEGIN
  PERFORM set_config('lock_timeout', '5s', true);
  ALTER TABLE core.data_changes ADD COLUMN IF NOT EXISTS actor_id text, ADD COLUMN IF NOT EXISTS actor_name text, ADD COLUMN IF NOT EXISTS txid bigint;
  IF to_regclass('core.audit_logs') IS NOT NULL THEN
    ALTER TABLE core.audit_logs ADD COLUMN IF NOT EXISTS actor_id text, ADD COLUMN IF NOT EXISTS actor_name text, ADD COLUMN IF NOT EXISTS actor_org_id text;
  END IF;
END $$;
