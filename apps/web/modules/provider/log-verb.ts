/** จัดการกระทำเป็นกลุ่ม เพิ่ม / แก้ไข / ลบ / อนุมัติ จากข้อความภาษาไทยของประวัติแต่ละแหล่ง (ขึ้นต้นด้วยคำกริยา) */
export type Verb = "add" | "edit" | "delete" | "approve" | "other";

const RULES: [Verb, RegExp][] = [
  ["delete", /^(ลบ|ยกเลิก|ล้าง|เลิก|เอา.*ออก)/],
  ["approve", /^(อนุมัติ|ไม่อนุมัติ|ยืนยัน|พิจารณา|ตรวจ|ปฏิเสธ)/],
  ["add", /^(สร้าง|เพิ่ม|อัปโหลด|ยื่น|ลง |ออกรหัส|ส่งคำเชิญ)/],
  ["edit", /^(แก้|เปลี่ยน|ย้าย|อัปเดต|ปรับ|ตั้ง|กู้คืน|คืน|รีเซ็ต|เปิดใช้|ปิดใช้|เปิดงานกลับ|โอน|ผูก)/],
];

export function verbOf(what: string): Verb {
  return RULES.find(([, re]) => re.test(what))?.[0] ?? "other";
}

/**
 * แจ้งซ่อมบันทึกการอนุมัติ/ยกเลิกเป็น "เปลี่ยนสถานะ" — ดูคำแรกของประโยคที่ระบบเขียนไว้ (ตัวประโยคไม่ถูกส่งออก)
 * คืนคำกริยาที่จะขึ้นแทน หรือ null = ใช้ชื่อเดิม
 */
export function maintenanceVerb(action: string, summary: string): string | null {
  if (!["status", "update", "other"].includes(action)) return null;
  const word = /^(ไม่อนุมัติ|อนุมัติ|ยกเลิก|ลบ)/.exec(summary)?.[1];
  return word ?? (summary.startsWith("ตรวจแล้ว") ? "ตรวจงาน" : null);
}
