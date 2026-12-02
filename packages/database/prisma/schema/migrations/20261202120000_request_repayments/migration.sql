-- คืนเงินยืมของคนที่ยังไม่มีในระบบ (พิมพ์ชื่อในใบเบิก) — HR กด "หักคืนแล้ว" ตอนหักจากค่าแรง/เงินเดือนที่จ่ายเงินสดเอง (ผู้ใช้ 2/12/2569)
-- เพิ่มอย่างเดียว ไม่แก้ของเดิม · คนในระบบยังหักผ่านบัญชีค่าแรง/งวดเงินเดือนเหมือนเดิม
CREATE TABLE "requests"."repayments" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "request_id" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "repaid_on" DATE NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "by_user_id" TEXT NOT NULL,
    "by_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voided_at" TIMESTAMPTZ(6),
    "voided_by_name" TEXT,

    CONSTRAINT "repayments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "repayments_amount_positive" CHECK ("amount" > 0)
);

CREATE INDEX "repayments_org_id_request_id_idx" ON "requests"."repayments"("org_id", "request_id");

ALTER TABLE "requests"."repayments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "requests"."repayments" FORCE ROW LEVEL SECURITY;
CREATE POLICY "repayments_isolation" ON "requests"."repayments"
  USING ("org_id" = "requests".current_org_id()) WITH CHECK ("org_id" = "requests".current_org_id());

GRANT SELECT, INSERT ON "requests"."repayments" TO workforce_app;
GRANT UPDATE ("voided_at", "voided_by_name") ON "requests"."repayments" TO workforce_app;
