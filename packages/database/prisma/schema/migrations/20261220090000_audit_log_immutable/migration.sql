-- TOR แถว 144: ประวัติการกระทำต้องแก้ไม่ได้ อย่างน้อย 90 วัน
-- ยอมสองกรณี: (1) user_id กลายเป็น NULL ตอนลบผู้ใช้ (FK ON DELETE SET NULL) (2) ลบแถวที่เก่ากว่า 90 วัน
-- ช่อง smartboss.audit_purge ใช้เก็บกวาดแถวทดสอบ/งานดูแลฐาน ต้องตั้งใน transaction เองเท่านั้น
CREATE OR REPLACE FUNCTION core.audit_logs_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('smartboss.audit_purge', true) = 'on' THEN
    IF TG_OP = 'UPDATE' THEN RETURN NEW; END IF;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NULL;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.user_id IS NULL AND (to_jsonb(NEW) - 'user_id') = (to_jsonb(OLD) - 'user_id') THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'audit_logs แก้ไขไม่ได้';
  END IF;
  IF TG_OP = 'DELETE' AND OLD.created_at < (now() AT TIME ZONE 'utc') - interval '90 days' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'audit_logs ลบไม่ได้ภายใน 90 วัน';
END $$;

DROP TRIGGER IF EXISTS audit_logs_guard_row ON core.audit_logs;
CREATE TRIGGER audit_logs_guard_row BEFORE UPDATE OR DELETE ON core.audit_logs
  FOR EACH ROW EXECUTE FUNCTION core.audit_logs_guard();

DROP TRIGGER IF EXISTS audit_logs_guard_truncate ON core.audit_logs;
CREATE TRIGGER audit_logs_guard_truncate BEFORE TRUNCATE ON core.audit_logs
  FOR EACH STATEMENT EXECUTE FUNCTION core.audit_logs_guard();
