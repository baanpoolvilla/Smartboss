-- ชั่วโมงทำงานปกติต่อวันของคนงาน (คิด OT รายชั่วโมง) — null = 8 เหมือนเดิม
ALTER TABLE "daily_worker"."pay_rates" ADD COLUMN "day_hours" DECIMAL(4,2);
ALTER TABLE "daily_worker"."pay_rates" ADD CONSTRAINT "pay_rates_day_hours_range" CHECK ("day_hours" IS NULL OR ("day_hours" >= 1 AND "day_hours" <= 24));
ALTER TABLE "requests"."requests" ADD COLUMN "ot_day_hours" DECIMAL(4,2);
GRANT UPDATE ("ot_day_hours") ON "requests"."requests" TO workforce_app;
