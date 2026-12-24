// TOR แถว 136: เปิดบังคับ 2 ชั้นทั้งที่คนกดยังไม่ผูกแอป = ไม่ให้บันทึก (กันล็อกตัวเองออก)
import assert from "node:assert/strict";
import test from "node:test";

import { wouldLockOut } from "../../lib/platform-security";

test("ยังไม่ผูกแอป: เปิดตรง ๆ หรือเปิดผ่าน TOR_STRICT ไม่ได้ · ผูกแล้วเปิดได้", () => {
  assert.equal(wouldLockOut(false, {}, { PLATFORM_SUPERADMIN_2FA: "1" }), true);
  assert.equal(wouldLockOut(false, {}, { TOR_STRICT: "1" }), true);
  assert.equal(wouldLockOut(false, {}, { TOR_STRICT: "1", PLATFORM_SUPERADMIN_2FA: "0" }), false);
  assert.equal(wouldLockOut(true, {}, { PLATFORM_SUPERADMIN_2FA: "1" }), false);
});

test("บังคับอยู่แล้ว: บันทึกค่าอื่นหรือปิดได้ตามปกติ", () => {
  const on = { PLATFORM_SUPERADMIN_2FA: "1" };
  assert.equal(wouldLockOut(false, on, on), false);
  assert.equal(wouldLockOut(false, on, { PLATFORM_SUPERADMIN_2FA: undefined }), false);
});
