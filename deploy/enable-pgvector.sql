-- TOR แถว 50, 111: เปิด pgvector — ต้องใช้ image ที่มีส่วนเสริมก่อน (deploy/extras/compose.pgvector.yml)
--   bash deploy/psql.sh -f deploy/enable-pgvector.sql    (หรือวางใน psql)
-- แล้วตั้ง VECTOR_BACKEND=pgvector · เลิกใช้: ลบตัวแปรนั้น ระบบกลับไปคำนวณในแอปเอง
CREATE EXTENSION IF NOT EXISTS vector;
CREATE TABLE IF NOT EXISTS core.search_vectors_pg (
  org_id    text NOT NULL,
  source_id text NOT NULL,
  text_hash text NOT NULL,
  embedding vector(512) NOT NULL,
  PRIMARY KEY (org_id, source_id)
);
-- ดัชนี HNSW สำหรับ cosine (<=>) · การค้นของแอปกรองบริษัท+สิทธิ์ก่อนแล้วเทียบตรงทุกแถวที่เหลือ
-- จึงยังไม่ใช้ดัชนีนี้ (HNSW กรองทีหลัง ผลอาจขาด) — มีไว้สำหรับการค้นที่ไม่กรองรายรหัส
CREATE INDEX IF NOT EXISTS search_vectors_pg_embedding_hnsw
  ON core.search_vectors_pg USING hnsw (embedding vector_cosine_ops);
