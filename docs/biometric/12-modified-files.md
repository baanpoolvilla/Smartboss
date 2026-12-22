# 12 · รายการไฟล์ที่เพิ่ม/แก้ทั้งหมด (ยังไม่ commit — branch `feat/fingerprint-central-sync`)

## ฐานข้อมูล
| ไฟล์ | |
|---|---|
| `packages/workforce/db/migrations/0027_biometric_central_sync.sql` | ใหม่ |
| `packages/workforce/db/rollbacks/0027_biometric_central_sync.down.sql` | ใหม่ |
| `packages/workforce/db/src/schema/biometric.ts` | ใหม่ |
| `packages/workforce/db/src/schema/devices.ts`, `schema/index.ts` | แก้ |

## Contracts / config
`packages/workforce/contracts/src/biometric.ts` (ใหม่) · `devices.ts`, `ingestion.ts`, `index.ts`, `routes.ts` (แก้) · `packages/workforce/config/src/schema.ts` (แก้: env ใหม่ 5 ตัว)

## Backend (`apps/workforce-api/src/`)
- ใหม่: `biometric/envelope-crypto.ts`, `vault.service.ts`, `biometric.repository.ts`, `biometric-sync.service.ts`, `biometric.controller.ts`, `biometric.module.ts`
- ใหม่ (test): `biometric/envelope-crypto.test.ts`, `biometric/biometric-sync.test.ts`, `biometric/firmware-vector.test.ts`
- แก้: `devices/device.service.ts` (slot จัดโดย server, delegate การลบ, revoke hook), `devices/device.module.ts`, `ingestion/ingestion.service.ts` (heartbeat/dispatch/ack/ซอง), `ingestion/ingestion.controller.ts`, `ingestion/ingestion.module.ts`, `people/people.service.ts` (R1 พ้นสภาพ), `people/people.module.ts`
- test harness: `testing/test-app.ts` (รับ env เพิ่ม), `testing/device-client.ts` (ถอด/เข้ารหัสซองแบบเครื่อง)
- เครื่องมือ: `apps/workforce-api/tools/gen-firmware-selftest-vector.ts`

## เว็บ (`apps/web/`)
- ใหม่: `app/(shell)/hr/settings/devices/biometric-sync-panel.tsx`, `import-existing-form.tsx`
- ใหม่: `modules/hr/biometric-panel.test.ts` · แก้ `vitest.config.ts` (JSX automatic runtime)
- แก้: `app/(shell)/hr/settings/devices/page.tsx`, `app/(shell)/hr/employees/[id]/page.tsx`, `app/(shell)/hr/actions.ts`, `modules/hr/lib/api.ts`

## เฟิร์มแวร์ (repo แยก `attendance/`)
- ใหม่ (เพิ่มรอบนี้): `apps/workforce-api/src/biometric/biometric-ops.test.ts`; แก้ `biometric-sync.service.ts` (dispatchNext ไม่ส่งงานให้เครื่องที่ยังไม่รายงานความจุ)
- ใหม่: `ESP/smartboss_fingerprint/` (`.ino`, `workforce_client.h`, `sync_crypto.h`, `selftest_vector.h`, `platformio.ini`, `dist/`)
- ใหม่: `ESP/smartboss_sensor_poc/` (ชุดทดสอบ Phase 0)
- ใหม่: `ESP/smartboss_fingerprint/README-ARDUINO.md` (Board config + ไลบรารี)
- PoC v2: `ESP/smartboss_sensor_poc/smartboss_sensor_poc.ino` (โปรโตคอลไบนารี), `README.md`, `windows_tool/` (โหมด USB และ Wi-Fi เข้ารหัส; `fp_poc.py`, `fp_poc_tool.py`, `fp_poc_fake.py`, `test_fp_poc.py`, `requirements.txt`, `README.md`)
- ไม่แก้สเก็ตช์เดิมใดๆ

## เอกสาร
`docs/audit/fingerprint-multi-device-sync-audit.md` · `docs/biometric/*`

## ที่ไม่ได้ทำ (ตามข้อห้าม)
deploy production · แก้ DB production · แฟลชเครื่องจริง · ลบข้อมูลจริง · ใช้ข้อมูลชีวมิติจริง · commit/push · เปิดฟีเจอร์ (ปิดเป็นค่าเริ่มต้น)

## สิ่งแวดล้อมที่ติดตั้งเพิ่มบนเครื่องพัฒนา
`pnpm install --frozen-lockfile` (lockfile เดิม) · PlatformIO (pip) + toolchain ที่ `C:\p` (ใช้ตรวจคอมไพล์; ลบได้)
