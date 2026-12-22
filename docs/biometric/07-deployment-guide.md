# 07 · Deployment guide (ยังไม่ได้ deploy — ทำเมื่อผู้รับผิดชอบอนุมัติเท่านั้น)

> ส่งมอบนี้ **ไม่ได้ deploy production, ไม่ได้แก้ DB production, ไม่ได้แฟลชเครื่องจริง, ไม่ได้ commit/push** (อยู่บน branch `feat/fingerprint-central-sync` ในเครื่อง)

## ลำดับ (ปลอดภัยที่สุด: ลงโค้ดก่อน เปิดฟีเจอร์ทีหลัง)
1. **Backup DB** (06-migration-guide.md)
2. Deploy โค้ด workforce-api + web **โดยฟีเจอร์ยังปิด** (ไม่ตั้ง `BIOMETRIC_SYNC_ENABLED`)
   - รัน migration `0027` (`npm run wf:migrate`) — เพิ่มตาราง/คอลัมน์เท่านั้น ไม่ลบ/แก้ข้อมูลเดิม; enrollment เดิมคงสถานะ
   - หลัง deploy ระบบต้องทำงานเหมือนเดิม: ตรวจสแกนปกติ, enroll ปกติ (ตอนนี้ slot ถูกจัดโดย server)
   - บน DO: ต้องเพิ่ม swap ก่อน build (ดู memory/ขั้นตอน deploy เดิม)
3. (ภายหลัง เมื่อผ่านเงื่อนไขทั้งหมดด้านล่าง) ตั้ง env:
   ```
   BIOMETRIC_VAULT_KEY=<openssl rand -base64 32>   # คนละค่ากับ FIELD_ENCRYPTION_KEY, สำรองนอกระบบ
   BIOMETRIC_VAULT_KEY_ID=v1
   BIOMETRIC_SYNC_ENABLED=true
   ```
   รีสตาร์ท API → config ตรวจให้: เปิดโดยไม่มีกุญแจ หรือกุญแจซ้ำ FIELD_ENCRYPTION_KEY → **เริ่มระบบไม่ได้** (กันพลาด)
4. แฟลชเฟิร์มแวร์ `sb-2.x` ทีละเครื่อง (04) เริ่มจากเครื่องทดสอบ → ตรวจ heartbeat ขึ้น capacity/bitmap ในหน้าเว็บ
5. เปิดในหน้าตั้งค่าของบริษัท (ติ๊ก PDPA) → ทดสอบกับพนักงานทดลอง 1–2 คน → ค่อยขยาย

## เงื่อนไขก่อนเปิดฟีเจอร์ (Gate)
- [ ] ผ่านการทบทวน PDPA/DPIA และมีเอกสารอนุมัติ (บันทึกเลขที่ในหน้าตั้งค่า)
- [ ] Hardware UAT ผ่านครบ (10-uat-checklist.md) โดยมีคนลงชื่อ
- [ ] backup DB + กุญแจตู้เก็บอยู่ที่เก็บแยก
- [ ] แผน rollback ซ้อมแล้ว (08)

## ค่า config ใหม่ (ทั้งหมด optional เมื่อฟีเจอร์ปิด)
| env | ค่าเริ่มต้น | หมายเหตุ |
|---|---|---|
| `BIOMETRIC_SYNC_ENABLED` | false | |
| `BIOMETRIC_VAULT_KEY` | — | base64 32 ไบต์ จำเป็นเมื่อเปิด |
| `BIOMETRIC_VAULT_KEY_ID` | v1 | ป้ายกำกับกุญแจ (เก็บคู่กับ template) |
| `BIOMETRIC_VAULT_KEY_PREVIOUS` / `_ID` | — | ใช้ตอนหมุนกุญแจ |
