/**
 * คำอธิบายบทบาทแบบคนทั่วไปเข้าใจ (13/12/2569) — ใช้ตอนเชิญคน สมัคร และคู่มือ
 * 4 บทบาทหลัก: Boss (CEO) · IT (ADMIN) · Manager (MANAGER) · Staff (STAFF) — ที่เหลือเป็นบทบาทเฉพาะทาง
 * ชื่อ Boss ใช้ชื่อเรียกที่บริษัทตั้ง (ceoTitle) ส่งเข้ามาเป็น bossTitle
 */
export const MAIN_ROLE_CODES = ["CEO", "ADMIN", "MANAGER", "STAFF"] as const;

export function roleGuide(code: string, bossTitle = "Boss"): { label: string; desc: string } {
  switch (code) {
    case "CEO":
      return { label: bossTitle, desc: "เห็นข้อมูลทั้งบริษัท อนุมัติทุกเรื่อง ดูเงินเดือนได้" };
    case "ADMIN":
      return { label: "IT / ผู้ดูแลระบบ", desc: "ตั้งค่าระบบ เชิญและจัดการคน ไม่เห็นเงินเดือนรายคน" };
    case "MANAGER":
      return { label: "หัวหน้า", desc: "ดูแลแผนกตัวเอง สั่งงาน อนุมัติลาและ OT ของลูกทีม" };
    case "STAFF":
      return { label: "พนักงาน", desc: "ลงเวลา ลา รับและส่งงาน ส่งรายงาน แจ้งซ่อม" };
    case "HR_OFFICER":
      return { label: "ฝ่ายบุคคล", desc: "ดูแลข้อมูลพนักงาน เวลาเข้างาน การลา เบิกจ่าย · เงินเดือนรายคนต้องให้ Boss เพิ่มชื่อที่ตั้งค่าเงินเดือน" };
    case "ACCOUNTANT":
      return { label: "บัญชี", desc: "ดูแลค่าใช้จ่าย เบิกจ่าย" };
    case "TECHNICIAN":
      return { label: "ช่าง", desc: "รับใบแจ้งซ่อมและปิดงานซ่อม" };
    case "CARETAKER":
      return { label: "ผู้ดูแลสถานที่", desc: "ดูแลบ้านหรือสถานที่ที่ได้รับมอบหมาย แจ้งซ่อม" };
    case "SALE_ADMIN":
      return { label: "แอดมินขาย", desc: "งานฝ่ายขาย" };
    case "MARKETING":
      return { label: "การตลาด", desc: "งานฝ่ายการตลาด" };
    default:
      return { label: code, desc: "" };
  }
}
