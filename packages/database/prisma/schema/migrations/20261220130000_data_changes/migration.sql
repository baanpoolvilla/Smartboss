-- TOR แถว 144: บันทึกทุกการแก้/ลบของข้อมูลการเงิน คะแนน-เกรด และสิทธิ์ ลงตารางแยกที่แก้ไม่ได้
-- ทำที่ฐานข้อมูลเพื่อให้ครบทุกทางที่เขียน (หน้าเว็บ, API, SQL) · แนะนำ: ใครเป็นคนทำ ดูคู่กับ core.audit_logs ของโมดูล
-- บันทึกพลาดต้องไม่ทำให้งานหลักล้ม (EXCEPTION ด้านล่าง)
CREATE TABLE "core"."data_changes" (
    "id" BIGSERIAL PRIMARY KEY,
    "table_name" TEXT NOT NULL,
    "op" TEXT NOT NULL,
    "org_id" TEXT,
    "before" JSONB NOT NULL,
    "after" JSONB,
    "db_user" TEXT NOT NULL DEFAULT session_user,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT (now() AT TIME ZONE 'utc')
);
CREATE INDEX "data_changes_org_id_created_at_idx" ON "core"."data_changes" ("org_id", "created_at");

CREATE OR REPLACE FUNCTION core.capture_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  o jsonb := to_jsonb(OLD);
  n jsonb := CASE WHEN TG_OP = 'UPDATE' THEN to_jsonb(NEW) END;
BEGIN
  IF TG_OP = 'UPDATE' AND (o - 'updated_at') = (n - 'updated_at') THEN RETURN NULL; END IF;
  BEGIN
    INSERT INTO core.data_changes (table_name, op, org_id, before, after)
    VALUES (TG_TABLE_SCHEMA || '.' || TG_TABLE_NAME, TG_OP, COALESCE(o ->> 'org_id', o ->> 'tenant_id'), o, n);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'data_changes: บันทึกไม่สำเร็จ % %', TG_TABLE_NAME, SQLERRM;
  END;
  RETURN NULL;
END $$;

-- ใส่เฉพาะตารางที่มีอยู่ (ฐานบางที่ยังไม่มี schema ของระบบบุคคล) — เพิ่มตารางใหม่ให้เรียกซ้ำแบบเดียวกัน
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['core.billing_payments','core.commission_pools','core.commission_settings','core.intern_payments','core.performance_events','core.performance_settings','core.role_permissions','core.roles','core.security_settings','core.user_roles','core.platform_settings','daily_worker.payments','maintenance.expenses','requests.requests','requests.payments','requests.petty_cash_entries','requests.petty_topups','requests.repayments','requests.settings','salary.profiles','salary.rates','salary.runs','salary.run_lines','salary.items','salary.employee_items','salary.savings_entries','salary.settings','workforce.compensation_rates','workforce.payroll_runs','workforce.payroll_lines','workforce.role_permissions','workforce.principal_role_assignments'] LOOP
    IF to_regclass(t) IS NOT NULL THEN
      EXECUTE format('DROP TRIGGER IF EXISTS capture_change ON %s', t);
      EXECUTE format('CREATE TRIGGER capture_change AFTER UPDATE OR DELETE ON %s FOR EACH ROW EXECUTE FUNCTION core.capture_change()', t);
    END IF;
  END LOOP;
END $$;

-- แก้ไม่ได้ และลบได้เมื่อเกิน 90 วัน (กติกาเดียวกับ audit_logs)
CREATE OR REPLACE FUNCTION core.data_changes_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('smartboss.audit_purge', true) = 'on' THEN
    IF TG_OP = 'UPDATE' THEN RETURN NEW; END IF;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NULL;
  END IF;
  IF TG_OP = 'DELETE' AND OLD.created_at < (now() AT TIME ZONE 'utc') - interval '90 days' THEN RETURN OLD; END IF;
  RAISE EXCEPTION 'data_changes แก้ไขหรือลบภายใน 90 วันไม่ได้';
END $$;
CREATE TRIGGER data_changes_guard_row BEFORE UPDATE OR DELETE ON core.data_changes FOR EACH ROW EXECUTE FUNCTION core.data_changes_guard();
CREATE TRIGGER data_changes_guard_truncate BEFORE TRUNCATE ON core.data_changes FOR EACH STATEMENT EXECUTE FUNCTION core.data_changes_guard();
