-- สมัครใช้งานเอง + เจ้าของบริษัท + เชิญคน (ผู้ใช้ 13/12/2569) · เพิ่มอย่างเดียว บริษัทเดิมทุกค่า = null (เหมือนเดิม)
ALTER TABLE "core"."organizations" ADD COLUMN IF NOT EXISTS "owner_user_id" TEXT;
ALTER TABLE "core"."organizations" ADD COLUMN IF NOT EXISTS "trial_ends_at" TIMESTAMP(3);
ALTER TABLE "core"."organizations" ADD COLUMN IF NOT EXISTS "signup_source" TEXT;
ALTER TABLE "core"."organizations" ADD COLUMN IF NOT EXISTS "business_type" TEXT;
ALTER TABLE "core"."organizations" ADD COLUMN IF NOT EXISTS "onboarding" JSONB;

CREATE TABLE IF NOT EXISTS "core"."org_invitations" (
  "id" TEXT NOT NULL,
  "org_id" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "email" TEXT,
  "role_code" TEXT NOT NULL,
  "department_id" TEXT,
  "token_hash" TEXT NOT NULL,
  "invited_by" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "max_uses" INTEGER NOT NULL DEFAULT 1,
  "uses" INTEGER NOT NULL DEFAULT 0,
  "expires_at" TIMESTAMP(3) NOT NULL,
  "last_sent_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "org_invitations_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "org_invitations_token_hash_key" ON "core"."org_invitations"("token_hash");
CREATE INDEX IF NOT EXISTS "org_invitations_org_id_idx" ON "core"."org_invitations"("org_id");

CREATE TABLE IF NOT EXISTS "core"."ownership_transfers" (
  "id" TEXT NOT NULL,
  "org_id" TEXT NOT NULL,
  "from_user_id" TEXT NOT NULL,
  "to_user_id" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "expires_at" TIMESTAMP(3) NOT NULL,
  "decided_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ownership_transfers_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ownership_transfers_org_id_idx" ON "core"."ownership_transfers"("org_id");
CREATE INDEX IF NOT EXISTS "ownership_transfers_to_user_id_idx" ON "core"."ownership_transfers"("to_user_id");

CREATE TABLE IF NOT EXISTS "core"."email_codes" (
  "id" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "purpose" TEXT NOT NULL,
  "code_hash" TEXT NOT NULL,
  "payload" JSONB,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "expires_at" TIMESTAMP(3) NOT NULL,
  "consumed_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "email_codes_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "email_codes_email_purpose_idx" ON "core"."email_codes"("email", "purpose");
