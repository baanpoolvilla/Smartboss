-- ค่าแรงเด็กฝึกงาน: บันทึกว่าจ่ายวันไหนไปแล้ว (ผู้ใช้ 14/12/2569 "จ่ายเป็น week แล้วแต่คนจ่าย") · เพิ่มตารางใหม่อย่างเดียว
CREATE TABLE "core"."intern_payments" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "employment_id" TEXT NOT NULL,
    "days" JSONB NOT NULL,
    "computed" DECIMAL(12,2) NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "paid_by_user_id" TEXT NOT NULL,
    "paid_by_name" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voided_at" TIMESTAMP(3),
    "voided_by_name" TEXT,

    CONSTRAINT "intern_payments_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "intern_payments_org_id_employment_id_idx" ON "core"."intern_payments" ("org_id", "employment_id");
