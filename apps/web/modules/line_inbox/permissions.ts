export const LINE_INBOX_PERMS = {
  /** เห็นแชทกลุ่ม LINE ของบริษัท ตอบ มอบหมาย และเปลี่ยนสถานะ */
  access: "line_inbox.access",
  /** สร้างรหัสเชื่อมกลุ่ม เลิกเชื่อม และจัดการข้อความสำเร็จรูป */
  manage: "line_inbox.manage",
} as const;

export const ALL_LINE_INBOX_PERMS: string[] = Object.values(LINE_INBOX_PERMS);

export const LINE_INBOX_PERM_LABELS: Record<string, string> = {
  [LINE_INBOX_PERMS.access]: "ดูและตอบแชทกลุ่ม LINE ของพาร์ทเนอร์",
  [LINE_INBOX_PERMS.manage]: "เชื่อม/เลิกเชื่อมกลุ่ม LINE และตั้งข้อความสำเร็จรูป",
};
