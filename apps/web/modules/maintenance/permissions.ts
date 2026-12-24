/**
 * Permission codes ของโมดูล maintenance (port จาก role capabilities เดิมของ ChangYai)
 * ใช้ทั้งฝั่ง manifest (คุมเมนู), guard หน้า, และ seed (ผูกกับ role)
 */
export const MAINT_PERMS = {
  access: "maintenance.access",

  workorderView: "maintenance.workorder.view",
  workorderManage: "maintenance.workorder.manage",
  workorderComplete: "maintenance.workorder.complete",
  workorderDelete: "maintenance.workorder.delete",

  propertyView: "maintenance.property.view",
  propertyManage: "maintenance.property.manage",
  /** เลิกใช้/ใช้บ้านต่อ — ไม่ลบประวัติ จึงให้หัวหน้างาน/ผู้ดูแลบ้านทำเองได้ (ลบจริงยังต้อง property.manage) */
  propertyArchive: "maintenance.property.archive",

  assetView: "maintenance.asset.view",
  assetManage: "maintenance.asset.manage",

  pmView: "maintenance.pm.view",
  pmManage: "maintenance.pm.manage",
  pmMoveRounds: "maintenance.pm.move_rounds",

  expenseView: "maintenance.expense.view",
  expenseManage: "maintenance.expense.manage",

  contractorView: "maintenance.contractor.view",
  contractorManage: "maintenance.contractor.manage",
  /** เพิ่ม Contact ใหม่อย่างเดียว (แก้/ลบของที่มีอยู่ยังต้อง contractor.manage) — ผู้ใช้ 8/11/2569 ให้ผู้ดูแลบ้านเพิ่มได้ */
  contractorCreate: "maintenance.contractor.create",
  /** แจ้งของเสียด้วยฟอร์มสั้น (เปิดใบงานแบบเต็ม/แก้ใบไม่ได้) */
  workorderReport: "maintenance.workorder.report",

  poView: "maintenance.po.view",
  poCreate: "maintenance.po.create",
  poApprove: "maintenance.po.approve",

  admin: "maintenance.admin",
} as const;

export const ALL_MAINT_PERMS: string[] = Object.values(MAINT_PERMS);

/** คำอธิบายไทยของแต่ละสิทธิ์ — ใช้บนหน้า /admin/roles */
export const MAINT_PERM_LABELS: Record<string, string> = {
  [MAINT_PERMS.access]: "เข้าใช้โมดูลแจ้งซ่อมบำรุง",
  [MAINT_PERMS.workorderView]: "ดูใบงาน",
  [MAINT_PERMS.workorderManage]: "สร้าง/แก้ไข/มอบหมายใบงาน",
  [MAINT_PERMS.workorderComplete]: "ปิดงาน (แจ้งว่าทำเสร็จ)",
  [MAINT_PERMS.workorderDelete]: "ลบใบงานที่ยังไม่ปิดและยังไม่เลยกำหนด",
  [MAINT_PERMS.propertyView]: "ดูรายชื่อบ้าน",
  [MAINT_PERMS.propertyManage]: "เพิ่ม/แก้ไข/ลบบ้าน",
  [MAINT_PERMS.propertyArchive]: "เลิกใช้บ้าน / ใช้บ้านต่อ (ไม่ลบประวัติ)",
  [MAINT_PERMS.assetView]: "ดูอุปกรณ์",
  [MAINT_PERMS.assetManage]: "เพิ่ม/แก้ไข/ลบอุปกรณ์",
  [MAINT_PERMS.pmView]: "ดูแผนบำรุงรักษา (PM)",
  [MAINT_PERMS.pmManage]: "สร้าง/แก้ไขแผน PM",
  [MAINT_PERMS.pmMoveRounds]: "แก้วันที่แผน PM แล้วใบที่เปิดอยู่เลื่อนตาม (เปิดชั่วคราว ข้ามการขออนุมัติเลื่อน)",
  [MAINT_PERMS.expenseView]: "ดูค่าใช้จ่าย",
  [MAINT_PERMS.expenseManage]: "บันทึก/แก้ไขค่าใช้จ่าย",
  [MAINT_PERMS.contractorView]: "ดูรายชื่อผู้รับเหมา/Contact",
  [MAINT_PERMS.contractorManage]: "เพิ่ม/แก้ไขผู้รับเหมา",
  [MAINT_PERMS.contractorCreate]: "เพิ่ม Contact ใหม่ (แก้/ลบไม่ได้)",
  [MAINT_PERMS.workorderReport]: "แจ้งของเสีย (ฟอร์มสั้น ให้คนที่สร้างใบงานเองไม่ได้)",
  [MAINT_PERMS.poView]: "ดูใบสั่งซื้อ (PR/PO)",
  [MAINT_PERMS.poCreate]: "เปิด PR / สร้างใบสั่งซื้อ",
  [MAINT_PERMS.poApprove]: "อนุมัติใบสั่งซื้อ",
  [MAINT_PERMS.admin]: "ตั้งค่าโมดูลแจ้งซ่อมบำรุง",
};
