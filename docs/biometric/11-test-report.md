# 11 · รายงานผลทดสอบ

> **อ่านก่อน:** ผลทั้งหมดด้านล่างมาจาก **โค้ด + Simulator** (PGlite + `FakeDevice` ที่เซ็น Ed25519 และถอด/เข้ารหัสซองด้วยสูตรเดียวกับเฟิร์มแวร์)
> **ไม่มีผลทดสอบบนฮาร์ดแวร์จริงแม้แต่ข้อเดียว** — รายการฮาร์ดแวร์อยู่ใน 10-uat-checklist.md สถานะ ⚪ ทั้งหมด
> ข้อมูลทดสอบเป็น byte สุ่มสังเคราะห์ ไม่มีข้อมูลชีวมิติจริง

## สรุป
| ชุด | ผล |
|---|---|
| `npx vitest run --config vitest.workforce.config.ts` (ทั้ง workforce) | **31 ไฟล์ · 532 tests ผ่านหมด** (ก่อนเริ่มงาน: 501) |
| ของใหม่: `apps/workforce-api/src/biometric/` | 4 ไฟล์ · 45 tests ผ่าน (เพิ่ม `biometric-ops.test.ts` 11 ข้อ) |
| `apps/web` vitest ทั้งชุด (รวม component test ใหม่ 6 ข้อ) | 100 ไฟล์ผ่าน · 968 tests ผ่าน (5 ไฟล์/86 tests skip เดิม) |
| เครื่องมือ Windows + ตัวจำลอง (`python -m unittest test_fp_poc`) | 18 tests ผ่าน — **SIMULATOR** (รวมช่อง Wi-Fi เข้ารหัส) |
| `tsc --noEmit` apps/workforce-api | สะอาด |
| `tsc --noEmit` + `eslint` apps/web (ส่วนที่แก้) | สะอาด |
| Migration/RLS/schema-invariants (รวมตารางใหม่ FORCE RLS) | ผ่าน (ชุด `packages/workforce/db`) |
| คอมไพล์เฟิร์มแวร์ (Arduino-ESP32 3.3.13, esp32dev, Huge APP) | ผ่าน — Flash 45.4%, RAM 18.5% |
| คอมไพล์เฟิร์มแวร์ PoC v2 (+Wi-Fi เข้ารหัส) | ผ่าน — Flash 34.6%, RAM 18.7% |

## ครอบคลุมอะไรบ้าง (Simulator)
| หมวด | test |
|---|---|
| Unit — crypto | Ed25519→X25519 ตรงสูตร libsodium · ECIES round-trip · AAD ผูก · ดัดแปลง/ข้ามเครื่องถอดไม่ได้ · vault round-trip + crypto-shredding · bitmap |
| Firmware compat | เวกเตอร์ใน `selftest_vector.h` ถอดได้ด้วยโค้ด server; AAD ผิดถอดไม่ได้ |
| Regression (flag OFF) | slot จัดโดย server · ACK ไม่มีซองใช้ได้ · ไม่สร้าง job · ไม่แจก server key · เปิดโดยไม่ยืนยัน PDPA ถูกปฏิเสธ |
| Integration/API | enroll→vault→sync→hash→SYNCED · ซองของเครื่องหนึ่งใช้กับอีกเครื่องไม่ได้ · เครื่องใหม่ได้อัตโนมัติ · overview/jobs ไม่รั่ว ciphertext |
| Offline/Recovery | OFFLINE (คำนวณ) · retry+backoff→FAILED · ACK ซ้ำถูกปฏิเสธ · คำสั่งหมดอายุปล่อย PENDING (R2) |
| Permission | route ใหม่อยู่ใน registry → authorization/permission-coverage tests เดิมครอบคลุม (ผ่าน) · สิทธิ์รายพนักงาน (SELECTED) |
| Concurrency | จอง slot พร้อมกัน 3 คำขอ → slot ไม่ซ้ำ · เซนเซอร์เต็ม → 409 (ความจุจากที่เครื่องรายงาน) |
| Data integrity | hash ใน ACK ผิด → ไม่ขึ้น SYNCED · AAD ผิด → ไม่เก็บอะไร · audit/events ไม่มี ciphertext/กุญแจ |
| Lifecycle | พ้นสภาพ → ACTIVE หายทันที + DELETE ทุกเครื่อง + ตู้ถูกทำลาย (R1) · revoke เครื่อง → job REVOKED |
| Reconciliation | slot กำพร้าบนเซนเซอร์ถูกรายงาน · slot ที่หายจากเซนเซอร์ถูก re-queue อัตโนมัติ (healMissing) และซิงก์ซ้ำสำเร็จ · slot ที่ยังอยู่ไม่ถูกแตะ |
| Retention | retention>0: เก็บ ciphertext จนครบกำหนด (29 วันยังอยู่ / 31 วันถูกทำลาย + event TEMPLATE_PURGED) · retention=0 ทำลายทันที |
| Key rotation | ข้อมูลกุญแจเก่าถอดได้หลังหมุน + ข้อมูลใหม่ใช้กุญแจใหม่ · ถอด `_PREVIOUS` แล้วถอดไม่ได้ (fail closed) · กุญแจผิด/ย้าย record ข้าม id ถอดไม่ได้ |
| High load (SIMULATOR/PGlite) | 4 เครื่อง × 10 พนักงาน: 40 jobs SYNCED, slot ไม่ซ้ำต่อเครื่อง, ใช้เวลา ~2–4 วินาที (ไม่ใช่ตัวเลข production) |
| Offline recovery | เครื่องที่ออฟไลน์ได้ template เมื่อกลับมา · ACK ซ้ำจาก outbox ไม่ทำให้สถานะเพี้ยน |
| Legacy firmware | เครื่องที่ยังไม่รายงานความจุ (wf-1.x) **ไม่ได้รับ SYNC_TEMPLATE** จนกว่าจะอัปเกรด (แก้ช่องโหว่ที่พบระหว่างรีวิวความเข้ากัน) |
| Frontend (ระดับ component, ไม่ใช่ browser) | render ฝั่ง server ของ `BiometricSyncPanel`: flag off/on, ไม่มีสิทธิ์จัดการ→ไม่มีฟอร์ม, ป้ายสถานะภาษาไทยครบ, ไม่มีคำว่า ciphertext/envelope/private_key ใน HTML |
| Import (Phase 5) | dry-run ไม่สร้างคำสั่ง · ยืนยันแล้วอัปโหลดเข้าตู้ (IMPORT) · enrollment เดิมคงอยู่ |

## ยังไม่ได้ทดสอบ / ช่องว่างที่ตั้งใจแจ้ง
- ⚪ **ฮาร์ดแวร์จริงทั้งหมด**: การจับคู่ข้ามเซนเซอร์, ขนาด template, read-back hash บน AS608, เวลา sync จริง, สแกนระหว่าง sync, ไฟดับ, LCD
- ⚪ **Crypto self-test บน ESP32 จริง** (เวกเตอร์ตรวจฝั่ง server แล้ว แต่ยังไม่เคยรันบน libsodium/mbedTLS ของชิป)
- ⚪ UI เว็บ: ไม่มี Playwright ในโปรเจกต์ → **ไม่ได้ทำ browser E2E** (มีเพียง component test + type/lint) ต้องคลิกจริงตาม 10-uat-checklist
- ⚪ ภาระสูงจริงบน Postgres production ยังไม่ได้วัด (ตัวเลขข้างบนมาจาก PGlite ในหน่วยความจำ)
- ไม่มีคิวออฟไลน์ของ "เหตุการณ์สแกน" บนเฟิร์มแวร์ (ข้อจำกัดเดิม) — เฉพาะ sync/ACK/ลบที่ทนออฟไลน์
- Arduino-ESP32 core 4.x ไม่รองรับ (ตรึง 3.x)
