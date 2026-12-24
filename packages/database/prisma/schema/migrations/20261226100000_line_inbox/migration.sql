-- TOR แถว 20, 44: แชทกลุ่ม LINE ของพาร์ทเนอร์ — ตารางใหม่อย่างเดียว ไม่แตะข้อมูลเดิม · รันซ้ำได้
-- ปิดอยู่ทุกบริษัทจนกว่าจะเปิดโมดูลที่ /admin/modules
DO $$
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);

  CREATE TABLE IF NOT EXISTS "chat"."line_groups" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "line_group_id" TEXT NOT NULL,
    "active_group_id" TEXT,
    "name" TEXT NOT NULL DEFAULT '',
    "member_count" INTEGER NOT NULL DEFAULT 0,
    "partner_name" TEXT NOT NULL DEFAULT '',
    "partner_contact" TEXT NOT NULL DEFAULT '',
    "partner_note" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'open',
    "assignee_id" TEXT,
    "claimed_by" TEXT NOT NULL,
    "claimed_at" TIMESTAMP(3) NOT NULL,
    "released_at" TIMESTAMP(3),
    "reply_token" TEXT,
    "reply_token_at" TIMESTAMP(3),
    "last_message_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_preview" TEXT NOT NULL DEFAULT '',
    CONSTRAINT "line_groups_pkey" PRIMARY KEY ("id")
  );
  CREATE UNIQUE INDEX IF NOT EXISTS "line_groups_active_group_id_key" ON "chat"."line_groups" ("active_group_id");
  CREATE UNIQUE INDEX IF NOT EXISTS "line_groups_org_id_id_key" ON "chat"."line_groups" ("org_id", "id");
  CREATE UNIQUE INDEX IF NOT EXISTS "line_groups_org_id_line_group_id_key" ON "chat"."line_groups" ("org_id", "line_group_id");
  CREATE INDEX IF NOT EXISTS "line_groups_org_id_status_last_message_at_idx" ON "chat"."line_groups" ("org_id", "status", "last_message_at");

  -- FK คู่ (org_id, group_id) = ข้อความของบริษัทหนึ่งไปอยู่ใต้กลุ่มของอีกบริษัทไม่ได้
  CREATE TABLE IF NOT EXISTS "chat"."line_group_messages" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "group_id" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "line_message_id" TEXT,
    "client_key" TEXT,
    "sender_line_id" TEXT,
    "sender_name" TEXT NOT NULL DEFAULT '',
    "user_id" TEXT,
    "kind" TEXT NOT NULL,
    "text" TEXT NOT NULL DEFAULT '',
    "file_url" TEXT,
    "preview_url" TEXT,
    "file_name" TEXT,
    "file_size" INTEGER,
    "file_status" TEXT,
    "sticker_package_id" TEXT,
    "sticker_id" TEXT,
    "send_status" TEXT,
    "send_error" TEXT,
    "sent_via" TEXT,
    "billed" INTEGER NOT NULL DEFAULT 0,
    "unsent_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "line_group_messages_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "line_group_messages_group_fkey" FOREIGN KEY ("org_id", "group_id") REFERENCES "chat"."line_groups"("org_id", "id") ON DELETE CASCADE ON UPDATE CASCADE
  );
  CREATE UNIQUE INDEX IF NOT EXISTS "line_group_messages_line_message_id_key" ON "chat"."line_group_messages" ("line_message_id");
  CREATE UNIQUE INDEX IF NOT EXISTS "line_group_messages_client_key_key" ON "chat"."line_group_messages" ("client_key");
  CREATE INDEX IF NOT EXISTS "line_group_messages_org_id_group_id_created_at_idx" ON "chat"."line_group_messages" ("org_id", "group_id", "created_at");

  CREATE TABLE IF NOT EXISTS "chat"."line_claim_codes" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "code_hash" TEXT NOT NULL,
    "partner_name" TEXT NOT NULL DEFAULT '',
    "expires_at" TIMESTAMP(3) NOT NULL,
    "used_at" TIMESTAMP(3),
    "used_group_id" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "line_claim_codes_pkey" PRIMARY KEY ("id")
  );
  CREATE UNIQUE INDEX IF NOT EXISTS "line_claim_codes_code_hash_key" ON "chat"."line_claim_codes" ("code_hash");
  CREATE INDEX IF NOT EXISTS "line_claim_codes_org_id_idx" ON "chat"."line_claim_codes" ("org_id");

  CREATE TABLE IF NOT EXISTS "chat"."line_quick_replies" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "line_quick_replies_pkey" PRIMARY KEY ("id")
  );
  CREATE INDEX IF NOT EXISTS "line_quick_replies_org_id_idx" ON "chat"."line_quick_replies" ("org_id");
END $$;

-- สวิตช์รายบริษัท: มีแถว Module แต่ไม่มี org_modules = ปิดทุกบริษัท
INSERT INTO "core"."modules" ("id", "code", "name", "color", "is_enabled", "sort_order")
VALUES (gen_random_uuid()::text, 'line_inbox', 'แชทกลุ่ม LINE พาร์ทเนอร์', '#06C755', false, 12)
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "core"."permissions" ("id", "code", "module_id")
SELECT gen_random_uuid()::text, c.code, m."id"
  FROM (VALUES ('line_inbox.access'), ('line_inbox.manage')) AS c(code)
  JOIN "core"."modules" m ON m."code" = 'line_inbox'
ON CONFLICT ("code") DO NOTHING;

-- ให้เฉพาะแอดมินกับหัวหน้าบริษัท — บทบาทอื่นติ๊กเพิ่มที่หน้าบทบาท
INSERT INTO "core"."role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id"
  FROM "core"."roles" r
  JOIN "core"."permissions" p ON p."code" IN ('line_inbox.access', 'line_inbox.manage')
 WHERE r."code" IN ('ADMIN', 'CEO')
ON CONFLICT DO NOTHING;

-- ประวัติการเปลี่ยนแปลง (core.data_changes) — ไม่เก็บเนื้อข้อความและแฮชรหัส
DO $$
BEGIN
  IF to_regprocedure('core.capture_change()') IS NOT NULL THEN
    CREATE OR REPLACE TRIGGER capture_change
      AFTER INSERT OR DELETE OR UPDATE OF "org_id", "active_group_id", "assignee_id", "partner_name", "partner_contact", "partner_note", "released_at" ON "chat"."line_groups"
      FOR EACH ROW EXECUTE FUNCTION core.capture_change('id,org_id,line_group_id,active_group_id,name,assignee_id,partner_name,partner_contact,partner_note,claimed_by,released_at');
    CREATE OR REPLACE TRIGGER capture_change AFTER DELETE ON "chat"."line_group_messages"
      FOR EACH ROW EXECUTE FUNCTION core.capture_change('id,org_id,group_id,direction,kind,user_id,created_at');
    CREATE OR REPLACE TRIGGER capture_change AFTER INSERT OR UPDATE OR DELETE ON "chat"."line_claim_codes"
      FOR EACH ROW EXECUTE FUNCTION core.capture_change('id,org_id,partner_name,expires_at,used_at,used_group_id,created_by');
    CREATE OR REPLACE TRIGGER capture_change AFTER INSERT OR UPDATE OR DELETE ON "chat"."line_quick_replies"
      FOR EACH ROW EXECUTE FUNCTION core.capture_change('id,org_id,title,text,created_by');
  END IF;
END $$;
