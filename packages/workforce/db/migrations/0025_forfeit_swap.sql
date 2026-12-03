-- สลับวัน Day-Off ที่ไม่ได้รับอนุมัติ แล้วไม่มาทำงานในวันที่ขอหยุด → เสียวันหยุดเดิมที่ขอสลับออก
--
-- ที่มา (ผู้ใช้ 3/12/2569): "ถ้าเขามาก็คืน แต่ถ้าไม่มาแล้วหยุดก็ตัด" — คะแนนขาดงาน/เบี้ยขยันเป็นของเดิม ไม่แตะ
-- forfeit_swap_since = วันที่ HR เปิดใช้ · NULL = ปิด (ค่าเริ่มต้น) · มีผลกับคำขอที่ยื่นตั้งแต่วันนั้นเท่านั้น
ALTER TABLE workforce.leave_types
  ADD COLUMN IF NOT EXISTS forfeit_swap_since date;

-- ผลของคำขอสลับหลังวันนั้นจบ: RETURNED (มาทำงาน/ไม่ต้องมา) · FORFEITED (เสียวันเดิม) · REVIEW (HR ดูเอง) · RESTORED (HR คืนให้)
ALTER TABLE workforce.leave_requests
  ADD COLUMN IF NOT EXISTS swap_outcome text
    CHECK (swap_outcome IS NULL OR swap_outcome IN ('RETURNED', 'FORFEITED', 'REVIEW', 'RESTORED')),
  ADD COLUMN IF NOT EXISTS swap_settled_at timestamptz;

-- FORFEITED = ใบวันหยุดเดิมที่ถูกตัด: ไม่ใช่วันหยุดแล้ว (ต้องมาทำงาน) แต่ยังนับว่าใช้โควตาไป
ALTER TABLE workforce.leave_requests DROP CONSTRAINT IF EXISTS leave_requests_status_check;
ALTER TABLE workforce.leave_requests ADD CONSTRAINT leave_requests_status_check
  CHECK (status IN ('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'CANCELLED', 'FORFEITED'));
