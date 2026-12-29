-- ข้อผิดพลาดของระบบแยกตามบริษัท (ผู้ให้บริการใช้ไล่ปัญหาที่ลูกค้าแจ้ง) — ตารางใหม่อย่างเดียว ไม่แตะข้อมูลเดิม
CREATE TABLE "core"."error_logs" (
    "id" TEXT NOT NULL,
    "org_id" TEXT,
    "user_id" TEXT,
    "source" TEXT NOT NULL,
    "page" TEXT NOT NULL DEFAULT '',
    "name" TEXT NOT NULL DEFAULT '',
    "message" TEXT NOT NULL,
    "stack" TEXT NOT NULL DEFAULT '',
    "ref" TEXT,
    "device" TEXT NOT NULL DEFAULT '',
    "group_key" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "error_logs_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "error_logs_group_key_key" ON "core"."error_logs"("group_key");
CREATE INDEX "error_logs_org_id_last_at_idx" ON "core"."error_logs"("org_id", "last_at");
CREATE INDEX "error_logs_last_at_idx" ON "core"."error_logs"("last_at");
