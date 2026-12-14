-- ทัวร์สอนใช้งาน: จำรายบัญชีว่าทักทายแล้ว/เรียนเรื่องไหนจบ (เปลี่ยนเครื่องไม่ถูกสอนซ้ำ) · เพิ่มตารางใหม่อย่างเดียว
CREATE TABLE "core"."user_tour_progress" (
    "user_id" TEXT NOT NULL,
    "done" JSONB NOT NULL DEFAULT '[]',
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_tour_progress_pkey" PRIMARY KEY ("user_id")
);
