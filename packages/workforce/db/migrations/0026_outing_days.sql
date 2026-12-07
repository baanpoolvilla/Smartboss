-- วัน outing ทั้งบริษัท (เช่นพาพนักงานไปเที่ยว 9–10) — Boss / ผู้ดูแลระบบสูงสุด เลือกช่วงวันเอง
--
-- ที่มา (ผู้ใช้ 7/12/2569): แยกจากปฏิทินวันหยุดบริษัท เพราะบริษัทที่ใช้ Holiday สะสม วันในปฏิทินนั้น
-- = ตัวนับสิทธิ์ ไม่ใช่วันหยุดจริง · วัน outing = ทุกคนที่ไปหยุดจริง ได้ค่าจ้าง ไม่นับขาด ไม่ต้องส่งรายงาน
-- และไม่เพิ่มสิทธิ์ Holiday · งาน/ใบงานที่ครบกำหนดวันนั้นหักตามปกติ
--
-- applies_to: staff (พนักงาน) / worker (คนงานรายวัน) / all
-- employment_ids / user_ids = รายชื่อที่คิดไว้ตอนบันทึก (ระบบบุคคลไม่รู้ว่าใครเป็นคนงาน) · NULL = ทุกคน
-- ไม่มีแถว = ไม่มีอะไรเปลี่ยน

CREATE TABLE IF NOT EXISTS workforce.outing_days (
  id             uuid PRIMARY KEY,
  tenant_id      uuid NOT NULL,
  starts_on      date NOT NULL,
  ends_on        date NOT NULL,
  name           text NOT NULL,
  applies_to     text NOT NULL DEFAULT 'all' CHECK (applies_to IN ('staff', 'worker', 'all')),
  employment_ids uuid[],
  user_ids       text[],
  created_at     timestamptz NOT NULL DEFAULT now(),
  created_by     text,
  CHECK (ends_on >= starts_on AND ends_on - starts_on <= 31)
);

CREATE INDEX IF NOT EXISTS outing_days_lookup_idx
  ON workforce.outing_days (tenant_id, starts_on, ends_on);

ALTER TABLE workforce.outing_days ENABLE ROW LEVEL SECURITY;
ALTER TABLE workforce.outing_days FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS outing_days_isolation ON workforce.outing_days;
CREATE POLICY outing_days_isolation ON workforce.outing_days
  USING (tenant_id = workforce.current_tenant_id())
  WITH CHECK (tenant_id = workforce.current_tenant_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON workforce.outing_days TO workforce_app;
