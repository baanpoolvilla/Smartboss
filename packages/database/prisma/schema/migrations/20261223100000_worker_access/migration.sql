-- คนงานรายวันที่ไม่มีอีเมล: เข้าแชทด้วย QR · ยินยอมลายนิ้วมือ · วันเลิกจ้าง — ตารางใหม่อย่างเดียว ไม่แตะข้อมูลเดิม
CREATE TABLE IF NOT EXISTS "core"."worker_access" (
  "user_id" TEXT NOT NULL,
  "org_id" TEXT NOT NULL,
  "managed" BOOLEAN NOT NULL DEFAULT false,
  "chat_enabled" BOOLEAN NOT NULL DEFAULT false,
  "sessions_from" TIMESTAMP(3),
  "qr_hash" TEXT,
  "qr_expires_at" TIMESTAMP(3),
  "consent_at" TIMESTAMP(3),
  "consent_by" TEXT,
  "consent_version" TEXT,
  "left_on" DATE,
  "created_by" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "worker_access_pkey" PRIMARY KEY ("user_id"),
  CONSTRAINT "worker_access_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "core"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "worker_access_qr_hash_key" ON "core"."worker_access" ("qr_hash");
CREATE INDEX IF NOT EXISTS "worker_access_org_id_idx" ON "core"."worker_access" ("org_id");
