import { randomBytes } from "node:crypto";

/** บันทึกสาเหตุจริงไว้ใน log แล้วคืนรหัสสั้นให้ผู้ใช้แจ้ง — ข้อความจากฐานข้อมูล/ที่เก็บไฟล์ไม่หลุดไปหน้าจอ */
export function logErrorRef(where: string, err: unknown): string {
  const ref = randomBytes(3).toString("hex");
  console.error(`[${where}] ref=${ref}`, err);
  return ref;
}
