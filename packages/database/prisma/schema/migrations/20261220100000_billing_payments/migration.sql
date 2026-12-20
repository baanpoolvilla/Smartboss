-- ค่าบริการ SmartBoss (TOR แถว 21) · เพิ่มตารางใหม่อย่างเดียว
CREATE TABLE "core"."billing_payments" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "months" INTEGER NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "slip_url" TEXT NOT NULL,
    "slip_hash" TEXT NOT NULL,
    "trans_ref" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "decided_via" TEXT,
    "note" TEXT NOT NULL DEFAULT '',
    "created_by_id" TEXT NOT NULL,
    "decided_by_id" TEXT,
    "decided_at" TIMESTAMP(3),
    "paid_until" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "billing_payments_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "billing_payments_trans_ref_key" ON "core"."billing_payments" ("trans_ref");
CREATE INDEX "billing_payments_org_id_created_at_idx" ON "core"."billing_payments" ("org_id", "created_at");
CREATE INDEX "billing_payments_status_idx" ON "core"."billing_payments" ("status");
