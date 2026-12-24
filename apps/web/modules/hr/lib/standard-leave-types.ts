/** ชุดประเภทการลามาตรฐาน — ใช้ทั้งปุ่ม "สร้างชุดมาตรฐาน" (hr/actions.ts) และหน้าตั้งที่ทำงานของบริษัทที่สมัครเอง */
export const STANDARD_LEAVE_TYPES = [
  /*
   * วันหยุดประจำเดือนเป็น "สิทธิ์" ไม่ใช่คำขอ — เลือกวันเองแล้วมีผลทันที
   * 6 วันเป็นค่าตั้งต้นที่เจ้าของกำหนด ไม่ใช่ค่าฝังในโค้ด: เก็บลง
   * monthly_quota_days ของประเภทนั้น แก้เป็นเลขอื่นได้ที่หน้าจอ
   */
  { name: "วันหยุดประจำเดือน", paid: true, autoApprove: true, monthlyDays: 6 },
  { name: "ลาป่วย", paid: true, autoApprove: false, monthlyDays: 0 },
  { name: "ลากิจ", paid: true, autoApprove: false, monthlyDays: 0 },
  { name: "ลาพักร้อน", paid: true, autoApprove: false, monthlyDays: 0 },
  { name: "ลาไม่รับค่าจ้าง", paid: false, autoApprove: false, monthlyDays: 0 },
] as const;
/** ประเภทที่ให้แต่ละคนเลือกวันหยุดเอง */
export const MONTHLY_DAY_OFF = STANDARD_LEAVE_TYPES[0].name;
