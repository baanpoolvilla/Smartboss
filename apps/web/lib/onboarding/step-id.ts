/** รหัสของข้อที่กำลังทำ = ข้อไหน + ไปหน้าไหน (งานคนละชิ้นนับเป็นคนละข้อ) */
export const stepId = (key: string, href: string) => `${key}|${href}`;
