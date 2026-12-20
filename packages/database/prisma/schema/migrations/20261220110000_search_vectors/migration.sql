-- ค้นตามความหมาย (TOR แถว 50, 51) · เพิ่มตารางใหม่อย่างเดียว
CREATE TABLE "core"."search_vectors" (
    "org_id" TEXT NOT NULL,
    "source_id" TEXT NOT NULL,
    "text_hash" TEXT NOT NULL,
    "embedding" DOUBLE PRECISION[],
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "search_vectors_pkey" PRIMARY KEY ("org_id","source_id")
);
