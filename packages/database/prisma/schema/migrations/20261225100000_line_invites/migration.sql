-- TOR แถว 17: ลิงก์ครั้งเดียวให้พนักงานผูกบัญชี LINE โดยไม่ต้องใช้อีเมล/รหัสผ่าน — ตารางใหม่อย่างเดียว ไม่แตะข้อมูลเดิม
-- คนละหนึ่งแถว (ออกลิงก์ใหม่ = เขียนทับ ลิงก์เก่าใช้ไม่ได้ทันที) · เก็บเฉพาะแฮชของรหัสในลิงก์ · รันซ้ำได้
-- ล็อก core.users ตอนสร้าง FK ไม่เกิน 5 วินาที
DO $$
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);
  CREATE TABLE IF NOT EXISTS "core"."line_invites" (
    "user_id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "used_at" TIMESTAMP(3),
    "revoked_at" TIMESTAMP(3),
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "line_invites_pkey" PRIMARY KEY ("user_id"),
    CONSTRAINT "line_invites_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "core"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE
  );
  CREATE UNIQUE INDEX IF NOT EXISTS "line_invites_token_hash_key" ON "core"."line_invites" ("token_hash");
  CREATE INDEX IF NOT EXISTS "line_invites_org_id_idx" ON "core"."line_invites" ("org_id");
END $$;

-- ประวัติการเปลี่ยนแปลง (core.data_changes) — ช่อง token_hash ไม่เก็บ
DO $$
BEGIN
  IF to_regprocedure('core.capture_change()') IS NOT NULL THEN
    CREATE OR REPLACE TRIGGER capture_change AFTER INSERT OR UPDATE OR DELETE ON "core"."line_invites"
      FOR EACH ROW EXECUTE FUNCTION core.capture_change('user_id,org_id,expires_at,attempts,used_at,revoked_at,created_by');
  END IF;
END $$;
