-- TOR แถว 144: การลบที่ยังไม่มีประวัติ (สติกเกอร์ อัลบั้ม Keep สมาชิกห้อง ไฟล์แชท เวอร์ชันเอกสาร ลิงก์อัปโหลด)
-- และตัวบันทึกไม่เงียบเมื่อเขียนประวัติพลาด · รันซ้ำได้ · บันทึกเฉพาะการลบ ไม่เก็บเนื้อความ
-- ตารางลูกบันทึกเฉพาะตอนลบตรง ๆ (pg_trigger_depth() = 0) — ลบตัวแม่ทีเดียวได้แถวเดียว ไม่ท่วมประวัติ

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
    -- ยังเหลือร่องรอยว่ามีอะไรเกิดขึ้น: แถวย่อที่มีรหัสแถวกับสาเหตุ (หน้าที่ค้นประวัติจะเห็นว่าบันทึกพลาด)
    BEGIN
      INSERT INTO core.data_changes (table_name, op, org_id, before, after)
      VALUES (TG_TABLE_SCHEMA || '.' || TG_TABLE_NAME, TG_OP, COALESCE(r ->> 'org_id', r ->> 'tenant_id'),
        jsonb_build_object('id', r -> 'id'), jsonb_build_object('_log_error', SQLERRM));
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'data_changes: แถวย่อก็บันทึกไม่สำเร็จ % %', TG_TABLE_NAME, SQLERRM;
    END;
  END;
  RETURN NULL;
END $$;

DO $$
DECLARE
  s record;
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);
  FOR s IN SELECT * FROM (VALUES
    ('chat.stickers', 'id,org_id,pack_id,name,url,created_by_id,created_at', false),
    ('chat.sticker_packs', 'id,org_id,name,created_by_id,created_at', false),
    ('chat.album_items', 'id,org_id,album_id,name,url,added_by_id,created_at', true),
    ('chat.channel_members', 'org_id,channel_id,user_id,role,joined_at', true),
    ('chat.keep_items', 'id,org_id,user_id,kind,size,created_at', false),
    ('chat.keep_collections', 'id,org_id,user_id,created_at', false),
    ('chat.files', 'id,org_id,uploaded_by_id,url,size,mime,created_at', false),
    ('company_files.file_versions', 'id,org_id,file_id,version_number,size,uploaded_by,uploaded_at', true),
    ('maintenance.work_order_upload_links', 'id,org_id,work_order_id,expires_at,revoked,created_at', true),
    ('ads.ads_kpi_benchmarks', '', false)
  ) v(tbl, keep, child) LOOP
    IF to_regclass(s.tbl) IS NULL THEN CONTINUE; END IF;
    EXECUTE format('CREATE OR REPLACE TRIGGER capture_change AFTER DELETE ON %s FOR EACH ROW %s EXECUTE FUNCTION core.capture_change(%L)',
      s.tbl, CASE WHEN s.child THEN 'WHEN (pg_trigger_depth() = 0)' ELSE '' END, s.keep);
  END LOOP;
END $$;
