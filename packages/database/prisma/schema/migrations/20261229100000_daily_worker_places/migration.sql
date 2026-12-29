-- สถานที่ของคนงานรายวัน (เช่น พัทยา บางแสน) — ใช้จัดกลุ่มรายชื่อในหน้าคนงานเท่านั้น ไม่เกี่ยวกับเวลาหรือเงิน
CREATE TABLE "daily_worker"."places" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "archived_at" TIMESTAMPTZ(6),

    CONSTRAINT "places_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "places_name_present" CHECK (length(trim("name")) > 0)
);
CREATE UNIQUE INDEX "places_org_id_id_key" ON "daily_worker"."places"("org_id", "id");
-- ชื่อซ้ำไม่ได้ในบริษัทเดียวกัน (ที่ลบแล้วไม่นับ ตั้งชื่อเดิมใหม่ได้)
CREATE UNIQUE INDEX "places_org_id_name_active_key" ON "daily_worker"."places"("org_id", lower("name")) WHERE "archived_at" IS NULL;

-- คนงานหนึ่งคนอยู่ได้ที่เดียว · place_id ว่าง = ยังไม่ได้เลือก
CREATE TABLE "daily_worker"."worker_places" (
    "org_id" TEXT NOT NULL,
    "employment_id" TEXT NOT NULL,
    "place_id" TEXT,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "worker_places_pkey" PRIMARY KEY ("org_id", "employment_id"),
    -- คู่กับ org_id: การตรวจ FK ไม่ผ่าน RLS จึงต้องกันชี้ไปสถานที่ของบริษัทอื่นที่ตรงนี้
    CONSTRAINT "worker_places_place_fkey" FOREIGN KEY ("org_id", "place_id") REFERENCES "daily_worker"."places"("org_id", "id")
);

ALTER TABLE "daily_worker"."places" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "daily_worker"."places" FORCE ROW LEVEL SECURITY;
CREATE POLICY places_isolation ON "daily_worker"."places"
  USING ("org_id" = "daily_worker".current_org_id()) WITH CHECK ("org_id" = "daily_worker".current_org_id());
ALTER TABLE "daily_worker"."worker_places" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "daily_worker"."worker_places" FORCE ROW LEVEL SECURITY;
CREATE POLICY worker_places_isolation ON "daily_worker"."worker_places"
  USING ("org_id" = "daily_worker".current_org_id()) WITH CHECK ("org_id" = "daily_worker".current_org_id());

-- ไม่มี DELETE เหมือนตารางอื่นใน schema นี้: ลบสถานที่ = ใส่ archived_at
GRANT SELECT, INSERT, UPDATE ON "daily_worker"."places", "daily_worker"."worker_places" TO workforce_app;
