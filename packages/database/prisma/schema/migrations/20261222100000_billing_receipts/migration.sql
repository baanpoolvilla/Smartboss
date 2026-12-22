-- ใบเสร็จรับเงิน/ใบกำกับภาษีค่าบริการ (TOR แถว 21) · เพิ่มคอลัมน์อย่างเดียว ข้อมูลเดิมเป็น null
ALTER TABLE "core"."billing_payments" ADD COLUMN IF NOT EXISTS "receipt_no" TEXT;
ALTER TABLE "core"."billing_payments" ADD COLUMN IF NOT EXISTS "receipt_data" JSONB;
CREATE UNIQUE INDEX IF NOT EXISTS "billing_payments_receipt_no_key" ON "core"."billing_payments" ("receipt_no");
-- ข้อมูลผู้ซื้อสำหรับออกใบเสร็จ/ใบกำกับภาษี (ชื่อนิติบุคคล เลขผู้เสียภาษี สาขา ที่อยู่)
ALTER TABLE "core"."organizations" ADD COLUMN IF NOT EXISTS "billing_profile" JSONB;
