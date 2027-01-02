-- ลบ "บริษัททดสอบ" ทั้งบริษัทออกจากฐานข้อมูล — เรียกผ่าน deploy/delete-test-company.sh เท่านั้น
--
-- ต้องตั้งค่าไว้ก่อนใน transaction เดียวกัน: sbdel.code = รหัสบริษัท (เช่น SM0009)
-- ไฟล์นี้ไม่ COMMIT เอง ผู้เรียกเลือกว่าจะ COMMIT หรือ ROLLBACK
--
-- ลบได้เฉพาะบริษัทที่ผ่านครบทุกข้อ: ชื่อขึ้นต้น ZZ-TEST · สมัครเองจากหน้าเว็บ · สร้างไม่เกิน 14 วัน
-- · ผู้ใช้ไม่เกิน 20 คน · ไม่มีการชำระเงิน · ไม่มีผู้ดูแลแพลตฟอร์มอยู่ในบริษัท
--
-- ตารางประวัติ (audit_logs ฯลฯ — มี trigger แบบ ALWAYS) ไม่ลบ: ระบบล็อกไว้ 90 วันตั้งใจไม่ให้ใครลบ
-- แถวของบริษัททดสอบจะค้างอยู่ในประวัติ ไม่มีบริษัทอื่นมองเห็น
--
-- ปิด trigger ทั้งหมดเฉพาะ transaction นี้ (session_replication_role = replica) เพราะประวัติ/สลิป/ลงเวลา
-- ถูกล็อกห้ามลบ — ผลคือฐานข้อมูลไม่ตรวจความเชื่อมโยงให้ จึงตรวจเองก่อนและหลังลบ ถ้าเพี้ยนจะยกเลิกทั้งหมด
DO $sbdel$
DECLARE
  v_code    text := current_setting('sbdel.code');
  v_org     record;
  v_users   text[];
  v_emails  text[];
  v_tables  int := 0;
  v_rows    bigint := 0;
  v_n       bigint;
  v_before  jsonb := '{}';
  v_left    bigint := 0;
  v_kept    bigint := 0;
  v_logs    oid[];
  r         record;
BEGIN
  IF current_setting('is_superuser') <> 'on' THEN
    RAISE EXCEPTION 'ผู้ใช้ฐานข้อมูลนี้ไม่ใช่ superuser — ยกเลิก';
  END IF;

  SELECT id::text AS id, code, name, signup_source, created_at INTO v_org FROM core.organizations WHERE code = v_code;
  IF NOT FOUND THEN RAISE EXCEPTION 'ไม่พบบริษัทรหัส %', v_code; END IF;
  IF v_org.name NOT LIKE 'ZZ-TEST%' THEN RAISE EXCEPTION 'บริษัท "%" ชื่อไม่ได้ขึ้นต้นด้วย ZZ-TEST — ไม่ลบ', v_org.name; END IF;
  IF v_org.signup_source IS DISTINCT FROM 'self' THEN RAISE EXCEPTION 'บริษัทนี้ไม่ได้สมัครเองจากหน้าเว็บ — ไม่ลบ'; END IF;
  IF v_org.created_at < now() - interval '14 days' THEN RAISE EXCEPTION 'บริษัทนี้สร้างมาเกิน 14 วัน — ไม่ลบ'; END IF;

  SELECT coalesce(array_agg(id::text), '{}'), coalesce(array_agg(lower(email)) FILTER (WHERE email IS NOT NULL), '{}')
    INTO v_users, v_emails FROM core.users WHERE org_id::text = v_org.id;
  IF cardinality(v_users) > 20 THEN RAISE EXCEPTION 'บริษัทนี้มีผู้ใช้ % คน (เกิน 20) — ไม่ลบ', cardinality(v_users); END IF;
  IF EXISTS (SELECT 1 FROM core.billing_payments WHERE org_id::text = v_org.id) THEN
    RAISE EXCEPTION 'บริษัทนี้มีรายการชำระเงิน — ไม่ลบ';
  END IF;
  IF EXISTS (SELECT 1 FROM core.user_roles ur JOIN core.roles ro ON ro.id = ur.role_id
             WHERE ur.user_id::text = ANY (v_users) AND ro.code = 'SUPER_ADMIN') THEN
    RAISE EXCEPTION 'บริษัทนี้มีผู้ดูแลแพลตฟอร์ม — ไม่ลบ';
  END IF;

  RAISE NOTICE 'บริษัท: % (%) · ผู้ใช้ % คน: %', v_org.name, v_org.code, cardinality(v_users), array_to_string(v_emails, ', ');

  -- จำนวนแถวที่ชี้ไปหาของที่ไม่มีอยู่ ก่อนลบ (ทุก foreign key ในระบบ)
  CREATE TEMP TABLE sbdel_fk ON COMMIT DROP AS
  SELECT c.conname::text AS name,
         format('SELECT count(*) FROM %s c WHERE %s AND NOT EXISTS (SELECT 1 FROM %s p WHERE %s)',
           c.conrelid::regclass,
           (SELECT string_agg(format('c.%I IS NOT NULL', a.attname), ' AND ') FROM unnest(c.conkey) k JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k),
           c.confrelid::regclass,
           (SELECT string_agg(format('p.%I = c.%I', pa.attname, ca.attname), ' AND ')
              FROM unnest(c.conkey, c.confkey) AS k(ck, pk)
              JOIN pg_attribute ca ON ca.attrelid = c.conrelid AND ca.attnum = k.ck
              JOIN pg_attribute pa ON pa.attrelid = c.confrelid AND pa.attnum = k.pk)) AS q
  FROM pg_constraint c WHERE c.contype = 'f' AND c.conparentid = 0;
  FOR r IN SELECT name, q FROM sbdel_fk LOOP
    EXECUTE r.q INTO v_n;
    v_before := v_before || jsonb_build_object(r.name || r.q, v_n);
  END LOOP;

  SELECT coalesce(array_agg(DISTINCT tgrelid), '{}') INTO v_logs FROM pg_trigger WHERE NOT tgisinternal AND tgenabled = 'A';
  PERFORM set_config('session_replication_role', 'replica', true);

  -- แถวที่ไม่มีรหัสบริษัทแต่เป็นของผู้ใช้บริษัทนี้
  FOR r IN
    SELECT n.nspname AS s, c.relname AS t FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_attribute u ON u.attrelid = c.oid AND u.attname = 'user_id' AND NOT u.attisdropped
    WHERE c.relkind IN ('r','p') AND NOT c.relispartition AND n.nspname NOT IN ('pg_catalog','information_schema')
      AND n.nspname NOT LIKE 'pg_temp%' AND c.oid <> ALL (v_logs)
      AND NOT EXISTS (SELECT 1 FROM pg_attribute o WHERE o.attrelid = c.oid AND o.attname = 'tenant_id' AND NOT o.attisdropped)
      AND NOT EXISTS (SELECT 1 FROM pg_attribute o WHERE o.attrelid = c.oid AND o.attname = 'org_id' AND o.attnotnull AND NOT o.attisdropped)
  LOOP
    IF EXISTS (SELECT 1 FROM pg_attribute o WHERE o.attrelid = format('%I.%I', r.s, r.t)::regclass AND o.attname = 'org_id' AND NOT o.attisdropped) THEN
      EXECUTE format('DELETE FROM %I.%I WHERE org_id IS NULL AND user_id::text = ANY ($1)', r.s, r.t) USING v_users;
    ELSE
      EXECUTE format('DELETE FROM %I.%I WHERE user_id::text = ANY ($1)', r.s, r.t) USING v_users;
    END IF;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n > 0 THEN v_tables := v_tables + 1; v_rows := v_rows + v_n; RAISE NOTICE '  %.% : %', r.s, r.t, v_n; END IF;
  END LOOP;

  -- แจ้งเตือนที่ส่งถึงผู้ใช้บริษัทนี้ (อาจลงรหัสบริษัทอื่นไว้)
  DELETE FROM core.notifications WHERE user_id::text = ANY (v_users);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_rows := v_rows + v_n;

  DELETE FROM core.email_codes WHERE lower(email) = ANY (v_emails);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_rows := v_rows + v_n;

  -- ทุกตารางที่มีคอลัมน์ org_id หรือ tenant_id
  FOR r IN
    SELECT n.nspname AS s, c.relname AS t, a.attname AS col FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname IN ('org_id','tenant_id') AND NOT a.attisdropped
    WHERE c.relkind IN ('r','p') AND NOT c.relispartition AND n.nspname NOT IN ('pg_catalog','information_schema')
      AND n.nspname NOT LIKE 'pg_temp%' AND c.oid <> ALL (v_logs)
    ORDER BY 1, 2
  LOOP
    EXECUTE format('DELETE FROM %I.%I WHERE %I = %L', r.s, r.t, r.col, v_org.id);
    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n > 0 THEN v_tables := v_tables + 1; v_rows := v_rows + v_n; RAISE NOTICE '  %.% : %', r.s, r.t, v_n; END IF;
  END LOOP;

  DELETE FROM workforce.tenants WHERE id::text = v_org.id;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_rows := v_rows + v_n;
  DELETE FROM core.organizations WHERE id::text = v_org.id;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_rows := v_rows + v_n;

  -- ประวัติเก็บไว้ แต่ผู้ใช้ถูกลบแล้ว จึงย้ายรหัสไปช่องผู้กระทำ (ทางเดียวกับตอนลบผู้ใช้ปกติ)
  UPDATE core.audit_logs SET user_id = NULL WHERE user_id::text = ANY (v_users);

  -- ตรวจว่าไม่มีแถวของใครชี้ไปหาของที่เพิ่งลบ
  FOR r IN SELECT name, q FROM sbdel_fk LOOP
    EXECUTE r.q INTO v_n;
    IF v_n > (v_before ->> (r.name || r.q))::bigint THEN
      RAISE EXCEPTION 'ลบแล้วจะมีข้อมูลค้างชี้หาของที่หายไป (%: %) — ยกเลิกทั้งหมด', r.name, r.q;
    END IF;
  END LOOP;

  -- กวาดหาร่องรอยที่เหลือ (รหัสบริษัท/รหัสผู้ใช้ ที่ไปโผล่ในตารางอื่น)
  FOR r IN
    SELECT n.nspname AS s, c.relname AS t, c.oid = ANY (v_logs) AS is_log FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind IN ('r','p') AND NOT c.relispartition AND n.nspname NOT IN ('pg_catalog','information_schema')
      AND n.nspname NOT LIKE 'pg_temp%'
  LOOP
    EXECUTE format('SELECT count(*) FROM %I.%I x WHERE x::text LIKE ANY ($1)', r.s, r.t) INTO v_n
      USING (SELECT array_agg('%' || i || '%') FROM unnest(array_append(v_users, v_org.id)) i);
    IF v_n = 0 THEN CONTINUE; END IF;
    IF r.is_log THEN v_kept := v_kept + v_n; RAISE NOTICE '  ประวัติที่เก็บไว้ %.% : % แถว', r.s, r.t, v_n;
    ELSE v_left := v_left + v_n; RAISE NOTICE '  ยังพบร่องรอยใน %.% : % แถว', r.s, r.t, v_n; END IF;
  END LOOP;

  RAISE NOTICE 'รวมลบ % แถว จาก % ตาราง (+ตัวบริษัท) · ประวัติเก็บไว้ % แถว · ร่องรอยอื่นที่เหลือ % แถว', v_rows, v_tables, v_kept, v_left;
  RAISE NOTICE 'ไฟล์ที่อัปโหลดไว้ (ถ้ามี) ไม่ถูกลบ อยู่ใต้โฟลเดอร์ %/ ในที่เก็บไฟล์', v_org.id;
  PERFORM set_config('session_replication_role', 'origin', true);
END
$sbdel$;
