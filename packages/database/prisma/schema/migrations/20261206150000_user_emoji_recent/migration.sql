-- อิโมจิ "ใช้ล่าสุด" รายคน (ผู้ใช้ 6/12/2569 "FB/LINE ยังจำได้ เราก็ต้องทำได้") — เก็บบนเซิร์ฟเวอร์ ทุกเครื่องเห็นเหมือนกัน
-- เพิ่มตารางใหม่อย่างเดียว · ไม่มีแถว = ยังไม่เคยใช้ (หน้าเว็บใช้ของที่จำในเครื่องไปก่อนเหมือนเดิม)
CREATE TABLE "core"."user_emoji_recent" (
    "user_id" TEXT NOT NULL,
    "emojis" JSONB NOT NULL DEFAULT '[]',
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_emoji_recent_pkey" PRIMARY KEY ("user_id")
);
