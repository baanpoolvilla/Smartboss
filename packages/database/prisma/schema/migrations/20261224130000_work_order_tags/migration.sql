-- TOR แถว 58: แท็กของใบแจ้งซ่อม (ใบเก่า = ไม่มีแท็ก)
-- ค่าเริ่มต้นคงที่ จึงไม่เขียนทับทั้งตาราง · รอล็อกไม่เกิน 5 วินาที · รันซ้ำได้
DO $$
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);
  ALTER TABLE "maintenance"."work_orders" ADD COLUMN IF NOT EXISTS "tags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
END $$;
