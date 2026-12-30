/** หน้าช่วยเหลือ (30/12/2569) — ปิดเป็นค่าเริ่มต้นทุกสวิตช์ ปิดอยู่ = ปุ่มแจ้งปัญหาทำงานแบบเดิมทุกอย่าง */
export const selfHelpEnabled = () => process.env.NEXT_PUBLIC_SELF_HELP === "1";
export const selfHelpAiEnabled = () => selfHelpEnabled() && process.env.SELF_HELP_AI === "1";
export const selfHelpLineEnabled = () => selfHelpEnabled() && process.env.SELF_HELP_LINE === "1";

/** ผู้ดูแลของบริษัทลูกค้า — เห็นข้อผิดพลาดของทั้งบริษัทตัวเอง จะได้ช่วยกันก่อนถึงทีมเรา */
export const isCompanyHelper = (roles: string[]) => roles.includes("CEO") || roles.includes("ADMIN");

/** เพดานการถาม AI — ต่อบริษัทต่อเดือน และต่อคนต่อวัน */
export const AI_ORG_MONTHLY = 100;
export const AI_USER_DAILY = 5;
