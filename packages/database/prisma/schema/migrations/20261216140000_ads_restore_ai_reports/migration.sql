-- Google Ads: เอารายงาน AI ในระบบกลับมา (ระหว่างที่ n8n ยังไม่พร้อม)
-- 20261117120000_ads_n8n_agent ลบสองตารางนี้ไป — สร้างกลับด้วยโครงเดิมจาก 20260930190000

CREATE TABLE "ads"."ads_ai_reports" (
    "id" BIGSERIAL NOT NULL,
    "org_id" TEXT NOT NULL,
    "customer_id" VARCHAR(20) NOT NULL,
    "period_from" DATE NOT NULL,
    "period_to" DATE NOT NULL,
    "compare_from" DATE,
    "compare_to" DATE,
    "input_json" JSONB,
    "output_json" JSONB,
    "prompt_version" VARCHAR(20),
    "model" VARCHAR(60),
    "created_at" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP,
    "created_by" VARCHAR(40),

    CONSTRAINT "ads_ai_reports_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ads"."ads_ai_actions" (
    "id" BIGSERIAL NOT NULL,
    "org_id" TEXT NOT NULL,
    "report_id" BIGINT NOT NULL,
    "seq" INTEGER,
    "title" VARCHAR(255),
    "rationale" TEXT,
    "impact" VARCHAR(10),
    "urgency" VARCHAR(20),
    "entity_type" VARCHAR(20),
    "entity_id" BIGINT,
    "status" VARCHAR(20) NOT NULL DEFAULT 'pending',
    "updated_at" TIMESTAMP(3),

    CONSTRAINT "ads_ai_actions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ads_ai_reports_org_id_customer_id_created_at_idx" ON "ads"."ads_ai_reports"("org_id", "customer_id", "created_at");

CREATE INDEX "ads_ai_actions_org_id_report_id_idx" ON "ads"."ads_ai_actions"("org_id", "report_id");

ALTER TABLE "ads"."ads_ai_actions" ADD CONSTRAINT "ads_ai_actions_report_id_fkey" FOREIGN KEY ("report_id") REFERENCES "ads"."ads_ai_reports"("id") ON DELETE CASCADE ON UPDATE CASCADE;
